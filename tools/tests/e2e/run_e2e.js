// =============================================================================
// [Project Mgmt (협업) Local 1.0] 브라우저 E2E 자동 테스트 (Playwright)
// -----------------------------------------------------------------------------
//  실행: node tools/tests/e2e/run_e2e.js   (프로그램 폴더에서)
//  배포 zip 을 풀어 정적 웹 서버(python -m http.server)의 /pprjmgmt/ 아래에서 시험 — 서버 프로그램 없음
//  1) 빈 상태 시작 · Local 표시 · IndexedDB 저장(전사 시스템 localStorage 는 건드리지 않음) · 뺀 기능 · 외부 통신 없음
//  2) 파일 주고받기: PM 이 프로젝트 파일 → 작업자 PC 에서 [프로젝트 파일으로 시작] → 담당 자료 파일 → PM 미리 보기 반영
//     → 이전 프로젝트 파일 기준 파일 경고 → 작업자가 새 프로젝트 파일을 가져와도 내 담당 자료는 그대로
// =============================================================================
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const { spawn, execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "../../..");
// 버전은 conf/app.ini 에서 읽음 (버전을 올릴 때 시험을 고치지 않게)
const APP_VER = (fs.readFileSync(path.join(ROOT, "conf", "app.ini"), "utf8").match(/^version=(.+)$/m) || [])[1].trim();
const PY = process.platform === "win32" ? "python" : "python3";
const results = [];
let browser;

// 단계 하나가 도중에 멈추면 그 단계는 실패로 남기고 다음 단계로 (전체가 멈추지 않게)
function stepError(step, e) { check(`Runner error in [${step}]`, false, String((e && e.message) || e).split("\n")[0] + " @ " + (((e && e.stack) || "").split("\n").find(l => l.includes("run_e2e.js")) || "").trim()); }
function check(name, cond, detail = "") {
  results.push({ name, ok: !!cond, detail });
  console.log(`  ${cond ? "[PASS]" : "[FAIL]"} ${name}${!cond && detail ? "  -- " + detail : ""}`);
}
function freePort() {
  return new Promise(res => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
}
async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  await ctx.addInitScript({ path: path.join(__dirname, "test_kit.js") });
  const page = await ctx.newPage();
  page.errors = [];
  page.external = [];
  page.on("pageerror", e => { if (!/^E2E-/.test(e.message)) page.errors.push(e.message); });
  page.on("request", r => { if (!r.url().includes("/pprjmgmt/") && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) page.external.push(r.url()); });
  return page;
}
async function waitApp(page) {
  await page.waitForFunction(() => {
    try { return window.AppBoot && AppBoot.uiReady && AuthManager.currentUser && AuthManager.currentUser.empNo && document.getElementById("securityLockOverlay").style.display === "none"; }
    catch (e) { return false; }
  }, null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(300);
}
// 기존 시험은 암호로 멤버를 고르는 방식(STARTUP_ONLY)으로 — 기본값(ID_ONLY)은 [Login levels] 시험에서 따로
async function usePasswordLogin(page) {
  await page.evaluate(() => { if (AuthManager.getAuthPolicy() === "ID_ONLY") { AppStore.setItem(AuthManager.STORAGE_POLICY_KEY, "STARTUP_ONLY"); AuthManager.openLogin(); } });
}
async function pickWorker(page, emp, store, project) {
  await usePasswordLogin(page);
  if (project) await page.selectOption("#inputLoginProject", project).catch(() => {});
  await page.fill("#inputSecurityEmpNo", emp);
  if (await page.isVisible("#inputSecurityPassword")) await page.fill("#inputSecurityPassword", store[emp] || "1234");   // PL 은 아이디만 (암호 칸 없음)
  await page.click("#btnLockSubmit");
  await page.waitForTimeout(1300);
  const forced = await page.$eval("#pwdChangeFormPane", e => getComputedStyle(e).display !== "none").catch(() => false);
  if (forced) {
    const np = "Pm" + emp.replace(/[^A-Za-z0-9]/g, "") + "2026x";
    await page.fill("#pcNewPwd", np); await page.fill("#pcNewPwd2", np);
    await page.click('#pwdChangeFormPane [data-click="AuthManager.changePasswordFromLogin"]');
    await page.waitForTimeout(900);
    store[emp] = np;
  }
  await waitApp(page);
}
// 기본 프로젝트(DEFAULT)는 사용자에게 보이지 않음 — 새 PC 의 관리자는 먼저 프로젝트를 만들고 그 안에서 일함
async function enterNewProject(page, emp, store, name) {
  const pid = await page.evaluate(async n => { const id = await ProjectTransfer.create(n, {}); await ProjectManager.refreshList(); return id; }, name);
  await page.evaluate(id => ProjectManager.switchTo(id), pid); await page.waitForTimeout(2500);
  if (await page.evaluate(() => document.getElementById("securityLockOverlay").style.display !== "none").catch(() => false)) await pickWorker(page, emp, store, pid);
  await waitApp(page);
  return pid;
}
// 화면이 내려받는 파일을 가로채 { name, text } 로 돌려줌
async function grab(page, js) {
  return page.evaluate(async js => {
    const o = ExcelSync._triggerDownload; let got = null;
    ExcelSync._triggerDownload = (b, n) => { got = { b, n }; };
    try { await eval(js); } finally { ExcelSync._triggerDownload = o; }
    return got ? { name: got.n, text: await got.b.text() } : null;
  }, js);
}
// 시험 환경(Playwright)이 한글 경로 파일을 넣지 못하는 경우가 있어 임시 파일 이름은 영문으로
function tmpFile(name, text) { const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pm_f_")), name.replace(/[^\x20-\x7e]/g, "_")); fs.writeFileSync(p, text); return p; }

async function startStatic() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm_e2e_"));
  execFileSync(PY, [path.join(ROOT, "tools", "make_release.py"), tmp], { stdio: "ignore" });
  const zip = fs.readdirSync(tmp).find(f => f.endsWith(".zip"));
  execFileSync(PY, ["-c", "import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])", path.join(tmp, zip), tmp]);
  const entries = fs.readdirSync(path.join(tmp, "pprjmgmt"));
  const port = await freePort();
  const proc = spawn(PY, ["-m", "http.server", String(port), "--bind", "127.0.0.1"], { cwd: tmp, stdio: "ignore" });
  await new Promise(r => setTimeout(r, 1200));
  return { tmp, entries, zip, url: `http://127.0.0.1:${port}/pprjmgmt/`, stop() { try { proc.kill(); } catch (e) {} setTimeout(() => fs.rmSync(tmp, { recursive: true, force: true }), 500); } };
}

async function main() {
  const web = await startStatic();
  const PWD = {};
  try {
    // UI 스타일 부채(!important · 인라인 스타일 · 고정 색)가 늘지 않았는지 (CLAUDE.md 규칙)
    { let out = "", ok = true; try { out = execFileSync(PY, [path.join(ROOT, "tools", "check_ui_debt.py")], { encoding: "utf8" }); } catch (e) { ok = false; out = String(e.stdout || e.message); }
      check("UI style debt did not go up (!important · inline styles · fixed colours per screen)", ok, out.trim().split("\n").slice(-4).join(" | ")); }
    // 구조 검사: 같은 구조의 목록 = 같은 소스 구조 · 이름 · 자료 칸 (목록 정의 표 core/lists.js, CLAUDE.md 1-1)
    { let out = "", ok = true; try { out = execFileSync(PY, [path.join(ROOT, "tools", "check_structure.py")], { encoding: "utf8" }); } catch (e) { ok = false; out = String(e.stdout || e.message); }
      check("Structure check: registered lists use the common list engine with standard names; hand-built rows and old field names did not go up", ok, out.trim().split("\n").slice(-4).join(" | ")); }
    // 파일별 유지보수 부채: 늘지 않음 + 이번에 고친 파일은 줄어야 함 (CLAUDE.md 1-2 를 도구로 — tools/check_debt.py)
    { let out = "", ok = true; try { out = execFileSync(PY, [path.join(ROOT, "tools", "check_debt.py")], { encoding: "utf8" }); } catch (e) { ok = false; out = String(e.stdout || e.message); }
      check("Maintenance debt per file did not go up, and every changed file got cleaner", ok, out.trim().split("\n").slice(-6).join(" | ")); }
    // 영어 사전에 없는 화면 문구 · 서버 문구 0 (두 판 모두 — tools/check_i18n.js)
    { let out = "", ok = true; try { out = execFileSync(process.execPath, [path.join(ROOT, "tools", "check_i18n.js"), "--list"], { encoding: "utf8" }); } catch (e) { ok = false; out = String(e.stdout || e.message); }
      check("English: every Korean screen and server text has an English entry (both editions)", ok, out.trim().split("\n").slice(-6).join(" | ")); }
    // 자료형 검사 오류 0 (types/ 의 정의와 실제 칸 · 전역 이름이 어긋나면 실패 — tools/check_types.py)
    { let out = "", ok = true; try { out = execFileSync(PY, [path.join(ROOT, "tools", "check_types.py")], { encoding: "utf8" }); } catch (e) { ok = false; out = String(e.stdout || e.message); }
      check("Type check has no errors (types/ matches the data fields and global names)", ok, out.trim().split("\n").slice(-4).join(" | ")); }
    // 계산 단위 시험 (tools/tests/unit — 1초)
    { let out = "", ok = true; try { out = execFileSync("node", [path.join(ROOT, "tools", "tests", "unit", "run_unit.js")], { encoding: "utf8" }); } catch (e) { ok = false; out = String(e.stdout || e.message); }
      check("Calculation unit tests pass (Metrics · WBSEngine · Migrate · templates)", ok, out.trim().split("\n").slice(-3).join(" | ")); }
    console.log("\n[Static package under /pprjmgmt]");
    check("Package is static files only (index.html at the top, no server program)", web.zip === `IOSTAR-PM-SimpleL_v${APP_VER}.zip` && web.entries.includes("index.html") && web.entries.includes("static")
      && !web.entries.some(f => /server|\.py$|conf|data/.test(f)), web.entries.join(","));
    const pm = await newPage();
    let wa = null, wc = null, sx = null;
    await pm.goto(web.url);
    await pm.evaluate(() => localStorage.setItem("enterprise_app_key", "keep"));
    await pm.reload(); await pm.waitForTimeout(1500);
    const login = await pm.evaluate(() => ({ workers: [...document.querySelectorAll("#workerPickList option")].map(o => o.value).join(), start: !!document.getElementById("localStartInput"),
      brand: document.querySelector(".login-card-brand-name").textContent }));
    check("Worker selection: admin · admin2 only, [project file] start button, SimpleL shown", login.workers === "admin,admin2" && login.start && login.brand.includes("SimpleL"), JSON.stringify(login));
    const idOnly = await pm.evaluate(() => { const shown = () => getComputedStyle(document.getElementById("inputSecurityPassword")).display !== "none";
      const o = { policy: AuthManager.getAuthPolicy(), pmPwd: shown(), desc: document.getElementById("lockModalDesc").textContent, opt: !!document.querySelector('#cfgAuthPolicySelect option[value="ID_ONLY"]') };
      WorkerPick.setRoleFilter("PL"); o.plPwd = shown(); WorkerPick.setRoleFilter("PM"); return o; });
    check("Login level default: PL by member ID only, PM · admin with password (password field only for the PM choice)", idOnly.policy === "ID_ONLY" && idOnly.pmPwd && !idOnly.plPwd && idOnly.desc.includes("PM") && idOnly.opt, JSON.stringify(idOnly));
    { await pm.fill("#inputSecurityEmpNo", "admin"); await pm.fill("#inputSecurityPassword", ""); await pm.click("#btnLockSubmit"); await pm.waitForTimeout(600);
      const e = await pm.evaluate(() => document.getElementById("lockErrorMessage").textContent);
      check("Admin cannot start without a password", /암호를 입력/.test(e), e); }
    await usePasswordLogin(pm);
    await pm.fill("#inputSecurityEmpNo", "admin"); await pm.fill("#inputSecurityPassword", "admin123!");
    await pm.click("#btnLockSubmit"); await pm.waitForTimeout(900);
    const pw = await pm.evaluate(() => ({ err: (document.getElementById("lockErrorMessage") || {}).textContent || "", hint: document.getElementById("lockModalDesc").textContent,
      noReuse: !!AuthManager.validateNewPassword("1234", "hong"), ok: AuthManager.validateNewPassword("Hong2026x", "hong") === "" }));
    check("Initial password is 1234 for every member (old ID+123! rejected; cannot be kept as the new password)", /일치하지/.test(pw.err) && pw.hint.includes("1234") && pw.noReuse && pw.ok, JSON.stringify(pw));
    await pickWorker(pm, "admin", PWD);
    check("First login with the initial password forces a password change (same as Workgroup)", !!PWD.admin && await pm.evaluate(() => !!(AuthManager.currentUser && AuthManager.currentUser.empNo === "admin")), JSON.stringify(PWD));
    const st = await pm.evaluate(() => ({ ver: document.getElementById("headerVersionBadge").textContent, title: document.title, mode: DbConnector.mode, wbs: wbsData.length, subs: subsystemsMeta.length,
      users: (ProjectContext.allUsers || projectUsers).map(u => u.empNo).join(), ls: Object.keys(localStorage).join(), idb: AppStore.length > 0 && !AppStore._fallback,
      gone: [typeof RealtimeChatManager, typeof AttachManager, typeof Features, typeof ServerHeartbeat].every(t => t === "undefined") && !document.getElementById("subtabBtn_CHAT") && !document.querySelector('[data-subtab="locks"]') }));
    check("Starts empty in Local mode; data in IndexedDB only (the enterprise system's localStorage untouched); chat / attachments / samples / server features gone",
      st.ver.includes(APP_VER) && st.title.includes("IOSTAR-PM SimpleL") && st.mode === "LOCAL" && st.wbs === 0 && st.subs === 0 && st.users === "admin,admin2" && st.ls === "enterprise_app_key" && st.idb && st.gone, JSON.stringify(st));
    for (const t of ["tab-mywork", "tab-progress-v2", "tab-ops-v2", "tab-matrix", "tab-gantt", "tab-wbs", "tab-req", "tab-voc", "tab-defects", "tab-patch", "tab-weekly-report", "tab-meeting", "tab-master", "tab-merge"]) {
      await pm.evaluate(t => GShell.go(t), t); await pm.waitForTimeout(150);
    }
    check("All screens open on an empty project without page errors", pm.errors.length === 0, pm.errors.slice(0, 3).join(" | "));
    // 기본 프로젝트(DEFAULT)는 관리자 계정 · 공통 설정 자리 — 사용자에게는 보이지 않으므로 PM 은 먼저 프로젝트를 만들고 그 안에서 일함
    const firstPid = await enterNewProject(pm, "admin", PWD, "협업 시험 프로젝트");
    const hid = await pm.evaluate(() => ({ cur: ProjectContext.current, listed: ProjectContext.visibleList(ProjectContext.projects || []).map(p => p.id).join(), login: [...document.querySelectorAll("#inputLoginProject option")].map(o => o.value).join() }));
    check("Default project is internal only: never listed (project list · login list); the PM works in a project of their own", hid.cur === firstPid && !/DEFAULT/.test(hid.listed) && !/DEFAULT/.test(hid.login), JSON.stringify(hid));

    try {
    console.log("\n[File exchange between PM and a worker]");
    // PM: 서브시스템 · 작업자 · Task 만들기
    await pm.evaluate(async () => {
      projectConfig.projectName = "협업 시험 프로젝트"; ProjectManager.syncLocalName(projectConfig.projectName);   // 화면의 이름 바꾸기와 같은 길
      projectConfig.leadUpperEdit = true;   // 작은 프로젝트: PL 도 담당 서브시스템의 상위 레벨(1 · 2) Task 를 고침 (아래 시험이 2레벨 이름을 고침 — 서버 역할의 상위 레벨 잠금)
      subsystemsMeta = [{ domain: "기본분야", code: "W1", name: "W1", type: "SDLC", sdlcCode: "SDLC_COMPACT", weight: 50, pm: "" }, { domain: "기본분야", code: "W2", name: "W2", type: "SDLC", sdlcCode: "SDLC_COMPACT", weight: 50, pm: "" }];
      wbsData = [{ id: "1", level: 1, system: "W1", name: "W1 공정", weight: 100, pProg: 0, aProg: 0 }, { id: "1.1", level: 2, system: "W1", name: "W1 설계", weight: 100, pProg: 0, aProg: 0 },
                 { id: "2", level: 1, system: "W2", name: "W2 공정", weight: 100, pProg: 0, aProg: 0 }, { id: "2.1", level: 2, system: "W2", name: "W2 설계", weight: 100, pProg: 0, aProg: 0 }];
      rebuildAll(); persistChanges();
      await new Promise(r => setTimeout(r, 300));
      for (const [emp, sys] of [["wg_a", "W1"], ["wg_b", "W2"]]) await AdminMemberList._save({ isNew: true, empNo: emp, name: emp === "wg_a" ? "가작업" : "나작업", dept: "", sysAdmin: false, projectRoles: { [ProjectContext.current]: { role: "LEAD", subsystem: sys } } });   // 서브시스템 리더(PL) — 멤버는 실적 칸만
    });
    // 주고받기 (2.4 — 두 단추): 보낼 파일 = 마스터 전체 사본, 받은 파일 반영 = 고른 서브시스템만 내 마스터에 현행화
    await pm.evaluate(() => { staffingData.push(StaffList.newRow({ name: "인력시험", subsystem: "W1" })); persistChanges(); return SyncManager.save(null, { notify: false }); });
    const today = await pm.evaluate(() => DayUtil.today().replace(/-/g, ""));
    const pkg1 = await grab(pm, 'Exchange.send()');
    const j1 = JSON.parse(pkg1.text);
    check("[📤 Send file]: whole master copy named <master>_<ID>_<date>.json with the sender and the member list, no password hashes",
      pkg1.name.endsWith(`_admin_${today}.json`) && j1.exchange.by === "admin" && j1.exchange.own === "ALL" && j1.data.wbsData.length === 4 && j1.users.map(u => u.empNo).sort().join() === "wg_a,wg_b" && !/pwdHash/.test(JSON.stringify(j1.users)), pkg1.name);

    // 멤버 PC: 받은 파일로 시작 (새 PC)
    wa = await newPage();
    await wa.goto(web.url); await wa.waitForTimeout(1500);
    await wa.setInputFiles("#localStartInput", tmpFile(pkg1.name, pkg1.text));
    await wa.waitForTimeout(2500);
    await wa.waitForFunction(() => window.AppBoot && window.WorkerPick, null, { timeout: 8000 }).catch(() => {});
    // 멤버 고르기 목록은 역할 탭(PM · PL)별 — PL 멤버는 PL 탭에서 보임
    const wl = await wa.evaluate(() => (async () => { WorkerPick.setRoleFilter("PL"); await new Promise(r => setTimeout(r, 300)); return { workers: [...document.querySelectorAll("#workerPickList option")].map(o => o.value).join(), proj: document.getElementById("inputLoginProject").selectedOptions[0].textContent }; })());
    check("Member PC: [start from a received file] brings in the project and the member list", wl.workers.includes("wg_a") && wl.proj.includes(j1.projectName), JSON.stringify(wl));
    await pickWorker(wa, "wg_a", PWD);
    const wst = await wa.evaluate(() => ({ subs: subsystemsMeta.length, wbs: wbsData.length, own: Permission.ownSubsystem(), staff: staffingData.length, staffMenu: AuthManager.canAccessTab("LEAD", "tab-staffing") || !!Permission.staffView() }));
    check("Member sees the same project data (own subsystem W1)", wst.subs === 2 && wst.wbs === 4 && wst.own === "W1", JSON.stringify(wst));
    const menuOf = async pg => { await pg.click("#gPkgBtn"); await pg.waitForTimeout(200); const m = await pg.evaluate(() => [...document.querySelectorAll("#gPkgMenu .g-menu-item")].map(b => b.getAttribute("data-click")).join()); await pg.click("#gPkgBtn"); return m; };
    const pmMenu = await menuOf(pm), waMenu = await menuOf(wa);
    check("[🤝 주고받기] menu is the same for PM and member: send file · apply received file · data management", pmMenu === "Exchange.send,Exchange.pick,LocalPkg.toMerge" && waMenu === pmMenu, JSON.stringify({ pmMenu, waMenu }));
    // 멤버: 담당 W1 을 고쳐 보낼 파일
    await wa.evaluate(async () => { wbsData.find(t => t.id === "1.1").name = "W1 설계 (가작업 수정)"; rebuildAll(); persistChanges(); await SyncManager.save(null, { notify: false }); });
    const mine = await grab(wa, 'Exchange.send()');
    const jm = JSON.parse(mine.text);
    check("Member's file: master copy from PL · own W1 with the member's own password info; the edited row carries a newer change time",
      mine.name.endsWith(`_wg_a_${today}.json`) && jm.exchange.role === "LEAD" && jm.exchange.own === "W1" && !!jm.memberCredential && jm.memberCredential.empNo === "wg_a"
      && String(jm.data.wbsData.find(x => x.id === "1.1")._upd || "") > String(j1.data.wbsData.find(x => x.id === "1.1")._upd || ""), JSON.stringify({ n: mine.name, x: jm.exchange }));
    // PM: 받은 파일 반영 — 보낸 사람 담당(W1)만 미리 체크, 프로젝트 설정은 안 받음
    const ap = await pm.evaluate(async t => { await Exchange.open(new File([t], "wg_a.json")); const c = Exchange._ctx, pl = Exchange.plan();
      return { picks: [...c.picks].join(), settings: c.settings, down: c.down, upd: pl.wbsData.upd, add: pl.wbsData.add, dels: pl.wbsData.dels.length, shown: getComputedStyle(document.getElementById("xchModal")).display }; }, mine.text);
    await pm.evaluate(() => Exchange.apply()); await pm.waitForTimeout(900);
    const pa = await pm.evaluate(async p => { const u = projectUsers.find(x => x.empNo === "wg_a"); return { w1: wbsData.find(t => t.id === "1.1").name, w2: wbsData.find(t => t.id === "2.1").name, pwd: await PwdHash.match(await AuthManager.hashPassword(p), u.pwdHash || "") }; }, PWD.wg_a);
    check("PM applies the member's file: only the sender's W1 pre-checked, no settings; W1 updated, W2 untouched; the member's PC password reaches the PM side",
      ap.shown === "flex" && ap.picks === "W1" && !ap.settings && !ap.down && ap.upd === 1 && ap.add === 0 && ap.dels === 0 && pa.w1 === "W1 설계 (가작업 수정)" && pa.w2 === "W2 설계" && pa.pwd, JSON.stringify({ ap, pa }));
    // PM 이 나중에 W1 을 고치고 행을 더함 → 예전 멤버 파일을 다시 적용: 내 것이 더 새로운 행은 유지, 내 쪽에만 있는 행은 삭제 후보 (체크해야 지움)
    await pm.waitForTimeout(1100);
    await pm.evaluate(async () => { wbsData.find(t => t.id === "1.1").name = "W1 설계 (PM 나중 수정)"; wbsData.push({ id: "1.2", level: 2, system: "W1", name: "W1 PM 추가", weight: 0, pProg: 0, aProg: 0 }); rebuildAll(); persistChanges(); await SyncManager.save(null, { notify: false }); });
    const kp = await pm.evaluate(async t => { await Exchange.open(new File([t], "wg_a.json")); const pl = Exchange.plan(); const r = { keep: pl.wbsData.keep, upd: pl.wbsData.upd, dels: pl.wbsData.dels.map(d => d.label).join() };
      await Exchange.apply(); await new Promise(x => setTimeout(x, 700)); r.w1 = wbsData.find(t => t.id === "1.1").name; r.kept = !!wbsData.find(t => t.id === "1.2");
      await Exchange.open(new File([t], "wg_a.json")); Exchange.toggleDel(Exchange.plan().wbsData.dels[0].id, true); Exchange.toggleSettings(true); await Exchange.apply(); await new Promise(x => setTimeout(x, 700)); r.gone = !wbsData.find(t => t.id === "1.2");
      r.staff = staffingData.map(x => x.name).join(); staffingData.length = 0; persistChanges(); await SyncManager.save(null, { notify: false }); return r; }, mine.text);
    check("Applying an older file keeps my newer rows; my extra rows are deletion candidates, kept unless ticked (ticked = removed)",
      kp.keep >= 1 && kp.upd === 0 && /1\.2/.test(kp.dels) && kp.w1 === "W1 설계 (PM 나중 수정)" && kp.kept && kp.gone, JSON.stringify(kp));
    check("Staffing stays with PM · PMO: not in the sent file, PL has neither the data nor the menu, applying a PL file with project settings keeps the PM's rows",
      j1.data.staffingData === undefined && wst.staff === 0 && !wst.staffMenu && kp.staff === "인력시험", JSON.stringify({ wst, kp }));
    // PM → 멤버: W2 · 프로젝트 설정을 고치고 wg_b 암호를 초기화한 파일 → 멤버 PC 는 내 담당 W1 만 빼고 받음, 초기화 표시도 받음
    await pm.evaluate(async () => { wbsData.find(t => t.id === "2.1").name = "W2 설계 (PM 수정)"; projectConfig.xchTest = "PM 설정"; const b = projectUsers.find(x => x.empNo === "wg_b"); b.pwdHash = ""; b.pwdTemp = false; b.pwdReset = true; b.pwdAt = AuthManager.pwdStamp(); rebuildAll(); persistChanges(); await SyncManager.save(null, { notify: false }); });
    const pkgDown = await grab(pm, 'Exchange.send()');
    await wa.evaluate(async () => { wbsData.find(t => t.id === "1.1").name = "W1 설계 (가작업 2차)"; rebuildAll(); persistChanges(); await SyncManager.save(null, { notify: false }); });
    const wd = await wa.evaluate(async t => { await Exchange.open(new File([t], "pm.json")); const c = Exchange._ctx, r = { picks: [...c.picks].join(), settings: c.settings, down: c.down };
      await Exchange.apply(); await new Promise(x => setTimeout(x, 900)); const b = projectUsers.find(x => x.empNo === "wg_b");
      return Object.assign(r, { w1: wbsData.find(t => t.id === "1.1").name, w2: wbsData.find(t => t.id === "2.1").name, cfg: projectConfig.xchTest, resetB: !!(b && b.pwdReset) }); }, pkgDown.text);
    check("Member applies the PM's file: all but own W1 plus project settings pre-checked; own W1 work kept, W2 and settings updated; the PM's password reset reaches the member PC (no hashes sent down)",
      wd.down && wd.picks === "W2" && wd.settings && wd.w1 === "W1 설계 (가작업 2차)" && wd.w2 === "W2 설계 (PM 수정)" && wd.cfg === "PM 설정" && wd.resetB && !/pwdHash/.test(JSON.stringify(JSON.parse(pkgDown.text).users)), JSON.stringify(wd));
    // 이미 이 프로젝트가 있는 PC 에서 로그인 화면에 받은 파일을 넣으면 바꾸지 않고 [받은 파일 반영]을 안내
    await wa.evaluate(() => { AuthManager._clearSession(); return AppStore.reload(); }); await wa.waitForTimeout(1800);
    await wa.setInputFiles("#localStartInput", tmpFile(pkgDown.name, pkgDown.text)); await wa.waitForTimeout(1200);
    const lg = await wa.evaluate(() => document.getElementById("localPkgChoice").textContent);
    check("Login screen on a PC that already has the project: points to [받은 파일 반영] instead of replacing", /이미 있습니다/.test(lg) && /받은 파일 반영/.test(lg), lg.slice(0, 160));

    console.log("\n[Multi-subsystem members, password sync, save JSON, ID-only login (v1.7)]");
    await pickWorker(wa, "wg_a", PWD);
    // PM: wg_a 에게 W1 · W2 둘 다 맡김 (멤버 정보는 한 칸 "W1,W2") → 보낸 파일을 멤버가 적용하면 멤버 PC 에도 같은 배정
    await pm.evaluate(async () => { const u = projectUsers.find(x => x.empNo === "wg_a"); ProjectManager.setUserAssignment(projectUsers.indexOf(u), "subsystem", "W1,W2"); await SyncManager.save(null, { notify: false }); });
    const pmA = await pm.evaluate(() => ProjectContext.member(projectUsers.find(x => x.empNo === "wg_a"), ProjectContext.current).subsystem);
    const pkgM = await grab(pm, 'Exchange.send()');
    await wa.evaluate(async t => { await Exchange.open(new File([t], "pkgM.json")); await Exchange.apply(); }, pkgM.text);
    await wa.waitForTimeout(900);
    const assignW1W2 = () => wa.evaluate(() => { AuthManager.currentUser = AuthManager._buildSessionUser(AuthManager.findUser("wg_a")); });
    await assignW1W2();
    const perm = await wa.evaluate(() => ({ own: Permission.ownSubsystems().join(), w1: Permission.canWriteSubsystem("W1"), w2: Permission.canWriteSubsystem("W2"), w3: Permission.canWriteSubsystem("W3") }));
    check("A member can own several subsystems (W1,W2): both writable, others not", pmA === "W1,W2" && perm.own === "W1,W2" && perm.w1 && perm.w2 && !perm.w3, JSON.stringify({ pmA, perm }));
    await wa.evaluate(async () => { wbsData.find(t => t.id === "1.1").name = "W1 설계 (가작업 5차)"; wbsData.find(t => t.id === "2.1").name = "W2 설계 (가작업 5차)"; rebuildAll(); persistChanges(); await SyncManager.save(null, { notify: false }); });
    const multi = await grab(wa, 'Exchange.send()');
    const jmu = JSON.parse(multi.text);
    const mu = await pm.evaluate(async t => { await Exchange.open(new File([t], "wg_a_W1W2.json")); const r = { picks: [...Exchange._ctx.picks].sort().join() }; await Exchange.apply(); await new Promise(x => setTimeout(x, 900));
      return Object.assign(r, { w1: wbsData.find(t => t.id === "1.1").name, w2: wbsData.find(t => t.id === "2.1").name }); }, multi.text);
    check("Member owning W1,W2: one file covers both; the PM applies it with both pre-checked; the file carries the member's password info",
      jmu.exchange.own === "W1,W2" && !!jmu.memberCredential && jmu.memberCredential.empNo === "wg_a" && mu.picks === "W1,W2" && mu.w1 === "W1 설계 (가작업 5차)" && mu.w2 === "W2 설계 (가작업 5차)", JSON.stringify({ own: jmu.exchange.own, mu }));
    // 같은 암호 정보를 다시 올려도 바뀌지 않음 · PM 이 나중에 초기화하면 예전 파일의 암호는 들어오지 않음
    const credRule = await pm.evaluate(c => { const a = MemberCred.check(c, { exportedByEmpNo: "wg_a", targetScope: "W1,W2" }); const u = projectUsers.find(x => x.empNo === "wg_a");
      const keep = { h: u.pwdHash, t: u.pwdAt }; u.pwdHash = ""; u.pwdAt = AuthManager.pwdStamp(); const b = MemberCred.check(c, { exportedByEmpNo: "wg_a", targetScope: "W1,W2" }); u.pwdHash = keep.h; u.pwdAt = keep.t;
      const forged = MemberCred.check(Object.assign({}, c, { empNo: "admin" }), { exportedByEmpNo: "admin" }); const other = MemberCred.check(c, { exportedByEmpNo: "wg_b" });
      return { again: a.ok, afterReset: b.ok, forged: forged.ok, other: other.ok }; }, jmu.memberCredential);
    check("Password info is taken only when newer, only for the sending member, never for admin / PM accounts", !credRule.again && !credRule.afterReset && !credRule.forged && !credRule.other, JSON.stringify(credRule));
    // [저장] 때 JSON 파일: 폴더(여기서는 브라우저 안 폴더 OPFS)에 프로젝트 백업 JSON, 두 번째부터 이전 파일은 backups/
    const sf = await pm.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      for await (const [n] of root.entries()) await root.removeEntry(n, { recursive: true });
      SaveFolder._loaded = true; SaveFolder.handle = root; SaveFolder._wsOf = null; await SaveFolder._put(root);
      wbsData.find(t => t.id === "2.1").name = "W2 저장 1"; rebuildAll(); persistChanges();
      await SyncManager.save(null, { notify: true, forceFile: true }); await new Promise(r => setTimeout(r, 600));
      wbsData.find(t => t.id === "2.1").name = "W2 저장 2"; rebuildAll(); persistChanges();
      await SyncManager.save(null, { notify: true, forceFile: true }); await new Promise(r => setTimeout(r, 600));
      const name = SaveFolder.fileName(), pd = await root.getDirectoryHandle("projects");
      const j = JSON.parse(await (await (await pd.getFileHandle(name)).getFile()).text());
      const bk = []; for await (const [n] of (await root.getDirectoryHandle("backups")).entries()) if (n.startsWith(name.replace(/\.json$/, ""))) bk.push(n);
      return { name, schema: j.schemaVersion, pid: j.projectId, wbs: j.data.wbsData.length, p: j.data.wbsData.find(t => t.id === "2.1").name, hashes: JSON.stringify(j).includes("pwdHash"), backups: bk.length };
    });
    check("[💾 Save] also writes the project JSON into the work folder's projects/ (backup format, no password hashes); saving leaves no copy in backups/",
      /\.json$/.test(sf.name) && sf.schema === "IOSTAR_PROJECT_BACKUP_v1" && sf.wbs === 4 && sf.p === "W2 저장 2" && !sf.hashes && sf.backups === 0, JSON.stringify(sf));
    // 폴더 파일이 원본: 칩은 파랑(폴더 › 파일) · 밖에서 바뀐 파일은 [전체 새로고침] 때 읽음 · 읽은 뒤 저장은 묻지 않음 · 저장 전에 또 바뀌었으면 물음
    const wf = await pm.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), root = await SaveFolder.handle.getDirectoryHandle("projects"), name = SaveFolder.fileName();
      await WorkFile.render();
      const chip = document.getElementById("wfChip"), o = { chip: chip.className, text: chip.textContent.includes(ProjectData.currentName()) && !chip.textContent.includes(name) && chip.title.includes(name) };
      const edit = async v => { const fh = await root.getFileHandle(name), j = JSON.parse(await (await fh.getFile()).text()); j.data.wbsData.find(x => x.id === "2.1").name = v; j.exportedAt = new Date().toISOString(); await wait(20); const w = await fh.createWritable(); await w.write(JSON.stringify(j)); await w.close(); };
      await edit("밖에서 고침 1"); await SyncManager.refresh(null, { skipConfirm: true, silent: true }); await wait(300);
      o.read = wbsData.find(x => x.id === "2.1").name;
      wbsData.find(x => x.id === "2.1").name = "W2 저장 3"; rebuildAll(); persistChanges();
      await SyncManager.save(null, { notify: true }); await wait(600);
      const shown = () => { const m = document.getElementById("syncAskModal"); return !!m && getComputedStyle(m).display === "flex"; };
      o.askedAfterRead = shown();
      o.file = JSON.parse(await (await (await root.getFileHandle(name)).getFile()).text()).data.wbsData.find(x => x.id === "2.1").name;
      await edit("밖에서 고침 2");
      wbsData.find(x => x.id === "2.1").name = "W2 저장 4"; rebuildAll(); persistChanges();
      await SyncManager.save(null, { notify: true }); await wait(600);
      o.asked = shown() && /밖에서 바뀌었/.test(document.getElementById("syncAskModal").textContent);
      const keep = [...document.querySelectorAll("#syncAskBtns button")].find(b => /덮어쓰기/.test(b.textContent)); if (keep) keep.click(); await wait(600);
      o.after = JSON.parse(await (await (await root.getFileHandle(name)).getFile()).text()).data.wbsData.find(x => x.id === "2.1").name;
      return o;
    });
    check("Work-file chip shows folder › project (the file name only on hover); a file changed outside is read on [Refresh all]; saving after reading does not ask; a file changed again before saving asks, and [overwrite] writes my data",
      /wf-ok/.test(wf.chip) && wf.text && wf.read === "밖에서 고침 1" && !wf.askedAfterRead && wf.file === "W2 저장 3" && wf.asked && wf.after === "W2 저장 4", JSON.stringify(wf));
    // 프로젝트 약칭: 원본 파일 <약칭>_<이름>.json (예전 이름 파일은 backups/ 로) · 보낼 파일 <약칭>_<아이디>_<날짜> · 목록 「[약칭] 이름」
    const pc = await pm.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), root = SaveFolder.handle, old = SaveFolder.fileName(), pd = await root.getDirectoryHandle("projects");
      ProjectCode.save("XCH01"); await wait(1200);   // 약칭을 바꾸면 바로 저장 — 원본 파일 이름도 곧바로
      const names = []; for await (const [n, h] of pd.entries()) if (h.kind === "file") names.push(n);
      const bk = []; for await (const [n] of (await (await root.getDirectoryHandle("backups")).getDirectoryHandle("renamed")).entries()) bk.push(n);
      return { now: SaveFolder.fileName(), names: names.join(), oldGone: !names.includes(old), oldBacked: bk.some(n => n.startsWith(old.replace(/\.json$/, "") + "_")), send: Exchange.fileName("admin"),
        label: ProjectCode.label(ProjectContext.info()), bad: (ProjectCode.save("x"), ProjectCode.cur()) };
    });
    check("Project code: changing it renames the original file at once to <code>_<name>.json and the old-named file moves to backups/renamed/; send file <code>_<ID>_<date>; lists show [code] name; an invalid code is refused",
      pc.now === "XCH01_협업_시험_프로젝트.json" && pc.names.includes(pc.now) && pc.oldGone && pc.oldBacked && pc.send.startsWith("XCH01_admin_") && pc.label === "[XCH01] 협업 시험 프로젝트" && pc.bad === "XCH01", JSON.stringify(pc));
    // 작업 폴더 = 작업 공간: projects/ = 프로젝트 목록 · 설정 파일 = 계정 · 받은 파일은 목록에 없음 · 브라우저에는 지금 프로젝트만 · 폴더 변경
    const wsx = await pm.evaluate(async () => { const o = {}; try {
      const wait = ms => new Promise(r => setTimeout(r, ms)), root = SaveFolder.handle, pd = await root.getDirectoryHandle("projects");
      await SaveFolder.writeSettings();
      const sj = JSON.parse(await (await (await root.getFileHandle(SaveFolder.SETTINGS)).getFile()).text());
      o.step = "settings"; o.settings = sj.kind === SaveFolder.SETTINGS_KIND && sj.data.projectUsers.some(u => u.empNo === "admin" && !!u.pwdHash);
      const base = SaveFolder.payload();
      const put = async (n, j) => { const w = await (await pd.getFileHandle(n, { create: true })).createWritable(); await w.write(JSON.stringify(j)); await w.close(); };
      const px9 = Object.assign({}, base, { projectId: "PX9", projectName: "폴더에만 있는 프로젝트", data: Object.assign({}, base.data, { projectConfig: Object.assign({}, base.data.projectConfig, { projectName: "폴더에만 있는 프로젝트", fileCode: "PX9" }) }) });
      await put("PX9_폴더에만.json", px9);
      await put("XCH01_kim_20271015.json", Object.assign({}, base, { exchange: { kind: "IOSTAR_EXCHANGE_v1", by: "kim" } }));
      const list = ProjectContext.localList(); list.push({ id: "PSTALE", name: "다른 폴더 것", status: "ACTIVE", members: [] }); ProjectContext.saveLocalList(list);
      LocalBackend._write("PSTALE", { projectConfig: { projectName: "다른 폴더 것" }, wbsData: [] }, {}); SaveFolder._setSeen("x.json", 1, "PSTALE");
      await SaveFolder.sync(); await wait(200);
      const l2 = ProjectContext.localList();
      o.step = "listed"; o.listed = l2.some(p => p.id === "PX9" && p.code === "PX9"); o.stale = l2.some(p => p.id === "PSTALE") || !!LocalBackend._read("PSTALE");
      o.step = "curOnce"; o.curOnce = l2.filter(p => p.id === ProjectContext.current).length === 1; o.notCached = !LocalBackend._read("PX9");
      // 예전(2.5) 자리: 폴더 바로 아래의 원본 파일은 projects/ 로 옮김
      await pd.removeEntry("PX9_폴더에만.json");
      const rw = await (await root.getFileHandle("PX9_root.json", { create: true })).createWritable(); await rw.write(JSON.stringify(px9)); await rw.close();
      await SaveFolder.sync();
      o.step = "moved"; o.moved = !!(await SaveFolder._fileOf(pd, "PX9_root.json")) && !(await SaveFolder._fileOf(root, "PX9_root.json")) && ProjectContext.localList().some(p => p.id === "PX9");
      // 브라우저를 비운 것처럼 계정이 바뀌어도 설정 파일이 원본
      const st = LocalBackend._read(ProjectContext.DEFAULT), keep = st.projectUsers.find(u => u.empNo === "admin").pwdHash;
      st.projectUsers.find(u => u.empNo === "admin").pwdHash = ""; SaveFolder._applying = true; LocalBackend._write(ProjectContext.DEFAULT, st, LocalBackend._readRevs(ProjectContext.DEFAULT)); SaveFolder._applying = false;
      AppStore.setItem(SaveFolder.SET_SEEN_KEY, ""); await SaveFolder.sync();
      o.step = "restored"; o.restored = LocalBackend._read(ProjectContext.DEFAULT).projectUsers.find(u => u.empNo === "admin").pwdHash === keep;
      // 폴더 변경: 빈 폴더 → [지금 프로젝트와 계정만 가져가기]
      const nd = await root.getDirectoryHandle("ws2", { create: true }), rl = AppStore.reload, cs = AuthManager._clearSession; AppStore.reload = () => {}; AuthManager._clearSession = () => { o.loginReset = true; };
      const click = async re => { for (let i = 0; i < 40; i++) { const b = [...document.querySelectorAll("#syncAskBtns button")].find(x => re.test(x.textContent)); if (b) { b.click(); return true; } await wait(100); } return false; };
      const run = SaveFolder.switchTo(nd); o.asked = await click(/지금 프로젝트와 계정만/); await run; await wait(800);
      const nf = []; for await (const [n] of (await nd.getDirectoryHandle("projects")).entries()) nf.push(n);
      o.step = "copied"; o.copied = nf.join() === SaveFolder.fileName() && !!(await SaveFolder._fileOf(nd, SaveFolder.SETTINGS)) && SaveFolder.handle === nd;
      // 자료가 있는 폴더(원래 폴더)로 → [그 폴더 열기]
      const run2 = SaveFolder.switchTo(root); o.asked2 = await click(/그 폴더 열기/); await run2; await wait(800);
      await SaveFolder.sync(); AppStore.reload = rl; AuthManager._clearSession = cs;
      o.step = "back"; o.back = SaveFolder.handle === root && ProjectContext.localList().some(p => p.id === "PX9");
      for (const n of ["PX9_root.json", "XCH01_kim_20271015.json"]) await pd.removeEntry(n);
      await root.removeEntry("ws2", { recursive: true }); await SaveFolder.sync();
      await SyncManager.refresh(null, { skipConfirm: true, silent: true }); await wait(300);   // 실제로는 다시 시작 — 화면 자료를 폴더에서 다시 읽음
      return o;
    } catch (e) { return Object.assign(o, { err: e.name + " " + e.message + " " + String(e.stack).split("\n").slice(0, 3).join(" | ") }); } });
    check("Work folder = workspace: projects/ is the project list (received files left out), the settings file holds accounts and wins over the browser, the browser keeps only the open project; changing folder offers what to take along",
      wsx.settings && wsx.listed && wsx.moved && !wsx.stale && wsx.curOnce && wsx.notCached && wsx.restored && wsx.asked && wsx.copied && wsx.asked2 && wsx.loginReset && wsx.back, JSON.stringify(wsx));
    // 작업 폴더의 백업 · 복원: ① 복원 지점 = backups/ (저장 직전 · 스냅샷) ② 지운 프로젝트 되살리기 ③ 작업 공간 전체 백업 → 빈 폴더에 다시 만들기
    const fbx = await pm.evaluate(async () => { const o = {}; const main = async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), root = SaveFolder.handle;
      const click = async re => { for (let i = 0; i < 40; i++) { const b = [...document.querySelectorAll("#syncAskBtns button")].find(x => re.test(x.textContent)); if (b) { b.click(); return true; } await wait(100); } return false; };
      const t = wbsData.find(x => x.id === "2.1"), keepName = t.name;
      BackupHistoryManager.createBackupSnapshot("시험지점", "ALL", false); await wait(600);
      GShell.go("tab-merge"); SubTabs.show("merge", "points"); await BackupHistoryManager.renderBackupHistoryTable(); await wait(300);
      const rows = [...document.querySelectorAll("#backupHistoryTableBody tr")];
      o.listed = rows.some(r => /시험지점/.test(r.textContent));
      o.notInBrowser = !(BackupHistoryManager.snapshots || []).some(x => x.actionType === "시험지점");
      t.name = "복원 전 고침"; rebuildAll(); persistChanges(); await SyncManager.save(null, { notify: true }); await wait(900);
      const pts = await FolderBackup.points(), snap = pts.find(x => x.reason === "시험지점");
      o.noPerSave = !pts.some(x => !/_\d{14}_/.test(x.name));
      FolderBackup.restore(snap.name); await wait(400);
      document.getElementById("confirmDialogOkBtn").click(); await wait(1500);
      o.restored = wbsData.find(x => x.id === "2.1").name === keepName;
      o.autoBefore = (await FolderBackup.points()).some(x => x.reason === "복원직전");
      const pd = await root.getDirectoryHandle("projects");
      o.saved = JSON.parse(await (await (await pd.getFileHandle(SaveFolder.fileName())).getFile()).text()).data.wbsData.find(x => x.id === "2.1").name === keepName;
      // ② 지운 프로젝트 되살리기
      const ddir = await (await root.getDirectoryHandle("backups")).getDirectoryHandle("deleted", { create: true }), base = SaveFolder.payload();
      const pdel = Object.assign({}, base, { projectId: "PDEL", projectName: "지운 시험", data: Object.assign({}, base.data, { projectConfig: Object.assign({}, base.data.projectConfig, { projectName: "지운 시험", fileCode: "PDEL" }) }) });
      const dn = "PDEL_지운_시험_deleted_20271201120000.json", dw = await (await ddir.getFileHandle(dn, { create: true })).createWritable(); await dw.write(JSON.stringify(pdel)); await dw.close();
      await FolderBackup.renderExtra();
      o.delRow = !document.getElementById("fbDeletedCard").hidden && document.getElementById("fbDeletedBody").textContent.includes("PDEL_지운_시험");
      await FolderBackup.revive(dn); await wait(300);
      o.revived = ProjectContext.localList().some(p => p.id === "PDEL") && !!(await SaveFolder._fileOf(pd, "PDEL_지운_시험.json"));
      await SaveFolder.moveToDeleted("PDEL"); await SaveFolder.sync();
      o.deletedAgain = !ProjectContext.localList().some(p => p.id === "PDEL");
      for await (const [n] of ddir.entries()) await ddir.removeEntry(n);
      // ③ 작업 공간 전체 백업 → 빈 폴더에 다시 만들기
      const wn = await FolderBackup.makeWorkspace(true);
      const b = JSON.parse(await (await (await (await (await root.getDirectoryHandle("backups")).getDirectoryHandle("workspace")).getFileHandle(wn)).getFile()).text());
      const np = Object.keys(b.files).filter(k => k.startsWith("projects/")).length;
      o.bundle = b.kind === FolderBackup.WS_KIND && !!b.files[SaveFolder.SETTINGS] && np >= 1;
      const nd = await root.getDirectoryHandle("ws3", { create: true }), sdp = window.showDirectoryPicker, rl = AppStore.reload, cs = AuthManager._clearSession;
      window.showDirectoryPicker = async () => nd; AppStore.reload = () => {}; AuthManager._clearSession = () => {};
      const run = FolderBackup.rebuild(b); o.asked = await click(/빈 폴더를 골라/); await run; await wait(800);
      const nf = []; for await (const [n] of (await nd.getDirectoryHandle("projects")).entries()) nf.push(n);
      o.rebuilt = SaveFolder.handle === nd && nf.length === np && !!(await SaveFolder._fileOf(nd, SaveFolder.SETTINGS));
      window.showDirectoryPicker = sdp; AppStore.reload = rl; AuthManager._clearSession = cs;
      SaveFolder.handle = root; SaveFolder._wsOf = null; await SaveFolder._put(root); await SaveFolder.sync();
      await root.removeEntry("ws3", { recursive: true });
      await SyncManager.refresh(null, { skipConfirm: true, silent: true }); await wait(300);
      return o;
    }; return Promise.race([main(), new Promise(r => setTimeout(() => r(Object.assign(o, { timeout: true })), 60000))]); });
    check("Work folder backups: restore points live in backups/ (made by hand or just before a bulk change, none per save) and restore keeps the state before; a deleted project comes back; a workspace backup rebuilds an empty folder",
      fbx.listed && fbx.notInBrowser && fbx.noPerSave && fbx.restored && fbx.autoBefore && fbx.saved && fbx.delRow && fbx.revived && fbx.deletedAgain && fbx.bundle && fbx.asked && fbx.rebuilt, JSON.stringify(fbx));
    // 작업 중 표시 · 취소: 옮기는 중 [취소] → 새 폴더에 만들던 것을 지우고 지금 폴더 그대로 · 파일 머리만 읽어 목록 · 메뉴 위치는 이 브라우저에만
    const ftx = await pm.evaluate(async () => { const o = {}; const main = async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), root = SaveFolder.handle;
      const click = async re => { for (let i = 0; i < 40; i++) { const b = [...document.querySelectorAll("#syncAskBtns button")].find(x => re.test(x.textContent)); if (b) { b.click(); return true; } await wait(100); } return false; };
      const nd = await root.getDirectoryHandle("ws4", { create: true }), wt = SaveFolder._writeText;
      SaveFolder._writeText = async (...a) => { await wait(120); return wt.apply(SaveFolder, a); };   // 느린 폴더처럼
      const run = SaveFolder.switchTo(nd); o.asked = await click(/옮겨 오기/);
      for (let i = 0; i < 100 && !FolderTask.busy(); i++) await wait(20);
      await wait(500);
      o.shown = !document.getElementById("ftOverlay").hidden && /새 작업 폴더/.test(document.querySelector("#ftOverlay .ft-title").textContent);
      document.querySelector("#ftOverlay .ft-cancel").click(); await run; await wait(300);
      SaveFolder._writeText = wt;
      const left = []; for await (const [n] of nd.entries()) left.push(n);
      o.undone = left.length === 0 && SaveFolder.handle === root && !FolderTask.busy() && document.getElementById("ftOverlay").hidden;
      if (!o.undone) o.dbg = { left: left.join(), same: SaveFolder.handle === root, busy: FolderTask.busy(), hid: document.getElementById("ftOverlay").hidden };
      await root.removeEntry("ws4", { recursive: true });
      // 원본 파일 맨 앞의 머리
      const f = await (await (await root.getDirectoryHandle("projects")).getFileHandle(SaveFolder.fileName())).getFile();
      o.head = (await f.slice(0, 200).text()).includes('"iostarHead"') && (await SaveFolder._peek(f)).pid === ProjectContext.current;
      // 메뉴 위치: 프로젝트 자료에 왼쪽 메뉴가 들어 있어도 이 브라우저의 설정(처음은 위쪽)을 따름
      //  예전 설치본이 이 브라우저에 저절로 적어 둔 왼쪽 메뉴도 따르지 않음 — 사람이 고른 것만 기억
      const L = LayoutManager, pos = () => document.body.getAttribute("data-layout"), kept = AppStore.getItem(L.KEYS.layout);
      AppStore.removeItem(L.KEYS.layout); AppStore.setItem("WBS_LAYOUT_TYPE", "sidebar-left"); projectConfig.layoutType = "sidebar-left"; projectConfig.uiDensity = "compact";
      L.init(); o.layout = pos() === "top-nav" && !AppStore.getItem(L.KEYS.layout);
      L.setLayout("sidebar-left", true); L.setLayout("top-nav", false); L.init(); o.layout = o.layout && pos() === "sidebar-left"; L.setLayout("top-nav", true);
      if (!kept) AppStore.removeItem(L.KEYS.layout); AppStore.removeItem("WBS_LAYOUT_TYPE");
      delete projectConfig.layoutType; delete projectConfig.uiDensity;
      return o;
    }; return Promise.race([main(), new Promise(r => setTimeout(() => r(Object.assign(o, { timeout: true })), 60000))]); });
    check("Folder work shows a progress box with [Cancel]; cancelling a move removes what was made in the new folder and keeps the current folder; files start with a small head for fast listing; menu position is per browser (top by default)",
      ftx.asked && ftx.shown && ftx.undone && ftx.head && ftx.layout, JSON.stringify(ftx));
    // 보고용 HTML: 원본에서 만들기 → 파일을 열면 보기 화면만(메모리 저장) → 수정 모드(보고용 암호, PM 권한) → 고친 내용 다운로드 → 원본에서 [받은 파일 반영]
    const rvx = {};
    {
      const ex = await pm.evaluate(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        let got = null; const og = ExcelSync._triggerDownload; ExcelSync._triggerDownload = (b, n) => { got = { b, n }; };
        ReportView.exportHtml(); await wait(500);
        document.getElementById("promptDialogField").value = "보고E2E1"; closePromptDialog(true);
        for (let i = 0; i < 150 && !got; i++) await wait(100);
        ExcelSync._triggerDownload = og;
        const leaf = wbsData.find(t => t.isLeaf);
        return got ? { n: got.n, t: await got.b.text(), leaf: leaf.id, keep: leaf.name } : null;
      });
      rvx.made = !!ex && /_보고용_.+\.html$/.test(ex.n) && ex.t.includes("window.IOSTAR_REPORT") && !ex.t.includes("var I18N_EN") && !ex.t.includes("data-src=\"static/js/core/sample-snapshot.js\"");
      if (ex) {
        const f = path.join(os.tmpdir(), `e2e_report_${process.pid}.html`); fs.writeFileSync(f, ex.t);
        const rc = await browser.newContext({ viewport: { width: 1400, height: 900 } }), rp = await rc.newPage(), errs = [];
        rp.on("pageerror", e => errs.push(e.message));
        await rp.goto("file://" + f); await rp.waitForTimeout(4000);
        Object.assign(rvx, await rp.evaluate(() => ({ view: ReportView.active && AuthManager.getCurrentUser().empNo === "viewer", mem: AppStore._db === null,
          tabs: GShell.allowed("tab-wbs") && GShell.allowed("tab-weekly-report") && !GShell.allowed("tab-master") && !GShell.allowed("tab-notices"),
          noSave: getComputedStyle(document.getElementById("btnHeaderSaveAll")).display === "none", noPwd: !JSON.stringify(window.IOSTAR_REPORT.users).includes("pwdHash") })));
        const ed = await rp.evaluate(async id => {
          const wait = ms => new Promise(r => setTimeout(r, ms));
          ReportView.edit(); await wait(300); document.getElementById("promptDialogField").value = "틀린암호"; closePromptDialog(true); await wait(1500);
          const o = { wrongStays: AuthManager.getCurrentUser().empNo === "viewer" };
          ReportView.edit(); await wait(300); document.getElementById("promptDialogField").value = "보고E2E1"; closePromptDialog(true); await wait(2500);
          o.edit = AuthManager.getCurrentUser().empNo === "report" && Permission.role() === "PM" && GShell.allowed("tab-master") && getComputedStyle(document.getElementById("btnHeaderSaveAll")).display !== "none";
          wbsData.find(t => t.id === id).name = "보고 중 고친 Task"; rebuildAll(); persistChanges();
          await SyncManager.save(null, { notify: true }); await wait(800);
          let got = null; const og = ExcelSync._triggerDownload; ExcelSync._triggerDownload = (b, n) => { got = { b, n }; };
          await ReportView.download(); for (let i = 0; i < 50 && !got; i++) await wait(100); ExcelSync._triggerDownload = og;
          o.file = got ? got.n : ""; o.json = got ? await got.b.text() : "";
          return o;
        }, ex.leaf);
        rvx.wrongStays = ed.wrongStays; rvx.edit = ed.edit; rvx.file = /_보고용수정_\d{8}\.json$/.test(ed.file); rvx.errs = errs.length;
        await rc.close(); fs.unlinkSync(f);
        Object.assign(rvx, await pm.evaluate(async ([txt, id, keep]) => {
          const wait = ms => new Promise(r => setTimeout(r, ms));
          await Exchange.open(new File([txt], "report_change.json")); await wait(500);
          const o = { allPicked: Exchange._ctx.picks.size === Exchange._ctx.subs.length && Exchange._ctx.settings };
          const b = [...document.querySelectorAll("#xchModal button")].find(x => /반영/.test(x.textContent) && x.dataset.btn === "save"); if (b) b.click(); await wait(1500);
          o.applied = wbsData.find(t => t.id === id).name === "보고 중 고친 Task";
          wbsData.find(t => t.id === id).name = keep; rebuildAll(); persistChanges(); await SyncManager.save(null, { notify: false }); await wait(500);
          return o;
        }, [ed.json, ex.leaf, ex.keep]));
      }
    }
    check("Report HTML: one file made in the original opens to view-only screens kept in memory (no passwords inside); the report password opens PM edit mode; downloaded changes apply in the original",
      rvx.made && rvx.view && rvx.mem && rvx.tabs && rvx.noSave && rvx.noPwd && rvx.wrongStays && rvx.edit && rvx.file && rvx.errs === 0 && rvx.allPicked && rvx.applied, JSON.stringify(rvx));
    // 아이디만 로그인: 멤버는 ID 로 바로 시작, 프로젝트 설정 메뉴는 암호를 물음
    await wa.evaluate(() => { AppStore.setItem(AuthManager.STORAGE_POLICY_KEY, "ID_ONLY"); AuthManager.manualLock(); WorkerPick.setRoleFilter("PL"); });
    await wa.waitForTimeout(400);
    const lp = await wa.evaluate(() => getComputedStyle(document.getElementById("inputSecurityPassword")).display);
    await wa.fill("#inputSecurityEmpNo", "wg_a"); await wa.press("#inputSecurityEmpNo", "Enter"); await waitApp(wa);
    const li = await wa.evaluate(() => ({ who: (AuthManager.currentUser || {}).empNo, verified: AuthManager.pwdVerified }));
    // 로그인한 뒤에는 어느 메뉴도 암호를 다시 묻지 않음 (1.9.0 사용자 결정) — 프로젝트 설정도 바로 열림
    await pm.evaluate(() => { AppStore.setItem(AuthManager.STORAGE_POLICY_KEY, "ID_ONLY"); AuthManager.requestTabAccess("tab-master"); });
    const cf = await pm.evaluate(() => ({ active: (document.querySelector(".tab-pane.active") || {}).id, overlay: document.getElementById("securityLockOverlay").style.display }));
    check("ID-only login: a member starts with the ID alone (Enter); after login no menu asks the password again (Project Settings opens directly)",
      lp === "none" && li.who === "wg_a" && !li.verified && cf.active === "tab-master" && cf.overlay === "none", JSON.stringify({ lp, li, cf }));
    await pm.evaluate(() => AppStore.setItem(AuthManager.STORAGE_POLICY_KEY, "STARTUP_ONLY"));
    await wa.evaluate(() => AppStore.setItem(AuthManager.STORAGE_POLICY_KEY, "STARTUP_ONLY"));
    // WBS 가중치: 서브시스템 100 기준 · 상위 변경 시 하위 자동 조정 · 경고색 유지 · 오류 보정 · 서브시스템 가중치로 종합
    } catch (e) { stepError("File exchange · multi-subsystem · ID-only login", e); }
    try {
    console.log("\n[WBS weights and levels]");
    wc = await newPage();
    await wc.goto(web.url); await wc.waitForTimeout(1500);
    const WPW = {};
    await pickWorker(wc, "admin", WPW);
    await enterNewProject(wc, "admin", WPW, "가중치 시험 프로젝트");
    await wc.evaluate(() => {
      projectConfig.wbsWeightMode = "MANUAL";   // 수동 가중치 시험 (SimpleL 기본은 점수 방식)
      Object.assign(projectConfig, { reportDate: "2026-11-15", projectStartDate: "2026-01-01", projectEndDate: "2026-12-31" });   // 처음 값은 올해 — 해가 바뀌어도 같은 시험
      subsystemsMeta = [{ domain: "기본분야", code: "A", name: "A", type: "SDLC", sdlcCode: "SDLC_COMPACT", weight: 70, pm: "" }, { domain: "기본분야", code: "B", name: "B", type: "SDLC", sdlcCode: "SDLC_COMPACT", weight: 30, pm: "" }];
      wbsData = [{ level: 1, system: "A", name: "A", weight: 100 }, { level: 2, system: "A", name: "a1", weight: 60 },
        { level: 3, system: "A", name: "a11", weight: 30, pStart: "2026-11-01", pEnd: "2026-11-10", aProg: 100 }, { level: 3, system: "A", name: "a12", weight: 30, pStart: "2026-11-11", pEnd: "2026-11-30", aProg: 0 },
        { level: 2, system: "A", name: "a2", weight: 40, pStart: "2026-11-01", pEnd: "2026-11-30", aProg: 50 },
        { level: 1, system: "B", name: "B", weight: 100 }, { level: 2, system: "B", name: "b1", weight: 100, pStart: "2026-11-01", pEnd: "2026-11-30", aProg: 0 }];
      rebuildAll(); GShell.go("tab-wbs");
    });
    await wc.waitForTimeout(600);
    const W = () => wc.evaluate(() => { const g = n => wbsData.find(t => t.name === n); return { a1: g("a1").weight, a11: g("a11").weight, a12: g("a12").weight, a2: g("a2").weight,
      warn: document.querySelectorAll("#wbsTableBody input.weight-warn").length, chip: getComputedStyle(document.getElementById("wbsWeightErrChip")).display !== "none",
      A: g("A").aProg, B: g("B").aProg, tot: WBSEngine.weightedProgress(wbsData.filter(t => t.level === 1)).actual }; });
    await wc.evaluate(() => WbsWeight.set(wbsData.findIndex(t => t.name === "a1"), "50"));
    const c1 = await W();
    check("Changing an upper weight rescales its lower Tasks (a1 60→50: a11/a12 25/25); sibling sum ≠ 100 is flagged",
      c1.a11 === 25 && c1.a12 === 25 && c1.warn === 2 && c1.chip, JSON.stringify(c1));
    await wc.evaluate(() => WbsWeight.set(wbsData.findIndex(t => t.name === "a11"), "33.33"));
    await wc.waitForTimeout(1200); await wc.evaluate(async () => { await SyncManager.save(null, { notify: false }); await AppStore.flush(); });
    await wc.reload(); await wc.waitForTimeout(1500); await waitApp(wc); await wc.evaluate(() => GShell.go("tab-wbs")); await wc.waitForTimeout(600);
    const c2 = await W();
    check("Weights keep 1 decimal (33.33→33.3); warning colours stay after saving and reloading", c2.a11 === 33.3 && c2.warn === 4 && c2.chip, JSON.stringify(c2));
    await wc.evaluate(() => WbsWeight.runFix()); await wc.waitForTimeout(400);
    const c3 = await W();
    check("[⚖️ 가중치 오류 보정] splits only the flagged groups by planned days (a1/a2 50/50, a11 10d / a12 20d → 16.7/33.3); no warnings left",
      c3.a1 === 50 && c3.a2 === 50 && c3.a11 === 16.7 && c3.a12 === 33.3 && c3.warn === 0 && !c3.chip, JSON.stringify(c3));
    check("Project total = each subsystem's progress × subsystem weight (A 70 : B 30)", Math.abs(c3.tot - (c3.A * 0.7 + c3.B * 0.3)) <= 0.1, JSON.stringify(c3));
    await wc.evaluate(() => { WbsDetail.open(wbsData.findIndex(t => t.name === "a12")); WbsDetail.run("addChildTask"); }); await wc.waitForTimeout(400);
    const p1 = await wc.evaluate(() => ({ lv: WbsDetail.row().level, name: WbsDetail.row().name }));
    await wc.evaluate(() => { const r = WbsDetail.row(); WbsMove.setLevel(wbsData.indexOf(r), r.level - 1); }); await wc.waitForTimeout(400);
    const p2 = await wc.evaluate(() => ({ lv: WbsDetail.row().level, name: WbsDetail.row().name, max: Math.max(...wbsData.map(t => t.level)) }));
    check("Detail panel: [+ 하위] opens the new child, and the level select moves it back up (follows the Task after renumbering)",
      p1.lv === 4 && /하위 Task/.test(p1.name) && p2.lv === 3 && p2.name === p1.name && p2.max <= 5, JSON.stringify({ p1, p2 }));
    // 단계 매핑: L2 이름을 바꿔도 연결 유지 · 창에서 1:1 확인 · 단계 수가 다르면 같은 수의 유형 추천
    const pm = await wc.evaluate(() => {
      const sys = [...new Set(wbsData.filter(t => t.level === 2).map(t => t.system))].find(s => WBSEngine.phaseMapState(s, wbsData).rows.length);
      const l2 = wbsData.find(t => t.system === sys && t.level === 2), before = WBSEngine.phaseOfL2(l2);
      WbsPhaseMap.open(sys);
      const n = document.querySelectorAll("#pmapBody tr select").length, rows = WBSEngine.phaseMapState(sys, wbsData).rows.length;
      document.querySelectorAll("#pmapBody tr select").forEach((s, i) => { if (!s.value && s.options[i + 1]) { s.value = s.options[i + 1].value; s.dispatchEvent(new Event("change", { bubbles: true })); } });
      WbsPhaseMap.apply();
      l2.name = "이름을 아무렇게나 바꿈";
      const kept = WBSEngine.phaseOfL2(l2) && (!before || WBSEngine.phaseOfL2(l2) === before);
      const st = WBSEngine.phaseMapState(sys, wbsData);
      const extra = WBSEngine.typesFitting(st.rows.concat([{ name: "x" }]), WbsPhaseMap.types()).every(t => t.phases.length === st.rows.length + 1);
      return { sys, n, rows, kept: !!kept, ok: st.ok, extra, modalGone: document.getElementById("wbsPhaseMapModal").style.display === "none" };
    });
    check("Phase mapping: the dialog lists each L2 with a standard-phase choice; after confirming, renaming the L2 keeps its phase; type suggestions have the same phase count",
      pm.n === pm.rows && pm.n > 0 && pm.kept && pm.extra && pm.modalGone, JSON.stringify(pm));
    // [↕ 이동]: 다른 부모 + 몇 번째 (하위 함께, 미리 보기 번호 = 옮긴 뒤 번호), 순서 ▲▼ 는 상자의 Task 를 움직이고 선택이 따라감, L1 · L2 는 못 옮김
    const mv = await wc.evaluate(() => {
      const row = wbsData.find(t => t.level === 3 && t.name === "a11") || wbsData.find(t => t.level === 3);
      const parents = wbsData.filter(t => t.level === 2 && t.system === row.system && !String(row.id).startsWith(t.id + ".")).sort((x, y) => WbsMove._kids(y).length - WbsMove._kids(x).length);
      if (!parents.length) return { none: true };
      const parent = parents[0], kids0 = WbsMove._kids(parent).length, sub = getSubtreeEndIndex(wbsData.indexOf(row)) - wbsData.indexOf(row);
      WbsMove.open(wbsData.indexOf(row));
      document.getElementById("wmbParent").value = parent.id; document.getElementById("wmbPos").value = "1"; WbsMove.preview();
      const prev = document.getElementById("wmbPrev").textContent;
      const lost = parent.isLeaf && parseFloat(parent.aProg) > 0;   // 실적을 넣은 Task 아래로 옮기면 먼저 물어봄
      WbsMove.go();
      const asked = document.getElementById("confirmDialogModal").style.display === "flex"; if (asked) closeConfirmDialog(true);
      const first = WbsMove._kids(parent)[0] === row, id1 = row.id, sel1 = WbsDetail._ref === row;
      const moved = getSubtreeEndIndex(wbsData.indexOf(row)) - wbsData.indexOf(row) === sub;
      WbsMove.close();
      // 다른 Task 를 같은 부모 1번째로 → row 는 2번째, 그다음 row 를 ▲ → 다시 1번째 · 선택이 row 를 따라감
      const other = wbsData.find(t => t.level === 3 && t.system === row.system && t !== row && !String(t.id).startsWith(parent.id + "."));
      let second = false;
      if (other) {
        WbsMove.moveTo(other, parent, 1);
        const wasSecond = WbsMove._kids(parent)[1] === row;
        WbsMove.open(wbsData.indexOf(row)); WbsMove.order(-1);
        second = wasSecond && WbsMove._kids(parent)[0] === row && WbsDetail._ref === row && document.querySelector("#wbsTableBody tr.row-selected")?.getAttribute("data-wbs-id") === String(row.id);
        WbsMove.close();
      }
      const l2 = wbsData.find(t => t.level === 2), refused = WbsMove.check(l2, parent) !== "";
      return { first: first && asked === lost, id1, prev, sel1, moved, second, refused, kids0, asked, lost };
    });
    check("Move box: to another parent at position 1 with its children (preview shows the new ID); ▲▼ move the same Task and the selection follows; L2 cannot move",
      !mv.none && mv.first && mv.prev.includes(mv.id1) && mv.sel1 && mv.moved && mv.second && mv.refused, JSON.stringify(mv));
    const sun = await wc.evaluate(async () => {
      const was = projectConfig.weekStartDay, draw = DashboardChart.renderSCurve, seen = [];
      projectConfig.weekStartDay = 0;
      const rows = SmartMergeCenter.buildConfigRows ? SmartMergeCenter.buildConfigRows() : [{ category: "BASIC", key: "weekStartDay", value: "0" }];
      DashboardChart.renderSCurve = (id, w, d, ws) => { seen.push(ws); };
      SimpleDashboardV2.renderProgress(); await new Promise(r => setTimeout(r, 150));
      DashboardChart.renderSCurve = draw;
      const keep = JSON.stringify(projectConfig); projectConfig.weekStartDay = 3;
      SmartMergeCenter.applyConfigRows(rows.filter(r => r.category === "BASIC")); const back = projectConfig.weekStartDay;
      Object.assign(projectConfig, JSON.parse(keep)); projectConfig.weekStartDay = was;
      return { seen, back };
    });
    check("Week starting on Sunday: S-curve and Excel project file keep Sunday", sun.seen.length === 1 && sun.seen[0] === 0 && sun.back === 0, JSON.stringify(sun));
    const hero = await wc.evaluate(async () => {
      const P = CanvasRenderingContext2D.prototype, was = P.fillText, bars = [];
      P.fillText = function (t, ...a) { if (/^bold/.test(this.font) && /^[\d.]+%$/.test(t)) bars.push(t); return was.call(this, t, ...a); };
      SimpleDashboardV2.renderProgress(); await new Promise(r => setTimeout(r, 150));
      P.fillText = was;
      const q = s => document.querySelector("#tab-progress-v2 " + s).textContent;
      return { rate: q(".hero-rate"), last: bars[0], gap: q(".hero-gap"), head: document.getElementById("tab-progress-v2").textContent + document.getElementById("tab-ops-v2").textContent };
    });
    check("Progress: the S-curve bar of the reference week shows the same rate as the banner; no 'on track' next to 'delayed', no comparison-only wording",
      hero.rate === hero.last && !/지연/.test(hero.gap) && !/비교용|🆕/.test(hero.head), JSON.stringify({ ...hero, head: 0 }));
    // 지연 건수: 진척 현황 = WBS 상태 — 기준값 바로 아래(4%p)는 지연이 아니고, 기준값을 바꾸면 두 화면이 함께 바뀜
    const late = await wc.evaluate(() => {
      const t = wbsData.find(x => x.isLeaf && x.pProg >= 20 && x.pProg < 100 && x.pEnd > projectConfig.reportDate);
      const was = { a: t.aProg, g: projectConfig.delayGap }, ref = projectConfig.reportDate;
      const at = (a, g) => {
        t.aProg = a; projectConfig.delayGap = g; WBSEngine.applyStatus(wbsData, ref); SimpleDashboardV2.renderProgress();
        const seg = [...document.querySelectorAll("#tab-progress-v2 .ops-line-seg")].find(e => /지연 Task/.test(e.textContent));
        return { one: SimpleDashboardV2._isWbsDelayed(t, ref), dash: +seg.querySelector("b").textContent, wbs: wbsData.filter(x => x.isLeaf && x.status === "지연").length };
      };
      const out = [at(t.pProg - 4, 5), at(t.pProg - 5, 5), at(t.pProg - 5, 10)];
      t.aProg = was.a; projectConfig.delayGap = was.g; WBSEngine.applyStatus(wbsData, ref); SimpleDashboardV2.renderProgress();
      return out;
    });
    check("Progress: the delayed Task count is the WBS count and follows the delay gap setting (4%p is not delayed at 5%p)",
      late.every(x => x.dash === x.wbs) && !late[0].one && late[1].one && !late[2].one, JSON.stringify(late));
    // 처리 중 오류는 조용히 넘어가지 않음: 버튼(기다리는 작업 · 바로 실행) · 확인 창 뒤 작업 · 손상된 파일 · 보고서
    const said = await wc.evaluate(async () => {
      const real = window.showToast, out = {}, wait = ms => new Promise(r => setTimeout(r, ms));
      let got = [];
      window.showToast = (m, k) => got.push(`${k || ""}|${m}`);
      const step = async (name, fn) => { got = []; await fn(); await wait(80); out[name] = got.join(" / "); };
      const b = document.createElement("button"); document.body.appendChild(b);
      window._E2eFail = { later: async () => { throw new Error("E2E-later"); }, now: () => { throw new Error("E2E-now"); }, cancel: async () => { throw new DOMException("x", "AbortError"); } };
      for (const n of ["later", "now", "cancel"]) await step(n, async () => { b.className = ""; b.setAttribute("data-click", `_E2eFail.${n}`); b.click(); await wait(950); });
      b.remove(); delete window._E2eFail;
      await step("confirm", async () => { openConfirmDialog("E2E", async () => { throw new Error("E2E-confirm"); }, { ok: "적용" }); closeConfirmDialog(true); });
      await step("file", () => SimpleMode.importProjectJsonFiles([new File(["{broken"], "damaged.json")]));
      const ex = MergeTable.extract, k = MergeTable.ITEMS[1].k;
      MergeTable.extract = () => { throw new Error("E2E-extract"); };
      await step("merge", async () => { MergeTable._src = { file: { name: "part.xlsx" }, parsed: {}, keys: [k], opts: {}, src: {}, fileScope: "" }; MergeTable._renderPlan("ALL"); });
      MergeTable.extract = ex;
      window.showToast = real;
      return out;
    });
    check("Errors are shown, not swallowed: async / sync button, confirm action, damaged file, unreadable sheet (a cancel stays quiet)",
      /^error\|.*E2E-later$/.test(said.later) && /^error\|.*E2E-now$/.test(said.now) && said.cancel === "" && /^error\|.*E2E-confirm$/.test(said.confirm) && /damaged\.json/.test(said.file) && /^error\|.*part\.xlsx/.test(said.merge), JSON.stringify(said));
    const fx = await wc.evaluate(() => {
      const o = {}, real = window.showToast, msgs = [], keep = { m: meetingsData, dirty: SyncManager.onDataChanged };
            window.showToast = (t, k) => msgs.push(k + "|" + t); SyncManager.onDataChanged = () => {};
      try {
        meetingsData = [{ id: "MTG-20261118-01" }, { id: "MTG-20261118-03" }, { id: "MTG-20261119-09" }]; o.mtg = MeetingManager.nextMeetingId("2026-11-18");
        meetingsData = [{ id: "M", system: "A", actionItems: [{ id: IdRules.next("act", "A", []) }] }]; const a1 = meetingsData[0].actionItems[0].id, a2 = buildNextEntityId("act", "A");
        meetingsData[0].actionItems = [{ id: a2 }]; o.act = [a1, a2].indexOf(buildNextEntityId("act", "A")) === -1;   // 하나 지운 뒤에도 겹치지 않음
        HomeScreenManager.landingTab(); o.landing = HomeScreenManager.landingTab();
        const user = AuthManager.currentUser, cfg = JSON.stringify(projectConfig), w0 = JSON.stringify(wbsData);
        AuthManager.currentUser = Object.assign({}, user, { role: "VIEWER", baseRole: "VIEWER" }); msgs.length = 0;
        WbsWeight.set(wbsData.findIndex(t => t.level === 3), "77"); o.viewer = JSON.stringify(wbsData) === w0 && msgs.length === 1;
        AuthManager.currentUser = user;
      } finally { window.showToast = real; SyncManager.onDataChanged = keep.dirty; meetingsData = keep.m; }
      return o;
    });
    check("Meeting numbers never repeat after a delete, a viewer cannot change weights, first screen follows the permission table",
      fx.mtg.startsWith("MTG-20261118-04-") && fx.act && fx.landing === "tab-progress-v2" && fx.viewer, JSON.stringify(fx));
    // 실적 일괄 반영 규칙 · 일정 역전 색 · 단계별 조회 · 판정 기준
    console.log("\n[Actual apply rules, stage filter, judgement rules]");
    await wc.evaluate(() => {
      WbsDetail.close();
      projectConfig.reportDate = "2026-11-18"; projectConfig.weekStartDay = 1;   // 기준 주차 11-16(월) ~ 11-22
      subsystemsMeta = [{ domain: "기본분야", code: "A", name: "A", type: "SDLC", sdlcCode: "SDLC_WATERFALL", weight: 100, pm: "" }];
      wbsData = [{ level: 1, system: "A", name: "A 구축", weight: 100 },
        { level: 2, system: "A", name: "분석", weight: 50 },
        { level: 3, system: "A", name: "t1", weight: 25, pStart: "2026-11-02", pEnd: "2026-11-10" },
        { level: 3, system: "A", name: "t2", weight: 25, pStart: "2026-11-17", pEnd: "2026-11-19" },
        { level: 2, system: "A", name: "설계", weight: 50 },
        { level: 3, system: "A", name: "t3", weight: 20, pStart: "2026-11-10", pEnd: "2026-11-17" },
        { level: 3, system: "A", name: "t4", weight: 15, pStart: "2026-11-25", pEnd: "2026-11-30" },
        { level: 3, system: "A", name: "t5", weight: 15, pStart: "2026-11-01", pEnd: "2026-11-12", aStart: "2026-11-20" }];
      rebuildAll(); GShell.go("tab-wbs");
      const f = document.getElementById("wbsSubsystemFilter"); if (f) f.value = "ALL";
    });
    await wc.waitForTimeout(800);
    await wc.evaluate(() => fillActualFromPlan(false));
    await wc.waitForTimeout(500);
    const ap = await wc.evaluate(() => { const g = n => { const t = wbsData.find(x => x.name === n); return [t.aProg, t.aStart || "", t.aEnd || ""].join("|"); };
      return { t1: g("t1"), t2: g("t2"), t3: g("t3"), t4: g("t4"), t5: g("t5"), rev: document.querySelectorAll("#wbsTableBody input.date-reversed").length }; });
    check("Bulk actual apply: every Task with plan > 0; blank actual dates = the report date",
      ap.t1 === "100|2026-11-18|2026-11-18" && ap.t2 === "66.7|2026-11-18|" && ap.t3 === "100|2026-11-18|2026-11-18" && /^0?\|\|$/.test(ap.t4), JSON.stringify(ap));
    check("Existing actual dates are kept; a start later than the end is coloured as reversed", ap.t5 === "100|2026-11-20|2026-11-18" && ap.rev === 2, JSON.stringify(ap));
    const chips = await wc.evaluate(() => {
      wbsData.find(t => t.name === "t4").pStart = "2026-11-28";   // 토요일 → 휴일
      wbsData.find(t => t.name === "t3").weight = 25;              // 가중치 합 오류
      rebuildAll();
      const c = id => { const e = document.getElementById(id); return getComputedStyle(e).display === "none" ? "" : e.textContent; };
      const col = sel => { const e = document.querySelector(sel); return e ? getComputedStyle(e).borderTopColor : ""; };
      const g = document.getElementById("wbsErrGroup");
      return { grp: getComputedStyle(g).display !== "none" && !g.closest("div[style*='margin-left: auto']") && !!g.closest(".filter-item"), w: c("wbsWeightErrChip"), h: c("wbsHolidayErrChip"), d: c("wbsDateErrChip"), banner: !!document.querySelector(".holiday-alert-banner"),
        same: new Set([col("#wbsTableBody input.weight-warn"), col("#wbsTableBody input.holiday-date-highlight"), col("#wbsTableBody input.date-reversed")]).size };
    });
    check("WBS errors: one colour; counts in their own 오류 group apart from the buttons; no schedule notice banner",
      /가중치 \d+건/.test(chips.w) && chips.h === "휴일 2건" && chips.d === "날짜 1건" && chips.grp && !chips.banner && chips.same === 1, JSON.stringify(chips));
    await wc.selectOption("#wbsPhaseFilter", "설계"); await wc.waitForTimeout(300);
    const ph = await wc.evaluate(() => ({ opts: [...document.querySelectorAll("#wbsPhaseFilter option")].map(o => o.value).join(), rows: [...document.querySelectorAll("#wbsTableBody tr[data-wbs-id]")].map(r => wbsData.find(t => t.id === r.getAttribute("data-wbs-id")).name).join() }));
    await wc.selectOption("#wbsPhaseFilter", "ALL"); await wc.waitForTimeout(200);
    check("WBS stage filter (top of the filters) shows only that stage's Tasks with their upper Tasks", ph.opts.startsWith("ALL,분석,설계") && ph.rows === "A 구축,설계,t3,t4,t5", JSON.stringify(ph));
    const jr = await wc.evaluate(() => {
      const st = (p, a, pEnd) => WBSEngine.getTaskStatus({ pProg: p, aProg: a, pStart: "2026-09-01", pEnd }, "2026-11-18").label;
      const r = { gap3: st(50, 49.1, "2026-12-01"), gap5: st(50, 49, "2026-12-01"), overdue: st(100, 97, "2026-11-10") };
      projectConfig.delayGap = 0.5; r.gap3b = st(50, 49.1, "2026-12-01"); delete projectConfig.delayGap;
      const W = (t) => WeeklyReportManager.isTaskInWeek(Object.assign({ isLeaf: true }, t), "2026-11-16", "2026-11-22");
      r.wk = [W({ pStart: "2026-11-20", pEnd: "2026-11-30" }), W({ pStart: "2026-10-01", pEnd: "2026-12-31", aStart: "2026-10-01" }), W({ pStart: "2026-12-01", pEnd: "2026-12-05" }), W({ pStart: "2026-10-01", pEnd: "2026-10-05", aEnd: "2026-10-05", aProg: 100 })].join();
      r.due = CheckList.DUE_DAYS; projectConfig.dueDays = 14; r.due2 = CheckList.DUE_DAYS; delete projectConfig.dueDays;
      return r;
    });
    const od = await wc.evaluate(() => {
      const old = { level: 3, system: "A", name: "오래 밀린 일", id: "9.9.9", isLeaf: true, pStart: "2026-09-01", pEnd: "2026-09-10", pProg: 100, aProg: 20, weight: 0 };
      wbsData.push(old);
      try {
        const rep = WeeklyReportManager.buildReport(WeeklyReportManager.findWeekForDate("2026-11-18"), "SYS", "A");
        const it = (rep.currentWeekTasks || []).find(x => x.wbsId === "9.9.9");
        return it ? { status: it.status, detail: it.detail } : null;
      } finally { wbsData.splice(wbsData.indexOf(old), 1); }
    });
    check("Weekly report: a long-overdue unfinished Task is listed this week as 지연 with days overdue",
      !!od && od.status === "지연" && /계획종료 2026-09-10/.test(od.detail) && /일 경과/.test(od.detail), JSON.stringify(od));
    check("Status: delayed when actual trails plan by ≥ the set gap (default 1%p) or the plan end has passed; this-week list and due-days follow the settings",
      jr.gap3 !== "지연" && jr.gap5 === "지연" && jr.overdue === "지연" && jr.gap3b === "지연" && jr.wk === "true,true,false,false" && jr.due === 7 && jr.due2 === 14, JSON.stringify(jr));
    // 메뉴 · 첫 화면 · 영어 화면 · VOC 구분 · 샘플 프로젝트
    console.log("\n[Menus, English UI, VOC type, sample project]");
    const mn = await wc.evaluate(() => ({ groups: [...document.querySelectorAll(".g-group")].map(g => g.textContent.replace(/\d+$/, "").trim()).join("|"), land: HomeScreenManager.landingTab(),
      mw: !!document.querySelector("#tab-mywork #homeTodoContainer") && !!document.querySelector("#tab-mywork #mwBody"), sw: !!document.querySelector(".home-style-switch") }));
    check("Menus: 내 업무 · 현황 · 일정 · 요구관리 · 테스트·패치 · 회의·보고 · 관리; admin lands on 현황 (progress); My Work holds check list + own Tasks",
      mn.groups === "내 업무|현황|일정|요구관리|테스트·패치|회의·보고|관리" && mn.land === "tab-progress-v2" && mn.mw && !mn.sw, JSON.stringify(mn));
    const mwt = await wc.evaluate(async () => { GShell.go("tab-mywork"); await new Promise(r => setTimeout(r, 400));
      const b = document.getElementById("mwBody"); return { week: !!b.querySelector(".mw-week"), first: (b.querySelector(".mw-week-item b") || {}).textContent || "", links: b.querySelectorAll("a[data-click='GShell.go']").length }; });
    check("My Work (admin): one-line weekly report status starting with the overall report, no count-only link table", mwt.week && mwt.first === "종합" && mwt.links === 0, JSON.stringify(mwt));
    const thm = await wc.evaluate(() => { const keep = projectConfig.uiTheme; DataRegistry.set("theme", "pop"); delete projectConfig.uiTheme; ThemeScope.apply();
      const r = { noOwn: document.body.dataset.theme, saved: DataRegistry.get("theme") }; if (keep) projectConfig.uiTheme = keep; ThemeScope.apply(); return r; });
    check("A project without its own theme uses the default theme (an old saved Pop is not applied to new or uploaded projects)", thm.noOwn === "light" && thm.saved === "light", JSON.stringify(thm));
    await wc.evaluate(() => { vocData = [{ id: "VOC-1", system: "A", title: "v", status: "진행전", judge: "미판정" }, { id: "VOC-2", system: "A", title: "b", status: "진행전", judge: "오류" }];
      GShell.go("tab-voc"); });
    await wc.selectOption("#vocJudgeFilter", "오류"); await wc.waitForTimeout(300);
    const vt = await wc.evaluate(() => ({ rows: document.querySelectorAll("#vocTableBody tr:not(.gp-new-row)").length, st: vocData[1].status, judge: vocData[1].judge, old: vocData[0].judge,
      heads: document.querySelectorAll("#vocTable thead th").length, cells: (document.querySelector("#vocTableBody tr") || { children: [] }).children.length }));
    await wc.selectOption("#vocJudgeFilter", "ALL");
    check("VOC 판정 filter shows only that judgement; header and row cells from one column list",
      vt.rows === 1 && vt.st === "진행전" && vt.judge === "오류" && vt.old === "미판정" && vt.heads === vt.cells, JSON.stringify(vt));
    await wc.evaluate(() => TestKit.addSample()); await wc.waitForTimeout(1200);
    const sp = await wc.evaluate(() => { const p = ProjectContext.localList().find(x => /샘플/.test(x.name)); const st = p ? LocalBackend._read(p.id) : null;
      return { has: !!p, wbs: st ? (st.wbsData || []).length : 0, members: p ? ProjectTransfer._usersOf(p.id, ProjectContext.allUsers).length : 0 }; });
    check("sample data adds a separate sample project with its members (no reload needed)", sp.has && sp.wbs > 20 && sp.members >= 8, JSON.stringify(sp));
    const th = await wc.evaluate(() => {
      const r = { opts: [...document.querySelectorAll("#cfgThemeSelect option")].map(o => o.value).join(","), def: defaultTheme(),
        legacy: ["green", "navy", "classic", "brown", "mocha", "graphite", "urban-slate", "electric", "no-such-theme"].map(normalizeTheme).join(",") };
      changeTheme("navy");
      r.body = document.body.getAttribute("data-theme");
      r.chart = ChartTheme.get().actual;
      r.logo = getComputedStyle(document.querySelector(".brand-logo")).content || "";
      changeTheme("dark"); r.chartDark = ChartTheme.get().actual; r.logoDark = getComputedStyle(document.querySelector(".brand-logo")).content || "";
      changeTheme("light");
      const btn = [...document.querySelectorAll("button")].find(b => b.offsetParent && b.querySelector("svg.iostar-ico"));
      r.icons = document.querySelectorAll("svg.iostar-ico").length;
      r.btnEmoji = btn ? /[\u{1F300}-\u{1FAFF}]/u.test(btn.textContent) : true;
      return r;
    });
    check("Themes: 3 (Light default · Dark · Pop); saved values light · dark · pop; old values (Urban Slate · Walnut · Navy · Classic · unknown) map to Light, Electric to Pop; logo · chart colours follow the theme; emoji drawn as line icons",
      th.opts === "light,dark,pop" && th.def === "light" && th.legacy === "light,light,light,light,light,dark,light,pop,light"
      && th.body === "light" && th.chart && th.chart !== th.chartDark && /iostar_mono/.test(th.logo) && !/iostar_mono/.test(th.logoDark) && th.icons > 20 && !th.btnEmoji, JSON.stringify(th));
    // 선택된 서브메뉴 (표준: 칸 없이 글자 + 밑줄 — 1단의 채운 칸과 모양이 다르게) — 예전에 패치 때마다 검은 바탕으로 되돌아가던 것
    //  + 화면 옮길 때 미저장 건수 비교는 한 번 · 화면 배치를 강제로 다시 계산하지 않음 (큰 WBS 에서 1초 가까이 멈추던 것)
    const menu = await wc.evaluate(async () => {
      const out = {};
      GShell.go("tab-wbs");
      for (const t of ["light", "dark", "pop"]) {
        changeTheme(t); await new Promise(r => setTimeout(r, 60));
        const a = document.querySelector(".g-sub.active"), cs = a && getComputedStyle(a);
        out[t] = { bg: cs ? cs.backgroundColor : "none", line: cs ? /inset/.test(cs.boxShadow) : false };
      }
      changeTheme("light");
      let n = 0; const d = SyncManager.diff; SyncManager.diff = function (...x) { n++; return d.apply(this, x); };
      SyncUI.refreshIndicators(); SyncManager.diff = d; out.diffCalls = n;
      return out;
    });
    check("Selected sub-menu: no fill + underline in every theme (top menu = filled box, so the two levels differ in shape); save indicators compare data once per refresh",
      ["light", "dark", "pop"].every(t => menu[t].bg === "rgba(0, 0, 0, 0)" && menu[t].line) && menu.diffCalls === 1, JSON.stringify(menu));
    // 전체 데이터 엑셀: 내보낸 파일을 그대로 다시 올릴 수 있어야 함 (결함 시트가 있으면 읽기가 멈추던 것)
    const xl = await wc.evaluate(async () => {
      const keepDef = DataRegistry.get("defectData") || [];
      DataRegistry.set("defectData", keepDef.concat([{ id: "DEF-E2E-001", title: "엑셀 왕복 시험 결함", system: (wbsData[0] || {}).system || "" }]));
      const before = { wbs: wbsData.length, req: reqMasterData.length, voc: vocData.length, def: (DataRegistry.get("defectData") || []).length };
      const conf = () => JSON.stringify([projectConfig.customSdlcTypes, WBSEngine.getActiveSdlcList().map(x => x.code), projectConfig.reqSdlcPhases, projectConfig.activeReqPreset, projectConfig.delayGap, standardDeliverablesMeta, subsystemsMeta.map(x => [x.name, x._uid, x.sdlcCode, x.weight])]), conf0 = conf();
      let blob = null; const td = ExcelSync._triggerDownload; ExcelSync._triggerDownload = b => { blob = b; };
      try { ExcelSync._triggerDownload(ExcelSync._buildXlsxBlob(SmartMergeCenter.buildPackageSheets())); } finally { ExcelSync._triggerDownload = td; }
      const raw = blob.size; blob = await ZipPack.compress(blob);   // 내려받을 때와 같은 압축 파일로 다시 올림
      const toasts = []; const st = window.showToast; window.showToast = m => { toasts.push(String(m)); };
      try { await ExcelSync.importMasterWorkbook(new File([blob], "all.xlsx")); } finally { window.showToast = st; }
      const after = { wbs: wbsData.length, req: reqMasterData.length, voc: vocData.length, def: (DataRegistry.get("defectData") || []).length };
      DataRegistry.set("defectData", keepDef);
      return { before, after, conf: conf() === conf0, err: toasts.filter(t => /오류|찾지 못/.test(t)), raw, packed: blob.size };
    });
    check("Whole-data Excel: the exported workbook (with the test-defects sheet, compressed as downloaded) uploads again with the same row counts and leaves the project settings (unused SDLC types, phase keys) as they were",
      !xl.err.length && xl.conf && JSON.stringify(xl.before) === JSON.stringify(xl.after) && xl.before.wbs > 0 && xl.before.def > 0 && xl.packed < xl.raw / 3, JSON.stringify(xl));
    // 엑셀 왕복: 자료를 받아 그대로(또는 열 하나를 지우고) 올려도 사라지거나 바뀌는 칸이 없음 · 압축된 PPT 양식 읽기 · 회의 일정 엑셀
    const rt = await wc.evaluate(async () => {
      const kinds = ["wbs", "req", "voc", "defects", "patch", "dep"], keep = {}, bad = [], cfg0 = JSON.stringify(projectConfig);
      kinds.forEach(k => { keep[k] = JSON.stringify(DataRegistry.get(DataSets.io(k).data)); });
      const S = JSON.parse(JSON.stringify(WATERFALL_MANUFACTURING_SAMPLE_SNAPSHOT)), subs = JSON.stringify(subsystemsMeta), td = ExcelSync._triggerDownload, quiet = ["saveMigrated", "saveSettingsQuiet"].map(k => [k, SyncManager[k]]);
      quiet.forEach(([k]) => { SyncManager[k] = async () => {}; });   // 시험용 자료가 조용히 저장되지 않게
      const val = v => (v === undefined || v === null || (Array.isArray(v) && !v.length) ? "" : JSON.stringify(v));
      const read = async sheet => { const f = await ZipPack.compress(ExcelSync._buildXlsxBlob([sheet])); return { sheets: await ExcelSync._parseXlsxBuffer(await f.arrayBuffer()) }; };
      subsystemsMeta = S.subsystemsMeta; subsystemsMeta[1].weight = 0; projectConfig.milestones = S.projectConfig.milestones;
      const ms0 = JSON.stringify(projectConfig.milestones);
      kinds.forEach(k => DataRegistry.set(DataSets.io(k).data, S[DataSets.io(k).data]));
      rebuildAll();
      for (const k of kinds) {
        const key = DataSets.io(k).data, before = JSON.stringify(DataRegistry.get(key));
        for (const drop of [-1, 2, 4, 6]) {
          const sheet = MergeTable.sheetFor(k, "ALL"), label = drop < 0 ? "" : sheet.rows[0].cells[drop];
          if (drop >= 0) sheet.rows.forEach(r => r.cells.splice(drop, 1));
          MergeTable.apply([{ k, rows: MergeTable.extract(await read(sheet), k, true), scope: "ALL" }], false);
          const a = JSON.parse(before), b = DataRegistry.get(key);
          if (a.length !== b.length) bad.push(`${k} rows ${a.length} -> ${b.length}`);
          a.forEach((x, i) => Object.keys(x).forEach(f => { if (val(x[f]) !== val((b[i] || {})[f]) && f !== "origin" && bad.length < 8) bad.push(`${k}${label ? ` without [${label}]` : ""} ${x.id}.${f}: ${val(x[f])} -> ${val((b[i] || {})[f])}`); }));
          DataRegistry.set(key, JSON.parse(before));
        }
      }
      for (const k of ["config", "subsystems"]) MergeTable.apply([{ k, rows: MergeTable.extract(await read(MergeTable.sheetFor(k, "ALL")), k, true), scope: "ALL" }], false);
      const zero = subsystemsMeta[1].weight, msNow = JSON.stringify(projectConfig.milestones.map(({ _uid, ...m }) => m)), ms = msNow === ms0;
      const tpl = await ZipPack.compress(await DeckTemplate.buildDefaultTemplateBlob()), pptKeys = await PptxTemplate.inspectKeys(await tpl.arrayBuffer());
      let mtg = null; ExcelSync._triggerDownload = b => { mtg = b; };
      try { MeetingManager.exportScheduleListExcel(); } catch (e) { bad.push(e.message); } finally { ExcelSync._triggerDownload = td; }
      kinds.forEach(k => DataRegistry.set(DataSets.io(k).data, JSON.parse(keep[k])));
      subsystemsMeta = JSON.parse(subs); projectConfig = JSON.parse(cfg0); rebuildAll(); await new Promise(r => setTimeout(r, 50)); Migrate.pending.clear(); quiet.forEach(([k, f]) => { SyncManager[k] = f; });
      return { bad, zero, ms: ms || [ms0, msNow], ppt: pptKeys.length || pptKeys.size, mtg: !!mtg && mtg.size > 1000 };
    });
    check("Excel round trip: every list keeps every value, also when a column is missing in the file; weight 0 and milestones stay; a compressed PPT template and the meeting list export work",
      !rt.bad.length && rt.zero === 0 && rt.ms && rt.ppt > 10 && rt.mtg, JSON.stringify(rt));
    // 브라우저 저장소에 쓰지 못한 저장: 「저장됨」으로 보이지 않고, 기다리는 쪽이 멈추지 않으며, 다시 저장하면 놓친 것까지 쓰임
    const wf = await wc.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(() => r("timeout"), ms)), flush = () => Promise.race([AppStore.flush(), wait(3000)]);
      const put = IDBObjectStore.prototype.put, key = LocalBackend._kkey(ProjectContext.current, "projectConfig"), old = projectConfig.projectName;
      const read = k => new Promise(r => { const q = AppStore._db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => r(String(q.result)); });
      await flush(); await SyncManager.save(["projectConfig"], { notify: false });
      IDBObjectStore.prototype.put = function (v, k) { return this.add(v, k); };   // 이미 있는 열쇠라 요청이 실패하고 쓰기 전체가 취소됨
      projectConfig.projectName = "쓰기 실패 시험"; Partition.touch();
      const r1 = await SyncManager.save(["projectConfig"], { notify: false }), dirty1 = SyncManager.isDirty(["projectConfig"]), f1 = await flush(), p1 = AppStore._pending;
      AppStore.setItem("t_flush", "1");
      IDBObjectStore.prototype.put = function () { throw new Error("mid"); }; AppStore.setItem("t_flush2", "1"); const f2 = await flush();
      IDBObjectStore.prototype.put = put;
      const db1 = (await read(key)).includes("쓰기 실패 시험"), r2 = await SyncManager.save(["projectConfig"], { notify: false }), f3 = await flush(), dirty2 = SyncManager.isDirty(["projectConfig"]);
      const db2 = (await read(key)).includes("쓰기 실패 시험"), late = await read("t_flush2");
      AppStore.setItem("t_flush", "x".repeat(3e6)); const during = AppStore._pending; await flush(); const stored = (await read("t_flush")).length;
      ["t_flush", "t_flush2"].forEach(k => AppStore.removeItem(k));
      projectConfig.projectName = old; Partition.touch(); await SyncManager.save(["projectConfig"], { notify: false });
      return { r1: r1.ok, dirty1, f1, p1, f2, db1, r2: r2.ok, f3, dirty2, db2, late, during, stored, end: AppStore._pending };
    });
    check("A failed browser write is reported as not saved, never blocks waiting (project switch, reload), and the next save writes what was missed",
      wf.r1 === false && wf.dirty1 && wf.f1 === false && wf.p1 === 0 && wf.f2 === false && !wf.db1 && wf.r2 && wf.f3 === true && !wf.dirty2 && wf.db2 && wf.late === "1" && wf.during === 1 && wf.stored === 3e6 && wf.end === 0, JSON.stringify(wf));
    // 큰 프로젝트 (WBS 약 1,000줄 — 현장 소규모 규모): 보이는 줄만 그리기 · 편집할 때만 입력칸 · 화면 전환 속도
    //  자료는 이 화면에서만 늘렸다가 되돌림 (저장하지 않음)
    const bigSet = await wc.evaluate(async () => {
      const S = x => JSON.parse(JSON.stringify(x));
      window.__keepWbs = wbsData; window.__dirty0 = SyncManager.dirtyCount();
      const grown = wbsData.slice(); let k = 0;
      while (grown.length < 1000) window.__keepWbs.forEach(r => { const c = S(r); c._uid = (r._uid || "u") + "_big" + (++k); grown.push(c); });
      DataRegistry.set("wbsData", grown);
      WBSEngine.sortAndAutoNumber(wbsData); WBSEngine.markLeafNodes(wbsData); WBSEngine.rollup(wbsData);
      ScreenRender._stale.add("tab-wbs"); changeTheme("light");
      return wbsData.length;
    });
    const cdp = await wc.context().newCDPSession(wc);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });   // 사무용 노트북 수준
    // 배포본은 eval 이 막혀 있으므로 동작을 이름으로 (화면 이동 · 테마)
    const timeTo = async what => wc.evaluate(async what => { const t0 = performance.now(); if (what.startsWith("tab-")) GShell.go(what); else changeTheme(what); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const ms = performance.now() - t0; await new Promise(r => setTimeout(r, 900)); return Math.round(ms); }, what);
    const speed = {};
    speed.wbs = await timeTo("tab-wbs"); speed.gantt = await timeTo("tab-gantt"); speed.req = await timeTo("tab-req");
    speed.wbs2 = await timeTo("tab-wbs"); speed.theme = await timeTo("dark"); speed.mywork = await timeTo("tab-mywork"); speed.gantt2 = await timeTo("tab-gantt");
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    // 입력하던 칸이 스크롤로 화면 밖에 나가도 입력한 값은 저장 (다시 그리기 전에 확정)
    await wc.evaluate(async () => { GShell.go("tab-wbs"); changeTheme("light"); await new Promise(x => setTimeout(x, 300)); const box = document.getElementById("wbsTable").closest(".table-container"); box.scrollTop = box.scrollHeight / 2; await new Promise(x => setTimeout(x, 300)); });   // 가운데 = 늘린 복사본 줄 (원래 자료는 건드리지 않음)
    // 화면 가운데 보이는 줄의 Task 이름 칸 (그려 둔 여유 줄은 화면 밖이라 누르면 스크롤이 움직임)
    const typeId = await wc.evaluate(() => { const b = document.getElementById("wbsTable").closest(".table-container").getBoundingClientRect(); const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); const tr = el && el.closest("tr[data-wbs-id]"); return tr ? tr.dataset.wbsId : ""; });
    const typeCell = wc.locator(`#wbsTableBody tr[data-wbs-id="${typeId}"] .lz-ed.wbs-in-name[data-ed]`);
    await typeCell.click(); await wc.keyboard.press("Control+A"); await wc.keyboard.type("TYPED-THEN-SCROLLED");
    const typed = await wc.evaluate(async id => { const box = document.getElementById("wbsTable").closest(".table-container"); box.scrollTop += 3000; await new Promise(x => setTimeout(x, 400)); return (wbsData.find(t => t.id === id) || {}).name; }, typeId);
    check("Large WBS: text typed in a cell is kept when the row scrolls out of view", typed === "TYPED-THEN-SCROLLED", String(typed));
    // 표 끝에서 휠을 더 굴려도 위 필터 줄 · 표 머리줄이 움직이지 않음 (표 상자만 스크롤 — 바깥 스크롤 칸이 없어야 함), Gantt 도 같음
    const still = await wc.evaluate(async () => {
      const wait = ms => new Promise(x => setTimeout(x, ms)), top = s => Math.round(document.querySelector(s).getBoundingClientRect().top * 10) / 10, o = {};
      GShell.go("tab-wbs"); await wait(300);
      const box = document.getElementById("wbsTable").closest(".table-container"), pane = document.querySelector("#tab-wbs > .pane-body");
      box.scrollTop = 0; await wait(200); const a = [top("#tab-wbs .filter-toolbar"), top("#wbsTable thead th")];
      box.scrollTop = box.scrollHeight; pane.scrollTop = 9999; await wait(300); const b = [top("#tab-wbs .filter-toolbar"), top("#wbsTable thead th")];
      o.wbs = JSON.stringify(a) === JSON.stringify(b) && pane.scrollHeight <= pane.clientHeight; o.at = [a, b];
      GShell.go("tab-gantt"); await wait(300); const g = document.querySelector("#tab-gantt > .pane-body"); o.gantt = g.scrollHeight <= g.clientHeight; o.g = [g.scrollHeight, g.clientHeight];
      return o;
    });
    check("WBS / Gantt: only the table scrolls, the filter row and table header above do not move", still.wbs && still.gantt, JSON.stringify(still));
    const vs = await wc.evaluate(async () => {
      const r = { n: wbsData.length };
      GShell.go("tab-wbs"); changeTheme("light"); await new Promise(x => setTimeout(x, 300));
      const box = document.getElementById("wbsTable").closest(".table-container"), rows = () => document.querySelectorAll("#wbsTableBody tr[data-wbs-id]").length;
      r.on = WbsVirtual.on; r.top = rows(); box.scrollTop = box.scrollHeight; await new Promise(x => setTimeout(x, 300)); r.bottom = rows();
      const last = [...document.querySelectorAll("#wbsTableBody tr[data-wbs-id]")].pop(); r.lastOk = !!last && last.dataset.wbsId === WbsVirtual.items[WbsVirtual.items.length - 1].row.id;
      r.inputs = document.querySelectorAll("#wbsTableBody input").length;
      const sp = document.querySelector("#wbsTableBody .lz-ed.wbs-in-name[data-ed]"); const id = sp.closest("tr").dataset.wbsId;
      sp.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      const inp = document.activeElement; r.swap = inp.tagName === "INPUT"; inp.value = "BIG-EDIT"; inp.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise(x => setTimeout(x, 300)); r.saved = (wbsData.find(t => t.id === id) || {}).name === "BIG-EDIT";
      const far = WbsVirtual.items[600]; box.scrollTop = 0; await new Promise(x => setTimeout(x, 200)); WbsDetail.open(far.idx); await new Promise(x => setTimeout(x, 300));
      r.reveal = ((document.querySelector("#wbsTableBody tr.row-selected") || {}).dataset || {}).wbsId === far.row.id; WbsDetail.close();
      // 검색(Ctrl+K)에서 고른 화면 밖 Task: 그 자리로 스크롤해 그린 뒤 표시
      const far2 = WbsVirtual.items[800].row.id; box.scrollTop = 0; await new Promise(x => setTimeout(x, 200));
      GShell.revealWbs(far2); await new Promise(x => setTimeout(x, 600));
      r.search = !!document.querySelector(`#wbsTableBody tr.g-flash[data-wbs-id="${CSS.escape(far2)}"]`);
      GShell.go("tab-gantt"); await new Promise(x => setTimeout(x, 300));
      const g = GanttRenderer._v; g.wrap.scrollTop = g.wrap.scrollHeight; await new Promise(x => setTimeout(x, 300));
      r.ganttOn = g.on; r.ganttRows = document.querySelectorAll("#ganttRowsContainer .gantt-row").length; r.ganttGrid = document.querySelectorAll("#ganttRowsContainer .gantt-row > div:not([class])").length;
      r.dom = document.getElementsByTagName("*").length;
      // 되돌림
      DataRegistry.set("wbsData", window.__keepWbs); window.__keepWbs = null;
      WBSEngine.sortAndAutoNumber(wbsData); WBSEngine.markLeafNodes(wbsData); WBSEngine.rollup(wbsData); ScreenRender._stale.add("tab-wbs"); GShell.go("tab-mywork");
      r.restored = SyncManager.dirtyCount() === window.__dirty0;
      return r;
    });
    check("Large project (WBS ~1,000 rows): only the visible rows are drawn (stays under 100 rows after scrolling to the end), text until clicked then the real input, Gantt the same, off-screen task opens in place (detail panel and search)",
      vs.on && vs.top <= 100 && vs.bottom <= 100 && vs.lastOk && vs.inputs <= 2 && vs.swap && vs.saved && vs.reveal && vs.search && vs.ganttOn && vs.ganttRows <= 100 && vs.ganttGrid === 0 && vs.dom < 30000 && vs.restored, JSON.stringify(vs));
    // 속도 기준 (CPU 4배 느리게): 예전 WBS 12초 · Gantt 11초 · 테마 7.6초. 측정 흔들림을 감안해 기준은 처음 열기 1초 · 그 밖 0.6초
    check("Large project speed (CPU x4): WBS / Gantt first open under 1s, switching back, theme and light screens under 0.6s",
      speed.wbs < 1000 && speed.gantt < 1000 && speed.req < 600 && speed.wbs2 < 600 && speed.theme < 600 && speed.mywork < 600 && speed.gantt2 < 600, JSON.stringify(speed) + " rows " + bigSet);
    // 공통 목록 엔진(VList): 목록 정의 표(LISTS)의 모든 목록을 같은 시험으로 — 300행으로 늘려 보이는 부분만 · 0.6초 안 · 찾기(Ctrl+F) · 누르면 입력칸 · 화면 밖 행으로 이동
    //  새 목록은 정의만 넣으면 이 시험이 저절로 붙음 (화면이 이 판에 없으면 건너뜀)
    const vl = await wc.evaluate(async () => {
      const wait = ms => new Promise(x => setTimeout(x, ms)), o = { screens: [] }, S = x => JSON.parse(JSON.stringify(x));
      const keep = {};
      const arrOf = d => DataRegistry.get(d.data);
      const targets = Object.keys(LISTS).map(k => Object.assign({ k }, LISTS[k])).filter(d => d.tab && d.data && !d.rows && document.getElementById(d.tab) && GShell.allowed(d.tab) && Array.isArray(arrOf(d)));
      ["reqDomainFilter", "reqSubsystemFilter", "reqOriginFilter", "vocDomainFilter", "vocSubsystemFilter", "vocStageFilter", "vocJudgeFilter"].forEach(id => { const el = document.getElementById(id); if (el) el.value = "ALL"; });
      ["req", "voc"].forEach(k => { StatusChips._v[k] = "ALL"; });
      targets.forEach(d => {
        const arr = arrOf(d); keep[d.data] = arr.slice();
        const base = arr.length ? arr.slice() : [{ id: "X", system: getAllSubsystemNames()[0] || "A", title: "x", name: "x", status: d.status ? d.status[0] : "" }];
        let k = 0;
        while (arr.length < 300) base.forEach(r => { if (arr.length < 300) { const c = S(r); c._uid = "vl" + (++k) + "_" + (r._uid || ""); if ("id" in c) c.id = `${d.k.toUpperCase()}-VL-${k}`; if (d.k === "staff") { c.empNo = "vl" + k; c.name = "VL " + k; } arr.push(c); } });
        ScreenRender._stale.add(d.tab);
      });
      for (const d of targets) {
        GShell.go("tab-home"); await wait(150);
        const t0 = performance.now(); GShell.go(d.tab); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const ms = Math.round(performance.now() - t0), st = VList._lists[d.table + "Body"];
        o.screens.push(`${d.k}:${st && st.on ? "on" : "off"}:${document.querySelectorAll("#" + d.table + "Body > tr").length}:${ms}`);
      }
      // 찾기 · 고치기 · 이동은 요구사항으로 (모든 목록이 같은 엔진)
      GShell.go("tab-req"); await wait(300);
      const box = document.getElementById("reqTableBody").closest(".table-container"); box.scrollTop = 0; await wait(150);
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true, cancelable: true }));
      o.ctrlF = !!document.getElementById("vFindBar") && !document.getElementById("vFindBar").hidden;
      if (!o.ctrlF) VFind.open();
      const last = reqMasterData[reqMasterData.length - 1];
      last.detail = "상세 VLWORD-LAST";
      document.getElementById("vFindInput").value = "VLWORD-LAST"; VFind.search(); await wait(300);
      o.find = document.getElementById("vFindCount").textContent + "/" + !!document.querySelector(`#reqTableBody tr.g-flash[data-vkey="${CSS.escape(last.id)}"]`);
      VFind.close();
      o.homeKeepsBrowserFind = !VList.wantsFind("tab-home");
      const sp = document.querySelector('#reqTableBody .lz-ed[data-ed*="&quot;name&quot;"]');
      const vkey = sp && sp.closest("tr").dataset.vkey;
      if (sp) { sp.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); const inp = document.activeElement; o.swap = inp.tagName; inp.value = "VL-EDIT"; inp.dispatchEvent(new Event("change", { bubbles: true })); await wait(300); }
      o.saved = (reqMasterData.find(r => r.id === vkey) || {}).name === "VL-EDIT";
      const far = defectData[defectData.length - 3];
      GShell.reveal("tab-defects", far.id); await wait(800);
      o.reveal = !!document.querySelector(`#defectTableBody tr.g-flash[data-vkey="${CSS.escape(far.id)}"]`);
      o.palette = GShell._items().some(i => i.kind === "패치" && /^PATCH-VL-1 /.test(i.text));
      // 붙여넣기: 보이는 부분만 그린 목록의 아래쪽 행에 붙이면 그 행부터 (화면의 줄 번호가 아니라 보이는 순서)
      GShell.go("tab-req"); await wait(200);
      const rb = document.getElementById("reqTableBody"); rb.closest(".table-container").scrollTop = 99999; await wait(300);
      const trs = [...rb.querySelectorAll("tr[data-vkey]")], ptr = trs[trs.length - 3], items = VList._lists.reqTableBody.items;
      const pi = items.findIndex(it => it.row.id === ptr.dataset.vkey), nameCol = ListKit.cols("req", "table").findIndex(c => c.k === "name");
      const dt = new DataTransfer(); dt.setData("text/plain", "VLPASTE-1\nVLPASTE-2");
      ptr.cells[nameCol].firstElementChild.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); await wait(300);
      o.paste = pi > 60 && items[pi].row.name === "VLPASTE-1" && items[pi + 1].row.name === "VLPASTE-2";
      targets.forEach(d => { const arr = arrOf(d); arr.length = 0; keep[d.data].forEach(r => arr.push(r)); ScreenRender._stale.add(d.tab); });
      GShell.go("tab-home"); await wait(150); GShell.go("tab-req"); await wait(300);
      o.small = VList._lists.reqTableBody.on === false && !document.querySelector("#reqTableBody .lz-ed");
      o.n = targets.length;
      return o;
    });
    check("Every registered list (core/lists.js) with 300 rows draws only the visible rows (under 100) and opens under 0.6s; Ctrl+F finds over all rows and columns; text until clicked then the input (saved); Ctrl+K moves to an off-screen row; paste into a lower row starts at that row; small lists unchanged",
      vl.n >= 5 && vl.screens.every(x => { const [, on, n, ms] = x.split(":"); return on === "on" && +n < 100 && +ms < 600; }) && vl.ctrlF && /^1 \/ 1\/true$/.test(vl.find) && vl.homeKeepsBrowserFind
      && vl.swap === "INPUT" && vl.saved && vl.reveal && vl.palette && vl.paste && vl.small, JSON.stringify(vl));
    // 목록 정의 표의 열 정의(cols) 하나에서: 머리글 = 행 칸 수, 상세 패널 칸, 엑셀 열, 추가 · 삭제 (공통 기능 ListKit) — 새 목록도 cols 만 넣으면 이 시험이 붙음
    const lk = await wc.evaluate(async () => {
      const wait = ms => new Promise(x => setTimeout(x, ms)), o = { bad: [], n: 0 };
      const keys = Object.keys(LISTS).filter(k => LISTS[k].cols && !LISTS[k].grid && document.getElementById(LISTS[k].tab) && GShell.allowed(LISTS[k].tab) && ListKit.obj(k) && ListKit.obj(k).newRow);
      for (const k of keys) {
        const d = LISTS[k], arr = ListKit.arr(k), n0 = arr.length, dirty0 = SyncManager.dirtyCount();
        GShell.go(d.tab); await wait(250);
        const row = ListKit.add(k, {}, { panel: false }); await wait(200);
        const th = document.querySelectorAll("#" + d.table + " thead th").length, tr = document.querySelector(`#${d.table}Body tr[data-vkey="${CSS.escape(String(row.id))}"]`);
        const want = ListKit.cols(k, "table").length;
        if (th !== want || !tr || tr.cells.length !== want) o.bad.push(`${k} head ${th}/${tr && tr.cells.length}/${want}`);
        const pf = RecordPanel.SCHEMAS[k] && RecordPanel.SCHEMAS[k].fields.map(f => f.k).join(), pc = ListKit.cols(k, "panel").map(c => c.k).join();
        if (RecordPanel.SCHEMAS[k] && pf !== pc) o.bad.push(`${k} panel`);
        const xs = ExcelSync.TAB_SCHEMAS[d.kind];
        if (xs && xs.map(c => c.key).join() !== ListKit.cols(k, "excel").map(c => c.k).join()) o.bad.push(`${k} excel`);
        // 고치기 한 길: 칸 정의의 첫 글자 칸
        const tc = ListKit.cols(k, "table").find(c => !c.cell && !c.type && c.k !== "id");
        if (tc) { ListKit.set(k, ListKit.rk(row), tc.k, "LK-SET"); if (row[tc.k] !== "LK-SET") o.bad.push(`${k} set`); }
        // 엑셀: 화면마다 같은 내려받기 · 올리기(DataIO), 내려받은 칸을 다시 읽으면 같은 행 (ListKit.excelValue → fromExcel)
        const kind = ListKit.kind(k);
        if (!DataIO.kind(kind)) o.bad.push(`${k} not on DataIO`);
        else {
          const raw = {}; ListKit.cols(k, "excel").forEach(c => { raw[c.k] = ListKit.excelValue(kind, row, c.k); });
          const back = ListKit.fromExcel(k, raw, 0);
          if (!back || String(back[d.title]) !== String(row[d.title]) || String(back.id) !== String(row.id)) o.bad.push(`${k} excel round trip`);
        }
        ListKit.remove(k, ListKit.rk(row)); await wait(100);
        document.getElementById("confirmDialogOkBtn").click(); await wait(200);
        if (arr.length !== n0 || arr.indexOf(row) !== -1) o.bad.push(`${k} remove ${arr.length}/${n0}`);
        o.n++;
      }
      GShell.go("tab-mywork");
      return o;
    });
    check("One column definition per list (LISTS cols → ListKit): table head = row cells, detail panel fields, Excel columns and round trip through the standard download/upload, edit · add · delete the same way for every list",
      lk.n >= 5 && lk.bad.length === 0, JSON.stringify(lk));
    const ux = await wc.evaluate(async () => {
      const r = { ver: (document.getElementById("gUserVer") || {}).textContent || "", verHidden: getComputedStyle(document.getElementById("headerVersionBadge")).display === "none",
        dotW: Math.round(document.getElementById("storageStatusBox").getBoundingClientRect().width), dotTitle: document.getElementById("storageStatusBox").title };
      GShell.go("tab-mywork"); await new Promise(r => setTimeout(r, 300));
      const h = document.getElementById("mwHello"); r.hello = !!h && !h.hidden && /오늘의 핵심|Today/.test(h.textContent);
      GShell.go("tab-wbs"); await new Promise(r => setTimeout(r, 400));
      r.openBtns = document.querySelectorAll("#wbsTableBody .wbs-open-btn").length; r.rows = document.querySelectorAll("#wbsTableBody tr:not(.gp-new-row)").length;
      const tr = document.querySelectorAll("#wbsTableBody tr")[2]; const td = tr && tr.querySelector("td:nth-child(6)");
      if (td) td.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      r.panel = WbsDetail.isOpen() && tr.classList.contains("row-selected"); WbsDetail.close();
      return r;
    });
    check("UX: version in the member menu (not the header), save status is a dot with a tooltip, My Work greeting, WBS open button + row click opens the detail panel",
      /v\d/.test(ux.ver) && ux.verHidden && ux.dotW <= 34 && !!ux.dotTitle && ux.hello && ux.openBtns > 0 && ux.openBtns === ux.rows && ux.panel, JSON.stringify(ux));
    const rp = await wc.evaluate(async () => {
      const out = {};
      if (!reqMasterData.length) ListKit.add("req", {}, { panel: false });   // 빈 목록이면 한 건 (패널을 열어 볼 행)
      for (const [tab, tb, kind] of [["tab-req", "reqTableBody", "req"], ["tab-voc", "vocTableBody", "voc"], ["tab-deliverables", "delivTableBody", "deliv"]]) {
        GShell.go(tab); await new Promise(r => setTimeout(r, 300));
        const rows = document.querySelectorAll(`#${tb} > tr`).length, btn = document.querySelector(`#${tb} .rec-open-btn`);
        if (!btn) { out[kind] = "rows:" + rows; continue; }
        btn.click(); await new Promise(r => setTimeout(r, 200));
        const open = RecordPanel.isOpen(), sel = document.querySelector('#recPanel select[data-change-args*="status"]');
        const v = [...sel.options].map(o => o.value).find(x => x !== sel.value && x !== "삭제");
        sel.value = v; sel.dispatchEvent(new Event("change", { bubbles: true }));
        const saved = UiH._array(RecordPanel.SCHEMAS[kind].data)[RecordPanel.idx()].status === v;
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        out[kind] = [rows > 0, open, saved, !RecordPanel.isOpen()].join();
      }
      openPromptDialog("t", "abc", v => { window.__pv = v; }, { ok: "적용" }); await new Promise(r => setTimeout(r, 100));
      document.getElementById("promptDialogField").value = "xyz"; closePromptDialog(true); out.prompt = window.__pv;
      const b = document.createElement("button"); b.setAttribute("data-btn", "excel-down"); b.setAttribute("data-click", "GShell.closeMenus"); document.body.appendChild(b); b.click();
      out.busy = b.classList.contains("is-busy"); b.remove();
      out.themes = typeof THEMES !== "undefined" && document.querySelectorAll(".g-swatch").length === THEMES.length && document.querySelectorAll("#cfgThemeSelect option").length === THEMES.length;
      return out;
    });
    check("Right detail panel for REQ · VOC · deliverables (open, edit, Esc); in-app prompt; busy lock on download buttons; theme pickers drawn from the registry",
      Object.keys(rp).filter(k => ["req", "voc", "deliv"].includes(k)).every(k => rp[k] === "true,true,true,true" || /^rows:0$/.test(rp[k])) && rp.prompt === "xyz" && rp.busy && rp.themes, JSON.stringify(rp));
    // 1차 정리: 표기 규칙 묶음 · Action Item 수정 패널 · 보고서 카드 · 양식 색상 3가지 · Navy 왼쪽 메뉴
    const ph1 = await wc.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      const keep = meetingsData;
      meetingsData = [{ id: "M-T", title: "t", date: "2027-05-20", system: "ALL", actionItems: [{ id: "ACT-T1", meetingId: "M-T", title: "a", status: "진행", dueDate: "2027-05-25" }] }];
      GShell.go("tab-meeting"); MeetingManager.switchSubTab("actionitems"); await wait(300);
      o.noAdd = !document.querySelector('#meeting-panel-actionitems [data-click="MeetingManager.openAddActionItemModal"]');
      document.querySelector("#actionTableBody td.ai-title").click(); await wait(200);
      o.open = RecordPanel.isOpen() && RecordPanel._kind === "action";
      o.roTitle = !document.querySelector("#recPanel textarea");   // 명칭 · 내용은 회의록에서만 고침
      const sel = document.querySelector("#recPanel select"); sel.value = "완료"; sel.dispatchEvent(new Event("change", { bubbles: true })); await wait(200);
      const a = meetingsData[0].actionItems[0]; o.saved = a.title + "/" + a.status + "/" + RecordPanel.isOpen();
      RecordPanel.close(); meetingsData = keep; MeetingManager.render();
      const c = document.getElementById("ruleCard");
      // ID 규칙 카드와 주차 표시 카드는 같은 줄에 나란히 (1.5.1 배치)
      o.rule = !!c && !!document.getElementById("weekFmtBox") && c.nextElementSibling && c.nextElementSibling.contains(document.getElementById("weekFmtBox")) && (IdRules.render(), c.querySelectorAll(".rule-id-box").length === IdRules.KINDS.length);
      o.exp = ExcelSync.EXPORT_THEMES.join() + "|" + ["Official Navy", "Office Blue", "Office Gray", "Office Green", "Matte Slate"].map(v => ExcelSync.normalizeExportTheme(v)).join();
      return o; });
    check("Action Items are added and edited only in minutes; the list panel changes status only; ID rules and week display side by side; export colours Navy · Gray · Mint",
      ph1.noAdd && ph1.open && ph1.roTitle && ph1.saved === "a/완료/true" && ph1.rule
      && ph1.exp === "Navy,Gray,Mint|Navy,Navy,Gray,Mint,Gray", JSON.stringify(ph1));
    // [보고서] 메뉴: 주간보고 작성 · 보기 · PPT · 메일 · 공식 종합보고서, PPT 구성 · 디자인 설정은 프로젝트 설정(Admin) › 문서양식 한 곳
    const ph2 = await wc.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      GShell.go("tab-weekly-report"); await wait(400);
      o.label = GShell.label("tab-weekly-report");
      o.tabs = [...document.querySelectorAll("[data-rp-tab]")].filter(b => !b.hidden).map(b => b.getAttribute("data-rp-tab")).join();
      ReportTabs.show("deck"); await wait(300);
      o.deck = document.getElementById("rpDeckWeek").options.length > 0 && document.querySelectorAll("#rpDeckSlides li").length >= 3;
      const og = ExcelSync._triggerDownload; let name = ""; ExcelSync._triggerDownload = (b, n) => { name = n; };
      try { ReportTabs.downloadDeck(); } finally { ExcelSync._triggerDownload = og; }
      o.file = /_주간보고서_\d{4}W\d{2}_\d{8}\.pptx$/.test(name) && name.startsWith(ProjectCode.fileHead() + "_");
      const box = document.getElementById("deckDesignBox");
      o.settings = !!box && box.closest(".tab-pane").id === "tab-config" && !document.getElementById("tab-weekly-report").contains(box);
      ReportTabs.show("weekly");
      return o; });
    check("Menu 보고서: weekly report write · view · PPT · mail · official report; PPT design settings live in one place (Project Settings › 문서양식)",
      ph2.label === "보고서" && ph2.tabs === "weekly,view,deck,mail,milestone" && ph2.deck && ph2.file && ph2.settings, JSON.stringify(ph2));
    // 주간보고 PPT 구성(요약형 · 종합형 · 상세형 · 직접 선택) · 디자인 세트, 상세 패널 자리
    const ph3 = await wc.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {}, wn = ExecDeck.week();
      const keep = JSON.stringify((projectConfig.exportSettings || {}).deck || null);
      o.def = ExecDeck.options().preset + "/" + ExecDeck.options().design;
      DeckSettings.render(); await wait(100);
      o.ui = document.querySelectorAll("#deckSectionBox input").length >= ExecDeck.SECTIONS.length && document.querySelectorAll("#deckDesignBox .deck-design").length === ExecDeck.DESIGNS.length;
      const names = () => ExecDeck.build(wn).slides.map(x => x.name);
      TestKit.deckPreset("brief"); o.brief = names().join();
      TestKit.deckPreset("standard"); const st = names(); o.standard = st.some(n => /S-커브/.test(n)) && !st.some(n => getAllSubsystemNames().indexOf(n) !== -1);
      document.querySelector('#deckSectionBox input[data-change-args*="scurve"]').click(); await wait(100);
      o.custom = ExecDeck.options().preset + "/" + !names().some(n => /S-커브/.test(n));
      TestKit.deckPreset("detail");
      o.designs = ExecDeck.DESIGNS.map(d => { DeckSettings.setDesign(d.id); const deck = ExecDeck.build(wn); return deck.c.design === d.id && ExecDeck.toPptxBlob(deck).size > 5000 && ExecDeck.toHtml(deck).length > 5000; }).join();
      // 표 배치: 칸 글자가 행 높이 안 · 표가 아래 선 위 · 표 아래 글자와 겹치지 않음 (넘는 행은 (계속) 장)
      o.layout = TestKit.layoutIssues(ExecDeck.build(wn)).join(" / ") || "ok";
      projectConfig.exportSettings.deck = JSON.parse(keep) || undefined; if (!projectConfig.exportSettings.deck) delete projectConfig.exportSettings.deck;
      DeckSettings.render();
      reqMasterData = (reqMasterData || []).concat([{ id: "REQ-PD", system: "A", name: "p", type: "기능", priority: "중", accept: "수용", status: "진행전" }]);
      GShell.go("tab-req"); ReqList.render(); await wait(300);
      document.querySelector("#reqTableBody .rec-open-btn").click(); await wait(400);
      const pn = document.getElementById("recPanel").getBoundingClientRect(), hd = document.querySelector("#tab-req > .sub-header-bar").getBoundingClientRect();
      o.dock = pn.top >= hd.bottom - 1 && hd.right > pn.left + 100;
      RecordPanel.close(); reqMasterData = reqMasterData.filter(r => r.id !== "REQ-PD"); ReqList.render();
      return o; });
    check("Weekly PPT: default = detailed · Executive Red; presets brief / standard / detailed + per-slide choice; every design set builds PPT and preview; tables stay inside the page; detail panel starts under the screen header",
      ph3.def === "detail/exec_a4" && ph3.ui && ph3.brief === "표지,목차,종합 진척 현황,지연·현안·마일스톤" && ph3.standard && ph3.custom === "custom/true" && ph3.designs.split(",").every(x => x === "true") && ph3.layout === "ok" && ph3.dock, JSON.stringify(ph3));
    const rmDef = await wc.evaluate(() => {
      const had = "exportSettings" in projectConfig, keep = projectConfig.exportSettings; projectConfig.exportSettings = Object.assign({}, keep, { deck: undefined });
      const op = ExecDeck.options(), deck = ExecDeck.build(ExecDeck.week()); projectConfig.exportSettings = keep; if (!had) delete projectConfig.exportSettings;
      const subs = new Set(ReportData.week(ExecDeck.week(), { strict: true }).order).size, pages = deck.slides.filter(x => /^추진 로드맵/.test(x.name)).length;
      return { style: op.roadmapStyle, toc: op.sections.includes("toc") && deck.slides[1].name === "목차", presets: ExecDeck.PRESETS.every(x => x.sections[0] === "toc"), pages, subs, issues: TestKit.layoutIssues(deck).length };
    });
    check("Weekly PPT defaults: arch roadmap, agenda slide on, roadmap split to 4 subsystems per slide", rmDef.style === "bracket" && rmDef.toc && rmDef.presets && rmDef.pages === Math.max(1, Math.ceil(rmDef.subs / 4)) && rmDef.issues === 0, JSON.stringify(rmDef));
    // 로드맵 레벨: 2 = 단계만 (세부 작업 이름이 없음) · 3 = 세부 작업까지, 전체 · 서브시스템별 장 모두, 설정 버튼으로 고름
    const rmLv = await wc.evaluate(() => {
      const had = "exportSettings" in projectConfig, keep = JSON.parse(JSON.stringify(projectConfig.exportSettings || {}));
      const run = lv => { DeckSettings.setRoadmapLevel(lv); const d = ExecDeck.build(ExecDeck.week()); const cnt = re => d.slides.filter(x => re.test(x.name)).reduce((n, x) => n + x.els.filter(e => e.t === "text" && e.tight).length, 0);
        return { opt: d.opt.roadmapLevel, map: cnt(/^추진 로드맵/), sys: cnt(/^\[/), issues: TestKit.layoutIssues(d).length, on: (document.querySelector("#deckRoadmapLevelBox .active b") || {}).textContent }; };
      const r = { two: run(2), three: run(3) }; projectConfig.exportSettings = keep; if (!had) delete projectConfig.exportSettings; DeckSettings.render(); persistChanges(); return r;
    });
    check("Weekly PPT roadmap levels: 2 shows phases only, 3 adds sub-tasks (master and subsystem roadmaps)", rmLv.two.opt === 2 && rmLv.three.opt === 3 && rmLv.two.map < rmLv.three.map && rmLv.two.sys < rmLv.three.sys && !rmLv.two.issues && !rmLv.three.issues && rmLv.two.on !== rmLv.three.on, JSON.stringify(rmLv));
    // 2년 이상 사용성: Gantt 자동 단위 · 분기 · 연도 머리줄 · 보기 범위 / 주 고르기 연도 묶음 · 최근 먼저 / 투입 인력 연도 머리 · 합계 · 접기 / PPT 도메인 요약
    const yr = await wc.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      GShell.go("tab-gantt"); await wait(300);
      const sc = document.getElementById("ganttScaleFilter"), rg = document.getElementById("ganttRangeFilter"), head = () => document.getElementById("ganttHeaderDays");
      sc.value = "AUTO"; rg.value = "ALL"; renderGantt();
      o.auto = GanttRenderer.lastScale + "/" + head().querySelectorAll(".gantt-band").length;
      sc.value = "QUARTER"; renderGantt();
      o.quarter = [...head().querySelectorAll(".gantt-day-col .gh-main")].map(x => x.textContent).join();
      rg.value = "NEAR"; sc.value = "AUTO"; renderGantt();
      const all = wbsData.length, near = GanttRenderer._v.list.length;
      o.range = [...rg.options].map(x => x.value).join() + "/" + (near > 0 && near <= all);
      o.days = (sc.value = "DAY", renderGantt(), head().querySelectorAll(".gantt-band").length >= 12);
      sc.value = "AUTO"; rg.value = "ALL"; renderGantt();
      const html = WeeklyReportManager.weekOptionsHtml(), box = document.createElement("select"); box.innerHTML = html;
      const groups = [...box.querySelectorAll("optgroup")].map(g => g.label), first = box.querySelector("option"), rep = WeeklyReportManager.findWeekForDate(projectConfig.reportDate).weekNum;
      o.repYear = String(projectConfig.reportDate).slice(0, 4);
      o.weeks = groups.join() + "/" + (+first.value === rep) + "/" + /◀/.test(first.textContent) + "/" + box.options.length;
      const ym = Metrics.yearGroups(["2026-12", "2027-01", "2027-02"]), cols = StaffList.columns(["2026-12", "2027-01", "2027-02"], "2027-02");
      o.staff = ym.map(g => g.y + ":" + g.months.length).join() + "/" + cols.cols.map(c => c.m || ("Y" + c.y + (c.folded ? "f" : ""))).join();
      TestKit.deckPreset("domain");
      const deck = ExecDeck.build(ExecDeck.week()), names = deck.slides.map(x => x.name);
      o.deck = names.indexOf("도메인별 서브시스템 요약") !== -1 && !names.some(n => / 서브시스템 주간보고/.test(n)) && (TestKit.layoutIssues(deck).join(" / ") || "ok");
      TestKit.deckPreset("detail");
      return o;
    });
    check("2-year use: Gantt auto unit · quarter columns · year header row · range (whole · report date ±6 months · year); week picker grouped by year, report week first; staffing year groups with past years folded; PPT domain summary preset",
      /^WEEK\/[12]$/.test(yr.auto) && yr.quarter === "Q1,Q2,Q3,Q4" && /^ALL,NEAR,Y\d{4}(,Y\d{4})*\/true$/.test(yr.range) && yr.days
      && new RegExp(`^${yr.repYear}년,(\\d{4}년,)*기준일 이후/true/true/\\d+$`).test(yr.weeks)
      && yr.staff === "2026:1,2027:2/Y2026f,Y2027,2027-01,2027-02" && yr.deck === "ok", JSON.stringify(yr));
    // 요건 반영: 서브메뉴 줄 통일 · 저장 방식 · 머리글 · Admin 프로젝트 · 자료 묶음 · 제출일 일괄 변경 · 테마 6종 · 달성률 "-"
    const rq = await wc.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      o.subTabs = ["meetingSubTabs", "rpTabs"].every(id => { const e = document.getElementById(id); return e && e.classList.contains("master-subtab-bar") && !e.closest(".sub-header-bar"); });
      { const v = wbsData[0].name; wbsData[0].name = v + "!"; persistChanges(); await new Promise(r => setTimeout(r, 600)); o.noAuto = SyncManager.isDirty(["wbsData"]); wbsData[0].name = v; persistChanges(); }
      await SyncManager.save(null, { notify: false });
      const before = JSON.stringify(reqMasterData || []);
      reqMasterData = (reqMasterData || []).concat([{ id: "REQ-RV", system: "A", name: "revert me", status: "대기" }]); persistChanges();
      await wait(700); o.dirty = SyncManager.isDirty();
      GShell.go("tab-req"); await wait(300); const f = document.getElementById("reqSearchInput") || document.querySelector("#tab-req input[type=text]");
      await SyncManager.refresh(null, { skipConfirm: true, silent: true }); await wait(300);
      o.reverted = JSON.stringify(reqMasterData || []) === before && !SyncManager.isDirty();
      o.header = !!document.getElementById("btnHeaderRefreshAll") && document.getElementById("btnHeaderRefreshAll").tagName === "BUTTON" && !document.getElementById("gStatusMenu") && !document.getElementById("btnProjectManager");
      o.who = document.getElementById("gUserWho").textContent.includes("—") && !/admin\)/.test(document.getElementById("headerCurrentUserBadge").textContent);
      await ProjectManager.open(); await wait(500);
      o.admin = document.querySelector(".tab-pane.active").id === "tab-master" && !!document.querySelector("#tab-config [data-subpane=security] #sysTitleCard") && !document.querySelector("#tab-master #cfgSystemTitle") && GShell.allowed("tab-config") && !AuthManager.canAccessTab("PM", "tab-config") && !!document.getElementById("pmWizName") && !document.getElementById("pmNewName") && !!document.getElementById("cfgSystemTitle") && !document.getElementById("projectManagerModal");
      GShell.go("tab-config"); await wait(300); o.ph = document.getElementById("cfgSystemTitle").placeholder === APP_VERSION.name;
      document.getElementById("cfgSystemTitle").value = "E2E 타이틀"; await SystemTitle.save(); o.title = document.getElementById("headerSystemTitleText").textContent; o.login = document.querySelector(".login-card-brand-name").textContent === "E2E 타이틀"; await SystemTitle.reset(); o.ph = o.ph && o.login && document.querySelector(".login-card-brand-name").textContent === APP_VERSION.name;
      GShell.go("tab-merge"); SubTabs.show("merge", "merge"); await wait(400);
      // SimpleL 자료 관리: 항목 고르기 없이 서브시스템별(작업 자료 전부) · 프로젝트 전체(모든 자료) — 산출물 · 제출일 일괄 변경 · 내장 도움말은 Workgroup 시험에서
      MergeTable.setUnit("sys"); const w = MergeTable.selected().join(); MergeTable.setUnit("prj"); const b2 = MergeTable.selected().join(), sc = MergeTable.scope(), sum = document.getElementById("mtSummary").textContent; MergeTable.setUnit("sys");
      o.w = w; o.b2 = b2;
      o.groups = w === "wbs,req,voc,defects,patch,dep,weekly,meetings" && /config/.test(b2) && /wbs/.test(b2) && sc === "ALL" && /프로젝트 전체/.test(sum) && !document.getElementById("mtBody") && !document.querySelector(".mt-pkg");
      o.help = /사용자 매뉴얼/.test(await (await fetch("manual.html")).text());
      GShell.go("tab-merge"); SubTabs.show("merge", "points"); await wait(600);
      o.delRow = /프로젝트 삭제/.test(document.getElementById("daActions").textContent) && typeof DataAdmin.removeProject === "function" && typeof ProjectManager.removeNow === "function";
      o.tabs = [...document.querySelectorAll('.master-subtab-bar[data-group="master"] .master-subtab-btn')].slice(0, 3).map(x => x.textContent.trim()).join("|");
      await SyncManager.refresh(null, { skipConfirm: true, silent: true });
      const cur = document.body.getAttribute("data-theme");
      changeTheme("navy"); await wait(300); o.oldTheme = document.body.getAttribute("data-theme") === "light" && document.querySelectorAll("svg[data-ico]").length > 10;
      changeTheme(cur); await wait(300);
      return o; });
    check("Requests: sub menus in one row; no autosave (edit → dirty → refresh restores); header refresh button, member name; project management and system title in Admin; data set presets; manual included; old theme value (navy) opens as Light with line icons",
      rq.subTabs && rq.noAuto && rq.dirty && rq.reverted && rq.header && rq.who && rq.admin && rq.ph && rq.title === "E2E 타이틀" && rq.groups && /프로젝트 기본정보\|.*프로젝트 부가정보\|.*서브시스템/.test(rq.tabs) && rq.oldTheme && rq.help && rq.delRow, JSON.stringify(rq));
    // 언어 고르기는 Workgroup 에만 (SimpleL 은 한국어) — 영어 화면 시험은 Workgroup E2E 에서
    const lang = await wc.evaluate(() => { const slot = document.querySelector(".login-lang-slot"); return !slot || slot.hidden; });
    check("SimpleL shows no language picker (Korean only; English is a Workgroup option)", lang);
    // ---------------------------------------------------------------------------------------------
    // 샘플 프로젝트로 시험 — 1.5 부터 화면 시험은 [프로젝트 만들기 > 샘플 프로젝트] 로 만든 자료를 씀 (담긴 경우: tools/tests/sample_coverage.js)
    // ---------------------------------------------------------------------------------------------
    } catch (e) { stepError("WBS weights · apply rules · menus · English", e); }
    try {
    console.log("\n[Sample project: the shared test data set]");
    sx = await newPage();
    await sx.goto(web.url); await sx.waitForTimeout(1500);
    const SPW = {};
    await pickWorker(sx, "admin", SPW);
    // 프로젝트가 하나도 없는 새 PC — 업무 화면은 막혀 있으므로 안내 줄의 단추를 실제로 눌러 파일 창이 열려야 함
    const firstPick = await Promise.all([sx.waitForEvent("filechooser", { timeout: 6000 }), sx.click('#emptyProjectBar [data-click="ProjectManager.pickFile"]', { timeout: 5000 })]).then(([f]) => f.element().evaluate(e => e.id)).catch(e => e.message.split("\n")[0]);
    check("No project yet: [Import project] in the top bar opens the file picker (moving to a new PC)", firstPick === "simpleProjectJsonInput", firstPick);
    // 실제 화면대로: [프로젝트 만들기] 창 → 샘플 고르기 → 만들기 (단추 이름이 고른 것을 따라감)
    await sx.evaluate(() => ProjectManager.openCreateWizard()); await sx.waitForTimeout(200);
    const wz = [await sx.textContent("#pmWizSubmit")];
    await sx.click('#projectCreateModal [data-pm-wiz-mode="sample"]'); wz.push(await sx.textContent("#pmWizSubmit"), await sx.$$eval("#pmWizPoint option", o => o.length), await sx.$eval("#pmWizPoint", e => e.value));
    await sx.click("#pmWizSubmit"); await sx.waitForTimeout(3000);
    check("Create-project window: the last button names the chosen kind, sample points come from SampleTimeline", wz.join() === "빈 프로젝트 만들기,샘플 프로젝트 만들기,3,midterm", wz.join());
    const spid = await sx.evaluate(() => { const p = ProjectContext.localList().find(x => /샘플/.test(x.name)); return p && p.id; });
    await sx.evaluate(pid => ProjectManager.switchTo(pid), spid);
    await sx.waitForTimeout(2500);
    if (await sx.evaluate(() => document.getElementById("securityLockOverlay").style.display !== "none").catch(() => false)) await pickWorker(sx, "admin", SPW, spid);
    await waitApp(sx);
    const s0 = await sx.evaluate(() => ({ pid: ProjectContext.current, wbs: wbsData.length, l5: wbsData.filter(t => t.level === 5).length, pred: wbsData.filter(t => t.pred).length, bl: (projectConfig.baselines || []).length }));
    check("Sample project opens as its own project (L5 Tasks, predecessors, baseline)", s0.pid === spid && s0.wbs > 100 && s0.l5 === 2 && s0.pred === 6 && s0.bl === 1, JSON.stringify(s0));
    // 모든 화면 · 보고 서브탭을 샘플 자료로 열어 봄
    for (const t of ["tab-mywork", "tab-home", "tab-dashboard", "tab-matrix", "tab-gantt", "tab-wbs", "tab-req", "tab-voc", "tab-deliverables", "tab-weekly-report", "tab-meeting", "tab-notices", "tab-master", "tab-merge", "tab-config"]) {
      await sx.evaluate(t => { try { GShell.go(t); } catch (e) {} }, t); await sx.waitForTimeout(200);
    }
    check("Every screen opens on the sample project without page errors", sx.errors.length === 0, sx.errors.slice(0, 3).join(" | "));
    // 회의록 엑셀: 회사 회의록 양식(기본 양식)에 채움 — 안건 최소 5개 자리 · Action Item 최소 4줄. 보고서 설정에서 양식 업로드 · 되돌리기
    const mx = await sx.evaluate(async () => {
      const m = meetingsData.find(x => (x.agendas || []).length && (x.actionItems || []).length) || meetingsData[0];
      const o = ExcelSync._triggerDownload; let got = null; ExcelSync._triggerDownload = (b, n) => { got = { b, n }; };
      try { await MeetingManager.exportMeetingExcel(m.id); } finally { ExcelSync._triggerDownload = o; }
      const f = await XlsxTemplate.unzip(new Uint8Array(await got.b.arrayBuffer())), sh = new TextDecoder().decode(f["xl/worksheets/sheet1.xml"]);
      const agn = (sh.match(/<t[^>]*>\d+\. /g) || []).length;   // 안건마다 B:H 한 줄 — 「N. 제목」(빈 자리는 번호 없음)
      GShell.go("tab-config"); SubTabs.show("config", "report"); DeckSettings.render(); await new Promise(r => setTimeout(r, 400));   // 문서양식 (프로젝트 설정)
      const box = document.getElementById("mtplBox"), before = box.textContent;
      const t = MeetingTemplate.current(), file = new File([t.bytes], "우리회사_회의록.xlsx");
      await MeetingTemplate.upload({ target: { files: [file], value: "" } });
      const up = projectConfig.reportTemplates && projectConfig.reportTemplates.meeting, after = box.textContent;
      MeetingTemplate.reset(); document.getElementById("confirmDialogOkBtn").click();
      return { name: got.n, title: sh.includes(m.title), agn, min: (m.agendas || []).length, btns: !!box.querySelector('[data-click="UiH.clickEl"]'), before: /기본 양식/.test(before), up: !!(up && up.b64), after: /올린 양식: 우리회사_회의록/.test(after), reset: !(projectConfig.reportTemplates || {}).meeting };
    });
    check("Meeting minutes Excel fills the company minutes template (empty agenda slots have no number); report settings can upload a template and go back to the default",
      /회의록/.test(mx.name) && /\.xlsx$/.test(mx.name) && mx.title && mx.agn === mx.min && mx.btns && mx.before && mx.up && mx.after && mx.reset, JSON.stringify(mx));

    console.log("\n[Predecessor warnings (v1.5)]");
    await sx.evaluate(() => { GShell.go("tab-wbs"); WbsStatusChips.set("ALL"); document.getElementById("wbsMaxLevelFilter").value = "5"; renderWbsTable(); }); await sx.waitForTimeout(300);
    const pwv = await sx.evaluate(() => {
      // 표 전체 줄 (큰 표는 보이는 줄만 그리므로 보일 줄 목록을 같은 함수로 그려서 셈)
      const all = document.createElement("tbody"); all.innerHTML = WbsVirtual.items.map(it => wbsRowHtml(it.row, it.idx, WbsVirtual.ctx)).join("");
      const icons = [...all.querySelectorAll(".wbs-pred")];
      const chip = [...document.querySelectorAll("#wbsStatusChips .filter-chip")].find(b => /선행/.test(b.textContent));
      const tip = (all.querySelector('tr[data-wbs-id="2.3.2.1"] .wbs-pred') || {}).title || "";
      return { icons: icons.length, warn: icons.filter(i => i.classList.contains("warn")).length, tags: all.querySelectorAll(".status-tag.tag-pred").length, chip: chip ? chip.textContent.replace(/\s+/g, " ").trim() : "", tip };
    });
    check("WBS table: ⛓ before Tasks with predecessors (orange when warned, tooltip names the predecessor), '⛓ 선행 지연' tag in the status column; status button '선행 지연 4'",
      pwv.icons === 6 && pwv.warn === 4 && pwv.tags === 4 && /선행 지연 4/.test(pwv.chip) && /선행 2\.2\.2\.2 선행 지연 \(계획 종료 04\/30\)/.test(pwv.tip), JSON.stringify(pwv));
    const grp = await sx.evaluate(() => {
      const rows = () => [...document.querySelectorAll("#wbsTableBody tr")].map(r => ({ id: r.dataset.wbsId, head: r.classList.contains("wbs-group-head"), lvl: wbsData.find(t => t.id === r.dataset.wbsId).level }));
      WbsStatusChips.set("선행 지연");
      const a = rows();
      document.getElementById("wbsMaxLevelFilter").value = "2"; renderWbsTable();
      const b = rows();
      const cnt = (document.querySelector('#wbsTableBody tr[data-wbs-id="3"] .wbs-head-cnt') || {}).textContent || "";
      WbsStatusChips.set("지연");
      const c = rows();
      document.getElementById("wbsMaxLevelFilter").value = "5"; WbsStatusChips.set("ALL");
      return { aMatch: a.filter(x => !x.head).map(x => x.id).join(), aHeads: a.filter(x => x.head).length, bHeadMax: Math.max(...b.filter(x => x.head).map(x => x.lvl)), bMatch: b.filter(x => !x.head).length,
        cLeaf: c.filter(x => !x.head).length, cDelayed: wbsData.filter(t => t.isLeaf && t.status === "지연").length, cHeadMax: Math.max(...c.filter(x => x.head).map(x => x.lvl)), firstIsHead: c[0] && c[0].head, cnt };
    });
    check("Status buttons show the matching Tasks with their upper Tasks as group heads, down to the chosen level",
      grp.aMatch === "2.3.2.1,3.3.1.3,3.3.2.2,4.3.1.1" && grp.aHeads >= 6 && grp.bHeadMax === 2 && grp.bMatch === 4 && grp.cLeaf === grp.cDelayed && grp.cHeadMax <= 2 && grp.firstIsHead && grp.cnt === "선행 지연 2건", JSON.stringify(grp));
    const pd = await sx.evaluate(async () => {
      const idx = wbsData.findIndex(t => t.id === "2.4.1.1");
      WbsDetail.open(idx); await new Promise(r => setTimeout(r, 150));
      const ins = [...document.querySelectorAll("#wbsDetailPanel .pred-in")].map(i => i.value);
      const lines = [...document.querySelectorAll("#wbsDetailPanel .pred-line")].length;
      WbsDetail.open(wbsData.findIndex(t => t.id === "2.3.2.1")); await new Promise(r => setTimeout(r, 150));
      const warnLine = (document.querySelector("#wbsDetailPanel .pred-line.warn") || {}).textContent || "";
      WbsDetail.setPred(1, "2.3"); await new Promise(r => setTimeout(r, 150));          // 자기 상위 Task → 거부
      const afterBad = wbsData.find(t => t.id === "2.3.2.1").pred;
      WbsDetail.setPred(1, "2.3.1.1"); await new Promise(r => setTimeout(r, 150));
      const afterOk = wbsData.find(t => t.id === "2.3.2.1").pred;
      WbsDetail.setPred(1, ""); await new Promise(r => setTimeout(r, 150));
      WbsDetail.setPred(1, "2.4.1.1"); await new Promise(r => setTimeout(r, 150));   // 2.4.1.1 의 선행이 2.3.2.1 → 순환이라 거부
      const loop = wbsData.find(t => t.id === "2.3.2.1").pred;
      const cleared = wbsData.find(t => t.id === "2.3.2.1").pred;
      WbsDetail.close();
      return { ins, lines, warnLine: warnLine.replace(/\s+/g, " ").trim(), afterBad, afterOk, cleared, loop };
    });
    check("Detail panel: 3 predecessor inputs with name · status · plan end; own upper Task and loops (A→B→A) refused; set and clear",
      pd.ins.join() === "2.3.1.3,2.3.2.1,2.3.2.2" && pd.lines === 3 && /2\.2\.2\.2.*지연.*선행 지연/.test(pd.warnLine) && pd.afterBad === "2.2.2.2" && pd.afterOk === "2.2.2.2, 2.3.1.1" && pd.cleared === "2.2.2.2" && pd.loop === "2.2.2.2", JSON.stringify(pd));
    const rn = await sx.evaluate(() => {
      const name = id => (wbsData.find(t => t.id === id) || {}).name;
      const target = name("2.2.2.2");
      addSiblingTask(wbsData.findIndex(t => t.id === "2.2.2.1"));        // 2.2.2.2 앞에 Task 가 생겨 번호가 밀림
      const moved = wbsData.find(t => t.name === "ERP 생산계획 연계 개발").pred;
      const follows = name(moved) === target;
      deleteWbsRow(wbsData.findIndex(t => t.name === target)); closeConfirmDialog(true);   // 선행 Task 를 지우면 선행 지정도 빠짐 (실적이 있으면 먼저 물어봄)
      const afterDel = wbsData.find(t => t.name === "ERP 생산계획 연계 개발").pred || "";
      return { moved, follows, afterDel };
    });
    check("Predecessors follow renumbered WBS IDs, and a deleted predecessor is removed", rn.moved === "2.2.2.3" && rn.follows && rn.afterDel === "", JSON.stringify(rn));
    // WBS 엑셀식 편집 붙여넣기: 붙인 순서 · 레벨 = 트리, 다른 서브시스템 행과 맞추지 않음 / 덮어쓰기 · 전체 교체 / 단계 가중치 점검 · 다시 정하기 / 상위 행 삭제는 하위까지 묻고
    const wp = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const systems = [...new Set(wbsData.map(t => t.system))];
      const sys = systems[1], other = systems[2];
      const src = wbsData.filter(t => t.system === other), pick = src.slice(1, 6);
      const E = WbsSheetEditor;
      E.open(sys);
      const before = E._rows.length;
      E.applyPaste(0, 0, [["ID", "레벨", "Task", "가중치"]].concat(pick.map(t => [t.id, "L" + t.level, "COPY " + t.name, t.isLeaf ? "1" : ""])));
      const blk = E._rows.slice(1, 1 + pick.length);
      const order = blk.map(r => r.name).join("|") === pick.map(t => "COPY " + t.name).join("|");
      const levels = blk.map(r => r.level).join() === pick.map(t => t.level).join();
      const allNew = blk.every(r => r._dirtyKind === "new") && E._rows.length - before === pick.length;
      const srcUids = src.map(t => t._uid).join();
      E._commitApply(); await wait(200);
      const otherSame = wbsData.filter(t => t.system === other).map(t => t._uid).join() === srcUids;
      const ph = wbsData.find(t => t.system === sys && t.name === "COPY " + pick[0].name);
      const phaseW = !!ph && ph.level === 2 && parseFloat(ph.weight) > 0 && String(ph.id).startsWith(String(wbsData.find(t => t.system === sys && t.level === 1).id) + ".");
      E.open(sys);
      const n0 = E._rows.length;
      E.applyPaste(2, 3, [["X1"], ["X2"]]);
      const over = E._rows[2].name === "X1" && E._rows[3].name === "X2" && E._rows.length === n0;
      E.applyPaste(0, 0, [["레벨", "Task"], ["L1", "R"], ["L2", "P1"], ["L3", "T1"], ["L2", "P2"], ["L3", "T2"]], { replace: true });
      const repl = E._rows.map(r => r.level).join() === "1,2,3,2,3" && E._rows.map(r => r.name).join() === "R,P1,T1,P2,T2";
      E.close();
      const l2 = wbsData.filter(t => t.system === sys && t.level === 2);
      l2.forEach(t => { t.weight = 1; }); l2[0].weight = 0; rebuildAll();
      const zero = !(WbsWeight.phaseIssues(wbsData).get(l2[0]) || []).some(x => x.k === "zero");
      const std = WBSEngine.phasesOfSystem(sys); l2.forEach((t, i) => { if (std[i]) t.name = std[i].name; delete t.phaseKey; });   // 표준 단계 이름이면 [가중치 맞추기] 버튼이 유형 설정 값으로
      WbsWeight.tidy(); document.querySelector('#wbsWeightToolsModal [data-wwt="match"]')?.click(); document.getElementById("wbsWeightToolsModal")?.remove();
      const n = Math.min(l2.length, std.length), fixed = l2.slice(0, n).map(t => t.weight).join() === std.slice(0, n).map((p, i) => i ? p.weight : 0).join(), typed = !(WbsWeight.phaseIssues(wbsData).get(l2[0]) || []).length;
      const pi = wbsData.findIndex(t => t.system === sys && t.level === 3 && !t.isLeaf), kids = getSubtreeEndIndex(pi) - pi - 1, n1 = wbsData.length;
      deleteWbsRow(pi);
      const asked = document.getElementById("confirmDialogModal").style.display === "flex" && wbsData.length === n1;
      closeConfirmDialog(true); await wait(100);
      const gone = wbsData.length === n1 - kids - 1;
      return { order, levels, allNew, otherSame, phaseW, over, repl, zero, fixed, typed, asked, gone, kids };
    });
    check("WBS sheet paste: pasted order and levels make the tree, other subsystems' rows are never matched (new phase gets a weight); overwrite · replace-all; phase weight 0 = a phase not done: no warning, kept by [Tidy weights], the others take the weights of the type; deleting a parent asks and removes its subtree",
      Object.keys(wp).every(k => k === "kids" ? wp.kids > 0 : wp[k] === true), JSON.stringify(wp));
    // WBS 엑셀 편집: 삽입 · 삭제 · 복사해 끼워 넣기 · 실행 취소, [정리해 보기] = 반영 결과, 고른 서브시스템만 바뀜, ID 는 못 고침
    const ws = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), E = WbsSheetEditor;
      const sys = [...new Set(wbsData.map(t => t.system))].find(s => wbsData.filter(t => t.system === s && t.level === 4).length > 5);
      const others = () => JSON.stringify(wbsData.filter(t => t.system !== sys).map(t => [t._uid, t.id, t.level, t.name, t.pStart, t.aProg, t.pred || ""]));
      const mine = () => JSON.stringify(wbsData.filter(t => t.system === sys).map(t => [t._uid, t.id, t.level, t.name, t.pred || ""]));
      const o0 = others(), m0 = mine(), out = {};
      E.open(sys); await wait(50);
      const shown = () => E._rows.map(r => r.id).join(), ids0 = shown(), n0 = E._rows.length;
      out.idFixed = !document.querySelector('#wbsSheetBody td[data-wse="id"] :is(input, .lz-ed)');
      E.setCell(E._rows[3]._uid, "id", "9.9.9"); out.idKept = shown() === ids0 && !E.isDirty();
      const pi = E._rows.findIndex((r, i) => r.level === 3 && !r._isLeaf && E._rows[i + 1].level === 4), p = E._rows[pi], kids = WbsSheetRows.end(E._rows, pi) - pi - 1;
      E.insertRows(p._uid, true, 2);
      out.inserted = E._rows.length === n0 + 2 && E._rows[pi + 1].level === 4 && /^N\d+$/.test(E._rows[pi + 1].id) && GridSelect.sel(E.GRID).uids.length === 2;
      E.undo(); out.undone = shown() === ids0;
      E.selectRows([p._uid].concat(E._rows.slice(pi + 1, pi + 1 + kids).map(r => r._uid))); E.act("copy");
      const last = E._rows[pi + kids];
      E.insertCopied(last._uid, true);
      const cp = E._rows.slice(pi + kids + 1, pi + 2 * kids + 2);
      out.copied = cp.length === kids + 1 && cp.every(r => r._dirtyKind === "new" && r.aProg === "" && !r.aStart && !r.reqId) && cp[0].name === p.name && cp[0].level === 3 && cp[1].pStart === E._rows[pi + 1].pStart;
      cp[0].name = "SHEET COPY";
      E.removeRows([p._uid]);
      out.asks = document.getElementById("confirmDialogModal").style.display === "flex" && E._rows.length === n0 + kids + 1;
      closeConfirmDialog(true);
      out.removed = E._rows.length === n0 && E.removedCount() === kids + 1;
      out.wbsUntouched = mine() === m0 && others() === o0;
      E.tidy(); await wait(50);
      out.tidied = !!E._tidy && !E._rows.some(r => /^N\d+$/.test(r.id)) && mine() === m0 && others() === o0;
      const view = JSON.stringify(E._rows.map(r => [r._uid, r.id, r.level, r.name, r.pred]));
      E.tryClose(); out.closeAsks = document.getElementById("confirmDialogModal").style.display === "flex" && E._open; closeConfirmDialog(false);
      // 레벨은 저절로 맞추지 않음: 고르기 상자는 그 행만, 정리하지 않으면 반영이 막힘
      const lp = E._rows.findIndex((r, i) => r.level === 3 && !r._isLeaf && E._rows[i + 1].level === 4), kid = E._rows[lp + 1];
      E.setCell(E._rows[lp]._uid, "level", 2); await wait(30);
      out.levelOnly = E._rows[lp].level === 2 && kid.level === 4 && E.needsTidy();
      E.apply(); out.applyWaits = document.getElementById("confirmDialogModal").style.display !== "flex" && E._open;
      E.undo(); E.tidy(); await wait(30);
      out.tidyOk = !E.needsTidy() && JSON.stringify(E._rows.map(r => [r._uid, r.id, r.level, r.name, r.pred])) === view;
      E._commitApply(); await wait(200);
      out.same = mine() === view;
      out.others = others() === o0;
      out.closed = !E._open && wbsData.some(t => t.name === "SHEET COPY");
      return out;
    });
    check("WBS sheet editor: ID read-only; insert, undo, copy-insert, delete with children; tidy preview equals the applied result; only the chosen subsystem changes",
      Object.values(ws).every(v => v === true), JSON.stringify(ws));
    // 표 편집 공통 모듈(GridSelect): 등록된 모든 목록에서 행 복사 · 넣기 · 삭제 · 채우기 · 여러 단계 실행 취소
    const sg = await sx.evaluate(require("./staff_grid_check.js"));
    check("Staffing table: Excel copy / paste (rows, whole sheet, name table), fill, clear, delete, undo and keys through the shared grid modules; total before the months", Object.values(sg).every(v => v === true), JSON.stringify(sg));
    const gs = await sx.evaluate(require("./grid_check.js"));
    check("Shared grid module: copy / insert / delete rows, fill down and multi-step undo work on every registered list; members offer cells only",
      Object.values(gs).every(v => !/false|offered/.test(v)), JSON.stringify(gs));
    // 담당자 = 멤버 ID: 열면 이름이 ID 로 바뀌고 화면은 이름, 이름을 바꿔도 자료는 그대로 · 같은 이름 둘도 구분 (Who · RowRules.isMe)
    const mr = await sx.evaluate(() => {
      const t = wbsData.find(x => x.owner && Who.user(x.owner));
      if (!t) return { none: true };
      const u = Who.user(t.owner), old = u.name, id = t.owner;
      const shown = ListKit.val ? Who.name(t.owner) === old : true;
      const typed = Who.id(old) === u.empNo && Who.id("협력사 홍길동") === "협력사 홍길동";
      const found = VList.textOf({ o: {} }, t).includes(String(old).toLowerCase());   // 찾기(Ctrl+F · WBS)가 이름으로도 찾음
      MemberList.set(u, "name", old + "B");
      const after = { same: t.owner === id, shown: Who.name(t.owner) === old + "B", mine: RowRules.ownsTask(t, wbsData, u) };
      const other = projectUsers.find(x => x !== u && x.name);
      MemberList.set(u, "name", other.name);
      const dup = u.name === other.name && Who.name(u.empNo) === `${other.name}(${u.empNo})`;
      MemberList.set(u, "name", old);
      return { shown, typed, found, after, dup, back: Who.name(t.owner) === old };
    });
    check("Owners are stored as member IDs: names shown on screen, typed names become IDs (non-members stay text), renaming a member keeps their tasks, same names are told apart",
      !mr.none && mr.shown && mr.typed && mr.found && mr.after.same && mr.after.shown && mr.after.mine && mr.dup && mr.back, JSON.stringify(mr));
    // 붙여넣기 엔진보다 먼저 읽히는 설정 화면 파일도 등록이 됨 (예전에는 읽는 순서 때문에 조용히 빠짐)
    const pr = await sx.evaluate(() => ["subsystemsMetaTable", "memberTable", "milestoneTable"].filter(t => !GridPaste._configs[t]));
    check("Excel paste is registered on the subsystem, member and milestone tables", pr.length === 0, JSON.stringify(pr));
    // 서브시스템 이름 바꾸기 = 그 이름을 쓰는 모든 자료(멤버 담당 · 결함 · 회의 · 주간보고 · 외부 의존 …)를 함께 / 자료가 있으면 지우기 막음 (datasets.js sys)
    const sr = await sx.evaluate(async () => {
      const old = subsystemsMeta[1].name, nu = old + "_NEW";
      const before = SubsysData.usage(old), kinds = Object.keys(before);
      const users = projectUsers.filter(u => !SubsysList.isAll(u.subsystem) && SubsysList.has(u.subsystem, old)).length;
      await updateSubsystemName(1, nu);
      const after = SubsysData.usage(nu), gone = Object.keys(SubsysData.usage(old)).length === 0;
      const same = kinds.every(k => after[k] === before[k]);
      const usersAfter = projectUsers.filter(u => !SubsysList.isAll(u.subsystem) && SubsysList.has(u.subsystem, nu)).length;
      const n0 = subsystemsMeta.length;
      await SubsysMeta.remove(1);
      const blocked = subsystemsMeta.length === n0 && document.getElementById("daConfirmModal").style.display === "flex" && document.getElementById("daConfirmOk").disabled; DataAdmin.closeAsk(false);
      await updateSubsystemName(1, old);
      return { kinds: kinds.length, gone, same, users, usersAfter, blocked, back: !Object.keys(SubsysData.usage(nu)).length };
    });
    check("Renaming a subsystem renames it in every dataset (members' assignment, defects, meetings, weekly reports, dependencies ...); deleting one with data asks to delete the data together and to type its name",
      sr.kinds >= 3 && sr.gone && sr.same && sr.users > 0 && sr.usersAfter === sr.users && sr.blocked && sr.back, JSON.stringify(sr));
    await sx.reload(); await sx.waitForTimeout(1500);   // 위 편집은 저장하지 않았으므로 다시 열면 저장된 샘플 그대로
    if (await sx.evaluate(() => document.getElementById("securityLockOverlay").style.display !== "none").catch(() => false)) await pickWorker(sx, "admin", SPW, spid);
    await waitApp(sx);
    const vw = await sx.evaluate(async () => {
      GShell.go("tab-gantt"); await new Promise(r => setTimeout(r, 400));
      const dots = document.querySelectorAll("#ganttRowsContainer .gantt-pred-dot").length;
      const c = CheckList.collect(null, false);
      const g = TodoCenter.autoGroups().groups.find(x => x.key === "pred");
      const rep = WeeklyExport.takeSnapshot({ startDate: projectConfig.reportDate, endDate: projectConfig.reportDate, nextStartDate: projectConfig.reportDate, nextEndDate: projectConfig.reportDate });
      return { dots, hit: c.predHit.length, grp: g ? g.items.length : -1, snap: (rep.depReport || []).filter(x => x.kind === "pred").map(x => x.id).join() };
    });
    check("Gantt orange dot and check list '선행 지연 영향' list the same 4 Tasks; the weekly report snapshot carries the predecessor status rows",
      vw.dots === 4 && vw.hit === 4 && vw.grp === 4 && vw.snap.split(",").length === 5, JSON.stringify(vw));
    const xlp = await sx.evaluate(() => {
      const raw = { id: "9.1", level: "2", system: "MES", name: "x", pred: "1.2, 1.3;1.4 1.5" };
      return { norm: ExcelSync._normalizeRowData("wbs", raw, 0).pred, col: ExcelSync.TAB_SCHEMAS.wbs.some(c => c.key === "pred" && c.label === "선행 Task") };
    });
    const wbsX = await grab(sx, 'DataIO.download("wbs")');
    check("Excel WBS has a '선행 Task' column; upload reads up to 3 predecessors", !!wbsX && xlp.col && xlp.norm === "1.2, 1.3, 1.4", JSON.stringify({ xlp, file: wbsX && wbsX.name }));
    const ci = await sx.evaluate(() => {
      const out = {};
      const box = document.createElement("div"); box.innerHTML = '<button class="btn btn-sm" data-btn="save">✅ 체크인</button>'; document.body.appendChild(box);
      for (const th of ["light", "dark", "pop"]) {
        changeTheme(th); Icons.apply(box);
        const b = box.querySelector("button"), svg = b.querySelector("svg");
        out[th] = svg ? getComputedStyle(svg).color === getComputedStyle(b).color : "no-svg";
      }
      changeTheme("light"); box.remove();
      return out;
    });
    check("Check-in button: the ✅ icon takes the button text colour in every theme (no green on blue)", Object.values(ci).every(v => v === true), JSON.stringify(ci));
    console.log("\n[fixes on the sample project]");
    // VOC 단계 필터는 SimpleL 화면에 없음 (1.9.0) — 그 필터로 추가하는 시험은 지움
    const v2 = await sx.evaluate(async () => {
      GShell.go("tab-matrix"); await new Promise(r => setTimeout(r, 400));
      const c = document.getElementById("phaseDefectBox"), d = Metrics.defectStats(defectData, projectConfig.reportDate);
      return { shown: !!c && !c.hidden, total: d.total, open: d.open, text: c ? c.textContent.replace(/\s+/g, " ").slice(0, 160) : "" };
    });
    check("Test defect status (Phase progress) comes from the defect list (defectData) and shows its counts", v2.shown && v2.total > 0 && v2.text.includes(String(v2.total)), JSON.stringify(v2));
    const v3 = await sx.evaluate(async () => {
      GShell.go("tab-mywork"); await new Promise(r => setTimeout(r, 300));
      const me = TodoCenter.me();
      todosData.push({ id: "TD-E2E", owner: me, kind: "todo", title: "연결 수정 시험", due: "", priority: "M", link: null, done: false, doneAt: "", createdAt: "2027-06-04 09:00:00" });
      TodoCenter.edit("TD-E2E"); await new Promise(r => setTimeout(r, 150));
      document.querySelector('[data-todo-edit="linkType"]').value = "VOC";
      document.querySelector('[data-todo-edit="linkId"]').value = "VOC-MES-01";
      TodoCenter.saveEdit("TD-E2E"); await new Promise(r => setTimeout(r, 150));
      const a = JSON.stringify(todosData.find(t => t.id === "TD-E2E").link);
      TodoCenter.edit("TD-E2E"); await new Promise(r => setTimeout(r, 150));
      document.querySelector('[data-todo-edit="linkType"]').value = "";
      TodoCenter.saveEdit("TD-E2E"); await new Promise(r => setTimeout(r, 150));
      const b = todosData.find(t => t.id === "TD-E2E").link;
      todosData.splice(todosData.findIndex(t => t.id === "TD-E2E"), 1);
      return { a, b };
    });
    const v3m = await sx.evaluate(async () => {
      const box = document.getElementById("todoNewTitle");
      box.value = "첫 줄\n둘째 줄"; TodoCenter.add(); await new Promise(r => setTimeout(r, 300));
      const t = todosData.filter(x => x.kind !== "hide").slice(-1)[0];
      const li = [...document.querySelectorAll("#homeTodoContainer .todo-title")].find(x => x.textContent.includes("첫 줄"));
      const out = { tag: box.tagName, title: t && t.title, br: !!(li && li.querySelector("br")) };
      if (t) todosData.splice(todosData.indexOf(t), 1);
      return out;
    });
    check("My Work: a to-do can have several lines (textarea, shown with line breaks)", v3m.tag === "TEXTAREA" && v3m.title === "첫 줄\n둘째 줄" && v3m.br, JSON.stringify(v3m));
    check("My Work: a to-do's link can be changed and removed when editing", /^\{"type":"VOC","id":"VOC-MES-01","uid":"[^"]+"\}$/.test(v3.a) && v3.b === null, JSON.stringify(v3));
    const v4 = await sx.evaluate(async () => {
      GShell.go("tab-gantt"); await new Promise(r => setTimeout(r, 400));
      document.getElementById("ganttBlSlip").checked = true; renderGantt();
      const slips = [...document.querySelectorAll("#ganttRowsContainer .gantt-bslip")].map(x => x.textContent);
      const legend = document.getElementById("ganttBaselineBar").textContent.replace(/\s+/g, " ");
      document.getElementById("ganttBlSlip").checked = false;
      BaselineUI.clear(); await new Promise(r => setTimeout(r, 150));
      document.getElementById("confirmDialogOkBtn").click(); await new Promise(r => setTimeout(r, 400));
      const cleared = { list: Baseline.list(projectConfig).length, bHist: wbsData.filter(t => t.bHist).length, lines: document.querySelectorAll("#ganttRowsContainer .gantt-bline").length,
        btn: /기준선 확정/.test(document.getElementById("ganttBaselineBar").textContent) };
      return { slips, legend, cleared };
    });
    check("Gantt: baseline legend + buttons, slipped days in red (+7일), [밀린 Task만]; [기준선 삭제] clears the history",
      v4.slips.length >= 2 && v4.slips.every(x => x === "+7일") && /기준선 다시 확정/.test(v4.legend) && /기준선 삭제/.test(v4.legend) && v4.cleared.list === 0 && v4.cleared.bHist === 0 && v4.cleared.lines === 0 && v4.cleared.btn, JSON.stringify(v4));
    const v5 = await sx.evaluate(async () => {
      GShell.go("tab-master"); MasterSubTabs.show("holiday"); await new Promise(r => setTimeout(r, 400));
      const cards = [...document.querySelectorAll("#masterSub-holiday .pane-grid-2 > .card")];
      const h = cards.map(c => Math.round(c.getBoundingClientRect().height)), t = cards.map(c => Math.round(c.getBoundingClientRect().top));
      // 같은 줄(위치가 같은 카드)끼리 높이가 같은지 — 넓은 카드는 한 줄을 다 씀
      const rows = {}; cards.forEach((c, i) => { (rows[t[i]] = rows[t[i]] || []).push(i); });
      const pairs = Object.values(rows).filter(r => r.length > 1);
      return { n: cards.length, wide: cards.filter(c => c.classList.contains("pg-wide")).length, pairs: pairs.length, even: pairs.every(r => r.every(i => h[i] === h[r[0]])),
        wideFull: cards.filter(c => c.classList.contains("pg-wide")).every(c => (rows[Math.round(c.getBoundingClientRect().top)] || []).length === 1) };
    });
    check("Project extra info: 2-column rows of equal height; wide cards take the full row", v5.n >= 4 && v5.pairs >= 1 && v5.even && v5.wideFull, JSON.stringify(v5));
    console.log("\n[Phase progress]");
    // (Summary · Dashboard 화면은 SimpleL 에서 새 현황 화면으로 바뀜 — Phase 진척만 시험)
    const s16 = await sx.evaluate(async () => {
      const d = {};
      GShell.go("tab-matrix"); await new Promise(r => setTimeout(r, 500));
      // (기준선은 앞 시험에서 지웠으므로 여기서는 지연 표시만 — 기준선 +N일은 단위 시험 phaseIssues)
      const cell = [...document.querySelectorAll("#phaseMatrixContainer td.pm-cell")].find(td => /지연 1/.test(td.textContent));
      d.cell = cell ? cell.textContent.replace(/\s+/g, " ").trim() : "";
      d.deliv = document.querySelectorAll("#phaseDelivTable tbody tr").length;
      const vb = document.getElementById("phaseVocStageBox"); d.vocStage = !!vb && vb.children.length > 0 && /VOC|접수|요건|설계|테스트/.test(vb.textContent);   // 단계별 VOC (숫자 카드 모양)
      if (cell) { cell.click(); await new Promise(r => setTimeout(r, 500)); }
      d.wbs = { tab: document.querySelector(".tab-pane.active").id, sys: document.getElementById("wbsSubsystemFilter").value, phase: document.getElementById("wbsPhaseFilter").value, rows: document.querySelectorAll("#wbsTableBody tr:not(.gp-new-row)").length };
      return d;
    });
    check("Phase progress: cells show 지연 n (· 기준선 +N일) and open that phase in WBS; [3] deliverables by phase; [4] VOC by stage",
      /지연 1/.test(s16.cell) && s16.deliv >= 3 && s16.vocStage && s16.wbs.tab === "tab-wbs" && s16.wbs.sys !== "ALL" && s16.wbs.phase !== "ALL" && s16.wbs.rows > 0, JSON.stringify(s16));
    // 전체 진척률의 PMO: 기본 제외 → 설정에서 포함하면 화면 · 주간보고 · 종합보고서가 같은 숫자로 바뀜
    const pmo = await sx.evaluate(async () => {
      const tot = () => { renderPhaseMatrix(); return document.querySelector("#integratedProgressBody .matrix-total-row"); };
      const nums = () => { const w = WBSEngine.weightedProgress(wbsData.filter(t => t.level === 1)), m = ReportExporter._collectMetrics(), k = MilestoneDeck.collect(), c = [...tot().children].slice(1, 3).map(x => parseFloat(x.textContent)); return [[w.plan, w.actual], [m.totalPlan, m.totalActual], [k.totalPlan, k.totalAct], c].map(x => x.join("/")); };
      const same = a => a.every(x => x === a[0]), set = async v => { document.getElementById("cfgProgressMgmt").value = v; ProgressBasisManager.apply(); await new Promise(r => setTimeout(r, 400)); };
      const root = wbsData.find(t => t.level === 1 && WBSEngine.isMgmtSystem(t.system)), o = {}; ProgressBasisManager.render();
      o.def = document.getElementById("cfgProgressMgmt").value; o.out = nums(); o.sameOut = same(o.out); o.note = /PMO 제외/.test(tot().textContent); o.adj = root._adjPct;
      await set("IN"); o.in = nums(); o.sameIn = same(o.in); o.noteIn = /PMO 제외/.test(tot().textContent); o.adjIn = root._adjPct;
      await set("OUT"); o.back = nums()[0] === o.out[0]; return o;
    });
    check("Overall progress: PMO left out by default, a project setting puts it in; screen · weekly metrics · milestone report agree",
      pmo.def === "OUT" && pmo.sameOut && pmo.note && pmo.adj === 0 && pmo.sameIn && !pmo.noteIn && pmo.adjIn > 0 && pmo.back, JSON.stringify(pmo));
    // 요구사항별 진척: 모든 유형 · 상태 합 = 전체 · 개선과제형은 처음부터 펼침 · 누르면 펼침/접힘, 단계별 표에 개선과제형 포함, PPT · 스냅샷도 같은 줄
    const rqp = await sx.evaluate(async () => {
      GShell.go("tab-matrix"); await new Promise(r => setTimeout(r, 400));
      const o = {}, q = s => document.querySelectorAll("#reqProgressTable " + s), rows = ReqProgress.reportRows();
      o.sys = q("tbody .rp-toggle").length; o.want = rows.length;
      o.sum = rows.every(d => d.done + d.hold + d.prog + d.late + d.ready + d.none === d.total);
      const isReq = s => subsystemsMeta.find(m => m.name === s).type === "REQ", open = () => [...q('tbody .rp-toggle[aria-expanded="true"]')].map(b => b.textContent.replace(/[▾▸]/g, "").trim());
      o.open = open().length > 0 && open().every(isReq);
      const wid = () => [...q("thead th")].map(t => Math.round(t.getBoundingClientRect().width)).join(), w0 = wid();
      const b = [...q("tbody .rp-toggle")].find(x => x.getAttribute("aria-expanded") === "false"), name = b.textContent.replace(/[▾▸]/g, "").trim();
      b.click(); o.opened = open().includes(name);
      const bg = c => getComputedStyle(document.querySelector("#reqProgressTable " + c)), y = bg(".rp-sys.is-open td"), z = bg(".rp-req td"), ref = getComputedStyle(document.querySelector("#integratedProgressBody td"));
      o.look = wid() === w0 && y.backgroundColor !== z.backgroundColor && y.backgroundColor === ref.backgroundColor && y.fontSize === ref.fontSize && document.querySelectorAll("#reqProgressTable table").length === 0;
      o.pmo = !rows.some(d => WBSEngine.isMgmtSystem(d.sys)) && subsystemsMeta.some(m => WBSEngine.isMgmtSystem(m.name)); ReqProgress.toggle(name); o.closed = !open().includes(name);
      // 머리글 [서브시스템]: 펼친 것이 있으면 모두 접기 → 다시 누르면 모두 펼치기, 요구사항 줄은 보조 글 크기
      const all = () => document.querySelector("#reqProgressTable thead .rp-toggle").click(), keep = Object.assign({}, ReqProgress._open);
      all(); const shut = open().length === 0 && q(".rp-req").length === 0; all(); o.all = shut && open().length === o.sys;
      ReqProgress._open = keep; ReqProgress.render(ReqProgress._systems);
      o.phase = subsystemsMeta.every(m => [...document.querySelectorAll("#phaseMatrixContainer tbody td:nth-child(2)")].some(td => td.textContent.trim() === m.name));
      const deck = ExecDeck.build(ExecDeck.week().weekNum || ExecDeck.week());
      o.slide = deck.slides.some(x => x.name === "요구사항별 진척"); o.issues = TestKit.layoutIssues(deck).length;
      o.snap = WeeklyExport.takeSnapshot(weeklyReportsData.find(r => r.startDate && r.nextEndDate)).reqProg.length;
      return o;
    });
    check("Progress by requirement: every type in one table, states add up, improvement type open first, phase table covers every subsystem, weekly PPT slide; subsystem rows look like the other tables on the page, requirement rows differ, one header button folds and unfolds all, PMO left out",
      rqp.sys > 1 && rqp.sys === rqp.want && rqp.sum && rqp.open && rqp.opened && rqp.closed && rqp.look && rqp.all && rqp.pmo && rqp.phase && rqp.slide && !rqp.issues && rqp.snap === rqp.want, JSON.stringify(rqp));
    // 투입 인력 (PM 이상): 샘플 9명 · 직접 고친 계획은 [기간으로 계획 채우기] 에도 그대로 · 실적 = 계획은 빈 칸만 · PPT 는 골랐을 때만
    const stf = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      GShell.go("tab-staffing"); await wait(400);
      o.rows = document.querySelectorAll("#staffTable tbody tr.stf-plan-row").length;
      o.kpi = document.querySelectorAll("#stfKpis .stf-kpi").length;
      const r = staffingData.find(x => x.empNo === "mes_jung"), k = "2027-09", inp = document.querySelector(`#staffTable [data-u="${r._uid}"][data-f="plan"][data-m="${k}"]`);
      inp.value = "0.3"; inp.dispatchEvent(new Event("change", { bubbles: true })); await wait(200);
      StaffList.fillPlan(); await wait(100);
      o.manual = r.plan[k] === 0.3 && r.manual[k] === true && r.plan["2027-02"] > 0 && r.plan["2027-02"] < 1;
      const before = r.actual["2027-06"]; delete r.actual["2027-05"];
      StaffList.actualFromPlan(); await wait(100); closePromptDialog(true); await wait(200);
      o.fill = r.actual["2027-05"] === r.plan["2027-05"] && r.actual["2027-06"] === before && r.actual["2027-07"] === undefined;
      o.tbd = staffingData.some(x => x.empNo === "TBD");
      // 보는 방식: PM · PMO 전체 · PL · 멤버 없음 — 권한 표 PERMISSIONS.staffing
      o.pmOnly = AuthManager.canAccessTab("PM", "tab-staffing") && !AuthManager.canAccessTab("LEAD", "tab-staffing") && !AuthManager.canAccessTab("MEMBER", "tab-staffing")
        && PERMISSIONS.staffing.full.includes("PM") && PERMISSIONS.staffing.full.includes("PMO") && PERMISSIONS.write.staffing.includes("PMO") && !PERMISSIONS.write.master.includes("PMO")
        && RowRules.maskName("김철수 선임") === "김*수 선임";
      const keep = JSON.stringify((projectConfig.exportSettings || {}).deck || null), wn = ExecDeck.week();
      TestKit.deckPreset("detail"); o.notInPreset = !ExecDeck.build(wn).slides.some(x => /투입 인력/.test(x.name));
      ExecDeck.saveOptions({ preset: "custom", sections: ExecDeck.options().sections.concat(["staffing"]) });
      o.slide = ExecDeck.build(wn).slides.some(x => /투입 인력/.test(x.name));
      projectConfig.exportSettings.deck = JSON.parse(keep) || undefined; if (!projectConfig.exportSettings.deck) delete projectConfig.exportSettings.deck;
      return o;
    });
    check("StaffList (PM · PMO all, PL none): sample 9 people, hand-edited plan kept by [Fill plan], [Actual = plan] fills empty months only, PPT slide only when selected",
      stf.rows === 9 && stf.kpi === 5 && stf.manual && stf.fill && stf.tbd && stf.pmOnly && stf.notInPreset && stf.slide, JSON.stringify(stf));
    // 공식 종합보고서: 보고 구분마다 국내 IT 보고서 순서의 목차 · 절 고르기 · 제목 직접 입력 · 장 · 절 · 쪽 번호 자동
    const msd = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      const keep = JSON.stringify((projectConfig.exportSettings || {}).milestone || null);
      ReportTabs.open ? ReportTabs.open("milestone") : null; await wait(300); ReportTabs.show("milestone"); await wait(400);
      o.ui = document.querySelectorAll("#msDeckOutline input[type=checkbox]").length >= 20 && document.querySelectorAll("#msDeckSlides li").length > 10;
      const texts = d => d.slides.map(sl => sl.els.map(e => TestKit.elText(e)).join(" "));   // 표 칸 글자 포함
      const mid = MilestoneDeck.build("midterm", "exec_red"), tx = texts(mid);
      o.toc = mid.slides[1].name === "목차" && /1\. 사업 개요/.test(tx[1]) && /2\.1/.test(tx[1]);
      o.pages = !tx.some(t => t.indexOf("%%PG%%") !== -1) && tx[2].indexOf(`3 / ${mid.slides.length}`) !== -1 && /1\.1 /.test(tx[2]);
      o.noAction = !MilestoneDeck.outlinePlan("completion", ["toc"].concat(Object.keys(MilestoneDeck.CATALOG))).chapters.some(ch => ch.items.some(i => i.key === "action"));
      const n0 = mid.slides.length;
      document.querySelector('#msDeckOutline input[data-change-args*="dashboard"]').click(); await wait(200);
      o.toggle = MilestoneDeck.build("midterm", "exec_red").slides.length === n0 - 1;
      const ti = document.getElementById("msTitle"); ti.value = "2027 MES 구축 중간보고"; ti.dispatchEvent(new Event("change", { bubbles: true })); await wait(200);
      const d2 = MilestoneDeck.build("midterm", "exec_red");
      o.title = texts(d2)[0].indexOf("2027 MES 구축 중간보고") !== -1 && d2.meta.fileName === `${ProjectCode.fileHead()}_중간보고서_${DayUtil.today().replace(/-/g, "")}.pptx`;
      o.head = ProjectCode.cur() ? ProjectCode.fileHead() === `[${ProjectCode.cur()}] ${projectConfig.projectName}` : !!ProjectCode.fileHead();
      MilestoneDeck.resetSections(); await wait(100);
      o.reset = MilestoneDeck.build("midterm", "exec_red").slides.length === n0;
      o.types = ["kickoff", "completion"].map(t => { const d = MilestoneDeck.build(t, "mono_gray"); return d.slides.length > 10 && ExecDeck.toPptxBlob(d).size > 20000; }).join();
      o.layout = ["kickoff", "midterm", "completion"].map(t => TestKit.layoutIssues(MilestoneDeck.build(t, "exec_red")).join(" / ")).join("") || "ok";
      // 장 크기 16:9: 같은 장표를 가로로 넓힘 (표가 장 밖으로 나가지 않음) · 종합보고서 디자인 = 주간보고 디자인 목록 (예전 값 exec_red · mono_gray 도 읽음)
      const ow = ExecDeck.options, wk = ExecDeck.week();
      ExecDeck.options = () => Object.assign(ow.call(ExecDeck), { size: "wide" });
      const wd = ExecDeck.build(wk && wk.weekNum !== undefined ? wk.weekNum : wk);
      ExecDeck.options = ow;
      const right = Math.max(...wd.slides.slice(1).map(sl => Math.max(...sl.els.map(e => (e.x || 0) + (e.w || 0)))));
      o.wide = wd.wide16x9 && !wd.nativeA4 && right > 12.5 && right <= 13.34 && TestKit.layoutIssues(wd).length === 0 && ExecDeck.toPptxBlob(wd).size > 20000;
      o.themes = MilestoneDeck.THEMES.map(t => t.id).join() === ExecDeck.DESIGNS.filter(d => !d.isCustom).map(d => d.id).join() && MilestoneDeck.themeInfo("mono_gray").id === "minimal";
      projectConfig.exportSettings.milestone = JSON.parse(keep) || undefined; if (!projectConfig.exportSettings.milestone) delete projectConfig.exportSettings.milestone;
      return o;
    });
    check("Official report: outline per report type with TOC, numbered sections and pages, section toggle, custom title (no action items in completion); tables stay inside the page",
      msd.ui && msd.toc && msd.pages && msd.noAction && msd.toggle && msd.title && msd.head && msd.reset && msd.types === "true,true" && msd.layout === "ok", JSON.stringify(msd));
    check("Weekly PPT slide size 16:9 widens the same slides (tables stay inside); milestone report designs come from the weekly design list", msd.wide && msd.themes, JSON.stringify({ wide: msd.wide, themes: msd.themes }));
    // 회의 화면: 서브시스템 이름에 따옴표 · 꺾쇠가 있어도 선택 목록이 깨지지 않음 / 프로젝트 목록의 [새 프로젝트] = 신규 · 샘플 추가 창
    const esc = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), keep = subsystemsMeta[0].name;
      subsystemsMeta[0].name = 'A"<b>x</b>';
      MeetingManager.openNewMeetingModal(); await wait(200);
      const sel = document.getElementById("modalMtgSystem");
      const o = { opt: [...sel.options].some(x => x.value === 'A"<b>x</b>' && x.textContent === 'A"<b>x</b>'), noTag: !sel.querySelector("b") };
      MeetingManager.closeMeetingModal(); subsystemsMeta[0].name = keep;
      await WorkFile.toggle(); await wait(200);
      const b = document.querySelector('#wfPop [data-click="WorkFile.newProject"]');
      if (b) { b.click(); await wait(200); o.wizard = getComputedStyle(document.getElementById("projectCreateModal")).display !== "none";
        const nm = document.getElementById("pmWizName"); nm.value = "2027 차세대 ERP 고도화"; ProjectManager.onWizardNameInput(nm.value); o.code = document.getElementById("pmWizCode").value; o.today = DayUtil.today().replace(/-/g, "");
        ProjectManager.closeCreateWizard(); }
      return o;
    });
    check("Meeting form escapes subsystem names; [new project] in the work-file chip menu opens the new / sample project window",
      esc.opt && esc.noTag && esc.wizard === true && /^\d{6}-\d{6}$/.test(esc.code) && esc.code.startsWith(esc.today.slice(2)), JSON.stringify(esc));
    // 암호 저장 형식: 새로 정한 암호는 PBKDF2 형식, 예전 형식(1차 해시 그대로)은 맞게 들어오면 그 자리에서 PBKDF2 로 바뀜
    const pw = await sx.evaluate(async () => {
      const o = {}, admin = ProjectContext.findAny("admin") || AuthManager.findUser("admin");
      o.adminNew = /^pbkdf2\$/.test(String(admin && admin.pwdHash));
      // 예전 형식은 저장된 계정에 넣어 봄 — 로그인 확인은 JS 서버가 저장본으로 함
      const stored = () => LocalBackend._accounts().list.find(x => x.empNo === "pmo_kim");
      await LocalBackend.setAccount(Object.assign({}, stored(), { pwdHash: await AuthManager.hashPassword("Legacy2026x!") }), "test-legacy");
      o.legacyOk = (await AuthManager._verifyLocal("pmo_kim", "Legacy2026x!")).ok;
      const after = stored();
      o.upgraded = /^pbkdf2\$100000\$/.test(String(after.pwdHash));
      o.againOk = (await AuthManager._verifyLocal("pmo_kim", "Legacy2026x!")).ok;
      o.wrongNo = !(await AuthManager._verifyLocal("pmo_kim", "Wrong2026x!")).ok;
      return o;
    });
    check("Passwords: new ones stored as PBKDF2; an old-format password still logs in and is upgraded on the spot",
      pw.adminNew && pw.legacyOk && pw.upgraded && pw.againOk && pw.wrongNo, JSON.stringify(pw));
    // 시스템 관리자 권한은 시스템 관리자만 줌 · PM 은 PM · PL · 멤버 역할만
    const ra = await sx.evaluate(() => {
      const keep = AuthManager.currentUser, pm = ProjectContext.findAny("pmo_kim") || AuthManager.findUser("pmo_kim");
      const tgt = projectUsers.findIndex(u => !ProjectContext.isAdminUser(u) && u.empNo !== "pmo_kim" && ProjectContext.member(u, ProjectContext.current));
      AuthManager.currentUser = AuthManager._buildSessionUser(pm);
      MemberList.render();
      const opts = [...document.querySelectorAll("#memberTableBody select")].some(s => [...s.options].some(o => o.value === "SYS_ADMIN" && !s.disabled));
      ProjectManager.setUserAssignment(tgt, "role", "SYS_ADMIN");
      const o = { pmOpt: opts, pmGrant: ProjectContext.isAdminUser(projectUsers[tgt]) };
      ProjectManager.setUserAssignment(tgt, "role", "LEAD"); o.pmLead = ProjectContext.member(projectUsers[tgt], ProjectContext.current).role === "LEAD";
      AuthManager.currentUser = keep; MemberList.render();
      return o;
    });
    check("System admin rights: only a system admin can grant them; a PM sees no admin option and cannot grant it, but can set PM · PL · member roles", !ra.pmOpt && !ra.pmGrant && ra.pmLead, JSON.stringify(ra));
    // 복원 지점: 지우기 단추 · 관리자는 프로젝트를 골라 봄
    const bk = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      GShell.go("tab-merge"); SubTabs.show("merge", "points"); BackupHistoryManager.createBackupSnapshot("시험1", "ALL", false); BackupHistoryManager.createBackupSnapshot("시험2", "ALL", false);
      await BackupHistoryManager.renderBackupHistoryTable(); await wait(200);
      const pick = document.getElementById("bkSnapProject"), n0 = BackupHistoryManager.snapshots.length;
      const o = { pick: !!pick && !pick.hidden && pick.value === ProjectContext.current, opts: pick ? pick.options.length : 0, del: document.querySelectorAll('#backupHistoryTableBody [data-click="BackupHistoryManager.remove"]').length };
      document.querySelector('#backupHistoryTableBody [data-click="BackupHistoryManager.remove"]').click(); await wait(200);
      document.getElementById("confirmDialogOkBtn").click(); await wait(300);
      o.after = BackupHistoryManager.snapshots.length === n0 - 1;
      return o;
    });
    check("Restore points: each row has a delete button (asks first); the admin can pick the project to list", bk.pick && bk.opts >= 2 && bk.del >= 2 && bk.after, JSON.stringify(bk));
    // 외부 의존 · 선행 Task 현황: 현황 › 지연·이슈 카드 · 주간보고 자동 수집(체크 · 한 줄 조치 · ✓) · 보기 · PPT · 메일 (샘플 W23)
    const ds = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      GShell.go("tab-ops-v2"); await wait(700);
      const root = document.getElementById("opsV2Root");
      // KPI 카드 대신 한 줄 배너, 조각을 누르면 「지연 · 미결 현황」 카드가 그 보기로
      o.kpi = root.querySelectorAll(".kpi-card").length;
      o.line = root.querySelectorAll(".ops-line .ops-line-seg").length;
      root.querySelector('.ops-line-seg[data-v2-val="외부 의존"]').click(); await wait(300);
      const tsec = () => document.querySelector('#opsV2Root [data-ops-sec="tracker"]');
      o.depRows = tsec().querySelectorAll(".dep-st-table tbody tr").length;
      o.boxes = [...tsec().querySelectorAll(".dep-bk-n")].map(x => x.textContent).join();
      tsec().querySelector(".dep-bk").click(); await wait(300);   // 필요일 지남 칸만
      o.pastOnly = tsec().querySelectorAll(".dep-st-table tbody tr").length;
      DepStatus.setFilter("dep", "ALL");
      tsec().querySelector('[data-v2-val="선행 Task"]').click(); await wait(300);
      o.predRows = tsec().querySelectorAll(".dep-st-table tbody tr").length;
      DepStatus.setFilter("pred", "chain"); await wait(200);
      o.chainOnly = tsec().querySelectorAll(".dep-st-table tbody tr").length;
      DepStatus.setFilter("pred", "ALL");
      tsec().querySelector('[data-v2-val="ALL"]').click(); await wait(300);
      o.delayTable = tsec().querySelectorAll("tbody tr").length > 0 && !tsec().querySelector(".dep-st-table");
      // 주간보고 작성: 종합 W23 — 자동 수집만 (줄마다 체크 · 한 줄 조치 · ✓ 없음), 모두 보고서에 실림
      const wk = WeeklyReportManager.findWeekForDate(projectConfig.reportDate).weekNum;
      GShell.go("tab-weekly-report"); await wait(600);
      WeeklyReportManager.openReport(wk, "ALL", ""); await wait(600);
      const rep = WeeklyReportManager.currentWeekReport;
      o.writeRows = document.querySelectorAll("#wrDepBody tr").length;
      o.noInputs = !document.querySelector("#wrDepBody input, #wrDepBody button");
      o.inReport = DepStatus.reportData(rep).length === DepStatus.reportRows(rep).length;
      // 보기 · PPT · 메일: 작성 완료 스냅샷의 줄 (한 줄 조치 포함)
      const snap = weeklyReportsData.find(r => r.id === rep.id).snapshot.depReport;
      o.snap = snap.length;
      ReportTabs.open("view"); await wait(800);
      const sec = document.querySelector('.wr-sec-card[data-wv-sec="deps"]');
      o.view = sec ? sec.querySelectorAll("tbody tr").length : -1;
      const deck = ExecDeck.build(wk);
      o.ppt = deck.slides.findIndex(x => /외부 의존·선행 현안/.test(x.name)) === deck.slides.findIndex(x => /지연·현안/.test(x.name)) + 1;
      o.mail = /외부 의존 · 선행 현안 \(11건\)/.test(MailReport.generate({}).body);
      o.model = WeeklyExport.model(WeeklyReportManager.buildWeekIntegrated(wk)).sections[2].tables.some(t => t.title === "외부 의존 · 선행 현안" && t.rows.length === 11);
      return o;
    });
    check("Status › delays: one-line banner (no KPI cards); one 「delays · open items」 card switches to external dependency (need-by boxes filter) and predecessor views",
      ds.kpi === 0 && ds.line === 6 && ds.depRows === 8 && ds.boxes === "1,0,1,4,2" && ds.predRows === 5 && ds.pastOnly === 1 && ds.chainOnly === 2 && ds.delayTable, JSON.stringify(ds));
    check("Weekly report: external dependency · predecessor rows collected automatically (no per-row check, action or ✓), all go into the report",
      ds.writeRows === 9 && ds.noInputs && ds.inReport, JSON.stringify(ds));
    check("Weekly report view · PPT (after delays) · mail · Word/Excel carry the completed report's dependency rows",
      ds.snap === 11 && ds.view === 11 && ds.ppt && ds.mail && ds.model, JSON.stringify(ds));
    // 리스크 · 이슈: 사람이 직접 등록한 것만 (자동 도출 없음) — 등록 · 리스크 → 이슈 전환 이력 · 보고서
    const rk = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      GShell.go("tab-ops-v2"); await wait(600);
      const card = document.querySelector("#opsV2Root .risk-card");
      o.card = !!card && !card.querySelector("details") && !/자동 도출/.test(card.textContent);
      const n0 = riskData.length;
      RiskIssue.addManual("리스크"); await wait(400);
      const row = riskData[riskData.length - 1];
      o.added = riskData.length === n0 + 1 && row.kind === "리스크" && /^RSK/.test(row.id) && row.status === "진행" && !("source" in row);
      o.panel = !!document.querySelector("#recPanel:not([hidden])");
      RecordPanel.close();
      RiskIssue.set(RiskIssue.keyOf(row), "kind", "이슈");
      o.log = row.kind === "이슈" && row.log.length === 2 && /리스크 → 이슈/.test(row.log[1].text);
      o.regRows = document.querySelectorAll("#riskTableBody tr[data-rec-key]").length;
      const rd = RiskIssue.reportData({ scope: "ALL" });
      o.report = rd.items.some(x => x.id === row.id && x.kind === "이슈") && !("auto" in rd);
      const wk = WeeklyReportManager.findWeekForDate(projectConfig.reportDate).weekNum;
      // 보고서는 작성 완료 때의 스냅샷 — 지금 작성 완료한 것처럼 스냅샷을 새로 찍어 PPT 를 만든 뒤 되돌림
      const all = weeklyReportsData.find(r => r.weekNo === wk && r.scope === "ALL"), keepSnap = all && all.snapshot;
      if (all) all.snapshot = WeeklyExport.takeSnapshot(all);
      const deck = ExecDeck.build(wk);
      o.ppt = deck.slides.some(x => /리스크·이슈/.test(x.name));
      o.mail = /■ 리스크 · 이슈 \(등록 1건\)/.test(MailReport.generate({}).body) && !/자동 도출/.test(MailReport.generate({}).body);
      if (all) all.snapshot = keepSnap;
      riskData.splice(riskData.indexOf(row), 1);
      return o;
    });
    check("Risks · issues: registered by hand only (no auto-detected list); risk → issue keeps history",
      rk.card && rk.added && rk.panel && rk.log && rk.regRows === 1, JSON.stringify(rk));
    check("Risks · issues in the reports: registered rows only (PPT slide · mail)", rk.report && rk.ppt && rk.mail, JSON.stringify(rk));
    // 열기: 비교 기준본은 첫 화면 뒤에 만듦 — 그 전에 누르면(캡처) 먼저 만들어 고친 것을 놓치지 않음 · 열지 않은 상태에서는 저장 막음
    const ob = await sx.evaluate(async () => {
      const o = { boxClosed: !FolderTask.busy() && (document.getElementById("ftOverlay") || { hidden: true }).hidden, clean: !SyncManager.isDirty() };
      SyncManager.setBaseline(["vocData"], {}, true);
      o.pending = !!SyncManager._pendingBase;
      window.dispatchEvent(new Event("pointerdown"));
      o.builtOnInput = !SyncManager._pendingBase;
      const v = vocData[0], keep = v.title; v.title = keep + " *"; SyncManager.onDataChanged();
      o.dirty = SyncManager.isDirty(["vocData"]);
      v.title = keep; SyncManager.onDataChanged();
      SyncManager._notLoaded = true;
      o.blocked = (await SyncManager.save(null, { notify: false })).notLoaded === true;
      SyncManager._notLoaded = false;
      // 읽기 약속: 본문 받기는 저장소의 body() — SimpleL 은 메모리에서 바로 · 보는 범위는 권한 표 기본값(SimpleL 끔)
      const wk = weeklyReportsData.find(r => r && r.id);
      o.body = !wk || ((await LocalBackend.body("weeklyReportsData", [wk.id])).rows[0] || {}).id === wk.id;
      o.noViewScope = Edition.get("viewScope") === false && !SyncManager.needsLoad();
      // 저장 모양: 프로젝트 · 묶음 · 파티션마다 한 항목 — 저장은 바뀐 파티션 항목만 씀
      const spy = [], keepSet = AppStore.setMany.bind(AppStore);
      AppStore.setMany = (P, D) => { spy.push(Object.keys(P || {})); return keepSet(P, D); };
      const v0 = vocData[0], t0 = v0.title, sys = String(v0.system || "");
      v0.title = t0 + " (P2)"; SyncManager.onDataChanged();
      await SyncManager.save(["vocData"], { notify: false });
      AppStore.setMany = keepSet;
      const v1 = vocData.find(x => x.id === v0.id); v1.title = t0; SyncManager.onDataChanged(); await SyncManager.save(["vocData"], { notify: false });   // 저장 뒤 화면 자료는 새 객체
      const pid = ProjectContext.current, w = spy[0] || [];
      o.partial = spy.length === 1 && w.indexOf(LocalBackend._pkey(pid, "vocData", sys)) !== -1
        && !w.some(k => /::(wbsData|weeklyReportsData|meetingsData)/.test(k)) && w.filter(k => k.indexOf(LocalBackend._kkey(pid, "vocData") + "::") === 0).length === 1;
      // 예전 모양(프로젝트 한 덩어리)은 그대로 읽고, 쓰면 나눈 모양으로 · 지우면 항목이 모두 없어짐
      const lp = "PLEGACY";
      AppStore.setItem(LocalBackend._skey(lp), JSON.stringify({ projectConfig: { projectName: "예전" }, vocData: [{ id: "V1", system: "A" }, { id: "V2", system: "B" }], savedAt: "x" }));
      o.legacyRead = !LocalBackend._marker(lp) && LocalBackend._read(lp).vocData.length === 2;
      LocalBackend._write(lp, LocalBackend._read(lp), {});
      const back = LocalBackend._read(lp);
      o.converted = !!LocalBackend._marker(lp) && AppStore.getItem(LocalBackend._skey(lp)) === null && back.vocData.map(r => r.id).join() === "V1,V2"
        && back.projectConfig.projectName === "예전" && !!AppStore.getItem(LocalBackend._pkey(lp, "vocData", "B"));
      LocalBackend.removeProjectStore(lp);
      o.removed = AppStore.keys().every(k => k.indexOf("PS::" + lp) !== 0);
      return o;
    });
    check("Open: progress box closes; comparison baseline is built after the first screen or on the first click (edits still counted); no save while the project is not loaded",
      ob.boxClosed && ob.pending && ob.builtOnInput && ob.dirty && ob.blocked && ob.body && ob.noViewScope, JSON.stringify(ob));
    check("Browser storage by partition: a save writes only the changed partition entry; an old one-piece project is read, converted when written, and fully removed", ob.partial && ob.legacyRead && ob.converted && ob.removed, JSON.stringify(ob));
    // 외부 의존 (일정 › WBS 옆): 관리대장 · 경고(지연 · 주의 · 미확인) · WBS 🔗 표시 · 상세 패널에서 갱신 · 기준 설정 · 붙여넣기 · 메뉴 배지
    const dp = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      o.menu = GShell.GROUPS.find(g => g.key === "sc").tabs.join();
      GShell.go("tab-dep"); await wait(500);
      const st = Metrics.depStats(DepList.views());
      o.sample = [DepList.list().length, st.late, st.warn, st.stale, st.open].join();
      o.rows = document.querySelectorAll("#depTableBody tr[data-rec-idx]").length;
      o.first = document.querySelector("#depTableBody tr[data-rec-idx] td").querySelector("input").value;   // 지연이 맨 위
      o.badge = CheckList.counts()["tab-dep"];
      o.auto = DepList.views().find(v => v.dep.id === "DEP-002").need;   // 직접 넣은 필요일
      // WBS: 이름 앞 🔗 · 상태 칸 「외부 의존」 · 상태 칩 · 상세 패널 칸에서 확인
      GShell.go("tab-wbs"); await wait(500);
      const sel = document.getElementById("wbsSubsystemFilter"); sel.value = "MES";
      [["wbsStatusFilter", "ALL"], ["wbsMaxLevelFilter", "5"], ["wbsPhaseFilter", "ALL"], ["wbsDomainFilter", "ALL"]].forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v; });
      renderWbsTable(); await wait(300);
      const tr = document.querySelector('#wbsTableBody tr[data-wbs-id="2.3.2.2"]');
      o.row = !!tr;
      o.mark = !!tr && !!tr.querySelector(".wbs-dep-mark") && /외부 의존/.test(tr.children[4].textContent);
      o.chip = [...document.querySelectorAll("#wbsStatusChips .filter-chip")].some(c => /외부 의존 주의/.test(c.textContent));
      WbsDetail.open(wbsData.findIndex(t => t.id === "2.3.2.2")); await wait(300);
      const sec = [...document.querySelectorAll(".detail-panel-sec")].find(x => /DEP-002/.test(x.textContent));
      o.detail = !!sec;
      sec.querySelector('[data-click="DepList.check"]').click(); await wait(200);
      o.checked = /확인/.test(DepList._find("dep-DEP-002").log[0].text);   // 확인 기록만 (「미확인」 경고는 기본 꺼짐)
      WbsDetail.close(); sel.value = "ALL"; renderWbsTable();
      // 상태 → 완료: 완료일 · 기록 · 경고 없음
      ListKit.set("dep", "dep-DEP-004", "status", "완료");
      const d4 = DepList._find("dep-DEP-004");
      o.done = d4.doneDate === DayUtil.rep() && /요청 → 완료/.test(d4.log[0].text) && DepList.viewOf(d4).warn.code === "none";
      // 기준 설정: 주의 30일로 → 정상이던 DEP-001(필요일 06-25)이 주의
      GShell.go("tab-master"); MasterSubTabs.show("holiday"); await wait(300);
      JudgeRules.render(); document.getElementById("cfgDepWarn").value = "30"; DepRules.apply();
      // 달성률 기준: 설정 하나가 화면 · 주간보고 · PPT 에 같이 쓰이고, 스냅샷에는 그때의 기준이 남음. 앞뒤가 바뀐 값은 받지 않음
      const rk = projectConfig.rateRule, ge = id => document.getElementById(id), lv = () => { SimpleDashboardV2.renderProgress(); return document.querySelector(".hero-status").dataset.level; };
      const seen = [], wk = Object.assign({}, WeeklyReportManager.buildWeekIntegrated(ReportData.weekNum()), { snapshot: null });   // 작성 중인 보고서
      const put = (o2, w2) => { ge("cfgRateOk").value = o2; ge("cfgRateWarn").value = w2; JudgeRules.apply(); };
      SimpleDashboardV2.renderProgress(); const now = parseFloat(document.querySelector(".hero-rate").textContent);
      const snapOld = { snapshot: WeeklyExport.takeSnapshot(wk) }, was = Metrics.rateLevel(now, WeeklyExport.data(snapOld).rateRule);
      put(100, 99); seen.push(lv() === Metrics.rateLevel(now)); put(2, 1); seen.push(lv() === "ok" && now >= 2);
      seen.push(WeeklyExport.data(wk).rateRule.ok === 2, Metrics.rateLevel(now, WeeklyExport.data(snapOld).rateRule) === was, WeeklyExport.data({ snapshot: {} }).rateRule.warn === 80);
      put(50, 60); seen.push(projectConfig.rateRule.ok === 2, !ge("cfgScopeAlert"));
      if (rk) projectConfig.rateRule = rk; else delete projectConfig.rateRule; JudgeRules.render();
      o.rate = seen;
      o.rule = projectConfig.depRules.warnDays === 30 && DepList.views().find(v => v.dep.id === "DEP-001").warn.code === "warn";
      DepRules.reset();
      // 엑셀식 붙여넣기: 서브시스템 문자열 → 배열, 관련 Task 칸의 작업 분류 분리, 대표 서브시스템
      GShell.go("tab-dep"); await wait(300);
      const n0 = DepList.list().length;
      GridPaste.applyPaste("depTable", document.querySelectorAll("#depTableBody tr[data-rec-idx]").length, 0,
        [["", "받음", "일반작업", "QMS, OEE", "붙여넣기 시험", "보안팀", "3.3.1.3, 방화벽", "박품질 책임", "", "", "요청"]]); await wait(400);   // 상세 내역 열은 접혀 있으면 건너뜀
      const np = DepList.list().find(r => r.title === "붙여넣기 시험");
      o.paste = DepList.list().length === n0 + 1 && !!np && np.systems.join() === "QMS,OEE" && np.system === "QMS" && np.cat === "방화벽" && np.tasks === "3.3.1.3" && np.taskUids.length === 1 && /^DEP-/.test(np.id);
      // 패널: 열리고 관련 Task · 진행 기록 칸
      RecordPanel.open("dep", DepList.list().indexOf(np)); await wait(200);
      o.panel = /관련 Task/.test(document.getElementById("recPanel").textContent) && /진행 기록/.test(document.getElementById("recPanel").textContent);
      RecordPanel.close();
      return o;
    });
    check("External dependencies (beside WBS): sample register with late · caution (「unchecked」 off by default), need-by date, menu badge",
      dp.menu === "tab-wbs,tab-dep,tab-gantt" && dp.sample === "9,1,2,0,8" && dp.rows === 9 && dp.first === "DEP-004" && dp.badge === 3 && dp.auto === "2027-07-26", JSON.stringify(dp));
    check("External dependencies on the WBS: 🔗 mark + tag + status chip, check from the Task detail panel is logged, done logs the change",
      dp.mark && dp.chip && dp.detail && dp.checked && dp.done, JSON.stringify(dp));
    check("External dependencies: thresholds in project settings, Excel-style paste (subsystems · work category split), detail panel", dp.rule && dp.paste && dp.panel, JSON.stringify(dp));
    check("Achievement limits: one setting for the screen, weekly report and PPT; a finished report keeps its own limits; reversed limits refused",
      dp.rate.length === 7 && dp.rate.every(Boolean), JSON.stringify(dp.rate));
    // 맨 위 줄이 넘치지 않는지 (넘치면 사용자 메뉴가 화면 밖으로 — 0.9.84 에 고침): 폭 × 글자 크기 × 언어 × 테마
    {
      const bad = [];
      for (const th of ["light", "dark", "pop"]) for (const l of ["ko", "en"]) for (const sc of [1, 1.15, 1.3]) for (const w of [1280, 1366, 1440, 1920]) {
        await sx.evaluate(([th, l, sc]) => { changeTheme(th); I18N.setLanguage(l, true); UiScale.apply(sc); }, [th, l, sc]);
        await sx.setViewportSize({ width: w, height: 800 }); await sx.waitForTimeout(80);
        const o = await sx.evaluate(() => { const h = document.querySelector(".g-header"), r = h.getBoundingClientRect(), u = document.querySelector(".g-user").getBoundingClientRect();
          return { over: h.scrollWidth - h.clientWidth, user: u.right <= r.right + 1, proj: !!document.querySelector("#wfChip .wf-file").offsetWidth, scope: !!document.getElementById("gScopeBtn").offsetWidth }; });
        if (o.over > 0 || !o.user || !o.proj || !o.scope) bad.push([th, l, sc, w, JSON.stringify(o)].join(" "));
      }
      await sx.evaluate(() => { changeTheme("light"); I18N.setLanguage("ko", true); UiScale.apply(1); }); await sx.setViewportSize({ width: 1500, height: 950 });
      await sx.waitForTimeout(1500); await sx.evaluate(() => SyncManager.save(null, { notify: false }));   // 테마를 바꿀 때마다 도는 설정 저장이 끝난 뒤 다음 시험
      check("Header fits 1280 · 1366 · 1440 · 1920 px × text size 1 · 1.15 · 1.3 × ko · en × 3 themes (project name · view picker · user menu always shown)", !bad.length, bad.slice(0, 4).join(" | "));
    }
    // 고친 오류가 다시 생기지 않는지: 저장 중 입력 · 받은 파일 · 폴더의 손상 파일 · 프로젝트 번호 · 산출물 차수 … (자료를 저장하므로 샘플 시험의 맨 끝에서)
    const rg = await sx.evaluate(require("./regress_check.js"));
    Object.keys(rg).forEach(k => check("Regression: " + k, rg[k] === true, JSON.stringify(rg[k])));
    // 주별 실적: 기록 · 미등록 안내 · 지난 주차 등록 · 주간보고 업데이트 · 권한
    const wc = await sx.evaluate(require("./week_check.js"));
    Object.keys(wc).forEach(k => check("Weekly actuals: " + k, wc[k] === true, JSON.stringify(wc[k])));
    // 같은 수정을 화면 · 붙여넣기 · 엑셀 올리기로 했을 때 결과가 같은지
    const rt = await sx.evaluate(require("./route_check.js"));
    Object.keys(rt).forEach(k => check("Same result by every route: " + k, rt[k] === true, JSON.stringify(rt[k])));
    // 날짜 칸을 실제 자판으로: 한 글자마다 저장 · 다시 그리기를 하면 쓰던 칸이 사라져 엉뚱한 날짜가 됨 → 칸을 떠날 때 한 번 (상세 패널 · 목록 표)
    {
      const out = {}, typed = async (sel, text, get) => {
        await sx.locator(sel).first().focus(); await sx.keyboard.type(text, { delay: 30 }); const mid = await sx.evaluate(get);
        await sx.keyboard.press("Tab"); await sx.keyboard.press("Tab"); await sx.waitForTimeout(250); return [mid, await sx.evaluate(get)];
      };
      const first = await sx.evaluate(() => { GShell.go("tab-wbs"); const i = wbsData.findIndex(t => t.isLeaf && t.pEnd); window.__d = wbsData[i]._uid; WbsDetail.open(i); return wbsData[i].pEnd; }); await sx.waitForTimeout(300);
      const pEnd = () => wbsData.find(t => t._uid === window.__d).pEnd, box = '#wbsDetailPanel input[type=date][data-change-args*="pEnd"]';
      out.panel = await typed(box, "05142028", pEnd);
      out.half = await typed(box, "06150002", pEnd);
      await sx.evaluate(() => { WbsDetail.close(); GShell.go("tab-voc"); }); await sx.waitForTimeout(300);
      out.voc = await typed("#vocTableBody input[type=date], #vocTableBody .lz-ed-date", "07202028", () => vocData.filter(r => [r.regDate, r.dueDate, r.doneDate].includes("2028-07-20")).length);
      check("Date cells typed on the keyboard: saved once when leaving the cell, an impossible year goes back to the old value",
        JSON.stringify(out) === JSON.stringify({ panel: [first, "2028-05-14"], half: ["2028-05-14", "2028-05-14"], voc: [0, 1] }), JSON.stringify([first, out]));
    }
    // WBS 편집을 무작위로 섞어도 번호 · 선행 · 실적 · 저장이 어긋나지 않는지 (자료를 바꾸므로 맨 끝)
    for (const seed of [5, 17]) {
      const fz = await sx.evaluate(require("./wbs_fuzz.js"), { seed, n: 80, ms: 12000 });
      check(`WBS edits mixed at random (${seed}): numbers, predecessors, dependencies, actuals and the saved data stay consistent`, fz.n >= 40 && !fz.bad.length && fz.saved && fz.same, JSON.stringify(fz));
    }
    check("Sample project tests ran without page errors", sx.errors.length === 0 && sx.external.length === 0, sx.errors.concat(sx.external).slice(0, 3).join(" | "));

    } catch (e) { stepError("Sample project · predecessor · 1.5.1 · 1.6 screens", e); }
    try {
    // Workgroup(서버 판)에서 내려받은 프로젝트 백업(JSON)을 새 프로젝트로 올림 (같은 자료 형식)
    // 이 PC 의 시험 프로젝트도 P001 이라 같은 ID 로 겹치지 않게 ID 만 바꿈 (자료 형식 호환 시험)
    const wgJson = JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "tests", "fixtures", "workgroup_project_backup.json"), "utf8")), { projectId: "WGBACKUP" }));
    // SimpleL 은 백업 · 복원 화면 없이 프로젝트 목록의 [JSON 열기]로 같은 파일을 새 프로젝트로 받음 (화면이 다시 불러와질 수 있어 읽기는 따로)
    await waitApp(pm);
    const beforeIds = await pm.evaluate(() => ProjectContext.localList().map(x => x.id));
    await pm.evaluate(async txt => { await SimpleMode.importProjectJsonFiles([new File([txt], "workgroup_project_backup.json")]); }, wgJson).catch(e => console.log("  (page reloaded during the import: " + e.message.split("\n")[0] + ")"));
    await pm.waitForTimeout(1500); await waitApp(pm);
    const wg = await pm.evaluate(async ([txt, beforeIds]) => {
      const before = new Set(beforeIds);
      const p = ProjectContext.localList().find(x => !before.has(x.id));
      const st = p ? LocalBackend._read(p.id) : null;
      return { pid: p && p.id, wbs: st ? (st.wbsData || []).length : 0, req: st ? (st.reqMasterData || []).length : 0, src: JSON.parse(txt).data.wbsData.length,
        members: p ? ProjectTransfer._usersOf(p.id, ProjectContext.allUsers).length : 0, from: JSON.parse(txt).appVersion };
    }, [wgJson, beforeIds]);
    check("A Workgroup project backup (JSON, v0.4.0) opens in SimpleL as a new project (Tasks · REQ · members)",
      !!wg.pid && wg.wbs === wg.src && wg.req > 0 && wg.members >= 8, JSON.stringify(wg));
    // Admin: SimpleL 에도 관리자에게 보임 — 전체 멤버 · SDLC 유형 · 시스템 설정(타이틀 · 보안)만 (프로젝트 · 데이터 관리 · 저장소는 없음)
    const adm = await pm.evaluate(async () => { GShell.go("tab-config"); await new Promise(r => setTimeout(r, 500));
      return { on: GShell.allowed("tab-config") && document.querySelector(".tab-pane.active").id === "tab-config",
        subs: [...document.querySelectorAll('.master-subtab-bar[data-group="config"] .master-subtab-btn')].map(b => b.getAttribute("data-subtab")).join() }; });
    check("SimpleL Admin menu for the admin: all members, SDLC types, system settings only", adm.on && adm.subs === "users,process,security", JSON.stringify(adm));
    } catch (e) { stepError("Workgroup backup compatibility · data management", e); }
    const pages = [pm, wa, wc].filter(Boolean);
    check("No requests outside /pprjmgmt (no server, no external calls) and no page errors",
      pages.every(pg => pg.external.length === 0 && pg.errors.length === 0) && pages.length === 3, [].concat(...pages.map(pg => pg.external.concat(pg.errors))).slice(0, 4).join(" | "));
  } finally {
    web.stop();
  }
}

(async () => {
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    await main();
  } catch (e) {
    check("Test runner error", false, e.message);
  } finally {
    await browser.close();
  }
  const fail = results.filter(r => !r.ok);
  console.log(`\nResult: ${results.length - fail.length} / ${results.length} passed`);
  process.exit(fail.length ? 1 : 0);
})();

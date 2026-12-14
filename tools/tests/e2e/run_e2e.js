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
  const page = await ctx.newPage();
  page.errors = [];
  page.external = [];
  page.on("pageerror", e => page.errors.push(e.message));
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
    // 계산 단위 시험 (tools/tests/unit — 1초)
    { let out = "", ok = true; try { out = execFileSync("node", [path.join(ROOT, "tools", "tests", "unit", "run_unit.js")], { encoding: "utf8" }); } catch (e) { ok = false; out = String(e.stdout || e.message); }
      check("Calculation unit tests pass (Metrics · WBSEngine · Migrate · templates)", ok, out.trim().split("\n").slice(-3).join(" | ")); }
    console.log("\n[Static package under /pprjmgmt]");
    check("Package is static files only (index.html at the top, no server program)", web.zip === `IOSTAR-PM-SimpleL_v${APP_VER}.zip` && web.entries.includes("index.html") && web.entries.includes("static")
      && !web.entries.some(f => /server|\.py$|conf|data/.test(f)), web.entries.join(","));
    const pm = await newPage();
    let wa = null, wb = null, wc = null, sx = null;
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
    const st = await pm.evaluate(() => ({ ver: document.getElementById("headerVersionBadge").textContent, title: document.title, mode: DbConnector.config.mode, wbs: wbsData.length, subs: subsystemsMeta.length,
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
      subsystemsMeta = [{ domain: "기본분야", code: "W1", name: "W1", type: "SDLC", sdlcCode: "SDLC_COMPACT", weight: 50, pm: "" }, { domain: "기본분야", code: "W2", name: "W2", type: "SDLC", sdlcCode: "SDLC_COMPACT", weight: 50, pm: "" }];
      wbsData = [{ id: "1", level: 1, system: "W1", name: "W1 공정", weight: 100, pProg: 0, aProg: 0 }, { id: "1.1", level: 2, system: "W1", name: "W1 설계", weight: 100, pProg: 0, aProg: 0 },
                 { id: "2", level: 1, system: "W2", name: "W2 공정", weight: 100, pProg: 0, aProg: 0 }, { id: "2.1", level: 2, system: "W2", name: "W2 설계", weight: 100, pProg: 0, aProg: 0 }];
      rebuildAll(true); persistChanges(true);
      await new Promise(r => setTimeout(r, 300));
      for (const [emp, sys] of [["wg_a", "W1"], ["wg_b", "W2"]]) await UserAdmin._save({ isNew: true, empNo: emp, name: emp === "wg_a" ? "가작업" : "나작업", dept: "", sysAdmin: false, projectRoles: { [ProjectContext.current]: { role: "MEMBER", subsystem: sys } } });
    });
    const pkg1 = await grab(pm, 'SmartMergeCenter.downloadMasterPackage("JSON")');
    const j1 = JSON.parse(pkg1.text);
    check("PM downloads a project file (JSON) with a version stamp and the worker list", /프로젝트_파일/.test(pkg1.name) && !!j1.packageStamp && j1.projectUsers.map(u => u.empNo).join() === "wg_a,wg_b", pkg1.name + " " + j1.packageStamp);

    // 작업자 PC: 프로젝트 파일으로 시작
    wa = await newPage();
    await wa.goto(web.url); await wa.waitForTimeout(1500);
    await wa.setInputFiles("#localStartInput", tmpFile(pkg1.name, pkg1.text));
    await wa.waitForTimeout(2500);
    await wa.waitForFunction(() => window.AppBoot && window.WorkerPick, null, { timeout: 8000 }).catch(() => {});
    // 멤버 고르기 목록은 역할 탭(PM · PL)별 — PL 멤버는 PL 탭에서 보임
    const wl = await wa.evaluate(() => (async () => { WorkerPick.setRoleFilter("PL"); await new Promise(r => setTimeout(r, 300)); return { workers: [...document.querySelectorAll("#workerPickList option")].map(o => o.value).join(), proj: document.getElementById("inputLoginProject").selectedOptions[0].textContent }; })());

    check("Worker PC: [start from project file] brings in the project and the worker list", wl.workers.includes("wg_a") && wl.proj.includes(j1.projectName), JSON.stringify(wl));
    await pickWorker(wa, "wg_a", PWD);
    const wst = await wa.evaluate(() => ({ subs: subsystemsMeta.length, wbs: wbsData.length, own: Permission.ownSubsystem(), stamp: projectConfig.packageStamp }));
    await pm.click("#gPkgBtn"); await pm.waitForTimeout(200);
    const pmMenu = await pm.evaluate(() => ({ open: !document.getElementById("gPkgMenu").hidden, items: [...document.querySelectorAll("#gPkgMenu .g-menu-item")].map(b => b.textContent.split(/\s{2,}|작업자에게|배포 폴더|받은 엑셀|PM ·|내 담당|어느/)[0].trim()) }));
    await pm.click("#gPkgBtn"); await wa.click("#gPkgBtn"); await wa.waitForTimeout(200);
    const waMenu = await wa.evaluate(() => [...document.querySelectorAll("#gPkgMenu .g-menu-item")].map(b => b.getAttribute("data-click") + (b.getAttribute("data-click-args") || "")).join());
    await wa.click("#gPkgBtn");
    const viaMenu = await grab(wa, 'LocalPkg.sendMine("JSON")');
    check("Top [팀 공유] menu: PM gets distribute / collect + Data management; a worker gets import + send-my-data, and it downloads only the own subsystem",
      pmMenu.open && pmMenu.items.length === 3 && /consolidateInput/.test(waMenu) && /sendMine\["JSON"\]/.test(waMenu) && /LocalPkg\._toMerge/.test(waMenu) && !/SERVER/.test(waMenu)
      && !!viaMenu && JSON.parse(viaMenu.text).targetScope === "W1", JSON.stringify({ pmMenu, waMenu, n: viaMenu && viaMenu.name }));
    check("Worker sees the same project data (own subsystem W1) and the package version", wst.subs === 2 && wst.wbs === 4 && wst.own === "W1" && wst.stamp === j1.packageStamp, JSON.stringify(wst));
    // 작업자: 담당 자료 고치고 파일로 내려받기
    await wa.evaluate(async () => { wbsData.find(t => t.id === "1.1").name = "W1 설계 (가작업 수정)"; rebuildAll(true); persistChanges(true); await SyncManager.save(null, { notify: false }); });
    const mine = await grab(wa, '(async () => { GShell.go("tab-merge"); SubTabs.show("merge", "merge"); const s = document.getElementById("workDataSubsysSelect"); s.value = "W1"; SmartMergeCenter.updateCountBadges(); MergeTable.selectUnit("sys"); MergeTable.download("JSON"); })()');
    const jm = JSON.parse(mine.text);
    check("Worker downloads own-subsystem data (JSON) marked with the package it was based on", jm.targetScope === "W1" && jm.basedOn === j1.packageStamp && jm.wbsData.every(t => t.system === "W1"), mine.name);
    // PM: 미리 보기로 반영
    // PM 이 범위를 '전체'로 둔 채 올려도 창에서 파일의 범위(W1)가 골라지고, 바뀌는 서브시스템을 강조
    await pm.evaluate(async t => { await MergeTable.previewFile(new File([t], "wg_a.json"), { scope: "ALL", title: "📋 자료 올리기" }); }, mine.text);
    const pv0 = await pm.evaluate(() => { const r = { scope: document.getElementById("mpScope").value, head: document.querySelector("#mpImpact .mp-impact-head").textContent };
      MergeTable.changeScope("ALL"); r.allCls = document.getElementById("mpImpact").className; r.allHead = document.querySelector("#mpImpact .mp-impact-head").textContent;
      MergeTable.changeScope("W1"); return r; });
    check("Merge preview: subsystem can be chosen in the popup (file scope picked first) and the changed subsystem is highlighted", pv0.scope === "W1" && pv0.head.includes("[W1]") && /\ball\b/.test(pv0.allCls) && pv0.allHead.includes("지워집니다"), JSON.stringify(pv0));
    const pv1 = await pm.evaluate(() => ({ note: document.getElementById("mpNote").textContent, rows: [...document.querySelectorAll("#mpBody tr")].length }));
    await pm.click("#mpOkBtn"); await pm.waitForTimeout(600);
    const merged = await pm.evaluate(() => wbsData.find(t => t.id === "1.1").name);
    check("PM merges the worker's file through the preview (W1 only); no stale warning for a current file", merged === "W1 설계 (가작업 수정)" && !pv1.note.includes("이전 프로젝트 파일") && pv1.note.includes("가작업"), JSON.stringify(pv1));
    // PM 이 새 프로젝트 파일을 낸 뒤, 예전 프로젝트 파일 기준 파일을 올리면 경고
    await pm.waitForTimeout(1100);
    const pkg2 = await grab(pm, 'SmartMergeCenter.downloadMasterPackage("JSON")');
    await pm.evaluate(async t => { await MergeTable.previewFile(new File([t], "old.json"), { scope: "W1" }); }, mine.text);
    const warn = await pm.evaluate(() => document.getElementById("mpNote").textContent);
    await pm.evaluate(() => MergeTable.close());
    check("A file based on an older project file shows a warning in the preview", warn.includes("이전 프로젝트 파일"), warn);
    // 작업자 자료를 엑셀로 보내도 됨: 파일정보 시트(기준 프로젝트 파일 · 보낸 사람)로 같은 경고, 미리 보기로 반영
    await wa.evaluate(async () => { wbsData.find(t => t.id === "1.1").aProg = 30; rebuildAll(true); persistChanges(true); await SyncManager.save(null, { notify: false }); });
    const xl = await wa.evaluate(async () => {
      const o = ExcelSync._triggerDownload; let got = null;
      ExcelSync._triggerDownload = (b, n) => { got = { b, n }; };
      try { GShell.go("tab-merge"); SubTabs.show("merge", "merge"); const s = document.getElementById("workDataSubsysSelect"); s.value = "W1"; MergeTable.selectUnit("sys"); MergeTable.download("EXCEL"); } finally { ExcelSync._triggerDownload = o; }
      const buf = new Uint8Array(await got.b.arrayBuffer()); let bin = ""; buf.forEach(x => { bin += String.fromCharCode(x); });
      return { name: got.n, b64: btoa(bin) };
    });
    await pm.evaluate(async x => { const bin = atob(x.b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      await MergeTable.previewFile(new File([u], "wg_a.xlsx"), { scope: "W1", title: "📋 자료 올리기" }); }, xl);
    const pvx = await pm.evaluate(() => ({ note: document.getElementById("mpNote").textContent, wbs: [...document.querySelectorAll("#mpBody tr")].filter(r => /WBS/.test(r.textContent)).map(r => r.querySelector(".mp-apply").textContent).join() }));
    await pm.click("#mpOkBtn"); await pm.waitForTimeout(600);
    const xa = await pm.evaluate(() => wbsData.find(t => t.id === "1.1").aProg);
    check("Worker data can also go as Excel: the file carries its project file version and sender (stale warning), PM merges it through the preview",
      /\.xlsx$/.test(xl.name) && pvx.note.includes("이전 프로젝트 파일") && pvx.note.includes("가작업") && parseInt(pvx.wbs, 10) > 0 && xa === 30, JSON.stringify({ n: xl.name, pvx, xa }));
    // 작업자가 새 프로젝트 파일을 가져와도 내 담당(W1) 작업은 그대로, W2 는 프로젝트 파일대로
    await pm.evaluate(async () => { wbsData.find(t => t.id === "2.1").name = "W2 설계 (PM 수정)"; rebuildAll(true); persistChanges(true); await SyncManager.save(null, { notify: false }); });
    const pkg3 = await grab(pm, 'SmartMergeCenter.downloadMasterPackage("JSON")');
    await wa.evaluate(async () => { wbsData.find(t => t.id === "1.1").name = "W1 설계 (가작업 2차)"; rebuildAll(true); persistChanges(true); await SyncManager.save(null, { notify: false }); });
    await wa.evaluate(async t => { await SmartMergeCenter.importConsolidated({ target: { files: [new File([t], "pkg3.json")], value: "" } }); }, pkg3.text);
    await wa.waitForTimeout(300);
    await wa.click("#confirmDialogOkBtn"); await wa.waitForTimeout(800);
    const after = await wa.evaluate(() => ({ w1: wbsData.find(t => t.id === "1.1").name, w2: wbsData.find(t => t.id === "2.1").name, stamp: projectConfig.packageStamp }));
    check("Worker imports a newer project file: own W1 work kept, W2 updated, package version updated",
      after.w1 === "W1 설계 (가작업 2차)" && after.w2 === "W2 설계 (PM 수정)" && after.stamp === JSON.parse(pkg3.text).packageStamp, JSON.stringify(after));
    // 다시 열어도 자료 유지 (IndexedDB)
    await wa.reload(); await wa.waitForTimeout(1500); await waitApp(wa);
    const kept = await wa.evaluate(() => wbsData.find(t => t.id === "1.1").name);
    check("Data survives a reload (stored in IndexedDB)", kept === "W1 설계 (가작업 2차)", kept);
    // 작업자 선택 화면에서 새 프로젝트 파일 올리기 → 고르기 (최신으로 맞추기 / 전부 바꾸기 / 그대로)
    await pm.evaluate(async () => { wbsData.find(t => t.id === "2.1").name = "W2 설계 (PM 3차)"; rebuildAll(true); persistChanges(true);
      await UserAdmin._save({ isNew: true, empNo: "wg_c", name: "다작업", dept: "", sysAdmin: false, projectRoles: { [ProjectContext.current]: { role: "MEMBER", subsystem: "W2" } } }); });
    await pm.waitForTimeout(1100);
    const pkg4 = await grab(pm, 'SmartMergeCenter.downloadMasterPackage("JSON")');
    const s4 = JSON.parse(pkg4.text).packageStamp;
    await wa.evaluate(async () => { wbsData.find(t => t.id === "1.1").name = "W1 설계 (가작업 3차)"; rebuildAll(true); persistChanges(true); await SyncManager.save(null, { notify: false }); });
    await wa.waitForTimeout(500);
    const toLogin = async () => { await wa.evaluate(() => { AuthManager._clearSession(); return AppStore.reload(); }); await wa.waitForTimeout(1800); };
    const choice = () => wa.evaluate(() => { const b = document.getElementById("localPkgChoice"); return { shown: getComputedStyle(b).display !== "none", text: b.textContent }; });
    const pickChoice = k => wa.evaluate(k => document.querySelector(`#localPkgChoice button[data-click-args*='"${k}"']`).click(), k);
    await toLogin();
    await wa.setInputFiles("#localStartInput", tmpFile(pkg4.name, pkg4.text)); await wa.waitForTimeout(1200);
    const ch = await choice();
    check("Login screen: a project file on a PC that already has data asks latest / replace all / keep, and says it is newer",
      ch.shown && ch.text.includes("최신 프로젝트 파일로 맞추기") && ch.text.includes("전부 바꾸기") && ch.text.includes("그대로") && ch.text.includes("새 프로젝트 파일"), ch.text.slice(0, 240));
    await pickChoice("keep"); await wa.waitForTimeout(300);
    const kp = await choice();
    await pickWorker(wa, "wg_a", PWD);
    const k1 = await wa.evaluate(() => ({ w1: wbsData.find(t => t.id === "1.1").name, w2: wbsData.find(t => t.id === "2.1").name }));
    check("[이 PC 자료 그대로] changes nothing", !kp.shown && k1.w1 === "W1 설계 (가작업 3차)" && k1.w2 === "W2 설계 (PM 수정)", JSON.stringify(k1));
    await toLogin();
    await wa.setInputFiles("#localStartInput", tmpFile(pkg4.name, pkg4.text)); await wa.waitForTimeout(1200);
    await pickChoice("latest"); await wa.waitForTimeout(2600);
    const pend = await wa.evaluate(async () => { const note = document.getElementById("localPkgChoice").textContent; WorkerPick.setRoleFilter("PL"); await new Promise(r => setTimeout(r, 300));
      return { workers: [...document.querySelectorAll("#workerPickList option")].map(o => o.value).join(), note }; });
    await pickWorker(wa, "wg_a", PWD); await wa.waitForTimeout(800);
    const l1 = await wa.evaluate(() => ({ w1: wbsData.find(t => t.id === "1.1").name, w2: wbsData.find(t => t.id === "2.1").name, stamp: projectConfig.packageStamp, pending: !!AppStore.getItem("PPRJMGMT_PENDING_PKG") }));
    check("[최신 프로젝트 파일로 맞추기]: new worker selectable at once; after picking the worker own W1 work kept, W2 and version updated",
      pend.workers.includes("wg_c") && pend.note.includes("받아 둔 프로젝트 파일") && l1.w1 === "W1 설계 (가작업 3차)" && l1.w2 === "W2 설계 (PM 3차)" && l1.stamp === s4 && !l1.pending, JSON.stringify({ pend, l1 }));
    await toLogin();
    await wa.setInputFiles("#localStartInput", tmpFile(pkg4.name, pkg4.text)); await wa.waitForTimeout(1200);
    const same = await choice();
    await pickChoice("replace"); await wa.waitForTimeout(300);
    const warnR = await choice();
    await pickChoice("replaceNow"); await wa.waitForTimeout(2600);
    await pickWorker(wa, "wg_a", PWD);
    const r1 = await wa.evaluate(() => wbsData.find(t => t.id === "1.1").name);
    check("[프로젝트 파일로 전부 바꾸기] asks once more, then this PC matches the project file exactly (same-version note shown)",
      same.text.includes("같습니다") && warnR.text.includes("사라집니다") && r1 === "W1 설계 (가작업 수정)", JSON.stringify({ r1, same: same.text.slice(0, 120) }));
    // 배포 폴더의 최신 프로젝트 파일(shared/latest.json): 화면을 열 때 자동으로 읽음
    await pm.evaluate(async () => { wbsData.find(t => t.id === "2.1").name = "W2 설계 (PM 4차)"; rebuildAll(true); persistChanges(true); await SyncManager.save(null, { notify: false }); });
    await pm.waitForTimeout(1100);
    const lj = await grab(pm, 'SmartMergeCenter.downloadMasterPackage("SERVER")');
    const s5 = JSON.parse(lj.text).packageStamp;
    fs.writeFileSync(path.join(web.tmp, "pprjmgmt", "shared", "latest.json"), lj.text);
    check("PM makes the deploy project file named latest.json (whole project, new version)", lj.name === "latest.json" && JSON.parse(lj.text).targetScope === "ALL" && s5 > s4, lj.name + " " + s5);
    wb = await newPage();
    await wb.goto(web.url); await wb.waitForTimeout(2500);
    // 자료가 없는 새 PC: 서버의 프로젝트 파일로 시작할지 묻는다 → [이 프로젝트 파일로 시작]
    const askShown = await wb.$eval("#syncAskModal", e => getComputedStyle(e).display === "flex").catch(() => false);
    if (askShown) { await wb.click("#syncAskBtns button:first-child"); await wb.waitForTimeout(3500); }
    await wb.waitForFunction(() => window.AppBoot && window.WorkerPick, null, { timeout: 8000 }).catch(() => {});
    const nb = await wb.evaluate(() => (async () => { WorkerPick.setRoleFilter("PL"); await new Promise(r => setTimeout(r, 300)); return { workers: [...document.querySelectorAll("#workerPickList option")].map(o => o.value).join(), proj: document.getElementById("inputLoginProject").selectedOptions[0].textContent }; })());
    await pickWorker(wb, "wg_b", PWD);
    const nb2 = await wb.evaluate(() => ({ wbs: wbsData.length, w2: wbsData.find(t => t.id === "2.1").name, own: Permission.ownSubsystem() }));
    check("New PC opening the site is asked, then starts from the server project file (no file to pass around)",
      askShown && nb.workers.includes("wg_b") && nb.proj.includes(j1.projectName) && nb2.wbs === 4 && nb2.w2 === "W2 설계 (PM 4차)" && nb2.own === "W2", JSON.stringify({ nb, nb2 }));
    await wa.evaluate(async () => { wbsData.find(t => t.id === "1.1").name = "W1 설계 (가작업 4차)"; rebuildAll(true); persistChanges(true); await SyncManager.save(null, { notify: false }); });
    await wa.waitForTimeout(500);
    await toLogin(); await wa.waitForTimeout(1500);
    const sn = await choice();
    await pickWorker(wa, "wg_a", PWD); await wa.waitForTimeout(800);
    const sv = await wa.evaluate(() => ({ w1: wbsData.find(t => t.id === "1.1").name, w2: wbsData.find(t => t.id === "2.1").name, stamp: projectConfig.packageStamp }));
    check("PC with data: a newer server project file is announced on the worker screen and applied after picking the worker (own W1 kept)",
      sn.shown && sn.text.includes("새 프로젝트 파일이 올라와 있습니다") && sv.w1 === "W1 설계 (가작업 4차)" && sv.w2 === "W2 설계 (PM 4차)" && sv.stamp === s5, JSON.stringify({ sn: sn.text.slice(0, 120), sv }));
    await toLogin();
    const again = await choice();
    await pm.evaluate(async () => { vocData.push({ id: "VOC-E2E-BUG", system: "W1", vocType: "결함", severity: "보통", priority: "중", title: "e2e judged defect", reqDate: "2026-11-02", status: "진행" }); await SyncManager.save(["vocData"], { notify: false }); });
    await pm.reload(); await pm.waitForTimeout(1800); await waitApp(pm);
    const vocKept = await pm.evaluate(() => { const r = { voc: vocData.some(v => v.id === "VOC-E2E-BUG"), def: defectData.some(d => d.id === "VOC-E2E-BUG") }; vocData = vocData.filter(v => v.id !== "VOC-E2E-BUG"); return r; });
    await pm.evaluate(() => SyncManager.save(["vocData"], { notify: false }));
    check("A VOC judged 결함 stays in the VOC list after reopening (not moved to the test defect list)", vocKept.voc && !vocKept.def, JSON.stringify(vocKept));
    const pmSame = await pm.evaluate(() => ({ w2: wbsData.find(t => t.id === "2.1").name, pending: !!AppStore.getItem("PPRJMGMT_PENDING_PKG"), dlg: getComputedStyle(document.getElementById("confirmDialogModal")).display }));
    check("Same version is not applied again (worker PC and the PM's own PC are left alone)", !again.shown && pmSame.w2 === "W2 설계 (PM 4차)" && !pmSame.pending && pmSame.dlg === "none", JSON.stringify({ again, pmSame }));
    // ---- 1.7: 여러 서브시스템 담당 · 내 작업 파일 이름 · 여러 파일 한꺼번에 합치기 · 멤버 암호 반영 · 저장 JSON · 아이디만 로그인 ----
    console.log("\n[Multi-subsystem members, batch merge, password sync, save JSON, ID-only login (v1.7)]");
    await pickWorker(wa, "wg_a", PWD);
    // PM: wg_a 에게 W1 · W2 둘 다 맡김 (멤버 정보는 한 칸 "W1,W2")
    await pm.evaluate(async () => { const u = projectUsers.find(x => x.empNo === "wg_a"); ProjectManager.setUserAssignment(projectUsers.indexOf(u), "subsystem", "W1,W2"); await SyncManager.save(null, { notify: false }); });
    const pmA = await pm.evaluate(() => ProjectContext.member(projectUsers.find(x => x.empNo === "wg_a"), ProjectContext.current).subsystem);
    // 멤버 PC 에도 같은 배정 (보통은 PM 이 보낸 프로젝트 파일로 들어옴 — 여기서는 바로 맞춤)
    // 멤버 PC 의 배정은 PM 이 보낸 프로젝트 파일로 들어옴 (실제 쓰는 길 그대로)
    const pkgM = await grab(pm, 'SmartMergeCenter.downloadMasterPackage("JSON")');
    await wa.evaluate(async t => { await SmartMergeCenter.importConsolidated({ target: { files: [new File([t], "pkgM.json")], value: "" } }); }, pkgM.text);
    await wa.waitForTimeout(300); await wa.click("#confirmDialogOkBtn").catch(() => {}); await wa.waitForTimeout(800);
    const assignW1W2 = () => wa.evaluate(() => { AuthManager.currentUser = AuthManager._buildSessionUser(AuthManager.findUser("wg_a")); });
    await assignW1W2();
    const perm = await wa.evaluate(() => ({ own: Permission.ownSubsystems().join(), w1: Permission.canWriteSubsystem("W1"), w2: Permission.canWriteSubsystem("W2"), w3: Permission.canWriteSubsystem("W3") }));
    check("A member can own several subsystems (W1,W2): both writable, others not", pmA === "W1,W2" && perm.own === "W1,W2" && perm.w1 && perm.w2 && !perm.w3, JSON.stringify({ pmA, perm }));
    await wa.evaluate(async () => { wbsData.find(t => t.id === "1.1").name = "W1 설계 (가작업 5차)"; wbsData.find(t => t.id === "2.1").name = "W2 설계 (가작업 5차)"; rebuildAll(true); persistChanges(true); await SyncManager.save(null, { notify: false }); });
    const multi = await grab(wa, '(async () => { GShell.go("tab-merge"); SubTabs.show("merge", "merge"); SmartMergeCenter.refreshMergeUiPermissions(); LocalPkg.sendMine("JSON"); })()');
    const jmu = JSON.parse(multi.text);
    const wk = await wa.evaluate(() => WeekFmt.label(projectConfig.reportDate));
    check("Worker's file covers both own subsystems in one file; name starts with <member ID>_<base week>_; carries the member's password info",
      jmu.targetScope === "W1,W2" && multi.name.startsWith(`wg_a_${wk}_`) && jmu.wbsData.length === 4 && jmu.exportedByEmpNo === "wg_a" && !!jmu.memberCredential && jmu.memberCredential.empNo === "wg_a",
      JSON.stringify({ n: multi.name, sc: jmu.targetScope, cred: !!jmu.memberCredential, opts: await wa.evaluate(() => [...document.getElementById("workDataSubsysSelect").options].map(o => o.value).join("|") + " own=" + Permission.ownSubsystem()) }));
    // PM: 파일 두 개를 한꺼번에 (같은 W1 범위의 예전 파일 + 새 파일) → 새 파일만 체크, 반영하면 W1 · W2 모두 바뀌고 wg_a 암호도 PM 쪽에 맞춰짐
    // 앞의 한 파일 올리기(미리 보기)로 이미 wg_a 가 PC 에서 바꾼 암호가 PM 쪽에 들어와 있음
    // 저장값은 PBKDF2 형식이라 같은 문자열 비교가 아니라 그 암호로 맞는지 확인
    const pmHashBefore = await pm.evaluate(async p => { const h = projectUsers.find(x => x.empNo === "wg_a").pwdHash || "", want = await AuthManager.hashPassword(p); return { h, ok: await PwdHash.match(want, h) }; }, PWD.wg_a);
    await pm.evaluate(async ([a, b]) => { await MergeBatch.open([new File([a], "old_W1.json", { lastModified: 1 }), new File([b], "new_W1W2.json")]); }, [mine.text, multi.text]);
    const bl = await pm.evaluate(() => ({ rows: [...document.querySelectorAll("#mbBody tr")].map(r => ({ on: r.querySelector(".mb-chk").checked, t: r.textContent.replace(/\s+/g, " ") })), shown: getComputedStyle(document.getElementById("mergeBatchModal")).display }));
    await pm.evaluate(() => MergeBatch.confirm()); await pm.waitForTimeout(800);
    const bm = await pm.evaluate(() => ({ w1: wbsData.find(t => t.id === "1.1").name, w2: wbsData.find(t => t.id === "2.1").name, hash: projectUsers.find(x => x.empNo === "wg_a").pwdHash, temp: !!projectUsers.find(x => x.empNo === "wg_a").pwdTemp }));
    check("PM merges several member files at once: each file goes to its own scope, the newer file for an overlapping subsystem wins (older unchecked), the member's PC password is on the PM side (single-file and batch merge)",
      bl.shown === "flex" && bl.rows.length === 2 && !bl.rows[0].on && bl.rows[1].on && /더 새 파일/.test(bl.rows[0].t) && /W1, W2/.test(bl.rows[1].t) && /이전 기준/.test(bl.rows[0].t)
      && bm.w1 === "W1 설계 (가작업 5차)" && bm.w2 === "W2 설계 (가작업 5차)" && bm.hash === jmu.memberCredential.pwdHash && bm.hash === pmHashBefore.h && pmHashBefore.ok && !bm.temp, JSON.stringify({ bl, bm, pmHashBefore }));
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
      SaveFolder._loaded = true; SaveFolder.handle = root; SaveFolder._mode = "folder";
      wbsData.find(t => t.id === "2.1").name = "W2 저장 1"; rebuildAll(true); persistChanges(true);
      await SyncManager.save(null, { notify: true, forceFile: true }); await new Promise(r => setTimeout(r, 600));
      wbsData.find(t => t.id === "2.1").name = "W2 저장 2"; rebuildAll(true); persistChanges(true);
      await SyncManager.save(null, { notify: true, forceFile: true }); await new Promise(r => setTimeout(r, 600));
      const name = SaveFolder.fileName();
      const j = JSON.parse(await (await (await root.getFileHandle(name)).getFile()).text());
      const bk = []; for await (const [n] of (await root.getDirectoryHandle("backups")).entries()) bk.push(n);
      return { name, schema: j.schemaVersion, pid: j.projectId, wbs: j.data.wbsData.length, p: j.data.wbsData.find(t => t.id === "2.1").name, hashes: JSON.stringify(j).includes("pwdHash"), backups: bk.length };
    });
    check("[💾 Save] also writes the project JSON into the chosen folder (backup format, no password hashes); the previous file goes to backups/",
      /\.json$/.test(sf.name) && sf.schema === "IOSTAR_PROJECT_BACKUP_v1" && sf.wbs === 4 && sf.p === "W2 저장 2" && !sf.hashes && sf.backups === 1, JSON.stringify(sf));
    // 폴더 파일이 원본: 칩은 파랑(폴더 › 파일) · 밖에서 바뀐 파일은 [전체 새로고침] 때 읽음 · 읽은 뒤 저장은 묻지 않음 · 저장 전에 또 바뀌었으면 물음
    const wf = await pm.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), root = SaveFolder.handle, name = SaveFolder.fileName();
      await WorkFile.render();
      const chip = document.getElementById("wfChip"), o = { chip: chip.className, text: chip.textContent.includes(name) };
      const edit = async v => { const fh = await root.getFileHandle(name), j = JSON.parse(await (await fh.getFile()).text()); j.data.wbsData.find(x => x.id === "2.1").name = v; j.exportedAt = new Date().toISOString(); await wait(20); const w = await fh.createWritable(); await w.write(JSON.stringify(j)); await w.close(); };
      await edit("밖에서 고침 1"); await SyncManager.refresh(null, { skipConfirm: true, silent: true }); await wait(300);
      o.read = wbsData.find(x => x.id === "2.1").name;
      wbsData.find(x => x.id === "2.1").name = "W2 저장 3"; rebuildAll(true); persistChanges(true);
      await SyncManager.save(null, { notify: true }); await wait(600);
      const shown = () => { const m = document.getElementById("syncAskModal"); return !!m && getComputedStyle(m).display === "flex"; };
      o.askedAfterRead = shown();
      o.file = JSON.parse(await (await (await root.getFileHandle(name)).getFile()).text()).data.wbsData.find(x => x.id === "2.1").name;
      await edit("밖에서 고침 2");
      wbsData.find(x => x.id === "2.1").name = "W2 저장 4"; rebuildAll(true); persistChanges(true);
      await SyncManager.save(null, { notify: true }); await wait(600);
      o.asked = shown() && /밖에서 바뀌었/.test(document.getElementById("syncAskModal").textContent);
      const keep = [...document.querySelectorAll("#syncAskBtns button")].find(b => /덮어쓰기/.test(b.textContent)); if (keep) keep.click(); await wait(600);
      o.after = JSON.parse(await (await (await root.getFileHandle(name)).getFile()).text()).data.wbsData.find(x => x.id === "2.1").name;
      return o;
    });
    check("Work-file chip shows folder › file; a file changed outside is read on [Refresh all]; saving after reading does not ask; a file changed again before saving asks, and [overwrite] writes my data",
      /wf-ok/.test(wf.chip) && wf.text && wf.read === "밖에서 고침 1" && !wf.askedAfterRead && wf.file === "W2 저장 3" && wf.asked && wf.after === "W2 저장 4", JSON.stringify(wf));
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
    // 다음 시험이 빈 PC 로 화면을 열 때 질문 창이 뜨지 않도록 배포 폴더의 프로젝트 파일을 치움
    fs.rmSync(path.join(web.tmp, "pprjmgmt", "shared", "latest.json"), { force: true });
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
      projectConfig.reportDate = "2026-11-15";
      subsystemsMeta = [{ domain: "기본분야", code: "A", name: "A", type: "SDLC", sdlcCode: "SDLC_COMPACT", weight: 70, pm: "" }, { domain: "기본분야", code: "B", name: "B", type: "SDLC", sdlcCode: "SDLC_COMPACT", weight: 30, pm: "" }];
      wbsData = [{ level: 1, system: "A", name: "A", weight: 100 }, { level: 2, system: "A", name: "a1", weight: 60 },
        { level: 3, system: "A", name: "a11", weight: 30, pStart: "2026-11-01", pEnd: "2026-11-10", aProg: 100 }, { level: 3, system: "A", name: "a12", weight: 30, pStart: "2026-11-11", pEnd: "2026-11-30", aProg: 0 },
        { level: 2, system: "A", name: "a2", weight: 40, pStart: "2026-11-01", pEnd: "2026-11-30", aProg: 50 },
        { level: 1, system: "B", name: "B", weight: 100 }, { level: 2, system: "B", name: "b1", weight: 100, pStart: "2026-11-01", pEnd: "2026-11-30", aProg: 0 }];
      rebuildAll(true); GShell.go("tab-wbs");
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
    check("Project total = each subsystem's progress × subsystem weight (A 70 : B 30)", c3.tot === Math.round(c3.A * 0.7 + c3.B * 0.3), JSON.stringify(c3));
    await wc.evaluate(() => { WbsDetail.open(wbsData.findIndex(t => t.name === "a12")); WbsDetail.run("addChildTask"); }); await wc.waitForTimeout(400);
    const p1 = await wc.evaluate(() => ({ lv: WbsDetail.row().level, name: WbsDetail.row().name }));
    await wc.evaluate(() => WbsDetail.level(-1)); await wc.waitForTimeout(400);
    const p2 = await wc.evaluate(() => ({ lv: WbsDetail.row().level, name: WbsDetail.row().name, max: Math.max(...wbsData.map(t => t.level)) }));
    check("Detail panel: [+ 하위] opens the new child, and [◀ 레벨 올리기] moves it back up (follows the Task after renumbering)",
      p1.lv === 4 && /하위 Task/.test(p1.name) && p2.lv === 3 && p2.name === p1.name && p2.max <= 5, JSON.stringify({ p1, p2 }));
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
      rebuildAll(true); GShell.go("tab-wbs");
      const f = document.getElementById("wbsSubsystemFilter"); if (f) f.value = "ALL";
    });
    await wc.waitForTimeout(800);
    await wc.evaluate(() => fillActualFromPlan());
    await wc.waitForTimeout(500);
    const ap = await wc.evaluate(() => { const g = n => { const t = wbsData.find(x => x.name === n); return [t.aProg, t.aStart || "", t.aEnd || ""].join("|"); };
      return { t1: g("t1"), t2: g("t2"), t3: g("t3"), t4: g("t4"), t5: g("t5"), rev: document.querySelectorAll("#wbsTableBody input.date-reversed").length }; });
    check("Bulk actual apply: every Task with plan > 0; start = week start if planned earlier (else plan start); end = plan end in the week, else the report date",
      ap.t1 === "100|2026-11-16|2026-11-18" && ap.t2 === "50|2026-11-17|" && ap.t3 === "100|2026-11-16|2026-11-17" && /^0?\|\|$/.test(ap.t4), JSON.stringify(ap));
    check("Existing actual dates are kept; a start later than the end is coloured as reversed", ap.t5 === "100|2026-11-20|2026-11-18" && ap.rev === 2, JSON.stringify(ap));
    const chips = await wc.evaluate(() => {
      wbsData.find(t => t.name === "t4").pStart = "2026-11-28";   // 토요일 → 휴일
      wbsData.find(t => t.name === "t3").weight = 25;              // 가중치 합 오류
      rebuildAll(true);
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
      const st = (p, a, pEnd) => WBSEngine.getTaskStatus({ pProg: p, aProg: a, pEnd }, "2026-11-18").label;
      const r = { gap3: st(50, 47, "2026-12-01"), gap5: st(50, 45, "2026-12-01"), overdue: st(100, 97, "2026-11-10") };
      projectConfig.delayGap = 2; r.gap3b = st(50, 47, "2026-12-01"); delete projectConfig.delayGap;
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
    check("Status: delayed when actual trails plan by ≥ the set gap (default 5%p) or the plan end has passed; this-week list and due-days follow the settings",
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
    await wc.evaluate(() => { vocData = [{ id: "VOC-1", system: "A", title: "v", status: "대기" }, { id: "VOC-2", system: "A", title: "b", status: "착수전", vocType: "버그" }];
      DataRegistry.normalizeTerms({ vocData }); GShell.go("tab-voc"); });
    await wc.selectOption("#vocJudgeFilter", "결함"); await wc.waitForTimeout(300);
    const vt = await wc.evaluate(() => ({ rows: document.querySelectorAll("#vocTableBody tr:not(.gp-new-row)").length, st: vocData[1].status, judge: vocData[1].vocType, old: vocData[0].vocType,
      heads: document.querySelectorAll("#vocTable thead th").length, cells: (document.querySelector("#vocTableBody tr") || { children: [] }).children.length }));
    await wc.selectOption("#vocJudgeFilter", "ALL");
    check("VOC 판정: old 구분 버그 → 결함, VOC → 미판정, old status 착수전 → 진행전; judgement filter; header and row cells from one column list",
      vt.rows === 1 && vt.st === "진행전" && vt.judge === "결함" && vt.old === "미판정" && vt.heads === vt.cells, JSON.stringify(vt));
    const cr = await wc.evaluate(async () => {
      VocRules.set(0, "vocType", "개선 요청"); VocRules.register(0); await new Promise(r => setTimeout(r, 150));
      document.getElementById("confirmDialogOkBtn").click(); await new Promise(r => setTimeout(r, 200));
      const req = reqMasterData.find(r => r.srcVoc === "VOC-1");
      const vs = Metrics.vocStats(vocData);
      return { st: vocData[0].status, link: vocData[0].reqLink, req: req && [req.id, req.origin], open: Metrics.vocOpen(vocData).map(v => v.id), done: vs.done, total: vs.total };
    });
    check("VOC 개선 요청 → [추가 요구사항으로 등록]: CR ID in requirements, VOC 요구 반영 (counted as handled, not open)",
      cr.st === "요구 반영" && cr.req && /^CR-/.test(cr.req[0]) && cr.req[1] === "추가" && cr.link === cr.req[0] && cr.open.indexOf("VOC-1") === -1 && cr.done === 1, JSON.stringify(cr));
    await wc.evaluate(() => SampleProject.add()); await wc.waitForTimeout(300); await wc.evaluate(() => closePromptDialog(true)); await wc.waitForTimeout(1200);
    const sp = await wc.evaluate(() => { const p = ProjectContext.localList().find(x => /샘플/.test(x.name)); const st = p ? LocalBackend._read(p.id) : null;
      return { has: !!p, wbs: st ? (st.wbsData || []).length : 0, members: p ? ProjectTransfer._usersOf(p.id, ProjectContext.allUsers).length : 0 }; });
    check("[🧪 샘플 프로젝트 추가] adds a separate sample project with its members (no reload needed)", sp.has && sp.wbs > 20 && sp.members >= 8, JSON.stringify(sp));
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
    // 선택된 서브메뉴 색 (표준: Light · Dark 옅은 주색 바탕, Pop 투명 + 분홍 밑줄) — 예전에 패치 때마다 검은 바탕으로 되돌아가던 것
    //  + 화면 옮길 때 미저장 건수 비교는 한 번 · 화면 배치를 강제로 다시 계산하지 않음 (큰 WBS 에서 1초 가까이 멈추던 것)
    const menu = await wc.evaluate(async () => {
      const out = {};
      GShell.go("tab-wbs");
      for (const t of ["light", "dark", "pop"]) {
        changeTheme(t); await new Promise(r => setTimeout(r, 60));
        const a = document.querySelector(".g-sub.active"); const probe = document.createElement("i"); probe.style.background = "var(--primary-tint)"; document.body.appendChild(probe);
        out[t] = { bg: a ? getComputedStyle(a).backgroundColor : "none", tint: getComputedStyle(probe).backgroundColor }; probe.remove();
      }
      changeTheme("light");
      let n = 0; const d = SyncManager.diff; SyncManager.diff = function (...x) { n++; return d.apply(this, x); };
      SyncUI.refreshIndicators(); SyncManager.diff = d; out.diffCalls = n;
      return out;
    });
    check("Selected sub-menu: Light · Dark light primary tint, Pop transparent (never the dark fill); save indicators compare data once per refresh",
      menu.light.bg === menu.light.tint && menu.dark.bg === menu.dark.tint && menu.pop.bg === "rgba(0, 0, 0, 0)" && menu.diffCalls === 1, JSON.stringify(menu));
    // 전체 데이터 엑셀: 내보낸 파일을 그대로 다시 올릴 수 있어야 함 (결함 시트가 있으면 읽기가 멈추던 것)
    const xl = await wc.evaluate(async () => {
      const keepDef = DataRegistry.get("defectData") || [];
      DataRegistry.set("defectData", keepDef.concat([{ id: "DEF-E2E-001", title: "엑셀 왕복 시험 결함", system: (wbsData[0] || {}).system || "" }]));
      const before = { wbs: wbsData.length, req: reqMasterData.length, voc: vocData.length, def: (DataRegistry.get("defectData") || []).length };
      let blob = null; const td = ExcelSync._triggerDownload; ExcelSync._triggerDownload = b => { blob = b; };
      try { ExcelSync.exportMasterWorkbook(); } finally { ExcelSync._triggerDownload = td; }
      const raw = blob.size; blob = await ZipPack.compress(blob);   // 내려받을 때와 같은 압축 파일로 다시 올림
      const toasts = []; const st = window.showToast; window.showToast = m => { toasts.push(String(m)); };
      try { await ExcelSync.importMasterWorkbook(new File([blob], "all.xlsx"), { silent: true }); } finally { window.showToast = st; }
      const after = { wbs: wbsData.length, req: reqMasterData.length, voc: vocData.length, def: (DataRegistry.get("defectData") || []).length };
      DataRegistry.set("defectData", keepDef);
      return { before, after, err: toasts.filter(t => /오류|찾지 못/.test(t)), raw, packed: blob.size };
    });
    check("Whole-data Excel: the exported workbook (with the test-defects sheet, compressed as downloaded) uploads again with the same row counts",
      !xl.err.length && JSON.stringify(xl.before) === JSON.stringify(xl.after) && xl.before.wbs > 0 && xl.before.def > 0 && xl.packed < xl.raw / 3, JSON.stringify(xl));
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
    const typeCell = wc.locator(`#wbsTableBody tr[data-wbs-id="${typeId}"] .wbs-ed.wbs-in-name[data-ed]`);
    await typeCell.click(); await wc.keyboard.press("Control+A"); await wc.keyboard.type("TYPED-THEN-SCROLLED");
    const typed = await wc.evaluate(async id => { const box = document.getElementById("wbsTable").closest(".table-container"); box.scrollTop += 3000; await new Promise(x => setTimeout(x, 400)); return (wbsData.find(t => t.id === id) || {}).name; }, typeId);
    check("Large WBS: text typed in a cell is kept when the row scrolls out of view", typed === "TYPED-THEN-SCROLLED", String(typed));
    const vs = await wc.evaluate(async () => {
      const r = { n: wbsData.length };
      GShell.go("tab-wbs"); changeTheme("light"); await new Promise(x => setTimeout(x, 300));
      const box = document.getElementById("wbsTable").closest(".table-container"), rows = () => document.querySelectorAll("#wbsTableBody tr[data-wbs-id]").length;
      r.on = WbsVirtual.on; r.top = rows(); box.scrollTop = box.scrollHeight; await new Promise(x => setTimeout(x, 300)); r.bottom = rows();
      const last = [...document.querySelectorAll("#wbsTableBody tr[data-wbs-id]")].pop(); r.lastOk = !!last && last.dataset.wbsId === WbsVirtual.items[WbsVirtual.items.length - 1].row.id;
      r.inputs = document.querySelectorAll("#wbsTableBody input").length;
      const sp = document.querySelector("#wbsTableBody .wbs-ed.wbs-in-name[data-ed]"); const id = sp.closest("tr").dataset.wbsId;
      sp.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      const inp = document.activeElement; r.swap = inp.tagName === "INPUT"; inp.value = "BIG-EDIT"; inp.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise(x => setTimeout(x, 300)); r.saved = (wbsData.find(t => t.id === id) || {}).name === "BIG-EDIT";
      const far = WbsVirtual.items[600]; box.scrollTop = 0; await new Promise(x => setTimeout(x, 200)); WbsDetail.open(far.idx); await new Promise(x => setTimeout(x, 300));
      r.reveal = ((document.querySelector("#wbsTableBody tr.neo-sel") || {}).dataset || {}).wbsId === far.row.id; WbsDetail.close();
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
      r.panel = WbsDetail.isOpen() && tr.classList.contains("neo-sel"); WbsDetail.close();
      return r;
    });
    check("UX: version in the member menu (not the header), save status is a dot with a tooltip, My Work greeting, WBS open button + row click opens the detail panel",
      /v\d/.test(ux.ver) && ux.verHidden && ux.dotW <= 34 && !!ux.dotTitle && ux.hello && ux.openBtns > 0 && ux.openBtns === ux.rows && ux.panel, JSON.stringify(ux));
    const rp = await wc.evaluate(async () => {
      const out = {};
      for (const [tab, tb, kind] of [["tab-req", "reqMasterTableBody", "req"], ["tab-voc", "vocTableBody", "voc"], ["tab-deliverables", "deliverablesTableBody", "deliv"]]) {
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
      openPromptDialog("t", "abc", v => { window.__pv = v; }); await new Promise(r => setTimeout(r, 100));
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
      meetingsData = [{ id: "M-T", title: "t", date: "2027-05-20", system: "ALL", actionItems: [{ id: "ACT-T1", meetingId: "M-T", title: "a", status: "진행중", targetDate: "2027-05-25" }] }];
      GShell.go("tab-meeting"); MeetingManager.switchSubTab("actionitems"); await wait(300);
      o.noAdd = !document.querySelector('#meeting-panel-actionitems [data-click="MeetingManager.openAddActionItemModal"]');
      document.querySelector("#aiTrackerTableBody td.ai-title").click(); await wait(200);
      o.open = RecordPanel.isOpen() && RecordPanel._kind === "action";
      const ta = document.querySelector("#recPanel textarea"); ta.value = "b"; ta.dispatchEvent(new Event("change", { bubbles: true })); await wait(400);
      const sel = document.querySelector("#recPanel select"); sel.value = "완료"; sel.dispatchEvent(new Event("change", { bubbles: true })); await wait(200);
      const a = meetingsData[0].actionItems[0]; o.saved = a.title + "/" + a.status + "/" + RecordPanel.isOpen();
      RecordPanel.close(); meetingsData = keep; MeetingManager.render();
      const c = document.getElementById("ruleCard");
      // ID 규칙 카드와 주차 표시 카드는 같은 줄에 나란히 (1.5.1 배치)
      o.rule = !!c && !!document.getElementById("weekFmtBox") && c.nextElementSibling && c.nextElementSibling.contains(document.getElementById("weekFmtBox")) && (IdRules.render(), c.querySelectorAll(".rule-id-box").length === IdRules.KINDS.length);
      o.exp = ExcelSync.EXPORT_THEMES.join() + "|" + ["Official Navy", "Office Blue", "Office Gray", "Office Green", "Matte Slate"].map(v => ExcelSync.normalizeExportTheme(v)).join();
      return o; });
    check("Action Items are added only in minutes and edited in the right panel (edits saved); ID rules and week display side by side; export colours Navy · Gray · Mint",
      ph1.noAdd && ph1.open && ph1.saved === "b/완료/true" && ph1.rule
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
      o.file = /_주간보고서_\d{4}W\d{2}\.pptx$/.test(name);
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
      DeckSettings.setPreset("brief"); o.brief = names().join();
      DeckSettings.setPreset("standard"); const st = names(); o.standard = st.some(n => /S-커브/.test(n)) && !st.some(n => getAllSubsystemNames().indexOf(n) !== -1);
      document.querySelector('#deckSectionBox input[data-change-args*="scurve"]').click(); await wait(100);
      o.custom = ExecDeck.options().preset + "/" + !names().some(n => /S-커브/.test(n));
      DeckSettings.setPreset("detail");
      o.designs = ExecDeck.DESIGNS.map(d => { DeckSettings.setDesign(d.id); const deck = ExecDeck.build(wn); return deck.c.design === d.id && ExecDeck.toPptxBlob(deck).size > 5000 && ExecDeck.toHtml(deck).length > 5000; }).join();
      // 표 배치: 칸 글자가 행 높이 안 · 표가 아래 선 위 · 표 아래 글자와 겹치지 않음 (넘는 행은 (계속) 장)
      o.layout = ExecDeck.layoutIssues(ExecDeck.build(wn)).join(" / ") || "ok";
      projectConfig.exportSettings.deck = JSON.parse(keep) || undefined; if (!projectConfig.exportSettings.deck) delete projectConfig.exportSettings.deck;
      DeckSettings.render();
      reqMasterData = (reqMasterData || []).concat([{ id: "REQ-PD", system: "A", name: "p", type: "기능", priority: "중", accept: "수용", status: "진행전" }]);
      GShell.go("tab-req"); renderReqMasterTable(); await wait(300);
      document.querySelector("#reqMasterTableBody .rec-open-btn").click(); await wait(400);
      const pn = document.getElementById("recPanel").getBoundingClientRect(), hd = document.querySelector("#tab-req > .sub-header-bar").getBoundingClientRect();
      o.dock = pn.top >= hd.bottom - 1 && hd.right > pn.left + 100;
      RecordPanel.close(); reqMasterData = reqMasterData.filter(r => r.id !== "REQ-PD"); renderReqMasterTable();
      return o; });
    check("Weekly PPT: default = detailed · Executive Red; presets brief / standard / detailed + per-slide choice; every design set builds PPT and preview; tables stay inside the page; detail panel starts under the screen header",
      ph3.def === "detail/exec_a4" && ph3.ui && ph3.brief === "표지,종합 진척 현황,지연·현안·마일스톤" && ph3.standard && ph3.custom === "custom/true" && ph3.designs.split(",").every(x => x === "true") && ph3.layout === "ok" && ph3.dock, JSON.stringify(ph3));
    // 요건 반영: 서브메뉴 줄 통일 · 저장 방식 · 머리글 · Admin 프로젝트 · 자료 묶음 · 제출일 일괄 변경 · 테마 6종 · 달성률 "-"
    const rq = await wc.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      o.subTabs = ["meetingSubTabs", "rpTabs"].every(id => { const e = document.getElementById(id); return e && e.classList.contains("master-subtab-bar") && !e.closest(".sub-header-bar"); });
      o.noAuto = SyncManager.isAutoSave() === false;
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
      o.admin = document.querySelector(".tab-pane.active").id === "tab-config" && !!document.getElementById("pmWizName") && !document.getElementById("pmNewName") && !!document.getElementById("cfgSystemTitle") && !document.getElementById("projectManagerModal");
      document.getElementById("cfgSystemTitle").value = "E2E 타이틀"; SystemTitle.save(); o.title = document.getElementById("headerSystemTitleText").textContent; SystemTitle.reset();
      GShell.go("tab-merge"); SubTabs.show("merge", "merge"); await wait(400);
      MergeTable.selectGroup("work"); const w = MergeTable.selected().join(); MergeTable.selectGroup("base"); const b2 = MergeTable.selected().join();
      // 자료 묶음: 작업 자료(WBS · 요구사항 · VOC · 결함 · 주간보고 · 회의록) / 프로젝트 설정 쪽 — 산출물 · 제출일 일괄 변경 · 내장 도움말은 Workgroup 시험에서
      o.w = w; o.b2 = b2;
      o.groups = w === "wbs,req,voc,defects,weekly,meetings" && /config/.test(b2) && !/wbs/.test(b2) && !document.querySelector(".mt-pkg");
      o.help = /사용자 매뉴얼/.test(await (await fetch("manual.html")).text());
      GShell.go("tab-config"); SubTabs.show("config", "data"); await wait(400);
      o.delRow = /프로젝트 삭제/.test(document.getElementById("daActions").textContent) && typeof DataAdmin.removeProject === "function" && typeof ProjectManager.removeNow === "function";
      o.tabs = [...document.querySelectorAll('.master-subtab-bar[data-group="master"] .master-subtab-btn')].slice(0, 3).map(x => x.textContent.trim()).join("|");
      await SyncManager.refresh(null, { skipConfirm: true, silent: true });
      const cur = document.body.getAttribute("data-theme");
      changeTheme("navy"); await wait(300); o.oldTheme = document.body.getAttribute("data-theme") === "light" && document.querySelectorAll("svg[data-ico]").length > 10;
      changeTheme(cur); await wait(300);
      return o; });
    check("Requests: sub menus in one row; no autosave (edit → dirty → refresh restores); header refresh button, member name; project management and system title in Admin; data set presets; manual included; old theme value (navy) opens as Light with line icons",
      rq.subTabs && rq.noAuto && rq.dirty && rq.reverted && rq.header && rq.who && rq.admin && rq.title === "E2E 타이틀" && rq.groups && /프로젝트 기본정보\|.*프로젝트 부가정보\|.*서브시스템/.test(rq.tabs) && rq.oldTheme && rq.help && rq.delRow, JSON.stringify(rq));
    // 언어 고르기는 Workgroup 에만 (SimpleL 은 한국어) — 영어 화면 시험은 Workgroup E2E 에서
    const lang = await wc.evaluate(() => { const slot = document.querySelector(".login-lang-slot"); return !slot || slot.hidden; });
    check("SimpleL shows no language picker (Korean only; English is a Workgroup option)", lang);
    // ---------------------------------------------------------------------------------------------
    // 샘플 프로젝트로 시험 — 1.5 부터 화면 시험은 [🧪 샘플 프로젝트 추가] 로 만든 자료를 씀 (담긴 경우: tools/tests/sample_coverage.js)
    // ---------------------------------------------------------------------------------------------
    } catch (e) { stepError("WBS weights · apply rules · menus · English", e); }
    try {
    console.log("\n[Sample project: the shared test data set]");
    sx = await newPage();
    await sx.goto(web.url); await sx.waitForTimeout(1500);
    const SPW = {};
    await pickWorker(sx, "admin", SPW);
    await sx.evaluate(() => SampleProject.add()); await sx.waitForTimeout(300); await sx.evaluate(() => closePromptDialog(true)); await sx.waitForTimeout(1200);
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
    // 회의록 엑셀: 회사 회의록 양식(기본 양식)에 채움 — 안건 최소 5개 자리 · Action Item 최소 4줄. 보고서 설정에서 양식 올리기 · 되돌리기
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
      const chip = [...document.querySelectorAll("#neoStatusChips .neo-chip")].find(b => /선행/.test(b.textContent));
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
      const ins = [...document.querySelectorAll("#neoDetail .neo-pred-in")].map(i => i.value);
      const lines = [...document.querySelectorAll("#neoDetail .neo-pred-line")].length;
      WbsDetail.open(wbsData.findIndex(t => t.id === "2.3.2.1")); await new Promise(r => setTimeout(r, 150));
      const warnLine = (document.querySelector("#neoDetail .neo-pred-line.warn") || {}).textContent || "";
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
      deleteWbsRow(wbsData.findIndex(t => t.name === target));            // 선행 Task 를 지우면 선행 지정도 빠짐
      const afterDel = wbsData.find(t => t.name === "ERP 생산계획 연계 개발").pred || "";
      return { moved, follows, afterDel };
    });
    check("Predecessors follow renumbered WBS IDs, and a deleted predecessor is removed", rn.moved === "2.2.2.3" && rn.follows && rn.afterDel === "", JSON.stringify(rn));
    await sx.reload(); await sx.waitForTimeout(1500);   // 위 편집은 저장하지 않았으므로 다시 열면 저장된 샘플 그대로
    if (await sx.evaluate(() => document.getElementById("securityLockOverlay").style.display !== "none").catch(() => false)) await pickWorker(sx, "admin", SPW, spid);
    await waitApp(sx);
    const vw = await sx.evaluate(async () => {
      GShell.go("tab-gantt"); await new Promise(r => setTimeout(r, 400));
      const dots = document.querySelectorAll("#ganttRowsContainer .gantt-pred-dot").length;
      const c = CheckList.collect(null, false);
      const g = TodoCenter.autoGroups().groups.find(x => x.key === "pred");
      const rep = WeeklyExport.takeSnapshot({ startDate: projectConfig.reportDate, endDate: projectConfig.reportDate, nextStartDate: projectConfig.reportDate, nextEndDate: projectConfig.reportDate });
      return { dots, hit: c.predHit.length, grp: g ? g.items.length : -1, snap: (rep.predHit || []).map(x => x.id).join() };
    });
    check("Gantt orange dot, check list '선행 지연 영향', weekly report snapshot list the same 4 Tasks",
      vw.dots === 4 && vw.hit === 4 && vw.grp === 4 && vw.snap.split(",").length === 4, JSON.stringify(vw));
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
    console.log("\n[v1.5.1 fixes on the sample project]");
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
    check("My Work: a to-do's link can be changed and removed when editing", v3.a === '{"type":"VOC","id":"VOC-MES-01"}' && v3.b === null, JSON.stringify(v3));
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
    check("Gantt: baseline legend + buttons, slipped days in red (+7일), [밀린 Task만]; [기준선 지우기] clears the history",
      v4.slips.length >= 2 && v4.slips.every(x => x === "+7일") && /기준선 다시 확정/.test(v4.legend) && /기준선 지우기/.test(v4.legend) && v4.cleared.list === 0 && v4.cleared.bHist === 0 && v4.cleared.lines === 0 && v4.cleared.btn, JSON.stringify(v4));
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
    // 투입 인력 (PM 이상): 샘플 9명 · 직접 고친 계획은 [기간으로 계획 채우기] 에도 그대로 · 실적 = 계획은 빈 칸만 · PPT 는 골랐을 때만
    const stf = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      GShell.go("tab-staffing"); await wait(400);
      o.rows = document.querySelectorAll("#stfTable tbody tr.stf-plan-row").length;
      o.kpi = document.querySelectorAll("#stfKpis .stf-kpi").length;
      const r = staffingData.find(x => x.empNo === "mes_jung"), k = "2027-09", inp = document.querySelector(`#stfTable [data-u="${r._uid}"][data-f="plan"][data-m="${k}"]`);
      inp.value = "0.3"; inp.dispatchEvent(new Event("change", { bubbles: true })); await wait(200);
      Staffing.fillPlan(); await wait(100);
      o.manual = r.plan[k] === 0.3 && r.manual[k] === true && r.plan["2027-02"] > 0 && r.plan["2027-02"] < 1;
      const before = r.actual["2027-06"]; delete r.actual["2027-05"];
      Staffing.actualFromPlan(); await wait(100); closePromptDialog(true); await wait(200);
      o.fill = r.actual["2027-05"] === r.plan["2027-05"] && r.actual["2027-06"] === before && r.actual["2027-07"] === undefined;
      o.tbd = staffingData.some(x => x.empNo === "TBD");
      o.pmOnly = AuthManager.canAccessTab("PM", "tab-staffing") && !AuthManager.canAccessTab("LEAD", "tab-staffing") && !AuthManager.canAccessTab("MEMBER", "tab-staffing");
      const keep = JSON.stringify((projectConfig.exportSettings || {}).deck || null), wn = ExecDeck.week();
      DeckSettings.setPreset("detail"); o.notInPreset = !ExecDeck.build(wn).slides.some(x => /투입 인력/.test(x.name));
      ExecDeck.saveOptions({ preset: "custom", sections: ExecDeck.options().sections.concat(["staffing"]) });
      o.slide = ExecDeck.build(wn).slides.some(x => /투입 인력/.test(x.name));
      projectConfig.exportSettings.deck = JSON.parse(keep) || undefined; if (!projectConfig.exportSettings.deck) delete projectConfig.exportSettings.deck;
      return o;
    });
    check("Staffing (PM and admin only): sample 9 people, hand-edited plan kept by [Fill plan], [Actual = plan] fills empty months only, PPT slide only when selected",
      stf.rows === 9 && stf.kpi === 5 && stf.manual && stf.fill && stf.tbd && stf.pmOnly && stf.notInPreset && stf.slide, JSON.stringify(stf));
    // 공식 종합보고서: 보고 구분마다 국내 IT 보고서 순서의 목차 · 절 고르기 · 제목 직접 입력 · 장 · 절 · 쪽 번호 자동
    const msd = await sx.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
      const keep = JSON.stringify((projectConfig.exportSettings || {}).milestone || null);
      ReportTabs.open ? ReportTabs.open("milestone") : null; await wait(300); ReportTabs.show("milestone"); await wait(400);
      o.ui = document.querySelectorAll("#msDeckOutline input[type=checkbox]").length >= 20 && document.querySelectorAll("#msDeckSlides li").length > 10;
      const texts = d => d.slides.map(sl => sl.els.map(e => ExecDeck.elText(e)).join(" "));   // 표 칸 글자 포함
      const mid = MilestoneDeck.build("midterm", "exec_red"), tx = texts(mid);
      o.toc = mid.slides[1].name === "목차" && /1\. 사업 개요/.test(tx[1]) && /2\.1/.test(tx[1]);
      o.pages = !tx.some(t => t.indexOf("%%PG%%") !== -1) && tx[2].indexOf(`3 / ${mid.slides.length}`) !== -1 && /1\.1 /.test(tx[2]);
      o.noAction = !MilestoneDeck.outlinePlan("completion", ["toc"].concat(Object.keys(MilestoneDeck.CATALOG))).chapters.some(ch => ch.items.some(i => i.key === "action"));
      const n0 = mid.slides.length;
      document.querySelector('#msDeckOutline input[data-change-args*="dashboard"]').click(); await wait(200);
      o.toggle = MilestoneDeck.build("midterm", "exec_red").slides.length === n0 - 1;
      const ti = document.getElementById("msTitle"); ti.value = "2027 MES 구축 중간보고"; ti.dispatchEvent(new Event("change", { bubbles: true })); await wait(200);
      const d2 = MilestoneDeck.build("midterm", "exec_red");
      o.title = texts(d2)[0].indexOf("2027 MES 구축 중간보고") !== -1 && /^2027_MES_구축_중간보고_\d{8}\.pptx$/.test(d2.meta.fileName);
      MilestoneDeck.resetSections(); await wait(100);
      o.reset = MilestoneDeck.build("midterm", "exec_red").slides.length === n0;
      o.types = ["kickoff", "completion"].map(t => { const d = MilestoneDeck.build(t, "mono_gray"); return d.slides.length > 10 && ExecDeck.toPptxBlob(d).size > 20000; }).join();
      o.layout = ["kickoff", "midterm", "completion"].map(t => ExecDeck.layoutIssues(MilestoneDeck.build(t, "exec_red")).join(" / ")).join("") || "ok";
      projectConfig.exportSettings.milestone = JSON.parse(keep) || undefined; if (!projectConfig.exportSettings.milestone) delete projectConfig.exportSettings.milestone;
      return o;
    });
    check("Official report: outline per report type with TOC, numbered sections and pages, section toggle, custom title (no action items in completion); tables stay inside the page",
      msd.ui && msd.toc && msd.pages && msd.noAction && msd.toggle && msd.title && msd.reset && msd.types === "true,true" && msd.layout === "ok", JSON.stringify(msd));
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
      if (b) { b.click(); await wait(200); o.wizard = getComputedStyle(document.getElementById("projectCreateModal")).display !== "none"; ProjectManager.closeCreateWizard(); }
      return o;
    });
    check("Meeting form escapes subsystem names; [new project] in the work-file chip menu opens the new / sample project window",
      esc.opt && esc.noTag && esc.wizard === true, JSON.stringify(esc));
    // 암호 저장 형식: 새로 정한 암호는 PBKDF2 형식, 예전 형식(1차 해시 그대로)은 맞게 들어오면 그 자리에서 PBKDF2 로 바뀜
    const pw = await sx.evaluate(async () => {
      const o = {}, admin = ProjectContext.findAny("admin") || AuthManager.findUser("admin");
      o.adminNew = /^pbkdf2\$/.test(String(admin && admin.pwdHash));
      const u = ProjectContext.findAny("pmo_kim") || AuthManager.findUser("pmo_kim");
      u.pwdHash = await AuthManager.hashPassword("Legacy2026x!");
      o.legacyOk = (await AuthManager._verifyLocal("pmo_kim", "Legacy2026x!")).ok;
      const after = ProjectContext.findAny("pmo_kim") || AuthManager.findUser("pmo_kim");
      o.upgraded = /^pbkdf2\$100000\$/.test(String(after.pwdHash));
      o.againOk = (await AuthManager._verifyLocal("pmo_kim", "Legacy2026x!")).ok;
      o.wrongNo = !(await AuthManager._verifyLocal("pmo_kim", "Wrong2026x!")).ok;
      return o;
    });
    check("Passwords: new ones stored as PBKDF2; an old-format password still logs in and is upgraded on the spot",
      pw.adminNew && pw.legacyOk && pw.upgraded && pw.againOk && pw.wrongNo, JSON.stringify(pw));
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
    // 데이터 관리: 브라우저 저장 용량
    await pm.evaluate(() => { GShell.go("tab-config"); SubTabs.show("config", "data"); }); await pm.waitForTimeout(700);
    const usage = await pm.evaluate(() => document.getElementById("daUsage").textContent);
    check("Data management shows browser storage usage", usage.includes("IndexedDB"), usage);
    } catch (e) { stepError("Workgroup backup compatibility · data management", e); }
    const pages = [pm, wa, wb, wc].filter(Boolean);
    check("No requests outside /pprjmgmt (no server, no external calls) and no page errors",
      pages.every(pg => pg.external.length === 0 && pg.errors.length === 0) && pages.length === 4, [].concat(...pages.map(pg => pg.external.concat(pg.errors))).slice(0, 4).join(" | "));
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

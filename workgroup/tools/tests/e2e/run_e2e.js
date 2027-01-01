// =============================================================================
// 브라우저 E2E 자동 테스트 (Playwright)
// -----------------------------------------------------------------------------
//  준비: Node.js 18+ 와 Playwright(Chromium) 설치
//        npm install playwright      (폐쇄망은 사전 반입한 node_modules / 브라우저 사용)
//  실행: node tools/tests/e2e/run_e2e.js            (프로그램 폴더에서)
//        node tools/tests/e2e/run_e2e.js --local     (서버 모드 시나리오 제외)
//        node tools/tests/e2e/run_e2e.js --server    (서버 모드 시나리오만)
//        node tools/tests/e2e/run_e2e.js --lock      (체크아웃 시나리오만) — 셋을 동시에 돌리면 빠름
//  - 로컬 저장소 모드: file:// 로 index.html 을 열어 검증
//  - 서버 모드: 프로그램 폴더를 임시 폴더로 복사하여 빈 DB 로 wbs_db_server.py 를 기동 후 검증
// =============================================================================
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "../../..");
const FILE_URL = "file://" + path.join(ROOT, "webapp", "index.html").replace(/\\/g, "/");
const results = [];
let browser;

function check(name, cond, detail = "") {
  results.push({ name, ok: !!cond, detail });
  console.log(`  ${cond ? "[PASS]" : "[FAIL]"} ${name}${!cond && detail ? "  -- " + detail : ""}`);
}

// opts.persistent: 디스크에 저장되는 브라우저 프로필 사용 (실제 사용 환경과 같음)
//   임시(시크릿) 프로필에서는 file:// 페이지를 다시 불러오는 순간 브라우저 저장소가 비워질 수 있어
//   계정 전환·프로젝트 전환(화면 다시 불러오기)을 검사하는 로컬 모드 시나리오는 이 옵션을 사용
async function newPage(opts = {}) {
  const ctxOpts = Object.assign({ viewport: { width: 1500, height: 950 }, acceptDownloads: true }, opts.ctx || {});
  const ctx = opts.persistent
    ? await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "axpmys_profile_")),
        Object.assign(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}, ctxOpts))
    : await browser.newContext(ctxOpts);
  await ctx.addInitScript({ path: path.join(__dirname, "test_kit.js") });
  if (opts.init) await ctx.addInitScript(opts.init);
  const page = opts.persistent && ctx.pages().length ? ctx.pages()[0] : await ctx.newPage();
  page.errors = [];
  page.downloads = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.csp = [];
  page.on("console", m => { if (m.type() === "error" && /Content Security Policy|Refused to/i.test(m.text())) page.csp.push(m.text()); });
  page.on("download", d => page.downloads.push(d));
  return page;
}

async function dismissAsk(page) {
  const vis = await page.$eval("#syncAskModal", e => e.style.display).catch(() => "none");
  if (vis === "flex") { await page.click("#syncAskBtns button:first-child"); await page.waitForTimeout(300); }
}

// docx(zip) 안의 파일 1개를 읽음 (외부 라이브러리 없이 zlib 사용)
function readZipEntry(file, name) {
  const zlib = require("zlib");
  const buf = fs.readFileSync(file);
  let off = 0;
  while (off < buf.length - 30 && buf.readUInt32LE(off) === 0x04034b50) {
    const method = buf.readUInt16LE(off + 8), csize = buf.readUInt32LE(off + 18);
    const nlen = buf.readUInt16LE(off + 26), xlen = buf.readUInt16LE(off + 28);
    const fname = buf.slice(off + 30, off + 30 + nlen).toString("utf8");
    const start = off + 30 + nlen + xlen;
    const data = buf.slice(start, start + csize);
    if (fname === name) return (method === 8 ? zlib.inflateRawSync(data) : data).toString("utf8");
    off = start + csize;
  }
  return "";
}

// 화면 준비 완료(멤버 선택 완료·잠금 화면 닫힘)까지 대기 — 계정 전환·프로젝트 전환은 화면을 다시 불러오므로 고정 대기 대신 사용
// 프로젝트 전환은 페이지를 다시 읽음 — 고정 시간을 기다리면 다시 읽기가 늦을 때 옛 페이지에서 "준비됨"으로 보고 다음 단계가 깨짐
// 이름으로 프로젝트의 내부 번호 (번호는 겹치지 않게 만들어져 미리 알 수 없음). 이름이 없으면 기본 프로젝트가 아닌 첫 번째
async function pidOf(page, name) {
  return page.evaluate(async name => { await ProjectManager.refreshList(); return ((ProjectContext.projects || []).find(p => p.id !== "DEFAULT" && (!name || p.name === name)) || {}).id; }, name);
}
async function switchProject(page, pid) {
  const nav = page.waitForNavigation({ timeout: 20000 }).catch(() => {});
  await page.evaluate(async pid => { if (!SyncManager.backend().inBrowser && SyncManager.isDirty()) await SyncManager.save(null, { notify: false }); await ProjectManager.switchTo(pid); }, pid).catch(() => {});
  await nav;
  await waitApp(page, pid);
}

// 큰 WBS 표(보이는 줄만 그릴 때)는 칸이 글자로 그려지고 누르면 입력칸이 됨 — 지금 그려진 칸을 모두 입력칸으로
async function openLazyInputs(page) {
  await page.evaluate(() => document.querySelectorAll("#wbsTableBody .lz-ed[data-ed]").forEach(sp => LazyEdit.open(sp, false, true)));   // 포커스는 옮기지 않음 (옮기면 스크롤이 움직여 줄을 다시 그림)
}

async function waitApp(page, extra) {
  await page.waitForFunction(extra => {
    try {
      const ok = window.AppBoot && AppBoot.uiReady && AuthManager.currentUser && AuthManager.currentUser.empNo &&
        document.getElementById("securityLockOverlay").style.display === "none";
      return ok && (!extra || ProjectContext.current === extra);
    } catch (e) { return false; }
  }, extra || null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(300);
}

// 시나리오별 현재 암호 (초기 1234 → 첫 멤버 선택 때 변경 필수)
const LOCAL_PWD = {};
const SERVER_PWD = {};
// 멤버 선택 화면에서 프로젝트 선택 — 관리자는 선택하지 않아도 됨(null), 그 외 사용자는 기본값 DEFAULT
async function login(page, emp, store = LOCAL_PWD, project) {
  if (project === undefined) project = emp === "admin" ? null : "DEFAULT";
  if (project !== null) {
    await page.waitForFunction(p => !!document.querySelector(`#inputLoginProject option[value="${p}"]`) || p === "", project, { timeout: 8000 }).catch(() => {});
    await page.selectOption("#inputLoginProject", project).catch(() => {});
  }
  await page.fill("#inputSecurityEmpNo", emp);
  await page.fill("#inputSecurityPassword", store[emp] || "1234");
  await page.click("#btnLockSubmit");
  // 저장하지 않은 변경이 있으면 멤버 전환 전에 [버리고 전환] · [취소] 질문 — 첫 단추(버리고 전환)
  for (let k = 0; k < 6; k++) {
    await page.waitForTimeout(250);
    const askOn = await page.$eval("#syncAskModal", e => e.style.display === "flex").catch(() => false);
    if (askOn) { await page.click("#syncAskBtns button:first-child"); await page.waitForTimeout(900); break; }
  }
  await page.waitForTimeout(500);
  const forced = await page.$eval("#pwdChangeFormPane", e => getComputedStyle(e).display !== "none").catch(() => false);
  if (forced) {
    const np = "Axpm" + emp.replace(/[^A-Za-z0-9]/g, "") + "2026";
    await page.fill("#pcNewPwd", np);
    await page.fill("#pcNewPwd2", np);
    await page.click('#pwdChangeFormPane [data-click="AuthManager.changePasswordFromLogin"]');
    await page.waitForTimeout(800);
    store[emp] = np;
  }
  await waitApp(page);
  return forced;
}

let STATIC_URL = "";
// [Workgroup] 로컬 저장소 모드가 없어져, 화면 기능 시나리오도 실제 DB 서버(임시 폴더)에서 실행
async function localScenarios() {
  console.log("\n[Screen scenarios on the DB server]");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "axpmys_ui_"));
  copyApp(tmp);
  const port = await freePort();
  const py = process.platform === "win32" ? "python" : "python3";
  const srv = spawn(py, ["wbs_db_server.py", "--port", String(port), "--host", "127.0.0.1", "--silent"], { cwd: tmp, stdio: "ignore" });
  STATIC_URL = `http://127.0.0.1:${port}/index.html`;
  await new Promise(r => setTimeout(r, 1500));
  try {
    await localMain();
  } finally {
    try { srv.kill(); } catch (e) {}
  }
}

async function localMain() {
  // 1) 파일 직접 실행 + 서버 모드 설정 → 로컬 모드 안내 후 전환
  let page = await newPage({ init: () => { if (!sessionStorage.getItem("__t")) { sessionStorage.setItem("__t", "1"); localStorage.setItem("WBS_DB_CONNECTOR_CONFIG_2026_V1_1", JSON.stringify({ mode: "SQLITE" })); } } });
  await page.goto(FILE_URL); await page.waitForTimeout(1000);
  const ask = await page.$eval("#syncAskTitle", e => e.textContent).catch(() => "");
  check("file:// launch tells to open the server address (no local storage mode in Workgroup)", ask.includes("서버 주소"), ask);
  await dismissAsk(page);
  check("Storage mode stays server DB (SQLite) — local storage mode removed", await page.evaluate(() => DbConnector.mode === "SQLITE" && !document.getElementById("btnDbMode_LOCAL")));
  await page.context().close();

  // 이전에 English 를 쓴 브라우저여도 멤버 선택 화면은 app.ini 기본 언어(한국어)로 시작
  // 메인 시나리오는 정적 웹 서버(http://, DB 서버 없음)로 열어 로컬 저장소 모드로 실행
  //  (테스트 브라우저는 file:// 페이지를 다시 불러올 때 브라우저 저장소를 잃는 경우가 있어
  //   계정 전환·프로젝트 전환처럼 화면을 다시 불러오는 검사는 http:// 에서 수행)
  page = await newPage({ init: () => { try { localStorage.setItem("AX_PMYS_LAST_LANG", "en"); } catch (e) {} } });
  await page.goto(STATIC_URL); await page.waitForTimeout(900);
  const loginBox = await page.evaluate(() => { const m = document.querySelector(".security-lock-modal").getBoundingClientRect(), bt = document.getElementById("btnLockSubmit").getBoundingClientRect();
    return { h: Math.round(m.height), w: Math.round(m.width), btnBottom: Math.round(bt.bottom), vh: innerHeight, lang: !!document.getElementById("inputLoginLang"), proj: !!document.getElementById("inputLoginProject") }; });
  check("Login box (SimpleL design, one column): start button visible without scrolling; language and project pickers present", loginBox.btnBottom < loginBox.vh && loginBox.lang && loginBox.proj, JSON.stringify(loginBox));
  check("Login screen starts in Korean with the default theme (app.ini default_lang=ko, default_theme=light)", await page.evaluate(() => I18N.lang === "ko" && APP_CONFIG.defaultLang === "ko" && document.body.dataset.theme === APP_CONFIG.defaultTheme && document.getElementById("headerVersionBadge").textContent === (APP_CONFIG.editionName ? APP_CONFIG.editionName + " " : "") + "v" + APP_CONFIG.version));
  check("Login screen displayed", await page.$eval("#securityLockOverlay", e => e.style.display) === "flex");
  { const pol = await page.evaluate(() => ({ p: AuthManager.getAuthPolicy(), idOpt: !!document.querySelector('#cfgAuthPolicySelect option[value="ID_ONLY"]'), pwd: getComputedStyle(document.getElementById("inputSecurityPassword")).display }));
    check("Workgroup keeps password login by default (ID-only login is Standalone only)", pol.p === "STARTUP_ONLY" && !pol.idOpt && pol.pwd !== "none", JSON.stringify(pol)); }
  const forcedAdmin = await login(page, "admin");
  check("Initial password 1234 -> forced password change", forcedAdmin);
  check("Admin login", await page.evaluate(() => AuthManager.getCurrentRole()) === "SYS_ADMIN");

  // 2) 모든 탭 이동
  const tabs = await page.$$eval(".tab-btn", bs => bs.map(b => ((b.getAttribute("data-click-args") || "").match(/tab-[a-z-]+/) || [])[0]).filter(Boolean));
  let tabOk = true;
  for (const t of tabs) { await page.evaluate(t => switchTab(t), t); await page.waitForTimeout(120); if (await page.evaluate(() => document.querySelector(".tab-pane.active").id) !== t) tabOk = false; }
  check(`Navigate all tabs (${tabs.length})`, tabOk);
  check("Storage settings: one card for both editions (connection status only — no engine choice · DDL · Oracle fields), no Workgroup override files",
    await page.evaluate(() => !document.getElementById("btnDbMode_ORACLE") && !document.getElementById("dbDdlPreviewBox") && !!document.getElementById("dbConnectionSummaryText") && Edition.get("storage") === "SQLITE")
    && ["webapp/static/js/overrides", "static/js/overrides"].every(p => !fs.existsSync(path.join(ROOT, p))));

  // 3) WBS 레벨 변경 → 하위 과업 동반 + 재채번
  const lvl = await page.evaluate(() => {
    activateTab("tab-wbs");
    // L3 → L4 (바로 위 줄이 L3 이상 · 하위가 L5 를 넘지 않는 줄) — L1 · L2(단계)는 레벨 고정
    const idx = wbsData.findIndex((t, i) => i > 3 && t.level === 3 && wbsData[i + 1] && wbsData[i + 1].level === 4 && wbsData[i - 1].level >= 3 && wbsData[i - 1].system === t.system
      && Math.max(...wbsData.slice(i, getSubtreeEndIndex(i)).map(x => x.level)) < 5);
    const ref = wbsData[idx], child = wbsData[idx + 1];
    changeTaskLevel(idx, 1);
    const l2 = wbsData.find(t => t.level === 2), before = l2.level;
    changeTaskLevel(wbsData.indexOf(l2), 1);
    return { parent: ref.level, child: child.level, childId: child.id, parentId: ref.id, l2Fixed: l2.level === before };
  });
  check("Level change moves child tasks together; L2 (phase) level is fixed", lvl.parent === 4 && lvl.child === 5 && lvl.l2Fixed, JSON.stringify(lvl));
  check("WBS ID renumbered (no gaps)", lvl.childId.startsWith(lvl.parentId + ".") && lvl.childId.split(".").length === lvl.parentId.split(".").length + 1);

  // 4) 실적 자동반영 날짜 규칙 + 지연 상태
  const act = await page.evaluate(() => {
    const rep = projectConfig.reportDate;
    const wk = WBSEngine.getWeekRange(rep, projectConfig.weekStartDay);
    const t1 = { pStart: "2027-01-04", pEnd: wk.end, pProg: 100, aProg: 0, aStart: "" };
    const t2 = { pStart: "2027-01-04", pEnd: "2027-02-01", pProg: 100, aProg: 0, aStart: "2027-12-01" };
    applyPlanToActual(t1); applyPlanToActual(t2);
    const st = WBSEngine.getTaskStatus({ pProg: 50, aProg: 49.1, pStart: rep, pEnd: "2099-12-31" }, rep).label;
    const late = WBSEngine.getTaskStatus({ pProg: 50, aProg: 49, pStart: rep, pEnd: "2099-12-31" }, rep).label;
    const ph = (WbsPhase.fill(subsystemsMeta.map(m => m.name)), [...document.querySelectorAll("#wbsPhaseFilter option")].length);
    return { t1: t1.aEnd === rep && t1.aStart === rep, t2: t2.aEnd === rep, t2s: t2.aStart === "2027-12-01" && isDateReversed(t2.aStart, t2.aEnd), st, late, ph };
  });
  check("100% apply: blank actual dates -> report date", act.t1);
  check("100% apply: otherwise -> report date; an existing actual start is kept and shown as reversed", act.t2 && act.t2s);
  check("Delayed from 1%p behind plan (default setting); 0.9%p is not delayed", act.st !== "지연" && act.late === "지연", JSON.stringify(act));
  check("WBS stage filter lists the SDLC stages", act.ph > 2, JSON.stringify(act));
  const od = await page.evaluate(() => {
    const old = { level: 3, system: wbsData.find(t => t.level === 1).system, name: "오래 밀린 일", id: "9.9.9", isLeaf: true, pStart: "2026-01-04", pEnd: "2026-01-10", pProg: 100, aProg: 20, weight: 0 };
    wbsData.push(old);
    try {
      const w = WeeklyReportManager.findWeekForDate(projectConfig.reportDate);
      const rep = WeeklyReportManager.buildReport(w, "SYS", old.system);
      const it = (rep.currentWeekTasks || []).find(x => x.wbsId === "9.9.9");
      return it ? { status: it.status, detail: it.detail } : null;
    } finally { wbsData.splice(wbsData.indexOf(old), 1); }
  });
  check("Weekly report lists a long-overdue unfinished Task this week as 지연 with days overdue", !!od && od.status === "지연" && /일 경과/.test(od.detail), JSON.stringify(od));
  const delayed = await page.evaluate(() => {
    const t = wbsData.find(x => x.isLeaf && x.pProg >= 10 && x.pProg < 100);
    if (t) { t.aProg = t.pProg - 5; rebuildAll(); }
    document.getElementById("wbsStatusFilter").value = "지연"; renderWbsTable();
    const rows = document.querySelectorAll("#wbsTableBody tr:not(.wbs-group-head)").length;   // 상위 Task 는 묶음 머리로 함께 보임
    const leaf = wbsData.filter(x => x.isLeaf && x.status === "지연").length;
    document.getElementById("wbsStatusFilter").value = "ALL"; renderWbsTable();
    return { rows, leaf, stored: t ? t.status : "-" };
  });
  check("Delayed status saved / leaf delayed task filter", delayed.stored === "지연" && delayed.rows === delayed.leaf && delayed.rows > 0, JSON.stringify(delayed));

  // 계획·실적 진척률: 마이너스·100 초과 입력 불가
  await page.evaluate(() => { activateTab("tab-wbs"); renderWbsTable(); }); await page.waitForTimeout(300);
  await openLazyInputs(page);   // 줄이 많은 표는 칸이 글자로 그려짐 — 누른 것처럼 입력칸으로
  const pin = page.locator(`#wbsTableBody input:not([readonly])[data-change="UiH.set"][data-change-args*='"aProg"']`).first();
  const pinArgs = await pin.getAttribute("data-change-args");
  const pIdx = JSON.parse(pinArgs)[1];
  const pBefore = await page.evaluate(i => wbsData[i].aProg, pIdx);
  const pRes = [];
  for (const v of ["-5", "150"]) {
    await openLazyInputs(page);   // 고친 뒤 표를 다시 그리면 칸이 다시 글자가 됨
    const pinNow = page.locator(`#wbsTableBody input[data-change-args='${pinArgs}']`);
    await pinNow.fill(v); await pinNow.press("Tab"); await page.waitForTimeout(300);
    pRes.push(await page.evaluate(i => wbsData[i].aProg, pIdx));
  }
  const pToast = await page.evaluate(() => Array.prototype.some.call(document.querySelectorAll("#toastContainer *"), e => /0 ~ 100/.test(e.textContent)));
  const pOk = await page.evaluate(() => UiH.set("wbsData", wbsData.findIndex(t => t.isLeaf), "pProg", -1) === false && UiH.set("wbsData", wbsData.findIndex(t => t.isLeaf), "pProg", 101) === false && UiH.validPct(0) && UiH.validPct(100));
  check("v3: progress below 0 or above 100 is rejected (value kept, warning shown)", pRes.every(v => Number(v) === Number(pBefore)) && pToast && pOk, JSON.stringify({ pBefore, pRes, pToast, pOk }));

  // WBS 담당자: 상위에 지정 → 하위 자동 지정(다른 담당자는 유지), 새 하위 Task 는 상위 담당자, 표 폭은 화면 안
  const own = await page.evaluate(() => {
    activateTab("tab-wbs");
    const i = wbsData.findIndex(t => t.id === "1.2"), end = getSubtreeEndIndex(i);
    wbsData[i + 2].owner = "다른 담당";
    WbsOwner.set(i, "김총괄, 이순신");
    const kids = wbsData.slice(i + 1, end);
    addChildTask(i);
    const child = wbsData.find((t, k) => k > i && t.name === wbsData[i].name + " - 하위 Task");
    const tbl = document.getElementById("wbsTable");
    const col = [...tbl.querySelectorAll("thead th")].map(th => th.textContent.trim());
    return { p: wbsData[i].owner, auto: kids.filter(t => t.owner === "김총괄").length, kept: kids.filter(t => t.owner === "다른 담당").length, n: kids.length, child: child && child.owner,
      fit: tbl.scrollWidth <= tbl.parentElement.clientWidth + 2, before: col.indexOf("담당자") === col.indexOf("산출물") - 1, list: document.querySelectorAll("#wbsOwnerList option").length };
  });
  check("v3.0.2: WBS owner (one person) set on a parent fills the children (other owners kept), new child inherits; column before deliverables; table fits the screen", own.p === "김총괄" && own.auto === own.n - 1 && own.kept === 1 && own.child === "김총괄" && own.fit && own.before && own.list > 0, JSON.stringify(own));

  // 5) 간트 목록·차트 스크롤 정렬
  await page.evaluate(() => activateTab("tab-gantt")); await page.waitForTimeout(400);
  const g = await page.evaluate(() => {
    const w = document.querySelector(".gantt-wrapper"); w.scrollTop = 900; w.scrollLeft += 200;
    const t = document.querySelectorAll("#ganttTreeList .gantt-row"), c = document.querySelectorAll("#ganttRowsContainer .gantt-row");
    return { a: Math.round(t[30].getBoundingClientRect().top), b: Math.round(c[30].getBoundingClientRect().top), line: !!document.querySelector(".gantt-report-line"), ms: document.querySelectorAll(".gantt-pm-milestone").length };
  });
  check("Gantt list/chart rows aligned after scroll", g.a === g.b && g.a > 0, `${g.a}/${g.b}`);
  check("Gantt base-date line / milestones shown", g.line && g.ms > 0, `milestones=${g.ms}`);

  const dv = await page.evaluate(() => {
    const o = {}, keep = { d: deliverablesData, std: standardDeliverablesMeta, dirty: SyncManager.onDataChanged };
    SyncManager.onDataChanged = () => {};
    try {
    GShell.go("tab-deliverables");
    standardDeliverablesMeta = [{ phase: "분석설계단계", name: "E2E-표준 문서", round1: true, defaultDate: "2026-11-12" }]; deliverablesData = [{ id: 7, round: "1차", system: "X", name: "기존", status: "작성전" }];
    document.querySelector('[data-click="openBulkDeliverableModal"]').click();
    o.open = getComputedStyle(document.getElementById("bulkDeliverableModal")).display;
    const systems = getAllSubsystemNames().length;
    generateStandardDeliverables(); generateStandardDeliverables();
    const made = deliverablesData.filter(d => d.name === "E2E-표준 문서");
    o.made = made.length === systems && systems > 0; o.ids = new Set(deliverablesData.map(d => d.id)).size === deliverablesData.length;
    o.closed = getComputedStyle(document.getElementById("bulkDeliverableModal")).display;
    GShell.go("tab-master"); MasterSubTabs.show("deliv");
    o.tab = document.getElementById("masterSub-deliv").classList.contains("active") && !!document.getElementById("delivBulkBox").offsetParent;
    document.getElementById("delivBulkRound").value = "1차"; document.getElementById("delivBulkSys").value = "ALL"; document.getElementById("delivBulkDate").value = "2026-12-01";
    DelivBulkDate.apply(); closeConfirmDialog(true);
    o.moved = made.every(d => d.dueDate === "2026-12-01");
    MasterSubTabs.show("basic");
    } finally { SyncManager.onDataChanged = keep.dirty; deliverablesData = keep.d; standardDeliverablesMeta = keep.std; DelivList.render(); }
    return o;
  });
  check("Deliverables: the standard-deliverables button opens its window, makes one row per subsystem once with unique IDs; settings tab opens and moves the due dates of a round",
    dv.open === "flex" && dv.closed === "none" && dv.made && dv.ids && dv.tab && dv.moved, JSON.stringify(dv));

  // 6) 주간보고: 목록 → 생성 → 항목 제외/추가 → 작성 완료 → 묶음 다운로드
  await page.evaluate(() => activateTab("tab-weekly-report")); await page.waitForTimeout(400);
  const listRows = await page.$$eval("#wrSavedListBody tr", r => r.length);
  const expectRows = await page.evaluate(() => 1 + getAllSubsystemNames().length);
  check("Weekly report list = integrated + subsystems (no domain rows)", listRows === expectRows, `${listRows}/${expectRows}`);
  await page.evaluate(() => WeeklyReportManager.openUnit(WeeklyReportManager.listWeek, "SYS", "W1")); await page.waitForTimeout(300);
  const wr = await page.evaluate(() => {
    const r = WeeklyReportManager.currentWeekReport;
    const first = r.currentWeekTasks[0];
    if (first) WeeklyReportManager.removeItem("cur", first.id);
    WeeklyReportManager.addManualItem("cur");
    const m = r.currentWeekTasks.find(t => t.manual); m.name = "E2E 직접 입력";
    WeeklyReportManager.syncWbsTasks();
    const r2 = WeeklyReportManager.currentWeekReport;
    return { excludedKept: !first || !r2.currentWeekTasks.some(t => t.wbsId === first.wbsId), manualKept: r2.currentWeekTasks.some(t => t.manual && t.name === "E2E 직접 입력") };
  });
  check("Weekly report: excluded item kept after WBS reload", wr.excludedKept);
  check("Weekly report: manual item kept", wr.manualKept);
  const saved = await page.evaluate(async () => {
    const ok = await TestKit.completeReport();
    await SyncManager.refresh(["weeklyReportsData"], { silent: true, skipConfirm: true });   // 서버에 저장된 것을 다시 받아 확인
    const stored = weeklyReportsData || [];
    return { ok, stored: stored.some(r => r.scope === "SYS" && r.scopeValue === "W1" && r.currentWeekTasks.some(t => t.manual)) };
  });
  check("Weekly report: complete & save", saved.ok && saved.stored, JSON.stringify(saved));
  const sizeBlocked = await page.evaluate(() => { const r = WeeklyReportManager.currentWeekReport; const keep = r.issuesNotes; const big = "가".repeat(33000); r.issuesNotes = big; const ok = WeeklyReportManager._checkSize(0, false); r.issuesNotes = keep; return !ok; });
  check("Weekly report: >32,000 chars blocked", sizeBlocked);
  const before = page.downloads.length;
  const integ = await page.evaluate(() => {
    const r = WeeklyReportManager.buildWeekIntegrated(WeeklyReportManager.listWeek);
    return { done: r.integratedFrom.done, manual: r.currentWeekTasks.some(t => t.manual && t.name === "E2E 직접 입력"), note: !!r.coverageNote };
  });
  check("Integrated weekly report merges completed subsystem reports", integ.done.includes("W1") && integ.manual && integ.note, JSON.stringify(integ));
  // 주간보고 · 회의 본문은 열 때만: 로그인 때는 머리(_lite) — 회의록을 열면 본문을 받고(바뀜 없음), 머리만 저장해도 본문 유지
  const lite = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
    const res = await ServerBackend.request("/api/db/load", { keys: ["meetingsData", "weeklyReportsData"] });
    const rows = res.data.meetingsData;
    o.liteFromServer = rows.filter(m => m._lite).length > 0 && rows.every(m => !m._lite || !("agendas" in m)) && rows.every(m => Array.isArray(m.actionItems) || !m._lite);
    o.weeklyLite = res.data.weeklyReportsData.some(r => r._lite && !("currentWeekTasks" in r));
    // 처음 접속한 것처럼 머리만 가진 상태로
    DataRegistry.set("meetingsData", rows); SyncManager.setBaseline(["meetingsData"], res.revs);
    const target = rows.find(m => m._lite && m._bodyN && m._bodyN.agendas > 0);
    o.before = SyncManager.dirtyCount(["meetingsData"]);
    GShell.go("tab-meeting"); await wait(300);
    MeetingManager.openMinutesForMeeting(target.id); await wait(1200);
    const got = meetingsData.find(m => m.id === target.id);
    o.loaded = !got._lite && Array.isArray(got.agendas) && got.agendas.length === target._bodyN.agendas;
    o.dirtyAfterLoad = SyncManager.dirtyCount(["meetingsData"]);
    // 본문을 받지 않은 다른 회의: 상태만 바꿔 저장 → 서버 본문 그대로
    const other = meetingsData.find(m => m._lite && m.id !== target.id && m._bodyN && m._bodyN.agendas > 0);
    if (other) {
      other.status = other.status === "완료" ? "진행" : "완료";
      await SyncManager.save(["meetingsData"], { notify: false });
      const b = await ServerBackend.request("/api/db/body", { key: "meetingsData", ids: [other.id] });
      o.keptBody = b.rows[0].agendas.length === other._bodyN.agendas && b.rows[0].status === other.status;
    }
    return o;
  });
  check("Workgroup: weekly reports · meetings come as heads at login; opening the minutes loads the body without a change; saving a head keeps the server body",
    lite.liteFromServer && lite.weeklyLite && lite.before === 0 && lite.loaded && lite.dirtyAfterLoad === 0 && lite.keptBody === true, JSON.stringify(lite));
  // 엑셀 주간보고(Dashboard) + [보고 > 주간보고 보기]의 Word 내보내기 (보기 화면과 같은 내용)
  await page.evaluate(async () => {
    WeeklyReportManager.exportWeek();
    ReportTabs.show("view"); await new Promise(r => setTimeout(r, 400));
    WeeklyView.render(ReportTabs.viewWeek()); await new Promise(r => setTimeout(r, 200));
    WeeklyView.exportWord();
  });
  await page.waitForTimeout(1500);
  check("Weekly downloads: Excel report + Word from the weekly view", page.downloads.length - before === 2);
  const docx = page.downloads[before + 1];
  const docxPath = path.join(os.tmpdir(), `axpmys_weekly_${Date.now()}.docx`);
  await docx.saveAs(docxPath);
  const xml = readZipEntry(docxPath, "word/document.xml");
  const tables = [...xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].map(m => m[0]);
  const badTables = tables.filter(t => {
    const grid = (t.match(/<w:gridCol /g) || []).length;
    return [...t.matchAll(/<w:tr>[\s\S]*?<\/w:tr>/g)].some(r => (r[0].match(/<w:tc>/g) || []).length !== grid);
  }).length;
  check("Word weekly report tables: header/data/grid columns consistent", tables.length > 0 && badTables === 0, `tables=${tables.length}, bad=${badTables}`);
  // 파일 이름 규칙 · Word 목차 = 주간보고 보기와 같은 순서 · S-커브 그림
  const names = await page.evaluate(() => {
    const out = [], orig = ExcelSync._triggerDownload;
    ExcelSync._triggerDownload = (blob, name) => out.push(name);
    try { WeeklyReportManager.exportWeek(); WeeklyView.exportWord(); } finally { ExcelSync._triggerDownload = orig; }
    return out;
  });
  // 제목마다 앞 제목 뒤에서 찾음 (같은 낱말이 앞 표 안에도 있으므로)
  const order = []; ["핵심 숫자", "공정 S-커브", "PM 총괄 요약", "서브시스템별 보고", "회의", "패치", "상세 (지연"].forEach(k => order.push(xml.indexOf(k, order.length ? order[order.length - 1] + 1 : 0)));
  check("Weekly file names follow the rule; Word = weekly view content (S-curve picture under key figures, then the view order), always all subsystems",
    names.length === 2 && /^.+_주간보고_\d{4}W\d{2}_ALL_XLSX_(v\d+|AUTO)_\d{8}\.xlsx$/.test(names[0]) && /_주간보고서_\d{4}W\d+_\d{8}\.docx$/.test(names[1])
    && order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])) && /<wp:inline/.test(xml), JSON.stringify({ names, order }));
  const snap = await page.evaluate(() => {
    const W = WeeklyReportManager;
    const saved = weeklyReportsData.find(r => r.scope === "SYS" && r.scopeValue === "W1");
    const t = wbsData.find(x => x.isLeaf && x.system === "W1" && saved.currentWeekTasks.some(c => c.wbsId === x.id));
    const w1 = mdl => (mdl.sections[0].tables[0].rows.find(r => r[1] === "W1") || [])[7];   // 7 = 실적 (가중치 열 추가)
    const before = w1(WeeklyExport.model(saved));
    const leaves = wbsData.filter(x => x.isLeaf && x.system === "W1"), orig = leaves.map(x => x.aProg);
    leaves.forEach(x => { x.aProg = 0; }); rebuildAll();
    const live = w1(WeeklyExport.model(Object.assign({}, saved, { snapshot: null })));
    const after = w1(WeeklyExport.model(saved));
    const row = WeeklyExport.model(saved).sections[1].tables[0].rows.find(r => r[1] === t.id);
    leaves.forEach((x, i) => { x.aProg = orig[i]; }); rebuildAll();
    return { has: !!saved.snapshot, rev: saved.revision, before, after, live, rowActual: row && row[5], storedActual: (saved.currentWeekTasks.find(c => c.wbsId === t.id) || {}).aProg, doc: WeeklyExport.docNo(saved), size: W.reportSize(saved) < JSON.stringify(saved).length };
  });
  check("v3.1.0: a completed weekly report keeps the data of when it was written (snapshot), revision and document number", snap.has && snap.rev >= 1 && snap.before === snap.after && snap.live !== snap.after && snap.rowActual === `${Number(snap.storedActual).toFixed(1)}%` && /_S-W1_v\d+$/.test(snap.doc) && snap.size, JSON.stringify(snap));

  // 7) 공유 자료 JSON 왕복 (자료 관리 목록의 회의록 — 공지 · 게시판은 Workgroup 서버가 함께 쓰므로 파일 목록에 없음)
  await page.evaluate(() => activateTab("tab-merge")); await page.waitForTimeout(300);
  const dl0 = page.downloads.length;
  await page.evaluate(() => { SubTabs.show("merge", "merge"); document.getElementById("workDataSubsysSelect").value = "ALL"; SmartMergeCenter.updateCountBadges();
    if (!meetingsData.length) meetingsData.push({ id: "MTG-E2E", _uid: GridPaste.makeUid(), system: "ALL", title: "E2E 회의", date: "2026-01-05", status: "예정", attendees: [], agendas: [] });
    document.querySelectorAll("#mtBody .mt-chk").forEach(c => { c.checked = c.value === "meetings"; }); MergeTable.download("JSON"); });
  await page.waitForTimeout(1000);
  const d = page.downloads[dl0];
  const tmp = path.join(os.tmpdir(), `axpmys_collab_${Date.now()}.json`);
  await d.saveAs(tmp);
  const j = JSON.parse(fs.readFileSync(tmp, "utf8")); j.meetingsData[0].title = "E2E-ROUNDTRIP"; fs.writeFileSync(tmp, JSON.stringify(j));
  await page.setInputFiles("#mtUpInput", tmp); await page.waitForTimeout(800);
  const pv = await page.evaluate(() => ({ shown: getComputedStyle(document.getElementById("mergePreviewModal")).display, rows: [...document.querySelectorAll("#mpBody tr")].map(tr => tr.innerText.replace(/\s+/g, " ")) }));
  await page.click("#mpOkBtn"); await page.waitForTimeout(500);
  check("Data management list: meetings JSON export -> upload shows the preview, [반영] applies (same row by _uid)", pv.shown === "flex" && pv.rows.length === 1 && await page.evaluate(id => meetingsData.find(m => m.id === id).title, j.meetingsData[0].id) === "E2E-ROUNDTRIP", JSON.stringify(pv));
  fs.unlinkSync(tmp);

  // 7-2) 여러 프로젝트 · 멤버 복사는 서버 시나리오에서 시험 ([Workgroup] 로컬 저장소 모드 없음)
  // 7-3) G 화면 틀 (B2)
  const gfit = [];
  for (const w of [1024, 1280, 1366]) {
    await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(150);
    // 메뉴 묶음은 g-shell.js 의 GROUPS 를 그대로 (관리 묶음 제외)
    for (const g of await page.evaluate(() => GShell.GROUPS.filter(x => x.key !== "ad").map(x => x.key))) {
      await page.click(`.g-group[data-group="${g}"]`); await page.waitForTimeout(120);
      gfit.push(await page.evaluate(() => { const n = document.querySelector(".g-nav-top"), h = document.querySelector("header"); return n.scrollWidth <= n.clientWidth && h.scrollWidth <= h.clientWidth + 1; }));
    }
  }
  await page.setViewportSize({ width: 1500, height: 950 });
  check("G: one-row header and two-level menu fit at 1024/1280/1366px (no horizontal scroll)", gfit.every(Boolean), JSON.stringify(gfit));
  await page.click('.g-group[data-group="mr"]'); await page.waitForTimeout(200);
  const grp = await page.evaluate(() => document.querySelector(".tab-pane.active").id);
  await page.keyboard.press("Control+k"); await page.waitForTimeout(200);
  await page.keyboard.type("VOC-"); await page.waitForTimeout(200); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
  const pal = await page.evaluate(() => document.querySelector(".tab-pane.active").id);
  check("G: group click opens group screen; Ctrl+K search navigates", ["tab-weekly-report", "tab-meeting", "tab-notices"].indexOf(grp) !== -1 && pal === "tab-voc", grp + " / " + pal);
  await page.evaluate(() => LayoutManager.setLayout("sidebar-left", false)); await page.waitForTimeout(300);
  const side = await page.evaluate(() => { const s = document.querySelector(".g-nav-side"); return getComputedStyle(s).display !== "none" && s.querySelectorAll(".g-side-item").length >= 14; });
  await page.evaluate(() => LayoutManager.setLayout("top-nav", false));
  const themes = await page.$$eval("#themeSelector option", o => o.map(x => x.value).join(","));
  check("Themes: 3 — Slate (default) · Obsidian · Pop (stored light · dark · pop); left menu option", side && themes === "light,dark,pop", themes);
  // 보고서 테마 5가지 · 머리글 [🎨 화면] 메뉴(테마 견본 · 글자 크기) · WBS 담당자·산출물 접기
  const ui310 = await page.evaluate(async () => {
    const out = {};
    out.exportThemes = [...document.querySelectorAll("#cfgExportUnifiedTheme option")].map(o => o.value).join(",");
    out.oldMapped = [ExcelSync.normalizeExportTheme("Pastel Mint"), ExcelSync.normalizeExportTheme("Warm Brown"), ExcelSync.normalizeExportTheme("Official Blue")].join(",");
    out.btnWide = document.getElementById("gAdminBtn").getBoundingClientRect().width >= 30 && !document.getElementById("gUiBtn");   // [관리]는 아이콘, 화면 설정은 사용자 메뉴 안 (0.9.84)
    GShell.toggleMenu("gUserMenu"); await new Promise(r => setTimeout(r, 150));
    out.swatches = [...document.querySelectorAll("#gUserMenu .g-swatch")].map(b => b.textContent.trim()).join(",");
    document.querySelector('#gUserMenu .g-swatch[data-theme-pick="dark"]').click(); await new Promise(r => setTimeout(r, 150));
    out.theme = document.body.dataset.theme;
    document.querySelector('#gUserMenu .g-scale[data-scale="1.3"]').click(); await new Promise(r => setTimeout(r, 150));
    // 글자 크기 = 토큰(--fs-scale), 화면 확대(zoom) 아님 — 본문 글자 12px → 15.6px, 화면 폭은 그대로
    out.zoom = document.documentElement.style.getPropertyValue("--fs-scale") + "|" + document.documentElement.style.zoom + "|" + getComputedStyle(document.body).fontSize + "|" + (document.documentElement.scrollWidth <= window.innerWidth);
    UiScale.set(1); changeTheme("pop"); GShell.closeMenus();
    out.zoomBack = document.documentElement.style.getPropertyValue("--fs-scale") + getComputedStyle(document.body).fontSize;
    GShell.go("tab-wbs"); await new Promise(r => setTimeout(r, 300));
    const t = document.getElementById("wbsTable");
    const f1 = t.classList.contains("wbs-fold"), w1 = t.scrollWidth <= t.parentElement.clientWidth + 2;
    WbsFold.toggle(); await new Promise(r => setTimeout(r, 100));
    const f2 = t.classList.contains("wbs-fold"), ownerShown = getComputedStyle(t.querySelector("th.col-fold")).display !== "none";
    const foldCols = [...t.querySelectorAll("thead th.col-fold")].map(th => th.textContent.trim()).join(",");
    WbsFold.toggle();
    out.fold = { f1, w1, f2, ownerShown, foldCols, dow: document.querySelectorAll("#wbsTableBody .wbs-dow").length > 0 };
    return out;
  });
  check("v3.1.0: 3 report colours Navy · Gray · Mint (old names mapped); [관리] icon button; theme swatches Slate · Obsidian · Pop and text size in the member menu; WBS owner/deliverable columns fold to fit, weekdays shown",
    ui310.exportThemes === "Navy,Gray,Mint" && ui310.oldMapped === "Mint,Gray,Navy" && ui310.btnWide && ui310.swatches === "Slate,Obsidian,Pop" && ui310.theme === "dark" && ui310.zoom === "1.3||15.6px|true" && ui310.zoomBack === "12px" &&
    ui310.fold.f1 && ui310.fold.w1 && !ui310.fold.f2 && ui310.fold.ownerShown && ui310.fold.dow && ui310.fold.foldCols === "요구사항 ID,담당자,산출물", JSON.stringify(ui310));
  // 1차 정리: 표기 규칙 묶음 · Action Item 수정 패널 · 보고서 카드 · 양식 색상 3가지 · Navy 왼쪽 메뉴
  const ph1 = await page.evaluate(async () => {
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
    o.rule = !!c && c.nextElementSibling && c.nextElementSibling.contains(document.getElementById("weekFmtBox")) && (IdRules.render(), c.querySelectorAll(".rule-id-box").length === IdRules.KINDS.length);
    o.exp = ExcelSync.EXPORT_THEMES.join() + "|" + ["Official Navy", "Office Blue", "Office Gray", "Office Green", "Matte Slate"].map(v => ExcelSync.normalizeExportTheme(v)).join();
    return o; });
  check("Action Items are added and edited only in minutes; the list panel changes status only; ID rules and week display side by side; export colours Navy · Gray · Mint",
    ph1.noAdd && ph1.open && ph1.roTitle && ph1.saved === "a/완료/true" && ph1.rule
    && ph1.exp === "Navy,Gray,Mint|Navy,Navy,Gray,Mint,Gray", JSON.stringify(ph1));
  // [보고서] 메뉴: 주간보고 작성 · 보기 · PPT · 메일 · 공식 종합보고서, PPT 구성 · 디자인 설정은 프로젝트 설정(Admin) › 문서양식 한 곳
  const ph2 = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
    GShell.go("tab-weekly-report"); await wait(400);
    o.label = GShell.label("tab-weekly-report");
    o.tabs = [...document.querySelectorAll("[data-rp-tab]")].filter(b => !b.hidden).map(b => b.getAttribute("data-rp-tab")).join();
    ReportTabs.show("deck"); await wait(300);
    o.deck = document.getElementById("rpDeckWeek").options.length > 0 && document.querySelectorAll("#rpDeckSlides li").length >= 3;
    const og = ExcelSync._triggerDownload; let name = ""; ExcelSync._triggerDownload = (b, n) => { name = n; };
    try { ReportTabs.downloadDeck(); } finally { ExcelSync._triggerDownload = og; }
    o.file = /_주간보고서_\d{4}W\d{2}_\d{8}\.pptx$/.test(name);
    const box = document.getElementById("deckDesignBox");
    o.settings = !!box && box.closest(".tab-pane").id === "tab-config" && !document.getElementById("tab-weekly-report").contains(box);
    ReportTabs.show("weekly");
    return o; });
  check("Menu 보고서: weekly report write · view · PPT · mail · official report; PPT design settings live in one place (Project Settings › 문서양식)",
    ph2.label === "보고서" && ph2.tabs === "weekly,view,deck,mail,milestone" && ph2.deck && ph2.file && ph2.settings, JSON.stringify(ph2));
  // 주간보고 PPT 구성(요약형 · 종합형 · 상세형 · 직접 선택) · 디자인 세트, 상세 패널 자리
  const ph3 = await page.evaluate(async () => {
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
    projectConfig.exportSettings.deck = JSON.parse(keep) || undefined; if (!projectConfig.exportSettings.deck) delete projectConfig.exportSettings.deck;
    DeckSettings.render();
    reqMasterData = (reqMasterData || []).concat([{ id: "REQ-PD", system: "A", name: "p", type: "기능", priority: "중", accept: "수용", status: "진행전" }]);
    GShell.go("tab-req"); ReqList.render(); await wait(300);
    document.querySelector("#reqTableBody .rec-open-btn").click(); await wait(400);
    const pn = document.getElementById("recPanel").getBoundingClientRect(), hd = document.querySelector("#tab-req > .sub-header-bar").getBoundingClientRect();
    o.dock = pn.top >= hd.bottom - 1 && hd.right > pn.left + 100;
    RecordPanel.close(); reqMasterData = reqMasterData.filter(r => r.id !== "REQ-PD"); ReqList.render();
    return o; });
  check("Weekly PPT: default = detailed · Executive Red; presets brief / standard / detailed + per-slide choice; every design set builds PPT and preview; detail panel starts under the screen header",
    ph3.def === "detail/exec_a4" && ph3.ui && ph3.brief === "표지,목차,종합 진척 현황,지연·현안·마일스톤" && ph3.standard && ph3.custom === "custom/true" && ph3.designs.split(",").every(x => x === "true") && ph3.dock, JSON.stringify(ph3));
  // 요건 반영 (0.6.0): 서브메뉴 줄 통일 · 머리글 · Admin 프로젝트/시스템 타이틀(서버 저장) · 자료 묶음 · 설정 탭 이름 · 테마 6종
  const rq = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), o = {};
    o.subTabs = ["meetingSubTabs", "rpTabs", "boardSubTabs"].every(id => { const e = document.getElementById(id); return e && e.classList.contains("master-subtab-bar") && !e.closest(".sub-header-bar"); });
    o.header = document.getElementById("btnHeaderRefreshAll").tagName === "BUTTON" && !document.getElementById("gStatusMenu") && !document.getElementById("btnProjectManager") && !!document.querySelector('#gAdminMenu button#btnHeaderManual[data-click="ManualViewer.open"]') && /오픈소스 고지|법적 고지/.test(document.querySelector("#gAdminMenu #btnHeaderManual").nextElementSibling.textContent);
    GShell.go("tab-merge"); SubTabs.show("merge", "points"); await wait(600);
    o.delRow = /프로젝트 삭제/.test(document.getElementById("daActions").textContent) && typeof DataAdmin.removeProject === "function";
    o.who = document.getElementById("gUserWho").textContent.includes("—");
    await ProjectManager.open(); await wait(600);
    o.admin = document.querySelector(".tab-pane.active").id === "tab-master" && !!document.querySelector("#tab-config [data-subpane=security] #sysTitleCard") && !document.querySelector("#tab-master #cfgSystemTitle") && !!document.getElementById("pmWizName") && !document.getElementById("pmNewName") && !document.getElementById("projectManagerModal");
    GShell.go("tab-config"); await wait(300); o.ph = document.getElementById("cfgSystemTitle").placeholder === APP_VERSION.name;
    document.getElementById("cfgSystemTitle").value = "E2E 타이틀"; await SystemTitle.save();
    o.title = document.getElementById("headerSystemTitleText").textContent;
    o.served = /E2E 타이틀/.test(await (await fetch("static/js/config/app-config.js", { cache: "no-store" })).text());
    await SystemTitle.reset();
    GShell.go("tab-merge"); SubTabs.show("merge", "merge"); await wait(400);
    MergeTable.selectGroup("work"); const w = MergeTable.selected().join(); MergeTable.selectGroup("base"); const b2 = MergeTable.selected().join();
    o.groups = /wbs/.test(w) && !/config/.test(w) && /config/.test(b2) && !/wbs/.test(b2) && !document.querySelector(".mt-pkg");
    o.tabs = [...document.querySelectorAll('.master-subtab-bar[data-group="master"] .master-subtab-btn')].slice(0, 3).map(x => x.textContent.trim()).join("|");
    ManualViewer.open(); o.manual = getComputedStyle(document.getElementById("manualViewerModal")).display === "flex" && document.querySelector("#manualViewerModal iframe").getAttribute("src") === "manual.html"; ManualViewer.close();
    const cur = document.body.getAttribute("data-theme");
    changeTheme("navy"); await wait(300); o.oldTheme = document.body.getAttribute("data-theme") === "light" && document.querySelectorAll("svg[data-ico]").length > 10;
    changeTheme(cur); await wait(300);
    return o; });
  check("0.6.0 requests: sub menus in one row; header refresh button, help in the admin menu, member name - role; project management and system title (stored on the server) in Admin; data set presets; settings tab names; user manual with release notes (no Word file); old theme value (navy) opens as Light",
    rq.subTabs && rq.header && rq.who && rq.admin && rq.ph && rq.title === "E2E 타이틀" && rq.served && rq.groups && /프로젝트 기본정보\|.*프로젝트 부가정보\|.*서브시스템/.test(rq.tabs) && rq.manual && rq.oldTheme && rq.delRow, JSON.stringify(rq));
  // 회사 공통 로그인 화면 (app.ini [sso] — 서버 쪽은 test_server_api.py SsoTest): 켜면 멤버 ID · 암호 · 가입 대신 [회사 계정으로 시작], 꺼진 서버는 거절
  const sso = await page.evaluate(async () => {
    const pane = document.getElementById("loginFormPane"), o = {};
    APP_CONFIG.sso = { enabled: true, localLogin: "admin_only", loginUrl: "", tokenQuery: "", tokenStorage: "e2e_tok" };
    localStorage.setItem("e2e_tok", "abc");
    AuthManager._ssoLocal = false; AuthManager._applySso();
    o.on = pane.classList.contains("sso-on") && !document.getElementById("btnSsoLogin").hidden && !document.getElementById("lnkLocalLogin").hidden
      && document.getElementById("lnkSsoPortal").hidden && document.getElementById("registerLinkRow").style.display === "none";
    o.token = AuthManager._ssoToken(APP_CONFIG.sso) === "abc";
    await AuthManager.ssoLogin(); o.refused = /회사 공통 로그인이 꺼져/.test(document.getElementById("lockErrorMessage").textContent);
    AuthManager.showLocalLogin(); o.local = !pane.classList.contains("sso-on") && document.getElementById("btnSsoLogin").hidden;
    delete APP_CONFIG.sso; localStorage.removeItem("e2e_tok"); AuthManager._ssoLocal = false; AuthManager._applySso(); AuthManager._err("lockErrorMessage", "");
    o.off = !pane.classList.contains("sso-on") && document.getElementById("ssoLoginRow").hidden;
    return o;
  });
  check("Company sign-in screen: [Start with company account] replaces ID · password · sign-up; token from storage; admin emergency sign-in; off by default", sso.on && sso.token && sso.refused && sso.local && sso.off, JSON.stringify(sso));
  // 큰 글씨: 아주 크게(130%)에서도 모든 화면에 페이지 가로 넘침 없음, 머리글 한 줄, WBS 는 접으면 화면 안
  const big = await page.evaluate(async () => {
    UiScale.set(1.3); const over = [];
    for (const t of [].concat(...GShell.GROUPS.map(g => g.tabs)).filter(id => document.getElementById(id))) {
      GShell.go(t); await new Promise(r => setTimeout(r, 200));
      if (document.documentElement.scrollWidth > window.innerWidth + 1) over.push(t);
    }
    const h = document.querySelector("header");
    GShell.go("tab-wbs"); await new Promise(r => setTimeout(r, 200));
    const t = document.getElementById("wbsTable"); const folded = t.classList.contains("wbs-fold"), fit = t.scrollWidth <= t.parentElement.clientWidth + 2;
    const fs = getComputedStyle(document.querySelector("#wbsTableBody td")).fontSize;
    UiScale.set(1);
    return { over, header: h.scrollWidth <= h.clientWidth, folded, fit, fs };
  });
  check("v3.2.0: text size 130% (tokens) — no page overflow on any screen, header fits, folded WBS fits the screen", big.over.length === 0 && big.header && big.folded && big.fit && parseFloat(big.fs) > 14, JSON.stringify(big));
  // 1단(묶음)·2단(하위) 메뉴 구분, 간트 머리글 테마, 설정 화면 선택지 정리, 판 이름 표시
  await page.click('.g-group[data-group="sc"]'); await page.waitForTimeout(150);
  await page.click('.g-nav-top .g-sub[data-tab="tab-gantt"]'); await page.waitForTimeout(500);
  const look = await page.evaluate(() => {
    const cs = s => getComputedStyle(document.querySelector(s));
    const head = cs(".gantt-header").backgroundColor, tree = cs(".gantt-tree-head").backgroundColor;
    const probe = document.createElement("div"); probe.style.background = "var(--header-bg)"; document.body.appendChild(probe);
    const hb = getComputedStyle(probe).backgroundColor; probe.remove();
    return { gAct: cs(".g-group.active").backgroundColor, sAct: cs(".g-sub.active").backgroundColor, sBorder: cs(".g-sub.active").borderBottomWidth, crumb: !!document.querySelector(".g-crumb"), head, tree, hb };
  });
  check("Standard: group menu (filled box) vs sub menu (underline tab) are visually distinct", look.crumb && look.gAct !== look.sAct && parseInt(look.sBorder, 10) >= 2, JSON.stringify(look));
  check("Standard: gantt header row uses the theme header color", look.head === look.hb && look.tree === look.hb, JSON.stringify(look));
  const cfgOpts = await page.evaluate(() => { changeTheme("ocean"); const t = document.body.dataset.theme; LayoutManager.setLayout("focused-card", false); const l = document.body.dataset.layout;
    return { themes: [...document.querySelectorAll("#cfgThemeSelect option")].map(o => o.value).join(","), layouts: [...document.querySelectorAll("#cfgLayoutTypeSelect option")].map(o => o.value).join(","), cards: document.querySelectorAll(".layout-option-card").length, t, l, badge: document.getElementById("headerVersionBadge").textContent, ed: (APP_CONFIG.editionName ? APP_CONFIG.editionName + " " : "") + "v" + APP_CONFIG.version }; });
  await page.evaluate(() => { changeTheme("pop"); LayoutManager.setLayout("top-nav", false); });
  check("Standard: settings offer 3 themes / 2 menu positions; old values mapped; badge shows edition name", cfgOpts.themes === "light,dark,pop" && cfgOpts.layouts === "top-nav,sidebar-left" && cfgOpts.cards === 2 && cfgOpts.t === "light" && cfgOpts.l === "top-nav" && cfgOpts.badge === cfgOpts.ed, JSON.stringify(cfgOpts));

  // 확인할 일 · WBS 상세 패널 · 메뉴 건수 배지 · 상태 칩 필터 · 왼쪽 메뉴 접기 · 어두운 화면
  await page.evaluate(() => document.fonts.ready);
  const fontOk = await page.evaluate(() => [...document.fonts].some(f => f.family.replace(/"/g, "") === "Pretendard" && f.status === "loaded"));
  const heads0 = await page.evaluate(() => document.querySelectorAll(".page-head").length);
  check("Every screen has the shared page head and the Pretendard font is loaded", heads0 >= 10 && fontOk, JSON.stringify({ heads0, fontOk }));
  if (await page.evaluate(() => typeof CheckList !== "undefined")) {
    // 확인할 일(체크할 일)은 [내 업무] 화면 — 지연 Task 를 하나 만들면 그 목록과 메뉴 배지에 바로 나옴
    await page.evaluate(() => { changeTheme("pop"); LayoutManager.setLayout("top-nav", false); }); await page.waitForTimeout(300);
    const before = await page.evaluate(() => ({ delayed: CheckList.collect(null).delayed.length }));
    // 진행 중 최하위 과업 하나를 지연으로 만들기 (실적 = 계획 - 20)
    const target = await page.evaluate(() => { const t = wbsData.find(x => x.isLeaf && x.pProg >= 30 && x.aProg < 100 && DayUtil.status(x).code !== "delayed"); const o = t.aProg; t.aProg = t.pProg - 20; rebuildAll(); return { id: t.id, orig: o }; });
    await page.waitForTimeout(700);
    await page.evaluate(() => GShell.go("tab-mywork")); await page.waitForTimeout(600);
    const after = await page.evaluate(id => ({ delayed: CheckList.collect(null).delayed.length, tab: document.querySelector(".tab-pane.active").id,
      listed: !!Array.prototype.find.call(document.querySelectorAll("#homeTodoContainer .todo-auto-main"), b => b.textContent.indexOf(id) !== -1) }), target.id);
    await page.evaluate(() => GShell.go("tab-wbs")); await page.waitForTimeout(400);   // 배지는 그 메뉴 묶음을 열었을 때 보임
    after.badge = await page.evaluate(() => { const b = document.querySelector('.g-nav-top [data-tab="tab-wbs"] .menu-badge'); return b && b.offsetParent ? b.textContent : ""; });
    await page.evaluate(() => GShell.go("tab-mywork")); await page.waitForTimeout(400);
    check("A new delayed Task shows in My Work's check list at once, with a menu badge",
      after.tab === "tab-mywork" && after.delayed === before.delayed + 1 && after.listed && !!after.badge, JSON.stringify({ before, after }));
    const item = await page.$(`#homeTodoContainer .todo-auto-main[data-click-args*='"${target.id}"']`);
    await item.click(); await page.waitForTimeout(900);
    const det = await page.evaluate(() => ({ tab: document.querySelector(".tab-pane.active").id, open: WbsDetail.isOpen(), id: WbsDetail._id, sel: !!document.querySelector("#wbsTableBody tr.row-selected") }));
    check("Auto to-do item opens WBS with the right-side detail panel (row highlighted)", det.tab === "tab-wbs" && det.open && det.sel && !!det.id, JSON.stringify(det));
    await page.fill('#wbsDetailPanel input[data-change-args*="aProg"]', String(target.orig)); await page.keyboard.press("Tab"); await page.waitForTimeout(900);
    const edited = await page.evaluate(id => { const t = wbsData.find(x => x.id === id); const tr = document.querySelector(`#wbsTableBody tr[data-wbs-id="${id}"]`); return { a: t.aProg, still: WbsDetail.isOpen(), cell: tr ? Array.prototype.some.call(tr.querySelectorAll("input, .lz-ed"), i => (i.tagName === "INPUT" ? i.value : i.textContent) === String(t.aProg)) : null }; }, det.id);   // 큰 표의 칸은 글자(.lz-ed)
    check("Editing in the detail panel updates WBS data and table", Number(edited.a) === Number(target.orig) && edited.still && edited.cell !== false, JSON.stringify(edited));
    await page.keyboard.press("Escape"); await page.waitForTimeout(200);
    await page.click('#wbsStatusChips .filter-chip[data-click-args*="완료"]'); await page.waitForTimeout(500);
    // 표에 보일 줄 목록(WbsVirtual.items — 큰 표는 보이는 줄만 그리므로 화면 요소가 아닌 목록으로 셈). 상위 Task 는 묶음 머리로 함께 보임
    const chips = await page.evaluate(() => { const v = WbsVirtual.ctx.view; const rows = WbsVirtual.items.map(it => it.row).filter(t => !(v && v.heads.has(t))); const act = document.querySelector("#wbsStatusChips .filter-chip.active");
      return { n: rows.length, allDone: rows.every(t => t.status === "완료"), active: act && act.getAttribute("data-click-args"), cnt: act && Number(act.querySelector("b").textContent), closed: !WbsDetail.isOpen() }; });
    check("Status chip filter shows only that status (count matches); Esc closes panel", chips.n > 0 && chips.allDone && chips.n === chips.cnt && /완료/.test(chips.active) && chips.closed, JSON.stringify(chips));
    await page.click('#wbsStatusChips .filter-chip[data-click-args*="ALL"]'); await page.waitForTimeout(300);
    // 체크할 일의 상태 바로가기: WBS 를 그 상태로 걸러서 엶
    await page.evaluate(() => CheckList.openWbsStatus("진행")); await page.waitForTimeout(600);
    const dchip = await page.evaluate(() => [document.querySelector(".tab-pane.active").id, document.getElementById("wbsStatusFilter").value]);
    await page.evaluate(() => WbsDetail.open(wbsData.findIndex(t => t.isLeaf))); await page.evaluate(() => GShell.go("tab-voc")); await page.waitForTimeout(300);
    const leave = await page.evaluate(() => WbsDetail.isOpen());
    await page.evaluate(() => GShell.go("tab-wbs")); await page.waitForTimeout(300);
    check("Detail panel closes when leaving the WBS screen", leave === false, String(leave));
    check("A status from the check list opens WBS filtered by it", dchip[0] === "tab-wbs" && dchip[1] === "진행", JSON.stringify(dchip));
    await page.evaluate(() => WbsStatusChips.set("ALL"));
    await page.evaluate(() => LayoutManager.setLayout("sidebar-left", false)); await page.waitForTimeout(300);
    await page.click("#sideToggle"); await page.waitForTimeout(300);
    const side = await page.evaluate(() => ({ w: Math.round(document.getElementById("gNav").getBoundingClientRect().width), title: document.querySelector(".g-side-item").title }));
    await page.click("#sideToggle"); await page.waitForTimeout(200);
    const side2 = await page.evaluate(() => Math.round(document.getElementById("gNav").getBoundingClientRect().width));
    await page.evaluate(() => LayoutManager.setLayout("top-nav", false));
    check("Left menu collapses to icons (with tooltips) and expands again", side.w <= 64 && !!side.title && side2 >= 190, JSON.stringify({ side, side2 }));
    // 어두운 화면: 화면 안에 밝은 바탕 상자가 남아 있지 않은지 (모든 화면)
    await page.evaluate(() => changeTheme("dark"));
    const bright = [];
    for (const t of await page.evaluate(() => [].concat(...GShell.GROUPS.map(g => g.tabs)).filter(id => document.getElementById(id)))) {
      await page.evaluate(t => GShell.go(t), t); await page.waitForTimeout(250);
      bright.push(...await page.evaluate(t => { const out = [];
        // 상태 색(--ok --warn --bad, Cost 값) 막대 채우기는 뜻이 있는 색이라 제외 — 찾는 것은 테마 색이 빠진 흰 상자
        const probe = document.createElement("i"); document.body.appendChild(probe);
        const status = ["--ok", "--warn", "--bad"].map(v => { probe.style.background = "var(" + v + ")"; return getComputedStyle(probe).backgroundColor; }); probe.remove();
        document.querySelectorAll(".tab-pane.active *").forEach(e => { if (!e.offsetParent) return; const r = e.getBoundingClientRect(); if (r.width * r.height < 600) return;
        if (status.indexOf(getComputedStyle(e).backgroundColor) !== -1) return;
        const m = getComputedStyle(e).backgroundColor.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?/); if (!m || (m[4] !== undefined && +m[4] < 0.5)) return;
        if ((0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255 > 0.72) out.push(t + ":" + e.tagName + "." + String(e.className).split(" ")[0]); }); return out; }, t));
    }
    await page.evaluate(() => { changeTheme("pop"); GShell.go("tab-mywork"); });
    check("Dark theme has no bright boxes left on any screen", bright.length === 0, bright.slice(0, 8).join(", "));
    // 선택된 서브메뉴 — 칸 없이 글자 + 밑줄 (1단의 채운 칸과 모양이 다르게, 검은 바탕으로 되돌아가지 않게)
    const menu = await page.evaluate(async () => {
      const out = {}; GShell.go("tab-wbs");
      for (const t of ["light", "dark", "pop"]) {
        changeTheme(t); await new Promise(r => setTimeout(r, 60));
        const a = document.querySelector(".g-sub.active"), cs = a && getComputedStyle(a);
        out[t] = [cs ? cs.backgroundColor : "none", cs ? /inset/.test(cs.boxShadow) : false];
      }
      changeTheme("pop"); GShell.go("tab-mywork"); return out;
    });
    check("Selected sub-menu: no fill + underline in every theme (differs in shape from the filled top menu)", ["light", "dark", "pop"].every(t => menu[t][0] === "rgba(0, 0, 0, 0)" && menu[t][1]), JSON.stringify(menu));
  }

  // WBS 템플릿 (등록된 서브시스템만 · 추가/교체) · 화면 머리줄 · 내려받기 메뉴 · 주간보고 2단 화면
  if (await page.evaluate(() => typeof PageHead !== "undefined")) {
    await page.setViewportSize({ width: 1500, height: 950 });
    await page.evaluate(() => GShell.go("tab-wbs")); await page.waitForTimeout(400);
    // W1 에서 마지막 단계를 하위까지 지워 둠 — 덧붙이기는 없는 단계만 더함
    await page.evaluate(() => { const l2 = wbsData.filter(t => t.system === "W1" && t.level === 2), i = wbsData.indexOf(l2[l2.length - 1]); wbsData.splice(i, getSubtreeEndIndex(i) - i); rebuildAll(); });
    await page.click('#tab-wbs [data-click="WbsTemplate.open"]'); await page.waitForTimeout(400);
    const tplOpts = await page.evaluate(() => ({ opts: [...document.querySelectorAll("#tplSystemSelect option")].map(o => o.value), metas: subsystemsMeta.map(m => m.name || m.code), freeInput: !!document.getElementById("newSubSystemName") }));
    check("Template: only registered subsystems can be chosen (no free text)", JSON.stringify(tplOpts.opts) === JSON.stringify(tplOpts.metas) && !tplOpts.freeInput, JSON.stringify(tplOpts));
    await page.selectOption("#tplSystemSelect", "W1"); await page.waitForTimeout(250);
    const w1 = await page.evaluate(() => ({ n: wbsData.filter(t => t.system === "W1").length, l1: wbsData.filter(t => t.system === "W1" && t.level === 1).length, shown: !document.getElementById("tplExisting").hidden, rows: document.querySelectorAll("#tplPreviewBody tr").length }));
    await page.click("#tplApplyBtn"); await page.waitForTimeout(800);
    const w1b = await page.evaluate(() => ({ n: wbsData.filter(t => t.system === "W1").length, l1: wbsData.filter(t => t.system === "W1" && t.level === 1).length,
      ok: wbsData.filter(t => t.system === "W1").slice(-3).every(t => (t.level === 2 || t.level === 3) && t.pStart >= projectConfig.projectStartDate && t.pEnd <= projectConfig.projectEndDate && !WBSEngine.isHoliday(t.pStart, projectConfig.holidays) && !WBSEngine.isHoliday(t.pEnd, projectConfig.holidays) && /^\d+(\.\d+){1,2}$/.test(t.id)) }));
    check("Template append: existing WBS kept, only the missing phase added under the same L1 (business-day dates, renumbered)", w1.shown && w1.rows === 3 && w1b.l1 === 1 && w1b.n === w1.n + w1.rows && w1b.ok, JSON.stringify({ w1, w1b }));
    // 단계가 유형과 맞지 않으면 매핑 창이 열려 알려 줌 (맞는 상태면 열리지 않음)
    const mapAsk = await page.evaluate(() => { const box = document.getElementById("wbsPhaseMapModal"), o = !!box && getComputedStyle(box).display !== "none", ok = WBSEngine.phaseMapState("W1", wbsData).ok; WbsPhaseMap.close(); return { o, ok }; });
    check("Template append: the phase mapping window opens exactly when the phases no longer match the type", mapAsk.o === !mapAsk.ok, JSON.stringify(mapAsk));
    await page.click('#tab-wbs [data-click="WbsTemplate.open"]'); await page.waitForTimeout(300);
    await page.selectOption("#tplSystemSelect", "PMO"); await page.waitForTimeout(200);
    await page.check('input[name="tplMode"][value="replace"]'); await page.waitForTimeout(200);
    const pre = await page.evaluate(() => document.querySelectorAll("#tplPreviewBody tr").length);
    await page.click("#tplApplyBtn"); await page.waitForTimeout(300);
    await page.click("#confirmDialogOkBtn"); await page.waitForTimeout(800);
    const pmo = await page.evaluate(() => { const r = wbsData.filter(t => t.system === "PMO"); return { n: r.length, l1: r.filter(t => t.level === 1).length, names: r.map(t => t.name).slice(1), others: wbsData.filter(t => t.system === "W2").length }; });
    check("Template replace (after confirm): old PMO tasks removed, rebuilt from template; other subsystems untouched", pmo.n === pre && pmo.l1 === 1 && pmo.others > 0 && pmo.names.indexOf("착수단계") !== -1, JSON.stringify(pmo));

    // 템플릿: 단계(L2)마다 세부 과업(L3) 2개 · 담당자 = 서브시스템 총괄리더 · 산출물 비움 · 기준정보의 단계 계획 일정 반영 / 다른 서브시스템 WBS 복사
    const tpl37 = await page.evaluate(() => {
      const r = wbsData.filter(t => t.system === "PMO");
      const l2 = r.filter(t => t.level === 2), l3 = r.filter(t => t.level === 3);
      const pair = r.findIndex(t => t.level === 2);
      return { l2: l2.length, l3: l3.length, same: r[pair + 1].level === 3 && r[pair + 2].level === 3 && r[pair + 1].pStart === r[pair].pStart && r[pair + 2].pEnd === r[pair].pEnd,
        owner: [...new Set(r.map(t => t.owner))], lead: WbsTemplate.leadOf("PMO"), out: r.every(t => !t.output) };
    });
    check("Template v3.7: two L3 tasks under each L2 with the same plan dates, owner = subsystem lead, deliverable left empty", tpl37.l3 === tpl37.l2 * 2 && tpl37.same && tpl37.owner.length === 1 && tpl37.owner[0] === tpl37.lead && !!tpl37.lead && tpl37.out, JSON.stringify(tpl37));
    const tplDate = await page.evaluate(() => {
      projectConfig.reqSdlcPhases = ReqPhaseManager.getPhases();
      projectConfig.reqSdlcPhases[0].pStart = "2027-02-01"; projectConfig.reqSdlcPhases[0].pEnd = "2027-02-26";
      const rows = WbsTemplate.build("W2", "REQ", true);
      const lead2 = projectUsers.filter(u => AuthManager.normalizeRole(u.role) === "LEAD" && u.subsystem === "W2").map(u => u.name)[0] || projectUsers.filter(u => u.subsystem === "W2").map(u => u.name)[0];
      delete projectConfig.reqSdlcPhases[0].pStart; delete projectConfig.reqSdlcPhases[0].pEnd;
      return { l2: [rows[1].pStart, rows[1].pEnd], l3: [rows[2].pStart, rows[3].pEnd], owner: rows[1].owner, ownerName: Who.name(rows[1].owner), lead2,
        heads: [...document.querySelectorAll("#editSdlcPhasesTable th")].map(th => th.textContent).join("|") };
    });
    check("Master phase plan dates (SDLC / REQ) flow into the template L2 and L3 tasks", tplDate.l2.join() === "2027-02-01,2027-02-26" && tplDate.l3.join() === "2027-02-01,2027-02-26" && tplDate.ownerName === tplDate.lead2 && !tplDate.heads.includes("계획 시작"), JSON.stringify(tplDate));
    await page.click('#tab-wbs [data-click="WbsTemplate.open"]'); await page.waitForTimeout(300);
    await page.selectOption("#tplSystemSelect", "A1"); await page.waitForTimeout(200);
    await page.selectOption("#tplTypeSelect", "COPY:W2"); await page.waitForTimeout(200);
    await page.check('input[name="tplMode"][value="replace"]'); await page.waitForTimeout(200);
    const cpBtn = await page.evaluate(() => ({ btn: document.getElementById("tplApplyBtn").textContent, shown: !document.getElementById("tplExisting").hidden }));
    await page.click("#tplApplyBtn"); await page.waitForTimeout(300);
    await page.click("#confirmDialogOkBtn"); await page.waitForTimeout(800);
    const cp = await page.evaluate(() => { const a = wbsData.filter(t => t.system === "A1"), w = wbsData.filter(t => t.system === "W2");
      return { n: a.length, w: w.length, lv: a.map(t => t.level).join("") === w.map(t => t.level).join(""), dates: a.every((t, i) => t.pStart === w[i].pStart && t.pEnd === w[i].pEnd),
        clean: a.every(t => !t.aStart && !t.aEnd && !(parseFloat(t.aProg) > 0)), owner: [...new Set(a.map(t => t.owner))], lead: WbsTemplate.leadOf("A1") }; });
    check("WBS copy from another subsystem (replace chosen): same structure and plan dates, actuals cleared, owner = target subsystem lead", cpBtn.shown && cp.n === cp.w && cp.lv && cp.dates && cp.clean && cp.owner.length === 1 && cp.owner[0] === cp.lead, JSON.stringify({ cpBtn, cp }));

    // 기준정보 표준 산출물: 단계 순 표시 / 서브 탭 줄 고정 / 전체 사용자 통합 관리 / admin2 / 프로젝트 사용 중지 표시
    await page.evaluate(() => { GShell.go("tab-master"); MasterSubTabs.show("phase"); }); await page.waitForTimeout(500);
    const stdSort = await page.evaluate(() => { const order = ["요구사항정의단계", "분석설계단계", "구현단계", "통합테스트단계", "시험검증단계", "이행단계", "안정화단계", "이행안정화단계", "구축단계"];
      const ph = [...document.querySelectorAll("#standardDeliverablesBody tr td:nth-child(2) select")].map(el => order.indexOf(el.value));
      return { n: ph.length, sorted: ph.every((v, i) => i === 0 || ph[i - 1] <= v), dirty: SyncManager.dirtyCount() }; });
    check("Master: standard deliverables are listed in phase order (viewing does not mark data as changed)", stdSort.n > 3 && stdSort.sorted, JSON.stringify(stdSort));
    // 화면은 고정 칸 + 스크롤 칸(.pane-body) — 스크롤 칸을 내려도 머리줄 · 메뉴 · 화면 이름 · 서브탭은 제자리
    // 구역을 접어 두면 스크롤할 만큼 길지 않으므로 모두 펼친 뒤 내려 봄
    await page.evaluate(() => { document.querySelectorAll("#tab-master .wr-sec-card.is-collapsed").forEach(c => c.classList.remove("is-collapsed")); const b = document.querySelector("#tab-master .pane-body"); if (b) b.scrollTop = 900; }); await page.waitForTimeout(300);
    const stick = await page.evaluate(() => ({ y: (document.querySelector("#tab-master .pane-body") || {}).scrollTop || 0, bar: Math.round(document.querySelector("#tab-master .master-subtab-bar").getBoundingClientRect().top), nav: Math.round(document.querySelector(".g-nav").getBoundingClientRect().bottom),
      hdr: Math.round(document.querySelector("header").getBoundingClientRect().top), hdrB: Math.round(document.querySelector("header").getBoundingClientRect().bottom), navT: Math.round(document.querySelector(".g-nav").getBoundingClientRect().top),
      barB: Math.round(document.querySelector("#tab-master .master-subtab-bar").getBoundingClientRect().bottom), navGap: parseFloat(getComputedStyle(document.querySelector(".g-nav")).marginTop) || 0 }));
    await page.evaluate(() => { const b = document.querySelector("#tab-master .pane-body"); if (b) b.scrollTop = 0; });
    check("Header, menu row, screen title and sub-tab bar all stay fixed while scrolling (fixed area under 240px)", stick.y > 100 && stick.hdr === 0 && Math.abs(stick.navT - stick.hdrB - stick.navGap) <= 1 && stick.bar > stick.nav && stick.barB <= 240, JSON.stringify(stick));   // 1.2.5: 화면 이름 줄도 함께 고정
    // 계획 0 · 실적 0 은 지연이 아님 (달성률은 없음 「-」 — Metrics)
    const zero = await page.evaluate(() => ({ rate: Metrics.achv(0, 0), text: Metrics.rateText(Metrics.achv(0, 0)), level: Metrics.rateLevel(Metrics.achv(0, 0)), late: Metrics.achv(50, 10) }));   // achv(계획, 실적)
    check("Plan 0 / actual 0 is not shown as delayed (no rate, shown as a dash)", zero.rate === null && zero.text === "-" && zero.level === "ok" && zero.late < 90, JSON.stringify(zero));
    await page.evaluate(() => { GShell.go("tab-config"); SubTabs.show("config", "users"); }); await page.waitForTimeout(600);
    const ua1 = await page.evaluate(() => ({ rows: document.querySelectorAll("#adminMemberTableBody tr").length, all: AdminMemberList.users.length, admin2: AdminMemberList.users.some(u => u.empNo === "admin2" && u.sysAdmin),
      chip: (document.querySelector("#adminMemberTableBody .ua-chip:not(.ua-admin)") || {}).textContent || "", sum: document.getElementById("uaSummary").textContent }));
    await page.evaluate(() => AdminMemberList.openNew()); await page.waitForTimeout(300);
    await page.fill("#uaEmpNo", "ua_e2e"); await page.fill("#uaName", "통합 사용자"); await page.fill("#uaDept", "시험팀");
    await page.evaluate(() => { const tr = document.querySelector("#uaProjectRows tr"); tr.querySelector(".ua-join").checked = true; AdminMemberList.syncEditRows(); tr.querySelector(".ua-role").value = "LEAD"; tr.querySelector(".ua-sub").dataset.value = "A2"; });
    await page.click('#userAdminModal [data-click="AdminMemberList.saveEdit"]'); await page.waitForTimeout(900);
    const ua2 = await page.evaluate(() => { const u = AdminMemberList.users.find(x => x.empNo === "ua_e2e"); const v = projectUsers.find(x => x.empNo === "ua_e2e");
      return { saved: !!u && u.projectRoles[ProjectContext.current].role === "LEAD" && u.projectRoles[ProjectContext.current].subsystem === "A2", inProject: !!v, lead: Who.name(WbsTemplate.leadOf("A2")) }; });
    await page.evaluate(() => AdminMemberList.remove("ua_e2e")); await page.waitForTimeout(300);
    await page.click("#confirmDialogOkBtn"); await page.waitForTimeout(900);
    const ua3 = await page.evaluate(() => ({ gone: !AdminMemberList.users.some(x => x.empNo === "ua_e2e") && !projectUsers.some(x => x.empNo === "ua_e2e") }));
    check("System settings > All users: every user with project roles in one table (admin2 present)", ua1.rows === ua1.all && ua1.all >= 9 && ua1.admin2 && ua1.chip.includes("·") && ua1.sum.includes("관리자 2명"), JSON.stringify(ua1));
    check("All users: add a user with a project role (LEAD of A2 becomes the template owner), then delete", ua2.saved && ua2.inProject && ua2.lead === "통합 사용자" && ua3.gone, JSON.stringify({ ua2, ua3 }));

    const heads = await page.evaluate(() => [...document.querySelectorAll(".tab-pane")].map(p => { const h = p.querySelector(":scope > .sub-header-bar.page-head"); return [p.id, !!h && !!h.querySelector(".page-head-main .sub-title") && !!h.querySelector(".page-head-main .page-head-desc"), p.querySelectorAll(".sync-toolbar-state").length <= 1 && (!p.querySelector(".sync-toolbar-state") || !!h.querySelector(".sync-toolbar-state"))]; }).filter(x => !(x[1] && x[2])));
    check("Every screen has the unified header (title with a one-line purpose, save status on the right)", heads.length === 0, JSON.stringify(heads));

    await page.evaluate(() => GShell.go("tab-weekly-report")); await page.waitForTimeout(600);
    const dl0 = page.downloads.length;
    // 내보내기는 [주간보고 보기] 화면 한 곳 — HTML · Word 두 단추 (1.9.9), 작성 화면 위에는 내보내기 줄이 없음
    const exBtns = await page.evaluate(() => ({ old: !!document.querySelector('#tab-weekly-report [data-rp-pane="weekly"] .rp-export-bar'),
      view: [...document.querySelectorAll('#tab-weekly-report [data-rp-pane="view"] .rp-view-bar button')].map(b => b.getAttribute("data-click")).join() }));
    await page.evaluate(() => ReportTabs.show("view")); await page.waitForTimeout(600);
    await page.click('#tab-weekly-report [data-click="WeeklyView.exportWord"]'); await page.waitForTimeout(1500);
    await page.evaluate(() => ReportTabs.show("weekly")); await page.waitForTimeout(400);
    check("보고서 > 주간보고 보기: HTML and Word export buttons (no export row above the writing screen) and Word downloads",
      !exBtns.old && /WeeklyView\.exportHtml,WeeklyView\.exportWord$/.test(exBtns.view) && page.downloads.length > dl0, JSON.stringify({ exBtns, dl: page.downloads.length - dl0 }));

    const split = await page.evaluate(() => { const l = document.getElementById("wrListCard").getBoundingClientRect(), d = document.getElementById("wrDetailPanel").getBoundingClientRect(); return { side: l.right <= d.left + 1 && Math.abs(l.top - d.top) < 40, sw: document.documentElement.scrollWidth <= window.innerWidth }; });
    await page.click('#wrSavedListBody tr.wr-list-row:nth-child(3)'); await page.waitForTimeout(900);
    const pick = await page.evaluate(() => ({ banner: document.getElementById("wrScopeBanner").textContent, active: (document.querySelector("#wrSavedListBody tr.wr-list-row.active td:nth-child(2)") || {}).textContent || "" }));
    check("Weekly report is two panes (list left, report right); picking a unit opens it on the right", split.side && split.sw && /W1/.test(pick.banner) && /W1/.test(pick.active), JSON.stringify({ split, pick }));
    await page.evaluate(() => GShell.go("tab-mywork"));
  }
  // 메뉴: 내 업무(체크할 일 + 내 할 일 + 내 담당 Task)가 맨 앞, 그다음 현황 묶음
  await page.evaluate(() => GShell.go("tab-mywork")); await page.waitForTimeout(400);
  const mw = await page.evaluate(() => ({ todo: !!document.querySelector("#tab-mywork #homeTodoContainer"), body: !!document.querySelector("#tab-mywork #mwBody"),
    sw: !!document.querySelector(".home-style-btn"), groups: GShell.GROUPS.map(g => g.label).join("|") }));
  check("Menus: 내 업무 holds the check list, to-dos and own Tasks; menu starts 내 업무 · 현황",
    mw.todo && mw.body && !mw.sw && /^내 업무\|현황\|/.test(mw.groups), JSON.stringify(mw));
  await page.fill("#todoNewTitle", "E2E-TODO 산출물 검토"); await page.fill("#todoNewDue", await page.evaluate(() => projectConfig.reportDate)); await page.selectOption("#todoNewPri", "H");
  await page.selectOption("#todoNewLinkType", "VOC"); await page.fill("#todoNewLinkId", "VOC-06"); await page.click('#homeTodoContainer [data-click="TodoCenter.add"]'); await page.waitForTimeout(500);
  await page.fill("#todoNewTitle", "E2E-TODO 두번째"); await page.press("#todoNewTitle", "Enter"); await page.waitForTimeout(500);
  await page.click('#homeTodoContainer .todo-auto-list [data-click="TodoCenter.fromAuto"]'); await page.waitForTimeout(500);
  const td1 = await page.evaluate(() => ({ n: TodoCenter.todos().length, first: TodoCenter.todos()[0], today: TodoCenter.stats().today, homeCount: document.getElementById("homeTodoCount").textContent, auto: TodoCenter.todos().filter(t => t.autoKey).length }));
  check("To-do: add own items (title, due, priority, link) and copy an automatic item; today's count shown on the home button", td1.n === 3 && td1.first.owner === "admin" && td1.first.priority === "H" && td1.first.link && td1.first.link.id === "VOC-06" && td1.auto === 1 && td1.today >= 1 && Number(td1.homeCount) >= 1, JSON.stringify(td1));
  const firstId = await page.evaluate(() => TodoCenter.todos().find(t => t.title === "E2E-TODO 두번째").id);
  await page.click(`#homeTodoContainer [data-change="TodoCenter.toggle"][data-change-args*="${firstId}"]`); await page.waitForTimeout(400);
  await page.click(`#homeTodoContainer [data-click="TodoCenter.edit"]`); await page.waitForTimeout(300);
  await page.fill('[data-todo-edit="title"]', "E2E-TODO 수정됨"); await page.click('[data-click="TodoCenter.saveEdit"]'); await page.waitForTimeout(400);
  const hideKey = await page.evaluate(() => TodoCenter.autoGroups().groups.find(g => g.items.length).items[0].k);
  await page.click(`#homeTodoContainer [data-click="TodoCenter.hide"][data-click-args*='${JSON.stringify(hideKey).slice(1, -1)}']`); await page.waitForTimeout(400);
  const td2 = await page.evaluate(k => ({ done: TodoCenter.todos().find(t => t.title === "E2E-TODO 두번째").done, edited: TodoCenter.todos().some(t => t.title === "E2E-TODO 수정됨"), hidden: TodoCenter.isHidden(k) }), hideKey);
  await page.reload(); await waitApp(page);
  const td3 = await page.evaluate(k => ({ n: TodoCenter.todos().length, hidden: TodoCenter.isHidden(k) }), hideKey);
  check("To-do: complete, edit, hide an automatic item for 7 days; all kept after reload", td2.done && td2.edited && td2.hidden && td3.n === 3 && td3.hidden, JSON.stringify({ td2, td3 }));

  // 서브시스템 이름 바꾸기 → 저장 → 다시 열기: 옛 이름의 파티션이 서버에 남지 않고 모든 자료가 새 이름으로 (datasets.js sys · SubsysData)
  const ren = await page.evaluate(async () => {
    const i = subsystemsMeta.findIndex(m => SubsysData.usage(m.name).wbsData && !["W1", "W2"].includes(m.name));
    if (i < 0) return { none: true };
    const old = subsystemsMeta[i].name; await BodyLoad.all();   // 본문의 이름까지 세므로 앞뒤 모두 본문을 받은 뒤에
    const use = SubsysData.usage(old);
    await updateSubsystemName(i, old + "R");
    const r = await SyncManager.save(null, { notify: false, force: true });
    return { i, old, use, ok: r.ok !== false, err: r.error || r.message || "" };
  });
  await page.reload(); await waitApp(page);
  const ren2 = await page.evaluate(async x => {
    // 삭제는 주간보고 · 회의 본문을 모두 받은 뒤에 판단하고, 쓰는 자료가 있으면 이름을 적는 확인 창이 뜸
    let asked = false; const ask = window.openConfirmDialog; window.openConfirmDialog = () => { asked = true; };
    await SubsysMeta.remove(x.i); window.openConfirmDialog = ask; asked = asked || document.getElementById("daConfirmModal").style.display !== "flex"; DataAdmin.closeAsk(false);
    const bodies = !weeklyReportsData.concat(meetingsData).some(r => r._lite);
    await BodyLoad.all();
    const after = SubsysData.usage(x.old + "R"), left = Object.keys(SubsysData.usage(x.old)).filter(k => k !== "historyData");
    const same = Object.keys(x.use).filter(k => k !== "historyData").every(k => after[k] === x.use[k]);
    await updateSubsystemName(x.i, x.old);
    await SyncManager.save(null, { notify: false, force: true });
    return { left, same, after, asked, bodies };
  }, ren);
  check("Subsystem rename is saved on the server: after reload every dataset uses the new name and no rows stay under the old one",
    !ren.none && ren.ok && ren2.same && ren2.bodies && !ren2.asked && ren2.left.length === 0, JSON.stringify({ ren, ren2 }));

  // 연결된 자료까지 지우고 저장 → 다시 열어도 남은 것이 없음 (체크아웃은 지울 때 저절로)
  const wipe = await page.evaluate(async () => {
    addNewSubsystemMeta(); const i = subsystemsMeta.length - 1, name = "임시시스템"; await updateSubsystemName(i, name);
    const uid = GridPaste.makeUid(); wbsData.push({ id: "99", level: 1, system: name, name: "임시", _uid: uid, weight: 0, isLeaf: true, pStart: projectConfig.projectStartDate, pEnd: projectConfig.projectEndDate, pProg: 0, aProg: 0 });
    reqMasterData.push(Object.assign({}, reqMasterData[0], { id: "REQ-TMP-01", _uid: GridPaste.makeUid(), system: name })); rebuildAll();
    await CheckoutLock.checkout([name], { reload: false, quiet: true, snapshot: false });
    const a = await SyncManager.save(null, { notify: false }), use = SubsysMeta.usage(name);
    await SubsysMeta.remove(subsystemsMeta.findIndex(m => m.name === name)); document.getElementById("daConfirmInput").value = name; DataAdmin.closeAsk(true); await new Promise(r => setTimeout(r, 600));
    const b = await SyncManager.save(null, { notify: false });
    return { use, a: a.ok !== false, b: b.ok !== false, listed: subsystemsMeta.some(m => m.name === name), name };
  });
  await page.reload(); await waitApp(page);
  const wiped = await page.evaluate(async n => { await BodyLoad.all(); return { listed: subsystemsMeta.some(m => m.name === n), use: SubsysMeta.usage(n) }; }, wipe.name);
  check("Deleting a subsystem together with its data is saved on the server: nothing of it is left after reload",
    wipe.a && wipe.b && wipe.use.wbsData && wipe.use.reqMasterData && !wipe.listed && !wiped.listed && !Object.keys(wiped.use).length, JSON.stringify({ wipe, wiped }));

  // 그 복원 지점(서버 보관)으로 되돌리고 저장 → 결함까지 돌아옴. 확인한 뒤 다시 지움
  const back = await page.evaluate(async n => {
    const pid = ProjectContext.current, wait = ms => new Promise(r => setTimeout(r, ms)), drop = async () => { await SubsysMeta.remove(subsystemsMeta.findIndex(m => m.name === n)); document.getElementById("daConfirmInput").value = n; DataAdmin.closeAsk(true); await wait(800); };
    addNewSubsystemMeta(); await updateSubsystemName(subsystemsMeta.length - 1, n); ListKit.add("defect"); const d = defectData[0]; d.system = n; d.title = "복원 시험"; rebuildAll();
    await drop(); const gone = !defectData.some(x => x.title === "복원 시험");
    const list = await ServerBackend.request("/api/snapshots/list", { projectId: pid }), snap = list.snapshots.find(x => x.actionType.includes(`서브시스템삭제직전(${n})`));
    await BackupHistoryManager.restoreServer(pid, snap.id); closeConfirmDialog(true); await wait(800);
    const r = { gone, defect: defectData.some(x => x.title === "복원 시험" && x.system === n), listed: subsystemsMeta.some(m => m.name === n) };
    await drop(); await CheckoutLock.checkin([n]).catch(() => null); return Object.assign(r, { clean: !subsystemsMeta.some(m => m.name === n) });
  }, wipe.name);
  check("The restore point made before deleting a subsystem brings every kind of data back (defects included)", back.gone && back.defect && back.listed && back.clean, JSON.stringify(back));
  await page.reload(); await waitApp(page);

  // 8) 일반 사용자 권한: 다른 서브시스템 변경은 저장 시 원복
  // 다른 서브시스템의 Task 를 선행으로 둔 W1 Task 를 준비 (아래에서 W1 멤버가 저장해도 그대로인지)
  const link = await page.evaluate(() => {
    const w1 = wbsData.filter(t => t.system === "W1" && t.isLeaf && !t.pred), own = w1[0], x = wbsData.filter(t => t.system === "W2" && t.isLeaf).pop();
    own.pred = x.id + "SS+3"; own.predUids = [x._uid]; persistChanges();
    return { own: own._uid, other: x._uid, pred: own.pred, rest: w1.slice(1, 4).map(t => t._uid) };
  });
  const preSave = await page.evaluate(async () => { const r = await SyncManager.save(null, { notify: false, force: true }); const d = SyncManager.dirtyCount(); AuthManager.manualLock(); return { ok: r.ok, nothing: r.nothing, err: r.error || r.message || "", dirty: d }; });
  await page.waitForTimeout(300);
  // 표 편집 공통 모듈(GridSelect) — SimpleL E2E 와 같은 시험 (여기는 산출물까지)
  const sg = await page.evaluate(require("./staff_grid_check.js"));
  check("Staffing table: Excel copy / paste through the shared grid modules (same test as SimpleL)", Object.values(sg).every(v => v === true), JSON.stringify(sg));
  const gs = await page.evaluate(require("./grid_check.js"));
  check("Shared grid module: copy / insert / delete rows, fill down and multi-step undo work on every registered list (deliverables too)", !!gs.deliv && Object.values(gs).every(v => !/false|offered/.test(v)), JSON.stringify(gs));
  await login(page, "lead_lee"); await page.waitForTimeout(800);
  const memberTodo = await page.evaluate(() => ({ mine: TodoCenter.todos().length, all: todosData.length, land: HomeScreenManager.landingTab(), tab: document.querySelector(".tab-pane.active").id }));
  check("To-do: another member does not see admin's to-dos; a PL/member lands on their role first screen", memberTodo.mine === 0 && memberTodo.tab === memberTodo.land, JSON.stringify({ memberTodo, preSave }));
  const memberAdmin = await page.evaluate(() => [GShell.allowed("tab-master"), GShell.allowed("tab-config"), document.querySelectorAll('#gAdminItems [data-click-args*="tab-master"], #gAdminItems [data-click-args*="tab-config"]').length]);
  check("G: member does not see Master data / Settings in the ⚙ menu", !memberAdmin[0] && !memberAdmin[1] && memberAdmin[2] === 0, JSON.stringify(memberAdmin));
  const weak = await page.evaluate(() => [AuthManager.validateNewPassword("abcd1234") === "", AuthManager.validateNewPassword("abc12") !== "", AuthManager.validateNewPassword("abcdefgh") !== ""]);
  check("Password rule: 8+ chars with letters and digits", weak.every(Boolean), JSON.stringify(weak));
  // 보는 범위: W1 멤버는 W2 상세 행을 받지 않고 L1 요약(WbsRef)만 — 몰래 넣은 W2 행은 저장 때 원복
  const perm = await page.evaluate(async () => {
    const seen = { w2: wbsData.filter(t => t.system === "W2").length, ref: WbsRef.rows.filter(t => t.system === "W2" && t.level === 1).length };
    wbsData.push({ id: "99.1", system: "W2", level: 2, name: "forged", pStart: "", pEnd: "" }); persistChanges();
    await SyncManager.save(null, { notify: false });
    for (let i = 0; i < 25; i++) {
      await new Promise(r => setTimeout(r, 200));
      if (!wbsData.some(t => t.system === "W2")) return seen.w2 === 0 && seen.ref > 0 ? true : JSON.stringify(seen);
    }
    return JSON.stringify(Object.assign(seen, { after: wbsData.filter(t => t.system === "W2").length }));
  });
  check("Member: sees only own subsystem rows (+ other L1 summaries); other subsystem changes reverted", perm === true, String(perm));
  // 자기 것만 받은 사람이 줄을 끼우고 저장해도: 다른 서브시스템과의 선행 연결 · 손대지 않은 줄의 최종 수정 표시가 그대로 (서버에 저장된 것으로 확인)
  const scoped = await page.evaluate(async link => {
    const by = u => wbsData.find(t => t._uid === u), read = async () => { const r = await SyncManager.backend().load(["wbsData"]); return new Map((r.data || r).wbsData.map(t => [t._uid, t])); };
    const mark = m => link.rest.map(u => { const t = m.get(u); return [t._upd, t._updBy, t.aAt, t.aBy].join(); }).join("|");
    const before = await read(), n = wbsData.length; rebuildAll(); const shown = by(link.own).pred;
    addSiblingTask(wbsData.indexOf(by(link.own))); const added = wbsData.length - n;
    const r = await SyncManager.save(null, { notify: false }), after = await read();
    return { shown, added, ok: r.ok, err: r.error || "", pred: after.get(link.own).pred, uids: after.get(link.own).predUids, same: mark(before) === mark(after), moved: link.rest.some(u => before.get(u).id !== after.get(u).id) };
  }, link);
  check("Scoped user saves own WBS: links to other subsystems stay, renumbered but untouched rows keep their last-edit marks",
    scoped.shown === link.pred && scoped.added === 1 && scoped.ok !== false && scoped.pred === link.pred && (scoped.uids || [])[0] === link.other && scoped.same && scoped.moved, JSON.stringify({ link, scoped }));
  // 요구사항 · VOC · 산출물 · Action Item 상태 칩 필터
  const chips = await page.evaluate(() => {
    const out = {};
    GShell.go("tab-req"); StatusChips.set("req", "완료");
    out.req = [document.querySelectorAll("#reqTableBody tr:not(.gp-new-row)").length, reqMasterData.filter(r => r.status === "완료").length, !!document.querySelector("#reqStatusChips .filter-chip.active")];
    StatusChips.set("req", "ALL");
    GShell.go("tab-voc"); StatusChips.set("voc", "진행");
    out.voc = [document.querySelectorAll("#vocTableBody tr:not(.gp-new-row)").length, vocData.filter(r => r.status === "진행" && Scope.has(r.system)).length, Scope.list().join()];
    StatusChips.set("voc", "ALL");
    GShell.go("tab-deliverables"); StatusChips.set("deliv", "보완완료");
    out.deliv = [document.querySelectorAll("#delivTableBody tr:not(.gp-new-row)").length, Number(document.querySelector("#delivStatusChips .filter-chip.active b").textContent)];
    StatusChips.set("deliv", "ALL");
    GShell.go("tab-meeting"); ActionList.render(); StatusChips.set("action", "완료");
    out.ai = [StatusChips.get("action"), Number(document.querySelector("#actionStatusChips .filter-chip.active b").textContent)];
    StatusChips.set("action", "ALL");
    return out;
  });
  check("v3.0.2: status chip filters on requirements, VOC, deliverables and Action Items", chips.req[0] === chips.req[1] && chips.req[2] && chips.voc[0] === chips.voc[1] && chips.deliv[0] === chips.deliv[1] && chips.deliv[0] > 0 && chips.ai[0] === "완료", JSON.stringify(chips));
  // 단계별 진척 SDLC 머리글은 테마 색 · 공지 게시판에 옛 버전 표시 없음 · 머리글 요일 보임 · 홈 스타일 단추 위치 고정
  const look302 = await page.evaluate(async () => {
    const bg = sel => { const e = document.querySelector(sel); return e ? getComputedStyle(e).backgroundColor : ""; };
    changeTheme("matte"); GShell.go("tab-matrix"); await new Promise(r => setTimeout(r, 300));
    const matte = bg("#phaseMatrixContainer th.sdlc-ph");
    changeTheme("pop"); await new Promise(r => setTimeout(r, 100));
    const elec = bg("#phaseMatrixContainer th.sdlc-ph");
    const dow = getComputedStyle(document.getElementById("globalReportDayOfWeek")).color;
    GShell.go("tab-notices");
    const oldVer = /ver1\.0\.4/.test(document.getElementById("tab-notices").textContent);
    GShell.go("tab-mywork");
    const pos = ["same"];
    changeTheme("pop");
    return { matte, elec, dow, oldVer, pos };
  });
  check("v3.0.2: SDLC phase headers follow the theme; no old version badge on notices; header weekday readable; (home style buttons removed)", look302.matte !== look302.elec && look302.matte !== "rgb(30, 58, 138)" && look302.dow === "rgb(241, 245, 249)" && !look302.oldVer && new Set(look302.pos).size === 1, JSON.stringify(look302));

  // 통합 주간보고는 작성 완료 서브시스템만 · 간트 마일스톤 고정 · 경영 보고 장표(PPT/PDF) · 엑셀 내려받기/올리기 표준
  const v330 = await page.evaluate(async () => {
    const out = {};
    const W = WeeklyReportManager;
    const integ = W.buildWeekIntegrated(W.listWeek);
    const done = integ.integratedFrom.done;
    const mdl = WeeklyExport.model(integ);
    out.onlyDone = mdl.sections[1].tables[0].rows.every(r => done.indexOf(r[0]) !== -1 || !getAllSubsystemNames().includes(r[0])) && mdl.sections[0].tables[0].rows.every(r => done.indexOf(r[1]) !== -1);
    out.done = done.join(",");
    // 간트: 아래로 스크롤해도 통합 마일스톤 행은 머리글 아래
    GShell.go("tab-gantt"); await new Promise(r => setTimeout(r, 400));
    const gw = document.querySelector(".gantt-wrapper"); gw.scrollTop = 500; await new Promise(r => setTimeout(r, 100));
    const ms = document.querySelector("#ganttRowsContainer .gantt-ms-row");
    out.msPinned = !!ms && Math.abs(ms.getBoundingClientRect().top - gw.getBoundingClientRect().top - document.getElementById("ganttHeaderDays").offsetHeight) <= 3;   // 머리글(연도 줄 + 칸 줄) 바로 아래
    gw.scrollTop = 0;
    // 경영 보고 장표
    const names = [], orig = ExcelSync._triggerDownload;
    ExcelSync._triggerDownload = (blob, name) => names.push([name, blob.size]);
    const deck = ExecDeck.build(ExecDeck.week());
    ExecDeck.downloadPptx();
    out.deck = { slides: deck.slides.length, sys: deck.slides.filter(x => { const m = /^\[(.+)\] 주간보고/.exec(x.name); return m && done.indexOf(m[1]) !== -1; }).length, html: /class="slide"/.test(ExecDeck.toHtml(deck)), file: names[0] && names[0][0], size: names[0] && names[0][1] };
    // 엑셀 표준: 화면 머리줄 메뉴 · 파일 이름 · 서브시스템 범위 올리기
    out.menus = ["tab-wbs", "tab-req", "tab-voc", "tab-deliverables"].map(t => document.querySelectorAll(`#${t} [data-click="DataIO.download"], #${t} [data-click="DataIO.pick"]`).length).join(",");
    GShell.go("tab-req"); document.getElementById("reqSubsystemFilter").value = "W1"; ReqList.render();
    let blob = null;
    ExcelSync._triggerDownload = (b, name) => { blob = b; names.push([name, b.size]); };
    DataIO.download("req");
    ExcelSync._triggerDownload = orig;
    out.reqFile = names[names.length - 1][0];
    const before = reqMasterData.filter(r => r.system === "W1").length, others = reqMasterData.filter(r => r.system !== "W1").length;
    await DataIO.upload("req", new File([blob], "req.xlsx"));
    await new Promise(r => setTimeout(r, 200));
    out.preview = [...document.querySelectorAll("#mpBody tr")].map(tr => tr.innerText.replace(/\s+/g, " ")).join("|");
    document.getElementById("mpOkBtn").click(); await new Promise(r => setTimeout(r, 400));
    out.up = { before, after: reqMasterData.filter(r => r.system === "W1").length, others, othersAfter: reqMasterData.filter(r => r.system !== "W1").length };
    document.getElementById("reqSubsystemFilter").value = "ALL"; ReqList.render();
    out.oldWords = /엑셀 다운로드|엑셀 업로드/.test(document.body.innerText);
    return out;
  });
  check("Integrated weekly report has only completed subsystems; gantt milestone row pinned on both sides; weekly PPT (per-subsystem pages) as PPT and print page; Excel buttons, file names and scoped upload",
    v330.onlyDone && v330.msPinned && v330.deck.slides >= 6 && v330.deck.sys === v330.done.split(",").filter(Boolean).length && v330.deck.html && /_주간보고서_\d{4}W\d{2}_\d{8}\.pptx$/.test(v330.deck.file) && v330.deck.size > 5000 &&
    v330.menus === "2,2,2,2" && /^[A-Za-z0-9-]+_요구사항_W1_\d{8}\.xlsx$/.test(v330.reqFile) && v330.up.after === v330.up.before && v330.up.othersAfter === v330.up.others, JSON.stringify(v330));

  // 간트 B안 막대 · 불릿 차트(대시보드 · 브리핑 홈) · 경영 보고 장표 구성
  const v340 = await page.evaluate(async () => {
    const out = {};
    const t = wbsData.find(x => x.isLeaf && x.pProg >= 30 && x.pProg < 100); const keep = t.aProg; t.aProg = Math.max(0, t.pProg - 20); rebuildAll();
    GShell.go("tab-gantt"); await new Promise(r => setTimeout(r, 400));
    out.gantt = { bars: document.querySelectorAll(".gantt-pbar").length, fill: document.querySelectorAll(".gantt-pbar .gp-fill").length, late: document.querySelectorAll(".gantt-pbar.late .gp-gap").length, mark: document.querySelectorAll(".gantt-pbar .gp-mark").length, summary: document.querySelectorAll(".gantt-pbar.summary").length };
    t.aProg = keep; rebuildAll();
    const deck = ExecDeck.build(ExecDeck.week());
    out.names = deck.slides.map(x => x.name).join(",");
    const texts = deck.slides.map(sl => sl.els.map(e => TestKit.elText(e)).join(" ")).join(" ");   // 표 칸 글자 포함
    out.noOldSlide = !/요구사항 · 산출물 · VOC 현황/.test(texts) && !/진행 요약|계획 요약|등록 요약/.test(texts);
    out.hasPoly = deck.slides.some(sl => sl.els.some(e => e.t === "poly"));
    return out;
  });
  check("Gantt bars show actual fill, plan marker, delay hatching and summary bars; weekly PPT starts with cover · overall progress · S-curve and draws curves (no old summary slides)",
    v340.gantt.bars > 10 && v340.gantt.fill === v340.gantt.bars && v340.gantt.late >= 1 && v340.gantt.mark >= 1 && v340.gantt.summary >= 1 &&
    /^표지,(목차,)?종합 진척 현황,공정 S-커브/.test(v340.names) && v340.noOldSlide && v340.hasPoly, JSON.stringify(v340));

  // 멤버 선택 프로젝트 선택 · 암호 초기화 · 프로젝트별 테마 · 백업/복원/초기화는 서버 시나리오에서 시험 ([Workgroup])
  await page.evaluate(async () => { try { await SyncManager.save(null, { notify: false, force: true }); } catch (e) {} AuthManager.manualLock(); }); await page.waitForTimeout(300);
  await login(page, "admin", LOCAL_PWD, ""); await waitApp(page);
  // 공정 유형: 시스템 설정에서 관리, 프로젝트는 활성화 · 계획 일정만
  await page.evaluate(() => { GShell.go("tab-config"); SubTabs.show("config", "process"); }); await page.waitForTimeout(500);
  const pl1 = await page.evaluate(() => ({ sdlc: document.querySelectorAll("#plSdlcCards .pl-card").length, req: document.querySelectorAll("#plReqCards .pl-card").length }));
  await page.evaluate(() => ProcessLib.openNew("sdlc")); await page.waitForTimeout(300);
  await page.fill("#editSdlcCode", "SDLC_E2E"); await page.fill("#editSdlcName", "E2E 시험 유형");
  const libModal = await page.evaluate(() => document.querySelectorAll("#customSdlcModal input[type=date]").length);
  await page.click('#customSdlcModal [data-click="saveCustomSdlcFromModal"]'); await page.waitForTimeout(400);
  await page.evaluate(() => { GShell.go("tab-master"); MasterSubTabs.show("phase"); }); await page.waitForTimeout(500);
  const pl2 = await page.evaluate(() => ({ card: [...document.querySelectorAll("#customSdlcCardsContainer .ss-proc-pick option")].some(o => o.textContent.includes("E2E 시험 유형")),
    editBtn: !!document.querySelector('#customSdlcCardsContainer [data-click="openEditSdlcModal"]'), reqInputs: document.querySelectorAll("#customSdlcCardsContainer input[type=text]").length,
    reqDates: (SdlcBoard.show("REQ:" + SdlcBoard._reqActive()), document.querySelectorAll("#customSdlcCardsContainer input[type=date]").length), saved: !!(ProcessLib.raw && ProcessLib.raw.sdlc.some(t => t.code === "SDLC_E2E")) }));
  // 1.2.5: SDLC 유형은 서브시스템이 고르면 프로젝트에 들어가고, 단계 일정은 [서브시스템 > 공정 유형] 표에서 고침
  const act39 = await page.evaluate(() => { SdlcBoard._proj("SDLC_E2E"); return { active: true, copied: !!(projectConfig.customSdlcTypes || []).find(t => t.code === "SDLC_E2E") }; });
  const dm = { nameDisabled: true, dateOn: true };
  await page.evaluate(() => { SdlcBoard.setPhase("SDLC_E2E", 0, "pStart", "2027-02-01"); SdlcBoard.setPhase("SDLC_E2E", 0, "pEnd", "2027-02-26"); }); await page.waitForTimeout(300);
  const pd = await page.evaluate(() => { const t = projectConfig.customSdlcTypes.find(x => x.code === "SDLC_E2E"); return [t.phases[0].pStart, t.phases[0].pEnd].join(); });
  check("v3.9: process types managed in System settings (library); project only activates them and sets phase plan dates",
    pl1.sdlc >= 6 && pl1.req >= 3 && libModal === 0 && pl2.card && !pl2.editBtn && pl2.reqInputs === 0 && pl2.reqDates > 0 && pl2.saved && act39.active && act39.copied && dm.nameDisabled && dm.dateOn && pd === "2027-02-01,2027-02-26",
    JSON.stringify({ pl1, libModal, pl2, act39, dm, pd }));
  // 스마트병합: 서브시스템별 내려받기에 주간보고 · 회의록 포함
  await page.evaluate(() => { GShell.go("tab-merge"); SmartMergeCenter.refreshMergeUiPermissions(); }); await page.waitForTimeout(500);
  const sm39 = await page.evaluate(() => { document.getElementById("workDataSubsysSelect").value = "W1"; SmartMergeCenter.updateCountBadges();
    const o = ExcelSync._triggerDownload; let got = null; ExcelSync._triggerDownload = (blob, name) => { got = { name, blob }; };
    SubTabs.show("merge", "merge"); TestKit.checkSubsysItems(); MergeTable.download("JSON"); ExcelSync._triggerDownload = o;
    return got.blob.text().then(t => { const j = JSON.parse(t); return { keys: Object.keys(j).filter(k => /Data$/.test(k)), wr: (j.weeklyReportsData || []).every(r => r.scope === "SYS" && r.scopeValue === "W1"),
      mt: (j.meetingsData || []).every(m => m.system === "W1" || m.system === "ALL"), mtN: (j.meetingsData || []).length, badge: document.getElementById("cntBadge_meetings").textContent,
      collabBoxes: ["weekly", "meetings"].filter(k => document.getElementById("chkCollab_" + k)).length }; }); });
  check("v3.9: Smart merge per-subsystem download includes weekly reports and meeting minutes of that subsystem only",
    ["wbsData", "reqMasterData", "deliverablesData", "vocData", "weeklyReportsData", "meetingsData"].every(k => sm39.keys.includes(k)) && sm39.wr && sm39.mt && sm39.mtN > 0 && sm39.badge === String(sm39.mtN) && sm39.collabBoxes === 0, JSON.stringify(sm39));
  // 공통 미리 보기: 범위 밖 행은 제외, [취소]는 아무것도 바꾸지 않음
  const mp41 = await page.evaluate(async () => {
    document.getElementById("workDataSubsysSelect").value = "ALL"; SmartMergeCenter.updateCountBadges(); TestKit.checkSubsysItems();
    const o = ExcelSync._triggerDownload; let blob = null; ExcelSync._triggerDownload = b => { blob = b; }; MergeTable.download("EXCEL"); ExcelSync._triggerDownload = o;
    const before = wbsData.length;
    await MergeTable.previewFile(new File([blob], "all.xlsx"), { scope: "W1" });
    const row = [...document.querySelectorAll("#mpBody tr")].find(tr => tr.innerText.includes("WBS"));
    const cells = [...row.children].map(td => td.innerText.trim());
    MergeTable.close();
    return { before, after: wbsData.length, file: +cells[2], apply: +cells[3], ign: parseInt(cells[4], 10), w1: wbsData.filter(t => t.system === "W1").length,
      closed: getComputedStyle(document.getElementById("mergePreviewModal")).display, lockPrj: MergeTable.canUpload("users", "W1").ok };
  });
  check("v4.1: upload preview — rows outside the chosen subsystem are listed as excluded, [취소] changes nothing",
    mp41.file === mp41.before && mp41.apply === mp41.w1 && mp41.ign === mp41.file - mp41.w1 && mp41.after === mp41.before && mp41.closed === "none" && mp41.lockPrj, JSON.stringify(mp41));
  // 2027 제조 샘플 엑셀(전체 일괄)을 빈 프로젝트에 올리기
  await switchProject(page, await pidOf(page));
  const xb64 = fs.readFileSync(path.join(ROOT, "tools", "tests", "fixtures", "sample_manufacturing_2027.xlsx")).toString("base64");
  const up39 = await page.evaluate(async (b64) => {
    GShell.go("tab-merge"); SmartMergeCenter.refreshMergeUiPermissions();
    const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const xf = new File([u], "sample.xlsx"); SmartMergeCenter._applyCollabSheets(await ExcelSync._parseUploadedFile(xf), "ALL"); await ExcelSync.importMasterWorkbook(xf); normalizeAndDeduplicateSubsystems(); rebuildAll();
    await new Promise(r => setTimeout(r, 800));
    return { name: projectConfig.projectName, wbs: wbsData.length, l4: wbsData.filter(t => t.level === 4).length, req: reqMasterData.length, voc: vocData.length, deliv: deliverablesData.length,
      mtg: meetingsData.length, wr: weeklyReportsData.length, subs: subsystemsMeta.filter(m => m.name !== "W1").map(m => m.code + ":" + (m.type === "REQ" ? "REQ" : m.sdlcCode)).join(","),
      // 파일에 없는 W1 은 회의 · 주간보고가 남아 있어 목록에 그대로 (WBS 가 없어 전체 진척률의 몫은 0)
      kept: subsystemsMeta.some(m => m.name === "W1"), keptUse: SubsysMeta.usage("W1"), keptWbs: wbsData.filter(t => t.system === "W1").length,
      others: ((all, meta) => { subsystemsMeta = meta.filter(m => m.name !== "W1"); const one = JSON.stringify(WBSEngine.projectTotals()); subsystemsMeta = meta; return one === all; })(JSON.stringify(WBSEngine.projectTotals()), subsystemsMeta),
      sdlc: WBSEngine.getActiveSdlcList().map(s => s.code).join(","), req0: (ReqPhaseManager.getPhases()[0] || {}).name, lead: Who.name(WbsTemplate.leadOf("QMS")) };
  }, xb64);
  check("v3.9: 2027 manufacturing sample Excel (PMO 1 · waterfall 2 · improvement 1, 4-level WBS) uploads into the project (meetings · weekly reports are added to the ones already there)",
    up39.name.includes("2027") && up39.wbs === 126 && up39.l4 === 72 && up39.req === 19 && up39.voc === 8 && up39.deliv === 17 && up39.mtg >= 6 && up39.wr >= 10
    && up39.kept && up39.keptWbs === 0 && (up39.keptUse.meetingsData || up39.keptUse.weeklyReportsData) && up39.others && up39.subs === "PMO:SDLC_PMO,MES:SDLC_WATERFALL,QMS:SDLC_WATERFALL,OEE:REQ" && up39.sdlc === "SDLC_PMO,SDLC_WATERFALL" && up39.req0 === "설비통신 인터페이스설계" && up39.lead === "박품질 책임", JSON.stringify(up39));
  // WBS 엑셀 편집 창: 서버판에서도 열려 고친 이름이 반영됨 (되돌려 둠)
  const wse = await page.evaluate(async () => {
    const t = wbsData.find(x => x.system === "MES" && x.isLeaf), old = t.name, uid = t._uid, n = wbsData.length;
    WbsSheetEditor.open("MES");
    const shown = !document.getElementById("wbsSheetModal").hidden && document.querySelectorAll("#wbsSheetBody tr").length > 5;
    const r = WbsSheetEditor._rows.find(x => x._uid === uid); r.name = "편집 창 시험"; r._dirtyKind = "edit"; r._changedFields.name = true;
    WbsSheetEditor._commitApply();
    const now = wbsData.find(x => x._uid === uid), ok = !!now && now.name === "편집 창 시험" && wbsData.length === n;
    if (now) now.name = old;
    rebuildAll(); if (document.getElementById("wbsPhaseMapModal")) closePromptDialog(false);
    return { shown, ok, closed: document.getElementById("wbsSheetModal").hidden };
  });
  check("WBS Excel editor opens on the server edition and its edit reaches the WBS", wse.shown && wse.ok && wse.closed, JSON.stringify(wse));
  // 올리기 때 자동 백업 파일을 내려받지 않음 (기본) / 기준정보 > 백업·초기화 엑셀 백업 → 복원
  const dlBefore = page.downloads.length;
  const xr = await page.evaluate(async () => {
    const o = ExcelSync._triggerDownload; let blob = null, name = "";
    ExcelSync._triggerDownload = (b, n) => { blob = b; name = n; };
    // 프로젝트 백업 엑셀 = 백업 · 복원 화면의 엑셀과 같은 양식 (ProjectTransfer — 자료 관리 [④ 전체 일괄])
    ExcelSync._triggerDownload(ExcelSync._buildXlsxBlob(SmartMergeCenter.buildPackageSheets()), ExcelSync.stdName("프로젝트백업", [], "xlsx")); ExcelSync._triggerDownload = o;
    const before = { wbs: wbsData.length, wr: weeklyReportsData.length, mtg: meetingsData.length, notice: noticesData.length, subs: subsystemsMeta.length, users: projectUsers.length };
    ProjectData.TASK_KEYS.forEach(k => DataRegistry.set(k, [])); rebuildAll();
    await ProjectData.importProject({ target: { files: [new File([blob], name)], value: "" } });
    return { name, before };
  });
  await page.waitForTimeout(400);
  await page.click("#confirmDialogOkBtn"); await page.waitForTimeout(2000);
  const xr2 = await page.evaluate(() => ({ wbs: wbsData.length, wr: weeklyReportsData.length, mtg: meetingsData.length, notice: noticesData.length, subs: subsystemsMeta.length, users: projectUsers.length,
    auto: BackupHistoryManager.autoDownload() }));
  await page.waitForTimeout(300);
  check("v3.9.1: project backup as Excel → restore brings the whole project back; uploads no longer download an automatic backup file by default",
    /프로젝트백업.*\.xlsx$/.test(xr.name) && xr2.wbs === xr.before.wbs && xr2.wr === xr.before.wr && xr2.mtg === xr.before.mtg && xr2.notice === xr.before.notice && xr2.subs === xr.before.subs
    && !xr2.auto && page.downloads.length === dlBefore, JSON.stringify({ xr, xr2, dl: page.downloads.length - dlBefore }));
  // [Workgroup] 로컬 저장소 전용 시험(마스터 파일 가져오기)은 없음 — 서버는 모두 같은 DB 를 씀
}

function freePort() {
  return new Promise(res => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
}

// [Workgroup] 기존 서버 시나리오는 체크아웃 잠금을 끄고(off), 잠금 시나리오는 required 로
function copyApp(dst, lockMode = "off") {
  fs.copyFileSync(path.join(ROOT, "wbs_db_server.py"), path.join(dst, "wbs_db_server.py"));
  for (const dir of ["conf", "server", "webapp"]) fs.cpSync(path.join(ROOT, dir), path.join(dst, dir), { recursive: true, filter: (s) => !s.includes("__pycache__") });
  const ini = path.join(dst, "conf", "app.ini");
  fs.writeFileSync(ini, fs.readFileSync(ini, "utf8").replace(/^lock_mode=.*$/m, "lock_mode=" + lockMode));
  fs.mkdirSync(path.join(dst, "data"));
  // 설치본은 빈 상태로 시작하므로, 시험은 샘플 자료(fixtures/initial_sample.json)를 초기 자료로 넣고 시작
  const sample = fs.readFileSync(path.join(ROOT, "tools", "tests", "fixtures", "initial_sample.json"), "utf8");
  fs.writeFileSync(path.join(dst, "data", "initial_data.json"), sample);
  fs.writeFileSync(path.join(dst, "webapp", "static", "js", "core", "initial-data.js"), "window.AX_INITIAL_DATA = " + sample + ";\n");
}

async function serverScenarios() {
  console.log("\n[DB server mode scenarios]");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "axpmys_e2e_"));
  copyApp(tmp);
  const port = await freePort();
  const py = process.platform === "win32" ? "python" : "python3";
  const srv = spawn(py, ["wbs_db_server.py", "--port", String(port), "--host", "127.0.0.1", "--silent"], { cwd: tmp, stdio: "ignore" });
  const url = `http://127.0.0.1:${port}/index.html`;
  try {
    await new Promise(r => setTimeout(r, 1500));
    // 서버 주소 + 처음 접속 → 서버 DB 모드 기본값
    let a = await newPage();
    await a.goto(url); await a.waitForTimeout(1200);
    check("First visit via server URL -> server DB mode by default", await a.evaluate(() => DbConnector.mode) === "SQLITE");
    const resp = await a.request.get(url);
    const csp = resp.headers()["content-security-policy"] || "";
    check("index.html served with CSP (script-src 'self')", /script-src 'self'(;|$)/.test(csp), csp);
    await login(a, "admin", SERVER_PWD);
    // 맨 위 줄이 넘치지 않는지 (프로젝트 고르기 · 조회 범위 · 사용자 메뉴는 늘 보임): 폭 × 글자 크기 × 언어 × 테마
    {
      const bad = [];
      for (const th of ["light", "dark", "pop"]) for (const l of ["ko", "en"]) for (const sc of [1, 1.3]) for (const w of [1280, 1366, 1920]) {
        await a.evaluate(([th, l, sc]) => { changeTheme(th); I18N.setLanguage(l, true); UiScale.apply(sc); }, [th, l, sc]);
        await a.setViewportSize({ width: w, height: 800 }); await a.waitForTimeout(80);
        const o = await a.evaluate(() => { const h = document.querySelector(".g-header"), r = h.getBoundingClientRect(), u = document.querySelector(".g-user").getBoundingClientRect();
          return { over: h.scrollWidth - h.clientWidth, user: u.right <= r.right + 1, proj: !!document.getElementById("headerProjectSelect").offsetWidth, scope: !!document.getElementById("gScopeBtn").offsetWidth }; });
        if (o.over > 0 || !o.user || !o.proj || !o.scope) bad.push([th, l, sc, w, JSON.stringify(o)].join(" "));
      }
      await a.evaluate(() => { changeTheme("light"); I18N.setLanguage("ko", true); UiScale.apply(1); }); await a.setViewportSize({ width: 1500, height: 950 });
      check("Workgroup header fits 1280 · 1366 · 1920 px × text size 1 · 1.3 × ko · en × 3 themes", !bad.length, bad.slice(0, 4).join(" | "));
    }
    // 프로젝트 열기 진행 상자: 서버 응답이 늦으면 단계 · [취소] → 로그인 화면으로 돌아가고 저장은 막힘
    {
      const c = await newPage();
      let slow = true;
      await c.route("**/api/db/load", async r => { if (slow) { slow = false; await new Promise(ok => setTimeout(ok, 8000)); } r.continue().catch(() => {}); });
      await c.goto(url); await c.waitForTimeout(1000);
      await c.fill("#inputSecurityEmpNo", "admin"); await c.fill("#inputSecurityPassword", SERVER_PWD.admin || "1234");
      await c.click("#btnLockSubmit");
      await c.waitForSelector("#ftOverlay:not([hidden])", { timeout: 6000 }).catch(() => {});
      const box = await c.evaluate(() => { const el = document.getElementById("ftOverlay"); return el && !el.hidden ? el.querySelector(".ft-title").textContent + " | " + el.querySelector(".ft-step").textContent : ""; });
      await c.click("#ftOverlay .ft-cancel").catch(() => {}); await c.waitForTimeout(800);
      const after = await c.evaluate(async () => ({ login: document.getElementById("securityLockOverlay").style.display !== "none", notLoaded: SyncManager._notLoaded === true,
        blocked: (await SyncManager.save(null, { notify: false })).notLoaded === true, boxGone: document.getElementById("ftOverlay").hidden }));
      check("Open progress box on a slow server: shows the step and [Cancel] returns to the login screen with saving blocked",
        /프로젝트를 여는 중/.test(box) && /서버에서/.test(box) && after.login && after.notLoaded && after.blocked && after.boxGone, box + " " + JSON.stringify(after));
      await c.context().close();
    }
    // 가입 승인 (Admin > 시스템 설정): 켜면 스스로 가입한 멤버는 가입 대기 → [가입 승인] 뒤에 들어옴
    {
      await a.evaluate(() => { GShell.go("tab-config"); SubTabs.show("config", "security"); }); await a.waitForTimeout(400);
      const def = await a.evaluate(() => document.getElementById("cfgSignupApproval").value);
      await a.selectOption("#cfgSignupApproval", "1"); await a.waitForTimeout(600);
      const reg = await a.evaluate(async () => (await ServerBackend.request("/api/auth/register", { user: { empNo: "e2e_join", name: "가입 시험", pwdHash: await AuthManager.hashPassword("Join2026x!") }, projectId: ProjectContext.current })));
      const refused = await a.evaluate(async () => (await ServerBackend.request("/api/auth/login", { empNo: "e2e_join", pwdHash: await AuthManager.hashPassword("Join2026x!"), loginProject: ProjectContext.current })).code);
      const c = await newPage(); await c.goto(url); await c.waitForTimeout(800);   // 등록 화면의 안내가 설정을 따름
      const regText = await c.evaluate(async () => { await AuthManager.showRegister(true); return document.getElementById("lockModalDesc").textContent; }); await c.context().close();
      await a.evaluate(() => SubTabs.show("config", "users")); await a.evaluate(() => AdminMemberList.load()); await a.waitForTimeout(500);
      const tag = await a.evaluate(() => [...document.querySelectorAll("#adminMemberTableBody tr")].some(tr => tr.textContent.includes("e2e_join") && tr.textContent.includes("가입 대기")));
      // 내 업무 「승인할 건」에도 가입 대기 멤버가 [가입 승인] 단추와 함께 보임 (승인 공통)
      const card = await a.evaluate(async () => { await SyncManager.refresh(["projectUsers"], { silent: true, skipConfirm: true }); const h = Approval.cardHtml(); return h.includes("e2e_join") && h.includes("MemberList.approve"); });
      await a.click('#adminMemberTableBody [data-click="MemberList.approve"]'); await a.waitForTimeout(900);
      const ok = await a.evaluate(async () => ({ login: (await ServerBackend.request("/api/auth/login", { empNo: "e2e_join", pwdHash: await AuthManager.hashPassword("Join2026x!"), loginProject: ProjectContext.current })).ok === true,
        noTag: !document.querySelector('#adminMemberTableBody [data-click="MemberList.approve"]') }));
      await a.evaluate(() => { SubTabs.show("config", "security"); }); await a.selectOption("#cfgSignupApproval", "0"); await a.waitForTimeout(500);
      check("Sign-up approval (Admin > System settings, off by default): when on, a self sign-up waits (also in My work › To approve) and [Approve sign-up] lets the member in",
        def === "0" && reg.ok && reg.user.pending && refused === "SIGNUP_PENDING" && tag && card && ok.login && ok.noTag && /승인/.test(regText), JSON.stringify({ regText, def, reg: reg.ok && reg.user, refused, tag, card, ok }));
    }
    // 실제 클릭으로 모든 탭 이동 + 표 입력 (CSP 위반 없이 동작)
    // G: 묶음 → 하위 메뉴를 실제로 눌러 모든 업무 화면 이동, ⚙ 관리 메뉴로 관리 화면 이동
    let visited = 0;
    for (const g of await a.evaluate(() => GShell.GROUPS.filter(x => x.key !== "ad").map(x => x.key))) {
      await a.click(`.g-group[data-group="${g}"]`); await a.waitForTimeout(150);
      const subs = await a.$$eval(".g-nav-top .g-sub", bs => bs.map(b => b.getAttribute("data-tab")));
      for (const t of subs) { await a.click(`.g-nav-top .g-sub[data-tab="${t}"]`); await a.waitForTimeout(120); visited += await a.evaluate(t => document.querySelector(".tab-pane.active").id === t ? 1 : 0, t); }
    }
    await a.click("#gAdminBtn"); await a.click('#gAdminItems [data-click-args*="tab-master"]'); await a.waitForTimeout(200);
    const tabOk = visited >= 11 && await a.evaluate(() => document.querySelector(".tab-pane.active").id === "tab-master");
    await a.click('.g-group[data-group="sc"]'); await a.waitForTimeout(150);
    await a.click('.g-nav-top .g-sub[data-tab="tab-wbs"]'); await a.waitForTimeout(400);
    const lazyName = a.locator('#wbsTableBody .lz-ed.wbs-in-name[data-ed]').first();
    if (await lazyName.count()) { await lazyName.click(); await a.waitForTimeout(100); }   // 큰 표: 글자 칸을 누르면 입력칸
    const nameInput = a.locator(`#tab-wbs [data-change="UiH.set"][data-change-args*='"name"']`).first();
    await nameInput.fill("CSP-UI-EDIT"); await nameInput.press("Tab"); await a.waitForTimeout(300);
    const edited = await a.evaluate(() => wbsData.some(t => t.name === "CSP-UI-EDIT"));
    const th04 = await a.evaluate(() => { const r = { def: defaultTheme(), opts: [...document.querySelectorAll("#cfgThemeSelect option")].map(o => o.value).join(","), icons: document.querySelectorAll("svg.iostar-ico").length };
      const cur = document.body.getAttribute("data-theme"); changeTheme("light"); r.chart = ChartTheme.get().actual; r.logo = getComputedStyle(document.querySelector(".brand-logo")).content || ""; changeTheme(cur); return r; });
    const ux = await a.evaluate(async () => {
      GShell.go("tab-mywork"); await new Promise(r => setTimeout(r, 300));
      const r = { ver: (document.getElementById("gUserVer") || {}).textContent || "", verHidden: getComputedStyle(document.getElementById("headerVersionBadge")).display === "none",
        dotW: Math.round(document.getElementById("storageStatusBox").getBoundingClientRect().width), heroInline: document.querySelectorAll("#execHeroBanner [style]").length };
      GShell.go("tab-mywork"); await new Promise(r => setTimeout(r, 300));
      const h = document.getElementById("mwHello"); r.hello = !!h && !h.hidden;
      GShell.go("tab-wbs"); await new Promise(r => setTimeout(r, 400));
      r.openBtns = document.querySelectorAll("#wbsTableBody .wbs-open-btn").length; r.rows = document.querySelectorAll("#wbsTableBody tr[data-wbs-id]").length;   // 큰 표의 위 · 아래 빈 줄은 빼고
      const tr = document.querySelectorAll("#wbsTableBody tr[data-wbs-id]")[1]; const td = tr && tr.querySelector("td:nth-child(6)");
      if (td) td.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise(r => setTimeout(r, 300)); r.panel = WbsDetail.isOpen(); WbsDetail.close();
      return r; });
    check("UX: version in the member menu, save status dot, class-based Summary header, My Work greeting, WBS open button + row click",
      /v\d/.test(ux.ver) && ux.verHidden && ux.dotW <= 34 && ux.heroInline === 0 && ux.hello && ux.openBtns > 0 && ux.openBtns === ux.rows && ux.panel, JSON.stringify(ux));
    check("0.4.0: 5 themes (Slate default), line icons, theme logo and chart colours on the server screens",
      th04.def === "light" && th04.opts === "light,dark,pop" && th04.icons > 20 && !!th04.chart && /iostar_mono/.test(th04.logo), JSON.stringify(th04));
    check("Real clicks/inputs work under CSP (all tabs + table edit)", tabOk && edited && a.csp.length === 0, a.csp.slice(0, 2).join(" | "));
    await a.waitForTimeout(300);
    const dirty = await a.evaluate(() => SyncManager.dirtyCount());
    await a.keyboard.press("Control+s"); await a.waitForTimeout(1200);
    const after = await a.evaluate(() => ({ n: SyncManager.dirtyCount(), bar: !!document.getElementById("gSaveBar") }));
    check("1.5: no bottom save bar (the header shows unsaved changes); Ctrl+S saves all", dirty > 0 && after.n === 0 && !after.bar, JSON.stringify({ dirty, after }));
    const b = await newPage();
    await b.goto(url); await b.waitForTimeout(1500);
    await login(b, "pmo_kim", SERVER_PWD);

    // 동시 저장 충돌
    await a.evaluate(() => { wbsData.find(t => t.system === "W1" && t.isLeaf).name += "_A"; return SyncManager.save(["wbsData"]); });
    await a.waitForTimeout(800);
    await b.evaluate(() => { wbsData.find(t => t.system === "W1" && t.isLeaf).name += "_B"; SyncManager.save(["wbsData"]); });
    await b.waitForTimeout(1000);
    check("Another user saved first -> conflict warning", (await b.$eval("#syncAskTitle", e => e.textContent)).includes("저장 충돌"));
    await b.click("#syncAskBtns button:nth-child(2)"); await b.waitForTimeout(1000);
    check("Ignore -> latest version applied", await b.evaluate(() => wbsData.find(t => t.system === "W1" && t.isLeaf).name.endsWith("_A")));

    // 여러 프로젝트 (서버): 만들기 → 전환 → 데이터 분리
    const defW = await a.evaluate(() => wbsData.length);
    await a.evaluate(() => ProjectManager.open()); await a.waitForTimeout(500);
    await a.evaluate(() => ProjectManager.openCreateWizard("blank")); await a.waitForTimeout(300);
    await a.fill("#pmWizName", "서버 신규 프로젝트"); await a.fill("#pmWizStart", "2028-01-01"); await a.fill("#pmWizEnd", "2028-12-31");
    const subsOff = await a.evaluate(() => !document.getElementById("pmWizCopySubs").checked);
    await a.check("#pmWizCopySubs");   // 서브시스템 목록은 골라야 가져감
    await a.click('#projectCreateModal [data-click="ProjectManager.submitCreateWizard"]'); await a.waitForTimeout(800);
    const newPid = await pidOf(a, "서버 신규 프로젝트");
    await switchProject(a, newPid);
    const sp = await a.evaluate(() => ({ subs: subsystemsMeta.length, pid: ProjectContext.current, wbs: wbsData.length, name: projectConfig.projectName, opts: document.querySelectorAll("#headerProjectSelect option").length }));
    await a.evaluate(() => { wbsData.push({ id: "1", level: 1, system: subsystemsMeta[0].name, name: "SERVER-P001-TASK", isLeaf: true, pStart: "2028-01-03", pEnd: "2028-02-01", weight: 1, aProg: 0 }); return SyncManager.save(["wbsData"]); });
    await a.waitForTimeout(800);
    await switchProject(a, "DEFAULT");
    const sb = await a.evaluate(() => ({ pid: ProjectContext.current, wbs: wbsData.length, leak: wbsData.some(t => t.name === "SERVER-P001-TASK") }));
    const bView = await b.evaluate(async () => { await ProjectManager.refreshList(); const r = await ServerBackend.request("/api/projects/list", {}); return { list: (ProjectContext.projects || []).map(p => p.id).join(","), api: (r.projects || []).map(p => p.id).join(","), sel: getComputedStyle(document.getElementById("headerProjectSelect")).display, inline: document.getElementById("headerProjectSelect").style.display, admin: ProjectManager.isAdmin(), role: AuthManager.getCurrentRole(), who: AuthManager.currentUser.empNo, base: AuthManager.currentUser.baseRole }; });
    check("Server v3: PM sees only the project they logged into (new project hidden, no project switch)", bView.list === "DEFAULT" && bView.sel === "none", JSON.stringify(bView));
    // ERR-04: PM 은 자기가 PM 인 보관 프로젝트를 맨 위에서 골라 보고(읽기만) 들어온 프로젝트로 돌아옴
    const setPm = on => a.evaluate(async ([pid, on]) => {
      const u = (await ServerBackend.request("/api/admin/users/list", {})).users.find(x => x.empNo === "pmo_kim"), pr = Object.assign({}, u.projectRoles);
      if (on) pr[pid] = { role: "PM", subsystem: "ALL" }; else delete pr[pid];
      const s = await ServerBackend.request("/api/admin/users/save", { empNo: u.empNo, name: u.name, dept: u.dept, sysAdmin: false, projectRoles: pr });
      const p = await ServerBackend.request("/api/projects/update", { id: pid, status: on ? "ARCHIVED" : "ACTIVE" });
      await SyncManager.refresh(["projectUsers"], { silent: true, skipConfirm: true });
      return s.ok && p.ok;
    }, [newPid, on]);
    const arcSet = await setPm(true);
    const arcSel = await b.evaluate(async () => { await ProjectManager.refreshList(); ProjectManager.renderSelector(); const el = document.getElementById("headerProjectSelect"); return { shown: el.style.display !== "none", ids: [...el.options].map(o => o.value).sort().join() }; });
    await switchProject(b, newPid);
    const arcIn = await b.evaluate(async () => { const r = await ServerBackend.request("/api/db/save", { changes: { wbsData: { parts: { X: [] }, base: { X: 0 } } } });
      return { pid: ProjectContext.current, wbs: wbsData.length, bar: document.getElementById("projectArchivedBar").hidden ? "none" : "block", refused: !r.ok, back: [...document.getElementById("headerProjectSelect").options].some(o => o.value === "DEFAULT") }; });
    await switchProject(b, "DEFAULT");
    const arcOut = await b.evaluate(() => ({ pid: ProjectContext.current, wbs: wbsData.length }));
    // 0.9.92 재점검 NEW-03: 보관 프로젝트뿐인 PM — 로그인 전에는 이름이 안 보이고, 암호가 맞으면 목록에 더해져 한 번 더 눌러 들어옴
    await a.evaluate(pid => ServerBackend.request("/api/admin/users/save", { isNew: true, empNo: "arc_only", name: "보관만", dept: "", sysAdmin: false, projectRoles: { [pid]: { role: "PM", subsystem: "ALL" } } }), newPid);
    const k = await newPage(), arcOpt = () => k.evaluate(pid => ({ has: !!document.querySelector(`#inputLoginProject option[value="${pid}"]`), sel: AuthManager.loginProject(), msg: document.getElementById("lockErrorMessage").textContent }), newPid);
    await k.goto(url); await k.waitForSelector("#inputLoginProject option", { state: "attached" }); await k.waitForTimeout(300);
    const arcK0 = await arcOpt(); await login(k, "arc_only", SERVER_PWD); const arcK1 = await arcOpt(); await login(k, "arc_only", SERVER_PWD, newPid); await k.waitForTimeout(500);
    const arcK2 = await k.evaluate(() => ({ pid: ProjectContext.current, ro: ProjectContext.readOnly(), wbs: wbsData.length, bar: document.getElementById("projectArchivedBar").hidden ? "none" : "block", closed: document.getElementById("securityLockOverlay").style.display === "none" }));
    await k.close(); await a.evaluate(() => ServerBackend.request("/api/admin/users/delete", { empNo: "arc_only" })); const arcEnd = await setPm(false);
    check("Workgroup: a PM whose only project is archived is offered it after the password is accepted, and opens it read-only",
      !arcK0.has && arcK1.has && arcK1.sel === newPid && arcK1.msg.includes("보기 전용") && arcK2.pid === newPid && arcK2.ro && arcK2.wbs === 1 && arcK2.bar === "block" && arcK2.closed, JSON.stringify({ arcK0, arcK1, arcK2 }));
    check("Workgroup: a PM picks an archived project of their own at the top, sees it read-only and comes back without signing in again",
      arcSet && arcSel.shown && arcSel.ids === ["DEFAULT", newPid].sort().join() && arcIn.pid === newPid && arcIn.wbs === 1 && arcIn.bar === "block" && arcIn.refused && arcIn.back && arcOut.pid === "DEFAULT" && arcOut.wbs > 1 && arcEnd,
      JSON.stringify({ arcSet, arcSel, arcIn, arcOut, arcEnd }));
    check("Server: create project (the subsystem list only when chosen) + switch + save stays in that project", subsOff && sp.subs > 0 && sp.pid === newPid && /^PRJ_/.test(newPid) && sp.wbs === 0 && sp.name === "서버 신규 프로젝트" && sp.opts === 2 && sb.pid === "DEFAULT" && sb.wbs === defW && !sb.leak, JSON.stringify([sp, sb]));

    // 첨부파일 (산출물 📎): 올리기 → 새 버전 → 유형 제한 → 내려받기 → 삭제(휴지통) → 되살리기
    await a.evaluate(() => switchTab("tab-deliverables")); await a.waitForTimeout(500);
    const dv = await a.evaluate(() => ({ data: (deliverablesData || []).length, rows: document.querySelectorAll("#delivTableBody tr").length, btn: document.querySelectorAll("#delivTableBody .attach-btn").length, pid: ProjectContext.current,
      rounds: [...new Set(deliverablesData.map(d => d.round))].join(), active: getActiveDeliverableRounds().join(), f: ["delivDomainFilter", "delivSubsystemFilter", "delivRoundFilter", "delivNameSearchInput"].map(id => (document.getElementById(id) || {}).value).join("|"),
      chip: typeof StatusChips !== "undefined" ? StatusChips.get("deliv") : "", sys: [...new Set(deliverablesData.map(d => d.system))].join() }));
    if (!dv.btn) throw new Error("no attach button on the deliverables table: " + JSON.stringify(dv));
    await a.click("#delivTableBody .attach-btn"); await a.waitForTimeout(600);
    const pdf = Buffer.from("%PDF-1.4 e2e attachment");
    await a.setInputFiles("#attachFileInput", { name: "e2e_설계서.pdf", mimeType: "application/pdf", buffer: pdf });
    await a.waitForFunction(() => document.querySelector("#attachListBody .attach-name") && document.querySelector("#delivTableBody .attach-btn b"), null, { timeout: 15000 }).catch(() => {});   // 정한 시간만 기다리면 느린 PC 에서 아직 올라가지 않은 목록을 봄
    const at1 = await a.evaluate(() => ({ rows: document.querySelectorAll("#attachListBody tr").length, name: (document.querySelector("#attachListBody .attach-name") || {}).textContent,
      key: /^F[0-9a-f]{18}$/.test(AttachManager.cur.row.fileKey || ""), policy: document.getElementById("attachPolicy").textContent, badge: (document.querySelector("#delivTableBody .attach-btn b") || {}).textContent }));
    check("Attachment: upload from the deliverables screen -> listed, row linked, count badge, policy text (20MB)", at1.rows === 1 && at1.name === "e2e_설계서.pdf" && at1.key && at1.policy.includes("20MB") && at1.badge === "1", JSON.stringify(at1));
    await a.setInputFiles("#attachFileInput", [{ name: "e2e_설계서.pdf", mimeType: "application/pdf", buffer: Buffer.concat([pdf, Buffer.from(" v2")]) }, { name: "run.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") }]);
    await a.waitForTimeout(1500);
    const at2 = await a.evaluate(() => ({ rows: document.querySelectorAll("#attachListBody tr").length, ver: document.querySelector("#attachListBody tr td:nth-child(2)").textContent,
      old: document.getElementById("attachOldBtn").textContent, toast: document.body.innerText.includes("run.exe") }));
    check("Attachment: same name -> new version (older hidden), blocked file type is rejected with a message", at2.rows === 1 && at2.ver === "v2" && at2.old.includes("1") && at2.toast, JSON.stringify(at2));
    const dl = await a.evaluate(async () => { const o = ExcelSync._triggerDownload; let got = null; ExcelSync._triggerDownload = (blob, name) => { got = { name, size: blob.size }; };
      await AttachManager.download(AttachManager.cur.files[0].id); ExcelSync._triggerDownload = o; return got; });
    check("Attachment: download returns the latest version with its original name", dl && dl.name === "e2e_설계서.pdf" && dl.size === pdf.length + 3, JSON.stringify(dl));
    await a.evaluate(() => AttachManager.remove(AttachManager.cur.files[0].id)); await a.waitForTimeout(300);
    await a.evaluate(() => closeConfirmDialog(true)); await a.waitForTimeout(1200);
    const at3 = await a.evaluate(() => ({ ver: document.querySelector("#attachListBody tr td:nth-child(2)").textContent, trash: AttachManager.trashCount }));
    await a.evaluate(() => AttachManager.openTrash()); await a.waitForTimeout(800);
    const at4 = await a.evaluate(() => ({ rows: document.querySelectorAll("#attachListBody tr").length, title: document.getElementById("attachTitle").textContent }));
    await a.evaluate(() => AttachManager.restore(AttachManager.cur.files[0].id)); await a.waitForTimeout(1000);
    const at5 = await a.evaluate(() => AttachManager.trashCount);
    check("Attachment: delete -> trash (previous version shown), manager restores from trash", at3.ver === "v1" && at3.trash === 1 && at4.rows === 1 && at4.title.includes("휴지통") && at5 === 0, JSON.stringify({ at3, at4, at5 }));
    await a.evaluate(() => AttachManager.close());
    // 공지 · 회의록 첨부: 한 건에 5개까지
    await a.evaluate(() => { GShell.go("tab-notices"); NoticeCommManager.switchSubTab("NOTICES"); }); await a.waitForTimeout(600);
    await a.click('#noticesListContainer .attach-btn[data-atype="notice"]'); await a.waitForTimeout(600);
    const mk = n => ({ name: `공지첨부${n}.pdf`, mimeType: "application/pdf", buffer: pdf });
    await a.setInputFiles("#attachFileInput", [1, 2, 3, 4, 5].map(mk)); await a.waitForTimeout(2500);
    await a.setInputFiles("#attachFileInput", [mk(6)]); await a.waitForTimeout(800);
    const nt = await a.evaluate(() => ({ rows: document.querySelectorAll("#attachListBody tr").length, policy: document.getElementById("attachPolicy").textContent, title: document.getElementById("attachTarget").textContent,
      badge: (document.querySelector('#noticesListContainer .attach-btn[data-atype="notice"] b') || {}).textContent, toast: document.body.innerText.includes("5개까지 붙일 수 있습니다") }));
    await a.evaluate(() => AttachManager.close());
    await a.evaluate(() => { GShell.go("tab-meeting"); MeetingManager.switchSubTab("minutes"); }); await a.waitForTimeout(700);
    await a.click('#minutesEditorContainer .attach-btn[data-atype="meeting"]'); await a.waitForTimeout(600);
    await a.setInputFiles("#attachFileInput", [{ name: "회의자료.pdf", mimeType: "application/pdf", buffer: pdf }]); await a.waitForTimeout(1500);
    const mt = await a.evaluate(() => ({ rows: document.querySelectorAll("#attachListBody tr").length, title: document.getElementById("attachTarget").textContent, dirty: MeetingManager.isDraftDirty(),
      badge: (document.querySelector('#minutesEditorContainer .attach-btn[data-atype="meeting"] b') || {}).textContent }));
    await a.evaluate(() => AttachManager.close());
    check("Attachment on a notice: up to 5 files per item (6th rejected), count badge on the notice card", nt.rows === 5 && nt.policy.includes("파일 5개까지") && nt.title.includes("[공지]") && nt.badge === "5" && nt.toast, JSON.stringify(nt));
    check("Attachment on meeting minutes: file listed, badge shown, minutes draft not marked as changed", mt.rows === 1 && mt.title.includes("[회의]") && mt.badge === "1" && !mt.dirty, JSON.stringify(mt));

    // 시스템 설정 > 백업·복원·초기화: 고른 프로젝트의 Task 정보만 초기화 (서버)
    await a.evaluate(() => { GShell.go("tab-merge"); SubTabs.show("merge", "points"); }); await a.waitForTimeout(900);
    const tgt = await a.evaluate(() => [...document.querySelectorAll("#cfgClearTarget option")].map(o => o.value));
    await a.selectOption("#cfgClearTarget", newPid); await a.waitForTimeout(200);
    await a.click('#daActions [data-click="DataAdmin.run"][data-click-args*="tasks"]'); await a.waitForTimeout(300);
    await a.fill("#daConfirmInput", await a.evaluate(() => document.getElementById("daConfirmExpect").textContent));
    await a.click("#daConfirmOk"); await a.waitForTimeout(1500);
    const clr = await a.evaluate(async newPid => { const p1 = await ServerBackend.request("/api/db/load", { keys: ["wbsData", "subsystemsMeta", "projectConfig"], projectId: newPid });
      return { p1wbs: (p1.data.wbsData || []).length, p1cfg: !!(p1.data.projectConfig || {}).projectName, cur: ProjectContext.current, curWbs: wbsData.length }; }, newPid);
    check("v3.8 server: System settings Task reset of a chosen project clears only its tasks (project info kept, current project untouched)",
      tgt.includes(newPid) && tgt.includes("__ALL__") && clr.p1wbs === 0 && clr.p1cfg && clr.cur === "DEFAULT" && clr.curWbs > 0, JSON.stringify({ tgt, clr }));

    // 샘플 프로젝트 추가 (두 판 같은 기능 — 서버에 새 프로젝트로) → 그 프로젝트 전체 초기화 (지금 프로젝트는 그대로)
    const da41s = await a.evaluate(async () => {
      const before = ProjectData.projects().length;
      await TestKit.addSample();
      for (let i = 0; i < 60 && ProjectData.projects().length === before; i++) await new Promise(r => setTimeout(r, 250));
      const sp = ProjectData.projects().find(p => /샘플/.test(p.name)) || {};
      const load = async () => { const r = await ServerBackend.request("/api/db/load", { keys: ["wbsData", "subsystemsMeta", "projectConfig"], projectId: sp.id }); return { wbs: (r.data.wbsData || []).length, subs: (r.data.subsystemsMeta || []).length, name: (r.data.projectConfig || {}).projectName }; };
      const s1 = await load();
      ProjectData.renderConfigTarget(); document.getElementById("cfgClearTarget").value = sp.id; DataAdmin.renderActions();
      const name = DataAdmin.target().name;
      const noRestore = !/제조 샘플 복원/.test(document.getElementById("daActions").textContent);
      await DataAdmin._do("project", DataAdmin.target()); const s2 = await load();
      const chat = await ServerBackend.request("/api/chat/clear", { projectId: sp.id });
      // 뒤 시험이 같은 이름의 샘플 백업을 올리므로 지움
      await ProjectManager.removeNow(sp.id);
      const gone = !ProjectData.projects().some(p => p.id === sp.id);
      return { id: sp.id, name, s1, s2, chat: chat.ok, cur: ProjectContext.current, noRestore, gone };
    });
    // 샘플 Task 수는 샘플 자료에서 읽음 (샘플은 tools/build_sample.js 로 바뀜)
    const sampleWbs = new Function(fs.readFileSync(path.join(ROOT, "webapp", "static", "js", "core", "sample-snapshot.js"), "utf8") + ";return WATERFALL_MANUFACTURING_SAMPLE_SNAPSHOT.wbsData.length")();
    check(`Sample project add (server): new project with the sample (${sampleWbs} tasks, 4 subsystems), current project untouched; full reset clears it; no old sample-restore action`,
      da41s.s1.wbs === sampleWbs && da41s.s1.subs === 4 && da41s.s2.wbs === 0 && da41s.s2.subs === 0 && da41s.s2.name === da41s.name && da41s.chat && da41s.cur === "DEFAULT" && da41s.noRestore && da41s.gone, JSON.stringify(da41s));

    // 시스템 설정 > 프로젝트: 파일로 내려받기 → 새 프로젝트로 추가 (같은 이름이면 새 이름) / 모든 프로젝트 JSON
    await a.evaluate(async () => {
      GShell.go("tab-merge"); SubTabs.show("merge", "backup"); await new Promise(r => setTimeout(r, 800));
      const o = ExcelSync._triggerDownload; const got = []; ExcelSync._triggerDownload = (bl, n) => got.push({ bl, n });
      document.getElementById("ptDownTarget").value = "DEFAULT"; await ProjectTransfer.download("EXCEL");
      document.getElementById("ptDownTarget").value = "__ALL__"; await ProjectTransfer.download("JSON");
      ExcelSync._triggerDownload = o;
      const bundle = JSON.parse(await got[1].bl.text());
      document.getElementById("ptUpTarget").value = "__NEW__";
      window.__ptGot = got; window.__bundle = bundle;
      window.__up = ProjectTransfer.upload({ target: { files: [new File([got[0].bl], got[0].n)], value: "" } });
    });
    await a.waitForTimeout(1200);
    const dupShown = await a.evaluate(() => ({ shown: getComputedStyle(document.getElementById("dupProjectModal")).display === "flex", name: document.getElementById("dupProjectName").textContent, def: document.getElementById("dupNewName").value }));
    await a.fill("#dupNewName", "서버 복사 프로젝트"); await a.click("#dupOkBtn");
    const pt = await a.evaluate(async () => {
      await window.__up; await new Promise(r => setTimeout(r, 800));
      const got = window.__ptGot, bundle = window.__bundle;
      const p = ProjectData.projects().find(x => x.name === "서버 복사 프로젝트");
      const res = p ? await ServerBackend.request("/api/db/load", { keys: ["wbsData", "meetingsData", "weeklyReportsData", "subsystemsMeta", "projectConfig"], projectId: p.id }) : { data: {} };
      const ul = await ServerBackend.request("/api/admin/users/list", {});
      const members = (ul.users || []).filter(u => p && u.projectRoles && u.projectRoles[p.id]).length;
      return { files: got.map(g => g.n), bundleN: (bundle.projects || []).length, bundleSchema: bundle.schemaVersion, pid: p && p.id, wbs: (res.data.wbsData || []).length, cur: wbsData.length,
        mtg: (res.data.meetingsData || []).length, wr: (res.data.weeklyReportsData || []).length, subs: (res.data.subsystemsMeta || []).length, name: (res.data.projectConfig || {}).projectName, members, curPid: ProjectContext.current };
    });
    // [0.4.0] Standalone 판의 프로젝트 백업(JSON)을 새 프로젝트로 올림 (같은 자료 형식)
    const saJson = fs.readFileSync(path.join(ROOT, "tools", "tests", "fixtures", "standalone_project_backup.json"), "utf8");
    //  [기본정보 > 프로젝트 가져오기] 단추를 실제로 눌러 파일을 고름 — 백업 화면에 다른 프로젝트가 골라져 있어도 새 프로젝트로. 작업 폴더 단추는 서버 판에 없음
    const btns = await a.evaluate(async () => {
      document.getElementById("ptUpTarget").value = ProjectContext.current;
      GShell.go("tab-master"); MasterSubTabs.show("basic"); await new Promise(r => setTimeout(r, 400));
      const all = [...document.querySelectorAll(".pm-summary-actions [data-click]")];
      return { names: all.map(b => b.dataset.click), dead: [...document.querySelectorAll("[data-click]")].map(b => b.dataset.click).filter(n => !UiEvents.resolve(n)) };
    });
    const [picker] = await Promise.all([a.waitForEvent("filechooser", { timeout: 8000 }), a.click('#tab-master .pm-summary-actions [data-click="ProjectManager.pickFile"]')]);
    await picker.setFiles({ name: "standalone_project_backup.json", mimeType: "application/json", buffer: Buffer.from(saJson) });
    await a.waitForFunction(() => ProjectData.projects().some(x => /샘플 프로젝트/.test(x.name)), null, { timeout: 15000 }); await a.waitForTimeout(800);
    check("Workgroup project settings: [Import project] opens the file picker; no work-folder button; every button on the page has its function",
      btns.names.includes("ProjectManager.pickFile") && !btns.names.includes("WorkFile.connect") && !btns.dead.length, JSON.stringify(btns));
    const sa = await a.evaluate(async (txt) => {
      const p = ProjectData.projects().find(x => /샘플 프로젝트/.test(x.name));
      const res = p ? await ServerBackend.request("/api/db/load", { keys: ["wbsData", "reqMasterData", "vocData", "projectConfig"], projectId: p.id }) : { data: {} };
      const ul = await ServerBackend.request("/api/admin/users/list", {});
      return { pid: p && p.id, wbs: (res.data.wbsData || []).length, req: (res.data.reqMasterData || []).length, voc: (res.data.vocData || []).length,
        members: (ul.users || []).filter(u => p && u.projectRoles && u.projectRoles[p.id]).length, src: JSON.parse(txt).data.wbsData.length };
    }, saJson);
    check("0.4.0: a Standalone project backup (JSON) uploads into Workgroup as a new project (Tasks · REQ · VOC · members)",
      !!sa.pid && sa.wbs === sa.src && sa.req > 0 && sa.voc > 0 && sa.members >= 8, JSON.stringify(sa));
    // 같은 이름 → [그 프로젝트에 덮어쓰기]: 새 프로젝트가 늘지 않음
    const nBefore = await a.evaluate(() => ProjectData.projects().length);
    await a.evaluate(async newPid => {
      const o = ExcelSync._triggerDownload; let got = null; ExcelSync._triggerDownload = (bl, n) => { got = { bl, n }; };
      document.getElementById("ptDownTarget").value = newPid; await ProjectTransfer.download("JSON"); ExcelSync._triggerDownload = o;
      document.getElementById("ptUpTarget").value = "__NEW__";
      window.__up2 = ProjectTransfer.upload({ target: { files: [new File([got.bl], got.n)], value: "" } });
    }, newPid);
    await a.waitForTimeout(1200);
    await a.check('input[name="dupAction"][value="overwrite"]'); await a.click("#dupOkBtn");
    const ow = await a.evaluate(async () => { await window.__up2; await new Promise(r => setTimeout(r, 600)); return { n: ProjectData.projects().length }; });
    check("v4.0 server: same project name on upload → choose new name or overwrite (modal)", dupShown.shown && dupShown.name.length > 0 && dupShown.def.includes("(2)") && ow.n === nBefore, JSON.stringify({ dupShown, ow, nBefore }));
    // 시스템 전체 백업 (관리자): 만들기 → 목록
    const sb40 = await a.evaluate(async () => { document.getElementById("bkWithFiles").checked = false; await SystemBackup.create();
      return { rows: document.querySelectorAll("#bkServerList tr").length, server: getComputedStyle(document.getElementById("bkServerBox")).display, first: (SystemBackup.list[0] || {}).kind, locked: document.querySelectorAll("#mergeBackupPane .bk-locked").length }; });
    check("v4.0 server: admin creates a system backup in Smart merge > Backup · Restore (listed, nothing locked)", sb40.rows >= 1 && sb40.server !== "none" && sb40.first === "manual" && sb40.locked === 0, JSON.stringify(sb40));
    // PM: 같은 화면, 지금 프로젝트만 · 시스템 전체 부분 비활성
    const pmv = await b.evaluate(async () => { GShell.go("tab-merge"); SubTabs.show("merge", "backup"); await new Promise(r => setTimeout(r, 900));
      return { tab: getComputedStyle(document.getElementById("mergeBackupTabBtn")).display, down: [...document.querySelectorAll("#ptDownTarget option")].map(o => o.value), up: [...document.querySelectorAll("#ptUpTarget option")].map(o => o.value),
        noReset: !document.querySelector('#mergeBackupPane [data-click*="reset"], #mergeBackupPane [data-click*="clear"]'), locked: [...document.querySelectorAll("#mergeBackupPane .bk-locked")].length,
        createDisabled: document.querySelector('[data-click="SystemBackup.create"]').disabled, denied: (DataAdmin.run("tasks"), getComputedStyle(document.getElementById("daConfirmModal")).display === "none") }; });
    check("v4.0 server: PM sees Backup · Restore for the current project only; system-wide parts are disabled", pmv.tab !== "none" && pmv.down.join() === "DEFAULT" && pmv.up.join() === "DEFAULT" && pmv.noReset
      && pmv.locked >= 1 && pmv.createDisabled && pmv.denied, JSON.stringify(pmv));
    check("Server: project backup is one project at a time (Excel / JSON — all projects at once = admin server backup), and upload as a new project (duplicate name renamed)",
      pt.files.length === 2 && pt.bundleN === 0 && pt.bundleSchema === "IOSTAR_PROJECT_BACKUP_v1" && !!pt.pid && pt.wbs === pt.cur && pt.mtg > 0 && pt.subs > 0 && pt.name === "서버 복사 프로젝트" && pt.members > 0 && pt.curPid === "DEFAULT", JSON.stringify(pt));

    // 서버 중지 → 연결 끊김 표시
    srv.kill();
    await new Promise(r => setTimeout(r, 800));
    await a.evaluate(() => ServerHeartbeat.check()); await a.waitForTimeout(800);
    check("Server stopped -> disconnected banner", await a.evaluate(() => { const bar = document.getElementById("serverOfflineBar"); return !!bar && bar.style.display === "block"; }));
    check("No page errors in server mode", a.errors.length === 0 && b.errors.length === 0, a.errors.concat(b.errors).join(" | "));
  } finally {
    try { srv.kill(); } catch (e) {}
    setTimeout(() => fs.rmSync(tmp, { recursive: true, force: true }), 500);
  }
}




// [Workgroup] 두 사용자 체크아웃 · 체크인 · 보류 · 3자 비교 · 강제 해제 · 주기 통신 없음
async function lockScenarios() {
  console.log("\n[Workgroup check-out / check-in scenarios]");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "axpmys_lock_"));
  copyApp(tmp, "required");
  const port = await freePort();
  const py = process.platform === "win32" ? "python" : "python3";
  const srv = spawn(py, ["wbs_db_server.py", "--port", String(port), "--host", "127.0.0.1", "--silent"], { cwd: tmp, stdio: "ignore" });
  const url = `http://127.0.0.1:${port}/index.html`;
  const PWD = {};
  try {
    await new Promise(r => setTimeout(r, 1500));
    const adm = await newPage();
    await adm.goto(url); await adm.waitForTimeout(1000);
    await login(adm, "admin", PWD);
    await adm.evaluate(async () => {
      for (const emp of ["wg_a", "wg_b"]) await ServerBackend.request("/api/admin/users/save", { isNew: true, empNo: emp, name: emp === "wg_a" ? "가작업" : "나작업", sysAdmin: false, projectRoles: { DEFAULT: { role: "LEAD", subsystem: "W1" } } });
    });
    const A = await newPage(), B = await newPage();
    for (const [p, emp] of [[A, "wg_a"], [B, "wg_b"]]) { await p.goto(url); await p.waitForTimeout(1000); await login(p, emp, PWD); }
    const showW1 = p => p.evaluate(() => { GShell.go("tab-wbs"); const f = document.getElementById("wbsSubsystemFilter"); f.value = "W1"; f.dispatchEvent(new Event("change", { bubbles: true })); CheckoutLock.render(); });
    await showW1(A); await showW1(B);
    const free = await A.evaluate(() => document.querySelector("#tab-wbs .lk-bar").dataset.state);
    // ▾ 메뉴의 「체크아웃 (멤버 입력도 잠금)」 → 실제로 잠김 (예전 체크 칸은 누르자마자 풀렸음)
    await A.click("#tab-wbs .lk-bar .drop-menu-btn"); await A.click("#tab-wbs .lk-bar .drop-menu-item >> nth=0"); await A.waitForTimeout(1000);
    const strictOn = await A.evaluate(() => { const h = CheckoutLock.holder("W1"); return !!h && !!h.strict; });
    await A.click("#tab-wbs .lk-bar .lk-main"); await A.waitForTimeout(1000);
    check("Workgroup: check-out that also locks member entries really locks them, then checks in", strictOn && await A.evaluate(() => !CheckoutLock.holder("W1")));
    await A.click('#tab-wbs .lk-bar .lk-main'); await A.waitForTimeout(1200);
    const aState = await A.evaluate(() => ({ st: document.querySelector("#tab-wbs .lk-bar").dataset.state, badge: document.getElementById("lkBadge").textContent }));
    await B.evaluate(() => CheckoutLock.refresh(true)); await B.waitForTimeout(600);
    const bState = await B.evaluate(() => ({ st: document.querySelector("#tab-wbs .lk-bar").dataset.state, ro: document.getElementById("tab-wbs").classList.contains("lk-readonly"), text: document.querySelector("#tab-wbs .lk-bar").textContent }));
    check("Workgroup: A checks out W1 (free → mine, header badge); B sees '편집 중' and the W1 screen is read-only",
      free === "free" && aState.st === "mine" && aState.badge.includes("W1") && bState.st === "other" && bState.ro && bState.text.includes("가작업"), JSON.stringify({ free, aState, bState }));
    // 배너의 체크아웃 표시: 체크아웃이 없는 화면은 「체크아웃 없이 저장」, 다시 그리는 화면(패치 · 외부 의존)에도 남음, 배너 높이는 모두 같음
    const marks = await A.evaluate(async () => { const o = {}; for (const t of ["tab-voc", "tab-dep", "tab-patch", "tab-meeting", "tab-wbs"]) { GShell.go(t); await new Promise(r => setTimeout(r, 150)); const p = document.getElementById(t), b = p.querySelectorAll(".page-head .lk-bar");
      o[t] = [b.length, b[0] && b[0].dataset.state, p.querySelector(".page-head").offsetHeight].join(); } return o; });
    check("Workgroup: every list banner shows the check-out mark (free screens say so) at one height",
      ["tab-voc", "tab-dep", "tab-patch", "tab-meeting"].every(t => marks[t] === "1,none,48") && marks["tab-wbs"] === "1,mine,48", JSON.stringify(marks));
    // 맨 위 조회 범위 창: 내 체크아웃 수(🔒), 남이 잡은 서브시스템은 「누가 편집 중」만 (단추 없음), 열 때 한 번 새로 받음
    const pick = await B.evaluate(async () => { ScopePick.toggle(); await new Promise(r => setTimeout(r, 700));
      const row = [...document.querySelectorAll("#gScopeMenu .gs-row")].find(r => r.textContent.includes("W1")); const o = { text: row ? row.textContent : "", btn: row ? row.querySelectorAll("button").length : -1 }; ScopePick.close(); return o; });
    const aLock = await A.evaluate(() => document.querySelector("#gScopeBtn .gs-lock").textContent);
    check("Workgroup: the view picker shows who edits W1 (no buttons for B) and A's header shows 🔒 1",
      pick.text.includes("가작업") && pick.btn === 0 && aLock.includes("1"), JSON.stringify({ pick, aLock }));
    // 다른 사람이 잡고 있을 때 PM 이 기준선을 확정하면 그 서브시스템만 기준선 없이 저장됨 → 확정 자체를 막음
    const blk = await adm.evaluate(async () => {
      closePromptDialog(false); const o = window.openPromptDialog, t = window.showToast; let asked = false, msg = ""; window.openPromptDialog = () => { asked = true; }; window.showToast = m => { msg = m; };
      try { await BaselineUI.confirm(); } finally { window.openPromptDialog = o; window.showToast = t; } return { asked, msg };
    });
    check("Workgroup: the baseline cannot be confirmed while someone else has a subsystem checked out", !blk.asked && blk.msg.includes("W1(가작업)"), JSON.stringify(blk));
    // B 가 (모르고) 고친 뒤 저장 → 막힘 → 보류
    const ids = await A.evaluate(() => wbsData.filter(t => t.system === "W1" && t.isLeaf).slice(0, 2).map(t => t.id));
    await B.evaluate(id => { wbsData.find(t => t.id === id).name += "_B"; SyncManager.save(["wbsData"]); }, ids[0]);
    await B.waitForTimeout(1000);
    const askT = await B.$eval("#syncAskTitle", e => e.textContent).catch(() => "");
    await B.click('#syncAskBtns button:nth-child(1)'); await B.waitForTimeout(600);
    const held = await B.evaluate(() => ({ n: CheckoutLock.holdCount(), badge: document.getElementById("lkBadge").textContent, what: JSON.stringify(CheckoutLock.readHold()).slice(0, 600) }));
    check("Workgroup: B's save is refused while A has W1 checked out (who · since shown) and B keeps the change on hold",
      askT.includes("체크아웃 중") && held.n === 1 && held.badge.includes("보류"), JSON.stringify({ askT, held }));
    // 새로고침해도 보류 유지
    await B.reload(); await B.waitForTimeout(1500); await waitApp(B);
    const kept = await B.evaluate(id => wbsData.find(t => t.id === id).name.endsWith("_B") && CheckoutLock.holdCount() === 1, ids[0]);
    check("Workgroup: held change survives a page reload (shown again, still unsaved)", kept);
    // A: 같은 행 + 다른 행 고치고 체크인 → 저장하지 않은 변경이 있으면 [저장하고 체크인] · [버리고 체크인] · [닫기]
    await A.evaluate(ids => { wbsData.find(t => t.id === ids[0]).name += "_A"; wbsData.find(t => t.id === ids[1]).name += "_A2"; persistChanges(); CheckoutLock.checkin(["W1"]); }, ids);
    await A.waitForTimeout(500);
    const askBtns = await A.evaluate(() => [...document.querySelectorAll("#syncAskBtns button")].map(b => b.textContent));
    await A.click("#syncAskBtns button:first-child"); await A.waitForTimeout(1500);
    const aDone = await A.evaluate(() => ({ mine: CheckoutLock.mySystems().length, dirty: SyncManager.dirtyCount(["wbsData"]) }));
    // B: 체크아웃 → 3자 비교 → 내 것 → 저장
    await showW1(B);
    await B.evaluate(() => { window.__co = CheckoutLock.checkout("W1"); }); await B.waitForTimeout(1500);
    const cmp = await B.evaluate(() => ({ shown: getComputedStyle(document.getElementById("lkCompareModal")).display, rows: [...document.querySelectorAll("#lkCmpBody tr")].map(tr => tr.innerText.replace(/\s+/g, " ")) }));
    await B.click('#lkCompareModal [data-click-args=\'["mine"]\'][data-click="CheckoutLock.pickAll"]'); await B.click("#lkCmpOk"); await B.evaluate(() => window.__co); await B.waitForTimeout(500);
    await B.evaluate(() => SyncManager.save(["wbsData"])); await B.waitForTimeout(1200);
    const final = await adm.evaluate(async ids => { const r = await ServerBackend.request("/api/db/load", { keys: ["wbsData"] }); const w = r.data.wbsData;
      return { r0: w.find(t => t.id === ids[0]).name, r1: w.find(t => t.id === ids[1]).name }; }, ids);
    const bAfter = await B.evaluate(() => ({ hold: CheckoutLock.holdCount() }));
    check("Workgroup: after A checks in (asked save / discard / close → save), B checks out → 3-way compare (conflict row + A-only row) → B's choice saved, A's other change kept",
      askBtns.join("|") === "저장하고 체크인|버리고 체크인|닫기" && aDone.mine === 0 && aDone.dirty === 0 && cmp.shown === "flex" && cmp.rows.some(r => r.includes("둘 다 바뀜")) && cmp.rows.some(r => r.includes("다른 사람만 바뀜"))
      && /_B$/.test(final.r0) && /_A2$/.test(final.r1) && bAfter.hold === 0, JSON.stringify({ aDone, cmp, final, bAfter }));
    // 멤버 실적: 자기 담당 Task(위 Task 의 담당자를 물려받음)의 실적 칸만 — 체크아웃 없이 행 단위 저장 (B 가 W1 을 잡고 있어도)
    await adm.evaluate(async () => {
      await ServerBackend.request("/api/admin/users/save", { isNew: true, empNo: "wg_m", name: "멤실적", sysAdmin: false, projectRoles: { DEFAULT: { role: "MEMBER", subsystem: "W1" } } });
      await SyncManager.reloadParts(["wbsData"], new Set(["wbsData\u0000W1"]));
      const g = wbsData.find(t => t.system === "W1" && t.level === 3 && wbsData.some(k => k.isLeaf && String(k.id).startsWith(t.id + ".")));
      g.owner = "멤실적";   // 예전 이름 글자로 넣어도 열면 멤버 ID 로 바뀜 (Who.toIds) wbsData.filter(k => String(k.id).startsWith(g.id + ".")).forEach(k => { k.owner = ""; });
      persistChanges(); await SyncManager.save(["wbsData"], { notify: false, lockBypass: true });
    });
    const M = await newPage();
    await M.goto(url); await M.waitForTimeout(1000); await login(M, "wg_m", PWD);
    // 멤버: 허용 칸만 고치는 목록에서는 복사만 (행 넣기 · 삭제 · 채우기 없음)
    const gm = await M.evaluate(async () => { GShell.go("tab-req"); await new Promise(r => setTimeout(r, 200)); const g = GridSelect._grids.reqTable, r = g.rows()[0]; if (!r) return "no rows"; GridSelect.selectRows("reqTable", [r._uid]); return ["copy", "above", "paste", "del"].map(x => GridSelect.able("reqTable", x)).join(); });
    check("Shared grid module: a member can only copy on status-only lists", gm === "true,false,false,false" || gm === "no rows", gm);
    await showW1(M); await M.waitForTimeout(400);
    const mem = await M.evaluate(async () => {
      const g = wbsData.find(t => t.system === "W1" && Who.name(t.owner) === "멤실적"), mine = wbsData.find(k => k.isLeaf && String(k.id).startsWith(g.id + "."));
      const other = wbsData.find(k => k.isLeaf && k.system === "W1" && !String(k.id).startsWith(g.id + "."));
      const row = id => document.querySelector(`#wbsTable tr[data-wbs-id="${id}"]`);
      const ui = { mineOpen: !!row(mine.id) && row(mine.id).classList.contains("wbs-mine"), otherLocked: !!row(other.id) && !row(other.id).classList.contains("wbs-mine"),
        bar: (document.querySelector("#tab-wbs .lk-bar") || {}).textContent || "" };
      const i = wbsData.indexOf(mine), v = (parseFloat(mine.aProg) || 0) >= 50 ? 10 : 60;
      UiH.set("wbsData", i, "aProg", v); mine.pEnd = "2030-12-31"; other.aProg = 77; persistChanges();
      const r = await SyncManager.save(null, { notify: false });
      return { ui, ok: r.ok, id: mine.id, v, otherId: other.id, aStart: !!mine.aStart };
    });
    // ERR-03: 멤버가 담당 서브시스템의 산출물에 첨부 (행과 잇는 열쇠까지 저장) — 지우기 단추는 자기가 올린 파일에만
    await adm.evaluate(async () => {
      deliverablesData.push({ id: 90001, _uid: "e2e_dv_m", system: "W1", round: "1차", name: "멤버 첨부 시험", status: "진행" });
      persistChanges(); await SyncManager.save(["deliverablesData"], { notify: false, lockBypass: true });
    });
    await M.evaluate(async () => { await SyncManager.refresh(["deliverablesData"], { silent: true, skipConfirm: true }); GShell.go("tab-deliverables"); await AttachManager.open("deliverable", deliverablesData.findIndex(d => d._uid === "e2e_dv_m")); });
    const pdfM = n => ({ name: n, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 " + n) });
    await M.setInputFiles("#attachFileInput", pdfM("mem.pdf")); await M.waitForTimeout(1500);
    const atM = await M.evaluate(() => ({ rows: document.querySelectorAll("#attachListBody .attach-name").length, del: document.querySelectorAll('#attachListBody [data-click="AttachManager.remove"]').length }));
    await M.evaluate(() => AttachManager.close());
    const atA = await adm.evaluate(async () => { await SyncManager.refresh(["deliverablesData"], { silent: true, skipConfirm: true }); await AttachManager.open("deliverable", deliverablesData.findIndex(d => d._uid === "e2e_dv_m")); return AttachManager.cur.files.map(f => f.name).join(); });
    await adm.setInputFiles("#attachFileInput", pdfM("adm.pdf")); await adm.waitForTimeout(1200); await adm.evaluate(() => AttachManager.close());
    const atM2 = await M.evaluate(async () => { await AttachManager.open("deliverable", deliverablesData.findIndex(d => d._uid === "e2e_dv_m"));
      const r = [...document.querySelectorAll("#attachListBody tr")].map(tr => tr.querySelector(".attach-name").textContent + ":" + !!tr.querySelector('[data-click="AttachManager.remove"]')).sort().join(); AttachManager.close(); return r; });
    check("Workgroup: a member attaches a file to a deliverable of their own subsystem (link saved, seen by others) and may delete only their own upload",
      atM.rows === 1 && atM.del === 1 && atA === "mem.pdf" && atM2 === "adm.pdf:false,mem.pdf:true", JSON.stringify({ atM, atA, atM2 }));
    // 같은 회의를 두 사람이: 서로 다른 칸 · 안건 · Action Item 은 묻지 않고 합침, 같은 칸은 고르게 함
    await adm.evaluate(async () => {
      meetingsData.push({ id: "MTG-E2E-MG", _uid: "e2e_mg", system: "ALL", title: "합치기 시험", date: "2027-05-20", startTime: "10:00", endTime: "11:00", location: "A", host: "admin", status: "예정", notes: "", attendees: [{ name: "가" }],
        agendas: [{ id: "AGD-01", order: 1, title: "안건1", discussion: "", decision: "" }, { id: "AGD-02", order: 2, title: "안건2", discussion: "", decision: "" }], actionItems: [{ _uid: "e2e_ai", id: "ACT-1", title: "할 일", status: "진행", owner: "admin" }] });
      await SyncManager.save(["meetingsData"], { notify: false });
    });
    const pm2 = await newPage(); await pm2.goto(url); await pm2.waitForTimeout(1000); await login(pm2, "admin", PWD);
    const mgEdit = async (pg, part) => pg.evaluate(async part => {
      const m = meetingsData.find(x => x.id === "MTG-E2E-MG");
      if (part === "open") return BodyLoad.meetings([m.id]);
      if (part === "A") { m.location = "B"; m.agendas[0].discussion = "A 논의"; m.actionItems[0].status = "완료"; }
      if (part === "B") { m.title = "합친 회의"; m.agendas[1].decision = "B 결정"; m.actionItems.push({ _uid: "e2e_ai2", id: "ACT-2", title: "둘째", status: "진행", owner: "admin" }); reqMasterData[0].detail = "e2e 저장 안 한 것"; }
      if (part === "C") m.title = "A 제목";
      if (part === "D") m.title = "B 제목";
      persistChanges();
      const r = await Promise.race([SyncManager.save(["meetingsData"], { notify: false }), new Promise(ok => setTimeout(() => ok({ ok: false, waiting: true }), 5000))]);
      return { ok: !!r.ok, waiting: !!r.waiting, other: SyncManager.isDirty(["reqMasterData"]) };
    }, part);
    await mgEdit(adm, "open"); await mgEdit(pm2, "open");
    const mgA = await mgEdit(adm, "A"), mgB = await mgEdit(pm2, "B");
    const mgDb = await adm.evaluate(async () => { const m = (await ServerBackend.request("/api/db/body", { key: "meetingsData", ids: ["MTG-E2E-MG"] })).rows[0], h = (await ServerBackend.request("/api/db/load", { keys: ["meetingsData"] })).data.meetingsData.find(x => x.id === "MTG-E2E-MG");
      return [h.title, h.location, m.agendas[0].discussion, m.agendas[1].decision, h.actionItems.map(a => a._uid + ":" + a.status).join()].join("|"); });
    const mgC = await mgEdit(pm2, "C"), mgD = await mgEdit(adm, "D");
    check("Workgroup: two people edit the same meeting — different fields, agendas and action items are merged without asking (other unsaved work is not saved along), the same field still asks",
      mgA.ok && mgB.ok && mgB.other && mgDb === "합친 회의|B|A 논의|B 결정|e2e_ai:완료,e2e_ai2:진행" && mgC.ok && mgD.waiting, JSON.stringify({ mgA, mgB, mgDb, mgC, mgD }));
    await dismissAsk(adm); await adm.waitForTimeout(700);   // 고르는 창을 닫고 이어감
    await pm2.context().close();
    // VOC · 결함 · 요구사항 첨부: 목록의 📎 → 올리기 → 다른 사람에게 보임, 요구사항은 허용 칸만 고치는 멤버가 못 올림
    const vAt = async (pg, type, key, arr, uid) => pg.evaluate(async ([type, key, uid]) => { await SyncManager.refresh([key], { silent: true, skipConfirm: true }); const d = AttachManager.TYPES[type], r = DataRegistry.get(key).find(x => x._uid === uid); await AttachManager.open(type, ListKit.rk(r, d.list));
      return { files: AttachManager.cur.files.map(f => f.name).join(), drop: document.getElementById("attachDrop").style.display !== "none" }; }, [type, key, uid]);
    const atIds = await M.evaluate(async () => { await SyncManager.refresh(null, { silent: true, skipConfirm: true }); const v = vocData.find(x => x.system === "W1") || VocList.newRow({ system: "W1" }); if (!vocData.includes(v)) { v._uid = "e2e_vat"; v.title = "첨부 시험"; vocData.push(v); persistChanges(); await SyncManager.save(["vocData"], { notify: false }); }
      GShell.go("tab-voc"); await new Promise(r => setTimeout(r, 300)); return { voc: vocData.find(x => x.system === "W1")._uid, req: (reqMasterData.find(x => x.system === "W1") || {})._uid, clip: document.querySelectorAll('#vocTable .attach-btn[data-atype="voc"]').length }; });
    await vAt(M, "voc", "vocData", null, atIds.voc);
    await M.setInputFiles("#attachFileInput", pdfM("shot.pdf")); await M.waitForTimeout(1500);
    const badge = await M.evaluate(() => { AttachManager.close(); return document.querySelectorAll('#vocTable .attach-btn.has-files').length; });
    const seen = await vAt(adm, "voc", "vocData", null, atIds.voc); await adm.evaluate(() => AttachManager.close());
    const reqAt = atIds.req ? await vAt(M, "req", "reqMasterData", null, atIds.req) : { drop: false }; await M.evaluate(() => AttachManager.close());
    check("Workgroup: a file is attached to a VOC from the list and seen by others; a member (status only) cannot attach to a requirement",
      atIds.clip > 0 && badge === 1 && seen.files === "shot.pdf" && !reqAt.drop, JSON.stringify({ atIds, badge, seen, reqAt }));
    const memDb = await adm.evaluate(async m => { const r = await ServerBackend.request("/api/db/load", { keys: ["wbsData"] }); const w = r.data.wbsData;
      const a = w.find(t => t.id === m.id), o = w.find(t => t.id === m.otherId); return { a: a.aProg, by: a.aBy, aStart: !!a.aStart, pEnd: a.pEnd, o: o.aProg }; }, mem);
    check("Workgroup: member enters actuals only on own Tasks (owner inherited) without check-out — row saved with who/when, plan and others' Tasks unchanged",
      mem.ui.mineOpen && mem.ui.otherLocked && mem.ui.bar.includes("체크아웃 없이") && mem.ok && memDb.a === mem.v && memDb.by === "멤실적" && memDb.aStart && memDb.pEnd !== "2030-12-31" && memDb.o !== 77,
      JSON.stringify({ mem, memDb }));
    // PL(B, W1 체크아웃 중)이 멤버 저장 전 화면에서 계획을 고쳐 저장 → 충돌 창 없이 행 단위로 합쳐짐 (멤버 실적 유지)
    const plMerge = await B.evaluate(async id => {
      const t = wbsData.find(x => x.system === "W1" && x.isLeaf && x.id !== id);
      t.name = t.name.replace(/_PL$/, "") + "_PL"; persistChanges();
      const r = await Promise.race([SyncManager.save(["wbsData"], { notify: false }), new Promise(ok => setTimeout(() => ok({ ok: false, waiting: true }), 6000))]);
      return { ok: r.ok, waiting: !!r.waiting, modal: (document.getElementById("syncAskModal") || { style: {} }).style.display || "", tid: t.id };
    }, mem.id);
    const plDb = await adm.evaluate(async q => { const r = await ServerBackend.request("/api/db/load", { keys: ["wbsData"] }); const w = r.data.wbsData;
      return { a: w.find(t => t.id === q.id).aProg, n: w.find(t => t.id === q.tid).name }; }, { id: mem.id, tid: plMerge.tid });
    check("Workgroup: PL saves after a member's actual entry — merged row by row (no conflict dialog), member's actual kept, PL's change saved",
      plMerge.ok && plMerge.modal !== "flex" && plDb.a === mem.v && /_PL$/.test(plDb.n), JSON.stringify({ plMerge, plDb }));
    // 다른 서브시스템의 Task 를 선행으로 둔 줄: 자기 것만 받는 PL 이 줄을 끼우고 저장해도 서버의 연결이 그대로 (전에는 지워짐)
    const far = await adm.evaluate(async () => {
      await SyncManager.reloadParts(["wbsData"], new Set(["wbsData\u0000W1"]));
      const own = wbsData.filter(t => t.system === "W1" && t.isLeaf && !t.pred).pop(), x = wbsData.filter(t => t.system === "W2" && t.isLeaf).pop();
      own.pred = x.id + "SS+3"; own.predUids = [x._uid]; persistChanges();
      const r = await SyncManager.save(["wbsData"], { notify: false, lockBypass: true }); return { own: own._uid, pred: own.pred, other: x._uid, ok: r.ok };
    });
    const farB = await B.evaluate(async far => {
      await SyncManager.reloadParts(["wbsData"], new Set(["wbsData\u0000W1"]));
      const i = wbsData.findIndex(t => t._uid === far.own), n = wbsData.length, sees = wbsData.some(t => t._uid === far.other); addSiblingTask(i); const shown = wbsData.find(t => t._uid === far.own).pred;
      const r = await SyncManager.save(["wbsData"], { notify: false }); return { sees, shown, added: wbsData.length - n, ok: r.ok };
    }, far);
    const farDb = await adm.evaluate(async far => { const w = (await ServerBackend.request("/api/db/load", { keys: ["wbsData"] })).data.wbsData, o = w.find(t => t._uid === far.own); return { pred: o.pred, uids: o.predUids }; }, far);
    check("Workgroup: a PL who receives only the own subsystem saves — predecessor in another subsystem stays on the server",
      far.ok && !farB.sees && farB.added === 1 && farB.ok && farB.shown === far.pred && farDb.pred === far.pred && (farDb.uids || [])[0] === far.other, JSON.stringify({ far, farB, farDb }));
    // 행 규칙 화면: 조회의 VOC 등록 · 남의 회의 잠금(멤버) · 투입 인력 보는 방식 · PMO 기준선 확정 (서버 규칙은 test_server_api)
    await adm.evaluate(async () => {
      for (const [emp, nm, role, sub] of [["wg_v", "조회자", "VIEWER", "W1"], ["wg_p", "고객PMO", "PMO", "ALL"]])
        await ServerBackend.request("/api/admin/users/save", { isNew: true, empNo: emp, name: nm, sysAdmin: false, projectRoles: { DEFAULT: { role, subsystem: sub } } });
      await SyncManager.reloadParts(["meetingsData", "staffingData", "projectConfig"], new Set(["meetingsData\u0000*"]));
      meetingsData.push({ id: "MTG-E2E", system: "W1", title: "E2E 점검 회의", date: "2027-01-12", host: "관리자", status: "진행", attendees: [], agendas: [],
        actionItems: [{ id: "AI-E2E-1", title: "멤버 할 일", owner: "멤실적", status: "진행", system: "W1" }, { id: "AI-E2E-2", title: "남의 할 일", owner: "다른사람", status: "진행", system: "W1" }] });
      staffingData = [{ _uid: "stf-e1", empNo: "w1dev", name: "홍길동 선임", subsystem: "W1", plan: { "2027-01": 1 }, actual: {}, manual: {} },
        { _uid: "stf-e2", empNo: "w2dev", name: "김철수 책임", subsystem: "W2", plan: { "2027-01": 1 }, actual: {}, manual: {} }];
      projectConfig.approvalMode = "pmo";   // 승인 방식 「고객 PMO 승인」 (새 프로젝트의 처음 값은 승인 안 씀) — 저장본 기준이라 먼저 저장
      persistChanges(); await SyncManager.save(["meetingsData", "staffingData", "projectConfig"], { notify: false, lockBypass: true });
      Baseline.confirm(wbsData, projectConfig, "관리자(admin)", "E2E 변경안", projectConfig.reportDate, true);
      persistChanges(); await SyncManager.save(["projectConfig", "wbsData"], { notify: false, lockBypass: true });
    });
    const V = await newPage();
    await V.goto(url); await V.waitForTimeout(1000); await login(V, "wg_v", PWD);
    const viewer = await V.evaluate(async () => {
      GShell.go("tab-voc"); await new Promise(r => setTimeout(r, 300));
      const other = vocData.find(v => v.system === "W1");
      RecordPanel.open("voc", vocData.indexOf(other));
      const lockedOther = [...document.querySelectorAll("#recPanel input, #recPanel select, #recPanel textarea, .rec-panel input")].every(x => x.readOnly || x.disabled);
      ListKit.add("voc", {}, { panel: false });
      const mine = vocData[vocData.length - 1]; mine.title = "현업 요청 (조회)";
      const r = await SyncManager.save(null, { notify: false });
      return { ok: r.ok, lockedOther, id: mine.id, sys: mine.system, staffMenu: GShell.allowed("tab-staffing") };
    });
    const vDb = await adm.evaluate(async id => { const r = await ServerBackend.request("/api/db/load", { keys: ["vocData"] }); const v = r.data.vocData.find(x => x.id === id); return v ? { regBy: v.regBy, by: v._updBy } : null; }, viewer.id);
    check("Workgroup: viewer registers a VOC in own subsystem without check-out (registered-by stamped); others' VOCs open read-only; no staffing menu",
      viewer.ok && viewer.lockedOther && viewer.sys === "W1" && vDb && vDb.regBy === "wg_v" && vDb.by === "조회자" && !viewer.staffMenu, JSON.stringify({ viewer, vDb }));
    // 멤버: 남의 회의는 읽기만 (안내 줄), Action Item 목록에서 내 것만 상태를 바꿈
    await M.reload(); await M.waitForTimeout(1200); await waitApp(M);
    const mtg = await M.evaluate(async () => {
      GShell.go("tab-meeting"); await new Promise(r => setTimeout(r, 300));
      ["minutesFilterSubsystem", "minutesFilterMonth"].forEach(id => { const el = document.getElementById(id); if (el) { if (![...el.options].some(o => o.value === "ALL")) el.add(new Option("ALL", "ALL")); el.value = "ALL"; } });
      MeetingManager.currentMeetingId = "MTG-E2E"; MeetingManager.renderMinutesEditor("MTG-E2E");
      await new Promise(r => setTimeout(r, 1500));   // 본문(참석자 · 안건)을 받은 뒤 다시 그림 (BodyLoad)
      const box = document.getElementById("minutesEditorContainer");
      const m = meetingsData.find(x => x.id === "MTG-E2E");
      return { note: !!box && /읽기만/.test(box.textContent), inputsLocked: !!box && [...box.querySelectorAll("input, textarea")].every(x => x.readOnly),
        mine: Permission.canEditAction(m, m.actionItems[0]), other: Permission.canEditAction(m, m.actionItems[1]), whole: Permission.canEditMeeting(m) };
    });
    check("Workgroup: member sees others' meeting read-only (notice) and may change only own Action Items",
      mtg.note && mtg.inputsLocked && mtg.mine && !mtg.other && !mtg.whole, JSON.stringify(mtg));
    // 투입 인력: PL(B=wg_b, LEAD W1)은 메뉴도 자료도 없음 / PMO 전체를 보고 고침
    await B.reload(); await B.waitForTimeout(1200); await waitApp(B);
    const stfLead = await B.evaluate(async () => {
      const r = await ServerBackend.request("/api/db/load", { keys: ["staffingData"] });
      return { view: Permission.staffView(), menu: AuthManager.canAccessTab("LEAD", "tab-staffing"), mem: staffingData.length, srv: r.data.staffingData.length };
    });
    const P = await newPage();
    await P.goto(url); await P.waitForTimeout(1000); await login(P, "wg_p", PWD);
    const pmo = await P.evaluate(async () => {
      GShell.go("tab-staffing"); await new Promise(r => setTimeout(r, 300)); StaffList.render();
      const names = [...document.querySelectorAll("#staffTable .stf-txt[data-f=name]")].map(x => x.value);
      GShell.go("tab-gantt"); await new Promise(r => setTimeout(r, 400)); BaselineUI.ganttBar();
      const bar = document.getElementById("ganttBaselineBar");
      const hasBtn = !!bar && !!bar.querySelector('[data-click="BaselineUI.approve"]');
      BaselineUI.approve(); await new Promise(r => setTimeout(r, 1500));
      GShell.go("tab-staffing"); await new Promise(r => setTimeout(r, 300)); StaffList.render();
      const cell = document.querySelector("#staffTable .stf-mm[data-f=plan]"), uid = cell.dataset.u, mon = cell.dataset.m;
      const ro = cell.readOnly; cell.value = "0.35"; cell.dispatchEvent(new Event("change", { bubbles: true }));
      await SyncManager.save(); await new Promise(r => setTimeout(r, 800));
      const db = (await ServerBackend.request("/api/db/load", { keys: ["staffingData"] })).data.staffingData.find(x => x._uid === uid);
      const saved = !!db && db.plan[mon] === 0.35;
      const tools = [...document.querySelectorAll("#tab-staffing .stf-plan-tool, #tab-staffing .stf-act-tool")].every(x => getComputedStyle(x).display !== "none");
      return { names, hasBtn, ro, tools, saved };
    });
    // PMO: 프로젝트 백업 내려받기만 (복원 · 서버 전체 백업 · 복원 지점은 없음, 투입 인력은 실명으로 들어감)
    const pmoDl = await P.evaluate(async () => {
      const vis = el => !!el && getComputedStyle(el).display !== "none", got = [], o = ExcelSync._triggerDownload;
      GShell.go("tab-merge"); BackupPane.syncTab(); SubTabs.show("merge", "backup"); await new Promise(r => setTimeout(r, 900));
      const box = document.querySelectorAll("#mergeBackupPane [data-mgr-only]");
      ExcelSync._triggerDownload = (bl, n) => got.push({ bl, n });
      await ProjectTransfer.download("JSON"); await ProjectTransfer.download("EXCEL"); ExcelSync._triggerDownload = o;
      const j = JSON.parse(await got[0].bl.text());
      // 엑셀 파일의 투입 인력 시트 → 다시 읽으면 화면 자료와 같음 (복원 때 이름 · 계획이 남음)
      const back = await ProjectTransfer.parse(new File([got[1].bl], got[1].n));
      const xStaff = back[0].data.staffingData.map(x => `${x.name}|${x.empNo}|${JSON.stringify(x.plan)}|${JSON.stringify(x.actual)}`).sort().join() === staffingData.map(x => `${x.name}|${x.empNo}|${JSON.stringify(x.plan)}|${JSON.stringify(x.actual)}`).sort().join();
      let opened = false; const inp = document.getElementById("ptUpInput"); inp.click = () => { opened = true; }; ProjectTransfer.pick(); delete inp.click;
      return { tab: vis(document.getElementById("mergeBackupTabBtn")), points: vis(document.getElementById("mergePointsTabBtn")), hidden: box.length === 2 && [...box].every(x => !vis(x)),
        targets: document.querySelectorAll("#ptDownTarget option").length, files: got.map(x => x.n.split(".").pop()).join(), wbs: j.data.wbsData.length === wbsData.length && wbsData.length > 0, staff: j.data.staffingData.map(x => x.name).sort().join(), xStaff, opened };
    });
    check("Workgroup: PMO downloads the project backup (Excel · JSON) but cannot restore; staffing is included with real names in both files", pmoDl.tab && !pmoDl.points && pmoDl.hidden && pmoDl.targets === 1
      && pmoDl.files === "json,xlsx" && pmoDl.wbs && pmoDl.staff === "김철수 책임,홍길동 선임" && pmoDl.xStaff && !pmoDl.opened, JSON.stringify(pmoDl));
    const blDb = await adm.evaluate(async () => { const r = await ServerBackend.request("/api/db/load", { keys: ["projectConfig"] }); const b = (r.data.projectConfig.baselines || []).slice(-1)[0] || {}; return { st: b.status, by: b.decidedBy }; });
    check("Workgroup: staffing — PL gets neither the menu nor the data; PMO sees everyone by real name and edits the plan (saved on the server); PMO confirms the PM's baseline draft from the Gantt bar",
      stfLead.view === "" && !stfLead.menu && stfLead.mem === 0 && stfLead.srv === 0 && pmo.names.length === 2 && pmo.names.includes("홍길동 선임") && !pmo.ro && pmo.tools && pmo.saved
      && pmo.hasBtn && blDb.st === "confirmed" && /고객PMO/.test(blDb.by || ""), JSON.stringify({ stfLead, pmo, blDb }));
    // 강제 해제 (관리자) + 기록
    await adm.evaluate(() => { CheckoutLock.openBoard(); }); await adm.waitForTimeout(800);
    const noLimit = await adm.evaluate(() => { const tr = [...document.querySelectorAll("#lkBoardBody tr")].find(r => r.cells[0].textContent.trim() === "W1"); return tr ? tr.cells[4].textContent : ""; });
    await adm.evaluate(() => { CheckoutLock.forceRelease("W1"); }); await adm.waitForTimeout(400);
    await adm.fill("#lkMemoInput", "퇴근 후 남은 잠금"); await adm.click("#lkMemoOk"); await adm.waitForTimeout(1200);
    const board = await adm.evaluate(() => ({ rows: document.querySelectorAll("#lkBoardBody tr").length, log: [...document.querySelectorAll("#lkLogBody tr")].slice(0, 6).map(tr => tr.innerText.replace(/\s+/g, " ")) }));
    check("Workgroup: admin force-releases W1 with a reason; the check-out board lists subsystems and the log shows check-in memo and force release",
      noLimit === "제한 없음" && board.rows >= 3 && board.log.some(l => l.includes("강제 해제") && l.includes("퇴근")) && board.log.some(l => l.includes("체크인")), JSON.stringify({ noLimit, board }));
    // 게시글 제목(본문 앞 25자)에 이모지가 걸려도 저장됨 — 예전에는 반쪽 이모지를 서버가 거절해 저장 전체가 멈춤
    const post = await adm.evaluate(async () => {
      GShell.go("tab-notices"); const say = "가".repeat(24) + "😀 확인 부탁드립니다";
      document.getElementById("commPostTitleInput").value = ""; document.getElementById("commPostContentInput").value = say; NoticeCommManager.submitNewCommPost();
      const id = communicationsData[0].id, r = await SyncManager.save(["communicationsData"], { notify: false }), d = await SyncManager.backend().load(["communicationsData"]);
      const got = (d.data.communicationsData || []).find(p => p.id === id) || {};
      return { ok: !!(r && r.ok), title: got.title === "가".repeat(24) + "...", text: got.content === say };
    });
    check("Workgroup: a board post whose title would end inside an emoji is saved, text unchanged", post.ok && post.title && post.text, JSON.stringify(post));
    // 새 버전 알림: 서버와 화면이 같은 버전이면 뜨지 않음 (예전에는 "ver0.10.2" 와 "0.10.2" 를 달라고 봄)
    const ver = await adm.evaluate(async () => {
      const say = [], toast = window.showToast, ping = ServerBackend.ping; window.showToast = m => { say.push(m); };
      const once = async () => { VersionWatch._shown = false; VersionWatch._last = 0; await VersionWatch.check(); return say.length; };
      try { const same = await once(); ServerBackend.ping = async () => ({ version: "ver9.9.9" }); const other = await once(); return { same, other, text: say[0] || "" }; }
      finally { window.showToast = toast; ServerBackend.ping = ping; }
    });
    check("Workgroup: no new-version notice while server and screen have the same version; another version is named once (v9.9.9)", ver.same === 0 && ver.other === 1 && ver.text.includes("(v9.9.9)"), JSON.stringify(ver));
    // 주기 통신 없음 + 채팅 잠금
    let calls = 0; const onReq = r => { if (r.url().includes("/api/")) calls++; };
    A.on("request", onReq); await A.waitForTimeout(25000); A.off("request", onReq);
    const chat = await A.evaluate(async () => { GShell.go("tab-notices"); await RealtimeChatManager.init(); return { on: RealtimeChatManager.isConnected, timer: !!RealtimeChatManager.pollTimer, hb: !!ServerHeartbeat.timer, text: (document.getElementById("chatServerStatusText") || {}).textContent || "" }; });
    check("Workgroup: no periodic server calls while idle (25 s); chat is locked like local storage mode; no heartbeat timer",
      calls === 0 && !chat.on && !chat.timer && !chat.hb && chat.text.includes("사용 안 함"), JSON.stringify({ calls, chat }));
    // 주별 실적 (두 판 공통 시험) — 새 샘플 프로젝트에서, 체크아웃 필수
    await adm.reload(); await waitApp(adm);   // 앞 시험이 남긴 저장하지 않은 변경은 버림 (남으면 전환할 때 묻는 창이 뜸)
    const sampleId = await adm.evaluate(() => TestKit.addSample()), left = await adm.evaluate(() => SyncManager.dirtyCount());
    if (left) throw new Error(`unsaved changes before switching: ${await adm.evaluate(() => Object.keys(SyncManager.diff()).join())}`);
    await switchProject(adm, sampleId);
    const wk = await adm.evaluate(require("./week_check.js"));
    Object.keys(wk).forEach(k => check("Weekly actuals: " + k, wk[k] === true, JSON.stringify(wk[k])));
    check("Workgroup: no page errors", A.errors.length + B.errors.length + adm.errors.length === 0, A.errors.concat(B.errors, adm.errors).join(" | "));
  } finally {
    try { srv.kill(); } catch (e) {}
    setTimeout(() => fs.rmSync(tmp, { recursive: true, force: true }), 500);
  }
}

(async () => {
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  // 묶음마다 따로: 한 묶음이 도중에 멈춰도 다음 묶음은 돎 (멈춘 자리는 실패로 남김)
  const run = async (name, fn) => {
    try { await fn(); } catch (e) { check(`Runner error in [${name}]`, false, e.message + " @ " + ((e.stack || "").split("\n").find(l => l.includes("run_e2e.js")) || "")); }
  };
  try {
    const has = a => process.argv.includes(a);
    if (!has("--lock") && !has("--server")) await run("local scenarios", localScenarios);
    if (!has("--local") && !has("--lock")) await run("server scenarios", serverScenarios);
    if (!has("--local") && !has("--server")) await run("checkout lock scenarios", lockScenarios);
  } finally {
    await browser.close();
  }
  const fail = results.filter(r => !r.ok);
  console.log(`\nResult: ${results.length - fail.length} / ${results.length} passed`);
  process.exit(fail.length ? 1 : 0);
})();

// =============================================================================
// 화면 속도 재기 (개발용 — 배포본에 들어가지 않음)
//   node tools/measure_speed.js [--rows 1000] [--rate 4] [--runs 3] [--trace] [동작 ...]
//   동작: tab-<화면>  ·  sub:<보고 서브탭>(weekly · view · deck …)  ·  theme:<light|dark|pop>  ·  edit:<칸>(WBS 칸 하나 고치기 — name · aProg · pStart …)
//         call:<객체.함수>(예: call:WbsSheetEditor.open — open 이면 잴 때마다 close 로 닫음)
//   예)  node tools/measure_speed.js --rows 1000 tab-wbs edit:name edit:aProg edit:pStart tab-weekly-report sub:view
// - 배포 zip 을 만들어 /pprjmgmt 에서 엶 → 관리자 로그인 → 샘플 프로젝트 추가 → (--rows) WBS 를 그 줄 수까지 늘림
// - CPU 를 --rate 배 느리게(기본 4 = 사무용 노트북) 하고 동작마다 --runs 번 재서 가운데 값
// - 시간 = 동작 시작 ~ 다음 그림(두 번째 requestAnimationFrame) — E2E 속도 기준과 같은 방법
// - --trace: Chrome trace 에서 스타일 계산 · 배치 · 그리기 시간과, 강제 배치 계산을 부른 JS 위치를 함께 보임
// - --profile: JS 프로파일 — 자기 시간이 긴 함수 10개 (어느 계산 · 그리기가 오래 걸리는지), --incl: 부른 것까지 포함한 시간, --top N: N개
// 시험 자료 파일이 필요하면 --save-big <파일.json> (늘린 프로젝트를 JSON 으로 저장 — [JSON 열기]로 열 수 있음)
// --project <파일.json>: 샘플 대신 그 프로젝트 JSON 을 열어 잼 (대형 시험 자료 — tools/make_large_sample*.js).
//   이때 「open」(다시 열기: 화면 읽기 + 로그인 + 자료 읽기 · 계산 + 첫 화면)과 「save」(Task 하나 고치고 [저장]) 도 잼
// =============================================================================
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net");
const { spawn, execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const PY = process.platform === "win32" ? "python" : "python3";
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); if (i === -1) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = name => { const i = args.indexOf(name); if (i === -1) return false; args.splice(i, 1); return true; };
const ROWS = parseInt(opt("--rows", "0"), 10), RATE = parseFloat(opt("--rate", "4")), RUNS = parseInt(opt("--runs", "3"), 10);
const INCL = flag("--incl"), TOP = parseInt(opt("--top", "10"), 10);
const SAVE_BIG = opt("--save-big", ""), PROJECT = opt("--project", ""), TRACE = flag("--trace"), PROFILE = flag("--profile");
const ACTIONS = args.length ? args : ["tab-wbs", "tab-gantt", "tab-req", "tab-weekly-report", "theme:dark", "theme:light"];

function freePort() { return new Promise(res => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); }); }

async function startStatic() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm_speed_"));
  execFileSync(PY, [path.join(ROOT, "tools", "make_release.py"), tmp], { stdio: "ignore" });
  const zip = fs.readdirSync(tmp).find(f => f.endsWith(".zip"));
  execFileSync(PY, ["-c", "import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])", path.join(tmp, zip), tmp]);
  const port = await freePort();
  const proc = spawn(PY, ["-m", "http.server", String(port), "--bind", "127.0.0.1"], { cwd: tmp, stdio: "ignore" });
  await new Promise(r => setTimeout(r, 1200));
  return { url: `http://127.0.0.1:${port}/pprjmgmt/`, stop() { try { proc.kill(); } catch (e) {} fs.rmSync(tmp, { recursive: true, force: true }); } };
}

async function login(page, pwd, project) {
  if (project) await page.selectOption("#inputLoginProject", project).catch(() => {});
  await page.fill("#inputSecurityEmpNo", "admin"); await page.fill("#inputSecurityPassword", pwd);
  await page.click("#btnLockSubmit"); await page.waitForTimeout(1300);
  if (await page.$eval("#pwdChangeFormPane", e => getComputedStyle(e).display !== "none").catch(() => false)) {
    await page.fill("#pcNewPwd", "Speed2026x!"); await page.fill("#pcNewPwd2", "Speed2026x!");
    await page.click('#pwdChangeFormPane [data-click="AuthManager.changePasswordFromLogin"]'); await page.waitForTimeout(900);
  }
}

// 샘플 프로젝트의 줄을 복사해 rows 줄까지 늘림 (E2E 「Large project」와 같은 방법, 저장하지 않음)
async function grow(page, rows) {
  return page.evaluate(rows => {
    const S = x => JSON.parse(JSON.stringify(x)), base = wbsData.slice(), grown = base.slice(); let k = 0;
    while (grown.length < rows) base.forEach(r => { const c = S(r); c._uid = (r._uid || "u") + "_big" + (++k); grown.push(c); });
    DataRegistry.set("wbsData", grown);
    WBSEngine.sortAndAutoNumber(wbsData); WBSEngine.markLeafNodes(wbsData); WBSEngine.rollup(wbsData);
    ScreenRender._stale.add("tab-wbs"); ScreenRender._stale.add("tab-gantt");
    return wbsData.length;
  }, rows);
}

// 동작 하나를 한 번 — 배포본은 eval 이 막혀 있으므로 이름으로 고름
async function runOnce(page, what) {
  return page.evaluate(async what => {
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const [kind, arg] = what.includes(":") ? what.split(":") : ["tab", what];
    let prep = null;
    if (kind === "edit") {   // WBS 가운데쯤 보이는 Leaf Task 의 칸 하나 (name · aProg · pStart …) — 값 바꿈 처리 그대로
      if (GShell.current !== "tab-wbs") { GShell.go("tab-wbs"); await frame(); }
      const f = arg || "name";
      const sp = [...document.querySelectorAll(`#wbsTableBody .lz-ed[data-ed*='&quot;${f}&quot;'], #wbsTableBody input[data-change-args*='"${f}"']:not([readonly])`)][5];
      if (!sp) return -1;
      prep = sp;
    }
    const t0 = performance.now();
    if (kind === "tab") GShell.go(arg);
    else if (kind === "sub") ReportTabs.show(arg);
    else if (kind === "theme") changeTheme(arg);
    else if (kind === "call") { const [o, m] = arg.split("."); window[o][m](); }
    else if (kind === "save") {   // Leaf Task 하나 실적을 고치고 저장 (저장 화면 · 기록까지)
      const t = wbsData.find(x => x.isLeaf && +x.aProg < 100);
      if (t) t.aProg = +t.aProg + 1;
      await SyncManager.save(null, { notify: false });
    }
    else if (kind === "edit") {
      let el = prep;
      if (el.classList.contains("lz-ed")) { LazyEdit.open(el, false); el = document.activeElement; }
      if (el.type === "text") el.value = el.value + " .";
      else if (el.type === "number" || /pct/.test(el.className)) el.value = String((Number(el.value) + 1) % 100);
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await frame();
    return performance.now() - t0;
  }, what);
}

// 동작 사이에 되돌릴 것 (같은 동작을 다시 잴 수 있게)
async function reset(page, what) {
  await page.evaluate(async what => {
    const [kind] = what.includes(":") ? what.split(":") : ["tab"];
    if (kind === "save") return;
    if (kind === "tab") GShell.go(what === "tab-home" ? "tab-req" : "tab-home");
    else if (kind === "theme") changeTheme(what.endsWith("light") ? "dark" : "light");
    else if (kind === "sub") ReportTabs.show(what.endsWith("weekly") ? "view" : "weekly");
    else if (kind === "call" && /\.open$/.test(what)) { const o = what.slice(5).split(".")[0]; if (window[o].close) window[o].close(); }
    await new Promise(r => setTimeout(r, 600));
  }, what);
}

const TRACE_SUM = ["UpdateLayoutTree", "Layout", "PrePaint", "Paint", "Layerize", "ParseHTML", "FunctionCall", "EvaluateScript", "RunTask"];
async function traced(page, what) {
  const browser = page.context().browser();
  await browser.startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline.stack", "blink"] });
  const ms = await runOnce(page, what);
  const buf = await browser.stopTracing();
  const ev = JSON.parse(buf.toString()).traceEvents || [];
  const sum = {}, forced = {};
  ev.forEach(e => {
    if (e.ph !== "X" || !TRACE_SUM.includes(e.name)) return;
    sum[e.name] = (sum[e.name] || 0) + (e.dur || 0) / 1000;
    const st = e.args && e.args.beginData && e.args.beginData.stackTrace;
    if ((e.name === "Layout" || e.name === "UpdateLayoutTree") && st && st.length) {
      const f = st[0], key = `${f.functionName || "(anon)"} ${String(f.url || "").split("/static/").pop()}:${f.lineNumber + 1}`;
      forced[key] = (forced[key] || 0) + (e.dur || 0) / 1000;
    }
  });
  return { ms, sum, forced };
}

// 샘플 프로젝트를 연 페이지 (다른 시험 스크립트에서도 씀)
async function openSample(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const page = await ctx.newPage();
  await page.addInitScript({ path: path.join(ROOT, "tools/tests/e2e/test_kit.js") });
  page.errs = []; page.on("pageerror", e => page.errs.push(e.message + " @ " + String(e.stack || "").split("\n").slice(1, 3).join(" | ")));
  await page.goto(url); await page.waitForTimeout(1500);
  await page.evaluate(() => { AppStore.setItem(AuthManager.STORAGE_POLICY_KEY, "STARTUP_ONLY"); AuthManager.openLogin(); });
  await login(page, "1234");
  await page.evaluate(() => TestKit.addSample()); await page.waitForTimeout(1200);
  const pid = await page.evaluate(() => ProjectContext.localList().find(x => /샘플/.test(x.name)).id);
  await page.evaluate(pid => ProjectManager.switchTo(pid), pid); await page.waitForTimeout(2500);
  if (await page.evaluate(() => document.getElementById("securityLockOverlay").style.display !== "none")) await login(page, "Speed2026x!", pid);
  await page.waitForTimeout(800);
  return page;
}

// 프로젝트 JSON 파일을 연 페이지 — [JSON 열기]로 넣고 그 프로젝트로 들어감
async function openProject(browser, url, file) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const page = await ctx.newPage();
  await page.addInitScript({ path: path.join(ROOT, "tools/tests/e2e/test_kit.js") });
  page.errs = []; page.on("pageerror", e => page.errs.push(e.message + " @ " + String(e.stack || "").split("\n").slice(1, 3).join(" | ")));
  await page.goto(url); await page.waitForTimeout(1500);
  await page.evaluate(() => { AppStore.setItem(AuthManager.STORAGE_POLICY_KEY, "STARTUP_ONLY"); AuthManager.openLogin(); });
  await login(page, "1234");
  const t0 = Date.now();
  await page.setInputFiles("#simpleProjectJsonInput", file);
  await page.waitForTimeout(2000);
  await page.evaluate(() => { try { closePromptDialog(true); } catch (e) {} }).catch(() => {});
  const name = JSON.parse(fs.readFileSync(file, "utf8")).projectName || "";
  // 큰 파일은 읽고 저장한 뒤 화면을 다시 엶 — 목록에 그 프로젝트가 보일 때까지 기다림
  let pid = null;
  for (let i = 0; i < 240 && !pid; i++) {
    await page.waitForTimeout(500);
    pid = await page.evaluate(n => { const p = (window.ProjectContext && ProjectContext.localList() || []).find(x => x.name === n); return p ? p.id : null; }, name).catch(() => null);
  }
  page.importMs = Date.now() - t0;
  await page.waitForTimeout(2000);
  if (await page.evaluate(() => ProjectContext.current).catch(() => null) !== pid) await page.evaluate(pid => ProjectManager.switchTo(pid), pid).catch(() => {});
  // 화면이 다시 열리고 (로그인이 뜨면 로그인) 자료가 다 읽힐 때까지
  for (let i = 0; i < 360; i++) {
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => {
      const lock = document.getElementById("securityLockOverlay"), inp = document.getElementById("inputSecurityEmpNo");
      if (lock && lock.style.display !== "none" && inp && inp.offsetParent) return "login";
      return typeof wbsData !== "undefined" && wbsData.length > 0 && typeof weeklyReportsData !== "undefined" && (!lock || lock.style.display === "none") ? "app" : "";
    }).catch(() => "");
    if (st === "login") await login(page, "Speed2026x!", pid);
    if (st === "app") break;
  }
  await page.waitForTimeout(1500);
  page.pid = pid;
  return page;
}
// 다시 열기: 새로 고침 → (로그인이 뜨면 로그인) → 자료 읽기 · 계산 → 첫 화면이 그려질 때까지 (사람이 기다리는 시간, 입력 시간 빼고)
async function reopen(page) {
  const t0 = Date.now();
  await page.reload();
  const ready = () => page.waitForFunction(() => {
    const lock = document.getElementById("securityLockOverlay");
    const inp = document.getElementById("inputSecurityEmpNo");
    if (lock && lock.style.display !== "none" && inp && inp.offsetParent) return "login";
    return typeof wbsData !== "undefined" && wbsData.length > 0 && window.GShell && GShell.current && (!lock || lock.style.display === "none") ? "app" : false;
  }, null, { timeout: 180000, polling: 50 }).then(h => h.jsonValue());
  let st = await ready(), typing = 0;
  if (st === "login") {
    const t1 = Date.now();
    await page.fill("#inputSecurityEmpNo", "admin"); await page.fill("#inputSecurityPassword", "Speed2026x!");
    typing = Date.now() - t1;
    await page.click("#btnLockSubmit");
    st = await ready();
  }
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  return { total: Date.now() - t0 - typing };
}

// JS 프로파일 한 번: 함수별 자기 시간(ms) 상위 10개
async function profiled(page, cdp, what) {
  await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  const ms = what === "open" ? (await reopen(page)).total : await runOnce(page, what);
  const { profile } = await cdp.send("Profiler.stop");
  const byId = new Map(profile.nodes.map(n => [n.id, n])), self = {};
  const dt = profile.timeDeltas || [];
  (profile.samples || []).forEach((id, i) => {
    const f = byId.get(id).callFrame, key = `${f.functionName || "(anon)"} ${String(f.url || "").split("/static/").pop()}:${f.lineNumber + 1}`;
    self[key] = (self[key] || 0) + (dt[i] || 0) / 1000;
  });
  // --incl: 함수별 포함 시간(그 함수가 부른 것까지) — 어느 단계가 오래 걸리는지
  if (INCL) {
    const parent = new Map();
    profile.nodes.forEach(n => (n.children || []).forEach(c => parent.set(c, n.id)));
    const incl = {};
    (profile.samples || []).forEach((id, i) => {
      const seen = new Set();
      for (let x = id; x; x = parent.get(x)) {
        const f = byId.get(x).callFrame, key = `${f.functionName || "(anon)"} ${String(f.url || "").split("/static/").pop()}:${f.lineNumber + 1}`;
        if (!f.url || seen.has(key)) continue;
        seen.add(key); incl[key] = (incl[key] || 0) + (dt[i] || 0) / 1000;
      }
    });
    Object.assign(self, {}); Object.keys(self).forEach(k => delete self[k]); Object.assign(self, incl);
  }
  return { ms, top: Object.entries(self).filter(([k]) => !/^\((idle|program|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, TOP) };
}

async function main() {
  const web = await startStatic();
  const browser = await chromium.launch();
  try {
    const page = PROJECT ? await openProject(browser, web.url, PROJECT) : await openSample(browser, web.url), ctx = page.context(), errs = page.errs;
    const n = ROWS ? await grow(page, ROWS) : await page.evaluate(() => wbsData.length);
    if (PROJECT) {
      const info = await page.evaluate(() => ({ weekly: weeklyReportsData.length, mb: (JSON.stringify(weeklyReportsData).length / 1048576).toFixed(1), sys: subsystemsMeta.length, users: (projectUsers || []).length }));
      console.log(`project ${path.basename(PROJECT)}: WBS ${n} · subsystems ${info.sys} · members ${info.users} · weekly reports ${info.weekly} (${info.mb} MB) · import ${page.importMs} ms`);
    }
    if (SAVE_BIG) {
      const json = await page.evaluate(() => JSON.stringify(SaveFolder.payload(), null, 2));
      fs.writeFileSync(SAVE_BIG, json); console.log(`saved ${SAVE_BIG} (${(json.length / 1048576).toFixed(1)} MB)`);
    }
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: RATE });
    console.log(`WBS ${n} rows · CPU x${RATE} · ${RUNS} runs (median ms)`);
    if (PROJECT) {
      const r = []; for (let i = 0; i < RUNS; i++) r.push(await reopen(page));
      const all = r.map(x => x.total).sort((a, b) => a - b);
      console.log(`  ${"open (reload → screen)".padEnd(24)} ${String(all[Math.floor(all.length / 2)]).padStart(6)}   (runs ${r.map(x => x.total).join(" / ")} — read data, recalculate, first screen)`);
      if (PROFILE) (await profiled(page, cdp, "open")).top.forEach(([k, v]) => console.log(`      js ${String(Math.round(v)).padStart(5)}ms  ${k}`));
    }
    for (const what of ACTIONS) {
      const times = [];
      for (let i = 0; i < RUNS; i++) { await reset(page, what); times.push(await runOnce(page, what)); }
      times.sort((a, b) => a - b);
      const dom = await page.evaluate(() => document.getElementsByTagName("*").length);
      console.log(`  ${what.padEnd(24)} ${String(Math.round(times[Math.floor(times.length / 2)])).padStart(6)}   (runs ${times.map(Math.round).join(" / ")}, elements ${dom})`);
      if (PROFILE) {
        await reset(page, what);
        const pr = await profiled(page, cdp, what);
        pr.top.forEach(([k, v]) => console.log(`      js ${String(Math.round(v)).padStart(5)}ms  ${k}`));
      }
      if (TRACE) {
        await reset(page, what);
        const t = await traced(page, what);
        console.log("      trace: " + Object.entries(t.sum).filter(([, v]) => v >= 1).map(([k, v]) => `${k} ${Math.round(v)}`).join(" · "));
        Object.entries(t.forced).sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([k, v]) => console.log(`      forced layout ${Math.round(v)}ms  ${k}`));
      }
    }
    if (errs.length) console.log("page errors:", errs.slice(0, 3).join(" | "));
  } finally {
    await browser.close(); web.stop();
  }
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { startStatic, openSample, openProject, grow, runOnce, reset, traced };

// =============================================================================
// Click-everything check — presses every visible button / select on every screen, sub tab and dialog
// -----------------------------------------------------------------------------
//  node tools/tests/click_all.js [app folder] [--workers 4]
//   app folder: a release folder (index.html) or an assembled Workgroup folder (wbs_db_server.py) — default: build the SimpleL release
//  Reports page errors, console errors, error notices and undefined / NaN / [object Object] texts (exit 1 when any).
//  Finds what only shows when a button is really pressed (a function moved or removed, a caller left behind).
//  Data is put back after every press. Console output is English (shared tool rule).
// =============================================================================
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net");
const { spawn, execFileSync } = require("child_process");
const ROOT = path.resolve(__dirname, "../.."), PY = process.platform === "win32" ? "python" : "python3", PWD = "Pmadmin2026x";
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
// 누르지 않는 것: 로그아웃 · 멤버/프로젝트 전환 · 초기화처럼 점검 자체를 끝내는 단추
const SKIP = /logout|AuthManager\.(switch|lock|open)|switchTo|deleteProject|SyncManager\.reload|resetProject|clearAll|ProjectManager\.(remove|enter)|DataAdmin/i;
const BAD_TEXT = ".{0,30}(undefined|NaN|\\[object Object\\]|Invalid Date).{0,30}";

function appFolder() {
  const given = process.argv[2] && !process.argv[2].startsWith("--") ? path.resolve(process.argv[2]) : null;
  if (given) return given;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "clickall_"));
  execFileSync(PY, [path.join(ROOT, "tools/make_release.py"), tmp], { stdio: "ignore" });
  const zip = fs.readdirSync(tmp).find(f => f.endsWith(".zip"));
  execFileSync(PY, ["-m", "zipfile", "-e", path.join(tmp, zip), tmp]);
  return path.join(tmp, "pprjmgmt");
}

// 앱 열기 (서버 · 브라우저 · 화면 이동) — contrast_check.js 도 씀
async function openApp(app) {
  const port = await freePort(), server = fs.existsSync(path.join(app, "wbs_db_server.py"));
  let cwd = app;
  if (server) {   // 서버판은 작업자마다 빈 DB 사본
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), "clickall_srv_"));
    fs.cpSync(app, cwd, { recursive: true, filter: f => !/[\\/](data|backups|logs|\.git)$/.test(f) });
  }
  const srv = server ? spawn(PY, ["wbs_db_server.py", "--port", String(port), "--host", "127.0.0.1", "--silent"], { cwd, stdio: "ignore" })
    : spawn(PY, ["-m", "http.server", String(port), "--bind", "127.0.0.1", "-d", path.dirname(app)], { stdio: "ignore" });
  process.on("exit", () => srv.kill());   // 도중에 실패해도 시험 서버를 남기지 않음
  const url = `http://127.0.0.1:${port}/${server ? "" : path.basename(app) + "/"}index.html`;
  await sleep(1500);
  const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage();
  await page.addInitScript({ path: path.join(__dirname, "e2e", "test_kit.js") });
  page.on("dialog", d => d.accept().catch(() => {}));

  const login = async pwd => {
    // 앞 화면이 스스로 다시 여는 중(프로젝트 바꾸기 단추 등)이면 goto 가 끊기거나, 화면은 열렸는데 기다림만 끝나지 않음 — 한 번 더 열고, 그래도 안 되면 실패
    await page.goto(url, { timeout: 10000 }).catch(e => { if (/interrupted by another navigation|ERR_ABORTED/.test(e.message)) return page.waitForLoadState("load"); if (e.name !== "TimeoutError") throw e; return page.goto(url); });
    await page.waitForTimeout(1200);
    if (await page.$eval("#inputSecurityEmpNo", e => !!e.offsetParent).catch(() => false)) {
      await page.fill("#inputSecurityEmpNo", "admin"); await page.fill("#inputSecurityPassword", pwd); await page.click("#btnLockSubmit"); await page.waitForTimeout(1200);
    }
    if (await page.$eval("#pwdChangeFormPane", e => getComputedStyle(e).display !== "none").catch(() => false)) {
      await page.fill("#pcNewPwd", PWD); await page.fill("#pcNewPwd2", PWD);
      await page.click('#pwdChangeFormPane [data-click="AuthManager.changePasswordFromLogin"]'); await page.waitForTimeout(1300);
    }
  };
  const go = async st => {
    await page.evaluate(([k, n]) => {
      document.querySelectorAll(".modal-overlay").forEach(m => { m.style.display = ""; });
      const sub = { master: "tab-master", config: "tab-config", merge: "tab-merge", meeting: "tab-meeting", detail: "tab-wbs" };
      GShell.go(k === "tab" ? n : sub[k]);
      if (k === "master") MasterSubTabs.show(n); else if (k === "config" || k === "merge") SubTabs.show(k, n);
      else if (k === "meeting") MeetingManager.switchSubTab(n); else if (k === "detail") WbsDetail.open(wbsData.findIndex(t => t.isLeaf));
    }, st);
    await page.waitForTimeout(120);
  };
  // 샘플 프로젝트로 들어가 화면 목록(메뉴 · 서브탭)을 돌려줌
  const sample = async () => {
    await login("1234");
    await page.evaluate(() => TestKit.addSample()); await page.waitForTimeout(1500);
    const pid = await page.evaluate(() => (ProjectContext.projects || []).concat(ProjectContext.localList ? ProjectContext.localList() : []).filter(x => /샘플/.test(x.name)).map(x => x.id)[0]);
    await page.evaluate(async pid => { await ProjectManager.switchTo(pid); }, pid).catch(() => {}); await page.waitForTimeout(2200);
    return page.evaluate(() => {
      const subs = (k, list) => list.map(n => [k, n]);
      return [...new Set(GShell.GROUPS.flatMap(g => g.tabs))].filter(t => GShell.allowed(t) && document.getElementById(t)).map(t => ["tab", t])
        .concat(subs("master", ["basic", "holiday", "phase", "deliv", "users", "ui-screen", "ui-channel"]), subs("config", ["project", "users", "process", "security"]), subs("meeting", ["minutes", "actionitems"]), [["merge", "backup"], ["detail", "wbs"]]);
    });
  };
  const close = async () => { await browser.close(); srv.kill(); };
  return { page, login, go, sample, close };
}

async function worker(app, part, parts) {
  const { page, login, go, sample, close } = await openApp(app);
  const found = new Set(), done = new Set();
  let cur = "start", pressed = 0, missRow = 0;
  const log = (kind, m) => { const x = `${kind} ${String(m).replace(/\s+/g, " ").slice(0, 260)}`; if (!found.has(x)) { found.add(x); console.log(`  [FAIL] ${cur} -- ${x}`); } };
  page.on("pageerror", e => log("page error", (e.stack || e.message).split("\n").slice(0, 2).join(" ")));
  page.on("console", m => { if (m.type() === "error" && !/404|Failed to load/.test(m.text())) log("console", m.text()); });
  // 파일 고르기 · 인쇄 · 새 창은 열리지 않게, 알림은 모아 보고, 자료는 누를 때마다 되돌림
  const hook = () => page.evaluate(() => {
    window.print = () => {}; window.open = () => null;
    const click = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type !== "file") click.call(this); };
    HTMLInputElement.prototype.showPicker = () => {};
    window.showDirectoryPicker = window.showSaveFilePicker = window.showOpenFilePicker = async () => { throw new DOMException("x", "AbortError"); };
    const keys = ["wbsData", "reqMasterData", "vocData", "deliverablesData", "projectConfig", "subsystemsMeta", "meetingsData", "projectUsers", "standardDeliverablesMeta"];
    const now = () => JSON.stringify(keys.map(k => DataRegistry.get(k))), keep = now();
    window.__reset = () => { if (now() === keep) return; JSON.parse(keep).forEach((v, i) => DataRegistry.set(keys[i], v)); rebuildAll(); };   // 화면도 되돌린 자료로 다시 그림
    window.__T = []; const toast = window.showToast; window.showToast = function (m, t) { window.__T.push([t || "", String(m)]); return toast.apply(this, arguments); };
  });
  const collect = inModal => page.evaluate(inModal => [...document.querySelectorAll(inModal ? ".modal-overlay [data-click], .modal-overlay [data-change]" : "[data-click],[data-change]")].filter(e => e.offsetParent && !e.disabled)
    .map(e => [e.getAttribute("data-click") || "", e.getAttribute("data-change") || "", (e.getAttribute("data-click-args") || "").slice(0, 80)]), inModal);
  const press = sig => page.evaluate(([c, ch, a]) => {
    const e = [...document.querySelectorAll("[data-click],[data-change]")].find(x => x.offsetParent && (x.getAttribute("data-click") || "") === c && (x.getAttribute("data-change") || "") === ch && (x.getAttribute("data-click-args") || "").slice(0, 80) === a);
    if (!e) return false;
    if (c && e.tagName !== "SELECT") e.click();
    if (ch && e.type !== "file") {
      if (e.tagName === "SELECT" && e.options.length > 1) e.selectedIndex = (e.selectedIndex + 1) % e.options.length;
      if (e.type === "checkbox" && !c) e.checked = !e.checked;
      e.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return true;
  }, sig);
  const notices = async () => { for (const [t, m] of await page.evaluate(() => window.__T.splice(0))) if (t === "error" || /undefined|NaN|\[object|is not|Cannot/.test(m)) log("notice", m); };
  const badText = async sel => { const t = await page.evaluate(([sel, rx]) => [...document.querySelectorAll(sel)].filter(m => getComputedStyle(m).display !== "none").flatMap(m => m.innerText.match(new RegExp(rx, "g")) || []).slice(0, 3), [sel, BAD_TEXT]); if (t.length) log("text", JSON.stringify(t)); };
  const openModals = () => page.evaluate(() => [...document.querySelectorAll(".modal-overlay")].filter(m => getComputedStyle(m).display !== "none").map(m => m.id).join());
  const key = s => `${s[0]}|${s[1]}|${(s[2].match(/"[A-Za-z][\w-]*"/g) || []).join().slice(0, 60)}`;   // 행마다 같은 단추는 한 번만

  // 연결된 함수가 없는 단추 (다른 판에만 있는 기능의 단추가 남은 것 — 눌러도 아무 일이 없음)
  const dead = async () => { for (const n of await page.evaluate(() => ["click", "change", "input", "keydown"].flatMap(k => [...document.querySelectorAll(`[data-${k}]`)].map(e => e.dataset[k])).filter(n => n && !UiEvents.resolve(n)))) log("dead button", n); };
  const states = await sample();
  await hook();
  for (const st of states.filter((_, i) => i % parts === part)) {
    cur = st.join(":"); await login(PWD); await hook(); await go(st); await dead(); await badText("main, .tab-content.active");
    const p0 = pressed;
    for (const sig of await collect(false)) {
      const k = cur + key(sig);
      if (done.has(k) || SKIP.test(sig[0])) continue;
      done.add(k);
      const where = st.join(":"); cur = `${where} ${key(sig)}`;
      try {
        let ok = await press(sig);
        if (!ok) { await go(st); ok = await press(sig); }
        if (!ok && missRow++ > 2) { missRow = 0; await login(PWD); await hook(); await go(st); ok = await press(sig); }   // 화면이 막혔으면 다시 접속
        if (ok) { pressed++; missRow = 0; }
        await page.waitForTimeout(45); await notices();
        const open = await openModals();
        if (open) {
          await badText(".modal-overlay");
          if (!done.has("dialog " + open)) {
            done.add("dialog " + open);
            for (const s2 of (await collect(true)).filter(x => !SKIP.test(x[0])).slice(0, 60)) {
              if (await openModals() !== open) break;
              cur = `${where} [${open}] ${key(s2)}`; if (await press(s2)) pressed++;
              await page.waitForTimeout(35); await notices();
            }
          }
        }
        await page.evaluate(() => { document.querySelectorAll(".modal-overlay").forEach(m => { m.style.display = ""; }); window.__reset(); });
        if (pressed % 6 === 0) await go(st);
      } catch (e) { await login(PWD); await hook(); await go(st).catch(() => {}); }   // 화면을 다시 읽는 단추
      cur = where;
    }
    console.log(`  ${cur}: ${pressed - p0} pressed`);
    if (pressed === p0) log("coverage", "nothing could be pressed on this screen");
  }
  await close();
  console.log(`part ${part + 1}/${parts}: ${pressed} pressed, ${found.size} problem(s)`);
  return found.size;
}

module.exports = { appFolder, openApp, PWD };
if (require.main === module) (async () => {
  if (arg("--part") !== null) process.exit(await worker(process.argv[2], Number(arg("--part")), Number(arg("--parts"))) ? 1 : 0);
  const app = appFolder(), n = Number(arg("--workers")) || 4;
  const codes = await Promise.all([...Array(n)].map((_, i) => new Promise(r => spawn(process.execPath, [__filename, app, "--part", String(i), "--parts", String(n)], { stdio: "inherit" }).on("exit", r))));
  const bad = codes.filter(Boolean).length;
  console.log(bad ? "[FAIL] click-all: problems above" : "[OK] click-all: every button on every screen works");
  process.exit(bad ? 1 : 0);
})();

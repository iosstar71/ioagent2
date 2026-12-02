// IOSTAR-Lens E2E (opens index.html over file://, like the closed-network PC)
//   node tools/tests/e2e/run_e2e.js            -> functional run (small samples)
//   node tools/tests/e2e/run_e2e.js --perf     -> also 500k-row CSV and XLSX timing
//   node tools/tests/e2e/run_e2e.js --shots <dir>  -> save screenshots
"use strict";
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright");
const { makeXlsx } = require(path.join(__dirname, "..", "..", "xlsx_writer.js"));

const ROOT = path.join(__dirname, "..", "..", "..");
const URL = "file://" + path.join(ROOT, "index.html");
const args = process.argv.slice(2);
const PERF = args.includes("--perf");
const shotDir = args.includes("--shots") ? args[args.indexOf("--shots") + 1] : null;

let pass = 0, fail = 0;
const fails = [];
async function step(name, fn) {
  const t0 = Date.now();
  try { await fn(); pass++; console.log("  ok   " + name + " (" + (Date.now() - t0) + " ms)"); }
  catch (e) { fail++; fails.push(name); console.log("  FAIL " + name + ": " + (e && e.message || e).split("\n")[0]); }
}
function assert(c, m) { if (!c) throw new Error(m || "assertion failed"); }

(async () => {
  // 실제 PC 처럼 UTF-8 지역 설정으로 (설정이 없으면 Linux Chromium 이 한글 내려받기 이름을 "download" 로 바꿈)
  const browser = await chromium.launch({ env: Object.assign({}, process.env, { LANG: "C.UTF-8", LC_ALL: "C.UTF-8" }) });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  if (process.env.LENS_DBG) page.on("console", m => console.log("PAGE", m.text()));
  page.on("pageerror", e => { errors.push("pageerror: " + e.message); if (process.env.LENS_DBG) console.log(e.stack); });
  page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
  page.on("dialog", d => { errors.push("native dialog used: " + d.message()); d.dismiss(); });
  const shot = async name => { if (shotDir) { await page.waitForTimeout(600); fs.mkdirSync(shotDir, { recursive: true }); await page.screenshot({ path: path.join(shotDir, name + ".png"), fullPage: false }); } };
  const notice = () => page.locator("#lensNotice .notice-text").textContent().catch(() => "");
  const waitIdle = async sel => page.waitForFunction(s => { const b = document.querySelector(s); return b && !b.disabled; }, sel, { timeout: process.env.LENS_T ? +process.env.LENS_T : 600000 });

  async function makeSample(kind, rows, fmt, withErrors) {
    await page.selectOption("#smpKind", kind);
    await page.evaluate(([r]) => { const s = document.getElementById("smpRows"); if (![...s.options].some(o => o.value === r)) s.add(new Option(r, r)); s.value = r; }, [String(rows)]);
    await page.selectOption("#smpFmt", fmt);
    await page.setChecked("#smpErr", !!withErrors);
    await page.click('[data-act="makeSample"]');
    await waitIdle('[data-act="makeSample"]');
    await page.waitForFunction(() => !document.getElementById("btnRead").disabled);
  }
  // 화면 이동: 분석 화면은 탭, 자료 설정 · 환경설정은 내림 메뉴 (js/app/screens.js)
  async function go(id) {
    const tab = page.locator('#nav .nav-tabs [data-screen="' + id + '"]');
    if (await tab.count()) await tab.click();
    else {
      const g = await page.evaluate(i => LensScreens.get(i).group, id);
      await page.click('[data-act="navMenu"][data-group="' + g + '"]');
      await page.click('#nav .nav-drop [data-screen="' + id + '"]');
    }
    await page.waitForSelector("#pane-" + id + ".active");
  }
  // 끌어 놓기: 위쪽 고정 줄에 가리지 않게 페이지를 맨 위로 올린 뒤 (영역 · 필드 목록이 화면 위쪽에 있음)
  async function dnd(src, dst, opts) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.dragAndDrop(src, dst, opts);
  }
  async function readNow() {
    await page.click("#btnRead");
    await waitIdle("#btnRead");
  }

  console.log("IOSTAR-Lens E2E: " + URL);
  await page.goto(URL);

  await step("page opens without login, engine starts", async () => {
    await page.waitForSelector("#pane-home.active");
    assert(await page.locator("#selTheme option").count() === 2, "two themes");
    await go("perf");
    await page.waitForFunction(() => /실행 중/.test(document.getElementById("envTable").textContent));
    await go("source");
  });

  await step("version from conf/app.ini shown in header and title; manual opens with images", async () => {
    const ver = await page.evaluate(() => APP_CONFIG.version);
    assert(/^\d+\.\d+\.\d+$/.test(ver), "version " + ver);
    assert((await page.locator("#appEdition").innerText()).indexOf("v" + ver) >= 0 && (await page.title()).indexOf("v" + ver) >= 0, "header/title");
    const [man] = await Promise.all([ctx.waitForEvent("page"), page.click('a[href="manual.html"]')]);
    await man.waitForLoadState();
    assert((await man.title()).indexOf("v" + ver) >= 0, "manual title");
    assert(await man.evaluate(() => document.images.length > 5 && [...document.images].every(i => i.complete && i.naturalWidth > 0)), "manual images");
    await man.close();
  });

  await step("state tab: guide when empty, one-click demo draws", async () => {
    await go("state");
    assert(await page.isVisible("#ivGuide") && !(await page.isVisible("#ivViewCard")), "guide shown");
    await page.click('[data-act="ivDemo"]');
    await page.waitForFunction(() => LensPage.ivDrawn, null, { timeout: 60000 });
    await go("state");
    assert(await page.isVisible("#ivViewCard") && !(await page.isVisible("#ivGuide")), "view shown");
    assert(await page.locator('#ivPresets .an-item').count() >= 5, "built-in presets");
    await shot("guide_after_demo");
  });

  await step("state presets: built-in, item picker, name order, user preset round trip", async () => {
    await page.click('#ivPresets [data-id="week"]');
    await page.waitForFunction(() => document.getElementById("ivRange").value === "7");
    await page.click('#ivPresets [data-id="problem"]');
    assert(/고장/.test(await page.$eval("#ivStateSel", s => s.selectedOptions[0].textContent)), "problem state picked");
    await page.click('#ivPresets [data-id="busy"]');
    await page.click('[data-act="ivPickItems"]');
    await page.waitForSelector(".dlg .pick-list");
    await page.fill(".dlg-search", "eq-00");
    await page.click('.dlg [data-pick="all"]');
    const n = await page.locator(".dlg .pick-list input:checked").count();
    assert(n === 9, "picked " + n);
    await page.click(".dlg-foot .btn:last-child");
    await page.selectOption("#ivOrder", "name");
    await page.click('[data-act="drawIntervals"]');
    await page.waitForFunction(() => /9개 표시 \(고른 것 · 이름순\)/.test(document.getElementById("ivMeta").textContent));
    await page.click('[data-act="ivSavePreset"]');
    await page.fill(".dlg-input", "EQ-00x 이름순");
    await page.click(".dlg-foot .btn:last-child");
    await page.waitForSelector('#ivPresets .an-item.user');
    await page.click('#ivPresets [data-id="all"]');
    await page.waitForFunction(() => LensPage.ivItems.length === 0 && document.getElementById("ivRange").value === "0");
    await page.click('#ivPresets .an-item.user');
    await page.waitForFunction(() => LensPage.ivItems.length === 9 && document.getElementById("ivOrder").value === "name");
  });

  await step("meta: data-shape presets fill interval fields", async () => {
    await go("source");
    await page.click('#ivShapes [data-shape="change"]');
    assert(await page.inputValue("#ivKind") === "" && await page.isChecked('input[name="ivMode"][value="single"]'), "change shape");
    await page.click('#ivShapes [data-shape="multi"]');
    assert(await page.inputValue("#ivKind") === "구분" && await page.isChecked('input[name="ivMode"][value="multi"]'), "multi shape");
    await page.click('#ivShapes [data-shape="pair"]');
    assert(await page.inputValue("#ivKind") === "구분" && await page.isChecked('input[name="ivMode"][value="single"]'), "pair shape");
  });

  await step("unreadable file shows the single message only", async () => {
    await page.setInputFiles("#fileInput", { name: "보호됨.xlsx", mimeType: "application/octet-stream", buffer: Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(2000)]) });
    await page.waitForSelector(".dlg");
    const body = await page.locator(".dlg-body").textContent();
    assert(body === "읽을 수 없는 파일입니다. 원본 파일을 확인해 주세요.", "message: " + body);
    await page.click(".dlg-foot .btn");
  });

  await step("events sample (CSV, 20k rows) -> meta suggestion with interval config", async () => {
    await makeSample("events", 20000, "csv");
    const roles = await page.$$eval('#metaCols tr[data-i] [data-f="role"]', s => s.map(x => x.value));
    assert(roles.join(",") === "dim,event,event,date,dim", "roles " + roles);
    assert(await page.isChecked("#ivOn"), "interval toggle on");
    assert(await page.inputValue("#ivKind") === "구분", "kind col");
    assert(/시작/.test(await page.inputValue("#ivStartVals")) && /종료/.test(await page.inputValue("#ivEndVals")), "start/end values");
  });

  await step("save meta to IndexedDB", async () => {
    await page.fill("#mName", "설비 이벤트 (시험)");
    await page.fill("#mHint", "설비이벤트");
    await page.click('[data-act="saveMeta"]');
    await page.waitForFunction(() => document.getElementById("selMeta").options.length > 1);
  });

  await step("read events -> result + intervals with quality metrics", async () => {
    await readNow();
    await page.waitForSelector("#pane-result.active");
    const kpi = await page.locator("#resultBox .kpi").first().textContent();
    assert(/20,000/.test(kpi), "rows kpi " + kpi);
    await page.waitForFunction(() => document.querySelectorAll("#ivKpis .kpi").length >= 10, null, { timeout: 30000 });
    const k = await page.locator("#ivKpis").textContent();
    assert(/중복 시작/.test(k) && /시작 없는 종료/.test(k), "quality kpis");
    const dup = await page.evaluate(() => LensPage.ivRes.quality);
    assert(dup.dupStart > 0 && dup.orphanEnd > 0 && dup.inferred > 0 && dup.unsorted > 0, "anomalies detected " + JSON.stringify(dup));
    await go("state");
    await page.waitForFunction(() => LensPage.ivDrawn);
    const issues = await page.locator("#ivIssues tbody tr").count();
    assert(issues > 0, "issue list");
    await shot("04_state");
  });

  await step("state view: exclude estimated, 7-day range", async () => {
    await page.setChecked("#ivIncEst", false);
    await page.selectOption("#ivRange", "7");
    await page.click('[data-act="drawIntervals"]');
    await waitIdle('[data-act="drawIntervals"]');
    assert(/추정 구간 빼고/.test(await page.locator("#ivMeta").textContent()), "meta shows excluded");
    await page.setChecked("#ivIncEst", true);
    await page.selectOption("#ivRange", "1");
  });

  await step("production sample (XLSX, 20k, with errors) -> column/row errors", async () => {
    await go("source");
    await makeSample("prod", 20000, "xlsx", true);
    const roles = await page.$$eval('#metaCols tr[data-i] [data-f="role"]', s => s.map(x => x.value));
    assert(roles[0] === "date" && roles[9] === "key" && roles[11] === "measure", "roles " + roles);
    // add a rule: 공장 allowed values
    await page.fill('#metaCols tr[data-i="2"] [data-f="allowed"]', "본사공장, 제2공장");
    await readNow();
    await page.waitForSelector("#pane-result.active");
    const txt = await page.locator("#resultBox").textContent();
    assert(/내용 오류 — 열별/.test(txt) && /허용 값 아님/.test(txt) && /자료형/.test(txt), "error summary");
    const firstErr = await page.locator("#resultBox table").nth(1).locator("tbody tr").first().textContent();
    assert(/\d/.test(firstErr), "row error " + firstErr);
    await shot("02_result");
  });

  const kinds = ["trend", "stacked", "heatmap", "treemap", "sunburst", "pareto", "scatter", "boxplot", "histogram", "calendar", "table"];
  for (const k of kinds) {
    await step("analysis: " + k, async () => {
      await go("analysis");
      await page.click('.an-item[data-id="' + k + '"]');
      if (k === "heatmap") { await page.selectOption('#anForm [data-f="dim"]', "라인"); await page.selectOption('#anForm [data-f="dim2"]', "작업시각"); }
      if (k === "trend") { await page.selectOption('#anForm [data-f="date"]', "일자"); await page.selectOption('#anForm [data-f="date-bucket"]', "month"); await page.selectOption('#anForm [data-f="split"]', "공장"); await page.selectOption('#anForm [data-f="fn"]', "sum"); await page.selectOption('#anForm [data-f="mcol"]', "생산수량"); }
      if (k === "pareto") { await page.selectOption('#anForm [data-f="dim"]', "비고"); }
      await page.click('[data-act="runAnalysis"]');
      await waitIdle('[data-act="runAnalysis"]');
      const meta = await page.locator("#anMeta").textContent();
      assert(/집계/.test(meta), "meta " + meta);
      if (k !== "table") assert(await page.locator("#anChart canvas").count() > 0, "canvas");
      if (k === "trend" || k === "heatmap" || k === "pareto") await shot("03_" + k);
    });
  }

  await step("filter by dimension value + date range", async () => {
    await page.click('.an-item[data-id="stacked"]');
    await page.selectOption("#fCol", "공장");
    await page.waitForFunction(() => document.getElementById("fVals").options.length > 1);
    await page.selectOption("#fVals", ["본사공장"]);
    await page.selectOption("#fDate", "일자");
    await page.fill("#fFrom", "2026-03-01"); await page.fill("#fTo", "2026-03-31");
    await page.click('[data-act="runAnalysis"]');
    await waitIdle('[data-act="runAnalysis"]');
    const meta = await page.locator("#anMeta").textContent();
    assert(/거르기 2/.test(meta), meta);
    const rows = await page.evaluate(() => LensPage.anLast.res.rows);
    assert(rows > 0 && rows < 3000, "filtered rows " + rows);
  });

  await step("theme switch redraws (dark)", async () => {
    await page.selectOption("#selTheme", "dark");
    await page.waitForTimeout(300);
    assert(await page.evaluate(() => document.body.getAttribute("data-theme")) === "dark");
    await shot("03_dark");
    await page.selectOption("#selTheme", "light");
    await page.selectOption("#selScale", "1.15");
    assert(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--fs-scale").trim()) === "1.15");
    await page.selectOption("#selScale", "1");
  });

  await step("IndexedDB save + load without re-reading the file", async () => {
    await go("save");
    await page.click('#pane-save [data-act="saveDataset"]');
    await waitIdle('#pane-save [data-act="saveDataset"]');
    await page.waitForSelector('#dsList [data-act="loadDataset"]');
    await page.click('#dsList [data-act="loadDataset"]');
    await page.waitForSelector("#pane-result.active");
    assert(/IndexedDB 불러오기/.test(await page.locator("#perfTable").textContent()), "perf log");
  });

  await step("backup JSON round trip", async () => {
    await go("save");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-act="backupAll"]')]);
    const p = await dl.path();
    await page.setInputFiles('#pane-save input[type="file"]', p);
    await page.waitForSelector("#pane-result.active");
    assert(/20,000/.test(await page.locator("#resultBox .kpi").first().textContent()), "rows after restore");
  });

  await step("append mode adds rows", async () => {
    await go("source");
    await makeSample("prod", 5000, "csv");
    await page.check('input[name="mReload"][value="append"]');
    // the previous dataset was the 20k production table (restored) -> confirm append
    await page.click("#btnRead");
    await page.waitForSelector(".dlg");
    await page.click(".dlg-foot .btn:last-child");
    await waitIdle("#btnRead");
    const rows = await page.evaluate(() => LensPage.loaded.rowCount);
    assert(rows === 25000, "rows " + rows);
  });

  await step("data model: demo bundle (masters + code table + event history) combines with match checks", async () => {
    await go("model");
    await page.click('[data-act="demoModel"]');
    await page.waitForFunction(() => LensPage.loaded && LensPage.loaded.meta.modelId && LensPage.ivDrawn, null, { timeout: 60000 });
    const rels = await page.locator("#mdRels").innerText();
    assert(/일치 99\.\d%/.test(rels) && /EQ-099/.test(rels) && /9999/.test(rels) && /일치 100%/.test(rels), "relation checks " + rels.slice(0, 200));
    const cols = await page.evaluate(() => LensPage.loaded.columns.map(c => c.name));
    assert(cols.includes("라인.공장") && cols.includes("상태코드.상태명"), "virtual columns");
    const q = await page.evaluate(() => LensPage.ivRes.quality);
    assert(q.intervals > 9000 && q.unknownKind > 0, "intervals via code table " + JSON.stringify(q));
    await shot("model");
  });

  await step("OLAP drag & drop: hierarchy to rows, two column levels, reorder, chip filter, drill-down, detail, CSV", async () => {
    await go("olap");
    await page.waitForFunction(() => LensPage.olapCube);
    await page.evaluate(() => { LensPage.olap.rows = []; LensPage.olap.cols = []; LensPage.olap.filters = {}; LensPage.renderOlap(); });
    // 계층을 행으로 끌어 놓기 → 3단계
    await dnd('#olapDimList li.hier:has-text("설비 계층")', "#olapZoneRows");
    await page.waitForFunction(() => LensPage.olap.rows.length === 3);
    // 열 2단계: 발생시각(주) › 상태 분류
    const nm = n => '#olapDimList li[data-dim="' + n + '"] > span:first-of-type';
    await page.selectOption('#olapDimList select[data-bucket-for="이벤트.발생시각"]', "week");
    await dnd(nm("이벤트.발생시각"), "#olapZoneCols");
    await dnd(nm("상태코드.분류"), "#olapZoneCols");
    await page.waitForFunction(() => LensPage.olapCube && LensPage.olapColDims.length === 2);
    const cube = await page.evaluate(() => ({ cols: LensPage.olapCube.columns.map(c => c.kind), lv1: LensPage.olapCube.rowRoot.list.length }));
    assert(cube.cols.filter(k => k === "sub").length >= 3 && cube.cols[cube.cols.length - 1] === "grand", "nested columns with subtotals " + cube.cols.join());
    assert(cube.lv1 === 4, "plants + 기준 없음");
    // 측정값을 값 영역으로 끌어 놓기 (계산 · 이벤트 수)
    await dnd('#olapMeasList li[data-meas="expr|이벤트 수"] > span', "#olapZoneValues");
    await page.waitForFunction(() => LensPage.olapComp && LensPage.olapComp.measures.length === 2);
    const tot = await page.evaluate(() => LensOlap.measureValue(LensPage.olapComp.measures[0], LensPage.olapCube.value(LensPage.olapCube.rowRoot, LensPage.olapCube.colRoot)));
    assert(tot === 20000, "grand total " + tot);
    // 칩 끌어 순서 바꾸기: 분류를 열 맨 앞으로
    await dnd('#olapZoneCols .chip[data-dimid="상태코드.분류"] > span:first-child', '#olapZoneCols .chip[data-dimid="이벤트.발생시각|week"]', { targetPosition: { x: 3, y: 10 } });
    await page.waitForFunction(() => LensPage.olap.cols[0].col === "상태코드.분류");
    // 칩 ▾ 값 고르기
    await page.click('#olapZoneCols .chip[data-dimid="상태코드.분류"] [data-act="olapChipFilter"]');
    await page.waitForSelector("#olapPop:not(.hidden)");
    await page.uncheck("#olapPopAll");
    await page.check('#olapPopList input[value="고장"]');
    await page.click('[data-act="olapPopApply"]');
    await page.waitForFunction(() => /필터 1/.test(document.getElementById("olapMeta").textContent));
    const ft = await page.evaluate(() => LensPage.olapCube.value(LensPage.olapCube.rowRoot, LensPage.olapCube.colRoot).count);
    assert(ft > 0 && ft < 3000, "filtered " + ft);
    // 접기 → ▸ 하나 펼치기
    await page.click('[data-act="olapExpand"][data-level="1"]');
    assert(await page.locator("#olapTable tbody tr").count() === 5, "collapsed: 4 + total");
    await page.click("#olapTable button.tg >> nth=0");
    assert(await page.locator("#olapTable tbody tr").count() > 5, "drill down");
    // 상세 내역
    await page.dblclick("#olapTable td[data-c] >> nth=0");
    await page.waitForSelector("#olapDetail:not(.hidden)");
    assert(/상세 내역: .*분류=고장/.test(await page.locator("#olapDetailTitle").innerText()), "detail title");
    await page.click('[data-act="olapDetailClose"]');
    // 목록으로 끌어 놓아 빼기
    await dnd('#olapZoneCols .chip[data-dimid="이벤트.발생시각|week"] > span:first-child', "#olapFind");
    await page.waitForFunction(() => LensPage.olap.cols.length === 1);
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-act="olapCsv"]')]);
    assert(/다차원분석/.test(dl.suggestedFilename()), "csv name " + dl.suggestedFilename());
    await shot("olap");
  });

  await step("다차원 분석 UX: search, click menu, value chips, sticky header, header sort, undo, column overflow, auto threshold", async () => {
    const menu = async (sel, item) => { await page.click(sel); await page.waitForSelector("#olapMenu:not(.hidden)"); await page.click('#olapMenu button:has-text("' + item + '")'); };
    // 필드 찾기
    await page.fill("#olapFind", "분류");
    const shown = await page.$$eval("#olapDimList li.dim:not(.hidden):not(.hier)", ls => ls.map(l => l.getAttribute("data-dim")));
    assert(shown.length >= 1 && shown.every(n => /분류/.test(n)), "find " + shown.join());
    await page.fill("#olapFind", "");
    // 누르기 메뉴: 상태명 → 열, 앞으로
    await menu('#olapDimList li[data-dim="상태코드.상태명"] > span:first-of-type', "열에 넣기");
    await page.waitForFunction(() => LensPage.olap.cols.length === 2 && LensPage.olap.cols[1].col === "상태코드.상태명");
    await menu('#olapZoneCols .chip[data-dimid="상태코드.상태명"] > span:first-child', "앞으로");
    await page.waitForFunction(() => LensPage.olap.cols[0].col === "상태코드.상태명" && LensPage.olapColDims && LensPage.olapColDims[0].col === "상태코드.상태명");
    // 값 칩: 숫자 열이 있으면 같은 열을 두 번 → 합계 · 평균
    const numCol = await page.evaluate(() => (LensPage.loaded.columns.find(c => c.kind === "num" && c.type !== "date" && c.type !== "datetime") || {}).name);
    if (numCol) {
      const li = '#olapMeasList li[data-meas-col="' + numCol + '"] > span';
      await menu(li, "값에 넣기");
      await menu(li, "값에 넣기");
      await page.waitForFunction(c => LensPage.olap.meas.includes("sum|" + c) && LensPage.olap.meas.includes("avg|" + c), numCol);
      await page.click('#olapZoneValues .chip[data-meas="avg|' + numCol + '"] [data-act="olapChipRemove"]');
      await page.click('#olapZoneValues .chip[data-meas="sum|' + numCol + '"] [data-act="olapChipRemove"]');
    }
    await page.waitForFunction(() => LensPage.olap.meas.length === 2 && LensPage.olapComp.measures.length === 2);
    // 여러 줄 머리글: 줄마다 고정 위치가 내려감
    const tops = await page.$$eval("#olapTable thead tr", trs => trs.map(tr => { const th = Array.from(tr.querySelectorAll("th")).find(t => !t.classList.contains("corner")); return th ? parseFloat(th.style.top) : -1; }));
    assert(tops.length === 3 && tops[0] === 0 && tops[1] > tops[0] && tops[2] > tops[1], "sticky tops " + tops.join());
    // 머리글 눌러 값 순 정렬 (총계 · 건수)
    await page.click('#olapTable th.grand[data-sort-m="0"].sortable');
    const vals = () => page.evaluate(() => { const c = LensPage.olapCube, m = LensPage.olapComp.measures[0]; return c.rowRoot.list.filter(n => n.label !== "(기준 없음)").map(n => LensOlap.measureValue(m, c.value(n, c.colRoot))); });
    let v = await vals();
    assert(v.every((x, i) => i === 0 || v[i - 1] >= x), "desc " + v);
    assert(await page.locator("#olapTable th.sorted").innerText().then(t => /▼/.test(t)), "sorted mark");
    await page.click('#olapTable th.grand[data-sort-m="0"].sortable');
    v = await vals();
    assert(v.every((x, i) => i === 0 || v[i - 1] <= x), "asc " + v);
    // 되돌리기 (Ctrl+Z)
    const before = await page.evaluate(() => JSON.stringify(LensPage.olap.cols));
    await menu('#olapZoneCols .chip[data-dimid="상태코드.상태명"] > span:first-child', "빼기");
    await page.waitForFunction(() => LensPage.olap.cols.length === 1);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press("Control+z");
    await page.waitForFunction(b => JSON.stringify(LensPage.olap.cols) === b, before);
    await page.waitForFunction(() => LensPage.olapColDims.length === 2);
    // 열이 넘칠 때 → [큰 순 일부 + 기타로 보기]
    const lim = await page.evaluate(async () => {
      LensPage.olap.filters = {};
      LensPage.olap.cols = [{ col: "이벤트.발생시각", bucket: "day" }, { col: "상태코드.분류" }];
      LensPage.renderZones();
      await LensPage.runOlap();
      const n = LensPage.olapCube.columns.length * LensPage.olapComp.measures.length, l = Math.max(50, Math.floor(n * 0.6));
      if (n <= l) throw new Error("not enough columns " + n);
      LensLimits.set({ olapCols: l });
      await LensPage.runOlap();
      return l;
    });
    await page.waitForSelector("#olapKeepBtn");
    await page.click("#olapKeepBtn");
    await page.waitForFunction(l => LensPage.olap.colKeep && LensPage.olapCube && LensPage.olapCube.columns.length * LensPage.olapComp.measures.length <= l && document.querySelector("#olapTable table"), lim);
    assert(await page.evaluate(() => LensPage.olapCube.colRoot.list.some(n => n.label === "기타")), "기타 column");
    await page.evaluate(() => { LensLimits.reset(); });
    // 자동 집계 한도: 자료가 한도보다 크면 자동으로 돌지 않고 [집계] 안내
    await page.evaluate(() => { LensLimits.set({ olapAutoRows: 1000 }); LensPage.updateAutoUi(); });
    const seq = await page.evaluate(() => LensPage._olapSeq);
    await menu('#olapZoneCols .chip[data-dimid="이벤트.발생시각|day"] > span:first-child', "빼기");
    await page.waitForSelector("#olapNeedRun");
    await page.waitForTimeout(400);
    assert(await page.evaluate(s => LensPage._olapSeq === s, seq), "no auto run over threshold");
    assert(await page.isDisabled("#olapAuto"), "auto disabled");
    assert(await page.evaluate(() => document.getElementById("olapRunBtn").classList.contains("attn")), "run button highlighted");
    await shot("olap_manual");
    await page.click("#olapRunBtn");
    await page.waitForFunction(() => LensPage.olapColDims.length === 1 && !document.getElementById("olapRunBtn").classList.contains("attn"));
    await page.evaluate(() => { LensLimits.reset(); LensPage.updateAutoUi(); });
    assert(!(await page.isDisabled("#olapAuto")), "auto back");
  });

  await step("OLAP on interval table: saved model views (hours by plant/line x state class)", async () => {
    await go("state");
    await page.click('[data-act="ivToOlap"]');
    await page.waitForSelector("#pane-olap.active");
    assert(await page.inputValue("#olapSrcSel") === "ivtable", "source switched");
    await page.evaluate(() => { LensPage.olapCube = null; });
    await page.click('#olapViews .an-item >> nth=0');
    await page.waitForFunction(() => LensPage.olapCube && LensPage.olapColDims.length === 1 && LensPage.olapColDims[0].col === "상태코드.분류");
    const hours = await page.evaluate(() => LensOlap.measureValue(LensPage.olapComp.measures[0], LensPage.olapCube.value(LensPage.olapCube.rowRoot, LensPage.olapCube.colRoot)));
    const q = await page.evaluate(() => LensPage.ivRes ? LensPage.ivRes.quality.totalMs / 3600000 : null);
    assert(Math.abs(hours - q) < 0.01, "hours " + hours + " vs " + q);
    await page.click('#olapViews .an-item >> nth=1');
    await page.waitForFunction(() => LensPage.olapCube && LensPage.olapColDims.length === 2 && /필터 1/.test(document.getElementById("olapMeta").textContent));
    await page.click('[data-act="olapSaveView"]');
    await page.fill(".dlg-input", "내 보기");
    await page.click(".dlg-foot .btn:last-child");
    await page.waitForFunction(() => LensPage.models.find(m => m.id === "smp_model").olapViews.some(v => v.name === "내 보기" && v.cols.length === 2));
    // 값 칩: 같은 숫자 열을 두 번 넣으면 합계 · 평균, 칩에서 계산 바꾸기
    const numCol = await page.evaluate(() => (LensPage.olapColumns().find(c => c.kind === "num" && c.type !== "date" && c.type !== "datetime") || {}).name);
    assert(numCol, "interval table has a numeric column");
    const li = '#olapMeasList li[data-meas-col="' + numCol + '"] > span';
    for (let k = 0; k < 2; k++) { await page.click(li); await page.waitForSelector("#olapMenu:not(.hidden)"); await page.click('#olapMenu button:has-text("값에 넣기")'); }
    await page.waitForFunction(c => LensPage.olapComp && LensPage.olapComp.measures.some(m => m.label === "합계 · " + c.split(".").pop()) && LensPage.olapComp.measures.some(m => m.label === "평균 · " + c.split(".").pop()), numCol);
    await page.selectOption('#olapZoneValues .chip[data-meas="avg|' + numCol + '"] select', "max");
    await page.waitForFunction(c => LensPage.olap.meas.includes("max|" + c) && LensPage.olapComp.measures.some(m => /^최대/.test(m.label)), numCol);
    const mm = await page.evaluate(c => { const cu = LensPage.olapCube, ms = LensPage.olapComp.measures; const i = ms.findIndex(m => /^최대/.test(m.label)), j = ms.findIndex(m => /^합계/.test(m.label)); return [LensOlap.measureValue(ms[i], cu.value(cu.rowRoot, cu.colRoot)), LensOlap.measureValue(ms[j], cu.value(cu.rowRoot, cu.colRoot))]; }, numCol);
    assert(mm[0] > 0 && mm[1] >= mm[0], "max <= sum " + mm);
    await shot("olap_iv");
  });

  await step("combining over the size limit warns and does not combine", async () => {
    await page.evaluate(() => LensEngine.call("setLimits", { limits: { modelExtraMB: 1 } }));
    const before = await page.evaluate(() => LensPage.loaded.fileName);
    await go("model");
    await page.click('[data-act="applyModel"]');
    await page.waitForSelector(".dlg");
    assert(/조합 크기 경고/.test(await page.locator(".dlg-head").innerText()) && /메모리/.test(await page.locator(".dlg-body").innerText()), "warning dialog");
    await page.click(".dlg-foot .btn");
    assert(/조합하지 않았습니다/.test(await page.locator("#mdChecks").innerText()), "check box message");
    assert(await page.evaluate(() => LensPage.loaded.fileName) === before, "data unchanged");
    await page.evaluate(() => LensEngine.call("setLimits", { reset: true }));
    assert(await page.evaluate(() => LensPage.limitHits.some(h => h.key === "modelExtraMB")), "limit hit recorded");
  });

  await step("state view: day start 05:00, filter by master attribute (공장), lane limit from limits screen", async () => {
    await go("state");
    assert(await page.inputValue("#ivDayStart") === "05:00", "day start from model");
    await page.click('#ivPresets [data-id="busy"]');
    await page.waitForFunction(() => /05:00 ~ .* 05:00/.test(document.getElementById("ivMeta").textContent));
    const firstHour = await page.evaluate(() => LensPage.charts.ivHeatWeek.getOption().xAxis[0].data[0]);
    assert(firstHour === "05시", "heat starts at day start " + firstHour);
    await page.click('[data-act="ivPickAttr"]');
    await page.waitForSelector(".dlg .attr-col");
    await page.selectOption(".dlg .attr-col", "라인.공장");
    await page.waitForFunction(() => [...document.querySelectorAll(".dlg .pick-list input")].some(i => i.value === "본사공장"));
    await page.check('.dlg .pick-list input[value="본사공장"]');
    await page.click(".dlg-foot .btn:last-child");
    await page.waitForFunction(() => /거르기 라인\.공장 1개 값/.test(document.getElementById("ivMeta").textContent));
    const lanesOk = await page.evaluate(async () => {
      const r = await LensEngine.call("ivQuery", { id: "current", what: "items", opts: { attr: LensPage.ivAttr } });
      return r.length;
    });
    assert(lanesOk > 10 && lanesOk < 40, "items in 본사공장 " + lanesOk);
    assert(/거르기: 공장 = 본사공장/.test(await page.locator("#ivAttrBtn").innerText()), "button label");
    // 한도 화면: 스윔레인 줄 10 → 그리면 '제한된 작업'에 남음
    await go("perf");
    await page.fill('#limitsTable [data-limit="laneItems"]', "10");
    await page.click('[data-act="saveLimits"]');
    await go("state");
    await page.click('[data-act="drawIntervals"]');
    await page.waitForFunction(() => /중 10개 표시/.test(document.getElementById("ivMeta").textContent));
    assert(await page.evaluate(() => LensPage.limitHits.some(h => h.key === "laneItems")), "lane limit hit");
    await page.click('[data-act="ivSavePreset"]');
    await page.fill(".dlg-input", "본사공장 05시");
    await page.click(".dlg-foot .btn:last-child");
    await page.waitForSelector('#ivPresets .an-item.user');
    const saved = await page.evaluate(() => LensPage.models.find(m => m.id === "smp_model").viewPresets.find(p => p.name === "본사공장 05시"));
    assert(saved && saved.dayStart === "05:00" && saved.attr.values[0] === "본사공장", "preset keeps day start + filter");
    await shot("state_filter");
    await go("perf");
    await shot("limits");
    await page.click('[data-act="resetLimits"]');
    await page.click(".dlg-foot .btn:last-child");
  });

  await step("file larger than the row limit is read up to the limit with a warning", async () => {
    await page.evaluate(() => { LensLimits.set({ readRows: 10000 }); return LensPage.pushLimits(); });
    await go("source");
    await makeSample("events", 12000, "csv");
    await page.check('input[name="mReload"][value="replace"]');
    await readNow();
    await page.waitForSelector("#pane-result.active");
    assert(await page.evaluate(() => LensPage.loaded.rowCount) === 10000, "rows capped");
    assert(/10,000행\)보다 커서/.test(await page.locator("#resultBox").innerText()), "warning shown");
    await page.evaluate(() => { LensLimits.reset(); return LensPage.pushLimits(); });
  });

  await step("backends: local storage in use, server stub shown; remote source works against a fake server", async () => {
    await go("save");
    await page.waitForFunction(() => /사용 중/.test(document.getElementById("backendTable").textContent));
    const t = await page.locator("#backendTable").innerText();
    assert(/이 PC \(IndexedDB\)\s+사용 중/.test(t) && /서버 \(Lens 서버판\)\s+서버판에서/.test(t) && /DB 조회/.test(t), "backend table " + t);
    assert(await page.evaluate(() => LensStore.mode) === "local", "local mode");
    // 가짜 서버: 등록된 조회 q1 → CSV (머리 X-Lens-Truncated)
    await ctx.route("http://lens.test/**", route => route.fulfill({ status: 200, contentType: "text/csv; charset=utf-8", headers: { "X-Lens-Truncated": "1", "Access-Control-Expose-Headers": "X-Lens-Truncated" }, body: "설비,상태,값\r\nEQ-1,가동,1.5\r\nEQ-2,고장,2\r\n" }));
    const r = await page.evaluate(async () => {
      const source = { type: "remote", url: "http://lens.test/api/lens/sources/q1/run", queryId: "q1", params: { from: "2026-01-01" }, name: "q1" };
      const pr = await LensEngine.call("probe", { source, opts: {} });
      const meta = LensCols.newMeta("원격");
      meta.columns = pr.suggest;
      const ld = await LensEngine.call("load", { source, meta, datasetId: "remote_test", mode: "replace" });
      await LensEngine.call("drop", { id: "remote_test" });
      return { header: pr.header, rows: ld.rowCount, src: ld.source, limit: ld.report.rowLimit };
    });
    assert(r.header.join() === "설비,상태,값" && r.rows === 2 && r.src.type === "remote" && r.limit && r.limit.server, JSON.stringify(r));
    await ctx.unroute("http://lens.test/**");
  });

  await step("downloaded CSV neutralizes formulas from the data (CSV injection)", async () => {
    await go("source");
    await page.setInputFiles("#fileInput", { name: "수식.csv", mimeType: "text/csv", buffer: Buffer.from("구분,값\r\n=1+1,3\r\n@SUM(A1),-2\r\n정상,5\r\n", "utf-8") });
    await page.waitForFunction(() => document.querySelectorAll("#metaCols tr[data-i]").length === 2);
    await page.check('input[name="mReload"][value="replace"]');
    await readNow();
    await go("analysis");
    await page.click('.an-item[data-id="table"]');
    await page.selectOption('#anForm [data-f="dim"]', "구분");
    await page.click('[data-act="runAnalysis"]');
    await waitIdle('[data-act="runAnalysis"]');
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-act="downloadAnTable"]')]);
    const text = fs.readFileSync(await dl.path(), "utf-8");
    assert(text.indexOf("'=1+1") >= 0 && text.indexOf("'@SUM(A1)") >= 0 && !/(^|\n)=1\+1/.test(text), "csv " + JSON.stringify(text));
  });

  await step("17-digit time key: CSV text read as datetime, Excel number warns", async () => {
    await go("source");
    const csv = "설비,상태,타임키\r\nEQ-1,가동,20261201112023412\r\nEQ-1,정지,20261201113000001\r\n";
    await page.setInputFiles("#fileInput", { name: "타임키.csv", mimeType: "text/csv", buffer: Buffer.from(csv, "utf-8") });
    await page.waitForFunction(() => document.querySelectorAll('#metaCols tr[data-i]').length === 3);
    const t = await page.$$eval('#metaCols tr[data-i="2"] select', s => s.map(x => x.value));
    assert(t.join(",") === "date,datetime", "suggest " + t);
    await page.check('input[name="mReload"][value="replace"]');
    await readNow();
    await page.waitForSelector("#pane-result.active");
    const max = await page.evaluate(() => LensEngine.call("profile", { id: "current" }).then(p => p.find(x => x.name === "타임키")));
    assert(max.min === Date.UTC(2026, 11, 1, 11, 20, 23, 412) && max.blank === 0, "parsed " + JSON.stringify(max));
    await go("source");
    const xbuf = makeXlsx([{ name: "S", rows: [["설비", "타임키"], ["EQ-1", 20261201112023400], ["EQ-2", 20261201113000000]] }]);
    await page.setInputFiles("#fileInput", { name: "타임키숫자.xlsx", mimeType: "application/octet-stream", buffer: xbuf });
    await page.waitForFunction(() => document.querySelectorAll('#metaCols tr[data-i]').length === 2);
    await readNow();
    await page.waitForSelector("#pane-result.active");
    assert(/15자리까지만/.test(await page.locator("#resultBox").textContent()), "precision warning shown");
  });

  await step("menu: fixed at top while scrolling, names from one registry", async () => {
    await go("olap");
    await page.evaluate(() => window.scrollTo(0, 3000));
    const navTop = await page.evaluate(() => document.getElementById("nav").getBoundingClientRect().top);
    assert(navTop >= 0 && navTop < 80, "nav stays at top " + navTop);
    const tabs = await page.$$eval("#nav .nav-tabs [data-screen]", b => b.map(x => x.textContent));
    assert(tabs.join("|") === "내 자료|다차원 분석|그래프|상태 구간", "work tabs " + tabs.join("|"));
    assert(await page.evaluate(() => !/[0-9]번 탭/.test(document.body.innerText)), "no '번 탭' wording on screen");
    await go("model");
    assert(/자료 설정 · 자료 모델/.test(await page.locator('.nav-grp[data-group="setup"]').innerText()), "group shows current screen");
  });

  await step("home: my data list, file read with meta auto-match (append), save and open the model", async () => {
    await page.click("#navCur");
    await page.waitForSelector("#pane-home.active");
    await page.waitForSelector('#homeList [data-act="homeOpenModel"][data-id="smp_model"]');
    // 처음 보는 모양 → 메타정보 화면으로
    await page.setInputFiles("#homeFile", { name: "모르는파일.csv", mimeType: "text/csv", buffer: Buffer.from("가,나\r\n1,2\r\n", "utf-8") });
    await page.waitForSelector("#homeReadBox .hr-step.bad");
    await page.click('#homeReadBox [data-act="homeToSetup"]');
    await page.waitForSelector("#pane-source.active");
    await page.waitForFunction(() => /모르는파일/.test(document.getElementById("fileInfo").textContent));
    // 이벤트 메타정보를 '더함'으로 → 같은 모양 파일은 저장된 표 뒤에 이어 붙임
    await page.evaluate(async () => { const m = (await LensStore.listMetas()).find(x => x.id === "smp_이벤트"); m.reload = "append"; await LensStore.saveMeta(m); });
    await page.click("#navCur");
    const before = await page.evaluate(async () => (await LensStore.listDatasets()).find(d => d.id === "ds_smp_이벤트").rowCount);
    const csv = "설비코드,이벤트코드,발생시각,작업자,비고\r\nEQ-001,1100,2026-02-01 06:00:00,W001,x\r\nEQ-001,1101,2026-02-01 07:00:00,W001,y\r\n";
    await page.setInputFiles("#homeFile", { name: "설비이벤트이력_2월.csv", mimeType: "text/csv", buffer: Buffer.from(csv, "utf-8") });
    await page.waitForSelector("#homeReadBox .hr-step.ok");
    const txt = await page.locator("#homeReadBox").innerText();
    assert(/이벤트/.test(txt) && /더합니다/.test(txt) && /파일에만 있는 열 1개/.test(txt), "match + append plan: " + txt);
    await page.click('#homeReadBox [data-act="homeRead"]');
    await page.waitForFunction(n => LensPage.loaded && LensPage.loaded.rowCount === n + 2, before);
    await page.click('#homeReadBox [data-act="homeSave"][data-model="smp_model"]');
    await page.waitForSelector("#pane-olap.active");
    await page.waitForFunction(n => LensPage.loaded.meta.modelId === "smp_model" && LensPage.loaded.rowCount === n + 2, before);
    assert(await page.evaluate(n => LensStore.listDatasets().then(l => l.find(d => d.id === "ds_smp_이벤트").rowCount === n + 2), before), "saved table grew");
    assert(/설비 이벤트/.test(await page.locator("#navCur").innerText()), "current data shown in menu");
    await go("home");
    await shot("home");
  });

  await step("storage held by an old-version window: home says so (no endless loading), retry works after it closes", async () => {
    const ctx2 = await browser.newContext();
    const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "lens-old-"));
    const oldHtml = path.join(dir, "old.html");
    fs.writeFileSync(oldHtml, '<!doctype html><script>const r=indexedDB.open("iostar-lens",1);r.onupgradeneeded=()=>r.result.createObjectStore("metas",{keyPath:"id"});r.onsuccess=()=>{window.db=r.result;document.title="held";};</script>');
    const old = await ctx2.newPage();
    await old.goto("file://" + oldHtml);
    await old.waitForFunction(() => document.title === "held");
    const p2 = await ctx2.newPage();
    await p2.goto(URL);
    await p2.waitForSelector("#homeList .check-bad", { timeout: 10000 });
    assert(/다른 Lens 창을 모두 닫은 뒤/.test(await p2.locator("#homeList").innerText()), "blocked reason shown");
    await old.evaluate(() => window.db.close());
    await p2.click('[data-act="homeRetry"]');
    await p2.waitForFunction(() => !document.querySelector("#homeList .check-bad") && !/불러오는 중/.test(document.getElementById("homeList").textContent), null, { timeout: 10000 });
    await ctx2.close();
  });

  await step("no native alert/confirm and no page errors", async () => {
    assert(!errors.length, errors.join(" | "));
  });

  if (PERF) {
    for (const fmt of ["csv", "xlsx"]) {
      await step("PERF 500k rows x 20 cols " + fmt, async () => {
        await go("source");
        await makeSample("prod", 500000, fmt);
        await page.check('input[name="mReload"][value="replace"]');
        await readNow();
        await page.waitForSelector("#pane-result.active", { timeout: process.env.LENS_T ? +process.env.LENS_T : 600000 });
        const p = await page.evaluate(() => LensPage.perf.slice(0, 2));
        console.log("       " + JSON.stringify(p.map(x => ({ what: x.what, size: x.size, rows: x.rows, ms: Math.round(x.ms), detail: x.detail, engine: x.engine, heap: x.heap }))));
        await go("analysis");
        for (const k of ["trend", "heatmap", "boxplot", "pareto"]) {
          await page.click('.an-item[data-id="' + k + '"]');
          await page.click('[data-act="runAnalysis"]');
          await waitIdle('[data-act="runAnalysis"]');
        }
        const a = await page.evaluate(() => LensPage.perf.slice(0, 4).map(x => x.what + " " + Math.round(x.ms) + "ms (" + x.detail + ")"));
        console.log("       " + a.join(" | "));
      });
    }
    await step("PERF 500k events -> intervals", async () => {
      await go("source");
      await makeSample("events", 500000, "csv");
      await readNow();
      await page.waitForFunction(() => LensPage.ivDrawn && LensPage.ivRes && LensPage.ivRes.quality.events === 500000, null, { timeout: process.env.LENS_T ? +process.env.LENS_T : 600000 });
      const p = await page.evaluate(() => LensPage.perf.slice(0, 3).map(x => x.what + " " + Math.round(x.ms) + "ms " + (x.detail || "")));
      console.log("       " + p.join(" | "));
      await shot("perf_state");
    });
  }

  await browser.close();
  console.log("E2E: " + pass + " passed, " + fail + " failed" + (fails.length ? " -> " + fails.join(", ") : ""));
  process.exit(fail ? 1 : 0);
})();

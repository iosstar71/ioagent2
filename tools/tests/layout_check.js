// =============================================================================
// Layout standard check — every screen and theme: page banner, list row, table header, menu bar heights
// and where the status buttons sit (review sheet 9, chapter 3)
// -----------------------------------------------------------------------------
//  node tools/tests/layout_check.js [app folder] [--themes light,dark,pop] [--list]
//   Prints the measured sizes per screen and fails (exit 1) when one is off the standard:
//   banner 48 (two lines with the check-out bar: one height for all), list row 34, table header 34,
//   menu bar 38, the picked top menu fills the bar (light · dark), status buttons on the line below the filters.
//  Opening the app and moving between screens is shared with click_all.js. Console output is English.
// =============================================================================
const { appFolder, openApp } = require("./click_all.js");
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const STD = { head: 48, row: 34, th: 34, bar: 38 };
const TOL = 1;   // 반올림 · 선 1px

// 화면 안에서 재는 부분 → { head, rows:[높이…], ths:[높이…], chips: 필터 줄 아래인가 }
function measure() {
  const pane = document.querySelector(".tab-pane.active");
  if (!pane) return null;
  const vis = e => !!(e && e.offsetParent) && e.getBoundingClientRect().height > 0;
  const h = e => Math.round(e.getBoundingClientRect().height);
  const head = pane.querySelector(":scope > .page-head");
  // 보이는 목록 표: 머리글 줄 · 자료 줄(빈 줄 · 새 행 입력 줄 · 가상 목록 여백 줄 제외)
  const tables = [...pane.querySelectorAll("table.list-table, #wbsTable")].filter(t => vis(t) && t.tBodies[0] && !t.closest(".modal-overlay"));   // 목록 표만 (현황 · 집계 표 제외)
  const rows = [], ths = [];
  tables.forEach(t => {
    const tr = t.tHead && [...t.tHead.rows].pop();
    if (tr && vis(tr)) ths.push([t.id || t.className.split(" ")[0] || "table", h(tr)]);
    const r = [...t.tBodies[0].rows].find(x => vis(x) && x.cells.length > 2 && !x.querySelector(".empty-state, [colspan]") && !x.classList.contains("vl-pad") && !x.classList.contains("gp-new-row"));
    if (r) rows.push([t.id || t.className.split(" ")[0] || "table", h(r)]);
  });
  // 상태 버튼 묶음이 필터 줄 아래에 있나 (같은 줄이면 위치가 창 너비에 따라 바뀜)
  const chips = [...pane.querySelectorAll(".filter-chips")].filter(c => vis(c) && c.children.length).map(c => {
    const bar = c.closest(".filter-toolbar, .wbs-toolbar") || c.parentElement;
    const f = bar && [...bar.querySelectorAll("select, input")].filter(x => vis(x) && !c.contains(x))[0];
    return f ? c.getBoundingClientRect().top >= f.getBoundingClientRect().bottom - 1 : true;
  });
  return { head: vis(head) ? h(head) : null, lock: !!(head && head.querySelector(".lk-bar")), rows, ths, chips };
}
function menu() {
  const bar = document.querySelector(".g-nav-top");
  const on = document.querySelector(".g-group.active");
  return { bar: bar ? Math.round(bar.getBoundingClientRect().height) : null, on: on ? Math.round(on.getBoundingClientRect().height) : null };
}

(async () => {
  const app = appFolder(), themes = (arg("--themes") || "light,dark,pop").split(","), list = process.argv.includes("--list");
  const { page, go, sample, close } = await openApp(app);
  const states = (await sample()).filter(s => s[0] === "tab" || s[0] === "meeting");
  const bad = [];
  const off = (v, want) => v != null && Math.abs(v - want) > TOL;
  try {
    for (const th of themes) {
      await page.evaluate(t => changeTheme(t), th); await page.waitForTimeout(200);
      const m = await page.evaluate(menu);
      if (list) console.log(`  ${th} menu bar ${m.bar} · picked ${m.on}`);
      if (off(m.bar, STD.bar)) bad.push(`${th} menu bar ${m.bar} (want ${STD.bar})`);
      if (th !== "pop" && m.on != null && m.bar != null && Math.abs(m.on - m.bar) > TOL) bad.push(`${th} picked menu ${m.on} does not fill the bar ${m.bar}`);
      if (th !== themes[0]) continue;   // 높이는 테마마다 같음 — 화면별은 첫 테마에서만
      const heads = new Set();
      for (const st of states) {
        await go(st);
        const r = await page.evaluate(measure);
        if (!r) continue;
        const where = st.join(":");
        if (list) console.log(`  ${where} head ${r.head}${r.lock ? " (check-out)" : ""} rows ${JSON.stringify(r.rows)} th ${JSON.stringify(r.ths)} chips ${JSON.stringify(r.chips)}`);
        if (r.head != null) { if (r.lock) heads.add(r.head); else if (off(r.head, STD.head)) bad.push(`${where} banner ${r.head} (want ${STD.head})`); }
        r.rows.forEach(([t, v]) => { if (off(v, STD.row)) bad.push(`${where} ${t} row ${v} (want ${STD.row})`); });
        r.ths.forEach(([t, v]) => { if (off(v, STD.th)) bad.push(`${where} ${t} header ${v} (want ${STD.th})`); });
        if (r.chips.includes(false)) bad.push(`${where} status buttons on the filter line (want the line below)`);
      }
      if (heads.size > 1) bad.push(`check-out banners differ: ${[...heads].join(", ")}`);
    }
  } finally { await close(); }
  bad.forEach(b => console.log(`  [OFF] ${b}`));
  console.log(bad.length ? `[FAIL] layout: ${bad.length} place(s) off the standard` : "[OK] layout: banners, rows, headers, menu and status buttons follow the standard");
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });

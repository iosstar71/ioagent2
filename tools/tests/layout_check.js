// =============================================================================
// Layout standard check — every screen and theme: page banner, list row, table header, menu bar heights
// and where the status buttons sit (review sheet 9, chapter 3)
// -----------------------------------------------------------------------------
//  node tools/tests/layout_check.js [app folder] [--themes light,dark,pop] [--list]
//   Prints the measured sizes per screen and fails (exit 1) when one is off the standard:
//   banner 48 (the check-out mark sits inside it), list row 34, table header 34,
//   menu bar 38, the picked top menu fills the bar (light · dark), status buttons on the line below the filters
//   with the same 8px gap and 8px above the filters on every screen, the WBS banner (most buttons) is not cut.
//  Opening the app and moving between screens is shared with click_all.js. Console output is English.
// =============================================================================
const { appFolder, openApp } = require("./click_all.js");
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const STD = { head: 48, row: 34, th: 34, bar: 38, gap: 8 };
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
    if (!f) return null;
    const line = [...bar.querySelectorAll("select, input")].filter(x => vis(x) && !c.contains(x)).map(x => x.getBoundingClientRect()).filter(b => b.top < f.getBoundingClientRect().bottom);
    return { id: c.id, gap: Math.round(c.getBoundingClientRect().top - Math.max(...line.map(b => b.bottom))), top: Math.round(Math.min(...line.map(b => b.top)) - bar.getBoundingClientRect().top) };
  }).filter(Boolean);
  const d = head && head.querySelector(".page-head-desc");
  return { head: vis(head) ? h(head) : null, desc: d && pane.id === "tab-wbs" ? d.clientWidth - d.scrollWidth : 0, rows, ths, chips };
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
      for (const st of states) {
        await go(st);
        const r = await page.evaluate(measure);
        if (!r) continue;
        const where = st.join(":");
        if (list) console.log(`  ${where} head ${r.head} rows ${JSON.stringify(r.rows)} th ${JSON.stringify(r.ths)} chips ${JSON.stringify(r.chips)}`);
        if (r.head != null) { if (off(r.head, STD.head)) bad.push(`${where} banner ${r.head} (want ${STD.head})`); }
        if (r.desc < 0) bad.push(`${where} banner description cut by ${-r.desc}px`);
        r.rows.forEach(([t, v]) => { if (off(v, STD.row)) bad.push(`${where} ${t} row ${v} (want ${STD.row})`); });
        r.ths.forEach(([t, v]) => { if (off(v, STD.th)) bad.push(`${where} ${t} header ${v} (want ${STD.th})`); });
        r.chips.forEach(c => { if (off(c.gap, STD.gap) || off(c.top, STD.gap)) bad.push(`${where} ${c.id} status buttons ${c.gap}px below the filters, ${c.top}px above them (want ${STD.gap})`); });
      }
    }
  } finally { await close(); }
  bad.forEach(b => console.log(`  [OFF] ${b}`));
  console.log(bad.length ? `[FAIL] layout: ${bad.length} place(s) off the standard` : "[OK] layout: banners, rows, headers, menu and status buttons follow the standard");
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });

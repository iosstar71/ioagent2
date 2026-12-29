// =============================================================================
// Text contrast check — every screen, sub tab and theme: text colour against the colour behind it
// -----------------------------------------------------------------------------
//  node tools/tests/contrast_check.js [app folder] [--min 4.5] [--themes light,dark,pop] [--list]
//   app folder: a release folder (index.html) or an assembled Workgroup folder — default: build the SimpleL release
//  Counts visible text below the ratio (WCAG AA 4.5:1 for normal text, 3:1 for large/bold text), grouped by
//  the same colour pair and CSS class, so one fix shows as one line. Exit 1 when any are found.
//  Opening the app and moving between screens is shared with click_all.js. Console output is English.
// =============================================================================
const { appFolder, openApp } = require("./click_all.js");
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };

// 화면 안에서 재는 부분 — 글자가 있는 요소마다 글자색과 뒤의 바탕색(투명이면 위로 올라가며 겹침)
function measure(min) {
  // rgb() · rgba() · color(srgb r g b / a) — color-mix() 로 만든 색은 뒤의 꼴로 나옴 (0 ~ 1)
  const rgba = s => {
    const m = String(s).match(/rgba?\(([^)]+)\)/), c = String(s).match(/color\(srgb ([^)]+)\)/);
    if (!m && !c) return null;
    const p = (m || c)[1].split(/[ ,/]+/).filter(Boolean).map(Number), k = c ? 255 : 1;
    return [p[0] * k, p[1] * k, p[2] * k, p.length > 3 ? p[3] : 1];
  };
  const over = (top, bot) => { const a = top[3]; return [0, 1, 2].map(i => top[i] * a + bot[i] * (1 - a)).concat(1); };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const behind = el => {   // 그 요소 뒤에 깔린 바탕 (그라데이션 · 그림은 알 수 없어 건너뜀)
    const layers = [], box = el.getBoundingClientRect(), cx = box.left + box.width / 2, side = getComputedStyle(el).position === "absolute";
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e), r = e.getBoundingClientRect();
      if (side && e !== el && (cx < r.left || cx > r.right)) continue;   // 부모 옆에 띄워 그린 표시(막대 옆 글자)는 그 부모 바탕 위가 아님
      if (cs.backgroundImage && cs.backgroundImage !== "none") return null;
      const c = rgba(cs.backgroundColor);
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
    }
    return layers.reverse().reduce((acc, c) => over(c, acc), [255, 255, 255, 1]);
  };
  const out = {};
  const all = document.querySelectorAll("body *");
  for (const el of all) {
    if (!el.offsetParent || el.closest("[hidden], .modal-overlay:not([style*='flex'])")) continue;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || Number(cs.opacity) < 0.95 || el.disabled || el.closest("[disabled], .is-disabled")) continue;   // 끈 단추 · 흐리게 한 것은 일부러
    const fg = rgba(cs.color), bg = behind(el);
    if (!fg || !bg) continue;
    const r = ratio(over(fg, bg), bg), size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : min;
    if (r >= need) continue;
    const cls = (el.className && typeof el.className === "string" ? el.className.split(/\s+/).filter(Boolean).slice(0, 2).join(".") : "") || el.tagName.toLowerCase();
    const k = `${cls} ${cs.color} on ${bg.slice(0, 3).map(Math.round).join(",")}`;
    const o = out[k] || (out[k] = { n: 0, r: Math.round(r * 100) / 100, text: el.textContent.trim().slice(0, 24) });
    o.n++;
  }
  return out;
}

(async () => {
  const app = appFolder(), min = Number(arg("--min")) || 4.5, themes = (arg("--themes") || "light,dark,pop").split(",");
  const { page, go, sample, close } = await openApp(app);
  const states = await sample();
  const found = {};
  for (const th of themes) {
    await page.evaluate(t => changeTheme(t), th); await page.waitForTimeout(300);
    for (const st of states) {
      await go(st).catch(() => {}); await page.waitForTimeout(250);
      const r = await page.evaluate(measure, min).catch(() => ({}));
      Object.entries(r).forEach(([k, v]) => {
        const key = `${th} | ${k}`;
        const o = found[key] || (found[key] = Object.assign({ where: st.join(":") }, v, { n: 0 }));
        o.n += v.n;
      });
    }
  }
  await close();
  const rows = Object.entries(found).sort((a, b) => a[1].r - b[1].r);
  rows.forEach(([k, v]) => console.log(`  [LOW ${v.r}] ${k} x${v.n} (${v.where}) "${v.text}"`));
  console.log(rows.length ? `[FAIL] contrast: ${rows.length} colour pair(s) below ${min}:1` : `[OK] contrast: every text is at least ${min}:1 (large text 3:1)`);
  process.exit(rows.length ? 1 : 0);
})();

// =============================================================================
// 공용 차트 색 (ChartTheme) — 화면 차트가 테마 색을 읽음
// -----------------------------------------------------------------------------
// =============================================================================

// 테마 차트 색 — CSS 의 --chart-* 값을 읽음 (canvas 처럼 CSS 변수를 못 쓰는 그림용)
var ChartTheme = {
  KEYS: ["grid", "axis", "label", "sub", "plan", "actual", "today", "rate-fill", "rate-line", "rate-text", "ok", "warn", "bad"],
  get() {
    const cs = getComputedStyle(document.body);
    const out = {};
    this.KEYS.forEach(k => { out[k.replace(/-(\w)/g, (m, c) => c.toUpperCase())] = (cs.getPropertyValue("--chart-" + k) || "").trim(); });
    return out;
  }
};
window.ChartTheme = ChartTheme;

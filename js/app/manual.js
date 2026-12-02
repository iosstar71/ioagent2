// IOSTAR-Lens 매뉴얼 — 앱에서 고른 테마 · 글자 크기와 버전(conf/app.ini)을 따름
/* global APP_CONFIG */
(function () {
  let o = {};
  try { o = JSON.parse(localStorage.getItem("IOSTAR_LENS_UI") || "{}"); } catch (e) { o = {}; }
  if (o.theme === "dark" || o.theme === "light") document.body.setAttribute("data-theme", o.theme);
  if (o.scale && o.scale !== 1) document.documentElement.style.setProperty("--fs-scale", String(o.scale));
  if (typeof APP_CONFIG !== "undefined") {
    document.querySelectorAll(".m-ver").forEach(el => { el.textContent = "v" + APP_CONFIG.version; });
    document.title = APP_CONFIG.brand + " 매뉴얼 v" + APP_CONFIG.version;
  }
})();

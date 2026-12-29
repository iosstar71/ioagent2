// =============================================================================
// [SimpleL] 머리줄 [🤝 주고받기 ▾] 메뉴 — 역할과 상관없이 두 단추 (Exchange)
// -----------------------------------------------------------------------------
//  📤 보낼 파일 만들기 (투입 인력을 뺀 프로젝트 사본) · 📥 받은 파일 반영 (고른 서브시스템만 내 마스터에 현행화)
//  + 엑셀로 주고받기 · 복원 지점은 [관리 > 자료 관리] 화면
// =============================================================================
var LocalPkg = {
  toggle() {
    this.render();
    GShell.toggleMenu("gPkgMenu");
  },

  render() {
    const m = document.getElementById("gPkgMenu");
    if (!m) return;
    const item = (fn, label, hint) => `<button type="button" class="g-menu-item" data-click="${fn}">${label}${hint ? `<span class="g-pkg-hint">${hint}</span>` : ""}</button>`;
    const me = (AuthManager.getCurrentUser() || {}).empNo || "";
    m.innerHTML = `<div class="g-menu-title">${I18N.t("🤝 주고받기")}</div>`
      + item("Exchange.send", I18N.t("📤 보낼 파일 만들기"), escapeHtml(I18N.tf("프로젝트 사본 (투입 인력은 빠짐) — {n}", { n: Exchange.fileName(me) })))
      + item("Exchange.pick", I18N.t("📥 받은 파일 반영"), I18N.t("고른 서브시스템만 내 마스터에 현행화 (반영 전 비교)"))
      + `<div class="g-menu-sep"></div>`
      + item("LocalPkg.toMerge", I18N.t("🗄️ 자료 관리 화면 열기"), I18N.t("엑셀로 주고받기 · 복원 지점"));
    ButtonStandard.apply(m);
  },

  toMerge() {
    GShell.closeMenus();
    GShell.go("tab-merge");
    SubTabs.show("merge", "merge");
    if (SmartMergeCenter.updateCountBadges) SmartMergeCenter.updateCountBadges();
  }
};
window.LocalPkg = LocalPkg;

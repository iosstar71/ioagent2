// =============================================================================
// [SimpleL] 머리줄 [🤝 주고받기 ▾] 메뉴 — 역할과 상관없이 두 단추 (Exchange)
// -----------------------------------------------------------------------------
//  📤 보낼 파일 만들기 (마스터 전체 사본) · 📥 받은 파일 적용 (고른 서브시스템만 내 마스터에 현행화)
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
      + item("Exchange.send", I18N.t("📤 보낼 파일 만들기"), escapeHtml(I18N.tf("마스터 전체 사본 — {n}", { n: Exchange.fileName(me) })))
      + item("Exchange.pick", I18N.t("📥 받은 파일 적용"), I18N.t("고른 서브시스템만 내 마스터에 현행화 (적용 전 비교)"))
      + `<div class="g-menu-sep"></div>`
      + item("LocalPkg.toMerge", I18N.t("🗄️ 자료 관리 화면 열기"), I18N.t("엑셀로 주고받기 · 복원 지점"));
    if (typeof ButtonStandard !== "undefined") ButtonStandard.apply(m);
  },

  toMerge() {
    GShell.closeMenus();
    GShell.go("tab-merge");
    SubTabs.show("merge", "merge");
    if (typeof SmartMergeCenter !== "undefined" && SmartMergeCenter.updateCountBadges) SmartMergeCenter.updateCountBadges();
  }
};
window.LocalPkg = LocalPkg;

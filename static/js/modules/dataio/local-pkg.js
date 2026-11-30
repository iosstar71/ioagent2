// =============================================================================
// [Local] 상단 [🤝 팀 공유 ▾] 메뉴 — 역할(PM/PL)별 핵심 2버튼 단순화 (v1.3.0)
// -----------------------------------------------------------------------------
//  PM · 관리자 : ① 팀원에게 배포하기 (JSON) · ② PL 제출 파일 취합하기 (+ 고급 메뉴)
//  PL (담당자) : ① PM 최신본 불러오기 · ② 내 담당 파트 제출하기 (+ 고급 메뉴)
// =============================================================================
var LocalPkg = {
  _pm() { return typeof Permission !== "undefined" && Permission.canEditAllSubsystems && Permission.canEditAllSubsystems(); },

  toggle() {
    this.render();
    GShell.toggleMenu("gPkgMenu");
  },

  render() {
    const m = document.getElementById("gPkgMenu");
    if (!m) return;
    const cfg = typeof projectConfig !== "undefined" && projectConfig ? projectConfig : {};
    const stamp = cfg.packageStamp || "";
    const own = SubsysList.isAll(Permission.ownSubsystem()) ? "" : SubsysList.label(Permission.ownSubsystem());
    const item = (fn, args, label, hint) => `<button type="button" class="g-menu-item" data-click="${fn}"${args ? ` data-click-args='${args}'` : ""}>${label}${hint ? `<span class="g-pkg-hint">${hint}</span>` : ""}</button>`;
    let html = `<div class="g-menu-title">🤝 팀 공유 — ${this._pm() ? "PM 배포 · 취합" : "PL 받기 · 제출"}</div>`
      + `<div class="g-menu-row g-pkg-ver">현재 기준 버전: <b>${escapeHtml(stamp || "로컬 작업 중")}</b>${cfg.packageBy ? ` <span class="g-pkg-hint">(${escapeHtml(cfg.packageBy)})</span>` : ""}</div>`
      + `<div class="g-menu-sep"></div>`;
    if (this._pm()) {
      html += item("SmartMergeCenter.downloadMasterPackage", '["JSON"]', "📤 팀원에게 배포하기", "현재 최신 프로젝트 파일(.json) 다운로드")
        + item("LocalPkg.mergeWorker", "", "📥 PL 제출 파일 취합하기", "PL이 보낸 파일을 올려 변경 확인 후 합치기")
        + `<div class="g-menu-sep"></div><div class="g-menu-title">고급 · 기타</div>`
        + item("UiH.clickEl", '["consolidateInput"]', "📂 외부 프로젝트 파일 적용", "받은 전체 프로젝트 파일로 덮어쓰기")
        + item("SmartMergeCenter.downloadMasterPackage", '["EXCEL"]', "📊 엑셀로 전체 배포", "")
        + item("LocalPkg._toMerge", "", "🔀 파일 Merge 상세 화면 열기", "");
    } else {
      html += item("UiH.clickEl", '["consolidateInput"]', "📥 PM 최신본 불러오기", `내 담당${own ? `(${escapeHtml(own)})` : ""} 작업은 유지, 나머지 최신화`)
        + item("LocalPkg.sendMine", '["JSON"]', "📤 내 담당 파트 제출하기", `내 담당${own ? `(${escapeHtml(own)})` : ""} 작업 파일(.json) 생성`)
        + `<div class="g-menu-sep"></div><div class="g-menu-title">고급 · 기타</div>`
        + item("LocalPkg.sendMine", '["EXCEL"]', "📊 엑셀로 내 서브시스템 다운로드", "")
        + item("LocalPkg._toMerge", "", "🔀 파일 Merge 상세 화면 열기", "");
    }
    m.innerHTML = html;
    if (typeof ButtonStandard !== "undefined") ButtonStandard.apply(m);
  },

  _toMerge() {
    GShell.closeMenus();
    GShell.go("tab-merge");
    if (typeof SubTabs !== "undefined") SubTabs.show("merge", "merge");
    if (typeof SmartMergeCenter !== "undefined" && SmartMergeCenter.updateCountBadges) SmartMergeCenter.updateCountBadges();
  },
  sendMine(fmt) {
    GShell.closeMenus();
    this._toMerge();
    const own = SubsysList.join(Permission.ownSubsystems());
    const sel = document.getElementById("workDataSubsysSelect");
    const first = Permission.firstOwnSubsystem();
    if (sel && !SubsysList.isAll(own)) sel.value = [...sel.options].some(o => o.value === own) ? own : first;
    MergeTable.selectUnit("sys");
    MergeTable.download(fmt === "JSON" ? "JSON" : "EXCEL");
  },
  mergeWorker() {
    GShell.closeMenus();
    this._toMerge();
    MergeTable.pick();
  }
};
window.LocalPkg = LocalPkg;

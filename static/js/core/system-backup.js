// =============================================================================
// 자료 관리 > 💾 백업 · 복원 (Workgroup) · 🕒 복원 지점 · 점검 (두 판) — BackupPane
// -----------------------------------------------------------------------------
//  권한: 백업 · 복원 = 관리자 · PM (PMO 는 내려받기만), 복원 지점 · 점검 = 관리자 · PM — 그 밖에는 서브탭 숨김
//  백업 · 복원 (Workgroup): 프로젝트 하나씩 (ProjectTransfer) + 관리자 서버 전체 백업 (SystemBackup — overrides/core-system-backup.js)
//  복원 지점 · 점검: 스냅샷 (BackupHistoryManager) · 자료 점검 (DataCheck) · 브라우저 저장 공간
//  SimpleL 은 백업 · 복원 서브탭이 없음 — 프로젝트 파일 주고받기 · 저장 때 JSON 이 백업을 대신함
// =============================================================================
var BackupPane = {
  isManager() { return ProjectData.canManage(); },
  isAdmin() { return ProjectData.isAdmin(); },
  syncTab() {
    const can = { mergeBackup: ProjectData.canDownload(), mergePoints: this.isManager() };
    Object.keys(can).forEach(k => {
      const b = document.getElementById(k + "TabBtn"), p = document.getElementById(k + "Pane");
      if (b) b.style.display = can[k] ? "" : "none";
      if (!can[k] && p && p.classList.contains("active")) SubTabs.show("merge", "merge");
    });
  },
  // 💾 백업 · 복원 (Workgroup 에만 있는 서브탭)
  async render() {
    this.syncTab();
    const pane = document.getElementById("mergeBackupPane");
    if (!pane || !ProjectData.canDownload()) return;
    const mgr = this.isManager(), admin = this.isAdmin();
    const note = document.getElementById("bkRoleNote");
    if (note) note.innerHTML = admin
      ? "👑 <b>관리자</b> — 모든 프로젝트의 백업 · 복원과 서버 전체 백업을 쓸 수 있습니다."
      : !mgr ? `📥 <b>PMO</b> — ${escapeHtml(I18N.tf("지금 프로젝트 [{p}] 의 백업 파일을 내려받을 수 있습니다. 복원은 PM · 관리자만 합니다 (투입 인력은 파일에 넣지 않음).", { p: ProjectData.currentName() }))}`
      : `🛡️ <b>PM</b> — 지금 프로젝트 <b>${escapeHtml(ProjectData.currentName())}</b> 의 백업 · 복원을 쓸 수 있습니다. (서버 전체 백업은 관리자)`;
    // 권한 없는 부분은 비활성 (data-need="admin")
    pane.querySelectorAll('[data-need="admin"]').forEach(el => {
      el.classList.toggle("bk-locked", !admin);
      el.querySelectorAll("button, input, select").forEach(c => { c.disabled = !admin; });
    });
    pane.querySelectorAll("[data-mgr-only]").forEach(el => { el.style.display = mgr ? "" : "none"; });   // 내려받기만 하는 역할(PMO)
    await ProjectTransfer.render();
    const server = !SyncManager.backend().inBrowser;   // 서버 전체 백업 / 이 브라우저 자료 백업
    const sb = document.getElementById("bkServerBox"), lb = document.getElementById("bkLocalBox");
    if (sb) sb.style.display = server ? "" : "none";
    if (lb) lb.style.display = server ? "none" : "";
    if (admin && server && typeof SystemBackup !== "undefined" && typeof SystemBackup.refresh === "function") await SystemBackup.refresh();
    if (typeof I18N !== "undefined") I18N.translateTree(pane);
  },
  // 🕒 복원 지점 · 점검 (두 판)
  renderPoints() {
    this.syncTab();
    if (!this.isManager()) return;
    if (SyncManager.backend().inBrowser) StorageManager.updateUsageInfo();
    BackupHistoryManager.renderBackupHistoryTable();
    if (typeof I18N !== "undefined") I18N.translateTree(document.getElementById("mergePointsPane"));
  }
};
window.BackupPane = BackupPane;

// =============================================================================
// [Project Mgmt] 프로젝트 초기화 (DataAdmin) — 관리자 전용, [관리 > 자료 관리 > 🕒 복원 지점 · 점검] 아래
//  (Workgroup 의 서버 자동 백업 · 첨부 휴지통은 [Admin > 저장소 · DB · 백업] — overrides/core-data-admin.js)
// -----------------------------------------------------------------------------
//  🧹 프로젝트 초기화: 대상 프로젝트를 골라 (지금 프로젝트가 아니어도 됨) 프로젝트 이름을 입력해 확인
//      Task 정보 초기화 (모든 프로젝트 일괄 가능) · 프로젝트 전체 초기화 · 완전 초기화(지금 프로젝트만)
//      바꾸기 전 자료는 복원 지점(브라우저)으로 남김
// =============================================================================
var DataAdmin = {
  ALL: "__ALL__",
  ACTIONS: {
    tasks: { label: "🧹 Task 정보 초기화", what: "WBS · 요구사항 · VOC · 결함 · 회의 · 주간보고", keep: "프로젝트 기본정보 · 프로젝트 설정 · 멤버", all: true },
    project: { label: "⚠️ 프로젝트 전체 초기화", what: "프로젝트 설정(도메인 · 서브시스템 · SDLC · 공휴일 · 마일스톤) + 모든 Task 정보", keep: "프로젝트 이름 · 기간 · 멤버" },
    // [Workgroup] 채팅이 있는 판에서만 보임 (needs = 그 기능의 객체)
    chat: { label: "💬 채팅 기록 초기화", what: "그 프로젝트의 실시간 채팅 기록", keep: "업무 자료 전체", needs: "RealtimeChatManager" },
    factory: { label: "⚠️ 완전 초기화 (멤버 포함)", what: "지금 프로젝트의 프로젝트 설정 · 업무 자료 + 멤버 목록을 처음 상태로 (admin 하나, 암호 1234)", keep: "다른 프로젝트 자료", current: true }
  },
  isAdmin() { return typeof ProjectData !== "undefined" && ProjectData.isAdmin(); },
  isServer() { return typeof SyncManager !== "undefined" && !SyncManager.isLocal(); },
  // 서버 자동 백업 설정 (Workgroup) — Admin > 저장소 · DB · 백업
  go() {
    if (typeof GShell !== "undefined") GShell.go("tab-config"); else switchTab("tab-config");
    SubTabs.show("config", "db");
  },
  // 초기화 카드는 관리자(SYS_ADMIN)에게만
  _resetCard() {
    const c = document.getElementById("daResetCard"), on = ProjectManager.isSysAdmin();
    if (c) c.hidden = !on;
    return on;
  },
  target() {
    const sel = document.getElementById("cfgClearTarget");
    const v = sel && sel.value ? sel.value : ProjectContext.current;
    const all = v === this.ALL;
    const p = all ? null : (ProjectData.projects().find(x => x.id === v) || { id: v, name: v });
    return { v, all, pid: all ? null : v, name: all ? "모든 프로젝트" : p.name, current: v === ProjectContext.current };
  },

  async render() {
    if (!this._resetCard()) return;
    if (typeof ProjectManager !== "undefined" && ProjectManager.refreshList) { try { await ProjectManager.refreshList(); } catch (e) { console.warn("[DataAdmin] project list refresh failed", e); } }
    ProjectData.renderConfigTarget();
    this.renderActions();
    if (typeof SystemBackup !== "undefined" && SystemBackup.renderAdminPane) await SystemBackup.renderAdminPane();   // [Workgroup] 서버 자동 백업 · 첨부 휴지통
    if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(document.getElementById("daResetCard"));
  },

  // 대상에 따라 쓸 수 있는 동작만 켬
  renderActions() {
    const body = document.getElementById("daActions");
    if (!body) return;
    const t = this.target();
    body.innerHTML = Object.keys(this.ACTIONS).filter(k => !this.ACTIONS[k].needs || typeof window[this.ACTIONS[k].needs] !== "undefined").map(k => {
      const a = this.ACTIONS[k];
      let why = "";
      if (t.all && !a.all) why = "모든 프로젝트 일괄은 Task 정보 초기화만";
      else if (a.current && !t.current) why = "지금 프로젝트만 (머리글에서 그 프로젝트로 바꾼 뒤)";
      return `<tr class="${why ? "mp-off" : ""}">
        <td><b>${a.label}</b></td>
        <td class="mt-desc">${escapeHtml(a.what)}</td>
        <td class="mt-desc">${escapeHtml(a.keep)}</td>
        <td class="u-tc u-nowrap">${why
          ? `<span class="mt-lock">🔒 ${escapeHtml(why)}</span>`
          : `<button class="btn btn-sm" data-btn="${k === "tasks" ? "warn" : "danger"}" data-click="DataAdmin.run" data-click-args="${UiEvents.args(k)}">실행</button>`}</td>
      </tr>`;
    }).join("") + this._deleteRow(t);
  },
  // 프로젝트 삭제 (프로젝트 자체와 자료 전부) — 기본 프로젝트는 지울 수 없어 초기화만
  _deleteRow(t) {
    const why = t.all ? "프로젝트 하나를 고르세요" : (t.pid === ProjectContext.DEFAULT ? "기본 프로젝트는 삭제할 수 없음 (초기화만)" : "");
    return `<tr class="${why ? "mp-off" : ""}">
        <td><b>🗑️ 프로젝트 삭제</b></td>
        <td class="mt-desc">프로젝트 자체와 그 안의 모든 자료 (WBS · 요구사항 · VOC · 산출물 · 회의 · 주간보고 · 공지 · 프로젝트 설정 · 멤버 배정)</td>
        <td class="mt-desc">다른 프로젝트 · 멤버 계정</td>
        <td class="da-run">${why
          ? `<span class="mt-lock">🔒 ${escapeHtml(why)}</span>`
          : `<button class="btn btn-sm" data-btn="danger" data-click="DataAdmin.removeProject">삭제</button>`}</td>
      </tr>`;
  },
  removeProject() {
    if (!this.isAdmin()) return showToast("🚫 데이터 관리는 관리자만 할 수 있습니다.");
    const t = this.target();
    if (t.all || !t.pid || t.pid === ProjectContext.DEFAULT) return;
    const lines = [`대상: ${t.name}${t.current ? " (지금 프로젝트 — 삭제한 뒤 기본 프로젝트로 이동합니다)" : ""}`,
      "· 프로젝트와 그 안의 모든 자료를 삭제합니다. 프로젝트 목록에서도 사라집니다.",
      "· 남기려면 먼저 💾 백업 · 복원에서 다운로드하세요.",
      "되돌릴 수 없습니다. 확인을 위해 아래에 대상 이름을 그대로 입력하세요."];
    this.ask(`🗑️ 프로젝트 삭제 — ${t.name}`, lines, t.name, async () => { await ProjectManager.removeNow(t.pid); this.render(); });
  },

  // ---- 이름 입력 확인 창 ----
  ask(title, lines, expect, fn) {
    this._ask = { expect, fn };
    document.getElementById("daConfirmTitle").textContent = title;
    document.getElementById("daConfirmMsg").textContent = lines.join("\n");
    document.getElementById("daConfirmExpect").textContent = expect;
    const inp = document.getElementById("daConfirmInput");
    inp.value = "";
    document.getElementById("daConfirmOk").disabled = true;
    document.getElementById("daConfirmModal").style.display = "flex";
    setTimeout(() => inp.focus(), 50);
  },
  checkInput() {
    const a = this._ask;
    const inp = document.getElementById("daConfirmInput");
    document.getElementById("daConfirmOk").disabled = !a || inp.value.trim() !== a.expect;
  },
  closeAsk(ok) {
    const a = this._ask;
    document.getElementById("daConfirmModal").style.display = "none";
    this._ask = null;
    if (ok && a && document.getElementById("daConfirmInput").value.trim() === a.expect) a.fn();
  },

  run(action) {
    if (!this.isAdmin()) return showToast("🚫 데이터 관리는 관리자만 할 수 있습니다.");
    const a = this.ACTIONS[action];
    const t = this.target();
    if (!a || (t.all && !a.all)) return;
    const lines = [`대상: ${t.name}${t.current ? " (지금 프로젝트)" : ""}`, `· 지우는 것: ${a.what}`, `· 그대로: ${a.keep}`,
      SyncManager.backend().resetNote,
      "되돌리기 어렵습니다. 확인을 위해 아래에 대상 이름을 그대로 입력하세요."];
    this.ask(`${a.label} — ${t.name}`, lines, t.name, () => this._do(action, t));
  },

  async _do(action, t) {
    try {
      if (action === "tasks") {
        const list = t.all ? ProjectData.projects() : [{ id: t.pid, name: t.name }];
        await ProjectData._clear(list.map(p => p.id), list.map(p => p.name));
      } else if (action === "project") {
        if (t.current) ProjectData._resetCurrent();
        else await this._writeOther(t, cur => ({ data: Object.assign(this._emptyTasks(), { projectConfig: ProjectData.blankConfig(cur.projectConfig), subsystemsMeta: [], standardDeliverablesMeta: [] }), users: [] }));
      } else if (action === "chat") {
        await RealtimeChatManager.clearProject(t);
      } else if (action === "factory") {
        if (!t.current) return;
        StorageManager._factoryBlank();
      }
    } catch (err) {
      showToast("❌ 초기화 오류: " + err.message);
    }
    setTimeout(() => this.render(), 300);
  },
  _emptyTasks() { const o = {}; ProjectData.TASK_KEYS.forEach(k => { o[k] = []; }); return o; },

  // 다른 프로젝트: 지금 자료를 복원 지점으로 남긴 뒤 새 자료로 바꿈 (이름은 그대로)
  async _writeOther(t, build) {
    const cur = await ProjectTransfer.load(t.pid);
    BackupHistoryManager.createBackupSnapshot("프로젝트초기화직전백업", "ALL", false, { projectId: t.pid, projectName: t.name, source: cur.data });
    const next = build(cur.data);
    await ProjectTransfer.write(t.pid, { name: t.name, data: next.data, users: next.users }, true);
    showToast(`✅ [${t.name}] 프로젝트를 초기 상태로 되돌렸습니다. (이름 · 기간 · 멤버는 그대로)`);
  }
};
window.DataAdmin = DataAdmin;

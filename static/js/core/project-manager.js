// =============================================================================
// 여러 프로젝트 관리 (ProjectManager)
// -----------------------------------------------------------------------------
//  - 머리글 [프로젝트 선택]으로 프로젝트 전환 (미저장 변경 확인 후 화면 다시 불러오기)
//  - [🗂️ 프로젝트 관리]: 새 프로젝트 만들기(현재 프로젝트 기준정보 복사 선택), 이름 변경,
//    참여자 지정(참여자만 접근), 보관/복원, 삭제
//  - 작업자 계정은 모든 프로젝트 공통. 역할·담당 서브시스템은 프로젝트별로 지정 가능
//    (기준정보 > d. 작업자 정보에서 현재 프로젝트 기준으로 편집)
//  - 로컬 저장소 모드: 브라우저 저장소에 프로젝트별 저장 / DB 서버 모드: 서버 API (/api/projects/*)
// =============================================================================
var ProjectManager = {
  _editingMembers: null,

  isServer() { return typeof SyncManager !== "undefined" && !SyncManager.isLocal(); },
  baseRole() {
    const u = AuthManager.getCurrentUser();
    return AuthManager.normalizeRole(u.baseRole || u.role);
  },
  // 프로젝트 만들기·전환·관리는 관리자만 (그 밖의 작업자는 선택한 프로젝트만 사용)
  canCreate() { return this.isAdmin(); },
  isAdmin() { const r = this.baseRole(); return r === "SYS_ADMIN" || r === "PM"; },
  canManage(p) { return this.isAdmin(); },
  // 프로젝트 작업자 수 (관리자 제외)
  memberCount(p) {
    if (typeof p.memberCount === "number") return p.memberCount;
    return (ProjectContext.allUsers || []).filter(u => !ProjectContext.isAdminUser(u) && ProjectContext.member(u, p.id)).length;
  },

  // ---- 목록 ----
  async refreshList() {
    if (this.isServer()) {
      const res = await ServerBackend.request("/api/projects/list", {});
      if (res.ok && Array.isArray(res.projects)) ProjectContext.projects = res.projects;
    } else {
      const u = AuthManager.getCurrentUser();
      const list = ProjectContext.localList();
      ProjectContext.projects = this.isAdmin() ? list : list.filter(p => p.id === ProjectContext.current && ProjectContext.canAccess(Object.assign({}, u, { role: u.baseRole || u.role }), p));
    }
    return ProjectContext.projects;
  },

  // 작업자 선택 직후: 현재 프로젝트 접근 확인 + 머리글 표시
  async afterLogin() {
    await this.refreshList();
    // 관리자가 아닌데 이 프로젝트의 작업자가 아니면 다시 작업자 선택 (프로젝트 선택)
    if (!this.isAdmin() && !ProjectContext.info()) {
      AuthManager.openLogin("🗂️ 프로젝트 멤버 선택", "이 프로젝트의 멤버가 아닙니다. 참여 중인 프로젝트를 선택해 다시 멤버를 선택하세요.");
      return false;
    }
    if (!ProjectContext.info()) {
      // 접근할 수 없거나 없는 프로젝트 → 기본 프로젝트로
      if (!ProjectContext.isDefault()) {
        showToast("⚠️ 선택했던 프로젝트에 접근할 수 없어 기본 프로젝트로 전환합니다.");
        ProjectContext.set(ProjectContext.DEFAULT);
        if (!this.isServer()) { setTimeout(() => AppStore.reload(), 400); return false; }
      }
    }
    this.renderSelector();
    setTimeout(() => SyncManager.saveSettingsQuiet(), 600);   // 처음 열 때 채워진 기본값(기준일 등)은 변경으로 세지 않음
    return true;
  },

  renderSelector() {
    const sel = document.getElementById("headerProjectSelect");
    if (!sel) return;
    const list = ProjectContext.projects.length ? ProjectContext.projects : [{ id: ProjectContext.current, name: projectConfig.projectName || ProjectContext.current, status: "ACTIVE" }];
    sel.innerHTML = list.map(p => `<option value="${escapeAttr(p.id)}" ${p.id === ProjectContext.current ? "selected" : ""}>${escapeHtml(p.name || p.id)}${p.status === "ARCHIVED" ? " (사용 중지)" : ""}</option>`).join("");
    // 프로젝트 전환은 관리자만 — 그 밖의 작업자는 프로젝트 이름만 표시
    const badge = document.getElementById("headerProjectNameBadge");
    const admin = this.isAdmin();
    sel.style.display = admin ? "" : "none";
    if (badge) {
      badge.style.display = admin ? "none" : "";
      badge.textContent = (ProjectContext.info() || {}).name || projectConfig.projectName || ProjectContext.current;
      badge.title = "선택한 프로젝트 (다른 프로젝트는 다시 멤버를 선택하여 선택)";
    }
    const btn = document.getElementById("btnProjectManager");
    if (btn) btn.style.display = this.canCreate() || this.canManage(ProjectContext.info()) ? "" : "none";
    const addBtn = document.getElementById("btnHeaderAddProject");
    if (addBtn) addBtn.style.display = this.canCreate() ? "" : "none";
    if (typeof SaveFolder !== "undefined" && SaveFolder.renderHeaderBtn) SaveFolder.renderHeaderBtn();
    const cur = ProjectContext.info();
    const arch = document.getElementById("projectArchivedBar");
    if (arch) arch.style.display = cur && cur.status === "ARCHIVED" ? "block" : "none";
  },

  // ---- 전환 ----
  onSelect(pid) {
    if (pid === ProjectContext.current) return;
    const back = () => { const sel = document.getElementById("headerProjectSelect"); if (sel) sel.value = ProjectContext.current; };
    this.switchTo(pid, back);
  },

  async switchTo(pid, onCancel) {
    if (!pid || pid === ProjectContext.current) return;
    if (!this.isAdmin()) {
      showToast("ℹ️ 다른 프로젝트는 멤버 변경 후 멤버 선택 화면에서 프로젝트를 선택해 들어가세요.");
      if (onCancel) onCancel();
      return;
    }
    const retry = () => this.switchTo(pid, onCancel);
    if (typeof WeeklyReportManager !== "undefined" && WeeklyReportManager.currentWeekReport && !WeeklyReportManager.confirmLeave(retry)) { if (onCancel) onCancel(); return; }
    if (typeof MeetingManager !== "undefined" && MeetingManager.confirmLeave && !MeetingManager.confirmLeave(retry)) { if (onCancel) onCancel(); return; }
    if (SyncManager.isAutoSave()) {
      await SyncManager.flushAutoSave();
    } else if (SyncManager.isDirty()) {
      const choice = await SyncUI.ask("🗂️ 프로젝트 전환", `저장하지 않은 변경 ${SyncManager.dirtyCount()}건이 있습니다.\n프로젝트를 전환하기 전에 저장하시겠습니까?`, [
        { id: "save", label: "💾 저장 후 전환", cls: "btn-primary" },
        { id: "discard", label: "🗑️ 변경 버리고 전환", cls: "btn-danger" },
        { id: "cancel", label: "취소", cls: "btn-secondary" }
      ]);
      if (choice === "cancel") { if (onCancel) onCancel(); return; }
      if (choice === "save") {
        const r = await SyncManager.save(null, { notify: false });
        if (!r.ok && !r.nothing) { if (onCancel) onCancel(); return; }
      }
    }
    // 전환 중에는 저장 금지 (대기 중인 자동저장이 새 프로젝트 저장 위치에 이전 프로젝트 데이터를 쓰지 않도록)
    this._switching = true;
    if (SyncManager._autoTimer) { clearTimeout(SyncManager._autoTimer); SyncManager._autoTimer = null; }
    SyncManager._suspendAuto = true;
    try {
      const active = document.querySelector(".tab-pane.active");
      sessionStorage.setItem("AX_PMYS_LANDING_TAB", active ? active.id : "tab-progress-v2");
    } catch (e) {}
    ProjectContext.set(pid);
    showToast("🗂️ 프로젝트를 전환합니다...");
    AppStore.reload();
  },

  // ---- 관리 창 ----
  // 프로젝트 관리는 Admin > 프로젝트 탭 안에서 (예전 팝업 창 대신)
  async open() {
    if (!this.isAdmin()) return showToast("⚠️ 프로젝트 관리는 PM · 관리자만 할 수 있습니다.");
    if (typeof GShell !== "undefined") GShell.go("tab-config"); else switchTab("tab-config");
    if (typeof AuthManager !== "undefined" && AuthManager.idOnlyLogin && AuthManager.idOnlyLogin() && !AuthManager.pwdVerified) return;
    if (typeof SubTabs !== "undefined") SubTabs.show("config", "project");
    await this.renderPanels();
  },
  async openNew() {
    await this.open();
    const name = document.getElementById("pmNewName");
    if (name) { name.scrollIntoView({ block: "center" }); name.focus(); }
  },

  // 시스템 설정 > 🗂️ 프로젝트, 기준정보 > 기본정보의 프로젝트 요약 카드
  async renderPanels() {
    const boxes = Array.prototype.slice.call(document.querySelectorAll("[data-project-panel]"));
    if (!boxes.length) return;
    try { await this.refreshList(); } catch (e) {}
    const list = ProjectContext.projects.length ? ProjectContext.projects : [{ id: ProjectContext.current, name: projectConfig.projectName || ProjectContext.current, status: "ACTIVE" }];
    const cur = ProjectContext.info() || list.find(p => p.id === ProjectContext.current) || list[0];
    const active = list.filter(p => p.status !== "ARCHIVED").length;
    const canCreate = this.canCreate();
    const canManage = canCreate || this.canManage(cur);
    const mode = this.isServer() ? "DB 서버 (모든 멤버 공유)" : "이 PC 브라우저 저장소";
    boxes.forEach(box => {
      const compact = box.getAttribute("data-project-panel") === "compact";
      const rows = `
        <div class="pm-hint">프로젝트마다 WBS · 요구사항 · VOC · 결함 · 회의 · 주간보고 · 프로젝트 설정을 따로 관리합니다.</div>
        <div class="table-container pm-list-wrap">
          <table class="matrix-table pm-table">
            <thead><tr><th class="pm-c-id">ID</th><th>프로젝트</th><th class="pm-c-st">상태</th><th class="pm-c-mem">멤버</th><th class="pm-c-date">만든 날</th><th class="pm-c-act">관리</th></tr></thead>
            <tbody class="pm-list-body"></tbody>
          </table>
        </div>
        <div id="pmMembersPanel" class="pm-panel" hidden></div>
        ${canCreate ? `<div id="pmCreatePanel" class="pm-panel">
          <div class="pm-panel-title">➕ 새 프로젝트</div>
          <div class="pm-form">
            <label>프로젝트 이름 <input type="text" id="pmNewName" maxlength="100" placeholder="예: 28년 설비 예지보전 구축"></label>
            <label>시작일 <input type="date" id="pmNewStart" value="${escapeAttr(projectConfig.projectStartDate || "")}"></label>
            <label>종료일 <input type="date" id="pmNewEnd" value="${escapeAttr(projectConfig.projectEndDate || "")}"></label>
          </div>
          <div class="pm-form">
            <label class="pm-check"><input type="checkbox" id="pmNewCopy" checked> 현재 프로젝트의 프로젝트 설정 복사 (도메인·서브시스템·SDLC·ID 규칙·휴일)</label>
            <span class="pm-check">👥 멤버는 프로젝트별로 관리합니다. 만든 뒤 [프로젝트 설정 &gt; 멤버 정보]에서 추가하거나 다른 프로젝트에서 복사하세요.</span>
          </div>
          <div class="pm-create-foot"><button class="btn btn-sm" data-btn="add" data-click="ProjectManager.create">➕ 프로젝트 만들기</button></div>
        </div>` : ""}`;
      box.innerHTML = `
        <div class="pm-summary">
          <div class="pm-summary-item"><span>현재 프로젝트</span><b>${escapeHtml(cur ? (cur.name || cur.id) : "-")}</b><code>${escapeHtml(cur ? cur.id : "")}</code></div>
          <div class="pm-summary-item"><span>프로젝트 수</span><b>${list.length}개</b><small><span>사용 중 ${active}</span> · <span>사용 중지 ${list.length - active}</span></small></div>
          <div class="pm-summary-item"><span>저장 위치</span><b>${escapeHtml(mode)}</b></div>
          <div class="pm-summary-actions">
            ${canCreate ? '<button class="btn btn-sm" data-btn="add" data-click="ProjectManager.openCreateWizard" title="빈 신규 프로젝트 또는 스마트공장 샘플 프로젝트를 추가합니다">➕ 신규 · 샘플 프로젝트 추가</button>' : ""}
            ${canManage && compact ? '<button class="btn btn-sm" data-btn="nav" data-click="SaveFolder.onHeaderClick" title="프로젝트 JSON 폴더 연결 · 재스캔">📁 폴더 연결 · 스캔</button>' : ""}
            ${canManage && compact ? '<button class="btn btn-sm" data-btn="neutral" data-click="SimpleMode.pickJsonFile" title="PC의 프로젝트 JSON 파일(.json)을 가져와 추가하거나 덮어씁니다">📥 프로젝트 가져오기</button>' : ""}
            ${!canManage ? '<span class="pm-role-tag">프로젝트 추가·변경은 관리자 또는 PM만 할 수 있습니다.</span>' : ""}
          </div>
        </div>${rows}`;
      if (typeof ButtonStandard !== "undefined") ButtonStandard.apply(box);
      if (typeof I18N !== "undefined") I18N.translateTree(box);
    });
    this.renderList();
  },

  close() {},

  // [v1.6.1] 신규(빈) / 샘플 프로젝트 통합 추가 마법사 (PM 전용)
  _wizMode: "blank",
  openCreateWizard(mode) {
    if (!this.canCreate()) return showToast("⚠️ 프로젝트 추가는 관리자(PM)만 할 수 있습니다.");
    this._wizMode = mode === "sample" ? "sample" : "blank";
    const modal = document.getElementById("projectCreateModal");
    if (!modal) return;
    modal.style.display = "flex";
    this.setWizardMode(this._wizMode);
  },
  closeCreateWizard() {
    const modal = document.getElementById("projectCreateModal");
    if (modal) modal.style.display = "none";
  },
  _safeFileBase(v) {
    return String(v || "").replace(/\.json$/i, "").replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
  },
  setWizardMode(mode) {
    this._wizMode = mode === "sample" ? "sample" : "blank";
    document.querySelectorAll("[data-pm-wiz-mode]").forEach(b => {
      b.classList.toggle("active", b.getAttribute("data-pm-wiz-mode") === this._wizMode);
    });
    const nameEl = document.getElementById("pmWizName");
    const fileEl = document.getElementById("pmWizFile");
    if (this._wizMode === "sample") {
      if (nameEl) nameEl.value = "🧪 샘플 프로젝트 (스마트공장)";
      if (fileEl) fileEl.value = "SAMPLE_스마트공장_제조혁신";
    } else {
      if (nameEl) nameEl.value = "";
      if (fileEl) fileEl.value = "";
    }
    this.updateWizardPreview();
  },
  onWizardNameInput(val) {
    const fileEl = document.getElementById("pmWizFile");
    if (fileEl && !fileEl._userEdited) fileEl.value = this._safeFileBase(val);
    this.updateWizardPreview();
  },
  updateWizardPreview() {
    const fileEl = document.getElementById("pmWizFile");
    const noteEl = document.getElementById("pmWizNotice");
    if (!noteEl) return;
    const base = this._safeFileBase(fileEl ? fileEl.value : "") || "신규프로젝트";
    const folder = (typeof SaveFolder !== "undefined" && SaveFolder.handle) ? `연결된 폴더(${SaveFolder.handle.name})` : "설정된 저장 폴더";
    if (this._wizMode === "blank") {
      noteEl.innerHTML =
        `• 신규 빈 프로젝트는 초기 데이터가 비어 있으며, <b>admin 계정 1개만</b> 생성됩니다.<br>` +
        `• 생성 완료 시 ${escapeHtml(folder)}에 <b>${escapeHtml(base)}.json</b> 으로 저장됩니다.`;
    } else {
      noteEl.innerHTML =
        `• 스마트공장 샘플 데이터(WBS · 요구사항 · VOC · 결함 · 회의 · 주간보고)가 채워진 프로젝트가 생성됩니다.<br>` +
        `• 생성 완료 시 ${escapeHtml(folder)}에 <b>${escapeHtml(base)}.json</b> 으로 저장됩니다.`;
    }
  },
  async submitCreateWizard() {
    if (!this.canCreate()) return;
    const nameEl = document.getElementById("pmWizName");
    const fileEl = document.getElementById("pmWizFile");
    const name = String(nameEl ? nameEl.value : "").trim();
    if (!name) return showToast("⚠️ 프로젝트명을 입력해 주세요.");
    const fileBase = this._safeFileBase(fileEl ? fileEl.value : "") || this._safeFileBase(name) || "project";
    const isSample = this._wizMode === "sample";
    try {
      let pid = "";
      if (isSample) {
        if (typeof WATERFALL_MANUFACTURING_SAMPLE_SNAPSHOT === "undefined") return showToast("⚠️ 샘플 데이터가 없습니다.");
        const snap = JSON.parse(JSON.stringify(WATERFALL_MANUFACTURING_SAMPLE_SNAPSHOT));
        const users = (snap.projectUsers || []).filter(u => String(u.empNo || "").toLowerCase() !== "admin2");
        delete snap.projectUsers;
        snap.projectConfig = Object.assign({}, snap.projectConfig, { projectName: name, customFileName: fileBase });
        const made = await ProjectTransfer.importAsNew(name, snap, users);
        pid = made && made.id ? made.id : "";
        if (typeof SaveFolder !== "undefined" && SaveFolder.handle) {
          await SaveFolder.writeCustomPayload(fileBase, {
            schemaVersion: ProjectData.SCHEMA, appVersion: (typeof APP_VERSION !== "undefined" ? APP_VERSION.version : "1.0.0"),
            projectId: pid, projectName: name, exportedAt: new Date().toISOString(), data: snap, users
          });
        }
      } else {
        const today = new Date().toISOString().slice(0, 10);
        const yr = today.slice(0, 4);
        const blankData = {
          projectConfig: {
            systemTitle: "IOSTAR-PM SimpleL", projectName: name, customFileName: fileBase,
            projectStartDate: `${yr}-01-01`, projectEndDate: `${yr}-12-31`, reportDate: today,
            domains: ["관리공통"], channels: ["전체", "PMO"], milestones: []
          },
          subsystemsMeta: [{ domain: "관리공통", code: "PMO", name: "PMO", type: "SDLC", sdlcCode: "SDLC_PMO", weight: 100, pm: "관리자", desc: "프로젝트 총괄 관리" }],
          wbsData: [], reqMasterData: [], vocData: [], defectData: [], patchData: [], meetingsData: [], weeklyReportsData: [], deliverablesData: []
        };
        const onlyAdmin = [{ empNo: "admin", name: "관리자", role: "SYS_ADMIN", subsystem: "ALL", dept: "PMO", pwdHash: "", lang: "ko" }];
        const made = await ProjectTransfer.importAsNew(name, blankData, onlyAdmin);
        pid = made && made.id ? made.id : "";
        if (typeof SaveFolder !== "undefined" && SaveFolder.handle) {
          await SaveFolder.writeCustomPayload(fileBase, {
            schemaVersion: ProjectData.SCHEMA, appVersion: (typeof APP_VERSION !== "undefined" ? APP_VERSION.version : "1.0.0"),
            projectId: pid, projectName: name, exportedAt: new Date().toISOString(), data: blankData, users: onlyAdmin
          });
        }
      }
      await this.refreshList();
      this.renderList();
      this.renderSelector();
      this.renderPanels();
      this.closeCreateWizard();
      const folderMsg = (typeof SaveFolder !== "undefined" && SaveFolder.handle) ? ` (${SaveFolder.handle.name}/${fileBase}.json 저장 완료)` : ` (저장 파일명: ${fileBase}.json)`;
      showToast(`✅ [${name}] 프로젝트를 생성했습니다.${folderMsg}`);
    } catch (e) {
      showToast("⚠️ 프로젝트 생성 실패: " + e.message);
    }
  },


  renderList() {
    const bodies = document.querySelectorAll(".pm-list-body, #pmListBody");
    if (!bodies.length) return;
    const list = (ProjectContext.projects && ProjectContext.projects.length) ? ProjectContext.projects : ProjectContext.localList();
    const html = list.map(p => {
      const cur = p.id === ProjectContext.current;
      const manage = this.canManage(p);
      const btn = (label, fn, type, args, extra = "") => `<button class="btn btn-xs" data-btn="${type}" data-click="ProjectManager.${fn}" data-click-args="${UiEvents.args(...args)}" ${extra}>${label}</button>`;
      return `<tr class="${cur ? "pm-current" : ""}">
        <td><code>${escapeHtml(p.id)}</code></td>
        <td><b>${escapeHtml(p.name || p.id)}</b>${cur ? ' <span class="status-tag tag-progress">현재</span>' : ""}${p.id === ProjectContext.DEFAULT ? ' <span class="status-tag tag-ready" title="멤버 계정 · 화면 설정을 함께 보관하는 기본 자리라 삭제 · 사용 중지할 수 없습니다. 업무 자료는 [데이터 초기화]로 비울 수 있습니다.">기본 · 삭제 불가</span>' : ""}</td>
        <td>${p.status === "ARCHIVED" ? '<span class="status-tag tag-ready" title="작업자 선택 화면의 프로젝트 목록에 나오지 않고, 관리자 외에는 읽기 전용입니다. [다시 사용]으로 되돌립니다.">사용 중지</span>' : '<span class="status-tag tag-completed">사용 중</span>'}</td>
        <td>${I18N.tf("멤버 {n}명", { n: this.memberCount(p) })}</td>
        <td class="u-fs-xs">${escapeHtml(p.createdAt || "-")}</td>
        <td class="u-flex u-gap-4 u-wrap">
          ${cur ? "" : btn("열기", "switchTo", "nav", [p.id])}
          ${manage ? btn("이름 변경", "rename", "neutral", [p.id]) : ""}
          ${manage && p.id !== ProjectContext.DEFAULT ? btn(p.status === "ARCHIVED" ? "다시 사용" : "사용 중지", "toggleArchive", "warn", [p.id]) : ""}
          ${manage && p.id !== ProjectContext.DEFAULT ? btn("삭제", "remove", "danger", [p.id]) : ""}
          ${this.isAdmin() && p.id === ProjectContext.DEFAULT && cur ? btn("데이터 초기화", "resetDefault", "danger", []) : ""}
        </td>
      </tr>`;
    }).join("");
    bodies.forEach(b => {
      b.innerHTML = html;
      if (typeof ButtonStandard !== "undefined") ButtonStandard.apply(b);
      if (typeof I18N !== "undefined") I18N.translateTree(b);
    });
  },

  // ---- 만들기 ----
  _template(name, start, end, copy) {
    const cfg = copy ? JSON.parse(JSON.stringify(projectConfig)) : {
      weekStartDay: projectConfig.weekStartDay, holidays: [], domains: [], idPrefixConfig: projectConfig.idPrefixConfig
    };
    delete cfg.milestones;
    Object.assign(cfg, { projectName: name, projectStartDate: start, projectEndDate: end, reportDate: start });
    // 소통 채널은 프로젝트별: 전체 + 이 프로젝트의 서브시스템
    cfg.channels = ["전체"].concat(copy ? (subsystemsMeta || []).map(m => m.code || m.name).filter(Boolean) : []);
    const data = {
      projectConfig: cfg,
      subsystemsMeta: copy ? JSON.parse(JSON.stringify(subsystemsMeta)) : [],
      standardDeliverablesMeta: copy ? JSON.parse(JSON.stringify(standardDeliverablesMeta)) : JSON.parse(JSON.stringify(DEFAULT_STANDARD_DELIVERABLES)),
      wbsData: [], deliverablesData: [], reqMasterData: [], vocData: [], todosData: [],
      noticesData: [], communicationsData: [], meetingsData: [], weeklyReportsData: []
    };
    return data;
  },

  async create() {
    const v = id => (document.getElementById(id) ? document.getElementById(id).value.trim() : "");
    const name = v("pmNewName"), start = v("pmNewStart"), end = v("pmNewEnd");
    const copy = document.getElementById("pmNewCopy").checked;
    const restricted = false;
    if (!name) return showToast("프로젝트 이름을 입력하세요.");
    if (!start || !end || start > end) return showToast("프로젝트 시작일과 종료일을 확인하세요.");
    let project;
    if (this.isServer()) {
      const res = await ServerBackend.request("/api/projects/create", { name, startDate: start, endDate: end, copyFrom: copy ? ProjectContext.current : "", copySubsystems: copy, restricted });
      if (!res.ok) return showToast("❌ 프로젝트 만들기 실패: " + (res.message || ""));
      project = res.project;
    } else {
      const list = ProjectContext.localList();
      let seq = 1;
      while (list.some(p => p.id === `P${String(seq).padStart(3, "0")}`)) seq++;
      const u = AuthManager.getCurrentUser();
      project = {
        id: `P${String(seq).padStart(3, "0")}`, name, status: "ACTIVE", restricted,
        members: restricted ? [u.empNo] : [], createdAt: new Date().toISOString().slice(0, 19).replace("T", " "), createdBy: u.empNo
      };
      LocalBackend.createProjectStore(project.id, this._template(name, start, end, copy));
      list.push(project);
      ProjectContext.saveLocalList(list);
      if (this.baseRole() !== "SYS_ADMIN") {
        const row = AuthManager.findUser(u.empNo);
        if (row) {
          row.projectRoles = Object.assign({}, row.projectRoles, { [project.id]: { role: "PM", subsystem: "ALL" } });
          await SyncManager.save(["projectUsers"], { notify: false });
        }
      }
    }
    ["pmNewName"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
    showToast(`✅ 새 프로젝트 [${project.name}] (${project.id})를 만들었습니다.`);
    await this.refreshList();
    this.renderList();
    this.renderSelector();
    this.renderPanels();
  },

  async _update(pid, patch) {
    if (this.isServer()) {
      const res = await ServerBackend.request("/api/projects/update", Object.assign({ id: pid }, patch));
      if (!res.ok) { showToast("❌ 변경 실패: " + (res.message || "")); return false; }
    } else {
      const list = ProjectContext.localList();
      const p = list.find(x => x.id === pid);
      if (!p) return false;
      Object.assign(p, patch);
      ProjectContext.saveLocalList(list);
      if (patch.name) {
        if (pid === ProjectContext.current) {
          projectConfig.projectName = patch.name;
          persistChanges();
        } else {
          const st = LocalBackend._read(pid);
          if (st && st.projectConfig) { st.projectConfig.projectName = patch.name; AppStore.setItem(LocalBackend._skey(pid), JSON.stringify(st)); }
        }
      }
    }
    if (patch.name && pid === ProjectContext.current) {
      projectConfig.projectName = patch.name;
      if (typeof renderProjectTitles === "function") renderProjectTitles();
      if (this.isServer()) SyncManager.refresh(["projectConfig"], { silent: true, skipConfirm: true });
    }
    await this.refreshList();
    this.renderList();
    this.renderSelector();
    this.renderPanels();
    return true;
  },

  // 로컬 모드: 기준정보에서 프로젝트 이름을 바꾸면 목록 이름도 갱신
  syncLocalName(name) {
    const list = ProjectContext.localList();
    const p = list.find(x => x.id === ProjectContext.current);
    if (p && p.name !== name) {
      p.name = name;
      ProjectContext.saveLocalList(list);
      const cur = ProjectContext.info();
      if (cur) cur.name = name;
      this.renderSelector();
    }
  },

  rename(pid) {
    const p = ProjectContext.info(pid);
    const name = window.prompt("새 프로젝트 이름", p ? p.name : "");
    if (name && name.trim()) this._update(pid, { name: name.trim().slice(0, 100) }).then(ok => { if (ok) showToast("✏️ 프로젝트 이름을 변경했습니다."); });
  },

  toggleArchive(pid) {
    const p = ProjectContext.info(pid);
    if (!p) return;
    const next = p.status === "ARCHIVED" ? "ACTIVE" : "ARCHIVED";
    openConfirmDialog(next === "ARCHIVED"
      ? `[${p.name}] 프로젝트를 사용 중지(보관)하시겠습니까?\n사용 중지한 프로젝트는 멤버 선택 화면의 프로젝트 목록에 나오지 않고, 관리자 외에는 읽기 전용이 됩니다. (자료는 그대로 남고 [다시 사용]으로 되돌릴 수 있습니다)`
      : `[${p.name}] 프로젝트를 다시 사용 중으로 바꾸시겠습니까?`, () => this._update(pid, { status: next }));
  },

  // 프로젝트 삭제: 프로젝트와 그 안의 자료를 모두 지움 (지금 열려 있는 프로젝트면 지운 뒤 기본 프로젝트로 이동)
  remove(pid) {
    const p = ProjectContext.info(pid) || ProjectContext.localList().find(x => x.id === pid);
    if (!p || pid === ProjectContext.DEFAULT || !this.isAdmin()) return;
    const isCur = pid === ProjectContext.current;
    openConfirmDialog(`[${p.name}] 프로젝트와 그 안의 모든 데이터(WBS·요구사항·VOC·결함·회의·주간보고)를 삭제합니다. 되돌릴 수 없습니다.${isCur ? "\n지금 열려 있는 프로젝트입니다 — 삭제한 뒤 기본 프로젝트로 이동합니다." : ""}\n계속하시겠습니까?`, () => this.removeNow(pid));
  },
  // 확인을 마친 뒤 실제 삭제 (Admin > 프로젝트 목록 · 데이터 관리에서 함께 씀)
  async removeNow(pid) {
    const p = ProjectContext.info(pid) || ProjectContext.localList().find(x => x.id === pid);
    if (!p || pid === ProjectContext.DEFAULT || !this.isAdmin()) return;
    const isCur = pid === ProjectContext.current;
    {
      if (isCur) {   // 지우는 동안 자동저장이 지운 자료를 다시 쓰지 않게 멈춤
        this._switching = true;
        if (SyncManager._autoTimer) { clearTimeout(SyncManager._autoTimer); SyncManager._autoTimer = null; }
        SyncManager._suspendAuto = true;
      }
      if (!this.isServer() && typeof SaveFolder !== "undefined" && SaveFolder.moveToDeleted) { try { await SaveFolder.moveToDeleted(pid, p.name); } catch (e) {} }
      if (this.isServer()) {
        const res = await ServerBackend.request("/api/projects/delete", { id: pid });
        if (!res.ok) { this._switching = false; SyncManager._suspendAuto = false; return showToast("❌ 삭제 실패: " + (res.message || "")); }
      } else {
        LocalBackend.removeProjectStore(pid);
        ProjectContext.saveLocalList(ProjectContext.localList().filter(x => x.id !== pid));
        let changed = false;
        projectUsers.forEach(u => { if (u.projectRoles && u.projectRoles[pid]) { delete u.projectRoles[pid]; changed = true; } });
        if (changed && !isCur) await SyncManager.save(["projectUsers"], { notify: false });
      }
      showToast(`🗑️ [${p.name}] 프로젝트를 삭제했습니다.`);
      if (isCur) { ProjectContext.set(ProjectContext.DEFAULT); AppStore.reload(); return; }
      await this.refreshList();
      this.renderSelector();
      this.renderPanels();
    }
  },
  // 기본 프로젝트는 지울 수 없으므로 자료만 처음 상태로
  resetDefault() { if (typeof ProjectData !== "undefined") ProjectData.resetProject(); },

  closeMembers() {
    const panel = document.getElementById("pmMembersPanel");
    if (panel) panel.hidden = true;
    this._editingMembers = null;
  },

  // ---- 작업자 정보: 프로젝트별 역할 ----
  // 기본 프로젝트가 아니면 역할·담당 서브시스템 변경은 현재 프로젝트에만 적용 (projectRoles)
  // 이 프로젝트의 역할·담당·부서
  userAssignment(u) {
    if (ProjectContext.isAdminUser(u)) return { role: "SYS_ADMIN", subsystem: "ALL", dept: u.dept || "", own: false, admin: true };
    const a = ProjectContext.member(u) || {};
    return { role: AuthManager.normalizeRole(a.role || "MEMBER"), subsystem: a.subsystem || "ALL", dept: a.dept !== undefined ? a.dept : (u.dept || ""), own: true };
  },
  setUserAssignment(idx, field, value) {
    const u = projectUsers[idx];
    if (!u) return;
    const pid = ProjectContext.current;
    if (ProjectContext.isAdminUser(u)) {
      if (field === "dept") u.dept = value;
      else if (field === "role" && value !== "SYS_ADMIN" && this.isAdmin() && String(u.empNo).toLowerCase() !== "admin") {
        // 관리자 해제 → 이 프로젝트의 작업자로
        u.role = value;
        u.projectRoles = Object.assign({}, u.projectRoles, { [pid]: { role: value, subsystem: u.subsystem || "ALL", dept: u.dept || "" } });
      }
    } else if (field === "role" && value === "SYS_ADMIN") {
      if (!this.isAdmin()) { showToast("관리자 권한은 관리자만 줄 수 있습니다."); return renderProjectUsersTable(); }
      u.role = "SYS_ADMIN";
    } else {
      const cur = this.userAssignment(u);
      const next = Object.assign({}, ProjectContext.member(u) || {}, { role: cur.role, subsystem: cur.subsystem, dept: cur.dept || "" });
      next[field] = value;
      // 다운로드 제한 (Workgroup): PM 은 제한하지 않음
      if (field === "noDownload") next.noDownload = !!value;
      if (!next.noDownload || next.role === "PM") delete next.noDownload;
      u.projectRoles = Object.assign({}, u.projectRoles, { [pid]: next });
    }
    renderProjectUsersTable();
    persistChanges();
  }
};

// =============================================================================
// 다른 프로젝트에서 작업자 복사 (관리자) — 역할·담당·부서를 그대로 이 프로젝트로
// =============================================================================
var UserCopy = {
  _modal() {
    let m = document.getElementById("userCopyModal");
    if (m) return m;
    m = document.createElement("div");
    m.id = "userCopyModal";
    m.className = "modal-overlay pm-modal";
    m.innerHTML = `
      <div class="modal-content pm-modal-box">
        <div class="pm-modal-head">
          <h3>📥 다른 프로젝트에서 멤버 복사</h3>
          <button class="btn btn-sm" data-btn="cancel" data-click="UserCopy.close">닫기</button>
        </div>
        <div class="pm-hint">고른 멤버의 역할·담당 서브시스템·부서를 지금 프로젝트로 복사합니다. 계정(멤버 ID·암호)은 같으므로 같은 암호로 이 프로젝트에 작업할 수 있습니다. 이미 이 프로젝트에 있는 멤버는 건너뜁니다.</div>
        <label class="pm-check u-gap-8">복사할 프로젝트 <select id="ucSource" data-change="UserCopy.load"></select></label>
        <div class="table-container" style="max-height:320px;">
          <table class="matrix-table pm-table">
            <thead><tr><th style="width:36px;"><input type="checkbox" id="ucAll" data-change="UserCopy.toggleAll" aria-label="모두 선택"></th><th>멤버 ID</th><th>이름</th><th>역할</th><th>담당</th><th>부서</th><th style="width:100px;">이 프로젝트</th></tr></thead>
            <tbody id="ucBody"></tbody>
          </table>
        </div>
        <div class="u-flex u-jc-between u-ai-center u-gap-8">
          <span id="ucSummary" class="pm-role-tag"></span>
          <button class="btn btn-sm" data-btn="add" data-click="UserCopy.copy">📥 선택한 멤버 복사</button>
        </div>
      </div>`;
    document.body.appendChild(m);
    return m;
  },
  async open() {
    if (!ProjectManager.isAdmin()) return showToast("다른 프로젝트의 멤버 복사는 관리자만 할 수 있습니다.");
    const m = this._modal();
    await ProjectManager.refreshList();
    const others = (ProjectContext.projects || []).filter(p => p.id !== ProjectContext.current);
    const sel = document.getElementById("ucSource");
    sel.innerHTML = others.length ? others.map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(p.name || p.id)} (${escapeHtml(p.id)})</option>`).join("") : `<option value="">다른 프로젝트가 없습니다</option>`;
    m.style.display = "flex";
    await this.load();
    if (typeof ButtonStandard !== "undefined") ButtonStandard.apply(m);
    if (typeof I18N !== "undefined") I18N.translateTree(m);
  },
  close() { const m = document.getElementById("userCopyModal"); if (m) m.style.display = "none"; },
  async load() {
    const src = document.getElementById("ucSource").value;
    const body = document.getElementById("ucBody");
    let members = [];
    if (src) {
      if (ProjectManager.isServer()) {
        const res = await ServerBackend.request("/api/projects/members", { fromProject: src });
        members = res.ok ? res.members || [] : [];
      } else {
        members = (ProjectContext.allUsers || []).filter(u => !ProjectContext.isAdminUser(u) && ProjectContext.member(u, src))
          .map(u => Object.assign({ empNo: u.empNo, name: u.name }, ProjectContext.member(u, src)));
      }
    }
    const here = new Set(projectUsers.filter(u => ProjectContext.member(u)).map(u => String(u.empNo).toLowerCase()));
    this._members = members;
    body.innerHTML = members.length ? members.map(m => {
      const has = here.has(String(m.empNo).toLowerCase());
      return `<tr><td><input type="checkbox" class="uc-pick" value="${escapeAttr(m.empNo)}" ${has ? "disabled" : "checked"} aria-label="${escapeAttr(m.empNo)} 선택"></td>
        <td><code>${escapeHtml(m.empNo)}</code></td><td>${escapeHtml(m.name || "")}</td><td>${escapeHtml(AuthManager.roleLabel(AuthManager.normalizeRole(m.role)))}</td>
        <td>${escapeHtml(m.subsystem || "ALL")}</td><td>${escapeHtml(m.dept || "")}</td><td>${has ? '<span class="status-tag tag-completed">이미 있음</span>' : '<span class="status-tag tag-ready">복사 대상</span>'}</td></tr>`;
    }).join("") : `<tr><td class="u-tc u-p-14 u-c-muted" colspan="7">이 프로젝트에 멤버가 없습니다.</td></tr>`;
    const all = document.getElementById("ucAll");
    if (all) all.checked = true;
    document.getElementById("ucSummary").textContent = `멤버 ${members.length}명 · 이미 있음 ${members.filter(m => here.has(String(m.empNo).toLowerCase())).length}명`;
    if (typeof I18N !== "undefined") I18N.translateTree(document.getElementById("userCopyModal"));
  },
  toggleAll() {
    const on = document.getElementById("ucAll").checked;
    document.querySelectorAll("#ucBody .uc-pick:not([disabled])").forEach(c => { c.checked = on; });
  },
  async copy() {
    const src = document.getElementById("ucSource").value;
    const emps = Array.prototype.map.call(document.querySelectorAll("#ucBody .uc-pick:checked:not([disabled])"), c => c.value);
    if (!src || !emps.length) return showToast("복사할 멤버를 고르세요.");
    const pid = ProjectContext.current;
    let copied = [];
    if (ProjectManager.isServer()) {
      if (SyncManager.isDirty(["projectUsers"])) await SyncManager.save(["projectUsers"], { notify: false });
      const res = await ServerBackend.request("/api/projects/copy-users", { fromProject: src, empNos: emps });
      if (!res.ok) return showToast("❌ 복사 실패: " + (res.message || ""));
      copied = res.copied || [];
      await SyncManager.refresh(["projectUsers"], { silent: true, skipConfirm: true });
    } else {
      emps.forEach(e => {
        const full = ProjectContext.findAny(e);
        const a = full && ProjectContext.member(full, src);
        if (!a || ProjectContext.member(full, pid)) return;
        let row = projectUsers.find(u => String(u.empNo).toLowerCase() === String(e).toLowerCase());
        if (!row) { row = full; projectUsers.push(row); }
        row.projectRoles = Object.assign({}, row.projectRoles, { [pid]: { role: a.role, subsystem: a.subsystem || "ALL", dept: a.dept || "" } });
        copied.push(e);
      });
      await SyncManager.save(["projectUsers"], { notify: false });
    }
    this.close();
    renderProjectUsersTable();
    showToast(`📥 멤버 ${copied.length}명을 이 프로젝트로 복사했습니다.`);
  }
};
window.UserCopy = UserCopy;

window.ProjectManager = ProjectManager;

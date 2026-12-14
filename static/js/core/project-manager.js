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
  // 시스템 관리자 역할을 주거나 빼는 것은 시스템 관리자만 (PM · PL · 멤버 역할은 시스템 관리자 · PM)
  isSysAdmin() { return this.baseRole() === "SYS_ADMIN"; },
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
      if (res.ok) {
        ProjectContext.syncMeta({ lastProjectId: res.lastProjectId });
        if (Array.isArray(res.projects)) ProjectContext.projects = res.projects;
      }
    } else {
      const u = AuthManager.getCurrentUser();
      const list = ProjectContext.localList();
      ProjectContext.projects = this.isAdmin() ? list : list.filter(p => p.id === ProjectContext.current && ProjectContext.canAccess(Object.assign({}, u, { role: u.baseRole || u.role }), p));
    }
    return ProjectContext.projects;
  },

  syncEmptyProjectUi() {
    const visible = ProjectContext.visibleList ? ProjectContext.visibleList(ProjectContext.projects || []) : (ProjectContext.projects || []);
    const isEmpty = visible.length === 0 && (ProjectContext.isDefault() && ProjectContext.hidesDefault());
    if (document.body) document.body.classList.toggle("wgl-no-project", isEmpty);
    const bar = document.getElementById("wglEmptyProjectBar");
    if (!bar) return;
    if (!isEmpty) {
      bar.classList.add("wgl-hidden");
      bar.innerHTML = "";
      return;
    }
    bar.classList.remove("wgl-hidden");
    const canAdd = this.canCreate();
    bar.innerHTML =
      `<span class="wgl-empty-proj-msg">📂 <b>새 작업 공간이 준비되었습니다.</b> 첫 프로젝트를 만들면 바로 작업을 시작할 수 있습니다. (프로젝트 생성 전까지 업무 화면은 읽기 전용입니다)</span>` +
      (canAdd
        ? `<div class="wgl-empty-proj-actions">` +
          `<button type="button" class="btn btn-primary btn-sm" data-click="ProjectManager.openCreateWizard" data-click-args='["blank"]'>➕ 새 프로젝트 만들기</button>` +
          `<button type="button" class="btn btn-secondary btn-sm" data-click="ProjectManager.openCreateWizard" data-click-args='["sample"]'>🧪 샘플 프로젝트 생성</button>` +
          `</div>`
        : `<span class="wgl-muted">관리자에게 프로젝트 생성을 요청하세요.</span>`);
  },

  // 작업자 선택 직후: 현재 프로젝트 접근 확인 + 머리글 표시
  async afterLogin() {
    await this.refreshList();
    const visible = ProjectContext.visibleList ? ProjectContext.visibleList(ProjectContext.projects || []) : (ProjectContext.projects || []);
    // 관리자가 숨김 DEFAULT 상태로 진입했는데 실제 프로젝트가 있으면 최근 접근 프로젝트로 자동 진입
    if (this.isAdmin() && (ProjectContext.isDefault() && ProjectContext.hidesDefault()) && visible.length > 0) {
      const targetId = visible[0].id;
      await ProjectContext.rememberProject(targetId);
      ProjectContext.set(targetId);
      AppStore.reload();
      return false;
    }
    // 관리자가 아닌데 이 프로젝트의 작업자가 아니면 다시 작업자 선택 (프로젝트 선택)
    if (!this.isAdmin() && !ProjectContext.info()) {
      AuthManager.openLogin("🗂️ 프로젝트 멤버 선택", "이 프로젝트의 멤버가 아닙니다. 참여 중인 프로젝트를 선택해 다시 멤버를 선택하세요.");
      return false;
    }
    if (!ProjectContext.info()) {
      if (visible.length > 0) {
        const targetId = visible[0].id;
        showToast("⚠️ 선택했던 프로젝트에 접근할 수 없어 최근 프로젝트로 전환합니다.");
        await ProjectContext.rememberProject(targetId);
        ProjectContext.set(targetId);
        AppStore.reload();
        return false;
      }
      if (!ProjectContext.isDefault()) {
        ProjectContext.set(ProjectContext.DEFAULT);
        if (!this.isServer()) { setTimeout(() => AppStore.reload(), 400); return false; }
      }
    }
    if (!ProjectContext.isDefault() && ProjectContext.current) {
      ProjectContext.rememberProject(ProjectContext.current);
    }
    this.renderSelector();
    this.syncEmptyProjectUi();
    setTimeout(() => SyncManager.saveSettingsQuiet(), 600);   // 처음 열 때 채워진 기본값(기준일 등)은 변경으로 세지 않음
    return true;
  },

  renderSelector() {
    const sel = document.getElementById("headerProjectSelect");
    if (!sel) return;
    const rawList = ProjectContext.projects.length ? ProjectContext.projects : [{ id: ProjectContext.current, name: projectConfig.projectName || ProjectContext.current, status: "ACTIVE" }];
    const list = ProjectContext.visibleList ? ProjectContext.visibleList(rawList) : rawList;
    if (!list.length) {
      sel.innerHTML = `<option value="" selected>첫 프로젝트 생성 필요</option>`;
    } else {
      sel.innerHTML = list.map(p => `<option value="${escapeAttr(p.id)}" ${p.id === ProjectContext.current ? "selected" : ""}>${escapeHtml(ProjectCode.label(p))}${p.status === "ARCHIVED" ? " (사용 중지)" : ""}</option>`).join("");
    }
    // 프로젝트 전환은 관리자만 — 그 밖의 작업자는 프로젝트 이름만 표시
    const badge = document.getElementById("headerProjectNameBadge");
    const admin = this.isAdmin();
    sel.style.display = admin ? "" : "none";
    if (badge) {
      badge.style.display = admin ? "none" : "";
      badge.textContent = !list.length
        ? "첫 프로젝트 생성 필요"
        : ((ProjectContext.info() || {}).name || projectConfig.projectName || ProjectContext.current);
      badge.title = "선택한 프로젝트 (다른 프로젝트는 다시 멤버를 선택하여 선택)";
    }
    const btn = document.getElementById("btnProjectManager");
    if (btn) btn.style.display = this.canCreate() || this.canManage(ProjectContext.info()) ? "" : "none";
    const addBtn = document.getElementById("btnHeaderAddProject");
    if (addBtn) addBtn.style.display = this.canCreate() ? "" : "none";
    if (typeof WorkFile !== "undefined") WorkFile.render();
    const cur = ProjectContext.info();
    const arch = document.getElementById("projectArchivedBar");
    if (arch) arch.style.display = cur && cur.status === "ARCHIVED" ? "block" : "none";
    this.syncEmptyProjectUi();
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
    await ProjectContext.rememberProject(pid);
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
  // 새 프로젝트는 한 곳([신규 · 샘플 프로젝트 추가] 창)에서만 — 이름 · 기간 · 설정 복사
  openNew() { this.openCreateWizard("blank"); },

  // 시스템 설정 > 🗂️ 프로젝트, 기준정보 > 기본정보의 프로젝트 요약 카드
  async renderPanels() {
    const boxes = Array.prototype.slice.call(document.querySelectorAll("[data-project-panel]"));
    if (!boxes.length) return;
    try { await this.refreshList(); } catch (e) { console.warn("[ProjectManager] project list refresh failed", e); }
    const rawList = ProjectContext.projects.length ? ProjectContext.projects : [{ id: ProjectContext.current, name: projectConfig.projectName || ProjectContext.current, status: "ACTIVE" }];
    const list = ProjectContext.visibleList ? ProjectContext.visibleList(rawList) : rawList;
    const cur = list.find(p => p.id === ProjectContext.current) || list[0] || null;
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
            <thead><tr><th class="pm-c-id" title="프로그램이 쓰는 내부 ID — 바뀌지 않습니다. 눈에 보이는 이름은 [프로젝트 약칭]">내부 ID</th><th>프로젝트</th><th class="pm-c-st">상태</th><th class="pm-c-mem">멤버</th><th class="pm-c-date">만든 날</th><th class="pm-c-act">관리</th></tr></thead>
            <tbody class="pm-list-body"></tbody>
          </table>
        </div>
        <div id="pmMembersPanel" class="pm-panel" hidden></div>
        `;
      box.innerHTML = `
        <div class="pm-summary">
          <div class="pm-summary-item"><span>현재 프로젝트</span><b>${escapeHtml(cur ? (cur.name || cur.id) : "-")}</b><code>${escapeHtml(cur ? cur.id : "")}</code></div>
          <div class="pm-summary-item"><span>프로젝트 수</span><b>${list.length}개</b><small><span>사용 중 ${active}</span> · <span>사용 중지 ${list.length - active}</span></small></div>
          <div class="pm-summary-item"><span>저장 위치</span><b>${escapeHtml(mode)}</b></div>
          <div class="pm-summary-actions">
            ${canCreate ? '<button class="btn btn-sm" data-btn="add" data-click="ProjectManager.openCreateWizard" title="빈 신규 프로젝트 또는 스마트공장 샘플 프로젝트를 추가합니다">➕ 신규 · 샘플 프로젝트 추가</button>' : ""}
            ${canManage && compact ? '<button class="btn btn-sm" data-btn="nav" data-click="WorkFile.connect" title="프로젝트 파일(원본)을 저장할 폴더를 고릅니다">📁 작업 폴더 바꾸기</button>' : ""}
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

  // 신규(빈) / 샘플 프로젝트 통합 추가 마법사 (PM 전용)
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
    const codeEl = document.getElementById("pmWizCode");
    document.querySelectorAll(".pm-wiz-blank").forEach(el => { el.hidden = this._wizMode !== "blank"; });
    document.querySelectorAll(".pm-wiz-sample").forEach(el => { el.hidden = this._wizMode !== "sample"; });
    const st = document.getElementById("pmWizStart"), en = document.getElementById("pmWizEnd");
    if (st && !st.value) st.value = projectConfig.projectStartDate || "";
    if (en && !en.value) en.value = projectConfig.projectEndDate || "";
    if (codeEl) codeEl._userEdited = false;
    if (this._wizMode === "sample") {
      if (nameEl) nameEl.value = "🧪 샘플 프로젝트 (스마트공장)";
      if (codeEl) codeEl.value = "SAMPLE";
    } else {
      if (nameEl) nameEl.value = "";
      if (codeEl) codeEl.value = "";
    }
    this.updateWizardPreview();
  },
  // 프로젝트명을 쓰면 약칭을 미리 채움 (사용자가 약칭을 직접 고치면 그대로 둠)
  onWizardNameInput(val) {
    const codeEl = document.getElementById("pmWizCode");
    if (codeEl && !codeEl._userEdited) codeEl.value = ProjectCode.suggest(val);
    this.updateWizardPreview();
  },
  onWizardCodeInput() {
    const codeEl = document.getElementById("pmWizCode");
    if (codeEl) codeEl._userEdited = true;
    this.updateWizardPreview();
  },
  _wizFileBase(code, name) { return this._safeFileBase(`${code}_${name}`); },
  updateWizardPreview() {
    const codeEl = document.getElementById("pmWizCode"), nameEl = document.getElementById("pmWizName");
    const noteEl = document.getElementById("pmWizNotice");
    if (!noteEl) return;
    const base = this._wizFileBase(codeEl ? codeEl.value.trim() : "", nameEl ? nameEl.value.trim() : "") || "신규프로젝트";
    const folder = (typeof SaveFolder !== "undefined" && SaveFolder.handle) ? `연결된 폴더(${SaveFolder.handle.name})` : "설정된 저장 폴더";
    const saveNote = this.isServer()
      ? "• 생성 완료 시 현재 연결된 <b>마스터 DB</b>에 바로 저장됩니다."
      : `• 생성 완료 시 ${escapeHtml(folder)}에 <b>${escapeHtml(base)}.json</b> 으로 저장됩니다.`;
    if (this._wizMode === "blank") {
      noteEl.innerHTML =
        `• 신규 빈 프로젝트는 초기 데이터가 비어 있으며, <b>admin 계정 1개만</b> 생성됩니다.<br>` + saveNote;
    } else {
      noteEl.innerHTML =
        `• 스마트공장 샘플 데이터(WBS · 요구사항 · VOC · 결함 · 회의 · 주간보고)가 채워진 프로젝트가 생성됩니다.<br>` + saveNote;
    }
  },
  async submitCreateWizard() {
    if (!this.canCreate()) return;
    const nameEl = document.getElementById("pmWizName");
    const codeEl = document.getElementById("pmWizCode");
    const name = String(nameEl ? nameEl.value : "").trim();
    if (!name) return showToast("⚠️ 프로젝트명을 입력해 주세요.");
    const code = String(codeEl ? codeEl.value : "").trim();
    if (!ProjectCode.valid(code)) { if (codeEl) codeEl.focus(); return showToast(I18N.t("⚠️ 프로젝트 약칭은 영문 · 숫자 · 한글 · _ - 로 2~20자입니다."), "warning"); }
    const dup = ProjectCode.dupOf(code, "");
    if (dup) return showToast(I18N.tf("⚠️ 약칭 [{c}] 은 이미 [{p}] 프로젝트가 쓰고 있습니다. 다른 약칭을 정하세요.", { c: code, p: dup.name || dup.id }), "warning");
    const fileBase = this._wizFileBase(code, name) || "project";
    const isSample = this._wizMode === "sample";
    try {
      let pid = "";
      if (isSample) {
        if (typeof WATERFALL_MANUFACTURING_SAMPLE_SNAPSHOT === "undefined") return showToast("⚠️ 샘플 데이터가 없습니다.");
        const pt = document.getElementById("pmWizPoint");
        const snap = SampleProject.data(pt ? pt.value : "midterm");
        const users = (snap.projectUsers || []).filter(u => String(u.empNo || "").toLowerCase() !== "admin2");
        delete snap.projectUsers;
        snap.projectConfig = Object.assign({}, snap.projectConfig, { projectName: name, fileCode: code });
        delete snap.projectConfig.customFileName;
        const made = await ProjectTransfer.importAsNew(name, snap, users);
        pid = made && made.id ? made.id : "";
        if (typeof SaveFolder !== "undefined" && SaveFolder.handle) {
          await SaveFolder.writeCustomPayload(fileBase, {
            schemaVersion: ProjectData.SCHEMA, appVersion: (typeof APP_VERSION !== "undefined" ? APP_VERSION.version : "1.0.0"),
            projectId: pid, projectName: name, exportedAt: new Date().toISOString(), data: snap, users
          });
        }
      } else {
        // 빈 프로젝트: 이름 · 기간 · 설정 복사로 만듦 (서버판은 서버에서) — create
        const v = id => (document.getElementById(id) ? document.getElementById(id).value : "");
        const made = await this.create({ name, start: v("pmWizStart"), end: v("pmWizEnd"), copy: !!(document.getElementById("pmWizCopy") || {}).checked, code });
        if (!made) return;
        this.closeCreateWizard();
        return;
      }
      this.closeCreateWizard();
      if (pid) {
        await ProjectContext.rememberProject(pid);
        if ((ProjectContext.isDefault() && ProjectContext.hidesDefault())) {
          showToast(`✅ [${name}] 프로젝트를 생성했습니다. 새 프로젝트로 이동합니다.`);
          ProjectContext.set(pid);
          AppStore.reload();
          return;
        }
      }
      await this.refreshList();
      this.renderList();
      this.renderSelector();
      this.renderPanels();
      const folderMsg = (typeof SaveFolder !== "undefined" && SaveFolder.handle) ? ` (${SaveFolder.handle.name}/${fileBase}.json 저장 완료)` : "";
      showToast(`✅ [${name}] 프로젝트를 생성했습니다.${folderMsg}`);
    } catch (e) {
      showToast("⚠️ 프로젝트 생성 실패: " + e.message);
    }
  },


  renderList() {
    const bodies = document.querySelectorAll(".pm-list-body, #pmListBody");
    if (!bodies.length) return;
    const raw = (ProjectContext.projects && ProjectContext.projects.length) ? ProjectContext.projects : ProjectContext.localList();
    const list = ProjectContext.visibleList ? ProjectContext.visibleList(raw) : raw;
    const html = !list.length
      ? `<tr><td colspan="6" class="wgl-empty-cell">아직 생성된 프로젝트가 없습니다. 상단의 [➕ 신규 · 샘플 프로젝트 추가] 버튼으로 첫 프로젝트를 만들어 보세요.</td></tr>`
      : list.map(p => {
      const cur = p.id === ProjectContext.current;
      const manage = this.canManage(p);
      const btn = (label, fn, type, args, extra = "") => `<button class="btn btn-xs" data-btn="${type}" data-click="ProjectManager.${fn}" data-click-args="${UiEvents.args(...args)}" ${extra}>${label}</button>`;
      return `<tr class="${cur ? "pm-current" : ""}">
        <td><code>${escapeHtml(p.id)}</code></td>
        <td><b>${escapeHtml(ProjectCode.label(p))}</b>${cur ? ' <span class="status-tag tag-progress">현재</span>' : ""}${p.id === ProjectContext.DEFAULT ? ' <span class="status-tag tag-ready" title="멤버 계정 · 화면 설정을 함께 보관하는 기본 자리라 삭제 · 사용 중지할 수 없습니다. 업무 자료는 [데이터 초기화]로 비울 수 있습니다.">기본 · 삭제 불가</span>' : ""}</td>
        <td>${p.status === "ARCHIVED" ? '<span class="status-tag tag-ready" title="작업자 선택 화면의 프로젝트 목록에 나오지 않고, 관리자 외에는 읽기 전용입니다. [다시 사용]으로 되돌립니다.">사용 중지</span>' : '<span class="status-tag tag-completed">사용 중</span>'}</td>
        <td>${I18N.tf("멤버 {n}명", { n: this.memberCount(p) })}</td>
        <td class="u-fs-xs">${escapeHtml(p.createdAt || "-")}</td>
        <td><div class="u-flex u-gap-4 u-wrap">
          ${cur ? "" : btn("열기", "switchTo", "nav", [p.id])}
          ${manage ? btn("이름 변경", "rename", "neutral", [p.id]) : ""}
          ${manage && p.id !== ProjectContext.DEFAULT ? btn(p.status === "ARCHIVED" ? "다시 사용" : "사용 중지", "toggleArchive", "warn", [p.id]) : ""}
          ${manage && p.id !== ProjectContext.DEFAULT ? btn("삭제", "remove", "danger", [p.id]) : ""}
          ${this.isAdmin() && p.id === ProjectContext.DEFAULT && cur ? btn("데이터 초기화", "resetDefault", "danger", []) : ""}
        </div></td>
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

  // opts: { name, start, end, copy, code(약칭) } — [신규 · 샘플 프로젝트 추가] 창의 빈 프로젝트
  async create(opts) {
    const { name, start, end, copy, code } = opts || {};
    const restricted = false;
    if (!name) { showToast("⚠️ 프로젝트명을 입력해 주세요."); return null; }
    if (!start || !end || start > end) { showToast("⚠️ 프로젝트 시작일과 종료일을 확인하세요."); return null; }
    let project;
    if (this.isServer()) {
      const res = await ServerBackend.request("/api/projects/create", { name, startDate: start, endDate: end, copyFrom: copy ? ProjectContext.current : "", copySubsystems: copy, restricted });
      if (!res.ok) { showToast("❌ 프로젝트 만들기 실패: " + (res.message || "")); return null; }
      project = res.project;
    } else {
      const list = ProjectContext.localList();
      let seq = 1;
      while (list.some(p => p.id === `P${String(seq).padStart(3, "0")}`)) seq++;
      const u = AuthManager.getCurrentUser();
      project = {
        id: `P${String(seq).padStart(3, "0")}`, name, status: "ACTIVE", restricted,
        members: restricted ? [u.empNo] : [], createdAt: DayUtil.stamp(), createdBy: u.empNo
      };
      const tpl = this._template(name, start, end, copy);
      delete tpl.projectConfig.customFileName;   // 파일 이름은 약칭 + 프로젝트명 (SaveFolder.fileName)
      if (code) { tpl.projectConfig.fileCode = code; project.code = code; }
      LocalBackend.createProjectStore(project.id, tpl);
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
    showToast(`✅ 새 프로젝트 [${project.name}] (${project.id})를 만들었습니다.`);
    await ProjectContext.rememberProject(project.id);
    if ((ProjectContext.isDefault() && ProjectContext.hidesDefault())) {
      ProjectContext.set(project.id);
      AppStore.reload();
      return project;
    }
    await this.refreshList();
    this.renderList();
    this.renderSelector();
    this.renderPanels();
    return project;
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


  // [이름 변경] — 목록 · 프로젝트 설정 · (Workgroup) 서버 이름을 함께 바꿈 (_update)
  rename(pid) {
    const p = ProjectContext.info(pid) || ProjectContext.localList().find(x => x.id === pid);
    if (!p || !this.canManage(p)) return;
    openPromptDialog(I18N.t("✏️ 프로젝트 이름 변경"), p.name || "", async v => {
      const name = String(v || "").trim().slice(0, 100);
      if (!name || name === p.name) return;
      if ((await this._update(pid, { name })) === false) return;
      showToast(I18N.tf("✅ 프로젝트 이름을 [{n}] 으로 바꿨습니다.", { n: name }));
      await this.refreshList();
      this.renderList();
      this.renderSelector();
    });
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
      if (!this.isServer() && typeof SaveFolder !== "undefined" && SaveFolder.moveToDeleted) { try { await SaveFolder.moveToDeleted(pid, p.name); } catch (e) { console.warn("[ProjectManager] move to deleted folder failed", e); } }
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
      if (isCur) {
        const rem = (ProjectContext.visibleList ? ProjectContext.visibleList(ProjectContext.projects || []) : []).filter(x => x.id !== pid);
        const nextPid = rem.length ? rem[0].id : ProjectContext.DEFAULT;
        if (rem.length) await ProjectContext.rememberProject(nextPid);
        ProjectContext.set(nextPid);
        AppStore.reload();
        return;
      }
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
    if (!Permission.isManager()) { showToast(I18N.t("⚠️ 역할 · 담당은 시스템 관리자와 PM 만 정할 수 있습니다."), "warning"); return renderProjectUsersTable(); }   // 이 프로젝트의 PM 포함
    if (ProjectContext.isAdminUser(u)) {
      if (field === "dept") u.dept = value;
      else if (field === "role" && value !== "SYS_ADMIN" && !this.isSysAdmin()) { showToast(I18N.t("⚠️ 시스템 관리자 권한은 시스템 관리자만 해제할 수 있습니다."), "warning"); return renderProjectUsersTable(); }
      else if (field === "role" && value !== "SYS_ADMIN" && String(u.empNo).toLowerCase() !== "admin") {
        // 관리자 해제 → 이 프로젝트의 작업자로
        u.role = value;
        u.projectRoles = Object.assign({}, u.projectRoles, { [pid]: { role: value, subsystem: u.subsystem || "ALL", dept: u.dept || "" } });
      }
    } else if (field === "role" && value === "SYS_ADMIN") {
      if (!this.isSysAdmin()) { showToast(I18N.t("⚠️ 시스템 관리자 권한은 시스템 관리자만 줄 수 있습니다."), "warning"); return renderProjectUsersTable(); }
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

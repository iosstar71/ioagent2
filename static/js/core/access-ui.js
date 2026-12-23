// =============================================================================
// 멤버 선택(로그인) 화면 (AuthManager 의 일부) · 멤버 목록(WorkerPick)
// 암호 · 권한 · 세션 규칙은 core/access-control.js. 그 다음에 불러옴
// =============================================================================
Object.assign(AuthManager, {

  updateUserBadge() {
    const badge = document.getElementById("headerCurrentUserBadge");
    if (!badge) return;
    const u = this.getCurrentUser();
    const norm = this.normalizeRole(u.role);
    badge.className = "db-status-pill " + (norm === "MEMBER" ? "local" : "connected");
    // 머리글 · 멤버 메뉴: 이름 — 권한 (ID 는 표시하지 않음)
    const who = u.empNo ? `${u.name || u.empNo} — ${this.roleLabel(norm)}${norm === "MEMBER" || norm === "LEAD" ? " · " + (u.subsystem || "ALL") : ""}` : "멤버 미선택";
    badge.innerHTML = `👤 ${escapeHtml(u.empNo ? (u.name || u.empNo) : who)}`;
    badge.title = who;
    // 이름(자료)과 권한(화면 글)을 나눠 써서 영어 화면에서 권한이 번역되게
    const whoEl = document.getElementById("gUserWho");
    if (whoEl) whoEl.innerHTML = u.empNo ? `<span>${escapeHtml(u.name || u.empNo)}</span> — <span>${escapeHtml(this.roleLabel(norm))}</span>${norm === "MEMBER" || norm === "LEAD" ? " · " + escapeHtml(u.subsystem || "ALL") : ""}` : `<span>${escapeHtml(who)}</span>`;
  },


  // ---------------------------------------------------------------------------
  // 멤버 선택 화면
  // ---------------------------------------------------------------------------
  _overlay(show) {
    const o = document.getElementById("securityLockOverlay");
    if (o) o.style.display = show ? "flex" : "none";
  },


  _setText(id, text, html) {
    const el = document.getElementById(id);
    if (!el) return;
    if (html) el.innerHTML = text; else el.textContent = text;
  },


  _err(id, msg) {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.display = msg ? "block" : "none";
    el.textContent = msg || "";
  },


  // 암호 칸 보이기 · 숨기기 (ID_ONLY 의 멤버 선택에서는 숨김)
  _showPwdField(show) {
    ["loginPwdLabel", "inputSecurityPassword"].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = show ? "" : "none"; });
    const pwdInp = document.getElementById("inputSecurityPassword");
    const pwdField = pwdInp && pwdInp.closest ? pwdInp.closest(".login-field") : null;
    if (pwdField) pwdField.style.display = show ? "" : "none";
  },
  openLogin(title, desc) {
    this.lockMode = "LOGIN";
    this.pendingTabId = null;
    this._showPane("loginFormPane");
    const server = !SyncManager.backend().inBrowser;
    const idOnly = this.idOnlyLogin();
    this._showPwdField(!idOnly || (typeof WorkerPick === "undefined" || WorkerPick._roleFilter !== "PL"));
    this._setText("lockModalTitle", title || "🔐 멤버 선택");
    this._setText("lockModalDesc", idOnly
      ? (desc || "PL 은 멤버 ID 만 고르면 바로 시작합니다.") + `<br><span class="u-fs-xs u-c-muted">* PM · 관리자는 암호도 입력합니다 (초기 암호 1234 — 처음 들어오면 바꿉니다). 로그인한 뒤에는 다시 묻지 않습니다.</span>`
      : (desc || "멤버 ID과 암호를 입력하여 멤버를 선택하세요.") + `<br><span class="u-fs-xs u-c-muted">* 초기 암호: <b>1234</b></span>`, true);
    const info = document.getElementById("lockServerInfo");
    if (info) {
      info.style.display = "block";
      const notice = typeof ModeGuard !== "undefined" && ModeGuard.loginNotice ? `<div class="u-mt-4">${ModeGuard.loginNotice}</div>` : "";
      info.innerHTML = (server
        ? `🗄️ 서버 (${escapeHtml(DbConnector.getApiBase())}) — 멤버를 고른 뒤 [💾 저장]으로 저장합니다.`
        : "💻 IOSTAR-PM SimpleL — 자료는 이 PC 브라우저에만 저장됩니다. 프로젝트 파일(.json) 백업·공유 및 엑셀 복사·붙여넣기로 자료를 관리합니다.") + notice;
      info.style.textAlign = "left";
      if (!server && typeof WorkFile !== "undefined") WorkFile.loginInfo(info, notice);   // [SimpleL] 작업 폴더 상태 · 다시 연결
    }
    const cancel = document.getElementById("btnLockCancel");
    if (cancel) cancel.style.display = "none";
    const reg = document.getElementById("registerLinkRow");
    if (reg) reg.style.display = "block";
    // [Workgroup] 암호 스스로 초기화 링크 · 회사 공통 로그인 (auth-server.js — 그 판에만 있는 기능)
    const rst = document.getElementById("lnkSelfReset");
    if (rst && this.selfResetAllowed) { rst.style.display = this.selfResetAllowed() ? "" : "none"; if (rst.previousElementSibling) rst.previousElementSibling.style.display = rst.style.display; }
    this._setText("btnLockSubmit", "▶ 작업 시작");
    const langSel = document.getElementById("inputLoginLang");
    if (langSel) langSel.value = (typeof I18N !== "undefined" ? I18N.lang : "ko");
    const projRow = document.getElementById("loginProjectRow");
    if (projRow) projRow.style.display = "";
    const psel = document.getElementById("inputLoginProject");
    if (psel) psel.disabled = false;
    this.fillLoginProjects().then(() => { if (typeof WorkerPick !== "undefined") WorkerPick.load(); });
    const emp = document.getElementById("inputSecurityEmpNo");
    if (emp && !emp.value) emp.value = (this._readSession() || {}).empNo || "";
    this._err("lockErrorMessage", "");
    const pwd = document.getElementById("inputSecurityPassword");
    if (pwd) pwd.value = "";
    if (this._applySso) this._applySso();
    this._overlay(true);
    if (typeof I18N !== "undefined") I18N.translateTree(document.getElementById("securityLockOverlay"));
    setTimeout(() => { const f = emp && (!emp.value || idOnly) ? emp : pwd; if (f) f.focus(); }, 80);
  },


  // ---------------------------------------------------------------------------
  // 멤버 선택 처리
  // ---------------------------------------------------------------------------
  // 멤버 선택 화면 프로젝트 목록 (보관된 프로젝트 제외) — 마지막에 선택한 프로젝트를 미리 선택
  LOGIN_PROJECT_KEY: "PPRJMGMT_LOGIN_PROJECT",

  async fillLoginProjects(lockCurrent) {
    const sel = document.getElementById("inputLoginProject");
    if (!sel) return;
    if (lockCurrent) {
      const info = ProjectContext.info ? ProjectContext.info() : null;
      const name = (info && info.name) || projectConfig.projectName || ProjectContext.current;
      sel.innerHTML = `<option value="${escapeAttr(ProjectContext.current)}" selected>${escapeHtml(name)}</option>`;
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    let list = [];
    let serverLast = "";
    if (SyncManager.backend().accountsInBrowser) {
      list = ProjectContext.localList().filter(p => p.status !== "ARCHIVED").map(p => ({ id: p.id, code: p.code, name: p.id === ProjectContext.DEFAULT && ProjectContext.isDefault() ? (projectConfig.projectName || p.name) : p.name }));
    } else {
      const res = await ServerBackend.request("/api/projects/public", {});
      if (res.ok) {
        ProjectContext.syncMeta({ lastProjectId: res.lastProjectId });
        if (res.lastProjectId) serverLast = res.lastProjectId;
        if (Array.isArray(res.projects)) list = res.projects;
      }
    }
    let localLast = "";
    try { localLast = AppStore.getItem(this.LOGIN_PROJECT_KEY) || ""; } catch (e) {}
    const prefLast = serverLast || localLast || (ProjectContext.current !== ProjectContext.DEFAULT ? ProjectContext.current : "");
    const visible = ProjectContext.visibleList ? ProjectContext.visibleList(list, { lastId: prefLast }) : list;
    if (!visible.length) {
      sel.innerHTML = `<option value="" selected>— 새 작업 공간 (관리자 로그인 후 첫 프로젝트 생성) —</option>`;
    } else {
      const pick = visible.some(p => p.id === prefLast) ? prefLast : visible[0].id;
      sel.innerHTML = `<option value="">— 프로젝트 선택 —</option>` + visible.map(p => `<option value="${escapeAttr(p.id)}" ${p.id === pick ? "selected" : ""}>${escapeHtml(ProjectCode.label(p))}</option>`).join("");
    }
    if (typeof I18N !== "undefined") I18N.translateTree(sel.parentNode);
  },

  loginProject() {
    const sel = document.getElementById("inputLoginProject");
    return sel ? String(sel.value || "") : "";
  },


  // ---------------------------------------------------------------------------
  // 신규 멤버 등록 (기본 권한: 일반 멤버)
  // ---------------------------------------------------------------------------
  _showPane(name) {
    ["loginFormPane", "registerFormPane", "pwdChangeFormPane"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = id === name ? "block" : "none";
    });
  },


  // 멤버 선택 화면 암호 변경
  showPwdChange(show, forced = false) {
    if (!show) {
      if (this._forced && !SyncManager.backend().accountsInBrowser) ServerBackend.setToken("");
      this._forced = null;
      this.openLogin();
      return;
    }
    if (!forced) this._forced = null;
    this._showPane("pwdChangeFormPane");
    this._setText("lockModalTitle", forced ? "🔑 암호 변경 필요" : "🔑 암호 변경");
    this._setText("lockModalDesc", forced
      ? "초기 암호 또는 관리자가 지정한 임시 암호로 멤버를 선택했습니다. 새 암호로 변경해야 계속 사용할 수 있습니다. (8자 이상, 영문+숫자)"
      : "멤버 ID과 현재 암호를 확인한 후 새 암호로 변경합니다. (8자 이상, 영문+숫자)");
    this._err("pcErrorMessage", "");
    const emp = document.getElementById("pcEmpNo");
    const loginEmp = document.getElementById("inputSecurityEmpNo");
    if (emp) emp.value = loginEmp ? loginEmp.value : "";
    ["pcOldPwd", "pcNewPwd", "pcNewPwd2"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
    if (forced && this._forced) {
      if (emp) emp.value = this._forced.user.empNo;
      const old = document.getElementById("pcOldPwd");
      if (old) old.value = this._forced.oldPwd;
    }
    if (typeof I18N !== "undefined") I18N.translateTree(document.getElementById("securityLockOverlay"));
    setTimeout(() => { const f = forced ? document.getElementById("pcNewPwd") : (emp && emp.value ? document.getElementById("pcOldPwd") : emp); if (f) f.focus(); }, 60);
  },
});

// =============================================================================
// 멤버 선택 목록 — 고른 프로젝트의 멤버(이름 · 멤버 ID)를 보여 줌 (전사 SSO 계정과 별개)
// =============================================================================
var WorkerPick = {
  _roleFilter: "PM",
  setRoleFilter(rf) {
    this._roleFilter = (rf === "PL") ? "PL" : "PM";
    document.querySelectorAll(".login-role-pill").forEach(b => b.classList.toggle("active", b.getAttribute("data-login-role") === this._roleFilter));
    if (AuthManager.idOnlyLogin()) AuthManager._showPwdField(this._roleFilter === "PM");   // PM · 관리자는 암호, PL 은 아이디만
    this.load();
  },
  async load() {
    const list = document.getElementById("workerPickList");
    if (!list) return;
    const pid = AuthManager.loginProject();
    let workers = [];
    if (SyncManager.backend().accountsInBrowser) {   // 브라우저에 계정이 있으면 고를 수 있는 멤버 목록 (서버 판은 ID 입력)
      const users = (ProjectContext.allUsers && ProjectContext.allUsers.length ? ProjectContext.allUsers : (DataRegistry.get("projectUsers") || []));
      workers = users.filter(u => ProjectContext.isAdminUser(u) || (pid && ProjectContext.member(u, pid))).map(u => {
        const eff = ProjectContext.effective(u, pid);
        const r = AuthManager.normalizeRole(eff.role);
        const isPm = (r === "SYS_ADMIN" || r === "PM");
        return { empNo: u.empNo, name: u.name, role: r, isPm, subsystem: eff.subsystem || "ALL" };
      });
      if (this._roleFilter === "PM") workers = workers.filter(w => w.isPm);
      else if (this._roleFilter === "PL") workers = workers.filter(w => !w.isPm);
    } else {
      const res = await ServerBackend.request("/api/projects/workers", { projectId: pid });
      if (res.ok && Array.isArray(res.workers)) workers = res.workers;
    }
    list.innerHTML = workers.map(w => {
      const tag = w.role ? ` (${AuthManager.roleLabel(w.role)}${!w.isPm && w.subsystem ? " · " + w.subsystem : ""})` : "";
      return `<option value="${escapeAttr(w.empNo)}">${escapeHtml((w.name || w.empNo) + tag)}</option>`;
    }).join("");
  },

  // [Local] 멤버 선택 화면에서 받은 프로젝트 파일로 시작 (새 PC)
  //   - 이 PC 에 그 프로젝트 자료가 없으면: 받은 파일로 바로 시작 (새 프로젝트로)
  //   - 이미 있으면: 바꾸지 않고 안내 — 로그인한 뒤 [🤝 주고받기 > 📥 받은 파일 적용]으로 현행화 (Exchange)
  _norm(s) { return String(s || "").replace(/\s+/g, " ").trim().toLowerCase(); },
  async startFromPackage(e) {
    await AppStore.loadLazy();
    const file = e && e.target && e.target.files ? e.target.files[0] : null;
    if (e && e.target) e.target.value = "";
    if (!file) return;
    let items;
    try { items = await ProjectTransfer.parse(file); } catch (err) { return AuthManager._err("lockErrorMessage", I18N.tf("파일을 읽지 못했습니다: {m}", { m: err.message })); }
    const it = items && items[0];
    if (!it || !it.users || !it.users.length) return AuthManager._err("lockErrorMessage", I18N.t("받은 프로젝트 파일(멤버 목록 포함)이 아닙니다."));
    AuthManager._err("lockErrorMessage", "");
    const pid = (ProjectContext.localList().find(p => this._norm(p.name) === this._norm(it.name)) || {}).id;
    const st = pid ? (LocalBackend._read(pid) || {}) : null;
    const has = !!st && ((st.subsystemsMeta || []).length > 0 || (st.wbsData || []).length > 0);
    if (!has) return this._replaceAll(it, pid);
    const box = this._box();
    if (box) {
      box.innerHTML = `<div class="pkg-info">📥 ${escapeHtml(I18N.tf("이 PC 에 [{p}] 프로젝트가 이미 있습니다. 멤버를 골라 들어간 뒤 [🤝 주고받기 > 📥 받은 파일 적용]으로 이 파일({f})을 현행화하세요.", { p: it.name, f: file.name }))}</div>`;
      box.style.display = "block";
    }
  },
  _box() { return document.getElementById("localPkgChoice"); },
  _suspend() {
    // 화면의 자료가 자동 저장되어 덮어쓰지 않도록 자동 저장을 멈추고 저장소에만 씀 → 다시 불러옴
    SyncManager._suspendAuto = true;
    if (SyncManager._autoTimer) { clearTimeout(SyncManager._autoTimer); SyncManager._autoTimer = null; }
  },
  async _replaceAll(it, pid, label) {
    // 기본 프로젝트(DEFAULT)는 관리자 계정 · 공통 설정 자리라 쓰지 않음 — 받은 프로젝트는 늘 새 프로젝트로
    if (!pid) pid = await ProjectTransfer.create(it.name, it.data.projectConfig || {});
    this._suspend();
    ProjectTransfer.writeLocal(pid, it);
    const l2 = ProjectContext.localList();
    const row = l2.find(p => p.id === pid);
    if (row) { row.name = it.name; ProjectContext.saveLocalList(l2); }
    try { AppStore.setItem(AuthManager.LOGIN_PROJECT_KEY, pid); } catch (err) {}
    try { AppStore.setItem("PPRJMGMT_START_MSG", `${label || "📥 프로젝트 파일"} [${it.name}]으로 시작합니다 — 멤버 ${it.users.length}명. 내 이름을 골라 시작하세요 (처음 암호: 1234).`); } catch (err) {}
    showToast(`📥 [${it.name}] 프로젝트 파일을 이 브라우저에 넣었습니다 — 멤버 ${it.users.length}명. 내 이름을 골라 시작하세요 (처음 암호: 1234).`);
    setTimeout(() => AppStore.reload(), 900);
  },
  // 다시 불러온 뒤 알림
  startMessage() {
    let m = null;
    try { m = AppStore.getItem("PPRJMGMT_START_MSG"); if (m) AppStore.removeItem("PPRJMGMT_START_MSG"); } catch (e) {}
    if (m) setTimeout(() => showToast(m), 600);
  }
};
window.WorkerPick = WorkerPick;

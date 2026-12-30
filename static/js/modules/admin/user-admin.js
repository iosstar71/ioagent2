// =============================================================================
// 전체 작업자 통합 관리 (AdminMemberList) — [⚙ 시스템 설정 > 👥 전체 작업자], 관리자 전용
// -----------------------------------------------------------------------------
//  - 등록된 모든 작업자를 한 표에서 보고, 작업자마다 참여 프로젝트 · 역할 · 담당 서브시스템을 함께 관리
//  - 계정(멤버 ID · 이름 · 암호)은 하나, 프로젝트마다 참여 정보(projectRoles[프로젝트] = 역할 · 담당 · 부서)
//  - DB 서버 방식: /api/admin/users/* (서버가 관리자인지 다시 확인) / 로컬 저장소 방식: 이 PC 저장소를 직접 고침
//  - 프로젝트 안에서의 작업자 관리([기준정보 > 작업자 정보])는 그대로 — 여기서 고친 내용이 바로 반영됨
// =============================================================================
var AdminMemberList = {
  ROLES: PERMISSIONS.roles.filter(r => r !== "SYS_ADMIN"),   // 권한 표(core/permissions.js) — 관리자는 따로 [관리자] 표시
  users: [],
  projects: [],
  editing: null,   // { isNew, empNo }

  allowed() { return ProjectManager.isAdmin(); },
  roleLabel(r) { return AuthManager.roleLabel(r) || r; },
  projectName(pid) { const p = this.projects.find(x => x.id === pid); return p ? p.name : pid; },

  // ---- 저장소: 멤버 관리 약속 backend().adminUsers · saveAdminUser · deleteAdminUser (SimpleL JS 서버 · Workgroup /api/admin/users/*) ----
  _apply(res) {
    this.users = res.users || [];
    this.projects = res.projects || [];
  },

  async load() {
    if (!this.allowed()) return;
    const res = await SyncManager.backend().adminUsers();
    if (!res.ok) { showToast("⚠️ " + (res.error || "멤버 목록을 불러오지 못했습니다.")); return; }
    this._apply(res);
    this.render();
  },

  async _save(req) {
    const was = projectUsers.find(u => u.empNo === req.empNo);
    const res = await SyncManager.backend().saveAdminUser(req);
    if (!res.ok) return res.error || "저장하지 못했습니다.";
    await this._reload(was);
    this._apply(res);
    return "";
  },

  // 멤버 목록을 다시 받음. 이 프로젝트에서 빠졌으면 이름을 남긴 프로젝트 설정도 (고치던 설정이 있으면 화면 값에 더함)
  async _reload(was) {
    await SyncManager.refresh(["projectUsers"], { silent: true, skipConfirm: true });
    if (!was || projectUsers.some(u => u.empNo === was.empNo)) return;
    if (SyncManager.isDirty(["projectConfig"])) Who.left(was);
    else await SyncManager.refresh(["projectConfig"], { silent: true, skipConfirm: true });
    Who.reset();
    rebuildAll();
  },

  async _delete(empNo) {
    const was = projectUsers.find(u => u.empNo === empNo);
    const res = await SyncManager.backend().deleteAdminUser(empNo);
    if (!res.ok) return res.error || "삭제하지 못했습니다.";
    await this._reload(was);
    this._apply(res);
    return "";
  },

  // ---- 목록 ----
  render() {
    const body = document.getElementById("adminMemberTableBody");
    if (!body) return;
    const rows = ListKit.apply("adminMember", this.users).rows;   // 필터 줄 (목록 정의 표 LISTS.adminMember)
    const admins = this.users.filter(u => u.sysAdmin).length;
    document.getElementById("uaSummary").textContent = `등록 멤버 ${this.users.length}명 · 관리자 ${admins}명 · 프로젝트 ${this.projects.length}개 — 표시 ${rows.length}명`;
    // 행 그리기는 공통 목록 엔진(VList), 칸은 목록 정의 표의 열 정의(ListKit)
    ListKit.paintHead("adminMember", document.getElementById("adminMemberTable"));
    VList.render(body, rows, { key: u => u.empNo, text: u => `${u.empNo} ${u.name || ""} ${u.dept || ""}`,
      empty: `<tr><td class="u-tc u-p-18 u-c-muted" colspan="${ListKit.cols("adminMember", "table").length}">조건에 맞는 멤버가 없습니다.</td></tr>`,
      row: (u, i) => ListKit.row("adminMember", u, i), after: st => I18N.translateTree(st.tbody) });
    I18N.translateTree(document.getElementById("uaPane"));
  },

  // ---- 목록 규칙 (공통 기능 ListKit — 열 · 칸은 목록 정의 표 LISTS.adminMember, 편집은 창에서) ----
  rows() { return this.users; },
  projectOpts() { return [["NONE", "참여 프로젝트 없음"]].concat((this.projects || []).map(p => [p.id, p.name])); },
  projectHit(u, pf) {
    const prs = Object.keys(u.projectRoles || {}).filter(pid => (this.projects || []).some(p => p.id === pid));
    return pf === "NONE" ? !u.sysAdmin && !prs.length : u.sysAdmin || prs.includes(pf);
  },
  cellProjects(u) {
    if (u.sysAdmin) return `<span class="ua-chip ua-admin">모든 프로젝트 · 관리자</span>`;
    return Object.keys(u.projectRoles || {}).filter(pid => this.projects.some(p => p.id === pid)).map(pid => {
      const a = u.projectRoles[pid];
      return `<span class="ua-chip" title="${escapeAttr(pid)}"><span data-i18n-skip>${escapeHtml(this.projectName(pid))}</span> · <b>${escapeHtml(this.roleLabel(a.role))}</b> · <span data-i18n-skip>${escapeHtml(SubsysList.label(a.subsystem) || I18N.t("담당 없음"))}</span></span>`;
    }).join("") || `<span class="ua-chip ua-none">참여 프로젝트 없음</span>`;
  },
  cellPwd(u) { return u.pwdDefault ? '<span class="status-tag tag-ready">초기(1234)</span>' : '<span class="status-tag tag-completed">변경함</span>'; },
  cellActions(u) {
    const k = UiEvents.args(u.empNo);
    return MemberList.approveHtml(u) + `<button class="btn btn-secondary btn-sm" data-btn="neutral" data-click="AdminMemberList.openEdit" data-click-args="${k}">✏️ 수정</button>
          ${ButtonStandard.del("AdminMemberList.remove", k, { text: true })}`;
  },

  // ---- 편집 창 ----
  openNew() { this._openEdit({ empNo: "", name: "", dept: "", sysAdmin: false, projectRoles: {} }, true); },
  openEdit(empNo) {
    const u = this.users.find(x => x.empNo === empNo);
    if (u) this._openEdit(u, false);
  },
  _openEdit(u, isNew) {
    this.editing = { isNew, empNo: u.empNo };
    const set = (id, v) => { document.getElementById(id).value = v; };
    set("uaEmpNo", u.empNo); set("uaName", u.name || ""); set("uaDept", u.dept || "");
    document.getElementById("uaEmpNo").disabled = !isNew;
    const adm = document.getElementById("uaSysAdmin");
    adm.checked = !!u.sysAdmin;
    adm.disabled = String(u.empNo).toLowerCase() === "admin" || !ProjectManager.isSysAdmin();
    document.getElementById("uaPwdReset").checked = false;
    document.getElementById("uaPwdResetRow").style.display = isNew ? "none" : "";
    document.getElementById("uaEditTitle").textContent = isNew ? "👤 멤버 추가" : `👤 멤버 편집 — ${u.name || ""} (${u.empNo})`;
    document.getElementById("uaProjectRows").innerHTML = this.projects.map(p => {
      const a = (u.projectRoles || {})[p.id];
      return `<tr data-pid="${escapeAttr(p.id)}">
        <td class="u-tc"><input type="checkbox" class="ua-join" ${a ? "checked" : ""} data-change="AdminMemberList.syncEditRows"></td>
        <td><span data-i18n-skip>${escapeHtml(p.name)}</span>${p.status === "ARCHIVED" ? ' <span class="status-tag tag-ready">사용 중지</span>' : ""}</td>
        <td><select class="ua-role">${this.ROLES.map(r => `<option value="${r}" ${(a ? a.role : "MEMBER") === r ? "selected" : ""}>${escapeHtml(this.roleLabel(r))}</option>`).join("")}</select></td>
        <td>${SubsysPicker.buttonHtml(a ? a.subsystem || "" : "ALL", `data-click="AdminMemberList.pickSub" data-click-args="${UiEvents.args(p.id)}"`).replace("subsys-pick", "subsys-pick ua-sub")}</td>
      </tr>`;
    }).join("");
    this.syncEditRows();
    const m = document.getElementById("userAdminModal");
    m.style.display = "flex";
    I18N.translateTree(m);
  },
  // 관리자는 모든 프로젝트에 들어가므로 프로젝트별 지정을 끔 / 참여하지 않는 프로젝트는 역할 선택을 끔
  syncEditRows() {
    const admin = document.getElementById("uaSysAdmin").checked;
    document.getElementById("uaAdminNote").style.display = admin ? "" : "none";
    document.querySelectorAll("#uaProjectRows tr").forEach(tr => {
      const join = tr.querySelector(".ua-join");
      join.disabled = admin;
      const off = admin || !join.checked;
      tr.querySelector(".ua-role").disabled = off;
      tr.querySelector(".ua-sub").disabled = off;
      tr.classList.toggle("ua-off", off);
    });
  },
  // 프로젝트 줄의 담당 서브시스템 고르기 (여러 개)
  pickSub(pid) {
    const btn = document.querySelector(`#uaProjectRows tr[data-pid="${CSS.escape(pid)}"] .ua-sub`);
    const p = this.projects.find(x => x.id === pid);
    if (!btn) return;
    SubsysPicker.open(btn.dataset.value, v => { btn.dataset.value = v; btn.textContent = SubsysList.isAll(v) ? I18N.t("전체 서브시스템") : SubsysList.label(v) || I18N.t("담당 없음"); }, (p && p.subsystems) || []);
  },
  closeEdit() { document.getElementById("userAdminModal").style.display = "none"; this.editing = null; },

  async saveEdit() {
    if (!this.editing) return;
    const val = id => document.getElementById(id).value.trim();
    const req = { isNew: this.editing.isNew, empNo: this.editing.isNew ? val("uaEmpNo") : this.editing.empNo, name: val("uaName"), dept: val("uaDept"),
      sysAdmin: document.getElementById("uaSysAdmin").checked, pwdReset: document.getElementById("uaPwdReset").checked, projectRoles: {} };
    if (!/^[A-Za-z0-9_.\-]{2,30}$/.test(req.empNo)) return showToast("⚠️ 멤버 ID는 영문 · 숫자 · _ . - 로 2~30자여야 합니다.");
    if (!req.name) return showToast("⚠️ 이름을 입력하세요.");
    const prev = this.users.find(x => x.empNo === req.empNo);
    document.querySelectorAll("#uaProjectRows tr").forEach(tr => {
      if (!tr.querySelector(".ua-join").checked) return;
      const pid = tr.dataset.pid;
      const old = prev && prev.projectRoles && prev.projectRoles[pid];
      req.projectRoles[pid] = { role: tr.querySelector(".ua-role").value, subsystem: tr.querySelector(".ua-sub").dataset.value, dept: old && old.dept !== undefined ? old.dept : req.dept };
    });
    const err = await this._save(req);
    if (err) return showToast("⚠️ " + err);
    // 자료에는 멤버 ID — 이름이 바뀌어도 모든 프로젝트에서 같은 사람 (화면 다시 그리기만)
    if (prev && prev.name !== req.name) { const me = projectUsers.find(x => x.empNo === req.empNo); if (me) me.name = req.name; Who.reset(); rebuildAll(); }
    this.closeEdit();
    this.render();
    showToast(req.isNew ? `✅ 멤버 [${req.name}(${req.empNo})]를 등록했습니다. 초기 암호는 1234 입니다.` : `✅ 멤버 [${req.name}(${req.empNo})] 정보를 저장했습니다.`);
    MemberList.render();
  },

  remove(empNo) {
    const u = this.users.find(x => x.empNo === empNo);
    if (!u) return;
    openConfirmDialog(`멤버 [${u.name || ""}(${u.empNo})] 계정을 삭제할까요? 모든 프로젝트에서 빠지며 되돌릴 수 없습니다.`, async () => {
      const err = await this._delete(empNo);
      if (err) return showToast("⚠️ " + err);
      this.render();
      showToast(`🗑 멤버 [${u.name || ""}(${u.empNo})] 계정을 삭제했습니다.`);
      MemberList.render();
    }, { ok: "삭제", kind: "danger" });
  }
};
window.AdminMemberList = AdminMemberList;

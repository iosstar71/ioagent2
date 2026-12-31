// [Project Mgmt] 기준정보: 멤버 · 하위 탭 · 마일스톤 · 진척 기준
// =============================================================================
// [기준정보 > 멤버 정보] 투입인력 계정 · 권한(4단계) · 담당 서브시스템 · 언어
// =============================================================================
// 멤버 정보는 프로젝트별 — 이 프로젝트의 멤버(관리자 + 참여자)만 표시
//  역할·담당 서브시스템·부서는 이 프로젝트에만 적용, 멤버 ID·이름·암호는 계정 공통
var MemberList = {};
window.MemberList = MemberList;
MemberList.render = function () {
  Who.reset();   // 이름 · 사람이 바뀌었을 수 있음 (붙여넣기 · 실행 취소)
  const tbody = document.getElementById("memberTableBody");
  const pid = ProjectContext.current;
  const rows = projectUsers.map((u, idx) => ({ u, idx })).filter(x => ProjectContext.isAdminUser(x.u) || ProjectContext.member(x.u, pid));
  const amAdmin = ProjectManager.isAdmin();
  if (tbody) {
    const info = document.getElementById("projectUsersScopeInfo");
    if (info) {
      const p = ProjectContext.info();
      info.innerHTML = `🗂️ <b data-i18n-skip>${escapeHtml(p ? p.name : (projectConfig.projectName || pid))}</b> 프로젝트의 멤버입니다. 역할·담당 서브시스템·부서는 이 프로젝트에만 적용되고, 멤버 ID·이름·암호는 계정 공통입니다. <span>${amAdmin ? "다른 프로젝트의 멤버는 [📥 다른 프로젝트에서 복사]로 가져옵니다." : "다른 프로젝트의 멤버는 관리자에게 요청하여 가져옵니다."}</span>`;
    }
    const copyBtn = document.getElementById("btnCopyUsers");
    if (copyBtn) copyBtn.style.display = amAdmin ? "" : "none";
    // 행 그리기는 공통 목록 엔진(VList), 칸은 목록 정의 표의 열 정의(ListKit)
    ListKit.paintHead("member", document.getElementById("memberTable"));
    VList.render(tbody, rows, {
      key: x => x.u.empNo, rowOf: x => x.u, row: ({ u, idx }) => ListKit.row("member", u, idx),
      text: x => `${x.u.empNo} ${x.u.name || ""} ${ProjectManager.userAssignment(x.u).dept || ""} ${ProjectManager.userAssignment(x.u).subsystem || ""}`,
      after: () => { GridPaste.appendNewRow("memberTable", ListKit.cols("member", "table").length, "empNo", "+ 새 멤버 ID 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)"); }
    });
  }
  // 권한 등급별 인원 통계 (이 프로젝트 기준)
  const list = rows.map(x => x.u);
  const count = r => list.filter(u => ProjectManager.userAssignment(u).role === r).length;
  const setText = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = `${n} 명`; };
  setText("userStatTotal", list.length);
  setText("userStatAdmin", count("SYS_ADMIN"));
  setText("userStatPm", count("PM"));
  setText("userStatLead", count("LEAD"));
  setText("userStatMember", count("MEMBER") + count("VIEWER") + count("PMO"));
};

// ---- 목록 규칙 (공통 기능 ListKit — 열 · 칸 · 붙여넣기는 목록 정의 표 LISTS.member) ----
//  역할 · 담당 서브시스템 · 부서는 프로젝트마다 (ProjectManager.userAssignment) — 이름 · 언어는 멤버 자체
Object.assign(MemberList, {
  PROJECT_FIELDS: ["role", "subsystem", "dept"],
  getCell(u, k) { return this.PROJECT_FIELDS.includes(k) ? (ProjectManager.userAssignment(u) || {})[k] || "" : u[k]; },
  // 칸 값 (화면 · 붙여넣기). 읽을 수 없는 값은 지금 값을 두고 까닭을 모아 붙여넣기 끝에 한 번 알림
  _notes: [],
  setCell(u, k, v) {
    if (k === "empNo" || (k === "name" && !String(v || "").trim())) return;   // ID 는 setProjectUserEmpNo 만, 이름은 비우지 않음
    if (k === "role") {
      const role = AuthManager.parseRole(v);
      if (!role) { if (v) this._notes.push(I18N.tf("모르는 권한 [{v}]", { v })); return; }
      v = role;
    }
    if (k === "subsystem") {
      const bad = SubsysList.parse(v).filter(x => x !== "ALL" && !(subsystemsMeta || []).some(m => m.name === x));
      if (bad.length) { this._notes.push(I18N.tf("없는 서브시스템 [{v}]", { v: bad.join(", ") })); return; }
      if (!String(v || "").trim()) return;
      v = SubsysList.join(SubsysList.parse(v));
    }
    if (!this.PROJECT_FIELDS.includes(k)) { u[k] = v; return; }
    const why = ProjectManager.assign(u, k, v);
    if (why) this._notes.push(why.replace(/^⚠️ /, ""));
  },
  takeNotes() { const n = [...new Set(this._notes)]; this._notes = []; return n; },
  set(u, k, v) {
    if (k === "empNo") return setProjectUserEmpNo(projectUsers.indexOf(u), v);
    if (k === "name") return this.rename(u, v);
    this.setCell(u, k, v);
    const notes = this.takeNotes();
    if (notes.length) showToast("⚠️ " + notes.join(" · "), "warning");
    if (this.PROJECT_FIELDS.includes(k)) this.render();
    persistChanges();
  },
  // 이름: 자료에는 멤버 ID 가 저장되므로 이름만 바꾸면 모든 화면 · 보고서에 바로 (같은 이름이 둘이면 「이름(ID)」로 보임)
  rename(u, v) {
    const b = String(v || "").trim();
    if (!b || String(u.name || "").trim() === b) return this.render();
    u.name = b;
    Who.reset();
    persistChanges();
    rebuildAll();
  },
  // 새 멤버의 처음 담당 = 첫 서브시스템 (전체를 보는 ALL 은 사람이 골라서 줌)
  firstSystem() { return subsystemsMeta[0] ? subsystemsMeta[0].name : "ALL"; },
  // 새 멤버 한 줄 — [+ 멤버 추가] · 맨 아래 새 줄 · 붙여넣기 공통 (초기 암호 1234, 저장하기 전까지 ID 를 바꿀 수 있음)
  newRow(o) {
    const a = { role: "MEMBER", subsystem: this.firstSystem(), dept: "" }, empNo = String(o.empNo || "").trim();
    return Object.assign({ name: o.name || empNo, lang: "ko", pwdHash: "", _new: true }, a, { empNo, projectRoles: { [ProjectContext.current]: a } });
  },
  // 새 멤버 ID 로 쓸 수 없는 까닭 (쓸 수 있으면 "") — u: 지금 그 ID 를 바꾸는 행
  idError(v, u) {
    if (!/^[A-Za-z0-9_.-]{2,30}$/.test(v)) return I18N.tf("⚠️ 멤버 ID 는 영문 · 숫자 · _ . - 로 2~30자여야 합니다: {v}", { v: v || "-" });
    const same = x => x !== u && String(x.empNo || "").toLowerCase() === v.toLowerCase(), any = ProjectContext.findAny(v);
    if (projectUsers.some(same)) return I18N.tf("⚠️ 이미 이 프로젝트에 있는 멤버 ID 입니다: {v}", { v });
    if (!any || any === u) return "";
    return I18N.tf(ProjectManager.isAdmin() ? "⚠️ 다른 프로젝트에 있는 멤버 ID 입니다: {v} — [📥 다른 프로젝트에서 복사]를 쓰세요." : "⚠️ 다른 프로젝트에 있는 멤버 ID 입니다: {v} — 시스템 관리자에게 이 프로젝트로 복사해 달라고 하세요.", { v });
  },
  _admin(u) { return (u.empNo || "").toLowerCase() === "admin"; },
  cellEmpNo(u, idx) {
    return `<input class="u-bold mem-in-id" type="text" value="${escapeHtml(u.empNo)}" ${u._new ? "" : "readonly title='저장된 멤버 ID는 바꿀 수 없습니다.'"} ${ListKit._change("member", u, { k: "empNo" })}>`;
  },
  cellRole(u, idx) {
    const asg = ProjectManager.userAssignment(u), sysAdm = ProjectManager.isSysAdmin();
    const roles = AuthManager.ROLES.filter(r => r !== "SYS_ADMIN" || sysAdm || asg.admin);   // 시스템 관리자 역할은 시스템 관리자만 줌
    const dis = this._admin(u) || (asg.admin && !sysAdm) || !Permission.isManager() ? " disabled" : "";
    return `<select class="u-bold mem-in-role"${dis} ${ListKit._change("member", u, { k: "role" })}>${roles.map(r => `<option value="${r}" ${asg.role === r ? "selected" : ""}>${AuthManager.ROLE_DESCS[r]}</option>`).join("")}</select>`
      + (asg.admin ? `<div class="pm-role-tag own">모든 프로젝트 공통</div>` : "");
  },
  cellSubsystem(u, idx) {
    const asg = ProjectManager.userAssignment(u);
    return SubsysPicker.buttonHtml(asg.subsystem, `data-click="pickProjectUserSubsystems" data-click-args="${UiEvents.args(idx)}" ${asg.admin ? "disabled" : ""}`);
  },
  cellLang(u) {
    return `<select class="mem-in-lang" ${ListKit._change("member", u, { k: "lang" })}><option value="ko" ${(u.lang || "ko") === "ko" ? "selected" : ""}>한국어</option><option value="en" ${u.lang === "en" ? "selected" : ""}>English</option></select>`;
  },
  cellPwd(u, idx) {
    return `<div class="u-flex u-gap-4 u-ai-center"><input class="u-fs-xs mem-in-pwd" type="password" id="userNewPwd_${idx}" placeholder="새 암호 입력" autocomplete="off">`
      + `<button class="btn btn-sm" data-btn="save" data-click="updateProjectUserPassword" data-click-args="${UiEvents.args(idx)}">🔑 암호 변경</button>`
      + `<button class="btn btn-sm" data-btn="warn" data-click="resetProjectUserPassword" data-click-args="${UiEvents.args(idx)}" title="암호를 초기값(1234)으로 초기화합니다.">🔄 암호 초기화</button></div>`;
  },
  cellDownload(u, idx) { return DownloadGuard.cell(idx, u); },
  // 가입 대기 멤버의 [가입 승인] (Workgroup app.ini [security] signup_approval=1 일 때 생김) — 관리자 · 멤버 관리 역할(권한 표 write.users)
  approveHtml(u) {
    const btn = this.approveBtn(u);
    return btn ? `<span class="status-tag tag-ready">가입 대기</span> ${btn}` : "";
  },
  // 내 업무 「승인할 건」(Approval.todo)도 이 단추를 씀
  approveBtn(u) {
    if (!u.pending || !Permission.allows("users")) return "";
    return `<button class="btn btn-sm" data-btn="save" data-click="MemberList.approve" data-click-args="${UiEvents.args(u.empNo)}" title="이 멤버가 들어올 수 있게 합니다. 반려는 멤버 빼기 · 계정 삭제">✅ 가입 승인</button> `;
  },
  async approve(empNo) {
    const res = await SyncManager.backend().approveSignup(empNo);
    if (!res.ok) return showToast("⚠️ " + (res.error || "승인하지 못했습니다."), "error");
    await SyncManager.refresh(["projectUsers"], { silent: true, skipConfirm: true });
    if (AdminMemberList.allowed()) await AdminMemberList.load();
    MemberList.render();
    MyWork.render();
    MenuBadges.refresh();
    showToast(I18N.tf("✅ [{n}] 가입을 승인했습니다.", { n: empNo }));
  },
  cellActions(u, idx) {
    const asg = ProjectManager.userAssignment(u);
    const off = this._admin(u) || (asg.admin && !ProjectManager.isAdmin());
    return this.approveHtml(u) + ButtonStandard.del("deleteProjectUser", UiEvents.args(idx), { off, title: off ? "기본 관리자(admin)와 관리자 계정은 관리자만 삭제할 수 있습니다." : "이 프로젝트에서 빼기 (다른 프로젝트 참여는 유지)" });
  }
});

// 담당 서브시스템 고르기 (여러 개 — "A,B")
function pickProjectUserSubsystems(idx) {
  const u = projectUsers[idx];
  if (!u) return;
  SubsysPicker.open(ProjectManager.userAssignment(u).subsystem, v => ProjectManager.setUserAssignment(idx, "subsystem", v));
}

// 새로 추가한 행의 멤버 ID 변경 (다른 프로젝트·이 프로젝트에 이미 있는 멤버 ID는 불가)
function setProjectUserEmpNo(idx, value) {
  const u = projectUsers[idx];
  if (!u || !u._new) return;
  const v = String(value || "").trim(), was = u.empNo, bad = v === was ? "" : MemberList.idError(v, u);
  if (bad) showToast(bad, "warning");
  if (bad || v === was) return MemberList.render();
  u.empNo = v;
  MemberData.rename(was, v);   // 저장하기 전에 담당자로 골라 둔 Task · 회의도 새 ID 로
  MemberList.render();
  rebuildAll();
  persistChanges();
}

// 언어 일괄 설정 (전체 멤버)
function applyBulkUserLanguage() {
  const sel = document.getElementById("bulkUserLangSelect");
  const lang = sel && sel.value === "en" ? "en" : "ko";
  openConfirmDialog(`모든 멤버(${projectUsers.length}명)의 언어를 [${lang === "en" ? "English" : "한국어"}]로 설정하시겠습니까? (다음 멤버 선택부터 적용)`, () => {
    projectUsers.forEach(u => { u.lang = lang; });
    MemberList.render();
    persistChanges();
    showToast(`🌐 전체 멤버 언어가 [${lang === "en" ? "English" : "한국어"}]로 설정되었습니다. 저장 후 다음 멤버 선택부터 적용됩니다.`);
  }, { ok: "적용" });
}

// 서브탭 공통 관리자 (기준정보 / 시스템 설정)
var SubTabs = {
  KEY: "AX_PMYS_SUBTAB_",
  show(group, name) {
    // 문서양식(구 보고서 설정)은 프로젝트 설정 > 문서양식(doc-format) 탭으로 통합. 산출물(deliv) 탭은 Workgroup 에만 있음 — 기억한 탭이 이 판에 없으면 첫 탭
    if (group === "master" && name === "deliv" && !document.getElementById("masterSub-deliv")) name = "basic";
    if (group === "master" && (name === "ui-report" || name === "report")) name = "doc-format";
    if (group === "config" && name === "report") {
      GShell.go("tab-master");
      return this.show("master", "doc-format");
    }
    if (group === "config" && ["screen", "channel"].indexOf(name) !== -1) name = "project";
    SharedPanes.place(group, name);  // 프로젝트별 설정 화면 (시스템 설정 ↔ 기준정보)
    document.querySelectorAll(`.master-subtab-bar[data-group="${group}"] .master-subtab-btn`).forEach(b => b.classList.toggle("active", b.dataset.subtab === name));
    document.querySelectorAll(`.master-subpane[data-group="${group}"]`).forEach(p => p.classList.toggle("active", p.dataset.subpane === name));
    try { sessionStorage.setItem(this.KEY + group, name); } catch (e) {}
    if (group === "master") {
      if (name === "holiday") { ProgressBasisManager.render(); WeightConfigManager.render(); JudgeRules.render(); WeekFmt.renderSettings(); }
      if (name === "deliv") DelivBulkDate.render();
      if (name === "phase") { renderDomainChips(); renderSubsystemsMetaTable(); }
      if (name === "users") MemberList.render();
      if (name === "basic") { MilestoneManager.render(); ProjectManager.renderPanels(); }
    }
    if (group === "config" && name === "db") DbConnector.renderConfigForm();
    if (group === "master" && name === "audit" && typeof AuditLogPane !== "undefined") AuditLogPane.load();
    if (group === "merge" && name === "backup") BackupPane.render();
    if (group === "merge" && name === "points") { BackupPane.renderPoints(); DataAdmin.render(); }
    if (group === "merge" && name === "locks" && typeof CheckoutLock === "object") { CheckoutLock.renderBoard(); CheckoutLock.refresh(true); }
    if (group === "config" && name === "users") AdminMemberList.load();
    if (group === "config" && name === "process") ProcessLib.renderAdmin();
    if (group === "config" && name === "db" && typeof SystemBackup !== "undefined") SystemBackup.renderAdminPane();   // [Workgroup] 서버 자동 백업 · 첨부 휴지통
    if (group === "master" && name === "phase") {
      document.querySelectorAll('#masterSub-phase [data-admin-only]').forEach(b => { b.style.display = ProcessLib.isAdmin() ? "" : "none"; });
      renderCustomSdlcCards();
      ReqPhaseManager.renderTable();
    }
  },
  restore(group, def) {
    let name = def;
    try { name = sessionStorage.getItem(this.KEY + group) || def; } catch (e) {}
    // 없어졌거나 숨겨진 서브 탭이면 기본 탭으로
    const btn = document.querySelector(`.master-subtab-bar[data-group="${group}"] .master-subtab-btn[data-subtab="${name}"]`);
    if (!btn || btn.style.display === "none") name = def;
    this.show(group, name);
  }
};

// 기준정보 서브탭 (프로젝트 기본정보 / 공정단계정보 / 휴일정보 / 멤버 정보)
var MasterSubTabs = {
  show(name) { SubTabs.show("master", name); SecFold.refreshMasterBriefs(); },
  restore() { SubTabs.restore("master", "basic"); SecFold.refreshMasterBriefs(); }
};

// 주요 마일스톤 (종합 / 서브시스템별) — projectConfig.milestones
var MilestoneManager = {
  list() {
    if (!Array.isArray(projectConfig.milestones)) projectConfig.milestones = [];
    return projectConfig.milestones;
  },
  render() {
    const body = document.getElementById("milestoneTableBody");
    if (!body) return;
    const list = this.list();
    const rep = projectConfig.reportDate || "";
    if (!list.length) {
      body.innerHTML = `<tr><td class="u-tc u-p-14 u-c-muted" colspan="6">등록된 마일스톤이 없습니다. [➕ 마일스톤 추가]로 등록하세요.</td></tr>`;
      return;
    }
    const subs = getAllSubsystemNames();
    // 행 그리기는 공통 목록 엔진(VList)
    const items = list.map((m, idx) => ({ m, idx })).sort((a, b) => String(a.m.date).localeCompare(String(b.m.date)));
    VList.render(body, items, { key: x => x.m.id || x.idx, rowOf: x => x.m, row: ({ m, idx }) => {
        const opts = [`<option value="ALL" ${!m.scope || m.scope === "ALL" ? "selected" : ""}>🏁 종합 (프로젝트 전체)</option>`]
          .concat(subs.map(s => `<option value="${escapeHtml(s)}" ${m.scope === s ? "selected" : ""} data-i18n-skip>🔧 ${escapeHtml(s)}</option>`)).join("");
        const passed = m.date && m.date <= rep;
        return `<tr data-rec-idx="${idx}">
          <td><select class="lw-150" data-change="MilestoneManager.update" data-change-args="${UiEvents.args(idx, "scope", "$value")}">${opts}</select></td>
          <td><input class="u-w100 u-bold" type="text" value="${escapeHtml(m.name || "")}" data-change="MilestoneManager.update" data-change-args="${UiEvents.args(idx, "name", "$value")}"></td>
          <td><input type="date" value="${escapeHtml(m.date || "")}" data-change="MilestoneManager.update" data-change-args="${UiEvents.args(idx, "date", "$value")}"></td>
          <td><input class="u-w100" type="text" value="${escapeHtml(m.desc || "")}" data-change="MilestoneManager.update" data-change-args="${UiEvents.args(idx, "desc", "$value")}"></td>
          <td class="u-tc">${passed ? '<span class="status-tag tag-completed">경과</span>' : '<span class="status-tag tag-ready">예정</span>'}</td>
          <td class="u-tc">${ButtonStandard.del("MilestoneManager.remove", UiEvents.args(idx))}</td>
        </tr>`;
      }, after: () => { GridPaste.appendNewRow("milestoneTable", 6, "name", "+ 새 마일스톤명 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)"); } });
  },
  add(kind) {
    const subs = getAllSubsystemNames();
    const own = Permission.firstOwnSubsystem();
    const scope = kind === "ALL" ? "ALL" : (subs.includes(own) ? own : (subs[0] || "ALL"));
    this.list().push({ id: `MS-${Date.now().toString(36)}`, scope, name: kind === "ALL" ? "신규 종합 마일스톤" : "신규 서브시스템 마일스톤", date: projectConfig.reportDate || projectConfig.projectStartDate, desc: "" });
    this.changed();
  },
  update(idx, field, value) {
    const m = this.list()[idx];
    if (!m) return;
    m[field] = String(value || "").trim();
    this.changed();
  },
  remove(idx) {
    const m = this.list()[idx];
    if (!m) return;
    openConfirmDialog(`[${m.name}] 마일스톤을 삭제하시겠습니까?`, () => {
      this.list().splice(idx, 1);
      this.changed();
    }, { ok: "삭제", kind: "danger" });
  },
  changed() {
    this.render();
    renderGantt();
    persistChanges();
  }
};

// 판정 기준: 달성률(정상 · 주의) · 지연 판정 차이(%p) · 확인할 일 마감 임박 일수 — [적용] 시 전체 다시 계산
var JudgeRules = {
  render() {
    const g = document.getElementById("cfgDelayGap"), d = document.getElementById("cfgDueDays");
    if (g) g.value = WBSEngine.delayGap();
    if (d) d.value = WBSEngine.dueDays();
    const r = Metrics.rateRule(projectConfig);
    document.getElementById("cfgRateOk").value = r.ok;
    document.getElementById("cfgRateWarn").value = r.warn;
    DepRules.render();
    AccessRules.render();
  },
  apply() {
    const g = parseFloat((document.getElementById("cfgDelayGap") || {}).value);
    const d = parseInt((document.getElementById("cfgDueDays") || {}).value, 10);
    if (isNaN(g) || g < 0 || g > 100) return showToast("⚠️ 지연 판정 차이는 0 ~ 100 사이 숫자로 입력하세요.");
    if (isNaN(d) || d < 1 || d > 90) return showToast("⚠️ 마감 임박 일수는 1 ~ 90 사이로 입력하세요.");
    const ok = parseFloat(document.getElementById("cfgRateOk").value), warn = parseFloat(document.getElementById("cfgRateWarn").value);
    if (!Metrics.rateRuleOk(ok, warn)) return showToast(I18N.t("⚠️ 달성률 기준은 1 ~ 100 사이로, 정상 기준을 주의 기준보다 크게 입력하세요."), "warning");
    projectConfig.delayGap = Math.round(g * 10) / 10;
    projectConfig.dueDays = d;
    projectConfig.rateRule = { ok, warn };
    rebuildAll();
    this.render();
    showToast(I18N.tf("🚦 판정 기준을 적용했습니다: 달성률 {o}% 이상 정상 · {w}% 이상 주의 · Task 지연 {g}%p · 마감 임박 {d}일", { o: ok, w: warn, g: projectConfig.delayGap, d }));
  }
};

// 계획 진척률 산정 기준 (달력 일수 / 영업일) — 선택 후 [적용] 시 전체 재계산
var ProgressBasisManager = {
  LABELS: { CALENDAR: "달력 일수 기준 (주말·공휴일 포함)", BUSINESS: "영업일 기준 (주말·공휴일 제외)" },
  current() { return projectConfig.progressBasis === "BUSINESS" ? "BUSINESS" : "CALENDAR"; },
  render() {
    const sel = document.getElementById("cfgProgressBasisSelect");
    if (sel) sel.value = this.current();
    document.getElementById("cfgProgressMgmt").value = projectConfig.progressMgmt ? "IN" : "OUT";
    this.onSelectChanged();
  },
  onSelectChanged() {
    const sel = document.getElementById("cfgProgressBasisSelect");
    const st = document.getElementById("progressBasisStatus");
    if (!sel || !st) return;
    const pending = sel.value !== this.current() || (document.getElementById("cfgProgressMgmt").value === "IN") !== !!projectConfig.progressMgmt;
    st.innerHTML = pending
      ? `<span class="u-bold u-c-chart-warn">⚠️ 변경 대기: [적용]을 눌러야 진척률이 다시 계산됩니다.</span>`
      : `현재 적용: <b>${this.LABELS[this.current()]}</b>`;
  },
  apply() {
    const sel = document.getElementById("cfgProgressBasisSelect");
    if (!sel) return;
    projectConfig.progressBasis = sel.value === "BUSINESS" ? "BUSINESS" : "CALENDAR";
    projectConfig.progressMgmt = document.getElementById("cfgProgressMgmt").value === "IN";
    rebuildAll();
    this.onSelectChanged();
    WeightConfigManager.render();
    showToast(`📐 계획 진척률 산정 기준이 [${this.LABELS[projectConfig.progressBasis]}]으로 적용되어 전체 진척률을 다시 계산했습니다.`);
  }
};


// WBS 가중치 산정 방식 설정 (소요일수 × 가중치 점수 자동 보정 / 수동)
var WeightConfigManager = {
  render() {
    const sel = document.getElementById("cfgWbsWeightMode");
    const note = document.getElementById("wbsWeightBasisNote");
    if (!sel) return;
    sel.value = WBSEngine.weightMode();
    if (note) {
      const bLbl = ProgressBasisManager.LABELS[ProgressBasisManager.current()];
      note.innerHTML = `* 최하위 Task의 <b>가중치 점수</b>와 현재 설정된 <b>[${escapeHtml(bLbl)}]</b>의 <b>소요일수</b>, 그리고 서브시스템·단계(L2) 비중을 통합해 <b>보정가중치(%)</b>(소수점 2자리)를 자동 산출합니다.`;
    }
  },
  onModeChange() {},
  apply() {
    const sel = document.getElementById("cfgWbsWeightMode");
    if (!sel) return;
    projectConfig.wbsWeightMode = sel.value === "MANUAL" ? "MANUAL" : "AUTO_SCORE";
    WbsWeight.migrateIfNeeded();   // 수동으로 처음 바꾸면 지금 비율 그대로 합 100 기준으로
    rebuildAll();
    this.render();
    showToast(`⚖️ WBS 가중치 방식이 [${projectConfig.wbsWeightMode === "MANUAL" ? "기존 수동 가중치" : "소요일수 × 가중치 점수 자동 보정"}]으로 적용되어 진척률·S-커브를 재계산했습니다.`);
  }
};
window.WeightConfigManager = WeightConfigManager;

function addNewProjectUser() {
  let seq = projectUsers.length;
  while (MemberList.idError(`emp0${seq}`)) seq++;
  const newEmpNo = `emp0${seq}`;
  projectUsers.push(MemberList.newRow({ empNo: newEmpNo, name: `신규담당자${seq}` }));
  MemberList.render();
  persistChanges();
  showToast(`신규 멤버 [${newEmpNo}] 을(를) 이 프로젝트에 추가했습니다. 멤버 ID를 바꿀 수 있습니다. (초기 암호: 1234)`);
}

// 그 멤버가 함께 참여하는 다른 프로젝트들
function otherProjectsOf(u) {
  const known = Object.keys((ProjectContext.findAny(u.empNo) || u).projectRoles || {}).filter(p => p !== ProjectContext.current);
  return known.length ? known : Array.from({ length: Number(u.otherProjects) || 0 }, (_, i) => "#" + (i + 1));   // Workgroup: 서버가 건수만 보냄
}
// 암호는 계정 하나에 하나 — 관리자 계정과 다른 프로젝트에도 참여하는 멤버의 암호는 관리자만 바꿈 (서버 UserStore.sanitize_user_row 와 같은 규칙)
function mayResetPassword(u) {
  if (ProjectManager.isAdmin()) return true;
  if (!ProjectContext.isAdminUser(u) && !otherProjectsOf(u).length) return true;
  showToast(I18N.tf("⚠️ [{n}] 은 관리자이거나 다른 프로젝트에도 참여하는 멤버라 암호를 바꿀 수 없습니다. 관리자에게 요청하세요.", { n: u.name || u.empNo }), "warning");
  return false;
}

async function updateProjectUserPassword(idx) {
  const input = document.getElementById(`userNewPwd_${idx}`);
  if (!input || !input.value) {
    showToast("변경할 새 암호를 입력해주세요.");
    return;
  }
  const u = projectUsers[idx];
  if (!u || !mayResetPassword(u)) return;
  const rule = AuthManager.validateNewPassword(input.value, u.empNo);
  if (rule) {
    showToast(rule);
    return;
  }
  u.pwdHash = await AuthManager.storedHash(await AuthManager.hashPassword(input.value));
  u.pwdTemp = !ProjectManager.isMe(u); // 관리자가 지정한 임시 암호 → 멤버가 첫 멤버 선택 때 변경 (본인 암호는 임시가 아님)
  delete u.pwdReset;   // 앞서 누른 초기화 표시가 남으면 새 암호 대신 1234 가 됨
  u.pwdAt = AuthManager.pwdStamp();
  input.value = "";
  persistChanges();
  const n = `${u.name}(${u.empNo})`;
  if (await savePasswordNow(u)) showToast(u.pwdTemp ? I18N.tf("🔑 [{n}] 의 임시 암호를 저장했습니다. 그 멤버는 다음에 들어올 때 자기 암호로 바꾸게 됩니다.", { n })
    : I18N.tf("🔑 [{n}] 의 암호를 바꾸고 저장했습니다.", { n }));
}

// 암호 변경 · 초기화는 누르면 바로 저장 — 그 사람 한 줄만 (다른 미저장 변경은 그대로 둠)
async function savePasswordNow(u) {
  const r = await SyncManager.save(["projectUsers"], { notify: false, onlyParts: { projectUsers: new Set([u.empNo]) } });
  if (r && (r.ok || r.nothing) && !(r.blocked > 0)) return true;
  showToast(I18N.t("⚠️ 암호를 저장하지 못했습니다. 저장 상태를 확인한 뒤 다시 하세요."), "warning");
  return false;
}

// 멤버별 암호 초기화 (초기 암호: 1234)
function resetProjectUserPassword(idx) {
  const u = projectUsers[idx];
  if (!u || !mayResetPassword(u)) return;
  openConfirmDialog(`[${u.name}(${u.empNo})] 멤버의 암호를 초기값(1234)으로 초기화하시겠습니까?`, async () => {
    u.pwdHash = "";
    u.pwdTemp = false;
    u.pwdReset = true;
    u.pwdAt = AuthManager.pwdStamp();
    persistChanges();
    if (await savePasswordNow(u)) showToast(I18N.tf("🔄 [{n}] 의 암호를 1234 로 초기화하고 저장했습니다.", { n: `${u.name}(${u.empNo})` }));
  }, { ok: "암호 초기화", kind: "warn" });
}

// 멤버를 지금 프로젝트에서 뺌 — 다른 프로젝트에도 참여하면 계정은 남김
function dropProjectMember(u) {
  const pid = ProjectContext.current;
  Who.left(u);   // 그 사람이 한 일의 담당자가 이름으로 남게
  if (!ProjectContext.isAdminUser(u) && otherProjectsOf(u).length) {
    u.projectRoles = Object.assign({}, u.projectRoles);
    delete u.projectRoles[pid];
  } else projectUsers = projectUsers.filter(x => x !== u);
}

// 멤버 삭제 = 이 프로젝트에서 빼기 (다른 프로젝트 참여가 없으면 계정도 삭제)
function deleteProjectUser(idx) {
  const u = projectUsers[idx];
  if (!u || (u.empNo || "").toLowerCase() === "admin") {
    showToast("기본 관리자(admin) 계정은 삭제할 수 없습니다.");
    return;
  }
  if (ProjectManager.isMe(u)) return showToast(I18N.t("⚠️ 자기 자신은 뺄 수 없습니다 — 다른 PM 이나 관리자에게 요청하세요."), "warning");
  const adminRow = ProjectContext.isAdminUser(u);
  if (adminRow && !ProjectManager.isAdmin()) return showToast("관리자 계정은 관리자만 삭제할 수 있습니다.");
  const others = otherProjectsOf(u);
  const msg = adminRow ? `[${u.name}(${u.empNo})] 관리자 계정을 삭제하시겠습니까?`
    : others.length ? `[${u.name}(${u.empNo})] 멤버를 이 프로젝트에서 뺄까요? (다른 프로젝트 ${others.length}곳의 참여는 유지됩니다)`
    : `[${u.name}(${u.empNo})] 멤버를 이 프로젝트에서 뺄까요? 다른 프로젝트 참여가 없어 계정도 삭제됩니다.`;
  // 이 사람이 담당자 · 요청자인 자료는 남음 — 담당 Task 를 다른 사람에게 넘기도록 건수를 알림
  const use = Object.assign({}, u.name ? MemberData.usage(u.name) : {}), byId = MemberData.usage(u.empNo);
  Object.keys(byId).forEach(k => { use[k] = (use[k] || 0) + byId[k]; });
  const uses = Object.keys(use).map(k => `${I18N.t(DATASETS[k].label)} ${use[k]}`).join(" · ");
  openConfirmDialog(uses ? msg + "\n" + I18N.tf("이 멤버가 담당자 · 요청자인 자료가 남습니다 ({list}) — 담당자를 다른 사람으로 바꾸세요.", { list: uses }) : msg, () => {
    dropProjectMember(u);
    MemberList.render();
    persistChanges();
  }, adminRow ? { ok: "삭제", kind: "danger" } : others.length ? { ok: "프로젝트에서 빼기", kind: "warn" } : { ok: "빼고 계정 삭제", kind: "danger" });
}

// 멤버 정보(memberTable) & 주요 마일스톤(milestoneTable) 엑셀 복붙 연동
// 붙여넣기 엔진(grid-paste.js)이 이 파일보다 뒤에 읽히므로 화면을 다 읽은 뒤 등록
document.addEventListener("DOMContentLoaded", function registerUsersAndMilestonesPaste() {
  // 열은 목록 정의 표(LISTS.member.cols). 되돌리기는 이 프로젝트의 목록만 (다른 프로젝트 멤버까지 든 전체 목록은 그대로)
  ListKit.registerPaste("member", { restoreList: snap => { projectUsers = snap; }, newKeyError: v => MemberList.idError(v), notes: () => MemberList.takeNotes() });

  GridPaste.register("milestoneTable", {
    cols: [
      { key: "scope", label: "구분", aliases: ["범위", "서브시스템"] },
      { key: "name", label: "마일스톤명", aliases: ["명칭", "제목"] },
      { key: "date", label: "일자", aliases: ["날짜", "목표일"], type: "date" },
      { key: "desc", label: "설명", aliases: ["비고", "내용"] }
    ],
    getList: () => MilestoneManager.list(),
    restoreList: snap => { projectConfig.milestones = snap; },
    newRow: () => {
      const r = { id: `MS-${GridPaste.makeUid()}`, scope: "ALL", name: "", date: projectConfig.reportDate || "", desc: "" };
      MilestoneManager.list().push(r);
      return r;
    },
    onDone: () => { MilestoneManager.changed(); }
  });
});

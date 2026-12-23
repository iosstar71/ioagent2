// [Project Mgmt] 기준정보: 멤버 · 하위 탭 · 마일스톤 · 진척 기준
// =============================================================================
// [기준정보 > 멤버 정보] 투입인력 계정 · 권한(4단계) · 담당 서브시스템 · 언어
// =============================================================================
// 멤버 정보는 프로젝트별 — 이 프로젝트의 멤버(관리자 + 참여자)만 표시
//  역할·담당 서브시스템·부서는 이 프로젝트에만 적용, 멤버 ID·이름·암호는 계정 공통
var MemberList = {};
window.MemberList = MemberList;
MemberList.render = function () {
  const tbody = document.getElementById("memberTableBody");
  const pid = ProjectContext.current;
  const rows = projectUsers.map((u, idx) => ({ u, idx })).filter(x => ProjectContext.isAdminUser(x.u) || ProjectContext.member(x.u, pid));
  const amAdmin = ProjectManager.isAdmin();
  if (tbody) {
    const info = document.getElementById("projectUsersScopeInfo");
    if (info) {
      const p = ProjectContext.info();
      info.style.display = "block";
      info.innerHTML = `🗂️ <b>${escapeHtml(p ? p.name : (projectConfig.projectName || pid))}</b> 프로젝트의 멤버입니다. 역할·담당 서브시스템·부서는 이 프로젝트에만 적용되고, 멤버 ID·이름·암호는 계정 공통입니다. 다른 프로젝트의 멤버는 ${amAdmin ? "[📥 다른 프로젝트에서 복사]로" : "관리자에게 요청하여"} 가져옵니다.`;
    }
    const copyBtn = document.getElementById("btnCopyUsers");
    if (copyBtn) copyBtn.style.display = amAdmin ? "" : "none";
    // 행 그리기는 공통 목록 엔진(VList) — 멤버가 많으면 보이는 부분만
    const rowHtml = ({ u, idx }) => {
      const isAdminAccount = (u.empNo || "").toLowerCase() === "admin";
      const asg = ProjectManager.userAssignment(u);
      const role = asg.role;
      const sysAdm = ProjectManager.isSysAdmin();
      const roles = AuthManager.ROLES.filter(r => r !== "SYS_ADMIN" || sysAdm || asg.admin);   // 시스템 관리자 역할은 시스템 관리자만 줌
      const roleOpts = roles.map(r => `<option value="${r}" ${role === r ? "selected" : ""}>${AuthManager.ROLE_DESCS[r]}</option>`).join("");
      return `<tr data-rec-idx="${idx}">
        <td><input class="u-bold" type="text" value="${escapeHtml(u.empNo)}" style="width:105px;" ${u._new ? "" : "readonly title='저장된 멤버 ID은 바꿀 수 없습니다.'"} data-change="setProjectUserEmpNo" data-change-args="${UiEvents.args(idx, "$trim")}"></td>
        <td><input type="text" value="${escapeHtml(u.name || "")}" style="width:100px;" data-change="UiH.set" data-change-args="${UiEvents.args("projectUsers", idx, "name", "$trim", "persistChanges")}"></td>
        <td>
          <select class="u-bold" style="width:250px;" data-change="ProjectManager.setUserAssignment" data-change-args="${UiEvents.args(idx, "role", "$value")}" ${isAdminAccount || (asg.admin && !sysAdm) || !Permission.isManager() ? "disabled title='시스템 관리자 권한은 시스템 관리자만 바꿀 수 있습니다 (admin 계정은 늘 시스템 관리자)'" : ""}>${roleOpts}</select>
          ${asg.admin ? `<div class="pm-role-tag own">모든 프로젝트 공통</div>` : ""}
        </td>
        <td>
          ${SubsysPicker.buttonHtml(asg.subsystem, `data-click="pickProjectUserSubsystems" data-click-args="${UiEvents.args(idx)}" ${asg.admin ? "disabled" : ""}`)}
        </td>
        <td><input class="u-w100" type="text" value="${escapeHtml(asg.dept || "")}" data-change="ProjectManager.setUserAssignment" data-change-args="${UiEvents.args(idx, "dept", "$value")}"></td>
        <td>
          <select style="width:90px;" data-change="UiH.set" data-change-args="${UiEvents.args("projectUsers", idx, "lang", "$value", "persistChanges")}">
            <option value="ko" ${(u.lang || "ko") === "ko" ? "selected" : ""}>한국어</option>
            <option value="en" ${u.lang === "en" ? "selected" : ""}>English</option>
          </select>
        </td>
        <td>
          <div class="u-flex u-gap-4 u-ai-center">
            <input class="u-fs-xs" type="password" id="userNewPwd_${idx}" placeholder="새 암호 입력" autocomplete="off" style="width:105px;">
            <button class="btn btn-sm" data-btn="save" data-click="updateProjectUserPassword" data-click-args="${UiEvents.args(idx)}">변경</button>
            <button class="btn btn-sm" data-btn="warn" data-click="resetProjectUserPassword" data-click-args="${UiEvents.args(idx)}" title="암호를 초기값(1234)으로 초기화합니다.">🔄 초기화</button>
          </div>
        </td>
        ${typeof DownloadGuard !== "undefined" ? DownloadGuard.cellHtml(idx, u) : ""}
        <td><button class="btn btn-danger btn-sm" data-click="deleteProjectUser" data-click-args="${UiEvents.args(idx)}" ${isAdminAccount || (asg.admin && !amAdmin) ? "disabled title='기본 관리자(admin)와 관리자 계정은 관리자만 삭제할 수 있습니다.'" : "title='이 프로젝트에서 빼기 (다른 프로젝트 참여는 유지)'"}>×</button></td>
      </tr>`;
    };
    VList.render(tbody, rows, {
      key: x => x.u.empNo, row: rowHtml, text: x => `${x.u.empNo} ${x.u.name || ""} ${ProjectManager.userAssignment(x.u).dept || ""} ${ProjectManager.userAssignment(x.u).subsystem || ""}`,
      after: () => { if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("memberTable", 9, "empNo", "+ 새 멤버 ID 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)"); }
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

// 담당 서브시스템 고르기 (여러 개 — "A,B")
function pickProjectUserSubsystems(idx) {
  const u = projectUsers[idx];
  if (!u) return;
  SubsysPicker.open(ProjectManager.userAssignment(u).subsystem, v => ProjectManager.setUserAssignment(idx, "subsystem", v));
}

// 새로 추가한 행의 멤버 ID 변경 (다른 프로젝트·이 프로젝트에 이미 있는 멤버 ID은 불가)
function setProjectUserEmpNo(idx, value) {
  const u = projectUsers[idx];
  if (!u || !u._new) return;
  const v = String(value || "").trim();
  if (!/^[A-Za-z0-9_.-]{2,30}$/.test(v)) { showToast("⚠️ 멤버 ID은 영문/숫자/_.- 2~30자로 입력하세요."); return MemberList.render(); }
  const other = ProjectContext.findAny(v) || projectUsers.find((x, i) => i !== idx && String(x.empNo || "").toLowerCase() === v.toLowerCase());
  if (other && other !== u) {
    showToast(ProjectManager.isAdmin() ? `⚠️ 이미 있는 멤버 ID(${v})입니다. 다른 프로젝트 멤버라면 [📥 다른 프로젝트에서 복사]를 쓰세요.` : `⚠️ 이미 있는 멤버 ID(${v})입니다. 다른 프로젝트 멤버는 관리자에게 복사를 요청하세요.`);
    return MemberList.render();
  }
  u.empNo = v;
  MemberList.render();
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
  });
}

// 서브탭 공통 관리자 (기준정보 / 시스템 설정)
var SubTabs = {
  KEY: "AX_PMYS_SUBTAB_",
  show(group, name) {
    // 문서양식(구 보고서 설정)은 프로젝트 설정 > 문서양식(doc-format) 탭으로 통합, 산출물(deliv) 탭 제거
    if (group === "master" && name === "deliv") name = "basic";
    if (group === "master" && (name === "ui-report" || name === "report")) name = "doc-format";
    if (group === "config" && name === "report") {
      if (typeof GShell !== "undefined") GShell.go("tab-master"); else if (typeof switchTab === "function") switchTab("tab-master");
      return this.show("master", "doc-format");
    }
    if (group === "config" && ["screen", "channel"].indexOf(name) !== -1) name = "project";
    if (typeof SharedPanes !== "undefined") SharedPanes.place(group, name);  // 프로젝트별 설정 화면 (시스템 설정 ↔ 기준정보)
    document.querySelectorAll(`.master-subtab-bar[data-group="${group}"] .master-subtab-btn`).forEach(b => b.classList.toggle("active", b.dataset.subtab === name));
    document.querySelectorAll(`.master-subpane[data-group="${group}"]`).forEach(p => p.classList.toggle("active", p.dataset.subpane === name));
    try { sessionStorage.setItem(this.KEY + group, name); } catch (e) {}
    if (group === "master") {
      if (name === "holiday") { ProgressBasisManager.render(); if (typeof WeightConfigManager !== "undefined") WeightConfigManager.render(); JudgeRules.render(); if (typeof WeekFmt !== "undefined") WeekFmt.renderSettings(); }
      if (name === "deliv" && typeof DelivBulkDate !== "undefined") DelivBulkDate.render();
      if (name === "phase") { renderDomainChips(); renderSubsystemsMetaTable(); }
      if (name === "users") MemberList.render();
      if (name === "basic") { MilestoneManager.render(); if (typeof ProjectManager !== "undefined") ProjectManager.renderPanels(); }
    }
    if (group === "config" && name === "db") DbConnector.renderConfigForm();
    if (group === "master" && name === "audit" && typeof AuditLogPane !== "undefined") AuditLogPane.load();
    if (group === "merge" && name === "backup" && typeof BackupPane !== "undefined") BackupPane.render();
    if (group === "merge" && name === "points") { BackupPane.renderPoints(); DataAdmin.render(); }
    if (group === "merge" && name === "locks" && typeof LockManager === "object") { LockManager.renderBoard(); LockManager.refresh(true); }
    if (group === "config" && name === "users" && typeof AdminMemberList !== "undefined") AdminMemberList.load();
    if (group === "config" && name === "process" && typeof ProcessLib !== "undefined") ProcessLib.renderAdmin();
    if (group === "config" && name === "db" && typeof SystemBackup !== "undefined") SystemBackup.renderAdminPane();   // [Workgroup] 서버 자동 백업 · 첨부 휴지통
    if (group === "master" && name === "phase") {
      document.querySelectorAll('#masterSub-phase [data-admin-only]').forEach(b => { b.style.display = typeof ProcessLib !== "undefined" && ProcessLib.isAdmin() ? "" : "none"; });
      if (typeof renderCustomSdlcCards === "function") renderCustomSdlcCards();
      if (typeof ReqPhaseManager !== "undefined") ReqPhaseManager.renderTable();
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
  show(name) { SubTabs.show("master", name); if (typeof SecFold !== "undefined") SecFold.refreshMasterBriefs(); },
  restore() { SubTabs.restore("master", "basic"); if (typeof SecFold !== "undefined") SecFold.refreshMasterBriefs(); }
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
    VList.render(body, items, { key: x => x.m.id || x.idx, row: ({ m, idx }) => {
        const opts = [`<option value="ALL" ${!m.scope || m.scope === "ALL" ? "selected" : ""}>🏁 종합 (프로젝트 전체)</option>`]
          .concat(subs.map(s => `<option value="${escapeHtml(s)}" ${m.scope === s ? "selected" : ""}>🔧 ${escapeHtml(s)}</option>`)).join("");
        const passed = m.date && m.date <= rep;
        return `<tr data-rec-idx="${idx}">
          <td><select style="width:150px;" data-change="MilestoneManager.update" data-change-args="${UiEvents.args(idx, "scope", "$value")}">${opts}</select></td>
          <td><input class="u-w100 u-bold" type="text" value="${escapeHtml(m.name || "")}" data-change="MilestoneManager.update" data-change-args="${UiEvents.args(idx, "name", "$value")}"></td>
          <td><input type="date" value="${escapeHtml(m.date || "")}" data-change="MilestoneManager.update" data-change-args="${UiEvents.args(idx, "date", "$value")}"></td>
          <td><input class="u-w100" type="text" value="${escapeHtml(m.desc || "")}" data-change="MilestoneManager.update" data-change-args="${UiEvents.args(idx, "desc", "$value")}"></td>
          <td class="u-tc">${passed ? '<span class="status-tag tag-completed">경과</span>' : '<span class="status-tag tag-ready">예정</span>'}</td>
          <td class="u-tc"><button class="btn btn-sm" data-btn="danger" data-click="MilestoneManager.remove" data-click-args="${UiEvents.args(idx)}">×</button></td>
        </tr>`;
      }, after: () => { if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("milestoneTable", 6, "name", "+ 새 마일스톤명 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)"); } });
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
    });
  },
  changed() {
    this.render();
    renderGantt();
    persistChanges();
  }
};

// 판정 기준: 지연 판정 차이(%p) · 확인할 일 마감 임박 일수 — [적용] 시 전체 다시 계산
var JudgeRules = {
  render() {
    const g = document.getElementById("cfgDelayGap"), d = document.getElementById("cfgDueDays");
    if (g) g.value = WBSEngine.delayGap();
    if (d) d.value = WBSEngine.dueDays();
    const sa = document.getElementById("cfgScopeAlert");
    if (sa) sa.value = Metrics.scopeAlertCount(projectConfig);
    DepRules.render();
    AccessRules.render();
  },
  apply() {
    const g = parseFloat((document.getElementById("cfgDelayGap") || {}).value);
    const d = parseInt((document.getElementById("cfgDueDays") || {}).value, 10);
    if (isNaN(g) || g < 0 || g > 100) return showToast("⚠️ 지연 판정 차이는 0 ~ 100 사이 숫자로 입력하세요.");
    if (isNaN(d) || d < 1 || d > 90) return showToast("⚠️ 마감 임박 일수는 1 ~ 90 사이로 입력하세요.");
    projectConfig.delayGap = Math.round(g * 10) / 10;
    projectConfig.dueDays = d;
    const sa = parseInt((document.getElementById("cfgScopeAlert") || {}).value, 10);
    projectConfig.scopeAlert = isNaN(sa) || sa < 0 ? Metrics.SCOPE_ALERT_DEFAULT : sa;
    rebuildAll();
    this.render();
    showToast(`🚦 판정 기준을 적용했습니다: 지연 = 계획보다 ${projectConfig.delayGap}%p 이상 늦거나 계획종료일 경과 미완료 · 확인 알림 = ${d}일 안 마감`);
  }
};

// 계획 진척률 산정 기준 (달력 일수 / 영업일) — 선택 후 [적용] 시 전체 재계산
var ProgressBasisManager = {
  LABELS: { CALENDAR: "달력 일수 기준 (주말·공휴일 포함)", BUSINESS: "영업일 기준 (주말·공휴일 제외)" },
  current() { return projectConfig.progressBasis === "BUSINESS" ? "BUSINESS" : "CALENDAR"; },
  render() {
    const sel = document.getElementById("cfgProgressBasisSelect");
    if (sel) sel.value = this.current();
    this.onSelectChanged();
  },
  onSelectChanged() {
    const sel = document.getElementById("cfgProgressBasisSelect");
    const st = document.getElementById("progressBasisStatus");
    if (!sel || !st) return;
    const pending = sel.value !== this.current();
    st.innerHTML = pending
      ? `<span class="u-bold" style="color:var(--chart-warn-text);">⚠️ 변경 대기: [적용]을 눌러야 진척률이 다시 계산됩니다.</span>`
      : `현재 적용: <b>${this.LABELS[this.current()]}</b>`;
  },
  apply() {
    const sel = document.getElementById("cfgProgressBasisSelect");
    if (!sel) return;
    projectConfig.progressBasis = sel.value === "BUSINESS" ? "BUSINESS" : "CALENDAR";
    rebuildAll();
    this.onSelectChanged();
    if (typeof WeightConfigManager !== "undefined") WeightConfigManager.render();
    showToast(`📐 계획 진척률 산정 기준이 [${this.LABELS[projectConfig.progressBasis]}]으로 적용되어 전체 진척률을 다시 계산했습니다.`);
  }
};


// WBS 가중치 산정 방식 설정 (소요일수 × 가중치 점수 자동 보정 / 수동)
var WeightConfigManager = {
  render() {
    const sel = document.getElementById("cfgWbsWeightMode");
    const note = document.getElementById("wbsWeightBasisNote");
    if (!sel || typeof WBSEngine === "undefined") return;
    sel.value = WBSEngine.weightMode();
    if (note) {
      const bLbl = (typeof ProgressBasisManager !== "undefined") ? ProgressBasisManager.LABELS[ProgressBasisManager.current()] : "달력 일수 기준";
      note.innerHTML = `* 최하위 Task의 <b>가중치 점수</b>와 현재 설정된 <b>[${escapeHtml(bLbl)}]</b>의 <b>소요일수</b>, 그리고 서브시스템·단계(L2) 비중을 통합해 <b>보정가중치(%)</b>(소수점 2자리)를 자동 산출합니다.`;
    }
  },
  onModeChange() {},
  apply() {
    const sel = document.getElementById("cfgWbsWeightMode");
    if (!sel || typeof WBSEngine === "undefined") return;
    projectConfig.wbsWeightMode = sel.value === "MANUAL" ? "MANUAL" : "AUTO_SCORE";
    rebuildAll();
    this.render();
    showToast(`⚖️ WBS 가중치 방식이 [${projectConfig.wbsWeightMode === "MANUAL" ? "기존 수동 가중치" : "소요일수 × 가중치 점수 자동 보정"}]으로 적용되어 진척률·S-커브를 재계산했습니다.`);
  }
};
window.WeightConfigManager = WeightConfigManager;

function addNewProjectUser() {
  const pid = ProjectContext.current;
  let seq = projectUsers.length;
  const taken = e => !!(ProjectContext.findAny(e) || projectUsers.some(u => String(u.empNo || "").toLowerCase() === e.toLowerCase()));
  while (taken(`emp0${seq}`)) seq++;
  const newEmpNo = `emp0${seq}`;
  const sub = subsystemsMeta[0] ? subsystemsMeta[0].name : "ALL";
  projectUsers.push({
    empNo: newEmpNo, name: `신규담당자${seq}`, role: "MEMBER", subsystem: sub, dept: "", lang: "ko",
    pwdHash: "", // 초기 암호: 1234
    projectRoles: { [pid]: { role: "MEMBER", subsystem: sub, dept: "프로젝트 수행팀" } },
    _new: true
  });
  MemberList.render();
  persistChanges();
  showToast(`신규 멤버 [${newEmpNo}] 을(를) 이 프로젝트에 추가했습니다. 멤버 ID을 바꿀 수 있습니다. (초기 암호: 1234)`);
}

async function updateProjectUserPassword(idx) {
  const input = document.getElementById(`userNewPwd_${idx}`);
  if (!input || !input.value) {
    showToast("변경할 새 암호를 입력해주세요.");
    return;
  }
  const u = projectUsers[idx];
  const rule = AuthManager.validateNewPassword(input.value, u && u.empNo);
  if (rule) {
    showToast(rule);
    return;
  }
  u.pwdHash = await AuthManager.storedHash(await AuthManager.hashPassword(input.value));
  u.pwdTemp = true; // 관리자가 지정한 임시 암호 → 멤버가 첫 멤버 선택 때 변경
  u.pwdAt = AuthManager.pwdStamp();
  input.value = "";
  persistChanges();
  showToast(`[${u.name}(${u.empNo})] 인력의 암호가 변경되었습니다. (저장 버튼을 눌러 반영하세요)`);
}

// 멤버별 암호 초기화 (초기 암호: 1234)
function resetProjectUserPassword(idx) {
  const u = projectUsers[idx];
  if (!u) return;
  openConfirmDialog(`[${u.name}(${u.empNo})] 멤버의 암호를 초기값(1234)으로 초기화하시겠습니까?`, () => {
    u.pwdHash = "";
    u.pwdTemp = false;
    u.pwdReset = true;
    u.pwdAt = AuthManager.pwdStamp();
    if (String(u.empNo).toLowerCase() === "admin") { try { AppStore.removeItem(AuthManager.LEGACY_ADMIN_HASH_KEY); } catch (e) {} }
    persistChanges();
    showToast(`🔄 [${u.name}(${u.empNo})] 암호가 1234 로 초기화되었습니다. (저장 버튼을 눌러 반영하세요)`);
  });
}

// 멤버 삭제 = 이 프로젝트에서 빼기 (다른 프로젝트 참여가 없으면 계정도 삭제)
function deleteProjectUser(idx) {
  const u = projectUsers[idx];
  if (!u || (u.empNo || "").toLowerCase() === "admin") {
    showToast("기본 관리자(admin) 계정은 삭제할 수 없습니다.");
    return;
  }
  const pid = ProjectContext.current;
  const adminRow = ProjectContext.isAdminUser(u);
  if (adminRow && !ProjectManager.isAdmin()) return showToast("관리자 계정은 관리자만 삭제할 수 있습니다.");
  const full = ProjectContext.findAny(u.empNo) || u;
  const others = Object.keys(full.projectRoles || {}).filter(k => k !== pid);
  const msg = adminRow ? `[${u.name}(${u.empNo})] 관리자 계정을 삭제하시겠습니까?`
    : others.length ? `[${u.name}(${u.empNo})] 멤버를 이 프로젝트에서 뺄까요? (다른 프로젝트 ${others.length}곳의 참여는 유지됩니다)`
    : `[${u.name}(${u.empNo})] 멤버를 이 프로젝트에서 뺄까요? 다른 프로젝트 참여가 없어 계정도 삭제됩니다.`;
  openConfirmDialog(msg, () => {
    if (!adminRow && others.length) {
      const pr = Object.assign({}, u.projectRoles);
      delete pr[pid];
      u.projectRoles = pr;
    } else {
      projectUsers.splice(idx, 1);
    }
    MemberList.render();
    persistChanges();
  });
}

// 멤버 정보(memberTable) & 주요 마일스톤(milestoneTable) 엑셀 복붙 연동
(function registerUsersAndMilestonesPaste() {
  if (typeof GridPaste === "undefined") return;
  GridPaste.register("memberTable", {
    cols: [
      { key: "empNo", label: "멤버 ID", aliases: ["id", "사번", "멤버id"] },
      { key: "name", label: "성명", aliases: ["이름", "멤버명"] },
      { key: "role", label: "권한 등급", aliases: ["권한", "역할"], type: "enum", options: AuthManager.ROLES, defaultVal: "MEMBER" },
      { key: "subsystem", label: "담당서브시스템", aliases: ["서브시스템", "담당파트"] },
      { key: "dept", label: "소속부서/담당역할", aliases: ["소속부서", "부서", "담당역할"] },
      { key: "lang", label: "언어", aliases: ["language"], type: "enum", options: ["ko", "en"], defaultVal: "ko" }
    ],
    getList: () => projectUsers,
    restoreList: snap => { projectUsers.length = 0; snap.forEach(x => projectUsers.push(x)); },
    getCell: (u, key) => {
      if (key === "role" || key === "subsystem" || key === "dept") {
        const asg = typeof ProjectManager !== "undefined" ? ProjectManager.userAssignment(u) : u;
        return (asg && asg[key]) || "";
      }
      return u[key] || "";
    },
    setCell: (u, key, val) => {
      const idx = projectUsers.indexOf(u);
      if ((key === "role" || key === "subsystem" || key === "dept") && idx >= 0 && typeof ProjectManager !== "undefined") {
        ProjectManager.setUserAssignment(idx, key, val);
      } else {
        u[key] = val;
      }
    },
    newRow: () => {
      const pid = typeof ProjectContext !== "undefined" ? ProjectContext.current : "DEFAULT";
      const u = { empNo: `user${projectUsers.length + 1}`, name: "", role: "MEMBER", subsystem: "ALL", dept: "", lang: "ko", _new: true, projects: {} };
      u.projects[pid] = { role: "MEMBER", subsystem: "ALL", dept: "" };
      projectUsers.push(u);
      return u;
    },
    onDone: () => { MemberList.render(); if (typeof persistChanges === "function") persistChanges(); }
  });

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
      const r = { id: `MS-${Date.now().toString(36)}`, scope: "ALL", name: "", date: projectConfig.reportDate || "", desc: "" };
      MilestoneManager.list().push(r);
      return r;
    },
    onDone: () => { MilestoneManager.changed(); }
  });
})();

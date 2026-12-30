// =============================================================================
// 승인 공통 — 화면 쪽 (규칙 · 정의 표는 core/approvals.js, 서버 역할이 최종 확인)
//  - 지금 프로젝트의 승인 방식 · 내가 승인할 사람인가 (Approvals 규칙에 지금 프로젝트 · 나를 넣어 부름)
//  - 내 업무 「승인할 건」 카드: 내가 승인할 대기 건 + [Workgroup] 가입 승인 대기 멤버 — 없으면 카드도 없음 (승인 안 씀 = 화면 그대로)
//  - 프로젝트 설정 ⑥ 승인 방식 (처음 값 「승인 안 씀」)
//  대상마다 화면에 보일 글 · 가는 곳은 UI 에 (대상을 더하면 정의 표 kinds 와 여기 한 줄)
// =============================================================================
var Approval = {
  UI: {
    baseline: {
      label: "기준선 변경",
      text: b => I18N.tf("기준선 변경안 {no} — {by} · {date} · 사유: {r}", { no: b.no, by: b.by || "-", date: b.date || "-", r: b.reason || "-" }),
      go: () => { GShell.go("tab-master"); MasterSubTabs.show("holiday"); SecFold.setOpen("ms:baseline", true); document.getElementById("baselineCard").scrollIntoView({ block: "start" }); }
    }
  },
  // 지금 프로젝트 멤버의 역할 (승인할 역할의 멤버가 있는지 — 없으면 PM 이 바로 처리)
  roles() { return (projectUsers || []).filter(Boolean).map(u => AuthManager.normalizeRole(ProjectContext.effective(u).role)); },
  mode() { return Approvals.mode(projectConfig); },
  needs(kind) { return Approvals.needs(kind, projectConfig, this.roles(), Permission.role()); },
  canDecide(kind) { return Approvals.canDecide(kind, projectConfig, this.roles(), Permission.role()); },

  // 내가 처리할 건: [{kind, label, html}] — 대기 건(승인할 사람만) + 가입 승인 대기(멤버 관리 권한)
  todo() {
    const out = [];
    Object.keys(this.UI).forEach(kind => {
      if (!this.canDecide(kind)) return;
      Approvals.waiting(kind, DataRegistry.get(APPROVALS.kinds[kind].key)).forEach(x => out.push({ kind, label: this.UI[kind].label, text: this.UI[kind].text(x) }));
    });
    (projectUsers || []).filter(u => u && u.pending).forEach(u => {
      const btn = MemberList.approveBtn(u);
      if (btn) out.push({ kind: "signup", label: "가입 승인", text: I18N.tf("{name}({id}) — 가입 신청", { name: u.name || "", id: u.empNo || "" }), html: btn });
    });
    return out;
  },
  count() { return this.todo().length; },
  cardHtml() {
    const list = this.todo();
    if (!list.length) return "";
    const rows = list.map(x => `<div class="mw-apr-row"><span class="status-tag tag-ready">${escapeHtml(I18N.t(x.label))}</span>
      <span class="mw-apr-text" data-i18n-skip>${escapeHtml(x.text)}</span>${x.html
      || `<button type="button" class="btn btn-sm" data-btn="nav" data-click="Approval.open" data-click-args="${UiEvents.args(x.kind)}">${escapeHtml(I18N.t("열기 →"))}</button>`}</div>`).join("");
    return `<div class="card mw-sec mw-apr"><span class="mw-week-title">${escapeHtml(I18N.tf("승인할 건 {n}", { n: list.length }))}</span>${rows}</div>`;
  },
  open(kind) { this.UI[kind].go(); },

  // 프로젝트 설정 ⑥ 승인 방식
  fill() {
    const el = document.getElementById("cfgApprovalMode");
    if (el) el.value = this.mode();
  },
  apply() {
    const el = document.getElementById("cfgApprovalMode");
    if (!el || !ProcessLib.canManageProject()) return;
    projectConfig.approvalMode = el.value;
    delete projectConfig.baselinePmSolo;   // 예전 「PM 단독 기준선 확정」 — 승인 방식이 대신함
    persistChanges();
    BaselineUI.render();
    showToast(I18N.t("✅ 승인 방식을 적용했습니다. [저장] 을 눌러 기록하세요."));
  }
};
window.Approval = Approval;

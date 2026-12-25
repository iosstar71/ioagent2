// =============================================================================
// 요구사항별 진척 (ReqProgress) — 모든 유형(SDLC · 개선과제)의 서브시스템을 한 표로
//  계산은 Metrics.reqProgress 한 곳: 요구사항 하나는 한 상태에만 → 상태 칸의 합 = 전체
//  화면: 서브시스템 한 줄, 누르면 요구사항 목록 (개선과제형은 처음부터 펼침) · 주간보고 스냅샷(reqProg) · PPT 는 서브시스템 한 줄씩
// =============================================================================
var ReqProgress = {
  LABEL: { late: "지연", prog: "진행", ready: "진행전", done: "완료", hold: "보류", none: "Task 없음" },
  TAG: { late: "tag-delayed", prog: "tag-progress", ready: "tag-ready", done: "tag-completed", hold: "tag-hold", none: "rp-none" },
  _open: {},

  _isReq(sys) { return (subsystemsMeta.find(m => m.name === sys) || {}).type === "REQ"; },
  // 서브시스템마다 [{ sys, ...Metrics.reqProgress }] — 사업관리(PMO)와, 요약만 받아 Task 를 모르는 다른 서브시스템(WbsRef)은 뺌
  collect(systems) {
    const ref = projectConfig.reportDate, tasks = new Map(), reqs = new Map();
    const push = (m, k, x) => { if (!m.has(k)) m.set(k, []); m.get(k).push(x); };
    wbsData.forEach(t => { if (t.isLeaf) push(tasks, t.system, t); });
    reqMasterData.forEach(r => { if (r) push(reqs, r.system, r); });
    const refOnly = new Set(WbsRef.rows.map(r => r.system));
    return systems.filter(s => !WBSEngine.isMgmtSystem(s) && (tasks.has(s) || reqs.has(s)) && !(refOnly.has(s) && !tasks.has(s)))
      .map(sys => Object.assign({ sys }, Metrics.reqProgress(reqs.get(sys) || [], tasks.get(sys) || [], ref)));
  },
  // 주간보고 스냅샷 · PPT: 서브시스템 한 줄 (목록은 넣지 않음)
  reportRows() {
    return this.collect(getAllSubsystemNames()).map(({ rows, ...sum }) => Object.assign(sum, { domain: WBSEngine.getSubsystemDomain(sum.sys) }));
  },

  isOpen(sys) { return this._open[sys] === undefined ? this._isReq(sys) : this._open[sys]; },
  toggle(sys) { this._open[sys] = !this.isOpen(sys); this.render(this._systems); },
  _pct(v) { return v === null ? "-" : `${v}%`; },
  _detail(d, cols) {
    const line = x => `<tr><td class="u-tl"><b>${escapeHtml(x.req.id)}</b> ${escapeHtml(x.req.name || "")}</td>
      <td><span class="status-tag ${this.TAG[x.state]}">${I18N.t(this.LABEL[x.state])}</span></td>
      <td>${x.n ? I18N.tf("{n}개", { n: x.n }) : "-"}</td><td>${this._pct(x.p)}</td><td><b>${this._pct(x.a)}</b></td></tr>`;
    return `<tr class="rp-detail"><td colspan="${cols}"><table class="rp-list">
      <thead><tr><th>요구사항</th><th class="pm-w100">상태</th><th class="pm-w90">연결 Task</th><th class="pm-w90">계획</th><th class="pm-w90">실적</th></tr></thead>
      <tbody>${d.rows.map(line).join("")}
      ${d.unlinked ? `<tr class="rp-extra"><td class="u-tl">요구사항 없는 Task</td><td></td><td>${I18N.tf("{n}개", { n: d.unlinked })}</td><td></td><td></td></tr>` : ""}</tbody></table></td></tr>`;
  },
  render(systems) {
    this._systems = systems;
    const list = this.collect(systems), hold = list.some(d => d.hold), n = v => v || `<span class="rate-na">0</span>`;
    const cols = 10 + (hold ? 1 : 0);
    const warn = (v, cls) => v ? `<b class="${cls}">${v}</b>` : n(0);
    document.getElementById("reqProgressTable").innerHTML = `<thead>
      <tr><th rowspan="2" class="pm-w-dom">도메인</th><th rowspan="2" class="pm-w-sys">서브시스템</th>
        <th colspan="${hold ? 6 : 5}" class="col-req">요구사항 상태 (건)</th><th colspan="2" class="col-phase">진척률</th><th colspan="2" class="col-total">연결 안 된 것</th></tr>
      <tr><th>전체</th><th>완료</th><th>진행</th><th>지연</th><th>진행전</th>${hold ? "<th>보류</th>" : ""}<th>계획</th><th>실적</th><th>Task 없는 요구사항</th><th>요구사항 없는 Task</th></tr></thead>
      <tbody>${list.map(d => { const open = this.isOpen(d.sys); return `<tr>
        <td><span class="badge pm-dom">${escapeHtml(WBSEngine.getSubsystemDomain(d.sys))}</span></td>
        <td class="u-tl"><button type="button" class="rp-toggle" data-click="ReqProgress.toggle" data-click-args="${UiEvents.args(d.sys)}" aria-expanded="${open}"><span class="rp-chev">${open ? "▾" : "▸"}</span> ${escapeHtml(d.sys)}</button></td>
        <td><b>${d.total}</b></td><td>${n(d.done)}</td><td>${n(d.prog)}</td><td>${warn(d.late, "u-c-danger")}</td><td>${n(d.ready)}</td>${hold ? `<td>${n(d.hold)}</td>` : ""}
        <td>${this._pct(d.p)}</td><td><b>${this._pct(d.a)}</b></td><td>${warn(d.none, "u-c-warning")}</td><td class="u-c-muted">${d.unlinked}</td></tr>${open ? this._detail(d, cols + 1) : ""}`; }).join("")
        || `<tr><td class="u-tc u-c-muted u-p-15" colspan="${cols + 1}">조회 조건에 해당하는 요구사항이 없습니다.</td></tr>`}</tbody>`;
    const sum = k => list.reduce((a, d) => a + d[k], 0), none = sum("none"), late = sum("late");
    SecFold.setBrief("pmBrief_enh", `${I18N.tf("요구사항 {n}건", { n: sum("total") })}${late ? ` · <span class="wr-brief-warn">${I18N.tf("지연 {n}", { n: late })}</span>` : ""}${none ? ` · <span class="wr-brief-warn">${I18N.tf("Task 없는 요구사항 {n}건", { n: none })}</span>` : ""}`);
    I18N.translateTree(document.getElementById("enhancementMatrixCard"));
  }
};
window.ReqProgress = ReqProgress;

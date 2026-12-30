// =============================================================================
// 요구사항별 진척 (ReqProgress) — 모든 유형(SDLC · 개선과제)의 서브시스템을 한 표로
//  계산은 Metrics.reqProgress 한 곳: 요구사항 하나는 한 상태에만 → 상태 칸의 합 = 전체
//  화면: 서브시스템 한 줄, 누르면 요구사항 목록 (개선과제형은 처음부터 펼침) · 주간보고 스냅샷(reqProg) · PPT 는 서브시스템 한 줄씩
// =============================================================================
var ReqProgress = {
  LABEL: { late: "지연", prog: "진행", ready: "진행전", done: "완료", hold: "보류", none: "Task 없음" },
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
  // 머리글 [서브시스템]: 하나라도 펼쳐져 있으면 모두 접고, 다 접혀 있으면 모두 펼침
  toggleAll() {
    const list = this.collect(this._systems), open = !list.some(d => this.isOpen(d.sys));
    list.forEach(d => { this._open[d.sys] = open; });
    this.render(this._systems);
  },
  _allHtml(list) {
    const open = list.some(d => this.isOpen(d.sys)), tip = escapeAttr(I18N.t(open ? "모두 접기" : "모두 펼치기"));
    return `<button type="button" class="rp-toggle" data-click="ReqProgress.toggleAll" aria-expanded="${open}" aria-label="${tip}" title="${tip}"><span class="rp-chev">${open ? "▾" : "▸"}</span> <span>서브시스템</span></button>`;
  },
  _pct(v) { return v === null ? "-" : `${Metrics.f1(v)}%`; },
  // 표 하나로 이어서: 서브시스템 줄(rp-sys) 아래 요구사항 줄(rp-req)이 같은 칸을 씀. 서브시스템 줄은 이 화면의 다른 표와 같은 모양, 요구사항 줄만 다르게 — 요구사항의 상태는 그 상태 칸에 점으로
  _cols(hold) { return ["done", "prog", "late", "ready"].concat(hold ? ["hold"] : []); },
  _sysRow(d, st) {
    const open = this.isOpen(d.sys), n = (v, cls) => v ? `<b class="${cls || "rp-num"}">${v}</b>` : `<span class="rp-zero">0</span>`;
    return `<tr class="rp-sys${open ? " is-open" : ""}">
      <td><span class="badge pm-dom" data-i18n-skip>${escapeHtml(WBSEngine.getSubsystemDomain(d.sys))}</span></td>
      <td><button type="button" class="rp-toggle" data-click="ReqProgress.toggle" data-click-args="${UiEvents.args(d.sys)}" aria-expanded="${open}"><span class="rp-chev">${open ? "▾" : "▸"}</span> <span data-i18n-skip>${escapeHtml(d.sys)}</span></button></td>
      <td><b>${d.total}</b></td>${st.map(k => `<td>${n(d[k], k === "late" ? "u-c-danger" : "")}</td>`).join("")}
      <td>${this._pct(d.p)}</td><td><strong>${this._pct(d.a)}</strong></td><td>${n(d.none, "u-c-warning")}</td><td class="u-c-muted">${d.unlinked}</td></tr>`;
  },
  _reqRow(x, st) {
    const label = I18N.t(this.LABEL[x.state]), dot = k => x.state === k ? `<span class="rp-dot rp-${k}" role="img" aria-label="${escapeAttr(label)}" title="${escapeAttr(label)}"></span>` : "";
    return `<tr class="rp-req"><td class="rp-name" colspan="3"><span class="rp-id">${escapeHtml(x.req.id)}</span><span data-i18n-skip>${escapeHtml(x.req.name || "")}</span>${x.n ? ` <span class="rp-dom">Task ${x.n}</span>` : ""}</td>
      ${st.map(k => `<td>${dot(k)}</td>`).join("")}<td>${this._pct(x.p)}</td><td>${this._pct(x.a)}</td><td>${dot("none")}</td><td></td></tr>`;
  },
  // 합계 줄 — 위 표들과 같은 모양. 진척률은 서브시스템마다 기준이 달라 건수만
  _totalRow(list, st) {
    const cell = k => `<td><b>${list.reduce((a, d) => a + d[k], 0)}</b></td>`;
    return `<tr class="matrix-total-row"><td colspan="2"><strong>[<span>합계</span>]</strong></td>${["total"].concat(st).map(cell).join("")}<td>-</td><td>-</td>${["none", "unlinked"].map(cell).join("")}</tr>`;
  },
  // 집계 표 (목록 화면이 아님 — 단계별 진척표 phase-matrix.js 와 같은 방식으로 그림)
  _bodyHtml(list, st) {
    if (!list.length) return `<tr><td class="u-tc u-c-muted u-p-15" colspan="${st.length + 7}">조회 조건에 해당하는 요구사항이 없습니다.</td></tr>`;
    return list.map(d => this._sysRow(d, st) + (this.isOpen(d.sys) ? d.rows.map(x => this._reqRow(x, st)).join("") : "")).join("") + this._totalRow(list, st);
  },
  render(systems) {
    this._systems = systems;
    const list = this.collect(systems), hold = list.some(d => d.hold), st = this._cols(hold);
    document.getElementById("reqProgressTable").innerHTML = `<colgroup><col class="pm-w-dom"><col class="pm-w-sys"><col class="rp-w-tot">${"<col>".repeat(st.length + 4)}</colgroup><thead>
      <tr><th rowspan="2">도메인</th><th rowspan="2">${this._allHtml(list)}</th>
        <th colspan="${st.length + 1}" class="col-req">요구사항 상태 (건)</th><th colspan="2" class="col-phase">진척률</th><th colspan="2" class="col-total">연결 안 된 것</th></tr>
      <tr><th>전체</th>${st.map(k => `<th>${this.LABEL[k]}</th>`).join("")}<th>계획</th><th>실적</th><th>Task 없는 요구사항</th><th>요구사항 없는 Task</th></tr></thead>
      <tbody>${this._bodyHtml(list, st)}</tbody>`;
    const sum = k => list.reduce((a, d) => a + d[k], 0), none = sum("none"), late = sum("late");
    SecFold.setBrief("pmBrief_enh", `${I18N.tf("요구사항 {n}건", { n: sum("total") })}${late ? ` · <span class="wr-brief-warn">${I18N.tf("지연 {n}", { n: late })}</span>` : ""}${none ? ` · <span class="wr-brief-warn">${I18N.tf("Task 없는 요구사항 {n}건", { n: none })}</span>` : ""}`);
    I18N.translateTree(document.getElementById("enhancementMatrixCard"));
  }
};
window.ReqProgress = ReqProgress;

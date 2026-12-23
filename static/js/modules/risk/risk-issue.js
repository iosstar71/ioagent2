// =============================================================================
// 리스크 · 이슈 (RiskIssue) — 사람이 직접 등록한 것만 (riskData)
//  - 리스크 · 이슈 구분은 사람이 정함. 리스크가 실제로 일어나면 구분만 이슈로 바꿈 (log 에 이력)
//  - 지연 · 미결(지연 Task · 외부 의존 · 결함 · VOC …)은 여기서 다루지 않고 「지연 · 미결 현황」 · 보고서 현황으로만 (2026-12 사용자)
//  - 등록 · 수정은 PL(담당 서브시스템) · PM — 권한 표 write.riskOwn (서버 permission.can_write 의 scope "risk")
// =============================================================================
var RiskIssue = {
  KINDS: ["리스크", "이슈"],
  IMPACT: ["상", "중", "하"],
  STATUS: ["진행", "종료"],

  list() { return typeof riskData !== "undefined" && Array.isArray(riskData) ? riskData : []; },
  keyOf(r) { return String((r && (r._uid || r.id)) || ""); },
  find(key) { return this.list().find(r => this.keyOf(r) === String(key)); },
  _in(sys, systems) { return !systems || !sys || systems.indexOf(sys) !== -1; },
  // 등록한 것: 진행 중 먼저, 이슈 → 리스크, 영향 큰 것 먼저
  registered(systems, withClosed) {
    const rank = r => [r.status === "종료" ? 1 : 0, r.kind === "이슈" ? 0 : 1, Math.max(0, this.IMPACT.indexOf(r.impact))];
    return this.list().filter(r => this._in(r.system, systems) && (withClosed || r.status !== "종료"))
      .sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || String(a.id).localeCompare(String(b.id)); });
  },

  // ---- 등록 · 고치기 ----
  canWrite(sys) { return Permission.canWritePart("riskData", String(sys || ""), null); },
  _add(o) {
    if (!this.canWrite(o.system)) return showToast(I18N.t(o.system ? "⛔ 리스크 · 이슈 등록은 담당 서브시스템의 PL 과 PM 만 할 수 있습니다." : "⛔ 프로젝트 공통 리스크 · 이슈는 PM 만 등록할 수 있습니다."), "warning");
    const who = String(Permission.user().name || Permission.user().empNo || "");
    const row = Object.assign({ id: buildNextEntityId("risk", o.system), impact: "중", action: "", owner: (o.system && WbsTemplate.leadOf(o.system)) || who, dueDate: "",
      status: "진행", regDate: DayUtil.rep(), log: [{ at: DayUtil.stamp(), by: who, text: `${o.kind} 등록` }] }, o);
    this.list().push(row);
    if (typeof riskData === "undefined" || !Array.isArray(riskData)) riskData = this.list();
    persistChanges();
    this.refresh();
    RecordPanel.open("risk", this.keyOf(row));
    showToast(I18N.tf("{k} {id} 를 등록했습니다 — 대응 · 담당자 · 완료 예정일을 채우고 [저장]하세요.", { k: I18N.t(row.kind), id: row.id }));
  },
  addManual(kind) {
    const f = typeof SimpleDashboardV2 !== "undefined" ? SimpleDashboardV2._opsFilter : null;
    const own = Permission.firstOwnSubsystem();
    const sys = f && f.system && f.system !== "ALL" ? f.system : (own && own !== "ALL" && own !== "-" ? own : "");
    this._add({ kind: kind === "이슈" ? "이슈" : "리스크", title: I18N.t(kind === "이슈" ? "새 이슈" : "새 리스크"), system: sys });
  },
  // 패널에서 고친 칸 — 구분을 바꾸면 이력에 남김 (리스크가 현실화되면 이슈로)
  set(key, field, value) {
    const r = this.find(key);
    if (!r) return;
    if (field === "kind" && value !== r.kind) {
      r.log = (r.log || []).concat([{ at: DayUtil.stamp(), by: String(Permission.user().name || ""), text: `${r.kind} → ${value}` }]);
    }
    r[field] = value;
    persistChanges();
    this.refresh();
  },
  refresh() {
    if (typeof SimpleDashboardV2 !== "undefined" && document.getElementById("tab-ops-v2") && document.getElementById("tab-ops-v2").classList.contains("active")) SimpleDashboardV2.renderOps();
    if (typeof WeeklyView !== "undefined" && WeeklyView.refreshIfOpen) WeeklyView.refreshIfOpen();
  },

  // ---- 화면 (현황 › 지연·이슈 맨 위 카드) ----
  _esc(s) { return escapeHtml(String(s === undefined || s === null ? "" : s)); },
  kindTag(k) { return `<span class="status-tag ${k === "이슈" ? "tag-delayed" : "tag-ready"}">${this._esc(I18N.t(k || "리스크"))}</span>`; },
  cardHtml(systems) {
    const reg = this.registered(systems);
    const canAny = this.canWrite(Permission.firstOwnSubsystem()) || this.canWrite("");
    const nK = k => reg.filter(r => r.kind === k).length;
    const regBody = reg.length ? reg.map(r => `<tr class="u-pointer" data-rec-key="${this._esc(this.keyOf(r))}" data-click="RecordPanel.open" data-click-args='${UiEvents.args("risk", this.keyOf(r))}'>
        <td class="u-tc">${this.kindTag(r.kind)}</td><td><b class="u-c-primary">${this._esc(r.id)}</b></td><td class="u-tc">${this._esc(r.system || I18N.t("공통"))}</td>
        <td>${this._esc(r.title)}</td><td class="u-tc">${this._esc(I18N.t(r.impact || "-"))}</td><td>${this._esc(r.action || "-")}</td>
        <td class="u-tc">${this._esc(r.owner || "-")}</td><td class="u-tc">${this._esc(r.dueDate || "-")}</td></tr>`).join("")
      : `<tr><td colspan="8" class="u-tc u-c-muted">${this._esc(I18N.t("등록한 리스크 · 이슈가 없습니다."))}</td></tr>`;
    return `<div class="card u-mb-12 risk-card">
      <div class="card-title u-flex u-jc-between u-ai-center u-wrap u-gap-8">
        <span>⚠️ ${this._esc(I18N.t("리스크 · 이슈"))} <span class="neo-ph-desc">${this._esc(I18N.tf("등록 {n}건 (리스크 {r} · 이슈 {i})", { n: reg.length, r: nK("리스크"), i: nK("이슈") }))}</span></span>
        ${canAny ? `<span class="u-flex u-gap-6"><button type="button" class="btn btn-xs" data-btn="add" data-click="RiskIssue.addManual" data-click-args='${UiEvents.args("리스크")}'>${this._esc(I18N.t("+ 리스크 등록"))}</button>
          <button type="button" class="btn btn-xs" data-btn="add" data-click="RiskIssue.addManual" data-click-args='${UiEvents.args("이슈")}'>${this._esc(I18N.t("+ 이슈 등록"))}</button></span>` : ""}
      </div>
      <div class="table-container"><table class="m-table risk-table"><thead><tr><th>${this._esc(I18N.t("구분"))}</th><th>ID</th><th>${this._esc(I18N.t("서브시스템"))}</th><th>${this._esc(I18N.t("제목"))}</th><th>${this._esc(I18N.t("영향"))}</th><th>${this._esc(I18N.t("대응"))}</th><th>${this._esc(I18N.t("담당자"))}</th><th>${this._esc(I18N.t("기한"))}</th></tr></thead>
        <tbody id="riskTableBody">${regBody}</tbody></table></div>
    </div>`;
  },

  // ---- 보고서 자료 (주간보고 스냅샷 riskReport — 작성 완료 시점 값) ----
  reportData(rep) {
    const systems = rep && rep.scope === "SYS" && rep.scopeValue ? [rep.scopeValue] : null;
    return { items: this.registered(systems).map(r => ({ kind: r.kind, id: r.id, system: r.system || "", title: r.title || "", impact: r.impact || "", action: r.action || "", owner: r.owner || "", dueDate: r.dueDate || "", status: r.status || "" })) };
  }
};
window.RiskIssue = RiskIssue;

// 오른쪽 상세 패널 (요구사항 · VOC 와 같은 모양)
RecordPanel.SCHEMAS.risk = {
  data: "riskData", rows: () => RiskIssue.list(), tab: "tab-ops-v2", tbody: "riskTableBody", label: "리스크 · 이슈",
  keyOf: r => RiskIssue.keyOf(r),
  after: [],
  save: (row, field, value) => RiskIssue.set(RiskIssue.keyOf(row), field, value),
  title: r => r.title || "",
  get fields() {
    return [
      { k: "id", l: "ID", ro: true }, { k: "kind", l: "구분", opts: RiskIssue.KINDS },
      { k: "system", l: "서브시스템", type: "system" }, { k: "impact", l: "영향", opts: RiskIssue.IMPACT },
      { k: "title", l: "제목 · 내용", type: "textarea", wide: true },
      { k: "action", l: "대응 내용", type: "textarea", wide: true },
      { k: "owner", l: "담당자" }, { k: "dueDate", l: "완료 예정일", type: "date" },
      { k: "status", l: "상태", opts: RiskIssue.STATUS }, { k: "regDate", l: "등록일", ro: true }
    ];
  },
  extra: r => (r.log || []).length ? `<div class="rec-upd">${(r.log || []).map(x => escapeHtml(`${String(x.at || "").slice(0, 16)} ${x.by || ""} — ${x.text || ""}`)).join("<br>")}</div>` : ""
};

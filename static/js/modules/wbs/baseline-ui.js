// =============================================================================
// 기준선 화면 — 프로젝트 설정 카드(확정 · 이력 · 비교 기준), Summary 한 줄, WBS 상세 패널 한 줄
//  계산은 modules/wbs/baseline.js (Baseline)
// =============================================================================
var BaselineUI = {
  canEdit() { return ProcessLib.canManageProject(); },
  // 바로 확정 — 승인 방식(프로젝트 설정 ⑥)이 「고객 PMO 승인」이면 PM 은 변경안을 올리고 PMO 가 승인 · 반려 (승인 공통 Approval)
  //  고객 PMO 멤버가 없는 프로젝트도 PM 이 바로 확정 (승인할 사람이 없음)
  solo() { return !Approval.needs("baseline"); },
  // PMO 가 승인하는 프로젝트에서는 PM 혼자 이력을 지울 수 없음 (확정한 기준선을 없애고 새로 시작하면 확정 절차가 뜻이 없음)
  canClear() { return this.canEdit() && this.solo() && Baseline.list(projectConfig).length > 0; },
  STATUS: { draft: "승인 대기", confirmed: "확정", rejected: "반려", withdrawn: "요청 취소" },
  statusText(b) { return I18N.t(this.STATUS[b.status || "confirmed"] || b.status); },
  // 승인 대기 변경안 한 줄 + 역할별 단추 (승인자: 승인 · 반려, PM: 요청 취소)
  draftHtml() {
    const d = Baseline.draft(projectConfig);
    if (!d) return "";
    const btn = (fn, label, kind) => `<button type="button" class="btn btn-sm" data-btn="${kind}" data-click="BaselineUI.${fn}">${escapeHtml(I18N.t(label))}</button>`;
    return `<span class="bl-draft">⏳ <span>${escapeHtml(I18N.tf("기준선 변경안 {no} 승인 대기 — {by} · {date} · 사유: {r}", { no: d.no, by: d.by || "-", date: d.date || "-", r: d.reason || "-" }))}</span>
      ${Approval.canDecide("baseline") ? btn("approve", "✅ 승인", "save") + btn("reject", "↩️ 반려", "danger") : ""}${this.canEdit() ? btn("withdraw", "요청 취소", "neutral") : ""}</span>`;
  },
  _who() { const u = AuthManager.currentUser || {}; return u.name ? `${u.name}(${u.empNo || ""})` : (u.empNo || ""); },

  // 프로젝트 설정 > 판정 기준 아래 카드
  render() {
    const box = document.getElementById("baselineBox");
    if (!box) return;
    const l = Baseline.list(projectConfig), cur = Baseline.current(projectConfig), ed = this.canEdit();
    const s = Baseline.summary(wbsData, projectConfig);
    box.innerHTML = `
      <div class="u-flex u-gap-10 u-ai-center u-wrap">
        <button class="btn btn-primary btn-sm" data-click="BaselineUI.confirm"${ed ? "" : " disabled"}>📐 ${this.confirmLabel(l)}</button>
        ${this.canClear() ? `<button class="btn btn-sm" data-btn="danger" data-click="BaselineUI.clear" title="기준선 이력을 모두 지우고 처음부터 다시 확정합니다">🗑️ 기준선 삭제</button>` : ""}
        <label class="u-bold u-fs-sm">비교 기준:</label>
        <select id="baselineCompareSel" data-change="BaselineUI.setCompare" data-change-args='["$value"]'${ed && l.length > 1 ? "" : " disabled"}>
          <option value="first"${projectConfig.baselineCompare !== "last" ? " selected" : ""}>최초 기준선</option>
          <option value="last"${projectConfig.baselineCompare === "last" ? " selected" : ""}>직전 기준선</option>
        </select>
        ${s.has ? `<span class="bl-sum">${this.sumHtml(s)}</span>` : `<span class="u-c-muted u-fs-sm">${I18N.t("아직 기준선이 없습니다. 계획 일정이 정해지면 [기준선 확정] 을 누르세요.")}</span>`}
        ${this.draftHtml()}
      </div>
      ${Baseline.all(projectConfig).length ? `<table class="m-table bl-hist"><thead><tr><th>No</th><th>작성일</th><th>작성한 사람</th><th>사유</th><th>상태</th><th>승인 · 반려</th><th>비교</th></tr></thead><tbody id="baselineHistBody"></tbody></table>` : ""}`;
    VList.render("baselineHistBody", Baseline.all(projectConfig), { all: true, row: b => `<tr><td class="u-tc">${b.no}</td><td>${escapeHtml(b.date || "")}</td><td data-i18n-skip>${escapeHtml(b.by || "")}</td><td data-i18n-skip>${escapeHtml(b.reason || "")}</td>
          <td class="u-tc">${escapeHtml(this.statusText(b))}</td><td>${escapeHtml([b.decidedBy, b.decidedAt, b.decideReason].filter(Boolean).join(" · "))}</td>
          <td class="u-tc">${cur && cur.no === b.no ? "✔" : ""}</td></tr>` });
    I18N.translateTree(box);
  },
  _sumParts(s) {
    const v = s.endVar > 0 ? `+${s.endVar}` : String(s.endVar);
    return [I18N.tf("기준선 {no} 대비 종료 예정 {v}일 · 밀린 Task {n}건", { no: s.no, v, n: s.shifted }), s.added ? I18N.tf("기준선 후 추가 {k}건", { k: s.added }) : "",
      s.plan !== undefined && s.plan !== null ? this.progText(s) : ""].filter(Boolean);
  },
  sumText(s) { return this._sumParts(s).join(" · "); },   // 보고서 파일
  // 화면은 조각마다 <span> — 한 줄로 이으면 영어 화면에서 앞 틀이 뒤 글까지 삼켜 섞여 나옴
  sumHtml(s) { return this._sumParts(s).map(x => `<span>${escapeHtml(x)}</span>`).join(" · "); },
  // 기준선 대비 진척 (T1): 기준선 일정 · 가중치로 잰 계획 · 실적 · SPI (실적 ÷ 계획)
  progText(s) { return I18N.tf("기준선 계획 {p}% · 실적 {a}% (SPI {s})", { p: Metrics.f1(s.plan), a: Metrics.f1(s.actual), s: s.spi === null || s.spi === undefined ? "-" : s.spi.toFixed(2) }); },
  confirmLabel(l) { return I18N.t(this.solo() ? (l.length ? "기준선 다시 확정" : "기준선 확정") : "기준선 변경 승인 요청"); },
  // 다른 사람이 체크아웃한 서브시스템이 있으면 막음 — 그 서브시스템의 Task 만 기준선 없이 저장돼 기준선 계획 · 실적 % 가 틀리게 됨
  async confirm() {
    if (!this.canEdit()) return;
    if (typeof CheckoutLock === "object" && CheckoutLock.active()) {   // debt-ok: Workgroup 에만 있는 체크아웃
      await CheckoutLock.refresh(true);
      const held = [...new Set(wbsData.map(t => t.system))].filter(s => CheckoutLock.byOther(s));
      if (held.length) return showToast(I18N.tf("⛔ 다른 사람이 체크아웃 중인 서브시스템이 있어 기준선을 확정할 수 없습니다: {s} — 체크인한 뒤 다시 누르세요.", { s: held.map(x => `${x}(${CheckoutLock.who(CheckoutLock.holder(x))})`).join(", ") }), "warning");
    }
    this._confirm();
  },
  _confirm() {
    const re = Baseline.list(projectConfig).length > 0, solo = this.solo();
    const leaves = wbsData.filter(t => t.isLeaf && t.pStart && t.pEnd).length;
    if (!leaves) return showToast("⚠️ 계획 시작 · 종료일이 있는 Task 가 없어 기준선을 확정할 수 없습니다.", "warning");
    const d = Baseline.draft(projectConfig);
    if (d) return showToast(I18N.tf("⚠️ 승인 대기 중인 기준선 변경안 {no} 이 있습니다 — PMO 의 승인 · 반려 또는 [요청 취소] 뒤에 다시 올리세요.", { no: d.no }), "warning");
    const title = !solo ? I18N.t("기준선 변경안 — 사유 (필수, PMO 가 승인하면 새 기준선)") : re ? I18N.t("기준선 다시 확정 — 바꾸는 사유 (필수)") : I18N.t("기준선 확정 — 메모 (예: 착수 보고 승인 일정)");
    openPromptDialog(title, re || !solo ? "" : I18N.t("최초 기준선"), reason => {
      if (!String(reason || "").trim()) return showToast(I18N.t("⚠️ 사유를 입력하세요."), "warning");
      const no = Baseline.confirm(wbsData, projectConfig, this._who(), reason, projectConfig.reportDate, !solo);
      rebuildAll();
      this.render(); this.ganttBar();
      showToast(solo ? I18N.tf("📐 기준선 {no} 을 확정했습니다 (Task {n}건의 계획 일정). [저장] 을 눌러 기록하세요.", { no, n: leaves })
        : I18N.tf("📐 기준선 변경안 {no} 을 올렸습니다 (Task {n}건). [저장] 하면 PMO 가 승인 · 반려합니다 — 승인 전에는 예전 기준선으로 비교합니다.", { no, n: leaves }));
    }, { ok: solo ? "확정" : "승인 요청", multiline: true });
  },
  // 변경안 결정 — 승인자 승인 · 반려, PM 요청 취소. 바로 저장 (프로젝트 설정의 기준선 이력만 바뀜 — 서버 역할의 승인 확인을 거침)
  _decide(status, reason) {
    const d = Baseline.draft(projectConfig);
    if (!d || !Baseline.decide(projectConfig, d.no, status, this._who(), DayUtil.stamp(), reason)) return;
    rebuildAll();
    this.render(); this.ganttBar();
    SyncManager.save(["projectConfig"], { notify: true });
    showToast(I18N.tf("📐 기준선 변경안 {no}: {s}", { no: d.no, s: this.statusText(d) }));
  },
  approve() { if (Approval.canDecide("baseline")) this._decide("confirmed"); },
  reject() {
    if (!Approval.canDecide("baseline")) return;
    openPromptDialog(I18N.t("기준선 변경안 반려 — 사유 (필수)"), "", r => {
      if (!String(r || "").trim()) return showToast(I18N.t("⚠️ 사유를 입력하세요."), "warning");
      this._decide("rejected", r);
    }, { ok: "반려", multiline: true });
  },
  withdraw() { if (this.canEdit()) this._decide("withdrawn"); },
  clear() {
    if (!this.canClear()) return;
    openConfirmDialog(I18N.t("기준선 이력을 모두 지웁니다. 간트 · 단계별 진척 · 보고서의 기준선 비교가 사라지고, 다시 [기준선 확정] 을 눌러 처음부터 시작합니다. 계속할까요?"), () => {
      Baseline.clear(wbsData, projectConfig);
      rebuildAll();
      this.render();
      showToast(I18N.t("🗑️ 기준선을 지웠습니다. [저장] 을 눌러 기록하세요."));
    }, { ok: "기준선 삭제", kind: "danger" });
  },
  // Gantt 위쪽 줄: 기준선 요약 + 확정 · 지우기 버튼 (프로젝트 설정의 카드와 같은 동작)
  ganttBar(rows) {
    const box = document.getElementById("ganttBaselineBar");
    if (!box) return;
    const view = rows ? { rows, cfg: this._ganttCfg() } : this.ganttView(wbsData), actOn = (document.getElementById("ganttActShow") || {}).checked;
    const l = Baseline.list(projectConfig), ed = this.canEdit(), s = Baseline.summary(view.rows, view.cfg);
    box.innerHTML = `<span class="gl-key"><i class="gl-plan"></i>${I18N.t("계획 (실적 채움)")}</span>
      ${actOn ? `<span class="gl-key"><i class="gl-act"></i>${I18N.t("실제 일정 (진행 중이면 기준일까지)")}</span>` : ""}<span class="gl-key"><i class="gl-base"></i>${I18N.t("기준선")}</span><span class="gl-key"><i class="gl-slip"></i>${I18N.t("기준선보다 밀린 기간")}</span>
      <span class="gl-key"><i class="gl-pred"></i>${I18N.t("선행 경고")}</span>
      ${this._ganttPickHtml(l)}<span class="gl-sum">${s.has ? this.sumHtml(s) : I18N.t("기준선 없음")}</span>
      ${this.draftHtml()}
      ${ed ? `<button type="button" class="btn btn-sm" data-btn="save" data-click="BaselineUI.confirm">📐 ${escapeHtml(this.confirmLabel(l))}</button>` : ""}
      ${this.canClear() ? `<button type="button" class="btn btn-sm" data-btn="danger" data-click="BaselineUI.clear">🗑️ ${I18N.t("기준선 삭제")}</button>` : ""}`;
    ButtonStandard.apply(box);
    I18N.translateTree(box);
  },
  // Gantt 에서만 바꿔 보는 비교 기준선 — 저장하지 않음 (현황 · 보고서는 프로젝트 설정의 비교 기준). null = 프로젝트 설정대로
  _pick: null,
  _mode(cfg) { return cfg.baselineCompare === "last" ? "last" : "first"; },
  _ganttCfg() {
    const v = this._pick;
    return v && v !== this._mode(projectConfig) && Baseline.list(projectConfig).length > 1 ? Object.assign({}, projectConfig, { baselineCompare: v }) : projectConfig;
  },
  ganttView(data) {
    const cfg = this._ganttCfg();
    if (cfg === projectConfig) return { cfg, rows: data };
    const rows = (data || []).map(t => t && Object.assign({}, t));   // bStart · bEnd 만 다른 사본 — 원래 행은 프로젝트 설정의 기준선 그대로
    Baseline.annotate(rows, cfg);
    return { cfg, rows };
  },
  _ganttPickHtml(list) {
    if (list.length < 2) return "";
    const own = this._mode(projectConfig), cur = this._mode(this._ganttCfg());
    const opt = (v, no, label) => `<option value="${v}"${v === cur ? " selected" : ""}>${escapeHtml(I18N.t(label))} (${no})${v === own ? " · " + escapeHtml(I18N.t("프로젝트 기준")) : ""}</option>`;
    return `<label class="gl-key" title="${escapeAttr(I18N.t("이 화면에서만 바꿔 봅니다. 현황 · 보고서는 프로젝트 설정의 비교 기준을 씁니다."))}"><span>${escapeHtml(I18N.t("비교 기준"))}</span>
      <select id="ganttBlPick" data-change="BaselineUI.pickGantt" data-change-args='["$value"]'>${opt("first", list[0].no, "최초 기준선")}${opt("last", list[list.length - 1].no, "직전 기준선")}</select></label>`;
  },
  pickGantt(v) { this._pick = v; renderGantt(); },

  setCompare(v) {
    projectConfig.baselineCompare = v === "last" ? "last" : "first";
    rebuildAll();
    this.render();
  },


  // WBS 상세 패널 한 줄
  taskHtml(t) {
    if (!t || !t.bEnd) return Baseline.current(projectConfig) && t && t.isLeaf ? `<div class="bl-task u-c-muted">📐 ${I18N.t("기준선 확정 후 추가된 Task")}</div>` : "";
    const v = Baseline.varOf(t, projectConfig);
    const cls = v > 0 ? "u-c-danger" : (v < 0 ? "u-c-success" : "u-c-muted");
    return `<div class="bl-task">📐 <span>${I18N.t("기준선")}</span> ${escapeHtml(t.bStart)} ~ ${escapeHtml(t.bEnd)} <b class="${cls}">(${v > 0 ? "+" : ""}${v}${I18N.t("일")})</b></div>`;
  }
};
window.BaselineUI = BaselineUI;

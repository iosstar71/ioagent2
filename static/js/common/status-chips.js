// =============================================================================
// 상태 버튼(칩) 필터 — 버튼마다 건수, 누르면 그 상태만
//  - WbsStatusChips: WBS (전체 · 지연 · 진행 · 대기 · 완료 · 선행 지연)
//  - StatusChips   : 요구사항 · VOC · 산출물 · 회의 · Action Item
// =============================================================================

// -----------------------------------------------------------------------------
// 4. WBS 상태 칩 필터
// -----------------------------------------------------------------------------
var WbsStatusChips = {
  LIST: [["ALL", "전체", ""], ["지연", "지연", "chip-delayed"], ["진행", "진행", "chip-progress"], ["진행전", "진행전", "chip-ready"], ["완료", "완료", "chip-completed"], ["선행 지연", "⛓ 선행 지연", "chip-pred"], ["외부 의존 주의", "🔗 외부 의존 주의", "chip-pred"]],
  set(v) {
    const sel = document.getElementById("wbsStatusFilter");
    if (!sel) return;
    sel.value = v;
    renderWbsTable();
  },
  // renderWbsTable 끝에서 호출: 분야·서브시스템 조회 범위의 최하위 Task 상태별 건수
  render() {
    const box = document.getElementById("wbsStatusChips");
    if (!box) return;
    const val = id => { const el = document.getElementById(id); return el ? el.value : "ALL"; };
    const dF = val("wbsDomainFilter"), sF = val("wbsSubsystemFilter"), cur = val("wbsStatusFilter") || "ALL";
    const leaves = wbsData.filter(t => t.isLeaf && (dF === "ALL" || WBSEngine.getSubsystemDomain(t.system) === dF) && (sF === "ALL" || t.system === sF));
    const cnt = { ALL: leaves.length };
    leaves.forEach(t => { const l = DayUtil.status(t).label; cnt[l] = (cnt[l] || 0) + 1; });
    const pw = WBSEngine.predWarnings(wbsData, DayUtil.rep());
    cnt[WbsStatusView.PRED] = [...pw.keys()].filter(t => (dF === "ALL" || WBSEngine.getSubsystemDomain(t.system) === dF) && (sF === "ALL" || t.system === sF)).length;
    const dm = DepList.taskMarks();
    cnt[WbsStatusView.DEP] = wbsData.filter(t => DepList.isRisk(dm.get(String(t.id))) && (dF === "ALL" || WBSEngine.getSubsystemDomain(t.system) === dF) && (sF === "ALL" || t.system === sF)).length;
    box.innerHTML = this.LIST.map(([v, label, cls]) =>
      `<button type="button" class="filter-chip ${cls}${cur === v ? " active" : ""}" data-click="WbsStatusChips.set" data-click-args="${UiEvents.args(v)}" aria-pressed="${cur === v ? "true" : "false"}">${label} <b>${cnt[v] || 0}</b></button>`).join("");
    I18N.translateTree(box);
  }
};

// 목록의 상태 버튼 (WBS 상태 칩과 같은 방식) — 정의는 목록 정의 표(core/lists.js 의 chips: 값 · 이름 · 꾸밈, 행 → 상태 표시 of)
//  - 버튼에는 지금 필터(도메인 · 서브시스템 등)를 거친 행의 상태별 건수, 누르면 그 상태만 표시 (ListKit.apply 가 그림)
//  - 「지연」 같은 표시는 목록의 of 함수가 줌 (VOC = 완료 예정일 지남 + 미완료 …)
var StatusChips = {
  _v: {},
  _late(date, done) { const rep = (projectConfig.reportDate) || ""; return !!(date && rep && date < rep && !done); },
  def(k) { return LISTS[k] && LISTS[k].chips; },
  box(k) { return document.getElementById(k + "StatusChips"); },
  get(k) { return this._v[k] || "ALL"; },
  tags(k, row) { const t = UiEvents.resolve(this.def(k).of); return t ? t.fn.call(t.owner, row).filter(Boolean) : []; },
  match(k, row) {
    const v = this.get(k), d = this.def(k);
    if (v === "ALL") return !(d.allHides && this.tags(k, row).some(t => d.allHides.includes(t)));
    return this.tags(k, row).indexOf(v) !== -1;
  },
  set(k, v) {
    if (!this.def(k)) return;
    this._v[k] = v;
    ListKit.afterFilter(k);
  },
  // rows: 상태 버튼을 뺀 나머지 조건으로 걸러진 행
  render(k, rows) {
    const d = this.def(k), box = d && this.box(k);
    if (!box) return;
    const cur = this.get(k), cnt = { ALL: 0 };
    rows.forEach(r => {
      const t = this.tags(k, r);
      t.forEach(x => { cnt[x] = (cnt[x] || 0) + 1; });
      if (!(d.allHides && t.some(x => d.allHides.includes(x)))) cnt.ALL++;
    });
    box.innerHTML = d.list.filter(([v]) => v === "ALL" || v === cur || cnt[v] || ["삭제", "보류", "취소"].indexOf(v) === -1)
      .map(([v, label, cls]) => `<button type="button" class="filter-chip ${cls}${cur === v ? " active" : ""}" data-click="StatusChips.set" data-click-args="${UiEvents.args(k, v)}" aria-pressed="${cur === v ? "true" : "false"}">${escapeHtml(I18N.t(label))} <b>${cnt[v] || 0}</b></button>`).join("");
  }
};

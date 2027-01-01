// =============================================================================
// 지난 주 실적 보기 · 등록 (WeekView) — 기준일이 지난 주면 화면의 실적을 그 주에 등록한 값으로 바꿔 보임
// -----------------------------------------------------------------------------
//  - 화면 행(wbsData)의 최하위 Task 에 그 주의 값을 넣고, 지금 값은 행의 _ov 에 둠
//    { w: 그 주, live: { a, s, e } 지금 실적 · 실제 시작 · 종료일, a · s · e: 화면에 넣은 값 }
//    저장 · 비교 · 내보내기는 DataRegistry.get("wbsData") → live() 가 지금 값으로 돌려 줌
//  - 화면에서 고친 값은 어느 길(표 · 패널 · 붙여넣기 · 채우기)로 고쳤든 capture() 가 찾아 그 주의 기록(actualsData)에 적음.
//    그 뒤 주에 따로 등록한 값이 없으면 지금 실적도 같은 값 (뒤 주는 앞 주 값을 이어 받으므로)
//  - 기록을 시작하기 전 주는 바꾸지 않음 (기록이 없어 지금까지처럼 지금 실적)
//  규칙(기록 모양 · 그 주의 값)은 common/calc/week-actual.js, 등록 순서 · 알림은 modules/wbs/week-register.js
// =============================================================================
var WeekView = {
  _on: "",
  wsd() { return WeekFmt.wsd(); },
  weekEnd(iso) { return WeekActual.weekEnd(iso, this.wsd()); },
  thisWeek() { return this.weekEnd(DayUtil.today()); },
  rows() { return Array.isArray(actualsData) ? actualsData : []; },
  starts() { return WeekActual.starts(this.rows()); },
  _first() { return Object.values(this.starts()).sort()[0] || ""; },
  // 그날이 기록이 있는 지난 주인가 → 그 주의 마지막 날 (아니면 "")
  pastWeek(iso) {
    const first = this.rows().length ? this._first() : "";
    if (!first || !iso) return "";
    const w = this.weekEnd(iso);
    return w >= first && w < this.thisWeek() ? w : "";
  },
  // 지금 기준일로 보고 있는 지난 주
  week() { return this.pastWeek(projectConfig.reportDate); },
  // 이 서브시스템의 지난 주 실적을 등록할 수 있는가 (PM 전체 · PL 담당 — 권한 표)
  canRegister(sys) { return Permission.canWritePart("actualsData", sys, null); },

  // ---- 화면 값 바꾸기 ----
  // 다시 계산하기 바로 전에 부름: 고친 값을 적고 → 다른 주의 값은 지금 값으로 되돌리고 → 기준일의 주 값을 넣음
  sync() {
    WBSEngine.clearRefs();
    const w = this.week();
    if (!w && !this._on) return;
    this.capture();
    const refs = WbsRef.rows, all = this._stale;   // 기록을 새로 받았으면 넣은 값도 새로
    this._stale = false;
    wbsData.concat(refs).forEach(t => { if (t && t._ov && (all || t._ov.w !== w)) this._restore(t); });
    if (w) { const ctx = { w, begun: this.starts(), index: WeekActual.index(this.rows()) }; this._apply(wbsData, ctx); this._apply(refs, ctx); }
    this._on = w;
  },
  _apply(rows, { w, begun, index }) {
    WeekActual.leaves(rows).forEach(({ t, chain }) => {
      const from = begun[String(t.system || "")];
      if (t._ov || !from || from > w) return;
      const live = { a: t.aProg, s: t.aStart || "", e: t.aEnd || "" }, a = WeekActual.at(index, chain, w);
      t._ov = { w, live, a, s: live.s && live.s <= w ? live.s : "", e: a >= 100 && live.e <= w ? live.e : "" };
      t.aProg = a; t.aStart = t._ov.s; t.aEnd = t._ov.e;
    });
  },
  _restore(t) {
    const { live } = t._ov;
    delete t._ov;
    t.aProg = live.a; t.aStart = live.s; t.aEnd = live.e;
  },
  // 화면에서 고친 값 → 그 주의 기록. 등록할 수 없는 사람이 고친 값은 되돌림
  capture() {
    if (!this._on || this._busy || this._stale) return;
    this._busy = true;
    try {
      // 기록과 견줌 (넣은 값이 아니라) — 실행 취소로 되돌린 값도 기록에 적히게
      const index = WeekActual.index(this.rows());
      const edits = WeekActual.leaves(wbsData).filter(({ t, chain }) => t._ov && (WeekActual.num(t.aProg) !== WeekActual.at(index, chain, this._on) || (t.aStart || "") !== t._ov.s || (t.aEnd || "") !== t._ov.e));
      if (!edits.length) return;
      let denied = 0;
      edits.forEach(({ t, chain }) => {
        const was = WeekActual.at(index, chain, this._on);
        if (this.canRegister(String(t.system || ""))) this._register(t, chain[0], index, was);
        else { denied++; t.aProg = was; t.aStart = t._ov.s; t.aEnd = t._ov.e; }
      });
      if (denied) showToast(I18N.t("⚠️ 지난 주차 실적은 PM · 담당 PL 만 등록할 수 있습니다. 이번 주 실적은 기준일을 이번 주로 바꾼 뒤 입력해 주세요."), "warning");
      Partition.touch();
    } finally { this._busy = false; }
  },
  _register(t, uid, index, was) {
    const o = t._ov, a = WeekActual.num(t.aProg), s = t.aStart || "", e = t.aEnd || "";
    const later = (index.get(uid) || []).some(([w]) => w > o.w);   // 그 뒤에 따로 등록한 주가 있으면 지금 실적은 그대로
    if (a !== was) {
      const row = this.rowFor(String(t.system || ""), o.w);
      row.v = Object.assign({}, row.v, { [uid]: a });
      row.done = true;
      if (!later) o.live.a = a;
    }
    if (s !== o.s && (s || !later)) o.live.s = s;
    if (e !== o.e && (e || !later)) o.live.e = e;
    Object.assign(o, { a, s, e });
  },
  // 그 주의 기록 행 (없으면 만듦)
  rowFor(sys, week) {
    let row = WeekActual.rowOf(actualsData, sys, week);
    if (!row) { row = { id: WeekActual.rowId(sys, week), system: sys, week, v: {} }; actualsData.push(row); }
    return row;
  },
  // 기록을 새로 받음 (저장 · 새로고침) — 화면의 값을 먼저 옛 기록에 적은 뒤 바꿈
  setRows(rows) {
    this.capture();
    actualsData = rows;
    this._stale = !!this._on;
  },
  // 지난 주를 보는 중에는 WBS 를 통째로 바꾸는 일(올리기 · 합치기 · 엑셀 편집)을 막음 — 그 주의 값과 지금 실적이 섞임
  closed() {
    if (!this.week()) return false;
    showToast(I18N.t("⚠️ 지난 주차를 보는 중에는 할 수 없습니다. 기준일을 이번 주로 바꾼 뒤 다시 해 주세요."), "warning");
    return true;
  },
  // 지금 실적의 WBS (저장 · 비교 · 내보내기) — 지난 주를 보는 중이 아니면 화면 행 그대로
  live() {
    if (!this._on || !Array.isArray(wbsData)) return wbsData;
    this.capture();
    const out = wbsData.map(t => { const c = Object.assign({}, t); if (c._ov) { c._ov = t._ov; this._restore(c); } return c; });
    WBSEngine.rollup(out);
    return out;
  },
  // 그날(보고서 주차의 마지막 날)의 실적으로 계산해 그 자리에서 되돌림 — 지난 주 보고서를 나중에 쓰거나 고칠 때.
  //  기록이 없는 주 · 이번 주는 지금 실적으로 (지난 주를 보는 중이면 지금 실적으로 되돌려 — 기준일은 오늘)
  //  exact: 같은 주를 보는 중이어도 그 날짜로 (계획은 날짜마다 다름)
  asOf(day, fn, exact) {
    const w = this.pastWeek(day), was = projectConfig.reportDate;
    if (!day || (w ? (exact ? day === was : w === this.week()) : !this.week())) return fn();
    projectConfig.reportDate = w ? day : DayUtil.today();
    this._recalc();
    try { return fn(); } finally { projectConfig.reportDate = was; this._recalc(); }
  },
  _recalc() {
    this.sync();
    WBSEngine.calculatePlanProgress(wbsData, projectConfig.reportDate);
    WBSEngine.rollup(wbsData);
  },

  // ---- 등록하지 않은 주 ----
  // 오늘(이 PC 의 날짜) 전에 끝난 주 가운데 실적을 등록하지 않은 서브시스템 → [{ week, no, systems }] (오래된 주부터).
  //  그 주에 할 일이 없던(모두 끝났거나 아직 시작 전) 서브시스템은 뺌
  missing() {
    const begun = this.starts(), rows = this.rows();
    if (!rows.length) return [];
    const now = this.thisWeek(), index = WeekActual.index(rows), names = getAllSubsystemNames().filter(s => begun[s]);
    const tasks = WeekActual.leaves(wbsData).concat(WeekActual.leaves(WbsRef.rows)), out = [];
    WeeklyReportManager.getAllWeeks().filter(x => x.endDate < now).forEach(x => {
      const systems = names.filter(s => begun[s] <= x.endDate && !(WeekActual.rowOf(rows, s, x.endDate) || {}).done
        && tasks.some(({ t, chain }) => t.system === s && this._active(t, WeekActual.at(index, chain, x.endDate), x.endDate)));
      if (systems.length) out.push({ week: x.endDate, no: x.weekNum, systems });
    });
    return out;
  },
  _active(t, a, week) { return WBSEngine.planned(t) && a < 100 && (a > 0 || t.pStart <= week); },

  // ---- 작성 완료 뒤 실적이 바뀐 주간보고 ----
  // 이 보고서의 숫자를 바꾼 등록 (지난 주 실적을 작성 완료보다 나중에 등록) → 서브시스템 이름들
  changedAfter(rep) {
    if (!rep || rep.status === "DRAFT" || !rep.updatedAt || !this.pastWeek(rep.endDate)) return [];
    const since = s => DayUtil.norm((rep.numAt || {})[s] || rep.updatedAt), systems = this._systemsOf(rep), index = this._index();   // numAt: 숫자를 업데이트한 시각 (서브시스템마다 — 다른 PL 의 것은 그대로 남음)
    return [...new Set(this.rows().filter(r => r._upd && r.week <= rep.endDate && systems.includes(r.system) && DayUtil.norm(r._upd) > since(r.system)
      && String(r._upd).slice(0, 10) > r.week && Object.keys(r.v || {}).some(u => this._lastWeek(index.get(u), rep.endDate) === r.week)).map(r => r.system))];
  },
  // 목록의 보고서마다 부르므로 기록이 그대로면 다시 만들지 않음
  _index() {
    const k = this.rows().map(r => r._upd).join();
    if (!this._idx || this._idx.k !== k || this._idx.rows !== actualsData) this._idx = { k, rows: actualsData, map: WeekActual.index(this.rows()) };
    return this._idx.map;
  },
  _lastWeek(list, week) { return (list || []).reduce((a, [w]) => (w <= week ? w : a), ""); },
  // 업데이트한 시각: 마지막 등록보다 늦게 (서버와 PC 의 시계가 조금 달라도 다시 「변경됨」으로 보이지 않게)
  after(now) { return this.rows().reduce((a, r) => { const u = DayUtil.norm(r._upd); return u > a ? u : a; }, now); },
  _systemsOf(rep) { const sc = WeeklyReportManager.reportScope(rep); return WeeklyReportManager.scopeSystems(sc.scope, sc.value); },
  staleReports() { return (weeklyReportsData || []).filter(r => this.changedAfter(r).length); }
};
window.WeekView = WeekView;

// =============================================================================
// 지난 주 실적 보기 · 등록 (WeekView) — 기준일이 지난 주면 화면의 실적을 그 주에 등록한 값으로 바꿔 보임
// -----------------------------------------------------------------------------
//  - 화면 행(wbsData)의 최하위 Task 에 그 주의 값을 넣고, 지금 값은 행의 _ov 에 둠
//    { w: 그 주, live: { a, s, e } 지금 실적 · 실제 시작 · 종료일, a · s · e: 화면에 넣은 값 }
//    저장 · 비교 · 내보내기는 DataRegistry.get("wbsData") → live() 가 지금 값으로 돌려 줌
//  - 화면에서 고친 값은 어느 길(표 · 패널 · 붙여넣기 · 채우기)로 고쳤든 capture() 가 찾아 그 주의 기록(actualsData)에 적음.
//    그 뒤 주에 따로 등록한 값이 없으면 지금 실적도 같은 값 (뒤 주는 앞 주 값을 이어 받으므로)
//  - 확정한 주(사람이 누른 [실적 확정])의 실적은 잠김 — 지난 주는 capture(), 이번 주는 _guard() 가 저장본 값으로 되돌림. 고치려면 확정 취소
//  - 기록을 시작하기 전 주는 바꾸지 않음 (기록이 없어 지금까지처럼 지금 실적)
//  규칙(기록 모양 · 그 주의 값)은 common/calc/week-actual.js, 확정 창은 modules/wbs/week-confirm.js, 등록 순서 · 알림은 week-register.js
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
    if (!this._on) this._guard();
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
      let denied = 0, closed = 0;
      edits.forEach(({ t, chain }) => {
        const was = WeekActual.at(index, chain, this._on);
        const sys = String(t.system || ""), lock = this.confirmed(sys, this._on);
        if (!lock && this.canRegister(sys)) this._register(t, chain[0], index, was);
        else { if (lock) closed++; else denied++; t.aProg = was; t.aStart = t._ov.s; t.aEnd = t._ov.e; }
      });
      if (denied) showToast(I18N.t("⚠️ 지난 주차 실적은 PM · 담당 PL 만 등록할 수 있습니다. 이번 주 실적은 기준일을 이번 주로 바꾼 뒤 입력해 주세요."), "warning");
      if (closed) this.closedNotice(closed);
      Partition.touch();
    } finally { this._busy = false; }
  },
  _register(t, uid, index, was) {
    const o = t._ov, a = WeekActual.num(t.aProg), s = t.aStart || "", e = t.aEnd || "";
    const later = (index.get(uid) || []).some(([w]) => w > o.w);   // 그 뒤에 따로 등록한 주가 있으면 지금 실적은 그대로
    if (a !== was) {
      const row = this.rowFor(String(t.system || ""), o.w);
      row.v = Object.assign({}, row.v, { [uid]: a });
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

  // ---- 실적 확정 ----
  // 그날(없으면 기준일)이 든 주 — 이번 주까지, 기록을 시작하기 전 주면 "" (확정을 따지지 않음)
  target(iso) { const d = iso || DayUtil.rep(), now = this.thisWeek(); return this.weekEnd(d) >= now ? now : this.pastWeek(d); },
  through(sys) { return WeekActual.through(this.rows().filter(r => r.system === sys)); },
  confirmed(sys, week) { return !!week && WeekActual.covers(this.through(sys), week); },
  // 지금 화면의 실적이 잠겼나 (지난 주를 보는 중이면 그 주, 아니면 이번 주)
  locked(sys) { return this.confirmed(String(sys || ""), this.week() || this.thisWeek()); },
  // 그 주에 확정할 실적이 있는 서브시스템 가운데 확정하지 않은 것 → { week, total, list(가중치가 큰 순) }
  unconfirmed(iso, systems) {
    const names = systems || getAllSubsystemNames(), week = this.target(iso);
    return { week, total: names.length, list: week ? this._left(names, week, this._ctx()) : [] };
  },
  _ctx() { return { begun: this.starts(), index: WeekActual.index(this.rows()), tasks: WeekActual.leaves(wbsData).concat(WeekActual.leaves(WbsRef.rows)) }; },
  _left(names, week, { begun, index, tasks }) {
    const now = week === this.thisWeek(), prev = DayUtil.addDays(week, -7), need = new Set(), rest = new Set(names.filter(s => (begun[s] ? begun[s] <= week : now) && !this.confirmed(s, week)));
    tasks.forEach(({ t, chain }) => {
      const s = String(t.system || "");
      if (!rest.has(s) || need.has(s) || !WBSEngine.planned(t)) return;
      // 그 주에 할 일이 있었나: 앞 주까지 끝나지 않았고, 시작했거나 시작할 때가 됨 (앞 주 기록이 없으면 그 주의 값으로). 이번 주는 저장하지 않은 것까지 지금 실적으로
      const a = now ? WeekActual.num(t._ov ? t._ov.live.a : t.aProg) : WeekActual.at(index, chain, week), was = begun[s] && begun[s] < week ? WeekActual.at(index, chain, prev) : a;
      if (was < 100 && (a > 0 || t.pStart <= week)) need.add(s);
    });
    return names.filter(s => need.has(s)).sort((x, y) => WBSEngine.sysWeight(y) - WBSEngine.sysWeight(x));
  },
  // 확정하지 않은 서브시스템인가 — u 는 unconfirmed() 의 결과 (작성 완료한 보고서는 확정한 숫자라 u 가 없음)
  isOff(u, sys) { return !!u && u.list.includes(sys); },
  _names({ list }) { return list.length > 1 ? I18N.tf("{s} 외 {n}개", { s: list[0], n: list.length - 1 }) : list[0]; },
  // 화면의 한 줄 안내 · 보고서 표 아래의 한 줄 (모두 확정했으면 "")
  noticeText(u) {
    return !u || !u.list.length ? "" : I18N.tf(u.week === this.thisWeek() ? "금주 실적 미확정: {s} (전체 {t}개 중 {n}개)" : "{d} 주차 실적 미확정: {s} (전체 {t}개 중 {n}개)", { s: this._names(u), t: u.total, n: u.list.length, d: u.week });
  },
  footText(u) {
    return !u || !u.list.length ? "" : I18N.tf("※ 회색은 금주 실적 미확정 서브시스템입니다. ({s} / 전체 {t}개 중 {n}개)", { s: this._names(u), t: u.total, n: u.list.length });
  },
  // 화면의 안내 한 줄 (누르면 확정 창) · 회색 글자 클래스
  lineHtml(u) { const t = this.noticeText(u); return t ? `<button type="button" class="uc-line" data-click="WeekConfirm.open" title="${escapeAttr(I18N.t("누르면 확정하지 않은 서브시스템을 봅니다"))}"><span data-i18n-skip>${escapeHtml(t)}</span></button>` : ""; },
  cls(u, sys) { return this.isOff(u, sys) ? " uc" : ""; },
  tmpTag(u) { const t = this.tmpText(u); return t ? ` <span class="uc-tag">${escapeHtml(t)}</span>` : ""; },
  tmpText(u) { return u && u.list.length ? I18N.t("잠정") : ""; },

  // 확정 · 확정 취소 (저장까지) — week 까지의 확정하지 않은 주가 함께 확정되고, 취소하면 week 뒤의 확정도 함께 취소됨 (주는 앞에서부터 이어짐)
  async confirm(systems, week) {
    this.capture();
    const begun = this.starts(), who = AuthManager.getCurrentUser(), by = who.name || who.empNo || "", now = DayUtil.stamp(), fresh = systems.filter(s => !begun[s]);
    return this._write(() => {
      if (fresh.length) actualsData = WeekActual.record({ wbs: this.live(), rows: this.rows(), systems: fresh, week, now, who: by }).rows;
      systems.forEach(s => Object.assign(this.rowFor(s, week), { confirmAt: now, confirmBy: by }));
    });
  },
  async unconfirm(systems, week) {
    return this._write(() => this.rows().filter(r => systems.includes(r.system) && r.confirmAt && WeekActual.covers(r.week, week)).forEach(r => Object.assign(r, { confirmAt: "", confirmBy: "" })));
  },
  async _write(change) {
    while (SyncManager._busy) await new Promise(r => setTimeout(r, 50));   // 앞의 저장이 끝난 뒤
    const was = DataRegistry.clone(this.rows());
    change();
    Partition.touch();
    const r = await SyncManager.save(["wbsData", "actualsData"], { notify: false });
    if (!r.ok && !r.nothing) { actualsData = was; Partition.touch(); }   // 저장하지 못했으면 확정하지 않은 것
    rebuildAll();
    return r;
  },
  // 이번 주를 확정한(저장된) 서브시스템: 어느 길로 고쳤든 실적은 저장본 값으로 (서버 역할도 같은 규칙 — WeekActual.keep)
  _guard() {
    if (!SyncManager.baseReady()) return;   // 여는 중 — 고친 것이 없고, 여기서 기준본을 읽으면 프로그램이 채운 기본값이 「저장 안 한 변경」이 됨
    const done = SyncManager.baselineVal.actualsData, was = SyncManager.baselineVal.wbsData, now = this.thisWeek();
    if (!done || !was) return;
    const closed = [...done].filter(([, rows]) => Array.isArray(rows) && WeekActual.covers(WeekActual.through(rows), now)).map(([sys]) => sys);
    if (!closed.length) return;
    const recs = [...done.values()].flat();
    let n = 0;
    WeekActual.changed(wbsData.filter(t => t && closed.includes(t.system)), [...was.values()].flat(), recs, now).forEach(([t, want, typed]) => { WeekActual._put(t, want); if (typed) n++; });
    if (n) this.closedNotice(n);
  },
  closedNotice(n) { showToast(I18N.tf("🔒 확정한 실적 {n}건은 바뀌지 않습니다. 고치려면 먼저 [실적 확정] 창에서 확정을 취소하세요.", { n }), "warning"); },

  // ---- 확정하지 않은 지난 주 ----
  // 오늘(이 PC 의 날짜) 전에 끝난 주 가운데 실적을 확정하지 않은 서브시스템 → [{ week, no, systems }] (오래된 주부터)
  missing() {
    const names = getAllSubsystemNames(), now = this.thisWeek(), out = [];
    if (!this.rows().length) return out;
    const ctx = this._ctx(), first = this._first();
    WeeklyReportManager.getAllWeeks().filter(x => x.endDate < now && x.endDate >= first).forEach(x => {
      const systems = this._left(names, x.endDate, ctx).sort((a, b) => names.indexOf(a) - names.indexOf(b));
      if (systems.length) out.push({ week: x.endDate, no: x.weekNum, systems });
    });
    return out;
  },

  // ---- 작성 완료 뒤 실적이 바뀐 주간보고 ----
  // 작성 완료보다 나중에 그 주까지의 실적이 바뀐 서브시스템 이름들
  changedAfter(rep) {
    if (!rep || rep.status === "DRAFT" || !rep.updatedAt) return [];
    const since = DayUtil.norm(rep.updatedAt), systems = this.systemsOf(rep), index = this._index();
    return [...new Set(this.rows().filter(r => r._upd && r.week <= rep.endDate && systems.includes(r.system) && DayUtil.norm(r._upd) > since
      && (!r.base || DayUtil.norm(r._upd) > WeekActual.baseAt(r))   // 기록을 시작한 주의 첫 기록은 바뀐 것이 아님
      && Object.keys(r.v || {}).some(u => this._lastWeek(index.get(u), rep.endDate) === r.week)).map(r => r.system))];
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
  systemsOf(rep) { const sc = WeeklyReportManager.reportScope(rep); return WeeklyReportManager.scopeSystems(sc.scope, sc.value); },
  staleReports() { return (weeklyReportsData || []).filter(r => this.changedAfter(r).length); }
};
window.WeekView = WeekView;

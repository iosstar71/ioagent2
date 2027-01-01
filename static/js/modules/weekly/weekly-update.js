// =============================================================================
// 작성 완료한 주간보고의 숫자 업데이트 (WeeklyReportManager 의 한 부분) — 지난 주차 실적을 나중에 등록 · 수정했을 때
// -----------------------------------------------------------------------------
//  - 어느 보고서의 숫자가 바뀌었나: WeekView.changedAfter. 그 주차의 보고서를 함께 고침
//    (실적이 바뀐 보고서 = 업데이트하는 사람이 등록할 수 있는 서브시스템의 줄 + 전체 진척률, 같은 주차의 다른 보고서 = 전체 진척률만)
//  - 업데이트한 시각은 서브시스템마다 (numAt) — 다른 PL 이 바꾼 것은 그 PL 이 업데이트할 때까지 「실적 변경됨」으로 남음
//  - 숫자만 다시 계산: 사람이 쓴 요약 · 현안 · 내용은 그대로, 판 번호 +1, 누가 · 무엇 때문에 고쳤는지 updateNote
//  - PL 은 자기가 쓸 수 없는 보고서(종합 · 다른 서브시스템)도 숫자만 고칠 수 있음 (서버 역할이 숫자 칸만 받음 — ServerRules.reportNumbers)
// =============================================================================
Object.assign(WeeklyReportManager, {
  // 이 사람이 업데이트할 수 있는 보고서 (PM 모두 · PL 담당 서브시스템의 실적이 바뀐 것)
  staleForMe() { return WeekView.staleReports().filter(r => this.canUpdate(r)); },
  canUpdate(rep) { return !ProjectContext.readOnly() && WeekView.changedAfter(rep).some(s => WeekView.canRegister(s)); },

  async updateStale() {
    if (!this.confirmLeave(() => this.updateStale())) return;
    const weeks = [...new Set(this.staleForMe().map(r => r.weekNo))];
    for (const n of weeks) if (!(await BodyLoad.week(n))) return;
    const stale = new Map(this.staleForMe().map(r => [r.id, WeekView.changedAfter(r)])), who = AuthManager.getCurrentUser();
    let n = 0;
    weeks.forEach(no => {
      const reps = weeklyReportsData.filter(r => r.weekNo === no && r.status !== "DRAFT" && r.snapshot);
      const systems = [...new Set(reps.flatMap(r => stale.get(r.id) || []))];
      reps.forEach(rep => {
        const day = rep.snapshot.reportDate, inWeek = day >= rep.startDate && day <= rep.endDate;
        WeekView.asOf(inWeek ? day : rep.endDate, () => this._renumber(rep, stale.has(rep.id)), true);
        rep.revision = (parseInt(rep.revision, 10) || 0) + 1;
        const mine = systems.filter(s => WeekView.canRegister(s)), at = WeekView.after(DayUtil.stamp());
        rep.numAt = Object.assign({}, rep.numAt, ...mine.map(s => ({ [s]: at })));
        rep.updatedBy = who.empNo || "";
        rep.updateNote = { by: who.name || "", at: DayUtil.today(), sys: mine };
        n++;
      });
    });
    const res = await SyncManager.save(["weeklyReportsData"], { notify: false });
    if (!res.ok && !res.busy) return;   // 다른 저장이 도는 중이면 이어서 저장됨
    if (this.currentWeekReport) this.openReport(this.currentWeekReport.weekNo, this.scope, this.scopeValue);
    if (document.getElementById("tab-weekly-report").classList.contains("active")) this.render();
    showToast(I18N.tf("✅ 주간보고 {n}건을 등록한 실적으로 업데이트했습니다.", { n }));
  },

  // 보고서 하나의 숫자 — 그 주의 실적으로 바꿔 놓은 상태(WeekView.asOf)에서 부름. all: 모든 숫자 (아니면 전체 진척률만)
  _renumber(rep, all) {
    const m = WeeklyExport._metrics(), s = rep.snapshot;
    s.metrics = Object.assign({}, s.metrics, { totalPlan: m.totalPlan, totalActual: m.totalActual, achieveRate: m.achieveRate });
    if (!all) return;
    const now = WeeklyExport.takeSnapshot(rep);
    const mine = new Set(getAllSubsystemNames().filter(x => WeekView.canRegister(x)));
    this._renumberMine(s, now, m, mine);
    if (!WbsRef.rows.length) s.baseline = now.baseline;
    const byUid = new Map(wbsData.filter(t => mine.has(t.system)).map(t => [t._uid, t]));
    (rep.currentWeekTasks || []).forEach(row => {
      const t = row.manual ? null : byUid.get(row.wbsUid);
      if (!t || Metrics.f1(t.aProg) === Metrics.f1(row.aProg)) return;
      const auto = !ExecDeck.cleanDetail(row) || /^계획종료 .*경과\)$/.test(ExecDeck.cleanDetail(row));   // 사람이 고쳐 쓴 내용은 그대로
      Object.assign(row, { pProg: t.pProg, aProg: t.aProg, aStart: t.aStart, aEnd: t.aEnd, status: this._weekStatus(t, rep) });
      if (auto && row.detail) row.detail = this._autoDetail(t, rep);
    });
  },
  // 등록할 수 있는 서브시스템의 줄만 — 다른 서브시스템의 줄은 저장된 것 그대로 (서버 역할도 같은 규칙으로 받음)
  _renumberMine(s, now, m, mine) {
    const put = (was, rows, sys) => {
      const next = new Map((rows || []).filter(r => mine.has(sys(r))).map(r => [sys(r), r]));
      return (was || []).map(r => next.get(sys(r)) || r);
    };
    s.metrics.subsystemRows = put(s.metrics.subsystemRows, m.subsystemRows, r => r[1]);
    s.metrics.sysRaw = Object.assign({}, s.metrics.sysRaw, ...Object.keys(m.sysRaw).filter(k => mine.has(k)).map(k => ({ [k]: m.sysRaw[k] })));
    s.sdlc = (s.sdlc || []).map(g => { const n = (now.sdlc || []).find(x => x.name === g.name); return n ? Object.assign({}, g, { rows: put(g.rows, n.rows, r => r[1]) }) : g; });
    s.reqProg = put(s.reqProg, now.reqProg, r => r.sys);
    s.delayed = (s.delayed || []).filter(r => !mine.has(r.system)).concat((now.delayed || []).filter(r => mine.has(r.system)));
  },

  // 금주 Task 의 상태 · 프로그램이 넣는 내용 (보고서를 만들 때 · 숫자를 업데이트할 때 같은 글)
  _weekStatus(t, week) { return this.isOverdue(t, week.startDate) ? "지연" : this._taskStatus(t); },
  _autoDetail(t, week) {
    const st = this._weekStatus(t, week), now = Metrics.f1(t.aProg);
    if (Metrics.isDone(st)) return `${t.name} 완료 (${t.output || "Task 완료"})`;
    if (this.isOverdue(t, week.startDate)) return `⚠️ ${t.name} 지연 — 계획종료 ${t.pEnd} (${this.overdueDays(t, week.endDate)}일 경과), 현재 진척률 ${now}%`;
    if (st === "지연") return `${t.name} 지연 (계획 ${Metrics.f1(t.pProg)}% · 실적 ${now}%)`;
    return Metrics.isProg(st) ? `${t.name} 진행 중 (현재 진척률 ${now}%)` : `${t.name} 착수 준비`;
  },

  // 작성 화면 위 · 목록의 표시
  updateNoteText(rep) {
    const u = rep && rep.updateNote;
    return u ? I18N.tf("{s} 실적 변경으로 업데이트 · {d} · {n}", { s: (u.sys || []).join(", "), d: u.at, n: u.by }) : "";
  },
  staleHtml(rep) {
    if (!WeekView.changedAfter(rep).length) return "";
    return `<div class="wr-stale"><b>${escapeHtml(I18N.t("작성 완료 후 실적이 변경되었습니다."))}</b>${this.canUpdate(rep)
      ? ` <button type="button" class="btn btn-xs" data-btn="apply" data-click="WeeklyReportManager.updateStale">${escapeHtml(I18N.t("업데이트"))}</button>` : ""}</div>`;
  }
});

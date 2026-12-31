// =============================================================================
// 보고서 자료 한 곳 (ReportData) — 주간보고 PPT(ExecDeck) · 주간보고 보기 · HTML(HtmlWeeklyReport) · 메일(MailReport) · 보고 화면(ReportTabs)이 같은 자료를 씀
//  한 주차의: 주차 · 다음 주차, 종합본(buildWeekIntegrated), PM 보고(저장본 → 종합 → 작성 중 → 자동), 서브시스템 보고(저장본 → 작성 중 → 자동),
//  작성 완료 · 미작성 서브시스템, 진척 자료(WeeklyExport.data), 문서 번호 · 파일 이름
//  보고서마다 다른 것은 그 보고서가 이 자료에서 고름 (메일은 저장본만 = saved)
// =============================================================================
var ReportData = {
  // 보고 주차: 고른 주차 → 주간보고 목록에서 보던 주차 → 보고 화면의 주차 → 마지막 주차
  weekNum(weekNum) {
    if (weekNum) return parseInt(weekNum, 10);
    if (WeeklyReportManager.listWeek) return parseInt(WeeklyReportManager.listWeek, 10);
    return ExecReport.week();
  },
  // opts.strict: 그 주차가 없으면 null (PPT) — 아니면 마지막 주차 · 기준일로 채움
  //  지난 주차는 그 주에 등록한 실적으로 (WeekView.asOf — 안에서 보고서마다 다시 계산하지 않게 여기서 한 번)
  week(weekNum, opts = {}) {
    const wObj = (WeeklyReportManager.getAllWeeks() || []).find(w => w.weekNum === this.weekNum(weekNum));
    return WeekView.asOf(wObj ? wObj.endDate : "", () => this._week(weekNum, opts));
  },
  _week(weekNum, opts) {
    const Wm = WeeklyReportManager, weeks = Wm.getAllWeeks() || [], wn = this.weekNum(weekNum), rep = DayUtil.rep();
    /** @type {any} */
    let wObj = weeks.find(w => w.weekNum === wn);
    if (!wObj && opts.strict) return null;
    wObj = wObj || weeks[weeks.length - 1] || { weekNum: wn, startDate: rep, endDate: rep, fullLabel: I18N.tf("{n}주차", { n: wn }) };
    const nextWObj = weeks.find(w => w.weekNum === wObj.weekNum + 1) || null;
    const integ = Wm.buildWeekIntegrated(wObj.weekNum) || {};
    const order = getAllSubsystemNames();
    const live = Wm.currentWeekReport && Wm.currentWeekReport.weekNo === wObj.weekNum ? Wm.currentWeekReport : null;
    const liveAll = live && (live.scope || "ALL") === "ALL" ? live : null;
    const saved = { ALL: Wm._findSaved(wObj, "ALL", "") || null, SYS: {} };
    order.forEach(sy => { saved.SYS[sy] = Wm._findSaved(wObj, "SYS", sy) || null; });
    const auto = (scope, sy) => { try { return Wm.buildReport(wObj, scope, sy); } catch (e) { console.warn("[ReportData] auto report", scope, sy, e); return null; } };
    const blank = sy => ({ scope: "SYS", scopeValue: sy, startDate: wObj.startDate, endDate: wObj.endDate, currentWeekTasks: [], nextWeekTasks: [], issuesNotes: "", status: "AUTO" });
    const sysReps = order.map(sy => saved.SYS[sy] || (live && live.scope === "SYS" && live.scopeValue === sy ? live : null) || auto("SYS", sy) || blank(sy));
    const isDone = r => !!r && (r.status || "DONE") === "DONE";
    const done = order.filter(sy => isDone(saved.SYS[sy]));
    const pmAuto = saved.ALL ? null : auto("ALL", "");
    const data = WeeklyExport.data(integ);
    const yr = wObj.year || String(wObj.startDate || rep).slice(0, 4);
    const wk = String(wObj.weekNum).padStart(2, "0");
    const code = String(WeeklyExport.fileCode() || "PRJ").replace(/^SK[-_]?/i, "") || "PRJ";
    return {
      weekNum: wObj.weekNum, wObj, nextWObj, integ, live, liveAll, saved, pmAuto, order, sysReps, done,
      missing: order.filter(sy => done.indexOf(sy) === -1),
      // PM 보고 칸: 저장본 → 종합본 → 작성 중 → 자동 중 먼저 채워진 것
      pmField: f => [saved.ALL, integ, liveAll, pmAuto].map(x => String((x && x[f]) || "").trim()).find(Boolean) || "",
      data, metrics: data.metrics || {},
      projName: data.projectName || projectConfig.projectName || I18N.t("프로젝트"),
      author: integ.author || (AuthManager.getCurrentUser() || {}).name || "",
      yr, wk, docNo: `${code}_주간보고서_${yr}W${wk}`,
      fileName: ext => `${ProjectCode.fileHead()}_주간보고서_${yr}W${wk}_${DayUtil.today().replace(/-/g, "")}.${ext}`
    };
  }
};
window.ReportData = ReportData;

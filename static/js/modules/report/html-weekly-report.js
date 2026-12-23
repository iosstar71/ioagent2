// =============================================================================
// 주간보고 자료 모으기 (HtmlWeeklyReport.collect) — [보고 > 주간보고 보기](WeeklyView) 가 씀
//  PM 총괄 · 서브시스템 보고 문구, 진척 숫자 · S-커브 자료, WBS · 요구사항 · VOC · 결함 · 회의 · 패치 (선택한 주차 기준)
// =============================================================================

var HtmlWeeklyReport = {
  collect(weekNum) {
    const cfg = (typeof projectConfig !== "undefined" && projectConfig) ? projectConfig : {};
    const subs = (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) ? subsystemsMeta : [];
    const wbs = (typeof wbsData !== "undefined" && Array.isArray(wbsData)) ? wbsData : [];
    const reqs = (typeof reqMasterData !== "undefined" && Array.isArray(reqMasterData)) ? reqMasterData : [];
    const vocs = (typeof vocData !== "undefined" && Array.isArray(vocData)) ? vocData : [];
    const defects = (typeof defectData !== "undefined" && Array.isArray(defectData)) ? defectData : [];
    const meetings = (typeof meetingsData !== "undefined" && Array.isArray(meetingsData)) ? meetingsData : [];
    const patches = (typeof patchData !== "undefined" && Array.isArray(patchData)) ? patchData : [];

    // 주차 자료는 ReportData 한 곳 (PPT · 메일과 같은 자료)
    const d = ReportData.week(weekNum);
    const wn = d.weekNum, wObj = d.wObj, nextWObj = d.nextWObj || { startDate: wObj.endDate || "", endDate: wObj.endDate || "" }, integ = d.integ;
    const pmSaved = d.saved.ALL, order = d.order, yr = d.yr, wk = d.wk, docNo = d.docNo;
    const sysReports = d.sysReps.map((rep, i) => {
      const sy = order[i], meta = subs.find(s => (s.name || s.code) === sy) || {};
      return {
        id: rep.id || `WR-W${wObj.weekNum}-S-${sy}`, system: sy, author: rep.author || meta.pm || "-", status: rep.status || "AUTO",
        currentWeekSummary: rep.currentWeekSummary || "", nextWeekSummary: rep.nextWeekSummary || "", issuesNotes: rep.issuesNotes || "",
        currentWeekTasks: Array.isArray(rep.currentWeekTasks) ? rep.currentWeekTasks : [], nextWeekTasks: Array.isArray(rep.nextWeekTasks) ? rep.nextWeekTasks : []
      };
    });
    const expData = d.data, metrics = d.metrics;
    const planCurve = expData.planCurve || [];
    const pmSrc = pmSaved || (integ.currentWeekSummary || integ.nextWeekSummary || integ.issuesNotes ? integ : null) || d.liveAll || d.pmAuto || integ;
    const pickPmField = d.pmField;
    const doneCnt = sysReports.filter(r => r.status === "DONE").length;

    return {
      docNo,
      fileName: d.fileName("html"),
      doneCnt,
      totalSys: order.length,
      payload: {
        project: {
          name: cfg.projectName || "프로젝트",
          start: cfg.projectStartDate || `${yr}-01-01`,
          end: cfg.projectEndDate || `${yr}-12-31`,
          refDate: cfg.reportDate || wObj.startDate || DayUtil.today(),
          weekLabel: (integ && integ.weekLabel) || wObj.fullLabel || `${yr}년 ${wObj.weekNum}주차`,
          weekNo: wObj.weekNum || wn,
          startDate: wObj.startDate || "",
          endDate: wObj.endDate || "",
          nextStartDate: (integ && integ.nextStartDate) || nextWObj.startDate || "",
          nextEndDate: (integ && integ.nextEndDate) || nextWObj.endDate || "",
          author: pmSrc.author || (typeof AuthManager !== "undefined" && AuthManager.getCurrentUser ? (AuthManager.getCurrentUser() || {}).name : "") || "PM",
          milestones: Array.isArray(cfg.milestones) ? cfg.milestones : []
        },
        subsystems: subs.map(s => ({
          domain: s.domain || "공통",
          code: s.name || s.code,
          name: s.name || s.code,
          pm: s.pm || "",
          weight: s.weight || 0
        })),
        metrics,
        planCurve,
        pmReport: {
          id: pmSrc.id || `WR-${yr}-W${wk}-ALL`,
          author: pmSrc.author || "PM",
          status: pmSaved ? (pmSaved.status || "DONE") : (doneCnt ? "INTEGRATED" : "AUTO"),
          currentWeekSummary: pickPmField("currentWeekSummary"),
          nextWeekSummary: pickPmField("nextWeekSummary"),
          issuesNotes: pickPmField("issuesNotes")
        },
        sysReports,
        // 외부 의존 · 선행 현안 (종합 보고서 기준, PPT 와 같은 자료) — 작성 완료본은 그때 실린 줄, 아니면 지금 자료
        depReport: expData.depReport || [],
        wbs: wbs.map(t => ({
          id: t.id, level: t.level, system: t.system, name: t.name, reqId: t.reqId || "",
          pStart: t.pStart || "", pEnd: t.pEnd || "", aStart: t.aStart || "", aEnd: t.aEnd || "",
          pProg: Math.round(parseFloat(t.pProg) || 0), aProg: Math.round(parseFloat(t.aProg) || 0),
          owner: t.owner || "", output: t.output || "", pred: t.pred || "",
          isLeaf: !!t.isLeaf, status: t.status || ""
        })),
        reqs,
        vocs,
        defects,
        meetings,
        patches
      }
    };
  }
};
window.HtmlWeeklyReport = HtmlWeeklyReport;

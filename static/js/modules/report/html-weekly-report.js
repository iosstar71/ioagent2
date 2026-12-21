// =============================================================================
// 주간보고 자료 모으기 (HtmlWeeklyReport.collect) — [보고 > 주간보고 보기](WeeklyView) 가 씀
//  PM 총괄 · 서브시스템 보고 문구, 진척 숫자 · S-커브 자료, WBS · 요구사항 · VOC · 결함 · 회의 · 패치 (선택한 주차 기준)
// =============================================================================

var HtmlWeeklyReport = {
  _resolveWeek(weekNum) {
    if (weekNum) return parseInt(weekNum, 10);
    if (typeof WeeklyReportManager !== "undefined" && WeeklyReportManager.listWeek) return parseInt(WeeklyReportManager.listWeek, 10);
    if (typeof ExecReport !== "undefined" && typeof ExecReport.week === "function") return ExecReport.week();
    if (typeof WeeklyReportManager !== "undefined" && typeof WeeklyReportManager.getAllWeeks === "function") {
      const ws = WeeklyReportManager.getAllWeeks();
      if (ws && ws.length) return ws[ws.length - 1].weekNum;
    }
    return 1;
  },

  collect(weekNum) {
    const cfg = (typeof projectConfig !== "undefined" && projectConfig) ? projectConfig : {};
    const subs = (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) ? subsystemsMeta : [];
    const wbs = (typeof wbsData !== "undefined" && Array.isArray(wbsData)) ? wbsData : [];
    const reqs = (typeof reqMasterData !== "undefined" && Array.isArray(reqMasterData)) ? reqMasterData : [];
    const vocs = (typeof vocData !== "undefined" && Array.isArray(vocData)) ? vocData : [];
    const defects = (typeof defectData !== "undefined" && Array.isArray(defectData)) ? defectData : [];
    const meetings = (typeof meetingsData !== "undefined" && Array.isArray(meetingsData)) ? meetingsData : [];
    const patches = (typeof patchData !== "undefined" && Array.isArray(patchData)) ? patchData : [];

    const wn = this._resolveWeek(weekNum);
    const Wm = WeeklyReportManager;
    const weeks = (typeof Wm !== "undefined" && typeof Wm.getAllWeeks === "function") ? (Wm.getAllWeeks() || []) : [];
    const wObj = weeks.find(w => w.weekNum === wn) || weeks[weeks.length - 1] || {
      weekNum: wn, startDate: cfg.reportDate || "", endDate: cfg.reportDate || "", fullLabel: `${wn}주차`
    };
    const nextWObj = weeks.find(w => w.weekNum === (wObj.weekNum + 1)) || {
      startDate: wObj.endDate || "", endDate: wObj.endDate || ""
    };

    const integ = (typeof Wm !== "undefined" && typeof Wm.buildWeekIntegrated === "function")
      ? Wm.buildWeekIntegrated(wObj.weekNum) : {};
    const pmSaved = (typeof Wm !== "undefined" && typeof Wm._findSaved === "function")
      ? (Wm._findSaved(wObj, "ALL", "") || null) : null;
    const curLive = (typeof Wm !== "undefined" && Wm.currentWeekReport && Wm.currentWeekReport.weekNo === wObj.weekNum)
      ? Wm.currentWeekReport : null;
    const liveAll = (curLive && (curLive.scope || "ALL") === "ALL") ? curLive : null;
    let pmAuto = null;
    if (!pmSaved && typeof Wm !== "undefined" && typeof Wm.buildReport === "function") {
      try { pmAuto = Wm.buildReport(wObj, "ALL", ""); } catch (e) {}
    }
    const order = (typeof getAllSubsystemNames === "function")
      ? getAllSubsystemNames() : subs.map(s => s.name || s.code);

    const sysReports = order.map(sy => {
      let rep = (typeof Wm !== "undefined" && typeof Wm._findSaved === "function") ? Wm._findSaved(wObj, "SYS", sy) : null;
      if (!rep && curLive && curLive.scope === "SYS" && curLive.scopeValue === sy) rep = curLive;
      if (!rep && typeof Wm !== "undefined" && typeof Wm.buildReport === "function") {
        try { rep = Wm.buildReport(wObj, "SYS", sy); } catch (e) {}
      }
      rep = rep || {};
      const meta = subs.find(s => (s.name || s.code) === sy) || {};
      return {
        id: rep.id || `WR-W${wObj.weekNum}-S-${sy}`,
        system: sy,
        author: rep.author || meta.pm || "-",
        status: rep.status || "AUTO",
        currentWeekSummary: rep.currentWeekSummary || "",
        nextWeekSummary: rep.nextWeekSummary || "",
        issuesNotes: rep.issuesNotes || "",
        currentWeekTasks: Array.isArray(rep.currentWeekTasks) ? rep.currentWeekTasks : [],
        nextWeekTasks: Array.isArray(rep.nextWeekTasks) ? rep.nextWeekTasks : []
      };
    });

    const expData = (typeof WeeklyExport !== "undefined" && typeof WeeklyExport.data === "function")
      ? WeeklyExport.data(integ) : {};
    const metrics = expData.metrics || (typeof WeeklyExport !== "undefined" && WeeklyExport._metrics ? WeeklyExport._metrics() : {
      totalPlan: 0, totalActual: 0, achieveRate: "0", subsystemRows: []
    });
    const planCurve = (expData.planCurve && expData.planCurve.length)
      ? expData.planCurve
      : ((typeof WeeklyExport !== "undefined" && WeeklyExport._planCurve) ? WeeklyExport._planCurve() : []);

    const codeRaw = (typeof WeeklyExport !== "undefined" && WeeklyExport.fileCode)
      ? (String(WeeklyExport.fileCode() || "PRJ").replace(/^SK[-_]?/i, "") || "PRJ") : "PRJ";
    const yr = wObj.year || String(wObj.startDate || cfg.reportDate || new Date().getFullYear()).slice(0, 4);
    const wk = String(wObj.weekNum || wn).padStart(2, "0");
    const docNo = `${codeRaw}_주간보고서_${yr}W${wk}`;

    const pmSrc = pmSaved || (integ && (integ.currentWeekSummary || integ.nextWeekSummary || integ.issuesNotes) ? integ : null) || liveAll || pmAuto || integ || {};
    const pickPmField = field => {
      const cands = [
        pmSaved && pmSaved[field],
        integ && integ[field],
        liveAll && liveAll[field],
        pmAuto && pmAuto[field]
      ];
      for (let i = 0; i < cands.length; i++) {
        const s = String(cands[i] || "").trim();
        if (s) return s;
      }
      return "";
    };
    const doneCnt = sysReports.filter(r => r.status === "DONE").length;

    return {
      docNo,
      fileName: `${ProjectCode.fileHead()}_주간보고서_${yr}W${wk}_${DayUtil.today().replace(/-/g, "")}.html`,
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

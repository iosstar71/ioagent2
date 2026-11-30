// =============================================================================
// 인터랙티브 HTML 주간보고 생성 · 미리보기 · 단일 파일 다운로드 (HtmlWeeklyReport)
// - 100% 오프라인 단일 HTML (외부 CDN 없음, file:// 환경 완벽 동작)
// - PM 총괄 문구 · 서브시스템 담당자 문구 · S-커브 · 로드맵 · 회의(실적/계획) ·
//   패치 일정 · 요구사항/결함/VOC 통합 검색 + 클릭 상세 드로어(연계 항목 교차 이동)
// =============================================================================

var HtmlWeeklyReport = {
  _lastBlobUrl: null,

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

  _getLogoSrc() {
    try {
      const img = document.querySelector(".brand-logo-lg, .g-brand-logo, .header-logo");
      if (img && img.src && img.src.startsWith("data:image/")) return img.src;
    } catch (e) {}
    return "";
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
    const order = (typeof getAllSubsystemNames === "function")
      ? getAllSubsystemNames() : subs.map(s => s.name || s.code);

    const sysReports = order.map(sy => {
      let rep = (typeof Wm !== "undefined" && typeof Wm._findSaved === "function") ? Wm._findSaved(wObj, "SYS", sy) : null;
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

    const pmSrc = pmSaved || integ || {};
    const doneCnt = sysReports.filter(r => r.status === "DONE").length;

    return {
      docNo,
      fileName: `${docNo}.html`,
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
          currentWeekSummary: pmSrc.currentWeekSummary || "",
          nextWeekSummary: pmSrc.nextWeekSummary || "",
          issuesNotes: pmSrc.issuesNotes || ""
        },
        sysReports,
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
  },

  // preview: 미리보기 창용 (보기 화면을 html-weekly-view.js 파일로 불러옴 — HtmlWeeklyView 머리 주석)
  buildHtml(weekNum, preview) {
    const col = this.collect(weekNum);
    const logoSrc = this._getLogoSrc();
    const isDarkApp = (typeof document !== "undefined" && document.body && document.body.getAttribute("data-theme") === "dark");
    const logoHtml = logoSrc ? `<img class="brand-logo" src="${logoSrc}" alt="IOSTAR-PM">` : "";
    const jsonStr = JSON.stringify(col.payload).replace(/<\/script/gi, "<\\/script");

    const html = `<!DOCTYPE html>
<html lang="ko"${isDarkApp ? ' data-theme="dark"' : ""}>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(col.payload.project.name)} — ${col.payload.project.weekNo}주차 주간보고</title>
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --bg: #F3F5F9; --card: #FFFFFF; --card-sub: #F8FAFC;
    --border: #E2E8F0; --border-strong: #CBD5E1;
    --ink: #0F172A; --sub: #334155; --muted: #64748B;
    --primary: #1E3A8A; --primary-mid: #2563EB; --primary-soft: #EFF6FF;
    --ok: #15803D; --ok-bg: #DCFCE7; --warn: #B45309; --warn-bg: #FEF3C7;
    --danger: #DC2626; --danger-bg: #FEE2E2; --purple: #6D28D9; --purple-bg: #EDE9FE;
    --shadow: 0 1px 3px rgba(15,23,42,0.06), 0 1px 2px rgba(15,23,42,0.04);
    --shadow-lg: 0 12px 32px rgba(15,23,42,0.16); --radius: 12px;
  }
  [data-theme="dark"] {
    --bg: #0B1120; --card: #131C31; --card-sub: #1A253D;
    --border: #25324D; --border-strong: #334569;
    --ink: #F1F5F9; --sub: #CBD5E1; --muted: #94A3B8;
    --primary: #60A5FA; --primary-mid: #3B82F6; --primary-soft: rgba(59,130,246,0.16);
    --ok: #4ADE80; --ok-bg: rgba(34,197,94,0.16); --warn: #FBBF24; --warn-bg: rgba(245,158,11,0.16);
    --danger: #F87171; --danger-bg: rgba(239,68,68,0.18); --purple: #A78BFA; --purple-bg: rgba(139,92,246,0.18);
    --shadow: 0 1px 3px rgba(0,0,0,0.35); --shadow-lg: 0 16px 40px rgba(0,0,0,0.55);
  }
  html { scroll-behavior: smooth; }
  body { font-family: "Pretendard", "Malgun Gothic", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--ink); line-height: 1.5; font-size: 13.5px; padding-bottom: 56px; }
  .topbar { position: sticky; top: 0; z-index: 40; background: var(--card); border-bottom: 1px solid var(--border); box-shadow: var(--shadow); }
  .topbar-inner { max-width: 1360px; margin: 0 auto; padding: 11px 18px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .brand { display: flex; align-items: center; gap: 11px; }
  .brand-logo { height: 28px; width: auto; border-radius: 6px; }
  .brand-badge { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: var(--primary-soft); color: var(--primary); }
  .title-wrap h1 { font-size: 15.5px; font-weight: 800; letter-spacing: -0.02em; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .title-meta { font-size: 12px; color: var(--muted); margin-top: 2px; }
  .top-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .btn { border: 1px solid var(--border-strong); background: var(--card); color: var(--ink); padding: 6px 11px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; transition: all .15s; }
  .btn:hover { background: var(--card-sub); border-color: var(--primary-mid); }
  .btn-primary { background: var(--primary); color: #fff; border-color: var(--primary); }
  [data-theme="dark"] .btn-primary { background: var(--primary-mid); border-color: var(--primary-mid); }
  .subbar { background: var(--card-sub); border-bottom: 1px solid var(--border); }
  .subbar-inner { max-width: 1360px; margin: 0 auto; padding: 7px 18px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .filter-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .filter-label { font-size: 11.5px; font-weight: 700; color: var(--muted); margin-right: 3px; }
  .chip { border: 1px solid var(--border); background: var(--card); color: var(--sub); padding: 4px 11px; border-radius: 999px; font-size: 12px; font-weight: 600; cursor: pointer; transition: all .15s; }
  .chip:hover { border-color: var(--primary-mid); color: var(--primary); }
  .chip.active { background: var(--primary); color: #fff; border-color: var(--primary); }
  [data-theme="dark"] .chip.active { background: var(--primary-mid); border-color: var(--primary-mid); }
  .nav-links { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
  .nav-links a { font-size: 12px; font-weight: 600; color: var(--muted); text-decoration: none; padding: 4px 8px; border-radius: 6px; }
  .nav-links a:hover { background: var(--primary-soft); color: var(--primary); }
  .container { max-width: 1360px; margin: 0 auto; padding: 18px; display: flex; flex-direction: column; gap: 16px; }
  .section-anchor { scroll-margin-top: 114px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow); padding: 16px 18px; }
  .card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
  .card-title { font-size: 14.5px; font-weight: 800; display: flex; align-items: center; gap: 7px; }
  .card-sub { font-size: 12px; color: var(--muted); }
  .hint-pill { font-size: 11px; color: var(--primary); background: var(--primary-soft); padding: 3px 9px; border-radius: 999px; font-weight: 600; }
  .exec-narrative { border-left: 4px solid var(--primary); background: linear-gradient(135deg, var(--card) 0%, var(--card-sub) 100%); }
  .narrative-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
  .narr-box { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; }
  .narr-box.issue { border-color: rgba(220,38,38,0.35); background: var(--danger-bg); }
  [data-theme="dark"] .narr-box.issue { background: rgba(239,68,68,0.12); }
  .narr-label { font-size: 11.5px; font-weight: 800; color: var(--primary); }
  .narr-box.plan .narr-label { color: var(--ok); }
  .narr-box.issue .narr-label { color: var(--danger); }
  .narr-text { font-size: 13px; font-weight: 600; color: var(--ink); line-height: 1.55; white-space: pre-line; }
  .narr-author { font-size: 11px; color: var(--muted); margin-top: auto; padding-top: 4px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
  .kpi-card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); padding: 14px 16px; box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 6px; }
  .kpi-top { display: flex; align-items: center; justify-content: space-between; }
  .kpi-label { font-size: 12px; font-weight: 700; color: var(--muted); }
  .kpi-val { font-size: 24px; font-weight: 800; letter-spacing: -0.02em; }
  .kpi-sub { font-size: 11.5px; color: var(--muted); }
  .prog-track { height: 7px; background: var(--border); border-radius: 999px; overflow: hidden; }
  .prog-fill { height: 100%; border-radius: 999px; background: var(--primary-mid); transition: width .3s; }
  .pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap; }
  .pill-ok { background: var(--ok-bg); color: var(--ok); }
  .pill-warn { background: var(--warn-bg); color: var(--warn); }
  .pill-danger { background: var(--danger-bg); color: var(--danger); }
  .pill-info { background: var(--primary-soft); color: var(--primary); }
  .pill-purple { background: var(--purple-bg); color: var(--purple); }
  .pill-muted { background: var(--card-sub); color: var(--muted); border: 1px solid var(--border); }
  .two-col { display: grid; grid-template-columns: 1.15fr 1fr; gap: 14px; }
  .chart-wrap { position: relative; width: 100%; }
  .chart-svg { width: 100%; height: auto; display: block; }
  .svg-tooltip { position: absolute; pointer-events: none; display: none; background: rgba(15,23,42,0.94); color: #fff; padding: 8px 11px; border-radius: 8px; font-size: 12px; line-height: 1.45; box-shadow: var(--shadow-lg); z-index: 20; min-width: 150px; }
  .roadmap-list { display: flex; flex-direction: column; gap: 9px; }
  .rm-row { display: grid; grid-template-columns: 96px 1fr 72px; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 8px; background: var(--card-sub); border: 1px solid var(--border); }
  .rm-sys { font-weight: 800; font-size: 12.5px; }
  .rm-track { position: relative; height: 20px; background: var(--border); border-radius: 6px; overflow: hidden; }
  .rm-bar-plan { position: absolute; top: 0; bottom: 0; background: rgba(37,99,235,0.22); border-radius: 6px; }
  .rm-bar-act { position: absolute; top: 3px; bottom: 3px; background: var(--primary-mid); border-radius: 4px; }
  .rm-ref-line { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--danger); z-index: 2; }
  .rm-rate { font-size: 11.5px; font-weight: 800; text-align: right; }
  .ms-strip { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 10px; }
  .ms-chip { border: 1px solid var(--border); background: var(--card-sub); color: var(--ink); padding: 5px 9px; border-radius: 8px; font-size: 11.5px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
  .ms-chip:hover { border-color: var(--primary-mid); }
  .ms-chip.past { opacity: 0.72; }
  .ms-chip.next { border-color: var(--primary-mid); background: var(--primary-soft); }
  .acc-list { display: flex; flex-direction: column; gap: 10px; }
  .acc-item { border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: var(--card); }
  .acc-head { padding: 11px 15px; background: var(--card-sub); cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; user-select: none; }
  .acc-head:hover { background: var(--primary-soft); }
  .acc-left { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
  .acc-code { font-size: 14px; font-weight: 800; color: var(--primary); }
  .acc-right { display: flex; align-items: center; gap: 9px; font-size: 12px; }
  .acc-chevron { transition: transform .2s; font-size: 11px; color: var(--muted); }
  .acc-item.open .acc-chevron { transform: rotate(180deg); }
  .acc-body { display: none; padding: 13px 15px; border-top: 1px solid var(--border); }
  .acc-item.open .acc-body { display: block; }
  .sys-narr { display: grid; grid-template-columns: repeat(3, 1fr); gap: 9px; margin-bottom: 12px; }
  .sys-narr-card { padding: 9px 11px; border-radius: 8px; border: 1px solid var(--border); background: var(--card-sub); }
  .sys-narr-card.warn { border-color: rgba(220,38,38,0.35); background: var(--danger-bg); }
  [data-theme="dark"] .sys-narr-card.warn { background: rgba(239,68,68,0.12); }
  .sys-narr-k { font-size: 11px; font-weight: 800; color: var(--muted); margin-bottom: 4px; }
  .sys-narr-card.warn .sys-narr-k { color: var(--danger); }
  .sys-narr-v { font-size: 12.5px; font-weight: 600; color: var(--ink); white-space: pre-line; }
  .task-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }
  .task-box { border: 1px solid var(--border); border-radius: 8px; padding: 9px 11px; }
  .task-box h4 { font-size: 12px; font-weight: 800; margin-bottom: 7px; display: flex; align-items: center; justify-content: space-between; }
  .task-row { padding: 6px 8px; border-radius: 7px; border: 1px solid transparent; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .task-row:hover { background: var(--primary-soft); border-color: var(--primary-mid); }
  .task-row + .task-row { margin-top: 4px; }
  .task-name { font-size: 12px; font-weight: 600; color: var(--ink); }
  .task-meta { font-size: 11px; color: var(--muted); }
  .mtg-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .mtg-col { border: 1px solid var(--border); border-radius: 10px; padding: 11px 13px; background: var(--card-sub); }
  .mtg-col h4 { font-size: 12.5px; font-weight: 800; margin-bottom: 9px; display: flex; align-items: center; justify-content: space-between; }
  .mtg-card { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 9px 11px; cursor: pointer; }
  .mtg-card:hover { border-color: var(--primary-mid); }
  .mtg-card + .mtg-card { margin-top: 7px; }
  .mtg-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px; flex-wrap: wrap; }
  .mtg-title { font-weight: 700; font-size: 12.5px; color: var(--ink); }
  .mtg-info { font-size: 11px; color: var(--muted); }
  .mtg-dec { font-size: 11.5px; color: var(--sub); margin-top: 5px; padding-top: 5px; border-top: 1px dashed var(--border); }
  .tabs-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
  .tab-btns { display: flex; gap: 6px; flex-wrap: wrap; }
  .tab-btn { border: 1px solid var(--border); background: var(--card-sub); color: var(--sub); padding: 5px 11px; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer; }
  .tab-btn.active { background: var(--primary); color: #fff; border-color: var(--primary); }
  [data-theme="dark"] .tab-btn.active { background: var(--primary-mid); border-color: var(--primary-mid); }
  .search-input { border: 1px solid var(--border-strong); background: var(--card); color: var(--ink); padding: 5px 10px; border-radius: 8px; font-size: 12px; min-width: 210px; }
  .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { background: var(--card-sub); color: var(--sub); font-weight: 700; text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
  td { padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: middle; }
  tr:last-child td { border-bottom: none; }
  tbody tr.clickable { cursor: pointer; }
  tbody tr.clickable:hover { background: var(--primary-soft); }
  .empty-row { text-align: center; color: var(--muted); padding: 20px; }
  .drawer-backdrop { position: fixed; inset: 0; background: rgba(15,23,42,0.45); z-index: 90; opacity: 0; pointer-events: none; transition: opacity .2s; }
  .drawer-backdrop.open { opacity: 1; pointer-events: auto; }
  .drawer { position: fixed; top: 0; right: 0; bottom: 0; width: min(500px, 94vw); background: var(--card); border-left: 1px solid var(--border); box-shadow: var(--shadow-lg); z-index: 100; transform: translateX(100%); transition: transform .22s ease; display: flex; flex-direction: column; }
  .drawer.open { transform: translateX(0); }
  .drawer-head { padding: 15px 18px; border-bottom: 1px solid var(--border); display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; background: var(--card-sub); }
  .drawer-title { font-size: 15px; font-weight: 800; margin-top: 4px; line-height: 1.35; }
  .drawer-close { border: 1px solid var(--border-strong); background: var(--card); color: var(--ink); width: 28px; height: 28px; border-radius: 8px; cursor: pointer; font-size: 15px; flex-shrink: 0; }
  .drawer-body { padding: 16px 18px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 12px; }
  .kv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }
  .kv-item { background: var(--card-sub); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; }
  .kv-k { font-size: 11px; font-weight: 700; color: var(--muted); margin-bottom: 2px; }
  .kv-v { font-size: 12.5px; font-weight: 700; color: var(--ink); word-break: break-word; }
  .detail-block { border: 1px solid var(--border); border-radius: 10px; padding: 11px 13px; background: var(--card-sub); }
  .detail-block h5 { font-size: 12px; font-weight: 800; color: var(--primary); margin-bottom: 6px; }
  .detail-block p { font-size: 12.5px; color: var(--sub); line-height: 1.55; white-space: pre-line; }
  .link-chip { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--primary-mid); background: var(--primary-soft); color: var(--primary); padding: 4px 9px; border-radius: 8px; font-size: 11.5px; font-weight: 700; cursor: pointer; margin: 2px 4px 2px 0; }
  .link-chip:hover { background: var(--primary); color: #fff; }
  .agenda-item { padding: 8px 10px; background: var(--card); border: 1px solid var(--border); border-radius: 8px; margin-top: 6px; }
  .agenda-item strong { font-size: 12px; display: block; margin-bottom: 3px; }
  .agenda-item div { font-size: 11.5px; color: var(--sub); }
  @media (max-width: 980px) { .kpi-grid { grid-template-columns: repeat(2, 1fr); } .narrative-grid, .sys-narr, .two-col, .task-cols, .mtg-grid { grid-template-columns: 1fr; } }
  @media (max-width: 600px) { .kpi-grid, .kv-grid { grid-template-columns: 1fr; } }
  @media print { .topbar, .subbar, .drawer, .drawer-backdrop, .search-input, .hint-pill { display: none !important; } body { background: #fff; color: #000; padding: 0; } .card, .kpi-card, .acc-item { box-shadow: none; break-inside: avoid; } .acc-item .acc-body { display: block !important; } }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <div class="brand">
      ${logoHtml}
      <div class="title-wrap">
        <h1><span id="hdrProjectName"></span><span class="brand-badge" id="hdrWeekBadge"></span></h1>
        <div class="title-meta" id="hdrMeta"></div>
      </div>
    </div>
    <div class="top-actions">
      <button class="btn" id="btnExpandAll">📁 서브시스템 모두 접기</button>
      <button class="btn" id="btnTheme">${isDarkApp ? "☀️ 라이트 모드" : "🌙 다크 모드"}</button>
      <button class="btn btn-primary" data-on="window.print()">🖨 인쇄 / PDF 저장</button>
    </div>
  </div>
  <div class="subbar">
    <div class="subbar-inner">
      <div class="filter-group" id="sysFilterBar"><span class="filter-label">서브시스템</span></div>
      <nav class="nav-links">
        <a href="#sec-narrative">PM 총괄 보고</a>
        <a href="#sec-charts">S-커브 · 로드맵</a>
        <a href="#sec-subsys">서브시스템 보고</a>
        <a href="#sec-meetings">회의 실적/계획</a>
        <a href="#sec-patches">패치 일정</a>
        <a href="#sec-details">지연 · 요구사항 · 결함 · VOC</a>
      </nav>
    </div>
  </div>
</header>
<main class="container">
  <section class="kpi-grid" id="kpiGrid"></section>
  <section class="card exec-narrative section-anchor" id="sec-narrative">
    <div class="card-head">
      <div><div class="card-title" id="narrTitle">📝 PM 총괄 주간보고 요약</div><div class="card-sub" id="narrSub"></div></div>
      <span class="pill pill-ok" id="narrStatus">확정</span>
    </div>
    <div class="narrative-grid" id="narrGrid"></div>
  </section>
  <section class="two-col section-anchor" id="sec-charts">
    <div class="card">
      <div class="card-head">
        <div><div class="card-title">📈 공정 S-커브 (계획 대비 실적)</div><div class="card-sub">마우스를 올리면 주차별 계획·실적·달성률을 확인할 수 있습니다.</div></div>
        <span class="pill pill-info" id="scurveBadge"></span>
      </div>
      <div class="chart-wrap"><svg id="scurveSvg" class="chart-svg" viewBox="0 0 640 245"></svg><div id="scurveTip" class="svg-tooltip"></div></div>
    </div>
    <div class="card">
      <div class="card-head"><div><div class="card-title">🗺 서브시스템 진척 및 주요 마일스톤</div><div class="card-sub">빨간 세로선 = 보고 기준일 · 마일스톤 클릭 시 상세 확인</div></div></div>
      <div class="roadmap-list" id="roadmapList"></div>
      <div class="ms-strip" id="milestoneStrip"></div>
    </div>
  </section>
  <section class="card section-anchor" id="sec-subsys">
    <div class="card-head">
      <div><div class="card-title">📋 서브시스템별 주간보고 (담당자 작성 문구 · Task 실적/계획)</div><div class="card-sub">각 서브시스템 담당자의 금주 요약 · 차주 계획 · 현안 문구와 세부 Task입니다.</div></div>
      <span class="hint-pill">💡 Task 클릭 시 상세 확인</span>
    </div>
    <div class="acc-list" id="subsysList"></div>
  </section>
  <section class="card section-anchor" id="sec-meetings">
    <div class="card-head">
      <div><div class="card-title">🗓 회의 일정 (실적 / 계획) 및 후속조치</div><div class="card-sub">완료·진행 회의 실적과 예정 회의 계획입니다.</div></div>
      <span class="hint-pill">💡 회의 클릭 시 안건 · 결정사항 · Action Item 확인</span>
    </div>
    <div class="mtg-grid" id="meetingsGrid"></div>
  </section>
  <section class="card section-anchor" id="sec-patches">
    <div class="card-head">
      <div><div class="card-title">🚀 패치 실적 및 계획</div><div class="card-sub">완료된 패치와 향후 배포 예정 패치 목록입니다.</div></div>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;"><div class="tab-btns" id="patchFilterBtns"></div><span class="hint-pill">💡 행 클릭 시 연계 항목 확인</span></div>
    </div>
    <div class="table-wrap"><table><thead><tr><th>패치 ID</th><th>예정/완료일</th><th>서브시스템</th><th>패치 내용</th><th>영향 대상</th><th>연계 원천</th><th>상태</th></tr></thead><tbody id="patchTbody"></tbody></table></div>
  </section>
  <section class="card section-anchor" id="sec-details">
    <div class="card-head">
      <div><div class="card-title">🔍 상세 추적 현황 (지연 Task · 요구사항 · 테스트 결함 · VOC)</div><div class="card-sub">검색·필터링 후 행을 클릭하면 전체 명세, 원인/조치내역, 연계 항목을 확인할 수 있습니다.</div></div>
      <span class="hint-pill">💡 행 클릭 → 우측 상세 드로어</span>
    </div>
    <div class="tabs-bar"><div class="tab-btns" id="detailTabs"></div><input type="text" id="detailSearch" class="search-input" placeholder="ID, 제목, 담당자, 내용 검색..."></div>
    <div class="table-wrap"><table><thead id="detailThead"></thead><tbody id="detailTbody"></tbody></table></div>
  </section>
</main>
<div class="drawer-backdrop" id="drawerBackdrop"></div>
<aside class="drawer" id="detailDrawer" aria-hidden="true">
  <div class="drawer-head"><div><div id="drawerBadges"></div><div class="drawer-title" id="drawerTitle">상세 정보</div></div><button class="drawer-close" id="drawerClose" title="닫기 (Esc)">✕</button></div>
  <div class="drawer-body" id="drawerBody"></div>
</aside>
${HtmlWeeklyReport._viewScript(jsonStr, preview)}
</body>
</html>`;
    return { html, fileName: col.fileName, docNo: col.docNo, col };
  },

  // 보기 화면 스크립트: 내려받는 파일은 HtmlWeeklyView 를 그대로 넣고, 미리보기는 같은 폴더의 파일을 불러옴
  //  (태블릿용 한 파일판은 파일이 따로 없지만 보안 규칙이 inline 을 허용하므로 넣는 방식으로)
  _viewScript(json, preview) {
    const csp = (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content || "";
    const inlineOk = !/script-src[^;]*/.test(csp) || /script-src[^;]*'unsafe-inline'/.test(csp);
    if (preview && !inlineOk) {
      const base = location.href.replace(/[?#].*$/, "").replace(/[^/]*$/, "");
      return `<script type="application/json" id="REPORT_DATA_JSON">${json}</script>\n<script src="${base}static/js/modules/report/html-weekly-view.js"></script>`;
    }
    return `<script>\n(${HtmlWeeklyView.toString()})(${json});\n</script>`;
  },

  renderPreview(weekNum) {
    const built = this.buildHtml(weekNum, true);
    const info = document.getElementById("rpHtmlInfo");
    if (info) {
      info.innerHTML = `
        <div class="exec-report-line"><b>${escapeHtml(built.col.payload.project.weekLabel)}</b> · 서브시스템 ${built.col.doneCnt} / ${built.col.totalSys} 작성 완료</div>
        <div class="exec-report-line exec-report-file">파일: <code>${escapeHtml(built.fileName)}</code> (외부 연결 없는 단일 오프라인 HTML)</div>`;
    }
    const frame = document.getElementById("rpHtmlPreviewFrame");
    if (frame) {
      if (this._lastBlobUrl) { try { URL.revokeObjectURL(this._lastBlobUrl); } catch (e) {} }
      const blob = new Blob([built.html], { type: "text/html;charset=utf-8" });
      this._lastBlobUrl = URL.createObjectURL(blob);
      frame.src = this._lastBlobUrl;
    }
  },

  openNewTab(weekNum) {
    const built = this.buildHtml(weekNum);
    const blob = new Blob([built.html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank");
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 60000);
  },

  download(weekNum) {
    const built = this.buildHtml(weekNum);
    ExcelSync._triggerDownload(new Blob([built.html], { type: "text/html;charset=utf-8" }), built.fileName);   // 공통 내려받기
    if (typeof showToast === "function") showToast(`🌐 [HTML 주간보고] ${built.fileName} 다운로드 완료`);
  }
};
window.HtmlWeeklyReport = HtmlWeeklyReport;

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
          refDate: cfg.reportDate || wObj.startDate || new Date().toISOString().slice(0, 10),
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

  buildHtml(weekNum) {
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
      <button class="btn btn-primary" onclick="window.print()">🖨 인쇄 / PDF 저장</button>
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
<script>
const REPORT_DATA = ${jsonStr};
let state = { sys: "ALL", detailTab: "delay", detailQuery: "", patchFilter: "ALL", allExpanded: true };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, m => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[m]));
const matchSys = (itemSys) => state.sys === "ALL" || itemSys === state.sys || itemSys === "ALL";
const statusPill = (st) => {
  const s = String(st || "예정");
  if (["완료","종결","보완완료","DONE","요구 반영"].includes(s)) return '<span class="pill pill-ok">' + esc(s) + '</span>';
  if (["지연","긴급","결함(심각)","치명","높음"].includes(s)) return '<span class="pill pill-danger">' + esc(s) + '</span>';
  if (["진행","진행중","검토요청","보류","주의"].includes(s)) return '<span class="pill pill-warn">' + esc(s) + '</span>';
  if (["삭제","취소"].includes(s)) return '<span class="pill pill-muted">' + esc(s) + '</span>';
  return '<span class="pill pill-info">' + esc(s) + '</span>';
};
function init() {
  const p = REPORT_DATA.project;
  document.getElementById("hdrProjectName").textContent = p.name;
  document.getElementById("hdrWeekBadge").textContent = p.weekNo + "주차 주간보고";
  document.getElementById("hdrMeta").textContent = "보고 기간 " + p.startDate + " ~ " + p.endDate + " · 기준일 " + p.refDate + " · 작성 " + p.author;
  const bar = document.getElementById("sysFilterBar");
  [{ code: "ALL", label: "전체" }].concat(REPORT_DATA.subsystems.map(s => ({ code: s.code, label: s.code + " (" + s.domain + ")" }))).forEach(item => {
    const b = document.createElement("button");
    b.className = "chip" + (item.code === "ALL" ? " active" : "");
    b.textContent = item.label; b.dataset.sys = item.code;
    b.onclick = () => { state.sys = item.code; bar.querySelectorAll(".chip").forEach(c => c.classList.toggle("active", c.dataset.sys === state.sys)); renderAll(); };
    bar.appendChild(b);
  });
  document.getElementById("btnTheme").onclick = () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    document.documentElement.setAttribute("data-theme", isDark ? "light" : "dark");
    document.getElementById("btnTheme").textContent = isDark ? "🌙 다크 모드" : "☀️ 라이트 모드";
    renderSCurve();
  };
  document.getElementById("btnExpandAll").onclick = () => {
    state.allExpanded = !state.allExpanded;
    document.querySelectorAll(".acc-item").forEach(el => el.classList.toggle("open", state.allExpanded));
    document.getElementById("btnExpandAll").textContent = state.allExpanded ? "📁 서브시스템 모두 접기" : "📂 서브시스템 모두 펼치기";
  };
  document.getElementById("detailSearch").addEventListener("input", e => { state.detailQuery = e.target.value.trim().toLowerCase(); renderDetailTable(); });
  const closeDrawer = () => {
    document.getElementById("detailDrawer").classList.remove("open");
    document.getElementById("drawerBackdrop").classList.remove("open");
    document.getElementById("detailDrawer").setAttribute("aria-hidden", "true");
  };
  document.getElementById("drawerClose").onclick = closeDrawer;
  document.getElementById("drawerBackdrop").onclick = closeDrawer;
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });
  renderAll();
}
function renderAll() { renderKPIs(); renderNarrative(); renderSCurve(); renderRoadmap(); renderSubsystems(); renderMeetings(); renderPatches(); renderDetailTabs(); renderDetailTable(); }
function renderKPIs() {
  const rows = (REPORT_DATA.metrics && REPORT_DATA.metrics.subsystemRows) || [];
  let plan = 0, act = 0, achv = 100, subText = "";
  if (state.sys === "ALL") {
    plan = parseFloat(REPORT_DATA.metrics.totalPlan) || 0;
    act = parseFloat(REPORT_DATA.metrics.totalActual) || 0;
    achv = parseFloat(REPORT_DATA.metrics.achieveRate) || (plan > 0 ? Math.round(act / plan * 1000) / 10 : 100);
    subText = "계획 " + plan + "% 대비 실적 " + act + "% (" + (act - plan >= 0 ? "+" : "") + Math.round((act - plan) * 10) / 10 + "%p)";
  } else {
    const r = rows.find(x => x[1] === state.sys);
    plan = r ? parseFloat(r[6]) || 0 : 0; act = r ? parseFloat(r[7]) || 0 : 0; achv = r ? parseFloat(r[8]) || 100 : 100;
    subText = state.sys + " 계획 " + plan + "% 대비 실적 " + act + "% (담당 " + (r ? r[3] : "-") + ")";
  }
  const reqs = REPORT_DATA.reqs.filter(r => r && r.status !== "삭제" && matchSys(r.system));
  const reqDone = reqs.filter(r => r.status === "완료").length;
  const reqProg = reqs.filter(r => r.status === "진행").length;
  const delayed = REPORT_DATA.wbs.filter(t => t && t.isLeaf && t.status === "지연" && matchSys(t.system));
  const openDef = REPORT_DATA.defects.filter(d => d && d.status !== "완료" && matchSys(d.system));
  const openVoc = REPORT_DATA.vocs.filter(v => v && !["완료","삭제","보류","요구 반영"].includes(v.status) && matchSys(v.system));
  const patches = REPORT_DATA.patches.filter(p => p && matchSys(p.system));
  const patDone = patches.filter(p => p.status === "완료").length;
  const patPlan = patches.filter(p => !p.status || p.status === "예정").length;
  const mtgs = REPORT_DATA.meetings.filter(m => m && matchSys(m.system));
  const mtgNext = mtgs.filter(m => m.status === "예정").length;
  document.getElementById("kpiGrid").innerHTML =
    '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">' + (state.sys === "ALL" ? "전사 종합 공정 진척률" : esc(state.sys) + " 공정 진척률") + '</span><span class="pill ' + (achv >= 95 ? "pill-ok" : achv >= 90 ? "pill-warn" : "pill-danger") + '">달성률 ' + achv + '%</span></div><div class="kpi-val">' + act + '%</div><div class="prog-track"><div class="prog-fill" style="width:' + Math.min(100, act) + '%"></div></div><div class="kpi-sub">' + esc(subText) + '</div></div>' +
    '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">요구사항 (REQ) 이행</span><span class="pill pill-info">총 ' + reqs.length + '건</span></div><div class="kpi-val">' + reqDone + ' <span style="font-size:13px;color:var(--muted);font-weight:600">/ ' + reqs.length + '건 완료</span></div><div class="prog-track"><div class="prog-fill" style="width:' + (reqs.length ? Math.round(reqDone/reqs.length*100) : 0) + '%;background:var(--ok)"></div></div><div class="kpi-sub">진행 ' + reqProg + '건 · 대기/기타 ' + (reqs.length - reqDone - reqProg) + '건</div></div>' +
    '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">핵심 관리 리스크</span><span class="pill ' + (delayed.length + openDef.length > 0 ? "pill-danger" : "pill-ok") + '">' + (delayed.length + openDef.length > 0 ? "집중 관리" : "양호") + '</span></div><div class="kpi-val" style="color:' + (delayed.length ? "var(--danger)" : "var(--ink)") + '">지연 ' + delayed.length + '건</div><div class="kpi-sub">미결 결함 <b>' + openDef.length + '건</b> · 미결 VOC <b>' + openVoc.length + '건</b></div></div>' +
    '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">회의 · 패치 일정</span><span class="pill pill-purple">예정 패치 ' + patPlan + '건</span></div><div class="kpi-val">' + patDone + ' <span style="font-size:13px;color:var(--muted);font-weight:600">완료 / ' + patPlan + ' 예정</span></div><div class="kpi-sub">예정 회의 <b>' + mtgNext + '건</b> · 전체 회의록 ' + mtgs.length + '건</div></div>';
}
function renderNarrative() {
  const rep = state.sys === "ALL" ? REPORT_DATA.pmReport : (REPORT_DATA.sysReports.find(r => r.system === state.sys) || REPORT_DATA.pmReport);
  const isAll = state.sys === "ALL";
  document.getElementById("narrTitle").textContent = isAll ? "📝 PM 총괄 주간보고 요약 (핵심 작성 문구)" : "📝 [" + state.sys + "] 서브시스템 담당자 주간보고 요약";
  document.getElementById("narrSub").textContent = isAll ? ("작성자: " + rep.author + " · 전체 서브시스템 보고를 취합한 PM 총괄 코멘트입니다.") : ("작성자: " + rep.author + " · " + state.sys + " 담당자가 작성한 금주/차주 핵심 문구입니다.");
  document.getElementById("narrStatus").textContent = rep.status === "DONE" ? "보고 확정 (DONE)" : (rep.status === "INTEGRATED" ? "통합 취합" : rep.status);
  document.getElementById("narrGrid").innerHTML =
    '<div class="narr-box"><div class="narr-label">✅ 금주 핵심 실적 요약</div><div class="narr-text">' + esc(rep.currentWeekSummary || "작성된 요약이 없습니다.") + '</div><div class="narr-author">작성: ' + esc(rep.author) + '</div></div>' +
    '<div class="narr-box plan"><div class="narr-label">🎯 차주 중점 추진 계획</div><div class="narr-text">' + esc(rep.nextWeekSummary || "작성된 계획이 없습니다.") + '</div><div class="narr-author">기간: ' + esc(REPORT_DATA.project.nextStartDate) + ' ~ ' + esc(REPORT_DATA.project.nextEndDate) + '</div></div>' +
    '<div class="narr-box issue"><div class="narr-label">⚠️ 주요 현안 · 리스크 및 지원 요청</div><div class="narr-text">' + esc(rep.issuesNotes || "특이사항 없음") + '</div><div class="narr-author">세부 조치 현황은 하단 상세 탭에서 확인</div></div>';
}
function renderSCurve() {
  const svg = document.getElementById("scurveSvg"), tip = document.getElementById("scurveTip");
  const curve = REPORT_DATA.planCurve || [];
  if (!curve.length) { svg.innerHTML = '<text x="320" y="120" text-anchor="middle" fill="#64748B" font-size="13">S-커브 데이터가 없습니다.</text>'; return; }
  const curW = Math.min(curve.length, Math.max(1, REPORT_DATA.project.weekNo || 1));
  const rows = (REPORT_DATA.metrics && REPORT_DATA.metrics.subsystemRows) || [];
  const totalPlan = parseFloat(REPORT_DATA.metrics.totalPlan) || 1;
  const totalAct = parseFloat(REPORT_DATA.metrics.totalActual) || 0;
  const rSys = rows.find(x => x[1] === state.sys);
  const scale = state.sys === "ALL" ? 1 : ((rSys ? parseFloat(rSys[6]) : totalPlan) / Math.max(1, totalPlan));
  const actRatio = state.sys === "ALL" ? (totalAct / Math.max(1, totalPlan)) : (rSys ? (parseFloat(rSys[7]) / Math.max(1, parseFloat(rSys[6]))) : 1);
  document.getElementById("scurveBadge").textContent = "기준 주차 W" + curW + " (" + REPORT_DATA.project.refDate + ")";
  const W = 640, H = 245, padL = 42, padR = 18, padT = 18, padB = 34, gw = W - padL - padR, gh = H - padT - padB;
  const xOf = i => padL + (i / Math.max(1, curve.length - 1)) * gw;
  const yOf = v => padT + gh - (Math.min(100, Math.max(0, v)) / 100) * gh;
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  const gridCol = isDark ? "#25324D" : "#E2E8F0", txtCol = isDark ? "#94A3B8" : "#64748B", planCol = isDark ? "#60A5FA" : "#1E3A8A", actCol = "#10B981";
  let h = "";
  [0,25,50,75,100].forEach(v => { const y = yOf(v); h += '<line x1="'+padL+'" y1="'+y+'" x2="'+(W-padR)+'" y2="'+y+'" stroke="'+gridCol+'" stroke-dasharray="'+(v?"3 3":"0")+'"/><text x="'+(padL-8)+'" y="'+(y+4)+'" text-anchor="end" fill="'+txtCol+'" font-size="10.5">'+v+'%</text>'; });
  const planPts = curve.map((d, i) => [xOf(i), yOf(Math.min(100, d.p * scale)), Math.min(100, Math.round(d.p * scale))]);
  const actPts = curve.slice(0, curW).map((d, i) => {
    const pv = Math.min(100, d.p * scale);
    const av = Math.min(100, pv * (0.98 + (actRatio - 0.98) * (i / Math.max(1, curW - 1))));
    return [xOf(i), yOf(av), Math.round(av * 10) / 10];
  });
  const pathOf = pts => pts.map((p, i) => (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
  const refX = xOf(curW - 1);
  h += '<line x1="'+refX+'" y1="'+padT+'" x2="'+refX+'" y2="'+(H-padB)+'" stroke="#EF4444" stroke-width="1.5" stroke-dasharray="4 3"/>';
  h += '<path d="'+pathOf(planPts)+'" fill="none" stroke="'+planCol+'" stroke-width="2.2" stroke-dasharray="5 3"/>';
  if (actPts.length) h += '<path d="'+pathOf(actPts)+'" fill="none" stroke="'+actCol+'" stroke-width="3"/><circle cx="'+actPts[actPts.length-1][0]+'" cy="'+actPts[actPts.length-1][1]+'" r="4.5" fill="'+actCol+'" stroke="#fff" stroke-width="1.5"/>';
  curve.forEach((d, i) => { if (i % 5 === 0 || i === curve.length - 1) h += '<text x="'+xOf(i)+'" y="'+(H-12)+'" text-anchor="middle" fill="'+txtCol+'" font-size="10">'+esc(d.label)+'</text>'; });
  h += '<g transform="translate('+(padL+10)+','+(padT+4)+')"><line x1="0" y1="5" x2="18" y2="5" stroke="'+planCol+'" stroke-width="2.2" stroke-dasharray="4 2"/><text x="24" y="9" fill="'+txtCol+'" font-size="11">계획 진척</text><line x1="88" y1="5" x2="106" y2="5" stroke="'+actCol+'" stroke-width="3"/><text x="112" y="9" fill="'+txtCol+'" font-size="11">실적 진척</text><line x1="176" y1="5" x2="194" y2="5" stroke="#EF4444" stroke-width="1.5" stroke-dasharray="3 2"/><text x="200" y="9" fill="#EF4444" font-size="11">기준일 ('+esc(REPORT_DATA.project.refDate)+')</text></g>';
  const bw = gw / Math.max(1, curve.length);
  curve.forEach((d, i) => { h += '<rect class="sc-hit" data-idx="'+i+'" x="'+(xOf(i)-bw/2).toFixed(1)+'" y="'+padT+'" width="'+bw.toFixed(1)+'" height="'+gh+'" fill="transparent" style="cursor:crosshair"/>'; });
  svg.innerHTML = h;
  svg.querySelectorAll(".sc-hit").forEach(rect => {
    rect.addEventListener("mouseenter", () => {
      const i = parseInt(rect.dataset.idx, 10), d = curve[i], pv = planPts[i][2], av = i < actPts.length ? actPts[i][2] : null;
      const ach = av != null && pv > 0 ? Math.round((av / pv) * 1000) / 10 : null;
      tip.innerHTML = '<strong>W' + d.w + ' (' + esc(d.label) + ')</strong><br>계획 진척: <b>' + pv + '%</b><br>' + (av != null ? '실적 진척: <b style="color:#4ADE80">' + av + '%</b><br>달성률: <b>' + (ach ?? 100) + '%</b>' : '<span style="color:#94A3B8">향후 계획 구간</span>');
      tip.style.display = "block";
    });
    rect.addEventListener("mousemove", e => {
      const box = svg.parentElement.getBoundingClientRect();
      let left = e.clientX - box.left + 14; if (left + 165 > box.width) left = e.clientX - box.left - 170;
      tip.style.left = left + "px"; tip.style.top = Math.max(8, e.clientY - box.top - 30) + "px";
    });
    rect.addEventListener("mouseleave", () => { tip.style.display = "none"; });
  });
}
function renderRoadmap() {
  const rows = ((REPORT_DATA.metrics && REPORT_DATA.metrics.subsystemRows) || []).filter(r => matchSys(r[1]));
  const pStart = new Date(REPORT_DATA.project.start).getTime(), pEnd = new Date(REPORT_DATA.project.end).getTime(), refT = new Date(REPORT_DATA.project.refDate).getTime();
  const refPct = isFinite(pStart) && isFinite(pEnd) && pEnd > pStart ? Math.max(0, Math.min(100, ((refT - pStart) / (pEnd - pStart)) * 100)) : 50;
  document.getElementById("roadmapList").innerHTML = rows.map(r => {
    const sys = r[1], plan = parseFloat(r[6]) || 0, act = parseFloat(r[7]) || 0, rate = parseFloat(r[8]) || 100;
    const color = rate >= 95 ? "var(--ok)" : rate >= 90 ? "var(--warn)" : "var(--danger)";
    return '<div class="rm-row"><div class="rm-sys">' + esc(sys) + ' <span style="font-weight:500;color:var(--muted);font-size:10.5px">' + esc(r[0]) + '</span></div><div class="rm-track" title="계획 ' + plan + '% / 실적 ' + act + '%"><div class="rm-bar-plan" style="left:0;width:' + plan + '%"></div><div class="rm-bar-act" style="left:0;width:' + act + '%;background:' + color + '"></div><div class="rm-ref-line" style="left:' + refPct.toFixed(1) + '%"></div></div><div class="rm-rate" style="color:' + color + '">' + act + '% <span style="font-size:10px;color:var(--muted)">(' + rate + '%)</span></div></div>';
  }).join("") || '<div class="empty-row">표시할 서브시스템이 없습니다.</div>';
  const ms = (REPORT_DATA.project.milestones || []).filter(m => matchSys(m.scope || "ALL"));
  document.getElementById("milestoneStrip").innerHTML = ms.map(m => {
    const past = m.date && m.date < REPORT_DATA.project.refDate;
    const isNext = !past && ms.find(x => x.date >= REPORT_DATA.project.refDate) === m;
    return '<button class="ms-chip ' + (past ? "past" : "") + ' ' + (isNext ? "next" : "") + '" onclick="openMilestoneDrawer(\\'' + esc(m.id) + '\\')"><span>' + (past ? "✅" : isNext ? "🎯" : "📌") + '</span><strong>' + esc(m.name) + '</strong><span style="color:var(--muted)">' + esc(m.date) + '</span></button>';
  }).join("");
}
function renderSubsystems() {
  const reps = (REPORT_DATA.sysReports || []).filter(r => matchSys(r.system));
  const rows = (REPORT_DATA.metrics && REPORT_DATA.metrics.subsystemRows) || [];
  document.getElementById("subsysList").innerHTML = reps.map(rep => {
    const r = rows.find(x => x[1] === rep.system) || [];
    const plan = r[6] || "-", act = r[7] || "-", rate = r[8] || "-", del = parseInt(r[9], 10) || 0;
    const curTasks = rep.currentWeekTasks || [], nxtTasks = rep.nextWeekTasks || [];
    return '<div class="acc-item ' + (state.allExpanded ? "open" : "") + '">' +
      '<div class="acc-head" onclick="this.parentElement.classList.toggle(\\'open\\')"><div class="acc-left"><span class="acc-code">' + esc(rep.system) + '</span><span class="pill pill-muted">' + esc(r[0] || "") + '</span><span style="font-size:12px;color:var(--sub);font-weight:600">담당: ' + esc(rep.author) + '</span>' + (del > 0 ? '<span class="pill pill-danger">지연 ' + del + '건</span>' : '<span class="pill pill-ok">정상</span>') + '</div><div class="acc-right"><span>계획 <b>' + esc(plan) + '</b> · 실적 <b>' + esc(act) + '</b> · 달성률 <b>' + esc(rate) + '</b></span><span class="acc-chevron">▼</span></div></div>' +
      '<div class="acc-body"><div class="sys-narr">' +
        '<div class="sys-narr-card"><div class="sys-narr-k">✅ 담당자 금주 실적 요약</div><div class="sys-narr-v">' + esc(rep.currentWeekSummary || "미작성") + '</div></div>' +
        '<div class="sys-narr-card"><div class="sys-narr-k">🎯 담당자 차주 계획 요약</div><div class="sys-narr-v">' + esc(rep.nextWeekSummary || "미작성") + '</div></div>' +
        '<div class="sys-narr-card ' + (rep.issuesNotes && rep.issuesNotes !== "특이사항 없음" ? "warn" : "") + '"><div class="sys-narr-k">⚠️ 현안 · 지원 요청</div><div class="sys-narr-v">' + esc(rep.issuesNotes || "특이사항 없음") + '</div></div>' +
      '</div><div class="task-cols">' +
        '<div class="task-box"><h4><span>📌 금주 실적 Task</span><span class="pill pill-info">' + curTasks.length + '건</span></h4>' +
          (curTasks.length ? curTasks.map(t => '<div class="task-row" onclick="openWbsDrawer(\\'' + esc(t.wbsId) + '\\')"><div><div class="task-name">[' + esc(t.wbsId || "-") + '] ' + esc(t.name) + '</div><div class="task-meta">' + esc(t.detail || "") + '</div></div><div style="text-align:right;flex-shrink:0;">' + statusPill(t.status) + '<div class="task-meta" style="margin-top:2px;">' + (t.aProg ?? 0) + '% / ' + (t.pProg ?? 0) + '%</div></div></div>').join("") : '<div class="task-meta">해당 Task 없음</div>') +
        '</div>' +
        '<div class="task-box"><h4><span>📅 차주 계획 Task</span><span class="pill pill-purple">' + nxtTasks.length + '건</span></h4>' +
          (nxtTasks.length ? nxtTasks.map(t => '<div class="task-row" onclick="openWbsDrawer(\\'' + esc(t.wbsId) + '\\')"><div><div class="task-name">[' + esc(t.wbsId || "-") + '] ' + esc(t.name) + '</div><div class="task-meta">기간: ' + esc(t.pStart || "-") + ' ~ ' + esc(t.pEnd || "-") + ' · 담당 ' + esc(t.owner || "-") + '</div></div><div style="text-align:right;flex-shrink:0;">' + statusPill(t.status) + '</div></div>').join("") : '<div class="task-meta">해당 Task 없음</div>') +
        '</div>' +
      '</div></div></div>';
  }).join("");
}
function renderMeetings() {
  const all = (REPORT_DATA.meetings || []).filter(m => m && matchSys(m.system || "ALL"));
  const done = all.filter(m => m.status !== "예정").sort((a,b) => String(b.date||"").localeCompare(String(a.date||"")));
  const plan = all.filter(m => m.status === "예정").sort((a,b) => String(a.date||"").localeCompare(String(b.date||"")));
  const card = m => '<div class="mtg-card" onclick="openMeetingDrawer(\\'' + esc(m.id) + '\\')"><div class="mtg-top"><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><span class="pill pill-info">' + esc(m.system === "ALL" ? "전사" : m.system) + '</span><span class="mtg-title">' + esc(m.title) + '</span></div>' + statusPill(m.status) + '</div><div class="mtg-info">📅 ' + esc(m.date) + ' ' + esc(m.startTime||"") + '~' + esc(m.endTime||"") + ' · 📍 ' + esc(m.location||"-") + ' · 주관 ' + esc(m.host||"-") + '</div><div class="mtg-dec">' + (m.summary ? '<b>요약:</b> ' + esc(m.summary) : '<b>안건:</b> ' + ((m.agendas||[]).map(a => esc(a.title)).join(" / ") || "-")) + ((m.actionItems && m.actionItems.length) ? ' · <span style="color:var(--primary);font-weight:700">후속조치 ' + m.actionItems.length + '건</span>' : '') + '</div></div>';
  document.getElementById("meetingsGrid").innerHTML =
    '<div class="mtg-col"><h4><span>✅ 회의 실적 (완료 · 진행중)</span><span class="pill pill-ok">' + done.length + '건</span></h4>' + (done.length ? done.map(card).join("") : '<div class="empty-row">해당 회의 실적이 없습니다.</div>') + '</div>' +
    '<div class="mtg-col"><h4><span>📅 회의 계획 (예정)</span><span class="pill pill-purple">' + plan.length + '건</span></h4>' + (plan.length ? plan.map(card).join("") : '<div class="empty-row">예정된 회의가 없습니다.</div>') + '</div>';
}
function renderPatches() {
  const filters = [{k:"ALL",l:"전체"},{k:"DONE",l:"완료(실적)"},{k:"PLAN",l:"예정"},{k:"HOLD",l:"보류/취소"}];
  document.getElementById("patchFilterBtns").innerHTML = filters.map(f => '<button class="tab-btn ' + (state.patchFilter === f.k ? "active" : "") + '" onclick="state.patchFilter=\\'' + f.k + '\\';renderPatches();">' + f.l + '</button>').join("");
  let list = (REPORT_DATA.patches || []).filter(p => p && matchSys(p.system));
  if (state.patchFilter === "DONE") list = list.filter(p => p.status === "완료");
  else if (state.patchFilter === "PLAN") list = list.filter(p => !p.status || p.status === "예정");
  else if (state.patchFilter === "HOLD") list = list.filter(p => ["보류","취소"].includes(p.status));
  document.getElementById("patchTbody").innerHTML = list.length ? list.map(p =>
    '<tr class="clickable" onclick="openPatchDrawer(\\'' + esc(p.id) + '\\')"><td><b>' + esc(p.id) + '</b></td><td style="white-space:nowrap">' + esc(p.date||"-") + '</td><td><span class="pill pill-info">' + esc(p.system||"-") + '</span></td><td>' + esc(p.content||"-") + '</td><td>' + (p.targets||[]).map(t => '<span class="pill pill-muted">' + esc(t) + '</span>').join(" ") + '</td><td><span class="pill pill-purple">' + esc(p.sourceType||"-") + (p.sourceId ? ' · ' + esc(p.sourceId) : '') + '</span></td><td>' + statusPill(p.status || "예정") + '</td></tr>'
  ).join("") : '<tr><td colspan="7" class="empty-row">조건에 맞는 패치 일정이 없습니다.</td></tr>';
}
function renderDetailTabs() {
  const delayedCnt = REPORT_DATA.wbs.filter(t => t && t.isLeaf && t.status === "지연" && matchSys(t.system)).length;
  const reqCnt = REPORT_DATA.reqs.filter(r => r && r.status !== "삭제" && matchSys(r.system)).length;
  const defCnt = REPORT_DATA.defects.filter(d => d && matchSys(d.system)).length;
  const vocCnt = REPORT_DATA.vocs.filter(v => v && v.status !== "삭제" && matchSys(v.system)).length;
  const tabs = [{k:"delay",l:"지연 Task ("+delayedCnt+")"},{k:"req",l:"요구사항 REQ ("+reqCnt+")"},{k:"defect",l:"테스트 결함 ("+defCnt+")"},{k:"voc",l:"VOC 현황 ("+vocCnt+")"}];
  document.getElementById("detailTabs").innerHTML = tabs.map(t => '<button class="tab-btn ' + (state.detailTab === t.k ? "active" : "") + '" onclick="state.detailTab=\\'' + t.k + '\\';renderDetailTabs();renderDetailTable();">' + t.l + '</button>').join("");
}
function renderDetailTable() {
  const q = state.detailQuery, thead = document.getElementById("detailThead"), tbody = document.getElementById("detailTbody");
  if (state.detailTab === "delay") {
    thead.innerHTML = '<tr><th>WBS ID</th><th>서브시스템</th><th>작업명 (Task)</th><th>담당자</th><th>계획 종료일</th><th>계획/실적</th><th>산출물</th></tr>';
    const list = REPORT_DATA.wbs.filter(t => t && t.isLeaf && t.status === "지연" && matchSys(t.system) && (!q || (t.id+" "+t.system+" "+t.name+" "+t.owner+" "+t.output).toLowerCase().includes(q)));
    tbody.innerHTML = list.length ? list.map(t => '<tr class="clickable" onclick="openWbsDrawer(\\''+esc(t.id)+'\\')"><td><b>'+esc(t.id)+'</b></td><td><span class="pill pill-info">'+esc(t.system)+'</span></td><td><b>'+esc(t.name)+'</b></td><td>'+esc(t.owner||"-")+'</td><td style="color:var(--danger);font-weight:700">'+esc(t.pEnd||"-")+'</td><td>'+t.pProg+'% / <b style="color:var(--danger)">'+t.aProg+'%</b> ('+(t.aProg-t.pProg)+'%p)</td><td>'+esc(t.output||"-")+'</td></tr>').join("") : '<tr><td colspan="7" class="empty-row">지연 Task가 없습니다.</td></tr>';
  } else if (state.detailTab === "req") {
    thead.innerHTML = '<tr><th>요구사항 ID</th><th>서브시스템</th><th>요구사항 명칭</th><th>유형</th><th>우선순위</th><th>연계 Task</th><th>상태</th></tr>';
    const list = REPORT_DATA.reqs.filter(r => r && r.status !== "삭제" && matchSys(r.system) && (!q || (r.id+" "+r.system+" "+r.name+" "+r.type+" "+r.status).toLowerCase().includes(q)));
    tbody.innerHTML = list.length ? list.map(r => {
      const linked = REPORT_DATA.wbs.filter(t => t && t.isLeaf && t.reqId === r.id);
      return '<tr class="clickable" onclick="openReqDrawer(\\''+esc(r.id)+'\\')"><td><b>'+esc(r.id)+'</b> '+(r.origin==="추가"?'<span class="pill pill-purple">추가</span>':'')+'</td><td><span class="pill pill-info">'+esc(r.system)+'</span></td><td>'+esc(r.name)+'</td><td>'+esc(r.type||"-")+'</td><td>'+statusPill(r.priority)+'</td><td>'+linked.length+'건</td><td>'+statusPill(r.status)+'</td></tr>';
    }).join("") : '<tr><td colspan="7" class="empty-row">검색된 요구사항이 없습니다.</td></tr>';
  } else if (state.detailTab === "defect") {
    thead.innerHTML = '<tr><th>결함 ID</th><th>서브시스템</th><th>테스트 단계</th><th>결함 제목</th><th>판정</th><th>목표일</th><th>상태</th></tr>';
    const list = REPORT_DATA.defects.filter(d => d && matchSys(d.system) && (!q || (d.id+" "+d.system+" "+d.title+" "+(d.cause||"")+" "+(d.action||"")+" "+d.status).toLowerCase().includes(q)));
    tbody.innerHTML = list.length ? list.map(d => '<tr class="clickable" onclick="openDefectDrawer(\\''+esc(d.id)+'\\')"><td><b>'+esc(d.id)+'</b></td><td><span class="pill pill-info">'+esc(d.system)+'</span></td><td>'+esc(d.testStage||d.stage||"-")+'</td><td><b>'+esc(d.title)+'</b></td><td>'+statusPill(d.judge||d.severity||"결함")+'</td><td>'+esc(d.targetDate||"-")+'</td><td>'+statusPill(d.status)+'</td></tr>').join("") : '<tr><td colspan="7" class="empty-row">검색된 테스트 결함이 없습니다.</td></tr>';
  } else {
    thead.innerHTML = '<tr><th>VOC ID</th><th>서브시스템</th><th>유형</th><th>요청 제목</th><th>요청자</th><th>목표일</th><th>상태</th></tr>';
    const list = REPORT_DATA.vocs.filter(v => v && v.status !== "삭제" && matchSys(v.system) && (!q || (v.id+" "+v.system+" "+v.title+" "+(v.requester||"")+" "+(v.action||"")+" "+v.status).toLowerCase().includes(q)));
    tbody.innerHTML = list.length ? list.map(v => '<tr class="clickable" onclick="openVocDrawer(\\''+esc(v.id)+'\\')"><td><b>'+esc(v.id)+'</b></td><td><span class="pill pill-info">'+esc(v.system)+'</span></td><td><span class="pill pill-muted">'+esc(v.vocType||"-")+'</span></td><td><b>'+esc(v.title)+'</b></td><td>'+esc(v.requester||"-")+'</td><td>'+esc(v.targetDate||"-")+'</td><td>'+statusPill(v.status)+'</td></tr>').join("") : '<tr><td colspan="7" class="empty-row">검색된 VOC가 없습니다.</td></tr>';
  }
}
function openDrawer(badgesHtml, title, bodyHtml) {
  document.getElementById("drawerBadges").innerHTML = badgesHtml;
  document.getElementById("drawerTitle").textContent = title;
  document.getElementById("drawerBody").innerHTML = bodyHtml;
  document.getElementById("detailDrawer").classList.add("open");
  document.getElementById("drawerBackdrop").classList.add("open");
  document.getElementById("detailDrawer").setAttribute("aria-hidden", "false");
}
function openWbsDrawer(wbsId) {
  const t = REPORT_DATA.wbs.find(x => x && x.id === wbsId); if (!t) return;
  const req = t.reqId ? REPORT_DATA.reqs.find(r => r && r.id === t.reqId) : null;
  openDrawer('<span class="pill pill-info">'+esc(t.system)+'</span> '+statusPill(t.status)+' <span class="pill pill-muted">WBS '+esc(t.id)+'</span>', t.name,
    '<div class="kv-grid"><div class="kv-item"><div class="kv-k">담당자</div><div class="kv-v">'+esc(t.owner||"-")+'</div></div><div class="kv-item"><div class="kv-k">계획 / 실적 진척</div><div class="kv-v">'+t.pProg+'% / '+t.aProg+'% ('+(t.aProg-t.pProg>=0?"+":"")+(t.aProg-t.pProg)+'%p)</div></div><div class="kv-item"><div class="kv-k">계획 기간</div><div class="kv-v">'+esc(t.pStart||"-")+' ~ '+esc(t.pEnd||"-")+'</div></div><div class="kv-item"><div class="kv-k">실적 기간</div><div class="kv-v">'+esc(t.aStart||"-")+' ~ '+esc(t.aEnd||"진행중")+'</div></div><div class="kv-item"><div class="kv-k">산출물</div><div class="kv-v">'+esc(t.output||"-")+'</div></div><div class="kv-item"><div class="kv-k">선행 작업</div><div class="kv-v">'+esc(t.pred||"-")+'</div></div></div>' +
    (req ? '<div class="detail-block"><h5>🔗 연계 요구사항</h5><button class="link-chip" onclick="openReqDrawer(\\''+esc(req.id)+'\\')">'+esc(req.id)+' · '+esc(req.name)+'</button></div>' : ''));
}
function openReqDrawer(reqId) {
  const r = REPORT_DATA.reqs.find(x => x && x.id === reqId); if (!r) return;
  const linked = REPORT_DATA.wbs.filter(t => t && t.isLeaf && t.reqId === r.id);
  const patches = REPORT_DATA.patches.filter(p => p && p.sourceId === r.id);
  const avg = linked.length ? Math.round(linked.reduce((s,t)=>s+(t.aProg||0),0)/linked.length) : 0;
  openDrawer('<span class="pill pill-info">'+esc(r.system)+'</span> '+statusPill(r.status)+' <span class="pill pill-muted">'+esc(r.id)+'</span>', r.name,
    '<div class="kv-grid"><div class="kv-item"><div class="kv-k">유형 / 구분</div><div class="kv-v">'+esc(r.type||"-")+' / '+esc(r.origin||"초기")+'</div></div><div class="kv-item"><div class="kv-k">우선순위 / 수용</div><div class="kv-v">'+esc(r.priority||"-")+' / '+esc(r.accept||"-")+'</div></div><div class="kv-item"><div class="kv-k">연계 WBS Task</div><div class="kv-v">'+linked.length+'건 (평균 실적 '+avg+'%)</div></div><div class="kv-item"><div class="kv-k">원천 VOC</div><div class="kv-v">'+(r.srcVoc?'<button class="link-chip" onclick="openVocDrawer(\\''+esc(r.srcVoc)+'\\')">'+esc(r.srcVoc)+'</button>':'-')+'</div></div></div>' +
    '<div class="detail-block"><h5>📌 연계 WBS Task</h5>' + (linked.length ? linked.map(t => '<button class="link-chip" onclick="openWbsDrawer(\\''+esc(t.id)+'\\')">['+esc(t.id)+'] '+esc(t.name)+' ('+t.aProg+'%)</button>').join("") : '<p>연계된 WBS Task가 없습니다.</p>') + '</div>' +
    (patches.length ? '<div class="detail-block"><h5>🚀 연계 패치 일정</h5>' + patches.map(p => '<button class="link-chip" onclick="openPatchDrawer(\\''+esc(p.id)+'\\')">'+esc(p.id)+' ('+esc(p.date)+')</button>').join("") + '</div>' : ''));
}
function openMeetingDrawer(mtgId) {
  const m = REPORT_DATA.meetings.find(x => x && x.id === mtgId); if (!m) return;
  openDrawer('<span class="pill pill-info">'+esc(m.system==="ALL"?"전사":m.system)+'</span> '+statusPill(m.status)+' <span class="pill pill-muted">'+esc(m.id)+'</span>', m.title,
    '<div class="kv-grid"><div class="kv-item"><div class="kv-k">일시</div><div class="kv-v">'+esc(m.date)+' '+esc(m.startTime||"")+' ~ '+esc(m.endTime||"")+'</div></div><div class="kv-item"><div class="kv-k">장소 / 주관</div><div class="kv-v">'+esc(m.location||"-")+' · '+esc(m.host||"-")+'</div></div></div>' +
    (m.summary ? '<div class="detail-block"><h5>📝 회의 핵심 요약</h5><p>'+esc(m.summary)+'</p></div>' : '') +
    '<div class="detail-block"><h5>📋 안건별 논의 및 결정사항 ('+(m.agendas||[]).length+'건)</h5>' + ((m.agendas||[]).map(a => '<div class="agenda-item"><strong>'+a.order+'. '+esc(a.title)+'</strong>'+(a.discussion?'<div><b>논의:</b> '+esc(a.discussion)+'</div>':'')+(a.decision?'<div style="color:var(--primary)"><b>결정:</b> '+esc(a.decision)+'</div>':'<div style="color:var(--muted)">진행 후 결정사항 기록 예정</div>')+'</div>').join("") || '<p>등록된 안건이 없습니다.</p>') + '</div>' +
    '<div class="detail-block"><h5>⚡ 후속조치 (Action Items · '+(m.actionItems||[]).length+'건)</h5>' + ((m.actionItems||[]).length ? m.actionItems.map(act => '<div class="agenda-item"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px;"><strong>'+esc(act.title)+'</strong>'+statusPill(act.status)+'</div><div>'+esc(act.content||"")+' · 담당 <b>'+esc(act.assignee||"-")+'</b> · 기한 '+esc(act.targetDate||"-")+'</div></div>').join("") : '<p>등록된 후속조치가 없습니다.</p>') + '</div>');
}
function openPatchDrawer(patId) {
  const p = REPORT_DATA.patches.find(x => x && x.id === patId); if (!p) return;
  let srcBtn = "";
  if (p.sourceType === "결함" && p.sourceId) srcBtn = '<button class="link-chip" onclick="openDefectDrawer(\\''+esc(p.sourceId)+'\\')">🐞 '+esc(p.sourceId)+' 결함 상세 보기</button>';
  else if (p.sourceType === "VOC" && p.sourceId) srcBtn = '<button class="link-chip" onclick="openVocDrawer(\\''+esc(p.sourceId)+'\\')">💬 '+esc(p.sourceId)+' VOC 상세 보기</button>';
  else if (p.sourceType === "요구사항" && p.sourceId) srcBtn = '<button class="link-chip" onclick="openReqDrawer(\\''+esc(p.sourceId)+'\\')">📑 '+esc(p.sourceId)+' 요구사항 상세 보기</button>';
  openDrawer('<span class="pill pill-info">'+esc(p.system)+'</span> '+statusPill(p.status||"예정")+' <span class="pill pill-muted">'+esc(p.id)+'</span>', p.content,
    '<div class="kv-grid"><div class="kv-item"><div class="kv-k">패치 예정/완료일</div><div class="kv-v">'+esc(p.date||"-")+'</div></div><div class="kv-item"><div class="kv-k">영향 대상</div><div class="kv-v">'+((p.targets||[]).join(", ")||"-")+'</div></div><div class="kv-item"><div class="kv-k">연계 구분</div><div class="kv-v">'+esc(p.sourceType||"-")+'</div></div><div class="kv-item"><div class="kv-k">연계 ID</div><div class="kv-v">'+esc(p.sourceId||"-")+'</div></div></div>' +
    (srcBtn ? '<div class="detail-block"><h5>🔗 연계 원천 항목 바로가기</h5>'+srcBtn+'</div>' : ''));
}
function openDefectDrawer(defId) {
  const d = REPORT_DATA.defects.find(x => x && x.id === defId); if (!d) return;
  const patches = REPORT_DATA.patches.filter(p => p && p.sourceId === d.id);
  openDrawer('<span class="pill pill-info">'+esc(d.system)+'</span> '+statusPill(d.judge||d.severity||"결함")+' '+statusPill(d.status), '['+d.id+'] '+d.title,
    '<div class="kv-grid"><div class="kv-item"><div class="kv-k">테스트 단계</div><div class="kv-v">'+esc(d.testStage||d.stage||"-")+'</div></div><div class="kv-item"><div class="kv-k">등록자</div><div class="kv-v">'+esc(d.requester||"-")+'</div></div><div class="kv-item"><div class="kv-k">등록일</div><div class="kv-v">'+esc(d.regDate||"-")+'</div></div><div class="kv-item"><div class="kv-k">조치 목표일</div><div class="kv-v">'+esc(d.targetDate||"-")+'</div></div></div>' +
    '<div class="detail-block"><h5>🔎 발생 원인</h5><p>'+esc(d.cause||"-")+'</p></div>' +
    '<div class="detail-block"><h5>🛠️ 조치 내용</h5><p>'+esc(d.action||"-")+'</p></div>' +
    (patches.length ? '<div class="detail-block"><h5>🚀 연계 패치 일정</h5>'+patches.map(p => '<button class="link-chip" onclick="openPatchDrawer(\\''+esc(p.id)+'\\')">'+esc(p.id)+' · '+esc(p.date)+' ('+esc(p.status||"예정")+')</button>').join("")+'</div>' : ''));
}
function openVocDrawer(vocId) {
  const v = REPORT_DATA.vocs.find(x => x && x.id === vocId); if (!v) return;
  const patches = REPORT_DATA.patches.filter(p => p && p.sourceId === v.id);
  openDrawer('<span class="pill pill-info">'+esc(v.system)+'</span> '+statusPill(v.priority)+' '+statusPill(v.status), '['+v.id+'] '+v.title,
    '<div class="kv-grid"><div class="kv-item"><div class="kv-k">유형</div><div class="kv-v">'+esc(v.vocType||"-")+'</div></div><div class="kv-item"><div class="kv-k">요청자</div><div class="kv-v">'+esc(v.requester||"-")+'</div></div><div class="kv-item"><div class="kv-k">접수일</div><div class="kv-v">'+esc(v.reqDate||"-")+'</div></div><div class="kv-item"><div class="kv-k">목표일 / 완료일</div><div class="kv-v">'+esc(v.targetDate||"-")+(v.closedDate?' / 완료 '+esc(v.closedDate):'')+'</div></div></div>' +
    '<div class="detail-block"><h5>🛠️ 처리 및 조치 내용</h5><p>'+esc(v.action||"검토 중")+'</p></div>' +
    (v.reqLink ? '<div class="detail-block"><h5>📑 연계 추가 요구사항</h5><button class="link-chip" onclick="openReqDrawer(\\''+esc(v.reqLink)+'\\')">'+esc(v.reqLink)+' 상세 보기</button></div>' : '') +
    (patches.length ? '<div class="detail-block"><h5>🚀 연계 패치 일정</h5>'+patches.map(p => '<button class="link-chip" onclick="openPatchDrawer(\\''+esc(p.id)+'\\')">'+esc(p.id)+' · '+esc(p.date)+'</button>').join("")+'</div>' : ''));
}
function openMilestoneDrawer(msId) {
  const m = (REPORT_DATA.project.milestones || []).find(x => x && x.id === msId); if (!m) return;
  const diff = Math.ceil((new Date(m.date) - new Date(REPORT_DATA.project.refDate)) / 86400000);
  openDrawer('<span class="pill pill-info">'+esc(m.scope==="ALL"?"전사":m.scope)+'</span> <span class="pill pill-purple">'+(diff>=0?"D-"+diff:"완료 (D+"+Math.abs(diff)+")")+'</span>', '['+m.id+'] '+m.name,
    '<div class="kv-grid"><div class="kv-item"><div class="kv-k">목표일</div><div class="kv-v">'+esc(m.date)+'</div></div><div class="kv-item"><div class="kv-k">적용 범위</div><div class="kv-v">'+esc(m.scope==="ALL"?"전체 서브시스템":m.scope)+'</div></div></div>' +
    '<div class="detail-block"><h5>📌 주요 내용</h5><p>'+esc(m.note||"-")+'</p></div>');
}
init();
</script>
</body>
</html>`;
    return { html, fileName: col.fileName, docNo: col.docNo, col };
  },

  renderPreview(weekNum) {
    const built = this.buildHtml(weekNum);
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
    const blob = new Blob([built.html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = built.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 10000);
    if (typeof showToast === "function") showToast(`🌐 [HTML 주간보고] ${built.fileName} 다운로드 완료`);
  }
};
window.HtmlWeeklyReport = HtmlWeeklyReport;

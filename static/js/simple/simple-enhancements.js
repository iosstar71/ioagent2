// =============================================================================
// IOSTAR-PM Simple v0.7.0 — 고도화 모듈 (SimpleEnhancements)
//  1) 회의 탭 표준 서브탭([⚡ Action Item 현황])에 미결 건수 배지 연동 (중복 바 제거)
//  2) 주간보고 1-클릭 자동 수집: WBS 지연 Task + 회의 Action Item + VOC + 테스트 결함 (PL 범위 자동 반영)
//  3) UI별 단건 장표 내보내기(PPTX 1장): 대시보드·WBS·Gantt·회의·VOC·결함 화면별 특화 장표
// =============================================================================
var SimpleEnhancements = {
  _inited: false,

  init() {
    if (this._inited) return;
    this._inited = true;
    this._injectMeetingBadge();
    this._injectWeeklyAutoCollectBtn();
    this._injectScreenExportButtons();
    this._bindEvents();
  },

  _esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  },

  _today() {
    return (typeof getGlobalReportDate === "function" ? getGlobalReportDate() : new Date().toISOString().slice(0, 10));
  },

  _dday(dueStr) {
    if (!dueStr) return { text: "-", overdue: false, diff: 999 };
    const t0 = new Date(this._today() + "T00:00:00");
    const t1 = new Date(dueStr.slice(0, 10) + "T00:00:00");
    if (isNaN(t1.getTime())) return { text: dueStr, overdue: false, diff: 999 };
    const diff = Math.round((t1 - t0) / 86400000);
    if (diff < 0) return { text: `D+${Math.abs(diff)} (지연)`, overdue: true, diff };
    if (diff === 0) return { text: "D-Day", overdue: false, diff: 0 };
    return { text: `D-${diff}`, overdue: false, diff };
  },

  // ---------------------------------------------------------------------------
  // 1) 회의 탭: 기존 표준 서브탭(meetingSubTabs)의 Action Item 탭에 미결 배지 연동
  // ---------------------------------------------------------------------------
  collectAllActions() {
    const list = [];
    (typeof meetingsData !== "undefined" && Array.isArray(meetingsData) ? meetingsData : []).forEach(m => {
      if (!m) return;
      const items = Array.isArray(m.actionItems) ? m.actionItems : (Array.isArray(m.actions) ? m.actions : []);
      items.forEach((a, idx) => {
        if (!a || a.status === "삭제") return;
        const done = !!(a.done || a.status === "완료" || a.status === "DONE");
        const due = a.dueDate || a.targetDate || a.due || m.date || "";
        const dd = this._dday(due);
        list.push({
          meetingId: m.id,
          meetingTitle: m.title || "(회의명 없음)",
          meetingDate: m.date || "",
          system: a.system || m.system || "공통",
          idx,
          raw: a,
          title: a.title || a.task || a.content || "",
          owner: a.owner || a.assignee || "-",
          due,
          dd,
          done,
          statusText: done ? "완료" : "미결",
          note: a.note || a.content || ""
        });
      });
    });
    return list;
  },

  _injectMeetingBadge() {
    const aiTabBtn = document.querySelector('#meetingSubTabs [data-subtab="actionitems"]');
    if (aiTabBtn && !document.getElementById("smMtOpenBadge")) {
      const badge = document.createElement("span");
      badge.id = "smMtOpenBadge";
      badge.style.cssText = "margin-left:5px;padding:1px 6px;border-radius:999px;background:rgba(220,38,38,0.14);color:var(--danger,#dc2626);font-size:11px;font-weight:800;";
      badge.textContent = "0";
      aiTabBtn.appendChild(badge);
    }
    this.updateActionBadge();
  },

  updateActionBadge() {
    const all = this.collectAllActions();
    const openCnt = all.filter(x => !x.done).length;
    const badge = document.getElementById("smMtOpenBadge");
    if (badge) {
      badge.textContent = String(openCnt);
      badge.style.display = openCnt > 0 ? "inline-block" : "none";
    }
  },

  // ---------------------------------------------------------------------------
  // 2) 주간보고: 4대 데이터(WBS 지연 + Action Item + VOC + 테스트 결함) 1-클릭 자동 수집
  // ---------------------------------------------------------------------------
  _injectWeeklyAutoCollectBtn() {
    const pane = document.getElementById("tab-weekly-report");
    if (!pane || document.getElementById("smWeeklyAutoBtn")) return;
    const bar = pane.querySelector(".neo-ph-actions") || pane.querySelector(".sub-header-bar .u-flex:last-child") || pane.querySelector(".sub-header-bar");
    if (!bar) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "smWeeklyAutoBtn";
    btn.className = "btn btn-sm";
    btn.setAttribute("data-se-act", "weekly-autocollect");
    btn.title = "WBS 지연 Task · 미완료 요구사항 · 회의 미결 Action Item · 미조치 VOC · 미결 결함을 주간보고 현안으로 자동 수집합니다";
    btn.textContent = "⚡ 5대 데이터 자동 수집";
    bar.insertBefore(btn, bar.firstChild);
  },

  autoCollectForWeekly() {
    const today = this._today();
    const isAll = (typeof Permission === "undefined" || !Permission.canEditAllSubsystems || Permission.canEditAllSubsystems());
    const ownSet = !isAll && typeof Permission.ownSubsystems === "function" ? new Set(Permission.ownSubsystems()) : null;
    const inScope = (sys) => isAll || !ownSet || !sys || sys === "ALL" || sys === "공통" || ownSet.has(sys);

    const wbsAll = (typeof wbsData !== "undefined" ? wbsData : []);
    const leafSet = new Set(wbsAll.filter((t, i) => {
      if (!t) return false;
      const next = wbsAll[i + 1];
      return !(next && next.system === t.system && next.level > t.level);
    }));
    const delayed = wbsAll.filter(t => t && leafSet.has(t) && inScope(t.system) && (t.status === "지연" || (((t.pEnd || t.endDate) && (t.pEnd || t.endDate) < today) && (parseFloat(t.aProg ?? t.pProg) || 0) < 100)));
    const openActs = this.collectAllActions().filter(a => !a.done && inScope(a.system));
    const openReqs = (typeof reqMasterData !== "undefined" ? reqMasterData : []).filter(r => r && inScope(r.system) && r.status !== "완료" && r.status !== "삭제");
    const addedReqs = openReqs.filter(r => r.origin === "추가").length;
    const openVocs = (typeof vocData !== "undefined" ? vocData : []).filter(v => v && inScope(v.system) && v.category !== "버그" && v.status !== "완료" && v.status !== "반려");
    const openDefs = (typeof SimpleDefects !== "undefined" ? SimpleDefects.list() : []).filter(d => d && inScope(d.system) && SimpleDefects._getDefectStatus(d) !== "완료");

    const lines = [];
    if (delayed.length) lines.push(`[WBS 지연 ${delayed.length}건] ` + delayed.slice(0, 3).map(t => `${t.system || ""} ${t.name}(${t.aProg ?? t.pProg ?? 0}%)`).join(" / "));
    if (openReqs.length) lines.push(`[미완료 요구사항 ${openReqs.length}건${addedReqs ? `(추가 ${addedReqs})` : ""}] ` + openReqs.slice(0, 3).map(r => `${r.system || ""} ${r.name || r.id}(${r.status || "진행전"})`).join(" / "));
    if (openActs.length) lines.push(`[미결 Action ${openActs.length}건] ` + openActs.slice(0, 3).map(a => `${a.system} ${a.title}(${a.owner}, ~${a.due || "미정"})`).join(" / "));
    if (openVocs.length) lines.push(`[미조치 VOC ${openVocs.length}건] ` + openVocs.slice(0, 2).map(v => `${v.system || ""} ${v.title}`).join(" / "));
    if (openDefs.length) lines.push(`[미결 결함 ${openDefs.length}건] ` + openDefs.slice(0, 2).map(d => `${d.system || ""} ${d.title}(${SimpleDefects._getJudge(d)})`).join(" / "));

    const scopeLabel = isAll ? "전 파트" : Array.from(ownSet || []).join(", ");
    const summary = lines.length ? lines.join("\n") : `${scopeLabel} 특이 지연 및 미결 현안 없음 (정상 추진 중)`;
    const issueEl = document.getElementById("wrIssuesNotes") || document.querySelector("#tab-weekly-report textarea[id*='issue'], #tab-weekly-report textarea[id*='Issue'], #wrIssueInput");
    if (typeof WeeklyReportManager !== "undefined" && WeeklyReportManager.currentWeekReport) {
      WeeklyReportManager.currentWeekReport.issuesNotes = summary;
    }
    if (issueEl) {
      issueEl.value = summary;
      if (typeof issueEl.dispatchEvent === "function") {
        issueEl.dispatchEvent(new Event("input", { bubbles: true }));
        issueEl.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    if (typeof showToast === "function") {
      showToast(`자동 수집 완료(${scopeLabel}): WBS지연 ${delayed.length} · 요구사항 ${openReqs.length} · Action ${openActs.length} · VOC ${openVocs.length} · 결함 ${openDefs.length}건`);
    }
    return { delayed: delayed.length, reqs: openReqs.length, actions: openActs.length, vocs: openVocs.length, defects: openDefs.length, summary };
  },

  // ---------------------------------------------------------------------------
  // 3) UI별 단건 장표 출력 버튼(PPTX 1장) + 화면별 특화 PPTX 생성
  // ---------------------------------------------------------------------------
  _injectScreenExportButtons() {
    const targets = [
      { tab: "tab-progress-v2", kind: "dashboard", label: "S-커브 · 통계" },
      { tab: "tab-wbs", kind: "wbs", label: "WBS" },
      { tab: "tab-gantt", kind: "gantt", label: "로드맵 · 간트" },
      { tab: "tab-req", kind: "req", label: "요구사항" },
      { tab: "tab-meeting", kind: "meeting", label: "회의 · Action Item" },
      { tab: "tab-voc", kind: "voc", label: "VOC" },
      { tab: "tab-defects", kind: "defects", label: "테스트 결함" },
      { tab: "tab-patch", kind: "patch", label: "패치 목록" },
    ];
    targets.forEach(t => {
      const pane = document.getElementById(t.tab);
      if (!pane || pane.querySelector(`[data-se-export="${t.kind}"]`)) return;
      const bar = pane.querySelector(".neo-ph-actions") || pane.querySelector(".sub-header-bar .u-flex:last-child") || pane.querySelector(".page-head") || pane.querySelector(".sub-header-bar");
      if (!bar) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-sm";
      btn.setAttribute("data-se-act", "export-slide");
      btn.setAttribute("data-se-val", t.kind);
      btn.setAttribute("data-se-export", t.kind);
      btn.title = `${t.label} 화면의 전체 목록을 페이지 자동 분할(9행/장) 파워포인트 장표로 내보냅니다`;
      btn.textContent = "📑 장표 내보내기 (파워포인트)";
      bar.appendChild(btn);
    });
  },

  exportSingleSlide(kind) {
    if (typeof ExecDeck === "undefined" || typeof ExecDeck.toPptxBlob !== "function") {
      if (typeof showToast === "function") showToast("PPTX 출력 엔진을 찾을 수 없습니다.", "error");
      return;
    }
    const pal = ExecDeck.design("exec_a4").pal;
    const pName = (typeof projectConfig !== "undefined" && projectConfig.projectName) || "프로젝트";
    const today = this._today();
    const wLabel = (document.getElementById("globalReportWeek")?.textContent || "").trim() || today;
    const c = {
      design: "exec_a4", pal,
      wObj: { fullLabel: `${today} (${wLabel})` },
      projName: pName,
      docNo: `${pName}_${kind}_${today.replace(/-/g, "")}`,
      author: (typeof AuthManager !== "undefined" && AuthManager.getCurrentUser()?.name) || "PM (Admin)",
      integ: { nextStartDate: today, nextEndDate: today },
      data: { live: true, takenAt: today }
    };
    const T = (x, y, w, h, paras, o = {}) => Object.assign({ t: "text", x, y, w, h, paras }, o);
    const R = (x, y, w, h, fill, o = {}) => Object.assign({ t: "rect", x, y, w, h, fill }, o);
    const p = (text, size, o = {}) => ({ text: String(text == null ? "" : text), size, bold: !!o.bold, color: o.color || "1F2937", align: o.align || "l", bullet: !!o.bullet });

    const titles = {
      dashboard: "공정 S-커브 · 서브시스템별 종합 진척 요약",
      wbs: "WBS 일정 및 지연 Task 현황",
      gantt: "추진 로드맵 · 주요 마일스톤 일정",
      req: "요구사항(REQ) 추진 현황",
      voc: "VOC 접수 및 처리 현황",
      defects: "테스트 결함 현황 (판정 · 조치율)",
      patch: "패치 실적 및 계획 현황",
      meeting: "회의 및 미결 Action Item 현황"
    };

    const tasks = (typeof wbsData !== "undefined" ? wbsData : []);
    const leaves = tasks.filter((t, i) => {
      if (!t) return false;
      const next = tasks[i + 1];
      return !(next && next.system === t.system && next.level > t.level);
    });
    const baseTasks = leaves.length ? leaves : tasks;

    let summaryText = "", summaryColor = "191D24", cols = [], allRows = [];

    if (kind === "defects") {
      const all = typeof SimpleDefects !== "undefined" ? SimpleDefects.list().filter(d => SimpleDefects._getDefectStatus(d) !== "삭제") : [];
      const done = all.filter(d => SimpleDefects._getDefectStatus(d) === "완료").length;
      const severe = all.filter(d => SimpleDefects._getDefectStatus(d) !== "완료" && SimpleDefects._getJudge(d) === "결함(심각)").length;
      const rate = all.length ? Math.round((done / all.length) * 100) : 100;
      summaryText = `전체 ${all.length}건  ·  완료 ${done}건  ·  결함(심각) 미결 ${severe}건  ·  조치율 ${rate}%`;
      summaryColor = "EA002C";
      cols = [["ID", 1.1], ["파트", 0.9], ["구분", 1.2], ["결함 내용", 4.1], ["요청자", 1.1], ["접수일", 1.2], ["판정", 1.4], ["처리상태", 1.2]];
      allRows = all.map(d => [d.id || "-", d.system || "-", d.testStage || "통합테스트", { t: d.title || "-", a: "l" }, d.requester || "-", d.regDate || "-", SimpleDefects._getJudge(d), SimpleDefects._getDefectStatus(d)]);
    } else if (kind === "patch") {
      const all = (typeof SimplePatch !== "undefined" && SimplePatch._list) ? SimplePatch._list() : (typeof patchData !== "undefined" ? patchData : []);
      const done = all.filter(r => r.status === "완료").length;
      const pend = all.filter(r => !r.status).length;
      summaryText = `패치 총 ${all.length}건  ·  완료 ${done}건  ·  진행전 ${pend}건  ·  보류/취소 ${all.length - done - pend}건`;
      cols = [["ID", 1.1], ["패치일자", 1.3], ["파트", 1.0], ["패치 내용", 5.2], ["패치대상", 1.6], ["상태", 1.0], ["출처", 1.0]];
      allRows = all.map(r => {
        if (typeof SimplePatch !== "undefined" && SimplePatch._resolveSourceId) SimplePatch._resolveSourceId(r);
        const tgt = Array.isArray(r.targets) && r.targets.length ? r.targets.join(", ") : "-";
        return [r.id || "-", r.date || "-", r.system || "-", { t: r.content || "-", a: "l" }, tgt, r.status || "진행전", r.sourceId || "-"];
      });
    } else if (kind === "req") {
      const all = (typeof reqMasterData !== "undefined" ? reqMasterData : []).filter(r => r && r.status !== "삭제");
      const done = all.filter(r => r.status === "완료").length;
      const added = all.filter(r => r.origin === "추가").length;
      const rate = all.length ? Math.round((done / all.length) * 100) : 0;
      summaryText = `요구사항 총 ${all.length}건 (추가 ${added}건)  ·  완료 ${done}건  ·  완료율 ${rate}%`;
      cols = [["ID", 1.2], ["파트", 1.1], ["구분", 0.9], ["유형", 1.1], ["요구사항 명칭", 5.5], ["중요도", 1.1], ["상태", 1.3]];
      allRows = all.map(r => [r.id || "-", r.system || "-", r.origin === "추가" ? "추가" : "초기", r.type || "-", { t: r.name || "-", a: "l" }, r.priority || "중", r.status || "진행전"]);
    } else if (kind === "voc") {
      const all = (typeof vocData !== "undefined" ? vocData : []).filter(v => v && v.category !== "버그" && v.status !== "삭제");
      const done = all.filter(v => v.status === "완료").length;
      summaryText = `VOC 총 ${all.length}건  ·  처리 완료 ${done}건  ·  미조치 ${all.length - done}건`;
      cols = [["ID", 1.1], ["파트", 1.1], ["판정", 1.3], ["VOC 내용", 6.0], ["요청자", 1.4], ["상태", 1.3]];
      allRows = all.map(v => [v.id || "-", v.system || "-", v.vocType || v.category || "미판정", { t: v.title || "-", a: "l" }, v.requester || v.owner || "-", v.status || "진행전"]);
    } else if (kind === "meeting") {
      const acts = this.collectAllActions();
      const open = acts.filter(a => !a.done);
      summaryText = `전체 Action Item ${acts.length}건  ·  미결 ${open.length}건  ·  완료 ${acts.length - open.length}건`;
      summaryColor = "EA002C";
      cols = [["파트", 1.0], ["출처 회의", 3.1], ["Action Item", 4.5], ["담당자", 1.2], ["기한", 1.2], ["D-Day", 1.2]];
      allRows = (open.length ? open : acts).map(a => [a.system, { t: a.meetingTitle, a: "l" }, { t: a.title, a: "l" }, a.owner, a.due || "-", a.done ? "완료" : a.dd.text]);
    } else if (kind === "dashboard") {
      const sysList = (typeof getAllSubsystemNames === "function" ? getAllSubsystemNames() : []);
      const avgP = baseTasks.length ? Math.round(baseTasks.reduce((s, t) => s + (parseFloat(t.pProg) || 0), 0) / baseTasks.length) : 0;
      const avgA = baseTasks.length ? Math.round(baseTasks.reduce((s, t) => s + (parseFloat(t.aProg) || 0), 0) / baseTasks.length) : 0;
      summaryText = `Leaf Task ${baseTasks.length}건  ·  계획 진척 ${avgP}%  ·  실적 진척 ${avgA}%  ·  편차 ${avgA - avgP >= 0 ? "+" : ""}${avgA - avgP}%p`;
      cols = [["서브시스템", 2.4], ["Task 수", 1.6], ["계획 진척", 2.0], ["실적 진척", 2.0], ["진척 편차", 2.2], ["지연 Task", 2.0]];
      allRows = sysList.map(sys => {
        const st = baseTasks.filter(t => t.system === sys);
        const sp = st.length ? Math.round(st.reduce((s, t) => s + (parseFloat(t.pProg) || 0), 0) / st.length) : 0;
        const sa = st.length ? Math.round(st.reduce((s, t) => s + (parseFloat(t.aProg) || 0), 0) / st.length) : 0;
        const del = st.filter(t => (t.pEnd && t.pEnd < today) && (parseFloat(t.aProg) || 0) < 100).length;
        const gap = sa - sp;
        return [sys, `${st.length}건`, `${sp}%`, `${sa}%`, { t: `${gap >= 0 ? "+" : ""}${gap}%p`, c: gap < -5 ? "EA002C" : "1F2937", b: gap < -5 }, { t: `${del}건`, c: del > 0 ? "EA002C" : "1F2937" }];
      });
    } else if (kind === "gantt") {
      const milestones = tasks.filter(t => t && (t.level === 1 || t.level === 2));
      const list = milestones.length ? milestones : baseTasks;
      summaryText = `추진 로드맵 주요 단계 ${milestones.length}건  ·  기준일 ${today}`;
      cols = [["파트", 1.2], ["레벨", 0.8], ["단계 / 주요 Task", 4.6], ["계획 시작", 1.5], ["계획 종료", 1.5], ["계획", 1.3], ["실적", 1.3]];
      allRows = list.map(t => [t.system || "-", `L${t.level || 1}`, { t: t.name || "-", a: "l" }, t.pStart || "-", t.pEnd || "-", `${Math.round(parseFloat(t.pProg) || 0)}%`, `${Math.round(parseFloat(t.aProg) || 0)}%`]);
    } else {
      const delayed = baseTasks.filter(t => t && (t.status === "지연" || (((t.pEnd || t.endDate) && (t.pEnd || t.endDate) < today) && (parseFloat(t.aProg ?? t.pProg) || 0) < 100)));
      const avg = baseTasks.length ? Math.round(baseTasks.reduce((s, t) => s + (parseFloat(t.aProg ?? t.pProg) || 0), 0) / baseTasks.length) : 0;
      summaryText = `Leaf Task ${baseTasks.length}건  ·  평균 실적 진척률 ${avg}%  ·  지연 Task ${delayed.length}건`;
      cols = [["파트", 1.0], ["WBS ID", 1.2], ["Task 명", 5.2], ["담당자", 1.3], ["종료일", 1.3], ["진척", 1.0], ["상태", 1.2]];
      allRows = (delayed.length ? delayed : baseTasks).map(t => [t.system || "-", t.id || "-", { t: t.name || "-", a: "l" }, t.owner || "-", t.pEnd || t.endDate || "-", `${t.aProg ?? t.pProg ?? 0}%`, (t.pEnd && t.pEnd < today && (parseFloat(t.aProg) || 0) < 100) ? "지연" : "정상"]);
    }

    const PER_PAGE = 9;
    const totalPages = Math.max(1, Math.ceil(allRows.length / PER_PAGE));
    const slides = [];
    for (let page = 0; page < totalPages; page++) {
      const chunk = allRows.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
      const baseTitle = titles[kind] || "현황 요약";
      const pageTitle = totalPages > 1 ? `${baseTitle} (${page + 1}/${totalPages})` : baseTitle;
      const els = ExecDeck._head("exec_a4", c, pageTitle, "", T, R, p);
      els.push(T(0.55, 1.05, 12.2, 0.35, [p(summaryText, 12, { bold: true, color: summaryColor })]));
      const x = 0.55, y = 1.55, rh = 0.42;
      let xx = x;
      cols.forEach(([h, w]) => {
        els.push(R(xx, y, w, rh, "191D24"));
        els.push(T(xx, y, w, rh, [p(h, 10, { bold: true, color: "FFFFFF", align: "ctr" })], { anchor: "ctr" }));
        xx += w;
      });
      chunk.forEach((row, ri) => {
        const yy = y + rh * (ri + 1);
        xx = x;
        row.forEach((cell, ci) => {
          const val = (cell && typeof cell === "object") ? cell.t : cell;
          const col = (cell && cell.c) || "1F2937";
          els.push(R(xx, yy, cols[ci][1], rh, ri % 2 ? "F8F9FB" : "FFFFFF", { line: "E4E4E7" }));
          els.push(T(xx, yy, cols[ci][1], rh, [p(val, 9.5, { bold: !!(cell && cell.b), color: col, align: (cell && cell.a) || "ctr" })], { anchor: "ctr" }));
          xx += cols[ci][1];
        });
      });
      slides.push({ name: pageTitle, els });
    }

    const blob = ExecDeck.toPptxBlob({ c, slides });
    if (typeof ExcelSync !== "undefined" && typeof ExcelSync._triggerDownload === "function") {
      ExcelSync._triggerDownload(blob, `${pName}_${kind}_${today.replace(/-/g, "")}.pptx`);
    }
    if (typeof showToast === "function") showToast(`📑 [${titles[kind] || kind}] 파워포인트 장표 총 ${slides.length}장을 다운로드했습니다.`);
  },

  _downloadXlsx(prefix, header, rows) {
    if (typeof ExcelSync === "undefined" || typeof ExcelSync._buildXlsxBlob !== "function") return;
    const san = v => typeof ExcelSync.sanitizeFormulaInjection === "function" ? ExcelSync.sanitizeFormulaInjection(v) : String(v == null ? "" : v);
    const sheetRows = [{ cells: header, styleId: 1, height: 24 }];
    (rows || []).forEach(r => sheetRows.push({ cells: r.map(san), styleId: 2, height: 20 }));
    const blob = ExcelSync._buildXlsxBlob([{ name: prefix.slice(0, 31), colWidths: header.map(() => 18), rows: sheetRows }]);
    const fname = typeof ExcelSync.stdName === "function" ? ExcelSync.stdName(prefix, [], "xlsx", this._today().replace(/-/g, "")) : `${prefix}_${this._today().replace(/-/g, "")}.xlsx`;
    if (typeof ExcelSync._triggerDownload === "function") ExcelSync._triggerDownload(blob, fname);
  },

  _bindEvents() {
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-se-act]");
      if (!btn) return;
      const act = btn.getAttribute("data-se-act");
      const val = btn.getAttribute("data-se-val") || "";
      if (act === "weekly-autocollect") this.autoCollectForWeekly();
      else if (act === "export-slide") this.exportSingleSlide(val);
    });
  }
};
window.SimpleEnhancements = SimpleEnhancements;

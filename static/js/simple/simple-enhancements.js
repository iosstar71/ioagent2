// =============================================================================
// IOSTAR-PM Simple — 고도화 모듈 (SimpleEnhancements)
//  1) 회의 탭 표준 서브탭([⚡ Action Item 현황])에 미결 건수 배지 연동 (중복 바 제거)
//  2) 주간보고 1-클릭 자동 수집: WBS 지연 Task + 회의 Action Item + VOC + 테스트 결함 (PL 범위 자동 반영)
//  3) 화면별 장표 다운로드(PPTX): 대시보드 · WBS · Gantt · 요구사항 · 회의 · VOC · 결함 · 패치 목록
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

  _esc(s) { return escapeHtml(s); },

  _today() {
    return DayUtil.rep();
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
    (Array.isArray(meetingsData) ? meetingsData : []).forEach(m => {
      if (!m) return;
      const items = Array.isArray(m.actionItems) ? m.actionItems : (Array.isArray(m.actions) ? m.actions : []);
      items.forEach((a, idx) => {
        if (!a || Metrics.isDel(a)) return;
        const done = !!(a.done || Metrics.isDone(a) || a.status === "DONE");
        const due = a.dueDate || "";   // 예정일을 적지 않은 것은 지연으로 세지 않음 (Action Item 화면과 같음)
        const dd = this._dday(due);
        list.push({
          meetingId: m.id,
          meetingTitle: m.title || "(회의명 없음)",
          meetingDate: m.date || "",
          system: a.system || m.system || "공통",
          idx,
          raw: a,
          title: a.title || a.task || a.content || "",
          owner: Who.name(a.owner) || "-",
          dueDate: due,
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
      badge.className = "sm-open-badge";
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
    const bar = pane.querySelector(".page-head-actions") || pane.querySelector(".sub-header-bar .u-flex:last-child") || pane.querySelector(".sub-header-bar");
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
    const isAll = (!Permission.canEditAllSubsystems || Permission.canEditAllSubsystems());
    const ownSet = !isAll ? new Set(Permission.ownSubsystems()) : null;
    const inScope = (sys) => isAll || !ownSet || !sys || sys === "ALL" || sys === "공통" || ownSet.has(sys);

    const delayed = wbsData.filter(t => t && t.isLeaf && inScope(t.system) && WBSEngine.getTaskStatus(t, today).code === "delayed");
    const openActs = this.collectAllActions().filter(a => !a.done && inScope(a.system));
    const openReqs = (reqMasterData).filter(r => r && inScope(r.system) && !Metrics.isDone(r) && !Metrics.isDel(r));
    const addedReqs = openReqs.filter(r => r.origin === "추가").length;
    const openVocs = Metrics.vocOpen(vocData.filter(v => v && inScope(v.system)));
    const openDefs = Metrics.defectStats(defectData, today).list.filter(d => inScope(d.system) && !Metrics.defectDone(d));

    const lines = [];
    if (delayed.length) lines.push(`[WBS 지연 ${delayed.length}건] ` + delayed.slice(0, 3).map(t => `${t.system || ""} ${t.name}(${Metrics.f1(t.aProg ?? t.pProg ?? 0)}%)`).join(" / "));
    if (openReqs.length) lines.push(`[미완료 요구사항 ${openReqs.length}건${addedReqs ? `(추가 ${addedReqs})` : ""}] ` + openReqs.slice(0, 3).map(r => `${r.system || ""} ${r.name || r.id}(${r.status || "진행전"})`).join(" / "));
    if (openActs.length) lines.push(`[미결 Action ${openActs.length}건] ` + openActs.slice(0, 3).map(a => `${a.system} ${a.title}(${Who.name(a.owner)}, ~${a.dueDate || "미정"})`).join(" / "));
    if (openVocs.length) lines.push(`[미조치 VOC ${openVocs.length}건] ` + openVocs.slice(0, 2).map(v => `${v.system || ""} ${v.title}`).join(" / "));
    if (openDefs.length) lines.push(`[미결 결함 ${openDefs.length}건] ` + openDefs.slice(0, 2).map(d => `${d.system || ""} ${d.title}(${DefectList._getJudge(d)})`).join(" / "));

    const scopeLabel = isAll ? "전 파트" : Array.from(ownSet || []).join(", ");
    const issueEl = document.getElementById("wrIssuesNotes") || document.querySelector("#tab-weekly-report textarea[id*='issue'], #tab-weekly-report textarea[id*='Issue'], #wrIssueInput");
    // 사람이 쓴 현안은 그대로 두고, 앞서 자동으로 넣은 줄만 새 것으로 바꿔 뒤에 붙임
    const auto = /^\[(WBS 지연|미완료 요구사항|미결 Action|미조치 VOC|미결 결함) \d+건|특이 지연 및 미결 현안 없음 \(정상 추진 중\)$/;
    const now = issueEl ? issueEl.value : (WeeklyReportManager.currentWeekReport || {}).issuesNotes, mine = String(now || "").split(/\r?\n/).filter(l => l.trim() && !auto.test(l) && l.trim() !== "특이사항 없음");
    const summary = mine.concat(lines).join("\n") || `${scopeLabel} 특이 지연 및 미결 현안 없음 (정상 추진 중)`;
    if (WeeklyReportManager.currentWeekReport) {
      WeeklyReportManager.currentWeekReport.issuesNotes = summary;
    }
    if (issueEl) {
      issueEl.value = summary;
      if (typeof issueEl.dispatchEvent === "function") {
        issueEl.dispatchEvent(new Event("input", { bubbles: true }));
        issueEl.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    showToast(`자동 수집 완료(${scopeLabel}): WBS지연 ${delayed.length} · 요구사항 ${openReqs.length} · Action ${openActs.length} · VOC ${openVocs.length} · 결함 ${openDefs.length}건`);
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
      const bar = pane.querySelector(".page-head-actions") || pane.querySelector(".sub-header-bar .u-flex:last-child") || pane.querySelector(".sub-header-bar");
      if (!bar) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-sm";
      btn.setAttribute("data-se-act", "export-slide");
      btn.setAttribute("data-se-val", t.kind);
      btn.setAttribute("data-se-export", t.kind);
      btn.title = I18N.tf("{a} 화면의 전체 목록을 페이지 자동 분할 파워포인트 장표로 내보냅니다", { a: I18N.t(t.label) });
      btn.textContent = "📑 장표 다운로드 (파워포인트)";
      btn.setAttribute("data-btn", "file-down");
      bar.appendChild(btn);
      if (bar.classList.contains("page-head-actions")) PageHead.groupIO(bar);   // 엑셀 다운로드와 한 메뉴로
    });
  },

  // 화면 하나의 목록 → 장표: 표 엔진 · 머리줄 · (계속) 장은 주간보고 PPT 와 같은 것(ExecDeck.buildTable), 건수 · 진척률은 화면과 같은 계산(Metrics · 현황)
  exportSingleSlide(kind) {
    const week = ExecDeck.week();
    if (!BodyLoad.weekReady(week)) { BodyLoad.week(week).then(ok => { if (ok) this.exportSingleSlide(kind); }); return; }
    const def = (this.SLIDE_TABLES[kind] || this.SLIDE_TABLES.wbs)();
    const deck = ExecDeck.buildTable(week, def);
    if (!deck) { showToast("⚠️ 보고 주차를 찾을 수 없습니다."); return; }
    ExcelSync._triggerDownload(ExecDeck.toPptxBlob(deck), `${ProjectCode.fileHead()}_${kind}_${DayUtil.today().replace(/-/g, "")}.pptx`);
    showToast(`📑 [${def.title}] 파워포인트 장표 총 ${deck.slides.length}장을 다운로드했습니다.`);
  },

  // 화면마다의 장표: { title, sum(한 줄 요약), cols: [머리글, 폭 비율, 정렬], rows }
  SLIDE_TABLES: {   // i18n-ok: PPT 파일에 들어가는 글
    dashboard() {
      const m = ReportExporter._collectMetrics(), gap = v => `${v > 0 ? "+" : ""}${Metrics.f1(v)}%p`;
      return {
        title: "공정 S-커브 · 서브시스템별 종합 진척 요약",
        sum: `계획 진척 ${Metrics.f1(m.totalPlan)}%  ·  실적 진척 ${Metrics.f1(m.totalActual)}%  ·  달성률 ${Metrics.rateText(m.achieveRate)}  ·  지연 Task ${WeeklyExport.delayedCount(m)}건`,
        cols: [["서브시스템", 2.4], ["Task 수", 1.4], ["계획 진척", 1.6], ["실적 진척", 1.6], ["진척 편차", 1.6], ["달성률", 1.6], ["지연 Task", 1.4]],
        rows: m.subsystemRows.map(r => {
          const g = parseFloat(r[7]) - parseFloat(r[6]), rate = Metrics.achv(parseFloat(r[6]), parseFloat(r[7])), late = parseInt(r[9], 10) || 0;
          return [{ text: r[1], bold: true }, `${r[5]}건`, r[6], r[7], gap(g), { text: Metrics.rateText(rate), rate }, { text: `${late}건`, bad: late > 0 }];
        })
      };
    },
    wbs() {
      const d = WeeklyExport.data({}).delayed, leaves = wbsData.filter(t => t.isLeaf).length;
      return {
        title: "WBS 일정 및 지연 Task 현황", sum: `전체 Task ${leaves}건  ·  지연 Task ${d.length}건`, empty: "지연 중인 Task 가 없습니다.",
        cols: [["서브시스템", 1.2], ["WBS ID", 1.1], ["Task 명", 4.6, "l"], ["담당자", 1.3], ["계획 종료", 1.2], ["계획 / 실적", 1.3]],
        rows: d.map(t => [t.system || "-", t.id, t.name, t.owner || "-", t.pEnd || "-", { text: `${Metrics.f1(t.pProg)}% / ${Metrics.f1(t.aProg)}%`, bad: true }])
      };
    },
    gantt() {
      const list = wbsData.filter(t => t.level === 1 || t.level === 2);
      return {
        title: "추진 로드맵 · 주요 단계 일정", sum: `주요 단계 ${list.length}건  ·  기준일 ${DayUtil.rep()}`,
        cols: [["서브시스템", 1.2], ["레벨", 0.7], ["단계", 4.2, "l"], ["계획 시작", 1.3], ["계획 종료", 1.3], ["계획", 0.9], ["실적", 0.9]],
        rows: list.map(t => [t.system || "-", `L${t.level}`, { text: t.name || "-", bold: t.level === 1 }, t.pStart || "-", t.pEnd || "-", `${Metrics.f1(t.pProg)}%`, `${Metrics.f1(t.aProg)}%`])
      };
    },
    req() {
      const s = Metrics.reqStats(reqMasterData);
      return {
        title: "요구사항(REQ) 추진 현황", sum: `요구사항 총 ${s.total}건 (추가 ${s.added}건)  ·  완료 ${s.done}건  ·  완료율 ${s.rateText}`,
        cols: [["ID", 1.3], ["서브시스템", 1.1], ["구분", 0.7], ["유형", 1.0], ["요구사항", 4.6, "l"], ["우선순위", 0.9], ["상태", 0.9]],
        rows: s.list.map(r => [r.id, r.system || "-", r.origin === "추가" ? "추가" : "초기", r.type || "-", r.name || "-", r.priority || "-", r.status || "진행전"])
      };
    },
    voc() {
      const s = Metrics.vocStats(vocData);
      return {
        title: "VOC 접수 및 처리 현황", sum: `VOC 총 ${s.total}건  ·  처리 완료 ${s.done}건  ·  처리율 ${Metrics.pctText(s.done, s.total)}  ·  미조치 ${Metrics.vocOpen(vocData).length}건`,
        cols: [["ID", 1.3], ["서브시스템", 1.1], ["판정", 1.0], ["VOC 제목", 4.6, "l"], ["요청자", 1.4], ["상태", 0.9]],
        rows: vocData.filter(v => v && !Metrics.isDel(v)).map(v => [v.id, v.system || "-", Metrics.judgeOf(v), v.title || "-", Who.name(v.requester) || "-", v.status || "진행전"])
      };
    },
    defects() {
      const s = Metrics.defectStats(defectData, DayUtil.rep());
      return {
        title: "테스트 결함 현황 (판정 · 조치율)", sum: `전체 ${s.total}건  ·  미결 ${s.open}건  ·  결함(심각) 미결 ${s.severeOpen}건  ·  조치율 ${Metrics.pctText(s.total - s.open, s.total)}`,
        cols: [["ID", 1.0], ["서브시스템", 1.1], ["테스트 단계", 1.2], ["결함 제목", 3.9, "l"], ["요청자", 1.2], ["접수일", 1.1], ["판정", 1.1], ["처리상태", 0.9]],
        rows: s.list.map(d => [d.id, d.system || "-", d.testStage || "-", d.title || "-", Who.name(d.requester) || "-", d.regDate || "-", Metrics.defectJudgeOf(d), DefectList._getDefectStatus(d)])
      };
    },
    patch() {
      const all = PatchList._list(), done = all.filter(r => Metrics.isDone(r)).length, pend = all.filter(r => PatchList.pending(r)).length;
      return {
        title: "패치 실적 및 계획 현황", sum: `패치 총 ${all.length}건  ·  완료 ${done}건  ·  진행전 ${pend}건  ·  보류/취소 ${all.length - done - pend}건`,
        cols: [["ID", 1.0], ["패치일자", 1.1], ["서브시스템", 1.1], ["패치 내용", 4.4, "l"], ["패치대상", 1.4], ["상태", 0.8], ["출처", 1.2]],
        rows: all.map(r => [r.id || "-", r.patchDate || "-", r.system || "-", r.title || "-", PatchList.formatTargets(r.targets), r.status || "진행전", PatchList._resolveSourceId(r) || "-"])
      };
    },
    meeting() {
      const acts = SimpleEnhancements.collectAllActions(), open = acts.filter(a => !a.done);
      return {
        title: "회의 미결 Action Item 현황", sum: `전체 Action Item ${acts.length}건  ·  미결 ${open.length}건  ·  완료 ${acts.length - open.length}건`, empty: "미결 Action Item 이 없습니다.",
        cols: [["서브시스템", 1.1], ["출처 회의", 2.7, "l"], ["Action Item", 3.8, "l"], ["담당자", 1.2], ["완료 예정일", 1.1], ["D-Day", 1.1]],
        rows: open.map(a => [a.system, a.meetingTitle, a.title, a.owner, a.dueDate || "-", { text: a.dd.text, bad: a.dd.overdue }])
      };
    }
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

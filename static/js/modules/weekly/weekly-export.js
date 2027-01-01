// =============================================================================
// 주간보고 내려받기 (WeeklyExport)
// -----------------------------------------------------------------------------
//  - 파일 이름 규칙: {파일약칭}_주간보고_{yyyy}W{주차}_{범위}_{양식}_{판}.{확장자}
//      예) P001_주간보고_2027W22_ALL_DOC-T_v2.docx
//      범위: ALL(종합) / S-서브시스템 / D-분야,  양식: XLSX (엑셀 주간보고)
//      판: 작성 완료 횟수(v1, v2 …), 작성 완료 전 = DRAFT, 작성 완료본 없이 자동 생성 = AUTO
//  - 작성 시점 자료: [작성 완료] 할 때 지표·요구사항·VOC·회의·Action Item 을 보고서에 함께 저장(snapshot)
//      → 지난 주간보고는 나중에 내려받아도 작성 당시 숫자로 나옴
//  - 엑셀은 보고서 모델(model)로 만듦. toDocxBlob 은 Word 문서 양식 틀 — [주간보고 보기]의 Word 내보내기(WeeklyView)가 씀
//      1. 개요 및 핵심 지표  2. 금주 추진 실적  3. 차주 추진 계획
//      4. 이슈 · 요구사항 · VOC  5. 회의 · Action Item  6. 작성 현황
// =============================================================================
var WeeklyExport = {
  // ---------------------------------------------------------------------------
  // 파일 이름
  // ---------------------------------------------------------------------------
  safe(s) {
    return String(s === undefined || s === null ? "" : s)
      .replace(/[\\/:*?"<>|\[\]()~{}#%&+=,;'`!@$^]+/g, "_")
      .replace(/\s+/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "");
  },
  fileCode() {
    const pid = ProjectContext.current;
    const c = (projectConfig && projectConfig.fileCode) || (pid && pid !== "DEFAULT" ? pid : "") || "PRJ";
    return TextUtil.cut(this.safe(c), 20) || "PRJ";
  },
  scopeCode(scope, value) {
    if (scope === "SYS") return "S-" + this.safe(value);
    if (scope === "DOMAIN") return "D-" + this.safe(value);
    return "ALL";
  },
  revLabel(rep) {
    if (!rep) return "DRAFT";
    if (rep.integrated && rep.integratedFrom && rep.integratedFrom.auto) return "AUTO";
    if (rep.revision) return "v" + rep.revision;
    if ((rep.status || "DONE") === "DONE" && rep.updatedAt) return "v1";
    return "DRAFT";
  },
  docNo(rep) {
    const sc = WeeklyReportManager.reportScope(rep);
    const w = String(rep.weekNo || 0).padStart(2, "0");
    const y = rep.year || String(rep.startDate || "").slice(0, 4);
    return `${this.fileCode()}_주간보고_${y}W${w}_${this.scopeCode(sc.scope, sc.value)}_${this.revLabel(rep)}`;
  },
  fileName(rep, fmt) {
    const ext = fmt === "XLSX" ? "xlsx" : "docx";
    const sc = WeeklyReportManager.reportScope(rep);
    const w = String(rep.weekNo || 0).padStart(2, "0");
    const y = rep.year || String(rep.startDate || "").slice(0, 4);
    return `${ProjectCode.fileHead()}_주간보고_${y}W${w}_${this.scopeCode(sc.scope, sc.value)}_${fmt}_${this.revLabel(rep)}_${DayUtil.today().replace(/-/g, "")}.${ext}`;
  },

  // ---------------------------------------------------------------------------
  // 작성 시점 자료 (snapshot)
  // ---------------------------------------------------------------------------
  _metrics() {
    const m = (ReportExporter._collectMetrics) ? ReportExporter._collectMetrics() : null;
    if (!m) return null;
    return {
      totalPlan: m.totalPlan, totalActual: m.totalActual, achieveRate: m.achieveRate,
      subsystemRows: m.subsystemRows, sysRaw: m.sysRaw, integratedRows: m.integratedRows, delivStats: m.delivStats, activeRounds: m.activeRounds
    };
  },
  _actionsOfWeek(start, end) {
    return MeetingManager.getAllActionItems().filter(a => !Metrics.isDel(a) && (
      (a.meetingDate >= start && a.meetingDate <= end) ||
      (a.dueDate && a.dueDate >= start && a.dueDate <= end) ||
      (!Metrics.isDone(a) && a.dueDate && a.dueDate <= end)))
      .map(a => ({ id: a.id, system: a.system || a.meetingSystem || "", title: a.title, owner: Who.name(a.owner) || "", dueDate: a.dueDate || "", status: a.status || "", meetingTitle: a.meetingTitle || "", meetingDate: a.meetingDate || "" }));
  },
  _meetings(start, end) {
    return MeetingManager.getWeeklyMeetings(start, end).map(m => ({
      date: m.date, startTime: m.startTime || "", endTime: m.endTime || "", system: m.system || "ALL", title: m.title || "",
      location: m.location || "", host: Who.name(m.host) || "", status: m.status || "",
      decisions: MeetingManager.decisionsOf(m).join(" / ") || m.summary || ""
    }));
  },
  // 주차별 누적 계획 진척률 — 화면 S-커브 · 종합보고서와 같은 계산 (최하위 Task 기준)
  _planCurve() {
    const weeks = WeeklyReportManager.getAllWeeks(), pts = WBSEngine.curve(weeks.map(w => w.endDate), "");
    return weeks.map((w, i) => ({ w: w.weekNum, label: String(w.startDate).slice(5).replace("-", "/"), p: pts[i].plan }));
  },
  _sdlc() {
    const m = (ReportExporter._collectMetrics) ? ReportExporter._collectMetrics() : null;
    return ((m && m.sdlcGroups) || []).filter(g => g.rows && g.rows.length).map(g => ({
      name: g.spec.name, phases: (g.spec.phases || []).map(p => ({ name: p.name, weight: p.weight })), rows: g.rows
    }));
  },
  // 스냅샷 · 보고서가 쓰는 요구사항 · VOC 칸 (지금 자료 · 변경 이력 · 예전 스냅샷 모두 이 모양으로)
  _reqRow(r) { return { id: r.id, system: r.system, name: r.name, type: r.type || "", status: r.status || "", priority: r.priority || "", origin: r.origin || "" }; },
  _vocRow(v) {
    return { id: v.id, system: v.system, priority: v.priority || "", title: v.title || "", requester: Who.name(v.requester) || "", regDate: v.regDate || "", dueDate: v.dueDate || "", status: v.status || "",
      judge: Metrics.judgeOf(v), stage: v.stage || "", severity: v.severity || "", doneDate: v.doneDate || "", action: v.action || "" };
  },
  // 그 시각의 요구사항 · VOC · 결함 · 패치 목록 (변경 이력으로 되돌림)
  _listsAt(at) {
    const live = r => r && !Metrics.isDel(r);
    return {
      reqs: ChangeHistory.rowsAt("reqMasterData", at, reqMasterData || []).filter(live).map(r => this._reqRow(r)),
      vocs: ChangeHistory.rowsAt("vocData", at, vocData || []).filter(live).map(v => this._vocRow(v)),
      defects: ChangeHistory.rowsAt("defectData", at, defectData || []).filter(live),
      patches: ChangeHistory.rowsAt("patchData", at, patchData || []).filter(live)
    };
  },
  // 지난 주차는 그 주에 등록한 실적으로 (WeekView.asOf)
  takeSnapshot(rep) { return WeekView.asOf(rep.endDate, () => { const s = this._snapshot(rep); return Object.assign(s, { curves: this._curves(rep, s) }); }); },
  // 작성 완료한 시점의 S-커브 (전체 · 보고 범위의 서브시스템마다 계획 · 실적) — 나중에 일정 · 실적 · 가중치를 바꿔도 그때의 곡선 그대로
  _curves(rep, s) {
    const weeks = WeeklyReportManager.getAllWeeks(), at = weeks.findIndex(w => w.endDate === rep.endDate), sc = { weeks: weeks.map(w => w.weekNum), last: at >= 0 ? at : weeks.length - 1 };
    const one = (sys, now) => { const c = ExecDeck.sysCurve(sc, sys, now.plan, now.actual, s.reportDate); return { p: this._pack(c.plan), a: this._pack(c.actual.slice(0, sc.last + 1)), e: c.estTo }; };
    const rows = s.metrics.subsystemRows || [], sys = {};
    WeekView.systemsOf(rep).forEach(n => { sys[n] = one(n, WBSEngine.rowProgress(rows.find(r => r[1] === n) || [])); });
    return { from: (weeks[0] || {}).startDate || "", n: weeks.length, last: sc.last, all: one("", WBSEngine.totalProgress(s.metrics)), sys };
  },
  // 곡선 줄이기: 앞의 0 은 개수로, 뒤에 이어지는 같은 값은 하나로 (2년 × 서브시스템 수만큼 저장되므로)
  _pack(list) {
    const v = list.map(x => Math.round(x * 100) / 100), i = v.findIndex(x => x !== 0);
    if (i < 0) return { z: v.length, v: [] };
    const out = v.slice(i);
    while (out.length > 1 && out[out.length - 1] === out[out.length - 2]) out.pop();
    return { z: i, v: out };
  },
  _unpack(x, n) { return Array.from({ length: n }, (_, i) => (i < x.z || !x.v.length ? 0 : x.v[Math.min(i - x.z, x.v.length - 1)])); },
  // 작성 완료본에 저장된 곡선 → { from, start · end: 그때의 프로젝트 기간, last, plan, actual, estTo } (없으면 null). 0.12.0 전에 작성 완료한 보고서는 전체 계획선만 있음 (actual 없음)
  savedCurve(d, sys) {
    const c = d && d.curves, all = !sys || sys === "ALL", x = c && (all ? c.all : c.sys[sys]);
    if (x) return { from: c.from, start: d.projectStartDate, end: d.projectEndDate, last: c.last, plan: this._unpack(x.p, c.n), actual: this._unpack(x.a, c.last + 1).concat(Array(c.n - c.last - 1).fill(null)), estTo: x.e };
    return d && !d.live && all && (d.planCurve || []).length ? { from: "", last: -1, plan: d.planCurve.map(w => w.p), actual: null, estTo: -1 } : null;
  },
  _snapshot(rep) {
    return {
      takenAt: DayUtil.stamp(),
      reportDate: projectConfig.reportDate || "",
      projectName: projectConfig.projectName || "",
      projectStartDate: projectConfig.projectStartDate || "",
      projectEndDate: projectConfig.projectEndDate || "",
      metrics: this._metrics(),
      rateRule: Metrics.rateRule(projectConfig),   // 달성률 판정 기준 — 나중에 설정을 바꿔도 이 보고서의 판정은 그대로
      // 요구사항 · VOC · 결함 · 패치 목록은 넣지 않음 — 볼 때 takenAt 시각의 목록을 변경 이력으로 다시 만듦 (ChangeHistory.rowsAt, data())
      hist: 1,
      meetingsCur: this._meetings(rep.startDate, rep.endDate),
      meetingsNext: this._meetings(rep.nextStartDate, rep.nextEndDate),
      actions: this._actionsOfWeek(rep.startDate, rep.endDate),
      // 경영 보고 장표용: S-커브 계획선(주차별) · 단계별 종합 공정 매트릭스(모든 유형) · 요구사항별 진척(서브시스템 한 줄씩)
      planCurve: this._planCurve(),
      sdlc: this._sdlc(),
      reqProg: ReqProgress.reportRows(),
      // 경영 보고 장표용: 지연 과업 · 마일스톤 — 목록은 종합 보고서에만 모두 (서브시스템 보고서는 크기 때문에 40건, 전체 건수는 delayedCount)
      delayed: (wbsData || []).filter(t => t.isLeaf && WBSEngine.getTaskStatus(t, projectConfig.reportDate).code === "delayed")
        .slice(0, rep.scope === "SYS" ? 40 : undefined).map(t => ({ id: t.id, system: t.system, name: t.name, pEnd: t.pEnd || "", pProg: t.pProg, aProg: t.aProg, owner: Who.name(t.owner) || "", bVar: Baseline.varOf(t, projectConfig) })),
      // 외부 의존 · 선행 현안 — 작성 화면에서 체크한 줄 + 한 줄 조치 (DepStatus.reportData)
      depReport: DepStatus.reportData(rep),
      // 리스크 · 이슈 — 등록한 것 (보기 · PPT · 메일 공통)
      riskReport: RiskIssue.reportData(rep),
      // 기준선 대비 (기준선을 확정한 뒤에만 has: true)
      baseline: Baseline.summary(wbsData, projectConfig),
      milestones: (projectConfig.milestones || []).filter(x => x && x.date && x.name && x.date >= WBSEngine.addDays(rep.startDate, -7))
        .sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(0, 12).map(x => ({ date: x.date, name: x.name, scope: x.scope || "ALL" }))
    };
  },
  // 지연 Task 건수 (최하위 Task) — 서브시스템별 진척의 지연 합. sys 를 주면 그 서브시스템만
  delayedCount(m, sys) { return ((m && m.subsystemRows) || []).filter(r => !sys || r[1] === sys).reduce((a, r) => a + (parseInt(r[9], 10) || 0), 0); },
  // 보고서에 쓸 자료: 작성 완료본은 저장된 snapshot, 아니면 지금 자료(live)
  //  unconfirmed: 실적을 확정하지 않은 서브시스템 (작성 완료본은 확정한 숫자라 없음) — 잠정 · 회색 표시와 안내 한 줄에 씀
  //  작성 완료본의 요구사항 · VOC 목록은 그 시각(takenAt) 기준으로 변경 이력에서 다시 만듦 (예전 스냅샷은 목록을 그대로 가짐)
  data(rep) {
    if (rep && rep.snapshot) {
      const s = rep.snapshot;
      // 목록을 그대로 가진 예전 스냅샷은 그 요구사항 · VOC 를, 나머지는 그 시각으로 되돌린 것을
      return Object.assign({ live: false, rateRule: Metrics.rateRule(null) }, this._listsAt(s.takenAt), s);
    }
    const r = rep || {}, cur = WeekView.asOf(r.endDate, () => this._snapshot(r));
    return Object.assign({ live: true, unconfirmed: WeekView.unconfirmed(r.endDate, WeekView.systemsOf(r)) }, cur, this._listsAt("9999"));
  },

  // ---------------------------------------------------------------------------
  // 보고서 모델 — 엑셀·워드 공통
  // ---------------------------------------------------------------------------
  model(rep) {   // i18n-ok: Word · 엑셀 파일에 들어가는 글
    const W = WeeklyReportManager;
    const sc = W.reportScope(rep);
    const allSys = W.scopeSystems(sc.scope, sc.value);
    // 종합 보고서는 작성 완료된 서브시스템 내용만 (서브시스템이 아닌 공통 항목은 포함)
    const done = rep.integrated && rep.integratedFrom ? rep.integratedFrom.done || [] : null;
    const systems = done ? allSys.filter(x => done.indexOf(x) !== -1) : allSys;
    const subsystemNames = getAllSubsystemNames();
    const inScope = sys => done ? (systems.includes(sys) || !subsystemNames.includes(sys)) : (sc.scope === "ALL" || systems.includes(sys));
    const d = this.data(rep);
    const m = d.metrics || {};
    const projName = d.projectName || projectConfig.projectName || "";
    const scopeLabel = W.scopeLabel(sc.scope, sc.value);
    const pct = v => `${Metrics.f1(v)}%`;
    const rate = (p, a) => Metrics.rateText(WBSEngine.progressOf(p, a).rate);
    const basis = d.live ? `현재 자료 기준 (${d.reportDate || "-"})` : `작성 완료 시점 자료 (${d.takenAt})`;
    const T = (title, headers, widths, rows, line, empty) => ({ title, headers, widths, rows, line, empty: empty || "해당 항목 없음" });

    // 1. 개요 및 핵심 지표
    const subRows = (m.subsystemRows || []).filter(r => inScope(r[1]));
    const s1 = {
      title: "1. 개요 및 핵심 지표",
      info: [
        ["프로젝트", projName], ["보고 주차", rep.weekLabel || ""],
        ["금주 기간", `${rep.startDate || ""} ~ ${rep.endDate || ""}`], ["차주 기간", `${rep.nextStartDate || ""} ~ ${rep.nextEndDate || ""}`],
        ["보고 범위", scopeLabel], ["공정 기준일", d.reportDate || ""],
        ["종합 계획", pct(m.totalPlan)], ["종합 실적", pct(m.totalActual) + (d.unconfirmed && d.unconfirmed.list.length ? " (잠정)" : "")], ["계산 방식", `서브시스템별 진척률 × 서브시스템 가중치${(m.subsystemRows || []).some(r => r[4] === "제외") ? " (PMO 제외)" : ""}`],
        ["달성률", rate(m.totalPlan, m.totalActual)], ["지연 Task", `${this.delayedCount(m, sc.scope === "SYS" ? sc.value : "")}건`]].concat(d.baseline && d.baseline.has ? [["기준선 대비", BaselineUI.sumText(d.baseline)]] : []),
      note: WeekView.footText(d.unconfirmed),
      tables: [Object.assign(T("서브시스템별 공정 진척", ["도메인", "서브시스템", "SDLC 유형", "담당 PM", "가중치", "Task 수", "계획", "실적", "달성률", "지연"],
        [11, 13, 15, 12, 8, 8, 8, 8, 9, 8],
        subRows.map(r => [r[0], r[1], r[2], r[3], isNaN(r[4]) ? r[4] : `${r[4]}%`, String(r[5]), pct(r[6]), pct(r[7]), rate(r[6], r[7]), `${r[9]}건`]),
        r => `[${r[1]}] 가중치 ${r[4]} · 계획 ${r[6]} · 실적 ${r[7]} · 달성률 ${r[8]} · 지연 ${r[9]} (${r[0]}, PM ${r[3]})`), { mute: r => WeekView.isOff(d.unconfirmed, r[1]) })]
    };
    // 2·3. 금주 실적 / 차주 계획
    const taskRow = (t, cur) => cur
      ? [t.system || "", t.manual ? "직접입력" : (t.wbsId || ""), t.name || "", Who.name(t.owner) || "", t.manual ? "-" : pct(t.pProg), t.manual ? "-" : pct(t.aProg), t.status || "", t.detail || ""]
      : [t.system || "", t.manual ? "직접입력" : (t.wbsId || ""), t.name || "", Who.name(t.owner) || "", t.manual ? "-" : pct(t.pProg), t.status || "", t.detail || ""];
    const s2 = {
      title: "2. 금주 추진 실적",
      texts: [["금주 실적 요약", rep.currentWeekSummary || "(작성된 요약 없음)"]],
      tables: [T(`금주 Task 실적 (${rep.startDate || ""} ~ ${rep.endDate || ""})`, ["서브시스템", "WBS ID", "Task명", "담당자", "계획", "실적", "상태", "추진 실적 및 조치 내역"],
        [11, 10, 30, 10, 8, 8, 8, 40],
        (rep.currentWeekTasks || []).map(t => taskRow(t, true)),
        r => `[${r[0]}] ${r[1]} ${r[2]}${r[3] ? ` (담당 ${r[3]})` : ""} — 계획 ${r[4]} / 실적 ${r[5]}, ${r[6]}${r[7] ? `: ${r[7]}` : ""}`,
        "금주 실적 항목 없음")]
    };
    const s3 = {
      title: "3. 차주 추진 계획",
      texts: [["차주 계획 요약", rep.nextWeekSummary || "(작성된 요약 없음)"]],
      tables: [T(`차주 Task 계획 (${rep.nextStartDate || ""} ~ ${rep.nextEndDate || ""})`, ["서브시스템", "WBS ID", "Task명", "담당자", "목표 계획", "상태", "차주 추진 계획 및 준비 사항"],
        [11, 10, 32, 10, 9, 8, 44],
        (rep.nextWeekTasks || []).map(t => taskRow(t, false)),
        r => `[${r[0]}] ${r[1]} ${r[2]}${r[3] ? ` (담당 ${r[3]})` : ""} — 목표 ${r[4]}${r[6] ? `: ${r[6]}` : ""}`,
        "차주 계획 항목 없음")]
        // 외부 의존 · 선행 현안 (Task 진척 다음 — 작성 화면에서 체크한 줄)
        .concat(Array.isArray(d.depReport) ? [T("외부 의존 · 선행 현안", ["경고", "구분", "서브시스템", "ID", "내용", "상대 · 선행", "필요일 · 시작", "최근 진행 기록", "담당자"],
          [8, 8, 11, 10, 32, 20, 12, 32, 10],
          d.depReport.filter(x => String(x.system || "").split(/,\s*/).some(inScope)).map(x => [x.warn, DepStatus.kindKo(x.kind), x.system, x.id, x.title + (x.cat ? ` (${x.cat})` : ""), x.party, [x.date, x.left].filter(Boolean).join(" "), x.action, x.owner]),
          r => `[${r[2]}] ${r[1]} ${r[3]} ${r[4]} — ${r[0]}, ${r[6]}${r[7] ? `: ${r[7]}` : ""}`, "외부 의존 · 선행 현안 없음")] : [])
        // 리스크 · 이슈: 등록한 것
        .concat(d.riskReport ? [T("리스크 · 이슈", ["구분", "ID", "서브시스템", "제목", "영향", "대응", "담당자", "완료 예정일"], [8, 9, 11, 34, 6, 30, 10, 10],
          d.riskReport.items.filter(x => !x.system || inScope(x.system)).map(x => [x.kind, x.id, x.system || "공통", x.title, x.impact, x.action, Who.name(x.owner), x.dueDate]),
          r => `[${r[0]}] ${r[1]} ${r[3]}${r[5] ? ` → ${r[5]}` : ""}`, "리스크 · 이슈 없음")] : [])
    };
    // 4. 이슈 · 요구사항 · VOC
    const reqBySys = {};
    (d.reqs || []).filter(r => inScope(r.system) && !Metrics.isDel(r)).forEach(r => {   // 삭제 건은 완료율에서 뺌
      (reqBySys[r.system] = reqBySys[r.system] || []).push(r);
    });
    const scopeVocs = (d.vocs || []).filter(v => inScope(v.system));
    const openVocs = Metrics.vocOpen(scopeVocs), scopeDefs = d.defects.filter(x => inScope(x.system));
    const judged = scopeVocs.some(v => "judge" in v);   // 예전 보고서 스냅샷에는 판정이 없음
    const df = Metrics.defectStats(scopeDefs, d.reportDate);
    const newV = scopeVocs.filter(v => v.regDate && v.regDate >= rep.startDate && v.regDate <= rep.endDate);
    const nvs = Metrics.vocStats(newV);
    const vocTexts = judged ? [["VOC · 결함", I18N.tf("금주 신규 {n}건 (오류 {a} · 개선 요청 {b} · 판정 대기 {c}) · 미결 {m}건", { n: newV.length, a: nvs.byJudge["오류"], b: nvs.byJudge["개선 요청"], c: nvs.undecided, m: openVocs.length })
      + (Metrics.hasTestStage(scopeDefs, d.reportDate) ? " / " + I18N.tf("테스트 결함 {t}건 중 미결 {o}건 (치명 · 높음 {k})", { t: df.total, o: df.open, k: df.critOpen }) : "")]] : [];
    const s4 = {
      title: "4. 이슈 · 요구사항 · VOC",
      texts: [["주요 현안 및 지원 요청", rep.issuesNotes || "특이사항 없음"]].concat(vocTexts),
      tables: [
        T("서브시스템별 요구사항 진척", ["서브시스템", "전체", "추가", "진행", "완료", "보류", "완료율"], [16, 10, 10, 10, 10, 10, 10],
          Object.keys(reqBySys).map(s => { const o = Metrics.reqStats(reqBySys[s]); return [s, `${o.total}건`, `${o.added}건`, `${o.prog}건`, `${o.done}건`, `${o.hold}건`, o.rateText]; }),
          r => `[${r[0]}] 요구사항 ${r[1]} (추가 ${r[2]}) 중 완료 ${r[4]} (완료율 ${r[6]}), 진행 ${r[3]}, 보류 ${r[5]}`, "요구사항 없음"),
        T("미완료 VOC · 결함", ["VOC ID", "서브시스템", "단계", "판정", "우선순위", "제목", "요청자", "목표일", "상태", "조치 내용"], [10, 11, 11, 9, 8, 30, 10, 11, 8, 32],
          openVocs.map(v => [v.id, v.system, v.stage || "", judged ? Metrics.judgeOf(v) : "", v.priority, v.title, Who.name(v.requester), v.dueDate, v.status, v.action]),
          r => `[${r[1]}] ${r[0]} ${r[5]} (${[r[3], r[4]].filter(Boolean).join(", ")}, 목표 ${r[7] || "-"}, ${r[8]})${r[9] ? ` — ${r[9]}` : ""}`, "미완료 VOC 없음")
      ]
    };
    // 5. 회의 · Action Item
    const mtg = list => (list || []).filter(x => x.system === "ALL" || inScope(x.system));
    const s5 = {
      title: "5. 회의 · Action Item",
      tables: [
        T("금주 회의", ["일자", "시간", "서브시스템", "회의명", "주관/장소", "결정 사항"], [11, 11, 11, 30, 18, 40],
          mtg(d.meetingsCur).map(x => [x.date, `${x.startTime}~${x.endTime}`, x.system, x.title, `${x.host || "-"} / ${x.location || "-"}`, x.decisions]),
          r => `${r[0]} ${r[3]} (${r[2]}, ${r[4]})${r[5] ? ` — ${r[5]}` : ""}`, "금주 회의 없음"),
        T("차주 예정 회의", ["일자", "시간", "서브시스템", "회의명", "주관/장소"], [11, 11, 11, 34, 22],
          mtg(d.meetingsNext).map(x => [x.date, `${x.startTime}~${x.endTime}`, x.system, x.title, `${x.host || "-"} / ${x.location || "-"}`]),
          r => `${r[0]} ${r[1]} ${r[3]} (${r[2]}, ${r[4]})`, "차주 예정 회의 없음"),
        T("Action Item (금주 도출 · 금주 마감 · 미완료)", ["ID", "서브시스템", "내용", "담당자", "목표일", "상태", "회의"], [10, 11, 34, 10, 11, 8, 26],
          (d.actions || []).filter(a => !a.system || inScope(a.system)).map(a => [a.id, a.system, a.title, Who.name(a.owner), a.dueDate, a.status, a.meetingTitle]),
          r => `${r[0]} ${r[2]} — 담당 ${r[3] || "-"}, 목표 ${r[4] || "-"}, ${r[5]}`, "해당 Action Item 없음")
      ]
    };
    // 6. 패치 실적 및 계획
    const patchWk = PatchList.forWeek(rep.startDate, rep.endDate, (rep.scope || "ALL") === "ALL" ? null : [rep.scopeValue || rep.scope], d.patches);
    const fmtTgt = x => PatchList.formatTargets(x);
    const s6 = {
      title: "6. 패치 실적 및 계획",
      tables: [
        T("금주 진행 패치 목록", ["패치일자", "서브시스템", "패치내용", "패치대상", "상태"], [12, 12, 42, 18, 10],
          patchWk.current.map(p => [p.patchDate || "-", p.system || "-", p.title || "-", fmtTgt(p.targets), p.status || "진행전"]),
          r => `${r[0]} [${r[1]}] ${r[2]} (대상: ${r[3]}, 상태: ${r[4]})`, "금주 진행 패치 없음"),
        T("이후 패치 계획 목록", ["패치일자", "서브시스템", "패치내용", "패치대상", "상태"], [12, 12, 42, 18, 10],
          patchWk.planned.map(p => [p.patchDate || "-", p.system || "-", p.title || "-", fmtTgt(p.targets), p.status || "진행전"]),
          r => `${r[0]} [${r[1]}] ${r[2]} (대상: ${r[3]}, 상태: ${r[4]})`, "이후 패치 계획 없음")
      ]
    };
    // 7. 작성 현황
    const s7 = {
      title: "7. 작성 현황",
      info: [
        ["문서 번호", this.docNo(rep)], ["작성자", rep.author || "-"],
        ["작성 완료", rep.updatedAt || "작성 완료 전"], ["자료 기준", basis]
      ],
      texts: rep.coverageNote ? [["종합 보고서 구성", rep.coverageNote]] : []
    };
    return {
      projName, weekLabel: rep.weekLabel || "", scopeLabel, docNo: this.docNo(rep), basis, live: d.live,
      author: rep.author || "", reportDate: d.reportDate || "", updatedAt: rep.updatedAt || "",
      sections: [s1, s2, s3, s4, s5, s6, s7]
    };
  },

  // ---------------------------------------------------------------------------
  // 엑셀 (시트 = 목차)
  // ---------------------------------------------------------------------------
  toXlsxBlob(model) {
    const sheetNames = ["1_개요_지표", "2_금주_실적", "3_차주_계획", "4_이슈_요구사항_VOC", "5_회의_ActionItem", "6_패치_실적계획", "7_작성현황"];
    const sheets = model.sections.map((sec, si) => {
      const rows = [], merges = [];
      const width = Math.max(4, ...(sec.tables || []).map(t => t.headers.length));
      const col = n => String.fromCharCode(64 + n);
      const push = (cells, styleId, height, merge) => {
        rows.push({ cells, styleId, height });
        if (merge) merges.push(`A${rows.length}:${col(width)}${rows.length}`);
      };
      push([`[${model.projName} 주간보고] ${model.weekLabel} · ${model.scopeLabel} — ${sec.title}`], 3, 26, true);
      push([`문서 번호 ${model.docNo}  ·  ${model.basis}`], 2, 18, true);
      push([], 0, 8);
      if (sec.info) {
        for (let i = 0; i < sec.info.length; i += 2) {
          const a = sec.info[i], b = sec.info[i + 1];
          push(b ? [a[0], a[1], b[0], b[1]] : [a[0], a[1]], 2, 20);
        }
        push([], 0, 8);
      }
      (sec.texts || []).forEach(([label, text]) => {
        push([`【${label}】`], 3, 22, true);
        push([text], 2, Math.min(120, 20 + 14 * (String(text).split("\n").length - 1)), true);
        push([], 0, 8);
      });
      (sec.tables || []).forEach(t => {
        push([`【${t.title}】`], 3, 22, true);
        push(t.headers, 1, 22);
        if (!t.rows.length) push([t.empty], 2, 20, true);
        t.rows.forEach(r => push(r, t.mute && t.mute(r) ? 10 : 2, 20));
        push([], 0, 8);
      });
      if (sec.note) push([sec.note], 10, 20, true);
      const widths = (sec.tables && sec.tables[0] && sec.tables[0].widths) || [18, 30, 18, 30];
      const infoW = sec.info ? [16, 40, 16, 40] : [];
      const colWidths = Array.from({ length: width }, (_, i) => Math.max(widths[i] || 12, infoW[i] || 0));
      return { name: sheetNames[si], colWidths, rows, merges };
    });
    return ExcelSync._buildXlsxBlob(sheets);
  },

  // ---------------------------------------------------------------------------
  // 워드 (표 포함 / 서술형)
  // ---------------------------------------------------------------------------
  // model = { projName, weekLabel, scopeLabel, docNo, author, basis, sections: [{ title, info: [[이름, 값]], image: { data, w, h }, texts: [[제목, 글]], tables: [{ title, headers, widths, rows, empty }] }] }
  toDocxBlob(model) {
    const esc = s => ExcelSync.escapeXml(String(s === undefined || s === null ? "" : s));
    const pal = ExcelSync.getExportThemePalette();
    const font = pal.fontName, sz = pal.fontSize * 2;
    const C = pal.primary, H = pal.headerBg, HT = pal.headerTextColor, SUB = pal.subHeaderBg, B = pal.border;
    const run = (text, o = {}) => `<w:r><w:rPr>${o.b ? "<w:b/>" : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}${o.sz ? `<w:sz w:val="${o.sz}"/>` : ""}</w:rPr>${String(text).split(/\r?\n/).map((l, i) => `${i ? "<w:br/>" : ""}<w:t xml:space="preserve">${esc(l)}</w:t>`).join("")}</w:r>`;
    // 단락 속성은 OOXML 순서(pStyle → keepNext → spacing → jc)를 지켜야 Word 가 내용을 버리지 않음
    const para = (inner, o = {}) => `<w:p><w:pPr>${o.style ? `<w:pStyle w:val="${o.style}"/>` : ""}${o.keep ? "<w:keepNext/>" : ""}<w:spacing w:before="${o.before === undefined ? 40 : o.before}" w:after="${o.after === undefined ? 60 : o.after}"/>${o.jc ? `<w:jc w:val="${o.jc}"/>` : ""}</w:pPr>${inner}</w:p>`;
    // A4 세로 + Word 여백 「좁게」(사방 1.27cm = 720 twip) — 본문 폭 TW = 11906 - 720 × 2
    const PAGE_W = 11906, PAGE_H = 16838, MARGIN = 720, TW = PAGE_W - MARGIN * 2;
    const MUTE = "6B7280";   // 실적을 확정하지 않은 서브시스템의 글자
    const table = t => {
      // 칸 폭: 짧은 칸(숫자·상태·ID)은 글자가 세로로 쪼개지지 않을 만큼 최소 폭을 주고, 나머지는 긴 글 칸이 나눠 가짐
      const MIN = { "계획": 760, "실적": 760, "달성률": 860, "지연": 760, "Task 수": 820, "전체": 760, "진행": 760, "완료": 760, "보류": 760, "완료율": 860,
        "상태": 900, "목표 계획": 900, "담당": 1000, "주관": 1000, "판정": 1000, "유형": 900, "계획 기간": 1450, "일시": 1300, "패치대상": 1200, "계획 / 실적": 1100, "목표일": 1300, "일자": 1300, "패치일자": 1300, "계획 종료": 1300, "시간": 1150, "WBS ID": 1000, "ID": 1400, "VOC ID": 1400, "서브시스템": 1050, "도메인": 1000, "우선순위": 900, "담당자": 1000, "요청자": 1000, "담당 PM": 1150 };
      const mins = t.headers.map(h => MIN[h] || 0);
      const fixedSum = mins.reduce((a, b) => a + b, 0);
      const flexIdx = t.headers.map((h, i) => (mins[i] ? -1 : i)).filter(i => i >= 0);
      const flexTotal = flexIdx.reduce((a, i) => a + (t.widths[i] || 10), 0) || 1;
      // 긴 글 칸은 남은 폭을 나눠 갖되 칸마다 900 이상, 합이 본문 폭을 넘으면 긴 글 칸만 줄여 맞춤
      const rest = Math.max(900 * flexIdx.length, TW - fixedSum);
      const ws = t.headers.map((_, i) => mins[i] || Math.max(900, Math.round((t.widths[i] || 10) / flexTotal * rest)));
      const over = ws.reduce((a, b) => a + b, 0) - TW;
      if (over > 0) {
        const flexSum = flexIdx.reduce((a, i) => a + ws[i], 0) || 1;
        flexIdx.forEach(i => { ws[i] = Math.max(700, Math.round(ws[i] - over * ws[i] / flexSum)); });
      }
      const tsz = (pal.fontSize - 1) * 2;
      const cell = (text, w, head, mute) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${head ? `<w:shd w:val="clear" w:color="auto" w:fill="${H}"/>` : ""}<w:tcMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tcMar></w:tcPr>${para(run(text, head ? { b: true, color: HT, sz: tsz } : { sz: tsz, color: mute ? MUTE : "" }), { jc: head ? "center" : "", before: 20, after: 20 })}</w:tc>`;
      const rows = t.rows.length ? t.rows : [[t.empty].concat(t.headers.slice(1).map(() => ""))];
      const border = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(k => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="${B}"/>`).join("")}</w:tblBorders>`;
      return `<w:tbl><w:tblPr><w:tblW w:w="${ws.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${border}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${ws.map(w => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>` +
        `<w:tr><w:trPr><w:tblHeader/></w:trPr>${t.headers.map((h, i) => cell(h, ws[i], true)).join("")}</w:tr>` +
        rows.map(r => `<w:tr>${t.headers.map((_, i) => cell(r[i] === undefined ? "" : r[i], ws[i], false, !!t.mute && t.rows.length > 0 && t.mute(r))).join("")}</w:tr>`).join("") + `</w:tbl>`;
    };
    const body = [], images = [];
    // 그림(PNG data URL) — 본문 폭에 맞춰 줄임. 1px = 9525 EMU, 본문 폭 TW(twip) = TW * 635 EMU
    const picture = img => {
      const n = images.length + 1, id = `rIdImg${n}`;
      images.push({ id, name: `media/image${n}.png`, bytes: Uint8Array.from(atob(String(img.data).split(",")[1] || ""), c => c.charCodeAt(0)) });
      const maxW = TW * 635, cx = Math.min(maxW, img.w * 9525), cy = Math.round(cx * img.h / Math.max(1, img.w));
      return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="image${n}"/>` +
        `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
        `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    };
    body.push(para(run(`[주간보고] ${model.projName}`, { b: true, sz: (pal.fontSize + 10) * 2, color: "0F172A" }), { jc: "center", before: 120, after: 40 }));
    body.push(para(run(`${model.weekLabel} · ${model.scopeLabel}`, { b: true, sz: (pal.fontSize + 3) * 2, color: C }), { jc: "center", before: 0, after: 40 }));
    body.push(para(run(`문서 번호 ${model.docNo}  |  작성자 ${model.author || "-"}  |  ${model.basis}`, { color: "475569" }), { jc: "center", before: 0, after: 200 }));
    model.sections.forEach(sec => {
      body.push(para(run(sec.title, { b: true, sz: (pal.fontSize + 4) * 2, color: sec.mute ? MUTE : C }), { style: "Heading1", before: 240, after: 100 }));
      if (sec.info) {
        {
          const rows = [];
          for (let i = 0; i < sec.info.length; i += 2) {
            const a = sec.info[i], b = sec.info[i + 1] || ["", ""];
            rows.push([a[0], a[1], b[0], b[1]]);
          }
          const lab = Math.round(TW * 0.16), ws = [lab, Math.round(TW / 2) - lab, lab, TW - Math.round(TW / 2) - lab];
          const cell = (text, w, label) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${label ? `<w:shd w:val="clear" w:color="auto" w:fill="${SUB}"/>` : ""}</w:tcPr>${para(run(text, label ? { b: true, color: C } : { color: sec.mute ? MUTE : "" }), { before: 30, after: 30 })}</w:tc>`;
          const border = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(k => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="${B}"/>`).join("")}</w:tblBorders>`;
          body.push(`<w:tbl><w:tblPr><w:tblW w:w="${TW}" w:type="dxa"/>${border}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${ws.map(w => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>` +
            rows.map(r => `<w:tr>${r.map((v, i) => cell(v, ws[i], i % 2 === 0)).join("")}</w:tr>`).join("") + `</w:tbl>`);
        }
      }
      if (sec.image && sec.image.data) body.push(picture(sec.image));
      // 요약 · 현안: [제목 | 내용] 상자
      (sec.texts || []).forEach(([label, text]) => {
        const lines = String(text || "-").split(/\r?\n/).filter(l => l.trim() !== "");
        {
          const ws = [2000, TW - 2000];
          const border = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(k => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="${B}"/>`).join("")}</w:tblBorders>`;
          body.push(`<w:tbl><w:tblPr><w:tblW w:w="${TW}" w:type="dxa"/>${border}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="${ws[0]}"/><w:gridCol w:w="${ws[1]}"/></w:tblGrid><w:tr>` +
            `<w:tc><w:tcPr><w:tcW w:w="${ws[0]}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${SUB}"/></w:tcPr>${para(run(label, { b: true, color: C }), { before: 40, after: 40 })}</w:tc>` +
            `<w:tc><w:tcPr><w:tcW w:w="${ws[1]}" w:type="dxa"/></w:tcPr>${(lines.length ? lines : ["-"]).map(l => para(run(l), { before: 20, after: 20 })).join("")}</w:tc></w:tr></w:tbl>`);
          body.push(para("", { before: 0, after: 60 }));
        }
      });
      (sec.tables || []).forEach(t => {
        body.push(para(run(`□ ${t.title}`, { b: true, sz: (pal.fontSize + 1) * 2, color: C }), { keep: true, before: 140, after: 60 }));
        body.push(table(t));
      });
      if (sec.note) body.push(para(run(sec.note, { color: MUTE }), { before: 60, after: 60 }));
    });
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body.join("")}
<w:sectPr><w:pgSz w:w="${PAGE_W}" w:h="${PAGE_H}"/><w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="${MARGIN}" w:footer="${MARGIN}" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:eastAsia="${font}" w:hAnsi="${font}" w:cs="${font}"/><w:sz w:val="${sz}"/><w:color w:val="1F2937"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="60" w:line="264" w:lineRule="auto"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="${C}"/></w:rPr></w:style>
</w:styles>`;
    const files = [
      { name: "[Content_Types].xml", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>` },
      { name: "_rels/.rels", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
      { name: "word/_rels/document.xml.rels", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${images.map(im => `<Relationship Id="${im.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${im.name}"/>`).join("")}</Relationships>` },
      { name: "word/styles.xml", content: styles },
      { name: "word/document.xml", content: docXml }
    ].concat(images.map(im => ({ name: "word/" + im.name, content: im.bytes })));
    return ExcelSync._createZipBlob(files, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  },

  // ---------------------------------------------------------------------------
  // 내려받기
  // ---------------------------------------------------------------------------
  download(rep) {
    const model = this.model(rep);
    const blob = this.toXlsxBlob(model);
    const name = this.fileName(rep, "XLSX");
    ExcelSync._triggerDownload(blob, name);
    showToast(`📥 [주간보고] ${name} 다운로드 완료${model.live ? " (현재 자료 기준)" : " (작성 완료 시점 자료)"}`);
    return name;
  }
};
window.WeeklyExport = WeeklyExport;

// =============================================================================
// 보고 기준 주차
// =============================================================================
var ExecReport = {
  // 보고 기준일이 들어 있는 주차 (보고 화면들의 처음 주차)
  week() {
    const w = WeeklyReportManager.findWeekForDate(projectConfig.reportDate);
    return w ? w.weekNum : null;
  }
};
window.ExecReport = ExecReport;

// =============================================================================
// [보고] 메뉴의 서브탭: 주간보고 작성 · 출력 / 종합보고서 출력 / 보고서 설정(PM 이상)
// =============================================================================
var ReportTabs = {
  cur: "weekly",
  _populateOutputWeeks(selectId, targetWeek) {
    const sel = document.getElementById(selectId);
    if (!sel) return targetWeek;
    sel.innerHTML = WeeklyReportManager.weekOptionsHtml();
    const wn = parseInt(targetWeek || WeeklyReportManager.listWeek || WeeklyReportManager.selectedWeek || (ExecReport.week()), 10);
    if (wn && sel.querySelector(`option[value="${wn}"]`)) sel.value = String(wn);
    return parseInt(sel.value, 10) || wn;
  },
  syncWeek(weekNum, opts = {}) {
    const wn = parseInt(weekNum, 10);
    if (!wn) return;
    {
      WeeklyReportManager.listWeek = wn;
      WeeklyReportManager.selectedWeek = wn;
      if (!opts.fromWeekly) {
        const wSel = document.getElementById("wrWeekSelect");
        if (wSel && wSel.querySelector(`option[value="${wn}"]`)) wSel.value = String(wn);
        WeeklyReportManager.renderSavedList();
      }
    }
    ["rpDeckWeek", "rpViewWeek", "rpMailWeek"].forEach(id => {
      const el = document.getElementById(id);
      if (el && el.querySelector(`option[value="${wn}"]`)) el.value = String(wn);
    });
    if (this.cur === "deck") this.renderDeck(wn);
    else if (this.cur === "view") this.renderView(wn);
    else if (this.cur === "mail") this.renderMail(wn);
  },
  onOutputWeekChanged(selectId) {
    const sel = document.getElementById(selectId);
    if (!sel || !sel.value) return;
    this.syncWeek(parseInt(sel.value, 10));
  },
  show(name) {
    if (["weekly", "view", "deck", "mail", "milestone"].indexOf(name) === -1) name = "weekly";
    if (this.cur === "weekly" && name !== "weekly" && !WeeklyReportManager.confirmLeave(() => this.show(name))) return;
    this.cur = name;
    document.querySelectorAll("#rpTabs [data-rp-tab]").forEach(b => b.classList.toggle("active", b.getAttribute("data-rp-tab") === name));
    document.querySelectorAll("#tab-weekly-report [data-rp-pane]").forEach(p => p.classList.toggle("active", p.getAttribute("data-rp-pane") === name));
    AppShell.toTop();
    if (StickyTop.apply) setTimeout(() => StickyTop.apply(), 0);
    const wn = ((WeeklyReportManager.listWeek || WeeklyReportManager.selectedWeek)) || ExecReport.week();
    if (name === "deck") this.renderDeck(wn);
    else if (name === "view") this.renderView(wn);
    else if (name === "mail") this.renderMail(wn);
    else if (name === "milestone") { MilestoneDeck.renderInfo(); }
  },
  open(name) {
    GShell.go("tab-weekly-report");
    setTimeout(() => this.show(name), 0);
  },
  deckWeek() {
    const sel = document.getElementById("rpDeckWeek");
    return (sel && sel.value ? parseInt(sel.value, 10) : 0) || WeeklyReportManager.listWeek || ExecReport.week();
  },
  viewWeek() {
    const sel = document.getElementById("rpViewWeek");
    return (sel && sel.value ? parseInt(sel.value, 10) : 0) || WeeklyReportManager.listWeek || ExecReport.week();
  },
  renderDeck(forceWeek) {
    if (DeckSettings.render) DeckSettings.render();
    const wn = this._populateOutputWeeks("rpDeckWeek", forceWeek || WeeklyReportManager.listWeek || ExecReport.week());
    MilestoneDeck.renderInfo();
    // [Workgroup] 그 주의 본문(주간보고 · 회의)을 먼저 받음 — 받은 뒤 다시 그림 (BodyLoad)
    if (!BodyLoad.weekReady(wn)) { BodyLoad.week(wn).then(ok => { if (ok && this.cur === "deck") this.renderDeck(wn); }); return; }
    const info = document.getElementById("rpDeckInfo"), list = document.getElementById("rpDeckSlides");
    let deck = null, fail = "";
    try { deck = wn ? ExecDeck.build(wn) : null; } catch (e) { console.error("[ReportTabs] deck", e); fail = e.message; }
    if (!deck) {
      if (info) info.innerHTML = `<div class="exec-report-line">${escapeHtml(fail ? I18N.tf("⚠️ 보고서를 만드는 중 오류가 났습니다: {m}", { m: fail }) : I18N.t("⚠️ 보고 주차를 찾을 수 없습니다. 프로젝트 기간과 기준일을 확인하세요."))}</div>`;
      if (list) list.innerHTML = "";
      return;
    }
    const rep = deck.c.integ || {}, f = { done: deck.c.done, missing: deck.c.missing };   // 같은 주차 자료 (ReportData)
    const total = f.done.length + f.missing.length;
    if (info) info.innerHTML = `
      <div class="exec-report-line"><b>${escapeHtml(rep.weekLabel || "")}</b> · 장표 ${deck.slides.length}장</div>
      <div class="exec-report-line">테마: <b>${(DeckTemplate.hasCustom()) ? `커스텀 PPTX 양식 (${escapeHtml(DeckTemplate.custom().name)})` : escapeHtml(ExecDeck.design(deck.opt.design).name)}</b> · 로드맵: <b>${escapeHtml(ExecDeck.roadmapStyle(deck.opt.roadmapStyle).name)}</b>${deck.opt.roadmapStyle === "gantt" ? "" : ` (<span>${escapeHtml(ExecDeck.roadmapLevel(deck.opt.roadmapLevel).name)}</span>)`} · 선택 항목: <b>${deck.opt.sections.length + 1}개</b> (표지 포함)</div>
      <div class="exec-report-line">주간보고: 서브시스템 ${(f.done || []).length} / ${total} 작성 완료</div>
      <div class="exec-report-line exec-report-file">파일: <code>${escapeHtml(deck.c.fileName)}</code></div>`;
    if (list) list.innerHTML = deck.slides.map(s => `<li>${escapeHtml(s.title || s.name || "장표")}</li>`).join("");
    if (info) I18N.translateTree(info);
  },
  // 주간보고 보기: 작성한 주간보고를 앱 화면으로 (WeeklyView), [HTML 다운로드] 는 그 화면을 파일 하나로
  renderView(forceWeek) {
    const wn = this._populateOutputWeeks("rpViewWeek", forceWeek || WeeklyReportManager.listWeek || ExecReport.week());
    WeeklyView.render(wn);
  },
  renderMail(forceWeek) {
    const wn = this._populateOutputWeeks("rpMailWeek", forceWeek || WeeklyReportManager.listWeek || ExecReport.week());
    // [Workgroup] 그 주의 본문(주간보고 · 회의)을 먼저 받음 — 받은 뒤 다시 그림 (BodyLoad)
    if (!BodyLoad.weekReady(wn)) { BodyLoad.week(wn).then(ok => { if (ok && this.cur === "mail") this.renderMail(wn); }); return; }
    MailReport.refresh(wn);
  },
  downloadDeck() { if (DeckTemplate.hasCustom()) return DeckTemplate.fillAndDownload(this.deckWeek()); return ExecDeck.downloadPptx(this.deckWeek()); }
};
window.ReportTabs = ReportTabs;

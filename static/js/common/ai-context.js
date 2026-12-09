// =============================================================================
// AI 로 보낼 프로젝트 요약 (쓰임새별) — 두 판 공통
//  - Workgroup: AI 도우미 창이 이 요약을 서버(/api/ai/ask)로 보냄. 서버가 허용 필드만 남기고 이름 · 연락처를 가림
//    (필드 정의는 workgroup/conf/ai_schemas.json — 여기서 필드를 더하면 그 파일에도)
//  - SimpleL: 같은 요약으로 「AI 프롬프트 복사」 (MailReport.buildAiPrompt)
//  - 계산은 화면 엔진(WBSEngine · Metrics) 그대로 — 여기서 비율 · 지연 기준을 새로 만들지 않음
// =============================================================================
var AiContext = {
  TASK_MAX: 100,
  KINDS: {
    weekly_polish: { label: "주간보고 문장 다듬기", question: "주간보고 메일 초안을 규칙대로 다듬어 주세요." },
    delay_summary: { label: "지연 · 이슈 요약", question: "지연 · 선행 경고 Task 를 원인이 비슷한 것끼리 묶어 요약하고, 묶음마다 확인할 점과 조치를 제안해 주세요." },
    project_qa: { label: "프로젝트 질문", question: "" }
  },
  // 주간보고 메일 다듬기 규칙 (「AI 프롬프트 복사」와 AI 도우미가 같은 규칙)
  WEEKLY_RULES: [
    "1. 상단 정형 영역(프로젝트 정보, PM 총괄 요약, 1. 공정 진척 현황, 2. 요구사항·VOC·테스트 결함 현황, 3. 패치 진행 현황 및 향후 계획)의 수치·날짜·ID·형식은 절대 변경하지 말고 그대로 유지해 주세요.",
    "2. '4. 서브시스템별 주요 추진 내용' 문단만 {tone}로 자연스럽고 매끄럽게 다듬어 주세요.",
    "3. 각 서브시스템은 반드시 `- 금주 실적 :` 줄과 다음 줄의 `- 차주 계획 :` 줄로 분리된 형식을 유지해 주세요.",
    "4. 문단에 포함된 5가지 항목 — ① WBS Task(금주·차주) ② VOC 현황 ③ 테스트 결함 ④ 회의(실적·계획) ⑤ 패치(실적·계획) — 중 어떤 내용이나 수치도 누락하거나 임의로 바꾸지 마세요."
  ],
  TONES: { formal: "간결한 개조식 보고체(~함, ~추진 예정임)", casual: "정중하고 자연스러운 비즈니스 메일체(~했습니다, ~예정입니다)" },

  label(kind) { return (this.KINDS[kind] || {}).label || kind; },
  build(kind) { return typeof this[kind] === "function" ? this[kind]() : {}; },

  _base() { return DayUtil.rep(); },
  _wbs() { return (typeof wbsData !== "undefined" && Array.isArray(wbsData)) ? wbsData.filter(Boolean) : []; },
  _leaves() { return this._wbs().filter(t => t.isLeaf !== false); },
  _days(from, to) { return Math.round((new Date(to + "T00:00:00") - new Date(from + "T00:00:00")) / 86400000); },
  _num(v) { const n = parseFloat(v); return isNaN(n) ? 0 : n; },
  _taskRow(t, base) {
    const p = this._num(t.pProg), a = this._num(t.aProg);
    const late = t.pEnd && t.pEnd < base && a < 100 ? this._days(t.pEnd, base) : 0;
    return { id: String(t.id), system: t.system || "", name: t.name || "", owner: t.owner || "", pStart: t.pStart || "", pEnd: t.pEnd || "",
      aStart: t.aStart || "", pProg: p, aProg: a, gap: Math.round((p - a) * 10) / 10, overdueDays: late,
      status: WBSEngine.getTaskStatus(t, base).label };
  },
  _roots() { return this._wbs().filter(t => String(t.id).indexOf(".") === -1); },

  weekly_polish() {
    const val = id => (document.getElementById(id) || {}).value || "";
    const tone = this.TONES[(typeof MailReport !== "undefined" && MailReport._tone) === "formal" ? "formal" : "casual"];
    return { tone, rules: this.WEEKLY_RULES.map(r => r.replace("{tone}", tone)), subject: val("mrSubject"), body: val("mrBody") };
  },

  delay_summary() {
    const base = this._base(), leaves = this._leaves();
    const warn = WBSEngine.predWarnings(leaves, base);
    const delayed = leaves.filter(t => WBSEngine.getTaskStatus(t, base).code === "delayed");
    const picked = new Set(delayed);
    warn.forEach((_, t) => picked.add(t));
    const rows = [...picked].map(t => {
      const r = this._taskRow(t, base);
      const w = warn.get(t);
      if (w) r.pred = w.list.filter(x => x.reasons.length).map(x => ({ id: x.id, reasons: x.reasons.map(k => WBSEngine.PRED_REASON[k] || k) }));
      return r;
    }).sort((a, b) => (b.overdueDays - a.overdueDays) || (b.gap - a.gap)).slice(0, this.TASK_MAX);
    return { baseDate: base, progress: WBSEngine.weightedProgress(this._roots()),
      counts: { leaves: leaves.length, delayed: delayed.length, predWarn: warn.size }, tasks: rows };
  },

  project_qa() {
    const base = this._base(), leaves = this._leaves(), cfg = typeof projectConfig !== "undefined" ? projectConfig : {};
    const bySys = new Map();
    leaves.forEach(t => {
      const k = t.system || "";
      const s = bySys.get(k) || { name: k, leaves: 0, done: 0, delayed: 0 };
      const code = WBSEngine.getTaskStatus(t, base).code;
      s.leaves++;
      if (code === "completed") s.done++;
      if (code === "delayed") s.delayed++;
      bySys.set(k, s);
    });
    const roots = this._roots();
    const systems = [...bySys.values()].map(s => Object.assign(s, WBSEngine.weightedProgress(roots.filter(r => (r.system || "") === s.name))));
    const req = Metrics.reqStats(typeof reqMasterData !== "undefined" ? reqMasterData : []);
    const vocList = typeof vocData !== "undefined" ? vocData : [];
    const voc = Metrics.vocStats(vocList);
    const def = Metrics.defectStats(vocList, base);
    const top = leaves.filter(t => WBSEngine.getTaskStatus(t, base).code === "delayed").map(t => this._taskRow(t, base))
      .sort((a, b) => (b.overdueDays - a.overdueDays) || (b.gap - a.gap)).slice(0, 20)
      .map(r => ({ id: r.id, system: r.system, name: r.name, owner: r.owner, gap: r.gap, overdueDays: r.overdueDays }));
    return {
      baseDate: base,
      project: { name: cfg.projectName || "", start: cfg.projectStartDate || "", end: cfg.projectEndDate || "" },
      progress: WBSEngine.weightedProgress(roots),
      systems,
      req: { total: req.total, done: req.done, rate: req.rate },
      voc: { total: voc.total, open: Metrics.vocOpen(vocList).length, late: vocList.filter(v => Metrics.vocLate(v, base)).length },
      defects: { total: def.total, open: def.open },
      milestones: (cfg.milestones || []).map(m => ({ name: m.name || "", date: m.date || "" })),
      topDelayed: top
    };
  },

  // SimpleL 「AI 프롬프트 복사」 · 미리보기용 글 (서버로 보내는 모양과 같은 순서)
  promptText(kind, question) {
    const ctx = this.build(kind);
    if (kind === "weekly_polish") {
      return ["아래 프로젝트 주간보고 메일 초안을 다듬어 주세요."].concat(ctx.rules, ["", `[제목] ${ctx.subject}`, "[본문 초안]", ctx.body]).join("\n");
    }
    return [`<project_data kind="${kind}">`, JSON.stringify(ctx, null, 1), "</project_data>", "", "[질문]", question || (this.KINDS[kind] || {}).question || ""].join("\n");
  }
};
window.AiContext = AiContext;
if (typeof module !== "undefined" && module.exports) module.exports = AiContext;

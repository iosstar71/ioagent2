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
    project_qa: { label: "프로젝트 질문", question: "" },
    meeting_actions: { label: "회의록 → Action Item 초안", question: "이 회의록에서 회의 뒤에 해야 할 일을 Action Item 초안으로 뽑아 주세요." },
    voc_triage: { label: "VOC 분류 제안", question: "VOC 의 판정 · 심각도 · 우선순위가 맞지 않아 보이는 것과 중복으로 보이는 것을 알려 주세요." }
  },
  VOC_MAX: 200,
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

  // 지금 열린 회의 (작성 중인 편집본이 있으면 그것 — 화면에 보이는 글)
  _meeting() {
    if (typeof MeetingManager === "undefined") return null;
    const mm = MeetingManager, id = mm.currentMeetingId;
    if (!id) return null;
    return (mm._draft && mm._draft.id === id) ? mm._draft : mm._findMeeting(id);
  },
  meeting_actions() {
    const m = this._meeting();
    if (!m) return {};
    return { meeting: {
      title: m.title || "", date: m.date || "", system: m.system || "", host: m.host || "", summary: m.summary || "", notes: m.notes || "",
      attendees: (m.attendees || []).filter(a => a && a.attendance !== "불참").map(a => a.name || "").filter(Boolean),
      agendas: (m.agendas || []).map(a => ({ title: a.title || "", discussion: a.discussion || "", decision: a.decision || "" })),
      existing: (m.actionItems || []).filter(a => a.status !== "삭제").map(a => ({ title: a.title || "", assignee: a.assignee || "", targetDate: a.targetDate || "", status: a.status || "" }))
    } };
  },

  // VOC 목록 화면에 보이는 행 (서브시스템 · 단계 · 판정 · 상태 버튼 조회 범위), 화면을 안 열었으면 삭제 아닌 전체
  _vocRows() {
    const shown = typeof VocList !== "undefined" && Array.isArray(VocList._shown) ? VocList._shown : null;
    return (shown || (typeof vocData !== "undefined" ? vocData : [])).filter(v => v && v.status !== "삭제");
  },
  voc_triage() {
    return {
      baseDate: this._base(),
      allowed: { vocType: Metrics.VOC_JUDGE.slice(), severity: Metrics.VOC_SEVERITY.slice(), priority: this.PRIORITY.slice() },
      vocs: this._vocRows().slice(0, this.VOC_MAX).map(v => ({ id: String(v.id || ""), system: v.system || "", title: v.title || "", action: v.action || "",
        status: v.status || "", vocType: Metrics.judgeOf(v), severity: v.severity || "", priority: v.priority || "", reqDate: v.reqDate || "", targetDate: v.targetDate || "" }))
    };
  },
  PRIORITY: ["긴급", "상", "중", "하"],

  // ---- AI 제안 → 반영할 항목 (자료는 바꾸지 않음 — 사용자가 고른 것만 AiAssist 가 기존 저장 경로로) ----
  _date(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) ? String(s) : ""; },
  _key(s) { return String(s || "").replace(/\s+/g, "").toLowerCase(); },
  // 회의 Action Item 초안: 제목 없는 것 · 이미 있는(또는 같은 제안 안에서 겹치는) 제목은 뺌
  planActions(meeting, proposal) {
    const seen = new Set(((meeting && meeting.actionItems) || []).filter(a => a.status !== "삭제").map(a => this._key(a.title)));
    const out = [];
    ((proposal && proposal.actions) || []).forEach(a => {
      const title = String(a.title || "").trim(), k = this._key(title);
      if (!title || seen.has(k)) return;
      seen.add(k);
      out.push({ title, content: String(a.content || "").trim(), assignee: String(a.assignee || "").trim(), targetDate: this._date(a.targetDate) });
    });
    return out;
  },
  // VOC 분류: 있는 VOC · 허용 값 · 바뀌는 필드만 (심각도는 결과 판정이 결함일 때만), canWrite(row) 가 false 면 뺌
  planVoc(list, proposal, canWrite) {
    const byId = new Map((list || []).filter(v => v && v.status !== "삭제").map(v => [String(v.id), v]));
    const ok = { vocType: Metrics.VOC_JUDGE, severity: Metrics.VOC_SEVERITY, priority: this.PRIORITY };
    const out = [], done = new Set();
    ((proposal && proposal.changes) || []).forEach(c => {
      const row = byId.get(String(c.id || ""));
      if (!row || done.has(row) || (canWrite && !canWrite(row))) return;
      const patch = {};
      ["vocType", "priority"].forEach(f => { if (ok[f].indexOf(c[f]) !== -1 && c[f] !== (f === "vocType" ? Metrics.judgeOf(row) : row[f])) patch[f] = c[f]; });
      const judge = patch.vocType || Metrics.judgeOf(row);
      if (judge === "결함" && ok.severity.indexOf(c.severity) !== -1 && c.severity !== row.severity) patch.severity = c.severity;
      if (!Object.keys(patch).length) return;
      done.add(row);
      out.push({ id: String(row.id), row, patch, reason: String(c.reason || "").trim() });
    });
    return out;
  },
  // 고른 항목을 넣은 뒤의 행 묶음 (DataCheck.diff 로 추가 · 수정 건수를 보여 줄 때)
  afterRows(kind, oldRows, items) {
    if (kind === "voc_triage") {
      const by = new Map(items.map(i => [i.row, i.patch]));
      return (oldRows || []).map(r => (by.has(r) ? Object.assign({}, r, by.get(r)) : r));
    }
    return (oldRows || []).concat(items.map(i => Object.assign({ status: "진행중" }, i)));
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

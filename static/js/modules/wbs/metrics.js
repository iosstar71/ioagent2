// =============================================================================
// 지표 계산 (화면 · 보고서가 같은 기준으로 세도록 한 곳에) — 화면 코드에서 비율 · 건수 기준을 새로 만들지 않는다
//  - 달성률 = 실적 / 계획 (계획 0 이면 견줄 것이 없어 null — 글자로는 「-」)
//  - 요구사항: 삭제 제외, 완료 = "완료"
//  - VOC: 삭제 제외, 끝남 = "완료", 대기 = "대기" · "보류" · 빈 값
//    판정(judge) · 단계(stage) · 심각도(severity) 목록과 단계 자동 지정 · 결함 집계도 여기
//  - 요구사항: origin "추가" = VOC 에서 등록한 추가 요구사항, 그 밖은 초기
//  - 산출물: 운영 차수만, 완료 = "보완완료", 진행 = "작성중" · "검토요청"
//  DOM · 전역 화면 상태를 쓰지 않는다 (tools/tests/unit 에서 그대로 시험)
// =============================================================================
var Metrics = {
  _round(v, digits) { const f = Math.pow(10, digits || 0); return Math.round(v * f) / f; },

  // 달성률 (%): 계획이 0 이면 null (2026-12-30 사용자 — 100% 가 아니라 「-」, 판정은 정상)
  //  비율은 소수 첫째 자리까지 (화면 · 보고서 공통, 글자로는 rateText)
  RATE_AXIS: 130,   // S-커브의 달성률 축 끝(%) — 넘으면 막대는 여기서 멈추고 숫자만 실제 값 (2026-12-30 사용자)
  achv(plan, actual, digits = 1) {
    const p = parseFloat(plan) || 0, a = parseFloat(actual) || 0;
    return p > 0 ? this._round(a / p * 100, digits) : null;
  },
  // 달성률을 보이는 글자 — 화면 · 보고서가 모두 이것만
  rateText(rate) { return rate === null || rate === undefined ? "-" : `${this.f1(rate)}%`; },
  // 달성률 판정 기준(%) — 정상 ok 이상 · 주의 warn 이상 · 그 아래 지연. 화면 · 주간보고 · PPT · 종합보고서가 모두 이것만 읽음
  //  프로젝트 설정 projectConfig.rateRule, 작성 완료한 보고서는 그때의 기준(스냅샷 rateRule)
  RATE_RULE: { ok: 90, warn: 80 },
  rateRule(cfg) {
    const r = (cfg && cfg.rateRule) || {}, ok = parseFloat(r.ok), warn = parseFloat(r.warn);
    return this.rateRuleOk(ok, warn) ? { ok, warn } : Object.assign({}, this.RATE_RULE);
  },
  rateRuleOk(ok, warn) { return ok <= 100 && warn >= 1 && warn < ok; },
  // → "ok" · "warn" · "bad" (계획 전 = null 은 "ok")
  rateLevel(rate, rule) {
    if (rate === null) return "ok";
    const r = rule || this.rateRule(typeof projectConfig !== "undefined" ? projectConfig : null), v = parseFloat(rate) || 0;
    return v >= r.ok ? "ok" : v >= r.warn ? "warn" : "bad";
  },
  // 서브시스템 상태 (정상 · 주의 · 지연) — 달성률 판정과 지연 Task 건수. 주간보고 PPT · 종합보고서 공통 (2026-12-31 사용자, 결함 건수는 보지 않음)
  SYS_ST: { OK: "정상", WARN: "주의", BAD: "지연" },
  LATE_BAD: 3,   // 지연 Task 가 이만큼이면 「지연」, 한 건이라도 있으면 「주의」
  sysStatus(rate, lateCount, rule) {
    const lv = this.rateLevel(rate, rule);
    return lv === "bad" || lateCount >= this.LATE_BAD ? this.SYS_ST.BAD : lv === "warn" || lateCount >= 1 ? this.SYS_ST.WARN : this.SYS_ST.OK;
  },
  // 비율 (%): 전체가 0 이면 0
  //  화면 · 보고서에 쓸 글자는 pctText — 셀 것이 없으면(전체 0) 0% 가 아니라 「-」 (아무것도 못 한 것처럼 보이지 않게)
  pctText(done, total) { return total > 0 ? `${this.f1(this.pct(done, total))}%` : "-"; },
  // 진척률 · 달성률 · 완료율을 보이는 글자 — 늘 소수 첫째 자리 (45 → "45.0", "45%" 처럼 % 가 붙은 값도 받음)
  f1(v) { return (parseFloat(v) || 0).toFixed(1); },
  pct(done, total, digits = 1) { return total > 0 ? this._round(done / total * 100, digits) : 0; },

  // ---- 상태 판정 (한 곳): 행이나 상태 값을 받음. 화면 · 보고서는 "완료" 같은 글자를 직접 비교하지 않음 (부채 검사 status)
  //  공통 상태 값 진행전 · 진행 · 완료 · 보류 · 삭제 (docs/DATA_MODEL.md 3-0). 「대기」는 진행전의 예전 이름
  ST: { READY: "진행전", PROG: "진행", DONE: "완료", HOLD: "보류", DEL: "삭제" },
  _st(x) { return x && typeof x === "object" ? x.status : x; },
  isDone(x) { return this._st(x) === this.ST.DONE; },
  isDel(x) { return this._st(x) === this.ST.DEL; },
  isProg(x) { return this._st(x) === this.ST.PROG; },
  isHold(x) { return this._st(x) === this.ST.HOLD; },
  isCancel(x) { return this._st(x) === "취소"; },   // 회의 · 외부 의존 · 패치
  isReady(x) { const s = this._st(x); return s === this.ST.READY || s === "대기";   // debt-ok: 예전 이름 「대기」도 진행전으로 읽음
  },

  // ---- 건수 · 기한 (한 곳): 화면 · 보고서는 목록을 넘기고 받은 숫자를 그리기만 함 (구조 검사 calc) ----
  // 상태가 있는 목록의 건수 (삭제 제외) — 요구사항 · VOC · 결함 · Action Item · 패치 · 마일스톤 · 주간보고 Task 공통. wait = 완료 · 진행이 아닌 것(진행전 · 보류)
  countOf(list) {
    const v = (list || []).filter(x => x && !this.isDel(x)), openList = v.filter(x => !this.isDone(x)), n = f => v.filter(f).length;
    const total = v.length, open = openList.length, done = total - open, prog = n(x => this.isProg(x));
    return { list: v, total, done, prog, hold: n(x => this.isHold(x)), ready: n(x => this.isReady(x)), wait: open - prog, open, openList, rate: this.pct(done, total), rateText: this.pctText(done, total) };
  },
  // 기한이 지났나 — 그날까지는 지나지 않은 것. 끝났는지는 부르는 곳의 목록(openList)이나 vocLate · actionLate · delivLate 로
  isPast(due, refDate) { return !!(due && refDate && due < refDate); },
  // 회의 Action Item: 지남 = 남은 것 중 완료 예정일이 기준일보다 앞
  actionLate(a, refDate) { return !!a && !this.isDone(a) && !this.isDel(a) && this.isPast(a.dueDate, refDate); },
  actionStats(list, refDate) { const c = this.countOf(list), lateList = c.openList.filter(a => this.actionLate(a, refDate)); return Object.assign(c, { late: lateList.length, lateList }); },
  // 최하위 Task: 완료(실적 100%) · 지연 · 진행 · 진행전 건수와 임박 목록 (임박 = 완료 전이고 계획 종료가 기준일 ~ days 일 안)
  taskDone(t) { return (parseFloat(t && t.aProg) || 0) >= 100; },
  taskDueSoon(t, refDate, days) { return !!t.pEnd && !this.taskDone(t) && t.pEnd >= refDate && t.pEnd <= DayUtil.addDays(refDate, days); },
  taskStats(leaves, refDate) {
    const by = { completed: 0, delayed: 0, progress: 0, ready: 0 }, lateList = [];
    (leaves || []).forEach(t => { const c = WBSEngine.getTaskStatus(t, refDate).code; by[c]++; if (c === "delayed") lateList.push(t); });
    return { total: (leaves || []).length, done: by.completed, late: by.delayed, prog: by.progress, ready: by.ready, lateList };
  },
  // 가중치 칸의 합 (서브시스템 · 단계 — 100 이어야 함), 소수 첫째 자리
  weightSum(list) { return this._round((list || []).reduce((a, x) => a + (parseFloat(x && x.weight) || 0), 0), 1); },

  VOC_WAIT: ["진행전", "대기", "보류", ""],
  DELIV_DONE: ["보완완료"],
  // 아직 내지 않은 산출물 (지연 · 임박 알림의 대상) — 실제 제출일이 있으면 검토 중이어도 낸 것
  delivWaiting(d) { return this.DELIV_DONE.indexOf(d.status) === -1 && !d.doneDate; },
  delivLate(d, refDate) { return this.delivWaiting(d) && this.isPast(d.dueDate, refDate); },
  // Task 가 끝난 날 — 완료는 실적 100% 하나로 판정 (100% 가 아니면 실제 종료일이 적혀 있어도 "", 100% 인데 종료일이 비면 계획 종료일)
  taskDoneDay(t) { return (parseFloat(t && t.aProg) || 0) >= 100 ? String(t.aEnd || t.pEnd || "").trim() : ""; },
  // 실제로 시작했나 — 실적(%)으로만 판정 (2026-12-30 사용자: 실제 시작일을 적었어도 실적이 0 이면 시작한 것이 아님)
  taskStarted(t) { return (parseFloat(t && t.aProg) || 0) > 0; },
  DELIV_ING: ["작성중", "검토요청"],

  // ---- VOC 판정 · 단계 · 심각도 (화면 · 엑셀 · 상세 패널이 이 목록을 읽어 씀) ----
  VOC_STATUS: ["진행전", "진행", "완료", "보류", "삭제"],
  // VOC 는 판정이 오류여도 VOC 안에서 조치 · 완료 (결함 목록 · 결함 현황에 섞지 않음 — 결함은 테스트에서 찾은 것만)
  VOC_JUDGE: ["미판정", "오류", "개선 요청", "설명 종결"],
  VOC_STAGES: ["요건분석/설계", "구현/단위테스트", "통합테스트", "안정화"],
  VOC_SEVERITY: ["치명", "높음", "보통", "낮음"],
  // 요구사항 유형 (목록 · 상세 패널 · 엑셀 읽기 공통) — 품질: 예전 자료 · 샘플에 있는 값
  REQ_TYPES: ["기능", "비기능", "화면", "인터페이스", "연계", "보안", "품질", "관리"],
  // 예전 구분 · 영어 값 → 판정
  JUDGE_ALIAS: { "VOC": "미판정", "결함": "오류", "버그": "오류", "bug": "오류", "defect": "오류", "error": "오류", "이슈": "미판정", "issue": "미판정",
    "improvement": "개선 요청", "개선": "개선 요청", "개선요청": "개선 요청", "설명종결": "설명 종결" },
  judgeOf(v) {
    const t = String((v && v.judge) || "").trim();
    if (this.VOC_JUDGE.indexOf(t) !== -1) return t;
    return this.JUDGE_ALIAS[t] || this.JUDGE_ALIAS[t.toLowerCase()] || "미판정";
  },
  // Phase 이름 · 키워드로 VOC 단계 추정 ("단위테스트" 가 통합테스트로 잡히지 않게 구현을 먼저 봄) (프로젝트 설정에서 Phase 마다 고칠 수 있음: phase.vocStage)
  STAGE_WORDS: [
    ["안정화", ["안정화", "이행", "오픈", "릴리즈", "배포", "종료", "전환", "컷오버", "인수인계", "운영"]],
    ["구현/단위테스트", ["개발", "구현", "단위", "코딩", "제작", "설정", "파라미터", "이터레이션", "구축"]],
    ["통합테스트", ["통합테스트", "테스트", "검증", "인수", "시험", "리뷰", "qa", "점검"]],
    ["요건분석/설계", ["분석", "설계", "요구", "요건", "착수", "계획", "정의", "fit", "gap", "기획"]],
    ["안정화", ["성능", "정합성", "튜닝", "최적화"]]   // 오픈 뒤의 개선 단계 (「성능 시험」은 위의 통합테스트가 먼저)
  ],
  stageGuess(phase) {
    if (!phase) return "";
    if (this.VOC_STAGES.indexOf(phase.vocStage) !== -1) return phase.vocStage;
    const text = (String(phase.name || "") + " " + (phase.keywords || []).join(" ")).toLowerCase();
    const nameOnly = String(phase.name || "").toLowerCase();
    // 이름에서 먼저 찾고, 없으면 키워드까지
    for (const src of [nameOnly, text]) {
      for (const [stage, words] of this.STAGE_WORDS) if (/** @type {string[]} */ (words).some(w => src.indexOf(w) !== -1)) return /** @type {string} */ (stage);
    }
    return "";
  },
  // 접수일이 들어가는 Phase 계획 기간의 단계. 겹치면 늦게 시작한 Phase, 밖이면 가장 가까운 Phase
  vocStageOf(date, phases) {
    const ps = (phases || []).filter(p => p && p.pStart && p.pEnd);
    if (!date || !ps.length) return "";
    const inside = ps.filter(p => p.pStart <= date && date <= p.pEnd).sort((a, b) => (a.pStart < b.pStart ? 1 : -1));
    if (inside.length) return this.stageGuess(inside[0]);
    const t = d => new Date(d + "T00:00:00").getTime(), x = t(date);
    let best = null, bd = Infinity;
    ps.forEach(p => { const d = Math.min(Math.abs(x - t(p.pStart)), Math.abs(x - t(p.pEnd))); if (d < bd) { bd = d; best = p; } });
    return this.stageGuess(best);
  },

  isAdded(r) { return !!r && r.origin === "추가"; },   // 추가 요구사항(변경) — VOC 에서 등록했거나 구분을 「추가」로 둔 것
  reqStats(list) {
    const c = this.countOf(list), addedList = c.list.filter(r => this.isAdded(r)), added = addedList.length;
    return Object.assign(c, { added, addedList, initial: c.total - added });
  },
  // 요구사항별 진척 (한 서브시스템): 요구사항 하나는 위에서부터 처음 맞는 한 상태에만 — 삭제는 세지 않음
  //  완료(요구사항 상태) → 보류(요구사항 상태) → none 연결 Task 없음 → late 지연 Task 있음 (WBS 와 같은 지연 — reqLateTask) → prog 시작한 Task 있음 → ready
  //  p · a: 연결된 Task 의 가중 평균 (없으면 null), unlinked: (살아 있는) 요구사항에 연결되지 않은 Task 수
  REQ_STATES: ["late", "prog", "ready", "hold", "done", "none"],
  // 요구사항을 지연으로 만드는 Task = WBS 의 지연 (계획보다 기준 이상 뒤처짐 · 종료일 지남) — 지연·이슈 · 단계별 진척 · PPT 가 같은 건수 (2026-12-29 사용자)
  reqLateTask(t, refDate) { return !!t && WBSEngine.getTaskStatus(t, refDate).code === "delayed"; },
  reqProgress(reqs, leaves, refDate) {
    const live = (reqs || []).filter(r => r && !this.isDel(r)), by = new Map(live.map(r => [r.id, []]));
    let unlinked = 0;
    (leaves || []).forEach(t => { const l = by.get(t.reqId); if (l) l.push(t); else unlinked++; });
    const part = ts => { const v = WBSEngine.leafProgress(ts); return ts.length ? { p: v.plan, a: v.actual } : { p: null, a: null }; };
    const rows = live.map(req => {
      const ts = by.get(req.id);
      const state = this.isDone(req) ? "done" : this.isHold(req) ? "hold" : !ts.length ? "none"
        : ts.some(t => this.reqLateTask(t, refDate)) ? "late"
        : ts.some(t => WBSEngine.getTaskStatus(t, refDate).code !== "ready") ? "prog" : "ready";
      return Object.assign({ req, state, n: ts.length }, part(ts));
    });
    rows.sort((x, y) => this.REQ_STATES.indexOf(x.state) - this.REQ_STATES.indexOf(y.state));
    const out = { rows, total: live.length, unlinked };
    this.REQ_STATES.forEach(k => { out[k] = rows.filter(x => x.state === k).length; });
    return Object.assign(out, part([].concat(...by.values())));
  },
  // byJudge: 판정별, byStage: 단계별 × 판정별 (단계 빈 값은 "")
  vocStats(list) {
    const c = this.countOf(list), v = c.list;
    const wait = v.filter(r => this.VOC_WAIT.indexOf(r.status || "") !== -1).length;
    const byJudge = {}, byStage = {};
    this.VOC_JUDGE.forEach(j => { byJudge[j] = 0; });
    v.forEach(r => {
      const j = this.judgeOf(r), st = r.stage || "";
      byJudge[j]++;
      const row = byStage[st] || (byStage[st] = Object.assign({ total: 0 }, ...this.VOC_JUDGE.map(x => ({ [x]: 0 }))));
      row.total++; row[j]++;
    });
    return Object.assign(c, { wait, byJudge, byStage, undecided: byJudge["미판정"], improve: byJudge["개선 요청"] });
  },
  // 아직 조치가 끝나지 않은 VOC (삭제 · 완료가 아닌 것) — My Work · 주간보고 · 종합보고서가 같은 기준으로 셈
  vocOpen(list) { return (list || []).filter(v => v && !this.isDel(v) && !this.isDone(v)); },
  // 심각한 VOC: 결함(심각) 판정 또는 우선순위 긴급 · 상
  vocSevere(v) { return !!v && (this.defectJudgeOf(v) === "결함(심각)" || v.priority === "긴급" || v.priority === "상"); },
  // 심각도 순위 (작을수록 먼저): 결함 심각도 · 우선순위 중 높은 쪽
  vocSevRank(v) {
    const sev = { "치명": 0, "Critical": 0, "높음": 1, "Major": 1, "보통": 2, "Minor": 2, "낮음": 3 }, pri = { "긴급": 0, "상": 1, "중": 2, "하": 3 };
    return Math.min(v && v.severity in sev ? sev[v.severity] : 4, v && v.priority in pri ? pri[v.priority] : 4);
  },
  // 주간보고에 넣을 VOC
  //  신규(그 주 접수 · 진행 상태가 아닌 것)는 모두, 진행(상태 진행 — 그 주 접수여도)은 심각도 → 지연 순으로 max 건, 미결(차주 조치)도 같은 순서로 max 건
  //  건수: 신규 · 진행 · 잔여(미결 중 진행이 아닌 것 — 진행전 · 보류) · 완료(그 주 종료), total 0 이면 VOC 줄을 적지 않음
  vocWeekly(list, start, end, refDate, max = 3) {
    const live = (list || []).filter(v => v && !this.isDel(v));
    const inWeek = d => !!(d && d >= start && d <= end), isNew = v => inWeek(v.regDate) && !this.isProg(v);
    const order = (a, b) => this.vocSevRank(a) - this.vocSevRank(b) || (Number(this.vocLate(b, refDate)) - Number(this.vocLate(a, refDate))) || String(a.regDate || "").localeCompare(String(b.regDate || ""));
    const open = this.vocOpen(live).sort(order), fresh = live.filter(isNew).sort(order);
    const progAll = open.filter(v => this.isProg(v));
    return { fresh, prog: progAll.slice(0, max), progMore: Math.max(0, progAll.length - max), next: open.slice(0, max), nextMore: Math.max(0, open.length - max),
      newN: fresh.length, progN: progAll.length, restN: open.length - progAll.length, doneN: live.filter(v => this.isDone(v) && inWeek(v.doneDate)).length,
      openN: open.length, total: fresh.length + open.length };
  },
  // 지연: 목표일이 기준일보다 앞 + 끝나지 않음 (보류 제외)
  vocLate(v, refDate) { return !!v && this.isPast(v.dueDate, refDate) && !this.isDone(v) && !this.isDel(v) && !this.isHold(v); },
  // 테스트 결함 = 결함 목록(defectData)의 행만 — 테스트에서 찾은 것. VOC 는 판정이 오류여도 넣지 않음
  //  refDate(기준일)를 주면 그날까지 접수된 것만 — 다른 지표처럼 "기준일 시점" (지난 주를 다시 볼 때 뒤에 들어온 결함이 섞이지 않게)
  _byRef(v, refDate) { const d = v && v.regDate; return !refDate || !d || d <= refDate; },   // 접수일을 적지 않은 결함은 셈 (빼면 어디에도 안 나옴)
  // 결함 목록(defectData) 의 행 = 시험 구분(testStage)을 가짐 (VOC 는 단계 stage) — 삭제만 빼고 모두 결함 집계 대상
  isDefectRow(v) { return !!v && "testStage" in v; },
  isTestDefect(v, refDate) { return !!v && !this.isDel(v) && this.isDefectRow(v) && this._byRef(v, refDate); },
  defectDone(v) { return this.isDone(v); },
  // 결함 현황을 보여 줄지: 기준일까지 접수된 테스트 결함이 있을 때만
  hasTestStage(list, refDate) { return (list || []).some(v => this.isTestDefect(v, refDate)); },
  // 결함 현황 + 소진 추이 — 준 목록만 셈 (서브시스템을 고른 화면에 전체 건수가 섞이지 않게) (일별 누적 발생 · 해결 · 잔여). 해결일(doneDate)이 없는 끝난 건은 추이에서 빼고 noDate 로 셈
  DEFECT_JUDGES: ["미판정", "결함(심각)", "결함(일반)", "결함 아님"],
  defectJudgeOf(v) {
    if (!v) return "미판정";
    if (v.judge && this.DEFECT_JUDGES.indexOf(v.judge) !== -1) return v.judge;
    const j = String(v.judge || "").replace(/\s+/g, "");
    if (j === "결함(심각)") return "결함(심각)";
    if (j === "결함(일반)") return "결함(일반)";
    if (["결함아님", "개선요청", "설명종결", "설명종렬", "이슈"].indexOf(j) !== -1) return "결함 아님";   // 예전 판정 (개선요청 · 설명종결 · 이슈)
    if (j === "미판정") return "미판정";
    if (v.severity === "Critical" || v.severity === "치명" || v.severity === "상" || v.severity === "긴급") return "결함(심각)";
    if (v.severity === "Major" || v.severity === "Minor" || v.severity === "높음" || v.severity === "보통" || v.severity === "낮음" || v.severity === "중") return "결함(일반)";
    return "미판정";
  },
  // 이번 주 실적 미입력: 기준일까지 시작한 완료 전 Leaf 인데 이번 주에 실적을 넣지 않음
  //  실적 기록 시각(aAt — Workgroup 서버가 실적이 바뀔 때 붙임)이 있으면 그 날이 주 시작보다 앞일 때, 없으면 실적이 0 일 때
  actualMissing(t, weekStart, rep) {
    if (!t || !t.isLeaf || !t.pStart || t.pStart > rep || (parseFloat(t.aProg) || 0) >= 100) return false;
    return t.aAt ? String(t.aAt).slice(0, 10) < weekStart : !((parseFloat(t.aProg) || 0) > 0);
  },
  defectStats(list, refDate) {
    const d = (list || []).filter(v => this.isTestDefect(v, refDate));
    const isDone = v => this.defectDone(v);
    const open = d.filter(v => !isDone(v));
    const byJudge = {}, openByJudge = {};
    this.DEFECT_JUDGES.forEach(j => { byJudge[j] = 0; openByJudge[j] = 0; });
    d.forEach(v => { const j = this.defectJudgeOf(v); byJudge[j]++; if (!isDone(v)) openByJudge[j]++; });
    const severeOpen = openByJudge["결함(심각)"] || 0;
    const normalOpen = openByJudge["결함(일반)"] || 0;
    const undecided = openByJudge["미판정"] || 0;
    const dates = d.map(v => v.regDate).filter(Boolean).sort();
    const series = [];
    let noDate = 0;
    d.forEach(v => { if (isDone(v) && !v.doneDate) noDate++; });
    if (dates.length && refDate && dates[0] <= refDate) {
      const t = s => new Date(s + "T00:00:00"), f = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;   // 이 PC 날짜 (toISOString 은 하루 밀림)
      for (let x = t(dates[0]); f(x) <= refDate && series.length < 1000; x.setDate(x.getDate() + 1)) {
        const day = f(x);
        const opened = d.filter(v => !v.regDate || v.regDate <= day).length;
        const closed = d.filter(v => isDone(v) && v.doneDate && v.doneDate <= day).length;
        series.push({ date: day, opened, closed, remain: opened - closed });
      }
    }
    return { list: d, openList: open, total: d.length, open: open.length, closed: d.length - open.length, rate: this.pct(d.length - open.length, d.length), rateText: this.pctText(d.length - open.length, d.length),
      byJudge, openByJudge, severeOpen, normalOpen, critOpen: severeOpen, undecided, series, noDate };
  },
  // 단계별 산출물 제출 (Phase 진척): 단계 순서는 order(표준 산출물 단계 순서)를 따르고 그 밖은 뒤에
  //  지연 = 계획 제출일이 기준일보다 앞인데 보완완료 · 실제 제출일이 없음
  delivByPhase(list, rounds, refDate, order) {
    const v = (list || []).filter(d => d && (!rounds || rounds.indexOf(d.round) !== -1));
    const names = [];
    (order || []).concat(v.map(d => d.phase || "")).forEach(p => { if (names.indexOf(p) === -1 && v.some(d => (d.phase || "") === p)) names.push(p); });
    return names.map(phase => {
      const rows = v.filter(d => (d.phase || "") === phase);
      const byRound = {};
      (rounds || []).forEach(r => { const rr = rows.filter(d => d.round === r); byRound[r] = { total: rr.length, done: rr.filter(d => this.DELIV_DONE.indexOf(d.status) !== -1).length }; });
      const done = rows.filter(d => this.DELIV_DONE.indexOf(d.status) !== -1).length;
      const late = rows.filter(d => this.delivLate(d, refDate)).length;
      return { phase, total: rows.length, done, late, rate: this.pct(done, rows.length), rateText: this.pctText(done, rows.length), byRound };
    });
  },
  // ---- 투입 인력 (MM: 월 단위, 소수 둘째 자리) ----
  //  행: { _uid, empNo, name, company, role, subsystem, inDate, outDate, plan: { "YYYY-MM": mm }, actual: {..}, manual: { "YYYY-MM": true } }
  //  manual = 사람이 고친 계획 칸 → 투입 기간으로 다시 계산해도 그대로 둠
  mm(v) { const n = parseFloat(v); return isNaN(n) || n < 0 ? 0 : Math.round(n * 100) / 100; },
  monthKey(d) { return String(d || "").slice(0, 7); },
  // 시작 ~ 끝 날짜가 걸친 달 목록 (둘 다 포함)
  months(start, end) {
    const out = [], s = this.monthKey(start), e = this.monthKey(end);
    if (!/^\d{4}-\d{2}$/.test(s) || !/^\d{4}-\d{2}$/.test(e) || s > e) return out;
    let [y, m] = s.split("-").map(Number);
    for (let k = `${y}-${String(m).padStart(2, "0")}`; k <= e; k = `${y}-${String(m).padStart(2, "0")}`) {
      out.push(k); m++; if (m > 12) { m = 1; y++; }
    }
    return out;
  },
  // [from, to] (둘 다 포함) 평일 수 — 주말 · 공휴일(holidays: "YYYY-MM-DD" 목록) 제외
  _workdays(from, to, holidays) { return DayUtil.workDays(from, DayUtil.addDays(to, 1), holidays); },
  // 그 달 중 투입 기간에 든 근무일 비율 (꽉 찬 달 = 1.00)
  monthRatio(month, inDate, outDate, holidays) {
    const [y, m] = month.split("-").map(Number);
    const first = `${month}-01`, last = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
    const a = inDate && inDate > first ? inDate : first, b = outDate && outDate < last ? outDate : last;
    if (a > b) return 0;
    const all = this._workdays(first, last, holidays);
    return all ? this.mm(this._workdays(a, b, holidays) / all) : 0;
  },
  // 투입 기간 → 월별 계획 (프로젝트 기간 안만, 사람이 고친 달은 그대로)
  staffPlan(row, projStart, projEnd, holidays) {
    const plan = {}, manual = (row && row.manual) || {}, old = (row && row.plan) || {};
    const from = row.inDate || projStart, to = row.outDate || projEnd;
    this.months(projStart, projEnd).forEach(k => {
      if (manual[k]) { if (old[k] !== undefined) plan[k] = this.mm(old[k]); return; }
      const r = from && to ? this.monthRatio(k, from, to, holidays) : 0;
      if (r > 0) plan[k] = r;
    });
    return plan;
  },
  // 합계: 월별 · 전체 · 기준 월까지 (refMonth 포함), 실적 합계도 기준 월까지, 집행률 = 기준 월까지 실적 / 계획
  // 달 목록(YYYY-MM) → 연도 묶음 [{y, months}] (투입 인력 표 · 엑셀의 연도 머리줄)
  yearGroups(months) {
    const out = [];
    (months || []).forEach(k => {
      const y = String(k).slice(0, 4), g = out[out.length - 1];
      if (g && g.y === y) g.months.push(k); else out.push({ y, months: [k] });
    });
    return out;
  },
  // 그 달들의 MM 합 (obj = {YYYY-MM: MM}) — upTo 가 있으면 그 달까지만 (실적 합계는 기준 월까지)
  mmSum(obj, months, upTo) {
    return this.mm((months || []).reduce((a, k) => a + (upTo && k > upTo ? 0 : this.mm((obj || {})[k])), 0));
  },
  staffSums(rows, refMonth) {
    const byMonth = {}, add = (k, f, v) => { byMonth[k] = byMonth[k] || { plan: 0, actual: 0 }; byMonth[k][f] = this.mm(byMonth[k][f] + this.mm(v)); };
    let plan = 0, planToRef = 0, actualToRef = 0;
    (rows || []).forEach(r => {
      Object.keys(r.plan || {}).forEach(k => { const v = this.mm(r.plan[k]); add(k, "plan", v); plan += v; if (!refMonth || k <= refMonth) planToRef += v; });
      Object.keys(r.actual || {}).forEach(k => { const v = this.mm(r.actual[k]); add(k, "actual", v); if (!refMonth || k <= refMonth) actualToRef += v; });
    });
    plan = this.mm(plan); planToRef = this.mm(planToRef); actualToRef = this.mm(actualToRef);
    return { byMonth, plan, actual: actualToRef, planToRef, actualToRef, rate: planToRef > 0 ? this.achv(planToRef, actualToRef, 1) : 0, people: this.staffPeople(rows) };
  },
  // 인원 — 한 사람이 두 줄(서브시스템마다)이어도 한 명, 정해지지 않은 자리(TBD)는 자리마다
  staffPeople(rows) {
    const seen = new Set();
    let open = 0;
    (rows || []).forEach(r => {
      const id = String(r.empNo || "").toLowerCase();
      if (RowRules.staffOpen(r) || (id === "***")) open++;   // 성명을 가린 자료는 같은 사람인지 알 수 없음
      else seen.add(id && id !== "tbd" ? id : "name:" + (r.name || ""));
    });
    return seen.size + open;
  },
  // 산출물 건수 — rounds = 운영 차수(getActiveDeliverableRounds), 화면 · 보고서가 모두 넘김
  delivStats(list, rounds, refDate) {
    const v = (list || []).filter(d => d && (!rounds || rounds.indexOf(d.round) !== -1)), n = st => v.filter(d => d.status === st).length;
    const openList = v.filter(d => this.DELIV_DONE.indexOf(d.status) === -1), done = v.length - openList.length, [draft, review] = this.DELIV_ING.map(n);
    return { list: v, openList, total: v.length, done, draft, review, ing: draft + review, ready: n("작성전"), late: v.filter(d => this.delivLate(d, refDate)).length, rate: this.pct(done, v.length), rateText: this.pctText(done, v.length) };
  },

  // ---- 외부 의존 (부서 · 시스템 · 협력사 · 일반작업) — 경고만. Task 진척률 · 지연 계산은 바꾸지 않는다 ----
  //  기준값은 프로젝트 설정(projectConfig.depRules) — 없으면 DEP_RULES
  DEP_DIR: ["받음", "제공"],
  DEP_TYPES: ["부서 협조", "시스템 연계", "타 프로젝트", "일반작업"],
  DEP_STATUS: ["요청전", "요청", "진행", "완료", "취소"],
  DEP_CLOSED: ["완료", "취소"],
  DEP_CATS: ["발주 · 구매", "방화벽", "설비 정지", "계정 · 권한", "장비 반입 · 설치", "데이터 제공", "기타"],
  //  leadDays: 필요일 = 관련 Task 가장 이른 계획 시작 − 이 근무일 / warnDays: 필요일 이만큼 전부터 주의
  //  staleDays: 이만큼 확인이 없으면 미확인 (0 = 끔, 기본 — 경고등만으로 충분, 확인을 강요하지 않음) / reportDays: 주간보고 수집(필요일이 이 안) / predAheadDays: 이 안에 시작하는데 선행 미완료
  //  필요일은 직접 넣는 것이 기본 — 비우면 관련 Task 가장 이른 계획 시작(leadDays 0)
  DEP_RULES: { leadDays: 0, warnDays: 7, staleDays: 0, reportDays: 14, predAheadDays: 14 },
  DEP_WARN_LABEL: { late: "지연", warn: "주의", stale: "미확인", ok: "정상", none: "-" },
  depRules(cfg) {
    const src = (cfg && cfg.depRules) || {}, out = {};
    Object.keys(this.DEP_RULES).forEach(k => {
      const v = parseInt(src[k], 10);
      out[k] = Number.isFinite(v) && v >= 0 && v <= 365 ? v : this.DEP_RULES[k];
    });
    out.cats = Array.isArray(src.cats) && src.cats.filter(Boolean).length ? src.cats.filter(Boolean) : this.DEP_CATS.slice();
    return out;
  },
  // "2.3.2.2, 4.3.2.1" → ["2.3.2.2", "4.3.2.1"]
  depTaskIds(dep) {
    const out = [];
    String((dep && dep.tasks) || "").split(/[,;\s]+/).map(x => x.trim()).filter(Boolean).forEach(x => { if (out.indexOf(x) === -1) out.push(x); });
    return out;
  },
  // 필요일 자동 = (받음만) 관련 Task 중 가장 이른 계획 시작 − 여유 근무일. 관련 Task 가 없으면 ""
  depNeedAuto(dep, byId, rules, holidays) {
    if (!dep || dep.dir === "제공") return { date: "", from: null };
    let first = /** @type {WbsTask} */ (null);
    this.depTaskIds(dep).forEach(id => { const t = byId.get(id); if (t && t.pStart && (!first || t.pStart < first.pStart)) first = t; });
    return first ? { date: DayUtil.workDaysBefore(first.pStart, (rules || this.DEP_RULES).leadDays, holidays), from: first } : { date: "", from: null };
  },
  // 한 건의 경고: 지연(필요일 지남) > 주의(회신 예정일 > 필요일, 필요일 warnDays 이내) > 미확인(staleDays 동안 확인 없음) > 정상. 완료 · 취소는 없음
  depWarn(dep, need, refDate, rules) {
    const R = rules || this.DEP_RULES, ref = String(refDate || "").slice(0, 10);
    if (!dep || this.DEP_CLOSED.indexOf(dep.status) !== -1) return { code: "none", why: "", args: {} };
    const left = need && ref ? DayUtil.diff(ref, need) : null;
    // why = 화면 문구 틀(I18N.tf 열쇠) + args
    if (left !== null && left < 0) return { code: "late", why: "필요일 {d} 지남 (D+{n})", args: { d: need, n: -left }, left };
    if (need && dep.promiseDate && dep.promiseDate > need) return { code: "warn", why: "회신 예정일 {p} 이 필요일 {d} 보다 늦음", args: { p: dep.promiseDate, d: need }, left };
    if (left !== null && left <= R.warnDays) return { code: "warn", why: "필요일 D-{n}", args: { n: left }, left };
    const last = String(dep.checkedAt || dep.createdAt || "").slice(0, 10);
    if (R.staleDays > 0 && last && ref && DayUtil.diff(last, ref) >= R.staleDays) return { code: "stale", why: "{n}일째 확인 없음", args: { n: DayUtil.diff(last, ref) }, left };
    return { code: "ok", why: "", args: {}, left };
  },
  // 목록 전체: 필요일(자동 · 직접) · 경고 · 관련 Task 를 한 번에 — 화면 · 보고 · 시험이 같은 값을 씀
  depView(list, wbs, cfg, refDate) {
    const rules = this.depRules(cfg), holidays = (cfg && cfg.holidays) || [];
    const byId = new Map((wbs || []).map(t => [String(t.id), t]));
    return (list || []).filter(Boolean).map(dep => {
      const auto = this.depNeedAuto(dep, byId, rules, holidays);
      const need = dep.needManual || !auto.date ? String(dep.needDate || "") : auto.date;
      const tasks = this.depTaskIds(dep).map(id => ({ id, task: byId.get(id) || null }));
      return { dep, need, auto, tasks, warn: this.depWarn(dep, need, refDate, rules) };
    });
  },
  depStats(views) {
    const s = { total: 0, open: 0, late: 0, warn: 0, stale: 0, ok: 0, byStatus: {} };
    (views || []).forEach(v => {
      s.total++;
      s.byStatus[v.dep.status || "요청전"] = (s.byStatus[v.dep.status || "요청전"] || 0) + 1;
      if (v.warn.code === "none") return;
      s.open++; s[v.warn.code]++;
    });
    return s;
  },
  // 필요일 분포 (미완료만): past = 기준일 전 · thisWeek = 기준일 ~ 이번 주 끝 · nextWeek = 다음 주 · weeks2to4 = 그 뒤 3주 · later = 그 뒤
  //  필요일이 없으면 noDate. weekEnd = 기준일이 든 주의 마지막 날
  DEP_BUCKETS: ["past", "thisWeek", "nextWeek", "weeks2to4", "later"],
  depBuckets(views, ref, weekEnd) {
    const out = { past: [], thisWeek: [], nextWeek: [], weeks2to4: [], later: [], noDate: [] };
    (views || []).forEach(v => {
      if (v.warn.code === "none") return;
      if (!v.need) { out.noDate.push(v); return; }
      const toEnd = DayUtil.diff(weekEnd, v.need);
      const k = v.need < ref ? "past" : toEnd <= 0 ? "thisWeek" : toEnd <= 7 ? "nextWeek" : toEnd <= 28 ? "weeks2to4" : "later";
      out[k].push(v);
    });
    return out;
  },
  // WBS 번호가 바뀌면 관련 Task ID 를 따라 바꿈: 고유 키(taskUids)가 있으면 그것만 (지워진 Task 는 뺌 — 번호로 찾으면 그 번호를 이어받은 다른 Task 에 붙음),
  //  없으면 예전 ID → 새 Task. partial: 다른 서브시스템은 요약만 받은 사용자 — 찾지 못한 연결은 그대로 둠
  //  field = 번호를 적는 칸 (외부 의존 tasks · 게시글 taskId)
  depRelink(list, byOld, byUid, partial, field = "tasks") {
    (list || []).forEach(dep => {
      if (!dep || !(dep[field] || (dep.taskUids || []).length)) return;
      const ids = [], uids = [], was = this.depTaskIds({ tasks: dep[field] }), keys = Array.isArray(dep.taskUids) ? dep.taskUids : [];
      const add = (id, uid) => { if (ids.indexOf(id) !== -1) return; ids.push(id); if (uid) uids.push(uid); };
      if (keys.length) keys.forEach((u, k) => { const t = byUid.get(u); if (t) add(String(t.id), u); else if (partial && was.length === keys.length) add(was[k], u); });
      else was.forEach(id => { const t = byOld.get(id) || byUid.get(id); if (t) add(String(t.id), t._uid); else add(id); });
      dep[field] = ids.join(", ");
      dep.taskUids = uids;
    });
  }
};
if (typeof window !== "undefined") window.Metrics = Metrics;

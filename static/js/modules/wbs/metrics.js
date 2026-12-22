// =============================================================================
// 지표 계산 (화면 · 보고서가 같은 기준으로 세도록 한 곳에) — 화면 코드에서 비율 · 건수 기준을 새로 만들지 않는다
//  - 달성률 = 실적 / 계획 (계획 0 이면 100, 계획 · 실적 모두 0 이면 "아직 계획 전")
//  - 요구사항: 삭제 제외, 완료 = "완료"
//  - VOC: 삭제 제외, 끝남 = "완료" · "요구 반영"(추가 요구사항으로 등록), 대기 = "대기" · "보류" · 빈 값
//    판정(vocType) · 단계(stage) · 심각도(severity) 목록과 단계 자동 지정 · 결함 집계도 여기
//  - 요구사항: origin "추가" = VOC 에서 등록한 추가 요구사항, 그 밖은 초기
//  - 산출물: 운영 차수만, 완료 = "보완완료", 진행 = "작성중" · "검토요청"
//  DOM · 전역 화면 상태를 쓰지 않는다 (tools/tests/unit 에서 그대로 시험)
// =============================================================================
var Metrics = {
  _round(v, digits) { const f = Math.pow(10, digits || 0); return Math.round(v * f) / f; },

  // 달성률 (%): 계획이 0 이면 100
  achv(plan, actual, digits) {
    const p = parseFloat(plan) || 0, a = parseFloat(actual) || 0;
    return p > 0 ? this._round(a / p * 100, digits) : 100;
  },
  // 계획 · 실적이 모두 0 → 아직 계획 전 (화면은 "-", 합계에서 뺌)
  notPlanned(plan, actual) { return (parseFloat(plan) || 0) <= 0 && (parseFloat(actual) || 0) <= 0; },
  // 비율 (%): 전체가 0 이면 0
  pct(done, total, digits) { return total > 0 ? this._round(done / total * 100, digits) : 0; },

  REQ_DONE: ["완료"],
  VOC_DONE: ["완료", "요구 반영"],
  VOC_WAIT: ["진행전", "대기", "보류", ""],
  DELIV_DONE: ["보완완료"],
  DELIV_ING: ["작성중", "검토요청"],

  // ---- VOC 판정 · 단계 · 심각도 (화면 · 엑셀 · 상세 패널이 이 목록을 읽어 씀) ----
  VOC_STATUS: ["진행전", "진행", "완료", "보류", "요구 반영", "삭제"],
  VOC_JUDGE: ["미판정", "결함", "개선 요청", "설명 종결", "이슈"],
  VOC_STAGES: ["요건분석/설계", "구현/단위테스트", "통합테스트", "안정화"],
  VOC_SEVERITY: ["치명", "높음", "보통", "낮음"],
  // 요구사항 유형 (목록 · 상세 패널 · 엑셀 읽기 공통) — 품질: 예전 자료 · 샘플에 있는 값
  REQ_TYPES: ["기능", "비기능", "화면", "인터페이스", "연계", "보안", "품질", "관리"],
  TEST_STAGE: "통합테스트",
  // 예전 구분 · 영어 값 → 판정
  JUDGE_ALIAS: { "VOC": "미판정", "버그": "결함", "bug": "결함", "defect": "결함", "issue": "이슈", "improvement": "개선 요청", "개선": "개선 요청", "개선요청": "개선 요청", "설명종결": "설명 종결" },
  judgeOf(v) {
    const t = String((v && v.vocType) || "").trim();
    if (this.VOC_JUDGE.indexOf(t) !== -1) return t;
    return this.JUDGE_ALIAS[t] || this.JUDGE_ALIAS[t.toLowerCase()] || "미판정";
  },
  // Phase 이름 · 키워드로 VOC 단계 추정 ("단위테스트" 가 통합테스트로 잡히지 않게 구현을 먼저 봄) (프로젝트 설정에서 Phase 마다 고칠 수 있음: phase.vocStage)
  STAGE_WORDS: [
    ["안정화", ["안정화", "이행", "오픈", "릴리즈", "배포", "종료", "전환", "컷오버", "인수인계", "운영"]],
    ["구현/단위테스트", ["개발", "구현", "단위", "코딩", "제작", "설정", "파라미터", "이터레이션", "구축"]],
    ["통합테스트", ["통합테스트", "테스트", "검증", "인수", "시험", "리뷰", "qa", "점검"]],
    ["요건분석/설계", ["분석", "설계", "요구", "요건", "착수", "계획", "정의", "fit", "gap", "기획"]]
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

  reqStats(list) {
    const v = (list || []).filter(r => r && r.status !== "삭제");
    const done = v.filter(r => this.REQ_DONE.indexOf(r.status) !== -1).length;
    const prog = v.filter(r => r.status === "진행").length;
    const added = v.filter(r => r.origin === "추가").length;
    return { list: v, total: v.length, done, prog, rate: this.pct(done, v.length), initial: v.length - added, added };
  },
  // byJudge: 판정별, byStage: 단계별 × 판정별 (단계 빈 값은 "")
  vocStats(list) {
    const v = (list || []).filter(r => r && r.status !== "삭제");
    const done = v.filter(r => this.VOC_DONE.indexOf(r.status) !== -1).length;
    const prog = v.filter(r => r.status === "진행").length;
    const wait = v.filter(r => this.VOC_WAIT.indexOf(r.status || "") !== -1).length;
    const toReq = v.filter(r => r.status === "요구 반영").length;
    const byJudge = {}, byStage = {};
    this.VOC_JUDGE.forEach(j => { byJudge[j] = 0; });
    v.forEach(r => {
      const j = this.judgeOf(r), st = r.stage || "";
      byJudge[j]++;
      const row = byStage[st] || (byStage[st] = Object.assign({ total: 0 }, ...this.VOC_JUDGE.map(x => ({ [x]: 0 }))));
      row.total++; row[j]++;
    });
    const improve = byJudge["개선 요청"];
    return { list: v, total: v.length, done, prog, wait, rate: this.pct(done, v.length), byJudge, byStage,
      undecided: byJudge["미판정"], toReq, improve, improveInVoc: improve - v.filter(r => this.judgeOf(r) === "개선 요청" && r.status === "요구 반영").length };
  },
  // 아직 조치가 끝나지 않은 VOC (삭제 · 완료 · 요구 반영이 아닌 것) — My Work · 주간보고 · 종합보고서가 같은 기준으로 셈
  vocOpen(list) { return (list || []).filter(v => v && v.status !== "삭제" && this.VOC_DONE.indexOf(v.status) === -1); },
  // 심각한 VOC: 결함(심각) 판정 또는 우선순위 긴급 · 상
  vocSevere(v) { return !!v && (this.defectJudgeOf(v) === "결함(심각)" || v.priority === "긴급" || v.priority === "상"); },
  // 심각도 순위 (작을수록 먼저): 결함 심각도 · 우선순위 중 높은 쪽
  vocSevRank(v) {
    const sev = { "치명": 0, "Critical": 0, "높음": 1, "Major": 1, "보통": 2, "Minor": 2, "낮음": 3 }, pri = { "긴급": 0, "상": 1, "중": 2, "하": 3 };
    return Math.min(v && v.severity in sev ? sev[v.severity] : 4, v && v.priority in pri ? pri[v.priority] : 4);
  },
  // 주간보고에 넣을 VOC
  //  신규(그 주 접수 · 진행 상태가 아닌 것)는 모두, 진행중(상태 진행 — 그 주 접수여도)은 심각도 → 지연 순으로 max 건, 미결(차주 조치)도 같은 순서로 max 건
  //  건수: 신규 · 진행중 · 잔여(미결 중 진행이 아닌 것 — 진행전 · 보류) · 완료(그 주 종료), total 0 이면 VOC 줄을 적지 않음
  vocWeekly(list, start, end, refDate, max = 3) {
    const live = (list || []).filter(v => v && v.status !== "삭제");
    const inWeek = d => !!(d && d >= start && d <= end), isNew = v => inWeek(v.reqDate) && v.status !== "진행";
    const order = (a, b) => this.vocSevRank(a) - this.vocSevRank(b) || (this.vocLate(b, refDate) - this.vocLate(a, refDate)) || String(a.reqDate || "").localeCompare(String(b.reqDate || ""));
    const open = this.vocOpen(live).sort(order), fresh = live.filter(isNew).sort(order);
    const progAll = open.filter(v => v.status === "진행");
    return { fresh, prog: progAll.slice(0, max), progMore: Math.max(0, progAll.length - max), next: open.slice(0, max), nextMore: Math.max(0, open.length - max),
      newN: fresh.length, progN: progAll.length, restN: open.length - progAll.length, doneN: live.filter(v => this.VOC_DONE.indexOf(v.status) !== -1 && inWeek(v.closedDate)).length,
      openN: open.length, total: fresh.length + open.length };
  },
  // 지연: 목표일이 기준일보다 앞 + 끝나지 않음 (보류 제외)
  vocLate(v, refDate) { return !!(v && v.targetDate && refDate && v.targetDate < refDate && this.VOC_DONE.concat(["삭제", "보류"]).indexOf(v.status) === -1); },
  // 범위 협의 알림: 서브시스템별 VOC 안에서 처리한 개선 요청 건수가 기준 이상 (0 = 끔)
  SCOPE_ALERT_DEFAULT: 10,
  scopeAlertCount(cfg) { const v = parseInt(cfg && cfg.scopeAlert, 10); return isNaN(v) || v < 0 ? this.SCOPE_ALERT_DEFAULT : v; },
  scopeAlerts(list, cfg) {
    const lim = this.scopeAlertCount(cfg), by = {};
    if (!lim) return [];
    (list || []).forEach(v => { if (v && v.status !== "삭제" && v.status !== "요구 반영" && this.judgeOf(v) === "개선 요청") by[v.system] = (by[v.system] || 0) + 1; });
    return Object.keys(by).filter(s => by[s] >= lim).map(s => ({ system: s, count: by[s] }));
  },
  // 테스트 결함 = 단계 통합테스트 + 판정 결함 (안정화는 VOC 현황에만)
  //  refDate(기준일)를 주면 그날까지 접수된 것만 — 다른 지표처럼 "기준일 시점" (지난 주를 다시 볼 때 뒤에 들어온 결함이 섞이지 않게)
  _byRef(v, refDate) { const d = v && (v.reqDate || v.regDate); return !refDate || (!!d && d <= refDate); },
  // 결함 목록(defectData) 의 행: 판정 judge · 시험 구분 testStage 를 가짐 — 삭제만 빼고 모두 결함 집계 대상
  isDefectRow(v) { return !!v && ("judge" in v || "testStage" in v || "defectStatus" in v); },
  isTestDefect(v, refDate) { return !!v && v.status !== "삭제" && (this.isDefectRow(v) || v.isDefect || v.category === "버그" || (v.stage === this.TEST_STAGE && this.judgeOf(v) === "결함")) && this._byRef(v, refDate); },
  // 결함 현황을 보여 줄지: 기준일까지 통합테스트 단계로 접수된 VOC 가 있을 때만
  hasTestStage(list, refDate) { const src = (typeof defectData !== "undefined" && Array.isArray(defectData) && defectData.length) ? (list || []).concat(defectData) : (list || []); return src.some(v => v && v.status !== "삭제" && (this.isDefectRow(v) || v.isDefect || v.category === "버그" || v.stage === this.TEST_STAGE) && this._byRef(v, refDate)); },
  // 결함 현황 + 소진 추이 (일별 누적 발생 · 해결 · 잔여). 해결일(closedDate)이 없는 끝난 건은 추이에서 빼고 noDate 로 셈
  DEFECT_JUDGES: ["미판정", "결함(심각)", "결함(일반)", "개선요청", "설명종결", "이슈"],
  defectJudgeOf(v) {
    if (!v) return "미판정";
    if (v.defectJudge && this.DEFECT_JUDGES.indexOf(v.defectJudge) !== -1) return v.defectJudge;
    if (v.judge && this.DEFECT_JUDGES.indexOf(v.judge) !== -1) return v.judge;
    const j = String(v.defectJudge || v.judge || v.vocType || "").replace(/\s+/g, "");
    if (j === "결함(심각)") return "결함(심각)";
    if (j === "결함(일반)") return "결함(일반)";
    if (j === "개선요청") return "개선요청";
    if (j === "설명종결" || j === "설명종렬") return "설명종결";
    if (j === "이슈") return "이슈";
    if (j === "미판정") return "미판정";
    if (v.severity === "Critical" || v.severity === "치명" || v.severity === "상" || v.severity === "긴급") return "결함(심각)";
    if (v.severity === "Major" || v.severity === "Minor" || v.severity === "높음" || v.severity === "보통" || v.severity === "낮음" || v.severity === "중") return "결함(일반)";
    return "미판정";
  },
  // 리스크 · 이슈 자동 도출 후보 (저장하지 않음 — 사람이 골라 리스크 · 이슈로 등록, modules/risk/risk-issue.js)
  //  inp: { delayed: Task[], preds: predStatus 행[], deps: depView[], defects: 심각 미결[], vocs: 기한 지난 미결[], baseline: Baseline.summary, missing: {서브시스템: 건수}, weekStart }
  //  → [{ key, group, system, title, detail }] — key 로 등록 여부 · 이번 주 제외를 맞춤. 글은 보고 자료와 같게 한국어
  RISK_GROUPS: [["delay", "지연 Task"], ["pred", "선행 영향"], ["dep", "외부 의존"], ["defect", "심각 결함"], ["voc", "기한 지난 VOC"], ["base", "기준선 밀림"], ["actual", "실적 미입력"]],
  RISK_MISSING_MIN: 3,
  riskSignals(inp) {
    const out = [], k = r => (r && (r._uid || r.id)) || "", pct = v => Math.round(parseFloat(v) || 0);
    (inp.delayed || []).forEach(t => out.push({ key: "T:" + k(t), group: "delay", system: t.system || "", title: `${t.id} ${t.name || ""}`.trim(), detail: `계획 ${pct(t.pProg)}% · 실적 ${pct(t.aProg)}%` }));
    const why = { delayed: "선행 지연", notStarted: "선행 미착수", chain: "외부 의존 연쇄" };
    (inp.preds || []).filter(r => why[r.reason]).forEach(r => out.push({ key: "P:" + k(r.task) + "<" + k(r.pred), group: "pred", system: r.task.system || "",
      title: `${r.task.id} ${r.task.name || ""} ← ${r.pred.id}`.trim(), detail: why[r.reason] }));
    const warn = { late: "지연", warn: "주의", stale: "미확인" };
    (inp.deps || []).filter(v => warn[v.warn && v.warn.code]).forEach(v => out.push({ key: "D:" + k(v.dep), group: "dep", system: v.dep.system || "",
      title: `${v.dep.id || ""} ${v.dep.title || ""}`.trim(), detail: warn[v.warn.code] + (v.dep.party ? ` · ${v.dep.party}` : "") }));
    (inp.defects || []).forEach(d => out.push({ key: "F:" + k(d), group: "defect", system: d.system || "", title: `${d.id || ""} ${d.title || ""}`.trim(), detail: "결함(심각) 미결" }));
    (inp.vocs || []).forEach(v => out.push({ key: "V:" + k(v), group: "voc", system: v.system || "", title: `${v.id || ""} ${v.title || ""}`.trim(), detail: `목표일 ${v.targetDate || "-"} 지남` }));
    const b = inp.baseline;
    if (b && b.has && (b.endVar > 0 || (b.spi !== null && b.spi !== undefined && b.spi < 0.9))) {
      out.push({ key: `B:${b.no}`, group: "base", system: "", title: `기준선 ${b.no} 대비 밀림`, detail: [b.endVar > 0 ? `종료 예정 +${b.endVar}일` : "", b.spi !== null && b.spi !== undefined ? `SPI ${b.spi.toFixed(2)}` : ""].filter(Boolean).join(" · ") });
    }
    Object.keys(inp.missing || {}).filter(s => inp.missing[s] >= this.RISK_MISSING_MIN).forEach(s => out.push({ key: `A:${s}:${inp.weekStart || ""}`, group: "actual", system: s,
      title: `${s} 실적 미입력`, detail: `이번 주 실적 미입력 Task ${inp.missing[s]}건` }));
    return out;
  },
  // 후보 요약 (보고 · 접힌 줄): 「지연 Task 5 · 외부 의존 3」 — 0 건인 묶음은 뺌
  riskSummary(list) {
    const n = {};
    (list || []).forEach(c => { n[c.group] = (n[c.group] || 0) + 1; });
    return this.RISK_GROUPS.filter(([g]) => n[g]).map(([g, l]) => ({ group: g, label: l, n: n[g] }));
  },
  // 이번 주 실적 미입력: 기준일까지 시작한 완료 전 Leaf 인데 이번 주에 실적을 넣지 않음
  //  실적 기록 시각(aAt — Workgroup 서버가 실적이 바뀔 때 붙임)이 있으면 그 날이 주 시작보다 앞일 때, 없으면 실적이 0 일 때
  actualMissing(t, weekStart, rep) {
    if (!t || !t.isLeaf || !t.pStart || t.pStart > rep || (parseFloat(t.aProg) || 0) >= 100) return false;
    return t.aAt ? String(t.aAt).slice(0, 10) < weekStart : !((parseFloat(t.aProg) || 0) > 0);
  },
  defectStats(list, refDate) {
    const combined = (typeof defectData !== "undefined" && Array.isArray(defectData)) ? (list || []).concat(defectData.filter(x => (list || []).indexOf(x) === -1)) : (list || []);
    const d = combined.filter(v => this.isTestDefect(v, refDate));
    const isDone = v => this.VOC_DONE.indexOf(v.status) !== -1 || v.defectStatus === "완료";
    const open = d.filter(v => !isDone(v));
    const byJudge = {}, openByJudge = {};
    this.DEFECT_JUDGES.forEach(j => { byJudge[j] = 0; openByJudge[j] = 0; });
    d.forEach(v => { const j = this.defectJudgeOf(v); byJudge[j]++; if (!isDone(v)) openByJudge[j]++; });
    const severeOpen = openByJudge["결함(심각)"] || 0;
    const normalOpen = openByJudge["결함(일반)"] || 0;
    const undecided = openByJudge["미판정"] || 0;
    const dates = d.map(v => v.reqDate || v.regDate).filter(Boolean).sort();
    const series = [];
    let noDate = 0;
    d.forEach(v => { if (isDone(v) && !v.closedDate) noDate++; });
    if (dates.length && refDate && dates[0] <= refDate) {
      const t = s => new Date(s + "T00:00:00"), f = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;   // 이 PC 날짜 (toISOString 은 하루 밀림)
      for (let x = t(dates[0]); f(x) <= refDate && series.length < 1000; x.setDate(x.getDate() + 1)) {
        const day = f(x);
        const opened = d.filter(v => (v.reqDate || v.regDate) && (v.reqDate || v.regDate) <= day).length;
        const closed = d.filter(v => isDone(v) && v.closedDate && v.closedDate <= day).length;
        series.push({ date: day, opened, closed, remain: opened - closed });
      }
    }
    return { list: d, total: d.length, open: open.length, closed: d.length - open.length, rate: this.pct(d.length - open.length, d.length),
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
      const late = rows.filter(d => d.pDate && refDate && d.pDate < refDate && this.DELIV_DONE.indexOf(d.status) === -1 && !d.aDate).length;
      return { phase, total: rows.length, done, late, rate: this.pct(done, rows.length), byRound };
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
  _workdays(from, to, holidays) {
    const hs = new Set(holidays || []);
    let d = new Date(from + "T00:00:00Z"), n = 0;
    const end = new Date(to + "T00:00:00Z");
    if (isNaN(d) || isNaN(end)) return 0;
    for (; d <= end; d = new Date(d.getTime() + 86400000)) {
      const w = d.getUTCDay(), iso = d.toISOString().slice(0, 10);
      if (w !== 0 && w !== 6 && !hs.has(iso)) n++;
    }
    return n;
  },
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
  // 합계: 월별 · 전체 · 기준 월까지 (refMonth 포함), 집행률 = 기준 월까지 실적 / 계획
  staffSums(rows, refMonth) {
    const byMonth = {}, add = (k, f, v) => { byMonth[k] = byMonth[k] || { plan: 0, actual: 0 }; byMonth[k][f] = this.mm(byMonth[k][f] + this.mm(v)); };
    let plan = 0, actual = 0, planToRef = 0, actualToRef = 0;
    (rows || []).forEach(r => {
      Object.keys(r.plan || {}).forEach(k => { const v = this.mm(r.plan[k]); add(k, "plan", v); plan += v; if (!refMonth || k <= refMonth) planToRef += v; });
      Object.keys(r.actual || {}).forEach(k => { const v = this.mm(r.actual[k]); add(k, "actual", v); actual += v; if (!refMonth || k <= refMonth) actualToRef += v; });
    });
    plan = this.mm(plan); actual = this.mm(actual); planToRef = this.mm(planToRef); actualToRef = this.mm(actualToRef);
    return { byMonth, plan, actual, planToRef, actualToRef, rate: planToRef > 0 ? this.achv(planToRef, actualToRef, 1) : 0, people: (rows || []).length };
  },
  delivStats(list, rounds) {
    const v = (list || []).filter(d => d && (!rounds || rounds.indexOf(d.round) !== -1));
    const done = v.filter(d => this.DELIV_DONE.indexOf(d.status) !== -1).length;
    const ing = v.filter(d => this.DELIV_ING.indexOf(d.status) !== -1).length;
    return { list: v, total: v.length, done, ing, rate: this.pct(done, v.length) };
  },

  // ---- 외부 의존 (부서 · 시스템 · 협력사 · 일반작업) — 경고만. Task 진척률 · 지연 계산은 바꾸지 않는다 ----
  //  기준값은 프로젝트 설정(projectConfig.depRules) — 없으면 DEP_RULES
  DEP_DIR: ["받음", "제공"],
  DEP_TYPES: ["부서 협조", "시스템 연계", "타 프로젝트", "일반작업"],
  DEP_STATUS: ["요청전", "요청", "진행", "완료", "취소"],
  DEP_CLOSED: ["완료", "취소"],
  DEP_CATS: ["발주 · 구매", "방화벽", "설비 정지", "계정 · 권한", "장비 반입 · 설치", "데이터 제공", "기타"],
  //  leadDays: 필요일 = 관련 Task 가장 이른 계획 시작 − 이 근무일 / warnDays: 필요일 이만큼 전부터 주의
  //  staleDays: 이만큼 확인이 없으면 미확인 / reportDays: 주간보고 수집(필요일이 이 안) / predAheadDays: 이 안에 시작하는데 선행 미완료
  DEP_RULES: { leadDays: 5, warnDays: 7, staleDays: 14, reportDays: 14, predAheadDays: 14 },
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
  _dayDiff(from, to) {
    const a = Date.parse(String(from).slice(0, 10) + "T00:00:00Z"), b = Date.parse(String(to).slice(0, 10) + "T00:00:00Z");
    return isNaN(a) || isNaN(b) ? 0 : Math.round((b - a) / 86400000);
  },
  // iso 에서 근무일(주말 · 공휴일 빼고) n 일 앞
  _workdaysBefore(iso, n, holidays) {
    const hs = new Set((holidays || []).map(h => typeof h === "string" ? h : h && h.date).filter(Boolean));
    let d = new Date(String(iso).slice(0, 10) + "T00:00:00Z"), left = n;
    if (isNaN(d)) return "";
    while (left > 0) {
      d = new Date(d.getTime() - 86400000);
      const w = d.getUTCDay(), s = d.toISOString().slice(0, 10);
      if (w !== 0 && w !== 6 && !hs.has(s)) left--;
    }
    return d.toISOString().slice(0, 10);
  },
  // 필요일 자동 = (받음만) 관련 Task 중 가장 이른 계획 시작 − 여유 근무일. 관련 Task 가 없으면 ""
  depNeedAuto(dep, byId, rules, holidays) {
    if (!dep || dep.dir === "제공") return { date: "", from: null };
    let first = null;
    this.depTaskIds(dep).forEach(id => { const t = byId.get(id); if (t && t.pStart && (!first || t.pStart < first.pStart)) first = t; });
    return first ? { date: this._workdaysBefore(first.pStart, (rules || this.DEP_RULES).leadDays, holidays), from: first } : { date: "", from: null };
  },
  // 한 건의 경고: 지연(필요일 지남) > 주의(회신 예정일 > 필요일, 필요일 warnDays 이내) > 미확인(staleDays 동안 확인 없음) > 정상. 완료 · 취소는 없음
  depWarn(dep, need, refDate, rules) {
    const R = rules || this.DEP_RULES, ref = String(refDate || "").slice(0, 10);
    if (!dep || this.DEP_CLOSED.indexOf(dep.status) !== -1) return { code: "none", why: "", args: {} };
    const left = need && ref ? this._dayDiff(ref, need) : null;
    // why = 화면 문구 틀(I18N.tf 열쇠) + args
    if (left !== null && left < 0) return { code: "late", why: "필요일 {d} 지남 (D+{n})", args: { d: need, n: -left }, left };
    if (need && dep.promiseDate && dep.promiseDate > need) return { code: "warn", why: "회신 예정일 {p} 이 필요일 {d} 보다 늦음", args: { p: dep.promiseDate, d: need }, left };
    if (left !== null && left <= R.warnDays) return { code: "warn", why: "필요일 D-{n}", args: { n: left }, left };
    const last = String(dep.checkedAt || dep.createdAt || "").slice(0, 10);
    if (last && ref && this._dayDiff(last, ref) >= R.staleDays) return { code: "stale", why: "{n}일째 확인 없음", args: { n: this._dayDiff(last, ref) }, left };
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
      const toEnd = this._dayDiff(weekEnd, v.need);
      const k = v.need < ref ? "past" : toEnd <= 0 ? "thisWeek" : toEnd <= 7 ? "nextWeek" : toEnd <= 28 ? "weeks2to4" : "later";
      out[k].push(v);
    });
    return out;
  },
  // WBS 번호가 바뀌면 관련 Task ID 를 따라 바꿈 (taskUids 우선, 없으면 예전 ID → 새 Task)
  depRelink(list, byOld, byUid) {
    (list || []).forEach(dep => {
      if (!dep) return;
      const ids = [], uids = [];
      const add = t => { const id = String(t.id); if (ids.indexOf(id) !== -1) return; ids.push(id); if (t._uid) uids.push(t._uid); };
      (Array.isArray(dep.taskUids) ? dep.taskUids : []).forEach(u => { const t = byUid.get(u); if (t) add(t); });
      if (!ids.length) this.depTaskIds(dep).forEach(id => { const t = byOld.get(id) || byUid.get(id); if (t) add(t); else if (ids.indexOf(id) === -1) ids.push(id); });
      dep.tasks = ids.join(", ");
      dep.taskUids = uids;
    });
  }
};
if (typeof window !== "undefined") window.Metrics = Metrics;

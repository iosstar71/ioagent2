// =============================================================================
// 진척률 표준 계산 (한 곳) — 모든 화면 · 주간보고 · PPT · 종합보고서 · 엑셀 · 메일 · 기준선이 이 파일의 결과만 씀 (2026-12-31 사용자)
//  - 결과 모양은 모두 같음: { plan, actual, rate(달성률 · 계획 0 이면 null), gap(실적 − 계획 %p), raw(반올림 전) }
//    화면은 받은 값을 그리기만 함 — 더하기 · 나누기 · 빼기 · 반올림을 화면에서 하지 않음 (구조 검사 calc 가 막음)
//  - 무엇을 부르나: Task 하나 taskProgress · 서브시스템 sysProgress · 최상위 행 여럿 weightedProgress · Task 묶음(단계 · 요구사항) leafProgress ·
//    서브시스템 여럿을 하나로 mixProgress · 날짜마다 curve · 저장한 보고서 totalProgress / rowProgress · 계획 · 실적만 있을 때 progressOf
//  - 새 숫자가 필요하면 여기에 함수를 더하고 단위 시험 · invariants.js · regress_check.js 「one progress figure everywhere」 에 넣음
//  - 조건(기준일 · 달력일/영업일 · 서브시스템 · 가중치 때)은 인자로만 다르게 줌 — 같은 수식을 다른 곳에 또 쓰지 않음
//  - 수식은 사용자가 확인한 계산 정답표(docs/ops, 시험 「answer sheet」)와 확정 규칙(docs/HANDOFF.md) 그대로. 고칠 때는 사용자에게 먼저 확인
//  - 건수 · 상태 · 비율은 metrics.js, 가중치 점검 · 다시 나누기는 wbs-engine.js · wbs-weight.js
//  시험 tools/tests/unit/run_unit.js · invariants.js
// =============================================================================
Object.assign(WBSEngine, /** @type {ThisType<any>} */ ({
  // ---- 일수 · 가중치 (소요일수 × 가중치 점수, 서브시스템 · 단계는 가중치 칸) ----
  // 시작일 · 종료일을 모두 하루로 센 일수 — 소요일수와 계획 진척률이 같은 셈법을 씀
  dayCount(from, to, basis, holidaySet) {
    if (basis === "BUSINESS") return DayUtil.workDays(from, DayUtil.addDays(to, 1), holidaySet);
    return DayUtil.diff(from, to) + 1;
  },
  // 계획 시작 · 종료일이 모두 있나 — 하나라도 없으면 진척 · 실적에서는 없는 Task (번호만 붙음, 2027-01 사용자). 화면은 색 · 「일정 없음 n건」으로 알림
  planned(t) { return !!(t && t.pStart && t.pEnd); },
  // 「일정 없음」으로 알릴 행: 일정이 빠진 최하위 Task, 일정이 하나도 없는 단계(L2). 가중치를 0 으로 둔 단계는 하지 않는 단계라 뺌
  noPlan(t) { return !!t && !this.planned(t) && (parseInt(t.level, 10) === 2 ? this.manualWOf(t) > 0 : !!t.isLeaf); },
  // 「일정 없음 n건」으로 셀 행: 하지 않는 단계(가중치 0) 아래는 빼고, 하위 Task 가 있는 단계는 그 Task 로 셈 (단계와 Task 를 두 번 세지 않음)
  noPlanRows(rows) {
    let off = false;
    return (rows || []).filter(t => {
      const lv = parseInt(t && t.level, 10) || 1;
      if (lv <= 2) off = lv === 2 && this.manualWOf(t) === 0;
      return !off && this.noPlan(t) && !(lv === 2 && !t.isLeaf);
    });
  },
  // 상위로 합칠 때 세는 행: 서브시스템 · 단계(L1 · L2)는 늘(가중치가 몫), 그 아래 Task 는 일정이 있을 때만. _added = 기준선 뒤에 더한 행 (Baseline.measure 의 사본)
  counted(t) { return !!t && !t._added && ((parseInt(t.level, 10) || 1) <= 2 || this.planned(t)); },
  // 진척 · 실적에서 세는 최하위 Task (일정이 있는 것) — 건수 · 목록 · 보고서가 모두 이것만
  tasksOf(rows) { return (rows || []).filter(t => t && t.isLeaf !== false && this.planned(t)); },
  taskDays(task, basis, holidaySet) {
    if (!this.planned(task)) return 0;
    const cfg = this._cfg();
    return Math.max(1, this.dayCount(task.pStart, task.pEnd, basis || cfg.progressBasis || "CALENDAR", holidaySet || new Set((cfg.holidays || []).map(h => h.date))) || 1);
  },
  weightMode() {
    const cfg = this._cfg();
    return cfg.wbsWeightMode === "MANUAL" ? "MANUAL" : "AUTO_SCORE";
  },
  // 최하위 Task 숫자 가중치 점수 (미입력 시 기본 1, 0은 제외)
  scoreOf(t) {
    if (!t) return 1;
    if (t.weightScore !== undefined && t.weightScore !== null && t.weightScore !== "") {
      const v = parseFloat(t.weightScore);
      return isNaN(v) ? 1 : Math.max(0, v);
    }
    return 1;
  },
  manualWOf(t) {
    const v = parseFloat(t && t.weight);
    return isNaN(v) ? 1 : Math.max(0, v);
  },
  // 과업 실효 가중치:
  //  - MANUAL 모드 또는 L1·L2(서브시스템/단계): manualWOf(t)
  //  - AUTO_SCORE 모드의 L3~L5: rollup에서 산출된 _effRawW (= 소요일수 × 가중치 점수, 상위 요약행은 하위 합)
  wOf(t) {
    if (!t) return 1;
    if (this.weightMode() === "MANUAL" || (parseInt(t.level, 10) || 1) <= 2) {
      return this.manualWOf(t);
    }
    if (typeof t._effRawW === "number" && !isNaN(t._effRawW)) return Math.max(0, t._effRawW);
    return Math.max(0, this.taskDays(t) * this.scoreOf(t));
  },
  // 형제 묶음의 가중치 — 0 은 제외. 모두 0 이면 나눌 기준이 없으므로 똑같이 (서브시스템 · L1 묶음도 같은 규칙, 표에 경고)
  childWeights(children) {
    const ws = children.map(c => this.counted(c) ? this.wOf(c) : 0);
    return ws.some(w => w > 0) ? ws : children.map(c => this.counted(c) ? 1 : 0);
  },
  // 몫 하나를 그 하위들에게 가중치 비율로 나눔 — 위로 합치기(rollup) · 보정가중치 · S-커브가 모두 이것만
  splitShare(share, children) {
    const ws = this.childWeights(children), tot = ws.reduce((a, b) => a + b, 0);
    return ws.map(w => tot > 0 ? share * (w / tot) : 0);
  },

  // ---- Task 하나: 계획 진척률 · 상태 ----
  // 계획 산정 기준 (달력일 · 영업일) · 휴일 — opts 를 주면 그 값으로
  planBasis(opts) {
    const cfg = this._cfg();
    return { basis: (opts && opts.basis) || cfg.progressBasis || "CALENDAR", holidays: new Set(((opts && opts.holidays) || cfg.holidays || []).map(h => h.date)) };
  },
  // 최하위 Task 하나의 그날 계획 진척률 (반올림 전)
  planRaw(task, dateStr, basis, holidaySet) {
    if (!task.pStart || !task.pEnd) return 0;
    const rep = String(dateStr || "").slice(0, 10);   // 날짜 글자끼리 견줌 — S-커브가 주차 × 일정마다 부름
    if (rep < String(task.pStart).slice(0, 10)) return 0;
    if (rep >= String(task.pEnd).slice(0, 10)) return 100;
    const total = this.dayCount(task.pStart, task.pEnd, basis, holidaySet), elapsed = this.dayCount(task.pStart, dateStr, basis, holidaySet);
    return total > 0 ? elapsed / total * 100 : 0;
  },
  // 계획 진척률 계산
  //  - basis "CALENDAR": 주말·공휴일 포함 달력 일수 기준 (기본)
  //  - basis "BUSINESS": 주말·공휴일 제외 영업일 기준 ([기준정보 > 휴일정보]에서 선택 후 [적용])
  //  계획 · 실적 모두 그날 마감 기준: 시작일도 하루로 셈 (월 ~ 금 5일이면 월요일 20% … 금요일 100%, 하루짜리는 그날 100%)
  calculatePlanProgress(data, reportDateStr, opts) {
    const { basis, holidays } = this.planBasis(opts);
    data.forEach(task => {
      if (!task.isLeaf) return;
      const p = this.planRaw(task, reportDateStr, basis, holidays);
      task.pProg = this.roundProg(p);
      this._raw.set(task, { pProg: p });
    });
  },
  // 진척률 반올림(소수 첫째 자리) — 하나라도 덜 끝났으면 99.96% 도 99.9 (100% = 완료 로 읽는 곳이 많아 반올림으로 완료가 되지 않게)
  //  반대로 조금이라도 시작했으면 0.02% 도 0.1 (계획이 없는 것처럼 보이지 않게)
  roundProg(v) { return v > 99.9999 ? 100 : v > 0.0001 ? Math.min(99.9, Math.max(0.1, Math.round(v * 10) / 10)) : 0; },
  // 판정 기준값 ([기준정보 > 휴일 · 진척 기준 > 판정 기준])
  DELAY_GAP_DEFAULT: 1,   // 눈에 보이는 차이(100 과 99)는 지연, 소수점 아래 차이는 지연 아님 (2026-12-30 사용자)
  DUE_DAYS_DEFAULT: 7,
  delayGap() { const v = parseFloat(this._cfg().delayGap); return isNaN(v) || v < 0 ? this.DELAY_GAP_DEFAULT : v; },
  dueDays() { const v = parseInt(this._cfg().dueDays, 10); return isNaN(v) || v < 1 ? this.DUE_DAYS_DEFAULT : v; },
  // 과업 상태 판정
  //  우선순위: 계획 · 실적 퍼센트가 먼저, 날짜는 보조 (2026-12-30 사용자)
  //  - 완료  : 실적 100%
  //  - 지연  : 화면에 보이는 계획보다 실적이 지연 기준(기본 1%p · 0 이면 조금이라도) 이상 적음. 보조: 계획 종료일이 지났는데 100% 가 아님
  //  - 진행  : 실적이 0 보다 큼. 보조: 계획 시작일이 됨
  //  - 진행전: 그 외 (실제 시작일을 적었어도 실적이 0 이면 진행으로 보지 않음)
  //  계획 일정이 없으면 판정하지 않음 (어느 상태의 건수에도 들어가지 않음)
  getTaskStatus(task, reportDateStr) {
    if (!this.planned(task)) return { code: "none", label: "일정 없음", cssClass: "tag-ready" };
    const aProg = parseFloat(task.aProg) || 0;
    const behind = -this.taskProgress(task).gap;   // 화면에 보이는 값의 차이 그대로 (45.3 − 40.3 = 5)
    if (aProg >= 100) return { code: "completed", label: "완료", cssClass: "tag-completed" };
    const over = !!(task.pEnd && reportDateStr && task.pEnd < reportDateStr);
    if ((behind > 0 && behind >= this.delayGap()) || over) return { code: "delayed", label: "지연", cssClass: "tag-delayed" };
    if (Metrics.taskStarted(task) || (task.pStart && reportDateStr && task.pStart <= reportDateStr)) return { code: "progress", label: "진행", cssClass: "tag-progress" };
    return { code: "ready", label: "진행전", cssClass: "tag-ready" };
  },
  // 판정한 상태를 데이터(task.status)에 저장 — 엑셀/DB/주간보고에서 동일 상태 사용
  applyStatus(data, reportDateStr) {
    (data || []).forEach(t => { t.status = this.getTaskStatus(t, reportDateStr).label; });
  },

  // ---- 하위 → 상위 합치기 · 몫 (일수 → 단계 가중치 → 서브시스템 가중치) ----
  // 반올림하기 전 진척률 (행 → { pProg, aProg }) — 위로 합칠 때는 이 값으로. 단계마다 반올림하면 막 시작한 긴 일정이 0% 로 깎임
  //  행에 적지 않아 저장 자료에 들어가지 않고, 행의 값이 그 뒤에 바뀌었으면 행의 값을 씀
  _raw: new WeakMap(),
  rawOf(t, k) {
    if (t.isLeaf && !this.planned(t)) return 0;   // 일정이 없는 Task 에 적힌 실적은 세지 않음
    const shown = t[k], v = (this._raw.get(t) || {})[k];
    return v !== undefined && this.roundProg(v) === shown ? v : parseFloat(shown) || 0;
  },
  // 행 → 그 서브시스템 안에서의 몫 (합 1, 반올림 전) — rollup 이 채움. 계산하지 않은 행은 undefined
  _part: new WeakMap(),
  partOf(t) { return this._part.get(t); },
  partSum(tasks) { return tasks.reduce((n, t) => n + (this.partOf(t) || 0), 0); },
  rollup(data) {
    const desc = this.descendants(data);
    const under = item => desc.get(String(item.id)) || [];
    this.markLeafNodes(data, desc);
    const { basis, holidays: holidaySet } = this.planBasis();
    const isAuto = this.weightMode() !== "MANUAL";

    // 1) 최하위(Leaf) 소요일수 · 점수 · 원점수(소요일수 × 점수) 선계산
    data.forEach(item => {
      const lvl = parseInt(item.level, 10) || 1;
      item._effDays = this.taskDays(item, basis, holidaySet);
      if (item.isLeaf) {
        const sc = isAuto ? this.scoreOf(item) : this.manualWOf(item);
        item._sumWeight = this.counted(item) ? Math.round(sc * 100) / 100 : 0;
        item._effRawW = isAuto ? (lvl <= 2 ? this.manualWOf(item) : Math.round(item._effDays * sc * 100) / 100) : this.manualWOf(item);
      } else {
        item._sumWeight = 0;
        item._effRawW = isAuto && lvl <= 2 ? this.manualWOf(item) : 0;
      }
    });

    // 2) 하위 → 상위 롤업 (일정 · 소요일수 · 가중치 점수 합계 · 실효 원점수 · 계획/실적 진척률)
    for (let lvl = 5; lvl >= 1; lvl--) {
      for (let i = 0; i < data.length; i++) {
        const item = data[i];
        if (item.level === lvl && !item.isLeaf) {
          const children = under(item).filter(d => d.level === lvl + 1);
          if (children.length > 0) {
            // 상위 일자 = 일정이 있는 하위의 가장 빠른 시작 · 가장 늦은 종료, 실제 종료는 모두 끝났을 때만. 가중치는 보지 않음. 하나도 없으면 빈칸
            const dated = children.filter(c => this.planned(c)), days = k => dated.map(c => c[k]).filter(Boolean).sort();
            item.pStart = days("pStart")[0] || "";
            item.pEnd = days("pEnd").pop() || "";
            item.aStart = days("aStart")[0] || "";
            item.aEnd = dated.every(c => c.aProg >= 100 && c.aEnd) ? days("aEnd").pop() || "" : "";
            const ws = this.splitShare(1, children);

            item._effDays = this.taskDays(item, basis, holidaySet);
            item._sumWeight = Math.round(children.reduce((a, c) => a + (parseFloat(c._sumWeight) || 0), 0) * 100) / 100;

            if (isAuto && lvl >= 3) {
              item._effRawW = Math.round(children.reduce((a, c) => a + (this.counted(c) ? this.wOf(c) : 0), 0) * 100) / 100;   // 모두 0(제외)이면 위에서도 0
            }
            const raw = {};
            ["pProg", "aProg"].forEach(k => { raw[k] = children.reduce((acc, c, idx) => acc + this.rawOf(c, k) * ws[idx], 0); });
            Object.keys(raw).forEach(k => { item[k] = this.roundProg(raw[k]); });
            this._raw.set(item, raw);
          }
        }
      }
    }

    // 3) 상위 → 하위 프로젝트 전체 기준 보정가중치(_adjPct, 소수점 2자리, 전체 프로젝트 합 = 100.00%)
    const roots = data.filter(d => (parseInt(d.level, 10) || 1) === 1);
    // 담당 서브시스템만 받은 사용자: 다른 서브시스템 요약(WbsRef)도 넣어 전체 합 100% 기준을 전체 자료와 같게
    const refRoots = typeof WbsRef !== "undefined" && typeof wbsData !== "undefined" && data === wbsData ? WbsRef.rows.filter(t => (parseInt(t.level, 10) || 1) === 1) : [];
    const rShares = this.rootShares(roots.concat(refRoots));
    const sysShare = new Map(), own = new Map();   // 서브시스템의 몫 · 그 안에서 L1 의 몫 — 몫 = 단계 안(일수) → 단계 가중치 → 서브시스템 가중치 (partOf)
    rShares.forEach((v, r) => { const k = String(r.system || "").trim(); sysShare.set(k, (sysShare.get(k) || 0) + v); });
    new Set(roots.map(r => r.system)).forEach(s => this.rootShares(roots.filter(r => r.system === s)).forEach((v, r) => own.set(r, v)));
    data.forEach(item => { item._adjPct = 0; this._part.set(item, 0); });
    own.forEach((v, r) => this._part.set(r, v));

    for (let lvl = 1; lvl <= 4; lvl++) {
      data.forEach(parent => {
        if ((parseInt(parent.level, 10) || 1) !== lvl || parent.isLeaf) return;
        const kids = under(parent).filter(d => (parseInt(d.level, 10) || 1) === lvl + 1);
        if (!kids.length) return;
        const parts = this.splitShare(this._part.get(parent) || 0, kids);
        kids.forEach((c, idx) => this._part.set(c, parts[idx]));
      });
    }
    data.forEach(item => {
      item._adjPct = Math.round((this._part.get(item) || 0) * (sysShare.get(String(item.system || "").trim()) || 0) * 10000) / 100;
    });

    if (typeof projectConfig !== "undefined" && projectConfig.reportDate) this.applyStatus(data, projectConfig.reportDate);
    if (typeof projectConfig !== "undefined" && projectConfig) Baseline.annotate(data, projectConfig, desc);
    return data;
  },
  // 전체 진척률에 넣지 않는 서브시스템: 사업관리(PMO) — 프로젝트 설정 progressMgmt 를 켜면 넣음 (기본 제외, 2026-12 사용자)
  //  PMO 만 볼 때(서브시스템 하나 조회)는 뺄 상대가 없으므로 그대로 계산
  leftOut(keys) {
    if (this._cfg().progressMgmt) return [];
    const out = keys.filter(k => this.isMgmtSystem(k));
    return out.length < keys.length ? out : [];
  },
  // 기준정보의 서브시스템 가중치 (없으면 0)
  sysWeight(sys) {
    const m = this._subs().find(s => s.name === sys || s.code === sys);
    const v = parseFloat(m && m.weight);
    return isNaN(v) ? 0 : Math.max(0, v);
  },
  // 보고서 · 표의 가중치 글자: 전체 진척률에서 뺀 서브시스템은 「제외」
  sysWeightText(sys) { return this.leftOut(this._subs().map(m => m.name)).includes(sys) ? "제외" : `${this.sysWeight(sys)}%`; },
  // 서브시스템마다 전체 안의 몫 (합 1) — 화면 · 기준선 · 보고서 · 메일의 전체 진척률이 모두 이것을 씀. 가중치가 모두 0 이면 같은 몫
  sysShares(keys, weightOf) {
    const out = this.leftOut(keys), ws = keys.map(k => out.includes(k) ? 0 : weightOf ? weightOf(k) : this.sysWeight(k));
    const tot = ws.reduce((a, b) => a + b, 0), n = keys.length - out.length;
    return keys.map((k, i) => tot > 0 ? ws[i] / tot : (out.includes(k) || !n ? 0 : 1 / n));
  },
  // L1 행마다 전체 안의 비중 (합 1) = 서브시스템 가중치 비율 × 그 서브시스템 안의 L1 가중치 비율
  rootShares(roots, weightOf) {
    const bySys = new Map();
    (roots || []).forEach(r => { const k = String(r.system || "").trim(); if (!bySys.has(k)) bySys.set(k, []); bySys.get(k).push(r); });
    const keys = [...bySys.keys()];
    const sw = this.sysShares(keys, weightOf);
    const out = new Map();
    keys.forEach((k, i) => {
      const rs = bySys.get(k), parts = this.splitShare(sw[i], rs);
      rs.forEach((r, j) => out.set(r, parts[j]));
    });
    return out;
  },

  // ---- 묶음의 진척률 — 화면 · 보고서는 여기서 받은 { plan, actual, rate, gap } 를 그리기만 함 ----
  // 계획 · 실적에서 달성률 · 차이까지 (숫자 · 「45.0%」 글자 모두). 달성률은 언제나 이 두 값으로 셈 (계획이 0 이면 null 「-」)
  progressOf(plan, actual) {
    const p = parseFloat(plan) || 0, a = parseFloat(actual) || 0;
    return { plan: p, actual: a, rate: Metrics.achv(p, a), gap: Math.round((a - p) * 10) / 10 };
  },
  // 반올림 전 값에서 — raw 는 이 결과를 다시 합치는 곳(소계 · 분야 합계)만 씀. 반올림한 값을 더하면 화면마다 0.1 씩 갈림
  _result(p, a) { return Object.assign(this.progressOf(this.roundProg(p), this.roundProg(a)), { raw: { p, a } }); },
  taskProgress(t) { return this.progressOf(t.pProg, t.aProg); },
  // 저장한 주간보고 · 보고서 자료(ReportExporter._collectMetrics 의 모양): 전체 한 줄 · 서브시스템 한 줄(late = 지연 Task 건수)
  totalProgress(m) { return this.progressOf(m.totalPlan, m.totalActual); },
  rowProgress(row) { return Object.assign(this.progressOf(row[6], row[7]), { late: parseInt(row[9], 10) || 0 }); },
  // 최상위 행 여러 개의 진척률. raw = 반올림 전 값 — 이 결과를 다시 더하는 곳(그룹 소계 · 보고서 전체)은 raw 로 (반올림한 값을 더하면 화면마다 0.1 씩 갈림)
  weightedProgress(roots, weightOf) {
    let p = 0, a = 0;
    this.rootShares(roots, weightOf).forEach((f, r) => { p += this.rawOf(r, "pProg") * f; a += this.rawOf(r, "aProg") * f; });
    return this._result(p, a);
  },
  // 서브시스템 하나의 진척률 — 최상위(L1) 행이 여러 개여도 모두 (화면 · 보고서가 모두 이것만, 첫 행만 읽지 않음). L1 은 번호를 매길 때 늘 생김
  sysProgress(sys, data) {
    let rows = (data || wbsData || []).filter(t => t && t.system === sys);
    if (!data && !rows.length) rows = this.refRows().filter(t => t.system === sys);   // 담당 밖 서브시스템은 서버가 보낸 요약 행으로
    return this.weightedProgress(rows.filter(t => (Number(t.level) || 1) === 1));
  },
  // 프로젝트 전체 공정률 (서브시스템 최상위 행 + 서버가 보낸 다른 서브시스템 요약 WbsRef) — 담당 서브시스템만 보는 사용자의 「전체」 한 줄
  //  서버가 다른 서브시스템의 숫자(_refLite — 일정 · 실적 · 가중치, 이름 없음)를 보냈으면 기준일로 다시 계산 (저장된 계획%는 그 서브시스템을 마지막 저장한 때 값)
  projectTotals() { return this.weightedProgress(this.projectRows().filter(t => (Number(t.level) || 1) === 1)); },
  // 프로젝트 전체 행 = 받은 WBS + 다른 서브시스템 요약 — 「전체」를 셈하는 곳(진척률 · S-커브 · 보고서)은 모두 이것으로.
  //  요약 행은 따로 계산해 이어 붙임 (그 사이 서브시스템 순서가 바뀌면 번호가 겹쳐, 섞어 계산하면 남의 하위 Task 가 붙음)
  projectRows() {
    const mine = (typeof wbsData !== "undefined" && wbsData || []).filter(Boolean), refs = this.refRows();
    return refs.length ? mine.concat(refs) : mine;
  },
  _refs: null,
  clearRefs() { this._refs = null; },
  refRows() {
    const src = typeof WbsRef !== "undefined" ? WbsRef.rows : [];
    if (!src.length) return src;
    const rep = (typeof projectConfig !== "undefined" && projectConfig.reportDate) || "";
    if (this._refs && this._refs.src === src && this._refs.rep === rep) return this._refs.rows;
    const have = new Set((wbsData || []).map(t => t && t.system)), rows = src.filter(t => t && !have.has(t.system)).map(t => Object.assign({}, t));
    if (rows.some(t => t._refLite)) {
      this.markLeafNodes(rows);
      this.calculatePlanProgress(rows, rep);
      this.rollup(rows);
    }
    this._refs = { src, rep, rows };
    return rows;
  },
  // 최하위 Task 묶음의 가중 평균 계획 · 실적 — 단계별 · 요구사항별 진척, 기준선 공통. 가중치 = WBS 와 같은 몫 (partOf: 일수 → 단계 → 서브시스템)
  //  몫이 모두 0(제외한 Task 만)이거나 아직 계산하지 않은 행이면 그 묶음 안의 가중치로
  leafProgress(tasks) {
    const sys = [...new Set(tasks.map(t => t.system))], ss = sys.length > 1 ? this.sysShares(sys) : [1];
    const part = tasks.map(t => { const v = this.partOf(t); return v === undefined ? NaN : v * ss[sys.indexOf(t.system)]; });
    const ws = part.every(w => w >= 0) && part.some(w => w > 0) ? part : this.childWeights(tasks), all = ws.reduce((a, x) => a + x, 0);
    const avg = k => all ? tasks.reduce((s, t, i) => s + this.rawOf(t, k) * ws[i], 0) / all : 0;
    return this._result(avg("pProg"), avg("aProg"));
  },
  // 서브시스템별 진척률을 하나로 합침 (그룹 합계 · 분야 합계) — [{ sys, raw: { p, a }, part }], part = 그 서브시스템 안에서 이 묶음의 몫(단계 소계, 없으면 전부)
  //  아직 시작 전인 서브시스템도 넣음 (배너와 같은 값, 2026-12-31 사용자)
  mixProgress(list) {
    const ss = this.sysShares(list.map(x => x.sys)), ws = list.map((x, i) => ss[i] * (x.part === undefined ? 1 : x.part)), all = ws.reduce((a, x) => a + x, 0);
    const avg = k => all ? list.reduce((s, x, i) => s + x.raw[k] * ws[i], 0) / all : 0;
    return this._result(avg("p"), avg("a"));
  },

  // ---- 날짜 시점의 계획 · 실적 (S-커브 — 화면 · 주간보고 · PPT · 종합보고서 공통) ----
  // tops: Map(행 → 전체 안 비중) → Map(최하위 행 → 비중), 가중치 비율로 아래로 나눔 (splitShare)
  leafShares(tops, rows) {
    const data = rows || wbsData, out = new Map();
    const walk = (i, share) => {
      const kids = WbsWeight.childIdx(data, i);
      if (!kids.length) { out.set(data[i], (out.get(data[i]) || 0) + share); return; }
      const parts = this.splitShare(share, kids.map(j => data[j]));
      kids.forEach((j, k) => walk(j, parts[k]));
    };
    tops.forEach((share, row) => { const i = data.indexOf(row); if (i !== -1) walk(i, share); });
    return out;
  },
  // 프로젝트 전체 S-커브 점: 날짜마다 계획 · 실적(기준일까지) — 대시보드 S-커브와 같은 계산 (보고서 장표용)
  //  sys 를 주면 그 서브시스템만의 곡선 (전체 곡선을 줄이거나 늘려 그리지 않음 — 일정 모양이 서브시스템마다 다름)
  //  est = 주별 기록이 없어 실제 시작 · 종료일로 추정한 실적 (화면 · PPT 가 점선으로)
  curve(dates, rep, sys) {
    const all = this.projectRows(), data = sys ? all.filter(t => t.system === sys) : all;
    const leaves = this.leafShares(this.rootShares(data.filter(t => t && (Number(t.level) || 1) === 1)), data);
    const ds = dates || [], plan = this.planSums(leaves, ds), act = this.actualSums(leaves, ds.map(d => d <= rep ? d : null), rep);
    const r2 = v => Math.round(v * 100) / 100;   // 정수로 줄이지 않음 — 초반 주의 달성률(실적 ÷ 계획)이 크게 틀어짐
    return ds.map((d, i) => ({ date: d, plan: r2(plan[i]), actual: d <= rep ? r2(act.sums[i]) : null, est: act.est[i] }));
  },
  // 날짜마다 계획 · 실적 합 (최하위 Task 진척률 × 비중) — 같은 셈은 한 번만 (S-커브는 주차 × 최하위 Task,
  //  대형 2년 · 3천 줄에서 0.4초 걸리던 곳). isos 의 null 은 0
  //  계획: 배너 · WBS 와 같은 계산 (this.planRaw — 시작일도 하루, 산정 기준 · 휴일 반영)
  //  실적: 실적완료일 이후 = 지금 실적, 실적시작 전 = 0, 그 사이 = 실적시작일 ~ 실적완료일(없으면 기준일) 동안 고르게 올라간 것으로 봄 (일수는 계획과 같은 셈법)
  planSums(leaves, isos) {
    const { basis, holidays } = this.planBasis(), byDates = new Map();   // 일정이 같은 Task 는 비중을 모아 한 번만 셈
    leaves.forEach((s, t) => {
      if (!t.pStart || !t.pEnd) return;
      const k = `${t.pStart}|${t.pEnd}`, g = byDates.get(k);
      if (g) g.share += s; else byDates.set(k, { pStart: t.pStart, pEnd: t.pEnd, share: s });
    });
    const rows = [...byDates.values()];
    return isos.map(iso => (iso ? rows.reduce((sum, g) => sum + this.planRaw(g, iso, basis, holidays) * g.share, 0) : 0));
  },
  //  주별 실적을 기록하기 시작한 뒤의 지난 주는 그 주에 등록한 값 (WeekActual) — 되짚은(추정) 값은 기록을 시작하기 전의 주에만
  //  → { sums, est: 그날의 값에 추정이 섞였나 }
  actualSums(leaves, isos, rep) {
    const { basis, holidays } = this.planBasis(), bySpan = new Map(), sums = isos.map(() => 0), rec = this._recorded(rep);
    const ends = rec ? isos.map(iso => (iso ? WeekView.weekEnd(iso) : "")) : [];   // 그날이 든 주
    leaves.forEach((s, t) => {
      if (!this.planned(t)) return;
      const from = rec && rec.begun[String(t.system || "")];
      let a = parseFloat(t.aProg) || 0, to = rep, until = "";
      if (from && from <= rec.last) {
        const chain = rec.chain(t);
        ends.forEach((w, i) => { if (w && w >= from) sums[i] += s * (w > rec.last ? a : WeekActual.at(rec.index, chain, w)); });
        a = WeekActual.at(rec.index, chain, from); to = until = from;
      }
      if (!a) return;
      const as = t.aStart || "", end = t.aEnd && t.aEnd < to ? t.aEnd : to, k = `${as}|${end}|${until}`, g = bySpan.get(k);
      if (g) g.sum += a * s; else bySpan.set(k, { pStart: as, pEnd: end, until, sum: a * s });
    });
    const rows = [...bySpan.values()], est = isos.map(() => false);
    isos.forEach((iso, i) => rows.forEach(g => {
      if (!iso || (g.until && ends[i] >= g.until)) return;
      const v = !rep || iso >= g.pEnd ? g.sum : g.sum * this.planRaw(g, iso, basis, holidays) / 100;
      sums[i] += v;
      if (v > 0 && rep && iso < rep) est[i] = true;
    }));
    return { sums, est };
  },
  // 주별 기록: 기록을 시작한 주 · 기록으로 볼 마지막 주(이번 주는 화면의 값으로 봄) · Task 의 위 Task 키
  _recorded(rep) {
    if (typeof WeekView === "undefined" || !WeekView.rows().length || !rep) return null;
    const now = WeekView.thisWeek(), at = WeekView.weekEnd(rep), last = at < now ? at : DayUtil.addDays(now, -7), byId = new Map();
    this.projectRows().forEach(t => byId.set(`${t.system}|${t.id}`, t));
    return {
      begun: WeekView.starts(), last, index: WeekActual.index(WeekView.rows()),
      chain(t) {
        const out = [WeekActual.key(t)], id = String(t.id || "");
        for (let at = id.lastIndexOf("."); at > 0; at = id.lastIndexOf(".", at - 1)) { const up = byId.get(`${t.system}|${id.slice(0, at)}`); if (up) out.push(WeekActual.key(up)); }
        return out;
      }
    };
  },
}));

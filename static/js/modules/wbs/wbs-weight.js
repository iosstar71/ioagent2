// =============================================================================
// WBS 가중치 (WbsWeight)
// -----------------------------------------------------------------------------
//  규칙
//   - 서브시스템마다 100 기준: 그 서브시스템의 L1 가중치 합 = 100
//   - 상위 Task 가중치 = 바로 아래 하위 Task 가중치의 합 (하위는 상위 점수를 나눠 가짐)
//   - 소수점 1자리까지 (예: 33.3 / 33.3 / 33.4)
//   - 프로젝트 전체 계획 · 실적 = 서브시스템별 진척률 × 기준정보의 서브시스템 가중치 (WBSEngine.weightedProgress)
//  동작
//   - 상위 가중치를 바꾸면 하위 전체를 같은 비율로 자동 조정 (하위가 모두 0 이면 계획 기간 비율로)
//   - 하위 합이 상위와 다르면 그 하위 묶음의 가중치 칸을 모두 경고색으로 표시 (자료에서 매번 계산하므로
//     저장 · 다시 조회해도 고칠 때까지 계속 표시). 저장할 때 경고 알림 후 저장
//   - [⚖️ 가중치 오류 보정]: 경고가 난 묶음만 하위 가중치를 계획 기간(일수) 비율로 다시 나눔
//     (그 아래 단계는 같은 비율로 따라 조정)
// =============================================================================
var WbsWeight = {
  ROOT_TOTAL: 100,
  EPS: 0.05,

  r1(v) { const n = Math.round((parseFloat(v) || 0) * 10) / 10; return Object.is(n, -0) ? 0 : n; },
  wOf(t) { const v = parseFloat(t && t.weight); return isNaN(v) ? 0 : v; },
  _sys(t) { return String((t && t.system) || "").trim(); },

  // 바로 아래 하위 행 번호 (표 순서 기준: 같은 서브시스템, 레벨이 한 단계 깊은 행)
  childIdx(data, i) {
    const p = data[i], out = [];
    if (!p) return out;
    const lv = p.level || 1, sys = this._sys(p);
    for (let j = i + 1; j < data.length; j++) {
      const t = data[j];
      if (this._sys(t) !== sys || (t.level || 1) <= lv) break;
      if ((t.level || 1) === lv + 1) out.push(j);
    }
    return out;
  },

  // 검사 묶음: 서브시스템별 L1 묶음(목표 100) + 하위가 있는 행마다 바로 아래 묶음(목표 = 그 행 가중치)
  groups(data) {
    const out = [];
    const roots = new Map();
    data.forEach((t, i) => {
      if ((t.level || 1) === 1) {
        const s = this._sys(t);
        if (!roots.has(s)) roots.set(s, []);
        roots.get(s).push(i);
      }
    });
    roots.forEach((idxs, sys) => out.push({ parent: -1, sys, level: 1, kids: idxs, target: this.ROOT_TOTAL }));
    data.forEach((t, i) => {
      const kids = this.childIdx(data, i);
      const isAutoW = WBSEngine.weightMode && WBSEngine.weightMode() !== "MANUAL";
      if ((!isAutoW || (t.level || 1) === 1) && kids.length) out.push({ parent: i, sys: this._sys(t), level: (t.level || 1) + 1, kids, target: this.wOf(t) });
    });
    return out;
  },
  _sum(data, idxs) { return this.r1(idxs.reduce((a, j) => a + this.wOf(data[j]), 0)); },
  _bad(data, g) { return Math.abs(this._sum(data, g.kids) - this.r1(g.target)) > this.EPS; },

  // 경고 목록: { rows: Set(행 객체), groups: [{ parent, kids, target, sum }] }
  check(data) {
    data = data || wbsData || [];
    const rows = new Set(), bad = [];
    this.groups(data).forEach(g => {
      if (!this._bad(data, g)) return;
      g.kids.forEach(j => rows.add(data[j]));
      bad.push(Object.assign({}, g, { sum: this._sum(data, g.kids) }));
    });
    return { rows, groups: bad };
  },
  // 표에 쓰는 행별 경고 문구 (Map 행 → 문구)
  warnMap(data) {
    data = data || wbsData || [];
    const m = new Map();
    this.check(data).groups.forEach(g => {
      const p = g.parent >= 0 ? data[g.parent] : null;
      const msg = p ? `⚠️ 가중치 오류: [${p.id} ${p.name || ""}] 하위 합 ${g.sum} ≠ 상위 ${this.r1(g.target)}`
                    : `⚠️ 가중치 오류: [${g.sys}] L1 합 ${g.sum} ≠ ${this.ROOT_TOTAL}`;
      g.kids.forEach(j => m.set(data[j], msg));
    });
    [this.phaseIssues(data), WBSEngine.scoreIssues(data)].forEach(x => x.forEach((list, t) => m.set(t, (m.has(t) ? m.get(t) + " · " : "") + this.issueText(list))));
    return m;
  },
  // 단계(L1 · L2) 가중치 점검 (자동 모드 — 수동 모드는 위의 합 검사) → Map(행 → 목록)
  phaseIssues(data) {
    if (WBSEngine.weightMode() === "MANUAL") return new Map();
    return WBSEngine.phaseWeightIssues(data || wbsData || [], sys => WBSEngine.phasesOfSystem(sys));
  },
  issueText(list) {
    return (list || []).map(x => x.k === "zero" ? I18N.t("⚠️ 가중치 0 — 이 단계는 진척 계산에서 빠지고 다른 단계가 몫을 가져갑니다")
      : x.k === "allZero" ? I18N.t("⚠️ 단계 가중치가 모두 0 — 계획 기간 비율로 나눕니다")
      : x.k === "big" ? I18N.tf("⚠️ 다른 단계보다 {n}배 큼", { n: x.n })
      : x.k === "type" ? I18N.tf("⚠️ 유형 설정의 단계 가중치({n})와 다름 — [⚖️ 가중치 맞추기]로 맞춤", { n: x.w })
      : x.k === "share" ? I18N.t("⚠️ 합이 100 — 비율(%)로 보임 (Task 가중치는 소요일수에 곱하는 값)")
      : x.k === "days" ? I18N.t("⚠️ 소요일수와 같음 — 일수가 두 번 곱해짐")
      : x.k === "bigScore" ? I18N.tf("⚠️ 다른 Task 보다 {n}배 큼", { n: x.n })
      : I18N.tf("⚠️ 단계 {n}개 — 서브시스템 유형의 단계는 {m}개", { n: x.n, m: x.m })).join(" · ");
  },
  // 새 단계(L1 · L2) 행의 가중치: 같은 서브시스템 · 같은 레벨 형제의 평균 (없으면 1)
  phaseDefault(data, row) {
    const sib = (data || []).filter(t => t && t !== row && this._sys(t) === this._sys(row) && (t.level || 1) === (row.level || 1)).map(t => this.wOf(t)).filter(w => w > 0);
    return sib.length ? this.r1(sib.reduce((a, b) => a + b, 0) / sib.length) : 1;
  },
  // 자동 모드의 L1 가중치 입력 (한 서브시스템에 L1 이 여럿일 때의 비율). 빈 칸 = 1. 단계(L2)는 유형 설정에서만 정함
  setPhase(idx, value) {
    const row = wbsData[idx];
    if (!row || !Permission.canEditUpper(row.level)) return;
    if (WBSEngine.weightMode() === "MANUAL") return this.set(idx, value);
    if (row.level !== 1) return showToast(this.phaseTip(), "warning");
    const raw = String(value === undefined || value === null ? "" : value).trim();
    row.weight = raw === "" ? 1 : this.r1(Math.max(0, parseFloat(raw) || 0));
    rebuildAll();
    showToast(I18N.tf("⚖️ [{id}] 단계 가중치 {w} · 보정가중치 {adj}%", { id: row.id, w: row.weight, adj: (row._adjPct || 0).toFixed(2) }));
  },
  phaseTip() { return I18N.t("단계 가중치는 [프로젝트 설정 › 서브시스템]의 유형에서 정합니다 (엑셀 업로드 · [⚖️ 가중치 맞추기] 때 WBS 에 반영)"); },
  // 단계(L2)가 생기거나 연결 · 유형이 바뀌는 모든 길(엑셀 올리기 · 붙여넣기 · 양식 · 이동 · 매핑 · 유형 바꾸기 · 가중치 맞추기)이 부르는 한 곳:
  //  표준 단계 연결 → 단계 가중치 = 유형 설정 값. 고칠 수 없는 서브시스템(담당 밖 · 체크아웃 안 함)은 그대로. 돌려줌: 가중치가 바뀐 단계 수
  linkPhases(systems, data) {
    const rows = data || wbsData;
    WBSEngine.fillPhaseKeys(rows);
    if (WBSEngine.weightMode() === "MANUAL") return 0;
    const list = systems && systems.length ? systems : [...new Set(rows.map(t => t.system))];
    const n = list.filter(s => s && Permission.canEditPlan({ system: s }) && MergeTable.holds(s)).reduce((a, s) => a + WBSEngine.applyPhaseWeights(rows, s), 0);
    if (n && !data) showToast(I18N.tf("⚖️ 단계 가중치 {n}건을 프로젝트 설정의 유형 값으로 맞췄습니다.", { n }));
    return n;
  },
  // 유형 설정의 단계 가중치를 고친 뒤: WBS 와 달라졌으면 알림 (진척률은 [가중치 맞추기] · 엑셀 업로드 때 바뀜)
  typeWeightChanged() {
    const n = [...this.phaseIssues(wbsData).values()].filter(l => l.some(x => x.k === "type")).length;
    if (n) showToast(I18N.tf("⚖️ WBS 의 단계 가중치 {n}건이 설정과 다릅니다. [WBS › ⚖️ 가중치 맞추기]를 누르면 진척률에 반영됩니다.", { n }), "warning");
  },
  // [⚖️ 가중치 맞추기] 버튼: 창만 엶 — 무엇이 바뀌는지 먼저 보이고, [N건 맞추기]를 눌러야 바뀜
  tidy() {
    if (WBSEngine.weightMode() === "MANUAL") return this.runFix();
    this.openTools();
  },
  // 창이 다루는 서브시스템 = 맨 위 조회 범위 · WBS 화면 필터 안
  _scope() {
    const d = wbsVal("wbsDomainFilter", "ALL"), f = wbsVal("wbsSubsystemFilter", "ALL");
    const systems = [...new Set((wbsData || []).map(t => String(t.system || "").trim()))].filter(s => s && Scope.match(s, d, f));
    const label = f !== "ALL" ? I18N.tf("[{s}] 서브시스템", { s: f }) : Scope.isAll() && d === "ALL" ? I18N.t("전체 서브시스템") : I18N.tf("서브시스템 {n}개", { n: systems.length });
    return { systems, label, has: s => systems.includes(String(s || "").trim()) };
  },
  // 맞출 단계 (고칠 수 있는 서브시스템) · 맞출 수 없는 단계 (담당 밖 · 체크아웃 안 함)
  matchPlan(systems) {
    const plan = [], blocked = [];
    (systems || []).forEach(s => { const p = WBSEngine.phaseWeightPlan(wbsData, s); (Permission.canEditPlan({ system: s }) && MergeTable.holds(s) ? plan : blocked).push(...p); });
    return { plan, blocked };
  },
  // [N건 맞추기]
  matchPhases(systems) {
    const n = this.linkPhases(systems);
    if (n) rebuildAll();
    return n;
  },
  count(data) { return this.check(data).groups.length; },

  // 계획 기간(일수) 비율로 target 을 나눔 (소수점 1자리, 끝수는 가장 큰 행에)
  _days(t) {
    if (!t.pStart || !t.pEnd) return 0;
    const d = (new Date(t.pEnd).getTime() - new Date(t.pStart).getTime()) / 86400000 + 1;
    return isNaN(d) ? 0 : Math.max(0, d);
  },
  _split(target, basis) {
    const n = basis.length;
    if (!n) return [];
    let tot = basis.reduce((a, b) => a + b, 0);
    if (tot <= 0) { basis = basis.map(() => 1); tot = n; }
    const vals = basis.map(b => this.r1(target * b / tot));
    const diff = this.r1(this.r1(target) - this.r1(vals.reduce((a, b) => a + b, 0)));
    if (diff) {
      let k = 0;
      vals.forEach((v, i) => { if (v > vals[k]) k = i; });
      vals[k] = this.r1(vals[k] + diff);
    }
    return vals;
  },
  byDate(data, idxs, target) {
    const vals = this._split(target, idxs.map(j => this._days(data[j])));
    idxs.forEach((j, i) => { data[j].weight = vals[i]; });
  },
  // 하위 전체를 상위 가중치에 맞춰 같은 비율로 (하위가 모두 0 이면 기간 비율로) — 아래 단계까지 이어서
  cascade(data, i) {
    const kids = this.childIdx(data, i);
    if (!kids.length) return 0;
    const target = this.wOf(data[i]);
    const cur = kids.map(j => this.wOf(data[j]));
    const vals = cur.some(v => v > 0) ? this._split(target, cur) : this._split(target, kids.map(j => this._days(data[j])));
    let n = 0;
    kids.forEach((j, k) => { if (this.wOf(data[j]) !== vals[k]) n++; data[j].weight = vals[k]; n += this.cascade(data, j); });
    return n;
  },

  _may(row) {
    const ok = Permission.canEditPlan(row) && Permission.canEditUpper(row.level);
    if (!ok) showToast(I18N.t("⛔ 이 Task 의 가중치를 고칠 권한이 없습니다."), "warning");
    return ok;
  },

  // 최하위 Task 숫자 가중치 점수 입력 (상위 Task는 자동 합계, 보정가중치 0.00% 자동 재계산)
  setScore(idx, val) {
    const row = wbsData[idx];
    if (!row) return;
    if (!this._may(row)) return;
    const raw = String(val === undefined || val === null ? "" : val).trim();
    const v = raw === "" ? 1 : Math.max(0, Math.round((parseFloat(raw) || 0) * 100) / 100);
    row.weightScore = v;
    rebuildAll();
    const adj = typeof row._adjPct === "number" ? row._adjPct.toFixed(2) : "0.00";
    showToast(`⚖️ [${row.id}] 가중치 ${v.toFixed(2)} · 보정가중치 ${adj}%`);
  },

  // 표 · 상세 패널에서 가중치 입력
  set(idx, value) {
    const row = wbsData[idx];
    if (!row) return;
    if (!this._may(row)) return;
    const v = this.r1(Math.max(0, parseFloat(value) || 0));
    row.weight = v;
    const n = this.childIdx(wbsData, idx).length ? this.cascade(wbsData, idx) : 0;
    rebuildAll();
    if (n) showToast(`⚖️ [${row.id}] 가중치 ${v} — 하위 Task ${n}건을 같은 비율로 자동 조정했습니다.`);
  },
  // 경고가 있으면 알림 (입력 · 저장 때)
  notify(prefix) {
    const c = this.count();
    if (c) showToast(`${prefix || ""}⚠️ 가중치 오류 ${c}건: 하위 가중치 합이 상위와 다릅니다 (경고색 칸). 직접 고치거나 [⚖️ 가중치 맞추기]을 누르세요.`);
    return c;
  },

  // 새 행 기본 가중치: 첫 하위면 상위 가중치 전부, 아니면 형제 평균 (합이 달라져 경고 → 사용자가 조정)
  newWeight(data, parentIdx, siblingIdxs) {
    if (!siblingIdxs || !siblingIdxs.length) return parentIdx >= 0 ? this.wOf(data[parentIdx]) : this.ROOT_TOTAL;
    return this.r1(siblingIdxs.reduce((a, j) => a + this.wOf(data[j]), 0) / siblingIdxs.length);
  },
  parentIdx(data, i) {
    const lv = (data[i] && data[i].level) || 1, sys = this._sys(data[i]);
    for (let j = i - 1; j >= 0; j--) {
      if (this._sys(data[j]) !== sys) return -1;
      if ((data[j].level || 1) < lv) return j;
    }
    return -1;
  },

  // [⚖️ 가중치 오류 보정] 경고 묶음만: 위 단계부터 차례로 — 경고 묶음은 기간 비율로 다시 나누고,
  // 그 때문에 바뀐 행의 아래 단계는 같은 비율로 따라 조정 (원래 맞던 아래 묶음의 비율은 유지)
  fix(sysFilter) {
    const data = wbsData;
    const inScope = t => !sysFilter || sysFilter === "ALL" || this._sys(t) === sysFilter;
    let fixed = 0;
    const changed = new Set();
    for (let lv = 1; lv <= 5; lv++) {
      this.groups(data).filter(g => g.level === lv && g.kids.length && inScope(data[g.kids[0]])).forEach(g => {
        const parentChanged = g.parent >= 0 && changed.has(data[g.parent]);
        if (!this._bad(data, g)) return;
        const before = g.kids.map(j => this.wOf(data[j]));
        if (parentChanged && before.some(v => v > 0) && !this._wasBad(g)) {
          const vals = this._split(g.target, before);
          g.kids.forEach((j, k) => { data[j].weight = vals[k]; });
        } else {
          this.byDate(data, g.kids, g.target);
          fixed++;
        }
        g.kids.forEach((j, k) => { if (this.wOf(data[j]) !== before[k]) changed.add(data[j]); });
      });
    }
    this._badBefore = null;
    return fixed;
  },
  _wasBad(g) { return this._badBefore ? this._badBefore.has(g.parent) : false; },
  runFix() {
    const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById("wbsSubsystemFilter"));
    const sys = sel ? sel.value : "ALL";
    const before = this.check(wbsData).groups.filter(g => !sys || sys === "ALL" || g.sys === sys);
    if (!before.length) return showToast(`✅ ${sys === "ALL" ? "" : `[${sys}] `}가중치 오류가 없습니다.`);
    this._badBefore = new Set(before.map(g => g.parent));
    const n = this.fix(sys);
    rebuildAll();
    const left = this.check(wbsData).groups.filter(g => !sys || sys === "ALL" || g.sys === sys).length;
    showToast(`⚖️ 가중치 오류 ${n}건을 계획 기간 비율로 다시 나눴습니다 (소수점 1자리).${left ? ` 남은 오류 ${left}건` : " 오류 없음"}`);
  },

  // ---- S-커브용: 최하위 Task 비중 · 날짜 시점의 계획 · 실적 ----
  // tops: Map(행 → 전체 안 비중) → Map(최하위 행 → 비중), 가중치 비율로 아래로 나눔 (모두 0 이면 같은 비율)
  leafShares(tops, rows) {
    const data = rows || wbsData, out = new Map();
    const walk = (i, share) => {
      const kids = this.childIdx(data, i);
      if (!kids.length) { out.set(data[i], (out.get(data[i]) || 0) + share); return; }
      const ws = WBSEngine.childWeights(kids.map(j => data[j])), tot = ws.reduce((a, b) => a + b, 0);
      kids.forEach((j, k) => walk(j, share * (tot > 0 ? ws[k] / tot : 1 / kids.length)));
    };
    tops.forEach((share, row) => { const i = data.indexOf(row); if (i !== -1) walk(i, share); });
    return out;
  },
  // 프로젝트 전체 S-커브 점: 날짜마다 계획 · 실적(기준일까지) — 대시보드 S-커브와 같은 계산 (보고서 장표용)
  //  sys 를 주면 그 서브시스템만의 곡선 (전체 곡선을 줄이거나 늘려 그리지 않음 — 일정 모양이 서브시스템마다 다름)
  curve(dates, rep, sys) {
    const own = sys ? wbsData.filter(t => t && t.system === sys) : wbsData;
    const data = own.length || !sys ? own : WbsRef.rows.filter(t => t && t.system === sys);   // 담당 밖 서브시스템은 서버가 보낸 요약 행으로
    const leaves = this.leafShares(WBSEngine.rootShares(data.filter(t => t && (Number(t.level) || 1) === 1)), data);
    const ds = dates || [], plan = this.planSums(leaves, ds), act = this.actualSums(leaves, ds.map(d => d <= rep ? d : null), rep);
    const r2 = v => Math.round(v * 100) / 100;   // 정수로 줄이지 않음 — 초반 주의 달성률(실적 ÷ 계획)이 크게 틀어짐
    return ds.map((d, i) => ({ date: d, plan: r2(plan[i]), actual: d <= rep ? r2(act[i]) : null }));
  },
  // 날짜마다 계획 · 실적 합 (최하위 Task 진척률 × 비중) — 같은 셈은 한 번만 (S-커브는 주차 × 최하위 Task,
  //  대형 2년 · 3천 줄에서 0.4초 걸리던 곳). isos 의 null 은 0
  //  계획: 배너 · WBS 와 같은 계산 (WBSEngine.planRaw — 시작일도 하루, 산정 기준 · 휴일 반영)
  //  실적: 실적완료일 이후 = 지금 실적, 실적시작 전 = 0, 그 사이 = 실적시작일 ~ 실적완료일(없으면 기준일) 동안 고르게 올라간 것으로 봄
  planSums(leaves, isos) {
    const { basis, holidays } = WBSEngine.planBasis(), byDates = new Map();   // 일정이 같은 Task 는 비중을 모아 한 번만 셈
    leaves.forEach((s, t) => {
      if (!t.pStart || !t.pEnd) return;
      const k = `${t.pStart}|${t.pEnd}`, g = byDates.get(k);
      if (g) g.share += s; else byDates.set(k, { pStart: t.pStart, pEnd: t.pEnd, share: s });
    });
    const rows = [...byDates.values()];
    return isos.map(iso => (iso ? rows.reduce((sum, g) => sum + WBSEngine.planRaw(g, iso, basis, holidays) * g.share, 0) : 0));
  },
  actualSums(leaves, isos, rep) {
    const L = [];
    leaves.forEach((s, t) => {
      const a = parseFloat(t.aProg) || 0;
      if (!a) return;
      const endIso = t.aEnd && t.aEnd < rep ? t.aEnd : rep;
      L.push([s, a, t.aStart || "", t.aEnd || "", t.aStart ? this._d(t.aStart) : 0, rep ? this._d(endIso) : 0]);
    });
    return isos.map(iso => {
      if (!iso) return 0;
      const x = this._d(iso);
      let sum = 0;
      for (const [s, a, as, ae, s0, e0] of L) {
        let v;
        if (!rep || iso >= rep || (ae && ae <= iso)) v = a;
        else if (!as || as > iso) v = 0;
        else { const tot = (e0 - s0) / 86400000 + 1, el = (x - s0) / 86400000 + 1; v = tot > 0 ? Math.min(a, a * el / tot) : a; }
        sum += v * s;
      }
      return sum;
    });
  },
  /** @returns {number} 그날 0시의 밀리초 (날짜끼리 빼서 일수를 셈) */
  //  S-커브는 주차 × 최하위 Task 마다 부르므로(대형 10만 번 넘게) 날짜 글 → 값을 기억 (날짜 종류는 몇천 개)
  _d(s) {
    const k = String(s).slice(0, 10);
    let v = this._dCache.get(k);
    if (v === undefined) { v = new Date(k + "T00:00:00").getTime(); if (this._dCache.size > 20000) this._dCache.clear(); this._dCache.set(k, v); }
    return v;
  },
  _dCache: new Map(),
  // ---- 예전 자료 전환 (한 번) ----
  //  예전에는 가중치가 형제끼리의 비율이었고 L1 가중치 = 서브시스템 가중치였음
  //  → 서브시스템마다 L1 = 100 으로 두고 아래로 같은 비율로 나눔 (비율이 그대로라 진척률은 바뀌지 않음)
  //  PM · 관리자(모든 서브시스템을 저장할 수 있는 사람)가 열 때 한 번, projectConfig.weightModel 로 표시
  MODEL: "sys100",
  migrate(data) {
    const bySys = new Map();
    data.forEach((t, i) => { if ((t.level || 1) === 1) { const k = this._sys(t); if (!bySys.has(k)) bySys.set(k, []); bySys.get(k).push(i); } });
    let n = 0;
    bySys.forEach(idxs => {
      const vals = this._split(this.ROOT_TOTAL, idxs.map(j => this.wOf(data[j])));
      idxs.forEach((j, k) => { data[j].weight = vals[k]; n += 1 + this.cascade(data, j); });
    });
    return n;
  },
  migrateIfNeeded() {
    if (!projectConfig || projectConfig.weightModel === this.MODEL) return false;
    if (!AuthManager.currentUser) return false;
    if (Permission.canEditAllSubsystems && !Permission.canEditAllSubsystems()) return false;
    const data = wbsData;
    const need = data.length > 0 && this.count(data) > 0;
    if (need) this.migrate(data);
    projectConfig.weightModel = this.MODEL;
    if (need) setTimeout(() => showToast("⚖️ WBS 가중치를 서브시스템 100 기준으로 바꿨습니다 (기존 비율 그대로라 진척률은 같음). 서브시스템 사이 비중은 [프로젝트 설정]의 서브시스템 가중치로 계산합니다."), 900);
    return true;
  },

  // 표 위 오류 건수 (가중치 칸을 접어도 보이도록) — 조회 범위 서브시스템만
  renderBadge(inScope) {
    const el = document.getElementById("wbsWeightErrChip");
    if (!el) return;
    const c = this.issueCount(inScope);
    el.style.display = c ? "inline-flex" : "none";
    el.textContent = `가중치 ${c}건`;
  },
  // 확인할 가중치 건수: 합이 다른 묶음(수동) · 단계 가중치 · Task 가중치
  issueCount(inScope) {
    const has = s => !inScope || inScope(s);
    return this.check(wbsData).groups.filter(g => has(g.sys)).length + [...this.phaseIssues(wbsData).keys(), ...WBSEngine.scoreIssues(wbsData).keys()].filter(t => has(this._sys(t))).length;
  },
  // [📐 다시 계산]: 번호 · 상위 일자 · 진척률 · 보정가중치. 가중치 값 자체는 바꾸지 않고, 확인할 것이 있으면 알림
  recalc() {
    rebuildAll();
    const sc = this._scope(), n = this.issueCount(s => sc.has(s));
    if (n) return showToast(I18N.tf("📐 다시 계산했습니다. 확인할 가중치가 {n}건 있습니다 — [⚖️ 가중치 맞추기]에서 바뀔 값을 보고 맞추세요.", { n }), "warning");
    showToast(I18N.t("📐 번호 · 상위 일자 · 진척률 · 보정가중치를 다시 계산했습니다."));
  },
  // 붙여넣기 · 엑셀 올리기 뒤: 이상해 보이는 Task 가중치가 있으면 알림
  scoreNotice(systems) {
    const n = [...WBSEngine.scoreIssues(wbsData).keys()].filter(t => !systems || systems.includes(this._sys(t))).length;
    if (n) showToast(I18N.tf("⚠️ 이상해 보이는 Task 가중치가 {n}건 있습니다 — [⚖️ 가중치 맞추기]에서 확인하세요.", { n }), "warning");
  },
  // Task 가중치 점검에 걸린 줄 → 고칠 수 있는 것은 1.00 으로 바꿀 목록
  scorePlan(sc) {
    const plan = [], blocked = [];
    WBSEngine.scoreIssues(wbsData).forEach((list, t) => { if (sc.has(t.system)) (Permission.canEditPlan(t) && MergeTable.holds(t.system) ? plan : blocked).push({ row: t, key: "weightScore", want: 1, now: WBSEngine.scoreOf(t), list }); });
    return { plan, blocked };
  },
  // [⚖️ 가중치 맞추기] 창 (자동 보정 모드 — 수동 모드는 runFix): 위 = 단계 가중치를 설정에 맞추기(바뀔 값 → 누르면 바뀜), 아래 접힘 = 단계 연결 · Task 가중치 도구
  openTools(minDays) {
    if (WBSEngine.weightMode() === "MANUAL") return this.runFix();
    const old = document.getElementById("wbsWeightToolsModal");
    if (old) old.remove();
    const threshold = Math.max(1, parseInt(minDays, 10) || 30), sc = this._scope();
    const modal = document.createElement("div");
    modal.id = "wbsWeightToolsModal";
    modal.className = "wwt-overlay";
    modal.innerHTML = `
      <div class="wwt-dialog" role="dialog" aria-modal="true">
        <div class="wwt-head"><b class="wwt-title">${escapeHtml(I18N.tf("⚖️ 가중치 맞추기 ({s})", { s: sc.label }))}</b><button type="button" class="btn btn-sm btn-ico" data-btn="close" data-wwt="close" title="닫기" aria-label="닫기">✕</button></div>
        <div class="wwt-body">${this._matchHtml(sc)}${this._scoreHtml(sc)}${this._mapHtml(sc)}${this._taskToolsHtml(sc, threshold)}</div>
      </div>`;
    document.body.appendChild(modal);
    ButtonStandard.apply(modal);
    I18N.translateTree(modal);
    const close = () => modal.remove();
    const done = msg => { close(); if (msg) showToast(msg); };
    const leaves = this._scopeLeaves(sc);
    const acts = {
      close,
      match: () => { const n = this.matchPhases(sc.systems); done(n ? "" : I18N.t("바꿀 단계 가중치가 없습니다.")); },
      score: () => { const list = this.scorePlan(sc).plan; list.forEach(x => { x.row.weightScore = x.want; }); rebuildAll(); done(I18N.tf("⚖️ Task 가중치 {n}건을 1.00으로 바꿨습니다.", { n: list.length })); this.openTools(threshold); },
      fill: () => { const n = this.fillMissingScores(leaves); done(I18N.tf("⚖️ 빈 가중치 {n}건을 1.00으로 채웠습니다.", { n })); },
      reset: () => openConfirmDialog(I18N.tf("{scope} 최하위 Task {n}건의 가중치를 모두 1.00으로 바꿉니다. 직접 정한 가중치가 사라집니다.", { scope: sc.label, n: leaves.length }), () => {
        leaves.forEach(c => { c.weightScore = 1; });
        rebuildAll();
        done(I18N.tf("↩️ {scope} 최하위 Task {n}건의 가중치를 1.00으로 바꿨습니다.", { scope: sc.label, n: leaves.length }));
      }, { ok: I18N.t("모두 1.00으로"), kind: "danger" }),
      long: () => this.openTools(parseInt(/** @type {any} */ (modal.querySelector("#wwtDaysThreshold"))?.value, 10) || 30),
      bulk: () => this._bulkLong(modal, threshold)
    };
    modal.onclick = e => {
      if (e.target === modal) return close();
      const b = /** @type {HTMLElement} */ (e.target).closest("[data-wwt]");
      const f = b && acts[b.getAttribute("data-wwt")];
      if (f) f();
    };
    const all = /** @type {any} */ (modal.querySelector("#wwtChkAll"));
    if (all) all.onchange = () => modal.querySelectorAll(".wwt-long-chk").forEach((/** @type {any} */ c) => { c.checked = all.checked; });
    modal.addEventListener("change", e => {
      const t = /** @type {HTMLInputElement} */ (e.target), i = t.getAttribute && t.getAttribute("data-wwt-idx");
      if (i !== null && i !== "") { this.setScore(parseInt(i, 10), t.value); this._keepOpen(modal, threshold); }
    });
  },
  _keepOpen(modal, threshold) {
    const open = modal.querySelector("details.wwt-tools[open]");
    this.openTools(threshold);
    if (open) document.querySelector("#wbsWeightToolsModal details.wwt-tools")?.setAttribute("open", "");
  },
  _scopeLeaves(sc) { return (wbsData || []).filter(r => r.isLeaf && (r.level || 1) > 2 && sc.has(r.system)); },
  // 위: 다른 단계 → 바뀔 값 · 전체 진척률 전/후 · 바뀌지 않는 것 · [N건 맞추기]
  _matchHtml(sc) {
    const esc = escapeHtml, { plan, blocked } = this.matchPlan(sc.systems), n = plan.length;
    let other = 0;
    this.phaseIssues(wbsData).forEach((l, t) => { if (sc.has(t.system) && l.some(x => x.k !== "type")) other++; });
    const rows = plan.map(x => `<tr><td class="u-tc" data-i18n-skip>${esc(x.sys)}</td><td data-i18n-skip>${esc(x.row.name)}</td>
      <td class="u-tr wbs-num-cell">${esc(x.now === undefined || x.now === "" ? "-" : x.now)}</td><td class="u-tc">→</td><td class="u-tr wbs-num-cell"><b>${esc(x.want)}</b></td></tr>`).join("");
    const loose = this._unlinked(sc).length;   // 유형의 단계와 연결되지 않은 줄은 비교할 값이 없음 → 「같다」고 하지 않음
    const same = blocked.length ? "" : loose ? `<span class="wwt-warn">${esc(I18N.tf("⚠️ 단계가 유형과 연결되지 않은 서브시스템 {n}개는 단계 가중치를 확인하지 못했습니다. 아래 「단계 연결」에서 맞추세요.", { n: loose }))}</span>`
      : `<span class="wwt-ok">${esc(I18N.t("✅ 단계 가중치가 모두 프로젝트 설정과 같습니다."))}</span>`;
    return `<div class="wwt-box">
      <div class="wwt-lead">${n ? esc(I18N.tf("WBS 의 단계 가중치 {n}건이 프로젝트 설정과 다릅니다.", { n })) : same}</div>
      ${n ? `<div class="wwt-scroll"><table class="matrix-table wwt-table"><thead><tr><th>서브시스템</th><th>단계</th><th>지금 값</th><th></th><th>바뀔 값</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${this._totalHtml(plan)}` : ""}
      ${blocked.length ? `<div class="wwt-note wwt-warn">${esc(I18N.tf("⛔ 담당 밖이거나 체크아웃하지 않은 서브시스템의 {n}건은 맞출 수 없습니다.", { n: blocked.length }))}</div>` : ""}
      ${other ? `<div class="wwt-note">${esc(I18N.tf("그 밖의 점검 {n}건(가중치 0 · 단계 수)은 WBS 표의 ⚠️ 표시에서 확인하세요.", { n: other }))}</div>` : ""}
      <div class="wwt-note">${esc(I18N.t("단계 가중치는 [프로젝트 설정 › 서브시스템]의 유형에서 정합니다. 바뀌지 않음: Task 이름 · 일정 · 실적 · Task 가중치"))}</div>
      <div class="wwt-foot">${n ? `<button type="button" class="btn btn-sm" data-btn="save" data-wwt="match">${esc(I18N.tf("{n}건 맞추기", { n }))}</button>` : ""}<button type="button" class="btn btn-sm" data-btn="cancel" data-wwt="close">닫기</button></div>
    </div>`;
  },
  _unlinked(sc) { return sc.systems.filter(s => wbsData.some(t => t.system === s && t.level === 2) && !WBSEngine.phaseMapState(s, wbsData).ok); },
  _totalHtml(plan) {
    const tot = WBSEngine.phasePlanTotals(wbsData, plan), fmt = v => `${v.toFixed(1)}%`;
    return `<div class="wwt-total">${escapeHtml(I18N.tf("전체 진척률 — 계획 {a} → {b} · 실적 {c} → {d}", { a: fmt(tot.before.plan), b: fmt(tot.after.plan), c: fmt(tot.before.actual), d: fmt(tot.after.actual) }))}</div>`;
  },
  // Task 가중치 점검: 엑셀에서 비율(%) · 일수 등이 잘못 들어온 줄 → 1.00 으로 (바뀔 진척률을 먼저 보임)
  _scoreHtml(sc) {
    const esc = escapeHtml, { plan, blocked } = this.scorePlan(sc), all = plan.concat(blocked), leaves = this._scopeLeaves(sc), n = plan.length;
    const zero = leaves.filter(t => WBSEngine.scoreOf(t) === 0).length;
    const rows = all.map(x => `<tr><td class="u-tc" data-i18n-skip>${esc(x.row.system)}</td><td data-i18n-skip>${esc(x.row.id)} ${esc(x.row.name)}</td>
      <td class="u-tr wbs-num-cell">${x.now.toFixed(2)}</td><td>${esc(this.issueText(x.list))}</td></tr>`).join("");
    return `<div class="wwt-box">
      <div class="wwt-lead">${all.length ? esc(I18N.tf("이상해 보이는 Task 가중치가 {n}건 있습니다.", { n: all.length })) : `<span class="wwt-ok">${esc(I18N.tf("✅ 최하위 Task {n}건의 가중치에서 이상한 값을 찾지 못했습니다.", { n: leaves.length }))}</span>`}</div>
      ${all.length ? `<div class="wwt-scroll"><table class="matrix-table wwt-table"><thead><tr><th>서브시스템</th><th>Task</th><th>지금 값</th><th>확인할 점</th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
      ${n ? this._totalHtml(plan) : ""}
      ${blocked.length ? `<div class="wwt-note wwt-warn">${esc(I18N.tf("⛔ 담당 밖이거나 체크아웃하지 않은 서브시스템의 {n}건은 맞출 수 없습니다.", { n: blocked.length }))}</div>` : ""}
      ${zero ? `<div class="wwt-note">${esc(I18N.tf("가중치 0 인 Task {n}건은 진척률 계산에서 빠집니다.", { n: zero }))}</div>` : ""}
      <div class="wwt-note">${esc(I18N.t("일부러 크게 정한 값이면 그대로 두세요. 하나씩 고치려면 WBS 표의 가중치 칸에서 고칩니다."))}</div>
      ${n ? `<div class="wwt-foot"><button type="button" class="btn btn-sm" data-btn="save" data-wwt="score">${esc(I18N.tf("{n}건 모두 1.00으로", { n }))}</button></div>` : ""}
    </div>`;
  },
  // 접힘: 단계 연결 (맞지 않는 서브시스템이 있으면 펼쳐 둠)
  _mapHtml(sc) {
    const bad = this._unlinked(sc).length;
    return `<details class="wwt-box"${bad ? " open" : ""}><summary><b>단계 연결 (L2 ↔ 유형의 표준 단계)</b> ${bad ? `<span class="wwt-bad">${escapeHtml(I18N.tf("맞지 않음 {n}", { n: bad }))}</span>` : `<span class="wwt-ok">${escapeHtml(I18N.t("문제 없음"))}</span>`}</summary>
      <div class="wwt-note">단계 가중치 · 단계 진척은 이 연결로 계산합니다. ⚠️ 표시는 연결이 맞지 않는 서브시스템 — 눌러서 고르세요.</div>
      <div class="wwt-actions">${WbsPhaseMap.summaryHtml(sc.systems)}</div></details>`;
  },
  // 접힘: Task 가중치 도구 (빈 칸 채우기 · 모두 1.00 · 긴 Task 점검)
  _taskToolsHtml(sc, threshold) {
    const esc = escapeHtml, data = wbsData || [], leaves = this._scopeLeaves(sc);
    const missing = leaves.filter(r => r.weightScore === undefined || r.weightScore === null || r.weightScore === "").length;
    const longTasks = leaves.filter(r => (r._effDays || 0) >= threshold).sort((a, b) => (b._effDays || 0) - (a._effDays || 0));
    const longRows = longTasks.length ? longTasks.map(t => `<tr>
        <td class="u-tc"><input type="checkbox" class="wwt-long-chk" data-wwt-chk="${data.indexOf(t)}" checked></td>
        <td class="u-tc"><b data-i18n-skip>${esc(t.system)}</b></td><td class="u-tc"><code>${esc(t.id)}</code></td><td data-i18n-skip>${esc(t.name)}</td>
        <td class="u-tr wbs-num-cell">${t._effDays || 1}</td>
        <td class="u-tr wbs-num-cell"><input type="number" min="0" step="0.25" value="${WBSEngine.scoreOf(t).toFixed(2)}" data-wwt-idx="${data.indexOf(t)}" class="wbs-in-w wbs-in-score"></td>
        <td class="u-tr wbs-num-cell">${(t._adjPct || 0).toFixed(2)}%</td></tr>`).join("")
      : `<tr><td colspan="7" class="u-tc u-c-muted">${esc(I18N.tf("{n}일 이상인 장기 최하위 Task가 없습니다.", { n: threshold }))}</td></tr>`;
    return `<details class="wwt-box wwt-tools"><summary><b>Task 가중치 도구</b> <span class="wwt-note">${esc(I18N.tf("최하위 Task {n}건", { n: leaves.length }))}</span></summary>
      <div class="wwt-row"><div>빈 Task 가중치 채우기<div class="wwt-note">${esc(I18N.tf("가중치를 적지 않은 최하위 Task {n}건에 기본값 1.00을 넣습니다.", { n: missing }))}</div></div>
        <button type="button" class="btn btn-sm" data-btn="neutral" data-wwt="fill"${missing ? "" : " disabled"}>${esc(I18N.tf("{n}건 1.00으로 채우기", { n: missing }))}</button></div>
      <div class="wwt-row"><div>Task 가중치 모두 1.00으로<div class="wwt-note">직접 정한 Task 가중치를 모두 기본값으로 되돌립니다 (단계 가중치는 그대로).</div></div>
        <button type="button" class="btn btn-sm" data-btn="danger" data-wwt="reset"${leaves.length ? "" : " disabled"}>${esc(I18N.tf("{n}건 모두 1.00으로", { n: leaves.length }))}</button></div>
      <div class="wwt-row"><div>${esc(I18N.tf("긴 Task 점검 ({n}건)", { n: longTasks.length }))}<div class="wwt-note">소요일수가 긴 Task를 확인하고 하나씩 고치거나, 체크한 Task 에 같은 가중치를 넣습니다.</div></div>
        <div class="wwt-actions"><label>기준:</label><input type="number" id="wwtDaysThreshold" min="1" step="5" value="${threshold}" class="wwt-num"><span>일 이상</span>
          <button type="button" class="btn btn-sm" data-btn="refresh" data-wwt="long">조회</button>
          <label>가중치:</label><input type="number" id="wwtBulkVal" min="0" step="0.25" placeholder="0.50" class="wwt-num">
          <button type="button" class="btn btn-sm" data-btn="neutral" data-wwt="bulk"${longTasks.length ? "" : " disabled"}>체크한 Task 에 넣기</button></div></div>
      <div class="wwt-scroll"><table class="matrix-table wwt-table"><thead><tr><th><input type="checkbox" id="wwtChkAll" checked title="전체 선택"></th><th>서브시스템</th><th>ID</th><th>작업명</th><th>소요일수</th><th>가중치</th><th>보정가중치</th></tr></thead><tbody>${longRows}</tbody></table></div>
    </details>`;
  },
  _bulkLong(modal, threshold) {
    const raw = String(/** @type {any} */ (modal.querySelector("#wwtBulkVal"))?.value || "").trim();
    if (raw === "") return showToast(I18N.t("⚠️ 일괄 적용할 가중치 숫자를 입력하세요."), "warning");
    const v = Math.max(0, Math.round((NumUtil.or(raw, 0)) * 100) / 100);
    const idxs = [...modal.querySelectorAll(".wwt-long-chk:checked")].map(c => parseInt(c.getAttribute("data-wwt-chk"), 10)).filter(n => !isNaN(n));
    if (!idxs.length) return showToast(I18N.t("⚠️ 적용할 장기 Task를 1건 이상 선택하세요."), "warning");
    idxs.forEach(i => { if (wbsData[i]) wbsData[i].weightScore = v; });
    rebuildAll();
    showToast(I18N.tf("⚖️ 선택한 장기 Task {n}건의 가중치를 {v}로 일괄 적용했습니다.", { n: idxs.length, v: v.toFixed(2) }));
    this._keepOpen(modal, threshold);
  },
  // 가중치를 적지 않은 최하위 Task → 1.00 (rows: 창의 범위) → 채운 수
  fillMissingScores(rows) {
    let n = 0;
    (rows || []).forEach(r => { if (r.isLeaf && (r.weightScore === undefined || r.weightScore === null || r.weightScore === "")) { r.weightScore = 1; n++; } });
    if (n) rebuildAll();
    return n;
  }
};
window.WbsWeight = WbsWeight;

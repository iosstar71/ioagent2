// =============================================================================
// 단계 매핑 (계산) — WBS L2 Task 하나 = 서브시스템 유형(SDLC · 개선과제)의 표준 단계 하나 (1:1)
//  - L2 Task 이름은 자유 (「A시스템 요구사항 분석」), 어느 표준 단계인지는 phaseKey(유형 단계의 key) 로 연결
//  - 단계 진척 · 일정 · 가중치 배분 · VOC 단계는 이 연결로 (이름 추측은 연결이 없는 줄만 — matchTaskToPhase)
//  - 단계 수가 다르거나 단계 아닌 L2 가 있으면 그 유형이 맞지 않는 것 → 단계 수가 같은 다른 유형을 추천 (typesFitting)
//  화면: modules/wbs/wbs-phase-map.js (WbsPhaseMap), 시험 tools/tests/unit/run_unit.js
// =============================================================================
Object.assign(WBSEngine, {
  phaseKey(ph) { return String((ph && (ph.key || ph.name)) || ""); },
  _low(s) { return String(s == null ? "" : s).toLowerCase().replace(/\s+/g, ""); },
  // L2 Task 가 가리키는 표준 단계 (없으면 null) — phaseKey 에 단계 이름이 들어 있어도(엑셀에서 온 값) 찾음
  phaseOfL2(l2, phases) {
    const k = l2 && l2.phaseKey;
    if (!k) return null;
    return (phases || this.phasesOfSystem(l2.system)).find(p => this.phaseKey(p) === k || p.name === k) || null;
  },
  // 추천 (각 단계 한 번씩): 같은 이름 → 이름이 서로 포함 → 키워드 → (byOrder) 남은 것끼리 순서대로
  suggestPhaseMap(rows, phases, byOrder) {
    const out = rows.map(() => ""), used = new Set(), low = s => this._low(s);
    const pass = test => rows.forEach((r, i) => {
      if (out[i]) return;
      const p = (phases || []).find(ph => !used.has(ph) && test(r, ph));
      if (p) { used.add(p); out[i] = this.phaseKey(p); }
    });
    pass((r, p) => low(r.name) === low(p.name));
    pass((r, p) => { const a = low(r.name), b = low(p.name); return !!a && !!b && (a.includes(b) || b.includes(a)); });
    pass((r, p) => this.matchTaskToPhase({ name: r.name, level: 2 }, p, []));
    if (byOrder) pass(() => true);
    return out;
  },
  // 새 단계 구성(now)의 단계마다 예전(was)의 어느 단계인가 → Map(예전 단계 → 새 단계)
  //  같은 이름 먼저, 같은 유형(same)이면 이름만 바뀐 단계도 key 로. 유형이 다르면 key 는 우연히 같은 번호(p1 · r1)라 보지 않음
  matchPhases(was, now, same) {
    const out = new Map(), used = new Set();
    const pass = test => (was || []).forEach(o => {
      const p = out.has(o) ? null : (now || []).find(x => !used.has(x) && test(o, x));
      if (p) { used.add(p); out.set(o, p); }
    });
    pass((o, p) => this._low(o.name) === this._low(p.name));
    if (same) pass((o, p) => this.phaseKey(o) === this.phaseKey(p));
    return out;
  },
  // 지금 서브시스템마다 쓰는 유형 · 단계 (설정을 바꾸기 전에 받아 둠 → movePhaseLinks)
  phasesNow() {
    return new Map((subsystemsMeta || []).map(m => {
      const spec = this.getSubsystemSdlcSpec(m.name);
      return [m.name, { type: spec ? spec.code : "REQ:" + (projectConfig.activeReqPreset || ""), phases: JSON.parse(JSON.stringify(this.phasesOfSystem(m.name) || [])) }];
    }));
  },
  // 유형 · 단계 구성이 바뀐 서브시스템의 연결(L2 Task · 산출물)을 새 단계로 옮김 (바꾸기 한 번에 한 번만) → 단계가 바뀐 서브시스템 이름들
  //  없어진 단계의 연결은 지움 (뜻이 다른 단계에 붙여 두지 않음 — 확실한 것은 fillPhaseKeys 가 다시 찾고, 나머지는 단계 매핑 창에서)
  movePhaseLinks(was, wbs, delivs) {
    const now = this.phasesNow(), moved = [], sig = x => JSON.stringify(x.phases.map(p => [this.phaseKey(p), p.name]));
    was.forEach((w, sys) => {
      const n = now.get(sys);
      if (!n || (w.type === n.type && sig(w) === sig(n))) return;
      moved.push(sys);
      const to = this.matchPhases(w.phases, n.phases, w.type === n.type);
      new Set((wbs || []).filter(t => t.level === 2).concat(delivs || [])).forEach(r => {
        const o = r && r.system === sys && r.phaseKey ? this.phaseOfL2(r, w.phases) : null;
        if (!o) return;
        if (to.has(o)) r.phaseKey = this.phaseKey(to.get(o)); else delete r.phaseKey;
      });
    });
    return moved;
  },
  // 최하위 Task 묶음의 가중 평균 계획 · 실적 (가중치가 모두 0 이면 같은 몫) — 단계별 · 요구사항별 진척 공통
  //  shares(Task → 비중)를 주면 그것으로 (단계별 진척 — WBS 의 단계 줄과 같은 값)
  leafProgress(tasks, shares) {
    const own = shares ? tasks.map(t => shares.get(t) || 0) : [], ws = own.some(w => w > 0) ? own : this.childWeights(tasks), all = ws.reduce((a, x) => a + x, 0);
    const avg = k => all ? tasks.reduce((s, t, i) => s + this.rawOf(t, k) * ws[i], 0) / all : 0, raw = { p: avg("pProg"), a: avg("aProg") };
    return { p: this.roundProg(raw.p), a: this.roundProg(raw.a), all, raw };
  },
  // 단계별 진척표의 묶음: 같은 유형(SDLC 유형 · 개선과제 유형)끼리 → [{ kind, spec, systems }], 개선과제형은 맨 뒤
  phaseGroups(systems) {
    const out = new Map();
    systems.forEach(sys => {
      const sdlc = this.getSubsystemSdlcSpec(sys), key = sdlc ? sdlc.code : "REQ";
      if (!out.has(key)) out.set(key, { kind: sdlc ? "SDLC" : "REQ", spec: sdlc || { code: "REQ", name: ReqPhaseManager.typeName(), desc: "", phases: ReqPhaseManager.getPhases() }, systems: [] });
      out.get(key).systems.push(sys);
    });
    const g = [...out.values()];
    return g.filter(x => x.kind === "SDLC").concat(g.filter(x => x.kind === "REQ"));
  },
  // 서브시스템의 매핑 상태
  phaseMapState(sys, data) {
    const rows = (data || []).filter(t => t && t.system === sys && t.level === 2), phases = this.phasesOfSystem(sys) || [];
    const of = rows.map(r => this.phaseOfL2(r, phases)), count = new Map();
    of.forEach(p => { if (p) count.set(p, (count.get(p) || 0) + 1); });
    return {
      rows, phases, of,
      dup: rows.filter((r, i) => of[i] && count.get(of[i]) > 1),
      missing: phases.filter(p => !count.has(p)),
      fit: rows.length === phases.length,
      ok: rows.length === phases.length && of.every(Boolean) && count.size === rows.length
    };
  },
  // 비어 있거나 맞지 않는 연결을 확실한 추천(이름 · 키워드)으로 채움 — 열 때 · 계산 단계 (이미 맞는 연결은 그대로) → 채운 수
  //  엑셀에서 온 단계 이름은 key 로 바꿈
  fillPhaseKeys(data) {
    let n = 0;
    const bySys = new Map();
    (data || []).forEach(t => { if (t && t.level === 2) { if (!bySys.has(t.system)) bySys.set(t.system, []); bySys.get(t.system).push(t); } });
    bySys.forEach((rows, sys) => {
      const phases = this.phasesOfSystem(sys) || [], used = new Set();
      rows.forEach(r => {
        const p = this.phaseOfL2(r, phases);
        if (p && !used.has(p)) { used.add(p); if (r.phaseKey !== this.phaseKey(p)) { r.phaseKey = this.phaseKey(p); n++; } }
        else if (r.phaseKey) { delete r.phaseKey; n++; }
      });
      const free = rows.filter(r => !r.phaseKey);
      if (!free.length) return;
      const keys = this.suggestPhaseMap(free, phases.filter(p => !used.has(p)), false);
      free.forEach((r, i) => { if (keys[i]) { r.phaseKey = keys[i]; n++; } });
    });
    return n;
  },
  // 단계(L2) 행 → 유형의 단계: 연결(phaseKey) 먼저, 연결이 없는 줄만 같은 이름 → 키워드 (한 단계는 한 번만, 없으면 null)
  _phaseHits(rows, phases) {
    const used = new Set(), nm = x => String((x && x.name) || "").trim(), hit = rows.map(() => null);
    const pass = test => rows.forEach((t, i) => {
      const p = hit[i] ? null : (phases || []).find(ph => !used.has(ph) && test(t, ph));
      if (p) { used.add(p); hit[i] = p; }
    });
    pass((t, ph) => !!t.phaseKey && (this.phaseKey(ph) === t.phaseKey || ph.name === t.phaseKey));
    pass((t, ph) => !t.phaseKey && nm(ph) === nm(t));
    pass((t, ph) => !t.phaseKey && this.matchTaskToPhase({ name: t.name, level: 2 }, ph, []));
    return hit;
  },
  // 단계 행들의 가중치 = 유형(SDLC · 개선과제) 설정의 단계 가중치 — 단계 가중치를 정하는 곳은 유형 설정 하나 (WBS 는 받아 씀)
  //  설정에서 0 인 단계는 0(진척에서 뺌), 어느 단계인지 모르는 줄은 찾은 단계의 평균. 정할 수 없으면(하나도 못 찾음 · 모두 0) null
  phaseTypeWeights(rows, phases) {
    const ws = this._phaseHits(rows, phases).map(p => (p ? Math.max(0, parseFloat(p.weight) || 0) : null)), pos = ws.filter(w => w > 0);
    if (!pos.length) return null;
    const avg = Math.round(pos.reduce((a, b) => a + b, 0) / pos.length * 10) / 10;
    return ws.map(w => (w === null ? avg : w));
  },
  // 비율이 설정과 다른 단계 행 → Map(행 → 설정 가중치). groups = L1 마다의 L2 행, ws = 모든 행의 설정 가중치(순서대로)
  //  몫은 형제끼리 비율이므로 합이 달라도(100 · 50) 비율이 같으면 같은 것
  phaseWeightGap(groups, ws) {
    const out = new Map();
    if (!ws) return out;
    let at = 0;
    groups.forEach(rows => {
      const want = ws.slice(at, at += rows.length), now = rows.map(t => this.manualWOf(t)), sum = a => a.reduce((x, y) => x + y, 0), a = sum(now), b = sum(want);
      if (b > 0) rows.forEach((t, i) => { if (!a || Math.abs(now[i] / a - want[i] / b) > 0.0015) out.set(t, want[i]); });
    });
    return out;
  },
  // 단계 가중치를 유형 설정에 맞추면 바뀌는 줄 (보여 주기만 — 자료는 그대로) → [{ row, sys, now, want }]
  //  비율이 다른 L1 묶음만 그 묶음의 단계를 모두 설정 값으로 (비율이 같은 묶음은 그대로)
  phaseWeightPlan(data, sys) {
    const groups = [];
    let l1 = null;
    (data || []).forEach(t => {
      if (!t || t.system !== sys) return;
      const lv = parseInt(t.level, 10) || 1;
      if (lv === 1) { l1 = []; groups.push(l1); }
      else if (lv === 2) { if (!l1) { l1 = []; groups.push(l1); } l1.push(t); }
    });
    const ws = this.phaseTypeWeights(groups.flat(), this.phasesOfSystem(sys)), gap = this.phaseWeightGap(groups, ws), out = [];
    if (!gap.size) return out;
    let at = 0;
    groups.forEach(rows => {
      const want = ws.slice(at, at += rows.length);
      if (rows.some(t => gap.has(t))) rows.forEach((t, i) => { if (this.manualWOf(t) !== want[i]) out.push({ row: t, sys, now: t.weight, want: want[i] }); });
    });
    return out;
  },
  // 그 서브시스템의 단계 가중치를 유형 설정 값으로 → 바뀐 단계 수
  applyPhaseWeights(data, sys) {
    const plan = this.phaseWeightPlan(data, sys);
    plan.forEach(x => { x.row.weight = x.want; });
    return plan.length;
  },
  // 맞추기 전 · 뒤의 전체 진척률 (계획 · 실적) — 자료를 고치지 않고 사본으로 셈. plan = [{ row, want, key }] (key 없으면 단계 가중치 weight, "weightScore" = Task 가중치)
  phasePlanTotals(data, plan) {
    const want = new Map((plan || []).map(x => [x.row, { [x.key || "weight"]: x.want }]));
    const run = apply => {
      const copy = (data || []).filter(Boolean).map(t => Object.assign({}, t, apply && want.has(t) ? want.get(t) : {}));
      this.markLeafNodes(copy);
      this.calculatePlanProgress(copy, (this._cfg() || {}).reportDate || "");
      this.rollup(copy);
      return this.weightedProgress(copy.filter(t => (parseInt(t.level, 10) || 1) === 1));
    };
    return { before: run(false), after: run(true) };
  },
  // 산출물의 단계 = 그 서브시스템 유형의 표준 단계 (phaseKey) — 보이는 단계 이름은 늘 표준 단계 이름
  //  연결이 있으면 이름을 표준 이름으로 맞추고, 없으면 이름이 단계 하나와만 맞을 때 연결 (같은 이름 → 서로 포함). 맞지 않으면 글자 그대로 → 바꾼 수
  fillDelivPhases(list) {
    let n = 0;
    const low = s => this._low(s);
    (list || []).forEach(r => {
      if (!r || !r.system) return;
      const phases = this.phasesOfSystem(r.system) || [];
      let p = r.phaseKey ? phases.find(ph => this.phaseKey(ph) === r.phaseKey) : null;
      if (!p) {
        const a = low(r.phase), hit = a ? phases.filter(ph => low(ph.name) === a) : [];
        const near = !hit.length && a ? phases.filter(ph => { const b = low(ph.name); return !!b && (a.includes(b) || b.includes(a)); }) : [];
        p = hit.length === 1 ? hit[0] : near.length === 1 ? near[0] : null;
        if (!p) { if (r.phaseKey) { delete r.phaseKey; n++; } return; }
      }
      const k = this.phaseKey(p);
      if (r.phaseKey !== k) { r.phaseKey = k; n++; }
      if (r.phase !== p.name) { r.phase = p.name; n++; }
    });
    return n;
  },
  // 단계 수가 L2 수와 같은 유형 (이름이 잘 맞는 순) — types: [{ code, name, phases }]
  typesFitting(rows, types) {
    return (types || []).filter(t => (t.phases || []).length === rows.length)
      .map(t => ({ t, score: this.suggestPhaseMap(rows, t.phases, false).filter(Boolean).length }))
      .sort((a, b) => b.score - a.score).map(x => x.t);
  }
});

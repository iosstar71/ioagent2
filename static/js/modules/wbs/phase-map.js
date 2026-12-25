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
  // 최하위 Task 묶음의 가중 평균 계획 · 실적 (가중치가 모두 0 이면 같은 몫) — 단계별 · 요구사항별 진척 공통
  leafProgress(tasks) {
    const ws = tasks.map(t => this.wOf(t)), w = ws.reduce((a, x) => a + x, 0), all = w > 0 ? w : tasks.length;
    const avg = k => all ? Math.round(tasks.reduce((s, t, i) => s + (parseFloat(t[k]) || 0) * (w > 0 ? ws[i] : 1), 0) / all) : 0;
    return { p: avg("pProg"), a: avg("aProg"), w, all };
  },
  // 사업관리(PMO) 서브시스템인가 — 관리 업무라 요구사항이 없음 → 요구사항별 진척에서 뺌
  isMgmtSystem(sys) {
    const m = (subsystemsMeta || []).find(x => x.name === sys) || {};
    return m.sdlcCode === "SDLC_PMO" || String(m.code || sys || "").trim().toUpperCase() === "PMO";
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
      unmapped: rows.filter((r, i) => !of[i]),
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

// =============================================================================
// 기준선 (Baseline) — [기준선 확정] 순간의 계획 일정을 복사해 두고 지금 계획과 비교
//  - 자료: projectConfig.baselines = [{ no, date, by, reason, status, decidedBy, decidedAt, decideReason }], projectConfig.baselineCompare = "first" | "last"
//          status: 없음 · confirmed = 확정(비교에 씀), draft = PM 의 변경안(승인 대기), rejected = 반려, withdrawn = PM 의 요청 취소
//          승인 방식(projectConfig.approvalMode — 승인 공통 core/approvals.js)이 「승인 안 씀」이면 PM 이 바로 확정
//          wbsData 의 Leaf Task 에 bHist = { [no]: [계획 시작, 계획 종료, 가중치 점수] }, 가중치를 사람이 넣는 행(L1 · L2, 수동 모드는 모두)에 bW = { [no]: 가중치 }
//          기준선 항목에 sysW = { 서브시스템: 가중치 } — 기준선 대비 진척은 확정 때의 일정 · 가중치로 잼 (T2 가중치 고정)
//  - 계산값(저장되지만 다시 계산): bStart · bEnd (비교 기준선, 상위 Task 는 하위의 처음 · 끝)
//  - 차이(일) = 지금 계획 종료 − 기준선 종료. + 면 밀림. 계획 진척률 기준(progressBasis)이 영업일이면 영업일로 셈
//  DOM 을 쓰지 않는다 (tools/tests/unit 에서 그대로 시험). 화면은 baseline-ui.js
// =============================================================================
var Baseline = {
  // 이력 전체 (변경안 · 반려 포함) / 확정된 것만 (비교 · 번호 표시)
  all(cfg) { return (cfg && Array.isArray(cfg.baselines)) ? cfg.baselines : []; },
  isConfirmed(b) { return !!b && (!b.status || b.status === "confirmed"); },
  list(cfg) { return this.all(cfg).filter(b => this.isConfirmed(b)); },
  draft(cfg) { return this.all(cfg).find(b => b.status === "draft") || null; },
  // 비교에 쓰는 기준선 (최초 · 직전)
  current(cfg) {
    const l = this.list(cfg);
    if (!l.length) return null;
    return cfg.baselineCompare === "last" ? l[l.length - 1] : l[0];
  },

  // 확정(또는 변경안): 계획 시작 · 종료가 있는 Leaf 의 일정을 복사. 새 기준선 번호를 돌려줌
  //  draft = true 면 승인 대기 — 승인 전에는 예전 기준선으로 계산
  confirm(data, cfg, by, reason, date, draft) {
    const l = this.all(cfg);
    const no = l.reduce((m, b) => Math.max(m, b.no || 0), 0) + 1;
    const manual = cfg.wbsWeightMode === "MANUAL";
    (data || []).forEach(t => {
      if (!t) return;
      if (t.isLeaf && t.pStart && t.pEnd) t.bHist = Object.assign({}, t.bHist || {}, { [no]: [t.pStart, t.pEnd, t.weightScore === undefined || t.weightScore === "" ? null : t.weightScore] });
      if ((manual || (parseInt(t.level, 10) || 1) <= 2) && t.weight !== undefined && t.weight !== "") t.bW = Object.assign({}, t.bW || {}, { [no]: t.weight });
    });
    const sysW = {};
    (typeof subsystemsMeta !== "undefined" ? subsystemsMeta : []).forEach(m => { if (m && m.name) sysW[m.name] = m.weight === undefined ? null : m.weight; });
    cfg.baselines = l.concat([Object.assign({ no, date, by: by || "", reason: reason || "", sysW }, draft ? { status: "draft" } : {})]);
    this.annotate(data, cfg);
    return no;
  },

  // 확정한 뒤 하위로 나눈 Task: 기준선 일정(bHist)은 나누기 전 Task 에 남아 있으므로, 새로 생긴 하위 → 그 일정을 가진 가장 가까운 상위
  //  이것이 없으면 나눈 Task 의 기준선이 통째로 사라져 기준선 계획 · 실적 % 와 밀린 일수가 달라짐
  splitFrom(rows, no) {
    const own = t => t.bHist && t.bHist[no], out = new Map();
    const heads = new Map(rows.filter(t => !t.isLeaf && own(t)).map(t => [String(t.id), t]));
    if (heads.size) rows.forEach(t => {
      if (!t.isLeaf || own(t)) return;
      const id = String(t.id);
      for (let k = id.lastIndexOf("."); k > 0; k = id.lastIndexOf(".", k - 1)) {
        const u = heads.get(id.slice(0, k));
        if (u) { out.set(t, u); return; }
      }
    });
    return out;
  },

  // 확정 뒤 다른 Task 를 아래로 옮겨 상위가 된 Task: 하위마다 자기 기준선이 있어 나눈 것이 아님 — 상위가 된 Task 의 기준선은 따로 셈
  heads(rows, no, split) {
    const used = new Set(split.values());
    return rows.filter(t => !t.isLeaf && t.bHist && t.bHist[no] && !used.has(t));
  },

  // bStart · bEnd 채우기 (Leaf = bHist, 상위 = 하위의 가장 이른 시작 · 가장 늦은 종료). rollup 끝에서 부름
  annotate(data, cfg, desc) {
    const rows = (data || []).filter(Boolean), b = this.current(cfg), split = b ? this.splitFrom(rows, b.no) : new Map();
    (data || []).forEach(t => {
      if (!t) return;
      const src = split.get(t) || t, h = b && t.isLeaf && src.bHist && src.bHist[b.no];
      if (h) { t.bStart = h[0]; t.bEnd = h[1]; } else { delete t.bStart; delete t.bEnd; }
    });
    if (!b) return;
    const idx = desc || WBSEngine.descendants(rows), heads = new Set(this.heads(rows, b.no, split));
    for (let lvl = 4; lvl >= 1; lvl--) {
      (data || []).forEach(t => {
        if (!t || t.isLeaf || t.level !== lvl) return;
        const kids = (idx.get(String(t.id)) || []).filter(d => d.level > lvl && (d.isLeaf || heads.has(d)) && d.bStart).map(d => [d.bStart, d.bEnd]);
        if (heads.has(t)) kids.push(t.bHist[b.no]);
        if (!kids.length) return;
        t.bStart = kids.map(k => k[0]).sort()[0];
        t.bEnd = kids.map(k => k[1]).sort().pop();
      });
    }
  },

  // 변경안 결정: confirmed(승인) · rejected(반려) · withdrawn(PM 의 요청 취소) — 이력은 남김 (누가 할 수 있는지는 승인 공통 Approvals)
  decide(cfg, no, status, by, at, reason) {
    const b = this.all(cfg).find(x => x.no === no && x.status === "draft");
    if (!b) return false;
    Object.assign(b, { status, decidedBy: by || "", decidedAt: at || "" }, reason ? { decideReason: reason } : {});
    return true;
  },
  // 지우기: 기준선 이력과 Task 의 기준선 일정을 모두 없앰 (처음부터 다시 확정)
  clear(data, cfg) {
    delete cfg.baselines; delete cfg.baselineCompare;
    (data || []).forEach(t => { if (t) { delete t.bHist; delete t.bW; delete t.bStart; delete t.bEnd; } });
  },

  // 기준선 대비 진척 (T1 · T2): 확정 기준선의 계획 일정 · 가중치 점수 · 가중치 · 서브시스템 가중치로 바꾼 사본에
  //  같은 엔진(계획 진척률 · 롤업)을 돌림 — 기준선 뒤에 더한 Task 는 기준선 계획에 없음(가중치 0), 실적은 지금 실적
  //  → { has, no, plan, actual, spi, cur: { plan, actual } } (systems 를 주면 그 서브시스템만)
  measure(data, cfg, rep, systems) {
    const b = this.current(cfg);
    const rows = (data || []).filter(t => t && (!systems || systems.indexOf(t.system) !== -1));
    const totals = (list, sysW) => {
      const roots = list.filter(t => (parseInt(t.level, 10) || 1) === 1), bySys = new Map();
      roots.forEach(r => { const k = String(r.system || "").trim(); if (!bySys.has(k)) bySys.set(k, []); bySys.get(k).push(r); });
      const keys = [...bySys.keys()];
      const sw = WBSEngine.sysShares(keys, k => { const v = sysW && sysW[k] !== undefined && sysW[k] !== null ? parseFloat(sysW[k]) : WBSEngine.sysWeight(k); return isNaN(v) ? 0 : Math.max(0, v); });
      let p = 0, a = 0;
      keys.forEach((k, i) => {
        const rs = bySys.get(k), rw = rs.map(r => WBSEngine.manualWOf(r)), rt = rw.reduce((x, y) => x + y, 0);
        rs.forEach((r, j) => { const f = sw[i] * (rt > 0 ? rw[j] / rt : 1 / rs.length); p += (parseFloat(r.pProg) || 0) * f; a += (parseFloat(r.aProg) || 0) * f; });
      });
      return { plan: Math.round(p * 10) / 10, actual: Math.round(a * 10) / 10 };
    };
    const cur = totals(rows, null);
    if (!b) return { has: false, cur };
    const shadow = rows.map(t => {
      const s = { id: t.id, level: t.level, system: t.system, aProg: t.aProg, aStart: t.aStart, aEnd: t.aEnd, weight: t.weight, weightScore: t.weightScore };
      const h = t.bHist && t.bHist[b.no];
      if (h) { s.pStart = h[0]; s.pEnd = h[1]; if (h.length > 2 && h[2] !== null && h[2] !== undefined) s.weightScore = h[2]; }
      if (t.bW && t.bW[b.no] !== undefined) s.weight = t.bW[b.no];
      return s;
    });
    // 확정 뒤 나눈 Task: 하위들을 나누기 전 Task 한 건(기준선 일정 · 점수, 하위 실적의 가중 평균)으로 묶어 잼
    const parts = new Map(), split = this.splitFrom(rows, b.no);
    split.forEach((u, leaf) => { if (!parts.has(u)) parts.set(u, []); parts.get(u).push(leaf); });
    parts.forEach((list, u) => {
      const h = u.bHist[b.no], s = shadow[rows.indexOf(list[0])];
      Object.assign(s, { pStart: h[0], pEnd: h[1], weight: 100, weightScore: h[2] === null || h[2] === undefined ? 1 : h[2], aProg: WBSEngine.leafProgress(list).a });
    });
    // 다른 Task 를 받아 상위가 된 Task: 그 기준선 한 건을 하위에 더해 잼 (실적은 지금 하위들의 가중 평균)
    this.heads(rows, b.no, split).forEach(u => {
      const h = u.bHist[b.no], under = rows.filter(t => t.isLeaf && String(t.id).startsWith(`${u.id}.`));
      shadow.push({ id: `${u.id}.0`, level: (parseInt(u.level, 10) || 1) + 1, system: u.system, pStart: h[0], pEnd: h[1], weight: u.bW && u.bW[b.no] !== undefined ? u.bW[b.no] : 100, weightScore: h[2] === null || h[2] === undefined ? 1 : h[2], aProg: WBSEngine.leafProgress(under).a });
    });
    WBSEngine.markLeafNodes(shadow);
    shadow.forEach(s => { if (s.isLeaf && !s.pStart) { s.weightScore = 0; s.weight = 0; s._added = true; } });   // 기준선 뒤에 더한 Task
    WBSEngine.calculatePlanProgress(shadow, rep || cfg.reportDate);
    WBSEngine.rollup(shadow);
    const base = totals(shadow, b.sysW);
    return { has: true, no: b.no, plan: base.plan, actual: base.actual, spi: base.plan > 0 ? Math.round(base.actual / base.plan * 100) / 100 : null, cur };
  },

  // 엑셀 업로드 · 자료 관리로 행을 바꿀 때: 같은 서브시스템 · 같은 WBS ID 의 기준선을 이어 받음
  //  (기준선은 PM 이 확정하는 것이라 지금 자료에 있는 기준선이 우선)
  carry(oldRows, newRows) {
    //  번호로 이어 받는 것은 그 번호의 예전 행이 새 자료에 (다른 번호로도) 없을 때만 — 줄을 끼워 넣어 번호가 밀리면 옆 Task 의 기준선이 붙음
    const key = t => `${t.system}\u0001${t.id}`, here = new Set((newRows || []).filter(t => t && t._uid).map(t => t._uid));
    ["bHist", "bW"].forEach(f => {
      const byUid = new Map((oldRows || []).filter(t => t && t._uid && t[f]).map(t => [t._uid, t[f]]));
      const byKey = new Map((oldRows || []).filter(t => t && t[f] && !here.has(t._uid)).map(t => [key(t), t[f]]));
      (newRows || []).forEach(t => {
        if (!t) return;
        const hist = (t._uid && byUid.has(t._uid)) ? byUid.get(t._uid) : byKey.get(key(t));
        if (hist) t[f] = Object.assign({}, t[f] || {}, hist);
      });
    });
  },
  // 프로젝트 설정을 파일에서 가져올 때: 기준선 이력이 더 짧은 쪽으로 되돌아가지 않게
  keepConfig(cur, incoming) {
    if (!incoming || !cur) return incoming;
    if (this.all(cur).length > this.all(incoming).length) { delete incoming.baselines; delete incoming.baselineCompare; }
    return incoming;
  },

  // 두 날짜 사이 일수 (b → a, a 가 늦으면 +)
  diffDays(a, b, cfg) {
    if (!a || !b || a === b) return 0;
    const sign = a > b ? 1 : -1, lo = a > b ? b : a, hi = a > b ? a : b;
    if (cfg && cfg.progressBasis === "BUSINESS") {
      const hs = new Set((cfg.holidays || []).map(h => h.date));
      return sign * WBSEngine.countBusinessDays(lo, hi, hs);   // [lo, hi) 의 영업일 수
    }
    return sign * Math.round((new Date(hi + "T00:00:00").getTime() - new Date(lo + "T00:00:00").getTime()) / 86400000);
  },
  // Task 하나의 종료 차이 (기준선 없으면 null)
  varOf(t, cfg) { return t && t.bEnd && t.pEnd ? this.diffDays(t.pEnd, t.bEnd, cfg) : null; },

  // 요약: 종료 예정 차이 · 밀린 Leaf 수 · 기준선 후 추가된 Leaf 수
  summary(data, cfg, systems) {
    const b = this.current(cfg);
    if (!b) return { has: false };
    const leaves = (data || []).filter(t => t && t.isLeaf && (!systems || systems.indexOf(t.system) !== -1));
    const based = leaves.filter(t => t.bEnd);
    const ends = based.map(t => t.pEnd).filter(Boolean).sort(), bends = (data || []).filter(t => t && t.bEnd && (!systems || systems.indexOf(t.system) !== -1)).map(t => t.bEnd).sort();   // 상위가 된 Task 의 기준선도
    const endVar = ends.length && bends.length ? this.diffDays(ends[ends.length - 1], bends[bends.length - 1], cfg) : 0;
    const shifted = based.filter(t => (this.varOf(t, cfg) || 0) > 0).length;
    const l = this.list(cfg), m = this.measure(data, cfg, cfg.reportDate, systems);
    return { has: true, no: b.no, date: b.date, reason: b.reason, count: l.length, last: l[l.length - 1],
      endVar, shifted, added: leaves.length - based.length, planEnd: ends[ends.length - 1] || "", baseEnd: bends[bends.length - 1] || "",
      plan: m.plan, actual: m.actual, spi: m.spi, curPlan: m.cur.plan };
  }
};
if (typeof window !== "undefined") window.Baseline = Baseline;

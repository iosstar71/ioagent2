// =============================================================================
// 선행 Task 계산 (관계 종류 FS · SS · FF · 여유일, 경고 · 현황) — wbs-engine.js 에서 나눔 (같은 객체 WBSEngine)
//  화면: 상세 패널 WbsDetail._predHtml · 표 WbsStatusView, 현황 DepStatus, 시험 tools/tests/unit/run_unit.js
// =============================================================================
Object.assign(WBSEngine, {
  // ---- 선행 Task (경고만 — 일정을 밀거나 크리티컬 패스를 계산하지 않음) ----
  PRED_MAX: 3,
  // 관계 종류 (MS Project 와 같은 표기): FS 앞이 끝난 뒤 시작(기본) · SS 앞이 시작한 뒤 시작 · FF 앞이 끝난 뒤 끝남
  //  여유일(lag): "1.2SS+3" = 1.2 가 시작하고 3일 뒤부터, "1.2FS-2" = 1.2 끝나기 2일 전부터 (계획 겹침)
  PRED_TYPES: ["FS", "SS", "FF"],
  PRED_TYPE_LABEL: { FS: "끝-시작", SS: "시작-시작", FF: "끝-끝" },
  // "1.2SS+3" → { id: "1.2", type: "SS", lag: 3 } — 종류를 쓰지 않으면 FS · 여유 0
  parsePred(x) {
    const s = String(x || "").trim(), m = /^(.*?)(FS|SS|FF)([+-]\d+)?$/i.exec(s);
    return m && m[1] ? { id: m[1], type: m[2].toUpperCase(), lag: parseInt(m[3] || "0", 10) } : { id: s, type: "FS", lag: 0 };
  },
  predText(p) { return p.id + (p.type !== "FS" || p.lag ? p.type + (p.lag ? (p.lag > 0 ? "+" : "") + p.lag : "") : ""); },
  // "1.2.3, 2.1SS+2" → [{id, type, lag}] (같은 ID 는 하나, 최대 3개)
  preds(task) {
    const out = [];
    String((task && task.pred) || "").split(/[,;\s]+/).map(x => x.trim()).filter(Boolean).forEach(x => { const p = this.parsePred(x); if (!out.some(o => o.id === p.id)) out.push(p); });
    return out.slice(0, this.PRED_MAX);
  },
  predIds(task) { return this.preds(task).map(p => p.id); },
  // ID → Task (보는 범위가 담당 서브시스템뿐인 사용자는 서버가 보낸 다른 서브시스템 요약 행 WbsRef 도 — 선행 · 외부 의존 계산용)
  idMap(data) {
    const m = new Map((data || []).map(t => [String(t.id), t]));
    (typeof WbsRef !== "undefined" ? WbsRef.rows : []).forEach(r => { if (!m.has(String(r.id))) m.set(String(r.id), r); });
    return m;
  },
  // 선행 Task 마다 경고 이유 (관계 종류 · 여유일에 맞춰): delayed = 선행이 지연,
  //   overlap = 계획이 관계를 어김 (FS: 이 Task 시작 ≤ 선행 종료 + 여유, SS: 시작 < 선행 시작 + 여유, FF: 종료 < 선행 종료 + 여유)
  //     — Task 에 「의도한 겹침」(predOk)을 켜면 보지 않음 (일정 단축을 위해 일부러 겹친 것)
  //   started = 이 Task 를 실제 시작했는데 선행이 아직 (FS: 미완료, SS: 미착수, FF: 보지 않음). 이 Task 가 끝났으면(실적 100) 경고 없음
  //   byId: ID → Task (없으면 data 로 만듦), missing = 자료에 없는 ID
  predCheck(task, data, reportDateStr, byId) {
    const map = byId || this.idMap(data);
    const done = (parseFloat(task && task.aProg) || 0) >= 100;
    const list = this.preds(task).map(rel => {
      const id = rel.id, p = map.get(id);
      if (!p || p === task) return { id, type: rel.type, lag: rel.lag, missing: true, reasons: [] };
      const reasons = [];
      if (!done) {
        const pDone = (parseFloat(p.aProg) || 0) >= 100;
        const pStarted = (parseFloat(p.aProg) || 0) > 0 || !!(p.aStart && (!reportDateStr || p.aStart <= reportDateStr));
        if (!pDone && this.getTaskStatus(p, reportDateStr).code === "delayed") reasons.push("delayed");
        if (!task.predOk) {
          const lagged = d => (d ? this.addDays(d, rel.lag) : "");
          const over = rel.type === "SS" ? p.pStart && task.pStart && task.pStart < lagged(p.pStart)
            : rel.type === "FF" ? p.pEnd && task.pEnd && task.pEnd < lagged(p.pEnd)
            : p.pEnd && task.pStart && task.pStart <= lagged(p.pEnd);
          if (over) reasons.push("overlap");
        }
        const tStarted = task.aStart && (!reportDateStr || task.aStart <= reportDateStr);
        if (tStarted && (rel.type === "FS" ? !pDone : rel.type === "SS" ? !pStarted : false)) reasons.push("started");
      }
      return { id, type: rel.type, lag: rel.lag, task: p, reasons };
    });
    return { list, warn: list.some(x => x.reasons.length > 0) };
  },
  // task 의 선행으로 candId 를 넣으면 돌고 도는 연결(A→B→A, A→B→C→A)이 생기는지 — candId 에서 선행을 따라가다 task 를 만나면 순환
  predCycle(data, task, candId) {
    const map = new Map((data || []).map(t => [String(t.id), t]));
    const seen = new Set(), stack = [String(candId)];
    while (stack.length) {
      const id = stack.pop();
      if (id === String(task.id)) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      const t = map.get(id);
      if (t) this.predIds(t).forEach(p => stack.push(p));
    }
    return false;
  },
  // 경고가 있는 Task → predCheck 결과
  predWarnings(data, reportDateStr) {
    const byId = this.idMap(data);
    const out = new Map();
    (data || []).forEach(t => {
      if (!t || !t.pred) return;
      const r = this.predCheck(t, data, reportDateStr, byId);
      if (r.warn) out.set(t, r);
    });
    return out;
  },
  PRED_REASON: { delayed: "선행 지연", overlap: "일정 겹침", started: "선행 미완료 상태에서 시작" },

  // 선행 Task 현황 (현황 · 주간보고): 끝나지 않은 Task 마다 끝나지 않은 선행 하나씩 한 줄.
  //  사유(앞이 먼저) delayed = 선행 지연 · notStarted = 선행 계획 시작이 지났는데 미착수 · chain = 선행이 외부 의존(경고)에 걸림
  //  · started = 이 Task 는 시작했는데 선행 미완료 · soon = aheadDays 안에 시작하는데 선행 미완료. 어느 것도 아니면 싣지 않음
  //  opts.chainIds = 경고 중인 외부 의존에 걸린 Task ID (Set), startLeft = 기준일 → 이 Task 계획 시작 (음수 = 지남)
  PRED_STATUS_REASON: { delayed: "선행 지연", notStarted: "선행 미착수", chain: "선행이 외부 의존에 걸림", started: "선행 미완료 상태에서 시작", soon: "곧 시작 · 선행 미완료" },
  predStatus(data, ref, opts) {
    const o = opts || {}, ahead = Number.isFinite(o.aheadDays) ? o.aheadDays : 14, chain = o.chainIds || new Set();
    const byId = this.idMap(data);
    const diff = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
    const done = t => (parseFloat(t.aProg) || 0) >= 100;
    const started = t => (parseFloat(t.aProg) || 0) > 0 || !!(t.aStart && (!ref || t.aStart <= ref));
    const rank = { delayed: 0, notStarted: 1, chain: 2, started: 3, soon: 4 };
    const rows = [];
    (data || []).forEach(t => {
      if (!t || !t.pred || done(t)) return;
      const left = t.pStart && ref ? diff(ref, t.pStart) : null, tStarted = started(t);
      this.preds(t).forEach(rel => {
        const p = byId.get(rel.id);
        if (!p || p === t || done(p)) return;
        // SS: 선행이 시작했으면 걸릴 것 없음 / FF: 끝나는 때만 묶이므로 선행 지연 · 외부 의존만
        if (rel.type === "SS" && started(p) && this.getTaskStatus(p, ref).code !== "delayed") return;
        let reason = "";
        if (this.getTaskStatus(p, ref).code === "delayed") reason = "delayed";
        else if (rel.type !== "FF" && p.pStart && ref && p.pStart <= ref && !started(p)) reason = "notStarted";
        else if (chain.has(String(p.id))) reason = "chain";
        else if (rel.type !== "FF" && tStarted) reason = "started";
        else if (rel.type !== "FF" && left !== null && left <= ahead) reason = "soon";
        if (reason) rows.push({ task: t, pred: p, reason, startLeft: left, taskStarted: tStarted });
      });
    });
    rows.sort((a, b) => rank[a.reason] - rank[b.reason] || (a.startLeft === null ? 1e6 : a.startLeft) - (b.startLeft === null ? 1e6 : b.startLeft) || String(a.task.id).localeCompare(String(b.task.id), undefined, { numeric: true }));
    const s = { rows: rows.length, tasks: new Set(rows.map(r => r.task)).size, delayed: 0, notStarted: 0, chain: 0, started: 0, soon: 0 };
    rows.forEach(r => { s[r.reason]++; });
    return { rows, stats: s };
  },
});

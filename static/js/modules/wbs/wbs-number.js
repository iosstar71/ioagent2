// =============================================================================
// WBS 번호 매기기 (WBSEngine 에 붙음) — 서브시스템 순서로 모으고 레벨을 바로잡아 번호를 다시 매김
// -----------------------------------------------------------------------------
//  번호는 바뀌지만 행의 _uid 는 그대로라, 요구사항 · 선행 Task · 외부 의존의 연결은 _uid 로 따라감
// =============================================================================
Object.assign(WBSEngine, /** @type {ThisType<typeof WBSEngine>} */ ({
  // 서브시스템 순서로 모음 (총괄 행이 없으면 만듦) — l1Index = 서브시스템마다 맨 앞 번호
  _orderBySystem(data) {
    const getSystemPriority = (sys) => {
      const s = (sys || "").trim();
      if (s.toUpperCase() === "PMO") return "0000_PMO";
      if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
        const idx = subsystemsMeta.findIndex(m => m.name === s || m.code === s);
        if (idx >= 0) return String(idx + 1).padStart(4, "0") + "_" + s;
      }
      return "0999_" + s;
    };

    const systemOrder = [...new Set(data.map(d => (d.system || "").trim()))].sort((a, b) => {
      return getSystemPriority(a).localeCompare(getSystemPriority(b), "ko");
    });
    // 번호(맨 앞 자리)는 프로젝트 전체 서브시스템 순서로 — 담당 서브시스템만 받은 사용자도 전체 자료와 같은 번호 (WbsRef = 다른 서브시스템 요약)
    const refRows = typeof WbsRef !== "undefined" ? WbsRef.rows : [];   // 엔진만 시험할 때는 없음
    const allOrder = [...new Set(systemOrder.concat(refRows.filter(r => (parseInt(r.level, 10) || 1) === 1).map(r => (r.system || "").trim())))]
      .sort((a, b) => getSystemPriority(a).localeCompare(getSystemPriority(b), "ko"));
    const l1Index = new Map(allOrder.map((sy, i) => [sy, i + 1]));

    const sortedData = [];
    systemOrder.forEach(sys => {
      const items = data.filter(d => (d.system || "").trim() === sys);
      if (items.length > 0 && !items.some(it => (parseInt(it.level, 10) || 1) === 1)) {
        sortedData.push({
          id: "",
          level: 1,
          system: sys,
          name: `${sys} 총괄`,
          weight: 20,
          reqId: "",
          pStart: items[0].pStart || "",
          pEnd: items[items.length - 1].pEnd || "",
          aStart: "",
          aEnd: "",
          pProg: 0,
          aProg: 0,
          output: ""
        });
      }
      sortedData.push(...items);
    });

    data.length = 0;
    sortedData.forEach(item => data.push(item));
    return l1Index;
  },

  // 레벨을 바로잡으며 WBS 번호를 매김
  _numberRows(data, l1Index) {
    let currentL1Index = 0;
    let currentSystem = null;
    let hasL1InSystem = false;
    let prevLvl = 1;
    let down = 0;   // 둘째 최상위 행부터는 그 아래 줄도 함께 한 단계 내림 (안 내리면 하위 Task 가 형제로 올라옴)
    const counters = [0, 0, 0, 0, 0];

    for (let i = 0; i < data.length; i++) {
      const item = data[i];
      const sys = (item.system || "").trim();

      if (sys !== currentSystem) {
        currentSystem = sys;
        currentL1Index = l1Index.get(sys) || currentL1Index + 1;
        hasL1InSystem = false;
        down = 0;
        counters[0] = currentL1Index;
        for (let j = 1; j < 5; j++) counters[j] = 0;
      }

      let lvl = Math.min(5, Math.max(1, parseInt(item.level, 10) || 1));
      if (!hasL1InSystem) {
        lvl = 1;
        hasL1InSystem = true;
        prevLvl = 1;
      } else {
        if (lvl === 1) down = 1;
        lvl = Math.min(5, lvl + down);
      }
      // 레벨 건너뜀 보정 (예: L2 바로 아래 L4 → L3) — ID 에 존재하지 않는 중간 번호가 생기지 않도록
      if (lvl > prevLvl + 1) lvl = prevLvl + 1;
      prevLvl = lvl;
      item.level = lvl;

      const prefixStr = this.buildWbsIdPrefix(sys);

      if (lvl === 1) {
        item.id = `${prefixStr}${currentL1Index}`;
      } else {
        for (let j = 1; j < lvl - 1; j++) {
          if (counters[j] === 0) counters[j] = 1;
        }
        counters[lvl - 1]++;
        for (let j = lvl; j < 5; j++) counters[j] = 0;
        const parts = [currentL1Index];
        for (let j = 1; j < lvl; j++) {
          parts.push(counters[j]);
        }
        item.id = `${prefixStr}${parts.join(".")}`;
      }
    }
  },

  // 번호가 바뀐 뒤 요구사항 ID · 선행 Task 를 따라가게 (_uid 기준)
  //  partial: 다른 서브시스템은 요약만 받은 사용자 — 거기서 찾지 못한 선행은 지워진 것인지 알 수 없으므로 그대로 둠
  _relinkRows(data, byOld, byUid, partial) {
    // 요구사항 _uid 연동 현행화 (REQ ID 변경 시 WBS reqId 자동 추적)
    const reqByUid = new Map();
    const reqById = new Map();
    if (typeof reqMasterData !== "undefined" && Array.isArray(reqMasterData)) {
      reqMasterData.forEach(r => {
        if (!r) return;
        if (r._uid) reqByUid.set(r._uid, r);
        if (r.id) reqById.set(String(r.id), r);
      });
    }

    data.forEach(it => {
      if (!it) return;
      // 1) 요구사항 ID 현행화
      if (it.reqUid && reqByUid.has(it.reqUid)) {
        it.reqId = reqByUid.get(it.reqUid).id;
      } else if (it.reqId && reqById.has(String(it.reqId))) {
        const hit = reqById.get(String(it.reqId));
        if (hit && hit._uid) it.reqUid = hit._uid;
      }
      // 2) 선행 Task: predUids 우선 해석 → 없으면 기존 pred(이전 ID)로 보완 후 predUids 저장
      //  관계 종류 · 여유일(SS+3 등)은 번호가 바뀌어도 그대로 붙여 둠
      const rel = new Map(), was = this.preds(it);
      was.forEach(p => { const t = byOld.get(p.id) || byUid.get(p.id); rel.set(t && t._uid ? t._uid : p.id, p); });
      const withRel = (target, key, k) => { const p = rel.get(key) || (k === undefined ? null : was[k]); return this.predText(Object.assign({}, p || { type: "FS", lag: 0 }, { id: String(target.id) })); };
      if (Array.isArray(it.predUids) && it.predUids.length) {
        const aliveUids = [];
        const resolvedIds = [], lined = was.length === it.predUids.length;
        it.predUids.forEach((uid, k) => {
          const target = byUid.get(uid);
          if (target && target !== it && target.id && !aliveUids.includes(uid)) {
            aliveUids.push(uid);
            resolvedIds.push(withRel(target, uid, lined ? k : undefined));   // 번호가 밀려 글자로 못 찾으면 같은 자리의 관계 종류 · 여유일
          } else if (!target && partial && lined) {
            aliveUids.push(uid);
            resolvedIds.push(this.predText(was[k]));
          }
        });
        it.predUids = aliveUids;
        it.pred = resolvedIds.join(", ");
      } else if (it.pred) {
        const nextUids = [];
        const ids = this.preds(it).map(p => {
          const target = byOld.get(p.id);
          if (target && target !== it) {
            if (target._uid && !nextUids.includes(target._uid)) nextUids.push(target._uid);
            return withRel(target, target._uid || p.id);
          }
          return this.predText(p);
        }).filter(p => p && this.parsePred(p).id !== String(it.id));
        if (nextUids.length) it.predUids = nextUids;
        it.pred = ids.join(", ");
      }
    });
  },

  // o.preview: 미리 보기(자료 사본) — 다른 자료(외부 의존)와 번호 바뀜 기록을 건드리지 않음
  sortAndAutoNumber(data, o) {
    const prevIds = new Map(data.map(it => [it, it.id]));
    const l1Index = this._orderBySystem(data);

    this._numberRows(data, l1Index);

    this.markLeafNodes(data);
    const idMap = new Map();
    data.forEach(it => {
      const old = prevIds.get(it);
      if (old && old !== it.id) idMap.set(old, it.id);
    });
    if (!(o && o.preview)) this.lastIdMap = idMap.size ? idMap : null;
    // 모든 WBS 행에 불변 _uid 부여 + 선행 Task(_uid 기반 predUids) 및 요구사항(reqUid) 자동 현행화
    this.ensureUids(data);
    const byOld = new Map();
    const byUid = new Map();
    prevIds.forEach((old, it) => { if (old) byOld.set(String(old), it); });
    data.forEach(it => { if (it && it._uid) byUid.set(it._uid, it); });
    // 다른 서브시스템 요약 행(WbsRef)도 연결 대상 — 없으면 담당 서브시스템만 받은 사용자의 계산에서 다른 서브시스템 선행 · 외부 의존 연결이 지워짐
    const refs = (typeof WbsRef !== "undefined" ? WbsRef.rows : []).filter(Boolean);
    refs.forEach(r => { if (!byOld.has(String(r.id))) byOld.set(String(r.id), r); if (r._uid && !byUid.has(r._uid)) byUid.set(r._uid, r); });

    this._relinkRows(data, byOld, byUid, refs.length > 0);
    // 외부 의존의 관련 Task 도 같은 규칙으로 따라감
    if (!(o && o.preview) && typeof dependencyData !== "undefined" && Array.isArray(dependencyData)) Metrics.depRelink(dependencyData, byOld, byUid, refs.length > 0);
  }
}));

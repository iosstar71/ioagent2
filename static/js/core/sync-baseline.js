// 기준본(마지막으로 받은 · 저장한 상태)과 바뀐 것 찾기 — SyncManager 의 한 부분 (저장 · 새로고침은 data-store.js)

// 기준본 원본 값: 파티션 → 값. JSON 글로 들고 있다가 꺼낼 때 풂 (열 때 모든 자료를 글 → 값으로 다시 풀지 않음 — 대형 0.4초)
//  꺼낸 값은 기억 (그 자리에서 고쳐도 남음 — BodyLoad.attach)
class LazyVals extends Map {
  constructor() { super(); this._raw = new Map(); }
  setRaw(p, s) { this._raw.set(p, s); }
  _take(p) { const s = this._raw.get(p); this._raw.delete(p); super.set(p, s === undefined ? undefined : JSON.parse(s)); }
  get(p) { if (this._raw.has(p)) this._take(p); return super.get(p); }
  has(p) { return this._raw.has(p) || super.has(p); }
  set(p, v) { this._raw.delete(p); return super.set(p, v); }
  delete(p) { const a = this._raw.delete(p); return super.delete(p) || a; }
  get size() { return this._raw.size + super.size; }
  _all() { [...this._raw.keys()].forEach(p => this._take(p)); }
  keys() { this._all(); return super.keys(); }
  values() { this._all(); return super.values(); }
  entries() { this._all(); return super.entries(); }
  forEach(f, t) { this._all(); return super.forEach(f, t); }
  [Symbol.iterator]() { this._all(); return super[Symbol.iterator](); }
}

Object.assign(SyncManager, {
  // ---- 기준본 관리 ----
  // defer: 프로젝트를 열 때 · 전체 새로고침 — 기준본(모든 자료의 비교 문자열 + 복사본, 대형에서 2초 가까이)은 첫 화면을 그린 뒤 만듦.
  //  그 사이 사람이 누르거나 치면(맨 먼저 받는 window 캡처) · 프로그램이 기준본을 읽으면 그 자리에서 먼저 만듦 → 고친 것을 놓치지 않음
  setBaseline(keys, revs, defer) {
    const list = keys || DataRegistry.KEYS;
    if (defer) {
      const pend = this._pendingBase || (this._pendingBase = new Set());
      list.forEach(k => pend.add(k));
      this._revsOf(list, revs);
      this._armBaseline();
      return;
    }
    this.ensureBaseline();
    this._buildBase(list);
    this._revsOf(list, revs);
    this.updateIndicators();
  },
  // 기준본은 첫 화면을 그린 뒤 조금씩 (한 조각 약 30ms) 만듦 — 대형 자료에서 화면이 1초 가까이 멈추지 않게.
  //  사용자가 무엇이든 누르거나 비교가 필요하면(diff · 저장) 남은 것을 바로 끝냄
  //  keys 를 주면 그 묶음만 바로 끝냄 (나머지는 뒤에서 계속 — 예: 설정만 비교할 때 주간보고 2년치를 기다리지 않음)
  ensureBaseline(keys) {
    if (!this._pendingBase && !this._baseJob) return;
    if (!keys) { while (this._baseStep(Infinity)) { /* 남은 조각 모두 */ } return; }
    const finish = job => { for (const [p, v] of job.it) this._basePut(job, p, v); this._base[job.k] = job.canon; this._baseVal[job.k] = job.vals; };
    if (this._baseJob && keys.indexOf(this._baseJob.k) !== -1) { finish(this._baseJob); this._baseJob = null; }
    keys.forEach(k => { if (this._pendingBase && this._pendingBase.has(k)) { this._pendingBase.delete(k); finish(this._baseStart(k)); } });
    if (this._pendingBase && !this._pendingBase.size && !this._baseJob) { this._pendingBase = null; this.updateIndicators(); }
  },
  _basePut(job, p, v) { job.canon.set(p, Partition.canon(job.k, v)); job.vals.setRaw(p, v === undefined ? undefined : JSON.stringify(v)); },
  // 기준본 한 조각 (budget ms 동안) — 남았으면 true
  _baseStep(budget) {
    const t0 = performance.now();
    do {
      if (!this._baseJob) {
        const k = this._pendingBase ? this._pendingBase.values().next().value : undefined;
        if (k === undefined) { this._pendingBase = null; this.updateIndicators(); return false; }
        this._pendingBase.delete(k);
        this._baseJob = this._baseStart(k);
      }
      const job = this._baseJob, nx = job.it.next();
      if (nx.done) { this._base[job.k] = job.canon; this._baseVal[job.k] = job.vals; this._baseJob = null; continue; }
      this._basePut(job, nx.value[0], nx.value[1]);
    } while (performance.now() - t0 < budget);
    return true;
  },
  _baseStart(k) {
    Partition.touch();
    const cur = DataRegistry.get(k);
    Partition.ensureIds(k, cur);
    return { k, canon: new Map(), vals: new LazyVals(), it: Partition.split(k, cur).entries() };
  },
  _armBaseline() {
    if (this._baseArmed) return;
    this._baseArmed = true;
    const now = () => this.ensureBaseline();
    ["pointerdown", "keydown", "input", "paste", "drop"].forEach(t => window.addEventListener(t, now, true));
    // 첫 화면이 그려진 다음 차례부터 조각씩
    const run = () => { if (this._baseStep(30)) setTimeout(run, 0); };
    this._baseTick = () => requestAnimationFrame(() => setTimeout(run, 0));
  },
  _buildBase(list) {
    list.forEach(k => { const pend = this._pendingBase; if (pend) pend.delete(k); });
    list.forEach(k => {
      const job = this._baseStart(k);
      for (const [p, v] of job.it) this._basePut(job, p, v);
      this._base[k] = job.canon;
      this._baseVal[k] = job.vals;
    });
  },
  _revsOf(list, revs) {
    list.forEach(k => {
      if (revs && revs[k]) {
        const r = {};
        Object.keys(revs[k]).forEach(p => { r[p] = typeof revs[k][p] === "object" ? revs[k][p].rev : revs[k][p]; });
        this.baseRevs[k] = r;
      } else if (!this.baseRevs[k]) {
        this.baseRevs[k] = {};
      }
    });
  },

  // 저장소가 계정을 고친 뒤(프로젝트 삭제): 화면 목록 · 비교 기준을 새 저장본으로 — 화면에서 고치던 멤버는 그대로
  syncAccounts(users, revs) {
    const mark = new Map([["projectUsers", new Map([...(this.baselineVal.projectUsers || new Map())].map(([p, v]) => [p, { canon: Partition.canon("projectUsers", v), json: JSON.stringify(v) }]))]]);
    const mine = this._editsSince(mark);
    DataRegistry.set("projectUsers", users);
    this.setBaseline(["projectUsers"], revs);
    this._putBack(mine);
    this.updateIndicators();
  },

  // ---- 변경 감지 ----
  // 반환: { key: { parts:{p:val|null}, base:{p:rev}, blocked:[p...] } }
  diff(keys) {
    const out = {};
    this.ensureBaseline(keys || null);
    (keys || DataRegistry.KEYS).forEach(k => {
      const base = this._base[k];
      if (!base) return;
      const cur = Partition.split(k, DataRegistry.get(k));
      const parts = {}, patch = {}, blocked = [], blockedIn = {};
      const baseVals = this._baseVal[k] || new Map();
      const u = Permission.user(), role = Permission.role();
      const consider = (p, val, row) => {
        if (Permission.canWritePart(k, p, row)) {
          // 행 단위 규칙(자기 등록만 지우기 · 남의 회의는 내 Action Item 만 …) — 어기면 그 파티션은 원복
          if (RowRules.check(k, role, u, val, baseVals.get(p))) blocked.push(p);
          else parts[p] = val;
        } else if (Approvals.kindsOf(k).some(n => Approvals.decisionOnly(n, k === "projectConfig" ? baseVals.get(p) || {} : projectConfig, Approval.roles(), role, val, baseVals.get(p)))) {
          parts[p] = val;   // 자료를 고칠 수 없는 승인자(고객 PMO): 승인 · 반려 · 승인 취소만 (서버 역할이 그 목록만 받음)
        } else if (k === "weeklyReportsData" && ServerRules.reportNumbers({ role, empNo: u.empNo, subsystem: Permission.ownSubsystem() }, val, baseVals.get(p))) {
          parts[p] = val;   // 실적을 나중에 등록한 PL: 다른 보고서의 숫자만 (서버 역할이 숫자 칸만 받음)
        } else if (Permission.fieldOnly(k, p) && val) {
          // 허용 칸만 고치는 역할(멤버 실적 · 상태): 바뀐 칸만 행 단위로 — 그 밖의 변경은 저장 뒤 서버 값으로 돌아감
          const items = RowRules.patch(k, u, val, baseVals.get(p));
          if (items.length) patch[p] = items;
          else blocked.push(p);
        } else { blocked.push(p); blockedIn[p] = val; }
      };
      cur.forEach((v, p) => {
        if (base.get(p) !== Partition.canon(k, v)) consider(p, v, Array.isArray(v) ? null : v);
      });
      base.forEach((_, p) => {
        if (!cur.has(p)) consider(p, null, baseVals.get(p));
      });
      ServerRules.movedOut(blockedIn, Object.fromEntries(Object.keys(parts).map(p => [p, baseVals.get(p)]))).forEach(p => { delete parts[p]; blocked.push(p); });   // 담당 밖으로 옮긴 행: 빠지는 쪽도 안 보냄 (두 서버도 같은 규칙)
      if (Object.keys(parts).length || blocked.length || Object.keys(patch).length) {
        const b = {};
        Object.keys(parts).forEach(p => { b[p] = (this.baseRevs[k] || {})[p] || 0; });
        out[k] = { parts: DataRegistry.clone(parts), base: b, blocked };
        if (Object.keys(patch).length) out[k].patch = patch;
      }
    });
    return out;
  },

  dirtyCount(keys) {
    const d = this.diff(keys);
    let n = 0;
    Object.keys(d).forEach(k => { n += Object.keys(d[k].parts).length + Object.keys(d[k].patch || {}).length; });
    return n;
  },
  isDirty(keys) { return this.dirtyCount(keys) > 0; },

  // 권한 없는 파티션 변경 원복 (기준정보 원복 시 기준일/테마는 개인 화면 설정으로 유지)
  revertBlocked(diffResult) {
    let n = 0;
    Object.keys(diffResult).forEach(k => {
      const blocked = diffResult[k].blocked || [];
      if (!blocked.length) return;
      if (k === "theme") return;
      const baseVals = this.baselineVal[k] || new Map();
      if (!DataRegistry.DEFS[k].part) {
        const v = DataRegistry.clone(baseVals.get(Partition.WHOLE));
        if (k === "projectConfig") {
          // 기준일(reportDate)은 개인 조회 설정으로 유지
          if (v) { v.reportDate = projectConfig.reportDate; projectConfig = v; }
        } else {
          DataRegistry.set(k, v);
        }
        n++;
        return;
      }
      const restore = {};
      blocked.forEach(p => { restore[p] = baseVals.has(p) ? DataRegistry.clone(baseVals.get(p)) : null; });
      DataRegistry.set(k, Partition.merge(k, DataRegistry.get(k), restore));
      n += blocked.length;
    });
    return n;
  },

  blockedSummary(diffResult) {
    const list = [];
    Object.keys(diffResult).forEach(k => {
      const bl = diffResult[k].blocked || [];
      if (!bl.length || k === "theme") return;
      if (k === "projectConfig") {
        const base = (this.baselineVal[k] || new Map()).get(Partition.WHOLE) || {};
        // 기준일 · 내보내기 테마만 다르면 알리지 않음
        const ui = { reportDate: "", exportSettings: null };
        const a = Object.assign({}, base, ui);
        const b = Object.assign({}, projectConfig, ui);
        if (JSON.stringify(a) === JSON.stringify(b)) return;
      }
      const label = DataRegistry.DEFS[k].label;
      const parts = DataRegistry.DEFS[k].part === "system" ? ` [${bl.join(", ")}]` : ` ${bl.length}건`;
      list.push(label + parts);
    });
    return list;
  },
});

["baseline", "baselineVal"].forEach(name => Object.defineProperty(SyncManager, name, {
  get() { this.ensureBaseline(); return name === "baseline" ? this._base : this._baseVal; }
}));

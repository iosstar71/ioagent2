// =============================================================================
// 데이터 저장/동기화 계층 (Data Store & Sync) — 세 파일로 나뉨
//  core/data-registry.js (DataRegistry · Partition · Permission) → core/data-backends.js (ProjectContext · LocalBackend · ServerBackend) → 이 파일 (SyncManager · SyncUI)
// -----------------------------------------------------------------------------
//  - DataRegistry : 프로젝트 데이터셋(13종)의 단일 접근점 (수집/적용/백업/JSON 파일 저장 공통)
//  - Partition    : 데이터셋을 "파티션" 단위로 분할 (서브시스템 단위 / 행 ID 단위 / 전체)
//                   → 충돌 감지와 담당 서브시스템 저장 권한을 같은 단위로 처리
//  - Permission   : 역할(SYS_ADMIN / PM / LEAD / MEMBER)별 파티션 쓰기 권한
//  - LocalBackend : 브라우저 LocalStorage 저장소 (실시간 자동저장 지원)
//  - ServerBackend: 다중 작업자 DB 서버 (토큰 인증, 저장 버튼 방식)
//  - SyncManager  : 변경 감지(기준본 대비), 저장/새로고침, 충돌 경고(덮어쓰기/무시하기), 화면별 툴바
//
//  ※ 이 파일은 app.js 다음, access-control.js 이전에 로드합니다.
// =============================================================================

// -----------------------------------------------------------------------------
// 5. 동기화 관리자
// -----------------------------------------------------------------------------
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

var SyncManager = {
  // baseline (key → Map(part → 비교 문자열)) · baselineVal (key → Map(part → 원본 값 복사) : 권한 없는 변경 원복 · 이력용)
  //  — 아래 Object.defineProperty 의 읽기 함수: 읽는 순간 미뤄 둔 기준본이 있으면 먼저 만듦 (ensureBaseline)
  _base: {},
  _baseVal: {},
  _pendingBase: null,
  _baseJob: null,
  baseRevs: {},     // key → {part: rev}
  _autoTimer: null,
  _busy: false,

  // 화면(탭)별 저장/새로고침 대상 데이터셋
  TAB_KEYS: {
    "tab-mywork": null,
    "tab-dashboard": ["wbsData", "deliverablesData", "reqMasterData", "vocData", "defectData"],
    "tab-matrix": ["wbsData", "deliverablesData", "reqMasterData", "vocData", "defectData"],   // Phase 진척에 산출물 · VOC 구역도 있음
    "tab-gantt": ["wbsData"],
    "tab-wbs": ["wbsData"],
    "tab-req": ["reqMasterData"],
    "tab-voc": ["vocData"],
    "tab-defects": ["defectData"],
    "tab-deliverables": ["deliverablesData"],
    "tab-patch": ["patchData"],
    "tab-dep": ["dependencyData"],
    "tab-staffing": ["staffingData", "projectUsers"],
    "tab-weekly-report": ["weeklyReportsData"],
    "tab-meeting": ["meetingsData"],
    "tab-merge": ["wbsData", "deliverablesData", "reqMasterData", "vocData", "defectData", "subsystemsMeta", "projectConfig", "projectUsers"],
    "tab-notices": ["noticesData", "communicationsData"],
    "tab-master": ["projectConfig", "subsystemsMeta", "standardDeliverablesMeta", "projectUsers"],
    "tab-config": ["projectConfig", "theme", "processTypes"]
  },
  // 화면별 [새로고침]은 그 화면 자료 + 모든 화면이 함께 쓰는 설정 정보(서브시스템 · 멤버 선택 목록, 진척률 기준 · 가중치)도 다시 받음
  //  — 다른 사람이 바꾼 설정이 어느 화면에서 새로고침해도 반영되게. [저장] 범위는 TAB_KEYS 그대로 (다른 화면에서 설정을 저장하지 않게)
  SHARED_KEYS: ["projectConfig", "subsystemsMeta", "projectUsers"],
  refreshKeys(tabId) { const k = this.TAB_KEYS[tabId]; return k ? k.concat(this.SHARED_KEYS.filter(x => k.indexOf(x) === -1)) : null; },

  backend() {
    return (typeof DbConnector !== "undefined" && DbConnector.isServerMode()) ? ServerBackend : LocalBackend;
  },
  // 자동저장은 쓰지 않음: 두 판 모두 [저장]을 눌러야 기록 → [새로고침]으로 마지막 저장 상태로 되돌릴 수 있음
  isAutoSave() { return false; },

  whoAmI() {
    const u = Permission.user();
    return `${u.name || ""}(${u.empNo || ""})`;
  },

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

  // ---- 변경 감지 ----
  // 반환: { key: { parts:{p:val|null}, base:{p:rev}, blocked:[p...] } }
  diff(keys) {
    const out = {};
    this.ensureBaseline(keys || null);
    (keys || DataRegistry.KEYS).forEach(k => {
      const base = this._base[k];
      if (!base) return;
      const cur = Partition.split(k, DataRegistry.get(k));
      const parts = {};
      const blocked = [];
      const patch = {};
      const baseVals = this._baseVal[k] || new Map();
      const u = Permission.user(), role = Permission.role();
      const consider = (p, val, row) => {
        if (Permission.canWritePart(k, p, row)) {
          // 행 단위 규칙(자기 등록만 지우기 · 남의 회의는 내 Action Item 만 …) — 어기면 그 파티션은 원복
          if (RowRules.check(k, role, u, val, baseVals.get(p))) blocked.push(p);
          else parts[p] = val;
        } else if (k === "projectConfig" && Permission.canConfirmBaseline() && RowRules.baselineOnly(val, baseVals.get(p))) {
          parts[p] = val;   // PMO: 기준선 변경안 확정 · 반려만
        } else if (Permission.fieldOnly(k, p) && val) {
          // 허용 칸만 고치는 역할(멤버 실적 · 상태): 바뀐 칸만 행 단위로 — 그 밖의 변경은 저장 뒤 서버 값으로 돌아감
          const items = RowRules.patch(k, u, val, baseVals.get(p));
          if (items.length) patch[p] = items;
          else blocked.push(p);
        } else blocked.push(p);
      };
      cur.forEach((v, p) => {
        if (base.get(p) !== Partition.canon(k, v)) consider(p, v, Array.isArray(v) ? null : v);
      });
      base.forEach((_, p) => {
        if (!cur.has(p)) consider(p, null, baseVals.get(p));
      });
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

  // ---- 저장 ----
  async save(keys, opts = {}) {
    if (typeof ProjectManager !== "undefined" && ProjectManager._switching) return { ok: false, switching: true };
    if (this._busy) { this._pendingSave = { keys, opts }; return { ok: false, busy: true }; }
    // 열기를 취소해 자료를 받지 않은 상태 — 빈 화면을 저장하면 저장본을 지우게 됨
    if (this._notLoaded) { showToast(I18N.t("⚠️ 프로젝트를 열지 않은 상태라 저장할 수 없습니다. 다시 로그인해 프로젝트를 여세요."), "warning"); return { ok: false, notLoaded: true }; }
    // 보관된 프로젝트는 관리자 외에는 읽기 전용
    const proj = ProjectContext.info();
    if (proj && proj.status === "ARCHIVED" && Permission.user().baseRole !== "SYS_ADMIN") {
      if (opts.notify || !this._archivedNotified) showToast("📦 사용 중지(보관)된 프로젝트는 읽기 전용입니다. 변경 내용은 저장되지 않습니다.");
      this._archivedNotified = true;
      return { ok: false, archived: true };
    }
    // 작업자를 고르기 전에는 저장하지 않음 (화면 기본값 정리 등) — 작업자를 고른 뒤 저장
    if (typeof AuthManager !== "undefined" && !AuthManager.currentUser) return { ok: false, notPicked: true };
    const scopeKeys = keys || DataRegistry.KEYS;
    if (opts.notify) await this._saveDrafts(scopeKeys);   // [저장] 단추: 작성 중인 주간보고 · 회의록도 함께
    Partition.touch();   // 저장은 늘 지금 값으로 비교
    // 등록자 · 최종 수정 표시 · 변경 이력 · 허용 칸 반영은 서버 역할(LocalBackend.save · Workgroup store.save)이 함
    const d = this.diff(scopeKeys);
    const blockedList = this.blockedSummary(d);
    const changes = this._changesOf(d);
    // [Workgroup] onlyParts: {key: Set(파티션)} — 체크인할 서브시스템만 저장
    if (opts.onlyParts) Object.keys(changes).forEach(k => {
      const only = opts.onlyParts[k];
      if (!only) return;
      Object.keys(changes[k].parts).forEach(p => { if (!only.has(p)) { delete changes[k].parts[p]; delete changes[k].base[p]; } });
      if (!Object.keys(changes[k].parts).length && !changes[k].patch) delete changes[k];
    });

    if (blockedList.length) {
      const reverted = this.revertBlocked(d);
      if (reverted > 0 || blockedList.length) {
        const own = SubsysList.label(Permission.ownSubsystem());
        showToast(`⛔ 저장 권한 없음: ${blockedList.join(" / ")} 변경은 저장되지 않고 원래 값으로 복원되었습니다. (담당: ${own})`);
      }
    }
    if (!Object.keys(changes).length) {
      if (blockedList.length) this.afterDataApplied(Object.keys(d), true);
      if (opts.notify) showToast("💾 저장할 변경 내용이 없습니다. (최신 상태)");
      if (typeof GridPaste !== "undefined" && GridPaste.clearDirty) GridPaste.clearDirty();
      if (typeof ReportView !== "undefined") ReportView.noteSaved();
      this._afterSaveFile(opts);
      this.updateIndicators();
      return { ok: true, nothing: true };
    }
    return this._commit(changes, !!opts.force, opts);
  },

  // 보낼 변경: 파티션(parts · base) + 허용 칸만 고치는 역할의 바뀐 칸(patch — 서버 역할이 저장본 행에 얹음)
  _changesOf(d) {
    const changes = {};
    Object.keys(d).forEach(k => {
      if (Object.keys(d[k].parts).length || d[k].patch) changes[k] = Object.assign({ parts: d[k].parts, base: d[k].base }, d[k].patch ? { patch: d[k].patch } : {});
    });
    return changes;
  },

  // [Standalone] 사람이 누른 저장이면 JSON 파일도 남김 (SaveFolder — Standalone 에만 있음)
  _afterSaveFile(opts) {
    if (!this.backend().files || !(opts.forceFile || opts.notify) || typeof SaveFolder === "undefined") return;
    SaveFolder.afterSave().catch(e => console.error("[SaveFolder]", e));
  },

  async _commit(changes, force, opts) {
    this._busy = true;
    this.setStatus("저장 중...", "busy");
    let res;
    try {
      res = await this.backend().save(changes, force, this.whoAmI(), opts);
    } finally {
      this._busy = false;
    }
    if (res.locked && typeof LockManager === "object") {
      this.setStatus("저장 안 됨 (체크아웃)", "warn");
      return LockManager.onBlocked(changes, res.locked, opts);
    }
    if (res.conflict) {
      // 먼저 행 단위로 자동 합치기 — 같은 행 · 같은 칸을 둘 다 바꾼 경우에만 고르게 함
      if (!opts._merged) { const m = await this._autoMerge(changes, res.conflicts, opts); if (m) return m; }
      this.setStatus("저장 충돌", "warn");
      return this.handleConflict(changes, res.conflicts, opts);
    }
    if (!res.ok) {
      this.setStatus("저장 실패", "error");
      showToast(`❌ 저장 실패: ${res.error || "알 수 없는 오류"}${res.network ? " — 서버 연결을 확인하세요. (변경 내용은 화면에 유지됩니다)" : ""}`);
      return res;
    }
    const savedKeys = Object.keys(res.data || {});
    BodyLoad.markSaved(changes);
    DataRegistry.apply(res.data, savedKeys);
    if (opts.noRender) { this.setBaseline(savedKeys, res.revs); this.updateIndicators(); }
    else this.afterDataApplied(savedKeys, false, res.revs);
    if (typeof LockManager === "object" && LockManager.active()) LockManager.afterSave();
    if (res.blocked && res.blocked.length) {
      showToast(`⛔ 서버 권한 검증: ${res.blocked.join(", ")} 변경은 저장되지 않았습니다.`);
    }
    const cnt = Object.keys(changes).reduce((a, k) => a + Object.keys(changes[k].parts).length + Object.keys(changes[k].patch || {}).length, 0);
    if (res.rowRefused && res.rowRefused.length) {
      showToast(I18N.tf("⚠️ PL 이 바꾼 Task {n}건은 저장하지 않았습니다 (지움 · 옮김 · 하위 생김 · 담당 바뀜): {ids} — 최신 화면에서 다시 확인하세요", { n: res.rowRefused.length, ids: res.rowRefused.map(c => c.id).join(", ") }), "warning");
    }
    if (res.rowConflicts && res.rowConflicts.length) {
      showToast(I18N.tf("⚠️ 다른 사람이 먼저 고친 Task {n}건은 저장하지 않고 최신 값으로 바꿨습니다: {ids}", { n: res.rowConflicts.length, ids: res.rowConflicts.map(c => c.id).join(", ") }), "warning");
    }
    this.setStatus(`저장됨 (${DayUtil.clock()})`, "ok");
    if (typeof GridPaste !== "undefined" && GridPaste.clearDirty) GridPaste.clearDirty();
    this._afterSaveFile(opts);
    if (opts.notify) {
      const labels = Object.keys(changes).map(k => DataRegistry.DEFS[k].label).join(", ");
      showToast(`💾 저장 완료: ${labels} (${cnt}개 단위 변경 · ${this.backend().shortLabel})`);
    }
    if (this._pendingSave) {
      const p = this._pendingSave;
      this._pendingSave = null;
      setTimeout(() => this.save(p.keys, p.opts), 50);
    }
    return { ok: true };
  },

  // 다른 사람이 먼저 저장한 서브시스템: 서버 최신본에 내가 바꾼 행만 다시 얹어 저장 (RowMerge) → 합친 결과 · 못 합치면 null
  //  행 하나가 한 단위인 자료(회의 · 공지 …)와 단위를 통째로 지운 경우는 기존 창으로
  async _autoMerge(changes, conflicts, opts) {
    const keys = [...new Set(conflicts.map(c => c.key))];
    if (keys.some(k => (DataRegistry.DEFS[k] || {}).part !== "system")) return null;
    const res = await this.backend().load(keys);
    if (!res.ok) return null;
    if (Array.isArray(res.data.wbsData)) WbsRef.take(res.data);
    const plan = {};
    for (const c of conflicts) {
      const mine = (changes[c.key] || {}).parts ? changes[c.key].parts[c.part] : undefined;
      if (!Array.isArray(mine)) return null;
      const base = (this.baselineVal[c.key] || new Map()).get(c.part) || [];
      const m = RowMerge.merge(c.key, base, mine, Partition.split(c.key, res.data[c.key]).get(c.part) || []);
      if (m.clashes.length) return null;
      (plan[c.key] = plan[c.key] || {})[c.part] = m.rows;
    }
    keys.forEach(k => {
      // 화면 = 합친 단위 + 내가 고치던 다른 단위(서버와 같은 버전) + 그 밖은 서버 최신, 기준본 = 서버 최신
      const oldCanon = this.baseline[k] || new Map(), cur = Partition.split(k, DataRegistry.get(k)), keep = Object.assign({}, plan[k]);
      cur.forEach((v, p) => { if (!(p in keep) && oldCanon.get(p) !== Partition.canon(k, v)) keep[p] = v; });
      DataRegistry.set(k, res.data[k]);
      this.setBaseline([k], res.revs);
      DataRegistry.set(k, Partition.merge(k, DataRegistry.get(k), keep));
    });
    this.afterDataApplied(keys, true);
    const r = await this.save(null, Object.assign({}, opts, { _merged: true, notify: false }));
    if (r && r.ok) showToast(I18N.tf("🔀 다른 사람이 먼저 저장한 {n}개 단위와 행 단위로 합쳐 저장했습니다.", { n: conflicts.length }));
    return r;
  },

  // 다른 작업자가 먼저 저장한 데이터가 있을 때: 덮어쓰기 / 무시하기 / 취소
  handleConflict(changes, conflicts, opts) {
    return new Promise(resolve => {
      const lines = conflicts.map(c => {
        const def = DataRegistry.DEFS[c.key] || { label: c.key };
        const part = c.part && c.part !== Partition.WHOLE ? ` [${c.part}]` : "";
        return `• ${def.label}${part} — ${c.by || "다른 멤버"} ${c.at ? "(" + c.at + ")" : ""}`;
      });
      SyncUI.openConflictModal(lines, async choice => {
        if (choice === "overwrite") {
          resolve(await this._commit(changes, true, opts));
        } else if (choice === "ignore") {
          // 충돌 단위는 다른 작업자 저장본을 받아오고, 충돌이 없는 내 변경만 저장
          const conflictSet = new Set(conflicts.map(c => c.key + "\u0000" + c.part));
          const remaining = {};
          Object.keys(changes).forEach(k => {
            const parts = {};
            const base = {};
            Object.keys(changes[k].parts).forEach(p => {
              if (!conflictSet.has(k + "\u0000" + p)) { parts[p] = changes[k].parts[p]; base[p] = changes[k].base[p]; }
            });
            if (Object.keys(parts).length) remaining[k] = { parts, base };
          });
          const conflictKeys = [...new Set(conflicts.map(c => c.key))];
          await this.reloadParts(conflictKeys, conflictSet);
          if (Object.keys(remaining).length) resolve(await this._commit(remaining, false, opts));
          else { showToast("↩️ 내 변경을 무시하고 다른 멤버가 저장한 최신 데이터를 불러왔습니다."); resolve({ ok: true }); }
        } else {
          this.setStatus("저장 취소 (미저장 변경 유지)", "warn");
          resolve({ ok: false, cancelled: true });
        }
      });
    });
  },

  // 충돌 파티션만 서버 최신본으로 교체 (나머지 내 변경은 유지)
  async reloadParts(keys, conflictSet) {
    const res = await this.backend().load(keys);
    if (!res.ok) { showToast("❌ 최신 데이터 조회 실패: " + (res.error || "")); return; }
    if (Array.isArray(res.data.wbsData)) WbsRef.take(res.data);   // 다른 서브시스템 요약(_ref)은 표에 넣지 않음
    keys.forEach(k => {
      const serverVal = res.data[k];
      const serverParts = Partition.split(k, serverVal);
      const replace = {};
      conflictSet.forEach(entry => {
        const [ck, p] = entry.split("\u0000");
        if (ck !== k) return;
        replace[p] = serverParts.has(p) ? serverParts.get(p) : null;
      });
      const merged = DataRegistry.DEFS[k].part ? Partition.merge(k, DataRegistry.get(k), replace) : serverVal;
      // 기준본은 서버 최신본으로, 화면값은 충돌 단위만 교체
      DataRegistry.set(k, serverVal);
      this.setBaseline([k], res.revs);
      DataRegistry.set(k, merged);
    });
    this.afterDataApplied(keys, true);
  },

  // ---- 새로고침 ----
  // 화면 설정(기준일 · 테마)과 처음 열 때의 기본값 정리는 묻지 않고 바로 기록 (Standalone — 작업 자료는 [저장]을 눌러야 기록)
  // opts.noRender: 화면이 이미 그 값으로 그려져 있을 때(테마) — 저장 뒤 화면을 다시 그리지 않음 (큰 WBS 에서 1초 넘게 걸림)
  // 프로그램이 한 자료 변환(Migrate.pending)을 조용히 기록 — 변환이 기준본보다 먼저 돌면 「바뀜」으로 보이지 않아
  //  열 때마다 다시 변환하고 전체를 비교했음(대형 2초) → 그 묶음만 바뀐 것으로 표시해 그 묶음만 저장
  async saveMigrated() {
    const keys = [...Migrate.pending];
    if (!keys.length || !this.backend().quietSave || this._notLoaded || !AuthManager.currentUser) return;
    Migrate.pending.clear();
    this.ensureBaseline();
    keys.forEach(k => { const b = this._base[k]; if (b) b.forEach((v, p) => b.set(p, "\u0000migrated")); });
    const r = await this.save(keys, { notify: false });
    if (!r || !r.ok) keys.forEach(k => Migrate.pending.add(k));
  },
  async saveSettingsQuiet(opts = {}) {
    if (!this.backend().quietSave || this._busy || this._suspendAuto) return;
    if (typeof AuthManager !== "undefined" && !AuthManager.currentUser) return;
    if (this.isDirty(["projectConfig"])) await this.save(["projectConfig"], { notify: false, noRender: !!opts.noRender });
  },
  // [저장]을 누르면 작성 중인 주간보고 · 회의록 초안도 저장 (그대로 두면 화면을 옮길 때마다 "미저장"을 물음)
  async _saveDrafts(scopeKeys) {
    try {
      if (scopeKeys.indexOf("weeklyReportsData") !== -1 && typeof WeeklyReportManager !== "undefined" && WeeklyReportManager.currentWeekReport && WeeklyReportManager.isDirty()) await WeeklyReportManager.completeReport(false);
      if (scopeKeys.indexOf("meetingsData") !== -1 && typeof MeetingManager !== "undefined" && MeetingManager.isDraftDirty && MeetingManager.isDraftDirty()) await MeetingManager.completeMinutes(false);
    } catch (e) { console.warn("[SyncManager] draft save failed", e); }
  },
  // 새로고침 때 화면에서 고른 조건(필터 · 검색어)은 그대로 둠: 다시 그린 뒤 같은 값으로 되돌림
  _captureUiState() {
    const out = [];
    document.querySelectorAll(".tab-pane select[id], .tab-pane input[id]").forEach(el => {
      if (!/filter|search|select|view|sort|level|range|month|week/i.test(el.id) || /^cfg|^pm|^reg|^modal|^new/i.test(el.id)) return;
      if (el.type === "file" || el.type === "password") return;
      out.push([el.id, el.type === "checkbox" ? el.checked : el.value]);
    });
    return out;
  },
  _restoreUiState(saved) {
    const changed = [];
    saved.forEach(([id, v]) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.type === "checkbox") { if (el.checked !== v) { el.checked = v; changed.push(el); } return; }
      if (el.value === v) return;
      if (el.tagName === "SELECT" && !Array.prototype.some.call(el.options, o => o.value === v)) return;
      el.value = v; changed.push(el);
    });
    this._suspendAuto = true;
    try { changed.forEach(el => el.dispatchEvent(new Event(el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "keyup", { bubbles: true }))); }
    finally { this._suspendAuto = false; }
  },

  async refresh(keys, opts = {}) {
    const scopeKeys = keys || DataRegistry.KEYS;
    if (!opts.skipConfirm && this.isDirty(scopeKeys)) {
      const choice = await SyncUI.ask(
        "🔄 새로고침 확인",
        `저장하지 않은 변경 ${this.dirtyCount(scopeKeys)}건이 있습니다.\n새로고침하면 마지막으로 저장된 자료로 화면이 바뀝니다 (저장하지 않은 변경은 사라짐).`,
        [
          { id: "save", label: "💾 저장 후 새로고침", cls: "btn-primary" },
          { id: "discard", label: "🗑️ 변경 버리고 새로고침", cls: "btn-danger" },
          { id: "cancel", label: "취소", cls: "btn-secondary" }
        ]
      );
      if (choice === "cancel") return { ok: false, cancelled: true };
      if (choice === "save") {
        const r = await this.save(scopeKeys, { notify: false });
        if (!r.ok && !r.nothing) return r;
      }
    }
    this.setStatus("불러오는 중...", "busy");
    // [SimpleL] 전체 새로고침 = 폴더의 원본 파일이 더 새로우면 그것부터 읽음 (SaveFolder)
    if (!keys && this.backend().files && typeof SaveFolder !== "undefined") {
      try { await SaveFolder.loadOriginal(); } catch (e) { console.error("[SaveFolder] original", e); }
    }
    const res = await this.backend().load(scopeKeys);
    if (!res.ok) {
      this.setStatus("조회 실패", "error");
      if (!opts.silent) showToast("❌ 데이터 새로고침 실패: " + (res.error || ""));
      return res;
    }
    const loadedKeys = scopeKeys.filter(k => k in res.data);
    const uiState = this._captureUiState();
    DataRegistry.apply(res.data, loadedKeys);
    if (!keys) this._notLoaded = false;
    this.afterDataApplied(loadedKeys, false, res.revs, !keys);
    this._restoreUiState(uiState);
    // [전체 새로고침]은 프로젝트 목록(머리줄 선택 상자 · 프로젝트 관리 표)도 다시 받음 — 다른 사람이 추가 · 삭제한 프로젝트
    if (!keys) {
      try { if (projectConfig && projectConfig.projectName && ProjectManager.syncLocalName) ProjectManager.syncLocalName(projectConfig.projectName); if (typeof AuthManager !== "undefined" && AuthManager.syncCurrentUserFromStore) AuthManager.syncCurrentUserFromStore(); await ProjectManager.refreshList(); ProjectManager.renderSelector(); ProjectManager.renderList(); }
      catch (e) { console.warn("[SyncManager] project list refresh failed", e); }
    }
    this.setStatus(`최신 (${DayUtil.clock()})`, "ok");
    if (!opts.silent) {
      const where = keys ? loadedKeys.map(k => DataRegistry.DEFS[k].label).join(", ") : "전체 데이터";
      showToast(`🔄 새로고침 완료: ${where} — ${this.backend().shortLabel} 최신 저장본 기준으로 진척률을 재계산했습니다.`);
    }
    return { ok: true };
  },

  // 데이터 적용 후 공통 처리: 재계산 → 기준본 갱신 → 화면 재렌더
  afterDataApplied(keys, keepBaseline, revs, deferBase) {
    if (typeof normalizeAndDeduplicateSubsystems === "function" && (keys.includes("subsystemsMeta") || keys.includes("wbsData"))) {
      // 서브시스템 명칭 정규화는 기준정보 편집 시에만 수행 (조회 데이터는 그대로 사용)
    }
    if (typeof WBSEngine !== "undefined" && Array.isArray(wbsData)) {
      WBSEngine.sortAndAutoNumber(wbsData);
      if (typeof WBSEngine.markLeafNodes === "function") WBSEngine.markLeafNodes(wbsData);
      WBSEngine.calculatePlanProgress(wbsData, projectConfig.reportDate);
      WBSEngine.rollup(wbsData);
      if (Array.isArray(vocData)) WBSEngine.fillVocStages(vocData);   // VOC 단계 자동 (기준본에 포함)
    }
    if (!keepBaseline) this.setBaseline(keys, revs, deferBase);
    this._suspendAuto = true;
    try {
      if (typeof populateConfigInputsFromState === "function") populateConfigInputsFromState();
      const rEl = document.getElementById("globalReportDate");
      if (rEl && projectConfig.reportDate) rEl.value = projectConfig.reportDate;
      if (typeof MasterSyncEngine !== "undefined") MasterSyncEngine.syncAll(false, "data-applied");
      if (typeof HomeScreenManager !== "undefined") HomeScreenManager.render();
      if (typeof MeetingManager !== "undefined" && keys.includes("meetingsData")) MeetingManager.onDataReloaded();
      if (typeof WeeklyReportManager !== "undefined" && keys.includes("weeklyReportsData")) WeeklyReportManager.onDataReloaded();
    } finally {
      this._suspendAuto = false;
    }
    if (!keepBaseline && typeof GridPaste !== "undefined" && GridPaste.clearDirty) GridPaste.clearDirty();
    if (this._pendingBase) this._baseTick(); else this.updateIndicators();
  },

  // 최초 로드 (앱 시작 / 작업자 선택 직후)
  async initialLoad() {
    const be = this.backend();
    if (be === LocalBackend) {
      if (!LocalBackend.hasData() && !ProjectContext.isDefault()) {
        // 지워졌거나 없는 프로젝트 → 기본 프로젝트로
        ProjectContext.set(ProjectContext.DEFAULT);
      }
      if (!LocalBackend.hasData()) {
        if (typeof InitialDataLoader !== "undefined" && InitialDataLoader.apply()) {
          const revs = LocalBackend.replaceAll(DataRegistry.collect());
          this.afterDataApplied(DataRegistry.KEYS, false, revs);
          showToast("🚀 처음 실행: 이 브라우저에 빈 프로젝트를 준비했습니다. (관리자: admin)");
          return { ok: true, initial: true };
        }
      }
    }
    const res = await this._openProject(be);
    if (res.cancelled) return res;
    if (!res.ok) {
      showToast("⚠️ 저장소 조회 실패: " + (res.error || "") + " — 화면의 현재 데이터로 동작합니다.");
      this.setBaseline(DataRegistry.KEYS, {});
      return res;
    }
    if (typeof LockManager !== "undefined" && LockManager.restoreHeld) LockManager.restoreHeld();   // [Workgroup] 체크아웃 중 보류한 변경 다시 올림
    return { ok: true };
  },

  // 프로젝트 열기 (두 판 같은 단계): 자료 읽기 → 펼치기 · 계산 → (첫 화면 뒤) 비교 기준본. 진행 상자(FolderTask)에 단계를 보임
  //  - [취소]는 자료를 받는 동안만 (Workgroup 서버 응답 대기). 받은 뒤의 계산은 되돌릴 수 없는 단계라 막음.
  //    SimpleL 은 브라우저 저장소를 이미 열어 둔 상태라 읽기가 바로 끝남 → 처음부터 막음 (오래 걸리는 저장소 열기는 AppBoot.openStore)
  //  - 취소하면 자료를 받지 않은 상태(_notLoaded) — 저장을 막고, 로그인 화면으로 돌아감 (AppBoot.afterLogin)
  async _openProject(be) {
    const local = be === LocalBackend;
    const work = async t => {
      if (local) t.lock();
      t.step(local ? I18N.t("프로젝트 자료를 읽는 중") : I18N.t("서버에서 프로젝트 자료를 받는 중"), 1, 3);
      const res = await t.wait(be.load(null));
      if (!res.ok) return res;
      t.step(I18N.t("진척률을 계산하고 화면을 준비하는 중"), 2, 3);
      await t.wait(new Promise(ok => requestAnimationFrame(() => setTimeout(ok, 0))));   // 단계 글이 먼저 보이게
      t.lock();
      DataRegistry.apply(res.data);
      this.afterDataApplied(DataRegistry.KEYS, false, res.revs, true);
      return { ok: true };
    };
    const noBox = { lock() {}, step() {}, wait: p => p };
    const r = FolderTask.busy() ? await work(noBox) : await FolderTask.run(I18N.t("📂 프로젝트를 여는 중"), work, {
      stallText: local ? I18N.t("⚠️ 응답이 없습니다 — 자료가 크면 시간이 더 걸릴 수 있습니다.")
        : I18N.t("⚠️ 서버가 응답하지 않습니다 — 네트워크 · 서버 상태를 확인하세요. [취소]하면 로그인 화면으로 돌아갑니다."),
      cancelText: I18N.t("⏹ 프로젝트 열기를 취소했습니다. 다른 프로젝트를 고르거나 다시 로그인하세요.")
    });
    this._notLoaded = !r;
    if (r && r.ok) this._loadedAs = String(Permission.user().empNo || "");
    // 다른 프로젝트 자료는 첫 화면을 그린 뒤에 읽어 둠 (시작 때는 지금 프로젝트만 — AppStore.loadLazy)
    setTimeout(() => AppStore.loadLazy(), 1500);
    return r || { ok: false, cancelled: true };
  },
  // 로그인한 뒤 프로젝트 자료를 (다시) 받아야 하는가 — 아직 안 받음 · 열기를 취소함 ·
  //  보는 범위를 거르는 판(권한 표 editions.viewScope)인데 로그인 전 다른 사람 기준으로 받았음
  needsLoad() {
    if (this._notLoaded || this._loadedAs === undefined) return true;
    return !!Edition.get("viewScope") && this._loadedAs !== String(Permission.user().empNo || "");
  },

  // 데이터 일괄 교체(샘플 복원/초기화/백업 복원) 후 저장
  async replaceAllAndSave(notifyText) {
    if (this.backend().inBrowser) {   // 이 브라우저의 자료를 통째로 바꿈 (서버는 덮어쓰기 저장 — 관리자 · PM)
      const revs = LocalBackend.replaceAll(DataRegistry.collect());
      this.afterDataApplied(DataRegistry.KEYS, false, revs);
      this._afterSaveFile({ forceFile: true });   // [SimpleL] 복원 · 초기화 · 가져오기도 작업 폴더의 원본 파일에
      if (notifyText) showToast(notifyText);
      return { ok: true };
    }
    // 서버 모드: 변경분 저장(덮어쓰기) — 관리자 권한 필요
    this.afterDataApplied(DataRegistry.KEYS, true);
    const r = await this.save(null, { notify: false, force: true, lockBypass: true });  // [Workgroup] 복원 · 초기화 (서버가 관리자 · PM 만 허용)
    if (r.ok && notifyText) showToast(notifyText);
    return r;
  },

  // ---- persistChanges() 진입점 ----
  onDataChanged(immediate) {
    Partition.touch();   // 자료가 바뀜 → 「저장 안 한 변경」 비교 글을 새로
    this.updateIndicators();
    if (!this.isAutoSave() || this._suspendAuto) return;
    if (this._autoTimer) clearTimeout(this._autoTimer);
    const run = () => { this._autoTimer = null; this.save(null, { notify: false }); };
    if (immediate) run();
    else this._autoTimer = setTimeout(run, 400);
  },

  flushAutoSave() {
    if (this._autoTimer) {
      clearTimeout(this._autoTimer);
      this._autoTimer = null;
      return this.save(null, { notify: false });
    }
    return Promise.resolve({ ok: true });
  },

  // ---- 표시 ----
  setStatus(text, kind) {
    const el = document.getElementById("storageStatusText");
    const box = document.getElementById("storageStatusBox");
    if (el) el.innerText = text;
    if (box) {
      box.title = text;
      box.setAttribute("data-kind", kind || "");
      if (kind === "ok") { box.classList.add("saved"); setTimeout(() => box.classList.remove("saved"), 1500); }
    }
  },

  updateIndicators() {
    if (this._indTimer) return;
    this._indTimer = setTimeout(() => {
      this._indTimer = null;
      SyncUI.refreshIndicators();
    }, 120);
  }
};

["baseline", "baselineVal"].forEach(name => Object.defineProperty(SyncManager, name, {
  get() { this.ensureBaseline(); return name === "baseline" ? this._base : this._baseVal; }
}));

// -----------------------------------------------------------------------------
// 6. 화면 요소: 공통 툴바(저장/새로고침), 확인 모달, 충돌 모달
// -----------------------------------------------------------------------------
var SyncUI = {
  init() {
    this.injectTabToolbars();
    this.injectHeaderButtons();
    this.refreshIndicators();
    window.addEventListener("beforeunload", e => {
      if (!SyncManager.isAutoSave() && SyncManager.isDirty()) {
        e.preventDefault();
        e.returnValue = "저장하지 않은 변경 내용이 있습니다.";
        return e.returnValue;
      }
    });
  },

  injectHeaderButtons() {
    const zone = document.querySelector(".header-zone-action");
    if (!zone || document.getElementById("btnHeaderSaveAll")) return;
    const old = document.getElementById("btnHeaderManualSave");
    const wrap = document.createElement("span");
    wrap.style.display = "inline-flex";
    wrap.style.gap = "6px";
    wrap.innerHTML = `
      <button id="btnHeaderSaveAll" class="btn btn-primary btn-sm" data-click="SyncManager.save" data-click-args='[null, {"notify": true, "forceFile": true}]' title="모든 화면의 변경 내용을 한 번에 저장합니다.">💾 전체 저장</button>
      <button id="btnHeaderRefreshAll" class="btn btn-secondary btn-sm" data-click="SyncManager.refresh" data-click-args='[null]' title="저장소(DB 서버/로컬)에서 최신 데이터를 다시 불러와 모든 화면을 새로고침합니다.">🔄 전체 새로고침</button>`;
    if (old) old.replaceWith(wrap);
    else zone.prepend(wrap);
  },

  injectTabToolbars() {
    Object.keys(SyncManager.TAB_KEYS).forEach(tabId => {
      const pane = document.getElementById(tabId);
      if (!pane || pane.querySelector(":scope > .sync-toolbar")) return;
      const keys = SyncManager.TAB_KEYS[tabId];
      const bar = document.createElement("div");
      bar.className = "sync-toolbar";
      bar.setAttribute("data-tab", tabId);
      bar.innerHTML = `
        <span class="sync-toolbar-scope">🗂️ ${keys ? keys.map(k => DataRegistry.DEFS[k].label).join(" · ") : "전체 데이터"}</span>
        <span class="sync-toolbar-state" data-keys="${keys ? keys.join(",") : ""}">-</span>
        <button class="btn btn-primary btn-xs" data-click="SyncManager.save" data-click-args="${UiEvents.args(keys || null, { notify: true })}" title="이 화면의 변경 내용을 저장합니다.">💾 저장</button>
        <button class="btn btn-secondary btn-xs" data-click="SyncManager.refresh" data-click-args="${UiEvents.args(SyncManager.refreshKeys(tabId))}" title="이 화면의 데이터를 저장소의 최신 데이터로 다시 불러옵니다.">🔄 새로고침</button>`;
      pane.insertBefore(bar, pane.firstChild);
    });
  },

  // 화면을 옮길 때마다 불림 — 빨라야 함:
  //  ① 미저장 건수는 비교(diff) 한 번으로 모든 화면 툴바의 건수를 셈 (툴바마다 비교하면 화면 수만큼 전체 자료를 다시 봄)
  //  ② 화면 글자는 읽을 때 innerText 를 쓰지 않음 — innerText 는 읽는 순간 전체 화면 배치를 다시 계산함(큰 WBS 에서 1초 가까이)
  //  ③ 바뀐 것이 없으면 쓰지 않음 (쓰면 스타일을 다시 계산함)
  refreshIndicators() {
    if (SyncManager._pendingBase || SyncManager._baseJob) return;   // 기준본을 다 만들면 다시 불림
    const local = SyncManager.isAutoSave();
    const d = SyncManager.diff();
    const count = keys => (keys || Object.keys(d)).reduce((n, k) => n + (d[k] ? Object.keys(d[k].parts).length : 0), 0);
    const put = (el, cls, text) => { if (el.className !== cls) el.className = cls; if (el.textContent !== text) el.textContent = text; };
    document.querySelectorAll(".sync-toolbar-state").forEach(el => {
      const ks = el.getAttribute("data-keys");
      const n = count(ks ? ks.split(",") : null);
      put(el, "sync-toolbar-state " + (n > 0 ? "dirty" : "clean"), n > 0
        ? `● 미저장 변경 ${n}건${local ? " (자동저장 대기)" : ""}`
        : (local ? "✓ 실시간 자동저장" : "✓ 저장됨"));
    });
    const all = count(null);
    const btn = document.getElementById("btnHeaderSaveAll");
    if (btn) put(btn, all > 0 ? "btn btn-warning btn-sm manual-save-dirty" : "btn btn-primary btn-sm", all > 0 ? `💾 전체 저장 (${all})` : "💾 전체 저장");
    const mode = document.getElementById("storageStatusText");
    if (mode && all > 0 && !SyncManager._busy) { const t = local ? "자동저장 대기" : `미저장 ${all}건`; if (mode.textContent !== t) mode.textContent = t; }
    // 머리말 저장 상태는 점 하나 (변경 대기 = 주의 색), 글자는 마우스를 올리면 보임
    const sbox = document.getElementById("storageStatusBox");
    if (sbox) {
      if (sbox.hasAttribute("data-dirty") !== (all > 0)) sbox.toggleAttribute("data-dirty", all > 0);
      if (mode && sbox.title !== mode.textContent) sbox.title = mode.textContent;
    }
    // [Workgroup] 메뉴 배지는 자료가 바뀔 때만 갱신 (예전 2초 주기 갱신 없앰)
    if (document.getElementById("gNav")) MenuBadges.refresh();
    if (typeof LockManager === "object") LockManager.renderBadge();   // Workgroup 체크아웃 (브라우저에도 LockManager 함수가 있어 object 로 확인)
  },

  // 범용 선택 모달 → Promise<choiceId>
  ask(title, message, buttons) {
    return new Promise(resolve => {
      let modal = document.getElementById("syncAskModal");
      if (!modal) {
        modal = document.createElement("div");
        modal.id = "syncAskModal";
        modal.className = "modal-overlay";
        modal.style.cssText = "display:none; position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:10050; align-items:center; justify-content:center;";
        modal.innerHTML = `
          <div class="modal-content u-r-10 u-p-20" style="max-width:520px; width:92%; background:var(--bg-card,#fff); box-shadow:0 12px 32px rgba(0,0,0,0.25);">
            <h3 class="u-mb-10" id="syncAskTitle" style="font-size:var(--fs-lg, 16px);"></h3>
            <div class="u-fs-base u-mb-16 u-c-main" id="syncAskMsg" style="white-space:pre-line; line-height:1.6;"></div>
            <div class="u-gap-8 u-jc-end u-wrap" id="syncAskBtns" style="display:flex;"></div>
          </div>`;
        document.body.appendChild(modal);
      }
      const tr = v => (typeof I18N !== "undefined" ? I18N.t(v, true) : v);
      modal.querySelector("#syncAskTitle").textContent = tr(title);
      modal.querySelector("#syncAskMsg").textContent = message.split("\n").map(line => tr(line)).join("\n");
      const box = modal.querySelector("#syncAskBtns");
      box.innerHTML = "";
      buttons.forEach(b => {
        const el = document.createElement("button");
        el.className = "btn btn-sm " + (b.cls || "btn-secondary");
        el.textContent = tr(b.label);
        el.onclick = () => { modal.style.display = "none"; resolve(b.id); };
        box.appendChild(el);
      });
      modal.style.display = "flex";
      if (typeof I18N !== "undefined") I18N.translateTree(modal);
    });
  },

  openConflictModal(lines, cb) {
    this.ask(
      "⚠️ 저장 충돌 — 다른 멤버가 이미 저장한 데이터가 있습니다",
      "내가 화면을 불러온 이후 아래 데이터를 다른 멤버가 먼저 저장했습니다.\n\n" + lines.join("\n") +
      "\n\n• 덮어쓰기: 내 데이터로 저장합니다. (다른 멤버의 해당 변경은 사라집니다)\n• 무시하기: 충돌된 항목은 다른 멤버의 저장본을 불러오고, 충돌이 없는 내 변경만 저장합니다.",
      [
        { id: "overwrite", label: "⚠️ 덮어쓰기", cls: "btn-danger" },
        { id: "ignore", label: "↩️ 무시하기 (최신본 적용)", cls: "btn-primary" },
        { id: "cancel", label: "취소", cls: "btn-secondary" }
      ]
    ).then(cb);
  }
};



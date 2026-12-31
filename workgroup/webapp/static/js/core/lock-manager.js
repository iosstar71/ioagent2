// =============================================================================
// [Workgroup] 서브시스템 체크아웃 · 체크인 (CheckoutLock) — DB 서버 방식
// -----------------------------------------------------------------------------
//  체크아웃 = 편집 시작(잠금) · 체크인 = 저장하고 잠금 해제 · 체크아웃 취소 = 변경 버리고 해제 · 강제 해제 = PM · 관리자
//  범위: 서브시스템의 WBS · 요구사항 · 산출물 (그 밖의 자료는 체크아웃 없이 저장 — 동시에 고치면 행 단위로 합침)
//  주기 통신 없음: 잠금 현황은 불러오기 · 저장 · 체크아웃/체크인 · [🔄 상태 확인] 때 서버가 함께 알려 줌
//  저장이 막히면(423): 내 변경 백업 다운로드 / 보류(브라우저에 보관, 잠기지 않은 변경만 저장) / 버리고 최신 받기
//  다시 체크아웃할 때 그 사이 다른 사람이 바꿨으면 3자 비교(받았던 때 · 다른 사람 결과 · 내 것)로 합침
//  서버 규칙: server/locks.py · 설정: conf/app.ini [lock] · Enterprise 확장: docs/ENTERPRISE_ROADMAP.md
// =============================================================================
var CheckoutLock = {
  // 체크아웃 = PL · PM 이 고치는 서브시스템 계획 자료 (서버 locks.LOCK_KEYS 와 같음). VOC · 결함 · 패치 · 회의는 체크아웃 없이
  //  저장하고, 다른 사람이 먼저 저장했으면 행 단위로 합침 (SyncManager._autoMerge)
  KEYS: DataSets.keys("lock"),
  // 체크아웃 자료의 종류 · 화면 · 자료 묶음 — 자료 묶음 정의(datasets.js lock · io)와 목록 정의(lists.js tab)에서
  get KIND_KEY() { const o = {}; this.KEYS.forEach(k => { const io = DATASETS[k].io; if (io) o[io.k] = k; }); return o; },
  get TAB_KIND() {
    const o = {};
    Object.keys(this.KIND_KEY).forEach(kind => { const io = DataSets.io(kind), lk = ListKit.byKind(kind), tab = (lk && LISTS[lk].tab) || (io && io.tab); if (tab) o[tab] = kind; });
    return o;
  },
  // 체크아웃 없이 저장하는 화면: 허용 칸만 고치는 역할(멤버의 WBS 실적 · 요구사항 · 산출물 상태)
  noCheckout(kind, sys) { return Permission.fieldOnly(this.KIND_KEY[kind], sys); },
  // PL 이 「멤버 입력도 잠금」으로 잡았나 (대규모 재편성 — 멤버 입력은 보류했다가 체크인 뒤 저장)
  strictByOther(sys) { const h = this.holder(sys); return !!h && !!h.strict && this.byOther(sys); },
  ACTIONS: { CHECKOUT: "체크아웃", CHECKIN: "체크인", CANCEL: "체크인 (변경 버림)", FORCE: "강제 해제", EXPIRE: "만료 해제", RESET: "초기화 · 복원으로 해제" },
  locks: [],
  log: [],
  serverTime: "",

  active() { return typeof Features !== "undefined" && Features.lockMode() !== "off" && !SyncManager.backend().inBrowser; },
  required() { return this.active() && Features.lockMode() === "required"; },
  me() { return String((Permission.user() || {}).empNo || "").toLowerCase(); },
  scope(sys) { return "SUB:" + sys; },
  sysOf(scope) { return String(scope || "").replace(/^SUB:/, ""); },
  holder(sys) { return this.locks.find(l => l.scope === this.scope(sys)) || null; },
  mine(sys) { const h = this.holder(sys); return !!h && String(h.empNo).toLowerCase() === this.me(); },
  byOther(sys) { const h = this.holder(sys); return !!h && String(h.empNo).toLowerCase() !== this.me(); },
  mySystems() { return this.locks.filter(l => l.scope.startsWith("SUB:") && String(l.empNo).toLowerCase() === this.me()).map(l => this.sysOf(l.scope)); },
  isManager() { return Permission.isManager(); },
  hm(t) { return String(t || "").slice(11, 16); },
  who(h) { return h ? `${h.name || h.empNo}` : ""; },

  // 서버 응답의 잠금 현황 반영 (불러오기 · 저장 · 잠금 API 공통)
  update(lk) {
    if (!lk || !Array.isArray(lk.locks)) return;
    this.locks = lk.locks;
    if (Array.isArray(lk.log)) this.log = lk.log;
    if (lk.serverTime) this.serverTime = lk.serverTime;
    this.render();
  },
  async refresh(silent) {
    if (!this.active()) return;
    const res = await ServerBackend.request("/api/locks/list", {});
    if (res.ok) this.update(res);
    else if (!silent) showToast("⚠️ 체크아웃 현황을 불러오지 못했습니다: " + (res.message || ""));
    if (!silent && res.ok) showToast("🔄 체크아웃 현황을 새로 받았습니다.");
  },

  // ---- 체크아웃 ----
  async checkout(systems, opts = {}) {
    if (!this.active()) return showToast("ℹ️ 체크아웃은 DB 서버 방식에서만 씁니다.");
    systems = [].concat(systems).filter(Boolean);
    const res = await ServerBackend.request("/api/locks/checkout", { scopes: systems.map(s => this.scope(s)), memo: opts.memo || "", strict: !!opts.strict });
    this.update(res);
    if (!res.got && !res.ok) { showToast("❌ 체크아웃 실패: " + (res.message || "")); return false; }
    if ((res.taken || []).length) showToast(`⛔ ${res.taken.map(t => `${this.sysOf(t.scope)} — ${this.who(t)} 편집 중 (${this.hm(t.since)}~)`).join(", ")}`);
    if ((res.denied || []).length) showToast(`🚫 ${res.denied.map(s => this.sysOf(s)).join(", ")} 은(는) 담당이 아니어서 체크아웃할 수 없습니다.`);
    const got = (res.got || []).map(s => this.sysOf(s));
    if (!got.length) return false;
    if (opts.reload !== false) await this.syncParts(got);
    if (opts.snapshot !== false) BackupHistoryManager.createBackupSnapshot(`체크아웃(${got.join("+")})`, got.length === 1 ? got[0] : "ALL", false);
    if (!opts.quiet) showToast(I18N.tf("📝 {s} 체크아웃 — 최신 자료로 편집을 시작합니다. 끝나면 [✅ 체크인]을 누르세요.", { s: got.join(", ") }) + " " + this.expiryText());
    return got.length === systems.length;
  },

  // 자동 해제 안내 — 기본은 풀지 않음 (app.ini [lock] lock_hours = 0)
  expiryText() {
    const h = Features.lockHours();
    return h ? I18N.tf("({h}시간 동안 활동이 없으면 자동 해제)", { h }) : I18N.t("(체크인할 때까지 유지 — 로그아웃 · 전환해도 풀리지 않음)");
  },

  // ---- 체크인 (잠금 해제) — 저장하지 않은 변경이 있으면 저장하고 / 버리고 고름 (따로 「체크아웃 취소」 단추 없음) ----
  async checkin(systems) {
    systems = [].concat(systems || this.mySystems()).filter(s => this.mine(s));
    if (!systems.length) return showToast(I18N.t("ℹ️ 체크인할 내 체크아웃이 없습니다."));
    const dirty = this.dirtySystems(SyncManager.withActuals(this.KEYS)).filter(s => systems.includes(s));
    let how = "save";
    if (dirty.length) {
      how = await SyncUI.ask(I18N.tf("체크인 — {s}", { s: systems.join(", ") }), I18N.tf("{s} 에 저장하지 않은 변경이 있습니다.", { s: dirty.join(", ") }),
        [{ id: "save", label: I18N.t("저장하고 체크인"), cls: "btn-primary" }, { id: "drop", label: I18N.t("버리고 체크인"), cls: "btn-danger" }, { id: "close", label: I18N.t("닫기"), cls: "btn-secondary" }]);
      if (how !== "save" && how !== "drop") return;
      if (how === "save") {
        const r = await SyncManager.save(this.KEYS, { notify: false, onlyParts: this.partsFilter(systems) });
        if (!r.ok && !r.nothing) return;
      } else this.revertParts(dirty);
    }
    const res = await ServerBackend.request(how === "drop" ? "/api/locks/cancel" : "/api/locks/checkin", { scopes: systems.map(s => this.scope(s)), memo: "" });
    if (!res.ok) return showToast("❌ " + I18N.tf("체크인하지 못했습니다: {m}", { m: res.message || "" }), "error");
    this.update(res);
    this.clearHold(systems);
    showToast(I18N.tf(how === "drop" ? "✅ {s} 체크인 — 변경을 버리고 잠금을 풀었습니다." : "✅ {s} 체크인 완료 — 잠금을 풀었습니다.", { s: systems.join(", ") }));
  },

  // ---- 강제 해제 (PM · 관리자, 사유 필수) ----
  async forceRelease(sys) {
    if (!this.isManager()) return;
    const h = this.holder(sys);
    if (!h) return;
    const reason = await this.askMemo(`🔓 강제 해제 — ${sys} (${this.who(h)})`, `${this.who(h)} 님의 체크아웃(${this.hm(h.since)}~)을 풉니다. 그 사람의 저장하지 않은 변경은 저장할 때 막히고 백업 안내를 받습니다. 사유를 입력하세요. (필수)`, "강제 해제", true);
    if (!reason) return;
    const res = await ServerBackend.request("/api/locks/force-release", { scopes: [this.scope(sys)], reason });
    if (!res.ok) return showToast("❌ " + (res.message || "강제 해제 실패"));
    this.update(res);
    this.refresh(true);
    showToast(`🔓 ${sys} 잠금을 강제로 풀었습니다. (사유: ${reason})`);
  },

  // ---- 변경 범위 ----
  dirtySystems(keys) {
    const d = SyncManager.diff(keys || this.KEYS);
    const out = new Set();
    Object.keys(d).forEach(k => Object.keys(d[k].parts).forEach(p => out.add(p)));
    return [...out];
  },
  partsFilter(systems) { const o = {}; SyncManager.withActuals(this.KEYS).forEach(k => { o[k] = new Set(systems); }); return o; },
  revertParts(systems) {
    SyncManager.withActuals(this.KEYS).forEach(k => {
      const baseVals = SyncManager.baselineVal[k] || new Map();
      const restore = {};
      systems.forEach(s => { restore[s] = baseVals.has(s) ? DataRegistry.clone(baseVals.get(s)) : null; });
      DataRegistry.set(k, Partition.merge(k, DataRegistry.get(k), restore));
    });
    SyncManager.afterDataApplied(SyncManager.withActuals(this.KEYS), true);
  },
  // 한 서브시스템(파티션)만 기준본 갱신
  _setPartBase(k, p, val, rev) {
    const b = SyncManager.baseline[k] || (SyncManager.baseline[k] = new Map());
    const bv = SyncManager.baselineVal[k] || (SyncManager.baselineVal[k] = new Map());
    const br = SyncManager.baseRevs[k] || (SyncManager.baseRevs[k] = {});
    if (val === undefined || val === null) { b.delete(p); bv.delete(p); } else { b.set(p, Partition.canon(k, val)); bv.set(p, DataRegistry.clone(val)); }
    br[p] = rev || 0;
  },

  // 체크아웃 직후: 그 서브시스템을 서버 최신본으로 (내 변경이 있고 그 사이 남도 바꿨으면 3자 비교)
  async syncParts(systems) {
    const res = await ServerBackend.load(this.KEYS);
    if (!res.ok) { showToast("⚠️ 최신 자료를 받지 못했습니다: " + (res.error || "")); return; }
    if (Array.isArray(res.data.wbsData)) WbsRef.take(res.data);   // 다른 서브시스템 요약(_ref)은 표에 넣지 않음
    const holds = this.readHold();
    const compare = [], fresh = [];
    this.KEYS.forEach(k => {
      const server = Partition.split(k, res.data[k] || []);
      const cur = Partition.split(k, DataRegistry.get(k));
      const baseVals = SyncManager.baselineVal[k] || new Map();
      systems.forEach(p => {
        const sv = server.get(p), mv = cur.get(p);
        const rev = ((res.revs[k] || {})[p] || {}).rev || 0;
        const hold = holds[k + "|" + p];
        const bv = hold ? hold.base : baseVals.get(p);
        const canon = v => Partition.canon(k, v || []);
        const myDirty = canon(mv) !== canon(bv);
        const theirs = canon(sv) !== canon(bv);
        if (!myDirty) { DataRegistry.set(k, Partition.merge(k, DataRegistry.get(k), { [p]: sv === undefined ? null : sv })); fresh.push([k, p, rev]); }
        else if (theirs && canon(sv) !== canon(mv)) compare.push({ k, p, base: bv || [], theirs: sv || [], mine: mv || [] });
        this._setPartBase(k, p, sv, rev);
      });
    });
    if (compare.length) await this.openCompare(compare);
    SyncManager.afterDataApplied(SyncManager.withActuals(this.KEYS), true);
    // 비교 기준 = 화면이 다시 계산한 뒤의 값 (서버 원본으로 두면 조회만 해도 「저장하지 않은 변경」이 됨)
    const now = {};
    fresh.forEach(([k, p, rev]) => { const m = now[k] || (now[k] = Partition.split(k, DataRegistry.get(k))); this._setPartBase(k, p, m.get(p), rev); });
    SyncManager.updateIndicators();
  },

  // ---- 저장이 막혔을 때 (서버 423) ----
  async onBlocked(changes, locked, opts) {
    const byScope = {};
    locked.forEach(l => { byScope[l.part] = l; });
    const systems = Object.keys(byScope);
    const others = systems.filter(s => byScope[s].reason === "LOCKED" || byScope[s].reason === "STRICT");
    const free = systems.filter(s => byScope[s].reason === "CHECKOUT_REQUIRED");
    const rest = this._without(changes, systems);
    if (!others.length) {
      const c = await SyncUI.ask("📝 체크아웃 필요", `${free.join(", ")} 은(는) 체크아웃하지 않아 저장하지 않았습니다.\n체크아웃(편집 잠금)하고 저장할까요? 다른 사람이 그 사이 저장했으면 비교 화면을 보여 줍니다.`,
        [{ id: "co", label: "📝 체크아웃하고 저장", cls: "btn-primary" }, { id: "backup", label: "💾 내 변경 백업 다운로드", cls: "btn-secondary" }, { id: "cancel", label: "닫기", cls: "btn-secondary" }]);
      if (c === "backup") this.downloadMine(free);
      if (c !== "co") { SyncManager.setStatus("저장 안 됨 (체크아웃 필요)", "warn"); return { ok: false, locked: true }; }
      const ok = await this.checkout(free, { reload: false, quiet: true });
      if (!ok) return { ok: false, locked: true };
      return SyncManager._commit(changes, !!opts.force, opts);
    }
    const lines = others.map(s => { const l = byScope[s]; return `• ${s} — ${l.name || l.empNo} 님이 ${this.hm(l.since)}부터 편집 중 (마지막 활동 ${this.hm(l.lastAt)})`; }).join("\n");
    const cnt = Object.keys(changes).reduce((a, k) => a + Object.keys(changes[k].parts).filter(p => others.includes(p)).length, 0);
    const c = await SyncUI.ask("⛔ 다른 사람이 체크아웃 중 — 저장할 수 없습니다", `${lines}\n\n내 변경: ${cnt}개 단위 (저장되지 않음). 어떻게 할까요?\n· 보류: 내 변경을 이 브라우저에 보관하고(새로고침해도 남음) 잠기지 않은 변경만 저장합니다. 그 사람이 체크인한 뒤 체크아웃하면 비교 화면에서 합칩니다.`,
      [{ id: "hold", label: "⏸ 보류 (나머지만 저장)", cls: "btn-primary" }, { id: "backup", label: "💾 내 변경 백업 다운로드", cls: "btn-secondary" },
       { id: "discard", label: "↩️ 내 변경 버리고 새로고침", cls: "btn-danger" }, { id: "cancel", label: "닫기", cls: "btn-secondary" }]);
    if (c === "backup") { this.downloadMine(others); this.hold(others); }
    if (c === "hold") this.hold(others);
    if (c === "discard") {
      const set = new Set();
      Object.keys(changes).forEach(k => others.forEach(p => { if (p in changes[k].parts) set.add(k + "\u0000" + p); }));
      await SyncManager.reloadParts(Object.keys(changes).filter(k => this.KEYS.includes(k)), set);
      this.clearHold(others);
    }
    SyncManager.setStatus(c === "discard" ? "최신 받음" : "보류 중 변경 있음", "warn");
    if ((c === "hold" || c === "backup" || c === "discard") && Object.keys(rest).length) {
      const leftover = free.length ? this._without(rest, free) : rest;
      if (Object.keys(leftover).length) return SyncManager._commit(leftover, !!opts.force, opts);
    }
    return { ok: false, locked: true };
  },
  _without(changes, systems) {
    const out = {};
    Object.keys(changes).forEach(k => {
      const parts = {}, base = {};
      Object.keys(changes[k].parts).forEach(p => {
        if (this.KEYS.includes(k) && systems.includes(p)) return;
        parts[p] = changes[k].parts[p]; base[p] = changes[k].base[p];
      });
      // 허용 칸만 고친 행(patch)도 같은 서브시스템이면 뺌 (「멤버 입력도 잠금」) — 그 밖은 체크아웃과 상관없이 함께 저장
      const patch = {};
      Object.keys(changes[k].patch || {}).forEach(p => { if (!(this.KEYS.includes(k) && systems.includes(p))) patch[p] = changes[k].patch[p]; });
      if (Object.keys(parts).length || Object.keys(patch).length) out[k] = Object.assign({ parts, base }, Object.keys(patch).length ? { patch } : {});
    });
    return out;
  },

  // ---- 보류 (브라우저 보관) ----
  holdKey() { return `IOSTAR_WG_HOLD::${ProjectContext.current}::${this.me()}`; },
  readHold() { try { return JSON.parse(localStorage.getItem(this.holdKey()) || "{}") || {}; } catch (e) { return {}; } },
  writeHold(h) {
    let ok = true;
    try { if (Object.keys(h).length) localStorage.setItem(this.holdKey(), JSON.stringify(h)); else localStorage.removeItem(this.holdKey()); } catch (e) { console.error("[Lock] hold", e); ok = false; }
    this.renderBadge();
    return ok;
  },
  hold(systems) {
    const h = this.readHold();
    const now = DayUtil.stamp();
    this.KEYS.forEach(k => {
      const cur = Partition.split(k, DataRegistry.get(k));
      const base = SyncManager.baselineVal[k] || new Map();
      systems.forEach(p => {
        if (Partition.canon(k, cur.get(p) || []) === Partition.canon(k, base.get(p) || [])) return;
        const prev = h[k + "|" + p];
        h[k + "|" + p] = { rows: DataRegistry.clone(cur.get(p) || []), base: prev ? prev.base : DataRegistry.clone(base.get(p) || []), at: now };
      });
    });
    if (!this.writeHold(h)) return showToast(I18N.t("⛔ 이 브라우저의 저장 공간이 부족해 변경을 보류하지 못했습니다. 화면을 닫지 말고 엑셀로 내려받아 두세요."), "error");
    if (systems.every(s => Permission.fieldOnly("wbsData", s))) return showToast(I18N.tf("⏸ {s} 실적 · 상태 입력을 이 브라우저에 보류했습니다. PL 이 체크인한 뒤 [저장]을 누르면 저장됩니다.", { s: systems.join(", ") }));
    showToast(`⏸ ${systems.join(", ")} 변경을 이 브라우저에 보류했습니다. 그 사람이 체크인한 뒤 [📝 체크아웃]하면 비교해서 합칩니다.`);
  },
  clearHold(systems) {
    const h = this.readHold();
    Object.keys(h).forEach(key => { if (systems.includes(key.split("|")[1])) delete h[key]; });
    this.writeHold(h);
  },
  holdCount() { return Object.keys(this.readHold()).length; },
  // 저장한 뒤: 더 이상 바뀐 것이 없는(저장된) 보류는 지움
  afterSave() {
    const h = this.readHold();
    let changed = false;
    Object.keys(h).forEach(key => {
      const [k, p] = key.split("|");
      const cur = Partition.split(k, DataRegistry.get(k)).get(p) || [];
      const base = (SyncManager.baselineVal[k] || new Map()).get(p) || [];
      if (Partition.canon(k, cur) === Partition.canon(k, base)) { delete h[key]; changed = true; }
    });
    if (changed) this.writeHold(h);
  },
  // 멤버 선택 · 다시 불러온 뒤: 보류한 변경을 화면에 다시 올림 (저장 전 상태로)
  restoreHeld() {
    if (!this.active()) return;
    const h = this.readHold();
    const keys = Object.keys(h);
    if (!keys.length) return;
    keys.forEach(key => {
      const [k, p] = key.split("|");
      if (!this.KEYS.includes(k)) return;
      DataRegistry.set(k, Partition.merge(k, DataRegistry.get(k), { [p]: h[key].rows }));
    });
    SyncManager.afterDataApplied(SyncManager.withActuals(this.KEYS), true);
    const sys = [...new Set(keys.map(x => x.split("|")[1]))];
    showToast(`⏸ 보류 중인 변경 ${keys.length}건(${sys.join(", ")})을 화면에 다시 올렸습니다. [📝 체크아웃]하면 최신 자료와 비교해 저장합니다.`);
  },
  downloadMine(systems) {
    const out = { schemaVersion: `IOSTAR_WG_PENDING_v1`, exportCategory: "MERGE_TABLE", projectId: ProjectContext.current, projectName: ProjectData.currentName(),
      exportedBy: Permission.user().empNo, exportedAt: new Date().toISOString(), targetScope: systems.length === 1 ? systems[0] : "ALL", note: "체크아웃 대기 중 내 변경 — 자료 관리의 [📤 파일 업로드]로 다시 반영할 수 있음" };
    this.KEYS.forEach(k => { out[k] = (DataRegistry.get(k) || []).filter(r => systems.includes(String(r.system || ""))); });
    const name = ExcelSync.stdName("내변경백업", [systems.join("_")], "json");
    ExcelSync._triggerDownload(new Blob([JSON.stringify(out, null, 2)], { type: "application/json;charset=utf-8" }), name);
    showToast(`💾 내 변경을 다운로드했습니다: ${name}`);
  },

  // ---- 3자 비교 ----
  rowKey(k, r) { return k === "deliverablesData" ? `${r.round || ""}|${r.phase || ""}|${r.name || ""}` : String(r.id || ""); },
  rowLabel(k, r) { return k === "deliverablesData" ? `${r.phase || ""} · ${r.name || ""} (${r.round || ""}차)` : `${r.id || ""} ${r.name || r.title || ""}`; },
  LABEL: { wbsData: "WBS", reqMasterData: "요구사항", deliverablesData: "산출물", vocData: "VOC" },
  _cmpRows(items) {
    const rows = [];
    items.forEach(it => {
      const m = (arr) => { const o = new Map(); (arr || []).forEach(r => o.set(this.rowKey(it.k, r), r)); return o; };
      const B = m(it.base), T = m(it.theirs), M = m(it.mine);
      const keys = [...new Set([...T.keys(), ...M.keys(), ...B.keys()])];
      // 같은지: 계산 값(volatile · "_" 로 시작하는 값)과 프로그램이 채우는 행 키(Partition.AUTO_KEYS)는 빼고 비교 — 사람이 고친 것만 다름으로
      const skip = ((DataRegistry.DEFS[it.k] || {}).volatile || []).concat(Partition.AUTO_KEYS);
      const str = v => JSON.stringify(v === undefined ? null : v, (key, val) => (key && (key[0] === "_" || skip.includes(key)) ? undefined : val));
      const eq = (a, b) => str(a) === str(b);
      keys.forEach(key => {
        const b = B.get(key), t = T.get(key), me = M.get(key);
        let state, pick;
        if (eq(me, t)) { state = "same"; pick = "theirs"; }
        else if (eq(me, b)) { state = "theirs"; pick = "theirs"; }
        else if (eq(t, b)) { state = "mine"; pick = "mine"; }
        else { state = "conflict"; pick = ""; }
        if (state === "same") return;
        const any = me || t || b;
        const fields = me && t ? Object.keys(Object.assign({}, t, me)).filter(f => !eq(t[f], me[f]) && !["pProg", "status", "isLeaf"].includes(f)).slice(0, 4) : [];
        rows.push({ k: it.k, p: it.p, key, state, pick, label: this.rowLabel(it.k, any), t, me, fields });
      });
    });
    return rows;
  },
  openCompare(items) {
    return new Promise(resolve => {
      const rows = this._cmpRows(items);
      this._cmp = { items, rows, resolve };
      const st = { mine: ["chip-progress", "내 것만 바뀜"], theirs: ["chip-ready", "다른 사람만 바뀜"], conflict: ["chip-delayed", "둘 다 바뀜"] };
      const desc = r => r.state !== "conflict" ? "" : (!r.t ? "다른 사람이 지움" : !r.me ? "내가 지움" : r.fields.map(f => `${f}: ${escapeHtml(String(r.t[f] ?? ""))} → <b>${escapeHtml(String(r.me[f] ?? ""))}</b>`).join(" · "));
      document.getElementById("lkCmpBody").innerHTML = rows.map((r, i) => `<tr>
          <td>${this.LABEL[r.k]} · ${escapeHtml(r.p)}</td>
          <td>${escapeHtml(r.label)}<div class="mt-desc">${desc(r)}</div></td>
          <td><span class="status-badge-chip ${st[r.state][0]}">${st[r.state][1]}</span></td>
          <td><select class="lk-pick" data-i="${i}"><option value="" ${!r.pick ? "selected" : ""}>— 고르세요 —</option><option value="mine" ${r.pick === "mine" ? "selected" : ""}>내 것</option><option value="theirs" ${r.pick === "theirs" ? "selected" : ""}>다른 사람 것</option></select></td>
        </tr>`).join("") || `<tr><td colspan="4" class="u-tc">차이 없음</td></tr>`;
      const n = rows.filter(r => r.state === "conflict").length;
      document.getElementById("lkCmpSum").textContent = `차이 ${rows.length}행 — 내 것만 ${rows.filter(r => r.state === "mine").length} · 다른 사람만 ${rows.filter(r => r.state === "theirs").length} · 둘 다 ${n} (둘 다 바뀐 행은 골라야 반영됩니다)`;
      const m = document.getElementById("lkCompareModal");
      if (I18N.translateTree) I18N.translateTree(m);
      m.style.display = "flex";
    });
  },
  // 둘 다 바뀐 행만 한꺼번에 고름 (한쪽만 바뀐 행은 자동 선택 그대로)
  pickAll(which) {
    const c = this._cmp;
    document.querySelectorAll("#lkCmpBody .lk-pick").forEach(s => { if (!c || (c.rows[+s.dataset.i] || {}).state === "conflict") s.value = which; });
  },
  compareDone(apply) {
    const c = this._cmp;
    if (!c) return;
    const picks = [...document.querySelectorAll("#lkCmpBody .lk-pick")].map(s => s.value);
    if (apply === "mine" || apply === "theirs") picks.fill(apply);
    else if (picks.some((v, i) => !v && c.rows[i])) return showToast("⚠️ 둘 다 바뀐 행은 [내 것] / [다른 사람 것]을 골라야 합니다.");
    document.getElementById("lkCompareModal").style.display = "none";
    this._cmp = null;
    c.items.forEach(it => {
      const T = (it.theirs || []).slice();
      const chosen = new Map();
      c.rows.forEach((r, i) => { if (r.k === it.k && r.p === it.p) chosen.set(r.key, picks[i] === "mine" ? r.me : r.t); });
      const out = [];
      T.forEach(r => { const key = this.rowKey(it.k, r); if (chosen.has(key)) { const v = chosen.get(key); if (v) out.push(v); chosen.delete(key); } else out.push(r); });
      (it.mine || []).forEach(r => { const key = this.rowKey(it.k, r); if (chosen.has(key) && chosen.get(key)) { out.push(chosen.get(key)); chosen.delete(key); } });
      DataRegistry.set(it.k, Partition.merge(it.k, DataRegistry.get(it.k), { [it.p]: out }));
    });
    showToast("🔀 비교 결과를 화면에 반영했습니다. [💾 저장] 또는 [✅ 체크인]으로 저장하세요.");
    c.resolve(true);
  },

  // ---- 메모 · 사유 입력 창 ----
  // ok = 단추에 쓸 「할 일」, required = 사유를 꼭 씀
  askMemo(title, text, ok, required) {
    return new Promise(resolve => {
      this._memo = { resolve, required };
      document.getElementById("lkMemoTitle").textContent = title;
      document.getElementById("lkMemoText").textContent = text;
      document.getElementById("lkMemoInput").value = "";
      document.getElementById("lkMemoOk").textContent = I18N.t(ok);
      document.getElementById("lkMemoModal").style.display = "flex";
      setTimeout(() => document.getElementById("lkMemoInput").focus(), 50);
    });
  },
  memoDone(ok) {
    const m = this._memo;
    if (!m) return;
    const v = document.getElementById("lkMemoInput").value.trim();
    if (ok && m.required && !v) return showToast("⚠️ 사유를 입력하세요.");
    document.getElementById("lkMemoModal").style.display = "none";
    this._memo = null;
    m.resolve(ok ? v : null);
  },

  // ---- 화면 ----
  kindScope(kind) { return DataIO.scope(kind); },   // 그 화면의 서브시스템 조회 범위 (목록 필터 줄 · WBS)
  // 체크아웃 없이 저장하는 목록 화면 — 같은 자리에 「체크아웃 없이 저장」을 보여 기준을 알림
  get FREE_TABS() { return [...new Set(Object.values(LISTS).map(l => l.tab).filter(Boolean).concat("tab-meeting"))].filter(t => !this.TAB_KIND[t]); },
  // 화면명 배너 오른쪽 [저장] 앞의 체크아웃 표시 (배너를 다시 만드는 화면은 PageHead.normalize 가 부름)
  injectBar(pane) {
    const kind = this.TAB_KIND[pane.id], actions = pane.querySelector(":scope > .page-head > .page-head-actions");
    if (!actions || (!kind && !this.FREE_TABS.includes(pane.id))) return;
    let bar = actions.querySelector(".lk-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "lk-bar";
      if (kind) bar.dataset.kind = kind;
      actions.insertBefore(bar, actions.querySelector(".page-head-sync"));
    }
    this.paintBar(bar, pane);
  },
  injectBars() {
    Object.keys(this.TAB_KIND).concat(this.FREE_TABS).forEach(tab => { const pane = document.getElementById(tab); if (pane) this.injectBar(pane); });
    if (!this._bound) {
      this._bound = true;
      document.addEventListener("change", e => { if (e.target && e.target.closest && e.target.closest(".filter-toolbar, .sub-header-bar")) this.render(); });   // 조회 범위가 바뀌면
    }
  },
  paintBar(bar, pane) {
    const on = this.active(), kind = bar.dataset.kind;
    bar.hidden = !on;
    if (!on) return;
    if (!kind) {
      bar.dataset.state = "none";
      bar.title = I18N.t("이 화면은 체크아웃하지 않고 저장합니다. 다른 사람이 함께 고쳤으면 행 단위로 합칩니다.");
      bar.textContent = I18N.t("체크아웃 없이 저장");
      return;
    }
    const sys = this.kindScope(kind), v = this.barView(kind, sys);
    bar.dataset.state = v.state;
    bar.title = v.note;
    bar.innerHTML = this.barHtml(sys, v);
    Icons.apply(bar);
    pane.classList.toggle("lk-readonly", sys !== "ALL" && this.byOther(sys) && (!this.noCheckout(kind, sys) || this.strictByOther(sys)));
  },
  // 표시할 내용: 상태(색) · 짧은 글 · 자세한 설명(마우스를 올리면 · ▾ 메뉴 맨 위) · 바로 누르는 단추 · 메뉴 항목
  barView(kind, sys) {
    const T = (t, o) => (o ? I18N.tf(t, o) : I18N.t(t)), item = (fn, label, args) => ({ fn, label, args });
    if (sys === "ALL") {
      const mine = this.mySystems(), others = this.locks.filter(l => l.scope.startsWith("SUB:") && !mine.includes(this.sysOf(l.scope)));
      const note = T("내 편집: {a} / 다른 사람: {b}", { a: mine.join(", ") || T("없음"), b: others.map(l => `${this.sysOf(l.scope)}(${this.who(l)})`).join(", ") || T("없음") });
      return { state: mine.length ? "mine" : "all", text: T("나 {a} · 다른 사람 {b}", { a: mine.length, b: others.length }), note: note + "\n" + T("서브시스템을 고르면 체크아웃 · 체크인할 수 있습니다."), items: [] };
    }
    const h = this.holder(sys), who = this.who(h);
    if (this.noCheckout(kind, sys)) return this.strictByOther(sys)
      ? { state: "other", text: T("{w} 재편성 중", { w: who }), note: T("{who} 님이 재편성 중 (멤버 입력도 잠금, {since}~) — 넣은 실적 · 상태는 이 브라우저에 보류했다가 체크인 뒤 저장합니다.", { who, since: this.hm(h.since) }), items: [] }
      : { state: "none", text: T("실적 · 상태 바로 저장"), note: T("내 담당 Task 의 실적 · 상태 칸은 체크아웃 없이 저장합니다 (행 단위).") + (h ? "\n" + T("{w} 편집 중", { w: who }) : ""), items: [] };
    if (!h) {
      const can = Permission.canWriteSubsystem(sys);
      if (!can) return { state: "all", text: T("비어 있음 · 읽기만"), note: T("담당이 아니어서 읽기만 할 수 있습니다."), items: [] };
      return { state: "free", text: T("비어 있음"), note: this.required() ? T("체크아웃해야 저장할 수 있습니다.") : T("비어 있음"), main: item("checkout", T("체크아웃"), [sys]),
        items: [item("checkout", "📝 " + T("체크아웃 (멤버 입력도 잠금)"), [sys, { strict: true }])], hint: T("대규모 재편성(Task 삭제 · 쪼개기 · 이동) 때 — 멤버가 넣는 실적 · 상태도 체크인할 때까지 보류됩니다") };
    }
    if (this.mine(sys)) return { state: "mine", text: T("내가 편집 중"), main: item("checkin", T("체크인"), [[sys]]), items: [],
      note: T("내가 편집 중") + (h.strict ? " · " + T("멤버 입력도 잠금") : "") + ` (${this.hm(h.since)}~ · ${h.expiresAt ? T("만료 {t}, 활동하면 연장", { t: this.hm(h.expiresAt) }) : T("시간 제한 없음")})` };
    return { state: "other", text: T("{w} 편집 중 · 읽기만", { w: who }), note: T("{w} 님이 편집 중 ({s}~ · 마지막 활동 {l}) — 읽기만 할 수 있습니다.", { w: who, s: this.hm(h.since), l: this.hm(h.lastAt) }),
      items: this.isManager() ? [item("forceRelease", T("🔓 강제 해제"), [sys])] : [] };
  },
  barHtml(sys, v) {
    const e = escapeHtml, btn = (x, cls, hint) => `<button type="button" class="btn ${cls}"${cls.includes("lk-main") ? ` data-btn="save"` : ""} data-click="CheckoutLock.${x.fn}"${x.args ? ` data-click-args="${UiEvents.args(...x.args)}"` : ""}${hint ? ` title="${escapeAttr(hint)}"` : ""}>${e(x.label)}</button>`;
    const items = v.items.concat({ fn: "refresh", label: I18N.t("🔄 상태 확인") }, { fn: "openBoard", label: I18N.t("🔐 체크아웃 현황") });
    return `<b${sys === "ALL" ? "" : " data-i18n-skip"}>${e(sys === "ALL" ? I18N.t("체크아웃") : sys)}</b><span class="lk-text" data-i18n-skip>${e(v.text)}</span>`
      + (v.main ? btn(v.main, "btn-xs lk-main") : "")
      + `<span class="drop-menu" data-dd="lock"><button type="button" class="btn btn-xs drop-menu-btn" data-click="PageHead.toggle" data-click-args="${UiEvents.args("lock")}" aria-haspopup="true" aria-expanded="false" aria-label="${escapeAttr(I18N.t("체크아웃 메뉴"))}">▾</button>`
      + `<span class="drop-menu-list" role="menu" hidden><span class="lk-note" data-i18n-skip>${e(v.note)}</span>${items.map(x => btn(x, "btn-sm drop-menu-item", x.args && x.args[1] ? v.hint : "")).join("")}</span></span>`;
  },
  render() {
    this.injectBars();
    this.renderBadge();
    this.renderBoard();
    ScopePick.paint();   // 맨 위 범위 단추의 내 체크아웃 수
  },
  renderBadge() {
    let el = document.getElementById("lkBadge");
    if (!el) {
      const save = document.getElementById("btnHeaderSaveAll");
      if (!save || !save.parentNode) return;
      el = document.createElement("button");
      el.id = "lkBadge";
      el.type = "button";
      el.className = "btn btn-sm lk-badge";
      el.setAttribute("data-click", "CheckoutLock.openBoard");
      save.parentNode.insertBefore(el, save);
    }
    if (!this.active()) { el.style.display = "none"; return; }
    const mine = this.mySystems(), held = this.holdCount();
    const uncheck = this.required() ? this.dirtySystems().filter(s => !this.mine(s)) : [];
    el.style.display = mine.length || held || uncheck.length ? "" : "none";
    el.innerHTML = [mine.length ? `📝 ${mine.map(escapeHtml).join("·")}` : "", held ? `⏸ 보류 ${held}` : "", uncheck.length ? `⚠️ 미체크아웃 변경 ${uncheck.map(escapeHtml).join("·")}` : ""].filter(Boolean).join(" ");
    el.title = "체크아웃 현황 열기";
  },

  // ---- 체크아웃 현황 (스마트 병합 > 🔐 체크아웃 현황) ----
  openBoard() {
    GShell.go("tab-merge");
    SubTabs.show("merge", "locks");
    this.refresh(true);
  },
  renderBoard() {
    const body = document.getElementById("lkBoardBody");
    if (!body) return;
    const note = document.getElementById("lkBoardNote");
    if (!this.active()) {
      body.innerHTML = `<tr><td class="u-tc u-p-14" colspan="6">${SyncManager.backend().inBrowser ? "로컬 저장소 방식에서는 체크아웃을 쓰지 않습니다. 담당 서브시스템만 자료 관리로 올릴 수 있습니다." : "체크아웃 기능이 꺼져 있습니다. (conf/app.ini [lock] lock_mode)"}</td></tr>`;
      if (note) note.textContent = "";
      return;
    }
    if (note) note.textContent = [I18N.t(Features.lockMode() === "required" ? "방식: 체크아웃해야 저장" : "방식: 남이 잡은 것만 막음"), this.expiryText(), I18N.tf("기준 {t} (자동으로 새로고침하지 않음 — [🔄])", { t: this.serverTime || "-" })].join(" · ");
    const subs = getAllSubsystemNames();
    body.innerHTML = subs.map(s => {
      const h = this.holder(s);
      const can = Permission.canWriteSubsystem(s);
      const act = !h ? (can ? `<button class="btn btn-sm" data-btn="save" data-click="CheckoutLock.checkout" data-click-args="${UiEvents.args(s)}">📝 체크아웃</button>` : "-")
        : this.mine(s) ? `<button class="btn btn-sm" data-btn="save" data-click="CheckoutLock.checkin" data-click-args="${UiEvents.args([s])}">✅ 체크인</button>`
        : (this.isManager() ? `<button class="btn btn-sm" data-btn="danger" data-click="CheckoutLock.forceRelease" data-click-args="${UiEvents.args(s)}">🔓 강제 해제</button>` : "-");
      return `<tr><td><b data-i18n-skip>${escapeHtml(s)}</b></td>
        <td>${!h ? `<span class="status-badge-chip chip-ready">비어 있음</span>` : this.mine(s) ? `<span class="status-badge-chip chip-progress">내가 편집 중</span>` : `<span class="status-badge-chip chip-delayed">편집 중</span>`}</td>
        <td>${h ? escapeHtml(this.who(h)) + (h.memo ? `<div class="mt-desc">${escapeHtml(h.memo)}</div>` : "") : ""}</td>
        <td>${h ? `${escapeHtml(this.hm(h.since))} ~ / 활동 ${escapeHtml(this.hm(h.lastAt))}` : ""}</td>
        <td>${h ? escapeHtml(h.expiresAt ? String(h.expiresAt).slice(5, 16) : I18N.t("제한 없음")) : ""}</td>
        <td class="u-nowrap">${act}</td></tr>`;
    }).join("");
    const lb = document.getElementById("lkLogBody");
    if (lb) lb.innerHTML = this.log.length ? this.log.map(l => `<tr><td>${escapeHtml(String(l.at).slice(5, 16))}</td><td>${escapeHtml(this.sysOf(l.scope))}</td><td>${escapeHtml(this.ACTIONS[l.action] || l.action)}</td><td>${escapeHtml(l.name || l.empNo)}</td><td>${escapeHtml(l.by && l.by !== l.empNo ? l.by : "")}</td><td>${escapeHtml(l.memo || "")}</td></tr>`).join("")
      : `<tr><td colspan="6" class="u-tc">기록 없음</td></tr>`;
    if (I18N.translateTree) I18N.translateTree(document.getElementById("mergeLocksPane"));
  }
};
window.CheckoutLock = CheckoutLock;

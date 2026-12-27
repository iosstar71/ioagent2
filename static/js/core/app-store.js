// =============================================================================
// [Project Mgmt Local] 브라우저 저장소 (AppStore) — localStorage 대신 IndexedDB "pprjmgmt" 사용
// -----------------------------------------------------------------------------
//  - 전사 시스템과 같은 주소(xxx.com)를 쓰므로 localStorage(주소 전체가 약 5MB 를 나눠 씀)를 쓰지 않고
//    이 프로그램 전용 IndexedDB 에 저장 (용량이 크고 다른 시스템 자료와 섞이지 않음)
//  - 화면 코드는 그대로 동기 방식으로 씀: 시작할 때 전부 메모리로 읽어 두고, 쓰기는 바로 IndexedDB 에 반영
//  - IndexedDB 를 쓸 수 없는 브라우저(일부 사생활 보호 모드)는 localStorage 에 "pprjmgmt:" 접두어로 저장
//  - 화면을 다시 불러올 때는 AppStore.reload() — 저장이 끝난 뒤 다시 불러옴
// =============================================================================
var AppStore = {
  DB: "pprjmgmt",
  STORE: "kv",
  PREFIX: "pprjmgmt:",
  _m: new Map(),
  _db: null,
  _fallback: false,
  _pending: 0,
  _waiters: [],

  _lazy: new Set(),
  CUR_KEY: "AX_PMYS_CURRENT_PROJECT",   // ProjectContext.KEY — 지금 프로젝트 (그 자료만 먼저 읽음)
  // 프로젝트 자료 열쇠의 프로젝트 ID: 나뉜 조각 "PS::<pid>…" · 예전 한 덩어리 "WBS_ENTERPRISE_SYSTEM_DATA_V164::<pid>"
  projectOf(k) {
    let m = /^PS::([^:]+)/.exec(k);
    if (m) return m[1];
    m = /^WBS_ENTERPRISE_SYSTEM_DATA_V164::([^:]+)$/.exec(k);
    return m ? m[1] : "";
  },
  // 미뤄 둔 다른 프로젝트 자료를 읽음 — 다른 프로젝트를 읽거나 쓰는 곳은 먼저 기다림 (시작 뒤 화면을 그리고 나서도 알아서 읽음)
  loadLazy() {
    if (!this._lazy.size || !this._db) return Promise.resolve();
    if (this._lazyP) return this._lazyP;
    const keys = [...this._lazy];
    this._lazyP = new Promise(resolve => {
      try {
        const tx = this._db.transaction(this.STORE, "readonly"), st = tx.objectStore(this.STORE);
        keys.forEach(k => { st.get(k).onsuccess = e => { if (this._lazy.has(k)) { const v = e.target.result; if (v !== undefined) this._m.set(k, v); this._lazy.delete(k); } }; });
        tx.oncomplete = () => { this._lazyP = null; resolve(); };
        tx.onerror = tx.onabort = () => { console.error("[AppStore] lazy read failed", tx.error); this._warnRead(); this._lazyP = null; resolve(); };
      } catch (e) { console.error("[AppStore] lazy read failed", e); this._warnRead(); this._lazyP = null; resolve(); }
    });
    return this._lazyP;
  },
  // 열쇠 목록 (미뤄 둔 것 포함) — 프로젝트 자료 지우기 · 사용량
  keys() { return [...new Set([...this._m.keys(), ...this._lazy])]; },
  // 여러 항목을 한 번에 (쓰기 한 번 — 프로젝트 자료의 조각들)
  setMany(puts, dels) {
    const P = puts || {}, D = dels || [];
    Object.keys(P).forEach(k => { this._m.set(k, String(P[k])); this._lazy.delete(k); });
    D.forEach(k => { this._m.delete(k); this._lazy.delete(k); });
    if (this._fallback) { Object.keys(P).forEach(k => this.setItem(k, P[k])); D.forEach(k => this.removeItem(k)); return; }
    if (!Object.keys(P).length && !D.length) return;
    this._tx(st => { Object.keys(P).forEach(k => st.put(String(P[k]), k)); D.forEach(k => st.delete(k)); });
  },
  ready() {
    if (this._readyP) return this._readyP;
    // 보고용 HTML: 메모리에만 (이 PC 의 SimpleL 자료와 섞이지 않게 IndexedDB 를 열지 않음 — ReportView)
    if (typeof ReportView !== "undefined" && ReportView.active) { ReportView.seed(this._m); return (this._readyP = Promise.resolve()); }
    this._readyP = new Promise(resolve => {
      const useFallback = why => {
        this._fallback = true;
        console.error("[AppStore] IndexedDB unavailable, using localStorage", why);
        this._warnRead();
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(this.PREFIX)) this._m.set(k.slice(this.PREFIX.length), localStorage.getItem(k));
          }
        } catch (e) { console.warn("[AppStore] localStorage fallback read failed", e); }
        resolve();
      };
      let req;
      try { req = indexedDB.open(this.DB, 1); } catch (e) { return useFallback(e); }
      req.onupgradeneeded = () => { req.result.createObjectStore(this.STORE); };
      // 다른 탭 · 창이 저장소를 잡고 있어 열리지 않음 → 진행 상자에 바로 안내 (AppBoot.openStore)
      req.onblocked = () => { this.blocked = true; FolderTask.stallNow(); };
      req.onerror = () => useFallback(req.error);
      req.onsuccess = () => {
        this._db = req.result;
        try {
          // 열쇠만 먼저 훑고, 지금 프로젝트가 아닌 프로젝트의 자료(나뉜 조각 · 예전 한 덩어리)는 뒤로 미룸 (loadLazy)
          const tx = this._db.transaction(this.STORE, "readonly");
          const st = tx.objectStore(this.STORE);
          const keys = [];
          let cur = "";
          st.get(this.CUR_KEY).onsuccess = e => { cur = String(e.target.result || ""); };
          const kc = st.openKeyCursor();
          kc.onsuccess = () => {
            const c = kc.result;
            if (!c) {
              try { cur = sessionStorage.getItem(this.CUR_KEY) || cur; } catch (e) { /* 탭 저장소 없음 */ }
              const want = keys.filter(k => { const pid = this.projectOf(k); if (pid && pid !== cur && pid !== "DEFAULT") { this._lazy.add(k); return false; } return true; });
              want.forEach(k => { st.get(k).onsuccess = e => this._m.set(k, e.target.result); });
              return;
            }
            keys.push(String(c.key));
            c.continue();
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => useFallback(tx.error);
        } catch (e) { useFallback(e); }
      };
      // 브라우저가 저장소를 임의로 비우지 않도록 요청 (지원 브라우저만)
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    });
    return this._readyP;
  },

  _tx(fn) {
    if (this._fallback || !this._db) return;
    this._pending++;
    try {
      const tx = this._db.transaction(this.STORE, "readwrite");
      fn(tx.objectStore(this.STORE));
      const done = () => { this._pending--; if (!this._pending) { const w = this._waiters; this._waiters = []; w.forEach(f => f()); } };
      // 쓰기 실패(용량 부족 · 값이 너무 큼 등)는 조용히 넘기지 않음 — 콘솔 + 알림
      const fail = () => { console.error("[AppStore] IndexedDB write failed", tx.error); this.writeError = tx.error || true; this._warnWrite(); done(); };
      tx.oncomplete = done;
      tx.onerror = fail;
      tx.onabort = fail;
    } catch (e) { this._pending--; console.error("[AppStore] IndexedDB write failed", e); this.writeError = e; this._warnWrite(); }
  },

  // 쓰기 실패 알림 (몇 초에 한 번) — 저장된 것처럼 보이고 다시 열면 사라지는 일이 없게
  _warnWrite() {
    const now = Date.now();
    if (this._lastWriteWarn && now - this._lastWriteWarn < 10000) return;
    this._lastWriteWarn = now;
    const msg = "⛔ 브라우저 저장소에 저장하지 못했습니다 (자료가 너무 크거나 저장 공간 부족). 다시 열면 이번 변경이 없어질 수 있으니 [프로젝트 파일 저장(JSON)]으로 내려받아 두세요.";
    if (typeof showToast === "function") showToast(msg, "error");
  },
  // 읽기 실패 — 자료가 없는 것처럼 보여 빈 상태로 저장하는 일이 없게 (시작 화면이 뜬 뒤에 보임)
  _warnRead() {
    setTimeout(() => showToast(I18N.t("⛔ 브라우저 저장소를 읽지 못했습니다. 자료가 비어 보여도 저장하지 말고, 브라우저 창을 모두 닫은 뒤 다시 여세요."), "error"), 1500);
  },
  getItem(k) {
    k = String(k);
    if (this._lazy.has(k)) console.warn("[AppStore] read before lazy load:", k);   // 다른 프로젝트를 읽기 전에 loadLazy() 를 기다릴 것
    return this._m.has(k) ? this._m.get(k) : null;
  },
  setItem(k, v) {
    k = String(k); v = String(v);
    this._m.set(k, v);
    this._lazy.delete(k);
    if (this._fallback) {
      try {
        localStorage.setItem(this.PREFIX + k, v);
      } catch (e) {
        const isQuota = e && (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" || e.code === 22 || e.code === 1014);
        if (isQuota) {
          const now = Date.now();
          if (!this._lastQuotaWarn || now - this._lastQuotaWarn > 5000) {
            this._lastQuotaWarn = now;
            const msg = "⚠️ 브라우저 저장소(localStorage) 용량이 가득 찼습니다. [데이터 관리 → 프로젝트 파일 저장(JSON)]으로 즉시 백업한 뒤 불필요한 프로젝트를 정리해 주세요.";
            if (typeof showToast === "function") showToast(msg, "error");
            else console.error(msg);   // 화면이 아직 없을 때 (브라우저 alert 는 쓰지 않음)
          }
        }
        throw e;
      }
      return;
    }
    this._tx(st => st.put(v, k));
  },
  removeItem(k) {
    k = String(k);
    this._m.delete(k);
    this._lazy.delete(k);
    if (this._fallback) { try { localStorage.removeItem(this.PREFIX + k); } catch (e) { console.warn("[AppStore] remove failed", e); } return; }
    this._tx(st => st.delete(k));
  },
  key(i) { return [...this._m.keys()][i] ?? null; },
  get length() { return this._m.size; },
  // 이 프로그램 자료만 지움 (전사 시스템 자료는 그대로)
  clear() {
    const keys = [...this._m.keys()];
    this._m.clear();
    if (this._fallback) { keys.forEach(k => { try { localStorage.removeItem(this.PREFIX + k); } catch (e) { console.warn("[AppStore] remove failed", e); } }); return; }
    this._tx(st => st.clear());
  },
  // 쓰기가 모두 끝날 때까지 기다림
  flush() { return this._pending ? new Promise(r => this._waiters.push(r)) : Promise.resolve(); },
  async reload() { await this.flush(); window.location.reload(); },
  // 사용량 (바이트, 대략)
  usageBytes() {
    let n = 0;
    this._m.forEach((v, k) => { n += (k.length + String(v).length) * 2; });
    return n;
  }
};
window.AppStore = AppStore;

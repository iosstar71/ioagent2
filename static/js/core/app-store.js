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
  _unwritten: new Set(),   // 메모리에는 있지만 저장소에 쓰지 못한 열쇠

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
    const keys = [...new Set([...Object.keys(P), ...D, ...this._unwritten])];
    if (!this._fallback) { if (keys.length) this._tx(keys); return; }
    keys.forEach(k => {
      try {
        if (this._m.has(k)) localStorage.setItem(this.PREFIX + k, this._m.get(k)); else localStorage.removeItem(this.PREFIX + k);
        this._unwritten.delete(k);
      } catch (e) { console.error("[AppStore] localStorage write failed", k, e); this._unwritten.add(k); this._warnWrite(); }
    });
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

  // 열쇠들의 지금 값을 IndexedDB 에 (메모리에 없으면 지움). 쓰지 못한 열쇠는 _unwritten 에 두고 다음 자료 저장(setMany)이 함께 다시 씀
  _tx(keys, clear) {
    if (this._fallback || !this._db) return;
    this._pending++;
    let ended = false, tx = null;
    // 쓰기 하나는 한 번만 끝냄 (두 번 세면 flush 가 끝없이 기다리거나 쓰는 중에 끝난 것으로 봄).
    //  요청이 실패하면 onerror 다음에 onabort 도 오므로 완전히 취소된 onabort 만 봄
    const end = err => {
      if (ended) return;
      ended = true;
      keys.forEach(k => { if (err) this._unwritten.add(k); else this._unwritten.delete(k); });
      if (err) { console.error("[AppStore] IndexedDB write failed", err); this._warnWrite(); }
      this._pending--;
      if (!this._pending) { const w = this._waiters; this._waiters = []; w.forEach(f => f()); }
    };
    try {
      tx = this._db.transaction(this.STORE, "readwrite");
      tx.oncomplete = () => end(null);
      tx.onabort = () => end(tx.error || new Error("aborted"));
      const st = tx.objectStore(this.STORE);
      if (clear) st.clear();
      keys.forEach(k => { if (this._m.has(k)) st.put(this._m.get(k), k); else st.delete(k); });
    } catch (e) {
      if (tx) { try { tx.abort(); } catch (x) { console.warn("[AppStore] abort", x); } }   // 일부만 쓰인 채로 끝나지 않게
      end(e);
    }
  },

  // 쓰기 실패 알림 (몇 초에 한 번) — 저장된 것처럼 보이고 다시 열면 사라지는 일이 없게
  _warnWrite() {
    const now = Date.now();
    if (this._lastWriteWarn && now - this._lastWriteWarn < 10000) return;
    this._lastWriteWarn = now;
    const msg = "⛔ 브라우저 저장소에 저장하지 못했습니다 (자료가 너무 크거나 저장 공간 부족). 다시 열면 이번 변경이 없어질 수 있으니 [프로젝트 파일 저장(JSON)]으로 내려받아 두세요.";
    showToast(msg, "error");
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
  // quiet: 부른 쪽이 줄여서 다시 씀 — 자리가 모자라면 알림 없이 false (Workgroup AppStore 와 같은 약속)
  setItem(k, v, quiet = false) {
    k = String(k); v = String(v);
    this._m.set(k, v);
    this._lazy.delete(k);
    if (this._fallback) {
      try {
        localStorage.setItem(this.PREFIX + k, v);
      } catch (e) {
        const isQuota = e && (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" || e.code === 22 || e.code === 1014);
        if (isQuota && quiet) return false;
        if (isQuota) {
          const now = Date.now();
          if (!this._lastQuotaWarn || now - this._lastQuotaWarn > 5000) {
            this._lastQuotaWarn = now;
            const msg = "⚠️ 브라우저 저장소(localStorage) 용량이 가득 찼습니다. [데이터 관리 → 프로젝트 파일 저장(JSON)]으로 즉시 백업한 뒤 불필요한 프로젝트를 정리해 주세요.";
            if (typeof showToast === "function") showToast(msg, "error");   // debt-ok: 화면이 뜨기 전에도 부름
            else console.error(msg);   // 화면이 아직 없을 때 (브라우저 alert 는 쓰지 않음)
          }
        }
        throw e;
      }
      return true;
    }
    this._tx([k]);
    return true;
  },
  removeItem(k) {
    k = String(k);
    this._m.delete(k);
    this._lazy.delete(k);
    if (this._fallback) { try { localStorage.removeItem(this.PREFIX + k); } catch (e) { console.warn("[AppStore] remove failed", e); } return; }
    this._tx([k]);
  },
  key(i) { return [...this._m.keys()][i] ?? null; },
  get length() { return this._m.size; },
  // 이 프로그램 자료만 지움 (전사 시스템 자료는 그대로)
  clear() {
    const keys = [...this._m.keys()];
    this._m.clear();
    if (this._fallback) { keys.forEach(k => { try { localStorage.removeItem(this.PREFIX + k); } catch (e) { console.warn("[AppStore] remove failed", e); } }); return; }
    this._tx(keys, true);
  },
  // 쓰기가 모두 끝날 때까지 기다림 → 저장소에 다 쓰였으면 true, 쓰지 못한 것이 남았으면 false
  async flush() { if (this._pending) await new Promise(r => this._waiters.push(r)); return !this._unwritten.size; },
  async reload() { await this.flush(); window.location.reload(); },
  // 사용량 (바이트, 대략)
  usageBytes() {
    let n = 0;
    this._m.forEach((v, k) => { n += (k.length + String(v).length) * 2; });
    return n;
  }
};
window.AppStore = AppStore;

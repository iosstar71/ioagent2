// =============================================================================
// IOSTAR-Lens — 저장 (IndexedDB, 이 PC · 이 브라우저 안)
//  - metas    : 메타정보 (id → 규칙)
//  - datasets : 자료 정보 (id → 이름 · 행 수 · 열 정보 · 사전(dict) · 읽은 파일 · 시각)
//  - columns  : 열 자료 ([자료 id, 열 번호] → ArrayBuffer — 코드 · 숫자 그대로, 행 번호 열은 -1)
//  - models   : 자료 모델 (표 · 관계 · 계층 · 계산 측정값 · 상태 구간 설정 · 저장한 보기)
//  표 하나 = 메타정보 하나: 자료 id 는 "ds_<메타정보 id>" — 같은 메타정보로 다시 저장하면 바뀜
//  공유 · 백업은 앱이 만든 JSON 파일 (LensBackup)
//
//  저장소 어댑터 (SimpleL · Workgroup 의 LocalBackend / ServerBackend 와 같은 방식, docs/SERVER_API.md 1)
//   - 화면은 LensStore(창구)만 부르고, 창구가 지금 저장소(local | server)로 넘김
//   - LensLocalBackend : 이 PC 의 IndexedDB (로컬판 — 지금 쓰는 것)
//   - LensServerBackend: Lens 서버판의 /api/lens/* (틀만 — 로컬판에서는 쓰지 않음)
//   - 새 저장소 = 같은 함수(METHODS)를 가진 객체 하나를 backends 에 더함
// =============================================================================
var LensLocalBackend = {
  name: "local",
  label: "이 PC (IndexedDB)",
  available() { return typeof indexedDB !== "undefined"; },
  DB: "iostar-lens",
  VERSION: 2,
  _db: null,

  // 저장소 열기 — 한 번만 (동시에 여러 번 열지 않음)
  //  blocked : 예전 버전 Lens 창이 저장소를 잡고 있어 새 모양으로 못 바꿈 → 기다리지 않고 바로 알림 (그 창을 닫고 새로 고침)
  //  시간 초과: 브라우저가 답하지 않음 → 알림 (영원히 "불러오는 중"으로 두지 않음)
  //  versionchange: 다음 버전이 열리면 이 창이 저장소를 놓아 줌 (다음 버전이 막히지 않게)
  OPEN_TIMEOUT_MS: 8000,
  BLOCKED_MSG: "다른 창(또는 탭)에 열려 있는 IOSTAR-Lens 가 저장소를 쓰고 있어 열 수 없습니다. 다른 Lens 창을 모두 닫은 뒤 이 화면을 새로 고침(F5) 하세요.",
  _opening: null,
  open() {
    if (this._db) return Promise.resolve(this._db);
    if (this._opening) return this._opening;
    this._opening = new Promise((resolve, reject) => {
      let req, done = false;
      const fail = e => { if (done) return; done = true; this._opening = null; reject(e); };
      const timer = setTimeout(() => fail(new Error("저장소(IndexedDB)가 응답하지 않습니다. 다른 Lens 창을 닫고 새로 고침(F5) 하세요.")), this.OPEN_TIMEOUT_MS);
      try { req = indexedDB.open(this.DB, this.VERSION); } catch (e) { clearTimeout(timer); fail(e); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("metas")) db.createObjectStore("metas", { keyPath: "id" });
        if (!db.objectStoreNames.contains("datasets")) db.createObjectStore("datasets", { keyPath: "id" });
        if (!db.objectStoreNames.contains("columns")) db.createObjectStore("columns");
        if (!db.objectStoreNames.contains("models")) db.createObjectStore("models", { keyPath: "id" });
      };
      req.onblocked = () => { clearTimeout(timer); fail(Object.assign(new Error(this.BLOCKED_MSG), { blocked: true })); };
      req.onsuccess = () => {
        clearTimeout(timer);
        const db = req.result;
        if (done) { db.close(); return; } // 이미 알린 뒤에 열림 → 다음 시도에서 다시 엶
        done = true;
        db.onversionchange = () => { db.close(); this._db = null; };
        this._db = db;
        this._opening = null;
        resolve(db);
      };
      req.onerror = () => { clearTimeout(timer); fail(req.error || new Error("저장소(IndexedDB)를 열 수 없습니다.")); };
    });
    return this._opening;
  },

  async _tx(stores, mode, fn) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let out;
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("저장이 취소되었습니다."));
      out = fn(tx);
    });
  },

  _all(store) {
    return this._tx([store], "readonly", tx => {
      const box = { list: [] };
      tx.objectStore(store).getAll().onsuccess = e => { box.list.push.apply(box.list, e.target.result); };
      return box;
    }).then(b => b.list);
  },

  listMetas() { return this._all("metas"); },
  saveMeta(meta) { return this._tx(["metas"], "readwrite", tx => { tx.objectStore("metas").put(meta); }); },
  deleteMeta(id) { return this._tx(["metas"], "readwrite", tx => { tx.objectStore("metas").delete(id); }); },
  listDatasets() { return this._all("datasets"); },
  listModels() { return this._all("models"); },
  saveModel(model) { return this._tx(["models"], "readwrite", tx => { tx.objectStore("models").put(model); }); },
  deleteModel(id) { return this._tx(["models"], "readwrite", tx => { tx.objectStore("models").delete(id); }); },

  // exported = LensEngine exportTable 결과
  saveDataset(info, exported) {
    return this._tx(["datasets", "columns"], "readwrite", tx => {
      const cs = tx.objectStore("columns");
      const range = IDBKeyRange.bound([info.id, -1], [info.id, 1e9]);
      cs.delete(range);
      cs.put(exported.rowNos, [info.id, -1]);
      exported.columns.forEach((c, i) => cs.put(c.buffer, [info.id, i]));
      tx.objectStore("datasets").put(Object.assign({}, info, {
        rowCount: exported.rowCount,
        columns: exported.columns.map(c => ({ name: c.name, role: c.role, type: c.type, kind: c.kind, dict: c.dict })),
        meta: exported.meta,
        saved: new Date().toISOString()
      }));
    });
  },

  async loadDataset(id) {
    const box = await this._tx(["datasets", "columns"], "readonly", tx => {
      const b = { info: null, bufs: {} };
      tx.objectStore("datasets").get(id).onsuccess = e => { b.info = e.target.result; };
      const range = IDBKeyRange.bound([id, -1], [id, 1e9]);
      tx.objectStore("columns").openCursor(range).onsuccess = e => {
        const cur = e.target.result;
        if (!cur) return;
        b.bufs[cur.key[1]] = cur.value;
        cur.continue();
      };
      return b;
    });
    if (!box.info) throw new Error("저장된 자료를 찾을 수 없습니다.");
    const info = box.info;
    return {
      info,
      table: {
        rowCount: info.rowCount,
        rowNos: box.bufs[-1],
        columns: info.columns.map((c, i) => Object.assign({}, c, { buffer: box.bufs[i] }))
      }
    };
  },

  deleteDataset(id) {
    return this._tx(["datasets", "columns"], "readwrite", tx => {
      tx.objectStore("datasets").delete(id);
      tx.objectStore("columns").delete(IDBKeyRange.bound([id, -1], [id, 1e9]));
    });
  },

  async usage() {
    try { if (navigator.storage && navigator.storage.estimate) return await navigator.storage.estimate(); } catch (e) { console.warn(e); }
    return null;
  }
};

// 공유 · 백업 JSON (앱이 만든 모양만 다시 읽음)
var LensBackup = {
  FORMAT: "iostar-lens-backup",
  VERSION: 1,

  b64(buf) {
    const u = new Uint8Array(buf);
    let s = "";
    const STEP = 0x8000;
    for (let i = 0; i < u.length; i += STEP) s += String.fromCharCode.apply(null, u.subarray(i, i + STEP));
    return btoa(s);
  },
  unb64(str) {
    const s = atob(str);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u.buffer;
  },

  // datasets: [{ info, table(exportTable 결과) }]
  make(metas, datasets, models) {
    const appVer = typeof LensApp !== "undefined" ? LensApp.version : "";
    const parts = ['{"format":"' + this.FORMAT + '","version":' + this.VERSION + ',"app":"' + appVer + '","created":"' + new Date().toISOString() + '","metas":' + JSON.stringify(metas || []) + ',"models":' + JSON.stringify(models || []) + ',"datasets":['];
    (datasets || []).forEach((d, k) => {
      if (k) parts.push(",");
      parts.push('{"info":' + JSON.stringify({ id: d.info.id, name: d.info.name, metaId: d.info.metaId, file: d.info.file }) + ',"rowCount":' + d.table.rowCount + ',"rowNos":"' + this.b64(d.table.rowNos) + '","columns":[');
      d.table.columns.forEach((c, i) => {
        if (i) parts.push(",");
        parts.push(JSON.stringify({ name: c.name, role: c.role, type: c.type, kind: c.kind, dict: c.dict }).slice(0, -1) + ',"data":"' + this.b64(c.buffer) + '"}');
      });
      parts.push('],"meta":' + JSON.stringify(d.table.meta || null) + "}");
    });
    parts.push("]}");
    return new Blob(parts, { type: "application/json" });
  },

  async read(file) {
    let obj;
    try { obj = JSON.parse(await file.text()); } catch (e) { obj = null; }
    if (!obj || obj.format !== this.FORMAT) {
      const e = new Error("UNREADABLE"); e.unreadable = true; throw e;
    }
    return {
      metas: obj.metas || [],
      models: obj.models || [],
      datasets: (obj.datasets || []).map(d => ({
        info: d.info,
        table: { rowCount: d.rowCount, rowNos: this.unb64(d.rowNos), meta: d.meta, columns: d.columns.map(c => ({ name: c.name, role: c.role, type: c.type, kind: c.kind, dict: c.dict, buffer: this.unb64(c.data) })) }
      }))
    };
  }
};
// -----------------------------------------------------------------------------
// 서버 저장소 (틀) — API 약속은 docs/SERVER_API.md. 서버 주소가 정해지기 전에는 어떤 요청도 보내지 않음
// -----------------------------------------------------------------------------
var LensServerBackend = {
  name: "server",
  label: "서버 (Lens 서버판)",
  baseUrl: "",
  fetchFn: null,  // 시험에서 바꿔 끼움 (기본은 브라우저 fetch)
  available() {
    return !!this.baseUrl && (typeof location === "undefined" || /^https?:$/.test(location.protocol));
  },
  configure(opts) { this.baseUrl = String((opts && opts.baseUrl) || "").replace(/\/+$/, ""); },
  async request(method, path, body) {
    if (!this.baseUrl) throw new Error("서버 저장소가 설정되지 않았습니다 (로컬판은 이 PC 에만 저장합니다).");
    const f = this.fetchFn || fetch;
    const res = await f(this.baseUrl + path, {
      method, credentials: "same-origin",
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    if (!res.ok) { const e = new Error("서버 저장소 오류 (" + res.status + ")"); e.status = res.status; throw e; }
    return res.status === 204 ? null : res.json();
  },
  id(x) { return encodeURIComponent(x); },
  open() { return this.request("GET", "/api/lens/ping"); },
  listMetas() { return this.request("GET", "/api/lens/metas"); },
  saveMeta(m) { return this.request("PUT", "/api/lens/metas/" + this.id(m.id), m); },
  deleteMeta(id) { return this.request("DELETE", "/api/lens/metas/" + this.id(id)); },
  listModels() { return this.request("GET", "/api/lens/models"); },
  saveModel(m) { return this.request("PUT", "/api/lens/models/" + this.id(m.id), m); },
  deleteModel(id) { return this.request("DELETE", "/api/lens/models/" + this.id(id)); },
  listDatasets() { return this.request("GET", "/api/lens/datasets"); },
  // 열 자료는 백업 JSON 과 같은 모양(base64)으로 — 서버는 그대로 보관만 함
  saveDataset(info, exported) {
    return this.request("PUT", "/api/lens/datasets/" + this.id(info.id), {
      info, rowCount: exported.rowCount, rowNos: LensBackup.b64(exported.rowNos), meta: exported.meta,
      columns: exported.columns.map(c => ({ name: c.name, role: c.role, type: c.type, kind: c.kind, dict: c.dict, data: LensBackup.b64(c.buffer) }))
    });
  },
  async loadDataset(id) {
    const d = await this.request("GET", "/api/lens/datasets/" + this.id(id));
    return {
      info: d.info,
      table: { rowCount: d.rowCount, rowNos: LensBackup.unb64(d.rowNos), columns: d.columns.map(c => ({ name: c.name, role: c.role, type: c.type, kind: c.kind, dict: c.dict, buffer: LensBackup.unb64(c.data) })) }
    };
  },
  deleteDataset(id) { return this.request("DELETE", "/api/lens/datasets/" + this.id(id)); },
  usage() { return this.request("GET", "/api/lens/usage").catch(() => null); }
};

// -----------------------------------------------------------------------------
// 창구 — 화면은 이것만 부름
// -----------------------------------------------------------------------------
var LensStore = {
  METHODS: ["open", "listMetas", "saveMeta", "deleteMeta", "listDatasets", "saveDataset", "loadDataset", "deleteDataset", "listModels", "saveModel", "deleteModel", "usage"],
  backends: { local: LensLocalBackend, server: LensServerBackend },
  mode: "local",
  current() { return this.backends[this.mode]; },
  // 저장소 바꾸기 (서버판에서 서버 주소로 열었을 때 등). 쓸 수 없으면 바꾸지 않고 오류
  use(mode, opts) {
    const b = this.backends[mode];
    if (!b) throw new Error("알 수 없는 저장소: " + mode);
    if (opts && b.configure) b.configure(opts);
    if (b.available && !b.available()) throw new Error(b.label + " 을(를) 지금 쓸 수 없습니다.");
    this.mode = mode;
    return this.info();
  },
  info() { const b = this.current(); return { mode: this.mode, label: b.label, list: Object.keys(this.backends).map(k => ({ mode: k, label: this.backends[k].label, available: !this.backends[k].available || this.backends[k].available() })) }; }
};
LensStore.METHODS.forEach(m => {
  LensStore[m] = function () { const b = LensStore.current(); return b[m].apply(b, arguments); };
});

if (typeof window !== "undefined") {
  window.LensStore = LensStore;
  window.LensBackup = LensBackup;
}
if (typeof module !== "undefined") module.exports = { LensStore, LensLocalBackend, LensServerBackend, LensBackup };

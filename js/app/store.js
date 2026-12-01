// =============================================================================
// IOSTAR-Lens — 저장 (IndexedDB, 이 PC · 이 브라우저 안)
//  - metas    : 메타정보 (id → 규칙)
//  - datasets : 자료 정보 (id → 이름 · 행 수 · 열 정보 · 사전(dict) · 읽은 파일 · 시각)
//  - columns  : 열 자료 ([자료 id, 열 번호] → ArrayBuffer — 코드 · 숫자 그대로, 행 번호 열은 -1)
//  - models   : 자료 모델 (표 · 관계 · 계층 · 계산 측정값 · 상태 구간 설정 · 저장한 보기)
//  표 하나 = 메타정보 하나: 자료 id 는 "ds_<메타정보 id>" — 같은 메타정보로 다시 저장하면 바뀜
//  공유 · 백업은 앱이 만든 JSON 파일 (LensBackup)
// =============================================================================
var LensStore = {
  DB: "iostar-lens",
  VERSION: 2,
  _db: null,

  open() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open(this.DB, this.VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("metas")) db.createObjectStore("metas", { keyPath: "id" });
        if (!db.objectStoreNames.contains("datasets")) db.createObjectStore("datasets", { keyPath: "id" });
        if (!db.objectStoreNames.contains("columns")) db.createObjectStore("columns");
        if (!db.objectStoreNames.contains("models")) db.createObjectStore("models", { keyPath: "id" });
      };
      req.onsuccess = () => { this._db = req.result; resolve(this._db); };
      req.onerror = () => reject(req.error);
    });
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
    const parts = ['{"format":"' + this.FORMAT + '","version":' + this.VERSION + ',"created":"' + new Date().toISOString() + '","metas":' + JSON.stringify(metas || []) + ',"models":' + JSON.stringify(models || []) + ',"datasets":['];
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
window.LensStore = LensStore;
window.LensBackup = LensBackup;

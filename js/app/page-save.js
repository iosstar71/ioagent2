// =============================================================================
// IOSTAR-Lens — 환경설정 › 저장 · 공유 (IndexedDB 열 단위 저장 · 앱 JSON 백업)
// =============================================================================
/* global LensPage, LensUi, LensNotice, LensDialog, LensEngine, LensStore, LensBackup, UNREADABLE_MSG */
Object.assign(LensPage, {
  initSave() {
    const on = (n, f) => LensUi.on(n, f.bind(this));
    on("saveDataset", btn => LensUi.busy(btn, () => this.saveDataset()));
    on("listDatasets", () => this.listDatasets());
    on("loadDataset", btn => LensUi.busy(btn, () => this.loadDataset(btn.getAttribute("data-id"))));
    on("deleteDataset", btn => this.deleteDataset(btn.getAttribute("data-id")));
    on("backupMetas", () => this.backup(false));
    on("backupAll", btn => LensUi.busy(btn, () => this.backup(true)));
    on("restoreBackup", el => { if (el.files[0]) this.restore(el.files[0]); el.value = ""; });
  },

  async saveDataset() {
    if (!this.requireData()) return;
    const t0 = performance.now();
    try {
      const ex = await LensEngine.call("exportTable", { id: this.DS });
      const t1 = performance.now();
      const base = this.loaded.fileName.replace(/\.[^.]+$/, "");
      // 표 하나 = 메타정보 하나 (같은 메타정보로 다시 저장하면 바뀜) — 자료 모델이 메타정보 id 로 표를 찾음
      if (this.loaded.meta.modelId || this.loaded.meta.fromIntervals) { LensNotice.show("조합한 보기 · 구간 표는 저장하지 않습니다. 원본 표와 자료 모델이 저장되어 있으면 언제든 다시 만들 수 있습니다.", "warning"); return; }
      const info = { id: "ds_" + this.loaded.meta.id, name: this.loaded.meta.name || base, metaId: this.loaded.meta.id, file: this.loaded.fileName };
      await LensStore.saveDataset(info, ex);
      this.engineLoaded.delete(info.id);
      this.dsList = await LensStore.listDatasets();
      const t2 = performance.now();
      this.log({ what: "IndexedDB 저장", target: info.name, rows: ex.rowCount, cols: ex.columns.length, ms: t2 - t0, detail: "엔진에서 꺼내기 " + LensUi.fmtMs(t1 - t0) + " · 기록 " + LensUi.fmtMs(t2 - t1), engine: this.loaded.bytes.total });
      LensNotice.show("'" + info.name + "' 을(를) 이 PC 에 저장했습니다 (" + LensUi.fmtMs(t2 - t0) + ").");
      this.listDatasets();
      return true;
    } catch (e) { this.fail(e, "저장"); return false; }
  },

  // 저장소 · 원천 현황 (서버판 자리 표시)
  async renderBackends() {
    const info = LensStore.info();
    let sources = ["file"];
    try { sources = await LensEngine.call("sources"); } catch (e) { console.warn("sources", e); }
    const srcLabel = { file: "파일 (CSV · 엑셀) — 사용자가 고른 파일을 이 PC 에서 읽음", remote: "DB 조회 — 서버에 등록된 조회를 실행해 받음 (조회 id · 조건만 보냄, SQL · 계정은 서버에만)" };
    const row = (kind, label, state, cls) => "<tr><td>" + kind + "</td><td>" + LensUi.esc(label) + '</td><td><span class="badge ' + cls + '">' + state + "</span></td></tr>";
    document.getElementById("backendTable").innerHTML = "<thead><tr><th>구분</th><th>종류</th><th>상태</th></tr></thead><tbody>" +
      info.list.map(b => row("저장소", b.label, b.mode === info.mode ? "사용 중" : b.available ? "쓸 수 있음" : "서버판에서", b.mode === info.mode ? "ok" : "")).join("") +
      sources.map(k => row("원천", srcLabel[k] || k, k === "file" ? "사용 중" : "서버판에서", k === "file" ? "ok" : "")).join("") +
      row("계산", "이 PC 의 엔진(Web Worker) — 서버판에서 자료가 DB 에 있으면 집계를 서버로 보낼 자리 있음", LensEngine.remote ? "서버" : "이 PC", "ok") + "</tbody>";
  },

  async listDatasets() {
    const box = document.getElementById("dsList");
    this.renderBackends();
    try {
      const list = await LensStore.listDatasets();
      const est = await LensStore.usage();
      document.getElementById("storeUsage").textContent = est ? "저장 공간 " + LensUi.fmtBytes(est.usage) + " / " + LensUi.fmtBytes(est.quota) : "";
      if (!list.length) { box.innerHTML = '<div class="empty">저장된 자료가 없습니다.</div>'; return; }
      list.sort((a, b) => (a.saved < b.saved ? 1 : -1));
      box.innerHTML = '<table class="tbl"><thead><tr><th>이름</th><th>행</th><th>열</th><th>원본 파일</th><th>저장 시각</th><th></th></tr></thead><tbody>' +
        list.map(d => "<tr><td>" + LensUi.esc(d.name) + '</td><td class="num">' + LensUi.fmtInt(d.rowCount) + '</td><td class="num">' + d.columns.length + "</td><td>" + LensUi.esc(d.file || "") + "</td><td>" + LensUi.esc(new Date(d.saved).toLocaleString("ko-KR")) +
          '</td><td><button type="button" class="btn" data-btn="nav" data-act="loadDataset" data-id="' + d.id + '">불러오기</button> <button type="button" class="btn" data-btn="danger" data-act="deleteDataset" data-id="' + d.id + '">삭제</button></td></tr>').join("") + "</tbody></table>";
    } catch (e) { box.innerHTML = '<div class="empty">IndexedDB 를 열 수 없습니다: ' + LensUi.esc(e.message) + "</div>"; }
  },

  // 엔진에 자료를 넣고 화면 상태를 맞춤
  async adopt(info, table, meta, source) {
    const r = await LensEngine.call("importTable", { id: this.DS, table, meta }, null, [table.rowNos].concat(table.columns.map(c => c.buffer)));
    this.loaded = {
      rowCount: r.rowCount, columns: r.columns, bytes: r.bytes, meta: meta || { name: "(메타정보 없음)", intervals: null }, fileName: info.file || info.name,
      info: { kind: source }, extra: [], appended: false, fileSize: null,
      report: { rows: r.rowCount, dropped: 0, empty: 0, errorTotal: 0, errors: [], errorSummary: [] },
      timing: { total: 0 }
    };
    this.renderResult();
    this.onDataLoaded();
    if (meta && meta.intervals && meta.intervals.enabled) this.runIntervals(true);
    return r;
  },

  // next: 불러온 뒤 갈 화면 (없으면 그대로)
  async loadDataset(id, next) {
    if (next === undefined) next = "result";
    const t0 = performance.now();
    try {
      const { info, table } = await LensStore.loadDataset(id);
      const t1 = performance.now();
      const r = await this.adopt(info, table, info.meta, "IndexedDB");
      const t2 = performance.now();
      this.log({ what: "IndexedDB 불러오기", target: info.name, rows: r.rowCount, cols: r.columns.length, ms: t2 - t0, detail: "읽기 " + LensUi.fmtMs(t1 - t0) + " · 엔진에 넣기 " + LensUi.fmtMs(t2 - t1), engine: r.bytes.total });
      LensNotice.show("'" + info.name + "' 을(를) 불러왔습니다 (" + LensUi.fmtMs(t2 - t0) + " — 파일을 다시 읽지 않음).");
      if (next) this.go(next);
      return true;
    } catch (e) { this.fail(e, "불러오기"); return false; }
  },

  async deleteDataset(id) {
    if (!(await LensDialog.confirm("저장된 자료를 삭제할까요? (원본 파일은 그대로입니다)", "자료 삭제", "삭제"))) return;
    await LensStore.deleteDataset(id);
    this.listDatasets();
  },

  async backup(withData) {
    const t0 = performance.now();
    try {
      const metas = await LensStore.listMetas();
      const models = await LensStore.listModels();
      const ds = [];
      if (withData) {
        if (!this.requireData()) return;
        if (this.loaded.meta.modelId || this.loaded.meta.fromIntervals) { LensNotice.show("조합한 보기는 백업하지 않습니다. 원본 표는 [이 PC 에 저장]한 뒤 각각 백업하세요.", "warning"); return; }
        const ex = await LensEngine.call("exportTable", { id: this.DS });
        ds.push({ info: { id: "d" + Date.now().toString(36), name: this.loaded.fileName.replace(/\.[^.]+$/, ""), metaId: this.loaded.meta.id, file: this.loaded.fileName }, table: ex });
      }
      const blob = LensBackup.make(metas, ds, models);
      const name = "Lens_백업_" + new Date().toISOString().slice(0, 10) + (withData ? "_자료포함" : "_메타정보") + ".json";
      LensUi.download(blob, name);
      this.log({ what: "백업 JSON 만들기", target: name, size: blob.size, rows: withData ? this.loaded.rowCount : null, ms: performance.now() - t0 });
      document.getElementById("backupInfo").textContent = name + " · " + LensUi.fmtBytes(blob.size) + " · 메타정보 " + metas.length + "개 · 자료 모델 " + models.length + "개" + (withData ? " · 자료 1개" : "");
    } catch (e) { this.fail(e, "백업"); }
  },

  async restore(file) {
    const t0 = performance.now();
    let b;
    try { b = await LensBackup.read(file); } catch (e) { LensDialog.alert(UNREADABLE_MSG, "JSON 읽기"); return; }
    for (const m of b.metas) await LensStore.saveMeta(m);
    for (const m of b.models) await LensStore.saveModel(m);
    if (this.refreshModels) await this.refreshModels();
    this.metas = await LensStore.listMetas();
    this.renderMetaSelect();
    if (b.datasets.length) {
      const d = b.datasets[0];
      const r = await this.adopt(d.info, d.table, d.table.meta, "JSON");
      this.log({ what: "백업 JSON 읽기", target: file.name, size: file.size, rows: r.rowCount, cols: r.columns.length, ms: performance.now() - t0, engine: r.bytes.total });
      LensNotice.show("메타정보 " + b.metas.length + "개와 자료 '" + d.info.name + "' 을(를) 읽었습니다. 이 PC 에 두려면 [지금 자료 저장]을 누르세요.");
      this.go("result");
    } else LensNotice.show("메타정보 " + b.metas.length + "개를 읽었습니다.");
  }
});

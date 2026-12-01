// =============================================================================
// IOSTAR-Lens — 화면 쪽 엔진 연결 (Web Worker 띄우기 · 요청/응답)
//  file:// 에서는 Worker 스크립트 파일을 직접 열 수 없어서, 이미 읽힌 core 모듈 함수의 소스를
//  하나로 이어 Blob 주소로 띄운다. 외부 주소 · 서버 · 포트를 쓰지 않음.
// =============================================================================
/* global LensZipModule, LensCsvModule, LensXlsxModule, LensColumnsModule, LensAggregateModule, LensIntervalsModule, LensSamplesModule, LensModelModule, LensLimitsModule, LensWorkerMain */
var LensEngine = {
  worker: null,
  seq: 0,
  wait: new Map(),

  start() {
    if (this.worker) return;
    const mods = [LensZipModule, LensCsvModule, LensXlsxModule, LensColumnsModule, LensAggregateModule, LensIntervalsModule, LensSamplesModule, LensModelModule, LensLimitsModule];
    const src = mods.map(f => f.toString()).join("\n\n") + "\n\n(" + LensWorkerMain.toString() + ")();\n";
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    this.worker = new Worker(url);
    this.worker.onmessage = ev => {
      const m = ev.data;
      const w = this.wait.get(m.id);
      if (!w) return;
      if (m.progress) { if (w.onProgress) w.onProgress(m.progress); return; }
      this.wait.delete(m.id);
      if (m.ok) w.resolve(m.result);
      else {
        const e = new Error(m.error.message);
        e.unreadable = m.error.unreadable;
        e.detail = m.error.detail;
        w.reject(e);
      }
    };
    this.worker.onerror = ev => {
      console.error("Lens engine error", ev.message);
      this.wait.forEach(w => w.reject(new Error(ev.message || "engine error")));
      this.wait.clear();
    };
  },

  // 계산 위치 선택 자리 (docs/SERVER_API.md 3): 서버판에서 자료가 DB 에 있으면 집계를 서버(DB)에서 하도록
  //  remote = { handles(cmd, args) → true/false, call(cmd, args, onProgress) → Promise } 를 끼움. 로컬판은 비어 있음
  remote: null,

  call(cmd, args, onProgress, transfer) {
    if (this.remote && this.remote.handles(cmd, args)) return this.remote.call(cmd, args, onProgress);
    this.start();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.wait.set(id, { resolve, reject, onProgress });
      this.worker.postMessage({ id, cmd, args }, transfer || []);
    });
  }
};
window.LensEngine = LensEngine;

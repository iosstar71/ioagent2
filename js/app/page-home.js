// =============================================================================
// IOSTAR-Lens — 내 자료 (첫 화면)
//  왼쪽: 이 PC 에 저장한 자료 모델 · 표 목록 → [분석 열기] = 지금 자료로 만들고 다차원 분석으로
//  오른쪽: 파일 읽기 → 열 이름이 맞는 메타정보를 찾아(LensCols.rankMetas) 그 규칙으로 읽음
//          → 메타정보가 "더함"이고 저장된 표가 있으면 그 뒤에 이어 붙임 → [이 PC 에 저장] → 그 표를 쓰는 자료 모델로 분석
//          맞는 메타정보가 없으면 자료 설정 › 파일 · 메타정보 로 넘김
//  자료 · 메타정보 · 모델을 고치는 일은 하지 않음 (자료 설정 화면들이 함)
// =============================================================================
/* global LensPage, LensScreens, LensNav, LensUi, LensNotice, LensEngine, LensStore, LensCols */
Object.assign(LensPage, {
  home: { file: null, cands: [], pick: 0, done: null, saved: false },

  initHome() {
    const on = (n, f) => LensUi.on(n, f.bind(this));
    on("homePick", el => { if (el.files && el.files[0]) this.homeFile(el.files[0]); el.value = ""; });
    on("homeMeta", el => { this.home.pick = +el.value; this.renderHomeRead(); });
    on("homeRead", btn => LensUi.busy(btn, () => this.homeRead()));
    on("homeToSetup", () => this.homeToSetup());
    on("homeRetry", () => this.renderHome());
    on("homeSave", btn => LensUi.busy(btn, () => this.homeSave(btn.getAttribute("data-model"))));
    on("homeOpenModel", btn => LensUi.busy(btn, () => this.openModel(btn.getAttribute("data-id"))));
    on("homeOpenTable", btn => LensUi.busy(btn, () => this.loadDataset(btn.getAttribute("data-id"), "olap")));
    on("homeEditModel", btn => { this.go("model"); this.selectModel(btn.getAttribute("data-id")); });
    on("homeDemo", btn => LensUi.busy(btn, async () => { await this.demoModel(); if (this.loaded && this.loaded.meta.modelId) this.go("olap"); }));
    const drop = document.getElementById("homeDrop");
    drop.addEventListener("dragover", e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf("Files") >= 0) { e.preventDefault(); drop.classList.add("drop-target"); } });
    drop.addEventListener("dragleave", () => drop.classList.remove("drop-target"));
    drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("drop-target"); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) this.homeFile(f); });
    this.renderHomeRead();
  },

  // ---------------- 내 자료 목록 ----------------
  async renderHome() {
    const box = document.getElementById("homeList"), esc = LensUi.esc;
    let models = [], ds = [];
    try { models = await LensStore.listModels(); ds = await LensStore.listDatasets(); } catch (e) {
      box.innerHTML = '<div class="home-empty"><p class="check-bad">이 PC 의 저장소를 열 수 없습니다.</p><p class="small">' + esc(e.message || String(e)) + "</p>" +
        '<p class="muted small">파일 읽기 · 분석은 그대로 쓸 수 있습니다 (저장만 안 됨). 확인: ' + esc(LensScreens.ref("perf")) + ' 의 "IndexedDB 저장"</p>' +
        '<div class="toolbar"><button type="button" class="btn" data-btn="refresh" data-act="homeRetry">다시 시도</button></div></div>';
      return;
    }
    this.models = models; this.dsList = ds;
    const cur = this.loaded && this.loaded.meta;
    const curBadge = on => (on ? ' <span class="badge info">지금 자료</span>' : "");
    const when = t => (t ? new Date(t).toLocaleString("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
    if (!models.length && !ds.length) {
      box.innerHTML = '<div class="home-empty"><p>아직 이 PC 에 저장한 자료가 없습니다.</p>' +
        '<p class="muted small">오른쪽 [파일 읽기]로 시작하거나, 다른 PC 에서 받은 백업을 읽거나, 시험 묶음으로 먼저 해 보세요.</p>' +
        '<div class="toolbar"><button type="button" class="btn" data-btn="run" data-act="homeDemo">시험 묶음으로 해 보기</button>' +
        '<span class="btn file-btn" data-btn="json-down">백업 JSON 읽기<input type="file" accept=".json" data-change="restoreBackup"></span>' +
        '<button type="button" class="btn" data-act="go" data-screen="model">' + esc(LensScreens.path("model")) + "</button></div></div>";
      return;
    }
    let h = "";
    if (models.length) {
      h += '<div class="home-sec">자료 모델 <span class="muted small">여러 표를 이어 하나처럼 분석</span></div>';
      h += models.map(m => this.safeItem(m.name, () => {
        const tables = m.tables.map(t => ({ t, d: ds.find(x => x.id === "ds_" + t.meta) }));
        const lack = tables.filter(x => !x.d).map(x => x.t.alias);
        const base = tables.find(x => x.t.alias === m.base);
        const last = tables.reduce((a, x) => (x.d && x.d.saved > a ? x.d.saved : a), "");
        const sub = "표 " + m.tables.length + "개" + (base && base.d ? " · 기준 실적 " + LensUi.fmtInt(base.d.rowCount) + "행" : "") + (last ? " · 갱신 " + when(last) : "") + (m.intervals && m.intervals.enabled ? " · 상태 구간" : "");
        return '<div class="home-item"><div class="hi-main"><div class="hi-name">' + esc(m.name) + curBadge(cur && cur.modelId === m.id) + '</div><div class="hi-sub">' + esc(sub) + "</div>" +
          (lack.length ? '<div class="hi-sub check-bad">저장된 표 없음: ' + esc(lack.join(", ")) + " — 파일을 읽어 저장하세요</div>" : "") + "</div>" +
          '<div class="hi-act"><button type="button" class="btn" data-btn="run" data-act="homeOpenModel" data-id="' + esc(m.id) + '"' + (lack.length ? " disabled" : "") + ">분석 열기</button>" +
          '<button type="button" class="btn" data-act="homeEditModel" data-id="' + esc(m.id) + '" title="' + esc(LensScreens.path("model")) + '">설정</button></div></div>';
      })).join("");
    }
    if (ds.length) {
      h += '<div class="home-sec">표 <span class="muted small">파일을 읽어 저장한 것 — 하나만 분석할 때</span></div>';
      h += ds.slice().sort((a, b) => (a.saved < b.saved ? 1 : -1)).map(d => this.safeItem(d.name, () => {
        const kind = d.meta && d.meta.kind === "master" ? "기준" : "실적 · 이력";
        const used = models.filter(m => m.tables.some(t => "ds_" + t.meta === d.id)).map(m => m.name);
        const sub = kind + " · " + LensUi.fmtInt(d.rowCount) + "행 · 열 " + d.columns.length + " · 갱신 " + when(d.saved) + (d.file ? " · " + d.file : "") + (used.length ? " · 모델: " + used.join(", ") : "");
        return '<div class="home-item"><div class="hi-main"><div class="hi-name">' + esc(d.name) + curBadge(cur && !cur.modelId && cur.id === d.metaId) + '</div><div class="hi-sub">' + esc(sub) + "</div></div>" +
          '<div class="hi-act"><button type="button" class="btn" data-act="homeOpenTable" data-id="' + esc(d.id) + '">분석 열기</button></div></div>';
      })).join("");
    }
    box.innerHTML = h;
  },

  // 목록 한 줄 그리기 — 예전 버전이 남긴 모양이 달라도 그 줄만 알리고 나머지는 보여 줌
  safeItem(name, fn) {
    try { return fn(); } catch (e) {
      console.warn("home item", name, e);
      return '<div class="home-item"><div class="hi-main"><div class="hi-name">' + LensUi.esc(name || "(이름 없음)") + '</div><div class="hi-sub check-bad">읽을 수 없는 항목입니다 — ' + LensUi.esc(LensScreens.ref("save")) + "에서 지우고 다시 저장하세요</div></div></div>";
    }
  },

  // 자료 모델 → 조합 → 다차원 분석
  async openModel(id) {
    await this.refreshModels(id);
    this.selectModel(id);
    await this.applyModel();
    if (this.loaded && this.loaded.meta.modelId === id) this.go("olap");
  },

  // ---------------- 파일 읽기 ----------------
  async homeFile(file) {
    this.home = { file, cands: [], pick: 0, done: null, saved: false };
    const box = document.getElementById("homeReadBox");
    box.innerHTML = '<div class="muted small">' + LensUi.esc(file.name) + " — 맞는 메타정보를 찾는 중…</div>";
    const probes = {};
    const probe = async sheet => {
      if (!probes[sheet || ""]) probes[sheet || ""] = await LensEngine.call("probe", { file, opts: { sheet: sheet || "", encoding: "auto", delimiter: "auto", headerRow: 1, dataStartRow: 2 } });
      return probes[sheet || ""];
    };
    let first;
    try { first = await probe(""); } catch (e) { this.home.file = null; this.renderHomeRead(); this.fail(e, "파일 읽기"); return; }
    let metas = [];
    try { metas = await LensStore.listMetas(); } catch (e) { console.warn("metas", e); }
    this.metas = metas;
    // xlsx 면 메타정보마다 정한 시트의 머리줄로 비교
    const heads = new Map();
    for (const m of metas) {
      let p = first;
      const sh = m.source && m.source.sheet;
      if (first.info.kind === "xlsx" && sh && sh !== first.info.sheet && first.info.sheets.some(s => s.name === sh)) { try { p = await probe(sh); } catch (e) { p = null; } }
      const row = p && p.head.find(r => r.no === (m.headerRow || 1));
      heads.set(m.id, row ? LensCols.headerNames(row.cells) : null);
    }
    this.home.cands = LensCols.rankMetas(metas, m => heads.get(m.id), file.name);
    this.home.firstHeader = (first.head[0] && LensCols.headerNames(first.head[0].cells)) || [];
    this.renderHomeRead();
  },

  homeTarget() {
    const c = this.home.cands.filter(x => x.full)[this.home.pick];
    if (!c) return null;
    const ds = (this.dsList || []).find(d => d.id === "ds_" + c.meta.id);
    const append = c.meta.reload === "append" && !!ds;
    return { c, ds, append };
  },

  renderHomeRead() {
    const box = document.getElementById("homeReadBox"), esc = LensUi.esc, H = this.home;
    if (!box) return;
    if (!H.file) { box.innerHTML = '<div class="muted small">파일을 고르면 열 이름이 맞는 메타정보를 찾아 그 규칙(열 의미 · 자료형 · 검증)으로 읽습니다.</div>'; return; }
    let h = '<div class="hr-file"><b>' + esc(H.file.name) + "</b> · " + LensUi.fmtBytes(H.file.size) + "</div>";
    const full = H.cands.filter(x => x.full);
    if (H.done) {
      const r = H.done, errN = r.report.errorTotal;
      const models = (this.models || []).filter(m => m.tables.some(t => t.meta === r.meta.id));
      h += '<div class="hr-step ok">' + LensUi.fmtInt(r.rowCount) + "행을 읽었습니다" + (r.mode === "append" ? " (저장된 표 뒤에 더함)" : "") + ".</div>" +
        (errN ? '<div class="hr-step bad">내용 오류 ' + LensUi.fmtInt(errN) + '건 — <button type="button" class="btn" data-act="go" data-screen="result">읽기 결과 보기</button></div>' : "");
      if (H.saved) h += '<div class="hr-step ok">이 PC 에 저장했습니다.</div>';
      h += '<div class="toolbar">';
      if (!H.saved) {
        h += '<button type="button" class="btn" data-btn="save" data-act="homeSave">이 PC 에 저장</button>';
        models.forEach(m => { h += '<button type="button" class="btn" data-btn="run" data-act="homeSave" data-model="' + esc(m.id) + '">저장하고 \'' + esc(m.name) + "' 분석</button>"; });
      } else models.forEach(m => { h += '<button type="button" class="btn" data-btn="run" data-act="homeOpenModel" data-id="' + esc(m.id) + "\">'" + esc(m.name) + "' 분석 열기</button>"; });
      h += '<button type="button" class="btn" data-act="go" data-screen="olap">이 표만 분석 →</button></div>';
      box.innerHTML = h;
      return;
    }
    if (full.length) {
      const t = this.homeTarget(), c = t.c;
      h += '<div class="hr-step ok">맞는 메타정보: ' + (full.length > 1 ? '<select data-change="homeMeta">' + full.map((x, i) => '<option value="' + i + '"' + (i === H.pick ? " selected" : "") + ">" + esc(x.meta.name) + (x.hint ? " (파일 이름 맞음)" : "") + "</option>").join("") + "</select>" : "<b>" + esc(c.meta.name) + "</b>") + "</div>";
      h += '<div class="muted small">열 ' + c.matched + "개 일치" + (c.extra.length ? " · 파일에만 있는 열 " + c.extra.length + "개는 읽지 않음" : "") + "</div>";
      h += '<div class="hr-step">' + (t.append ? "저장된 표 '" + esc(t.ds.name) + "'(" + LensUi.fmtInt(t.ds.rowCount) + "행) 뒤에 <b>더합니다</b> (메타정보 규칙: 더함)" : t.ds ? "저장된 표 '" + esc(t.ds.name) + "'을(를) 이 파일로 <b>바꿉니다</b> — [이 PC 에 저장]을 눌러야 바뀜" : "새 표로 읽습니다") + "</div>";
      h += '<div class="toolbar"><button type="button" class="btn" data-btn="run" data-act="homeRead">읽기</button>' +
        '<button type="button" class="btn" data-act="homeToSetup" title="' + esc(LensScreens.path("source")) + '">규칙 보기 · 고치기</button></div>';
    } else {
      const near = H.cands[0];
      h += '<div class="hr-step bad">열 이름이 맞는 메타정보가 없습니다.</div>' +
        (near ? '<div class="muted small">가장 비슷한 \'' + esc(near.meta.name) + "' — 파일에 없는 열: " + esc(near.missing.slice(0, 8).join(", ")) + (near.missing.length > 8 ? " 외 " + (near.missing.length - 8) + "개" : "") + "</div>" : "") +
        '<div class="muted small">처음 보는 모양의 파일입니다. 열 의미 · 자료형을 정해 메타정보로 등록하면 다음부터는 여기서 바로 읽습니다.</div>' +
        '<div class="toolbar"><button type="button" class="btn" data-btn="run" data-act="homeToSetup">' + esc(LensScreens.path("source")) + "에서 메타정보 만들기</button></div>";
    }
    box.innerHTML = h;
  },

  async homeRead() {
    const t = this.homeTarget();
    if (!t) return;
    if (t.append && !(await this.loadDataset(t.ds.id, null))) return;
    const r = await this.readWith(this.home.file, t.c.meta, t.append ? "append" : "replace", "homeProg");
    if (!r) return;
    this.home.done = this.loaded;
    this.renderHomeRead();
  },

  async homeSave(modelId) {
    if (!(await this.saveDataset())) return;
    this.home.saved = true;
    await this.renderHome();
    this.renderHomeRead();
    if (modelId) await this.openModel(modelId);
  },

  // 자료 설정 › 파일 · 메타정보 로 이 파일을 넘김 (맞는 메타정보가 있으면 그것을 골라 둠)
  async homeToSetup() {
    const t = this.homeTarget();
    const file = this.home.file;
    this.go("source");
    if (file) await this.useFile(file, t ? t.c.meta : null);
  }
});

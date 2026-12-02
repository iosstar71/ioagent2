// =============================================================================
// IOSTAR-Lens — 다차원 분석 (끌어 놓기 피벗, 코드 이름 olap)
//  화면 방식은 다차원 분석 파일럿(브랜치 claude/vibrant-euler-g6wez3)과 같음:
//   필드 목록 → 필터 · 열 · 행 · 값 영역으로 끌어 놓기, 칩 끌어 순서 바꾸기, 칩 ▾ 값 고르기 · × 빼기,
//   행 ▸ 내려가 보기, 열 여러 단계(묶음마다 소계), 셀 두 번 = 원본 행
//  끌기를 못 쓰는 터치 · 키보드: 칩 · 목록 항목을 누르면(Enter) 메뉴 — 행으로 · 열로 · 필터로 · 앞으로 · 뒤로 · 빼기
//  자동 집계: 자료가 한도(olapAutoRows)보다 크면 자동으로 돌지 않고 [집계]를 누르라고 표시
//  계산은 이 PC 엔진 → core/olap.js 큐브가 행 · 열 모든 단계 소계 · 총계
// =============================================================================
/* global LensScreens, LensPage, LensUi, LensNotice, LensDialog, LensEngine, LensStore, LensAnalyses, LensAggregate, LensOlap, LensLimits */
Object.assign(LensPage, {
  // olap = { src, rows:[D], cols:[D], filterZone:[D], filters:{ id:[값] }, meas:["fn|열" | "count|" | "expr|이름"], sort, sortBy:{ colKey, mi, dir } | null, colKeep:{ id, labels } | null }
  olap: null,
  olapCube: null,
  olapOpen: new Set(),
  ivTableInfo: null,
  _olapSeq: 0,
  _olapTimer: null,
  _olapHist: [],
  _olapDirty: false,
  _drag: null,
  _pop: null,
  _menu: null,
  _olapVisible: [],

  // D = { col, bucket } — 같은 날짜 열도 단위가 다르면 다른 차원
  dimId(d) { return d.col + (d.bucket ? "|" + d.bucket : ""); },
  dimLabel(d) {
    const short = d.col.indexOf(".") > 0 ? d.col.slice(d.col.indexOf(".") + 1) : d.col;
    return short + (d.bucket ? "(" + LensAggregate.BUCKETS[d.bucket] + ")" : "");
  },
  isDateCol(name) { const c = this.olapColumns().find(x => x.name === name); return !!c && (c.type === "date" || c.type === "datetime"); },

  initOlap() {
    const on = (n, f) => LensUi.on(n, f.bind(this));
    on("olapSrc", el => { this.pushHist(); this.olap = this.defaultOlap(el.value); this.renderOlap(); this.changed(); });
    on("olapSwap", () => { const o = this.olap; if (!o) return; this.pushHist(); const r = o.rows; o.rows = o.cols; o.cols = r; o.colKeep = null; o.sortBy = null; this.renderOlap(); this.changed(); });
    on("olapSortChange", el => { if (this.olap) { this.pushHist(); this.olap.sort = el.value; this.olap.sortBy = null; this.changed(true); } });
    on("olapExpand", el => { this.openToLevel(+el.getAttribute("data-level")); this.renderOlapTable(); });
    on("olapToggle", el => { const k = el.getAttribute("data-key"); if (this.olapOpen.has(k)) this.olapOpen.delete(k); else this.olapOpen.add(k); this.renderOlapTable(); });
    on("olapCsv", () => this.olapCsv());
    on("olapSaveView", () => this.saveOlapView());
    on("olapView", (el, ev) => {
      if (ev.target.classList.contains("x")) { this.deleteOlapView(+el.getAttribute("data-i")); return; }
      this.applyOlapView(this.olapViews()[+el.getAttribute("data-i")]);
    });
    on("olapChipRemove", el => { const v = el.closest(".chip.value"); if (v) this.removeMeasure(+v.getAttribute("data-mi")); else this.moveDim(this.chipDim(el), "none"); });
    on("olapChipFilter", el => this.openPop(this.chipDim(el), el));
    on("olapChipBucket", el => {
      const d = this.chipDim(el), nd = { col: d.col, bucket: el.value };
      const o = this.olap;
      this.pushHist();
      ["rows", "cols", "filterZone"].forEach(z => { o[z] = o[z].map(x => (this.dimId(x) === this.dimId(d) ? nd : x)); });
      delete o.filters[this.dimId(d)];
      o.colKeep = null;
      this.renderOlap(); this.changed();
    });
    on("olapMeasFn", el => { this.pushHist(); const i = +el.closest(".chip").getAttribute("data-mi"); const m = this.olap.meas[i]; this.olap.meas[i] = el.value + m.slice(m.indexOf("|")); this.renderZones(); this.changed(); });
    on("olapDimCheck", el => { const d = this.listDim(el); if (el.checked) this.moveDim(d, "rows"); else this.placed().filter(x => x.col === d.col).forEach(x => this.moveDim(x, "none")); });
    on("olapAutoChange", () => { this.updateAutoUi(); if (this.autoOn() && this._olapDirty) this.queueOlap(); });
    on("olapRunNow", btn => LensUi.busy(btn, () => this.runOlap()));
    on("olapUndo", () => this.undoOlap());
    on("olapKeepCols", () => this.keepTopCols());
    on("olapPopCancel", () => this.closePop());
    on("olapPopApply", () => this.applyPop());
    on("olapDetailClose", () => { document.getElementById("olapDetail").classList.add("hidden"); LensUi.$$("#olapTable td.picked").forEach(t => t.classList.remove("picked")); });
    this.setupOlapDrag();
    const tbl = document.getElementById("olapTable");
    tbl.addEventListener("dblclick", e => { const td = e.target.closest("td[data-c]"); if (td) this.openDetail(td); });
    tbl.addEventListener("click", e => { const th = e.target.closest("th[data-sort-c]"); if (th) this.sortByHeader(+th.getAttribute("data-sort-c"), +th.getAttribute("data-sort-m")); });
    document.getElementById("olapFind").addEventListener("input", () => this.filterFieldList());
    const ps = document.getElementById("olapPopSearch");
    ps.addEventListener("input", () => this.renderPopList());
    document.getElementById("olapPopAll").addEventListener("change", e => { this.popShown().forEach(m => { if (e.target.checked) this._pop.picked.add(m); else this._pop.picked.delete(m); }); this.renderPopList(); });
    document.getElementById("olapPopList").addEventListener("change", e => { if (!this._pop) return; if (e.target.checked) this._pop.picked.add(e.target.value); else this._pop.picked.delete(e.target.value); this.renderPopList(); });
    // 칩 · 목록 항목 누르기 / Enter → 메뉴 (끌기를 못 쓰는 터치 · 키보드용)
    const pane = document.getElementById("pane-olap");
    pane.addEventListener("click", e => {
      if (e.target.closest("button, select, input, .olap-menu, .olap-pop")) return;
      const chip = e.target.closest(".chip"), li = e.target.closest("li.dim, li.meas");
      if (chip || li) this.openMenu(chip || li);
    });
    pane.addEventListener("keydown", e => {
      if ((e.key === "Enter" || e.key === " ") && e.target.matches(".chip, li.dim, li.meas")) { e.preventDefault(); this.openMenu(e.target); }
    });
    document.addEventListener("mousedown", e => {
      const p = document.getElementById("olapPop");
      if (this._pop && !p.contains(e.target) && !e.target.closest('[data-act="olapChipFilter"]')) this.closePop();
      if (this._menu && !e.target.closest(".olap-menu, .chip, li.dim, li.meas")) this.closeMenu();
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") { if (this._pop) this.closePop(); if (this._menu) this.closeMenu(); }
      const inField = /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || "");
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !inField && document.getElementById("pane-olap").classList.contains("active")) { e.preventDefault(); this.undoOlap(); }
    });
    this.renderOlap();
  },

  // ---------------- 대상 · 기본 배치 ----------------
  olapColumns(src) {
    if ((src || (this.olap && this.olap.src)) === "ivtable") return this.ivTableInfo ? this.ivTableInfo.columns : [];
    return this.loaded ? this.loaded.columns : [];
  },
  olapMetaInfo() { return (this.olap && this.olap.src === "ivtable" && this.ivTableInfo ? this.ivTableInfo.meta : this.loaded && this.loaded.meta) || {}; },
  olapEngineId() { return this.olap && this.olap.src === "ivtable" ? "ivtable" : this.DS; },
  olapRowCount() { return this.olap && this.olap.src === "ivtable" && this.ivTableInfo ? this.ivTableInfo.rowCount : this.loaded ? this.loaded.rowCount : 0; },

  defaultOlap(src) {
    src = src || "current";
    const cols = this.olapColumns(src);
    const has = n => cols.some(c => c.name === n);
    const meas = src === "ivtable" ? ["expr|시간(시간)"] : ["count|"];
    const meta = src === "ivtable" && this.ivTableInfo ? this.ivTableInfo.meta : this.loaded ? this.loaded.meta : {};
    const h = ((meta && meta.hierarchies) || []).find(x => x.levels.length && has(x.levels[0]));
    let first = h ? h.levels[0] : src === "ivtable" && has("구간.상태") ? "구간.상태" : "";
    if (!first) {
      const dict = cols.filter(c => c.kind === "dict" && c.role !== "key");
      const pick = dict.find(c => c.distinct >= 3 && c.distinct <= 50) || dict.find(c => c.distinct > 1) || dict[0];
      first = pick ? pick.name : "";
    }
    return { src, rows: first ? [{ col: first }] : [], cols: [], filterZone: [], filters: {}, meas, sort: "value", sortBy: null, colKeep: null };
  },

  onOlapData() {
    this.ivTableInfo = null;
    LensEngine.call("drop", { id: "ivtable" }).catch(() => {});
    this.olap = this.defaultOlap("current");
    this.olapCube = null;
    this._olapHist = [];
    this._olapDirty = true;
    document.getElementById("olapTable").innerHTML = '<div class="empty">차원을 행 · 열에 놓고 측정값을 값에 넣으면 집계합니다.</div>';
    document.getElementById("olapMeta").textContent = "";
    document.getElementById("olapDetail").classList.add("hidden");
    if (this.charts.olapChart) { this.charts.olapChart.dispose(); delete this.charts.olapChart; }
    this.renderOlap();
  },

  placed() { const o = this.olap; return o ? o.rows.concat(o.cols, o.filterZone) : []; },
  zoneList(z) { const o = this.olap; return z === "rows" ? o.rows : z === "cols" ? o.cols : o.filterZone; },

  // ---------------- 자동 집계 · 되돌리기 ----------------
  autoBlocked() { return this.olapRowCount() > LensLimits.get("olapAutoRows"); },
  autoOn() { return document.getElementById("olapAuto").checked && !this.autoBlocked(); },
  updateAutoUi() {
    const blocked = !!this.loaded && this.autoBlocked();
    const lab = document.getElementById("olapAutoLabel");
    document.getElementById("olapAuto").disabled = blocked;
    lab.classList.toggle("off", blocked);
    lab.title = blocked ? "자료가 " + LensUi.fmtInt(this.olapRowCount()) + "행으로 자동 집계 한도(" + LensUi.fmtInt(LensLimits.get("olapAutoRows")) + "행)를 넘습니다 — [집계]를 누르세요 (한도: " + LensScreens.ref("perf") + ")" : "배치를 바꾸면 바로 집계";
    document.getElementById("olapRunBtn").classList.toggle("attn", !!this.loaded && this._olapDirty && !this.autoOn());
    document.getElementById("olapUndoBtn").disabled = !this._olapHist.length;
  },
  // 탭을 열 때 등: 자동이면 집계, 아니면 안내만
  kickOlap() { if (this.autoOn()) this.queueOlap(); else this.changed(); },
  // 배치가 바뀜 → 자동이면 집계, 아니면 [집계] 안내
  changed(keepOpen) {
    this._olapDirty = true;
    this.updateAutoUi();
    if (this.autoOn()) { this.queueOlap(keepOpen); return; }
    if (!this.loaded) return;
    const why = this.autoBlocked()
      ? "자료가 " + LensUi.fmtInt(this.olapRowCount()) + "행으로 커서 자동 집계를 하지 않습니다 (한도 " + LensUi.fmtInt(LensLimits.get("olapAutoRows")) + "행). 배치를 마친 뒤 [집계]를 누르세요."
      : "자동 집계가 꺼져 있습니다. 배치를 마친 뒤 [집계]를 누르세요.";
    document.getElementById("olapMeta").innerHTML = '<span class="badge warn">집계 필요</span><span id="olapNeedRun">' + LensUi.esc(why) + "</span>";
  },
  pushHist() {
    if (!this.olap) return;
    this._olapHist.push(JSON.stringify(this.olap));
    if (this._olapHist.length > 30) this._olapHist.shift();
    document.getElementById("olapUndoBtn").disabled = false;
  },
  undoOlap() {
    if (!this._olapHist.length) { LensNotice.show("되돌릴 배치가 없습니다."); return; }
    this.olap = JSON.parse(this._olapHist.pop());
    this.renderOlap();
    this.changed();
  },

  // ---------------- 필드 목록 · 영역 ----------------
  renderOlap() {
    const target = document.getElementById("olapTarget");
    if (!this.loaded) {
      target.textContent = "(자료 없음)";
      ["olapMeasList", "olapZoneFilters", "olapZoneCols", "olapZoneRows", "olapZoneValues"].forEach(id => { document.getElementById(id).innerHTML = ""; });
      document.getElementById("olapDimList").innerHTML = '<li class="muted small">' + LensUi.esc(LensScreens.ref("home")) + '에서 자료를 고르거나 파일을 읽으면 나옵니다.</li>';
      document.getElementById("olapViews").innerHTML = "";
      this.updateAutoUi();
      return;
    }
    if (!this.olap) this.olap = this.defaultOlap("current");
    const o = this.olap, esc = LensUi.esc;
    target.innerHTML = '<select id="olapSrcSel" data-change="olapSrc"><option value="current"' + (o.src === "current" ? " selected" : "") + ">지금 자료 — " + esc(this.loaded.fileName) + " (" + LensUi.fmtInt(this.loaded.rowCount) + "행)</option>" +
      (this.ivTableInfo ? '<option value="ivtable"' + (o.src === "ivtable" ? " selected" : "") + ">구간 표 — " + LensUi.fmtInt(this.ivTableInfo.rowCount) + "구간</option>" : "") + "</select>";
    document.getElementById("olapSort").value = o.sort || "value";
    this.renderFieldList();
    this.renderZones();
    this.renderOlapViews();
    this.updateAutoUi();
  },

  manyLimit() { return Math.min(10000, Math.floor(LensLimits.get("olapGroups") / 10)); },

  renderFieldList() {
    const esc = LensUi.esc, cols = this.olapColumns(), placedCols = new Set(this.placed().map(d => d.col));
    const dims = cols.filter(c => c.kind === "dict" || c.type === "date" || c.type === "datetime");
    const has = n => cols.some(c => c.name === n);
    let h = "";
    const hiers = (this.olapMetaInfo().hierarchies || []).filter(x => x.levels.length && x.levels.every(has)).map(x => ({ name: x.name, levels: x.levels.map(c => ({ col: c })) }));
    dims.filter(c => c.type === "date" || c.type === "datetime").forEach(c => hiers.push({ name: this.dimLabel({ col: c.name }) + ": 연 › 분기 › 월", levels: ["year", "quarter", "month"].map(b => ({ col: c.name, bucket: b })) }));
    if (hiers.length) h += '<li class="fl-group">계층 (한 번에 넣기)</li>' + hiers.map(x => '<li class="dim hier" tabindex="0" draggable="true" data-hier="' + esc(JSON.stringify(x.levels)) + '" data-find="' + esc(x.name.toLowerCase()) + '">▤ <span>' + esc(x.name) + "</span></li>").join("");
    let group = null;
    const many = this.manyLimit();
    dims.forEach(c => {
      const g = c.name.indexOf(".") > 0 ? c.name.slice(0, c.name.indexOf(".")) : "";
      if (g !== group) { group = g; h += '<li class="fl-group">' + esc(g || "열") + "</li>"; }
      const isDate = c.type === "date" || c.type === "datetime";
      const bsel = isDate ? '<select data-bucket-for="' + esc(c.name) + '">' + ["year", "quarter", "month", "week", "day"].concat(c.type === "datetime" ? ["hour", "hourOfDay"] : []).concat(["weekday"]).map(k => '<option value="' + k + '"' + (k === "month" ? " selected" : "") + ">" + LensAggregate.BUCKETS[k] + "</option>").join("") + "</select>" : "";
      const warn = c.distinct > many ? '<span class="warn-many" title="값 종류가 ' + LensUi.fmtInt(c.distinct) + '개 — 행 · 열에 놓으면 묶음이 너무 많아질 수 있음 (필터로 쓰거나 다른 차원 아래에)">⚠</span>' : "";
      h += '<li class="dim" tabindex="0" draggable="true" data-dim="' + esc(c.name) + '" data-find="' + esc(c.name.toLowerCase()) + '"><input type="checkbox" data-change="olapDimCheck" data-dim="' + esc(c.name) + '"' + (placedCols.has(c.name) ? " checked" : "") + ' title="체크 = 행 끝에 넣기">' +
        "<span>" + esc(this.dimLabel({ col: c.name })) + "</span>" + (c.distinct ? '<span class="grp">' + LensUi.fmtInt(c.distinct) + "</span>" : "") + warn + bsel + "</li>";
    });
    document.getElementById("olapDimList").innerHTML = h || '<li class="muted small">차원이 없습니다.</li>';
    // 측정값 원천: 건수 · 숫자 열 · 계산 측정값 (값 영역에 여러 번 넣을 수 있음)
    const nums = cols.filter(c => c.kind === "num" && c.type !== "date" && c.type !== "datetime");
    let m = '<li class="meas" tabindex="0" draggable="true" data-meas="count|" data-find="건수"><span>Σ 건수</span></li>';
    nums.forEach(c => { m += '<li class="meas" tabindex="0" draggable="true" data-meas-col="' + esc(c.name) + '" data-find="' + esc(c.name.toLowerCase()) + '"><span>Σ ' + esc(this.dimLabel({ col: c.name })) + "</span></li>"; });
    (this.olapMetaInfo().measures || []).forEach(x => { m += '<li class="meas" tabindex="0" draggable="true" data-meas="expr|' + esc(x.name) + '" data-find="' + esc(x.name.toLowerCase()) + '"><span>ƒ ' + esc(x.name) + "</span></li>"; });
    document.getElementById("olapMeasList").innerHTML = m;
    this.filterFieldList();
  },

  filterFieldList() {
    const q = document.getElementById("olapFind").value.trim().toLowerCase();
    LensUi.$$("#olapDimList li[data-find], #olapMeasList li[data-find]").forEach(li => li.classList.toggle("hidden", !!q && li.getAttribute("data-find").indexOf(q) < 0));
  },

  renderZones() {
    const esc = LensUi.esc, o = this.olap;
    [["filters", "olapZoneFilters"], ["cols", "olapZoneCols"], ["rows", "olapZoneRows"]].forEach(([z, id]) => {
      document.getElementById(id).innerHTML = this.zoneList(z).map(d => {
        const f = o.filters[this.dimId(d)];
        const keep = z === "cols" && o.colKeep && o.colKeep.id === this.dimId(d) ? '<span class="count">(상위 ' + o.colKeep.labels.length + " + 기타)</span>" : "";
        const bsel = d.bucket ? '<select data-change="olapChipBucket" data-dimid="' + esc(this.dimId(d)) + '" title="날짜 단위">' + ["year", "quarter", "month", "week", "day", "hour", "hourOfDay", "weekday"].map(k => '<option value="' + k + '"' + (k === d.bucket ? " selected" : "") + ">" + LensAggregate.BUCKETS[k] + "</option>").join("") + "</select>" : "";
        return '<span class="chip' + (f ? " filtered" : "") + '" tabindex="0" draggable="true" data-zone-of="' + z + '" data-dimid="' + esc(this.dimId(d)) + '" title="' + esc(d.col) + ' — 눌러서 메뉴"><span>' + esc(this.dimLabel({ col: d.col })) + "</span>" + bsel +
          (f ? '<span class="count">(' + f.length + ")</span>" : "") + keep +
          '<button type="button" data-act="olapChipFilter" data-dimid="' + esc(this.dimId(d)) + '" title="값 고르기">▾</button><button type="button" data-act="olapChipRemove" data-dimid="' + esc(this.dimId(d)) + '" title="빼기">×</button></span>';
      }).join("");
    });
    document.getElementById("olapZoneValues").innerHTML = o.meas.map((m, i) => {
      const k = m.slice(0, m.indexOf("|"));
      const fsel = k !== "count" && k !== "expr" ? '<select data-change="olapMeasFn" title="계산">' + ["sum", "avg", "min", "max"].map(f => '<option value="' + f + '"' + (f === k ? " selected" : "") + ">" + LensOlap.FN_LABEL[f] + "</option>").join("") + "</select>" : "";
      const name = k === "count" ? "건수" : k === "expr" ? "ƒ " + m.slice(5) : this.dimLabel({ col: m.slice(m.indexOf("|") + 1) });
      return '<span class="chip value" tabindex="0" draggable="true" data-mi="' + i + '" data-meas="' + esc(m) + '" title="눌러서 메뉴"><span>' + esc(name) + "</span>" + fsel + '<button type="button" data-act="olapChipRemove" title="빼기">×</button></span>';
    }).join("") || '<span class="muted small">측정값을 끌어 놓거나 눌러서 넣으세요</span>';
  },

  chipDim(el) { const c = el.closest("[data-dimid]"); const id = c && c.getAttribute("data-dimid"); return this.placed().find(d => this.dimId(d) === id); },
  listDim(el) {
    const col = el.getAttribute("data-dim") || el.closest("[data-dim]").getAttribute("data-dim");
    if (!this.isDateCol(col)) return { col };
    const sel = LensUi.$('#olapDimList select[data-bucket-for="' + CSS.escape(col) + '"]');
    return { col, bucket: sel ? sel.value : "month" };
  },

  // d 를 zone 의 index 자리로 (none = 빼기)
  moveDim(d, zone, index) {
    if (!d) return;
    const o = this.olap, id = this.dimId(d);
    this.pushHist();
    ["rows", "cols", "filterZone"].forEach(z => { o[z] = o[z].filter(x => this.dimId(x) !== id); });
    if (zone === "none") delete o.filters[id];
    else { const list = this.zoneList(zone); list.splice(index == null ? list.length : Math.min(index, list.length), 0, d); }
    if (o.colKeep && (!o.cols.length || this.dimId(o.cols[0]) !== o.colKeep.id)) o.colKeep = null;
    this.renderFieldList(); this.renderZones(); this.changed();
  },
  shiftDim(d, delta) {
    const z = ["rows", "cols", "filterZone"].find(k => this.olap[k].some(x => this.dimId(x) === this.dimId(d)));
    if (!z) return;
    const list = this.olap[z], i = list.findIndex(x => this.dimId(x) === this.dimId(d)), j = i + delta;
    if (j < 0 || j >= list.length) return;
    this.pushHist();
    list.splice(i, 1); list.splice(j, 0, d);
    if (z === "cols") this.olap.colKeep = null;
    this.renderZones(); this.changed();
  },
  // src = "count|" · "expr|이름" · "col:열" (열이면 아직 안 쓴 계산을 골라 붙임: 합계 → 평균 → 최대 → 최소)
  addMeasure(src, index) {
    let m = src;
    if (src.indexOf("col:") === 0) {
      const col = src.slice(4), used = new Set(this.olap.meas);
      const fn = ["sum", "avg", "max", "min"].find(f => !used.has(f + "|" + col));
      if (!fn) { LensNotice.show("이 열은 네 가지 계산이 모두 값에 있습니다."); return; }
      m = fn + "|" + col;
    } else if (this.olap.meas.indexOf(m) >= 0) { LensNotice.show("이미 값에 있습니다."); return; }
    this.pushHist();
    this.olap.meas.splice(index == null ? this.olap.meas.length : index, 0, m);
    this.renderZones(); this.changed();
  },
  removeMeasure(i) { this.pushHist(); this.olap.meas.splice(i, 1); this.olap.sortBy = null; this.renderZones(); this.changed(); },
  // i 번째를 j 자리 앞으로 (j = 길이면 맨 끝)
  moveMeasure(i, j) {
    const a = this.olap.meas;
    if (j < 0 || j > a.length || j === i || j === i + 1) return;
    this.pushHist();
    const [m] = a.splice(i, 1);
    a.splice(j > i ? j - 1 : j, 0, m);
    this.olap.sortBy = null;
    this.renderZones(); this.changed();
  },

  // ---------------- 메뉴 (누르기 · Enter) ----------------
  openMenu(el) {
    this.closeMenu();
    if (!this.olap) return;
    const items = [];
    const zoneName = { rows: "행", cols: "열", filters: "필터" };
    if (el.classList.contains("chip") && el.classList.contains("value")) {
      const i = +el.getAttribute("data-mi");
      items.push(["◀ 앞으로", () => this.moveMeasure(i, i - 1)], ["▶ 뒤로", () => this.moveMeasure(i, i + 2)], null, ["빼기", () => this.removeMeasure(i)]);
    } else if (el.classList.contains("chip")) {
      const d = this.chipDim(el), from = el.getAttribute("data-zone-of");
      ["rows", "cols", "filters"].filter(z => z !== from).forEach(z => items.push([zoneName[z] + (z === "rows" ? "으로" : "로") + " 옮기기", () => this.moveDim(d, z)]));
      items.push(null, ["◀ 앞으로", () => this.shiftDim(d, -1)], ["▶ 뒤로", () => this.shiftDim(d, 1)], ["값 고르기…", () => this.openPop(d, el)], null, ["빼기", () => this.moveDim(d, "none")]);
    } else if (el.classList.contains("meas")) {
      const src = el.hasAttribute("data-meas") ? el.getAttribute("data-meas") : "col:" + el.getAttribute("data-meas-col");
      items.push(["값에 넣기", () => this.addMeasure(src)]);
    } else if (el.hasAttribute("data-hier")) {
      const levels = JSON.parse(el.getAttribute("data-hier"));
      ["rows", "cols", "filters"].forEach(z => items.push([zoneName[z] + "에 넣기 (계층 전체)", () => this.dropHier(levels, z)]));
    } else {
      const d = this.listDim(el);
      ["rows", "cols", "filters"].forEach(z => items.push([zoneName[z] + "에 넣기", () => this.moveDim(d, z)]));
      if (this.placed().some(x => x.col === d.col)) items.push(null, ["빼기", () => this.placed().filter(x => x.col === d.col).forEach(x => this.moveDim(x, "none"))]);
    }
    const menu = document.getElementById("olapMenu");
    menu.innerHTML = items.map((it, k) => (it ? '<button type="button" role="menuitem" data-k="' + k + '">' + LensUi.esc(it[0]) + "</button>" : '<div class="sep"></div>')).join("");
    LensUi.$$("button", menu).forEach(b => b.addEventListener("click", () => { const it = items[+b.getAttribute("data-k")]; this.closeMenu(); it[1](); }));
    menu.addEventListener("keydown", e => {
      const bs = LensUi.$$("button", menu), i = bs.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
      if (e.key === "ArrowUp") { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
    });
    menu.classList.remove("hidden");
    const r = el.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - menu.offsetHeight - 8)) + "px";
    this._menu = el;
    const first = menu.querySelector("button");
    if (first) first.focus();
  },
  closeMenu() {
    const menu = document.getElementById("olapMenu");
    const fresh = menu.cloneNode(false); // 이전 keydown 처리기 제거
    fresh.classList.add("hidden");
    menu.replaceWith(fresh);
    this._menu = null;
  },

  dropHier(levels, zone, index) {
    const o = this.olap, ids = new Set(levels.map(d => this.dimId(d)));
    this.pushHist();
    ["rows", "cols", "filterZone"].forEach(z => { o[z] = o[z].filter(x => !ids.has(this.dimId(x))); });
    const list = this.zoneList(zone);
    list.splice(index == null ? list.length : Math.min(index, list.length), 0, ...levels);
    o.colKeep = null;
    this.renderFieldList(); this.renderZones(); this.changed();
  },

  // ---------------- 끌어 놓기 (외부 라이브러리 없음) ----------------
  setupOlapDrag() {
    const pane = document.getElementById("pane-olap");
    const marks = () => LensUi.$$(".drop-target, .insert-before, .insert-after", pane).forEach(el => el.classList.remove("drop-target", "insert-before", "insert-after"));
    const accepts = (zone, drag) => zone === "none" || (drag.meas || drag.mi != null ? zone === "values" : zone !== "values");
    const dropIndex = (zoneEl, x, y) => {
      const chips = LensUi.$$(".chip", zoneEl);
      for (let i = 0; i < chips.length; i++) { const r = chips[i].getBoundingClientRect(); if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) return { index: i, chips }; }
      return { index: chips.length, chips };
    };
    pane.addEventListener("dragstart", e => {
      const chip = e.target.closest && e.target.closest(".chip[draggable]");
      const li = e.target.closest && e.target.closest("li[draggable]");
      this.closeMenu();
      if (chip && chip.classList.contains("value")) this._drag = { mi: +chip.getAttribute("data-mi") };
      else if (chip) this._drag = { d: this.chipDim(chip) };
      else if (li && li.hasAttribute("data-hier")) this._drag = { hier: JSON.parse(li.getAttribute("data-hier")) };
      else if (li && li.classList.contains("meas")) this._drag = { meas: li.hasAttribute("data-meas") ? li.getAttribute("data-meas") : "col:" + li.getAttribute("data-meas-col") };
      else if (li) this._drag = { d: this.listDim(li) };
      else return;
      if (chip) chip.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", "olap");
    });
    pane.addEventListener("dragend", () => { this._drag = null; marks(); LensUi.$$(".dragging", pane).forEach(el => el.classList.remove("dragging")); });
    LensUi.$$("[data-zone]", pane).forEach(zoneEl => {
      zoneEl.addEventListener("dragover", e => {
        if (!this._drag || !accepts(zoneEl.getAttribute("data-zone"), this._drag)) return;
        e.preventDefault();
        marks();
        zoneEl.classList.add("drop-target");
        if (zoneEl.getAttribute("data-zone") !== "none") {
          const p = dropIndex(zoneEl, e.clientX, e.clientY);
          if (p.index < p.chips.length) p.chips[p.index].classList.add("insert-before");
          else if (p.chips.length) p.chips[p.chips.length - 1].classList.add("insert-after");
        }
      });
      zoneEl.addEventListener("dragleave", e => { if (!zoneEl.contains(e.relatedTarget)) marks(); });
      zoneEl.addEventListener("drop", e => {
        const drag = this._drag, zone = zoneEl.getAttribute("data-zone");
        if (!drag || !accepts(zone, drag)) return;
        e.preventDefault();
        const p = zone === "none" ? null : dropIndex(zoneEl, e.clientX, e.clientY);
        this._drag = null;
        marks();
        if (drag.hier) { if (zone !== "none") this.dropHier(drag.hier, zone, p.index); return; }
        if (drag.meas) { if (zone === "values") this.addMeasure(drag.meas, p.index); return; }
        if (drag.mi != null) { if (zone === "none") this.removeMeasure(drag.mi); else this.moveMeasure(drag.mi, p.index); return; }
        if (!drag.d) return;
        // 같은 영역 안에서 옮길 때: 자기 자신이 빠지면 뒤쪽 자리가 하나 당겨짐
        let idx = p ? p.index : undefined;
        if (p) { const self = p.chips.findIndex(c => c.getAttribute("data-dimid") === this.dimId(drag.d)); if (self >= 0 && self < idx) idx--; }
        this.moveDim(drag.d, zone, idx);
      });
    });
  },

  // ---------------- 값 고르기 창 (칩 ▾) ----------------
  async memberList(d) {
    if (!d.bucket) {
      const vals = await LensEngine.call("dictOf", { id: this.olapEngineId(), col: d.col, limit: LensLimits.get("pickList") });
      return vals.concat(["(빈 값)"]);
    }
    const r = await LensEngine.call("pivot", { id: this.olapEngineId(), query: { dims: [{ col: d.col, bucket: d.bucket }], measures: [{ fn: "count" }] } });
    return r.groups.slice().sort((a, b) => a.k[0] - b.k[0]).map(g => r.dims[0].labels[g.k[0]]);
  },
  async openPop(d, anchor) {
    if (!d) return;
    const members = await this.memberList(d);
    const id = this.dimId(d);
    this._pop = { id, d, members, picked: new Set(this.olap.filters[id] || members) };
    document.getElementById("olapPopTitle").textContent = this.dimLabel(d) + " — 값 고르기";
    document.getElementById("olapPopSearch").value = "";
    this.renderPopList();
    const el = document.getElementById("olapPop");
    el.classList.remove("hidden");
    const r = anchor.getBoundingClientRect();
    el.style.left = Math.max(8, Math.min(r.left, window.innerWidth - el.offsetWidth - 8)) + "px";
    el.style.top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - el.offsetHeight - 8)) + "px";
    document.getElementById("olapPopSearch").focus();
  },
  popShown() {
    const q = document.getElementById("olapPopSearch").value.trim().toLowerCase();
    return this._pop ? this._pop.members.filter(m => !q || String(m).toLowerCase().indexOf(q) >= 0) : [];
  },
  renderPopList() {
    if (!this._pop) return;
    const shown = this.popShown();
    document.getElementById("olapPopList").innerHTML = shown.map(m => '<label><input type="checkbox" value="' + LensUi.esc(m) + '"' + (this._pop.picked.has(m) ? " checked" : "") + "> " + LensUi.esc(m) + "</label>").join("") || '<div class="muted small">맞는 값이 없습니다.</div>';
    document.getElementById("olapPopAll").checked = shown.length > 0 && shown.every(m => this._pop.picked.has(m));
  },
  closePop() { document.getElementById("olapPop").classList.add("hidden"); this._pop = null; },
  applyPop() {
    const p = this._pop;
    if (!p) return;
    this.pushHist();
    if (p.picked.size === p.members.length) delete this.olap.filters[p.id];
    else this.olap.filters[p.id] = p.members.filter(m => p.picked.has(m));
    if (this.olap.colKeep && this.olap.colKeep.id === p.id) this.olap.colKeep = null;
    this.closePop();
    this.renderZones();
    this.changed();
  },

  engineFilters() {
    const out = [];
    this.placed().forEach(d => {
      const v = this.olap.filters[this.dimId(d)];
      if (!v) return;
      out.push(d.bucket ? { col: d.col, bucket: d.bucket, labels: v } : { col: d.col, values: v });
    });
    return out;
  },

  compileMeasures() {
    const defs = this.olapMetaInfo().measures || [];
    return LensOlap.compile(this.olap.meas.map(v => {
      const k = v.slice(0, v.indexOf("|")), name = v.slice(v.indexOf("|") + 1);
      if (k === "expr") { const d = defs.find(x => x.name === name); return { label: name, expr: d ? d.expr : "count()", fmt: d ? d.fmt : "num" }; }
      if (k === "count") return { label: "건수", fn: "count" };
      return { label: LensOlap.FN_LABEL[k] + " · " + this.dimLabel({ col: name }), fn: k, col: name };
    }));
  },

  // ---------------- 집계 ----------------
  queueOlap(keepOpen) {
    clearTimeout(this._olapTimer);
    this._olapTimer = setTimeout(() => this.runOlap(keepOpen), 120);
  },

  async runOlap(keepOpen) {
    if (!this.loaded || !this.olap) return;
    clearTimeout(this._olapTimer);
    const o = this.olap, seq = ++this._olapSeq;
    const rowsAt = o.rows.slice(), colsAt = o.cols.slice(); // 집계 도중 배치가 바뀌어도 보낸 차원 그대로 큐브를 만듦
    const meta = document.getElementById("olapMeta"), box = document.getElementById("olapTable");
    this._olapDirty = false;
    this.updateAutoUi();
    document.getElementById("olapDetail").classList.add("hidden");
    if (!o.meas.length) { this.olapCube = null; box.innerHTML = '<div class="empty">측정값을 값 영역에 하나 이상 넣으세요.</div>'; meta.textContent = ""; return; }
    let comp;
    try { comp = this.compileMeasures(); } catch (e) { LensDialog.alert("계산 측정값을 해석할 수 없습니다: " + e.message, "다차원 분석"); return; }
    const cols = this.olapColumns();
    const missing = comp.cols.filter(c => !cols.some(x => x.name === c));
    if (missing.length) { box.innerHTML = '<div class="empty">이 자료에 없는 열을 쓰는 측정값: ' + LensUi.esc(missing.join(", ")) + "</div>"; return; }
    const keep = o.colKeep && colsAt.length && this.dimId(colsAt[0]) === o.colKeep.id ? o.colKeep.labels : null;
    const dims = rowsAt.map(d => ({ col: d.col, bucket: d.bucket })).concat(colsAt.map((d, i) => ({ col: d.col, bucket: d.bucket, keep: i === 0 && keep ? keep : undefined })));
    const filters = this.engineFilters();
    meta.textContent = "집계 중…";
    const t0 = performance.now();
    let res;
    try { res = await LensEngine.call("olap", { id: this.olapEngineId(), query: { dims, measures: LensOlap.engineMeasures(comp.cols), filters } }); } catch (e) { this.fail(e, "다차원 분석"); return; }
    if (seq !== this._olapSeq) return;
    if (res.tooMany) {
      this.limitHit("olapGroups", "묶음 " + LensUi.fmtInt(res.groupCount) + "개 — 표를 만들지 않음");
      this.olapCube = null;
      box.innerHTML = '<div class="empty">묶음이 ' + LensUi.fmtInt(res.groupCount) + "개로 너무 많습니다 (한도 " + LensUi.fmtInt(LensLimits.get("olapGroups")) + "). ⚠ 표시된(값 종류가 많은) 차원을 빼거나 필터를 거세요.</div>";
      meta.textContent = "";
      return;
    }
    const t1 = performance.now();
    this.olapCube = LensOlap.buildCube(res, rowsAt.length, colsAt.length, comp.cols, { sort: o.sort });
    this.olapComp = comp;
    this.olapRowDims = rowsAt; this.olapColDims = colsAt; this.olapFiltersUsed = filters; this.olapKeepUsed = keep;
    this.applyValueSort();
    if (!keepOpen) this.openToLevel(this.countRows(this.olapCube.rowRoot) <= 300 ? 99 : 1);
    this.renderOlapTable();
    this.drawOlapChart();
    const t2 = performance.now();
    meta.innerHTML = "<span>집계 " + LensUi.fmtMs(res.ms) + "</span><span>표 · 그래프 " + LensUi.fmtMs(t2 - t1) + "</span><span>대상 " + LensUi.fmtInt(res.rowsUsed) + "행</span><span>가장 아래 묶음 " + LensUi.fmtInt(res.groups.length) + "개</span><span>열 " + LensUi.fmtInt(this.olapCube.columns.length) + "칸 × 값 " + comp.measures.length + "</span>" +
      (filters.length ? '<span class="badge info">필터 ' + filters.length + "</span>" : "") + (keep ? '<span class="badge info">열 상위 ' + keep.length + " + 기타</span>" : "") + (!this.autoOn() ? '<span class="badge">수동 집계</span>' : "");
    this.log({ what: "다차원 분석", target: (rowsAt.map(d => this.dimLabel(d)).join(" › ") || "전체") + (colsAt.length ? " × " + colsAt.map(d => this.dimLabel(d)).join(" › ") : ""), rows: res.rowsUsed, ms: t2 - t0, detail: "집계 " + LensUi.fmtMs(res.ms) + " · 묶음 " + LensUi.fmtInt(res.groups.length) });
    if (this._olapDirty && !this.autoOn()) this.changed(); // 집계하는 사이에 배치가 또 바뀜
  },

  countRows(node) { let n = 0; node.list.forEach(c => { n += 1 + this.countRows(c); }); return n; },

  openToLevel(n) {
    this.olapOpen = new Set();
    if (!this.olapCube) return;
    const walk = node => node.list.forEach(ch => { if (ch.depth < n && ch.list.length) { this.olapOpen.add(ch.key); walk(ch); } });
    walk(this.olapCube.rowRoot);
  },

  // 측정값 머리글 누르기: 큰 순 → 작은 순 → 원래 순
  sortByHeader(ci, mi) {
    const cube = this.olapCube;
    if (!cube) return;
    const key = cube.columns[ci].node.key + "#" + cube.columns[ci].kind;
    const cur = this.olap.sortBy;
    this.olap.sortBy = cur && cur.colKey === key && cur.mi === mi ? (cur.dir === "desc" ? { colKey: key, mi, dir: "asc" } : null) : { colKey: key, mi, dir: "desc" };
    if (!this.olap.sortBy) {
      // 원래 순: 큐브를 다시 만듦 (엔진 결과는 그대로이므로 다시 집계)
      this.runOlap(true);
      return;
    }
    this.applyValueSort();
    this.renderOlapTable();
  },
  applyValueSort() {
    const s = this.olap.sortBy, cube = this.olapCube;
    if (!s || !cube) return;
    const col = cube.columns.find(c => c.node.key + "#" + c.kind === s.colKey);
    const m = this.olapComp.measures[s.mi];
    if (!col || !m) { this.olap.sortBy = null; return; }
    const tail = n => (n.label === "(기준 없음)" || n.label === "기타" || n.label === "(빈 값)" ? 1 : 0);
    const val = n => { const v = LensOlap.measureValue(m, cube.value(n, col.node)); return v == null || !isFinite(v) ? null : v; };
    const cmp = (a, b) => {
      const t = tail(a) - tail(b);
      if (t) return t;
      const va = val(a), vb = val(b);
      if (va == null || vb == null) return (va == null) - (vb == null);
      return s.dir === "desc" ? vb - va : va - vb;
    };
    const walk = node => { node.list.sort(cmp); node.list.forEach(walk); };
    walk(cube.rowRoot);
  },

  fmtMeasure(m, v) {
    if (v == null || !isFinite(v)) return "";
    if (m.fmt === "pct") return (Math.round(v * 1000) / 10).toLocaleString("ko-KR") + "%";
    return LensUi.fmtNum(v);
  },

  olapRowsVisible() { return this.olapCube ? LensOlap.visibleRows(this.olapCube, this.olapOpen, null) : []; },

  // 열이 넘칠 때: 첫 열 차원을 건수 큰 순 N 개 + 기타로 (N 은 열 칸 한도 안에 들어가게)
  keepTopCols() {
    const cube = this.olapCube, o = this.olap;
    if (!cube || !o.cols.length) return;
    const M = this.olapComp.measures.length, budget = Math.floor(LensLimits.get("olapCols") / M) - 1; // 총계 1 칸
    const under = node => cube.columns.filter(c => c.kind !== "grand" && (c.node.key === node.key || c.node.key.indexOf(node.key + "\u0001") === 0)).length;
    const tops = cube.colRoot.list.filter(n => n.label !== "기타").map(n => ({ n, cols: under(n), cnt: (cube.value(cube.rowRoot, n) || { count: 0 }).count || 0 })).sort((a, b) => b.cnt - a.cnt);
    const reserve = tops.length ? Math.max(...tops.map(t => t.cols)) : 1; // '기타' 묶음 자리
    const keep = [];
    let used = reserve;
    for (const t of tops) { if (used + t.cols > budget) break; keep.push(t.n.label); used += t.cols; }
    if (!keep.length) { LensNotice.show("한 묶음만으로도 열이 너무 많습니다. 아래 단계 열 차원을 행으로 옮기세요.", "warning"); return; }
    this.pushHist();
    o.colKeep = { id: this.dimId(o.cols[0]), labels: keep };
    this.renderZones();
    this.runOlap();
  },

  // ---------------- 표 ----------------
  renderOlapTable() {
    const cube = this.olapCube, box = document.getElementById("olapTable");
    if (!cube) return;
    const ms = this.olapComp.measures, M = ms.length, esc = LensUi.esc, nC = this.olapColDims.length, nR = this.olapRowDims.length;
    const maxCells = LensLimits.get("olapCols");
    if (cube.columns.length * M > maxCells) {
      this.limitHit("olapCols", "열 " + LensUi.fmtInt(cube.columns.length) + "칸 × 값 " + M + " — 표를 그리지 않음");
      box.innerHTML = '<div class="empty">열이 너무 많습니다 (' + LensUi.fmtInt(cube.columns.length * M) + "칸, 한도 " + LensUi.fmtInt(maxCells) + ").<br>열 차원을 줄이거나 행으로 옮기세요. 또는 " +
        '<button type="button" class="btn attn" id="olapKeepBtn" data-act="olapKeepCols">' + esc(this.dimLabel(this.olapColDims[0])) + " 큰 순 일부 + 기타로 보기</button></div>";
      return;
    }
    if (!cube.rowRoot.list.length && !cube.colRoot.list.length && !cube.value(cube.rowRoot, cube.colRoot)) { box.innerHTML = '<div class="empty">조건에 맞는 자료가 없습니다.</div>'; return; }
    const levels = Math.max(nC, 1);
    const head = Array.from({ length: levels }, () => []);
    const span = node => { if (node.depth === nC) return 1; let n = node.depth > 0 ? 1 : 0; node.list.forEach(c => { n += span(c); }); return n; };
    (function walk(node) {
      if (node.depth > 0) head[node.depth - 1].push('<th class="grp" colspan="' + span(node) * M + '">' + esc(node.label) + "</th>");
      if (node.depth === nC) return;
      node.list.forEach(walk);
      if (node.depth > 0) head[node.depth].push('<th class="sub" colspan="' + M + '" rowspan="' + (nC - node.depth) + '">소계</th>');
    })(cube.colRoot);
    head[0].push('<th class="grand" colspan="' + M + '" rowspan="' + levels + '">총계</th>');
    const corner = this.olapRowDims.map(d => this.dimLabel(d)).join(" › ") || "전체";
    const sb = this.olap.sortBy;
    let h = '<table class="tbl olap-tbl"><thead>';
    head.forEach((cells, i) => { h += "<tr>" + (i === 0 ? '<th class="corner" rowspan="' + (levels + 1) + '">' + esc(corner) + "</th>" : "") + cells.join("") + "</tr>"; });
    h += "<tr>" + cube.columns.map((c, ci) => ms.map((m, mi) => {
      const on = sb && sb.colKey === c.node.key + "#" + c.kind && sb.mi === mi;
      return '<th class="sortable ' + (c.kind === "leaf" ? "" : c.kind) + (on ? " sorted" : "") + '" data-sort-c="' + ci + '" data-sort-m="' + mi + '" title="눌러서 값 순 정렬 (큰 순 → 작은 순 → 원래 순)">' + esc(m.label) + (on ? (sb.dir === "desc" ? " ▼" : " ▲") : "") + "</th>";
    }).join("")).join("") + "</tr></thead><tbody>";
    const cells = (node, r) => cube.columns.map((c, ci) => ms.map(m => '<td class="num ' + (c.kind === "leaf" ? "" : c.kind) + '" data-r="' + r + '" data-c="' + ci + '">' + this.fmtMeasure(m, LensOlap.measureValue(m, cube.value(node, c.node))) + "</td>").join("")).join("");
    let vis = this.olapRowsVisible();
    const maxRows = LensLimits.get("olapScreenRows");
    const clipped = vis.length > maxRows;
    if (clipped) { this.limitHit("olapScreenRows", "다차원 분석 화면 " + LensUi.fmtInt(vis.length) + "줄 중 " + LensUi.fmtInt(maxRows) + "줄만 표시"); vis = vis.slice(0, maxRows); }
    this._olapVisible = vis;
    vis.forEach((n, r) => {
      const parent = n.depth < nR;
      const open = this.olapOpen.has(n.key);
      const tg = parent && n.list.length ? '<button type="button" class="tg" data-act="olapToggle" data-key="' + esc(n.key) + '">' + (open ? "▾" : "▸") + "</button>" : '<span class="tg leaf">·</span>';
      h += '<tr class="lv' + n.depth + (parent ? " parent" : "") + '"><th class="ind' + Math.min(6, n.depth) + '">' + tg + esc(n.label) + "</th>" + cells(n, r) + "</tr>";
    });
    h += '<tr class="total"><th>총계</th>' + cells(cube.rowRoot, -1) + "</tr></tbody></table>";
    if (clipped) h += '<div class="muted small mt-6">화면에는 ' + LensUi.fmtInt(maxRows) + "줄까지 — 위 단계를 접거나 필터를 거세요. 전체는 CSV 로</div>";
    box.innerHTML = h;
    this.stickHeader();
  },

  // 머리글이 여러 줄이면 줄마다 고정 위치를 앞 줄 높이만큼 내림 (모두 top:0 이면 스크롤할 때 겹침)
  stickHeader() {
    let top = 0;
    LensUi.$$("#olapTable thead tr").forEach(tr => {
      LensUi.$$("th", tr).forEach(th => { th.style.top = (th.classList.contains("corner") ? 0 : top) + "px"; });
      // 줄 높이 = 이 줄에서 rowspan 1 인 칸의 높이 (없으면 tr 높이)
      const one = LensUi.$$("th", tr).find(th => !th.classList.contains("corner") && (+th.getAttribute("rowspan") || 1) === 1);
      top += (one || tr).getBoundingClientRect().height;
    });
  },

  // ---------------- 상세 내역 (셀 두 번 누르기) ----------------
  async openDetail(td) {
    const cube = this.olapCube;
    if (!cube) return;
    const r = +td.getAttribute("data-r"), col = cube.columns[+td.getAttribute("data-c")];
    const rowNode = r < 0 ? cube.rowRoot : this._olapVisible[r];
    const coords = [], parts = [];
    rowNode.path.forEach((label, i) => { const d = this.olapRowDims[i]; coords.push({ col: d.col, bucket: d.bucket, label }); parts.push(this.dimLabel(d) + "=" + label); });
    col.node.path.forEach((label, i) => { const d = this.olapColDims[i]; coords.push({ col: d.col, bucket: d.bucket, label, keep: i === 0 && this.olapKeepUsed ? this.olapKeepUsed : undefined }); parts.push(this.dimLabel(d) + "=" + label); });
    LensUi.$$("#olapTable td.picked").forEach(t => t.classList.remove("picked"));
    td.classList.add("picked");
    const lim = LensLimits.get("olapDetail");
    let res;
    try { res = await LensEngine.call("detail", { id: this.olapEngineId(), filters: this.olapFiltersUsed, coords, limit: lim }); } catch (e) { this.fail(e, "상세 내역"); return; }
    const box = document.getElementById("olapDetail");
    box.classList.remove("hidden");
    document.getElementById("olapDetailTitle").textContent = "상세 내역: " + (parts.join(", ") || "전체") + " · " + LensUi.fmtInt(res.total) + "건" + (res.total > res.rows.length ? " (앞 " + LensUi.fmtInt(res.rows.length) + "건)" : "");
    const esc = LensUi.esc;
    document.getElementById("olapDetailTable").innerHTML = '<table class="tbl"><thead><tr><th class="rn">행</th>' + res.columns.map(c => "<th>" + esc(this.dimLabel({ col: c })) + "</th>").join("") + "</tr></thead><tbody>" +
      res.rows.map(rw => '<tr><td class="rn">' + rw[0] + "</td>" + rw.slice(1).map(v => (typeof v === "number" ? '<td class="num">' + LensUi.fmtNum(v, 4) + "</td>" : "<td>" + esc(v) + "</td>")).join("") + "</tr>").join("") + "</tbody></table>";
    if (res.total > res.rows.length) this.limitHit("olapDetail", "상세 내역 " + LensUi.fmtInt(res.total) + "건 중 " + LensUi.fmtInt(res.rows.length) + "건 표시");
    box.scrollIntoView({ block: "nearest" });
  },

  olapCsv() {
    const cube = this.olapCube;
    if (!cube) { LensNotice.show("먼저 집계하세요.", "warning"); return; }
    const ms = this.olapComp.measures;
    const colName = c => (c.kind === "grand" ? "총계" : c.node.path.join(" > ") + (c.kind === "sub" ? " 소계" : ""));
    const head = [this.olapRowDims.map(d => this.dimLabel(d)).join(" > ") || "전체"];
    cube.columns.forEach(c => ms.forEach(m => head.push((this.olapColDims.length ? colName(c) + " · " : "") + m.label)));
    const line = (label, node) => [label].concat([].concat(...cube.columns.map(c => ms.map(m => { const v = LensOlap.measureValue(m, cube.value(node, c.node)); return typeof v === "number" ? Math.round(v * 10000) / 10000 : ""; }))));
    const rows = this.olapRowsVisible().map(n => line("  ".repeat(n.depth - 1) + n.label, n)).concat([line("총계", cube.rowRoot)]);
    LensUi.download(new Blob([this.csvOf(head, rows)], { type: "text/csv" }), "Lens_다차원분석.csv");
  },

  // ---------------- 그래프: 맨 위 단계 행 × 맨 위 단계 열, 첫 측정값 ----------------
  drawOlapChart() {
    const cube = this.olapCube, m = this.olapComp.measures[0];
    const top = cube.rowRoot.list.slice(0, cube.colRoot.list.length ? 7 : LensLimits.get("chartCats"));
    const b = LensAnalyses.base();
    if (!top.length) { if (this.charts.olapChart) this.charts.olapChart.clear(); return; }
    const colTop = cube.colRoot.list;
    if (colTop.length) {
      const timeLike = !!cube.colBuckets[0];
      b.xAxis = LensAnalyses.axis(b, { type: "category", data: colTop.map(c => c.label), boundaryGap: !timeLike });
      b.series = top.map(n => ({ name: n.label, type: timeLike ? "line" : "bar", lineStyle: { width: 2 }, symbolSize: 7, data: colTop.map(c => LensOlap.measureValue(m, cube.value(n, c))) }));
      document.getElementById("olapChartNote").textContent = "맨 위 단계 행 상위 " + top.length + "개 × " + this.dimLabel(this.olapColDims[0]) + " — " + m.label;
    } else {
      b.xAxis = LensAnalyses.axis(b, { type: "category", data: top.map(n => n.label), axisLabel: Object.assign({}, b._axis.axisLabel, { rotate: top.length > 10 ? 30 : 0 }) });
      b.series = [{ name: m.label, type: "bar", barMaxWidth: 36, data: top.map(n => LensOlap.measureValue(m, cube.value(n, cube.colRoot))) }];
      delete b.legend;
      document.getElementById("olapChartNote").textContent = "맨 위 단계 — " + m.label;
    }
    b.yAxis = LensAnalyses.axis(b, { type: "value", name: m.label });
    b.tooltip.axisPointer = { type: colTop.length ? "line" : "shadow" };
    const ch = this.chart("olapChart");
    ch.resize();
    ch.setOption(LensAnalyses.clean(b), true);
  },

  // ---------------- 보기 저장 ----------------
  olapViews() { return (this.loaded && this.loaded.meta && this.loaded.meta.olapViews) || []; },

  // 예전 모양(행 · 열 1개 · 거르기 목록)도 읽음
  normView(v) {
    const filters = {}, filterZone = [];
    if (Array.isArray(v.filters)) v.filters.forEach(f => { if (f.col) { filterZone.push({ col: f.col }); if (f.values && f.values.length) filters[f.col] = f.values; } });
    else Object.assign(filters, v.filters || {});
    return {
      src: v.src || "current",
      rows: (v.rows || []).filter(d => d.col),
      cols: v.cols ? v.cols.filter(d => d.col) : v.col && v.col.col ? [v.col] : [],
      filterZone: v.filterZone ? v.filterZone : filterZone,
      filters, meas: v.meas && v.meas.length ? v.meas : ["count|"], sort: v.sort || "value", sortBy: v.sortBy || null, colKeep: v.colKeep || null
    };
  },

  renderOlapViews() {
    const names = new Set(this.olapColumns("current").map(c => c.name).concat(this.olapColumns("ivtable").map(c => c.name)));
    document.getElementById("olapViews").innerHTML = this.olapViews().map((v, i) => {
      const n = this.normView(v);
      const srcOk = n.src !== "ivtable" || this.ivTableInfo;
      const ok = srcOk && n.rows.concat(n.cols, n.filterZone).every(d => names.has(d.col));
      return '<button type="button" class="an-item user" data-act="olapView" data-i="' + i + '"' + (ok ? "" : ' disabled title="' + (srcOk ? "이 자료에 없는 열" : "상태 구간에서 [구간 → 다차원 분석]을 먼저") + '"') + ">" + LensUi.esc(v.name) + '<span class="x" title="삭제">✕</span></button>';
    }).join("") || '<span class="muted small">없음</span>';
  },

  async applyOlapView(v) {
    if (!v) return;
    const n = this.normView(v);
    if (n.src === "ivtable" && !this.ivTableInfo) { LensNotice.show("이 보기는 구간 표용입니다. 상태 구간에서 [구간 → 다차원 분석]을 먼저 누르세요.", "warning"); return; }
    this.pushHist();
    this.olap = JSON.parse(JSON.stringify(n));
    this.olapCube = null;
    this.renderOlap();
    if (!this.autoOn()) { this.changed(); return; }
    await this.runOlap();
  },

  async saveOlapView() {
    if (!this.loaded || !this.olap) return;
    const name = await LensDialog.prompt("보기 이름 (예: 라인 × 월 불량률)", "", "다차원 분석 보기 저장");
    if (!name || !name.trim()) return;
    const v = Object.assign(JSON.parse(JSON.stringify(this.olap)), { name: name.trim() });
    await this.storeOlapViews(this.olapViews().filter(x => x.name !== v.name).concat([v]));
    LensNotice.show("보기 '" + v.name + "' 을(를) 저장했습니다.");
  },

  async deleteOlapView(i) {
    const v = this.olapViews()[i];
    if (!v || !(await LensDialog.confirm("보기 '" + v.name + "' 을(를) 지울까요?", "보기 삭제", "삭제"))) return;
    await this.storeOlapViews(this.olapViews().filter((x, k) => k !== i));
  },

  async storeOlapViews(list) {
    const meta = this.loaded.meta;
    meta.olapViews = list;
    try {
      if (meta.modelId) {
        const m = this.models.find(x => x.id === meta.modelId);
        if (m) { m.olapViews = list; await LensStore.saveModel(JSON.parse(JSON.stringify(m))); }
        if (this.model && this.model.id === meta.modelId) this.model.olapViews = list;
      } else if (this.metas.some(x => x.id === meta.id)) {
        const m = this.metas.find(x => x.id === meta.id);
        m.olapViews = list;
        await LensStore.saveMeta(JSON.parse(JSON.stringify(m)));
      } else LensNotice.show("메타정보를 저장하면 보기도 함께 남습니다.", "warning");
    } catch (e) { this.fail(e, "보기 저장"); }
    this.renderOlapViews();
  }
});

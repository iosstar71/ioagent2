// =============================================================================
// IOSTAR-Lens 시험 페이지 — 4번 탭 OLAP (끌어 놓기 다차원 피벗)
//  화면 방식은 OLAP 파일럿(브랜치 claude/vibrant-euler-g6wez3)과 같음:
//   왼쪽 필드 목록 → 필터 · 열 · 행 영역으로 끌어 놓기, 칩을 끌어 순서 바꾸기, 칩 ▾ = 값 고르기, × = 빼기,
//   바뀔 때마다 다시 집계, 행 ▸ 내려가 보기, 열은 여러 단계(묶음마다 소계), 셀 두 번 누르기 = 원본 행
//  계산은 이 PC 엔진: 가장 아래 묶음까지 한 번 집계 → core/olap.js 큐브가 행 · 열 모든 단계 소계 · 총계를 만듦
//  대상: 지금 자료(파일 또는 자료 모델 조합) / 구간 표(6번 탭에서 만든 상태 구간)
// =============================================================================
/* global LensPage, LensUi, LensNotice, LensDialog, LensEngine, LensStore, LensAnalyses, LensAggregate, LensOlap, LensLimits */
Object.assign(LensPage, {
  olap: null,          // { src, rows:[D], cols:[D], filterZone:[D], filters:{ id: [값] }, meas:["fn|열" | "count|" | "expr|이름"], sort }
  olapCube: null,
  olapOpen: new Set(),
  ivTableInfo: null,
  _olapSeq: 0,
  _olapTimer: null,
  _drag: null,          // 끌고 있는 것 { d: D } 또는 { hier: [D] }
  _pop: null,           // 값 고르기 창 { id, d, members, picked }
  _olapVisible: [],

  // D = { col, bucket } — 같은 날짜 열도 단위가 다르면 다른 차원 (예: 일자(연) 은 열, 일자(월) 은 행)
  dimId(d) { return d.col + (d.bucket ? "|" + d.bucket : ""); },
  dimLabel(d) {
    const short = d.col.indexOf(".") > 0 ? d.col.slice(d.col.indexOf(".") + 1) : d.col;
    return short + (d.bucket ? "(" + LensAggregate.BUCKETS[d.bucket] + ")" : "");
  },
  isDateCol(name) { const c = this.olapColumns().find(x => x.name === name); return !!c && (c.type === "date" || c.type === "datetime"); },

  initOlap() {
    const on = (n, f) => LensUi.on(n, f.bind(this));
    on("olapSrc", el => { this.olap = this.defaultOlap(el.value); this.renderOlap(); this.queueOlap(); });
    on("olapSwap", () => { const o = this.olap; if (!o) return; const r = o.rows; o.rows = o.cols; o.cols = r; this.renderOlap(); this.queueOlap(); });
    on("olapSortChange", el => { if (this.olap) { this.olap.sort = el.value; this.queueOlap(true); } });
    on("olapExpand", el => { this.openToLevel(+el.getAttribute("data-level")); this.renderOlapTable(); });
    on("olapToggle", el => { const k = el.getAttribute("data-key"); if (this.olapOpen.has(k)) this.olapOpen.delete(k); else this.olapOpen.add(k); this.renderOlapTable(); });
    on("olapCsv", () => this.olapCsv());
    on("olapSaveView", () => this.saveOlapView());
    on("olapView", (el, ev) => {
      if (ev.target.classList.contains("x")) { this.deleteOlapView(+el.getAttribute("data-i")); return; }
      this.applyOlapView(this.olapViews()[+el.getAttribute("data-i")]);
    });
    on("olapChipRemove", el => { this.moveDim(this.chipDim(el), "none"); });
    on("olapChipFilter", el => this.openPop(this.chipDim(el), el));
    on("olapChipBucket", el => {
      const d = this.chipDim(el), nd = { col: d.col, bucket: el.value };
      const o = this.olap;
      ["rows", "cols", "filterZone"].forEach(z => { o[z] = o[z].map(x => (this.dimId(x) === this.dimId(d) ? nd : x)); });
      delete o.filters[this.dimId(d)];
      this.renderOlap(); this.queueOlap();
    });
    on("olapDimCheck", el => {
      const d = this.listDim(el);
      if (el.checked) this.moveDim(d, "rows"); else this.moveDim(d, "none");
    });
    on("olapMeasCheck", () => { this.readMeasures(); this.queueOlap(); });
    on("olapMeasFn", () => { this.readMeasures(); this.queueOlap(); });
    on("olapPopCancel", () => this.closePop());
    on("olapPopApply", () => this.applyPop());
    on("olapDetailClose", () => { document.getElementById("olapDetail").classList.add("hidden"); LensUi.$$("#olapTable td.picked").forEach(t => t.classList.remove("picked")); });
    this.setupOlapDrag();
    document.getElementById("olapTable").addEventListener("dblclick", e => { const td = e.target.closest("td[data-c]"); if (td) this.openDetail(td); });
    const ps = document.getElementById("olapPopSearch");
    ps.addEventListener("input", () => this.renderPopList());
    document.getElementById("olapPopAll").addEventListener("change", e => { this.popShown().forEach(m => { if (e.target.checked) this._pop.picked.add(m); else this._pop.picked.delete(m); }); this.renderPopList(); });
    document.getElementById("olapPopList").addEventListener("change", e => { if (!this._pop) return; if (e.target.checked) this._pop.picked.add(e.target.value); else this._pop.picked.delete(e.target.value); this.renderPopList(); });
    document.addEventListener("mousedown", e => { const p = document.getElementById("olapPop"); if (this._pop && !p.contains(e.target) && !e.target.closest('[data-act="olapChipFilter"]')) this.closePop(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && this._pop) this.closePop(); });
    this.renderOlap();
  },

  // ---------------- 대상 · 기본 배치 ----------------
  olapColumns(src) {
    if ((src || (this.olap && this.olap.src)) === "ivtable") return this.ivTableInfo ? this.ivTableInfo.columns : [];
    return this.loaded ? this.loaded.columns : [];
  },
  olapMetaInfo() { return (this.olap && this.olap.src === "ivtable" && this.ivTableInfo ? this.ivTableInfo.meta : this.loaded && this.loaded.meta) || {}; },
  olapEngineId() { return this.olap && this.olap.src === "ivtable" ? "ivtable" : this.DS; },

  defaultOlap(src) {
    src = src || "current";
    const cols = this.olapColumns(src);
    const has = n => cols.some(c => c.name === n);
    const meas = src === "ivtable" ? ["expr|시간(시간)"] : ["count|"];
    const meta = src === "ivtable" && this.ivTableInfo ? this.ivTableInfo.meta : this.loaded ? this.loaded.meta : {};
    // 처음 행: 자료 모델 계층의 맨 위 단계 → 구간 표면 상태 → 값 종류가 적당한(3~50) 차원
    const h = (meta.hierarchies || []).find(x => x.levels.length && has(x.levels[0]));
    let first = h ? h.levels[0] : src === "ivtable" && has("구간.상태") ? "구간.상태" : "";
    if (!first) {
      const dict = cols.filter(c => c.kind === "dict" && c.role !== "key");
      const pick = dict.find(c => c.distinct >= 3 && c.distinct <= 50) || dict.find(c => c.distinct > 1) || dict[0];
      first = pick ? pick.name : "";
    }
    return { src, rows: first ? [{ col: first }] : [], cols: [], filterZone: [], filters: {}, meas, sort: "value" };
  },

  onOlapData() {
    this.ivTableInfo = null;
    LensEngine.call("drop", { id: "ivtable" }).catch(() => {});
    this.olap = this.defaultOlap("current");
    this.olapCube = null;
    document.getElementById("olapTable").innerHTML = '<div class="empty">차원을 행 · 열에 놓고 측정값을 고르면 바로 집계합니다.</div>';
    document.getElementById("olapMeta").textContent = "";
    document.getElementById("olapDetail").classList.add("hidden");
    if (this.charts.olapChart) { this.charts.olapChart.dispose(); delete this.charts.olapChart; }
    this.renderOlap();
  },

  placed() { const o = this.olap; return o ? o.rows.concat(o.cols, o.filterZone) : []; },

  // ---------------- 필드 목록 · 영역 그리기 ----------------
  renderOlap() {
    const target = document.getElementById("olapTarget");
    if (!this.loaded) {
      target.textContent = "(자료 없음)";
      ["olapDimList", "olapMeasList", "olapZoneFilters", "olapZoneCols", "olapZoneRows"].forEach(id => { document.getElementById(id).innerHTML = ""; });
      document.getElementById("olapDimList").innerHTML = '<li class="muted small">1번 탭에서 파일을 읽거나 3번 탭에서 자료 모델을 조합하면 나옵니다.</li>';
      document.getElementById("olapViews").innerHTML = "";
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
  },

  renderFieldList() {
    const esc = LensUi.esc, cols = this.olapColumns(), placedCols = new Set(this.placed().map(d => d.col));
    const dims = cols.filter(c => c.kind === "dict" || c.type === "date" || c.type === "datetime");
    const has = n => cols.some(c => c.name === n);
    let h = "";
    // 계층 (자료 모델) · 날짜 계층
    const hiers = (this.olapMetaInfo().hierarchies || []).filter(x => x.levels.length && x.levels.every(has)).map(x => ({ name: x.name, levels: x.levels.map(c => ({ col: c })) }));
    dims.filter(c => c.type === "date" || c.type === "datetime").forEach(c => hiers.push({ name: this.dimLabel({ col: c.name }) + ": 연 › 분기 › 월", levels: ["year", "quarter", "month"].map(b => ({ col: c.name, bucket: b })) }));
    if (hiers.length) h += '<li class="fl-group">계층 (한 번에 넣기)</li>' + hiers.map(x => '<li class="dim hier" draggable="true" data-hier="' + esc(JSON.stringify(x.levels)) + '">▤ ' + esc(x.name) + "</li>").join("");
    // 차원 — 표(별칭)별로 묶음
    let group = null;
    dims.forEach(c => {
      const g = c.name.indexOf(".") > 0 ? c.name.slice(0, c.name.indexOf(".")) : "";
      if (g !== group) { group = g; h += '<li class="fl-group">' + esc(g || "열") + "</li>"; }
      const isDate = c.type === "date" || c.type === "datetime";
      const bsel = isDate ? '<select data-bucket-for="' + esc(c.name) + '">' + ["year", "quarter", "month", "week", "day"].concat(c.type === "datetime" ? ["hour", "hourOfDay"] : []).concat(["weekday"]).map(k => '<option value="' + k + '"' + (k === "month" ? " selected" : "") + ">" + LensAggregate.BUCKETS[k] + "</option>").join("") + "</select>" : "";
      h += '<li class="dim" draggable="true" data-dim="' + esc(c.name) + '"><input type="checkbox" data-change="olapDimCheck" data-dim="' + esc(c.name) + '"' + (placedCols.has(c.name) ? " checked" : "") + ' title="체크 = 행 끝에 넣기">' +
        "<span>" + esc(this.dimLabel({ col: c.name })) + "</span>" + (c.distinct ? '<span class="grp">' + LensUi.fmtInt(c.distinct) + "</span>" : "") + bsel + "</li>";
    });
    document.getElementById("olapDimList").innerHTML = h || '<li class="muted small">차원이 없습니다.</li>';
    // 측정값
    const nums = cols.filter(c => c.kind === "num" && c.type !== "date" && c.type !== "datetime");
    let m = '<li><input type="checkbox" data-change="olapMeasCheck" data-meas="count|"' + (this.olap.meas.indexOf("count|") >= 0 ? " checked" : "") + "> 건수</li>";
    nums.forEach(c => {
      const cur = this.olap.meas.find(x => x.slice(x.indexOf("|") + 1) === c.name && x.indexOf("expr|") !== 0);
      const fn = cur ? cur.slice(0, cur.indexOf("|")) : "sum";
      m += '<li><input type="checkbox" data-change="olapMeasCheck" data-meas-col="' + esc(c.name) + '"' + (cur ? " checked" : "") + "> <span>" + esc(this.dimLabel({ col: c.name })) + '</span><select data-change="olapMeasFn" data-fn-for="' + esc(c.name) + '">' +
        ["sum", "avg", "min", "max"].map(k => '<option value="' + k + '"' + (k === fn ? " selected" : "") + ">" + LensOlap.FN_LABEL[k] + "</option>").join("") + "</select></li>";
    });
    (this.olapMetaInfo().measures || []).forEach(x => { m += '<li><input type="checkbox" data-change="olapMeasCheck" data-meas="expr|' + esc(x.name) + '"' + (this.olap.meas.indexOf("expr|" + x.name) >= 0 ? " checked" : "") + "> 계산 · " + esc(x.name) + "</li>"; });
    document.getElementById("olapMeasList").innerHTML = m;
  },

  readMeasures() {
    const out = [];
    LensUi.$$("#olapMeasList input[type=checkbox]").forEach(cb => {
      if (!cb.checked) return;
      if (cb.hasAttribute("data-meas")) out.push(cb.getAttribute("data-meas"));
      else { const c = cb.getAttribute("data-meas-col"); const sel = LensUi.$('#olapMeasList select[data-fn-for="' + CSS.escape(c) + '"]'); out.push((sel ? sel.value : "sum") + "|" + c); }
    });
    this.olap.meas = out;
  },

  zoneList(z) { const o = this.olap; return z === "rows" ? o.rows : z === "cols" ? o.cols : o.filterZone; },

  renderZones() {
    const esc = LensUi.esc, o = this.olap;
    [["filters", "olapZoneFilters"], ["cols", "olapZoneCols"], ["rows", "olapZoneRows"]].forEach(([z, id]) => {
      document.getElementById(id).innerHTML = this.zoneList(z).map(d => {
        const f = o.filters[this.dimId(d)];
        const bsel = d.bucket ? '<select data-change="olapChipBucket" data-dimid="' + esc(this.dimId(d)) + '" title="날짜 단위">' + ["year", "quarter", "month", "week", "day", "hour", "hourOfDay", "weekday"].map(k => '<option value="' + k + '"' + (k === d.bucket ? " selected" : "") + ">" + LensAggregate.BUCKETS[k] + "</option>").join("") + "</select>" : "";
        return '<span class="chip' + (f ? " filtered" : "") + '" draggable="true" data-dimid="' + esc(this.dimId(d)) + '" title="' + esc(d.col) + '"><span>' + esc(this.dimLabel({ col: d.col })) + "</span>" + bsel +
          (f ? '<span class="count">(' + f.length + ")</span>" : "") +
          '<button type="button" data-act="olapChipFilter" data-dimid="' + esc(this.dimId(d)) + '" title="값 고르기">▾</button><button type="button" data-act="olapChipRemove" data-dimid="' + esc(this.dimId(d)) + '" title="빼기">×</button></span>';
      }).join("");
    });
  },

  chipDim(el) { const id = el.getAttribute("data-dimid") || el.closest("[data-dimid]").getAttribute("data-dimid"); return this.placed().find(d => this.dimId(d) === id); },
  listDim(el) {
    const col = el.getAttribute("data-dim") || el.closest("[data-dim]").getAttribute("data-dim");
    if (!this.isDateCol(col)) return { col };
    const sel = LensUi.$('#olapDimList select[data-bucket-for="' + CSS.escape(col) + '"]');
    return { col, bucket: sel ? sel.value : "month" };
  },

  // d 를 zone 의 index 자리로 (none = 빼기). 같은 열 · 다른 단위는 따로 있을 수 있음
  moveDim(d, zone, index) {
    if (!d) return;
    const o = this.olap, id = this.dimId(d);
    ["rows", "cols", "filterZone"].forEach(z => { o[z] = o[z].filter(x => this.dimId(x) !== id); });
    if (zone === "none") delete o.filters[id];
    else { const list = this.zoneList(zone); list.splice(index == null ? list.length : index, 0, d); }
    this.renderFieldList(); this.renderZones(); this.queueOlap();
  },

  // ---------------- 끌어 놓기 (외부 라이브러리 없음) ----------------
  setupOlapDrag() {
    const pane = document.getElementById("pane-olap");
    const marks = () => LensUi.$$(".drop-target, .insert-before, .insert-after", pane).forEach(el => el.classList.remove("drop-target", "insert-before", "insert-after"));
    const dropIndex = (zoneEl, x, y) => {
      const dragId = this._drag && this._drag.d ? this.dimId(this._drag.d) : null;
      const chips = LensUi.$$(".chip", zoneEl).filter(c => c.getAttribute("data-dimid") !== dragId);
      for (let i = 0; i < chips.length; i++) { const r = chips[i].getBoundingClientRect(); if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) return { index: i, chips }; }
      return { index: chips.length, chips };
    };
    pane.addEventListener("dragstart", e => {
      const chip = e.target.closest && e.target.closest(".chip[draggable]");
      const li = e.target.closest && e.target.closest("li.dim[draggable]");
      if (chip) { this._drag = { d: this.chipDim(chip) }; chip.classList.add("dragging"); }
      else if (li && li.hasAttribute("data-hier")) this._drag = { hier: JSON.parse(li.getAttribute("data-hier")) };
      else if (li) this._drag = { d: this.listDim(li) };
      else return;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", "olap");
    });
    pane.addEventListener("dragend", () => { this._drag = null; marks(); LensUi.$$(".dragging", pane).forEach(el => el.classList.remove("dragging")); });
    LensUi.$$("[data-zone]", pane).forEach(zoneEl => {
      zoneEl.addEventListener("dragover", e => {
        if (!this._drag) return;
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
        if (!this._drag) return;
        e.preventDefault();
        const zone = zoneEl.getAttribute("data-zone"), drag = this._drag;
        const index = zone === "none" ? undefined : dropIndex(zoneEl, e.clientX, e.clientY).index;
        this._drag = null;
        marks();
        if (drag.hier) {
          if (zone === "none") return;
          const o = this.olap, ids = new Set(drag.hier.map(d => this.dimId(d)));
          ["rows", "cols", "filterZone"].forEach(z => { o[z] = o[z].filter(x => !ids.has(this.dimId(x))); });
          const list = this.zoneList(zone);
          list.splice(Math.min(index, list.length), 0, ...drag.hier);
          this.renderFieldList(); this.renderZones(); this.queueOlap();
        } else this.moveDim(drag.d, zone, index);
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
    if (p.picked.size === p.members.length) delete this.olap.filters[p.id];
    else this.olap.filters[p.id] = p.members.filter(m => p.picked.has(m));
    this.closePop();
    this.renderZones();
    this.queueOlap();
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

  // ---------------- 집계 (바뀔 때마다, 마지막 요청만 반영) ----------------
  queueOlap(keepOpen) {
    clearTimeout(this._olapTimer);
    this._olapTimer = setTimeout(() => this.runOlap(keepOpen), 120);
  },

  async runOlap(keepOpen) {
    if (!this.loaded || !this.olap) return;
    const o = this.olap, seq = ++this._olapSeq;
    const meta = document.getElementById("olapMeta"), box = document.getElementById("olapTable");
    if (!o.meas.length) { this.olapCube = null; box.innerHTML = '<div class="empty">측정값을 하나 이상 고르세요.</div>'; meta.textContent = ""; return; }
    let comp;
    try { comp = this.compileMeasures(); } catch (e) { LensDialog.alert("계산 측정값을 해석할 수 없습니다: " + e.message, "다차원 분석"); return; }
    const cols = this.olapColumns();
    const missing = comp.cols.filter(c => !cols.some(x => x.name === c));
    if (missing.length) { box.innerHTML = '<div class="empty">이 자료에 없는 열을 쓰는 측정값: ' + LensUi.esc(missing.join(", ")) + "</div>"; return; }
    const dims = o.rows.concat(o.cols).map(d => ({ col: d.col, bucket: d.bucket }));
    const filters = this.engineFilters();
    meta.textContent = "집계 중…";
    const t0 = performance.now();
    let res;
    try { res = await LensEngine.call("olap", { id: this.olapEngineId(), query: { dims, measures: LensOlap.engineMeasures(comp.cols), filters } }); } catch (e) { this.fail(e, "다차원 분석"); return; }
    if (seq !== this._olapSeq) return;  // 더 새 요청이 있으면 버림
    if (res.tooMany) {
      this.limitHit("olapGroups", "묶음 " + LensUi.fmtInt(res.groupCount) + "개 — 표를 만들지 않음");
      this.olapCube = null;
      box.innerHTML = '<div class="empty">묶음이 ' + LensUi.fmtInt(res.groupCount) + "개로 너무 많습니다 (한도 " + LensUi.fmtInt(LensLimits.get("olapGroups")) + "). 값 종류가 많은 차원을 빼거나 필터를 거세요.</div>";
      meta.textContent = "";
      return;
    }
    const t1 = performance.now();
    this.olapCube = LensOlap.buildCube(res, o.rows.length, o.cols.length, comp.cols, { sort: o.sort });
    this.olapComp = comp;
    this.olapRowDims = o.rows.slice(); this.olapColDims = o.cols.slice(); this.olapFiltersUsed = filters;
    if (!keepOpen) this.openToLevel(this.countRows(this.olapCube.rowRoot) <= 300 ? 99 : 1);
    this.renderOlapTable();
    this.drawOlapChart();
    const t2 = performance.now();
    meta.innerHTML = "<span>집계 " + LensUi.fmtMs(res.ms) + "</span><span>표 · 그래프 " + LensUi.fmtMs(t2 - t1) + "</span><span>대상 " + LensUi.fmtInt(res.rowsUsed) + "행</span><span>가장 아래 묶음 " + LensUi.fmtInt(res.groups.length) + "개</span><span>열 " + LensUi.fmtInt(this.olapCube.columns.length) + "칸 × 측정값 " + comp.measures.length + "</span>" + (filters.length ? '<span class="badge info">필터 ' + filters.length + "</span>" : "");
    this.log({ what: "다차원 분석", target: (o.rows.map(d => this.dimLabel(d)).join(" › ") || "전체") + (o.cols.length ? " × " + o.cols.map(d => this.dimLabel(d)).join(" › ") : ""), rows: res.rowsUsed, ms: t2 - t0, detail: "집계 " + LensUi.fmtMs(res.ms) + " · 묶음 " + LensUi.fmtInt(res.groups.length) });
  },

  countRows(node) { let n = 0; node.list.forEach(c => { n += 1 + this.countRows(c); }); return n; },

  openToLevel(n) {
    this.olapOpen = new Set();
    if (!this.olapCube) return;
    const walk = node => node.list.forEach(ch => { if (ch.depth < n && ch.list.length) { this.olapOpen.add(ch.key); walk(ch); } });
    walk(this.olapCube.rowRoot);
  },

  fmtMeasure(m, v) {
    if (v == null || !isFinite(v)) return "";
    if (m.fmt === "pct") return (Math.round(v * 1000) / 10).toLocaleString("ko-KR") + "%";
    return LensUi.fmtNum(v);
  },

  olapRowsVisible() { return this.olapCube ? LensOlap.visibleRows(this.olapCube, this.olapOpen, null) : []; },

  // ---------------- 표 ----------------
  renderOlapTable() {
    const cube = this.olapCube, box = document.getElementById("olapTable");
    if (!cube) return;
    const ms = this.olapComp.measures, M = ms.length, esc = LensUi.esc, nC = this.olapColDims.length, nR = this.olapRowDims.length;
    const maxCells = LensLimits.get("olapCols");
    if (cube.columns.length * M > maxCells) {
      this.limitHit("olapCols", "열 " + LensUi.fmtInt(cube.columns.length) + "칸 × 측정값 " + M + " — 표를 그리지 않음");
      box.innerHTML = '<div class="empty">열이 너무 많습니다 (' + LensUi.fmtInt(cube.columns.length * M) + "칸, 한도 " + LensUi.fmtInt(maxCells) + "). 열 차원을 줄이거나 행으로 옮기세요.</div>";
      return;
    }
    if (!cube.rowRoot.list.length && !cube.colRoot.list.length && !cube.value(cube.rowRoot, cube.colRoot)) { box.innerHTML = '<div class="empty">조건에 맞는 자료가 없습니다.</div>'; return; }
    // 머리글: 열 차원 단계마다 한 줄 + 측정값 줄
    const levels = Math.max(nC, 1);
    const head = Array.from({ length: levels }, () => []);
    const span = (node) => { if (node.depth === nC) return 1; let n = node.depth > 0 ? 1 : 0; node.list.forEach(c => { n += span(c); }); return n; };
    (function walk(node) {
      if (node.depth > 0) head[node.depth - 1].push('<th class="grp" colspan="' + span(node) * M + '">' + esc(node.label) + "</th>");
      if (node.depth === nC) return;
      node.list.forEach(walk);
      if (node.depth > 0) head[node.depth].push('<th class="sub" colspan="' + M + '" rowspan="' + (nC - node.depth) + '">소계</th>');
    })(cube.colRoot);
    head[0].push('<th class="grand" colspan="' + M + '" rowspan="' + levels + '">총계</th>');
    const corner = this.olapRowDims.map(d => this.dimLabel(d)).join(" › ") || "전체";
    let h = '<table class="tbl olap-tbl"><thead>';
    head.forEach((cells, i) => { h += "<tr>" + (i === 0 ? '<th class="corner" rowspan="' + (levels + 1) + '">' + esc(corner) + "</th>" : "") + cells.join("") + "</tr>"; });
    h += "<tr>" + cube.columns.map(c => ms.map(m => '<th class="' + (c.kind === "leaf" ? "" : c.kind) + '">' + esc(m.label) + "</th>").join("")).join("") + "</tr></thead><tbody>";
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
  },

  // ---------------- 상세 내역 (셀 두 번 누르기) ----------------
  async openDetail(td) {
    const cube = this.olapCube;
    if (!cube) return;
    const r = +td.getAttribute("data-r"), col = cube.columns[+td.getAttribute("data-c")];
    const rowNode = r < 0 ? cube.rowRoot : this._olapVisible[r];
    const coords = [], parts = [];
    rowNode.path.forEach((label, i) => { const d = this.olapRowDims[i]; coords.push({ col: d.col, bucket: d.bucket, label }); parts.push(this.dimLabel(d) + "=" + label); });
    col.node.path.forEach((label, i) => { const d = this.olapColDims[i]; coords.push({ col: d.col, bucket: d.bucket, label }); parts.push(this.dimLabel(d) + "=" + label); });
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
    if (!cube) { LensNotice.show("먼저 행 · 측정값을 고르세요.", "warning"); return; }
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
      document.getElementById("olapChartNote").textContent = "맨 위 단계 행 상위 " + top.length + "개 × " + cube.colDims[0] + " — " + m.label;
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

  // ---------------- 보기 저장 (자료 모델 또는 등록된 메타정보에) ----------------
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
      filters, meas: v.meas && v.meas.length ? v.meas : ["count|"], sort: v.sort || "value"
    };
  },

  renderOlapViews() {
    const names = new Set(this.olapColumns("current").map(c => c.name).concat(this.olapColumns("ivtable").map(c => c.name)));
    document.getElementById("olapViews").innerHTML = this.olapViews().map((v, i) => {
      const n = this.normView(v);
      const srcOk = n.src !== "ivtable" || this.ivTableInfo;
      const ok = srcOk && n.rows.concat(n.cols, n.filterZone).every(d => names.has(d.col));
      return '<button type="button" class="an-item user" data-act="olapView" data-i="' + i + '"' + (ok ? "" : ' disabled title="' + (srcOk ? "이 자료에 없는 열" : "6번 탭에서 [구간 → 다차원 분석]를 먼저") + '"') + ">" + LensUi.esc(v.name) + '<span class="x" title="삭제">✕</span></button>';
    }).join("") || '<span class="muted small">없음</span>';
  },

  async applyOlapView(v) {
    if (!v) return;
    const n = this.normView(v);
    if (n.src === "ivtable" && !this.ivTableInfo) { LensNotice.show("이 보기는 구간 표용입니다. 6번 탭에서 [구간 → 다차원 분석]를 먼저 누르세요.", "warning"); return; }
    this.olap = JSON.parse(JSON.stringify(n));
    this.renderOlap();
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

  // 자료 모델이면 모델에, 파일이면 등록된 메타정보에 붙여 둠 (JSON 으로 함께 공유)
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

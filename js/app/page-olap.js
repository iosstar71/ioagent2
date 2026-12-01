// =============================================================================
// IOSTAR-Lens 시험 페이지 — 4번 탭 OLAP (다차원 분석)
//  행 차원(여러 단계 · 드릴다운) × 열 차원(선택) × 측정값(건수 · 합계 · 평균 · 최소 · 최대 · 계산식) + 거르기
//  대상: 지금 자료(파일 또는 자료 모델 조합) / 구간 표(6번 탭에서 만든 상태 구간)
//  소계 · 총계는 core/olap.js 큐브가 가장 아래 묶음에서 위로 합쳐 만듦
// =============================================================================
/* global LensPage, LensUi, LensNotice, LensDialog, LensEngine, LensStore, LensAnalyses, LensAggregate, LensOlap, LensLimits */
Object.assign(LensPage, {
  olap: null,
  olapCube: null,
  olapOpen: new Set(),
  ivTableInfo: null,

  initOlap() {
    const on = (n, f) => LensUi.on(n, f.bind(this));
    on("olapAddRow", () => { this.readOlap(); this.olap.rows.push({ col: "" }); this.renderOlap(); });
    on("olapAddHier", el => { if (!el.value) return; this.readOlap(); this.olap.rows = this.olap.rows.filter(r => r.col).concat(JSON.parse(el.value)); el.value = ""; this.renderOlap(); });
    on("olapAddMeas", () => { this.readOlap(); this.olap.meas.push("count|"); this.renderOlap(); });
    on("olapAddFilter", () => { this.readOlap(); this.olap.filters.push({ col: "", values: [] }); this.renderOlap(); });
    on("olapDel", el => { this.readOlap(); this.olap[el.getAttribute("data-list")].splice(+el.getAttribute("data-i"), 1); this.renderOlap(); });
    on("olapMove", el => { this.readOlap(); const i = +el.getAttribute("data-i"), r = this.olap.rows; if (i > 0) { const t = r[i - 1]; r[i - 1] = r[i]; r[i] = t; } this.renderOlap(); });
    on("olapDim", () => { this.readOlap(); this.renderOlap(); });
    on("olapFilterCol", el => { this.readOlap(); this.olap.filters[+el.getAttribute("data-i")].values = []; this.renderOlap(); });
    on("olapSrc", el => { this.olap = this.defaultOlap(el.value); this.renderOlap(); });
    on("olapSwap", () => { this.readOlap(); const o = this.olap; const last = o.rows.pop(); if (o.col && o.col.col) o.rows.push(o.col); o.col = last && last.col ? last : null; this.renderOlap(); this.runOlap(); });
    on("runOlap", btn => LensUi.busy(btn, () => this.runOlap()));
    on("olapToggle", el => { const k = el.getAttribute("data-key"); if (this.olapOpen.has(k)) this.olapOpen.delete(k); else this.olapOpen.add(k); this.renderOlapTable(); });
    on("olapLevel", el => { this.openToLevel(+el.getAttribute("data-level")); this.renderOlapTable(); });
    on("olapCsv", () => this.olapCsv());
    on("olapSaveView", () => this.saveOlapView());
    on("olapView", (el, ev) => {
      if (ev.target.classList.contains("x")) { this.deleteOlapView(+el.getAttribute("data-i")); return; }
      this.applyOlapView(this.olapViews()[+el.getAttribute("data-i")]);
    });
    this.renderOlap();
  },

  // 대상 자료의 열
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
    // 처음 행: 자료 모델 계층의 맨 위 단계 → 구간 표면 상태 → 값 종류가 적당한(3~50) 차원
    const meta = src === "ivtable" && this.ivTableInfo ? this.ivTableInfo.meta : this.loaded ? this.loaded.meta : {};
    const h = (meta.hierarchies || []).find(x => x.levels.length && has(x.levels[0]));
    let first = h ? h.levels[0] : src === "ivtable" && has("구간.상태") ? "구간.상태" : "";
    if (!first) {
      const dict = cols.filter(c => c.kind === "dict" && c.role !== "key");
      const pick = dict.find(c => c.distinct >= 3 && c.distinct <= 50) || dict.find(c => c.distinct > 1) || dict[0];
      first = pick ? pick.name : "";
    }
    return { src, rows: first ? [{ col: first }] : [], col: null, meas, filters: [], sort: "value" };
  },

  onOlapData() {
    this.ivTableInfo = null;
    LensEngine.call("drop", { id: "ivtable" }).catch(() => {});
    this.olap = this.defaultOlap("current");
    this.olapCube = null;
    document.getElementById("olapTable").innerHTML = '<div class="empty">행 · 측정값을 고르고 [실행]을 누르세요.</div>';
    document.getElementById("olapMeta").textContent = "";
    if (this.charts.olapChart) { this.charts.olapChart.dispose(); delete this.charts.olapChart; }
    this.renderOlap();
  },

  measureOptions() {
    const cols = this.olapColumns();
    const nums = cols.filter(c => c.kind === "num" && c.type !== "date" && c.type !== "datetime");
    const out = [{ v: "count|", l: "건수" }];
    nums.forEach(c => ["sum", "avg", "min", "max"].forEach(fn => out.push({ v: fn + "|" + c.name, l: LensOlap.FN_LABEL[fn] + " · " + c.name })));
    (this.olapMetaInfo().measures || []).forEach(m => out.push({ v: "expr|" + m.name, l: "계산 · " + m.name }));
    return out;
  },

  hierOptions() {
    const cols = this.olapColumns();
    const has = n => cols.some(c => c.name === n);
    const out = [];
    (this.olapMetaInfo().hierarchies || []).forEach(h => { if (h.levels.length && h.levels.every(has)) out.push({ l: "계층: " + h.name, v: JSON.stringify(h.levels.map(c => ({ col: c }))) }); });
    cols.filter(c => c.type === "date" || c.type === "datetime").forEach(c => out.push({ l: "날짜: " + c.name + " (연 › 분기 › 월)", v: JSON.stringify(["year", "quarter", "month"].map(b => ({ col: c.name, bucket: b }))) }));
    return out;
  },

  renderOlap() {
    const target = document.getElementById("olapTarget");
    if (!this.loaded) {
      target.textContent = "";
      ["olapRows", "olapCol", "olapMeas", "olapFilters"].forEach(id => { document.getElementById(id).innerHTML = ""; });
      document.getElementById("olapRows").innerHTML = '<div class="muted small">1번 탭에서 파일을 읽거나 3번 탭에서 자료 모델을 조합하면 고를 수 있습니다.</div>';
      document.getElementById("olapHierPick").innerHTML = "";
      document.getElementById("olapViews").innerHTML = "";
      return;
    }
    if (!this.olap) this.olap = this.defaultOlap("current");
    const o = this.olap, esc = LensUi.esc;
    const srcOpts = '<option value="current"' + (o.src === "current" ? " selected" : "") + ">지금 자료 — " + esc(this.loaded.fileName) + " (" + LensUi.fmtInt(this.loaded.rowCount) + "행)</option>" +
      (this.ivTableInfo ? '<option value="ivtable"' + (o.src === "ivtable" ? " selected" : "") + ">구간 표 — " + LensUi.fmtInt(this.ivTableInfo.rowCount) + "구간</option>" : "");
    target.innerHTML = '<select id="olapSrcSel" data-change="olapSrc">' + srcOpts + "</select>";
    const cols = this.olapColumns();
    const dims = cols.filter(c => c.kind === "dict" || c.type === "date" || c.type === "datetime");
    const dimOpt = v => '<option value="">(열)</option>' + dims.map(c => '<option value="' + esc(c.name) + '"' + (c.name === v ? " selected" : "") + ">" + esc(c.name) + (c.distinct ? " (" + LensUi.fmtInt(c.distinct) + ")" : "") + "</option>").join("");
    const bucketSel = (d, f, i) => {
      const c = cols.find(x => x.name === d.col);
      if (!c || (c.type !== "date" && c.type !== "datetime")) return "";
      const keys = ["year", "quarter", "month", "week", "day"].concat(c.type === "datetime" ? ["hour", "hourOfDay"] : []).concat(["weekday"]);
      return '<select data-f="' + f + 'B" data-i="' + i + '">' + keys.map(k => '<option value="' + k + '"' + ((d.bucket || "month") === k ? " selected" : "") + ">" + LensAggregate.BUCKETS[k] + "</option>").join("") + "</select>";
    };
    document.getElementById("olapRows").innerHTML = o.rows.map((r, i) => '<div class="olap-line"><span class="badge">' + (i + 1) + '</span><select data-f="row" data-i="' + i + '" data-change="olapDim">' + dimOpt(r.col) + "</select>" + bucketSel(r, "row", i) +
      (i ? '<button type="button" class="btn" data-act="olapMove" data-i="' + i + '" title="위로">↑</button>' : "") + '<button type="button" class="btn" data-btn="danger" data-act="olapDel" data-list="rows" data-i="' + i + '">✕</button></div>').join("") || '<div class="muted small">행 차원이 없으면 전체 합계만 나옵니다.</div>';
    const hp = this.hierOptions();
    document.getElementById("olapHierPick").innerHTML = '<option value="">계층 · 날짜 단계 한 번에 넣기…</option>' + hp.map(h => '<option value="' + esc(h.v) + '">' + esc(h.l) + "</option>").join("");
    document.getElementById("olapCol").innerHTML = '<div class="olap-line"><select data-f="col" data-change="olapDim">' + dimOpt(o.col && o.col.col).replace("(열)", "(없음)") + "</select>" + (o.col ? bucketSel(o.col, "col", 0) : "") + "</div>";
    const mo = this.measureOptions();
    document.getElementById("olapMeas").innerHTML = o.meas.map((m, i) => '<div class="olap-line"><select data-f="meas" data-i="' + i + '">' + mo.map(x => '<option value="' + esc(x.v) + '"' + (x.v === m ? " selected" : "") + ">" + esc(x.l) + "</option>").join("") + "</select>" +
      (o.meas.length > 1 ? '<button type="button" class="btn" data-btn="danger" data-act="olapDel" data-list="meas" data-i="' + i + '">✕</button>' : "") + "</div>").join("");
    const fdims = cols.filter(c => c.kind === "dict");
    document.getElementById("olapFilters").innerHTML = o.filters.map((f, i) => '<div class="olap-line"><select data-f="fcol" data-i="' + i + '" data-change="olapFilterCol"><option value="">(열)</option>' + fdims.map(c => '<option value="' + esc(c.name) + '"' + (c.name === f.col ? " selected" : "") + ">" + esc(c.name) + "</option>").join("") + "</select>" +
      '<select data-f="fval" data-i="' + i + '" multiple size="4"></select><button type="button" class="btn" data-btn="danger" data-act="olapDel" data-list="filters" data-i="' + i + '">✕</button></div>').join("");
    o.filters.forEach((f, i) => { if (f.col) this.fillFilterValues(i, f); });
    document.getElementById("olapSort").value = o.sort || "value";
    this.renderOlapViews();
  },

  async fillFilterValues(i, f) {
    const sel = LensUi.$('#olapFilters select[data-f="fval"][data-i="' + i + '"]');
    if (!sel) return;
    const vals = await LensEngine.call("dictOf", { id: this.olapEngineId(), col: f.col, limit: 1000 });
    sel.innerHTML = ["(빈 값)"].concat(vals).map(v => '<option value="' + LensUi.esc(v) + '"' + (f.values.indexOf(v) >= 0 ? " selected" : "") + ">" + LensUi.esc(v) + "</option>").join("");
  },

  readOlap() {
    const o = this.olap;
    if (!o) return;
    o.rows = LensUi.$$('#olapRows select[data-f="row"]').map(s => { const b = LensUi.$('#olapRows select[data-f="rowB"][data-i="' + s.getAttribute("data-i") + '"]'); return { col: s.value, bucket: b ? b.value : undefined }; });
    const cs = LensUi.$('#olapCol select[data-f="col"]');
    if (cs) { const b = LensUi.$('#olapCol select[data-f="colB"]'); o.col = cs.value ? { col: cs.value, bucket: b ? b.value : undefined } : null; }
    o.meas = LensUi.$$('#olapMeas select[data-f="meas"]').map(s => s.value);
    o.filters = LensUi.$$('#olapFilters select[data-f="fcol"]').map(s => {
      const v = LensUi.$('#olapFilters select[data-f="fval"][data-i="' + s.getAttribute("data-i") + '"]');
      return { col: s.value, values: v ? Array.from(v.selectedOptions).map(x => x.value) : [] };
    });
    o.sort = document.getElementById("olapSort").value;
  },

  compileMeasures() {
    const defs = (this.olapMetaInfo().measures || []);
    return LensOlap.compile(this.olap.meas.map(v => {
      const [k, name] = [v.slice(0, v.indexOf("|")), v.slice(v.indexOf("|") + 1)];
      if (k === "expr") { const d = defs.find(x => x.name === name); return { label: name, expr: d ? d.expr : "count()", fmt: d ? d.fmt : "num" }; }
      if (k === "count") return { label: "건수", fn: "count" };
      return { label: LensOlap.FN_LABEL[k] + " · " + name, fn: k, col: name };
    }));
  },

  async runOlap() {
    if (!this.requireData()) return;
    this.readOlap();
    const o = this.olap;
    const rows = o.rows.filter(r => r.col);
    let comp;
    try { comp = this.compileMeasures(); } catch (e) { LensDialog.alert("계산 측정값을 해석할 수 없습니다: " + e.message, "OLAP"); return; }
    const cols = this.olapColumns();
    const missing = comp.cols.filter(c => !cols.some(x => x.name === c));
    if (missing.length) { LensDialog.alert("이 자료에 없는 열을 쓰는 측정값이 있습니다: " + missing.join(", "), "OLAP"); return; }
    const dims = rows.map(r => ({ col: r.col, bucket: r.bucket })).concat(o.col ? [{ col: o.col.col, bucket: o.col.bucket }] : []);
    const filters = o.filters.filter(f => f.col && f.values.length);
    const t0 = performance.now();
    let res;
    try { res = await LensEngine.call("olap", { id: this.olapEngineId(), query: { dims, measures: LensOlap.engineMeasures(comp.cols), filters } }); } catch (e) { this.fail(e, "OLAP"); return; }
    if (res.tooMany) {
      this.limitHit("olapGroups", "묶음 " + LensUi.fmtInt(res.groupCount) + "개 — 표를 만들지 않음");
      LensDialog.alert("묶음이 " + LensUi.fmtInt(res.groupCount) + "개로 너무 많아 표를 만들지 않았습니다 (한도 " + LensUi.fmtInt(LensLimits.get("olapGroups")) + " — 8번 탭에서 바꿈).\n\n값 종류가 많은 차원(키 · 주문번호 등)을 빼거나, 거르기를 더하거나, 날짜 단위를 크게(일 → 월) 바꿔 주세요.", "OLAP 크기 경고");
      return;
    }
    const t1 = performance.now();
    this.olapCube = LensOlap.buildCube(res, rows.length, !!o.col, comp.cols, { sort: o.sort, colLimit: LensLimits.get("olapCols") });
    if (o.col && this.olapCube.colLabels[this.olapCube.colLabels.length - 1] === "기타") this.limitHit("olapCols", "열 '" + o.col.col + "' 값이 많아 큰 순 " + LensLimits.get("olapCols") + "개 + 기타");
    this.olapComp = comp;
    this.openToLevel(1);
    this.renderOlapTable();
    this.drawOlapChart();
    const t2 = performance.now();
    document.getElementById("olapMeta").innerHTML = "<span>집계 " + LensUi.fmtMs(res.ms) + "</span><span>왕복 " + LensUi.fmtMs(t1 - t0) + "</span><span>표 · 그래프 " + LensUi.fmtMs(t2 - t1) + "</span><span>대상 " + LensUi.fmtInt(res.rowsUsed) + "행</span><span>가장 아래 묶음 " + LensUi.fmtInt(res.groups.length) + "개</span>" + (filters.length ? '<span class="badge info">거르기 ' + filters.length + "</span>" : "");
    this.log({ what: "OLAP", target: (rows.map(r => r.col).join(" › ") || "전체") + (o.col ? " × " + o.col.col : ""), rows: res.rowsUsed, ms: t2 - t0, detail: "집계 " + LensUi.fmtMs(res.ms) + " · 묶음 " + LensUi.fmtInt(res.groups.length) });
  },

  openToLevel(n) {
    this.olapOpen = new Set();
    if (!this.olapCube) return;
    const walk = node => node.list.forEach(ch => { if (ch.depth < n) { this.olapOpen.add(ch.key); walk(ch); } });
    walk(this.olapCube.root);
  },

  fmtMeasure(m, v) {
    if (v == null || !isFinite(v)) return "";
    if (m.fmt === "pct") return (Math.round(v * 1000) / 10).toLocaleString("ko-KR") + "%";
    return LensUi.fmtNum(v);
  },

  olapRowsVisible() { return this.olapCube ? LensOlap.visibleRows(this.olapCube, this.olapOpen, null) : []; },

  renderOlapTable() {
    const cube = this.olapCube, box = document.getElementById("olapTable");
    if (!cube) return;
    const ms = this.olapComp.measures, M = ms.length, esc = LensUi.esc;
    const hasCol = !!cube.colDim;
    const rowHead = esc(cube.rowDims.join(" › ") || "전체");
    let h = '<table class="tbl olap-tbl"><thead>';
    if (hasCol) {
      h += '<tr><th rowspan="' + (M > 1 ? 2 : 1) + '">' + rowHead + "</th>" + cube.colLabels.map(l => '<th class="grp" colspan="' + M + '">' + esc(l) + "</th>").join("") + '<th class="grp" colspan="' + M + '">합계</th></tr>';
      if (M > 1) h += "<tr>" + (cube.colLabels.map(() => ms.map(m => "<th>" + esc(m.label) + "</th>").join("")).join("")) + ms.map(m => "<th>" + esc(m.label) + "</th>").join("") + "</tr>";
    } else h += "<tr><th>" + rowHead + "</th>" + ms.map(m => "<th>" + esc(m.label) + "</th>").join("") + "</tr>";
    h += "</thead><tbody>";
    const cells = node => {
      let s = "";
      if (hasCol) for (let ci = 0; ci < cube.colCount; ci++) s += ms.map(m => '<td class="num">' + this.fmtMeasure(m, LensOlap.measureValue(m, node.raw[ci])) + "</td>").join("");
      s += ms.map(m => '<td class="num' + (hasCol ? " sub-col" : "") + '">' + this.fmtMeasure(m, LensOlap.measureValue(m, node.total)) + "</td>").join("");
      return s;
    };
    const vis = this.olapRowsVisible();
    const maxRows = LensLimits.get("olapScreenRows");
    if (vis.length > maxRows) this.limitHit("olapScreenRows", "OLAP 화면 " + LensUi.fmtInt(vis.length) + "줄 중 " + LensUi.fmtInt(maxRows) + "줄만 표시");
    vis.slice(0, maxRows).forEach(n => {
      const leaf = !n.list.length;
      const tg = leaf ? '<span class="tg leaf">·</span>' : '<button type="button" class="tg" data-act="olapToggle" data-key="' + esc(n.key) + '">' + (this.olapOpen.has(n.key) ? "▾" : "▸") + "</button>";
      h += '<tr class="lv' + n.depth + '"><td class="lbl ind' + Math.min(6, n.depth) + '">' + tg + esc(n.label) + "</td>" + cells(n) + "</tr>";
    });
    h += '<tr class="total"><td class="lbl">전체</td>' + cells(cube.root) + "</tr></tbody></table>";
    if (vis.length > maxRows) h += '<div class="muted small mt-6">화면에는 ' + LensUi.fmtInt(maxRows) + "줄까지 — 전체는 CSV 로 (한도: 8번 탭)</div>";
    box.innerHTML = h;
  },

  olapCsv() {
    const cube = this.olapCube;
    if (!cube) { LensNotice.show("먼저 [실행]하세요.", "warning"); return; }
    const ms = this.olapComp.measures;
    const head = [cube.rowDims.join(" > ") || "전체"];
    if (cube.colDim) cube.colLabels.concat(["합계"]).forEach(l => ms.forEach(m => head.push(l + (ms.length > 1 ? " · " + m.label : ""))));
    else ms.forEach(m => head.push(m.label));
    const line = (label, node) => {
      const r = [label];
      if (cube.colDim) for (let ci = 0; ci < cube.colCount; ci++) ms.forEach(m => r.push(LensOlap.measureValue(m, node.raw[ci])));
      ms.forEach(m => r.push(LensOlap.measureValue(m, node.total)));
      return r.map(v => (typeof v === "number" ? Math.round(v * 10000) / 10000 : v == null ? "" : v));
    };
    const rows = this.olapRowsVisible().map(n => line("  ".repeat(n.depth - 1) + n.label, n)).concat([line("전체", cube.root)]);
    LensUi.download(new Blob([this.csvOf(head, rows)], { type: "text/csv" }), "Lens_OLAP.csv");
  },

  drawOlapChart() {
    const cube = this.olapCube, m = this.olapComp.measures[0];
    const top = cube.root.list.slice(0, cube.colDim ? 7 : 30);
    const b = LensAnalyses.base();
    const el = document.getElementById("olapChart");
    if (!top.length) { if (this.charts.olapChart) this.charts.olapChart.clear(); return; }
    if (cube.colDim) {
      const timeLike = !!cube.colBucket;
      b.xAxis = LensAnalyses.axis(b, { type: "category", data: cube.colLabels, boundaryGap: !timeLike });
      b.series = top.map(n => ({ name: n.label, type: timeLike ? "line" : "bar", lineStyle: { width: 2 }, symbolSize: 7, data: n.raw.map(r => LensOlap.measureValue(m, r)) }));
      document.getElementById("olapChartNote").textContent = "맨 위 단계 상위 " + top.length + "개 × " + cube.colDim + " — " + m.label + (cube.root.list.length > top.length ? " (나머지는 표에서)" : "");
    } else {
      b.xAxis = LensAnalyses.axis(b, { type: "category", data: top.map(n => n.label), axisLabel: Object.assign({}, b._axis.axisLabel, { rotate: top.length > 10 ? 30 : 0 }) });
      b.series = [{ name: m.label, type: "bar", barMaxWidth: 36, data: top.map(n => LensOlap.measureValue(m, n.total)) }];
      delete b.legend;
      document.getElementById("olapChartNote").textContent = "맨 위 단계 — " + m.label;
    }
    b.yAxis = LensAnalyses.axis(b, { type: "value", name: m.label });
    b.tooltip.axisPointer = { type: cube.colDim ? "line" : "shadow" };
    const ch = this.chart("olapChart");
    el.classList.remove("hidden");
    ch.resize();
    ch.setOption(LensAnalyses.clean(b), true);
  },

  // ---------------- 보기 저장 (자료 모델 또는 등록된 메타정보에) ----------------
  olapViews() { return (this.loaded && this.loaded.meta && this.loaded.meta.olapViews) || []; },

  renderOlapViews() {
    const cols = new Set(this.olapColumns("current").map(c => c.name).concat(this.olapColumns("ivtable").map(c => c.name)));
    document.getElementById("olapViews").innerHTML = this.olapViews().map((v, i) => {
      const need = v.rows.map(r => r.col).concat(v.col ? [v.col.col] : []);
      const srcOk = v.src !== "ivtable" || this.ivTableInfo;
      const ok = srcOk && need.every(n => cols.has(n));
      return '<button type="button" class="an-item user" data-act="olapView" data-i="' + i + '"' + (ok ? "" : ' disabled title="' + (srcOk ? "이 자료에 없는 열" : "6번 탭에서 [구간을 OLAP 표로]를 먼저") + '"') + ">" + LensUi.esc(v.name) + '<span class="x" title="삭제">✕</span></button>';
    }).join("") || '<span class="muted small">없음</span>';
  },

  async applyOlapView(v) {
    if (!v) return;
    if (v.src === "ivtable" && !this.ivTableInfo) { LensNotice.show("이 보기는 구간 표용입니다. 6번 탭에서 [구간을 OLAP 표로]를 먼저 누르세요.", "warning"); return; }
    this.olap = JSON.parse(JSON.stringify({ src: v.src || "current", rows: v.rows, col: v.col, meas: v.meas, filters: v.filters || [], sort: v.sort || "value" }));
    this.renderOlap();
    await this.runOlap();
  },

  async saveOlapView() {
    if (!this.loaded) return;
    this.readOlap();
    const name = await LensDialog.prompt("보기 이름 (예: 라인 × 월 불량률)", "", "OLAP 보기 저장");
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

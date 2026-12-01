// =============================================================================
// IOSTAR-Lens 시험 페이지 — 3번 탭 분석 · 그래프
//  입력 칸은 분석 등록부(LensAnalyses.LIST)의 fields 와 열 의미로 만든다 → 어떤 자료든 같은 화면
// =============================================================================
/* global LensPage, LensUi, LensNotice, LensEngine, LensAnalyses, LensAggregate, LensLimits */
Object.assign(LensPage, {
  anId: "trend",
  anLast: null,

  initAnalysis() {
    const on = (n, f) => LensUi.on(n, f.bind(this));
    on("anPick", el => { this.anId = el.getAttribute("data-id"); this.renderAnList(); this.renderAnForm(); });
    on("runAnalysis", btn => LensUi.busy(btn, () => this.runAnalysis()));
    on("downloadAnTable", () => this.downloadAnTable());
    on("anDimCol", el => this.syncBucket(el));
    on("anFilterCol", el => this.loadFilterValues(el.value));
    this.onTheme = () => { if (this.anLast) this.runAnalysis(true); if (this.ivDrawn) this.drawIntervals(); };
    this.renderAnList();
    this.renderAnForm();
  },

  onDataLoaded() {
    this.renderAnForm();
    this.renderFilter();
    document.getElementById("anChart").innerHTML = "";
    if (this.charts.anChart) { this.charts.anChart.dispose(); delete this.charts.anChart; }
    document.getElementById("anTable").innerHTML = "";
    document.getElementById("anMeta").textContent = "";
    this.anLast = null;
    this.resetState();
    this.onOlapData();
  },

  renderAnList() {
    const groups = [];
    LensAnalyses.LIST.forEach(a => { if (groups.indexOf(a.group) < 0) groups.push(a.group); });
    document.getElementById("anList").innerHTML = groups.map(g => '<div class="an-group">' + g + "</div>" +
      LensAnalyses.LIST.filter(a => a.group === g).map(a => '<button type="button" class="an-item' + (a.id === this.anId ? " active" : "") + '" data-act="anPick" data-id="' + a.id + '">' + a.label + "</button>").join("")).join("");
    document.getElementById("anHelp").textContent = LensAnalyses.byId(this.anId).help;
  },

  colsBy() {
    const cols = this.loaded ? this.loaded.columns : [];
    return {
      dict: cols.filter(c => c.kind === "dict"),
      date: cols.filter(c => c.type === "date" || c.type === "datetime"),
      num: cols.filter(c => c.kind === "num" && c.type !== "date" && c.type !== "datetime")
    };
  },

  bucketOpts(sel, isDatetime) {
    const keys = ["year", "month", "week", "day"].concat(isDatetime ? ["hour", "hourOfDay"] : []).concat(["weekday"]);
    return keys.map(k => '<option value="' + k + '"' + (k === sel ? " selected" : "") + ">" + LensAggregate.BUCKETS[k] + "</option>").join("");
  },

  renderAnForm() {
    const form = document.getElementById("anForm");
    if (!this.loaded) { form.innerHTML = '<div class="full muted small">자료를 읽으면 고를 수 있습니다.</div>'; return; }
    const a = LensAnalyses.byId(this.anId), c = this.colsBy();
    const opt = (list, none, sel) => (none ? '<option value="">' + none + "</option>" : "") + list.map(x => '<option value="' + LensUi.esc(x.name) + '"' + (x.name === sel ? " selected" : "") + ">" + LensUi.esc(x.name) + "</option>").join("");
    const dimSelect = (f, none, dateOnly, dictOnly, idx) => {
      const list = dateOnly ? c.date : dictOnly ? c.dict : c.dict.concat(c.date);
      const def = none ? "" : (list[idx || 0] || list[0] || {}).name;
      return '<span class="inline"><select data-f="' + f + '" data-change="anDimCol">' + opt(list, none, def) + '</select><select data-f="' + f + '-bucket" class="hidden"></select></span>';
    };
    const label = { dim: "가로축 · 묶음", dim2: "세로축 차원", dim2opt: "하위 차원", split: "나눔(계열)", splitOpt: "색 나눔", date: "날짜", measure: "값", measureAdd: "값", num: "숫자 열", numX: "가로 숫자 열", numY: "세로 숫자 열", topN: "상위 개수", bins: "구간 수", percent: "비율 보기" };
    const fnOpts = add => (add ? ["count", "sum"] : ["count", "sum", "avg", "min", "max"]).map(k => '<option value="' + k + '">' + LensAnalyses.FN_LABEL[k] + "</option>").join("");
    let h = "";
    a.fields.forEach(f => {
      let ctl = "";
      switch (f) {
        case "dim": ctl = dimSelect("dim"); break;
        case "dim2": ctl = dimSelect("dim2", null, false, false, 1); break;
        case "dim2opt": ctl = dimSelect("dim2", "(없음)"); break;
        case "split": ctl = dimSelect("split", "(나누지 않음)", false, true); break;
        case "splitOpt": ctl = '<select data-f="split">' + opt(c.dict, "(나누지 않음)") + "</select>"; break;
        case "date": ctl = dimSelect("date", null, true); break;
        case "measure": case "measureAdd":
          ctl = '<span class="inline"><select data-f="fn">' + fnOpts(f === "measureAdd") + '</select><select data-f="mcol">' + opt(c.num, null) + "</select></span>"; break;
        case "num": ctl = '<select data-f="num">' + opt(c.num) + "</select>"; break;
        case "numX": ctl = '<select data-f="numX">' + opt(c.num) + "</select>"; break;
        case "numY": ctl = '<select data-f="numY">' + opt(c.num, null, (c.num[1] || c.num[0] || {}).name) + "</select>"; break;
        case "topN": ctl = '<span class="inline"><input type="number" data-f="topN" min="1" max="7" value="7" class="w60"><span class="muted small">나머지는 기타 (최대 7)</span></span>'; break;
        case "bins": ctl = '<input type="number" data-f="bins" min="5" max="200" value="30" class="w60">'; break;
        case "percent": ctl = '<label class="chk"><input type="checkbox" data-f="percent"> 100% 누적</label>'; break;
      }
      h += "<label>" + label[f] + "</label>" + ctl;
    });
    const needNum = a.fields.some(f => f === "num" || f === "numX" || f === "numY");
    if (needNum && !c.num.length) h += '<div class="full muted small">이 분석에는 숫자(측정값) 열이 필요합니다.</div>';
    const needDate = a.fields.indexOf("date") >= 0;
    if (needDate && !c.date.length) h += '<div class="full muted small">이 분석에는 날짜 열이 필요합니다.</div>';
    form.innerHTML = h;
    LensUi.$$('#anForm select[data-change="anDimCol"]').forEach(s => this.syncBucket(s));
  },

  // 날짜 열을 고르면 단위 선택을 보임 (기간이 길면 월, 짧으면 일)
  syncBucket(sel) {
    const b = sel.parentNode.querySelector('select[data-f$="-bucket"]');
    if (!b) return;
    const col = this.loaded.columns.find(c => c.name === sel.value);
    const isDate = col && (col.type === "date" || col.type === "datetime");
    b.classList.toggle("hidden", !isDate);
    if (isDate) {
      const f = sel.getAttribute("data-f");
      const def = f === "date" ? "day" : f === "dim2" ? "hourOfDay" : "month";
      b.innerHTML = this.bucketOpts(b.value || def, col.type === "datetime");
      if (!b.value) b.value = def;
    }
  },

  params() {
    const g = f => LensUi.$('#anForm [data-f="' + f + '"]');
    const dim = f => { const s = g(f); if (!s || !s.value) return null; const b = g(f + "-bucket"); return { col: s.value, bucket: b && !b.classList.contains("hidden") ? b.value : null }; };
    const fn = g("fn") ? g("fn").value : "count";
    return {
      dim: dim("dim"), dim2: dim("dim2"), split: dim("split"),
      date: dim("date"),
      measure: { fn, col: fn === "count" ? null : g("mcol") && g("mcol").value },
      num: g("num") && g("num").value, numX: g("numX") && g("numX").value, numY: g("numY") && g("numY").value,
      topN: g("topN") ? Math.max(1, Math.min(7, +g("topN").value || 7)) : 7,
      bins: g("bins") ? +g("bins").value || 30 : 30,
      percent: g("percent") ? g("percent").checked : false
    };
  },

  // ---------------- 거르기 ----------------
  renderFilter() {
    const box = document.getElementById("anFilter");
    if (!this.loaded) { box.innerHTML = ""; return; }
    const c = this.colsBy();
    box.innerHTML =
      '<label>차원</label><select id="fCol" data-change="anFilterCol"><option value="">(거르지 않음)</option>' + c.dict.map(x => '<option value="' + LensUi.esc(x.name) + '">' + LensUi.esc(x.name) + " (" + LensUi.fmtInt(x.distinct) + ")</option>").join("") + "</select>" +
      '<label>값 (여러 개)</label><select id="fVals" multiple size="5"></select>' +
      '<label>날짜 열</label><select id="fDate"><option value="">(거르지 않음)</option>' + c.date.map(x => '<option value="' + LensUi.esc(x.name) + '">' + LensUi.esc(x.name) + "</option>").join("") + "</select>" +
      '<label>기간</label><span class="inline"><input type="date" id="fFrom"> ~ <input type="date" id="fTo"></span>';
  },

  async loadFilterValues(col) {
    const s = document.getElementById("fVals");
    s.innerHTML = "";
    if (!col) return;
    const vals = await LensEngine.call("dictOf", { id: this.DS, col, limit: 1000 });
    s.innerHTML = '<option value="(빈 값)">(빈 값)</option>' + vals.map(v => '<option value="' + LensUi.esc(v) + '">' + LensUi.esc(v) + "</option>").join("");
  },

  filters() {
    const out = [];
    const col = document.getElementById("fCol") && document.getElementById("fCol").value;
    if (col) {
      const vals = Array.from(document.getElementById("fVals").selectedOptions).map(o => o.value);
      if (vals.length) out.push({ col, values: vals });
    }
    const dcol = document.getElementById("fDate") && document.getElementById("fDate").value;
    if (dcol) {
      const f = document.getElementById("fFrom").value, t = document.getElementById("fTo").value;
      const from = f ? Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10)) : null;
      const to = t ? Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10)) + 86399999 : null;
      if (from != null || to != null) out.push({ col: dcol, from, to });
    }
    return out;
  },

  // ---------------- 그리기 ----------------
  async runAnalysis(redraw) {
    if (!this.requireData()) return;
    const a = LensAnalyses.byId(this.anId);
    const p = redraw && this.anLast ? this.anLast.p : this.params();
    const filters = redraw && this.anLast ? this.anLast.filters : this.filters();
    if ((a.fields.indexOf("measure") >= 0 || a.fields.indexOf("measureAdd") >= 0) && p.measure.fn !== "count" && !p.measure.col) { LensNotice.show("값으로 쓸 숫자 열이 없습니다. 계산을 '건수'로 고르세요.", "warning"); return; }
    const ctx = { id: this.DS, filters, call: (cmd, args) => LensEngine.call(cmd, args) };
    const t0 = performance.now();
    let res;
    try { res = await a.run(ctx, p); } catch (e) { this.fail(e, a.label); return; }
    const t1 = performance.now();
    const el = document.getElementById("anChart");
    el.classList.toggle("hidden", !res.option);
    let drawMs = 0;
    if (res.option) {
      el.style.height = res.height ? res.height + "px" : "";
      const ch = this.chart("anChart");
      ch.resize();
      const d0 = performance.now();
      ch.setOption(res.option, true);
      drawMs = performance.now() - d0;
    }
    this.anLast = { p, filters, res };
    document.getElementById("anMeta").innerHTML =
      "<span><b>" + LensUi.esc(a.label) + "</b></span><span>집계 " + LensUi.fmtMs(res.ms) + "</span><span>왕복 " + LensUi.fmtMs(t1 - t0) + "</span><span>그리기 " + LensUi.fmtMs(drawMs) + "</span>" +
      (res.rows != null ? "<span>대상 " + LensUi.fmtInt(res.rows) + "행</span>" : "") + (filters.length ? '<span class="badge info">거르기 ' + filters.length + "</span>" : "");
    document.getElementById("anNote").textContent = res.note || "";
    this.renderAnTable(res.table);
    if (res.note && /상위|개만/.test(res.note)) this.limitHit("chartCats", a.label + ": " + res.note);
    if (!redraw) this.log({ what: "분석 · " + a.label, target: this.loaded.fileName, rows: res.rows, ms: t1 - t0 + drawMs, detail: "집계 " + LensUi.fmtMs(res.ms) + " · 그리기 " + LensUi.fmtMs(drawMs) });
  },

  renderAnTable(t) {
    const box = document.getElementById("anTable");
    if (!t) { box.innerHTML = '<div class="empty">이 그래프는 표 보기가 없습니다.</div>'; return; }
    const cell = v => (typeof v === "number" ? '<td class="num">' + LensUi.fmtNum(v) + "</td>" : "<td>" + LensUi.esc(v) + "</td>");
    box.innerHTML = '<table class="tbl"><thead><tr>' + t.head.map(x => "<th>" + LensUi.esc(x) + "</th>").join("") + "</tr></thead><tbody>" +
      t.rows.slice(0, LensLimits.get("tableRows")).map(r => "<tr>" + r.map(cell).join("") + "</tr>").join("") + "</tbody></table>" +
      (t.rows.length > LensLimits.get("tableRows") ? '<div class="muted small mt-6">' + LensUi.fmtInt(t.rows.length) + "줄 중 " + LensUi.fmtInt(LensLimits.get("tableRows")) + "줄만 — 전체는 CSV 로</div>" : "");
    if (t.rows.length > LensLimits.get("tableRows")) this.limitHit("tableRows", "표 보기 " + LensUi.fmtInt(t.rows.length) + "줄 중 " + LensLimits.get("tableRows") + "줄만 표시");
  },

  downloadAnTable() {
    const t = this.anLast && this.anLast.res.table;
    if (!t) { LensNotice.show("내려받을 표가 없습니다.", "warning"); return; }
    LensUi.download(new Blob([this.csvOf(t.head, t.rows)], { type: "text/csv" }), "Lens_" + LensAnalyses.byId(this.anId).label.replace(/[^\w가-힣]+/g, "") + ".csv");
  }
});

// =============================================================================
// IOSTAR-Lens — 분석 등록부 (그래프 종류 하나 = 항목 하나)
//  - 자료 종류와 상관없이: 열 의미(차원 · 측정값 · 날짜 · 키 · 이벤트)만 보고 고를 수 있는 칸을 만든다
//  - 새 분석을 더할 때: LensAnalyses.LIST 에 { id, label, group, fields, run } 하나를 추가
//      fields: 화면이 그릴 입력 칸 — "dim"(차원 또는 날짜+단위) · "date"(날짜 열) · "measure"(측정값+계산) · "num"(숫자 열) · "topN" · "bins" · "percent"
//      run(ctx, p): ctx.call(엔진 명령, 인자) 로 집계하고 { option(ECharts), table:{head,rows}, note } 를 돌려줌
// =============================================================================
/* global LensLimits, LensUi */
var LensAnalyses = (function () {
  "use strict";
  const FN_LABEL = { count: "건수", sum: "합계", avg: "평균", min: "최소", max: "최대", countValue: "값 있는 건수" };
  const OTHERS = "기타";

  function css(name, fallback) {
    const v = getComputedStyle(document.body).getPropertyValue(name).trim();
    return v || fallback;
  }
  function palette() {
    const out = [];
    // 분류 색 8개 — 순서 고정(색각 이상 구분이 순서에 달림), 9번째부터는 "기타"로 묶음
    for (let i = 1; i <= 8; i++) out.push(css("--chart-" + i, ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"][i - 1]));
    return out;
  }
  // 크기(연속 값) 색: 파랑 한 색의 밝기 단계
  function seq() { const out = []; for (let i = 0; i <= 6; i++) out.push(css("--seq-" + i)); return out; }
  // 모든 그래프 공통 꾸밈 (테마 변수에서 색을 읽음)
  function base() {
    const text = css("--text-sub", "#3F4650"), muted = css("--text-muted", "#666666"), line = css("--grid-line", "#E7E7E7"), axisC = css("--axis-line", "#C2C2C2");
    const fs = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fs-scale")) || 1;
    return {
      color: palette(),
      backgroundColor: "transparent",
      animationDuration: 250, animationDurationUpdate: 200,
      textStyle: { color: text, fontFamily: getComputedStyle(document.body).fontFamily, fontSize: Math.round(12 * fs) },
      grid: { left: 56, right: 24, top: 36, bottom: 48, containLabel: true },
      tooltip: { trigger: "axis", confine: true, backgroundColor: css("--bg-card", "#fff"), borderColor: line, textStyle: { color: css("--text-main", "#0F172A"), fontSize: Math.round(12 * fs) } },
      legend: { type: "scroll", top: 4, textStyle: { color: text, fontSize: Math.round(11 * fs) } },
      _axis: {
        axisLine: { lineStyle: { color: axisC } }, axisTick: { lineStyle: { color: axisC } },
        axisLabel: { color: muted, fontSize: Math.round(11 * fs), hideOverlap: true }, splitLine: { lineStyle: { color: line, width: 1 } }
      }
    };
  }
  function axis(b, extra) { return Object.assign({}, b._axis, extra); }
  function clean(b) { delete b._axis; return b; }

  function mLabel(p) { return p.measure.fn === "count" ? "건수" : p.measure.col + " " + FN_LABEL[p.measure.fn]; }
  function measures(p) { return [p.measure.fn === "count" ? { fn: "count" } : { col: p.measure.col, fn: p.measure.fn }]; }
  function dimQ(d) { return d && d.col ? { col: d.col, bucket: d.bucket || undefined } : null; }

  // 2차원 피벗 → 행렬 + 상위 N 개 (나머지는 "기타"로 합침, 평균 · 최소 · 최대는 합치지 않고 버림)
  async function matrix(ctx, p, rowDim, colDim, opt) {
    opt = opt || {};
    const dims = [dimQ(rowDim)];
    if (colDim && colDim.col) dims.push(dimQ(colDim));
    const r = await ctx.call("pivot", { id: ctx.id, query: { dims, measures: measures(p), filters: ctx.filters } });
    const additive = p.measure.fn === "count" || p.measure.fn === "sum" || p.measure.fn === "countValue";
    const rl = r.dims[0].labels, cl = r.dims[1] ? r.dims[1].labels : ["값"];
    const val = new Map();
    const rowTot = new Map(), colTot = new Map();
    r.groups.forEach(g => {
      const a = g.k[0], b = g.k[1] || 0, v = g.v[0];
      if (v == null) return;
      val.set(a + "," + b, v);
      rowTot.set(a, (rowTot.get(a) || 0) + Math.abs(v));
      colTot.set(b, (colTot.get(b) || 0) + Math.abs(v));
    });
    const timeLike = d => d && d.bucket;
    const order = (tot, labels, limit, keepOrder) => {
      let idx = Array.from(tot.keys());
      if (keepOrder) idx.sort((a, b) => a - b);
      else idx.sort((a, b) => tot.get(b) - tot.get(a));
      if (!keepOrder && limit && idx.length > limit) return { keep: idx.slice(0, limit), rest: idx.slice(limit) };
      return { keep: idx, rest: [] };
    };
    const ro = order(rowTot, rl, opt.rowLimit, opt.keepRowOrder || timeLike(rowDim));
    const co = order(colTot, cl, opt.colLimit, opt.keepColOrder || timeLike(colDim));
    if (opt.fullRows && timeLike(rowDim)) { ro.keep = []; for (let i = 1; i < rl.length; i++) ro.keep.push(i); if (rowTot.has(0)) ro.keep.unshift(0); }
    let blankRows = 0;
    if (opt.dropBlankRow && ro.keep.indexOf(0) >= 0) { blankRows = rowTot.get(0) || 0; ro.keep = ro.keep.filter(i => i !== 0); }
    const rows = ro.keep.map(i => rl[i]), cols = co.keep.map(i => cl[i]);
    const addOthersR = additive && ro.rest.length, addOthersC = additive && co.rest.length;
    if (addOthersR) rows.push(OTHERS);
    if (addOthersC) cols.push(OTHERS);
    const grid = rows.map(() => cols.map(() => null));
    const ri = new Map(ro.keep.map((k, i) => [k, i])), ci = new Map(co.keep.map((k, i) => [k, i]));
    val.forEach((v, key) => {
      const [a, b] = key.split(",").map(Number);
      let x = ri.get(a), y = ci.get(b);
      if (x === undefined) { if (!addOthersR) return; x = rows.length - 1; }
      if (y === undefined) { if (!addOthersC) return; y = cols.length - 1; }
      grid[x][y] = (grid[x][y] || 0) + v;
    });
    return { rows, cols, grid, ms: r.ms, rowsUsed: r.rowsUsed, cut: { rows: ro.rest.length, cols: co.rest.length }, blank: blankRows };
  }

  // "기타" 계열은 늘 회색 (분류 색 8개를 넘기지 않음)
  function otherColor(series) {
    if (series.name === OTHERS) { series.itemStyle = Object.assign({}, series.itemStyle, { color: css("--chart-other") }); series.lineStyle = Object.assign({}, series.lineStyle, { color: css("--chart-other") }); }
    return series;
  }
  function tableOf(m, rowName, colName) {
    const head = [rowName].concat(m.cols.length === 1 && m.cols[0] === "값" ? [colName] : m.cols);
    return { head, rows: m.rows.map((r, i) => [r].concat(m.grid[i].map(v => (v == null ? "" : v)))) };
  }
  function cutNote(m) {
    const parts = [];
    const pre = m.blank ? "빈 값 묶음 제외 · " : "";
    if (m.cut.rows) parts.push("행 " + m.cut.rows + "개");
    if (m.cut.cols) parts.push("열 " + m.cut.cols + "개");
    return pre + (parts.length ? "많은 순 상위만 표시 (" + parts.join(" · ") + "는 '기타' 또는 생략)" : "");
  }
  function dimName(d) { return d && d.col ? d.col + (d.bucket ? " (" + LensAggregate.BUCKETS[d.bucket] + ")" : "") : ""; }

  const LIST = [
    {
      id: "trend", label: "추이 (선)", group: "시간",
      help: "날짜 단위별 값의 흐름. 나눔 차원을 고르면 계열별 선.",
      fields: ["date", "split", "measure", "topN"],
      async run(ctx, p) {
        const m = await matrix(ctx, p, p.date, p.split, { colLimit: p.topN || 7, fullRows: true, dropBlankRow: true });
        const b = base();
        const series = m.cols.map((c, j) => otherColor({ name: p.split && p.split.col ? c : mLabel(p), type: "line", lineStyle: { width: 2 }, symbolSize: 8, showSymbol: m.rows.length < 40, smooth: false, connectNulls: false, data: m.rows.map((r, i) => m.grid[i][j]) }));
        b.xAxis = axis(b, { type: "category", data: m.rows, boundaryGap: false });
        b.yAxis = axis(b, { type: "value", name: mLabel(p), nameTextStyle: { color: css("--text-muted") } });
        b.series = series;
        b.dataZoom = m.rows.length > 60 ? [{ type: "inside" }, { type: "slider", height: 18, bottom: 6 }] : [];
        if (b.dataZoom.length) b.grid.bottom = 56;
        return { option: clean(b), table: tableOf(m, dimName(p.date), mLabel(p)), note: cutNote(m), ms: m.ms, rows: m.rowsUsed };
      }
    },
    {
      id: "stacked", label: "누적 막대", group: "구성",
      help: "가로축 차원(또는 날짜)별 막대를 쌓음 차원으로 나눠 쌓음. 비율(100%) 보기 가능.",
      fields: ["dim", "split", "measure", "topN", "percent"],
      async run(ctx, p) {
        const m = await matrix(ctx, p, p.dim, p.split, { rowLimit: LensLimits.get("chartCats"), colLimit: p.topN || 7 });
        const b = base();
        let grid = m.grid;
        if (p.percent) grid = m.grid.map(r => { const s = r.reduce((a, v) => a + (v || 0), 0); return r.map(v => (s ? Math.round((v || 0) / s * 1000) / 10 : null)); });
        b.xAxis = axis(b, { type: "category", data: m.rows, axisLabel: Object.assign({}, b._axis.axisLabel, { rotate: m.rows.length > 12 ? 30 : 0 }) });
        b.yAxis = axis(b, { type: "value", name: p.percent ? "%" : mLabel(p), max: p.percent ? 100 : null });
        b.tooltip.axisPointer = { type: "shadow" };
        b.series = m.cols.map((c, j) => otherColor({ name: p.split && p.split.col ? c : mLabel(p), type: "bar", stack: "s", barMaxWidth: 36, itemStyle: { borderColor: css("--bg-card"), borderWidth: 1 }, emphasis: { focus: "series" }, data: grid.map(r => r[j]) }));
        return { option: clean(b), table: tableOf(m, dimName(p.dim), mLabel(p)), note: cutNote(m), ms: m.ms, rows: m.rowsUsed };
      }
    },
    {
      id: "heatmap", label: "히트맵 (차원 교차)", group: "구성",
      help: "두 차원의 교차 칸에 값. 날짜 단위(요일 · 시간대)도 차원으로 쓸 수 있음.",
      fields: ["dim", "dim2", "measure"],
      async run(ctx, p) {
        const m = await matrix(ctx, p, p.dim, p.dim2, { rowLimit: LensLimits.get("chartCats"), colLimit: LensLimits.get("chartCats") });
        const b = base();
        const data = [];
        let lo = Infinity, hi = -Infinity;
        m.grid.forEach((r, i) => r.forEach((v, j) => { if (v != null) { data.push([j, i, v]); if (v < lo) lo = v; if (v > hi) hi = v; } }));
        b.tooltip = Object.assign(b.tooltip, { trigger: "item", formatter: x => LensUi.esc(m.rows[x.value[1]]) + " × " + LensUi.esc(m.cols[x.value[0]]) + "<br><b>" + LensUi.fmtNum(x.value[2]) + "</b>" });
        b.grid = { left: 8, right: 24, top: 16, bottom: 64, containLabel: true };
        b.xAxis = axis(b, { type: "category", data: m.cols, splitArea: { show: false }, axisLabel: Object.assign({}, b._axis.axisLabel, { rotate: m.cols.length > 12 ? 40 : 0 }) });
        b.yAxis = axis(b, { type: "category", data: m.rows, inverse: true });
        b.visualMap = { min: isFinite(lo) ? lo : 0, max: isFinite(hi) ? hi : 1, calculable: true, orient: "horizontal", left: "center", bottom: 4, itemHeight: 120, textStyle: { color: css("--text-muted") }, inRange: { color: seq() } };
        b.series = [{ type: "heatmap", data, emphasis: { itemStyle: { borderColor: css("--text-main"), borderWidth: 1 } }, progressive: 2000 }];
        delete b.legend;
        return { option: clean(b), table: tableOf(m, dimName(p.dim), mLabel(p)), note: cutNote(m), ms: m.ms, rows: m.rowsUsed };
      }
    },
    {
      id: "treemap", label: "트리맵", group: "구성",
      help: "상위 차원 → 하위 차원의 크기 비교 (값은 건수 · 합계처럼 더할 수 있는 것).",
      fields: ["dim", "dim2opt", "measureAdd"],
      run(ctx, p) { return hierarchy(ctx, p, "treemap"); }
    },
    {
      id: "sunburst", label: "썬버스트", group: "구성",
      help: "트리맵과 같은 자료를 고리 모양으로.",
      fields: ["dim", "dim2opt", "measureAdd"],
      run(ctx, p) { return hierarchy(ctx, p, "sunburst"); }
    },
    {
      id: "pareto", label: "파레토", group: "순위",
      help: "많은 순 막대 + 누적 비율 선 (80% 기준선). 불량 원인 · 정지 사유 등.",
      fields: ["dim", "measureAdd", "topN"],
      async run(ctx, p) {
        const m = await matrix(ctx, p, Object.assign({}, p.dim, { bucket: null }), null, { rowLimit: p.topN || 20, dropBlankRow: true });
        const pairs = m.rows.map((r, i) => [r, m.grid[i][0] || 0]);
        const others = pairs.filter(x => x[0] === OTHERS);
        const main = pairs.filter(x => x[0] !== OTHERS).sort((a, b) => b[1] - a[1]).concat(others);
        const total = main.reduce((a, x) => a + x[1], 0);
        let run = 0;
        const share = main.map(x => (total ? Math.round(x[1] / total * 1000) / 10 : 0));
        const cum = main.map(x => { run += x[1]; return total ? Math.round(run / total * 1000) / 10 : 0; });
        // 축은 하나(%): 막대 = 차지 비율, 선 = 누적 비율 — 실제 값은 도움말 · 표에
        const b = base();
        b.tooltip.axisPointer = { type: "shadow" };
        b.tooltip.formatter = xs => { const i = xs[0].dataIndex; return LensUi.esc(main[i][0]) + "<br>" + LensUi.esc(mLabel(p)) + " <b>" + LensUi.fmtNum(main[i][1]) + "</b> (" + share[i] + "%)<br>누적 " + cum[i] + "%"; };
        b.xAxis = axis(b, { type: "category", data: main.map(x => x[0]), axisLabel: Object.assign({}, b._axis.axisLabel, { rotate: main.length > 10 ? 30 : 0 }) });
        b.yAxis = axis(b, { type: "value", name: "%", max: 100 });
        b.series = [
          { name: "차지 비율", type: "bar", barMaxWidth: 36, data: share.map((v, i) => (main[i][0] === OTHERS ? { value: v, itemStyle: { color: css("--chart-other") } } : v)) },
          { name: "누적 비율", type: "line", data: cum, markLine: { silent: true, symbol: "none", label: { formatter: "80%", color: css("--text-muted") }, lineStyle: { type: "dashed", color: css("--axis-line") }, data: [{ yAxis: 80 }] } }
        ];
        return { option: clean(b), table: { head: [p.dim.col, mLabel(p), "비율 %", "누적 %"], rows: main.map((x, i) => [x[0], x[1], share[i], cum[i]]) }, note: cutNote(m), ms: m.ms, rows: m.rowsUsed };
      }
    },
    {
      id: "scatter", label: "산점도", group: "관계",
      help: "숫자 열 두 개의 관계 (행이 많으면 고르게 뽑은 표본). 색 나눔 차원 선택.",
      fields: ["numX", "numY", "splitOpt"],
      async run(ctx, p) {
        const t0 = performance.now();
        const r = await ctx.call("scatter", { id: ctx.id, query: { x: p.numX, y: p.numY, group: p.split && p.split.col ? p.split.col : null, filters: ctx.filters, limit: 6000 } });
        const b = base();
        b.tooltip = Object.assign(b.tooltip, { trigger: "item", formatter: x => LensUi.esc(p.numX) + ": " + LensUi.fmtNum(x.value[0]) + "<br>" + LensUi.esc(p.numY) + ": " + LensUi.fmtNum(x.value[1]) });
        b.xAxis = axis(b, { type: "value", name: p.numX, scale: true });
        b.yAxis = axis(b, { type: "value", name: p.numY, scale: true });
        if (r.groups) {
          const by = new Map();
          r.points.forEach(pt => { const k = pt[2] + r.groupOffset; if (!by.has(k)) by.set(k, []); by.get(k).push([pt[0], pt[1]]); });
          // 산점도는 점이 겹치므로 색 나눔은 많은 순 3개까지 + 나머지는 회색 "기타"
          const keys = Array.from(by.keys()).sort((a, c) => by.get(c).length - by.get(a).length);
          const top = keys.slice(0, 3), rest = keys.slice(3);
          b.series = top.map(k => ({ name: r.groups[k], type: "scatter", symbolSize: 6, large: true, data: by.get(k) }));
          if (rest.length) b.series.unshift({ name: OTHERS, type: "scatter", symbolSize: 5, large: true, itemStyle: { color: css("--chart-other") }, data: [].concat.apply([], rest.map(k => by.get(k))) });
        } else b.series = [{ name: p.numY, type: "scatter", symbolSize: 5, large: true, data: r.points.map(x => [x[0], x[1]]) }];
        return { option: clean(b), table: null, note: "전체 " + LensUi.fmtInt(r.total) + "점 중 " + LensUi.fmtInt(r.sampled) + "점 표시", ms: performance.now() - t0, rows: r.total };
      }
    },
    {
      id: "boxplot", label: "박스플롯", group: "분포",
      help: "차원별 숫자 분포: 최소 · 1사분위 · 중앙값 · 3사분위 · 최대(1.5 IQR 안), 바깥값 개수.",
      fields: ["dim", "num"],
      async run(ctx, p) {
        const r = await ctx.call("boxplot", { id: ctx.id, query: { dim: dimQ(p.dim), col: p.num, filters: ctx.filters } });
        const g = r.groups.slice().sort((a, c) => c.n - a.n).slice(0, LensLimits.get("chartCats"));
        if (p.dim.bucket) g.sort((a, c) => (a.label < c.label ? -1 : 1));
        const b = base();
        b.tooltip = Object.assign(b.tooltip, { trigger: "item", formatter: x => { const v = g[x.dataIndex]; return LensUi.esc(v.label) + " (" + LensUi.fmtInt(v.n) + "건)<br>최소 " + LensUi.fmtNum(v.box[0]) + " · Q1 " + LensUi.fmtNum(v.box[1]) + "<br>중앙 " + LensUi.fmtNum(v.box[2]) + " · Q3 " + LensUi.fmtNum(v.box[3]) + "<br>최대 " + LensUi.fmtNum(v.box[4]) + " · 바깥값 " + LensUi.fmtInt(v.outliers); } });
        b.xAxis = axis(b, { type: "category", data: g.map(x => x.label), axisLabel: Object.assign({}, b._axis.axisLabel, { rotate: g.length > 12 ? 30 : 0 }) });
        b.yAxis = axis(b, { type: "value", name: p.num, scale: true });
        b.series = [{ name: p.num, type: "boxplot", data: g.map(x => x.box), itemStyle: { color: css("--tint-info", "#E8EEF5"), borderColor: css("--chart-1", "#335C81") } }];
        delete b.legend;
        return { option: clean(b), table: { head: [p.dim.col, "건수", "최소", "Q1", "중앙값", "Q3", "최대", "바깥값"], rows: g.map(x => [x.label, x.n].concat(x.box, [x.outliers])) }, note: r.groups.length > g.length ? "건수 많은 " + g.length + "개만 표시" : "", ms: r.ms, rows: null };
      }
    },
    {
      id: "histogram", label: "히스토그램", group: "분포",
      help: "숫자 열 하나의 값 분포 (같은 폭 구간).",
      fields: ["num", "bins"],
      async run(ctx, p) {
        const t0 = performance.now();
        const r = await ctx.call("histogram", { id: ctx.id, query: { col: p.num, bins: p.bins || 30, filters: ctx.filters } });
        const b = base();
        const labels = r.counts.map((c, i) => LensUi.fmtNum(r.edges[i]) + " ~ " + LensUi.fmtNum(r.edges[i + 1]));
        b.tooltip.axisPointer = { type: "shadow" };
        b.xAxis = axis(b, { type: "category", data: labels, axisLabel: Object.assign({}, b._axis.axisLabel, { rotate: 30 }) });
        b.yAxis = axis(b, { type: "value", name: "건수" });
        b.series = [{ name: "건수", type: "bar", barCategoryGap: "2%", data: r.counts }];
        delete b.legend;
        return { option: clean(b), table: { head: ["구간", "건수"], rows: labels.map((l, i) => [l, r.counts[i]]) }, note: "", ms: performance.now() - t0, rows: r.total };
      }
    },
    {
      id: "calendar", label: "달력 히트맵", group: "시간",
      help: "날짜별 값을 달력 칸 색으로 (최근 2년까지).",
      fields: ["date", "measure"],
      async run(ctx, p) {
        const m = await matrix(ctx, p, { col: p.date.col, bucket: "day" }, null, { keepRowOrder: true, dropBlankRow: true });
        const pts = [];
        let lo = Infinity, hi = -Infinity;
        m.rows.forEach((d, i) => { const v = m.grid[i][0]; if (v == null || d === "(빈 값)") return; pts.push([d, v]); if (v < lo) lo = v; if (v > hi) hi = v; });
        const years = Array.from(new Set(pts.map(x => x[0].slice(0, 4)))).sort().slice(-2);
        const b = base();
        b.tooltip = Object.assign(b.tooltip, { trigger: "item", formatter: x => x.value[0] + "<br><b>" + LensUi.fmtNum(x.value[1]) + "</b>" });
        b.visualMap = { min: isFinite(lo) ? lo : 0, max: isFinite(hi) ? hi : 1, orient: "horizontal", left: "center", bottom: 0, itemHeight: 120, calculable: true, textStyle: { color: css("--text-muted") }, inRange: { color: seq() } };
        const fsz = 11 * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fs-scale")) || 1);
        b.calendar = years.map((y, i) => ({
          range: y, top: 36 + i * 170, left: 48, right: 16, cellSize: ["auto", 16],
          itemStyle: { borderColor: css("--bg-card", "#fff"), borderWidth: 2, color: css("--bg-main", "#F3F5F8") },
          splitLine: { lineStyle: { color: css("--border-color") } },
          yearLabel: { color: css("--text-sub"), fontSize: fsz + 2 }, monthLabel: { nameMap: "ko", color: css("--text-muted"), fontSize: fsz }, dayLabel: { nameMap: ["일", "월", "화", "수", "목", "금", "토"], firstDay: 1, color: css("--text-muted"), fontSize: fsz }
        }));
        b.series = years.map((y, i) => ({ type: "heatmap", coordinateSystem: "calendar", calendarIndex: i, data: pts.filter(x => x[0].slice(0, 4) === y) }));
        delete b.legend; delete b.grid;
        return { option: clean(b), height: 60 + years.length * 170, table: null, note: years.length < new Set(pts.map(x => x[0].slice(0, 4))).size ? "최근 2년만 표시" : "", ms: m.ms, rows: m.rowsUsed };
      }
    },
    {
      id: "table", label: "피벗 표", group: "표",
      help: "행 차원 × 열 차원 표 (그래프 없이 숫자만).",
      fields: ["dim", "dim2opt", "measure"],
      async run(ctx, p) {
        const m = await matrix(ctx, p, p.dim, p.dim2, { rowLimit: LensLimits.get("tableRows"), colLimit: LensLimits.get("chartCats") });
        return { option: null, table: tableOf(m, dimName(p.dim), mLabel(p)), note: cutNote(m), ms: m.ms, rows: m.rowsUsed };
      }
    }
  ];

  async function hierarchy(ctx, p, type) {
    const m = await matrix(ctx, p, p.dim, p.dim2, { rowLimit: 30, colLimit: 15 });
    const data = m.rows.map((r, i) => {
      const children = (p.dim2 && p.dim2.col) ? m.cols.map((c, j) => ({ name: c, value: m.grid[i][j] || 0 })).filter(x => x.value > 0) : null;
      const value = (m.grid[i] || []).reduce((a, v) => a + (v || 0), 0);
      return children ? { name: r, value, children } : { name: r, value };
    }).filter(x => x.value > 0);
    const b = base();
    b.tooltip = { trigger: "item", confine: true, formatter: x => LensUi.esc(x.name) + "<br><b>" + LensUi.fmtNum(x.value) + "</b>" };
    delete b.legend; delete b.grid;
    if (type === "treemap") {
      b.series = [{ type: "treemap", data, roam: false, nodeClick: "zoomToNode", breadcrumb: { show: true, bottom: 4 }, leafDepth: p.dim2 && p.dim2.col ? 2 : 1,
        label: { show: true, formatter: "{b}", fontSize: 11 }, upperLabel: { show: true, height: 18, color: "#fff" },
        levels: [{ itemStyle: { borderColor: css("--bg-card", "#fff"), borderWidth: 2, gapWidth: 2 } }, { colorSaturation: [0.35, 0.6], itemStyle: { borderColorSaturation: 0.6, gapWidth: 1, borderWidth: 1 } }] }];
    } else {
      b.series = [{ type: "sunburst", data, radius: ["12%", "92%"], sort: "desc", label: { rotate: "radial", fontSize: 10, minAngle: 6 }, itemStyle: { borderColor: css("--bg-card", "#fff"), borderWidth: 1 },
        levels: [{}, { r0: "12%", r: "55%", label: { rotate: "tangential" } }, { r0: "55%", r: "92%", label: { position: "outside", silent: false } }] }];
    }
    return { option: clean(b), table: tableOf(m, dimName(p.dim), mLabel(p)), note: cutNote(m), ms: m.ms, rows: m.rowsUsed };
  }

  return { LIST, FN_LABEL, base, axis, clean, css, palette, seq, byId: id => LIST.find(a => a.id === id) };
})();
window.LensAnalyses = LensAnalyses;

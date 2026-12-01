// =============================================================================
// IOSTAR-Lens 시험 페이지 — ④ 상태 구간 · 24시간
//  이벤트 → 구간(엔진: js/core/intervals.js) → 스윔레인 + 같은 시간축 동시 발생 건수 + 항목×시간대 · 요일×시간대 히트맵
//  추정 구간(종료 추정 · 진행 중 · 길이 자름)은 빗금 + 점선 테두리, 집계에서 넣고 뺄 수 있음
// =============================================================================
/* global LensPage, LensUi, LensNotice, LensEngine, LensAnalyses, LensCols, echarts */
Object.assign(LensPage, {
  ivRes: null,
  ivDrawn: false,
  _patterns: {},

  initState() {
    const on = (n, f) => LensUi.on(n, f.bind(this));
    on("runIntervals", btn => LensUi.busy(btn, () => this.runIntervals()));
    on("drawIntervals", btn => LensUi.busy(btn, () => this.drawIntervals()));
    on("downloadIssues", () => this.downloadIssues());
  },

  // 새 자료가 들어오면 지난 구간 결과 · 그래프를 비움
  resetState() {
    this.ivRes = null;
    this.ivDrawn = false;
    ["ivTimeline", "ivHeatItem", "ivHeatWeek"].forEach(id => { if (this.charts[id]) { this.charts[id].dispose(); delete this.charts[id]; } });
    document.getElementById("ivKpis").innerHTML = "";
    document.getElementById("ivMeta").textContent = "";
    document.getElementById("ivInfo").textContent = "";
    document.getElementById("ivIssues").innerHTML = '<div class="empty">구간을 만들면 보입니다.</div>';
  },

  async runIntervals(auto) {
    if (!this.requireData()) return;
    const cfg = this.loaded.meta.intervals;
    if (!cfg || !cfg.enabled) {
      if (!auto) LensNotice.show("① 메타정보의 [상태 구간 변환]을 켜고 항목 · 상태 · 시각 열을 고른 뒤 다시 읽어 주세요.", "warning");
      return;
    }
    let r;
    try { r = await LensEngine.call("intervals", { id: this.DS, cfg }); } catch (e) { this.fail(e, "구간 만들기"); return; }
    this.ivRes = r;
    const q = r.quality;
    this.log({ what: "구간 만들기", target: this.loaded.fileName, rows: q.events, ms: r.ms, detail: "구간 " + LensUi.fmtInt(q.intervals) + " · 추정 " + LensUi.fmtInt(q.inferred + q.ongoing + q.capped) });
    const pct = (a, b) => (b ? (Math.round(a / b * 1000) / 10) + "%" : "-");
    const kpi = (k, v, d, cls) => '<div class="kpi ' + (cls || "") + '"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="d">' + (d || "") + "</div></div>";
    const warn = n => (n ? "warn" : "ok");
    document.getElementById("ivKpis").innerHTML =
      kpi("이벤트", LensUi.fmtInt(q.events), "항목 " + LensUi.fmtInt(r.items) + " · 상태 " + r.states.length) +
      kpi("구간", LensUi.fmtInt(q.intervals), "확정 " + pct(q.intervals - q.estimated, q.intervals) + " · 추정 " + LensUi.fmtInt(q.estimated)) +
      kpi("추정 시간 비율", pct(q.estimatedMs, q.totalMs), "전체 구간 길이 중 추정 구간", q.estimatedMs ? "warn" : "ok") +
      kpi("종료 추정", LensUi.fmtInt(q.inferred), "다른 상태 시작 시각에 종료", warn(q.inferred)) +
      kpi("진행 중", LensUi.fmtInt(q.ongoing), "자료 끝(" + LensUi.fmtTime(r.dataEnd) + ")까지 열림", warn(q.ongoing)) +
      kpi("최대 길이로 자름", LensUi.fmtInt(q.capped), "", warn(q.capped)) +
      kpi("중복 시작", LensUi.fmtInt(q.dupStart), "확인 필요", q.dupStart ? "bad" : "ok") +
      kpi("시작 없는 종료", LensUi.fmtInt(q.orphanEnd), "확인 필요", q.orphanEnd ? "bad" : "ok") +
      kpi("종료 없음", LensUi.fmtInt(q.noEnd), "종료 추정을 끈 경우", q.noEnd ? "bad" : "ok") +
      kpi("시각 뒤섞임 → 정렬", LensUi.fmtInt(q.unsorted), "항목별 시각 순으로 정렬함", warn(q.unsorted)) +
      kpi("자정 넘는 구간", LensUi.fmtInt(q.midnight), "시간대 집계 때 날짜별로 나눔") +
      kpi("쓸 수 없는 이벤트", LensUi.fmtInt(q.invalid + q.unknownKind), "빈 항목 · 시각 / 알 수 없는 구분 값", q.invalid + q.unknownKind ? "bad" : "ok");
    document.getElementById("ivInfo").textContent = "변환 " + LensUi.fmtMs(r.ms) + " · " + (cfg.mode === "multi" ? "동시 여러 상태" : "한 항목 한 상태") + (cfg.inferEnd === false ? " · 종료 추정 끔" : "") + (cfg.maxMinutes ? " · 최대 " + cfg.maxMinutes + "분" : "");
    const ss = document.getElementById("ivStateSel");
    ss.innerHTML = '<option value="-1">모든 상태</option>' + r.states.map((s, i) => '<option value="' + i + '">' + LensUi.esc(s) + "</option>").join("");
    // 처음 보는 날: 동시 발생이 가장 많았던 날 (자료 끝 날은 이벤트가 적을 수 있음)
    let pick = r.dataEnd;
    try { const all = await LensEngine.call("ivQuery", { id: this.DS, what: "concurrency", opts: { bins: 2000 } }); if (all.peakAt != null) pick = all.peakAt; } catch (e) { console.warn("peak day", e); }
    document.getElementById("ivDay").value = isFinite(pick) ? new Date(pick).toISOString().slice(0, 10) : "";
    this.renderIssues();
    if (!auto) this.tab("state");
    await this.drawIntervals();
  },

  renderIssues() {
    const r = this.ivRes, box = document.getElementById("ivIssues");
    if (!r.issues.length) { box.innerHTML = '<div class="empty">확인할 이벤트가 없습니다.</div>'; return; }
    box.innerHTML = '<table class="tbl"><thead><tr><th class="rn">행</th><th>종류</th><th>항목</th><th>상태</th><th>시각</th></tr></thead><tbody>' +
      r.issues.slice(0, 500).map(x => '<tr><td class="rn">' + (x.row > 0 ? x.row : "") + "</td><td>" + LensUi.esc(x.label) + "</td><td>" + LensUi.esc(x.item) + "</td><td>" + LensUi.esc(x.state) + "</td><td>" + LensUi.fmtTime(x.time, true) + "</td></tr>").join("") +
      "</tbody></table>" + (r.issues.length > 500 ? '<div class="muted small mt-6">화면에는 500건까지 — 전체는 CSV 로</div>' : "");
  },

  downloadIssues() {
    if (!this.ivRes) { LensNotice.show("먼저 구간을 만드세요.", "warning"); return; }
    LensUi.download(new Blob([this.csvOf(["행", "종류", "항목", "상태", "시각"], this.ivRes.issues.map(x => [x.row > 0 ? x.row : "", x.label, x.item, x.state, LensUi.fmtTime(x.time, true)]))], { type: "text/csv" }), "Lens_확인필요_" + this.loaded.fileName.replace(/\.[^.]+$/, "") + ".csv");
  },

  ivWindow() {
    const day = document.getElementById("ivDay").value, range = +document.getElementById("ivRange").value;
    if (!range || !day) return { from: null, to: null };
    const end = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + 86400000;
    return { from: end - range * 86400000, to: end };
  },

  // 추정 구간 빗금 무늬
  hatch(color) {
    if (this._patterns[color]) return this._patterns[color];
    const c = document.createElement("canvas");
    c.width = c.height = 8;
    const g = c.getContext("2d");
    g.strokeStyle = color; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 8); g.lineTo(8, 0); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(6, 10); g.lineTo(10, 6); g.stroke();
    this._patterns[color] = { image: c, repeat: "repeat" };
    return this._patterns[color];
  },

  async drawIntervals() {
    if (!this.ivRes) return;
    const w = this.ivWindow();
    const includeEstimated = document.getElementById("ivIncEst").checked;
    const state = +document.getElementById("ivStateSel").value;
    const span = (w.to != null ? w.to - w.from : null);
    const bins = span ? Math.min(2000, Math.max(24, Math.round(span / 60000))) : 1500;
    const t0 = performance.now();
    let lanes, conc, occI, occW;
    try {
      [lanes, conc, occI, occW] = await Promise.all([
        LensEngine.call("ivQuery", { id: this.DS, what: "lanes", opts: { from: w.from, to: w.to, includeEstimated: true, maxItems: 40, maxBars: 30000 } }),
        LensEngine.call("ivQuery", { id: this.DS, what: "concurrency", opts: { from: w.from, to: w.to, includeEstimated, state, bins } }),
        LensEngine.call("ivQuery", { id: this.DS, what: "occupancy", opts: { rows: "item", from: w.from, to: w.to, includeEstimated, state, maxItems: 40 } }),
        LensEngine.call("ivQuery", { id: this.DS, what: "occupancy", opts: { rows: "weekday", includeEstimated, state } })
      ]);
    } catch (e) { this.fail(e, "상태 그래프"); return; }
    const t1 = performance.now();
    const css = LensAnalyses.css, pal = LensAnalyses.palette();
    const stateColor = k => (k < 8 ? pal[k] : css("--chart-other"));
    const states = lanes.states;
    const b = LensAnalyses.base();
    const laneH = Math.max(14, Math.min(26, 520 / Math.max(1, lanes.items.length)));
    const topH = Math.max(160, lanes.items.length * laneH);
    const el = document.getElementById("ivTimeline");
    el.style.height = (topH + 230) + "px";
    const xMin = w.from != null ? w.from : conc.from, xMax = w.to != null ? w.to : conc.to;
    const timeAxis = (gi, show) => LensAnalyses.axis(b, { type: "time", gridIndex: gi, min: xMin, max: xMax, axisLabel: Object.assign({}, b._axis.axisLabel, { show, formatter: v => { const s = LensUi.fmtTime(v); return span && span <= 86400000 ? s.slice(11) : s.slice(5, 16); } }), splitLine: { show: true, lineStyle: { color: css("--grid-line") } } });
    const ganttSeries = states.map((name, k) => ({
      name, type: "custom", xAxisIndex: 0, yAxisIndex: 0, encode: { x: [1, 2], y: 0 },
      itemStyle: { color: stateColor(k) },
      data: lanes.bars.filter(x => x[3] === k),
      renderItem: (params, api) => {
        const lane = api.value(0);
        const s = api.coord([api.value(1), lane]), e = api.coord([api.value(2), lane]);
        const h = api.size([0, 1])[1] * 0.72;
        const rect = echarts.graphic.clipRectByRect({ x: s[0], y: s[1] - h / 2, width: Math.max(1, e[0] - s[0]), height: h },
          { x: params.coordSys.x, y: params.coordSys.y, width: params.coordSys.width, height: params.coordSys.height });
        if (!rect) return null;
        const est = api.value(4) & 7, col = stateColor(k);
        return { type: "rect", shape: rect, style: est ? { fill: this.hatch(col), stroke: col, lineWidth: 1, lineDash: [3, 2] } : { fill: col, stroke: css("--bg-card"), lineWidth: 0.5 } };
      }
    }));
    const flagText = f => [f & 1 ? "종료 추정" : "", f & 2 ? "진행 중" : "", f & 4 ? "최대 길이로 자름" : ""].filter(Boolean).join(" · ");
    const dur = ms => { const m = Math.round(ms / 60000); return m >= 60 ? Math.floor(m / 60) + "시간 " + (m % 60) + "분" : m + "분"; };
    b.useUTC = true; // 시각은 시간대 없이 저장 → 그대로 보이게
    b.legend = Object.assign(b.legend, { data: states.slice(0, 8) });
    b.tooltip = Object.assign(b.tooltip, {
      trigger: "item",
      formatter: x => {
        if (x.seriesType === "custom") {
          const v = x.value;
          return "<b>" + LensUi.esc(lanes.items[v[0]]) + "</b> · " + LensUi.esc(states[v[3]]) + "<br>" + LensUi.fmtTime(v[5], true) + " ~ " + LensUi.fmtTime(v[6], true) + "<br>" + dur(v[6] - v[5]) + (v[4] ? '<br><span style="color:' + css("--tint-warn-text") + '">' + flagText(v[4]) + "</span>" : "");
        }
        return LensUi.fmtTime(x.value[0]) + "<br>동시 발생(최대) <b>" + x.value[1] + "</b>건";
      }
    });
    b.grid = [{ left: 8, right: 16, top: 36, height: topH, containLabel: true }, { left: 8, right: 16, top: topH + 76, height: 110, containLabel: true }];
    b.xAxis = [timeAxis(0, true), timeAxis(1, true)];
    b.yAxis = [
      LensAnalyses.axis(b, { type: "category", gridIndex: 0, data: lanes.items, inverse: true, splitLine: { show: false }, axisLabel: Object.assign({}, b._axis.axisLabel, { hideOverlap: false }) }),
      LensAnalyses.axis(b, { type: "value", gridIndex: 1, name: "동시 발생 (건)", minInterval: 1, nameTextStyle: { color: css("--text-muted"), align: "left" } })
    ];
    b.dataZoom = [{ type: "inside", xAxisIndex: [0, 1], filterMode: "weakFilter" }, { type: "slider", xAxisIndex: [0, 1], height: 16, bottom: 6, filterMode: "weakFilter" }];
    const concData = conc.max.map((v, i) => [conc.from + i * conc.step, v]);
    b.series = ganttSeries.concat([{
      name: "동시 발생 (최대)", type: "line", xAxisIndex: 1, yAxisIndex: 1, step: "start", showSymbol: false, data: concData,
      lineStyle: { width: 2, color: css("--seq-5") }, itemStyle: { color: css("--seq-5") }, areaStyle: { color: css("--seq-1"), opacity: 0.5 },
      markPoint: conc.peakAt != null ? { symbolSize: 36, label: { fontSize: 10 }, itemStyle: { color: css("--seq-5") }, data: [{ coord: [conc.peakAt, conc.peak], value: conc.peak, name: "최대" }] } : undefined
    }]);
    LensAnalyses.clean(b);
    const ch = this.chart("ivTimeline");
    ch.resize();
    ch.setOption(b, true);
    // 히트맵 두 개
    const hours = Array.from({ length: 24 }, (_, i) => (i < 10 ? "0" : "") + i + "시");
    const heat = (id, rows, cells, title) => {
      const hb = LensAnalyses.base();
      let hi = 0;
      cells.forEach(c => { if (c[2] > hi) hi = c[2]; });
      hb.tooltip = Object.assign(hb.tooltip, { trigger: "item", formatter: x => LensUi.esc(rows[x.value[1]]) + " · " + hours[x.value[0]] + "<br><b>" + LensUi.fmtNum(x.value[2]) + "</b>분" });
      hb.grid = { left: 8, right: 16, top: 8, bottom: 56, containLabel: true };
      hb.xAxis = LensAnalyses.axis(hb, { type: "category", data: hours, splitLine: { show: false } });
      hb.yAxis = LensAnalyses.axis(hb, { type: "category", data: rows, inverse: true, splitLine: { show: false } });
      hb.visualMap = { min: 0, max: hi || 1, calculable: true, orient: "horizontal", left: "center", bottom: 4, itemHeight: 120, textStyle: { color: css("--text-muted") }, inRange: { color: LensAnalyses.seq() } };
      hb.series = [{ name: title, type: "heatmap", data: cells.map(c => [c[1], c[0], c[2]]), itemStyle: { borderColor: css("--bg-card"), borderWidth: 1 } }];
      delete hb.legend;
      document.getElementById(id).style.height = Math.max(260, rows.length * 18 + 90) + "px";
      const hc = this.chart(id);
      hc.resize();
      hc.setOption(LensAnalyses.clean(hb), true);
    };
    heat("ivHeatItem", occI.rows, occI.cells, "점유(분)");
    heat("ivHeatWeek", occW.rows, occW.cells, "점유(분)");
    const t2 = performance.now();
    this.ivDrawn = true;
    document.getElementById("ivMeta").innerHTML = "<span>기간 " + (w.from != null ? LensUi.fmtTime(w.from) + " ~ " + LensUi.fmtTime(w.to) : "전체") + "</span><span>항목 " + lanes.items.length + "개 표시 (긴 순 최대 40)</span><span>막대 " + LensUi.fmtInt(lanes.bars.length) + (lanes.skipped ? " (생략 " + LensUi.fmtInt(lanes.skipped) + ")" : "") + "</span><span>최대 동시 " + conc.peak + "건" + (conc.peakAt != null ? " (" + LensUi.fmtTime(conc.peakAt) + ")" : "") + "</span><span>요일×시간대는 전체 기간 (" + occW.days + "일)</span><span>집계 " + LensUi.fmtMs(t1 - t0) + " · 그리기 " + LensUi.fmtMs(t2 - t1) + "</span>" + (includeEstimated ? "" : '<span class="badge warn">추정 구간 빼고 집계</span>');
  }
});

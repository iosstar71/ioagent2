// =============================================================================
// IOSTAR-Lens — 상태 구간 · 24시간
//  이벤트 → 구간(엔진: js/core/intervals.js) → 스윔레인 + 같은 시간축 동시 발생 건수 + 항목×시간대 · 요일×시간대 히트맵
//  추정 구간(종료 추정 · 진행 중 · 길이 자름)은 빗금 + 점선 테두리, 집계에서 넣고 뺄 수 있음
// =============================================================================
/* global LensScreens, LensPage, LensUi, LensNotice, LensDialog, LensEngine, LensStore, LensAnalyses, LensCols, echarts */
Object.assign(LensPage, {
  ivRes: null,
  ivDrawn: false,
  _patterns: {},

  ivItems: [],            // 고른 항목 이름 (비면 자동: 긴 순 — 한도 laneItems)
  ivAttr: null,           // 거르기 { col, values } — 항목에 딸린 열(공장 · 라인 · 설비유형 …)
  ivBusyDay: "",          // 동시 발생이 가장 많았던 날
  ivLastDay: "",          // 자료 마지막 날

  // 기본 프리셋 — 자료 종류와 상관없이 쓸 수 있는 것만 (상태 이름은 자료에서 찾음)
  IV_PRESETS: [
    { id: "busy", name: "가장 바쁜 날 · 24시간", day: "busiest", range: 1 },
    { id: "last", name: "마지막 날 · 24시간", day: "last", range: 1 },
    { id: "week", name: "마지막 7일", day: "last", range: 7 },
    { id: "all", name: "전체 기간", range: 0 },
    { id: "problem", name: "문제 상태만 · 마지막 7일", day: "last", range: 7, stateRe: "고장|알람|경보|이상|에러|오류|fault|alarm|error|down|trip" },
    { id: "sure", name: "확정 구간만 · 가장 바쁜 날", day: "busiest", range: 1, incEst: false }
  ],

  initState() {
    const on = (n, f) => LensUi.on(n, f.bind(this));
    on("runIntervals", btn => LensUi.busy(btn, () => this.runIntervals()));
    on("drawIntervals", btn => LensUi.busy(btn, () => this.drawIntervals()));
    on("downloadIssues", () => this.downloadIssues());
    on("ivPreset", (el, ev) => {
      if (ev.target.classList.contains("x")) { this.deleteUserPreset(+el.getAttribute("data-user")); return; }
      this.applyPreset(el.getAttribute("data-user") != null ? this.userPresets()[+el.getAttribute("data-user")] : this.IV_PRESETS.find(p => p.id === el.getAttribute("data-id")));
    });
    on("ivSavePreset", () => this.savePreset());
    on("ivPickItems", () => this.pickItems());
    on("ivPickAttr", () => this.pickAttr());
    on("ivDayStart", () => { this.computeDays(); this.drawIntervals(); });
    on("ivHeat", () => this.drawIntervals());
    on("ivToOlap", btn => LensUi.busy(btn, () => this.intervalsToOlap()));
    on("ivShape", el => this.applyShape(el.getAttribute("data-shape")));
    on("ivGoMeta", () => { this.go("source"); const c = document.getElementById("ivOn"); if (c) c.scrollIntoView({ block: "center" }); });
    on("ivDemo", btn => LensUi.busy(btn, () => this.demoIntervals()));
    this.renderGuide();
  },

  // ---------------- 안내 (구간이 없을 때) ----------------
  renderGuide() {
    const g = document.getElementById("ivGuide");
    const has = !!this.ivRes;
    g.classList.toggle("hidden", has);
    ["ivSummaryCard", "ivViewCard", "ivIssuesCard"].forEach(id => document.getElementById(id).classList.toggle("hidden", !has));
    if (has) return;
    const off = this.loaded && !(this.loaded.meta.intervals && this.loaded.meta.intervals.enabled);
    g.innerHTML = '<div class="card-title">상태 구간 보기 — 아직 그릴 자료가 없습니다</div>' +
      (off ? '<div class="sub">지금 읽은 자료(' + LensUi.esc(this.loaded.fileName) + ')는 [상태 구간 변환]이 꺼져 있습니다.</div>' : "") +
      '<ol class="guide-steps">' +
      "<li><b>" + LensUi.esc(LensScreens.ref("source")) + "</b>에서 이벤트 파일을 고릅니다 (항목 · 상태 · 시각, 가능하면 시작/종료 구분 열이 있는 자료)</li>" +
      "<li>메타정보 아래 <b>[상태 구간 변환]</b>을 켜고 <b>자료 형태</b>(시작·종료 기록 / 상태 바뀜 기록 / 발생·해제)를 고릅니다</li>" +
      "<li><b>[이 규칙으로 읽기]</b> → 이 화면에서 <b>빠른 보기</b>를 누르면 그려집니다</li></ol>" +
      '<div class="toolbar"><button type="button" class="btn" data-btn="nav" data-act="ivGoMeta">' + LensUi.esc(LensScreens.path("source")) + '으로 가기</button>' +
      '<button type="button" class="btn" data-btn="add" data-act="ivDemo">시험 자료로 바로 보기 (설비 이벤트 2만 행)</button></div>';
  },

  async demoIntervals() {
    document.getElementById("smpKind").value = "events";
    document.getElementById("smpRows").value = "10000";
    const s = document.getElementById("smpRows");
    if (![...s.options].some(o => o.value === "20000")) s.add(new Option("2만 행", "20000"), 1);
    s.value = "20000";
    document.getElementById("smpFmt").value = "csv";
    document.getElementById("smpErr").checked = false;
    await this.makeSample();
    await this.readFile();
    this.go("state");
  },

  // ---------------- 메타정보 화면의 자료 형태 프리셋 ----------------
  applyShape(shape) {
    if (!this.meta) { LensNotice.show("먼저 파일을 고르세요.", "warning"); return; }
    this.guessIntervals(false);
    const iv = this.meta.intervals || {};
    const kindSel = document.getElementById("ivKind");
    const help = document.getElementById("ivShapeHelp");
    LensUi.$$("#ivShapes .an-item").forEach(b => b.classList.toggle("active", b.getAttribute("data-shape") === shape));
    const setMode = v => LensUi.$$('input[name="ivMode"]').forEach(r => { r.checked = r.value === v; });
    if (shape === "change") {
      kindSel.value = "";
      document.getElementById("ivStartVals").value = ""; document.getElementById("ivEndVals").value = "";
      setMode("single"); document.getElementById("ivInfer").checked = true;
      help.textContent = "행마다 '이 시각부터 이 상태'. 다음 행 시각에 앞 상태가 끝납니다. 시작/종료 구분 열은 쓰지 않습니다.";
    } else {
      if (!kindSel.value && iv.kind) kindSel.value = iv.kind;
      setMode(shape === "multi" ? "multi" : "single");
      document.getElementById("ivInfer").checked = shape !== "multi";
      help.textContent = shape === "multi"
        ? "한 항목에 여러 개가 동시에 켜질 수 있음 (알람 등). 상태마다 시작과 종료를 짝지어 따로 닫습니다."
        : "행마다 시작 또는 종료. 종료 없이 다른 상태가 시작되면 그 시각에 앞 구간을 닫습니다(추정).";
      if (!kindSel.value) help.textContent += " ⚠ 시작/종료 구분 열을 찾지 못했습니다 — 직접 고르고 시작 값 · 종료 값을 적어 주세요.";
    }
  },

  // ---------------- 보기 프리셋 ----------------
  userPresets() { return (this.loaded && this.loaded.meta && this.loaded.meta.viewPresets) || []; },

  renderPresets() {
    const box = document.getElementById("ivPresets");
    const states = this.ivRes ? this.ivRes.states : [];
    const builtIn = this.IV_PRESETS.filter(p => !p.stateRe || states.some(s => new RegExp(p.stateRe, "i").test(s)));
    box.innerHTML = builtIn.map(p => '<button type="button" class="an-item" data-act="ivPreset" data-id="' + p.id + '">' + p.name + "</button>").join("") +
      this.userPresets().map((p, i) => '<button type="button" class="an-item user" data-act="ivPreset" data-user="' + i + '" title="내 프리셋">' + LensUi.esc(p.name) + '<span class="x" title="삭제">✕</span></button>').join("");
  },

  applyPreset(p) {
    if (!p || !this.ivRes) return;
    const day = p.day === "busiest" ? this.ivBusyDay : p.day === "last" ? this.ivLastDay : p.day || this.ivBusyDay;
    document.getElementById("ivDay").value = day;
    document.getElementById("ivRange").value = String(p.range != null ? p.range : 1);
    const states = this.ivRes.states;
    let st = -1;
    if (p.state) st = states.indexOf(p.state);
    else if (p.stateRe) st = states.findIndex(s => new RegExp(p.stateRe, "i").test(s));
    document.getElementById("ivStateSel").value = String(st);
    document.getElementById("ivIncEst").checked = p.incEst !== false;
    document.getElementById("ivOrder").value = p.order || "duration";
    this.ivItems = (p.items || []).slice();
    if (p.dayStart) document.getElementById("ivDayStart").value = p.dayStart;
    this.ivAttr = p.attr && p.attr.col ? JSON.parse(JSON.stringify(p.attr)) : (p.id ? this.ivAttr : null);
    if (p.dayStart) this.computeDays();
    const day2 = p.day === "busiest" ? this.ivBusyDay : p.day === "last" ? this.ivLastDay : p.day || this.ivBusyDay;
    document.getElementById("ivDay").value = day2;
    this.syncItemsBtn();
    LensUi.$$("#ivPresets .an-item").forEach(b => b.classList.toggle("active", b.textContent.replace("✕", "") === p.name));
    return this.drawIntervals();
  },

  async savePreset() {
    if (!this.ivRes) return;
    const name = await LensDialog.prompt("프리셋 이름 (예: 2라인 설비 · 야간)", "", "보기 조건 저장");
    if (!name || !name.trim()) return;
    const day = document.getElementById("ivDay").value;
    const st = +document.getElementById("ivStateSel").value;
    const p = {
      name: name.trim(),
      day: day === this.ivBusyDay ? "busiest" : day === this.ivLastDay ? "last" : day,
      range: +document.getElementById("ivRange").value,
      state: st >= 0 ? this.ivRes.states[st] : "",
      incEst: document.getElementById("ivIncEst").checked,
      order: document.getElementById("ivOrder").value,
      items: this.ivItems.slice(),
      dayStart: document.getElementById("ivDayStart").value || "00:00",
      attr: this.ivAttr ? JSON.parse(JSON.stringify(this.ivAttr)) : null
    };
    const list = this.userPresets().filter(x => x.name !== p.name).concat([p]);
    await this.storePresets(list);
    LensNotice.show("프리셋 '" + p.name + "' 을(를) 저장했습니다." + (this.isRegisteredMeta() ? "" : " 메타정보를 저장하면 프리셋도 함께 남습니다."));
  },

  async deleteUserPreset(i) {
    const p = this.userPresets()[i];
    if (!p || !(await LensDialog.confirm("프리셋 '" + p.name + "' 을(를) 지울까요?", "프리셋 삭제", "삭제"))) return;
    await this.storePresets(this.userPresets().filter((x, k) => k !== i));
  },

  async intervalsToOlap() {
    if (!this.ivRes) return;
    const t0 = performance.now();
    let r;
    try { r = await LensEngine.call("intervalTable", { id: this.DS }); } catch (e) { this.fail(e, "구간 표"); return; }
    this.ivTableInfo = r;
    this.olap = this.defaultOlap("ivtable");
    this.log({ what: "구간 → 다차원 분석 표", target: this.loaded.fileName, rows: r.rowCount, cols: r.columns.length, ms: performance.now() - t0, engine: r.bytes.total });
    this.renderOlap();
    this.olapCube = null;
    this.go("olap");
    LensNotice.show("구간 " + LensUi.fmtInt(r.rowCount) + "개를 표로 만들었습니다. 대상이 '구간 표'로 바뀌었고, 측정값 '시간(시간)' = 길이 합계 ÷ 60 입니다.");
  },

  isRegisteredMeta() { return this.loaded && (this.loaded.meta.modelId ? this.models.some(m => m.id === this.loaded.meta.modelId) : this.metas.some(m => m.id === this.loaded.meta.id)); },

  // 프리셋은 메타정보에 붙여 둠 → 같은 규칙의 자료에서 다시 쓰고, 메타정보 JSON 으로 공유됨
  async storePresets(list) {
    this.loaded.meta.viewPresets = list;
    if (this.loaded.meta.modelId) {
      const m = this.models.find(x => x.id === this.loaded.meta.modelId);
      if (m) { m.viewPresets = list; try { await LensStore.saveModel(JSON.parse(JSON.stringify(m))); } catch (e) { this.fail(e, "프리셋 저장"); } }
      if (this.model && this.model.id === this.loaded.meta.modelId) this.model.viewPresets = list;
      this.renderPresets();
      return;
    }
    if (this.meta && this.meta.id === this.loaded.meta.id) this.meta.viewPresets = list;
    if (this.isRegisteredMeta()) {
      const m = this.metas.find(x => x.id === this.loaded.meta.id);
      m.viewPresets = list;
      try { await LensStore.saveMeta(JSON.parse(JSON.stringify(m))); } catch (e) { this.fail(e, "프리셋 저장"); }
    }
    this.renderPresets();
  },

  // ---------------- 항목 고르기 ----------------
  syncItemsBtn() {
    const n = this.ivItems.length, label = ((this.loaded && this.loaded.meta.intervals && this.loaded.meta.intervals.item) || "항목").replace(/^[^.]+\./, "");
    document.getElementById("ivItemsBtn").textContent = n ? label + ": " + n + "개 고름" : label + ": 자동 (긴 순 " + LensLimits.get("laneItems") + ")";
    const a = this.ivAttr;
    document.getElementById("ivAttrBtn").textContent = a && a.values.length ? "거르기: " + a.col.replace(/^[^.]+\./, "") + " = " + a.values[0] + (a.values.length > 1 ? " 외 " + (a.values.length - 1) : "") : "거르기: 없음";
  },

  async pickItems() {
    if (!this.ivRes) return;
    const all = await LensEngine.call("ivQuery", { id: this.DS, what: "items", opts: { attr: this.ivAttr } });
    const shown = LensLimits.get("pickList");
    // 목록이 한도보다 길면: 고른 것 + 긴 순으로 한도까지 (나머지는 찾기로)
    const chosenFirst = all.filter(x => this.ivItems.indexOf(x.name) >= 0);
    const list = chosenFirst.concat(all.filter(x => this.ivItems.indexOf(x.name) < 0)).slice(0, shown);
    if (all.length > shown) this.limitHit("pickList", "항목 " + LensUi.fmtInt(all.length) + "개 중 " + LensUi.fmtInt(shown) + "개만 목록에 표시");
    const chosen = new Set(this.ivItems);
    const label = this.loaded.meta.intervals.item || "항목";
    const html = (this.ivAttr ? '<div class="muted small">거르기 적용: ' + LensUi.esc(this.ivAttr.col) + " = " + LensUi.esc(this.ivAttr.values.join(", ")) + " (" + LensUi.fmtInt(all.length) + "개)</div>" : "") +
      (all.length > shown ? '<div class="small check-warn">' + LensUi.fmtInt(all.length) + "개 중 긴 순 " + LensUi.fmtInt(shown) + "개만 목록에 있습니다 — 거르기로 좁히세요 (한도: " + LensUi.esc(LensScreens.ref("perf")) + ")</div>" : "") +
      '<input type="text" class="dlg-search" placeholder="' + LensUi.esc(label) + ' 이름으로 찾기">' +
      '<div class="toolbar"><button type="button" class="btn" data-pick="all">보이는 것 모두 고름</button><button type="button" class="btn" data-pick="none">모두 해제</button><span class="muted small" data-count></span></div>' +
      '<div class="pick-list">' + list.map(x => '<label data-name="' + LensUi.esc(x.name.toLowerCase()) + '"><input type="checkbox" value="' + LensUi.esc(x.name) + '"' + (chosen.has(x.name) ? " checked" : "") + "> " + LensUi.esc(x.name) +
        '<span class="muted small">' + LensUi.fmtInt(x.count) + "건 · " + LensUi.fmtInt(x.ms / 3600000) + "시간</span></label>").join("") + "</div>";
    const p = LensDialog.form(label + " 고르기", html, wrap => LensUi.$$(".pick-list input:checked", wrap).map(c => c.value), "적용",
      [{ label: "자동으로 (긴 순 " + LensLimits.get("laneItems") + ")", value: "auto", kind: "nav" }]);
    // 창 안의 찾기 · 모두 고름 (창은 이 함수가 만든 것이라 여기서 바로 연결)
    const wrap = document.querySelector(".dlg-overlay:last-child");
    const count = () => { wrap.querySelector("[data-count]").textContent = LensUi.$$(".pick-list input:checked", wrap).length + "개 고름"; };
    wrap.querySelector(".dlg-search").addEventListener("input", e => {
      const q = e.target.value.trim().toLowerCase();
      LensUi.$$(".pick-list label", wrap).forEach(l => l.classList.toggle("hidden", q && l.getAttribute("data-name").indexOf(q) < 0));
    });
    wrap.addEventListener("click", e => {
      const b = e.target.closest("[data-pick]");
      if (!b) return;
      LensUi.$$(".pick-list label:not(.hidden) input", wrap).forEach(c => { c.checked = b.getAttribute("data-pick") === "all"; });
      count();
    });
    wrap.addEventListener("change", count);
    count();
    const res = await p;
    if (res === null) return;
    const pmax = LensLimits.get("pickMax");
    this.ivItems = res === "auto" ? [] : res.slice(0, pmax);
    if (res !== "auto" && res.length > pmax) { LensNotice.show("한 번에 " + pmax + "개까지 고를 수 있습니다 (한도: " + LensScreens.ref("perf") + ").", "warning"); this.limitHit("pickMax", res.length + "개를 골라 " + pmax + "개만 씀"); }
    this.syncItemsBtn();
    this.drawIntervals();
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
    this.ivItems = [];
    this.syncItemsBtn();
    this.renderGuide();
  },

  async runIntervals(auto) {
    if (!this.requireData()) return;
    const cfg = this.loaded.meta.intervals;
    if (!cfg || !cfg.enabled) {
      if (!auto) LensNotice.show(LensScreens.ref("source") + " 메타정보의 [상태 구간 변환]을 켜고 항목 · 상태 · 시각 열을 고른 뒤 다시 읽어 주세요.", "warning");
      this.renderGuide();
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
    const hs = document.getElementById("ivHeatState");
    hs.innerHTML = ss.innerHTML;
    const prob = r.states.findIndex(x => new RegExp(this.IV_PRESETS.find(p => p.id === "problem").stateRe, "i").test(x));
    hs.value = String(prob);
    // 처음 보는 날: 동시 발생이 가장 많았던 날 (자료 끝 날은 이벤트가 적을 수 있음)
    let pick = r.dataEnd;
    try { const all = await LensEngine.call("ivQuery", { id: this.DS, what: "concurrency", opts: { bins: 2000 } }); if (all.peakAt != null) pick = all.peakAt; } catch (e) { console.warn("peak day", e); }
    this.ivPeakAt = pick;
    this.ivAttr = null;
    this.ivItems = [];
    document.getElementById("ivDayStart").value = (this.loaded.meta.intervals && this.loaded.meta.intervals.dayStart) || "00:00";
    this.computeDays();
    this.renderGuide();
    this.renderIssues();
    this.renderPresets();
    this.syncItemsBtn();
    if (!auto) this.go("state");
    await this.applyPreset(this.IV_PRESETS[0]);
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

  // 하루 시작 시각 (예: 05:00 → 그날 05:00 ~ 다음날 05:00 이 하루)
  dayStartMs() {
    const v = (document.getElementById("ivDayStart").value || "00:00").split(":");
    return (((+v[0] || 0) * 60) + (+v[1] || 0)) * 60000;
  },
  dayOf(ms) { const DAY = 86400000; return isFinite(ms) ? new Date(Math.floor((ms - this.dayStartMs()) / DAY) * DAY).toISOString().slice(0, 10) : ""; },
  computeDays() {
    if (!this.ivRes) return;
    const prevBusy = this.ivBusyDay, prevLast = this.ivLastDay, cur = document.getElementById("ivDay").value;
    this.ivBusyDay = this.dayOf(this.ivPeakAt);
    this.ivLastDay = this.dayOf(this.ivRes.dataEnd - 1) || this.ivBusyDay;
    if (cur === prevBusy) document.getElementById("ivDay").value = this.ivBusyDay;
    else if (cur === prevLast) document.getElementById("ivDay").value = this.ivLastDay;
  },

  ivWindow() {
    const day = document.getElementById("ivDay").value, range = +document.getElementById("ivRange").value;
    if (!range || !day) return { from: null, to: null };
    const from = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + this.dayStartMs();
    return { from, to: from + range * 86400000 };
  },

  // 거르기: 항목에 딸린 열(자료 모델이면 기준 표 열 — 공장 · 라인 · 설비유형 등)의 값으로 항목을 좁힘
  async pickAttr() {
    if (!this.ivRes) return;
    const cfg = this.loaded.meta.intervals || {};
    const skip = new Set([cfg.item, cfg.state, cfg.kind, cfg.time]);
    const cols = this.loaded.columns.filter(c => c.kind === "dict" && !skip.has(c.name));
    if (!cols.length) { LensNotice.show("거를 수 있는 문자 열이 없습니다.", "warning"); return; }
    // 기준 표(가상) 열을 먼저 — 공장 · 라인처럼 값 종류가 적은 것부터
    cols.sort((a, b) => (b.virtual ? 1 : 0) - (a.virtual ? 1 : 0) || (a.distinct || 0) - (b.distinct || 0));
    const cur = this.ivAttr || { col: cols[0].name, values: [] };
    const html = '<div class="olap-line"><span class="small">열</span><select class="attr-col">' + cols.map(c => '<option value="' + LensUi.esc(c.name) + '"' + (c.name === cur.col ? " selected" : "") + ">" + LensUi.esc(c.name) + " (" + LensUi.fmtInt(c.distinct || 0) + ")</option>").join("") + "</select></div>" +
      '<input type="text" class="dlg-search mt-6" placeholder="값 찾기">' +
      '<div class="toolbar"><button type="button" class="btn" data-pick="all">보이는 것 모두 고름</button><button type="button" class="btn" data-pick="none">모두 해제</button><span class="muted small" data-count></span></div>' +
      '<div class="pick-list"></div>';
    const p = LensDialog.form("거르기 — 이 값을 가진 " + (cfg.item || "항목") + "만", html, wrap => ({ col: wrap.querySelector(".attr-col").value, values: LensUi.$$(".pick-list input:checked", wrap).map(c => c.value) }), "적용",
      [{ label: "거르기 없음", value: "none", kind: "nav" }]);
    const wrap = document.querySelector(".dlg-overlay:last-child");
    const count = () => { wrap.querySelector("[data-count]").textContent = LensUi.$$(".pick-list input:checked", wrap).length + "개 고름"; };
    const fill = async col => {
      const vals = await LensEngine.call("dictOf", { id: this.DS, col, limit: LensLimits.get("pickList") });
      const sel = new Set(col === cur.col ? cur.values : []);
      wrap.querySelector(".pick-list").innerHTML = vals.map(v => '<label data-name="' + LensUi.esc(String(v).toLowerCase()) + '"><input type="checkbox" value="' + LensUi.esc(v) + '"' + (sel.has(v) ? " checked" : "") + "> " + LensUi.esc(v) + "</label>").join("");
      count();
    };
    wrap.querySelector(".attr-col").addEventListener("change", e => fill(e.target.value));
    wrap.querySelector(".dlg-search").addEventListener("input", e => {
      const q = e.target.value.trim().toLowerCase();
      LensUi.$$(".pick-list label", wrap).forEach(l => l.classList.toggle("hidden", q && l.getAttribute("data-name").indexOf(q) < 0));
    });
    wrap.addEventListener("click", e => {
      const b = e.target.closest("[data-pick]");
      if (!b) return;
      LensUi.$$(".pick-list label:not(.hidden) input", wrap).forEach(c => { c.checked = b.getAttribute("data-pick") === "all"; });
      count();
    });
    wrap.addEventListener("change", e => { if (e.target.type === "checkbox") count(); });
    await fill(cur.col);
    const res = await p;
    if (res === null) return;
    this.ivAttr = res === "none" || !res.values.length ? null : res;
    this.ivItems = [];
    this.syncItemsBtn();
    await this.drawIntervals();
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
    const itemNames = this.ivItems.length ? this.ivItems : null;
    // 히트맵 상태: 위 상태 칸에서 하나를 골랐으면 그것, 아니면 히트맵 자체 선택 (모든 상태를 합치면 늘 60분이라 볼 것이 없음)
    const hs = document.getElementById("ivHeatState");
    const heatState = state >= 0 ? state : +hs.value;
    hs.disabled = state >= 0;
    const order = document.getElementById("ivOrder").value;
    let lanes, conc, occI, occW;
    try {
      const attr = this.ivAttr, dayStart = this.dayStartMs();
      lanes = await LensEngine.call("ivQuery", { id: this.DS, what: "lanes", opts: { from: w.from, to: w.to, includeEstimated: true, maxItems: LensLimits.get("laneItems"), maxBars: LensLimits.get("laneBars"), itemNames, order, attr } });
      // 동시 발생 · 요일 히트맵은 고른 항목 기준, 항목 히트맵은 스윔레인과 같은 줄 순서
      [conc, occI, occW] = await Promise.all([
        LensEngine.call("ivQuery", { id: this.DS, what: "concurrency", opts: { from: w.from, to: w.to, includeEstimated, state, bins, itemNames, attr } }),
        LensEngine.call("ivQuery", { id: this.DS, what: "occupancy", opts: { rows: "item", from: w.from, to: w.to, includeEstimated, state: heatState, maxItems: LensLimits.get("heatItems"), itemNames: lanes.items.length ? lanes.items.slice(0, LensLimits.get("heatItems")) : itemNames, keepOrder: lanes.items.length > 0, dayStart } }),
        LensEngine.call("ivQuery", { id: this.DS, what: "occupancy", opts: { rows: "weekday", includeEstimated, state: heatState, itemNames, attr, dayStart } })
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
      LensAnalyses.axis(b, { type: "category", gridIndex: 0, data: lanes.items, inverse: true, splitLine: { show: false }, axisLabel: Object.assign({}, b._axis.axisLabel, { hideOverlap: false, interval: 0 }) }),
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
    // 시간 칸은 하루 시작 시각부터 (예: 05시 … 다음날 04시)
    const startHour = Math.floor(this.dayStartMs() / 3600000);
    const hours = Array.from({ length: 24 }, (_, i) => { const hh = (startHour + i) % 24; return (hh < 10 ? "0" : "") + hh + "시"; });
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
    const hsName = heatState >= 0 ? this.ivRes.states[heatState] : "모든 상태";
    document.getElementById("ivHeatItemTitle").textContent = (this.loaded.meta.intervals.item || "항목").replace(/^[^.]+\./, "") + " × 시간대 — " + hsName + " (분)";
    document.getElementById("ivHeatWeekTitle").textContent = "요일 × 시간대 — " + hsName + " (분, 전체 기간)";
    heat("ivHeatItem", occI.rows, occI.cells, "점유(분)");
    heat("ivHeatWeek", occW.rows, occW.cells, "점유(분)");
    const t2 = performance.now();
    this.ivDrawn = true;
    if (lanes.totalItems > lanes.items.length) this.limitHit("laneItems", "스윔레인: 항목 " + LensUi.fmtInt(lanes.totalItems) + "개 중 " + lanes.items.length + "개만 그림 — 거르기 · 항목 고르기로 좁히세요");
    if (lanes.skipped) this.limitHit("laneBars", "스윔레인: 막대 " + LensUi.fmtInt(lanes.skipped) + "개 생략");
    document.getElementById("ivMeta").innerHTML = "<span>기간 " + (w.from != null ? LensUi.fmtTime(w.from) + " ~ " + LensUi.fmtTime(w.to) : "전체") + "</span><span>" + LensUi.esc((this.loaded.meta.intervals.item || "항목").replace(/^[^.]+\./, "")) + " " + lanes.totalItems + "개 중 " + lanes.items.length + "개 표시 (" + (itemNames ? "고른 것" : "긴 순") + (order === "name" ? " · 이름순" : "") + ")</span>" + (this.ivAttr ? '<span class="badge info">거르기 ' + LensUi.esc(this.ivAttr.col) + " " + this.ivAttr.values.length + "개 값</span>" : "") + "<span>하루 시작 " + LensUi.esc(document.getElementById("ivDayStart").value || "00:00") + "</span><span>막대 " + LensUi.fmtInt(lanes.bars.length) + (lanes.skipped ? " (생략 " + LensUi.fmtInt(lanes.skipped) + ")" : "") + "</span><span>최대 동시 " + conc.peak + "건" + (conc.peakAt != null ? " (" + LensUi.fmtTime(conc.peakAt) + ")" : "") + "</span><span>요일×시간대는 전체 기간 (" + occW.days + "일)</span><span>집계 " + LensUi.fmtMs(t1 - t0) + " · 그리기 " + LensUi.fmtMs(t2 - t1) + "</span>" + (includeEstimated ? "" : '<span class="badge warn">추정 구간 빼고 집계</span>');
  }
});

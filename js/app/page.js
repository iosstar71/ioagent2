// =============================================================================
// IOSTAR-Lens — 공통 상태 · 화면 이동 · 환경 · 측정 기록
//  화면 목록 · 이름 · 위쪽 메뉴 = screens.js (LensScreens · LensNav)
//  화면별 코드: page-home(내 자료 · 파일 읽기) · page-olap(다차원 분석) · page-analysis(그래프) · page-state(상태 구간)
//               page-source(파일 · 메타정보) · page-result(읽기 결과) · page-model(자료 모델) · page-save(저장 · 공유)
//               — 모두 LensPage 에 붙음
// =============================================================================
/* global LensScreens, LensNav, LensUi, LensNotice, LensDialog, LensEngine, LensStore, LensColumnsModule, LensAggregateModule, echarts */
var LensCols = LensColumnsModule();
var LensAggregate = LensAggregateModule();
var LensLimits = LensLimitsModule();
var LensCsvOut = LensCsvModule();
/* global APP_CONFIG */
// 제품 이름 · 판 · 버전 — conf/app.ini 한 곳 (python tools/app_config.py 가 js/config/app-config.js 로 만듦)
var LensApp = (function () {
  const c = typeof APP_CONFIG !== "undefined" ? APP_CONFIG : { brand: "IOSTAR-Lens", editionName: "로컬판", version: "0.0.0" };
  return { brand: c.brand, edition: c.editionName, version: c.version, label: c.brand + " " + c.editionName + " v" + c.version };
})();

var LensPage = {
  DS: "current",          // 엔진 안의 지금 자료 이름 (분석 화면이 모두 이것을 봄)
  file: null,             // 고른 File (또는 만든 시험 자료)
  probe: null,            // 미리 보기 결과
  meta: null,             // 편집 중인 메타정보
  metas: [],              // 등록된 메타정보
  loaded: null,           // 읽기 결과 (엔진 요약)
  perf: [],               // 측정 기록
  limitHits: [],          // 한도에 걸린 작업
  charts: {},

  heap() {
    const m = performance.memory;
    return m ? m.usedJSHeapSize : null;
  },

  // 측정 한 줄
  log(entry) {
    const row = Object.assign({ at: new Date().toLocaleTimeString("ko-KR"), heap: this.heap() }, entry);
    this.perf.unshift(row);
    this.renderPerf();
  },

  // ---------------- 한도 ----------------
  limitHit(key, detail) {
    const d = LensLimits.DEFS.find(x => x.key === key);
    const last = this.limitHits[0];
    if (last && last.key === key && last.detail === detail) { last.n++; last.at = new Date().toLocaleTimeString("ko-KR"); }
    else this.limitHits.unshift({ at: new Date().toLocaleTimeString("ko-KR"), key, label: d ? d.group + " · " + d.label : key, value: d ? LensLimits.get(key) : "", unit: d ? d.unit : "", detail, n: 1 });
    this.limitHits = this.limitHits.slice(0, 200);
    LensNav.badge("perf", String(this.limitHits.length), "warn");
    this.renderLimitHits();
  },
  renderLimitHits() {
    const box = document.getElementById("limitHits");
    if (!this.limitHits.length) { box.innerHTML = '<div class="empty">아직 없습니다.</div>'; return; }
    box.innerHTML = '<table class="tbl"><thead><tr><th>시각</th><th>한도</th><th>값</th><th>내용</th><th>횟수</th></tr></thead><tbody>' +
      this.limitHits.map(h => "<tr><td>" + h.at + "</td><td>" + LensUi.esc(h.label) + '</td><td class="num">' + LensUi.fmtInt(h.value) + " " + LensUi.esc(h.unit) + "</td><td>" + LensUi.esc(h.detail) + '</td><td class="num">' + h.n + "</td></tr>").join("") + "</tbody></table>";
  },
  renderLimits() {
    const cur = LensLimits.all();
    let group = "";
    document.getElementById("limitsTable").innerHTML = '<thead><tr><th>묶음</th><th>한도</th><th>값</th><th>기본값</th><th>범위</th><th>근거 · 넘으면</th></tr></thead><tbody>' +
      LensLimits.DEFS.map(d => {
        const g = d.group !== group ? d.group : "";
        group = d.group;
        return "<tr><td>" + LensUi.esc(g) + "</td><td>" + LensUi.esc(d.label) + '</td><td class="nowrap"><input type="number" class="w100" data-limit="' + d.key + '" min="' + d.min + '" max="' + d.max + '" value="' + cur[d.key] + '"> ' + d.unit +
          '</td><td class="num' + (cur[d.key] !== d.value ? " cell-bad" : "") + '">' + LensUi.fmtInt(d.value) + '</td><td class="muted small">' + LensUi.fmtInt(d.min) + " ~ " + LensUi.fmtInt(d.max) + '</td><td class="small wrap">' + LensUi.esc(d.note) + "</td></tr>";
      }).join("") + "</tbody>";
  },
  async pushLimits() {
    try { await LensEngine.call("setLimits", { limits: LensLimits.all() }); } catch (e) { console.warn("limits", e); }
  },
  async saveLimits() {
    const o = {};
    LensUi.$$("#limitsTable [data-limit]").forEach(i => { o[i.getAttribute("data-limit")] = i.value; });
    LensLimits.set(o);
    LensUi.pref("limits", LensLimits.changed());
    await this.pushLimits();
    this.renderLimits();
    this.syncItemsBtn && this.ivRes && this.syncItemsBtn();
    LensNotice.show("한도를 저장했습니다 (이 PC). 바뀐 한도는 다음 작업부터 적용됩니다.");
  },
  async resetLimits() {
    if (!(await LensDialog.confirm("모든 한도를 기본값으로 되돌릴까요?", "한도", "기본값으로"))) return;
    LensLimits.reset();
    LensUi.pref("limits", {});
    await this.pushLimits();
    this.renderLimits();
  },

  // 화면 이동 — 이름 · 묶음은 screens.js, 화면을 열 때 할 일은 LensScreens.LIST 의 show
  go(id) { LensNav.go(id); },
  onScreen(id, s) {
    setTimeout(() => Object.values(this.charts).forEach(c => c && c.resize()), 30);
    if (s.show && this[s.show]) Promise.resolve().then(() => this[s.show]()).catch(e => this.fail(e, s.label));
  },
  renderPerfScreen() { this.renderEnv(); this.renderLimits(); },
  kickOlapOnShow() { if (this.loaded && this.olap && !this.olapCube) this.kickOlap(); },
  // 지금 자료가 바뀜 → 위쪽 "지금 자료" 표시
  // 지금 자료가 바뀜 (파일 읽기 · 불러오기 · 조합) → 화면마다 초기화
  onDataLoaded() {
    this.renderCurrent();
    this.resetAnalysis();
    this.resetState();
    this.onOlapData();
    if (LensNav.current === "home") this.renderHome();
  },
  renderCurrent() { LensNav.setCurrent(this.loaded ? this.loaded.meta.name || this.loaded.fileName : ""); },

  chart(id) {
    const el = document.getElementById(id);
    if (!el) return null;
    let c = this.charts[id];
    if (c && c.getDom() !== el) { c.dispose(); c = null; }
    if (!c) { c = echarts.init(el, null, { renderer: "canvas" }); this.charts[id] = c; }
    return c;
  },

  requireData() {
    if (!this.loaded) { LensNotice.show("먼저 " + LensScreens.ref("home") + "에서 자료를 고르거나 파일을 읽어 주세요.", "warning"); return false; }
    return true;
  },

  // 엔진 오류를 화면 문장으로 — 읽을 수 없는 파일은 한 문장만
  fail(e, what) {
    if (e && e.unreadable) { console.warn(what || "Lens", "unreadable", e.detail || ""); LensDialog.alert(UNREADABLE_MSG, "파일 읽기"); return; }
    console.error(what || "Lens", e);
    LensNotice.show((what ? what + ": " : "") + ((e && e.message) || e), "error");
  },

  progress(id, p, label) {
    const box = document.getElementById(id);
    if (!box) return;
    if (!p) { box.classList.remove("is-on"); return; }
    box.classList.add("is-on");
    const pct = p.total ? Math.min(100, Math.round(p.done / p.total * 100)) : 0;
    box.querySelector(".fill").style.width = pct + "%";
    box.querySelector(".txt").textContent = (label || "") + " " + pct + "%" + (p.rows ? " · " + LensUi.fmtInt(p.rows) + "행" : "");
  },

  // ---------------- 환경 ----------------
  async renderEnv() {
    const tb = document.getElementById("envTable");
    let env = {};
    try { env = await LensEngine.call("env"); } catch (e) { env = { error: e.message }; }
    const est = await LensStore.usage();
    const yes = v => (v ? '<span class="badge ok">예</span>' : '<span class="badge bad">아니오</span>');
    let idb = false;
    try { await LensStore.open(); idb = true; } catch (e) { idb = false; }
    const rows = [
      ["버전", LensApp.label],
      ["열린 방식", location.protocol === "file:" ? "파일로 열기 (file://) — 서버 · 포트 없음" : location.protocol + "//" + location.host],
      ["브라우저", navigator.userAgent],
      ["CPU 코어 (논리)", navigator.hardwareConcurrency || "-"],
      ["메모리 (브라우저가 알려 준 값)", navigator.deviceMemory ? navigator.deviceMemory + " GB 이상" : "알 수 없음"],
      ["엔진(Web Worker)", env.error ? '<span class="badge bad">실행 안 됨</span> ' + LensUi.esc(env.error) : '<span class="badge ok">실행 중</span>'],
      ["엑셀 압축 풀기", env.nativeInflate ? '<span class="badge ok">브라우저 기능</span>' : '<span class="badge warn">자체 코드 (느림)</span>'],
      ["엑셀 시험 자료 만들기", yes(env.xlsxSample)],
      ["IndexedDB 저장", yes(idb)],
      ["저장 공간", est ? LensUi.fmtBytes(est.usage) + " 사용 / " + LensUi.fmtBytes(est.quota) + " 가능" : "알 수 없음"],
      ["화면 메모리 측정 (performance.memory)", this.heap() != null ? "가능 — 지금 " + LensUi.fmtBytes(this.heap()) : "이 브라우저는 제공하지 않음 (엔진 계산값만 표시)"],
      ["그래프 라이브러리", "Apache ECharts " + (window.echarts ? echarts.version : "없음")]
    ];
    tb.innerHTML = "<tbody>" + rows.map(r => "<tr><th>" + LensUi.esc(r[0]) + "</th><td>" + (String(r[1]).indexOf("<span") === 0 ? r[1] : LensUi.esc(r[1])) + "</td></tr>").join("") + "</tbody>";
  },

  // ---------------- 측정 기록 ----------------
  PERF_COLS: [
    ["at", "시각"], ["what", "작업"], ["target", "대상"], ["size", "파일 크기"], ["rows", "행"], ["cols", "열"],
    ["ms", "걸린 시간"], ["rate", "초당 행"], ["detail", "단계별"], ["engine", "엔진 자료 크기"], ["heap", "화면 힙"]
  ],
  perfCell(r, k) {
    const v = r[k];
    if (v == null) return "";
    if (k === "size" || k === "engine" || k === "heap") return LensUi.fmtBytes(v);
    if (k === "ms") return LensUi.fmtMs(v);
    if (k === "rows" || k === "rate" || k === "cols") return LensUi.fmtInt(v);
    return v;
  },
  renderPerf() {
    const box = document.getElementById("perfTable");
    if (!this.perf.length) { box.innerHTML = '<div class="empty">아직 기록이 없습니다.</div>'; return; }
    box.innerHTML = '<table class="tbl"><thead><tr>' + this.PERF_COLS.map(c => "<th>" + c[1] + "</th>").join("") + "</tr></thead><tbody>" +
      this.perf.map(r => "<tr>" + this.PERF_COLS.map(c => '<td class="' + (["size", "rows", "cols", "ms", "rate", "engine", "heap"].indexOf(c[0]) >= 0 ? "num" : "") + '">' + LensUi.esc(this.perfCell(r, c[0])) + "</td>").join("") + "</tr>").join("") + "</tbody></table>";
  },
  // 내려받는 CSV 는 모두 여기 하나로 (수식 주입 막기 — js/core/csv.js toCsv)
  csvOf(head, rows) { return LensCsvOut.toCsv(head, rows); },
  downloadPerf() {
    if (!this.perf.length) { LensNotice.show("내려받을 기록이 없습니다.", "warning"); return; }
    const head = this.PERF_COLS.map(c => c[1]).concat(["버전", "브라우저"]);
    const rows = this.perf.map(r => this.PERF_COLS.map(c => (c[0] === "ms" || c[0] === "size" || c[0] === "engine" || c[0] === "heap" ? (r[c[0]] == null ? "" : Math.round(r[c[0]])) : r[c[0]])).concat([LensApp.version, navigator.userAgent]));
    LensUi.download(new Blob([this.csvOf(head, rows)], { type: "text/csv" }), "Lens_측정기록_" + new Date().toISOString().slice(0, 10) + ".csv");
  },

  boot() {
    document.title = LensApp.brand + " " + LensApp.edition + " v" + LensApp.version;
    document.getElementById("appBrand").textContent = LensApp.brand;
    document.getElementById("appEdition").textContent = LensApp.edition + " v" + LensApp.version;
    LensUi.bind();
    LensNav.render();
    LensNav.onShow = (id, s) => this.onScreen(id, s);
    const th = document.getElementById("selTheme"), sc = document.getElementById("selScale");
    th.innerHTML = LensUi.THEMES.map(t => '<option value="' + t.id + '">' + t.name + " (" + t.note + ")</option>").join("");
    sc.innerHTML = LensUi.SCALES.map(s => '<option value="' + s.v + '">' + s.name + "</option>").join("");
    const t = LensUi.pref("theme") || "light", s = LensUi.pref("scale") || 1;
    LensUi.applyTheme(t); LensUi.applyScale(s);
    th.value = document.body.getAttribute("data-theme"); sc.value = String(LensUi.pref("scale") || 1);
    LensUi.on("theme", el => LensUi.applyTheme(el.value));
    LensUi.on("scale", el => LensUi.applyScale(el.value));
    LensUi.on("go", el => this.go(el.getAttribute("data-screen")));
    LensUi.on("navMenu", el => LensNav.toggleMenu(el.getAttribute("data-group")));
    LensUi.on("noticeClose", () => LensNotice.hide());
    LensUi.on("downloadPerf", () => this.downloadPerf());
    LensUi.on("clearPerf", async () => { if (await LensDialog.confirm("측정 기록을 모두 지울까요?", "측정 기록", "지우기")) { this.perf = []; this.renderPerf(); } });
    window.addEventListener("resize", () => Object.values(this.charts).forEach(c => c && c.resize()));
    document.addEventListener("lens-theme", () => this.onTheme && this.onTheme());
    try { LensEngine.start(); } catch (e) { LensNotice.show("엔진(Web Worker)을 시작하지 못했습니다: " + e.message, "error"); }
    LensLimits.set(LensUi.pref("limits") || {});
    this.pushLimits();
    LensUi.on("saveLimits", btn => LensUi.busy(btn, () => this.saveLimits()));
    LensUi.on("resetLimits", () => this.resetLimits());
    LensUi.on("clearLimitHits", () => { this.limitHits = []; LensNav.badge("perf", ""); this.renderLimitHits(); });
    this.renderPerf();
    this.initSource();
    this.initAnalysis();
    this.initState();
    this.initSave();
    this.initModel();
    this.initOlap();
    this.initHome();
    this.renderCurrent();
    this.go("home");
  }
};
window.LensPage = LensPage;
document.addEventListener("DOMContentLoaded", () => LensPage.boot());

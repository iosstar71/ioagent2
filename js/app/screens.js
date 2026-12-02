// =============================================================================
// IOSTAR-Lens — 화면 목록 · 이름 · 위쪽 메뉴 (한 곳)
//  화면 이름은 여기서만 정함. 다른 곳의 안내 문장은 LensScreens.ref("model") → "[자료 설정 › 자료 모델]" 처럼 씀
//  (HTML 안 문장은 <span data-screen-ref="model"></span> — 띄울 때 채움)
//  묶음: work = 늘 보이는 분석 화면, setup = 자료 설정 ▾, settings = 환경설정 ▾
//  화면을 더할 때: LIST 에 한 줄 + index.html 에 <section class="pane" id="pane-<id>"> + (필요하면) show 에 LensPage 함수 이름
// =============================================================================
/* global LensUi */
var LensScreens = {
  GROUPS: [
    { id: "work", label: "" },
    { id: "setup", label: "자료 설정", help: "자료를 분석할 수 있게 준비 — 파일의 열 의미 · 규칙, 여러 표 조합" },
    { id: "settings", label: "환경설정", help: "저장 · 공유 · 한도 · 측정 기록 · 이 PC 정보" }
  ],
  LIST: [
    { id: "home", group: "work", label: "내 자료", show: "renderHome" },
    { id: "olap", group: "work", label: "다차원 분석", show: "kickOlapOnShow" },
    { id: "analysis", group: "work", label: "그래프" },
    { id: "state", group: "work", label: "상태 구간" },
    { id: "source", group: "setup", label: "파일 · 메타정보" },
    { id: "result", group: "setup", label: "읽기 결과" },
    { id: "model", group: "setup", label: "자료 모델", show: "refreshModels" },
    { id: "save", group: "settings", label: "저장 · 공유", show: "listDatasets" },
    { id: "perf", group: "settings", label: "한도 · 측정 · PC 정보", show: "renderPerfScreen" }
  ],
  get(id) { return this.LIST.find(s => s.id === id); },
  group(id) { return this.GROUPS.find(g => g.id === id); },
  // "자료 설정 › 자료 모델" (분석 화면은 이름만)
  path(id) {
    const s = this.get(id);
    if (!s) return id;
    const g = this.group(s.group);
    return (g.label ? g.label + " › " : "") + s.label;
  },
  ref(id) { return "[" + this.path(id) + "]"; }
};

// 위쪽 메뉴: 분석 화면은 탭, 설정 화면은 내림 메뉴 — 모두 LensScreens 에서 그림
var LensNav = {
  current: "home",
  badges: {},
  onShow: null, // (id) => {} — LensPage 가 연결

  render() {
    const esc = LensUi.esc;
    const tab = s => '<button type="button" class="tab" data-act="go" data-screen="' + s.id + '">' + esc(s.label) + '<span class="badge" data-badge="' + s.id + '"></span></button>';
    let h = '<div class="nav-tabs" role="tablist">' + LensScreens.LIST.filter(s => s.group === "work").map(tab).join("") + "</div>";
    h += '<div class="nav-gap"></div><div class="nav-cur" title="지금 분석하는 자료 — 눌러서 바꾸기"><span class="muted small">지금 자료</span> <button type="button" class="btn" data-act="go" data-screen="home" id="navCur">없음</button></div>';
    LensScreens.GROUPS.filter(g => g.id !== "work").forEach(g => {
      h += '<div class="nav-menu" data-group="' + g.id + '"><button type="button" class="tab nav-grp" data-act="navMenu" data-group="' + g.id + '" aria-haspopup="menu" title="' + esc(g.help || "") + '">' +
        (g.id === "settings" ? "⚙ " : "") + '<span class="nav-grp-label">' + esc(g.label) + '</span><span class="badge" data-badge-group="' + g.id + '"></span> ▾</button>' +
        '<div class="nav-drop hidden" role="menu">' + LensScreens.LIST.filter(s => s.group === g.id).map(s =>
          '<button type="button" role="menuitem" data-act="go" data-screen="' + s.id + '">' + esc(s.label) + '<span class="badge" data-badge="' + s.id + '"></span></button>').join("") + "</div></div>";
    });
    document.getElementById("nav").innerHTML = h;
    LensUi.$$("[data-screen-ref]").forEach(el => { el.textContent = LensScreens.ref(el.getAttribute("data-screen-ref")); });
    document.addEventListener("mousedown", e => { if (!e.target.closest(".nav-menu")) this.closeMenus(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") this.closeMenus(); });
    // 위쪽 고정 줄 높이 → CSS 변수 (안쪽에서 고정하는 것들이 그 아래에 붙도록)
    const top = document.getElementById("appTop");
    const setH = () => document.documentElement.style.setProperty("--top-h", top.getBoundingClientRect().height + "px");
    if (window.ResizeObserver) new ResizeObserver(setH).observe(top);
    setH();
  },

  toggleMenu(group) {
    const box = LensUi.$('.nav-menu[data-group="' + group + '"] .nav-drop');
    const open = box.classList.contains("hidden");
    this.closeMenus();
    if (open) { box.classList.remove("hidden"); const f = box.querySelector("button"); if (f) f.focus(); }
  },
  closeMenus() { LensUi.$$(".nav-drop").forEach(d => d.classList.add("hidden")); },

  go(id) {
    const s = LensScreens.get(id);
    if (!s) return;
    this.current = id;
    this.closeMenus();
    LensUi.$$("#nav .tab[data-screen]").forEach(t => t.classList.toggle("active", t.getAttribute("data-screen") === id));
    LensUi.$$("#nav .nav-drop [data-screen]").forEach(t => t.classList.toggle("active", t.getAttribute("data-screen") === id));
    LensScreens.GROUPS.filter(g => g.id !== "work").forEach(g => {
      const btn = LensUi.$('.nav-grp[data-group="' + g.id + '"]');
      btn.classList.toggle("active", s.group === g.id);
      btn.querySelector(".nav-grp-label").textContent = g.label + (s.group === g.id ? " · " + s.label : "");
    });
    LensUi.$$(".pane").forEach(p => p.classList.toggle("active", p.id === "pane-" + id));
    window.scrollTo(0, 0);
    if (this.onShow) this.onShow(id, s);
  },

  // 배지: 화면 항목과 그 묶음 단추에 함께 (묶음 단추는 안쪽 배지가 하나라도 있으면 점 표시)
  badge(id, text, cls) {
    this.badges[id] = text ? { text, cls } : null;
    LensUi.$$('[data-badge="' + id + '"]').forEach(b => { b.textContent = text || ""; b.className = "badge" + (text && cls ? " " + cls : ""); });
    const s = LensScreens.get(id);
    if (!s || s.group === "work") return;
    const any = LensScreens.LIST.filter(x => x.group === s.group).map(x => this.badges[x.id]).find(Boolean);
    LensUi.$$('[data-badge-group="' + s.group + '"]').forEach(b => { b.textContent = any ? "●" : ""; b.className = "badge dot" + (any ? " " + any.cls : ""); });
  },

  setCurrent(name) {
    const b = document.getElementById("navCur");
    if (b) { b.textContent = name || "없음 — 고르기"; b.classList.toggle("attn", !name); }
  }
};

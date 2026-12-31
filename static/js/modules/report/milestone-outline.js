// =============================================================================
// 종합보고서(착수 · 중간 · 완료) 목차 구성 · 제목 · 설정 화면 — MilestoneDeck 에 붙임
// -----------------------------------------------------------------------------
//  OUTLINE: 보고 종류마다 국내 IT 구축사업 보고서 순서의 장(1. 사업 개요 …)과 절(1.1 …), 기본으로 켤 절(on)
//  저장: projectConfig.exportSettings.milestone = { type, theme, byType: { kickoff: { title, subtitle, sections } } }
//        sections 가 없으면 OUTLINE 의 기본 구성 · "toc" = 목차 장
//  CATALOG.kind: auto = 앱 자료로 채움 · part = 앱 자료 + 직접 작성 · manual = 직접 작성 (자리에 작성 예)
// =============================================================================
Object.assign(MilestoneDeck, {
  CATALOG: {
    overview: { l: "사업 개요 · 추진 체계", kind: "part" },
    scope: { l: "사업 범위", kind: "part" },
    kpi: { l: "기대효과 · 목표 KPI", lc: "KPI 달성 · 사업 성과", kind: "manual" },
    method: { l: "추진 전략 · 방법론", kind: "part" },
    asis: { l: "As-Is · To-Be 변화", kind: "manual" },
    org: { l: "추진 조직 · 역할과 책임(R&R)", kind: "part" },
    staffing: { l: "투입 인력 계획", lm: "투입 인력 현황 (계획 · 실적)", lc: "투입 인력 실적 (계획 대비)", kind: "auto", pm: true },
    roadmap: { l: "마스터 일정 · 마일스톤", kind: "auto" },
    progress: { l: "단계별 진척 · 기준선 대비 일정", kind: "auto" },
    dashboard: { l: "종합 현황 (Executive Summary)", kind: "auto" },
    subsys: { l: "서브시스템별 상세 현황", kind: "part" },
    mgmt: { l: "사업 관리 방안 (품질 · 위험 · 형상 · 보안)", kind: "manual" },
    comm: { l: "보고 · 회의 체계", kind: "part" },
    risk: { l: "지연 · 리스크 · 의사결정 요청", kind: "part" },
    reqvoc: { l: "요구사항 · VOC · 결함 현황", kind: "auto" },
    rtm: { l: "요구사항 추적 · 이행 현황", lc: "요구사항 이행 결과", kind: "auto" },
    change: { l: "변경 관리 (추가 요구사항)", kind: "auto" },
    deliv: { l: "산출물 현황", kind: "auto" },
    action: { l: "이슈 · Action Item 현황", kind: "auto" },
    quality: { l: "품질 점검 결과", kind: "manual" },
    test: { l: "테스트 결과 (단위 · 통합 · 인수)", kind: "auto" },
    check: { l: "성능 · 보안 · 데이터 이관 점검", kind: "manual" },
    edu: { l: "교육 · 운영 이관 계획", lm: "교육 · 운영 이관 준비", lc: "교육 · 운영 이관 실적", kind: "manual" },
    ops: { l: "운영 · 안정화 · 변화관리", kind: "part" },
    residual: { l: "잔여 이슈 · 하자보수 계획", kind: "part" },
    lessons: { l: "교훈 (Lessons Learned)", kind: "manual" },
    accept: { l: "검수 요청 · 승인 사항", kind: "part" },
    next: { l: "향후 일정 · 협조 요청", lc: "향후 계획 · 협조 요청", kind: "part" }
  },
  KIND_TEXT: { auto: "자동", part: "일부 작성", manual: "직접 작성" },

  // [장 이름, [[절, 기본 켬], …]] — 국내 IT 구축사업 착수 · 중간 · 완료보고 순서
  OUTLINE: {
    kickoff: [
      ["사업 개요", [["overview", 1], ["scope", 1], ["kpi", 1]]],
      ["추진 전략 및 방법론", [["method", 1], ["asis", 1]]],
      ["추진 조직 및 투입 인력", [["org", 1], ["staffing", 1]]],
      ["추진 일정", [["roadmap", 1], ["progress", 0]]],
      ["사업 관리 방안", [["mgmt", 0], ["comm", 1], ["risk", 1]]],
      ["교육 · 운영 이관 계획", [["edu", 1], ["ops", 0]]],
      ["참고 현황", [["dashboard", 0], ["reqvoc", 0], ["deliv", 0], ["subsys", 0]]],
      ["향후 일정 및 협조 요청", [["next", 1]]]
    ],
    midterm: [
      ["사업 개요", [["overview", 1], ["scope", 0], ["kpi", 0]]],
      ["추진 현황", [["dashboard", 1], ["progress", 1], ["roadmap", 1], ["subsys", 1]]],
      ["주요 수행 내용", [["method", 0], ["asis", 0], ["deliv", 1], ["quality", 0]]],
      ["요구사항 · 변경 관리", [["reqvoc", 1], ["rtm", 1], ["change", 1]]],
      ["이슈 · 위험 관리", [["risk", 1], ["action", 0]]],
      ["투입 인력", [["staffing", 1], ["org", 0]]],
      ["교육 · 운영 이관 준비", [["edu", 0], ["ops", 1], ["test", 0], ["check", 0]]],
      ["사업 관리", [["mgmt", 0], ["comm", 0], ["lessons", 0]]],
      ["향후 계획 및 협조 요청", [["next", 1]]]
    ],
    completion: [
      ["사업 개요", [["overview", 0], ["scope", 0]]],
      ["사업 수행 결과", [["dashboard", 1], ["roadmap", 1], ["progress", 1], ["subsys", 1]]],
      ["요구사항 이행 결과", [["reqvoc", 1], ["rtm", 1], ["change", 1]]],
      ["시험 · 점검 결과", [["test", 1], ["check", 1], ["quality", 1]]],
      ["산출물 · 투입 인력", [["deliv", 1], ["staffing", 1]]],
      ["교육 · 운영 이관 실적", [["edu", 1], ["ops", 1]]],
      ["사업 성과", [["kpi", 1], ["asis", 1]]],
      ["잔여 이슈 및 하자보수", [["residual", 1], ["risk", 0]]],
      ["사업 관리 · 교훈", [["method", 0], ["org", 0], ["mgmt", 0], ["comm", 0], ["lessons", 0]]],
      ["검수 요청 및 향후 계획", [["accept", 1], ["next", 1]]]
    ]
  },

  label(key, typeId) {
    const x = this.CATALOG[key] || { l: key };
    return (typeId === "completion" && x.lc) || (typeId === "midterm" && x.lm) || x.l;
  },
  // 투입 인력은 PM 이상만 (메뉴 권한과 같음)
  canSee(key) {
    return !(this.CATALOG[key] || {}).pm || AuthManager.canAccessTab(AuthManager.getCurrentRole(), "tab-staffing");
  },
  defaultSections(typeId) {
    const out = ["toc"];
    (this.OUTLINE[typeId] || []).forEach(([, items]) => items.forEach(([k, on]) => { if (on) out.push(k); }));
    return out;
  },
  _store() { return ((projectConfig.exportSettings || {}).milestone) || {}; },
  options(typeId) {
    const T = this.typeInfo(typeId), bt = (this._store().byType || {})[typeId] || {};
    const name = projectConfig.projectName || "프로젝트";
    return {
      title: String(bt.title || "").trim() || `${name} ${T.name}`,
      subtitle: String(bt.subtitle || "").trim() || T.sub,
      sections: Array.isArray(bt.sections) ? bt.sections.slice() : this.defaultSections(typeId),
      custom: Array.isArray(bt.sections)
    };
  },
  // 고른 절 → 장 · 절 번호 (빈 장은 뺌)
  outlinePlan(typeId, sections) {
    const on = new Set(sections || this.defaultSections(typeId));
    const chapters = [];
    (this.OUTLINE[typeId] || []).forEach(([name, items]) => {
      const picked = items.filter(([k]) => on.has(k) && this.canSee(k));
      if (!picked.length) return;
      const ci = chapters.length + 1;
      chapters.push({ no: ci, name, items: picked.map(([k], i) => ({ key: k, num: `${ci}.${i + 1}`, label: this.label(k, typeId) })) });
    });
    return { toc: on.has("toc"), chapters };
  },
  // 파일 이름: 쓸 수 없는 글자 · 이모지는 빼고 빈칸은 _
  safeName(s) { return TextUtil.cut(String(s || "report").replace(/[\\/:*?"<>|]+/g, " ").replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F]/gu, "").trim().replace(/\s+/g, "_"), 80) || "report"; },

  save(typeId, patch) {
    HomeScreenManager.ensureConfig();
    projectConfig.exportSettings = projectConfig.exportSettings || {};
    const m = projectConfig.exportSettings.milestone = Object.assign({}, this._store());
    if (typeId) { m.byType = Object.assign({}, m.byType || {}); m.byType[typeId] = Object.assign({}, m.byType[typeId] || {}, patch); }
    else Object.assign(m, patch);
    persistChanges();
  },

  // ---- 설정 화면 ([보고서 > 종합보고서]) ----
  cur() {
    const t = document.getElementById("msDeckType"), th = document.getElementById("msDeckTheme");
    return { type: t ? t.value : (this._store().type || "midterm"), theme: th ? th.value : this.themeInfo(this._store().theme).id };
  },
  onType() { this.save(null, { type: this.cur().type }); this.renderInfo(); },
  onTheme() { this.save(null, { theme: this.cur().theme }); this.renderInfo(); },
  onTitle(el) { this.save(this.cur().type, { [el.dataset.f]: String(el.value || "").trim() }); this.renderInfo(); },
  toggle(key, checked) {
    const t = this.cur().type, set = new Set(this.options(t).sections);
    if (checked) set.add(key); else set.delete(key);
    this.save(t, { sections: [...set] });
    this.renderInfo();
  },
  resetSections() {
    const t = this.cur().type;
    this.save(t, { sections: null });
    this.renderInfo();
    showToast(I18N.t("기본 구성으로 되돌렸습니다."));
  },
  downloadFromUI() { const s = this.cur(); return this.download(s.type, s.theme); },

  // 화면 그리기 (보고서 탭을 열 때 · 값이 바뀔 때)
  renderInfo() {
    const box = document.getElementById("msDeckOutline");
    if (!box) return;
    const st = this._store(), tEl = document.getElementById("msDeckType"), thEl = document.getElementById("msDeckTheme");
    if (tEl && st.type && tEl.value !== st.type && !tEl.dataset.ready) tEl.value = st.type;
    if (thEl && !thEl.dataset.ready) {   // 디자인 목록은 주간보고 PPT 와 같은 것 (ExecDeck.DESIGNS)
      thEl.innerHTML = this.THEMES.map(d => `<option value="${escapeAttr(d.id)}">${escapeHtml(d.name)}</option>`).join("");
      thEl.value = this.themeInfo(st.theme).id;
    }
    if (tEl) tEl.dataset.ready = "1";
    if (thEl) thEl.dataset.ready = "1";
    const { type, theme } = this.cur(), O = this.options(type), on = new Set(O.sections);
    // 제목 · 부제 (비우면 기본값 — 자리 글자로 보여 줌)
    const T = this.typeInfo(type), defTitle = `${projectConfig.projectName || "프로젝트"} ${T.name}`;
    const tb = (st.byType || {})[type] || {};
    const ti = document.getElementById("msTitle"), si = document.getElementById("msSubtitle");
    if (ti) { ti.value = tb.title || ""; ti.placeholder = defTitle; }
    if (si) { si.value = tb.subtitle || ""; si.placeholder = T.sub; }
    // 목차 구성: 장마다 절 체크
    const chk = (k, l, kind) => `<label class="ms-sec"><input type="checkbox"${on.has(k) ? " checked" : ""} data-change="MilestoneDeck.toggle" data-change-args="${UiEvents.args(k, "$checked")}">`
      + `<span class="ms-sec-l">${escapeHtml(I18N.t(l))}</span>${kind ? `<span class="ms-kind ms-kind-${kind}">${escapeHtml(I18N.t(this.KIND_TEXT[kind]))}</span>` : ""}</label>`;
    box.innerHTML = `<div class="ms-ch ms-ch-toc">${chk("toc", "목차", "")}</div>`
      + (this.OUTLINE[type] || []).map(([name, items], i) => {
        const vis = items.filter(([k]) => this.canSee(k));
        if (!vis.length) return "";
        return `<div class="ms-ch"><div class="ms-ch-h">${escapeHtml(I18N.t(name))}</div>${vis.map(([k]) => chk(k, this.label(k, type), this.CATALOG[k].kind)).join("")}</div>`;
      }).join("");
    // 만들어질 장 목록 (쪽 번호 포함)
    let deck = null;
    try { deck = this.build(type, theme, O); } catch (e) { console.error(e); }
    const list = document.getElementById("msDeckSlides"), info = document.getElementById("msDeckInfo");
    const plan = deck ? deck.meta.plan : this.outlinePlan(type, O.sections);
    const manualN = plan.chapters.reduce((a, ch) => a + ch.items.filter(it => this.CATALOG[it.key].kind === "manual").length, 0);
    if (info) info.innerHTML = `<div class="exec-report-line"><b>${escapeHtml(O.title)}</b> · ${escapeHtml(T.name)} · ${escapeHtml(this.themeInfo(theme).name)}</div>`
      + `<div class="exec-report-line">${escapeHtml(I18N.tf("총 {n}장 · 장 {c}개 · 직접 작성할 절 {m}개 · 기준일 {d}", { n: deck ? deck.slides.length : "-", c: plan.chapters.length, m: manualN, d: projectConfig.reportDate || DayUtil.today() }))}`
      + `${O.custom ? ` · <span class="u-c-primary">${escapeHtml(I18N.t("직접 고른 구성"))}</span>` : ""}</div>`;
    if (list) list.innerHTML = `<li><span class="ms-pg">1</span>${escapeHtml(I18N.t("표지"))}</li>`
      + (plan.toc ? `<li><span class="ms-pg">2</span>${escapeHtml(I18N.t("목차"))}</li>` : "")
      + plan.chapters.map(ch => `<li class="ms-li-ch">${ch.no}. ${escapeHtml(I18N.t(ch.name))}</li>`
        + ch.items.map(it => `<li><span class="ms-pg">${it.page || ""}</span>${it.num} ${escapeHtml(I18N.t(it.label))}</li>`).join("")).join("");
    if (I18N.translateTree) I18N.translateTree(box);
  }
});

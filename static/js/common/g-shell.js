// =============================================================================
// [Project Mgmt Standard v1.0.1] 화면 틀 (B2 레이아웃, G 에서 이름 변경 — 내부 이름 GShell·g-edition 은 호환을 위해 유지)
// -----------------------------------------------------------------------------
//  - 2단 메뉴: 업무 묶음 4개 + 선택한 묶음의 하위 메뉴 (위쪽 메뉴가 가로로 넘치지 않음)
//  - ⚙ 관리 메뉴: 기준정보 · 스마트 병합 · 시스템 설정 · 프로젝트 관리 · 법적 고지 (권한 없으면 숨김)
//  - 작업자 메뉴: 테마 3종 · 메뉴 위치(위쪽/왼쪽, 선택 설정) · 화면 밀도 · 언어 · 암호 · 잠금
//  - 검색 (Ctrl+K): 화면 · WBS · 요구사항 · VOC · 작업자
//  - 즐겨찾기: 자주 쓰는 화면 최대 3개를 메뉴 줄에 고정
//  ※ 기존 탭 버튼(.tab-bar)은 권한 판정·호환을 위해 숨긴 채 유지하고, 화면 전환은 기존 switchTab 을 사용
// =============================================================================
var GShell = {
  // 판에 없는 화면(예: SimpleL 의 산출물 · 게시판 · Admin)은 화면 칸이 없거나 EDITION_TABS 로 빠짐 (allowed)
  GROUPS: [
    { key: "mw", label: "내 업무", icon: "🙋", tabs: ["tab-mywork"] },
    { key: "ov", label: "현황", icon: "📊", tabs: ["tab-progress-v2", "tab-matrix", "tab-ops-v2"] },
    { key: "sc", label: "일정", icon: "🗓️", tabs: ["tab-wbs", "tab-dep", "tab-gantt"] },
    { key: "rq", label: "요구관리", icon: "📌", tabs: ["tab-req", "tab-voc", "tab-deliverables"] },
    { key: "df", label: "테스트·패치", icon: "🐞", tabs: ["tab-defects", "tab-patch"] },
    { key: "mr", label: "회의·보고", icon: "📝", tabs: ["tab-meeting", "tab-weekly-report", "tab-notices"] },
    // 프로젝트 설정 · 투입 인력 · 자료 관리 = PM · 관리자, Admin = 관리자만 (권한은 allowed → AuthManager.TAB_POLICY)
    { key: "ad", label: "관리", icon: "⚙️", tabs: ["tab-master", "tab-staffing", "tab-merge", "tab-config"] }
  ],
  ADMIN_TABS: ["tab-master", "tab-staffing", "tab-merge", "tab-config"],
  EDITION_TABS: {},   // 화면 칸은 있지만 그 판에서만 메뉴에 보이는 화면 { tabId: "WORKGROUP" } (지금은 없음)
  LABELS: {
    "tab-mywork": "내 업무",
    "tab-progress-v2": "진척 현황", "tab-ops-v2": "지연·이슈", "tab-matrix": "단계별 진척",
    "tab-wbs": "WBS", "tab-dep": "외부 의존", "tab-gantt": "간트",
    "tab-req": "요구사항", "tab-voc": "VOC", "tab-deliverables": "산출물", "tab-defects": "결함", "tab-patch": "패치",
    "tab-meeting": "회의", "tab-weekly-report": "보고서", "tab-notices": "게시판",
    "tab-master": "프로젝트 설정", "tab-staffing": "투입 인력", "tab-config": "Admin", "tab-merge": "자료 관리"
  },
  ICONS: {
    "tab-mywork": "🙋", "tab-progress-v2": "📈", "tab-ops-v2": "🚨", "tab-matrix": "📋", "tab-wbs": "📋", "tab-dep": "🔗", "tab-gantt": "🗓️",
    "tab-req": "📌", "tab-voc": "💬", "tab-deliverables": "📦", "tab-defects": "🐞", "tab-patch": "🚀", "tab-weekly-report": "📝", "tab-meeting": "📅", "tab-notices": "📢",
    "tab-master": "🗂️", "tab-staffing": "👥", "tab-merge": "🗄️", "tab-config": "⚙️"
  },
  KEY_LAST: "IOSTAR_G_LAST_TAB_",
  KEY_FAV: "IOSTAR_G_FAVORITES",
  MAX_FAV: 3,
  current: "tab-progress-v2",

  init() {
    if (this._ready) return;
    this._ready = true;
    document.body.classList.add("g-edition");
    // 메뉴 위치는 위쪽/왼쪽 2가지만 사용 (이전 레이아웃 값은 위쪽 메뉴로)
    const layout = document.body.getAttribute("data-layout");
    if (layout !== "top-nav" && layout !== "sidebar-left" && typeof LayoutManager !== "undefined") LayoutManager.setLayout("top-nav", false);
    const theme = document.body.getAttribute("data-theme");
    if (typeof normalizeTheme === "function" && normalizeTheme(theme) !== theme) document.body.setAttribute("data-theme", normalizeTheme(theme));
    this.renderNav();
    this.renderAdmin();
    this.syncSettings();
    // 화면 전환 감지 (기존 activateTab 이 .tab-pane.active 를 바꾸면 메뉴 표시 갱신)
    const panes = document.querySelectorAll(".tab-pane");
    const mo = new MutationObserver(() => {
      const a = document.querySelector(".tab-pane.active");
      if (a && a.id !== this.current) this.sync(a.id);
    });
    panes.forEach(p => mo.observe(p, { attributes: true, attributeFilter: ["class"] }));
    // 권한별 탭 숨김(기존 탭 버튼의 표시 여부)이 바뀌면 메뉴 다시 그림
    const bar = document.querySelector(".tab-bar");
    if (bar) new MutationObserver(() => this.refresh()).observe(bar, { attributes: true, subtree: true, attributeFilter: ["style", "class"] });
    document.addEventListener("click", e => {
      if (!e.target.closest(".g-menu-wrap")) this.closeMenus();
    });
    document.addEventListener("keydown", e => this.onKey(e));
    const a = document.querySelector(".tab-pane.active");
    this.sync(a && a.id !== "tab-home" && a.id !== "tab-dashboard" ? a.id : "tab-progress-v2");
  },

  // ---- 권한: 기존 탭 버튼이 보이는 화면만 메뉴에 표시 ----
  //  탭 단추는 처음 한 번만 찾아 둠 — 메뉴를 그릴 때마다 화면 탭 수만큼 불리는데, 문서 전체를 훑으면
  //  WBS · Gantt 가 큰 프로젝트(요소 십만 개 이상)에서 가벼운 화면으로 옮길 때도 1초 가까이 걸림
  _btn(tabId) {
    if (!this._tabBtns || !this._tabBtns.length || !this._tabBtns[0].isConnected) {
      const bar = document.querySelector(".tab-bar");
      this._tabBtns = bar ? Array.prototype.slice.call(bar.getElementsByClassName("tab-btn")) : [];
    }
    return this._tabBtns.find(b =>
      tabId === "tab-notices" ? b.getAttribute("data-click") === "NoticeCommManager.goToNotice" : (b.getAttribute("data-click-args") || "").indexOf(`"${tabId}"`) !== -1);
  },
  // 권한 없는 관리 화면(기준정보·시스템 설정)은 메뉴에서 숨김 (B2) — 다른 계정이 필요하면 [잠금 / 계정 전환]
  allowed(tabId) {
    if (!document.getElementById(tabId)) return false;
    if (typeof ReportView !== "undefined" && !ReportView.allows(tabId)) return false;   // 보고용 HTML 의 보기 화면
    const ed = this.EDITION_TABS[tabId];
    if (ed && (typeof APP_CONFIG === "undefined" || String(APP_CONFIG.edition).toUpperCase() !== ed)) return false;
    if (typeof AuthManager !== "undefined" && AuthManager.TAB_POLICY[tabId] && !AuthManager.canAccessTab(AuthManager.getCurrentRole(), tabId)) return false;
    if (tabId === "tab-staffing" && !Permission.staffView()) return false;   // 조회는 담당 전체(경영진)일 때만
    const b = this._btn(tabId);
    return !b || b.style.display !== "none";
  },
  label(tabId) { return this.LABELS[tabId] || tabId; },
  groupOf(tabId) { return this.GROUPS.find(g => g.tabs.indexOf(tabId) !== -1) || null; },

  go(tabId) {
    if (!tabId) return;
    this.closeMenus();
    if (tabId === "tab-notices" && typeof NoticeCommManager !== "undefined") NoticeCommManager.goToNotice();
    else switchTab(tabId);
  },
  goGroup(key) {
    const g = this.GROUPS.find(x => x.key === key);
    if (!g) return;
    let last = "";
    try { last = AppStore.getItem(this.KEY_LAST + key) || ""; } catch (e) {}
    const target = (last && g.tabs.indexOf(last) !== -1 && this.allowed(last)) ? last : g.tabs.find(t => this.allowed(t));
    this.go(target);
  },

  // ---- 메뉴 줄 ----
  renderNav() {
    const nav = document.getElementById("gNav");
    if (!nav) return;
    const cur = this.current;
    const curGroup = this.groupOf(cur);
    const groups = this.GROUPS.filter(g => g.tabs.some(t => this.allowed(t)));
    const favs = this.favorites().filter(t => this.allowed(t));
    const btn = (tabId, cls) => `<button type="button" class="${cls}${tabId === cur ? " active" : ""}" data-tab="${tabId}" data-click="GShell.go" data-click-args="${UiEvents.args(tabId)}"${tabId === cur ? ' aria-current="page"' : ""}><span class="g-ico">${this.ICONS[tabId] || ""}</span>${escapeHtml(this.label(tabId))}</button>`;
    // 위쪽 메뉴: 묶음 + 선택 묶음의 하위 메뉴 / 왼쪽 메뉴: 모든 묶음과 하위 메뉴를 세로로
    // 1단 메뉴(묶음)는 상자형 버튼, 2단 메뉴(하위 화면)는 › 뒤 옅은 띠 위의 밑줄 탭으로 구분
    const subTabs = curGroup ? curGroup.tabs.filter(t => this.allowed(t)) : [];
    const top = `
      <div class="g-groups" role="tablist" aria-label="업무 묶음">${groups.map(g => {
        const on = curGroup && curGroup.key === g.key;
        const n = g.tabs.filter(t => this.allowed(t)).length;
        return `<button type="button" class="g-group${on ? " active" : ""}" role="tab" aria-selected="${on ? "true" : "false"}" data-group="${g.key}" data-click="GShell.goGroup" data-click-args="${UiEvents.args(g.key)}"><span class="g-gico">${g.icon || ""}</span>${escapeHtml(g.label)}<span class="g-group-count">${n}</span></button>`;
      }).join("")}</div>
      <span class="g-crumb" aria-hidden="true">›</span>
      <div class="g-subs">${curGroup ? `<span class="g-sub-label">${escapeHtml(curGroup.label)}</span>` + subTabs.map(t => btn(t, "g-sub")).join("") : `<span class="g-sub-title">${this.ICONS[cur] || ""} ${escapeHtml(this.label(cur))}</span>`}
        <button type="button" class="g-pin${favs.indexOf(cur) !== -1 ? " on" : ""}" data-click="GShell.toggleFavorite" title="현재 화면 즐겨찾기 (최대 ${this.MAX_FAV}개)">${favs.indexOf(cur) !== -1 ? "★" : "☆"}</button>
      </div>
      <div class="g-favs">${favs.length ? `<span class="g-fav-label">★ 즐겨찾기</span>` + favs.map(t => btn(t, "g-fav")).join("") : ""}</div>`;
    const side = `
      ${groups.map(g => `<div class="g-side-group${curGroup && curGroup.key === g.key ? " cur" : ""}"><div class="g-side-title"><span>${g.icon || ""}</span>${escapeHtml(g.label)}</div>${g.tabs.filter(t => this.allowed(t)).map(t => btn(t, "g-side-item")).join("")}</div>`).join("")}
`;
    nav.innerHTML = `<div class="g-nav-top">${top}</div><div class="g-nav-side">${side}</div>`;
    if (typeof MenuBadges !== "undefined") MenuBadges.apply(nav); // [Neo 2.1] 메뉴 건수 배지 · 왼쪽 메뉴 접기
    if (typeof I18N !== "undefined") I18N.translateTree(nav);
  },

  renderAdmin() {
    const box = document.getElementById("gAdminItems");
    if (!box) return;
    const items = this.ADMIN_TABS.filter(t => this.allowed(t)).map(t =>
      `<button type="button" class="g-menu-item" data-click="GShell.go" data-click-args="${UiEvents.args(t)}">${this.ICONS[t]} ${escapeHtml(this.label(t))}</button>`);
    box.innerHTML = items.join("");
    if (typeof I18N !== "undefined") I18N.translateTree(box);
  },

  refresh() {
    if (this._refreshTimer) return;
    this._refreshTimer = setTimeout(() => {
      this._refreshTimer = null;
      this.renderNav();
      this.renderAdmin();
    }, 30);
  },

  sync(tabId) {
    this.current = tabId;
    const g = this.groupOf(tabId);
    if (g) { try { AppStore.setItem(this.KEY_LAST + g.key, tabId); } catch (e) {} }
    this.renderNav();
  },

  // ---- 즐겨찾기 ----
  favorites() {
    try { return (JSON.parse(AppStore.getItem(this.KEY_FAV) || "[]") || []).filter(t => this.LABELS[t]); } catch (e) { return []; }
  },
  toggleFavorite() {
    let favs = this.favorites();
    const t = this.current;
    if (favs.indexOf(t) !== -1) favs = favs.filter(x => x !== t);
    else {
      if (favs.length >= this.MAX_FAV) favs.shift();
      favs.push(t);
    }
    try { AppStore.setItem(this.KEY_FAV, JSON.stringify(favs)); } catch (e) {}
    this.renderNav();
  },

  // ---- 펼침 메뉴 ----
  toggleMenu(id) {
    const m = document.getElementById(id);
    if (!m) return;
    const open = m.hidden;
    this.closeMenus();
    m.hidden = !open;
    if (open) {
      this.syncSettings();
      if (id === "gAdminMenu") this.renderAdmin();
      if (typeof I18N !== "undefined") I18N.translateTree(m);
    }
  },
  closeMenus() {
    document.querySelectorAll(".g-menu").forEach(m => { m.hidden = true; });
  },

  syncSettings() {
    const set = (id, v) => { const el = document.getElementById(id); if (el && v) el.value = v; };
    set("themeSelector", document.body.getAttribute("data-theme"));
    set("headerLayoutSelector", document.body.getAttribute("data-layout"));
    set("gDensitySelect", document.body.getAttribute("data-density") === "compact" ? "compact" : "standard");
    set("gLangSelect", typeof I18N !== "undefined" ? I18N.lang : "ko");
    if (typeof UiScale !== "undefined") UiScale.sync();
  },

  // 언어: 화면에 바로 적용하고 선택한 작업자 설정으로 저장
  setLanguage(lang) {
    const l = lang === "en" ? "en" : "ko";
    if (typeof I18N !== "undefined") I18N.setLanguage(l);
    const u = AuthManager.getCurrentUser();
    if (u && u.empNo && typeof AuthManager._rememberUserLang === "function") AuthManager._rememberUserLang(u.empNo, l);
    this.renderNav();
    this.renderAdmin();
  },

  goPassword() {
    this.closeMenus();
    if (typeof AuthManager !== "undefined" && typeof AuthManager.showPwdChange === "function") {
      const u = AuthManager.getCurrentUser ? AuthManager.getCurrentUser() : null;
      const loginEmp = document.getElementById("inputSecurityEmpNo");
      if (loginEmp && u && u.empNo) loginEmp.value = u.empNo;
      AuthManager.showPwdChange(true, false);
      const pcEmp = document.getElementById("pcEmpNo");
      if (pcEmp && AuthManager.sessionAuthenticated && u && u.empNo) {
        pcEmp.value = u.empNo;
        pcEmp.readOnly = true;
      }
      if (typeof AuthManager._overlay === "function") AuthManager._overlay(true);
      const backBtn = document.querySelector('#pwdChangeFormPane [data-btn="cancel"]');
      if (backBtn && AuthManager.sessionAuthenticated) {
        backBtn.textContent = "닫기";
        backBtn.onclick = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          backBtn.textContent = "← 돌아가기";
          backBtn.onclick = null;
          if (pcEmp) pcEmp.readOnly = false;
          AuthManager._overlay(false);
        };
      }
    }
  },

  // ---- 키보드 ----
  onKey(e) {
    const k = (e.key || "").toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "k") { e.preventDefault(); this.openPalette(); return; }
    if ((e.ctrlKey || e.metaKey) && k === "s") {
      e.preventDefault();
      if (typeof SyncManager !== "undefined") SyncManager.save(null, { notify: true, forceFile: true });
      return;
    }
    if (k === "escape") { this.closeMenus(); this.closePalette(); }
  },

  // ---- 검색 (Ctrl+K) ----
  _palette() {
    let p = document.getElementById("gPalette");
    if (p) return p;
    p = document.createElement("div");
    p.id = "gPalette";
    p.className = "g-palette-overlay";
    p.hidden = true;
    p.innerHTML = `
      <div class="g-palette" role="dialog" aria-label="검색">
        <input type="text" id="gPaletteInput" placeholder="화면 이름, WBS ID·Task명, 요구사항·VOC 번호, 멤버 이름으로 검색" autocomplete="off"
          data-input="GShell.searchPalette" data-input-args='["$value"]' data-keydown="GShell.paletteKey" data-keydown-args='["$event"]'>
        <div class="g-palette-list" id="gPaletteList"></div>
        <div class="g-palette-hint">↑↓ 이동 · Enter 열기 · Esc 닫기</div>
      </div>`;
    p.addEventListener("click", e => { if (e.target === p) this.closePalette(); });
    document.body.appendChild(p);
    if (typeof I18N !== "undefined") I18N.translateTree(p);
    return p;
  },
  openPalette() {
    this.closeMenus();
    const p = this._palette();
    p.hidden = false;
    const inp = document.getElementById("gPaletteInput");
    inp.value = "";
    this.searchPalette("");
    setTimeout(() => inp.focus(), 30);
  },
  closePalette() {
    const p = document.getElementById("gPalette");
    if (p) p.hidden = true;
  },

  _items() {
    const items = [];
    const screens = Array.from(new Set(this.GROUPS.reduce((a, g) => a.concat(g.tabs), [])));
    screens.filter(t => this.allowed(t)).forEach(t => items.push({ kind: "화면", text: this.label(t), sub: "", act: () => this.go(t) }));
    if (typeof WorkFile !== "undefined") items.push({ kind: "관리", text: "작업 폴더 연결 · 바꾸기", sub: "", act: () => WorkFile.connect() });
    if (typeof ProjectManager !== "undefined" && ProjectManager.canCreate()) items.push({ kind: "관리", text: "신규 · 샘플 프로젝트 추가", sub: "", act: () => ProjectManager.openCreateWizard() });
    if (typeof MailReport !== "undefined") items.push({ kind: "보고", text: "주간보고 메일 본문 생성 · 복사", sub: "", act: () => MailReport.open() });
    if (typeof MilestoneDeck !== "undefined") items.push({ kind: "보고", text: "공식 종합보고서 (착수 · 중간 · 완료 16:9 PPT)", sub: "", act: () => { this.go("tab-weekly-report"); setTimeout(() => { try { ReportTabs.show("milestone"); } catch (e) {} }, 120); } });
    items.push({ kind: "관리", text: "법적 고지", sub: "", act: () => LegalNotice.open() });
    // 기록: ID · 이름(제목) · 담당(담당자 · 요청자 · 작성자) — 고르면 그 화면의 그 행으로 (보이는 부분만 그리는 목록도 VList 가 그 자리로)
    const who = r => [r.owner, r.manager, r.requester, r.assignee].filter(Boolean).join(" ");
    const rec = (kind, list, title, tab, key) => (Array.isArray(list) ? list : []).forEach(r => r && items.push({ kind, text: `${r.id || ""} ${title(r) || ""}`.trim(), sub: [r.system, who(r)].filter(Boolean).join(" · "), act: () => tab === "tab-wbs" ? this.revealWbs(r.id) : this.reveal(tab, key ? key(r) : r.id) }));
    rec("WBS", typeof wbsData !== "undefined" && wbsData, t => t.name, "tab-wbs");
    rec("요구사항", typeof reqMasterData !== "undefined" && reqMasterData, r => r.name, "tab-req");
    rec("VOC", typeof vocData !== "undefined" && vocData, v => v.title, "tab-voc");
    rec("결함", typeof defectData !== "undefined" && defectData, d => d.title, "tab-defects");
    rec("산출물", typeof deliverablesData !== "undefined" && deliverablesData, d => d.name, "tab-deliverables", d => d._uid || deliverablesData.indexOf(d));
    rec("패치", typeof patchData !== "undefined" && patchData, x => x.content, "tab-patch");
    rec("외부 의존", typeof dependencyData !== "undefined" && dependencyData, x => x.title, "tab-dep");
    (typeof projectUsers !== "undefined" ? projectUsers : []).forEach(u => items.push({ kind: "멤버", text: `${u.name || ""} (${u.empNo})`, sub: u.dept || "", act: () => { this.go("tab-master"); setTimeout(() => { try { MasterSubTabs.show("users"); } catch (e) {} this.reveal(null, u.empNo); }, 200); } }));
    return items;
  },
  searchPalette(q) {
    const list = document.getElementById("gPaletteList");
    if (!list) return;
    const query = String(q || "").trim().toLowerCase();
    const all = this._items();
    const found = (query ? all.filter(i => (i.text + " " + i.sub + " " + i.kind).toLowerCase().indexOf(query) !== -1) : all.filter(i => i.kind === "화면" || i.kind === "관리")).slice(0, 40);
    this._found = found;
    this._sel = 0;
    list.innerHTML = found.length
      ? found.map((i, n) => `<button type="button" class="g-palette-item${n === 0 ? " sel" : ""}" data-click="GShell.pickPalette" data-click-args="${UiEvents.args(n)}"><span class="g-kind">${escapeHtml(i.kind)}</span><span class="g-text">${escapeHtml(i.text)}</span><span class="g-subtext">${escapeHtml(i.sub)}</span></button>`).join("")
      : `<div class="g-palette-empty">검색 결과가 없습니다.</div>`;
    if (typeof I18N !== "undefined") I18N.translateTree(list);
  },
  paletteKey(e) {
    const items = document.querySelectorAll("#gPaletteList .g-palette-item");
    if (!items.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      this._sel = (this._sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items.forEach((el, n) => el.classList.toggle("sel", n === this._sel));
      items[this._sel].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      this.pickPalette(this._sel || 0);
    }
  },
  pickPalette(n) {
    const it = (this._found || [])[n];
    this.closePalette();
    if (it) it.act();
  },
  // 해당 화면으로 이동한 뒤 글자가 들어 있는 행을 찾아 강조
  // WBS Task 로 가기 — 줄이 많아 보이는 줄만 그릴 때(WbsVirtual)는 그려지지 않은 줄이라 표에서 찾을 수 없으므로 자료 순서로 그 자리까지 스크롤해 그린 뒤 표시
  revealWbs(id) {
    this.go("tab-wbs");
    setTimeout(() => {
      const virt = WbsVirtual.reveal(id);
      requestAnimationFrame(() => {
        const row = document.querySelector(`#wbsTableBody tr[data-wbs-id="${CSS.escape(String(id))}"]`);
        if (!row) return;
        if (!virt) row.scrollIntoView({ behavior: "smooth", block: "center" });
        row.classList.add("g-flash");
        setTimeout(() => row.classList.remove("g-flash"), 2200);
      });
    }, 350);
  },
  reveal(tabId, text) {
    if (tabId) this.go(tabId);
    setTimeout(() => {
      if (text && VList.revealKey(tabId || this.current, text)) return;   // 공통 목록: 화면 밖 행도 그 자리로 (행 열쇠 = ID)
      const pane = document.querySelector(".tab-pane.active");
      if (!pane || !text) return;
      const rows = pane.querySelectorAll("tr");
      const t = String(text);
      const row = Array.prototype.find.call(rows, r => r.textContent.indexOf(t) !== -1 ||
        Array.prototype.some.call(r.querySelectorAll("input"), i => i.value === t));
      if (row) {
        row.scrollIntoView({ behavior: "smooth", block: "center" });
        row.classList.add("g-flash");
        setTimeout(() => row.classList.remove("g-flash"), 2200);
      }
    }, 350);
  }
};

window.GShell = GShell;

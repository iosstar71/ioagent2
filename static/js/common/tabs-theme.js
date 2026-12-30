// [Project Mgmt] 탭 이동 · 화면 테마
// 탭 화면 활성화 (권한 검사는 AuthManager.installTabGuards 에서 단일 래핑)
// ※ 탭 이동 시 화면의 미저장 변경 데이터는 메모리에 그대로 유지됩니다.
// 화면 틀(탭 화면 · 탭 단추)은 처음 한 번만 찾아 둠 — 문서 전체를 훑으면 큰 WBS · Gantt 가 있을 때 화면 전환마다 느려짐
var TabDom = {
  _get(k, find) { const l = this[k]; if (l && l.length && l[0].isConnected) return l; return (this[k] = Array.prototype.slice.call(find())); },
  panes() { return this._get("_panes", () => document.querySelectorAll(".tab-pane")); },
  btns() { return this._get("_btns", () => { const bar = document.querySelector(".tab-bar"); return bar ? bar.getElementsByClassName("tab-btn") : []; }); }
};

function activateTab(tabId) {
  // 회의록·주간보고 화면에서 다른 탭으로 나갈 때만 미저장 확인 (다른 탭 사이 이동은 확인하지 않음)
  const leaving = (document.querySelector(".tab-pane.active") || {}).id;
  if (leaving !== tabId) {
    if (leaving === "tab-meeting" && !MeetingManager.confirmLeave(() => activateTab(tabId))) return;
    if (leaving === "tab-weekly-report" && !WeeklyReportManager.confirmLeave(() => activateTab(tabId))) return;
  }

  TabDom.panes().forEach(p => p.classList.remove("active"));
  TabDom.btns().forEach(b => {
    const oc = UiEvents.describe(b);
    b.classList.toggle("active", oc.includes(`'${tabId}'`) || oc.includes(`"${tabId}"`));
  });
  const pane = document.getElementById(tabId);
  if (pane) pane.classList.add("active");
  if (GShell.sync && GShell.current !== tabId) GShell.sync(tabId);

  ScreenRender.onShow(tabId);
  SyncUI.refreshIndicators();
}

// =============================================================================
// 화면 그리기 표 — 탭을 열 때와 자료가 바뀌었을 때(MasterSyncEngine.syncAll) 같은 함수를 씀
//  자료가 바뀌면 보이는 화면만 다시 그리고, 다른 화면은 열 때 그린다 (화면을 더하면 여기 한 줄)
// =============================================================================
var ScreenRender = {
  MAP: {
    "tab-mywork": () => MyWork.render(),
    "tab-dashboard": () => {
      updateAllSubsystemFilterDropdowns();
      renderDashboard();
      setTimeout(() => {
        DashboardChart.renderSCurve("scurveCanvas", wbsData, projectConfig.reportDate, WeekFmt.wsd(), "ALL");
      }, 60);
    },
    "tab-progress-v2": () => { SimpleDashboardV2.renderProgress(); },
    "tab-ops-v2": () => { SimpleDashboardV2.renderOps(); },
    "tab-matrix": () => renderPhaseMatrix(),
    "tab-gantt": () => renderGantt(),
    "tab-wbs": () => renderWbsTable(),
    "tab-req": () => ReqList.render(),
    "tab-voc": () => VocList.render(),
    // 산출물 · 게시판은 Workgroup 에만 있는 화면
    "tab-deliverables": () => { DelivList.render(); },
    "tab-notices": () => { NoticeCommManager.renderAll(); },
    "tab-defects": () => { DefectList.render(); },
    "tab-patch": () => { PatchList.render(); },
    "tab-dep": () => DepList.render(),
    "tab-weekly-report": () => {
      WeeklyReportManager.init();
      if (ReportTabs.cur === "deck") ReportTabs.renderDeck();
    },
    "tab-meeting": () => MeetingManager.init(),
    "tab-staffing": () => StaffList.render(),
    "tab-merge": () => {
      if (BackupHistoryManager.syncAutoDownloadBox) BackupHistoryManager.syncAutoDownloadBox();
      BackupPane.syncTab();
      SubTabs.restore("merge", "merge");
      updateAllSubsystemFilterDropdowns();
      ["populateSourceSubsystems", "populateTargetSubsystems"].forEach(m => { if (typeof SmartMergeCenter[m] === "function") SmartMergeCenter[m](); });
      onDomainFilterChanged("workDataDomainSelect", "workDataSubsysSelect");
      onDomainFilterChanged("mergeSourceDomainSelect", "mergeSourceSubsysSelect");
      onDomainFilterChanged("mergeTargetDomainSelect", "mergeTargetSubsysSelect");
      BackupHistoryManager.renderBackupHistoryTable();
      if (StorageManager.updateUsageInfo) StorageManager.updateUsageInfo();
    },
    "tab-master": () => {
      renderProjectTitles();
      renderDomainChips();
      renderCustomSdlcCards();
      renderIdPrefixSettings();
      BaselineUI.render();
      renderSubsystemsMetaTable();
      if (ReqPhaseManager.renderTable) ReqPhaseManager.renderTable();
      renderStandardDeliverablesMetaTable();
      renderHolidays();
      MemberList.render();
      if (ProjectManager.renderPanels) ProjectManager.renderPanels();
      MasterSubTabs.restore();
      SecFold.refreshMasterBriefs();
    },
    "tab-config": () => {
      SystemTitle.fill();
      SignupSetting.fill();
      StorageManager.updateUsageInfo();
      DbConnector.renderConfigForm();
      HomeScreenManager.syncConfigUi();
      NoticeCommManager.renderSettingsChannelTable();
      SubTabs.restore("config", "users");
      if (ProjectManager.renderPanels) ProjectManager.renderPanels();
      ProjectData.renderConfigTarget();
      document.querySelectorAll(".lbl-current-project-name").forEach(el => { el.textContent = (ProjectContext.info() || {}).name || projectConfig.projectName || ProjectContext.current; });
    }
  },
  // 표가 큰 화면은 자료가 바뀌었을 때만 열 때 다시 그림 (스크롤 위치 유지). 나머지는 열 때마다 그림
  ONLY_WHEN_STALE: ["tab-wbs", "tab-req", "tab-voc", "tab-deliverables"],
  // 테마를 바꾸면 다시 그리는 화면 (캔버스 차트 · Gantt 처럼 색을 JS 로 칠함) — 보일 때만
  THEME_REDRAW: ["tab-dashboard", "tab-gantt", "tab-progress-v2", "tab-ops-v2"],
  _stale: new Set(["tab-wbs", "tab-req", "tab-voc", "tab-deliverables"]),
  current() { return (document.querySelector(".tab-pane.active") || {}).id; },
  render(tabId) {
    const f = this.MAP[tabId]; if (!f) return;
    this._stale.delete(tabId); f();
  },
  // 탭을 열 때
  onShow(tabId) {
    if (this.ONLY_WHEN_STALE.indexOf(tabId) !== -1 && !this._stale.has(tabId)) return;
    this.render(tabId);
  },
  // 자료가 바뀌었을 때: 보이는 화면만 다시 그리고, 다른 화면은 열 때 그림
  refreshVisible() {
    const cur = this.current();
    Object.keys(this.MAP).forEach(t => { if (t !== cur) this._stale.add(t); });
    this.render(cur);
  }
};
window.ScreenRender = ScreenRender;

function switchTab(tabId) {
  activateTab(tabId);
}

// =============================================================================
// 테마 등록부 — 테마 목록은 여기 한 곳에만 둔다 (머리말 견본 버튼 · 설정 화면 선택 상자는 이 목록으로 그림)
//  테마를 더하려면: ① 아래 THEMES 에 한 줄 ② themes.css 에 [data-theme="값"] 색 블록과 components.css 에 견본 색(.g-swatch[data-theme-pick="값"] i)
//  id 는 저장 값 — 제품군 표준 light · dark · pop (Cost 와 같은 이름, Pop 은 SimpleL 계열만). lightHeader = 밝은 머리말 → 무채색 로고
// =============================================================================
var THEMES = [
  { id: "light", name: "Slate", note: "밝은 기본", lightHeader: true },
  { id: "dark", name: "Obsidian", note: "어두운 화면" },
  { id: "pop", name: "Pop", note: "팝아트" }
];
// 예전 버전에서 쓰던 값 → 지금 테마 (목록에 없는 모르는 값은 기본 테마)
var THEME_ALIASES = {
  "urban-slate": "light", electric: "pop",
  obsidian: "dark", graphite: "dark", "cyber-neon": "dark", charcoal: "dark",
  brown: "light", navy: "light", classic: "light", ocean: "light", purple: "light",
  "nordic-sage": "light", green: "light", emerald: "light", forest: "light", sage: "light", matte: "light", slate: "light",
  sepia: "light", mocha: "light"
};
const STANDARD_THEMES = THEMES.map(t => t.id);
function defaultTheme() {
  const t = APP_CONFIG.defaultTheme;
  if (STANDARD_THEMES.indexOf(t) !== -1) return t;
  return THEME_ALIASES[t] || STANDARD_THEMES[0];
}
function normalizeTheme(theme) {
  if (STANDARD_THEMES.indexOf(theme) !== -1) return theme;
  return THEME_ALIASES[theme] || defaultTheme();
}
// 견본 버튼 · 선택 상자를 등록부로 그림 (index.html 에는 빈 자리만)
var ThemePickers = {
  label(t) { return `${t.name} (${t.note})`; },
  render() {
    document.querySelectorAll("[data-theme-swatches]").forEach(box => {
      box.innerHTML = THEMES.map(t => `<button type="button" class="g-swatch" data-theme-pick="${t.id}" data-click="UiScale.pickTheme" data-click-args='["${t.id}"]' title="${t.note}"><i></i>${t.name}</button>`).join("");
    });
    document.querySelectorAll("select[data-theme-select]").forEach(sel => {
      const keep = sel.value;
      sel.innerHTML = THEMES.map(t => `<option value="${t.id}">${this.label(t)}</option>`).join("");
      if (keep && STANDARD_THEMES.indexOf(keep) !== -1) sel.value = keep;
    });
  }
};
ThemePickers.render();

function changeTheme(theme) {
  theme = normalizeTheme(theme);
  // 테마는 프로젝트별 (projectConfig.uiTheme)
  projectConfig.uiTheme = theme;
  ThemeScope.apply();
  const sel2 = document.getElementById("cfgThemeSelect");
  if (sel2 && sel2.value !== theme) sel2.value = theme;
  LayoutManager.syncThemeSelect();
  // 색을 JS 로 칠하는 화면(차트 · Gantt · 달력)은 보이는 것만 다시 그림 — 숨은 화면은 열 때 그려짐.
  //  숨은 Gantt 까지 그리면 큰 프로젝트에서 테마 단추가 몇 초 멈춤
  const cur = ScreenRender.current();
  if (cur === "tab-meeting") MeetingManager.renderCalendar();
  else if (ScreenRender.THEME_REDRAW.indexOf(cur) !== -1) ScreenRender.render(cur);
  persistChanges();
  // 저장(프로젝트 자료 전체를 다시 씀)은 바뀐 화면을 먼저 보여 준 뒤
  requestAnimationFrame(() => setTimeout(() => SyncManager.saveSettingsQuiet({ noRender: true }), 0));
}

// =============================================================================
// 공통 섹션 접기/펼치기 + 인라인 요약 (SecFold)
//  - 주간보고(.wr-sec-card)와 동일한 접기 UX를 단계별 진척 · 내 업무 · 프로젝트 설정에 공용 적용
// =============================================================================
var SecFold = {
  _state: {},
  _defaults: {
    // 단계별 진척 (#tab-matrix): 종합 · 단계별 · 요구사항별 펼침, VOC 접힘
    "pm:integrated": true,
    "pm:sdlc": true,
    "pm:enh": true,
    "pm:voc": false,
    // 프로젝트 설정 (#tab-master): 계산 · 보고에 쓰는 기준은 펼치고, 한 번 정하면 거의 안 바꾸는 것(도메인 · ID · 주차 · 공휴일)만 접음
    "ms:proj": true,
    "ms:basic": true,
    "ms:mile": true,
    "ms:domain": false,
    "ms:subsys": true,
    "ms:proc": true,
    "ms:criteria": true,
    "ms:baseline": true,
    "ms:idrule": false,
    "ms:weekfmt": false,
    "ms:holiday": false,
    // 내 업무 (#tab-mywork)
    "mw:tasks": true,
    "mw:todo": true,
    "mw:auto": true
  },
  isOpen(key, fallback) {
    if (Object.prototype.hasOwnProperty.call(this._state, key)) return !!this._state[key];
    if (Object.prototype.hasOwnProperty.call(this._defaults, key)) return !!this._defaults[key];
    return fallback !== false;
  },
  _syncCard(card, open) {
    if (!card) return;
    card.classList.toggle("is-collapsed", !open);
    const btn = card.querySelector(".wr-sec-toggle");
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
  },
  setOpen(key, open) {
    this._state[key] = !!open;
    const card = document.querySelector(`.wr-sec-card[data-fold-key="${key}"]`);
    if (card) this._syncCard(card, !!open);
    const grp = card ? card.getAttribute("data-fold-group") : "";
    if (grp) this.syncGroupBtn(grp);
  },
  toggle(key) {
    this.setOpen(key, !this.isOpen(key));
  },
  _groupCards(group) {
    return Array.from(document.querySelectorAll(`.wr-sec-card[data-fold-group="${group}"]`))
      .filter(c => c.style.display !== "none" && !c.hidden);
  },
  applyGroup(group) {
    document.querySelectorAll(`.wr-sec-card[data-fold-group="${group}"]`).forEach(card => {
      const key = card.getAttribute("data-fold-key");
      if (key) this._syncCard(card, this.isOpen(key));
    });
    this.syncGroupBtn(group);
  },
  toggleGroup(group) {
    const cards = this._groupCards(group);
    if (!cards.length) return;
    const allOpen = cards.every(c => this.isOpen(c.getAttribute("data-fold-key")));
    cards.forEach(c => {
      const k = c.getAttribute("data-fold-key");
      if (!k) return;
      const next = allOpen ? !!this._defaults[k] : true;
      this._state[k] = next;
      this._syncCard(c, next);
    });
    this.syncGroupBtn(group);
  },
  syncGroupBtn(group) {
    const btn = document.querySelector(`[data-fold-all="${group}"]`);
    if (!btn) return;
    const cards = this._groupCards(group);
    const allOpen = cards.length > 0 && cards.every(c => this.isOpen(c.getAttribute("data-fold-key")));
    btn.textContent = allOpen ? "▴ 핵심만 보기" : "▾ 전체 펼침";
    I18N.translateTree(btn);
  },
  setBrief(id, html) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html || "";
  },
  refreshMasterBriefs() {
    const esc = escapeHtml;
    const cfg = (projectConfig) ? projectConfig : {};
    // 1) 프로젝트 기본정보 탭
    const projCnt = ProjectContext.visibleList(ProjectData.projects()).length;   // 아래 목록과 같은 수
    const curProj = cfg.projectName || "";
    this.setBrief("msBrief_proj", projCnt ? `<span data-i18n-skip>${esc(curProj || I18N.t("현재"))}</span> · <span>${I18N.tf("총 {n}개", { n: projCnt })}</span>` : esc(curProj));
    const pStart = cfg.projectStartDate || "", pEnd = cfg.projectEndDate || "";
    const tz = cfg.timezone || "";
    this.setBrief("msBrief_basic", [pStart && pEnd ? `${esc(pStart)} ~ ${esc(pEnd)}` : "", tz ? esc(tz) : ""].filter(Boolean).join(" · "));
    const miles = Array.isArray(cfg.milestones) ? cfg.milestones : [];
    const mileDone = miles.filter(m => m && Metrics.isDone(m)).length;
    this.setBrief("msBrief_mile", miles.length ? `${miles.length}건${mileDone ? ` · 완료 ${mileDone}` : ""}` : "등록 0건");
    // 2) 서브시스템 탭
    const doms = Array.isArray(cfg.domains) ? cfg.domains : [];
    this.setBrief("msBrief_domain", `${doms.length}개${doms.length ? ` (${esc(doms.slice(0, 3).join(", "))}${doms.length > 3 ? "…" : ""})` : ""}`);
    const subs = (Array.isArray(subsystemsMeta)) ? subsystemsMeta : [];
    const wSum = Math.round(subs.reduce((a, s) => a + (parseFloat(s && s.weight) || 0), 0) * 10) / 10;
    this.setBrief("msBrief_subsys", `${subs.length}개 · 가중치 합계 ${wSum === 100 ? `${wSum}%` : `<span class="wr-brief-warn">${wSum}%</span>`}`);
    const procs = WBSEngine.getActiveSdlcList();
    this.setBrief("msBrief_proc", `활성 ${procs.length}개 유형`);
    // 3) 프로젝트 부가정보 탭
    const basis = cfg.progressBasis === "BUSINESS" ? "영업일" : "달력일";
    const wMode = cfg.wbsWeightMode === "MANUAL" ? "수동 가중치" : "자동 보정";
    const dGap = WBSEngine.delayGap(), rule = Metrics.rateRule(cfg);
    const dueD = WBSEngine.dueDays();
    this.setBrief("msBrief_criteria", I18N.tf(`${basis} · ${cfg.progressMgmt ? "PMO 포함" : "PMO 제외"} · ${wMode} · 달성률 {o}/{w}% · 지연 {g}%p · 임박 {d}일`, { o: rule.ok, w: rule.warn, g: dGap, d: dueD }));
    const blList = Baseline.list(cfg);
    const blCur = Baseline.current(cfg);
    this.setBrief("msBrief_baseline", blCur ? `확정 ${blList.length}회 (최근 ${esc(String(blCur.at || blCur.date || "").slice(0, 10))})` : "미확정");
    this.setBrief("msBrief_idrule", esc(["req", "voc", "act"].map(k => IdRules.conf(k).prefix).join(" · ")));
    this.setBrief("msBrief_weekfmt", `예: ${esc(WeekFmt.label(DayUtil.rep()))}`);
    const hols = Array.isArray(cfg.holidays) ? cfg.holidays : [];
    const customHols = hols.filter(h => h && h.type === "CUSTOM").length;
    this.setBrief("msBrief_holiday", `총 ${hols.length}일${customHols ? ` · 사용자 ${customHols}일` : ""}`);
    ["ms-basic", "ms-phase", "ms-holiday"].forEach(g => this.applyGroup(g));
  }
};
window.SecFold = SecFold;

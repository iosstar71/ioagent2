// [Project Mgmt] 업무 데이터 변수 · 초기 데이터 · 실행 방식 확인 · 시작(AppBoot)
var meetingsData = [];
let wbsData = [];

let deliverablesData = [];

let reqMasterData = [];

let vocData = [];

var defectData = [];
var patchData = [];
var dependencyData = [];
var riskData = [];   // 리스크 · 이슈 (modules/risk/risk-issue.js)
var historyData = [];   // 변경 이력 — VOC · 요구사항의 바뀌기 전 행 (core/history.js)
var staffingData = [];   // 투입 인력 (modules/staffing/staffing.js)

// 프로젝트 인력을 위한 공지사항(Notices) 및 팀원 소통(Communications) 데이터
let noticesData = [];

let communicationsData = [];
// 작업자별 할 일 (TodoCenter) — 행: { id, owner, kind: "todo"|"hide", title, due, priority, link, done, ... }
var todosData = [];

// -------------------------------------------------------------
// 최초 실행 초기 데이터(JSON) 로더
//  - 원본: data/initial_data.json  (편집 후 tools/build_initial_data.py 로 js/initial-data.js 재생성)
//  - file:// 환경은 브라우저 보안상 JSON 파일을 fetch 할 수 없으므로 js/initial-data.js 에
//    동일 내용을 window.AX_INITIAL_DATA 로 내장하여 로드
//  - LocalStorage 에 저장 데이터가 없을 때(최초 실행 / 전체 초기화 후)에만 적용 후 즉시 LocalStorage 저장
// -------------------------------------------------------------
var InitialDataLoader = {
  appliedFromInitial: false,

  apply() {
    const data = (typeof window !== "undefined") ? window.AX_INITIAL_DATA : null;
    if (!data || typeof data !== "object") return false;
    try {
      const clone = JSON.parse(JSON.stringify(data));
      if (clone.projectConfig) projectConfig = Object.assign({}, projectConfig, clone.projectConfig);
      if (Array.isArray(clone.subsystemsMeta)) subsystemsMeta = clone.subsystemsMeta;
      if (Array.isArray(clone.standardDeliverablesMeta)) standardDeliverablesMeta = clone.standardDeliverablesMeta;
      if (Array.isArray(clone.projectUsers) && clone.projectUsers.length > 0) DataRegistry.set("projectUsers", clone.projectUsers);
      if (Array.isArray(clone.wbsData)) wbsData = clone.wbsData;
      if (Array.isArray(clone.deliverablesData)) deliverablesData = clone.deliverablesData;
      if (Array.isArray(clone.reqMasterData)) reqMasterData = clone.reqMasterData;
      if (Array.isArray(clone.vocData)) vocData = clone.vocData;
      if (Array.isArray(clone.defectData)) defectData = clone.defectData;
      if (Array.isArray(clone.patchData)) patchData = clone.patchData;
      if (Array.isArray(clone.dependencyData)) dependencyData = clone.dependencyData;
      if (Array.isArray(clone.riskData)) riskData = clone.riskData;
      if (Array.isArray(clone.historyData)) historyData = clone.historyData;
      if (Array.isArray(clone.staffingData)) staffingData = clone.staffingData;
      if (Array.isArray(clone.noticesData)) noticesData = clone.noticesData;
      if (Array.isArray(clone.communicationsData)) communicationsData = clone.communicationsData;
      if (Array.isArray(clone.meetingsData)) meetingsData = clone.meetingsData;
      if (Array.isArray(clone.weeklyReportsData)) weeklyReportsData = clone.weeklyReportsData;
      if (Array.isArray(clone.todosData)) todosData = clone.todosData;
      if (clone.theme) {
        clone.theme = normalizeTheme(clone.theme);
        document.body.setAttribute("data-theme", clone.theme);
        const sel = document.getElementById("themeSelector");
        if (sel) sel.value = clone.theme;
      }
      this.appliedFromInitial = true;
      return true;
    } catch (e) {
      console.error("초기 데이터(JSON) 적용 실패:", e);
      return false;
    }
  }
};
window.InitialDataLoader = InitialDataLoader;

// =============================================================================
// 저장 방식 (ModeGuard) — Local 판은 항상 브라우저 저장소
// =============================================================================
var ModeGuard = {
  // 저장소는 판이 정함 (권한 표 editions.storage) — 서버 판은 서버 주소로 열었는지 · 서버가 살아 있는지 확인해 멤버 선택 화면에 알림
  accessType() { return /^https?:$/.test(window.location.protocol) ? "SERVER_URL" : "FILE"; },
  async check() {
    DbConnector.selectMode(Edition.get("storage") || "LOCAL");
    this.loginNotice = "";
    if (!DbConnector.isServerMode()) return;
    if (this.accessType() === "FILE") {
      this.loginNotice = "<div>📁 index.html 파일을 직접 열었습니다. Workgroup 은 서버 판이라 서버 주소(예: http://서버IP:8080)로 접속해야 합니다.</div>"
        + "<div>서버 없이 쓰려면 IOSTAR-PM SimpleL 을 쓰세요.</div>";
      await SyncUI.ask("🗄️ 서버 주소로 접속하세요",
        "Workgroup 은 서버 DB 를 함께 쓰는 판입니다. 파일로 직접 열면 동작하지 않습니다.\n"
        + "서버 PC 에서 run_server.bat 을 실행한 뒤, 브라우저 주소창에 http://서버IP:8080 으로 접속하세요.\n\n"
        + "서버 없이 혼자 · 파일로 쓰려면 IOSTAR-PM SimpleL 을 쓰세요.",
        [{ id: "ok", label: "확인", cls: "btn-primary" }]);
      return;
    }
    if (!(await SyncManager.backend().ping())) this.loginNotice = "⚠️ DB 서버가 응답하지 않습니다. 서버가 켜져 있는지 확인한 뒤 화면을 다시 불러오세요.";
  }
};
window.ModeGuard = ModeGuard;

// =============================================================================
// 서버 연결 상태 (ConnState) — 일정 시간마다 묻지 않음: 작업자 요청이 실패하면 배너, 다시 성공하면 해제
// =============================================================================
var ConnState = {
  online: true,
  setOnline(ok) {
    if (ok === this.online) return;
    this.online = ok;
    let bar = document.getElementById("serverOfflineBar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "serverOfflineBar";
      bar.className = "server-offline-bar";
      document.body.insertBefore(bar, document.body.firstChild);
    }
    bar.style.display = ok ? "none" : "block";
    bar.innerHTML = "🔌 <b>서버에 연결할 수 없습니다.</b> 지금 입력하는 내용은 저장되지 않고 화면에만 남습니다. 연결되면 [💾 전체 저장]을 눌러 주세요.";
    document.querySelectorAll("#btnHeaderSaveAll, .sync-toolbar button[data-btn='save'], .sync-toolbar .btn-primary").forEach(b => { b.disabled = !ok; });
    DbConnector.setConnected(ok);
    showToast(ok ? "🟢 서버에 다시 연결되었습니다. 저장하지 않은 변경이 있으면 [💾 전체 저장]을 눌러 주세요." : "🔌 서버에 연결할 수 없습니다. 저장할 수 없습니다.");
  }
};
window.ConnState = ConnState;

// =============================================================================
// 애플리케이션 시작 순서 (단일 진입점)
//  1) 저장소 모드·언어 초기화 → 2) 공통 툴바 → 3) 데이터 로드(로컬) → 4) 화면 초기화 → 5) 작업자 선택
//  ※ DB 서버 모드는 서버 작업자 선택(토큰 인증) 후 데이터를 불러옵니다.
// =============================================================================
var AppBoot = {
  uiReady: false,

  // 브라우저 저장소 열기 (모든 자료를 메모리로 — 자료가 크면 몇 초). 진행 상자: 응답이 없으면 안내 · [다시 시도]는 화면을 다시 불러옴
  async openStore() {
    const r = await FolderTask.run(I18N.t("📂 프로그램을 여는 중"), async t => {
      t.step(I18N.t("브라우저 저장소에서 자료를 읽는 중"), 1, 3);
      await t.wait(AppStore.ready());
      return true;
    }, {
      cancelLabel: I18N.t("다시 시도"), cancelText: "",
      stallText: I18N.t("⚠️ 저장소가 응답하지 않습니다 — 이 프로그램이 다른 탭 · 창에도 열려 있으면 그쪽을 닫은 뒤 [다시 시도]를 누르세요."),
      onCancel: () => location.reload()
    });
    return r === true;
  },

  // 저장된 테마를 적용한 뒤에 화면을 보여 줌 (처음 그린 기본 테마 색이 잠깐 보였다 바뀌지 않도록)
  async start() {
    try { await this._start(); } finally { document.body.classList.add("theme-ready"); }
  },
  async _start() {
    ProjectContext.init();
    DbConnector.init();
    if (typeof ButtonStandard !== "undefined") ButtonStandard.init();
    if (typeof I18N !== "undefined") I18N.init();
    await ModeGuard.check();
    SyncUI.init();
    if (typeof ServerHeartbeat !== "undefined") ServerHeartbeat.start();   // [Workgroup] 서버 연결 표시
    // 계정이 브라우저 저장소에 있는 저장소(SimpleL)는 로그인 화면 전에 읽음 — 서버 저장소는 로그인한 뒤 (afterLogin)
    if (SyncManager.backend().accountsInBrowser) {
      if (typeof SaveFolder !== "undefined") await SaveFolder.boot();   // [SimpleL] 작업 폴더 → 계정 · 프로젝트 목록 · 지금 프로젝트
      await SyncManager.initialLoad();
    }

    this.initUi();
    AuthManager.init();
    if (typeof WorkerPick !== "undefined") WorkerPick.startMessage();
    if (typeof VersionWatch !== "undefined") VersionWatch.init();   // [Workgroup] 서버가 새 버전이면 알림
    else this.versionNotice();
  },

  // 작업자 선택 성공 후 호출 (DB 서버 모드: 서버 데이터 로드)
  async afterLogin() {
    if (!(await ProjectManager.afterLogin())) return;
    if (SyncManager.needsLoad()) {
      const r = await SyncManager.initialLoad();
      if (r && r.cancelled) return AuthManager.openLogin(I18N.t("📂 프로젝트 열기를 취소했습니다"), I18N.t("다른 프로젝트를 고르거나 다시 로그인하세요."));
    }
    // 작업자 권한에 맞는 주간보고 작성 단위로 초기화 (일반: 담당 서브시스템 / PM: 통합)
    WeeklyReportManager.scope = null;
    WeeklyReportManager.currentWeekReport = null;
    if (document.getElementById("tab-weekly-report").classList.contains("active")) WeeklyReportManager.init();
    if (Migrate.project()) {
      rebuildAll(true);
      // 프로그램이 자료 형식을 바꾼 것(사용자가 고친 것이 아님)은 묻지 않고 바로 기록
      if (typeof SyncManager !== "undefined" && SyncManager.isLocal()) setTimeout(() => SyncManager.save(null, { notify: false }), 300);
    }   // 예전 자료 형식 변환 (core/migrate.js)
    AuthManager.applyTabPermissions();
    if (typeof HomeScreenManager !== "undefined") {
      HomeScreenManager.applyRoleMode();
      HomeScreenManager.render();
    }
    if (typeof RealtimeChatManager !== "undefined") RealtimeChatManager.init();   // [Workgroup] 채팅
    if (typeof GShell !== "undefined") { GShell.refresh(); GShell.syncSettings(); }
    if (typeof SimpleMode !== "undefined" && SimpleMode.onAppReady) SimpleMode.onAppReady();
    if (typeof ReportView !== "undefined" && ReportView.active) return ReportView.ready();   // 보고용 HTML: 보기 · 수정 모드 표시
    this.backupReminder();
  },

  // 새 버전으로 바뀌었으면 한 번 알림 (자료는 그대로)
  versionNotice() {
    let prev = null;
    try { prev = AppStore.getItem("PPRJMGMT_APP_VERSION"); AppStore.setItem("PPRJMGMT_APP_VERSION", APP_VERSION.version); } catch (e) {}
    if (prev && prev !== APP_VERSION.version) setTimeout(() => showToast(`🆕 ${APP_VERSION.product} v${APP_VERSION.version} 로 바뀌었습니다 (이전 v${prev}). 이 브라우저의 자료는 그대로입니다.`), 1200);
  },

  // [Local] 자료는 이 브라우저에만 있으므로, 7일 넘게 파일로 받지 않았으면 알림
  backupReminder() {
    if (!SyncManager.isLocal() || !(wbsData.length || subsystemsMeta.length)) return;
    if (typeof SaveFolder !== "undefined" && SaveFolder.handle) return;   // 작업 폴더를 쓰면 [저장]이 곧 파일
    const last = parseInt(AppStore.getItem("PPRJMGMT_LAST_FILE_SAVE") || "0", 10);
    const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
    if (days !== null && days < 7) return;
    setTimeout(() => showToast(`💾 ${days === null ? "아직 자료를 파일로 받은 적이 없습니다." : `마지막으로 자료 파일을 받은 지 ${days}일 지났습니다.`} 자료는 이 브라우저에만 있으니 [⚙️ 관리 > 🔀 자료 관리]에서 프로젝트 백업을 내려받아 두세요.`), 2500);
  },

  initUi() {
    const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.value = v; };
    setVal("cfgProjectStartDate", projectConfig.projectStartDate);
    setVal("cfgProjectEndDate", projectConfig.projectEndDate);
    setVal("globalReportDate", projectConfig.reportDate);
    setVal("cfgWeekStartDay", projectConfig.weekStartDay);
    ProjectTimezone.fill();
    renderProjectPeriodLabels();
    renderProjectTitles();
    renderIdPrefixSettings();
    renderDomainChips();
    renderCustomSdlcCards();
    renderStandardDeliverablesMetaTable();
    StorageManager.updateUsageInfo();
    MeetingManager.init();
    BackupHistoryManager.init();
    NoticeCommManager.init();
    LayoutManager.init();
    HomeScreenManager.init();
    rebuildAll();
    if (typeof GShell !== "undefined") GShell.init(); // [Standard] 2단 메뉴·머리글 (G 에서 시작)
    if (typeof PageHead !== "undefined") PageHead.init(); // [Neo 2.2] 화면 머리줄 통일 · 내려받기/올리기 메뉴
    this.uiReady = true;
  }
};
window.AppBoot = AppBoot;
// [Local] 브라우저 저장소(IndexedDB)를 다 읽은 뒤 시작
window.addEventListener("DOMContentLoaded", () => AppBoot.openStore().then(ok => ok && AppBoot.start()));

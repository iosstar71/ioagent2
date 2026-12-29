// [Project Mgmt] 저장소 관리 · 기준정보 동기화
// =========================================================================
// 저장소 관리자: 백업/복원, 샘플 복원, 초기화 (저장은 SyncManager 로 일원화)
// =========================================================================
var StorageManager = {
  // 기존 화면 버튼 호환: 즉시 저장
  saveAll(showAlert = false) {
    return SyncManager.save(null, { notify: showAlert, forceFile: true });
  },

  updateUsageInfo() {
    const els = document.querySelectorAll("#storageUsageText, .storage-usage-text");
    const el = els[0];
    if (!el) return;
    const kb = (LocalBackend.usageBytes() / 1024).toFixed(2);
    const storeDesc = (!AppStore._fallback) ? "IndexedDB 전용 저장소 사용 중" : "브라우저 localStorage 허용 최대 ~5MB";
    el.innerText = `현재 로컬 저장 데이터 크기: ${kb} KB (${storeDesc})`;
  },


  _resetFilters() {
    ["matrixSubsystemFilter", "matrixDomainFilter", "wbsSubsystemFilter", "ganttSubsystemFilter"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = "ALL";
    });
    ListKit.resetFilters();   // 목록 화면의 필터 줄 (목록 정의 filters)
  },

  _afterBulkReplace(message) {
    normalizeAndDeduplicateSubsystems();
    NoticeCommManager.cleanObsoleteChannelData();
    this._resetFilters();
    populateConfigInputsFromState();
    SmartMergeCenter.syncConfigInputs();
    SyncManager.replaceAllAndSave(message);
  },







  _factoryBlank() {
      {
        BackupHistoryManager.createBackupSnapshot("완전초기화직전백업", "ALL", false);
        const curYear = new Date().getFullYear();
        projectConfig = {
          systemTitle: APP_VERSION.title,
          projectName: "신규 프로젝트",
          domains: ["기본분야"],
          customSdlcTypes: [
            DataRegistry.clone(WBSEngine.DEFAULT_SDLC_PRESETS.SDLC_STD6),
            DataRegistry.clone(WBSEngine.DEFAULT_SDLC_PRESETS.COMPACT)
          ],
          maxDeliverableRounds: 2,
          projectStartDate: `${curYear}-01-01`,
          projectEndDate: `${curYear}-12-31`,
          weekStartDay: 1,
          reportDate: `${curYear}-01-01`,
          progressBasis: "CALENDAR",
          idPrefixConfig: { wbsPrefix: "WBS", wbsUseSubCode: true, reqPrefix: "REQ", reqUseSubCode: true, vocPrefix: "VOC", vocUseSubCode: true, defPrefix: "DEF", defUseSubCode: true },
          holidays: []
        };
        subsystemsMeta = [];
        standardDeliverablesMeta = [];
        wbsData = [];
        deliverablesData = [];
        reqMasterData = [];
        vocData = [];
        defectData = [];
  patchData = [];
  dependencyData = [];
  riskData = [];
  historyData = [];
  staffingData = [];
        noticesData = [];
        communicationsData = [];
        meetingsData = [];
        weeklyReportsData = [];
        NoticeCommManager.activeChannel = "전체";
        if (typeof RealtimeChatManager !== "undefined") RealtimeChatManager.messages = [];   // [Workgroup] 채팅
        // 관리자 계정 둘 (admin · admin2, 처음 암호 1234) — 새로 설치했을 때와 같음
        DataRegistry.set("projectUsers", [
          { empNo: "admin", name: "관리자", role: "SYS_ADMIN", subsystem: "ALL", dept: "시스템 총괄관리자", pwdHash: "", lang: "ko" },
          { empNo: "admin2", name: "관리자2", role: "SYS_ADMIN", subsystem: "ALL", dept: "시스템 총괄관리자", pwdHash: "", lang: "ko" }
        ]);
        try {
          AppStore.removeItem(AuthManager.STORAGE_POLICY_KEY);
          AppStore.removeItem(AuthManager.STORAGE_AUTOLOCK_KEY);
        } catch (e) {}
        DataRegistry.set("theme", defaultTheme());
        this._afterBulkReplace("✅ [완전 초기화 완료] 모든 설정, 프로젝트 설정 및 업무 데이터가 초기 상태로 초기화되었습니다.");
      }
  }
};

// updateAllSubsystemFilterDropdowns 호출 시 스마트병합 드롭다운도 함께 동기화
// =========================================================================
// 서브시스템 정규화 및 중복 방지 함수
// =========================================================================
function normalizeAndDeduplicateSubsystems() {
  if (!Array.isArray(subsystemsMeta)) subsystemsMeta = [];

  // 같은 이름이 둘이면 하나로 (먼저 나온 것에 빈 칸만 채움). 이름은 사람이 정한 그대로 — 코드로 바꾸지 않음
  const byName = new Map();
  subsystemsMeta.forEach(raw => {
    const name = String((raw && (raw.name || raw.code)) || "").trim();
    if (!name) return;
    const had = byName.get(name);
    if (!had) {
      byName.set(name, Object.assign({}, raw, {
        domain: String(raw.domain || "관리공통").trim(),
        code: String(raw.code || name).trim(),
        name,
        type: raw.type === "REQ" ? "REQ" : "SDLC",
        sdlcCode: String(raw.sdlcCode || (name === "PMO" ? "SDLC_PMO" : "SDLC_STD6")).trim(),
        weight: isNaN(parseFloat(raw.weight)) ? 15 : parseFloat(raw.weight),   // 0 은 「빠짐」이라 그대로
        pm: String(raw.pm || "담당PM").trim(),
        desc: String(raw.desc || "").trim()
      }));
      return;
    }
    if (had.pm === "담당PM" && raw.pm) had.pm = raw.pm;
    if (!had.desc && raw.desc) had.desc = String(raw.desc).trim();
    if ((!had.domain || had.domain === "미지정분야") && raw.domain) had.domain = raw.domain;
  });
  subsystemsMeta = [...byName.values()];
  // 자료가 서브시스템을 코드 · 정식 명칭으로 적었으면 이름으로 — 모든 자료에서 함께 (SubsysData, 그 글자가 다른 서브시스템의 이름이면 그대로)
  subsystemsMeta.forEach(m => [m.code, m.fullName].forEach(alias => {
    const a = String(alias || "").trim();
    if (a && a !== m.name && !byName.has(a)) SubsysData.rename(a, m.name);
  }));
}


// =============================================================================
// MasterSyncEngine: 기준정보 및 시스템 설정 실시간 전체 탭 동기화 엔진
// =============================================================================

function populateConfigInputsFromState() {
  const inProj = document.getElementById("cfgProjectName");
  const inStart = document.getElementById("cfgProjectStartDate");
  const inEnd = document.getElementById("cfgProjectEndDate");
  const inWeek = document.getElementById("cfgWeekStartDay");
  const inMaxR = document.getElementById("cfgMaxDeliverableRounds");

  const _isIso = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.trim());
  if (!_isIso(projectConfig.projectStartDate) || !_isIso(projectConfig.projectEndDate)) {
    let mn = "", mx = "";
    (Array.isArray(wbsData) ? wbsData : []).forEach(t => {
      if (!t) return;
      if (_isIso(t.pStart) && (!mn || t.pStart < mn)) mn = t.pStart;
      if (_isIso(t.pEnd) && (!mx || t.pEnd > mx)) mx = t.pEnd;
    });
    const y = new Date().getFullYear();
    if (!_isIso(projectConfig.projectStartDate)) projectConfig.projectStartDate = mn || `${y}-01-01`;
    if (!_isIso(projectConfig.projectEndDate)) projectConfig.projectEndDate = mx || `${y}-12-31`;
  }
  if (!_isIso(projectConfig.reportDate)) {
    const today = DayUtil.today();
    projectConfig.reportDate = (today >= projectConfig.projectStartDate && today <= projectConfig.projectEndDate) ? today : projectConfig.projectStartDate;
  }
  const gRep = document.getElementById("globalReportDate");
  if (gRep && !gRep.value && projectConfig.reportDate) gRep.value = projectConfig.reportDate;
  if (inProj && projectConfig.projectName) inProj.value = projectConfig.projectName;
  if (inStart && projectConfig.projectStartDate) inStart.value = projectConfig.projectStartDate;
  if (inEnd && projectConfig.projectEndDate) inEnd.value = projectConfig.projectEndDate;
  ProjectTimezone.fill();
  if (inWeek && projectConfig.weekStartDay !== undefined) inWeek.value = String(projectConfig.weekStartDay);
  if (inMaxR && projectConfig.maxDeliverableRounds !== undefined) inMaxR.value = String(projectConfig.maxDeliverableRounds);
}

var MasterSyncEngine = {
  _isSyncing: false,

  syncAll(notify = true, source = "manual") {
    if (this._isSyncing) return;
    this._isSyncing = true;
    try {
      // 1. Read or populate input values between DOM and projectConfig
      // 화면 입력값 → 기준정보 반영은 작업자가 [⚡ 전체 동기화]를 누른 경우에만 수행
      if (source === "manual") {
        this.readAllDomInputs();
      } else {
        populateConfigInputsFromState();
      }

      // 2. Rollup and recalculations in WBSEngine
      WBSEngine.sortAndAutoNumber(wbsData);
      PatchList.relink();   // 패치의 원본(요구사항 · VOC · 결함) 번호도 따라감
      WeeklyReportManager.changeDraft(r => WeeklyReportManager.followNumbers(r));   // 작성 중인 주간보고의 Task 번호도
      WBSEngine.calculatePlanProgress(wbsData, projectConfig.reportDate);
      WBSEngine.rollup(wbsData);

      // 3. Sync all dropdowns across DOM
      updateAllSubsystemFilterDropdowns();
      this.syncAllDropdowns();

      // 4. 머리말 · 공통 표시
      renderReportDateLabels();
      if (projectConfig.projectName) ProjectManager.syncLocalName(projectConfig.projectName);
      AuthManager.syncCurrentUserFromStore();
      renderProjectTitles();
      NoticeCommManager.updateHeaderBadge();
      // 주간보고 상태 (기준일 주차 · 열린 보고) — 다른 화면 · 보고서가 읽음
      WeeklyReportManager.init();
      // 5. 화면: 보이는 화면만 다시 그림 (다른 화면은 열 때 그림 — common/tabs-theme.js ScreenRender)
      ScreenRender.refreshVisible();

      // 8. Layout & Density
      LayoutManager.adjustSidebar();

      // 9. 변경 알림 (미저장 표시) — 데이터 적용 직후에는 생략
      if (source !== "data-applied") {
        persistChanges();
      }

      // 11. Toast notification
      if (notify) {
        showToast("⚡ [실시간 적용 완료] 변경된 프로젝트 설정이 모든 탭(대시보드, WBS, 간트, 요구사항, VOC, 결함관리, 회의, 보고, 자료 관리)에 즉시 반영되었습니다.", "success");
      }
    } finally {
      this._isSyncing = false;
    }
  },

  readAllDomInputs() {
    const inProj = document.getElementById("cfgProjectName");
    const inStart = document.getElementById("cfgProjectStartDate");
    const inEnd = document.getElementById("cfgProjectEndDate");
    const inWeek = document.getElementById("cfgWeekStartDay");
    const inMaxR = document.getElementById("cfgMaxDeliverableRounds");

    if (inProj && inProj.value.trim()) projectConfig.projectName = inProj.value.trim();
    if (inStart && inStart.value) projectConfig.projectStartDate = inStart.value;
    if (inEnd && inEnd.value) projectConfig.projectEndDate = inEnd.value;
    if (inWeek && inWeek.value) projectConfig.weekStartDay = parseInt(inWeek.value, 10);
    if (inMaxR && inMaxR.value) updateMaxDeliverableRounds(inMaxR.value);   // 줄이면 지워질 산출물 건수를 보이고 물음
  },

  syncAllDropdowns() {
    ListKit.refreshFilters();   // 목록 화면의 필터 줄
    const allSubs = Array.isArray(subsystemsMeta) ? subsystemsMeta.map(s => s.name) : [];
    const dropdownIds = [
      "wbsSubsystemFilter",
      "matrixSubsystemFilter",
      "ganttSubsystemFilter",
      "chatChannelSelect",
      "newNoticeChannel",
      "editNoticeChannel",
      "commChannelSelect"
    ];

    dropdownIds.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      const curVal = el.value;
      const isChannel = id.includes("Channel");
      const hasAll = el.querySelector("option[value='ALL']") || el.querySelector("option[value='전체']");

      let optsHtml = "";
      if (hasAll) {
        optsHtml += `<option value="${hasAll.value}">${hasAll.textContent}</option>`;
      }
      allSubs.forEach(s => {
        optsHtml += `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`;
      });
      if (isChannel && projectConfig.channels) {
        projectConfig.channels.filter(c => !allSubs.includes(c) && c !== "전체").forEach(c => {
          optsHtml += `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`;
        });
      }
      el.innerHTML = optsHtml;
      if (curVal && el.querySelector(`option[value="${curVal}"]`)) {
        el.value = curVal;
      }
    });
  }
};
window.MasterSyncEngine = MasterSyncEngine;

// 로컬 저장소 모드: 같은 PC의 다른 브라우저 탭에서 저장하면 미저장 변경이 없을 때 자동 반영
window.addEventListener("storage", function (e) {
  // 저장하면 그 프로젝트의 버전표 항목이 바뀜 (예전 한 덩어리 · 나눈 모양 모두)
  if (!SyncManager.backend().inBrowser || !String(e.key || "").endsWith(LocalBackend._rkey(ProjectContext.current))) return;
  if (SyncManager.isDirty()) return;
  SyncManager.refresh(null, { silent: true, skipConfirm: true });
});

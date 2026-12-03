// =============================================================================
// SimpleL 경량 호환 스텁 + 관리자 내보내기 설정 핸들러 (legacy-stubs.js)
// -----------------------------------------------------------------------------
//  - SimpleL에서 제거된 구 화면(My Work · 구 대시보드 · 산출물 · 공지/게시판)을
//    다른 공통 모듈이 호출해도 오류가 나지 않도록 최소한의 호환 인터페이스만 유지합니다.
//  - 관리자(Admin) 화면의 엑셀·워드 공통 스타일·폰트·파일코드 설정 저장 로직을 유지합니다.
//  - 추후 서버/다중 사용자 확장 시 해당 모듈을 다시 연결하면 즉시 대체됩니다.
// =============================================================================
if (typeof window.HomeScreenManager === "undefined") {
  window.HomeScreenManager = {
    init() { this.ensureConfig(); },
    render() {},
    applyRoleMode() {},
    // 첫 화면: PM · 관리자 = 진척 현황, PL 이하 = 내 업무
    landingTab() { const r = AuthManager.getCurrentRole(); return r === "SYS_ADMIN" || r === "PM" ? "tab-progress-v2" : "tab-mywork"; },
    ensureConfig() {
      if (typeof projectConfig === "undefined" || !projectConfig) return;
      if (!projectConfig.roleHomeSettings) {
        projectConfig.roleHomeSettings = { SYS_ADMIN: "EXECUTIVE", PM: "EXECUTIVE", MEMBER: "TODO" };
      }
      if (!projectConfig.exportSettings) {
        projectConfig.exportSettings = {
          exportTheme: "Navy", unifiedTheme: "Navy", xlsxTheme: "Navy", docxTheme: "Navy",
          exportFont: "맑은 고딕", docxFont: "맑은 고딕", xlsxFont: "맑은 고딕",
          exportFontSize: 10, docxFontSize: 10, xlsxFontSize: 10
        };
      }
    },
    _updateFileNameSample() {
      const sampleEl = document.getElementById("cfgFileNameSample");
      if (!sampleEl) return;
      if (typeof ExcelSync !== "undefined" && ExcelSync.stdName) {
        sampleEl.textContent = "예시: " + ExcelSync.stdName("WBS", [], "xlsx");
      }
    },
    syncConfigUi() {
      this.ensureConfig();
      if (typeof projectConfig === "undefined" || !projectConfig) return;
      const exp = projectConfig.exportSettings || {};
      const selTheme = document.getElementById("cfgExportUnifiedTheme");
      if (selTheme) {
        if (typeof ExcelSync !== "undefined" && ExcelSync.fillExportThemeSelect) {
          if (!selTheme.options.length) ExcelSync.fillExportThemeSelect(selTheme);
          const raw = exp.exportTheme || exp.unifiedTheme || exp.xlsxTheme || exp.docxTheme || "Navy";
          selTheme.value = ExcelSync.normalizeExportTheme ? ExcelSync.normalizeExportTheme(raw) : raw;
        }
      }
      const selFont = document.getElementById("cfgExportUnifiedFont");
      if (selFont) selFont.value = exp.exportFont || exp.docxFont || exp.xlsxFont || "맑은 고딕";
      const selSize = document.getElementById("cfgExportUnifiedFontSize");
      if (selSize) selSize.value = String(exp.exportFontSize || exp.docxFontSize || exp.xlsxFontSize || 10);
      const inpCode = document.getElementById("cfgFileCode");
      if (inpCode && document.activeElement !== inpCode) inpCode.value = projectConfig.fileCode || "";
      this._updateFileNameSample();

      const rh = projectConfig.roleHomeSettings || {};
      const map = { cfgRoleHomeSysAdmin: rh.SYS_ADMIN, cfgRoleHomePM: rh.PM, cfgRoleHomeMember: rh.MEMBER };
      Object.keys(map).forEach(id => {
        const el = document.getElementById(id);
        if (el && map[id]) el.value = map[id];
      });
    },
    onExportSettingChange() {
      this.ensureConfig();
      if (typeof projectConfig === "undefined" || !projectConfig) return;
      const selTheme = document.getElementById("cfgExportUnifiedTheme");
      const selFont = document.getElementById("cfgExportUnifiedFont");
      const selSize = document.getElementById("cfgExportUnifiedFontSize");
      const theme = selTheme ? selTheme.value : "Navy";
      const font = selFont ? selFont.value : "맑은 고딕";
      const size = selSize ? (parseInt(selSize.value, 10) || 10) : 10;
      projectConfig.exportSettings = Object.assign({}, projectConfig.exportSettings || {}, {
        exportTheme: theme, unifiedTheme: theme, xlsxTheme: theme, docxTheme: theme,
        exportFont: font, docxFont: font, xlsxFont: font,
        exportFontSize: size, docxFontSize: size, xlsxFontSize: size
      });
      if (typeof saveDataToStorage === "function") saveDataToStorage();
      if (typeof showToast === "function") {
        showToast(`📊 문서 내보내기 스타일(${theme} · ${font} ${size}pt)이 저장되었습니다.`);
      }
    },
    onFileCodeChange() {
      this.ensureConfig();
      if (typeof projectConfig === "undefined" || !projectConfig) return;
      const inp = document.getElementById("cfgFileCode");
      const val = inp ? inp.value.trim().slice(0, 20) : "";
      projectConfig.fileCode = val;
      this._updateFileNameSample();
      if (typeof saveDataToStorage === "function") saveDataToStorage();
      if (typeof showToast === "function") {
        showToast(val ? `🏷️ 파일 이름 약칭이 [${val}] 로 저장되었습니다.` : "🏷️ 파일 이름 약칭을 기본값으로 되돌렸습니다.");
      }
    },
    onRoleHomeSettingChange(role, val) {
      this.ensureConfig();
      if (typeof projectConfig === "undefined" || !projectConfig) return;
      if (role) projectConfig.roleHomeSettings[role] = val || "EXECUTIVE";
      if (typeof saveDataToStorage === "function") saveDataToStorage();
      if (typeof showToast === "function") showToast("🚪 역할별 첫 화면 설정이 저장되었습니다.");
    }
  };
}
if (typeof window.ExecRisk === "undefined") {
  window.ExecRisk = { render() {}, open() {} };
}
if (typeof window.renderDashboard === "undefined") {
  window.renderDashboard = function () {
    if (typeof SimpleDashboardV2 !== "undefined" && SimpleDashboardV2.renderProgress) {
      try { SimpleDashboardV2.renderProgress(); } catch (e) {}
    }
  };
}
if (typeof window.renderDeliverablesTable === "undefined") {
  window.renderDeliverablesTable = function () {};
}
if (typeof window.NoticeCommManager === "undefined") {
  window.NoticeCommManager = {
    activeChannel: "전체",
    init() {},
    render() {},
    renderAll() {},
    renderNotices() {},
    renderCommunications() {},
    renderSettingsChannelTable() {},
    switchSubTab() {},
    updateBadges() {},
    updateHeaderBadge() {},
    goToNotice() {},
    cleanObsoleteChannelData() {}
  };
}

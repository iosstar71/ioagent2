// [Project Mgmt] 개선과제형(REQ) 공정 단계
// =============================================================================
// 개선과제형(REQ) 공정 단계 기준정보 관리자 (프리셋 & 실시간 동기화)
// =============================================================================
var ReqPhaseManager = {
  // 개선과제 기본 유형 정의는 WBSEngine.DEFAULT_REQ_PRESETS 한 곳
  get PRESETS() { return WBSEngine.DEFAULT_REQ_PRESETS; },

  get DEFAULT_REQ_PHASES() {
    return this.PRESETS.REQ_MFG_2027.phases;
  },

  getPhases() {
    if (projectConfig && Array.isArray(projectConfig.reqSdlcPhases) && projectConfig.reqSdlcPhases.length > 0) {
      return projectConfig.reqSdlcPhases;
    }
    return JSON.parse(JSON.stringify(this.DEFAULT_REQ_PHASES));
  },

  applyPreset(presetCode) {
    // 개선과제 유형은 시스템 설정의 공정 유형 라이브러리에서 고름 (계획 일정 · WBS 연결은 같은 단계로 이어짐)
    if (ProcessLib.findReq(presetCode)) {
      if (!ProcessLib.canManageProject()) return showToast("🚫 PM · 관리자만 바꿀 수 있습니다.");
      WbsPhaseMap.change(() => ProcessLib.applyReqToProject(presetCode), () => {
        this.renderTable();
        rebuildAll();
        showToast(I18N.tf("개선과제 단계를 [{s}] 유형으로 적용했습니다.", { s: ProcessLib.findReq(presetCode).name }));
      });
    }
  },

  // 화면은 [프로젝트 설정 > Phase · 산출물] 한 판(SdlcBoard)에서 SDLC 유형과 함께 그림
  renderTable() { SdlcBoard.render(); renderSubsystemsMetaTable(); },
  typeName() {
    const cur = projectConfig.activeReqPreset || "REQ_MFG_2027";
    const t = (ProcessLib.findReq(cur)) || this.PRESETS[cur];
    return t ? t.name : cur;
  },

  refreshFromLib() { this.applyPreset(projectConfig.activeReqPreset); },

  updatePhase(idx, field, val) {
    if (!projectConfig.reqSdlcPhases) projectConfig.reqSdlcPhases = this.getPhases();
    if (projectConfig.reqSdlcPhases[idx]) {
      if (field === "weight") { if (!SdlcBoard.putWeight(projectConfig.reqSdlcPhases, idx, val)) return this.renderTable(); }
      else if (val === "" && field === "vocStage") delete projectConfig.reqSdlcPhases[idx][field];
      else projectConfig.reqSdlcPhases[idx][field] = val;
      this.renderTable();
      MasterSyncEngine.syncAll(false, "req-phase-update");
      if (field === "weight") WbsWeight.typeWeightChanged();
    }
  },

};

window.ReqPhaseManager = ReqPhaseManager;


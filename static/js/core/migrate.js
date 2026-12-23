// =============================================================================
// 예전 자료 변환 — 한 곳에 모음
// -----------------------------------------------------------------------------
//  1.0 뒤로 기능을 바꿔 자료의 모양 · 값이 달라지면, 예전 자료를 새 모양으로 바꾸는 단계를 여기에 추가한다 (1.0 전 시험 자료는 변환하지 않음).
//  PROJECT_STEPS 의 남은 단계는 변환이 아니라 평소 자료 정리 (고유 키 · VOC 단계 채움 · SDLC 사용 유형 · 가중치 기준)
//  (화면 코드 곳곳에 "예전 값이면 …" 을 흩어 두지 않는다. 자료 정의: docs/DATA_MODEL.md)
//
//  data(data)  — 자료 묶음을 불러올 때 (저장소 · 백업 · 프로젝트 파일). 값 이름만 바뀐 것
//  project()   — 프로젝트를 열거나 다시 계산할 때. 자료 형식 변환. 바뀌었으면 true, 바뀐 묶음은 pending (SyncManager.saveMigrated 가 조용히 기록)
//
//  다른 곳에 두는 변환 (화면 설정 값이라 그 자리에서 읽을 때 바꿈) — 목록만 여기에 적어 둔다
//   - 테마 예전 값 → 지금 테마           : common/tabs-theme.js  THEME_ALIASES
//   - 메뉴 위치 예전 값 → 위쪽 메뉴      : common/layout.js
//   - 첫 화면 예전 값 PORTAL → My Work  : modules/home/home.js
//   - 엑셀 · 워드 색 예전 이름          : modules/dataio/excel-sync.js  normalizeExportTheme
//   - 참여 정보 없는 예전 멤버 행        : core/data-store.js  ProjectContext.migrateLocalUsers
//   - 엑셀 시트 · 열 예전 이름(읽기)      : modules/dataio/excel-sync.js (시트 이름 별칭)
// =============================================================================
var Migrate = {
  // 지금 자료 모양의 번호. 자료 모양을 바꾸면 1 올리고 PROJECT_STEPS 에 단계를 더한다
  VERSION: 9,

  // 행마다 _uid 를 두는 목록 자료 (WBS 는 WBSEngine.ensureUids 가 계산 때 채움)
  UID_KEYS: ["reqMasterData", "vocData", "defectData", "patchData", "dependencyData", "riskData", "deliverablesData", "meetingsData", "noticesData", "communicationsData"],

  // 1.0 전 자료(시험 자료)는 변환하지 않음 (2026-12 사용자) — 1.0 뒤로 자료 모양을 바꿀 때만 여기에 단계를 더함
  //  먼저 「변환이 필요 없게」(새 칸만 더하고 옛 값은 읽을 때 해석 — Metrics.judgeOf 처럼) 바꿀 수 있는지 보고, 꼭 필요할 때만
  DATA_STEPS: [],

  PROJECT_STEPS: [
    {
      id: "weight-model",
      keys: ["projectConfig", "wbsData"],
      desc: "WBS 가중치: 서브시스템 안 형제 Task 합계 100 기준으로 (projectConfig.weightModel)",
      run: () => typeof WbsWeight !== "undefined" && WbsWeight.migrateIfNeeded()
    },
    {
      id: "sdlc-used-types",
      keys: ["projectConfig"],
      desc: "프로젝트 SDLC 유형 목록(activeSdlcCodes) = 서브시스템들이 고른 유형 (미리 고르는 방식 없앰)",
      run: () => {
        if (typeof SdlcBoard === "undefined") return false;
        const before = JSON.stringify(projectConfig.activeSdlcCodes || null);
        SdlcBoard.syncActive(true);
        return JSON.stringify(projectConfig.activeSdlcCodes || null) !== before;
      }
    },
    {
      id: "voc-stage",
      keys: ["vocData"],
      desc: "단계가 빈 VOC 에 접수일 · 서브시스템 Phase 일정으로 단계 채움 (접수 때 정한 단계는 바꾸지 않음)",
      run: () => typeof vocData !== "undefined" && WBSEngine.fillVocStages(vocData) > 0
    },
    {
      id: "row-uids",
      keys: [],
      desc: "목록 자료의 모든 행에 바뀌지 않는 고유 키 _uid (ID 를 고쳐도 같은 행으로 알아봄 — 산출물 · 공지 · 게시판 · 댓글 포함)",
      run: () => {
        let n = 0;
        // 여러 PC 가 따로 채워도 같은 키가 되도록 ID 가 있으면 정해진 값 (WBSEngine.stableUid), 겹치거나 ID 가 없으면 임의 키
        const fill = (list, k) => {
          const seen = new Set(list.map(r => r && r._uid).filter(Boolean));
          list.forEach(r => {
            if (!r || typeof r !== "object" || r._uid) return;
            let u = (r.id !== undefined && r.id !== "") ? WBSEngine.stableUid(`${k}|${r.system || ""}|${r.id}`) : GridPaste.makeUid();
            if (seen.has(u)) u = GridPaste.makeUid();
            r._uid = u; seen.add(u); n++;
          });
        };
        Migrate.UID_KEYS.forEach(k => {
          const list = DataRegistry.get(k);
          if (!Array.isArray(list)) return;
          fill(list, "row");
          if (k === "communicationsData") list.forEach(c => c && Array.isArray(c.replies) && fill(c.replies, `reply|${c.id}`));
        });
        // 「바뀜」으로 알리지 않음: ID 로 정해지는 값이라 열 때마다 같게 붙고, 비교에서도 빠지는 칸 (알리면 열 때마다 저장이 돌았음)
        return false;
      }
    },
    {
      id: "schema-version",
      keys: ["projectConfig"],
      desc: "자료 모양 번호 기록 (projectConfig.schemaVersion)",
      run: () => {
        if ((parseInt(projectConfig.schemaVersion, 10) || 0) >= Migrate.VERSION) return false;
        projectConfig.schemaVersion = Migrate.VERSION;
        return true;
      }
    }
  ],

  data(data) {
    if (!data || typeof data !== "object") return data;
    this.DATA_STEPS.forEach(s => s.run(data));
    return data;
  },

  // 바뀐 자료 묶음 (조용히 기록할 것 — SyncManager.saveMigrated). 로그인 전에 바뀐 것도 로그인 뒤 기록
  pending: new Set(),
  project() {
    if (typeof projectConfig === "undefined" || !projectConfig) return false;
    let changed = false;
    this.PROJECT_STEPS.forEach(s => {
      try { if (s.run()) { changed = true; (s.keys || []).forEach(k => this.pending.add(k)); } } catch (e) { console.warn("[Migrate]", s.id, e); }
    });
    return changed;
  }
};
window.Migrate = Migrate;


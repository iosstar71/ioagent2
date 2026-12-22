// =============================================================================
// 예전 자료 변환 — 한 곳에 모음
// -----------------------------------------------------------------------------
//  기능을 바꿔 자료의 모양 · 값이 달라지면, 예전 자료를 새 모양으로 바꾸는 단계를 여기에 추가한다.
//  (화면 코드 곳곳에 "예전 값이면 …" 을 흩어 두지 않는다. 자료 정의: docs/DATA_MODEL.md)
//
//  data(data)  — 자료 묶음을 불러올 때 (저장소 · 백업 · 프로젝트 파일). 값 이름만 바뀐 것
//  project()   — 프로젝트를 열거나 다시 계산할 때. 자료 형식 변환. 바뀌었으면 true (부르는 쪽이 조용히 저장)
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

  DATA_STEPS: [
    {
      id: "terms",
      desc: "상태 '착수전' · '대기' → '진행전' (요구사항 · VOC · 결함), 산출물 상태 '착수전' → '대기', 산출물 차수 'N회차' → 'N차'",
      run(data) {
        const WAIT = ["착수전", "대기"];
        const ready = r => { if (r && WAIT.indexOf(r.status) !== -1) r.status = "진행전"; };
        ["reqMasterData", "vocData", "wbsData"].forEach(k => { if (Array.isArray(data[k])) data[k].forEach(ready); });
        if (Array.isArray(data.defectData)) data.defectData.forEach(d => { ready(d); if (d && WAIT.indexOf(d.defectStatus) !== -1) d.defectStatus = "진행전"; });
        const st = r => { if (r && r.status === "착수전") r.status = "대기"; };
        if (Array.isArray(data.deliverablesData)) data.deliverablesData.forEach(d => {
          st(d);
          if (d && typeof d.round === "string") d.round = d.round.replace(/^(\d)회차$/, "$1차");
        });
      }
    },
    {
      id: "voc-judge",
      desc: "VOC 구분 → 판정 (VOC→미판정, 버그 · 결함→오류, 이슈→미판정 — Metrics.JUDGE_ALIAS), 상태 '제외' → 완료 + 설명 종결, 끝난 VOC 의 종료일(없으면 목표일)",
      run(data) {
        if (!Array.isArray(data.vocData)) return;
        data.vocData.forEach(v => {
          if (!v) return;
          const j = Metrics.judgeOf(v);
          v.vocType = j;
          if (v.status === "제외") { v.status = "완료"; if (j === "미판정") v.vocType = "설명 종결"; }
          if (Metrics.VOC_DONE.indexOf(v.status) !== -1 && !v.closedDate && v.targetDate) v.closedDate = v.targetDate;
        });
      }
    },
    {
      id: "priority-words",
      desc: "요구사항 · VOC 우선순위 '높음 · 보통 · 낮음' → '상 · 중 · 하' (지금 목록: 긴급 · 상 · 중 · 하 — 예전 값은 오류 칸으로 보였음)",
      run(data) {
        const MAP = { "높음": "상", "보통": "중", "낮음": "하" };
        ["vocData", "reqMasterData"].forEach(k => {
          if (Array.isArray(data[k])) data[k].forEach(r => { if (r && MAP[r.priority]) r.priority = MAP[r.priority]; });
        });
      }
    },
    {
      id: "weekly-dep-report",
      desc: "작성 완료 주간보고 스냅샷의 '선행 지연 영향 Task'(predHit) → '외부 의존 · 선행 현안'(depReport, 선행 줄)",
      run(data) {
        if (!Array.isArray(data.weeklyReportsData)) return;
        data.weeklyReportsData.forEach(r => {
          const s = r && r.snapshot;
          if (!s || !Array.isArray(s.predHit)) return;
          if (!Array.isArray(s.depReport)) s.depReport = s.predHit.map(x => ({ kind: "pred", system: x.system || "", id: x.id || "", title: x.name || "", cat: "", party: x.why || "", date: "", left: "", warnCode: "warn", warn: "선행 지연", owner: x.owner || "", action: "" }));
          delete s.predHit;
        });
      }
    },
    {
      id: "cleanup-0920",
      desc: "결함 판정 개선요청 · 설명종결 · 이슈 → '결함 아님', 주간보고의 외부 의존 체크 · 한 줄 조치(depItems) · 리스크의 자동 도출 출처(source) 삭제",
      run(data) {
        if (Array.isArray(data.defectData)) data.defectData.forEach(d => {
          if (!d) return;
          ["defectJudge", "judge"].forEach(k => { if (d[k] && Metrics.DEFECT_JUDGES.indexOf(d[k]) === -1) d[k] = Metrics.defectJudgeOf({ [k]: d[k] }); });
        });
        if (Array.isArray(data.weeklyReportsData)) data.weeklyReportsData.forEach(r => { if (r && "depItems" in r) delete r.depItems; });
        if (Array.isArray(data.riskData)) data.riskData.forEach(r => { if (r && "source" in r) delete r.source; });
      }
    }
  ],

  PROJECT_STEPS: [
    {
      id: "weight-model",
      desc: "WBS 가중치: 서브시스템 안 형제 Task 합계 100 기준으로 (projectConfig.weightModel)",
      run: () => typeof WbsWeight !== "undefined" && WbsWeight.migrateIfNeeded()
    },
    {
      id: "sdlc-used-types",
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
      desc: "단계가 빈 VOC 에 접수일 · 서브시스템 Phase 일정으로 단계 채움 (접수 때 정한 단계는 바꾸지 않음)",
      run: () => typeof vocData !== "undefined" && WBSEngine.fillVocStages(vocData) > 0
    },
    {
      id: "row-uids",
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
        return n > 0;
      }
    },
    {
      id: "ui-local",
      desc: "메뉴 위치 · 화면 밀도(projectConfig.layoutType · uiDensity)를 프로젝트 자료에서 뺌 — 사람마다 다른 화면 설정이라 이 브라우저에만 기억",
      run: () => {
        if (projectConfig.layoutType === undefined && projectConfig.uiDensity === undefined) return false;
        delete projectConfig.layoutType; delete projectConfig.uiDensity;
        return true;
      }
    },
    {
      id: "weekly-history",
      desc: "[SimpleL] 예전 주간보고 작성 완료 스냅샷의 요구사항 · VOC 목록 → 변경 이력(historyData)으로 옮기고 목록을 뺌 (보고서 숫자 · 제목은 그대로, 크기만 줄어듦)",
      run: () => {
        if (typeof weeklyReportsData === "undefined" || !SyncManager.isLocal()) return false;
        const old = weeklyReportsData.filter(r => r && r.snapshot && (Array.isArray(r.snapshot.vocs) || Array.isArray(r.snapshot.reqs)) && r.snapshot.takenAt)
          .sort((a, b) => String(a.snapshot.takenAt).localeCompare(String(b.snapshot.takenAt)));
        if (!old.length) return false;
        const snapsOf = f => old.filter(r => Array.isArray(r.snapshot[f])).map(r => ({ at: r.snapshot.takenAt, list: r.snapshot[f] }));
        const add = History.fromSnaps("vocData", snapsOf("vocs"), v => WeeklyExport._vocRow(v), vocData || [])
          .concat(History.fromSnaps("reqMasterData", snapsOf("reqs"), r => WeeklyExport._reqRow(r), reqMasterData || []));
        historyData = (historyData || []).concat(add);
        old.forEach(r => { delete r.snapshot.vocs; delete r.snapshot.reqs; r.snapshot.hist = 1; });
        return true;
      }
    },
    {
      id: "dep-rules-0920",
      desc: "외부 의존 기준: 「미확인」 경고 끔 · 필요일 자동 여유 0일 (예전 기본값 14 · 5 를 쓰던 프로젝트만)",
      run: () => {
        const r = projectConfig.depRules;
        if (!r || typeof r !== "object" || (r.staleDays !== 14 && r.leadDays !== 5)) return false;
        if (r.staleDays === 14) r.staleDays = 0;
        if (r.leadDays === 5) r.leadDays = 0;
        return true;
      }
    },
    {
      id: "schema-version",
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

  project() {
    if (typeof projectConfig === "undefined" || !projectConfig) return false;
    let changed = false;
    this.PROJECT_STEPS.forEach(s => {
      try { if (s.run()) changed = true; } catch (e) { console.warn("[Migrate]", s.id, e); }
    });
    return changed;
  }
};
window.Migrate = Migrate;


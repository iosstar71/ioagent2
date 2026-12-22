// =============================================================================
// 자료 묶음 정의 — 한 곳. Workgroup 서버(server/settings.py)도 이 파일의 표시(DATA-JSON) 사이 JSON 을 그대로 읽음
//  (권한 표 permissions.js 의 PERM-JSON 과 같은 방식 — 두 언어에 따로 적지 않음)
//
//  part     나눠 저장 · 비교하는 단위: "system"(서브시스템) · "id" · "empNo" · null(통째)
//  scope    권한 · 보는 범위의 종류 (permissions.js write · 서버 permission.can_write / scope_view)
//  label    화면 이름
//  volatile 계산 값 — 「저장 안 한 변경」 비교에서 뺌
//  global   모든 프로젝트 공통 (기본 프로젝트에 저장)
//  stamp    저장할 때 바뀐 행에 최종 수정 시각 · 사람(_upd · _updBy)
//  reg      새 행에 등록자(regBy) — 「자기가 등록한 행만 지우기 · 고치기」 규칙의 기준
//  body     열 때만 받는 본문 칸 (Workgroup 은 본문을 따로 저장 · 로그인 때는 머리만, SimpleL 은 메모리에서 바로 — BodyLoad)
//  history  저장할 때 바뀌기 전 행을 변경 이력(historyData)에 남김
//  lock     [Workgroup] 체크아웃 대상 (서브시스템 계획 자료)
//  view     서브시스템 보는 범위를 적용하는 목록 (담당 밖 서브시스템은 요약만)
//  task     프로젝트 업무 자료 — 프로젝트 초기화 대상
// =============================================================================
var DATASETS = /*DATA-JSON*/{
  "projectConfig":            { "part": null,     "scope": "master",    "label": "프로젝트 설정" },
  "subsystemsMeta":           { "part": null,     "scope": "master",    "label": "도메인/서브시스템" },
  "standardDeliverablesMeta": { "part": null,     "scope": "master",    "label": "표준 산출물" },
  "projectUsers":             { "part": "empNo",  "scope": "users",     "label": "멤버", "global": true },
  "wbsData":                  { "part": "system", "scope": "subsystem", "label": "WBS", "volatile": ["pProg", "status"], "stamp": true, "lock": true, "view": true, "task": true },
  "deliverablesData":         { "part": "system", "scope": "subsystem", "label": "산출물", "stamp": true, "lock": true, "view": true, "task": true },
  "reqMasterData":            { "part": "system", "scope": "subsystem", "label": "요구사항", "stamp": true, "reg": true, "history": true, "lock": true, "view": true, "task": true },
  "vocData":                  { "part": "system", "scope": "subsystem", "label": "VOC", "stamp": true, "reg": true, "history": true, "view": true, "task": true },
  "defectData":               { "part": "system", "scope": "subsystem", "label": "테스트 결함", "stamp": true, "reg": true, "view": true, "task": true },
  "patchData":                { "part": "system", "scope": "subsystem", "label": "패치 목록", "stamp": true, "reg": true, "view": true, "task": true },
  "dependencyData":           { "part": "system", "scope": "subsystem", "label": "외부 의존", "stamp": true, "reg": true, "view": true, "task": true },
  "riskData":                 { "part": "system", "scope": "risk",      "label": "리스크 · 이슈", "stamp": true, "reg": true, "view": true, "task": true },
  "historyData":              { "part": "system", "scope": "history",   "label": "변경 이력", "view": true, "task": true },
  "staffingData":             { "part": null,     "scope": "master",    "label": "투입 인력", "stamp": true, "task": true },
  "noticesData":              { "part": "id",     "scope": "shared",    "label": "공지", "stamp": true, "task": true },
  "communicationsData":       { "part": "id",     "scope": "shared",    "label": "게시판", "stamp": true, "task": true },
  "meetingsData":             { "part": "id",     "scope": "shared",    "label": "회의", "stamp": true, "reg": true, "body": ["attendees", "agendas"], "view": true, "task": true },
  "weeklyReportsData":        { "part": "id",     "scope": "weekly",    "label": "주간보고", "body": ["currentWeekTasks", "nextWeekTasks", "snapshot"], "view": true, "task": true },
  "todosData":                { "part": "id",     "scope": "personal",  "label": "내 할 일" },
  "theme":                    { "part": null,     "scope": "pref",      "label": "화면 테마", "global": true },
  "processTypes":             { "part": null,     "scope": "system",    "label": "SDLC 유형", "global": true }
}/*DATA-JSON*/;

// 표시가 붙은 자료 묶음 이름 (정의 순서)
var DataSets = {
  keys(flag) { return Object.keys(DATASETS).filter(k => DATASETS[k][flag]); }
};
window.DATASETS = DATASETS;
window.DataSets = DataSets;

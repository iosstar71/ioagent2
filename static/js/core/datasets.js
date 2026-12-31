// =============================================================================
// 자료 묶음 정의 — 한 곳. Workgroup 서버(server/settings.py)도 이 파일의 표시(DATA-JSON) 사이 JSON 을 그대로 읽음
//  (권한 표 permissions.js 의 PERM-JSON 과 같은 방식 — 두 언어에 따로 적지 않음)
//
//  copyDrop 프로젝트를 복사해 만들 때 새 프로젝트로 가져가지 않는 칸 (그 프로젝트만의 이력 · 이름 · 기간 · 번호)
//  copySubs 서브시스템 목록과 한 묶음인 칸 — 새 프로젝트에 「도메인 · 서브시스템 목록도 복사」를 골랐을 때만 가져감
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
//  base     프로젝트 기준 자료 (프로젝트 사본의 바탕 · [Workgroup] 프로젝트 체크아웃 대상)
//  audit    [Workgroup] 감사 로그에 지운 행을 남기는 자료와 그 이름
//  sys      서브시스템 이름이 들어가는 칸 (없으면 part 가 system 인 묶음의 system) — 「목록[].칸」 행 안 목록, 「칸@키=값」 그 행만.
//           서브시스템 이름 바꾸기 · 지우기 확인이 이것으로 모든 자료를 찾음 (SubsysData)
//  who      사람 칸 (담당자 · 요청자 · 주관) — 멤버면 멤버 ID 로 저장, 화면 · 보고서는 이름 (Who). 멤버가 아니면 글자 그대로 (참석자 명단은 글자)
//  io       엑셀 · 자료 내려받기/올리기 · 파일 병합의 자료 종류 — k 종류 이름 · n 순서 · group work(서브시스템 단위로 바꿈) | collab(고치고 추가) | base(프로젝트 기준) | none(병합 표에 없음)
//           unit sys|prj · icon · label · file(파일 이름) · desc · sheet(시트 이름) · rx(시트 이름으로 찾기) · scopeEl · tab (목록 정의가 없는 화면의 서브시스템 필터 · 화면 — WBS) · edition
//           wb 전체 엑셀 통합 파일(마스터 워크북)의 묶음 제목 — 괄호 안 영어로 예전 파일의 묶음도 알아봄
// =============================================================================
var DATASETS = /*DATA-JSON*/{
  "projectConfig":           {"sys": ["milestones[].scope"], "copySubs": ["domains", "activeSdlcCodes"], "copyDrop": ["milestones", "baselines", "baselineCompare", "projectName", "projectStartDate", "projectEndDate", "reportDate", "fileCode", "customFileName", "pastMembers"], "part": null, "scope": "master", "label": "프로젝트 설정", "io": {"k": "config", "n": 10, "group": "base", "unit": "prj", "icon": "🗂️", "label": "프로젝트 설정", "file": "프로젝트 설정", "desc": "기본정보 · 도메인 · SDLC · 공휴일 · ID 채번 · 보고서 양식", "sheet": "0_프로젝트기준정보", "rx": "프로젝트\\s*기준|기본\\s*정보|config"}, "base": true},
  "subsystemsMeta":          {"part": null, "scope": "master", "label": "도메인/서브시스템", "io": {"k": "subsystems", "n": 11, "group": "base", "unit": "prj", "icon": "🏢", "label": "서브시스템 설정", "file": "서브시스템", "desc": "도메인 · 코드/명 · SDLC 모델 · 가중치 · 담당", "sheet": "2_서브시스템기준정보", "rx": "서브시스템", "wb": "서브시스템 기준정보 (Subsystems Meta)"}, "base": true},
  "standardDeliverablesMeta":  {"part": null, "scope": "master", "label": "표준 산출물", "base": true},
  "projectUsers":            {"sys": ["subsystem"], "part": "empNo", "scope": "users", "label": "멤버", "global": true, "io": {"k": "users", "n": 12, "group": "base", "unit": "prj", "icon": "👥", "label": "멤버(참여자)", "file": "멤버", "desc": "멤버 ID · 이름 · 역할(PM/PL) · 복수 담당 서브시스템", "sheet": "6_멤버목록", "rx": "작업자|사용자|멤버|인력|user"}},
  "wbsData":                 {"who": ["owner"], "part": "system", "scope": "subsystem", "label": "WBS", "volatile": ["pProg", "status"], "stamp": true, "lock": true, "view": true, "task": true, "io": {"k": "wbs", "n": 1, "group": "work", "unit": "sys", "icon": "📋", "label": "WBS 공정표", "file": "WBS", "desc": "계층 공정 · 가중치 · 계획/실적 일정 · 진척률", "sheet": "1_WBS공정표", "rx": "wbs|공정표", "scopeEl": "wbsSubsystemFilter", "tab": "tab-wbs", "wb": "WBS 공정표 데이터 (WBS Master)"}, "audit": "Task"},
  "deliverablesData":        {"who": ["owner"], "part": "system", "scope": "subsystem", "label": "산출물", "stamp": true, "lock": true, "view": true, "task": true, "io": {"k": "deliverables", "n": 3, "group": "work", "unit": "sys", "icon": "📑", "label": "산출물", "file": "산출물", "desc": "차수별 산출물 계획/실적 · 검수 상태", "sheet": "3_산출물관리", "rx": "산출물", "edition": "workgroup"}, "audit": "산출물"},
  "reqMasterData":           {"part": "system", "scope": "subsystem", "label": "요구사항", "stamp": true, "reg": true, "history": true, "lock": true, "view": true, "task": true, "io": {"k": "req", "n": 2, "group": "work", "unit": "sys", "icon": "📌", "label": "요구사항(REQ)", "file": "요구사항", "desc": "초기 · 추가 요구사항, 유형 · 중요도 · 상태", "sheet": "4_요구사항REQ", "rx": "요구|req", "wb": "요구사항 관리 데이터 (Requirements REQ)"}, "audit": "요구사항"},
  "vocData":                 {"who": ["requester"], "part": "system", "scope": "subsystem", "label": "VOC", "stamp": true, "reg": true, "history": true, "view": true, "task": true, "io": {"k": "voc", "n": 4, "group": "work", "unit": "sys", "icon": "📣", "label": "VOC", "file": "VOC", "desc": "현업 요청 · 판정 · 목표일 · 처리상태 · 조치", "sheet": "5_VOC이슈관리", "rx": "voc|이슈", "wb": "추가 VOC 및 이슈 관리 데이터 (VOC List)"}, "audit": "VOC"},
  "defectData":              {"who": ["requester"], "part": "system", "scope": "subsystem", "label": "테스트 결함", "stamp": true, "reg": true, "history": true, "view": true, "task": true, "io": {"k": "defects", "n": 5, "group": "work", "unit": "sys", "icon": "🐞", "label": "테스트 결함", "file": "테스트결함", "desc": "단위 · 통합 · UAT · 시운전 결함 · 판정 · 처리상태", "sheet": "11_테스트결함", "rx": "결함|defect", "wb": "테스트 결함 관리 데이터 (Test Defects)"}},
  "patchData":               {"part": "system", "scope": "subsystem", "label": "패치 목록", "stamp": true, "reg": true, "history": true, "view": true, "task": true, "io": {"k": "patch", "n": 6, "group": "work", "unit": "sys", "icon": "🚀", "label": "패치 목록", "file": "패치", "desc": "패치 일자 · 대상 · 상태 · 출처(요구사항 · VOC · 결함)", "sheet": "12_패치목록", "rx": "패치|patch"}},
  "dependencyData":          {"who": ["owner"], "sys": ["system", "systems"], "part": "system", "scope": "subsystem", "label": "외부 의존", "stamp": true, "reg": true, "view": true, "task": true, "io": {"k": "dep", "n": 7, "group": "work", "unit": "sys", "icon": "🔗", "label": "외부 의존", "file": "외부의존", "desc": "부서 · 시스템 · 협력사 협조, 필요일 · 관련 Task · 상태", "sheet": "13_외부의존", "rx": "외부\\s*의존|dependency"}},
  "riskData":                {"who": ["owner"], "part": "system", "scope": "risk", "label": "리스크 · 이슈", "stamp": true, "reg": true, "view": true, "task": true},
  "actualsData":             {"part": "system", "scope": "actuals", "label": "주별 실적", "stamp": true, "task": true},
  "historyData":             {"part": "system", "scope": "history", "label": "변경 이력", "view": true, "task": true},
  "staffingData":            {"who": ["empNo"], "sys": ["subsystem"], "part": null, "scope": "staffing", "label": "투입 인력", "stamp": true, "task": true},
  "noticesData":             {"part": "id", "scope": "shared", "label": "공지", "stamp": true, "task": true, "io": {"k": "notices", "n": 13, "group": "none", "unit": "prj", "label": "공지", "rx": "공지"}},
  "communicationsData":      {"part": "id", "scope": "shared", "label": "게시판", "stamp": true, "task": true, "io": {"k": "comms", "n": 14, "group": "none", "unit": "prj", "label": "게시판", "rx": "소통"}},
  "meetingsData":            {"who": ["host", "actionItems[].owner", "actionItems[].requester"], "sys": ["system", "actionItems[].system"], "part": "id", "scope": "shared", "label": "회의", "stamp": true, "reg": true, "body": ["attendees", "agendas"], "view": true, "task": true, "io": {"k": "meetings", "n": 9, "group": "collab", "unit": "sys", "icon": "📅", "label": "회의록 · Action Item", "file": "회의", "desc": "서브시스템 회의 (+ 종합 회의)", "rx": "회의"}},
  "weeklyReportsData":       {"sys": ["scopeValue@scope=SYS", "currentWeekTasks[].system", "nextWeekTasks[].system"], "part": "id", "scope": "weekly", "label": "주간보고", "body": ["currentWeekTasks", "nextWeekTasks", "snapshot"], "view": true, "task": true, "io": {"k": "weekly", "n": 8, "group": "collab", "unit": "sys", "icon": "📝", "label": "보고 (주간보고)", "file": "주간보고", "desc": "서브시스템 주간보고 (전체 범위면 종합 보고서 포함)", "rx": "주간\\s*보고"}},
  "todosData":               {"part": "id", "scope": "personal", "label": "내 할 일"},
  "theme":                   {"part": null, "scope": "pref", "label": "화면 테마", "global": true},
  "processTypes":            {"part": null, "scope": "system", "label": "SDLC 유형", "global": true}
}/*DATA-JSON*/;

// 표시가 붙은 자료 묶음 이름 (정의 순서)
var DataSets = {
  keys(flag) { return Object.keys(DATASETS).filter(k => DATASETS[k][flag]); },
  // 자료 종류(io) — 이 판에 있는 것만 (edition: 산출물은 Workgroup), 순서는 n
  _on(io) { return !io.edition || (io.edition === "workgroup" && typeof AttachManager !== "undefined"); },
  ioList(group) {
    return Object.keys(DATASETS).filter(k => DATASETS[k].io && this._on(DATASETS[k].io) && (!group || DATASETS[k].io.group === group))
      .map(k => Object.assign({ data: k }, DATASETS[k].io)).sort((a, b) => a.n - b.n);
  },
  io(kind) { return this.ioList().find(x => x.k === kind) || null; },
  ioKeys(group) { return this.ioList(group).map(x => x.k); },
  // 서브시스템 이름이 들어가는 칸: sys (없으면 나눔 단위가 system 인 묶음의 system) — 「목록[].칸」 은 행 안의 목록
  sysFields(k) { const d = DATASETS[k] || {}; return d.sys || (d.part === "system" ? ["system"] : []); },
  // 멤버 이름이 들어가는 칸
  whoFields(k) { return (DATASETS[k] || {}).who || []; }
};
window.DATASETS = DATASETS;
window.DataSets = DataSets;

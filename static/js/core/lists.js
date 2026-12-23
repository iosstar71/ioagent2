// =============================================================================
// 목록 정의 — 한 곳 (같은 구조의 목록은 같은 소스 구조 · 이름 · 자료 구조 — CLAUDE.md 1-1)
//  구조 검사 tools/check_structure.py 와 공통 목록 시험(E2E 「Every registered list」)이 이 표(LIST-JSON)를 읽음
//
//  obj     목록 객체 — 그리기는 obj.render() (이름 규칙: <이름>List)
//  table   표 id (이름 규칙: <이름>Table, 본문 tbody = <이름>TableBody) — 행은 공통 목록 엔진 VList.render 로만
//  file    obj 가 있는 파일 (static/js 아래)
//  data    자료 묶음 (datasets.js — 없으면 화면 안 목록: 설정 · 복원 지점 등)
//  tab     화면 (공통 목록 시험이 열어 봄 — 없으면 대화상자 · 다른 화면 안)
//  title · owner · status · dates   표준 칸 (제목/이름 · 담당 · 상태 값 · 날짜 칸) — 자료 칸 표준은 docs/DATA_MODEL.md 3
// =============================================================================
var LISTS = /*LIST-JSON*/{
  "req":     { "obj": "ReqList",     "table": "reqTable",     "file": "modules/requirement/req-voc.js",   "data": "reqMasterData",    "tab": "tab-req",     "title": "name",  "owner": "",          "status": ["진행전", "진행", "완료", "보류", "삭제"], "dates": ["addedDate"] },
  "voc":     { "obj": "VocList",     "table": "vocTable",     "file": "modules/requirement/req-voc.js",   "data": "vocData",          "tab": "tab-voc",     "title": "title", "owner": "requester", "status": ["진행전", "진행", "완료", "보류", "요구 반영", "삭제"], "dates": ["regDate", "dueDate", "doneDate"] },
  "defect":  { "obj": "DefectList",  "table": "defectTable",  "file": "simple/simple-defects.js",         "data": "defectData",       "tab": "tab-defects", "title": "title", "owner": "requester", "status": ["진행전", "진행", "완료", "보류", "삭제"], "dates": ["regDate", "dueDate", "doneDate"] },
  "patch":   { "obj": "PatchList",   "table": "patchTable",   "file": "simple/simple-patch.js",           "data": "patchData",        "tab": "tab-patch",   "title": "title", "owner": "",          "status": ["진행전", "완료", "보류", "취소"], "dates": ["patchDate"] },
  "dep":     { "obj": "DepList",     "table": "depTable",     "file": "modules/dependency/dep-list.js",   "data": "dependencyData",   "tab": "tab-dep",     "title": "title", "owner": "owner",     "status": ["요청전", "요청", "진행", "완료", "취소"], "dates": ["regDate", "needDate", "promiseDate", "doneDate"] },
  "deliv":   { "obj": "DelivList",   "table": "delivTable",   "file": "modules/deliverable/deliverables.js", "data": "deliverablesData", "tab": "tab-deliverables", "title": "name", "owner": "owner", "status": ["작성전", "작성중", "검토요청", "보완완료"], "dates": ["dueDate", "doneDate"] },
  "action":  { "obj": "ActionList",  "table": "actionTable",  "file": "modules/meeting/meeting-actions.js", "data": "meetingsData",   "rows": "actionItems", "title": "title", "owner": "owner", "status": ["진행", "완료", "삭제"], "dates": ["dueDate"] },
  "meeting": { "obj": "MeetingList", "table": "meetingTable", "file": "modules/meeting/meeting-schedule.js", "data": "meetingsData", "title": "title", "owner": "host", "status": ["예정", "진행", "완료", "취소"], "dates": ["date"] },
  "member":  { "obj": "MemberList",  "table": "memberTable",  "file": "modules/master/users.js",          "data": "projectUsers",     "title": "name",  "owner": "" },
  "adminMember": { "obj": "AdminMemberList", "table": "adminMemberTable", "file": "modules/admin/user-admin.js", "data": "projectUsers", "title": "name", "owner": "" },
  "staff":   { "obj": "StaffList",   "table": "staffTable",   "file": "modules/staffing/staffing.js",     "data": "staffingData",     "tab": "tab-staffing", "title": "name", "owner": "" }
}/*LIST-JSON*/;
window.LISTS = LISTS;

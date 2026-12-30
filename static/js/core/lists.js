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
//  idPrefix 엑셀에서 ID 없이 올린 행의 임시 ID 앞머리 (엑셀 · 병합의 자료 종류는 data 의 datasets.js io)
//  redraw  고친 뒤 다시 그릴 것 (칸의 redraw: true 일 때 — 아니면 저장 표시만)
//  cols    열 정의 한 곳 — 표 머리글 · 칸, 칸 고치기(ListKit.set), 붙여넣기, 엑셀 열 · 머리글 별칭, 상세 패널, 추가 · 삭제가 모두 여기서 (common/list-kit.js)
//          k 칸 · label 화면 용어 · aliases 예전 머리글 · type text|select|date|system|targets|systems|tasks · opts 값 목록(배열 또는 이름)
//          default 붙여넣기 기본값 · cls 칸 꾸밈 · cell 직접 그리는 칸(함수 이름) · tag 상태 색 · redraw 고치면 다시 그림
//          ro 표에서 글자로만 보임 (bold 굵게 · dash 빈 값은 -) · hw 머리글 너비(px, 클래스 lw-<n>) · inCls 입력칸 꾸밈(기본 u-w100)
//          only "table" 표에만 (계산 칸) · table false 표에 없음 · panel false|"wide" · ro_panel 패널에서 읽기만 · show 패널에 보일 조건 · more 패널의 「더 보기」 · excel false · w 엑셀 폭
// =============================================================================
//  filters 필터 줄 (ListKit.filterBar · apply) — k 상태 열쇠 · type domain|system|select|month|search|sort · el 요소 id · label · opts(값 또는 [값, 이름]) · all 전체 이름
//          of 칸 값을 주는 함수 · test(행, 값) 맞는지 보는 함수 · count 고르는 값에 건수 · own 처음엔 내 담당 서브시스템 · fields 찾기 칸 · ph 안내 글
//  chips   상태 버튼 (StatusChips) — list [값, 이름, 꾸밈] · of(행) → 상태 표시들 · allHides 「전체」에서 뺄 값
//  onFilter 필터를 바꾼 뒤 부를 것 (없으면 obj.render)
//  rowKey 행 열쇠 칸(없으면 _uid · id) · grid 열 정의는 정보 칸만, 표는 그 목록이 그림(월 칸 격자 — 투입 인력)
var LISTS = /*LIST-JSON*/{
 "req": {
  "obj": "ReqList",
  "table": "reqTable",
  "file": "modules/requirement/req-voc.js",
  "data": "reqMasterData",
  "tab": "tab-req",
  "title": "name",
  "owner": "",
  "status": [
   "진행전",
   "진행",
   "완료",
   "보류",
   "삭제"
  ],
  "dates": [
   "addedDate"
  ],
  "redraw": [
   "ReqList.render",
   "renderDashboard",
   "renderPhaseMatrix"
  ],
  "cols": [
   {
    "k": "id",
    "label": "ID",
    "cls": "lt-c-id",
    "bold": true,
    "ro_panel": true,
    "aliases": [
     "REQ ID",
     "요구사항 id",
     "요구사항id",
     "req id"
    ],
    "w": 16
   },
   {
    "k": "origin",
    "label": "구분",
    "type": "select",
    "opts": [
     "초기",
     "추가"
    ],
    "default": "초기",
    "cls": "lt-c-origin",
    "tip": "초기 / 추가 요구사항 구분",
    "redraw": true,
    "aliases": [
     "구분(초기/추가)",
     "초기/추가"
    ],
    "w": 14
   },
   {
    "k": "system",
    "label": "서브시스템",
    "type": "system",
    "cls": "lt-c-sys",
    "redraw": true,
    "aliases": [
     "파트",
     "시스템",
     "서브시스템명"
    ],
    "w": 16
   },
   {
    "k": "name",
    "label": "요구사항명",
    "cls": "lt-c-title",
    "panel": "wide",
    "aliases": [
     "요구사항 명칭",
     "요구사항 명칭 / 명세",
     "명칭",
     "내용",
     "제목",
     "개선 요건 명칭 및 과업",
     "요구사항"
    ],
    "w": 36
   },
   {
    "k": "detail",
    "label": "상세 내역",
    "cls": "lt-c-detail",
    "ph": "상세 내역 입력",
    "panel": "wide",
    "aliases": [
     "상세내역",
     "상세설명",
     "상세"
    ],
    "w": 34
   },
   {
    "k": "type",
    "label": "유형",
    "type": "select",
    "opts": "Metrics.REQ_TYPES",
    "default": "기능",
    "cls": "lt-c-type",
    "w": 14
   },
   {
    "k": "priority",
    "label": "우선순위",
    "type": "select",
    "opts": [
     "긴급",
     "상",
     "중",
     "하"
    ],
    "default": "중",
    "cls": "lt-c-pri",
    "aliases": [
     "중요도"
    ],
    "w": 12
   },
   {
    "k": "accept",
    "label": "수용 여부",
    "type": "select",
    "opts": [
     "수용",
     "불가",
     "검토중"
    ],
    "default": "수용",
    "cls": "lt-c-accept",
    "aliases": [
     "수용여부",
     "수용"
    ],
    "w": 12
   },
   {
    "k": "status",
    "label": "진행 상태",
    "type": "select",
    "opts": [
     "진행전",
     "진행",
     "완료",
     "보류",
     "삭제"
    ],
    "default": "진행전",
    "cls": "lt-c-status",
    "tag": true,
    "redraw": true,
    "aliases": [
     "진행상태",
     "상태",
     "요건 상태"
    ],
    "w": 14
   },
   {
    "k": "_tasks",
    "label": "연계 Task",
    "cell": "ReqList.cellTasks",
    "cls": "lt-c-num u-tc",
    "only": "table"
   },
   {
    "k": "_avg",
    "label": "평균 실적(%)",
    "cell": "ReqList.cellAvg",
    "cls": "lt-c-num u-tr",
    "only": "table"
   },
   {
    "k": "_attach",
    "label": "첨부",
    "cell": "ReqList.cellAttach",
    "cls": "u-tc",
    "only": "table",
    "edition": "workgroup"
   },
   {
    "k": "_act",
    "label": "패치·삭제",
    "cell": "ReqList.cellActions",
    "cls": "lt-c-del",
    "only": "table"
   },
   {
    "k": "addedDate",
    "label": "추가 등록일",
    "type": "date",
    "table": false,
    "panel": false,
    "aliases": [
     "추가등록일"
    ],
    "w": 14
   }
  ],
  "filters": [
   {
    "k": "domain",
    "type": "domain",
    "el": "reqDomainFilter"
   },
   {
    "k": "system",
    "type": "system",
    "el": "reqSubsystemFilter"
   },
   {
    "k": "origin",
    "type": "select",
    "label": "구분",
    "opts": "ReqList.ORIGINS",
    "of": "ReqList.originOf",
    "count": true,
    "all": "전체",
    "el": "reqOriginFilter",
    "tip": "초기 = 처음 정한 요구사항 · 추가 = 나중에 더한 요구사항"
   }
  ],
  "chips": {
   "list": [
    [
     "ALL",
     "전체",
     ""
    ],
    [
     "진행전",
     "진행전",
     "chip-ready"
    ],
    [
     "진행",
     "진행",
     "chip-progress"
    ],
    [
     "완료",
     "완료",
     "chip-completed"
    ],
    [
     "보류",
     "보류",
     "chip-hold"
    ],
    [
     "삭제",
     "삭제",
     "chip-del"
    ]
   ],
   "of": "ReqList.chipOf"
  },
  "idPrefix": "REQ"
 },
 "voc": {
  "obj": "VocList",
  "table": "vocTable",
  "file": "modules/requirement/req-voc.js",
  "data": "vocData",
  "tab": "tab-voc",
  "title": "title",
  "owner": "requester",
  "status": [
   "진행전",
   "진행",
   "완료",
   "보류",
   "삭제"
  ],
  "dates": [
   "regDate",
   "dueDate",
   "doneDate"
  ],
  "redraw": [
   "VocList.render",
   "renderDashboard",
   "renderPhaseMatrix"
  ],
  "cols": [
   {
    "k": "id",
    "label": "ID",
    "cls": "lt-c-id",
    "bold": true,
    "ro_panel": true,
    "aliases": [
     "voc id",
     "vocid"
    ],
    "w": 14
   },
   {
    "k": "system",
    "label": "서브시스템",
    "type": "system",
    "cls": "lt-c-sys",
    "aliases": [
     "파트",
     "시스템",
     "서브시스템명"
    ],
    "w": 16
   },
   {
    "k": "priority",
    "label": "우선순위",
    "type": "select",
    "opts": [
     "긴급",
     "상",
     "중",
     "하"
    ],
    "default": "중",
    "cls": "lt-c-pri",
    "aliases": [
     "중요도"
    ],
    "w": 12
   },
   {
    "k": "title",
    "label": "제목",
    "cls": "lt-c-title",
    "panel": "wide",
    "aliases": [
     "요청제목",
     "요청 제목 / 이슈 내용",
     "요청 제목",
     "제목 · 내용",
     "내용",
     "이슈",
     "이슈내용"
    ],
    "w": 36
   },
   {
    "k": "detail",
    "label": "상세 내역",
    "cls": "lt-c-detail",
    "ph": "상세 내역 입력",
    "panel": "wide",
    "aliases": [
     "상세내역",
     "상세설명",
     "상세"
    ],
    "w": 34
   },
   {
    "k": "requester",
    "label": "요청자",
    "cls": "lt-c-who",
    "aliases": [
     "요청부서"
    ],
    "w": 14
   },
   {
    "k": "regDate",
    "label": "접수일",
    "type": "date",
    "cls": "lt-c-date",
    "aliases": [
     "접수일자",
     "요청일",
     "reqdate"
    ],
    "w": 16
   },
   {
    "k": "dueDate",
    "label": "완료 예정일",
    "type": "date",
    "cls": "lt-c-date",
    "aliases": [
     "완료예정일",
     "완료목표일",
     "목표완료일",
     "목표일",
     "목표일자",
     "targetdate"
    ],
    "w": 16
   },
   {
    "k": "judge",
    "label": "판정",
    "type": "select",
    "opts": "Metrics.VOC_JUDGE",
    "default": "미판정",
    "cls": "lt-c-judge",
    "tip": "오류 · 개선 요청 · 설명 종결 — 분석 뒤 PL 이 정함 (오류여도 VOC 에서 조치 · 완료)",
    "aliases": [
     "VOC판정",
     "구분",
     "유형",
     "type"
    ],
    "w": 12
   },
   {
    "k": "status",
    "label": "진행 상태",
    "type": "select",
    "opts": "Metrics.VOC_STATUS",
    "default": "진행전",
    "cls": "lt-c-status",
    "tag": true,
    "aliases": [
     "처리상태",
     "처리 상태",
     "상태"
    ],
    "w": 14
   },
   {
    "k": "action",
    "label": "조치 내용",
    "cls": "lt-c-action",
    "panel": "wide",
    "aliases": [
     "처리결과 및 조치계획",
     "조치계획",
     "처리결과",
     "조치내용",
     "비고"
    ],
    "w": 36
   },
   {
    "k": "_attach",
    "label": "첨부",
    "cell": "VocList.cellAttach",
    "cls": "u-tc",
    "only": "table",
    "edition": "workgroup"
   },
   {
    "k": "_act",
    "label": "패치·삭제",
    "cell": "VocList.cellActions",
    "cls": "lt-c-del",
    "only": "table"
   },
   {
    "k": "doneDate",
    "label": "완료일",
    "type": "date",
    "table": false,
    "panel": false,
    "aliases": [
     "종료일",
     "해결일",
     "closeddate"
    ],
    "w": 14
   },
   {
    "k": "stage",
    "label": "단계",
    "table": false,
    "panel": false,
    "aliases": [
     "발생 단계"
    ],
    "w": 14
   },
   {
    "k": "severity",
    "label": "심각도",
    "table": false,
    "panel": false,
    "w": 12
   }
  ],
  "filters": [
   {
    "k": "domain",
    "type": "domain",
    "el": "vocDomainFilter"
   },
   {
    "k": "system",
    "type": "system",
    "el": "vocSubsystemFilter"
   },
   {
    "k": "judge",
    "type": "select",
    "label": "판정",
    "opts": "Metrics.VOC_JUDGE",
    "of": "Metrics.judgeOf",
    "count": true,
    "all": "전체 판정",
    "el": "vocJudgeFilter"
   }
  ],
  "chips": {
   "list": [
    [
     "ALL",
     "전체",
     ""
    ],
    [
     "지연",
     "지연",
     "chip-delayed"
    ],
    [
     "진행전",
     "진행전",
     "chip-ready"
    ],
    [
     "진행",
     "진행",
     "chip-progress"
    ],
    [
     "완료",
     "완료",
     "chip-completed"
    ],
    [
     "보류",
     "보류",
     "chip-hold"
    ],
    [
     "삭제",
     "삭제",
     "chip-del"
    ]
   ],
   "of": "VocList.chipOf"
  },
  "idPrefix": "VOC"
 },
 "defect": {
  "obj": "DefectList",
  "table": "defectTable",
  "file": "simple/simple-defects.js",
  "data": "defectData",
  "tab": "tab-defects",
  "title": "title",
  "owner": "requester",
  "status": [
   "진행전",
   "진행",
   "완료",
   "보류",
   "삭제"
  ],
  "dates": [
   "regDate",
   "dueDate",
   "doneDate"
  ],
  "redraw": [
   "DefectList.render",
   "renderDashboard",
   "renderPhaseMatrix"
  ],
  "cols": [
   {
    "k": "id",
    "label": "ID",
    "cls": "lt-c-id",
    "bold": true,
    "ro_panel": true,
    "aliases": [
     "결함ID",
     "결함 id",
     "defect id"
    ],
    "w": 14
   },
   {
    "k": "system",
    "label": "서브시스템",
    "type": "system",
    "cls": "lt-c-sys",
    "aliases": [
     "파트",
     "시스템"
    ],
    "w": 16
   },
   {
    "k": "testStage",
    "label": "테스트 구분",
    "type": "select",
    "opts": "DefectList.STAGES",
    "default": "통합테스트",
    "cls": "lt-c-stage",
    "aliases": [
     "테스트구분",
     "테스트단계",
     "단계",
     "구분",
     "stage"
    ],
    "w": 16
   },
   {
    "k": "title",
    "label": "제목",
    "cls": "lt-c-title",
    "panel": "wide",
    "ph": "결함 제목 입력",
    "aliases": [
     "결함 제목",
     "결함제목",
     "결함명",
     "결함 내용",
     "내용"
    ],
    "w": 36
   },
   {
    "k": "detail",
    "label": "상세 내역",
    "cls": "lt-c-detail",
    "ph": "상세 내역 입력",
    "panel": "wide",
    "aliases": [
     "상세내역",
     "상세설명",
     "상세"
    ],
    "w": 34
   },
   {
    "k": "requester",
    "label": "요청자",
    "cls": "lt-c-who",
    "ph": "요청자",
    "aliases": [
     "제기자",
     "보고자"
    ],
    "w": 14
   },
   {
    "k": "owner",
    "label": "담당자",
    "cls": "lt-c-who",
    "ph": "담당자",
    "aliases": [
     "조치자",
     "조치 담당",
     "담당"
    ],
    "w": 12
   },
   {
    "k": "regDate",
    "label": "등록일",
    "type": "date",
    "cls": "lt-c-date",
    "aliases": [
     "접수일",
     "접수일자",
     "발생일",
     "regdate",
     "reqdate"
    ],
    "w": 14
   },
   {
    "k": "dueDate",
    "label": "완료 예정일",
    "type": "date",
    "cls": "lt-c-date",
    "aliases": [
     "완료예정일",
     "완료목표일",
     "목표완료일",
     "목표일",
     "targetdate"
    ],
    "w": 14
   },
   {
    "k": "judge",
    "label": "판정",
    "type": "select",
    "opts": "DefectList.JUDGES",
    "default": "결함(일반)",
    "cls": "lt-c-judge",
    "aliases": [
     "결함판정",
     "심각도",
     "중요도",
     "defectjudge",
     "severity"
    ],
    "w": 14
   },
   {
    "k": "status",
    "label": "진행 상태",
    "type": "select",
    "opts": "DefectList.STATUSES",
    "default": "진행전",
    "cls": "lt-c-status",
    "tag": true,
    "aliases": [
     "처리상태",
     "처리 상태",
     "상태",
     "조치상태",
     "결함상태",
     "defectstatus"
    ],
    "w": 12
   },
   {
    "k": "action",
    "label": "조치 내용",
    "cls": "lt-c-action",
    "panel": "wide",
    "ph": "원인 및 조치 내용",
    "aliases": [
     "원인 및 조치 내용",
     "원인/조치내용",
     "원인/재현절차",
     "재현 절차",
     "조치내용",
     "재현절차",
     "비고",
     "reprosteps",
     "desc"
    ],
    "w": 38
   },
   {
    "k": "_attach",
    "label": "첨부",
    "cell": "DefectList.cellAttach",
    "cls": "u-tc",
    "only": "table",
    "edition": "workgroup"
   },
   {
    "k": "_act",
    "label": "패치·삭제",
    "cell": "DefectList.cellActions",
    "cls": "lt-c-del u-tc",
    "only": "table"
   },
   {
    "k": "doneDate",
    "label": "완료일",
    "type": "date",
    "table": false,
    "aliases": [
     "조치완료일",
     "종료일",
     "closeddate"
    ],
    "w": 14
   },
   {
    "k": "cause",
    "label": "원인",
    "table": false,
    "panel": "wide",
    "w": 24
   }
  ],
  "filters": [
   {
    "k": "domain",
    "type": "domain",
    "el": "defectDomainFilter"
   },
   {
    "k": "system",
    "type": "system",
    "el": "defectSubsystemFilter"
   },
   {
    "k": "testStage",
    "type": "select",
    "label": "테스트 구분",
    "opts": "DefectList.STAGES",
    "of": "DefectList.stageOf",
    "all": "전체 구분",
    "el": "defectStageFilter"
   },
   {
    "k": "judge",
    "type": "select",
    "label": "판정",
    "opts": "DefectList.JUDGES",
    "of": "DefectList._getJudge",
    "all": "전체 판정",
    "el": "defectJudgeFilter"
   },
   {
    "k": "sort",
    "type": "sort",
    "label": "정렬",
    "opts": [
     [
      "default",
      "등록순"
     ],
     [
      "judge",
      "판정순"
     ],
     [
      "due",
      "완료 예정일순"
     ]
    ],
    "el": "defectSortFilter"
   },
   {
    "k": "q",
    "type": "search",
    "el": "defectSearchInput",
    "ph": "결함명 · 요청자 검색",
    "fields": [
     "id",
     "title",
     "detail",
     "requester",
     "cause",
     "action"
    ]
   }
  ],
  "chips": {
   "list": [
    [
     "ALL",
     "전체",
     ""
    ],
    [
     "진행전",
     "진행전",
     "chip-ready"
    ],
    [
     "진행",
     "진행",
     "chip-progress"
    ],
    [
     "완료",
     "완료",
     "chip-completed"
    ],
    [
     "보류",
     "보류",
     "chip-hold"
    ],
    [
     "삭제",
     "삭제",
     "chip-del"
    ]
   ],
   "of": "DefectList.chipOf",
   "allHides": [
    "삭제"
   ]
  },
  "idPrefix": "DEF"
 },
 "patch": {
  "obj": "PatchList",
  "table": "patchTable",
  "file": "simple/simple-patch.js",
  "data": "patchData",
  "tab": "tab-patch",
  "title": "title",
  "owner": "",
  "status": [
   "진행전",
   "완료",
   "보류",
   "취소"
  ],
  "dates": [
   "patchDate"
  ],
  "redraw": [
   "PatchList.render",
   "SimpleDashboardV2.renderOps"
  ],
  "cols": [
   {
    "k": "id",
    "label": "ID",
    "bold": true,
    "ro_panel": true,
    "aliases": [
     "패치ID"
    ],
    "w": 14
   },
   {
    "k": "patchDate",
    "label": "패치일자",
    "type": "date",
    "cls": "patch-c-date",
    "aliases": [
     "일자",
     "날짜",
     "패치일"
    ],
    "w": 14
   },
   {
    "k": "system",
    "label": "서브시스템",
    "type": "system",
    "cls": "patch-c-sys",
    "aliases": [
     "파트",
     "시스템"
    ],
    "w": 16
   },
   {
    "k": "title",
    "label": "패치 내용",
    "cls": "lt-c-title",
    "panel": "wide",
    "ph": "패치 내용을 입력하세요...",
    "aliases": [
     "패치내용",
     "내용",
     "제목"
    ],
    "w": 44
   },
   {
    "k": "detail",
    "label": "상세 내역",
    "cls": "lt-c-detail",
    "ph": "상세 내역 입력...",
    "panel": "wide",
    "aliases": [
     "상세내역",
     "상세설명",
     "상세"
    ],
    "w": 34
   },
   {
    "k": "targets",
    "label": "패치대상",
    "type": "targets",
    "cell": "PatchList.cellTargets",
    "cls": "u-tc",
    "panel": false,
    "aliases": [
     "대상",
     "패치대상(복수선택)",
     "패치대상 (복수 선택)"
    ],
    "w": 22
   },
   {
    "k": "status",
    "label": "진행 상태",
    "type": "select",
    "opts": "PatchList.STATUSES_ALL",
    "default": "진행전",
    "cls": "u-tc",
    "tag": "PatchList.statusCls",
    "aliases": [
     "상태",
     "처리상태"
    ],
    "w": 12
   },
   {
    "k": "_src",
    "label": "출처",
    "cell": "PatchList.cellSource",
    "cls": "u-tc",
    "only": "table"
   },
   {
    "k": "_act",
    "label": "삭제",
    "cell": "PatchList.cellActions",
    "cls": "u-tc",
    "only": "table"
   },
   {
    "k": "sourceType",
    "label": "출처 구분",
    "table": false,
    "ro_panel": true,
    "show": "sourceType",
    "excel": false
   },
   {
    "k": "sourceId",
    "label": "출처 ID",
    "table": false,
    "ro_panel": true,
    "show": "sourceId",
    "excel": false
   }
  ],
  "filters": [
   {
    "k": "domain",
    "type": "domain",
    "el": "patchDomainFilter"
   },
   {
    "k": "system",
    "type": "system",
    "el": "patchSysFilter"
   },
   {
    "k": "target",
    "type": "select",
    "label": "패치대상",
    "opts": "PatchList.TARGETS",
    "test": "PatchList.hasTarget",
    "all": "전체 대상",
    "el": "patchTgtFilter"
   },
   {
    "k": "q",
    "type": "search",
    "el": "patchSearchInput",
    "ph": "패치 내용 · ID 검색",
    "fields": [
     "id",
     "patchDate",
     "system",
     "title",
     "detail",
     "sourceId"
    ]
   }
  ],
  "chips": {
   "list": [
    [
     "ALL",
     "전체",
     ""
    ],
    [
     "진행전",
     "진행전",
     "chip-ready"
    ],
    [
     "완료",
     "완료",
     "chip-completed"
    ],
    [
     "보류",
     "보류",
     "chip-hold"
    ],
    [
     "취소",
     "취소",
     "chip-del"
    ]
   ],
   "of": "PatchList.chipOf"
  },
  "idPrefix": "PAT"
 },
 "dep": {
  "obj": "DepList",
  "table": "depTable",
  "file": "modules/dependency/dep-list.js",
  "data": "dependencyData",
  "tab": "tab-dep",
  "title": "title",
  "owner": "owner",
  "status": [
   "요청전",
   "요청",
   "진행",
   "완료",
   "취소"
  ],
  "dates": [
   "regDate",
   "needDate",
   "promiseDate",
   "doneDate"
  ],
  "redraw": [
   "DepList.render",
   "MenuBadges.refresh"
  ],
  "cols": [
   {
    "k": "id",
    "label": "ID",
    "cls": "lt-c-id",
    "bold": true,
    "ro_panel": true,
    "aliases": [
     "의존ID"
    ],
    "w": 12
   },
   {
    "k": "dir",
    "label": "방향",
    "type": "select",
    "opts": "Metrics.DEP_DIR",
    "default": "받음",
    "cls": "dep-c-dir",
    "w": 8,
    "more": true
   },
   {
    "k": "type",
    "label": "유형",
    "type": "select",
    "opts": "Metrics.DEP_TYPES",
    "default": "부서 협조",
    "cls": "dep-c-type",
    "w": 12,
    "more": true
   },
   {
    "k": "systems",
    "label": "관련 서브시스템",
    "type": "systems",
    "cell": "DepList.cellSystems",
    "cls": "dep-c-sys",
    "aliases": [
     "서브시스템"
    ],
    "w": 16,
    "panel": false
   },
   {
    "k": "title",
    "label": "내용",
    "cls": "lt-c-title",
    "panel": "wide",
    "ph": "받거나 넘겨줄 것",
    "aliases": [
     "의존 내용",
     "제목"
    ],
    "w": 40
   },
   {
    "k": "detail",
    "label": "완료 기준 (산출물)",
    "cls": "lt-c-detail",
    "ph": "완료 기준 (산출물)",
    "panel": "wide",
    "aliases": [
     "완료 기준",
     "산출물",
     "필요 산출물"
    ],
    "w": 28,
    "more": true
   },
   {
    "k": "party",
    "label": "상대 부서 · 업체",
    "cls": "dep-c-party",
    "aliases": [
     "상대 부서",
     "상대",
     "연관 부서"
    ],
    "w": 20
   },
   {
    "k": "tasks",
    "label": "관련 Task · 일반작업",
    "type": "tasks",
    "cell": "DepList.cellTasks",
    "cls": "dep-c-links",
    "aliases": [
     "관련 Task",
     "연관 WBS",
     "Task"
    ],
    "w": 24,
    "panel": false
   },
   {
    "k": "owner",
    "label": "담당자",
    "cls": "dep-c-owner",
    "list": "depOwnerList",
    "w": 12
   },
   {
    "k": "needDate",
    "label": "필요일",
    "type": "date",
    "cell": "DepList.cellNeed",
    "cls": "lt-c-date",
    "w": 12,
    "panel": false
   },
   {
    "k": "promiseDate",
    "label": "회신 예정일",
    "type": "date",
    "cls": "lt-c-date",
    "aliases": [
     "약속일"
    ],
    "w": 12,
    "more": true
   },
   {
    "k": "status",
    "label": "진행 상태",
    "type": "select",
    "opts": "Metrics.DEP_STATUS",
    "default": "요청전",
    "cls": "lt-c-status",
    "tag": "DepList.statusCls",
    "aliases": [
     "상태"
    ],
    "w": 10
   },
   {
    "k": "_warn",
    "label": "경고",
    "cell": "DepList.cellWarn",
    "cls": "dep-c-warn",
    "only": "table"
   },
   {
    "k": "_check",
    "label": "최근 확인일",
    "cell": "DepList.cellCheck",
    "cls": "dep-c-check",
    "only": "table"
   },
   {
    "k": "_act",
    "label": "삭제",
    "cell": "DepList.cellActions",
    "cls": "lt-c-del",
    "only": "table"
   },
   {
    "k": "cat",
    "label": "작업 분류",
    "table": false,
    "panel": true,
    "w": 14,
    "type": "select",
    "opts": "DepList.catOpts",
    "show": "type=일반작업",
    "more": true
   },
   {
    "k": "partyContact",
    "label": "상대 담당자 · 연락처",
    "table": false,
    "w": 22,
    "more": true
   },
   {
    "k": "regDate",
    "label": "요청일",
    "type": "date",
    "table": false,
    "w": 12,
    "more": true
   },
   {
    "k": "doneDate",
    "label": "완료일",
    "type": "date",
    "table": false,
    "w": 12,
    "more": true
   }
  ],
  "filters": [
   {
    "k": "domain",
    "type": "domain",
    "el": "depDomainFilter",
    "of": "DepList.domainsOf"
   },
   {
    "k": "system",
    "type": "system",
    "el": "depSysFilter",
    "of": "DepList.sysOf"
   },
   {
    "k": "type",
    "type": "select",
    "label": "유형",
    "opts": "Metrics.DEP_TYPES",
    "all": "전체 유형",
    "el": "depTypeFilter"
   },
   {
    "k": "owner",
    "type": "select",
    "label": "담당자",
    "opts": [
     [
      "ME",
      "나"
     ]
    ],
    "test": "DepList.ownerHit",
    "all": "전체",
    "el": "depOwnerFilter"
   },
   {
    "k": "q",
    "type": "search",
    "el": "depSearchInput",
    "ph": "내용 · ID · 상대 검색",
    "fields": [
     "id",
     "title",
     "detail",
     "party",
     "partyContact",
     "owner",
     "tasks",
     "cat"
    ]
   }
  ],
  "chips": {
   "list": [
    [
     "ALL",
     "전체",
     ""
    ],
    [
     "OPEN",
     "미완료",
     "chip-ready"
    ],
    [
     "late",
     "지연",
     "chip-delayed"
    ],
    [
     "warn",
     "주의",
     "chip-hold"
    ],
    [
     "stale",
     "미확인",
     "chip-hold"
    ],
    [
     "요청전",
     "요청전",
     "chip-ready"
    ],
    [
     "요청",
     "요청",
     "chip-hold"
    ],
    [
     "진행",
     "진행",
     "chip-progress"
    ],
    [
     "완료",
     "완료",
     "chip-completed"
    ],
    [
     "취소",
     "취소",
     "chip-del"
    ]
   ],
   "of": "DepList.chipOf"
  },
  "idPrefix": "DEP"
 },
 "deliv": {
  "obj": "DelivList",
  "table": "delivTable",
  "file": "modules/deliverable/deliverables.js",
  "data": "deliverablesData",
  "tab": "tab-deliverables",
  "title": "name",
  "owner": "owner",
  "status": [
   "작성전",
   "작성중",
   "검토요청",
   "보완완료"
  ],
  "dates": [
   "dueDate",
   "doneDate"
  ],
  "redraw": [
   "DelivList.render",
   "renderDashboard",
   "renderPhaseMatrix"
  ],
  "cols": [
   {
    "k": "round",
    "label": "제출 차수",
    "type": "select",
    "opts": "getActiveDeliverableRounds",
    "redraw": true,
    "aliases": [
     "제출차수", "제출회차",
     "차수"
    ],
    "w": 12
   },
   {
    "k": "system",
    "label": "서브시스템",
    "type": "system",
    "redraw": true,
    "aliases": [
     "서브시스템명",
     "구분"
    ],
    "w": 16
   },
   {
    "k": "phase",
    "label": "단계구분",
    "type": "select",
    "opts": "DelivList.PHASES",
    "aliases": [
     "단계 구분",
     "단계"
    ],
    "w": 16
   },
   {
    "k": "name",
    "label": "산출물명",
    "panel": "wide",
    "aliases": [
     "산출물 명칭"
    ],
    "w": 32
   },
   {
    "k": "dueDate",
    "label": "제출 예정일",
    "type": "date",
    "redraw": true,
    "aliases": [
     "계획제출일",
     "계획일자",
     "계획일",
     "pdate"
    ],
    "w": 16
   },
   {
    "k": "doneDate",
    "label": "제출일",
    "type": "date",
    "redraw": true,
    "aliases": [
     "실제제출일",
     "실제일자",
     "실제일",
     "adate"
    ],
    "w": 16
   },
   {
    "k": "status",
    "label": "진행 상태",
    "type": "select",
    "opts": [
     "작성전",
     "작성중",
     "검토요청",
     "보완완료"
    ],
    "default": "작성전",
    "redraw": true,
    "aliases": [
     "진행상태",
     "상태"
    ],
    "w": 14
   },
   {
    "k": "owner",
    "label": "담당자",
    "aliases": [
     "작성자",
     "manager"
    ],
    "w": 14
   },
   {
    "k": "_attach",
    "label": "첨부",
    "cell": "DelivList.cellAttach",
    "cls": "u-tc",
    "only": "table",
    "edition": "workgroup"
   },
   {
    "k": "note",
    "label": "비고",
    "panel": "wide",
    "aliases": [
     "검토의견 및 조치내역",
     "검토 의견 및 보완 조치내역",
     "검토의견",
     "remarks"
    ],
    "w": 36
   },
   {
    "k": "_act",
    "label": "삭제",
    "cell": "DelivList.cellActions",
    "only": "table"
   }
  ],
  "filters": [
   {
    "k": "domain",
    "type": "domain",
    "el": "delivDomainFilter"
   },
   {
    "k": "system",
    "type": "system",
    "el": "delivSubsystemFilter"
   },
   {
    "k": "round",
    "type": "select",
    "label": "제출 차수",
    "opts": "getActiveDeliverableRounds",
    "all": "전체 차수",
    "el": "delivRoundFilter"
   },
   {
    "k": "q",
    "type": "search",
    "el": "delivNameSearchInput",
    "ph": "산출물명 검색",
    "fields": [
     "name"
    ]
   }
  ],
  "chips": {
   "list": [
    [
     "ALL",
     "전체",
     ""
    ],
    [
     "지연",
     "지연",
     "chip-delayed"
    ],
    [
     "작성전",
     "작성전",
     "chip-ready"
    ],
    [
     "작성중",
     "작성중",
     "chip-progress"
    ],
    [
     "검토요청",
     "검토요청",
     "chip-hold"
    ],
    [
     "보완완료",
     "보완완료",
     "chip-completed"
    ]
   ],
   "of": "DelivList.chipOf"
  }
 },
 "action": {
  "obj": "ActionList",
  "table": "actionTable",
  "file": "modules/meeting/meeting-actions.js",
  "data": "meetingsData",
  "rows": "actionItems",
  "title": "title",
  "owner": "owner",
  "status": [
   "진행",
   "완료",
   "삭제"
  ],
  "dates": [
   "dueDate"
  ],
  "redraw": [
   "ActionList.render",
   "MenuBadges.refresh"
  ],
  "cols": [
   {
    "k": "_no",
    "label": "No",
    "cell": "ActionList.cellNo",
    "only": "table",
    "cls": "ai-c",
    "hw": 40
   },
   {
    "k": "id",
    "label": "ID",
    "ro": true,
    "ro_panel": true,
    "cls": "ai-c ai-id",
    "hw": 85
   },
   {
    "k": "system",
    "label": "서브시스템",
    "cell": "ActionList.cellSys",
    "cls": "ai-c",
    "hw": 95,
    "panel": false
   },
   {
    "k": "meetingTitle",
    "label": "연계 회의명",
    "cell": "ActionList.cellMeeting",
    "only": "table",
    "hw": 180
   },
   {
    "k": "meetingDate",
    "label": "회의일자",
    "ro": true,
    "only": "table",
    "cls": "ai-c ai-sm",
    "hw": 95
   },
   {
    "k": "title",
    "label": "Action Item 명칭",
    "ro": true,
    "ro_panel": true,
    "panel": "wide",
    "cls": "ai-title"
   },
   {
    "k": "content",
    "label": "세부 Task 내용",
    "ro": true,
    "ro_panel": true,
    "panel": "wide",
    "dash": true,
    "cls": "ai-sm ai-sub"
   },
   {
    "k": "requester",
    "label": "요청자",
    "ro": true,
    "ro_panel": true,
    "dash": true,
    "cls": "ai-c ai-sm",
    "hw": 90
   },
   {
    "k": "owner",
    "label": "담당자",
    "ro": true,
    "ro_panel": true,
    "dash": true,
    "cls": "ai-c ai-id",
    "hw": 95
   },
   {
    "k": "dueDate",
    "label": "완료 예정일",
    "cell": "ActionList.cellDue",
    "ro_panel": true,
    "cls": "ai-c",
    "hw": 105
   },
   {
    "k": "status",
    "label": "진행 상태",
    "type": "select",
    "opts": "ActionList.STATUSES",
    "cell": "ActionList.cellStatus",
    "cls": "ai-c ai-act",
    "hw": 120
   }
  ],
  "filters": [
   {
    "k": "system",
    "type": "system",
    "el": "aiFilterSubsystem",
    "of": "ActionList.sysOf"
   },
   {
    "k": "owner",
    "type": "select",
    "label": "담당자",
    "opts": "ActionList.ownerOpts",
    "own": true,
    "all": "전체 담당자",
    "el": "aiFilterAssignee"
   },
   {
    "k": "q",
    "type": "search",
    "el": "aiSearchInput",
    "ph": "Action Item명 · 내용 · 회의명 검색",
    "fields": [
     "id",
     "title",
     "content",
     "requester",
     "owner",
     "meetingTitle"
    ]
   }
  ],
  "chips": {
   "list": [
    [
     "ALL",
     "전체",
     ""
    ],
    [
     "지연",
     "지연",
     "chip-delayed"
    ],
    [
     "진행전",
     "진행전",
     "chip-ready"
    ],
    [
     "진행",
     "진행",
     "chip-progress"
    ],
    [
     "완료",
     "완료",
     "chip-completed"
    ]
   ],
   "of": "ActionList.chipOf"
  }
 },
 "meeting": {
  "obj": "MeetingList",
  "table": "meetingTable",
  "file": "modules/meeting/meeting-schedule.js",
  "data": "meetingsData",
  "title": "title",
  "owner": "host",
  "status": [
   "예정",
   "진행",
   "완료",
   "취소"
  ],
  "dates": [
   "date"
  ],
  "redraw": [
   "MeetingList.render"
  ],
  "cols": [
   {
    "k": "_no",
    "label": "No",
    "cell": "MeetingList.cellNo",
    "only": "table",
    "cls": "u-tc",
    "hw": 45
   },
   {
    "k": "system",
    "label": "서브시스템",
    "cell": "MeetingList.cellSys",
    "cls": "u-tc",
    "hw": 100
   },
   {
    "k": "title",
    "label": "회의 제목",
    "cell": "MeetingList.cellTitle"
   },
   {
    "k": "date",
    "label": "회의 일자",
    "ro": true,
    "cls": "u-tc u-bold",
    "hw": 105
   },
   {
    "k": "startTime",
    "label": "회의 시간",
    "cell": "MeetingList.cellTime",
    "cls": "u-tc",
    "hw": 110
   },
   {
    "k": "location",
    "label": "회의 장소",
    "ro": true,
    "dash": true,
    "hw": 180
   },
   {
    "k": "host",
    "label": "주관/발표",
    "ro": true,
    "dash": true,
    "cls": "u-tc",
    "hw": 100
   },
   {
    "k": "status",
    "label": "진행 상태",
    "cell": "MeetingList.cellStatus",
    "cls": "u-tc",
    "hw": 85
   },
   {
    "k": "_act",
    "label": "관리",
    "cell": "MeetingList.cellActions",
    "only": "table",
    "cls": "u-tc u-nowrap",
    "hw": 150
   }
  ],
  "filters": [
   {
    "k": "system",
    "type": "system",
    "el": "meetingFilterSubsystem"
   },
   {
    "k": "date",
    "type": "month",
    "label": "회의 월",
    "opts": "MeetingList.monthOpts",
    "all": "전체 월",
    "el": "meetingFilterMonth"
   },
   {
    "k": "q",
    "type": "search",
    "el": "meetingSearchInput",
    "ph": "회의 제목 · 장소 · 주관자 검색",
    "fields": [
     "title",
     "location",
     "host",
     "system",
     "notes"
    ]
   }
  ],
  "chips": {
   "list": [
    [
     "ALL",
     "전체",
     ""
    ],
    [
     "예정",
     "예정",
     "chip-ready"
    ],
    [
     "진행",
     "진행",
     "chip-progress"
    ],
    [
     "완료",
     "완료",
     "chip-completed"
    ],
    [
     "취소",
     "취소",
     "chip-hold"
    ]
   ],
   "of": "MeetingList.chipOf"
  },
  "onFilter": "MeetingManager.onFilterChanged"
 },
 "member": {
  "obj": "MemberList",
  "table": "memberTable",
  "file": "modules/master/users.js",
  "data": "projectUsers",
  "title": "name",
  "owner": "",
  "rowKey": "empNo",
  "redraw": [
   "MemberList.render"
  ],
  "cols": [
   {
    "k": "empNo",
    "label": "멤버 ID (멤버 선택 ID)",
    "aliases": [
     "멤버 ID",
     "id",
     "사번",
     "멤버id"
    ],
    "cell": "MemberList.cellEmpNo",
    "hw": 130
   },
   {
    "k": "name",
    "label": "성명",
    "aliases": [
     "이름",
     "멤버명"
    ],
    "hw": 120,
    "inCls": "mem-in-name"
   },
   {
    "k": "role",
    "label": "권한 등급",
    "aliases": [
     "시스템 권한 등급 (4단계 RBAC)",
     "권한",
     "역할"
    ],
    "type": "select",
    "opts": "AuthManager.ROLES",
    "cell": "MemberList.cellRole",
    "hw": 260
   },
   {
    "k": "subsystem",
    "label": "담당 서브시스템",
    "aliases": [
     "담당서브시스템",
     "서브시스템",
     "담당파트"
    ],
    "cell": "MemberList.cellSubsystem",
    "hw": 150
   },
   {
    "k": "dept",
    "label": "소속 부서 / 담당 역할",
    "aliases": [
     "소속부서/담당역할",
     "소속부서",
     "부서",
     "담당역할"
    ]
   },
   {
    "k": "lang",
    "label": "언어",
    "aliases": [
     "language"
    ],
    "type": "select",
    "opts": [
     "ko",
     "en"
    ],
    "default": "ko",
    "cell": "MemberList.cellLang",
    "hw": 100
   },
   {
    "k": "_pwd",
    "label": "암호 변경 / 초기화",
    "cell": "MemberList.cellPwd",
    "only": "table",
    "hw": 260
   },
   {
    "k": "_dl",
    "label": "다운로드",
    "tip": "엑셀 · 워드 · PPT · 백업 · 첨부 내려받기 (PM 이상이 정함)",
    "cell": "MemberList.cellDownload",
    "only": "table",
    "edition": "workgroup",
    "hw": 80
   },
   {
    "k": "_act",
    "label": "삭제",
    "cell": "MemberList.cellActions",
    "only": "table",
    "hw": 55
   }
  ]
 },
 "adminMember": {
  "obj": "AdminMemberList",
  "table": "adminMemberTable",
  "file": "modules/admin/user-admin.js",
  "data": "projectUsers",
  "title": "name",
  "owner": "",
  "rowKey": "empNo",
  "cols": [
   {
    "k": "empNo",
    "label": "멤버 ID",
    "ro": true,
    "bold": true,
    "hw": 110
   },
   {
    "k": "name",
    "label": "이름",
    "ro": true,
    "hw": 130
   },
   {
    "k": "dept",
    "label": "부서",
    "ro": true,
    "hw": 200
   },
   {
    "k": "projectRoles",
    "label": "참여 프로젝트 · 역할 · 담당 서브시스템",
    "cell": "AdminMemberList.cellProjects"
   },
   {
    "k": "pwdDefault",
    "label": "암호",
    "cell": "AdminMemberList.cellPwd",
    "cls": "u-tc",
    "hw": 96
   },
   {
    "k": "_act",
    "label": "관리",
    "cell": "AdminMemberList.cellActions",
    "only": "table",
    "cls": "u-nowrap u-tc",
    "hw": 120
   }
  ],
  "filters": [
   {
    "k": "q",
    "type": "search",
    "el": "uaSearch",
    "ph": "멤버 ID · 이름 · 부서 검색",
    "fields": [
     "empNo",
     "name",
     "dept"
    ]
   },
   {
    "k": "project",
    "type": "select",
    "label": "프로젝트",
    "opts": "AdminMemberList.projectOpts",
    "own": true,
    "test": "AdminMemberList.projectHit",
    "all": "전체 프로젝트",
    "el": "uaProjectFilter"
   }
  ]
 },
 "staff": {
  "obj": "StaffList",
  "table": "staffTable",
  "file": "modules/staffing/staffing.js",
  "data": "staffingData",
  "tab": "tab-staffing",
  "title": "name",
  "owner": "",
  "grid": true,
  "cols": [
   {
    "k": "subsystem",
    "label": "서브시스템",
    "type": "system"
   },
   {
    "k": "empNo",
    "label": "멤버 ID",
    "table": false
   },
   {
    "k": "name",
    "label": "이름"
   },
   {
    "k": "company",
    "label": "소속",
    "aliases": [
     "회사"
    ]
   },
   {
    "k": "role",
    "label": "역할"
   },
   {
    "k": "inDate",
    "label": "투입일",
    "type": "date"
   },
   {
    "k": "outDate",
    "label": "철수일",
    "type": "date"
   }
  ]
 }
}/*LIST-JSON*/;
window.LISTS = LISTS;

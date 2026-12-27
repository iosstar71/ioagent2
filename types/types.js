// =============================================================================
// 공용 자료형 (JSDoc @typedef 만 — 실행되는 코드 없음, 배포본에 넣지 않음)
//  편집기(VS Code 등)와 `npx -p typescript tsc -p jsconfig.json` 이 계산 엔진을 검사할 때 씀. 필드 정의는 docs/DATA_MODEL.md
// =============================================================================

/**
 * @typedef {Object} WbsTask
 * @property {string} [id]             WBS ID (예: "1.1.2")
 * @property {number} [level]          계층 레벨 (1~5)
 * @property {string} [system]         서브시스템명
 * @property {string} [name]           과업(Task)명
 * @property {number|string} [weight]  가중치 (소수점 1자리)
 * @property {string} [reqId]          연계 요구사항 ID
 * @property {string} [pStart]         계획 시작일 (YYYY-MM-DD)
 * @property {string} [pEnd]           계획 종료일 (YYYY-MM-DD)
 * @property {string} [aStart]         실적 시작일 (YYYY-MM-DD)
 * @property {string} [aEnd]           실적 종료일 (YYYY-MM-DD)
 * @property {number|string} [pProg]   계획 진척률 (0~100)
 * @property {number|string} [aProg]   실적 진척률 (0~100)
 * @property {string} [owner]          담당자 (멤버 ID)
 * @property {string} [output]         산출물 / 조치계획
 * @property {string} [pred]           선행 Task WBS ID (쉼표로 최대 3개)
 * @property {Object<string, string[]>} [bHist] 기준선 번호 → [계획 시작, 계획 종료]
 * @property {string} [bStart]         비교 기준선 시작 (계산값)
 * @property {string} [bEnd]           비교 기준선 종료 (계산값)
 * @property {boolean} [isLeaf]        최하위(Leaf) 노드 여부
 * @property {string} [status]         계산된 상태 ("진행전" | "진행" | "완료" | "지연")
 * @property {string} [_uid]           행 열쇠 (바뀌지 않음)
 * @property {number|string} [weightScore] 가중치 점수 (빈 칸 = 1, 0 = 상위 진척률에서 뺌)
 * @property {string} [phaseKey]       L2 만: 유형의 표준 단계 key
 * @property {string} [reqUid]         연계 요구사항의 행 열쇠
 * @property {string[]} [predUids]     선행 Task 의 행 열쇠
 * @property {boolean} [predOk]        의도한 겹침 (선행 일정 겹침 경고를 보지 않음)
 * @property {string} [aBy]            실적을 적은 사람
 * @property {string} [aAt]            실적을 적은 시각
 * @property {number} [_effDays]       계산값: 소요일수
 * @property {number} [_sumWeight]     계산값: 가중치 점수 (상위는 하위 합)
 * @property {number} [_effRawW]       계산값: 비중 (소요일수 × 점수)
 * @property {number} [_adjPct]        계산값: 프로젝트 전체 안의 몫 (%)
 */

/**
 * @typedef {Object} ReqItem
 * @property {string} [id]
 * @property {string} [system]
 * @property {string} [name]
 * @property {string} [type]
 * @property {string} [priority]
 * @property {string} [accept]         수용 여부
 * @property {string} [origin]
 * @property {string} [addedDate]
 * @property {string} [status]         "진행전" | "진행" | "완료" | "보류" | "삭제"
 */

/**
 * @typedef {Object} VocItem
 * @property {string} [id]
 * @property {string} [system]
 * @property {string} [judge]          판정: 미판정 · 결함 · 개선 요청 · 설명 종결 · 이슈
 * @property {string} [stage]          단계: 요건분석/설계 · 구현/단위테스트 · 통합테스트 · 안정화
 * @property {boolean} [stageManual]   단계를 직접 정함
 * @property {string} [severity]       심각도 (결함일 때)
 * @property {string} [priority]
 * @property {string} [title]
 * @property {string} [requester]
 * @property {string} [regDate]
 * @property {string} [dueDate]
 * @property {string} [status]         "진행전" | "진행" | "완료" | "보류" | "삭제"
 * @property {string} [doneDate]
 * @property {string} [action]
 */

/**
 * @typedef {Object} DeliverableItem
 * @property {number|string} [id]
 * @property {string} [round]          제출 차수
 * @property {string} [system]
 * @property {string} [phase]
 * @property {string} [name]
 * @property {string} [dueDate]
 * @property {string} [doneDate]
 * @property {string} [status]         "작성전" | "작성중" | "검토요청" | "보완완료"
 * @property {string} [owner]
 */

/**
 * @typedef {Object} SubsystemItem
 * @property {string} [code]
 * @property {string} name
 * @property {string} [domain]
 * @property {string} [type]           "SDLC" | "REQ"
 * @property {string} [sdlcCode]
 * @property {number|string} [weight]
 * @property {string} [pm]             담당 PL (멤버 ID)
 */

/**
 * @typedef {Object} SdlcPhase
 * @property {string} name
 * @property {string[]} [keywords]
 * @property {number} [weight]
 */

/**
 * @typedef {Object} SdlcSpec
 * @property {string} code
 * @property {string} name
 * @property {SdlcPhase[]} phases
 */

/**
 * @typedef {Object} ProjectConfig
 * @property {string} [projectName]
 * @property {string} [projectCode]
 * @property {string} [projectStartDate]
 * @property {string} [projectEndDate]
 * @property {string} [reportDate]
 * @property {number} [weekStartDay]
 * @property {number|string} [delayGap]
 * @property {number|string} [dueDays]
 * @property {{ok: number, warn: number}} [rateRule]   달성률 판정 기준(%)
 * @property {{date: string, name?: string}[]} [holidays]
 * @property {"CALENDAR"|"BUSINESS"} [progressBasis]
 * @property {"AUTO_SCORE"|"MANUAL"} [wbsWeightMode]
 * @property {boolean} [progressMgmt]   전체 진척률에 PMO 넣기
 */

/**
 * @typedef {Object} ProjectRole
 * @property {"SYS_ADMIN"|"PM"|"PMO"|"LEAD"|"MEMBER"|"VIEWER"} role
 * @property {string} subsystem
 * @property {string} [dept]
 */

/**
 * @typedef {Object} UserRow
 * @property {string} empNo
 * @property {string} name
 * @property {"SYS_ADMIN"|"PM"|"PMO"|"LEAD"|"MEMBER"|"VIEWER"} role
 * @property {string} [subsystem]
 * @property {string} [dept]
 * @property {string} [lang]
 * @property {Object.<string, ProjectRole>} [projectRoles]
 */

/**
 * @typedef {Object} ReqStats
 * @property {ReqItem[]} list
 * @property {number} total
 * @property {number} done
 * @property {number} prog
 * @property {number} rate
 */

/**
 * @typedef {Object} VocStats
 * @property {VocItem[]} list
 * @property {number} total
 * @property {number} done
 * @property {number} prog
 * @property {number} wait
 * @property {number} rate
 */

/**
 * @typedef {Object} DelivStats
 * @property {DeliverableItem[]} list
 * @property {number} total
 * @property {number} done
 * @property {number} ing
 * @property {number} rate
 */

/**
 * @typedef {Object} WeightGroup
 * @property {string} sys
 * @property {number} parent           L1 묶음이면 -1
 * @property {number[]} kids
 * @property {number} target
 * @property {number} [sum]
 */

/**
 * @typedef {Object} WeightCheckResult
 * @property {WeightGroup[]} groups
 * @property {Set<number>} badRows
 */

/**
 * @typedef {Object} WeekRange
 * @property {string} start            YYYY-MM-DD
 * @property {string} end              YYYY-MM-DD
 * @property {number} [weekNum]
 * @property {number} [year]
 * @property {string} [label]
 */

/**
 * @typedef {Object} WeightedProgressResult
 * @property {number} plan
 * @property {number} actual
 */

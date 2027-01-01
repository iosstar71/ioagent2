# PM Hub (IOSTAR-PM) 자료 정의

프로젝트 하나의 자료는 아래 묶음으로 저장된다. 정의는 한 곳 `static/js/core/datasets.js` (`DATASETS` — 화면 `DataRegistry.DEFS` 와 Workgroup 서버 `settings.DATASETS` 가 같은 JSON 을 읽음; 나눔 단위 `part` · 권한 종류 `scope` · 본문 칸 `body` · 이력 `history` · 체크아웃 `lock` · 최종 수정 표시 `stamp` · 등록자 `reg` · 보는 범위 `view` · 초기화 대상 `task` · 공통 `global`). 묶음이나 표시를 바꾸면 이 파일 한 곳만 고친다.
자료 모양 번호는 `projectConfig.schemaVersion` (지금 **2**, `core/migrate.js` 의 `Migrate.VERSION`).

**자료 모양을 바꿀 때 규칙**
1. 이 문서의 표를 먼저 고친다.
2. 예전 자료를 새 모양으로 바꾸는 단계를 `core/migrate.js` 에 추가하고 `Migrate.VERSION` 을 1 올린다.
3. 더 쓰지 않는 필드 · 함수 · 화면 문구는 같은 커밋에서 지운다.

## 1. 묶음 목록

| 키 | 내용 | 나눠 저장하는 기준 | 범위 |
|---|---|---|---|
| `projectConfig` | 프로젝트 설정 (아래 2장) | 없음 | 프로젝트 |
| `subsystemsMeta` | 서브시스템 목록 | 없음 | 프로젝트 |
| `standardDeliverablesMeta` | 단계별 표준 산출물 | 없음 | 프로젝트 |
| `projectUsers` | 멤버 | `empNo` | 프로젝트 |
| `wbsData` | WBS Task | `system` | 서브시스템 |
|  └ `weight` · `weightScore` | 자동 보정 모드: L1 · L2(서브시스템 · 단계) 몫 = `weight`(같은 묶음 형제끼리 비율, 빈 칸 = 1, 0 = 빠짐 — 화면 표 · 상세 패널에서 보이고 고침, 점검 `WBSEngine.phaseWeightIssues`), L3 이하 = 소요일수 × `weightScore`(L3 이하의 `weight` 는 수동 모드에서만 씀). 수동 모드: 모든 레벨 `weight` |
| `deliverablesData` | 산출물 | `system` | 서브시스템 |
| `reqMasterData` | 요구사항 | `system` | 서브시스템 |
| `vocData` | VOC · 결함 (판정 · 단계) | `system` | 서브시스템 |
| `defectData` | 테스트 결함 목록 | `system` | 서브시스템 |
| `patchData` | 패치 목록 | `system` | 서브시스템 |
| `dependencyData` | 외부 의존 | `system`(대표 서브시스템) | 서브시스템 |
| `actualsData` | 주별 실적 (WBS 를 저장할 때 서버 역할이 이번 주 것을 남기고, 지난 주 것은 PM · PL 이 WBS 화면에서 등록. 확정도 여기에) | `system` | 서브시스템 — PM 전체 · PL 담당 |
| `historyData` | 변경 이력 (VOC · 요구사항 · 결함 · 패치의 바뀌기 전 행 — 대상은 `datasets.js` 의 `history`) | `system` | SimpleL 은 화면이 저장할 때, Workgroup 은 서버만 기록 (화면이 보낸 것은 받지 않음) |
| `riskData` | 리스크 · 이슈 | `system`("" = 프로젝트 공통) | 서브시스템 — PM 전체 · PL 담당(`riskOwn`) · 공통은 PM |
| `staffingData` | 투입 인력 (관리자 · PM · PMO, 경영진은 성명 가림 요약 — Workgroup 서버는 다른 역할에 빈 목록, SimpleL 주고받기 파일에는 넣지 않음) | 없음 | 프로젝트 |
| `noticesData` | 공지 | `id` | 프로젝트 공유 |
| `communicationsData` | 게시판 글 | `id` | 프로젝트 공유 |
| `meetingsData` | 회의 · 회의록 · Action Item | `id` | 프로젝트 공유 |
| `weeklyReportsData` | 주간보고 | `id` | 주간보고 |
| `todosData` | 내 할 일 (본인만) — 연결 `link` `{type, id, uid}` 는 `uid`(그 기록의 `_uid`)로 찾음 | `id` | 개인 |
| `theme` | 화면 테마 (`light` · `dark` · `pop`) | 없음 | 개인 설정 |
| `processTypes` | SDLC · 개선과제 유형 라이브러리 (Admin) `{ sdlc: [], req: [], seen: [나중에 기본으로 더한 유형 중 이미 보여 준 코드] }` — 처음 값은 `WBSEngine.DEFAULT_SDLC_ORDER` · `DEFAULT_REQ_ORDER` | 없음 | 시스템 공통 |

서브시스템 이름이 들어가는 칸은 `datasets.js` 의 `sys`(없으면 나눔 단위가 system 인 묶음의 `system`) — 멤버 `subsystem` · 외부 의존 `system` `systems` · 투입 인력 `subsystem` · 회의 `system` `actionItems[].system` · 프로젝트 설정 `milestones[].scope` · 주간보고 `scopeValue`(범위 SYS) · `currentWeekTasks[].system` · `nextWeekTasks[].system`. 이름 바꾸기 · 지우기 확인은 이것으로 모든 자료를 찾음(`SubsysData`). 가중치 `weight` 빈 칸은 빈 칸 그대로 저장(계산 = 1). 기록 시각(`_upd` `aAt` `until` `log[].at` `pwdAt` `savedAt` `exportedAt` …)은 모두 「YYYY-MM-DD HH:MM:SS」 프로젝트 시간대 — 예전 ISO 값은 `DayUtil.norm` 으로 읽어 비교. 사람 칸은 `who` — 담당자 `owner` · 요청자 `requester` · 회의 `host` `actionItems[].owner/requester`: **멤버 ID** 로 저장(멤버가 아니면 글자), 화면 · 보고서는 이름(`Who.name`), 입력 · 엑셀은 이름 → ID(`Who.id`, 열 때 · `rebuildAll` 에서 `Who.toIds`), 「나인가」는 `RowRules.isMe` = 서버 `permission.is_me`(예전 이름 글자도 인정). 참석자 명단 `attendees[]` 은 글자

## 2. projectConfig

| 필드 | 뜻 |
|---|---|
| `systemTitle` · `projectName` · `fileCode` | 시스템 타이틀 · 프로젝트 이름 · **프로젝트 약칭**(눈에 보이는 ID — 목록 「[약칭] 이름」, 원본 파일 `<약칭>_<이름>.json`, 보낼 파일 `<약칭>_<아이디>_<날짜>.json`, 보고서 · 엑셀 이름 앞머리. 로컬 프로젝트 목록 항목에도 `code` 로 둠) |
| (내부 번호) | 프로젝트 내부 번호 `PRJ_<만든 시각>_<임의 값>` — 화면에는 약칭만 보임. 지운 번호를 다시 쓰지 않음 (`ProjectContext.newId` · 서버 `store.new_project_id`). 예전 `P001` 꼴도 그대로 씀 |
| `pastMembers` | 이 프로젝트에서 뺀 멤버의 이름 `{ 멤버 ID: 이름 }` — 그 사람이 담당했던 자료에 이름이 보이게 (`Who.left` · 서버 `note_left`). 프로젝트를 복사할 때 가져가지 않음 |
| `projectStartDate` · `projectEndDate` | 프로젝트 기간 (YYYY-MM-DD) |
| `reportDate` · `weekStartDay` | 기준일 · 한 주의 시작 요일 (0=일 … 5=금) |
| `timezone` | 프로젝트 시간대 (`Asia/Seoul` 같은 이름 또는 `+09:00`) — 오늘 · 주차 · 지연 판정과 화면에서 남기는 시각의 기준. 비우면 app.ini `timezone` · 이 PC (`DayUtil.tz`) |
| `weekNumbering` | 주차 표시 `{ basis: ANNUAL·PROJECT, multiYear: PREFIX·CONTINUE, format }` |
| `progressBasis` | 계획 진척률 산정 `CALENDAR` · `BUSINESS` |
| `progressMgmt` | 전체 진척률에 PMO(사업관리) 서브시스템을 넣을지 (기본 false = 제외, `WBSEngine.leftOut` · `sysShares`) |
| `delayGap` · `dueDays` | 지연 판정 차이(%p, 없으면 1) · 마감 임박 일수(없으면 7) |
| `holidays` | 공휴일 · 비작업일 목록 |
| `domains` | 도메인 이름 목록 (최대 12 — `DOMAIN_MAX`) |
| `maxDeliverableRounds` | 산출물 제출 차수 (1~4) |
| `customSdlcTypes` | 이 프로젝트의 SDLC 유형 사본 (단계 가중치 · 계획 일정 포함). 기본 정의는 `WBSEngine.DEFAULT_SDLC_PRESETS` |
| `activeSdlcCodes` | 서브시스템들이 쓰는 SDLC 유형 코드 (자동으로 맞춤, 최대 4개). 미리 고르지 않음 |
| `activeReqPreset` · `reqSdlcPhases` | 적용한 개선과제 유형 코드 · 그 단계(가중치 · 계획 일정) |
| `reqTypeCopies` | 적용하지 않은 개선과제 유형별 가중치 · 계획 일정 `{ 코드: phases }` |
| `customReqPresets` | 예전 사용자 정의 개선과제 유형 (읽기만) |
| `idPrefixConfig` | WBS · REQ · 추가 요구사항(CR) · VOC · Action Item ID 접두사 (`<k>Prefix` · `<k>UseSubCode`, k = `IdRules.KINDS`). 비어 있으면 그 표의 기본값 |
| `approvalMode` | 승인 방식 `off`(승인 안 씀 — 새 프로젝트의 처음 값) · `pmo`(고객 PMO 승인) — 대상 · 규칙은 정의 표 `core/approvals.js` (APPROVAL-JSON, 서버 `approvals.py` 가 같은 파일을 읽음). 없으면 예전 `baselinePmSolo`(PM 단독 기준선 확정 체크)로 읽음: 체크 = `off`, 아니면 `pmo` — [⑥ 승인 · 적용] 하면 `approvalMode` 를 쓰고 `baselinePmSolo` 는 지움 |
| `baselines` · `baselineCompare` | 기준선 이력 `[{ no, date, by, reason, sysW(서브시스템 가중치 `{이름: 가중치}`), status, decidedBy, decidedAt, decideReason }]` — `status` 없음 · `confirmed` = 확정(비교에 씀), `draft` = PM 의 변경안(승인 대기 — 승인 공통, 승인 기록 칸 `decidedBy` · `decidedAt` · `decideReason`), `rejected` 반려, `withdrawn` PM 의 요청 취소 · 비교 기준 `first`(기본) · `last` — 누가 바로 확정하나는 `approvalMode` (PMO 멤버가 없으면 PM 이 바로 확정) |
| `rateRule` | 달성률 판정 기준 `{ ok, warn }` (%) — ok 이상 정상 · warn 이상 주의 · 그 아래 지연 (기본 90 · 80, `Metrics.rateLevel`). 주간보고 스냅샷에도 같은 칸 — 작성 완료 때의 기준 |
| `upperLevel` · `leadUpperEdit` · `viewAllSubsystems` | 권한 · 보는 범위 (프로젝트 설정 ⑤): WBS 상위 레벨 N(기본 2 — 레벨 1 ~ N 행의 추가 · 삭제 · 이름 · 가중치는 PM 만), PL 도 담당 서브시스템의 상위 레벨 편집(소형 프로젝트), PL · 멤버 · 조회도 담당 외 서브시스템을 봄(**없으면 허용** — `false` 일 때만 담당만, 0.9.84). 행 단위 규칙(멤버의 실적 · 상태 칸만, 자기 등록만 지우기, 조회의 VOC 등록 …)과 역할 × 자료 표는 `static/js/core/permissions.js` (서버도 읽음) |
| `depRules` | 외부 의존 · 선행 경고 기준 `{ leadDays(필요일을 비웠을 때 관련 Task 시작에서 뺄 근무일, 기본 0), warnDays(주의 7), staleDays(미확인, 기본 0 = 끔), reportDays(보고 수집 14), predAheadDays(선행 사전 경고 14), cats[작업 분류] }` — 없으면 `Metrics.DEP_RULES` |
| `milestones` | 마일스톤 `{ scope: ALL·서브시스템, name, date, desc }` |
| `channels` | 게시판 채널 |
| `exportSettings` | 보고서 설정 (색 · 글꼴 · 주간보고 PPT 구성 `deck`) · 공식 종합보고서 `milestone` = `{ type, theme, byType: { kickoff · midterm · completion: { title, subtitle, sections } } }` (sections 없으면 기본 목차, `"toc"` = 목차 장) |
| [Workgroup] 첨부 열쇠 `fileKey` (산출물 · 요구사항 · VOC · 결함 · 공지 · 게시글 · 회의 행) | 행과 첨부 파일(`TB_ATTACH.OWNER_ID`)을 잇는 값 — 처음 첨부할 때 한 번 넣고 바꾸지 않음. 고칠 권한이 좁은 역할(멤버의 산출물 · 남의 회의)도 비어 있을 때 한 번은 넣음 (권한 표 `rows.setOnce`) |
| [Workgroup] 체크아웃 (서버 표 `TB_LOCK`) | 서브시스템 계획 자료(WBS · 요구사항 · 산출물) 잠금 — `STRICT` = 「멤버 입력도 잠금」(그동안 멤버의 실적 · 상태 patch 도 막음) |
| 모든 자료 행 `_upd` · `_updBy` | 최종 수정 시각 · 사람 (저장할 때 화면이 붙이고 Workgroup 은 서버 값이 기준) — 비교 · 바뀜 판정에서는 뺌(`Partition.AUTO_KEYS`) |
| [Workgroup] `_ref` (wbsData) | 보는 범위가 담당 서브시스템뿐인 사용자에게 서버가 덧붙이는 다른 서브시스템 요약 행(레벨 1 · 내 Task 의 선행 · 외부 의존 관련 Task, 필드 일부) — 그 밖의 다른 서브시스템 행은 숫자만 `_refLite`(id · 레벨 · 계획 일정 · 실적 · 가중치, 이름 없음 — 「프로젝트 전체 공정률」을 기준일로 다시 계산). 화면은 `WbsRef` 로 따로 들고 표 · 저장에 넣지 않음(WBS 번호 · 선행 · 외부 의존 계산용). 서버는 받은 `_ref` 행을 저장하지 않음 |
| [Workgroup] `_lite` `_body` `_bodyN` `_bodyV` | 주간보고 · 회의 행의 본문 표시 — 서버(`BODY_FIELDS`)가 본문(주간보고 `currentWeekTasks` `nextWeekTasks` `snapshot` / 회의 `attendees` `agendas`)을 파티션 줄의 본문 칸(`TB_WBS_PART.BODY_JSON`)에 따로 저장 (0.9.27 까지는 `TB_WBS_BODY`). `_body` = 본문 있음, `_bodyN` = 본문 목록 건수, `_bodyV` = 본문 내용 표식, `_lite` = 화면이 아직 본문을 받지 않음(서버가 보낼 때만 붙임 — 이 행을 저장해도 서버 본문은 그대로). 화면은 `BodyLoad` 로 그 주 · 그 회의를 열 때 받음 |
| (샘플 자료만) `_act` `_fut` `_from` | `sample-snapshot.js` 의 행에만 있는 시점 표시 — WBS 기준 뒤 실제 시작 · 종료 / [날짜, 바뀌는 값] / 생기는 날. 샘플을 추가할 때 `SampleTimeline.at` 이 고른 시점으로 자르고 지움 (프로젝트 자료에는 남지 않음) |
| `reportInputs` | 종합보고서 직접 작성 칸 값 `{ 열쇠: 글 }` (예 `kpi.1.goal`) — 없으면 장표에 「[직접 작성 필요] 예: …」. 입력 화면은 없음(사용자 결정) — 샘플 프로젝트의 작성 예에만 씀 |
| `uiTheme` | 화면 설정 (테마 `light` · `dark` · `pop` — 예전 `urban-slate` · `electric` 은 열 때 새 이름으로) |
| `packageStamp` · `packageBy` | 마스터 파일 버전 · 만든 사람 |
| `weightModel` | WBS 가중치 방식 표시 (예전 자료 변환용) |
| `schemaVersion` | 자료 모양 번호 |

## 3. 목록 자료의 필드

### 3-0. 표준 칸 이름 (0.9.31 — 같은 뜻은 같은 이름, 기본 규칙 CLAUDE.md 1-1)

같은 뜻의 칸은 모든 목록 자료에서 같은 이름을 쓴다. 새 자료 묶음 · 새 칸도 이 이름으로만 만든다 (구조 검사 `tools/check_structure.py` 가 예전 이름이 늘면 멈춤).

| 뜻 | 칸 | 화면 용어 | 쓰는 곳 |
|---|---|---|---|
| ID · 고유 키 | `id` · `_uid` | ID | 모든 목록 |
| 서브시스템 | `system` | 서브시스템 | 모든 업무 목록 |
| 이름 (관리 대상) | `name` | ○○명 | WBS Task · 요구사항 · 산출물 · 멤버 · 서브시스템 |
| 제목 (요청 · 보고 · 일정) | `title` | 제목 | VOC · 결함 · 패치 · 외부 의존 · 리스크·이슈 · Action Item · 회의 · 공지 · 게시판 · 내 할 일 |
| 상세 내용 | `detail` | 상세 내역 | 요구사항 · VOC · 결함 · 패치 · 외부 의존 |
| 담당자 | `owner` | 담당자 | WBS · 산출물 · 외부 의존 · 리스크·이슈 · Action Item · 내 할 일 |
| 요청자 | `requester` | 요청자 | VOC · 결함 · Action Item |
| 주관자 | `host` | 주관자 | 회의 |
| 등록자 (멤버 ID) | `regBy` | 등록자 | 새 행에 화면 · 서버가 붙임 |
| 등록일 · 접수일 | `regDate` | 등록일 (VOC 접수일 · 외부 의존 요청일) | VOC · 결함 · 외부 의존 · 리스크·이슈 |
| 완료 예정일 | `dueDate` | 완료 예정일 (산출물 제출 예정일) | VOC · 결함 · 산출물 · 리스크·이슈 · Action Item · 내 할 일 |
| 완료일 | `doneDate` | 완료일 (산출물 제출일) | VOC · 결함 · 산출물 · 외부 의존 |
| 조치 내용 · 대응 | `action` | 조치 내용 (리스크 대응) | VOC · 결함 · 리스크·이슈 |
| 판정 | `judge` | 판정 | VOC (미판정 · 오류 · 개선 요청 · 설명 종결) · 결함 (미판정 · 결함(심각) · 결함(일반) · 결함 아님) |
| 비고 | `note` | 비고 | 산출물 · 표준 산출물 |
| 상태 | `status` | 진행 상태 | 업무 목록 공통 값 **진행전 · 진행 · 완료 · 보류 · 삭제** (+ 목록별: 패치 취소, 회의 예정 · 취소, 외부 의존 요청전 · 요청, 산출물 작성전 · 작성중 · 검토요청 · 보완완료, 리스크 진행 · 종료) |

- 예전 이름(1.0 전 자료 — 변환하지 않음): `targetDate` · `pDate` · `due` → `dueDate`, `closedDate` · `aDate` → `doneDate`, `reqDate` → `regDate`, `assignee` · `manager` → `owner`, `remarks` → `note`, `vocType` · `defectJudge` → `judge`, `reproSteps` → `action`, 패치 `content` · `date` → `title` · `patchDate`, 상태 `진행중` → `진행`, 패치 빈 상태 → `진행전`. 엑셀 올리기는 예전 머리글 · 값도 읽음
- 결함 행 = 시험 구분(`testStage`)이 있는 행 (VOC 는 단계 `stage`) — 예전의 겹친 칸(`stage` · `desc` · `category` · `isDefect` · `defectStatus`)은 없음
- 목록 화면 정의(객체 · 표 · 자료 · 표준 칸)는 `static/js/core/lists.js` (LIST-JSON) 한 곳 — 열 정의 `cols`(칸 `k` · 머리글 `label` · 예전 머리글 `aliases` · 종류 `type` · 고르는 값 `opts` · 표만 `only`/표에 없음 `table:false` · 패널 `panel` · 엑셀 `excel`)가 표 · 붙여넣기 · 엑셀 열 · 상세 패널 칸을 함께 정함 (`ListKit`), 필터 줄 `filters` · 상태 버튼 `chips` 도 같은 표
- 엑셀 · 자료 내려받기/올리기 · 파일 병합의 자료 종류(종류 이름 · 시트 · 순서 · 묶음)는 `static/js/core/datasets.js` 의 `io` 한 곳 (`DataSets.ioList` · `ioKeys`)

모든 목록 자료의 행에는 바뀌지 않는 고유 키 `_uid` 가 있다 (WBS · 요구사항 · VOC · 결함 · 패치 · 산출물 · 회의 · 공지 · 게시판 글과 댓글). ID 를 고쳐도 같은 행으로 알아보는 데 쓴다 — 파일 합치기 · 복원 비교(`DataCheck.diff`)는 `_uid` 가 같으면 같은 행, 없으면 ID. 예전 자료는 `Migrate` 의 `row-uids` 단계(VERSION 5)가 채우고, WBS 는 `WBSEngine.ensureUids`. Workgroup 서버는 자료 묶음을 JSON 문서로 저장하므로 `_uid` 도 그대로 저장된다 (따로 칸 없음). 산출물 `id` 는 화면 순번이라 합치기 때 다시 매긴다.

| 묶음 | 필드 |
|---|---|
| `subsystemsMeta` | `domain` `code`(ID 접두) `name` `type`(SDLC·REQ) `sdlcCode` `weight`(서브시스템 가중치) `pm` `desc` |
| `standardDeliverablesMeta` | `phase` `name` `round1~4`(차수별 필수) `defaultDate` `note` |
| `projectUsers` | `empNo` `name` `role`(SYS_ADMIN · PM · PMO · LEAD · MEMBER · VIEWER — 예전 SYS_ADMIN·PM·LEAD·MEMBER) `subsystem` `dept` `pwdHash`(SimpleL: `pbkdf2$반복$salt$값` — 화면의 1차 해시를 PBKDF2 로 감싼 값, 예전 64자 1차 해시는 로그인 때 자동 전환 · `PwdHash` / Workgroup: 서버가 따로 보관) `pwdTemp`(처음 암호 — 바꿔야 함) `pwdAt`(암호를 바꾸거나 초기화한 시각 ISO — 멤버 파일의 암호 정보와 비교, Standalone) `lang` `projectRoles`(`{ 프로젝트ID: { role, subsystem, dept, noDownload } }` — `noDownload` = 다운로드 제한, Workgroup 만) `sso`(Workgroup: 회사 공통 로그인으로 처음 들어와 자동 등록된 멤버 — 암호 없음) `registeredAt` `pending`(Workgroup: 가입 승인 대기 — Admin › 시스템 설정 「가입 승인」을 켰을 때 스스로 가입하면 true, 승인하면 지우고 `approvedBy` · `approvedAt` 를 남김). **`subsystem` = `"ALL"` · `"W1"` · `"W1,W2"`(여러 개, 쉼표) · `"-"`(담당 미지정 — 자가 등록 · 회사 로그인 자동 등록에서 비웠을 때, 공통 자료만). 빈 값도 담당 없음(0.9.85 — 예전에는 「전체」로 읽힘)** — 읽기는 `SubsysList` (서버 `permission.owns`). [Workgroup] 멤버 목록을 받을 때 서버가 `otherProjects`(그 멤버가 속한 다른 프로젝트 수, 보기 전용 — 저장하지 않음)를 붙임 |
| `wbsData` | `id` `level`(1~5) `system` `name` `weight` `reqId` `pStart` `pEnd` `aStart` `aEnd` `pProg` `aProg` `owner`(비면 위 Task 의 담당자 — `RowRules.ownerOf`) `phaseKey`(L2 만 — 서브시스템 유형의 표준 단계 key, 단계 매핑 `WBSEngine.fillPhaseKeys` · `WbsPhaseMap`; 이름은 자유) `aBy` · `aAt`(실적 칸을 마지막으로 바꾼 사람 · 시각 — Workgroup 서버가 붙임, 「이번 주 실적 미입력」 `Metrics.actualMissing`) `output` `isLeaf` `status` `pred`(선행 Task, 쉼표로 최대 3개 — `1.2` · 관계 종류 · 여유일 `1.2SS+3` `1.2FS-2` `1.2FF` (MS Project 표기, 기본 FS · 0일) — 경고만, `WBSEngine.preds` · `predCheck`) `predUids`(선행 Task 의 고유 키 — `pred` 와 같은 순서, 번호가 바뀌면 이것으로 따라감 · 다른 서브시스템을 받지 못한 사람 화면에서는 못 찾아도 지우지 않음) `predOk`(true = 의도한 겹침 — 일정 겹침 경고를 끔) `bHist`(확정할 때 Leaf 였던 Task 만, `{ 기준선 번호: [계획 시작, 계획 종료, 가중치 점수] }` — 나중에 하위로 나눠도 이 Task 에 남고 하위는 이것과 비교 `Baseline.splitFrom`) `bW`(L1 · L2 또는 수동 모드의 가중치 `{ 기준선 번호: 가중치 }` — 기준선 대비 진척 `Baseline.measure`) — `pProg` · `status` · `bStart` · `bEnd`(비교 기준선) 는 계산값 |
| `deliverablesData` | `id` `round`(N차) `system` `phase`(보이는 단계 이름 — 연결되면 표준 단계 이름) `phaseKey`(그 서브시스템 유형의 표준 단계 key — `WBSEngine.fillDelivPhases`) `name` `dueDate` `doneDate` `status`(작성전·작성중·검토요청·보완완료) `owner` `note` |
| `reqMasterData` | `id` `system` `name` `type` `priority`(긴급·상·중·하 — 예전 높음·보통·낮음은 열 때 상·중·하로) `accept` `status`(진행전·진행·완료·보류·삭제) `origin`("추가" = VOC 에서 등록, 없으면 초기) `addedDate` |
| `vocData` | `id` `regBy`(등록한 멤버 ID — 새 행에 화면 · 서버가 붙임, VOC · 결함 · 패치 · 회의 · 요구사항 · 외부 의존 공통: 「자기 등록만 지우기 · 고치기」 기준) `judge`(판정: 미판정·오류·개선 요청·설명 종결 — 오류여도 VOC 안에서 조치 · 완료, 결함 현황에 넣지 않음) `stage`(요건분석/설계·구현/단위테스트·통합테스트·안정화, 접수일로 자동) `stageManual` `severity`(치명·높음·보통·낮음, 결함일 때) `system` `priority`(긴급·상·중·하) `title` `requester` `regDate` `dueDate` `status`(진행전·진행·완료·보류·삭제 — 예전 대기 · 착수전은 열 때 진행전으로) `doneDate` `action` — 목록 · 기준은 `Metrics` |
| `defectData` | `id` `system` `testStage`(단위·통합·UAT 등) `title` `requester` `owner`(담당자 — 이름 글자, 멤버와 상관없음) `regDate` `dueDate` `judge`(미판정·결함(심각)·결함(일반)·결함 아님 — 결함 현황은 이 목록만) `status`(진행전·진행·완료·보류·삭제) `doneDate` `cause` `action` — 집계 `Metrics.defectStats` (판정 대기 = 미결 미판정) |
| `patchData` | `id` `patchDate` `system` `title` `detail` `targets`(BATCH·UI·데이터집계 여러 개) `status`(진행전·완료·보류·취소 — 빈 값도 진행전으로 읽음) `source`(REQ · VOC · 결함 ID) — 금주 = 주간보고 주차 |
| `dependencyData` | `id` `system`(대표 = 저장 · 권한 단위) `systems`[관련 서브시스템] `dir`(받음 · 제공) `type`(부서 협조 · 시스템 연계 · 타 프로젝트 · 일반작업) `cat`(작업 분류 — 일반작업만) `title` `detail`(완료 기준 · 산출물) `party`(상대 부서 · 업체) `partyContact` `owner`(담당자 이름) `regDate` `needDate` `needManual`(true = 직접 입력, false = 관련 Task 가장 이른 계획 시작 − 여유 근무일) `promiseDate`(회신 예정일) `doneDate` `status`(요청전 · 요청 · 진행 · 완료 · 취소) `tasks`(관련 WBS ID 쉼표) `taskUids`(WBS 번호가 바뀌면 따라감 — `Metrics.depRelink`) `createdAt` `checkedAt`(최근 확인일 — 기준일 축) `log`[{at, by, text}] — 경고(지연 · 주의 · 미확인)는 저장하지 않고 `Metrics.depView` 가 계산 |
| `riskData` | `id`(RSK — `IdRules.KINDS` risk) `kind`(리스크 · 이슈 — 사람이 정함, 리스크가 현실화되면 이슈로 바꾸고 log 에 이력) `title` `system`("" = 프로젝트 공통) `impact`(상 · 중 · 하) `action`(대응) `owner` `dueDate` `status`(진행 · 종료) `regDate` `log`[{at, by, text}] — 사람이 직접 등록한 것만 (지연 · 미결은 「지연 · 미결 현황」 · 보고서 현황으로) |
| `actualsData` | 행 하나 = 서브시스템 × 주. `id`(`WA-<주>-<서브시스템>`) `system` `week`(그 주의 마지막 날) `v`{Task 의 `_uid`: 실적%}(그 주에 바뀐 Task 만 — 어느 주의 값 = 그 주까지의 마지막 기록) `confirmAt` · `confirmBy`(그 주까지의 실적을 확정한 시각 · 사람 — 서버 역할이 적음, 취소하면 빈칸. 확정한 주는 잠김) `base`(기록을 시작한 주의 표시 = 첫 기록을 남긴 시각, 그때의 실적을 모두 담음. 0.12.1 전에는 `true`). 화면 행의 `_ov` 는 지난 주를 보는 동안 지금 실적을 담아 두는 칸(저장하지 않음) |
| `historyData` | `k`(vocData · reqMasterData · defectData · patchData) `u`(행 열쇠 `_uid`) `system` `until`(이 시각 전까지 이 값 — 저장 시각) `by` `row`(그때의 행 · null = 아직 없던 행) — [저장]할 때 바뀐 행 · 지운 행 · 새 행만 (`ChangeHistory.changes`, 서버 `server/history.py` — 같은 행 = `_uid`, 한쪽에 없으면 ID · 프로그램이 붙이는 칸 `_uid reqUid predUids _upd _updBy` 는 비교에서 뺌). 그 시각의 목록 = 행마다 until 이 그 시각보다 뒤인 첫 줄, 없으면 지금 행 (`ChangeHistory.rowsAt`) |
| `staffingData` | (보는 방식 `Permission.staffView` — PM 전체 · PMO 전체 · 경영진 성명 가림 요약) `_uid` `empNo`(멤버 ID, 정해지지 않으면 `TBD`, 비어 있고 이름이 있으면 멤버가 아닌 외부 인력) `name` `company`(소속 — 화면 · 엑셀 이름 「소속」, PPT 에는 넣지 않음) `role`(자유 글) `subsystem` `inDate` `outDate` `plan`(`{ "YYYY-MM": MM }`, 소수 둘째 자리) `actual`(같은 꼴) `manual`(`{ "YYYY-MM": true }` = 사람이 고친 계획 칸 — 기간으로 다시 계산해도 그대로). 계획 = 투입 기간 안 근무일 비율(주말 · 공휴일 제외) `Metrics.staffPlan`, 합계 · 집행률 `Metrics.staffSums` |
| `noticesData` | `id` `title` `content` `author` `authorEmpNo` `date` `priority`(긴급·중요·일반) `isPinned` `viewCount` |
| `communicationsData` | `id` `title` `channel` `taskId`(연결한 Task 의 지금 번호 — 보이기용) `taskUids`[그 Task 의 `_uid`, 번호가 밀려도 따라감] `author` `authorEmpNo` `role` `content` `date` `replies` `status`(OPEN·PROGRESS·RESOLVED) |
| `meetingsData` | `id`(`MTG-날짜-순번-꼬리` — 꼬리는 두 사람이 따로 만들어도 겹치지 않게, `RowMerge.newId`. 공지 · 게시글 · 댓글도 같은 방식) `system` `title` `date` `startTime` `endTime` `location` `host` `status`(예정·진행·완료·취소) `notes` `summary` `attendees[]` `agendas[]` `actionItems[]`(`id` `title` `content` `requester` `owner` `dueDate` `status` 진행·완료·삭제) `updatedAt` |
| `weeklyReportsData` | (행의 `wbsUid` = 그 Task 의 `_uid` — 작성 중 보고는 번호가 밀려도 따라감, 빼 둔 Task 는 `excludedCurTasks` · `excludedNxtTasks` 도 `_uid`) `id` `scope`(ALL·DOMAIN·SYS) `scopeValue` `status`(DRAFT·DONE) `year` `weekNo` `weekLabel` `startDate` `endDate` `nextStartDate` `nextEndDate` `reportDate` `author` `authorEmpNo` `currentWeekSummary` `nextWeekSummary` `issuesNotes` `currentWeekTasks[]` `nextWeekTasks[]` `updatedAt` `updatedBy` `revision` `snapshot`(작성 완료 시점 자료 — 요구사항 · VOC 목록은 넣지 않고 `hist: 1` + `takenAt` · `curves`(계획 · 실적 · 추정 곡선, 종합 `all` 과 서브시스템 `sys` — 완료본의 S-커브는 이것으로만 그림, 만드는 곳 `WeeklyExport.takeSnapshot` · 읽는 곳 `savedCurve`), 볼 때 변경 이력으로 그 시각의 목록을 다시 만듦(`WeeklyExport.data`) · `depReport`[{kind(dep · pred), system, id, title, cat, party, date, left, warnCode, warn, owner, action}] · `reqProg`[{sys, domain, total, done, hold, prog, late, ready, none(Task 없는 요구사항), unlinked(요구사항 없는 Task), p, a}] · `riskReport`{items[{kind, id, system, title, impact, action, owner, due, status}]} 포함. 예전 `predHit` 은 Migrate `weekly-dep-report` 가 `depReport` 선행 줄로) |
|  └ 작성 완료 뒤 업데이트 | `updateNote` `{ by, at, sys: [실적이 바뀐 서브시스템] }` · `updatedBy` — [업데이트]가 모든 숫자를 다시 계산하고 `revision` + 1 · `updatedAt` 을 그 시각으로 (다시 작성 완료하면 `updateNote` 지움) |

## 4. 예전 자료 변환 · 평소 자료 정리

**1.0 전 자료(시험 자료)는 변환하지 않는다** (2026-12-22 사용자). 1.0 뒤로 자료 모양을 바꿀 때만 `core/migrate.js` 의 `DATA_STEPS` 에 단계를 더한다 —
먼저 「변환이 필요 없게」(새 칸만 더하고 옛 값은 읽을 때 해석: `Metrics.judgeOf` · `defectJudgeOf`) 바꿀 수 있는지 보고, 꼭 필요하면 서버 역할로(SimpleL JS 서버 · Workgroup Python 서버가 같은 단계 번호로).

| 평소 정리 (변환이 아님) | 위치 |
|---|---|
| 목록 행마다 바뀌지 않는 고유 키 `_uid` (ID 로 정해지는 값 — 「바뀜」으로 알리지 않음: 열 때 저장하지 않고, 비교 · 변경 이력에서도 빼는 칸) | `Migrate.PROJECT_STEPS` row-uids |
| 단계가 빈 VOC 에 접수일 · Phase 일정으로 단계 채움 | `Migrate.PROJECT_STEPS` voc-stage |
| WBS 가중치 기준 (서브시스템 안 형제 합계 100 — 엑셀로 올린 WBS 등) | `Migrate.PROJECT_STEPS` weight-model → `WbsWeight.migrateIfNeeded` |
| SDLC 사용 유형 = 서브시스템들이 쓰는 유형 | `Migrate.PROJECT_STEPS` sdlc-used-types → `SdlcBoard.syncActive` |

| 파일 · 화면 설정을 읽을 때 예전 이름도 받음 (자료 변환이 아님) | 위치 |
|---|---|
| 테마 예전 값 | `common/tabs-theme.js` THEME_ALIASES |
| 메뉴 위치 · 첫 화면 예전 값 | `common/layout.js`, `modules/home/home.js` |
| 엑셀로 올린 VOC 의 예전 구분 · 상태 · 우선순위 말 | `modules/dataio/excel-import.js` (VOC 읽기) · `Metrics.JUDGE_ALIAS` |
| 엑셀 · 워드 색 예전 이름, 엑셀 시트 · 열 예전 이름 | `modules/dataio/excel-sync.js` |
| 참여 정보 없는 예전 멤버 행 | `core/data-store.js` ProjectContext.migrateLocalUsers |

## 4-1. 저장 모양 (두 판 같은 단위 — 파티션, 0.9.28)

자료 묶음 정의의 `part`(서브시스템 · 행 ID · 사번)로 나눈 **파티션 하나가 저장 한 단위**. 저장은 바뀐 파티션만 씀 — 화면 · 파일 모양은 그대로.
묶음 정의의 `copyDrop` 은 프로젝트를 복사해 만들 때 가져가지 않는 칸(기준선 · 이름 · 기간 · 약칭 …) — 화면과 서버가 같은 정의를 읽음. 계산으로 나오는 칸 `pProg` · `status` 는 `volatile`: 열 때마다 다시 계산하고, 바뀌어도 고친 것으로 보지 않음.

| 판 | 저장 위치 | 모양 |
|---|---|---|
| Workgroup | SQLite `TB_WBS_PART` | `DATA_KEY`(`프로젝트::묶음`, 기본 프로젝트는 묶음 이름) · `PART` · `ORD`(파티션 순서) · `JSON_TEXT`(그 파티션의 행 목록, 주간보고 · 회의는 머리만) · `BODY_JSON`({행ID: 본문}) · `REV_JSON`(버전). 지운 파티션은 머리 없이 버전만 남김(다른 사람이 지운 것을 저장 충돌로 알아봄). `TB_WBS_DATASET` 은 묶음마다 머리줄(수정 시각 · 사람 · `VER` — 쓸 때마다 +1), 통째 자료(프로젝트 설정 · 서브시스템 목록 · 테마 …)는 예전처럼 그 `JSON_TEXT` 에 |
| SimpleL | 브라우저 IndexedDB | `PS::<pid>` 표시 {v:2, keys, savedAt} · `PS::<pid>::<묶음>` 통째 자료 {w: 값} 또는 파티션 순서 {o: [...]} · `PS::<pid>::<묶음>::<파티션>` 그 파티션의 행 목록. 버전표는 예전처럼 `AX_PMYS_LOCAL_PART_REVS(::pid)`. 시작할 때는 지금 프로젝트 항목만 읽고 다른 프로젝트는 뒤에(`AppStore.loadLazy`) |

- 예전 모양(묶음 · 프로젝트 한 덩어리)은 그대로 읽음 — Workgroup 은 시작할 때 파티션 줄로 바꿈(`SchemaStore._upgrade_parts`, 본문 표 `TB_WBS_BODY` 의 본문도 함께), SimpleL 은 그 프로젝트를 다음에 쓸 때 바꿈
- 외부 조회용 표(`TB_WBS_TASK` · `TB_WBS_REQ` · `TB_WBS_VOC` · `TB_WBS_DELIVERABLE`)도 저장한 서브시스템 줄만 다시 씀 — 순서 번호(`ROW_SEQ` · `SORT_ORDER` · `DELIV_ID`) = 파티션 순서 × 100000 + 그 안 순서

## 5. 서버 기록 (Workgroup)

| 파일 · 표 | 내용 |
|---|---|
| `data/audit_log.db` · `TB_AUDIT_LOG` | 감사 로그 `LOGGED_AT` `EMP_NO` `IP` `PROJECT_ID` `KIND`(DELETE · RESET · RESTORE · MERGE · LOCK · DOWNLOAD · DOWNLOAD_BLOCKED · LOGIN_FAIL · PASSWORD · PERMISSION · MEMBER · BASELINE) `TARGET` `DETAIL` — 자료 DB 와 따로 둠, 보관 `app.ini [audit] keep_days` (`server/audit.py`) |

## 보고서 양식 (`projectConfig.reportTemplates`)
| 필드 | 뜻 |
|---|---|
| `meeting` | 회의록 엑셀 양식 `{ name, b64(xlsx), at, by }` — 없으면 기본 양식 (`BUILTIN_REPORT_TEMPLATES.meeting`, 원본 `static/templates/회의록_기본양식.xlsx`). 자리표시는 `MeetingTemplate.KEYS` |

## 내 작업 파일 (자료 다운로드 JSON — `MergeTable.download`)
| 필드 | 뜻 |
|---|---|
| `targetScope` | 범위: `"ALL"` · `"W1"` · `"W1,W2"` — PM 이 올릴 때 이 값으로 반영할 서브시스템을 정함 |
| `basedOn` | 받아서 작업한 마스터 파일 판(`packageStamp`) — 지금보다 오래되면 "이전 기준" |
| `exportedBy` · `exportedByEmpNo` · `exportedAt` · `weekLabel` | 보낸 멤버 이름 · ID · 시각 · 기준주차 |
| `memberCredential` | (Standalone) `{ empNo, pwdHash, pwdAt }` — 멤버 PC 에서 바꾼 암호. 마스터 파일 · latest.json 에는 없음 |
| `wbsData` … | 자료 묶음 (범위 안의 행) |

## 작업 폴더 (SimpleL `SaveFolder` — 폴더 하나 = 작업 공간 하나)
```
<고른 폴더>/            프로그램 폴더(index.html + static/)를 고르면 그 안의 data/
  iostar-pm_설정.json    작업 공간 설정 IOSTAR_PM_WORKSPACE_v1: data = 기본 프로젝트(DEFAULT)의 공통 자료(projectUsers — 암호 해시 · 역할 포함, theme, processTypes), revs
  projects/*.json        프로젝트 원본 = 프로젝트 목록. 맨 앞 `iostarHead` { projectId, projectName, code, project, exchange } — 목록은 앞부분만 읽음 (본문 projectId 와 다르면 전체를 읽음). 프로젝트 백업 형식 IOSTAR_PROJECT_BACKUP_v1 (data · users — 암호 해시 없음) + project(목록 정보: status · restricted · members · createdAt · createdBy)
  backups/               복원 지점 <파일>_<yyyyMMddHHmmss>_<구분>.json — 구분 「수동백업」(직접 만듦) 최근 20개 · 그 밖(한꺼번에 바꾸기 직전 자동) 최근 5개. [저장]마다 사본 없음
    renamed/             약칭 · 이름을 바꾸기 전 원본 <예전 파일>_<시각>.json
    deleted/             지운 프로젝트 <파일>_deleted_<시각>.json
    workspace/           작업 공간 전체 백업 <시각>_작업공간.json (최근 10개) — IOSTAR_PM_WORKSPACE_BACKUP_v1: { createdAt, folder, files: { "iostar-pm_설정.json", "projects/<파일>", "backups/deleted/<파일>": 내용 } } (저장 직전 사본은 크기 때문에 뺌)
```
- 이름: `<약칭>_<프로젝트명>.json` (약칭이 없으면 예전 이름). 받은 · 보낼 파일(`exchange` 표시)은 projects/ 에 있어도 목록에 넣지 않음
- 브라우저: 폴더 핸들(IndexedDB `pprjmgmt-files`), 지금 연 프로젝트 하나의 사본, 마지막으로 읽거나 쓴 파일 표시 `SF_SEEN::<pid>` = { name, mtime } · `SF_SEEN_SETTINGS` = 설정 파일 수정 시각. 로컬 프로젝트 목록 항목에 `file`(원본 파일 이름)
- 시작할 때 폴더 → 브라우저(`SaveFolder.sync`), 폴더를 바꾸면 고른 것을 새 폴더에 만들고 다시 시작(`switchTo` → `enter`). 백업 · 복원은 `FolderBackup` (작업 폴더를 쓰면 브라우저 안 복원 지점 `BackupHistoryManager.snapshots` 대신 backups/)

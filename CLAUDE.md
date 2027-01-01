# PM Hub (IOSTAR-PM) — 작업 규칙

브랜드 IOSTAR-PM · 판: **SimpleL**(로컬 — DB · 서버 없음, 예전 Standalone) / **Workgroup**(서버 DB) / Enterprise(계획).
**두 판이 이 브랜치(`iostar-pm-standalone`) 한 코드에 있다** — 화면은 맨 위 `index.html` · `static/` 한 벌, Workgroup 만의 것은 `workgroup/` (구조: `docs/EDITIONS.md`).
사용자와는 **한국어**로 답한다. 커밋 메시지 · 도구 콘솔 출력은 영어.
**새 대화를 시작하면 `docs/HANDOFF.md` 를 먼저 읽는다** (사용자가 정한 것 · 지금 버전 · 다음 할 일). 「사용자에게 알릴 것」이 있으면 첫 답에서 먼저 말한다. 결정이 생기면 그 파일도 고친다.

## 최우선 원칙 (사용자 지시 2026-12 — 모든 프로그램 공통)
1. **기존 소스를 그대로 재활용한다. 겉모습이나 기능을 흉내 내어 다시 만들지 않는다.** 유지보수성을 가장 높이기 위한 규칙이다.
2. **기능 요청을 받으면 순서대로 한다.**
   ① 기존 개발 소스(SimpleL · WorkgroupL · Cost · Prism · Bridge)에 같은 기능이나 비슷한 기능이 있는지 먼저 찾는다.
   ② 있으면 그 소스를 고치지 않고 가져와 연결한다. 자료 모양이 다르면 연결하는 코드에서만 맞춘다.
   ③ 없거나 그대로 쓸 수 없으면 **새로 만들기 전에 사용자에게 확인받는다.** 어디를 찾아봤고 왜 못 쓰는지 함께 알린다.
   ④ 새로 만들 때도 기존 소스의 표준(폴더 · 파일명 · 명명 · 화면 틀 · 공통 모듈)을 지킨다.
3. **규칙에 어긋난 곳은 발견하면 고친다 (2026-12-27 사용자)**: 기능에 영향이 없고 당장 오류가 나지 않아도 예외 없음. 「지금은 문제가 없다」는 남겨 둘 이유가 아니다 — 작은 위반이 쌓이면 나중에 감당할 수 없는 오류가 된다.
   범위가 커서 그 자리에서 끝낼 수 없으면 남은 건수와 정리할 버전을 사용자에게 알리고 `docs/HANDOFF.md` 다음 할 일에 적는다. 꼭 남겨야 하는 곳은 그 줄에 이유(`debt-ok: 이유`)를 적는다.

## 1. 사용량을 아끼는 작업 방식 (먼저 읽기)
- **큰 파일은 통째로 읽지 않는다.** `grep -n` 으로 줄을 찾고 `sed -n 'a,bp'` 또는 Read(offset/limit)로 그 부분만.
  - **화면 마크업은 `partials/NN_화면.html` 에서 고친다** (`index.html` 은 그것을 합친 결과물 — 고친 뒤 `python tools/build_index.py`. 어긋나면 부채 검사 · 배포 도구가 멈춤)
  - `static/css/style.css` 2.9천 줄 · `static/js/common/i18n-en.js` 3천 줄(번역 사전, 거의 읽을 일 없음)
  - `static/js/core/sample-snapshot.js` · `initial-data.js` 는 데이터 파일 — 읽지 않는다.
- **위치 지도** (찾기 전에 여기부터)
  | 무엇 | 어디 |
  |---|---|
  | 테마 목록(한 곳) · 예전 값 변환 | `static/js/common/tabs-theme.js` (`THEMES`, `THEME_ALIASES`) — 견본 버튼 · 선택 상자는 여기서 그려짐 |
  | 목록 오른쪽 상세 패널(REQ · VOC · 산출물 · Action Item) | `static/js/common/record-panel.js` (`RecordPanel.SCHEMAS` 에 정의 추가 + 표 끝에서 `decorate`) |
  | 입력 대화상자 · 오류 표시 · 작업 중 버튼 · 알림 | `common/app-base.js` (`openPromptDialog`, `UiForm`, 알림 `Notice` — `showToast(글, "warning"|"error")`), `common/ui-events.js` (`_busy`, `_validate`) |
  | 엑셀 · 워드 양식 색상(Navy · Gray · Mint) | `modules/dataio/excel-sync.js` (`EXPORT_THEME_DEFS`, `normalizeExportTheme`) |
  | 엑셀 파일 형식 · 업로드 · 회의록 워드 | `modules/dataio/excel-format.js` · `excel-import.js` · `docx-builder.js` (모두 `ExcelSync` 에 붙음) |
  | 회의(일정 · 회의록 · Action Item · 다운로드) | `modules/meeting/meeting-manager.js`(상태 · 편집본) + `meeting-schedule` · `meeting-minutes` · `meeting-actions` · `meeting-export.js` |
  | 종합보고서(PPT) 구성 · 디자인 · 장 크기 | `modules/report/exec-deck.js` (`SECTIONS` · `PRESETS` · `DESIGNS`(두 보고서 공통 디자인 목록) · `SIZES`(A4 · 16:9), 설정 화면 `DeckSettings`) |
  | 오른쪽 상세 패널이 시작하는 자리 · 화면 틀(왼쪽 메뉴 접기 · 머리줄 · 글자 크기 · 고정 머리글) | `common/page-layout.js` (`AppShell` — 고정 칸 + 스크롤 칸 `.pane-body`, `PanelDock` — 화면 머리글 아래 `--panel-top`, `SideMenu` `PageHead` `UiScale` `StickyTop`) |
  | [보고] 메뉴 서브탭 | `modules/weekly/weekly-export.js` (`ReportTabs`) |
  | 화면 속도 재기 (느린 PC · 1,000줄) | `node tools/measure_speed.js --rows 1000 [--trace] [--profile] <동작>` (방법 · 기법 `docs/PERF_GUIDE.md`) |
  | 대형 시험 자료 (2년 · 서브시스템 25 · WBS 3,000줄 · 멤버 150 · 주간보고 2년) · 서버 부하 | `tools/make_large_sample.js` → `make_large_sample_app.js` (1년씩 두 프로젝트로 나누기 = 사이에 `split_large_sample.js`), 브라우저 `measure_speed.js --project <파일>` (open · save 포함), 서버 `workgroup/tools/perf/server_load.py` — 결과 `docs/design/PLAN_large_project.md` 16장 |
  | 목록 화면 공통 엔진 (보이는 부분만 · 누르면 입력칸 · 찾기 Ctrl+F · 화면 밖 행으로 이동) · 목록 정의 표 · 열 정의 하나로 표 · 고치기 · 붙여넣기 · 엑셀 · 패널 · 추가 · 삭제 · 구조 검사 | `common/vlist.js` (`VList.render` · `VFind` · `LazyEdit`), 공통 기능 `common/list-kit.js` (`ListKit` — 필터 줄 `filterBar` · `apply`, 엑셀 `fromExcel` · `excelValue`), 상태 버튼 `common/status-chips.js` (`StatusChips`), 정의 `core/lists.js` (`cols` · `filters` · `chips`) (`LISTS` — ReqList · VocList · DefectList · PatchList · DepList · DelivList · ActionList · MeetingList · MemberList · AdminMemberList · StaffList), 검사 `tools/check_structure.py`. WBS · Gantt 는 자기 가상화(`WbsVirtual` · `_vdraw`)에 찾기만 연결(`VList._ext`) |
| 엑셀 · 워드 · PPT 압축 (내려받기 직전) | `modules/dataio/zip-pack.js` (`ZipPack`, `ExcelSync._triggerDownload` 에서 부름) |
  | 화면이 그대로인지 확인 | `node tools/tests/css_safety_net.js --save <f.json>` → 고친 뒤 `--check <f.json>` (3개 테마 × 모든 화면 · 대화상자의 실제 스타일 비교). CSS 만 바꿨으면 `--compare <예전 css>` |
  | 공통 꾸밈 클래스(`u-flex` `u-bold` `u-gap-8` …) | `style.css` 맨 끝 블록 — 인라인 `style=""` 대신 씀. 없는 것은 같은 꼴로 더함 |
  | 다시 적용될 일 없는 CSS 선언 지우기 | `python tools/css_dedupe.py` (같은 선택자가 뒤에서 같은 속성을 다시 정하면 앞의 것을 지움 — 화면 그대로) |
  | 화면 그리기 표(탭을 열 때 · 자료가 바뀔 때) | `common/tabs-theme.js` (`ScreenRender.MAP`) — 자료가 바뀌면 보이는 화면만 다시 그림(`MasterSyncEngine.syncAll`) |
  | 테마 색 · 차트 색 토큰 | `themes.css` — Light · Dark 는 맨 끝 한 곳(`--chart-*` 포함), Pop 은 `[data-theme="pop"]` 블록. 표준 이름(`--bg --card --line --text --ok` …) 정의. 색 값(#hex)은 `themes.css` 의 색 이름 블록(`--slate-50` …)에만 — 다른 CSS 에 쓰면 화면 부채 검사 실패 |
  | 선 아이콘(이모지 → SVG) | `static/js/common/icons.js` (`Icons.MAP`) |
  | 메뉴 묶음 · 첫 화면 | `static/js/common/g-shell.js` (`GROUPS`), `modules/home/home.js` (`LANDING`) |
  | WBS 칸 이름 · 별칭 (한 곳 — 표 머리글 · 상세 패널 · 엑셀 · 엑셀식 편집) | `modules/wbs/wbs-cols.js` (`WbsCols` — 다른 곳에서 열을 정의하면 구조 검사 실패) |
| WBS 표 · 오른쪽 상세 패널 | `modules/wbs/wbs-table.js` (`WbsFold` 포함 · 줄 그리기 `wbsRowHtml`), 60줄 넘으면 보이는 줄만 `wbs-virtual.js` (`WbsVirtual`), 행 추가 · 삭제 · 담당자 · 실적 반영 `wbs-edit.js` (`WbsOwner` …), 큰 표의 글자 칸 → 입력칸 `WbsLazyEdit`, `modules/wbs/wbs-detail.js` (`WbsDetail`). Gantt `gantt-renderer.js` (`_taskRows` · 보이는 줄만 `_vdraw` · 단위 `autoScale` · 보기 범위 `rangeOf` · 연도 머리줄 `bands`) — 화면 요소의 줄을 세는 코드 · 시험은 `WbsVirtual.items`(보일 줄 목록)로 |
  | 상태 버튼(칩) | `common/status-chips.js` (`WbsStatusChips` · `StatusChips`) |
  | 날짜 도움 함수(기준일 · 남은 날) · 프로젝트 시간대 | `common/util/day-util.js` (`DayUtil` — 오늘 `today()`, 기록 시각 `stamp()`, 보이기 `show()`, 날짜 읽기 `parse(v)` — 빈칸 `""` · 읽을 수 없으면 `null`(지금 값을 둠), 다른 곳에서 날짜 글을 직접 풀지 않음; 시간대는 app.ini `timezone`), 서버 `workgroup/server/common.py` (`now_dt` · `now_str`) |
  | 확인 알림(예전 체크할 일) 집계 · 메뉴 건수 배지 | `modules/todo/check-list.js` (`CheckList.collect` · `MenuBadges`) |
  | 차트(S-curve · 불릿) | `modules/progress/dashboard-chart.js`, `common/charts.js` (`ChartTheme`) |
  | 영어 화면 | `common/i18n.js` + 사전 `i18n-en.js` (`exact` 에 한국어 원문 → 영어, 값이 든 문장은 `templates`) — 빠진 문구 검사 `node tools/check_i18n.js --list` (두 판 화면 + 서버 문구 `server_texts.py`, 0 이어야 통과, 자료 · 파일에 들어가는 글은 그 줄이나 묶음 첫 줄에 `i18n-ok: 이유`). **사람이 입력한 값을 그리는 자리에는 `data-i18n-skip`** (글자 입력칸은 `"text"`), 문장 속 이름은 `OwnText` 가 지킴 |
  | 저장 · 상태 표시 | `core/data-store.js` (`SyncManager` 저장 · 새로고침) · `core/sync-baseline.js` (기준본 · 바뀐 것 찾기 `diff`) · `core/sync-ui.js` (`SyncUI`) — 자료 묶음 정의(나눔 단위 · 본문 칸 · 이력 · 체크아웃 · 표시 · 보는 범위 · 초기화 대상)는 `core/datasets.js` (`DATASETS` DATA-JSON — **서버 `settings.py` 가 같은 JSON 을 읽음**, `DataSets.keys(표시)`), 파티션 · 권한은 `core/data-registry.js`, 현재 프로젝트는 `core/project-context.js` (`ProjectContext`), 저장소는 `core/data-backends.js` (`LocalBackend`) · `core/server-backend.js` (`ServerBackend`) |
  | 멤버 선택(로그인) 화면 · 멤버 목록 | `core/access-ui.js` (암호 · 권한 · 세션 규칙은 `core/access-control.js`) |
  | 주간보고 화면 그리기 | `modules/weekly/weekly-report-ui.js` (보고서 만들기 · 저장 · 범위 규칙은 `weekly-report.js`) |
  | 자료형(JSDoc) · 검사 | `types/types.js` · `types/globals.d.ts` · `jsconfig.json` — 모든 화면 파일을 검사. 자료 칸을 바꾸면 `types.js` 도 고치고 `python tools/check_types.py` 오류 0 (개발 때만, 배포본에 안 들어감) |
  | 화면 설정(app.ini) | `conf/app.ini` → `python tools/app_config.py` 가 `static/js/config/app-config.js` 생성 |
  | 예전 자료 변환 · 자료 정의 | `core/migrate.js` (`Migrate`), `docs/DATA_MODEL.md` |
  | 일정이 없는 Task(없는 Task 로 봄) · 일정이 없는 단계 · 하지 않는 단계(가중치 0) | `WBSEngine.planned` · `tasksOf`(건수 · 목록은 모두 이것으로) · `counted` · `noPlan` (`progress.js`), 단계 0 유지 `phaseTypeWeights` (`phase-map.js`) · 입력 `WbsWeight.setPhase` |
  | **진척률 표준 계산 (한 곳)** · 전체 진척률의 서브시스템 몫 · PMO 제외 설정 | `common/calc/progress.js` (Task `taskProgress` · 서브시스템 `sysProgress` · 전체 `weightedProgress` · 묶음 `leafProgress` · 서브시스템 여럿 `mixProgress` · 날짜마다 `curve`, 몫 `WBSEngine.sysShares` · `leftOut` · `sysWeightText` — 화면 · 기준선 · 보고서 · 메일 모두 이것만), 설정 `projectConfig.progressMgmt` |
  | 달성률 · 비율 · 건수 기준 · **상태 판정** | `common/calc/metrics.js` (`Metrics` — 달성률 글자는 `rateText`(계획 0 = 「-」), 달성률의 정상 · 주의 · 지연은 `rateLevel(값, rateRule)` 만, 상태는 `isDone` · `isDel` · `isProg` · `isHold` · `isReady`(행이나 값, 「대기」 = 진행전) — 화면 · 보고서에서 `=== "완료"` 같은 글자 비교 금지, 부채 검사 status), 시험 `tools/tests/unit/run_unit.js` |
| [Workgroup] 보관(사용 중지) 프로젝트 보기 전용 | 서버 `permission.require_active` (프로젝트를 바꾸는 API 는 모두 부름 — 시험 `test_64` 가 전수 확인), 화면 `ProjectContext.readOnly` |
| 서브시스템 지우기(연결 자료까지) · 자료가 있는데 목록에서 빠지지 않게 · 이름 확인 | `modules/master/master-subsystem.js` (`SubsysMeta` — `remove` · `guard` · `nameError` · `usage`), 이름이 든 칸 찾기 · 바꾸기 · 지우기 `core/data-registry.js` (`SubsysData` — 칸은 `datasets.js` 의 `sys`) |
| Task 가중치가 이상한지 (비율 · 일수를 복사해 온 경우) · [다시 계산] | 판정 `WBSEngine.scoreIssues`, 건수 · 맞추기 `WbsWeight.issueCount` · `scorePlan` · `recalc` |
| WBS 번호 다시 매기기 (선행 · 연결 따라감) | `modules/wbs/wbs-number.js` (`WBSEngine.sortAndAutoNumber`) |
| 고친 오류의 재현 시험 (**오류를 고치면 하나씩 더함**) · 무작위 자료로 규칙 확인 | 화면 · 저장 · 폴더 `tools/tests/e2e/regress_check.js`, 규칙 `tools/tests/unit/invariants.js` (`node … [씨앗] [횟수]`), 서버 모든 API 의 로그인 · 권한 `test_server_api.py` `test_67` |
| 단계 가중치 (유형 설정이 기준 — WBS 에서 고치지 않음) | 계산 `modules/wbs/phase-map.js` (`phaseTypeWeights` · `phaseWeightGap` · `applyPhaseWeights`), 적용은 `WbsWeight.linkPhases` 하나 — WBS 를 만들거나 읽는 곳은 `fillPhaseKeys` 대신 이것을 부름 · 맞추기 창(바뀔 값 · 진척률 변화를 먼저 보임) `WbsWeight.openTools` · 계산 `WBSEngine.phaseWeightPlan` · `phasePlanTotals` |
| 목록의 칸을 고칠 때 딸린 값 (완료 → 완료일 …) | `ListKit.put` · 목록 객체의 `put(row, 칸, 값)` — 화면 · 붙여넣기 · 엑셀 올리기 공통. `set` 에는 번호 바꾸기 · 저장 · 그리기만. 같은 결과인지 `tools/tests/e2e/route_check.js` |
| Task 가 끝난 날 · 내지 않은 산출물 | `Metrics.taskDoneDay` (실적 100% 만 완료) · `Metrics.delivWaiting` |
| 글자로 온 숫자 읽기 (엑셀 · 붙여넣기 · 입력칸 — 읽을 수 없으면 `null`, 글자를 떼어 숫자를 만들지 않음 · 구조 검사) · 화면에 쓰는 비율 글자(전체 0건 = 「-」) | `common/util/num-util.js` (`NumUtil.parse` · `or`), 열 단위 `ExcelSync.readNum` · **진척률 · 달성률 · %p 는 늘 소수 첫째 자리 `Metrics.f1`** (2026-12-30 사용자, 0 도 0.0) · 비율 `Metrics.pctText` (`reqStats` … 의 `rateText`) |
| Task 를 가리키는 연결 (선행 · 외부 의존 · 게시판 · 내 할 일 · 작성 중 주간보고) = `_uid`, 번호는 보이기용 | 번호 다시 맞추기 `Metrics.depRelink` · `WeeklyReportManager.followNumbers`, 「고친 것 아님」 판정 `ServerRules.LINKS` = 서버 `row_stamp.LINKS` |
| 겹치지 않는 행 번호 (회의 · 공지 · 게시글 — 시각 끝자리 · 건수로 만들지 않음) · 받은 새 행의 번호가 겹칠 때 | `core/row-merge.js` (`RowMerge.newId` · `freshId`), Action Item 한 건 찾기 `MeetingManager.actionKey` · `_findAction` |
| 프로젝트 내부 번호 · 임시 약칭 (겹치지 않게) | `ProjectContext.newId` (서버 `ProjectStore.new_project_id`) · `ProjectCode.next` |
| 폴더 파일에 쓰지 못한 수정 표시 (다음에 이어 씀 · 복원 지점) | `core/save-folder.js` (`SaveFolder._markLocal` · `_isLocal` · `_flushLocal`) |
| 시험에서만 쓰는 도움 함수 | `tools/tests/e2e/test_kit.js` (`TestKit`) — 프로그램 소스에 두지 않음 |
| 단계별 진척표 묶음 · 요구사항별 진척 (모든 유형) | 묶음 `WBSEngine.phaseGroups` · 가중 평균 `leafProgress` (`progress.js`), 상태 `Metrics.reqProgress`, 화면 · 스냅샷 `modules/progress/req-progress.js` (`ReqProgress`), 단계별 표 `phase-matrix.js` |
| VOC 판정 · 단계 · 결함 집계 | `Metrics` (`VOC_JUDGE` `VOC_STAGES` `defectStats` …), 목록 · 등록 `modules/requirement/req-voc.js` (`ListTable` `VocRules`), 현황 그리기 `modules/progress/voc-board.js` |
| 날짜 칸 자판 입력 (다 쓰고 떠날 때 한 번 저장 — 모든 화면 공통) | `common/ui-events.js` (`DateTyping`) |
| Gantt 실제 일정 선 · 이 화면에서만 바꾸는 비교 기준 | `gantt-renderer.js` (`actualSpan` · `_actualBar` · `_baseBars`), `baseline-ui.js` (`ganttView` — bStart · bEnd 만 다른 사본, 저장하지 않음) |
| [Workgroup] 첨부 대상 (산출물 · 요구사항 · VOC · 결함 · 공지 · 게시글 · 회의) | 서버 `settings.FILE_OWNER_TYPES` · `files.require_write`, 화면 `attach.js` (`AttachManager.TYPES`), 목록의 칸 `core/lists.js` `_attach` — 새 대상은 이 세 곳 |
| 같은 행을 두 사람이 고쳤을 때 합치기 (칸 · 목록 항목마다) | `core/row-merge.js` (`RowMerge.mergeRow` · `can`), 저장 `SyncManager._autoMerge`, 본문 `BodyLoad.forMerge` |
| 기준선 | 계산 `modules/wbs/baseline.js` (`Baseline` — 확정 뒤 나눈 Task 는 `splitFrom`), 화면 `baseline-ui.js` (`BaselineUI`) |
| 새 프로젝트 설정의 처음 값 (처음 실행 · 프로젝트 초기화 · 완전 초기화 공통) | `modules/master/project-config.js` (`ProjectDefaults.config`) |
| 쓰지 않는 정의 검사 (CSS 클래스 · 변수 · 영어 사전 · 예전 이름 — 0 이어야 통과, 구조 검사가 함께 돌림) | `tools/check_unused.py` |
| ID 규칙(접두사 · 다음 번호) | `modules/master/project-config.js` (`IdRules.KINDS`) |
| 선행 Task 경고 · 상태 버튼 묶음 머리 | 계산 `WBSEngine.predCheck` · `predWarnings`, 표 `wbs-table.js` (`WbsStatusView`), 패널 `WbsDetail._predHtml` |
| 샘플 프로젝트(시험 기준 자료) | 만들기 `tools/build_sample.js` → `core/sample-snapshot.js` (중간 시점 자료 + 1년 시나리오 `_act` · `_fut` · `_from`), 시점 자르기 `core/sample-timeline.js` (`SampleTimeline.at` — 착수 · 중간 · 완료), 담긴 경우 `tools/tests/sample_coverage.js` · 제조 샘플 JSON 파일(앱 밖, 1,000줄) `tools/make_mfg_sample.js` → `make_mfg_sample_app.js` |
| [Workgroup] 서버 소스 자리 | 저장 · 읽기 `store.py` (`Store` · `SaveJob`), 자료 묶음 입출력 · 읽기 캐시 `dataset_io.py`, 멤버 `user_store.py`, 프로젝트 `project_store.py`, 저장할 때 붙이는 값 `row_stamp.py`, 표 만들기 · 예전 DB `schema.py`, 조회용 표 `mirror_writer.py`, 채팅 `chat_store.py`, 서버 전체 설정(TB_META) `meta.py`, app.ini 값은 `settings.config_on` · `config_int` · `config_float` 로만, 오류 답 `handler.send_auth_error`, 요청 본문의 길이 · JSON · 모양 확인 `request_body.py`(API 마다 따로 확인하지 않음 — 새 묶음 · 목록 칸은 `SHAPES` 에), 숫자 읽기 `common.to_int` · `to_float` — 다른 파일의 `_` 이름을 부르면 구조 검사 실패, **서버를 고치면 `workgroup/docs/SERVER_CHANGES.md` 에 적고 `python tools/check_server_log.py --mark`** (안 적으면 구조 검사 실패) |
| [Workgroup] 서버 로그 · 시작 · 중지 | 로그 `workgroup/server/logger.py` (`write_server_log(글, level=)` — 수준은 부르는 곳이 정함), 로그 이름 · 수준 · 줄 모양 · 중지 신호 파일 이름은 `server/admin_shared.py` 한 곳(관리 프로그램이 같은 파일을 읽음), 시작 순서 · 포트 · 중지 `server/main.py` (종료 신호 `_stop_on_signal` — 신호 자리에서 예외를 던지지 않음), 접속 로그 한 줄 `handler.py` `handle_one_request` |
| [Workgroup] 서버 관리 프로그램 (cmd — 화면판 Streamlit 은 0.9.88 에 없앰) | `workgroup/admin_console/` — cmd `admin_cli.py`, 공통 `services/` (서버 API `ServerApi` · 시작/중지 · app.ini · 로그), 시험 `tests/test_admin_console.py` (조립 폴더에서) |
| [Workgroup] 다운로드 제한 · 감사 로그 | 서버 `workgroup/server/audit.py`, 화면 `workgroup/webapp/static/js/core/download-guard.js` |
| 담당 서브시스템 여러 개("W1,W2") · 고르기 창 | 규칙 `core/data-registry.js` (`SubsysList`, `Permission.ownSubsystems`) · 서버 `permission.py` (`owns`), 고르기 `master-subsystem.js` (`SubsysPicker`) |
| 투입 인력 (PM 이상 · 월별 계획/실적 MM) | 화면 `modules/staffing/staffing.js` (`StaffList` — 열 `columns`, 합계는 달 앞), 엑셀 붙여넣기 · 칸 규칙 `staffing-grid.js` (`putMm` · `setCell` · `paste`, 시험 `tools/tests/e2e/staff_grid_check.js` 두 판 공통), 계산 `Metrics.staffPlan` · `staffSums`, PPT 장 `deck-slides-people.js` (`ExecDeck.SLIDES.staffing` — 고를 때만) |
| 내 업무 (이번 주 내 Task · 주간보고 상태 · 확인 알림) | `modules/todo/my-work.js` (`MyWork`), 확인 알림 `check-list.js` · 내 할 일 `todo-center.js` |
| 결함 목록 · 패치 목록 · 새 현황 화면 · 로컬 폴더/파일 기능 | `static/js/simple/` (`DefectList` `PatchList` `SimpleDashboardV2` `SimpleMode` — SimpleMode 는 로컬판에서만) |
| **맨 위 조회 범위 「도메인 › 서브시스템」** (모든 화면 공통 — 화면 필터는 그 안에서만, 보고서는 따르지 않음) · Workgroup 체크아웃 · 체크인 창 · 맨 위 줄 넘침 | `common/scope-pick.js` (`Scope` — `list` · `has` · `match(서브시스템, 도메인, 서브시스템)` · `systems` · `domains` · `include`, 창 `ScopePick` — 도메인 묶음 `groups`), 화면명 배너의 체크아웃 표시 `lock-manager.js` (`CheckoutLock.injectBar` · `barView`), 넘침 `common/page-layout.js` (`HeaderFit` — 넘칠 때만 `.hs1` ~ `.hs7`) — 서브시스템으로 거르는 새 화면은 `Scope.match` 로 |
| **표 편집 공통 모듈** (고르기 · 복사 · 우클릭 메뉴 · 단축키 · 칸 이동) — 새 표는 `GridSelect.register` 만, 마우스 · 키 · 메뉴 코드를 따로 만들지 않음 | `core/grid-select.js` (`GridSelect` — `MENU` · `able` · `act`), 목록의 행 넣기 · 삭제 · 채우기 · 실행 취소 `core/grid-paste-rows.js` (`GridPaste._begin/_end` · `RowDiff`, 행 기능 없는 표 `rowOps: false`, 항목 하나가 여러 줄 · 붙일 자리를 스스로 정하는 표는 `grid` · `paste` — 예 투입 인력), 붙여넣기 · NEW/EDIT/DUP `core/grid-paste.js` · `grid-paste-view.js`, 시험 `tools/tests/e2e/grid_check.js` |
| WBS 엑셀 편집 창 (서브시스템 하나 · 레벨 · WBS 정리 → 반영) | 자료 `modules/wbs/wbs-sheet-editor.js` (`tidy` · `needsTidy` · `_commitApply`), 줄 묶음 계산 `wbs-sheet-rows.js` (`WbsSheetRows`), 사람마다 정한 열 순서 · 머리글 맞추기 `wbs-sheet-cols.js` (`WbsSheetCols` — 열을 자리 번호로 쓰지 말고 칸 이름으로), 화면 `wbs-sheet-view.js` |
| 붙인 값과 지금 값이 다를 때 유지 · 덮어쓰기 고르기 (붙여넣기 · 올리기 공통) · 내려받는 열 순서 | 고르기 `modules/wbs/wbs-keep.js` (`WbsKeep.kinds` 규칙 · `settle` 맞추기 · `html` 창), 열 `ExcelSync.outCols` → `WbsSheetCols.outCols`, 미리 보기의 같은 줄 판정 `ExcelSync.sameLine` |
| 공식 종합보고서 (착수 · 중간 · 완료) 목차 · 제목 · 새 절 | 목차 · 설정 화면 `modules/report/milestone-outline.js` (`MilestoneDeck.OUTLINE` · `CATALOG`), 기본 장 `milestone-slides.js` (`MilestoneDeck.BASE`), 새 절 · 목차 장 `milestone-sections.js` (`MilestoneDeck.EXTRA`, 직접 작성 칸 `K.man(열쇠, 작성 예)`), 그리기 도구 · 조립 `milestone-deck.js` (`_tools` · `build`) |
| PPT 표 (글자 자르지 않음 · 행 높이 = 글자 높이 · 넘으면 (계속) 장) | `modules/report/exec-deck.js` (`table` · `cellNeed` · `splitParas` · `rowMin` · `fitRows`), 주간보고 `deck-kit.js` (`ExecDeck._kit` 의 `drawTable` · `addSlide`), 종합보고서 `milestone-deck.js` (`drawTable` · `expandCont`) |
| 화면별 [장표 다운로드] (목록 → PPT) | 정의 `simple/simple-enhancements.js` (`SLIDE_TABLES` — 제목 · 요약 · 열 · 행), 그리기 `ExecDeck.buildTable` (`deck-kit.js`), 긴 칸 나누기 `_splitTall` · 요약 칸 `_brief` |
| 보고서 주차 자료 (한 곳 — PPT · 보기 · HTML · 메일 · 보고 화면) | `modules/report/report-data.js` (`ReportData.week` — 보고서 파일이 주차 · 저장본을 따로 모으면 구조 검사 실패) |
| 엑셀 한 줄 읽기 (모든 올리기 — 없는 열 · 내보내지 않는 칸은 지금 값을 이어 받음) | `modules/dataio/excel-import.js` (`ExcelSync._rowReader`) — 다 읽은 뒤 `read.finish()`(이름만 고친 줄 · 새 단계 가중치)를 꼭 부름, `_extractRowObject` · `_normalizeRowData` 를 직접 부르지 않음 |
| 모든 화면의 단추를 눌러 보는 점검 (연결된 함수가 없는 단추도 찾음) | `node tools/tests/click_all.js [배포 폴더 또는 Workgroup 조립 폴더]` (버전을 마칠 때) |
| 화면 크기 표준 점검 (배너 48 · 목록 줄 · 머리글 34 · 메뉴 줄 38 · 상태 버튼 둘째 줄 · 간격 8) | `node tools/tests/layout_check.js [폴더] [--list]` (버전을 마칠 때). 목록 표 높이는 클래스 `.list-table` 한 규칙(`grid-editor.css` 끝) — 새 목록 표는 이 클래스만, 배너 `components.css` `.page-head` |
| 글자 대비 점검 (세 테마 × 모든 화면, 4.5:1 · 큰 글자 3:1) | `node tools/tests/contrast_check.js [폴더]` (버전을 마칠 때 — 화면 열기는 `click_all.js` 의 `openApp` 을 같이 씀). 주 색 바탕의 글자는 `--on-primary` |
| 엑셀 시트 한 장 (모든 내려받기) · 통합 · 서브시스템 엑셀 올리기 | `ExcelSync.sheetRows` (숫자 칸 `num` · 목록 값 `ListKit.excelValue`), 읽기 `ExcelSync._readBuckets` (종류 · 시트 · 묶음 제목 = `datasets.js` io · `io.wb`) |
| 주간보고 PPT 장표 · 로드맵 · 공식 종합보고서 · HTML 보고서 · 메일 | 그리기 도구 · 조립 `modules/report/deck-kit.js` (`ExecDeck._kit` — 표 · 글상자 · 머리줄 · 표지 `COVERS`, `SLIDE_ORDER`), 로드맵 `deck-roadmap.js`, 장표 부품 `deck-slides-progress/issues/people.js` (`ExecDeck.SLIDES.<장표>(K)` — 자료를 직접 모으지 않음), 결과물 비교 `node tools/tests/deck_snapshot.js --save/--check <f.json>` · `exec-deck.js`(SECTIONS · 설정) · `milestone-deck.js` · `mail-report.js`, 주간보고 보기 · HTML · Word 내보내기 `modules/weekly/weekly-view.js` (`WeeklyView` — 화면과 Word 가 같은 열 정의, Word 양식 틀 `WeeklyExport.toDocxBlob`, 자료 `HtmlWeeklyReport.collect`) |
| 태블릿용 단일 HTML (시험용) | `tools/make_single_html.py` — **사용자가 요청할 때만** `make_release.py <폴더> --tablet` |
| [SimpleL] 보고용 HTML (고객 보고용 그 주 스냅샷 · 보기 / 보고용 암호로 PM 수정 → 고친 내용 다운로드) | `core/report-view.js` (`ReportView` — 메모리 저장소 `seed` · 보기 화면 `VIEW_TABS` · 만들기 `exportHtml`), 틀 `tools/make_single_html.py` (`report_template_js`, 영어 사전 · 샘플 뺌) → `make_release.py` 가 `static/js/report-viewer-template.js` 를 zip 에만 넣음 |
| 지운 화면을 부르는 곳의 호환 | `core/legacy-stubs.js` (HomeScreenManager 첫 화면 · 화면이 없을 때의 빈 함수) |
| [관리 > 자료 관리] 서브탭 · 백업 · 복원 지점 | 화면 `partials/12_merge.html`, 서브탭 그리기 `core/system-backup.js` (`BackupPane` — 백업 · 복원은 Workgroup 만, 서버 전체 백업 `SystemBackup` 은 `workgroup/webapp/static/js/core/system-backup-server.js`), 프로젝트 하나 백업 `core/project-transfer.js`, 프로젝트 초기화(관리자) `core/data-admin.js` (`DataAdmin` — 복원 지점 · 점검 아래) |
| 외부 의존 (일정 › WBS 옆 · 부서/시스템/협력사/일반작업) | 화면 · 패널 · WBS 칸 · 엑셀 `modules/dependency/dep-list.js` (`DepList` · `DepRules` 설정 · `RecordPanel.SCHEMAS.dep`), 계산 `Metrics.depView` · `depWarn` · `depRelink`(WBS 번호 따라감), 기준 `projectConfig.depRules` |
| 외부 의존 · 선행 Task 현황 (현황 › 지연·이슈 「지연 · 미결 현황」 카드의 보기 · 주간보고 자동 수집 · 보기 · PPT · 메일) | `modules/dependency/dep-status.js` (`DepStatus` — `collect` · `depBodyHtml` · `predBodyHtml` · `reportRows`/`reportData` → 스냅샷 `depReport`), 한 줄 배너 `SimpleDashboardV2._lineBanner`, 계산 `WBSEngine.predStatus` · `Metrics.depBuckets` |
| **주별 실적 · 실적 확정** (어느 주의 실적 · 확정했나 · 지난 주를 볼 때 화면 행 바꾸기 · 확정하지 않은 서브시스템의 「잠정」 · 회색 · 안내 한 줄) | 규칙 `common/calc/week-actual.js` (`WeekActual` = 서버 `workgroup/server/week_actual.py`), 화면 자료 `core/week-view.js` (`WeekView` — 지난 주의 값으로 계산할 때 `asOf(날짜, fn)`, 저장할 지금 값 `live()`, 지난 주를 보는 중이면 막기 `closed()`, 확정 `confirmed` · `unconfirmed(기준일, 서브시스템)` · `confirm` · 표시 `cls` · `tmpTag` · `noticeText` · `footText`, PPT 는 `K.gray` · `K.off` · `K.tmp`), 확정 창 `modules/wbs/week-confirm.js` (`WeekConfirm` — 작성 완료 앞 `ensure`), 빠진 주 안내 · 진행 `modules/wbs/week-register.js` (`WeekRegister`), 작성 완료한 주간보고의 숫자 업데이트 `modules/weekly/weekly-update.js`, 시험 `tools/tests/e2e/week_check.js` (두 판 공통) |
| 변경 이력 (VOC · 요구사항 · 결함 · 패치의 바뀌기 전 행 — 주간보고 스냅샷은 시각만, 그 시각 목록을 다시 만듦) | `core/history.js` (`ChangeHistory.changes` · `rowsAt`), 저장 때 서버 역할이 기록 — SimpleL `LocalBackend.save` · Workgroup `server/history.py`(store.save), 보고서 쪽 `WeeklyExport.data` · `_listsAt`, 자료 `historyData` |
| 리스크 · 이슈 (현황 › 지연·이슈 맨 위 — 직접 등록한 것만 · 보고서) | `modules/risk/risk-issue.js` (`RiskIssue` — `cardHtml` · `addManual` · `reportData` → 스냅샷 `riskReport`, 패널 `RecordPanel.SCHEMAS.risk`), 권한 `write.riskOwn` · 서버 scope `risk`. 지연 · 미결은 여기서 다루지 않음(「지연 · 미결 현황」) |
| 선행 Task 관계 종류 (`1.2SS+3` FS · SS · FF · 여유일) · 의도한 겹침 `predOk` | `modules/wbs/wbs-pred.js` (`WBSEngine.preds` · `parsePred` · `predText` · `predCheck` · `predStatus`), 패널 `WbsDetail._predHtml` · `setPredOk` |
| 유형 · 단계 구성을 바꿀 때 WBS · 산출물 연결 옮기기 (바꾸기 한 번에 한 번) | 화면 `WbsPhaseMap.change(바꾸는 일, 그리기)`, 파일로 들어올 때 `WBSEngine.phasesNow` → `movePhaseLinks` (`phase-map.js`) |
| 서브시스템 하나의 진척률 (L1 이 여럿이어도) · 다른 화면에서 한 건으로 가기 (필터에 가려져 있으면 풀고) | `WBSEngine.sysProgress` · `GShell.reveal` / `CheckList.openTask` / `MeetingManager.openAction` |
| WBS 단계 매핑 (L2 ↔ 유형의 표준 단계, 이름은 자유) · 기본 유형 | 계산 `modules/wbs/phase-map.js` (`WBSEngine.fillPhaseKeys` · `phaseMapState` · `typesFitting`), 창 `wbs-phase-map.js` (`WbsPhaseMap`), 기본 유형 `wbs-presets.js` (`DEFAULT_SDLC_PRESETS` · `DEFAULT_REQ_PRESETS`) |
| 영역별 점검표 (출시 전 · 기능마다 한 줄, 결과 · 출시 전에 고칠 목록) | `docs/check/NN_영역.md`, WBS 편집을 무작위로 섞는 시험 `tools/tests/e2e/wbs_fuzz.js` |
| 지운 Task 의 연결 빼기 (선행 · 외부 의존 · 게시판 · 작성 중 주간보고) | `core/app-refresh.js` (`forgetWbsTasks` — Task 를 지우는 곳은 번호를 다시 매기기 전에 부름) |
| WBS 를 고칠 수 있나 (담당 밖 서브시스템 · 상위 레벨 · 실적이 지워지는지 묻기) · 지금 조회한 Task | `modules/wbs/wbs-edit.js` (`wbsRowBlocked` · `wbsUpperBlocked` · `wbsAskActualLost` · `wbsShownLeaves`) · 잠긴 줄 `wbs-table.js` `wbsLockRow` |
| WBS 줄 이동 (순서 · 레벨 · 다른 부모) · 선택된 줄 | `modules/wbs/wbs-move.js` (`WbsMove`, `changeTaskLevel` · `moveTaskOrder`), 선택 `WbsDetail.select` |
| 사람 칸 (담당자 · 요청자 = 멤버 ID, 화면은 이름) | `core/data-registry.js` (`Who` · `MemberData`, 뺀 멤버의 이름 `Who.left` → `projectConfig.pastMembers`), 권한 글자 읽기 `AuthManager.parseRole`, 「나인가」 `RowRules.isMe` = 서버 `permission.is_me` |
| [Workgroup] 주간보고 · 회의 본문은 열 때만 (로그인 때는 머리 `_lite`) | 서버 `workgroup/server/dataset_io.py` (`BODY_FIELDS` · `_split_rows` · `read_bodies`) · `store.body_rows` (표 `TB_WBS_BODY`, API `/api/db/body` · load `full`), 화면 `core/body-load.js` (`BodyLoad` — 받기는 읽기 약속 `SyncManager.backend().body(key, ids)`: Workgroup `/api/db/body` · SimpleL 메모리, 본문이 필요한 곳에서 `if (!BodyLoad.weekReady(n)) return BodyLoad.week(n).then(다시 부름)`, 받은 본문 이어 쓰기 `carry`) — 본문을 쓰는 새 화면을 만들면 이 문을 거칠 것 |
| [Workgroup] 회사 공통 로그인(토큰) · DB 한 곳 · 사내 플랫폼 이식 안내 | 로그인 `workgroup/server/sso.py` (설정 app.ini `[sso]`, 직접 작성 `sso_custom.py`, API `/api/auth/sso`), 화면 `workgroup/webapp/static/js/core/auth-server.js` (`_applySso` · `ssoLogin`), DB `workgroup/server/db.py` (연결 · `upsert` · 백업 — sqlite3 를 다른 곳에서 부르지 않음), 안내 `workgroup/docs/porting/` (API 목록 `python tools/list_api.py` 로 다시 만듦), 시험 `test_server_api.py` `SsoTest` |
| Admin (관리자만 · 모든 프로젝트 공통) | 화면 `partials/15_config.html` — 전체 멤버 · SDLC 유형 · 시스템 설정(시스템 타이틀 `SystemTitle` · 보안 · [Workgroup] 가입 승인 `SignupSetting` — 승인 단추 `MemberList.approveHtml`, 서버 `backup.signup_approval` · `user_admin.api_approve`) (+ Workgroup 「저장소 · DB · 백업」), 권한 `AuthManager.TAB_POLICY`. 프로젝트 목록은 [프로젝트 설정 > 기본정보] (`ProjectManager.renderPanels`) |
| 바꾸기 전 비교 (추가 · 수정 · 삭제 건수) · 자료 점검 | `core/data-check.js` (`DataCheck.diff` — 같은 행 = `_uid`, 없으면 ID) |
| [Standalone] 멤버 파일 여러 개 합치기 · 멤버 암호 반영 · 저장 때 JSON | `modules/dataio/merge-batch.js` (`MergeBatch`) · `member-cred.js` (`MemberCred`) · `core/save-folder.js` (`SaveFolder`) |
| 회의록 엑셀 양식 · 양식 엔진 | `modules/meeting/meeting-template.js` (`MeetingTemplate` — 값 · 올리기, 기본 양식 `static/templates/` → `python tools/templates/embed_templates.py`), 엔진 `modules/dataio/xlsx-template.js` (`XlsxTemplate`, PM Hub Cost 와 같은 규칙) |
| 암호 저장 형식 (SimpleL: 1차 해시 → PBKDF2, 예전 형식 자동 전환) | `core/pwd-hash.js` (`PwdHash.make` · `match`), 저장 `AuthManager.storedHash` · 전환 `_upgradeLocalHash` — Workgroup 은 서버(`security.py`) |
| 권한 표 (역할 × 자료 · 메뉴 · 보는 범위) | `static/js/core/permissions.js` (`PERMISSIONS` — **서버 `workgroup/server/permission.py` 가 같은 파일의 PERM-JSON 부분을 읽음**, 한 곳), 화면 `Permission.allows` · `seesAll` · 행을 만들 · 옮길 서브시스템 `writableSystems` · `newRowSystem` · 보관 프로젝트를 여는 역할 `archivedView`(서버 `can_access_project`) · 기준선 등 승인할 역할은 승인 정의 표(`core/approvals.js`) · 한 번만 넣는 칸(첨부 열쇠) `rows.setOnce` · 행 잠금 `rowEditMode` (빈 담당 = 없음) · `canEditUpper` · `fieldOnly` · `canDeleteRow` · `staffView` (`core/data-registry.js`), 행 단위 규칙 `RowRules` · 잠금 `RowLock`(같은 파일 permissions.js — 서버 `row_filter` · `apply_patch` · `baseline_only`, 멤버 실적 저장 = patch), 저장 충돌 행 단위 합치기 `core/row-merge.js` (`RowMerge`, `SyncManager._autoMerge`), 체크아웃 대상 = WBS · 요구사항 · 산출물(서버 `locks.LOCK_KEYS`), 서버 `can_write` · 보는 범위 `scope_view`(다른 서브시스템 요약 `_ref` → 화면 `WbsRef`) · 상위 레벨 검사 `upper_changed`, 프로젝트 설정 `AccessRules`. 역할 이름을 코드에서 직접 비교하지 말고 표를 읽을 것 |
| 승인 공통 (승인 방식 · 대상 · 누가 승인 · 서버의 승인 확인) | 정의 표 `core/approvals.js` (`APPROVALS` APPROVAL-JSON — **서버 `workgroup/server/approvals.py` 가 같은 파일을 읽음**, 규칙 `Approvals.needs` · `canDecide` · `gate` · `decisionOnly`, 다른 묶음에 적힌 승인된 값 지키기 `marks` · `keepMarks`), 서버 역할 승인 확인 `LocalBackend.save` ③-1 · `store.save`, 화면 `common/approval.js` (`Approval` — 내 업무 「승인할 건」 `cardHtml` · 프로젝트 설정 ⑥ `fill` · `apply`, 대상마다 화면 글 `Approval.UI`), 기준선 화면 `BaselineUI` — 새 대상은 정의 표 `kinds` 한 줄 + `Approval.UI` 한 줄 (`docs/design/PLAN_approval.md`) |
| JS · Python 규칙 두 벌 공통 시험 사례 | `workgroup/tools/tests/fixtures/shared_rules_cases.json` (역할 × 목록 × 동작 저장 판정 `saveRow` 포함) — 화면 쪽 `tools/tests/unit/run_unit.js`, 서버 쪽 `workgroup/tools/tests/test_shared_rules.py`(서버 API 시험이 함께 돌림). 두 쪽 규칙(`ServerRules` · `ChangeHistory` · `SubsysList` ↔ `row_stamp.self_stamp` · `permission.*` · `history.changes`)을 고치면 여기에 사례를 더함 |
| 저장 모양 (두 판 같은 단위 = 파티션) | Workgroup `server/dataset_io.py` `TB_WBS_PART` (`DatasetIo.read_dataset` 은 이어 붙여 묶음 하나, 쓰기 `write_parts` 바뀐 파티션만 · `write_dataset` 통째, 본문 `BODY_JSON`, 예전 모양 `schema.py` `_upgrade_parts`), SimpleL `LocalBackend` (`PS::<pid>::<묶음>::<파티션>` 항목, `_reader` · `_putKey`, 예전 한 덩어리는 읽기만 · 쓸 때 바꿈), `AppStore` (지금 프로젝트만 먼저 · `loadLazy` · `setMany`) — 다른 프로젝트를 읽는 곳은 `await AppStore.loadLazy()` 먼저. 정리 `docs/DATA_MODEL.md` 4-1 |
| [Workgroup] 서버 읽기 속도 (동시 로그인) | `server/dataset_io.py` — 읽기 전용 경로는 전역 잠금 없이(`READ_NO_LOCK` + 읽기 transaction, WAL), 풀어 둔 자료 재사용 `read_view`(수정 시각 · 버전 · 길이가 같으면) · 보기 결과 기억 `memo`(저장하면 비움). 돌려준 값은 읽기만 할 것 |
| 저장 단계 (서버 역할 — 두 판 같은 순서: 권한 → 상위 레벨 → 행 규칙 → 충돌 → 표시 → 허용 칸 → 합치기 → 이력 → 쓰기) | SimpleL JS 서버 `core/data-backends.js` `LocalBackend.save` (계정 한 줄은 `setAccount`), 규칙 `core/server-rules.js` (`ServerRules.stamp` · `upperChanged` · `clampProgress` — Python `row_stamp.self_stamp` · `permission.upper_changed` · `clamp_progress` 와 같은 결과), Workgroup `server/store.py` `SaveJob`(`check` → `write` → `write_history`). 화면 `SyncManager.save` 는 미리 막기(diff) + 보내기만 — 새 저장 규칙은 두 서버 역할에 |
| 저장소 약속 (두 저장소 같은 이름 — 화면은 `SyncManager.backend().함수`) | 읽기 `load` · `body`, 저장 `save`, 로그인 `changePassword` · `storedHash` (SimpleL `verifyPassword` · `setAccount`), 프로젝트 `listProjects` · `createProject` · `updateProject` · `removeProject` · `projectMembers` · `copyMembers` · `loadProject` · `importProject` · `clearTasks`, 멤버 관리 `adminUsers` · `saveAdminUser` · `deleteAdminUser` · `allAccounts`, 프로젝트 파일 고르기 `pickProjectFile`, 표시 문구 `storageLabel` · `createNote`, 설정 `systemTitle` · `setSystemTitle`, 표시 `accountsInBrowser` · `keepsSnapshots` · `resetNote` — `core/data-backends.js` · `core/server-backend.js` |
| 읽기 약속 (load · body · 보는 범위) | `backend().load(keys)` · `body(key, ids)` — SimpleL `LocalBackend` · Workgroup `ServerBackend`. 보는 범위 거르기는 JS 서버 `ServerRules.scopeView` · `rowVisible` · `ownRows` = Python `scope_view` · `row_visible` · `own_rows` (켜고 끔 `editions.viewScope` — SimpleL 끔 · Workgroup 켬), 로그인 뒤 다시 받기 `SyncManager.needsLoad` |
| 로그인 방식(아이디만 · 암호) · 판마다 다른 기본값 | 판별 기본값은 권한 표 `permissions.js` 의 `editions` (`Edition.get` — 로그인 방식 · 프로젝트 관리 역할 · 기본 프로젝트 숨김 · 보는 범위, 서버 `permission.EDITION` · `project_admin`), 로그인 `core/access-control.js` (`getAuthPolicy`, `idOnlyLogin`, `pwdVerified`) |
- **여러 파일을 같은 식으로 고칠 때**는 파이썬 스크립트 한 번으로 고친다(파일마다 Edit 반복 금지). 고친 뒤 다시 읽어 확인하지 않는다.
- **시험은 필요한 만큼만**: **크기 · 색 · 문구처럼 화면 모양만 바꾼 수정은 배포 버전이라도 전체 시험을 돌리지 않음** — 검사 도구 + 전후 캡처 + `layout_check.js` 만 (2027-01-01 사용자); 작은 수정 → `node --check <파일>` + `python tools/check_ui_debt.py`; 계산 수정 → `node tools/tests/unit/run_unit.js`(1초); 화면 동작 변경 → E2E 1회.
  E2E 는 끝에 한 번 돌린다(Standalone ~3분, Workgroup ~4분 — 2026-11 실측 249초, 그중 25초는 "주기 통신 없음" 확인용 대기).
- **화면 확인 캡처**는 deviceScaleFactor 1, 필요한 영역만 clip. 사용자에게 보낼 것만 2배/합성.
- 미리보기용 정적 서버: 배포 폴더 이름이 `/pprjmgmt` 이어야 한다(심볼릭 링크 폴더를 쓸 때 기존 폴더가 있으면 그 안에 링크가 생기니 새 폴더로).
- 사용자가 설명만 원하면 코드를 고치지 않는다. 큰 디자인 변경은 **실제 화면에 임시 CSS 를 입힌 전/후 캡처**로 먼저 확인받는다.

## 1-1. 유지보수 규칙 (기능을 바꿀 때마다)
- **같거나 비슷한 기능은 같은 소스 구조 · 같은 이름 규칙 · 같은 자료 구조 (기본 규칙, 2026-12-23 사용자)**: 문제가 난 곳만 고치지 말고 같은 구조의 항목을 모두 같은 방식으로.
  - 목록 화면(한 행 = 한 건)은 모두 공통 목록 엔진 `VList.render(tbody, items, { key, row, text, empty, after, all })` (`common/vlist.js`) — 줄이 많으면 보이는 부분만 · 누르면 입력칸(`LazyEdit`) · 찾기(Ctrl+F `VFind`) · 이동(`VList.revealKey`). 새 목록도 이것으로만 만들고 `tbody.innerHTML = rows.map(...)` · `createElement("tr")` 를 새로 쓰지 않음 (체크 칸으로 고르는 창은 `all: true`)
  - **필터 줄 · 상태 버튼도 목록 정의 표에** (`filters` · `chips`) — 화면 마크업에는 자리(`<span class="lf-slot" data-list-filters="키">`)만, 거르기는 `ListKit.apply(키, 행)` 한 번. 엑셀 내려받기 · 올리기는 모든 목록이 `DataIO.download/pick(종류)` (자료 종류 = `datasets.js` 의 `io`)
  - **목록 정의 표 `core/lists.js` (LIST-JSON) 에 등록**: 이름 규칙 객체 `<이름>List` · 그리기 `<이름>List.render()` · 표 `<이름>Table` / 본문 `<이름>TableBody` · 표준 칸(제목 · 담당 · 상태 · 날짜). 등록하면 공통 목록 시험(E2E 「Every registered list」)이 저절로 붙음
  - **열은 목록 정의 표의 `cols` 한 곳** → 공통 기능 `common/list-kit.js` (`ListKit`)가 머리글(`paintHead`) · 행 칸(`row`) · 고치기(`data-change="ListKit.set"`) · 붙여넣기(`registerPaste`) · 상세 패널 칸(`panelFields`) · 엑셀 열(`installExcel`) · 엑셀 읽기(`fromExcel` — 목록 규칙은 그 목록의 `fromExcel(row, raw)`) · 추가(`add`) · 삭제(`remove`)를 만듦. 목록 객체에는 그 목록만의 규칙만(`newRow` · `set(row, 칸, 값)` · `removeConfirm` · `afterRemove` · `editable` · 직접 그리는 칸 `cell*`). 칸 목록을 붙여넣기 · 패널 · 엑셀에 따로 적지 않음 (구조 검사 실패). 행 열쇠 = 그 기록의 ID, 표 끝 `decorate` · 새 행 입력 줄 `GridPaste.appendNewRow` 는 `after` 에서
  - **자료 칸은 표준 이름만** (`docs/DATA_MODEL.md` 3-0): 이름 `name`(관리 대상) / 제목 `title`(요청 · 보고 · 일정), 담당 `owner` · 요청자 `requester`, 날짜 `regDate` · `dueDate` · `doneDate`, 조치 `action`, 판정 `judge`, 비고 `note`, 상태 공통 값 진행전 · 진행 · 완료 · 보류 · 삭제. 화면 용어도 표의 것 (완료 예정일 · 담당자 …)
  - **구조 검사 `python tools/check_structure.py`** (E2E 가 함께 돌림) — 목록 정의 표 검사 + 손으로 만든 행 · 예전 칸 이름이 파일마다 늘면 실패 (줄면 기준이 낮아짐, `tools/structure_debt.json`). 커밋 전에 `check_ui_debt.py` 와 같이
  - 새 기능을 만들기 전에 비슷한 기능이 이미 어떤 구조인지 찾아보고(위치 지도) 그 구조를 따른다. 다르게 해야 하면 이유를 사용자에게 먼저 말함
- **옛 개념 삭제 확인**: 기능을 바꾸면 더 쓰지 않게 된 필드 · 함수 · 화면 문구 · 창(modal)을 같은 커밋에서 지운다.
  예전 자료를 새 모양으로 바꾸는 코드는 `static/js/core/migrate.js` 에 단계로 넣고 `Migrate.VERSION` 을 올린다 (화면 코드에 "예전 값이면 …" 을 흩지 않는다).
- **자료 정의**: 자료 묶음 · 필드를 바꾸면 `docs/DATA_MODEL.md` 를 함께 고친다.
- **같은 정의는 한 곳**: 기본 SDLC · 개선과제 유형은 `WBSEngine.DEFAULT_SDLC_PRESETS` · `DEFAULT_REQ_PRESETS` 만. 상태 · 우선순위 목록도 복사하지 않고 읽어 쓴다.
- **계산은 공통 파일에만 (2026-12-31 사용자: 「표준 수식은 항상 공통으로, 조건만 파라미터로」)** — 화면 · 보고서는 자료를 넘기고 받은 값을 그리기만 한다. 구조 검사(calc)가 직접 계산한 줄을 막음
  | 계산 | 파일 |
  |---|---|
  | 진척률 · 달성률 · 차이(%p) · 가중치 합산 · 곡선 · Task 상태(지연 …) | `common/calc/progress.js` (결과 모양 `{ plan, actual, rate, gap, raw }` 하나) |
  | 건수(전체 · 완료 · 진행 · 미결) · 기한 지남 · 마감 임박 · 완료 판정 · 비율 · 가중치 합 · MM · 서브시스템 상태 | `common/calc/metrics.js` (`countOf` · `reqStats` · `vocStats` · `defectStats` · `actionStats` · `delivStats` · `taskStats` · `isPast` · `sysStatus` …) |
  | 날짜 사이 일수 · 근무일 수 · 날짜 더하기 · 읽기 | `common/util/day-util.js` (`diff` · `workDays` · `addDays` · `parse`) |
  | 글자로 온 숫자 읽기 | `common/util/num-util.js` |
  | 날짜 글자 만들기(`iso` · `ymd` · `ym`) · 달의 마지막 날 `monthEnd` · 주의 첫날 `weekStart` · 올해 `year` · 파일 이름 시각 `fileStamp` | `common/util/day-util.js` |
  | 화면에 넣을 글자(`escapeHtml` · `escapeAttr`) · 글 앞부분만 자르기 `TextUtil.cut`(이모지를 반으로 자르지 않음) · 빈 값 `TextUtil.isBlank`(0 과 구분할 때만) · 파일 크기 `TextUtil.fileSize` | `common/util/text-util.js` |
  | 기간 → PPT 눈금 · 날짜의 자리 | `ExecDeck.timeScale` (`modules/report/exec-deck.js`) |
  - 화면 파일에서 날짜 글자를 직접 만들거나(`getMonth() + 1` …) `new Date()` 로 오늘을 정하면 구조 검사(UTIL) 실패
  - 기준일 · 달력일/영업일 · 서브시스템 · 차수 같은 조건은 **인자로** 넘긴다. 조건이 다르다고 함수를 새로 만들지 않는다
  - 새 숫자 = 공통 함수 + `run_unit.js` 항목 + `regress_check.js` 「one progress figure / one count everywhere」. **수식 · 기준은 스스로 정하지 않는다** — 계산 정답표(`docs/ops/계산정답표_*.xlsx`)와 `docs/HANDOFF.md` 의 확정 규칙대로, 바꿀 때는 먼저 사용자에게
- **버전 주석 금지**: `[v3.9.0]` 같은 이력은 코드에 쓰지 않는다(커밋 · `RELEASE_NOTES.md` 에). 주석은 "왜 이렇게 하는지"만.
- **문구**: 숫자 · 이름이 들어가는 화면 문장은 `I18N.tf("가중치 {n}%", { n })` 로 만들고 `i18n-en.js` 의 `templates` 에 같은 틀의 영어를 넣는다. 여러 조각을 이을 때는 조각마다 `<span>`.
- **안 쓰는 코드 찾기**: 큰 정리 뒤에는 아무 데서도 부르지 않는 함수 · 메서드가 없는지 확인한다.

## 1-2. 구조 품질 기준 (2026-12-31 사용자: 「급하지 않다고 남겨놓지 말아」)
**발견한 것은 그 버전에서 끝낸다.** 남은 일을 「급하지 않으니 나중에」 · 「그 화면을 고칠 때 하나씩」으로 나누지 않음. 아래는 모두 0 이고, 도구가 다시 늘어나는 것을 막는다 (커밋 전 · E2E 에서 함께 돌림)
- **부채 0** `python tools/check_debt.py`: 「있으면 부른다」 typeof(판 전용 객체만 확인을 남김) · 인라인 스타일 · 고정 색 · 예전 색 이름 · 파일마다 만든 esc · 조용한 catch · 상태 글자 비교. 꼭 남길 줄은 `debt-ok: 이유`. 영역별 현황 `--report` → `docs/DEBT_STATUS.md`
- **조용히 넘기는 오류 금지**: 사용자가 시작한 일은 알림까지 — 그냥 던지면 `UiEvents._failed` 가 알림, 작업 폴더는 `SaveFolder._warnFile`. 배경 작업은 콘솔
- **손으로 만든 표 행 0 · 옛 이름 0 · 이름 있는 함수 150줄 · 파일 800줄** `python tools/check_structure.py` — 넘기 전에 뜻 단위로 나눔(같은 객체에 메서드로, 파일은 `Object.assign`). 표는 작은 미리보기도 `VList.render`
- **자료형 검사는 모든 화면 파일 + 서버** `python tools/check_types.py` (화면 tsc · 어디에도 없는 메서드 이름 · 서버 mypy). 화면 요소는 종류를 적음 `/** @type {HTMLInputElement} */ (…)`. 브라우저에 이미 있는 이름(`History` · `StorageManager` · `LockManager` …)을 우리 객체 이름으로 쓰지 않음
- **서버 Python**: 모든 함수에 자료형 · 갈래 10 이하 · `except Exception` 은 이유(`debt-ok:`)가 있을 때만 · 받은 오류에서 다시 던지면 `raise … from` · 한 줄 120자 · 관리자인지는 `is_sys_admin` · 전역 변수를 함수에서 바꾸지 않음 · 함수 안 import 는 그 줄에 이유 · 한 글자 매개변수 금지 (구조 검사). 설정 숫자는 `config_int` · `config_float` 로만. 읽기 결과를 기억할 때(`DatasetIo.memo`) 사람마다 다른 결과면 멤버 ID 를 열쇠에 넣음
- **숨기기는 `hidden` 속성 하나로**: 마크업은 `hidden`, 켜고 끄기는 `el.hidden = !on` (`style.display` 로 하지 않음 — 창(modal)만 예외). 규칙은 `components.css` 맨 끝 한 줄
- 화면 모양을 건드리는 정리는 `css_safety_net.js --save/--check`, 보고서는 `deck_snapshot.js --save/--check` 로 그대로인지 확인. 계산 · 판정은 공통 파일로 옮기고 `run_unit.js` 에 항목을 더함

## 2. 화면 스타일 규칙 (UI 부채 줄이기)
- 브라우저 `prompt()` · `confirm()` · `alert()` 를 쓰지 않는다 (`openPromptDialog` · `openConfirmDialog` · `showToast`).
- **새 코드에 `!important` · 인라인 `style=""` · 고정 색(#hex)을 쓰지 않는다.** 색은 테마 변수만:
  **새 코드는 제품군 표준 이름** (PM Hub Cost 와 같음, 2026-12 사용자): `--bg --card --sub --line --line-strong --text --text-sub --muted --primary --primary-hover --primary-tint --on-primary --ok --ok-bg --warn --warn-bg --bad --bad-bg --chip --focus --c1 --c2 --c3 --c5` + SimpleL 만의 `--chart-* --lvl-* --tint-info-text --btn-*`.
  예전 이름(`--bg-main --bg-card --border-color --success` …)은 없앴음 (쓰는 곳 0) — 다시 만들지 않음.
  - 예외: 이미 있는 `!important` 규칙을 덮어야 할 때만 (그 자리에 이유 주석).
- **화면을 고치면 그 화면의 인라인 스타일 · `!important` · 고정 색을 함께 줄인다**(같은 모양의 CSS 클래스로 옮김).
- `python tools/check_ui_debt.py` — 화면별 개수가 **늘면 실패**, 줄면 기준(`tools/ui_debt.json`)이 자동으로 낮아진다. 커밋 전에 실행. `--report` 로 화면별 현황.
- **글자 크기 4단계 (2026-11 사용자와 정함)**: ① 화면 제목 16 `--fs-lg` · ② 표 머리 · 구역(카드) 제목 13 `--fs-base` · ③ 본문 · 엑셀 칸 · 필터 · 상태 단추 12 `--fs-sm` · ④ 보조 글 · **모든 단추** 11 `--fs-xs`. 현황(집계) 표 `.matrix-table` 은 머리 · 본문 모두 11 (고치는 목록 표는 12) — 한 표만 다르게 하지 않음. 예외: 작은 숫자 배지 · 달력 칸 표시 10 `--fs-2xs`, 큰 숫자(KPI) 18 · 24. 그 밖의 크기(12.5 · 11.5 …)를 새로 만들지 않는다 (보고서 · 엑셀 · PPT 파일 양식은 따로)
- 상태 색은 뜻이 있다: 정상 = success(초록), 주의 = warning(주황/노랑), 지연 · 위험 = danger(빨강). 장식에 쓰지 않는다.
- 이모지는 화면에 그대로 써도 `icons.js` 가 같은 모양의 선 아이콘으로 바꾼다. 새 이모지를 쓰면 `Icons.MAP` 에 아이콘을 추가.
- 새 한국어 화면 문구는 `i18n-en.js` 의 `exact` 에 영어를 함께 넣는다.

## 3. 테마 (3가지, 확정 — 2026-12 사용자: 관리 부담 · 사용량으로 6 → 3)
| 화면 이름 | 저장 값 | 성격 |
|---|---|---|
| Slate (기본, 예전 화면 이름 Light) | `light` | **SimpleL 기준 색(예전 Urban Slate) — PM Hub Cost 의 Light 가 이것을 따름** (2026-12-29 사용자) · 선 두 단계 · 그라데이션 단추 |
| Obsidian (예전 화면 이름 Dark) | `dark` | **SimpleL 기준 색 — Cost 가 따름** (2026-12-30 사용자, 0.9.94) · 맨 위 줄 · 메뉴 `--header-bg` 가 가장 어둡고 바탕 → 카드 → 보조 칸 → 칩 순으로 밝아짐 · 화면명 배너만 푸른색(`--banner-bg` + 왼쪽 띠) |
| Pop | `pop` | 팝아트: 흰 바탕 · 노란 배너 · 원색 띠 · 굵은 먹선(배너 · 고른 메뉴 · 주 버튼에만) — SimpleL 계열만의 테마 (Cost 에는 없음) |
- Light · Dark 의 색 변수는 `themes.css` 맨 끝 한 곳 — 표준 이름(`--bg` … `--c5`, Cost 와 같은 이름) + SimpleL 만의 것(`--input-border`, `--btn-*`, `--th-bg`, `--chart-*`, `--lvl-*`). **Light 값은 SimpleL 이 기준**(Cost 가 따라옴 — 아직 안 맞춘 것은 HANDOFF 「사용자에게 알릴 것」), Dark 도 0.9.94 부터 SimpleL 기준. 화면명 배너 `--banner-bg` · `--banner-line`, 표 칸 선 `--cell-line`. Dark 의 단추 · 칩 위 파란 글자는 `--primary` 가 아니라 `--tint-info-text` (4.5:1). 표준 이름은 `prjcost` v5-serverless `docs/PRISM_STANDARD.md` §7 · `docs/LINKED_APP_STANDARD.md`
- 새 색 이름이 필요하면 **세 테마 모두**(Pop 포함)에 같은 이름으로 정의
- 저장 값은 제품군 표준 `light · dark · pop` (2026-12 사용자, 1.9.22 — 예전 `urban-slate` · `electric`). 예전 값은 열 때 `THEME_ALIASES` 가 바꿔 읽음: urban-slate · brown · navy · classic · matte · green · nordic-sage · ocean · purple · 모르는 값 → light, electric → pop, graphite · obsidian → dark. Workgroup 서버 · app.ini 도 같은 규칙(`settings.theme_name`)
- 새 화면 요소를 만들면 **3개 테마 모두**에서 확인(특히 Dark 의 밝은 상자, Pop 의 테두리).
- **선택된 메뉴(1단 · 서브메뉴 · 옆 메뉴)의 배경 · 글자색은 `themes.css` 의 `/* @menu-standard */` 블록에만** (다른 파일에 쓰면 `check_ui_debt.py` 실패 — 레이어가 달라 패치 때마다 색이 뒤집히던 원인). 서브메뉴는 옅은 주색 바탕, 검은 바탕 금지
- **화면 전환 경로(탭 열기 · 테마 · 저장 표시)에서 문서 전체 `querySelectorAll` · 배치 읽기(`innerText` · `offsetHeight` · `getBoundingClientRect`) · 숨은 화면 그리기 금지** (읽기가 필요하면 모아서 한 번에 — `OverflowCheck`) — 큰 WBS 에서 1초 이상 멈춤 (HANDOFF 「화면 전환 속도」)
- 표 제목 행에 진한 고정 색을 쓰지 않는다: 묶음 제목은 `--tint-*` 클래스(`.col-phase` `.col-req` `.col-voc` `.col-deliv`), 합계는 `.col-total`.

## 4. 용어 · 이름
Task · 멤버 · PL · 다운로드/업로드 · 마스터 파일 · 내 작업 파일 · 프로젝트 설정 · 도메인 · 스냅샷 · Phase · 실제 시작/종료 ·
진행전(예전 대기 · 착수전) · N차(예전 N회차) · 프로젝트 파일(예전 마스터 파일) · 파일 병합 · 보고 · 게시판 · 확인 알림(예전 체크할 일) · Admin · Dashboard · Gantt.
엑셀 시트 이름(`0_프로젝트기준정보` 등)과 읽기 규칙은 예전 이름도 받아야 한다(멤버 시트: 사용자/작업자/멤버).

**단추 이름**: `docs/BUTTON_NAMES.md` 의 표에서 고름 (저장 = 바로 기록될 때만 · 적용 = 화면 자료에, 저장 필요 · 반영 = 밖에서 온 자료 · 확인 = 묻는 창의 답). 쓰지 않는 말은 구조 검사가 막음.
**묻는 창**: `openConfirmDialog(글, 할 일, { ok: "삭제", kind: "danger" })` · `openPromptDialog(…, { ok })` — 「확인」 대신 할 일 이름 (구조 검사).
**단추 모양**: 종류 `data-btn` 하나로만 (색 클래스 `btn-danger` · `btn-primary` … 를 새로 쓰지 않음). 한 건 삭제는 `ButtonStandard.del`, 목록에서 빼기는 `ButtonStandard.takeOff` 만 부름 — 삭제 단추를 직접 그리면 구조 검사 실패.

## 5-1. 두 판 구조 원칙 (2026-12-22 사용자와 확정 — 새 코드는 반드시 이대로)
**두 판은 같은 구조다. 「서버 역할」을 SimpleL 은 JS 서버(브라우저 안 `LocalBackend`)가, Workgroup 은 Python 서버가 할 뿐이다.**
1. **화면 · 저장 흐름은 한 벌**: 화면 코드 · `SyncManager` 에 판 구분을 넣지 않는다. Workgroup 이 공통 메서드를 통째로 덮어쓴 사본(`overrides/`)은 없애 가는 대상 (새로 만들지 않음)
2. **서버 역할은 같은 약속 · 같은 순서**: 읽기 · 본문 읽기 · 저장 · 로그인 · 프로젝트 · 멤버 · 백업을 **기능 단위**의 같은 약속으로(통신 세부는 같게 하지 않음).
   저장 단계는 두 서버가 같은 순서: 권한 → 상위 레벨 잠금 → 행 규칙 → 멤버 칸 → 충돌 → 최종 수정 · 등록자 표시 → 합치기 → 변경 이력 → 쓰기.
   새 저장 규칙 · 기록은 **화면(`SyncManager`)이 아니라 서버 역할 자리**에 넣는다 (SimpleL `LocalBackend` · Workgroup `store.save` 둘 다)
3. **정의는 한 곳**: 권한 표(`permissions.js` PERM-JSON)처럼 화면 · 서버가 같은 파일을 읽음 — 자료 묶음 · 표시 대상 · 본문 칸 · 이력 대상 · 체크아웃 대상도 같은 방식으로 모음 (두 언어에 따로 적지 않음)
4. **판마다 다른 동작은 권한 표의 판별 기본값으로**: 보는 범위 · 로그인 방식처럼 같은 기능의 동작 차이는 `isLocal()` 분기가 아니라 표의 값(SimpleL 묶음 / Workgroup 묶음). 판 고유 기능의 켜고 끔은 넣지 않음
5. **실제로 저장하는 모양은 판별로 다를 수 있음**: SimpleL 은 브라우저 저장소에 프로젝트 한 덩어리(2년 · 서브시스템 10개 규모까지 충분), Workgroup 은 DB 묶음별 + 본문 따로 — 약속 뒤에 숨겨 화면은 모름 (본문 읽기도 같은 약속: SimpleL 은 메모리에서 바로)
6. **판 고유 기능은 판 구분 유지**: SimpleL 파일 기능(작업 폴더 · 보내기/받기 · 병합 · 보고용 HTML · 샘플) / Workgroup 체크아웃 · 채팅 · 첨부 · 감사 · 다운로드 제한
7. **규칙 두 벌(JS · Python)은 공통 시험 사례 파일로 묶음**: 같은 입력 → 같은 결과를 두 쪽 시험이 확인
8. **서버의 최종 확인은 유지**: 화면은 미리 막는 안내, 서버(두 판의 서버 역할)는 최종 확인 · 기록 — 일반 보안 점검(클라이언트 검증만 금지) · 동시 수정 정확성 때문
9. **자료 변환**: 1.0 전 자료(시험 자료)는 변환하지 않음. 1.0 뒤에는 「변환이 필요 없게」(새 칸 더하기 · 읽을 때 해석) 먼저, 꼭 필요하면 서버 역할로 두 판 같은 단계 번호
- 진행 순서와 지금 위치는 `docs/HANDOFF.md` 「두 판 구조 표준화」

## 5. 두 판 운영 (한 코드)
- 화면 코드는 한 벌. 판마다 다른 것:
  - `index.html` 의 `<!--#sa--> … <!--#/sa-->`(Standalone 에만) · `<template data-edition="workgroup"> … </template>`(Workgroup 에만) — `tools/edition.py` 가 배포할 때 판에 맞게 남김
  - `workgroup/` — 서버(`server/`, `wbs_db_server.py`), 설정(`conf/app.ini`), Workgroup 도구 · 시험, 그리고 `workgroup/webapp/`(Workgroup 전용 화면 파일 · 생성 파일 · 덮어쓰기)
  - **덮어쓰기 파일 없음** (0.9.34): Workgroup 만의 기능은 공통 코드에 없는 이름만 더하는 파일 — 로그인 추가 기능(회사 공통 로그인 · 가입 · 암호 스스로 초기화) `workgroup/webapp/static/js/core/auth-server.js`, 새 버전 알림 · 서버 연결 확인 `server-watch.js`, 서버 전체 백업 `system-backup-server.js`.
    공통 동작이 판마다 다르면 **저장소 약속**(`LocalBackend` · `ServerBackend` 의 같은 이름 함수 · 표시 `inBrowser` `files` `quietSave` `accountsInBrowser` `shortLabel`) · **권한 표 editions**(`storage` …) · 연결 줄(`typeof RealtimeChatManager !== "undefined"` …)로. 화면 코드에 `isLocal()` 분기를 두지 않는다 (구조 검사 실패)
- 시험 (2026-11 결정): 버전을 마칠 때 **Standalone E2E + Workgroup 서버 API 시험(9초)은 항상**, **Workgroup E2E(약 4분)는 화면 · 저장 쪽을 고친 버전에서 함께**. **Workgroup 배포본은 서버 · 체크아웃 · 로그인 등 Workgroup 고유 기능을 바꾼 버전이면 함께 만들어 보냄** (2026-12-22 사용자 — 그 밖에는 요청할 때만, 소스는 함께 고침):
  `python tools/edition.py assemble workgroup <폴더>` → 그 폴더에서 Workgroup 시험(아래 6).
- Workgroup 만의 것: 서버, 로그인 · 계정 등록, 체크아웃 잠금, 채팅, 첨부, 도움말 내장(manual-viewer). Standalone 만의 것: 📦 마스터 파일 메뉴, 샘플 프로젝트, IndexedDB 저장(Workgroup 은 같은 이름의 localStorage `AppStore`).
- 저장: 두 판 모두 자동저장 없음 — [저장]을 눌러야 기록. 화면 설정(기준일 · 테마)과 프로그램이 한 자료 변환만 조용히 기록(`SyncManager.saveSettingsQuiet`).
- 초기 암호는 두 판 모두 `1234`, 처음 들어올 때 변경 필수. 설치본은 샘플 없이 빈 상태(Workgroup 시험은 `workgroup/tools/tests/fixtures/initial_sample.json`).
- 버전: 두 판 같은 번호 (`conf/app.ini` · `workgroup/conf/app.ini` 의 version). **번호 규칙 (2026-12-31 사용자)**: 가운데 = 큰 묶음(0.10 → 0.11), 맨 뒤 = 배포한 뒤의 오류 수정(0.10.1), 정식 오픈 = 1.0.0. **배포 파일을 낼 때만 올림** — 작은 요청은 모아서 한 번호로, 내지 않은 동안은 릴리즈 노트의 지금 항목에 더함. 비교 순서는 0.9.99 < 0.10.0 (2026-12-15 — 1.x ~ 2.6.1 은 0.9.0 보다 앞선 예전 번호, 혼동 주의) — 올린 뒤 `python tools/app_config.py` (화면 설정 + README · 매뉴얼 머리의 버전 표기를 함께 맞춤). 릴리즈 노트: `RELEASE_NOTES.md` · `workgroup/RELEASE_NOTES.md` (0.9.0 보다 앞선 기록은 각 `docs/history/`).

## 6. 시험 · 배포
- **E2E 는 실패 0 이 기준** (2026-11 사용자): 화면을 바꾸면 그 시험도 같은 커밋에서 고친다 (문구 → 시험 고침, 지운 기능 → 시험 지움, 실제 오류 → 코드 고침). "전과 같은 실패"로 넘기지 않는다
- Standalone: `node tools/tests/e2e/run_e2e.js` (배포 zip 을 만들어 `/pprjmgmt` 에서 시험) · `python tools/make_release.py <폴더>` (pprjmgmt 폴더판). **작업 후 이 zip 을 만들어 사용자에게 보낸다** (`--root` 판은 요청할 때만)
- Workgroup: `python tools/edition.py assemble workgroup <폴더>` 다음 그 폴더에서 `node tools/tests/e2e/run_e2e.js`(실제 서버, ~4분) · `python tools/tests/test_server_api.py`(10초) · `python tools/make_release.py <출력 폴더>`
  (화면 부채 기준 `tools/ui_debt.json` 은 맨 위 한 벌 — 조립할 때 함께 복사됨, `workgroup/` 에 따로 두지 않음)
- 호환 시험 자료: `tools/tests/fixtures/` (상대 판에서 만든 프로젝트 백업 JSON)

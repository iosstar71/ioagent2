# 서버 변경 기록 (Workgroup)

Java 서버처럼 이 서버를 옮겨 만드는 쪽이 **바뀐 것만 골라 맞추도록** 남기는 기록입니다.
`workgroup/server/` 의 소스가 바뀌면 여기에 한 줄 이상 적고 `python tools/check_server_log.py --mark` 를 돌립니다. 적지 않으면 구조 검사가 실패합니다.

적을 것: API 경로 · 요청과 답의 칸 · DB 표 · **권한과 저장 규칙 · 오류 코드 · app.ini 설정 뜻**. 구조만 바꾸었으면 「동작 바뀜 없음」이라고 적습니다.

## 0.12.1 (0.12.0 과 견줌)

API 경로 · DB 표는 그대로입니다. 확정한 주를 지키는 규칙의 빈틈과 저장 시각을 고쳤습니다.

| 무엇 | 0.12.0 | 0.12.1 | 어디 |
|---|---|---|---|
| 확정한 주의 `wbsData` 저장: 저장본의 최하위 Task | 저장본에 있는 칸만 되돌림 | `aProg` · `aStart` · `aEnd` 를 저장본과 똑같이 (저장본에 **없던 칸은 지움**) | `week_actual.keep` |
| 〃 : 그 밖의 최하위 Task (새 Task · 나눈 Task · 하위가 없어진 상위) | 들어온 대로 | `aProg` = `actualsData` 로 본 이번 주 값(자기 기록 → 가까운 상위의 기록 → 0). 날짜: 자기 기록만 있는 Task(지웠다 되살린 것)는 들어온 것, 나눈 Task 는 가장 가까운 저장본 상위의 것, 나머지는 `""`. `aEnd` 는 `aProg` ≥ 100 일 때만 | `week_actual._wanted` |
| 〃 : `blocked` 의 건수 | 되돌린 모든 줄 | 저장본에 있던 Task 와, 실적 · 날짜를 적어 보낸 새 Task 만 | `week_actual.keep` |
| `keep` 의 인자 | `(rows, prev)` | `(rows, prev, recs, week)` — `prev` · `recs` = **모든 서브시스템**의 저장된 `wbsData` · `actualsData` (다른 서브시스템에서 옮겨 온 Task 도 저장본 그대로), `week` = 이번 주의 마지막 날 | 〃 |
| `actualsData` 행의 `base` | `true` | **첫 기록을 남긴 시각**(글자). 예전 `true` 는 그 행이 다시 기록될 때 그 행의 `_upd` 로 바꿈. 화면에서 만든 첫 기록(저장본에 없는 행의 `base`)은 서버 시각으로 | `week_actual.record` · `guard` |
| 이미 확정한 행에 이번 주 값을 덧붙일 때 | `_upd` 를 바꿈 | `_upd` · `_updBy` 그대로 (잠긴 값을 적을 뿐 바뀐 실적이 아님). 같은 저장에서 확정한 행은 바꿈 | `week_actual.record` |
| 저장 시각 (`_upd` · `aAt` · `confirmAt` · 버전표 `at` · 변경 이력 `until`) | 서버 시간대. 주별 기록만 프로젝트 시간대 | 한 번의 저장에 시각 하나, **프로젝트 시간대**(`projectConfig.timezone`, 없으면 app.ini) | `store.SaveJob.at` · `row_stamp.self_stamp(…, at)` |

공통 시험 사례: `weekKeep` · `weekGuard` · `weekRecord` 고침 · 더함. 무작위 자료로 JS 와 Python 결과가 같은지는 `tools/tests/unit/invariants.js` 의 `confirmedEdit` 로 만든 자료로 견줌.

## 0.12.0 (0.11.1 과 견줌)

API 경로 · DB 표는 그대로입니다. 주별 실적에 **확정**이 생기고, 주간보고 숫자를 따로 받던 예외를 지웠습니다.

| 무엇 | 0.11.1 | 0.12.0 | 어디 |
|---|---|---|---|
| `actualsData` 행의 칸 | `done` | `done` 없앰. `confirmAt`(확정한 시각) · `confirmBy`(이름). 취소하면 둘 다 `""` | `week_actual.record` |
| 확정한 주 | — | 서브시스템마다 `confirmAt` 이 있는 행 가운데 가장 늦은 주까지가 모두 확정. 어느 주가 확정인지 = 가장 늦은 확정 주 > 그 주의 마지막 날 − 7일 | `week_actual.through` · `covers` |
| `actualsData` 저장 | 들어온 대로 | 저장본과 들어온 것이 **모두 확정**인 주까지는 저장본 그대로. 새로 확정한 행의 `confirmAt` · `confirmBy` 는 서버가 적음(보낸 값은 쓰지 않음). 행의 `confirmAt` · `confirmBy` 는 고친 것으로 세지 않음(`_upd` 그대로) | `week_actual.guard` · `row_stamp` |
| `wbsData` 저장 | — | 이번 주가 확정된 서브시스템(저장본의 `actualsData` 로 판정)은 최하위 Task 의 `aProg` · `aStart` · `aEnd` 를 저장본 값으로 되돌려 저장하고 `blocked` 에 `wbsData[<서브시스템>] (확정한 실적 n건은 그대로 둠)`. 새 Task · 계획 · 구조는 받음. 행 규칙 바로 뒤, 충돌 확인 앞 | `store.SaveJob` · `week_actual.keep` |
| 쓸 수 없는 작성 완료 주간보고의 숫자 | 담당 줄 · 전체 숫자만 받음 | 받지 않음 (다른 행과 같은 권한 규칙, `blocked`) | `permission.report_numbers` 지움 |
| 주간보고 `snapshot` | — | `curves`(계획 · 실적 곡선) 칸이 늘어남. 서버는 해석하지 않음. `numAt` 은 쓰지 않음 | — |

공통 시험 사례: `reportNumbers` 지움, `weekRecord` 고침, `weekThrough` · `weekKeep` · `weekGuard` 더함.

## 0.11.1 (0.11.0 과 견줌)

API 경로 · DB 표는 그대로입니다. 주간보고 숫자 업데이트와 주별 실적의 「이번 주」가 바뀌었습니다.

| 무엇 | 0.11.0 | 0.11.1 | 어디 |
|---|---|---|---|
| PL 이 쓸 수 없는 작성 완료 주간보고의 숫자 업데이트 | 들어온 숫자를 모두 저장본에 얹음 (다른 서브시스템의 줄도) | 서브시스템마다 한 줄인 숫자(`metrics.subsystemRows` · `metrics.sysRaw` · `sdlc[].rows` · `reqProg` · `delayed` · `currentWeekTasks`)는 담당 서브시스템의 줄만. 전체 숫자(`totalPlan` · `totalActual` · `achieveRate` · `baseline`)는 전처럼 받음 | `permission.report_numbers` · `_own_numbers` |
| 숫자를 업데이트한 시각 | `updatedAt` 을 바꿈 | `updatedAt`(작성 완료 시각)은 그대로 두고 `numAt: {서브시스템: 시각}` 에 적음. `updateNote.sys` 의 서브시스템만 받음 | 〃 |
| 주별 실적의 「이번 주」와 `_upd` 시각 | app.ini `timezone` | `projectConfig.timezone` 이 있으면 그 시간대, 없으면 app.ini | `store.SaveJob.write_actuals` · `common.now_dt(zone)` |

공통 시험 사례 `reportNumbers` 를 이 규칙으로 고쳤습니다.

## 0.11.0 (0.10.3 과 견줌)

API 경로 · DB 표의 모양은 그대로입니다. 자료 묶음 하나(`actualsData`)와 저장할 때의 규칙 두 가지가 늘었습니다.

| 무엇 | 0.10.3 | 0.11.0 | 어디 |
|---|---|---|---|
| 자료 묶음 `actualsData` (주별 실적) | 없음 | 서브시스템 파티션, 행 = `{id: "WA-<주>-<서브시스템>", system, week: 그 주의 마지막 날, v: {Task 고유 키: 실적%}, done, base}` | `datasets.js` DATA-JSON · 새 프로젝트의 빈 목록 `project_store.py` |
| `wbsData` 를 저장할 때 | — | 저장한 서브시스템의 이번 주 행을 서버가 만들거나 고쳐 `actualsData` 에 적고, 답의 `data` · `revs` 에 함께 돌려줌. 「이번 주」 = 서버 시간대의 오늘과 `projectConfig.weekStartDay` | `store.SaveJob.write_actuals` · `week_actual.record` |
| `actualsData` 를 직접 저장 (지난 주 등록) | — | PM(모든 서브시스템) · PL(담당 서브시스템)만. 그 밖은 `blocked`. 체크아웃 대상이 아님 | `permission.can_write` (범위 `actuals`) |
| `actualsData` 의 모양 | — | `week` 가 날짜(YYYY-MM-DD)가 아니거나 `v` 가 묶음이 아니면 400 `BAD_REQUEST` | `request_body` · `week_actual.shape_ok` |
| PL 이 쓸 수 없는 작성 완료 주간보고(종합 · 다른 서브시스템)를 저장 | `blocked` | `updateNote` 가 있고 저장본이 작성 완료이면 숫자 · 상태 칸만 저장본에 얹고 `revision` + 1. 글은 저장본 그대로 | `permission.report_numbers` |
| 보는 범위 밖 서브시스템의 요약 행(`_ref`) | — | `_uid` · `aStart` · `aEnd` · `weightScore` 도 줌 (전체 진척률 계산에 씀) | `permissions.js` PERM-JSON `refLite` · `refFields` |

규칙은 공통 시험 사례(`weekEnd` · `weekRecord` · `reportNumbers` · `saveRow` · `scopeView`)로 두 서버가 같은 결과인지 확인합니다.

## 0.10.3 (0.10.2 와 견줌)

API 경로 · 맞는 요청의 답 · DB 표 · 권한 규칙은 그대로입니다. 요청 본문 확인을 새 파일 `server/request_body.py` 한 곳에 모았습니다.

| 무엇 | 0.10.2 | 0.10.3 | 어디 |
|---|---|---|---|
| `Content-Length` 가 음수 | 연결이 끝날 때까지 크기 제한 없이 읽음 (로그인 전에도) | 400 `BAD_REQUEST` | `request_body.body_length` (JSON 요청 · 첨부 올리기 · 백업 올리기) |
| `Content-Length` 가 숫자가 아님 | 답 없이 연결이 끊김 | 400 `BAD_REQUEST` | 〃 |
| 본문이 JSON 묶음(object)이 아님 (`[]` · `123` · `null`) | 대부분의 API 가 500 | 400 「잘못된 JSON 요청 형식입니다.」 | `request_body.read_json` |
| `changes` · `user` · `meta` · `payload`(묶음), `ids` · `scopes`(목록)의 모양이 틀림 | 500 | 400 `BAD_REQUEST` (칸 이름을 알림) | `request_body.SHAPES` |
| 저장하는 자료의 모양: 서브시스템 파티션 = 행 목록, 행 파티션 = 행 하나, 통째 자료 = 그 자료의 모양, `patch` = 고칠 칸 목록 | 500 이거나 틀린 채로 저장 | 400 `BAD_REQUEST`, 아무것도 저장하지 않음 | `request_body.check_changes` |
| 조회용 표에 들어가는 글자 칸(이름 · 날짜 …)에 목록 · 묶음이 옴 | 500 | 400 `BAD_REQUEST` | `mirror_writer._txt` |
| 반쪽만 남은 이모지(짝 없는 surrogate)가 든 글 | 500 — 함께 보낸 저장이 모두 멈춤 | 「�」(U+FFFD) 로 바꿔 받음 | `request_body._mend` |
| 숫자가 아닌 글: 상위 레벨 가중치 비교 · 조회용 표의 숫자 칸 · 조회수 · 백업 간격 · 보관 개수 · 저장의 `base` 버전 | 500 이 나는 값이 있음 | 0 (백업 설정은 기본값 24시간 · 14개) | `common.to_float` · `common.to_int` |
| 조회용 표의 숫자 칸: `"1e5"` 처럼 적은 숫자 | 0 | 그 숫자 | `common.to_float` |
| 64비트를 넘는 정수 | 500 | 정수 칸은 기본값, 글자 칸은 글로 저장 | `common.to_int` · `mirror_writer._txt` |
| 프로젝트 설정의 기준선 칸(`baselines`)이 목록이 아닌 채 저장된 뒤 | 다음 저장부터 500 | 빈 목록으로 봄 | `audit._baseline_events` |
| 크기 초과(413) · JSON 오류(400) 답의 칸 | `ok` · `message` | 다른 오류와 같이 `authRequired` · `code` 도 | `handler.send_auth_error` |

JS 서버(`server-rules.js`)의 숫자 읽기도 같은 규칙으로 맞춤: 숫자 뒤에 글자가 붙은 값(`"12abc"`)은 0 (공통 시험 사례 3건 더함).

## 0.10.2 (0.10.1 과 견줌)

API 경로 · 요청과 답의 칸 · DB 표 · 권한 규칙은 그대로입니다.

### 동작이 바뀐 것

| 무엇 | 0.10.1 | 0.10.2 | 어디 |
|---|---|---|---|
| 회의 읽기 결과의 기억 | 역할 · 서브시스템 · **이름**으로 구분 — 「담당만 보기」 프로젝트에서 셋이 모두 같은 두 사람이면 앞 사람이 주관하는 회의의 머리가 뒷사람에게도 감 | 멤버 ID 도 함께 구분 | `store.load` (`OWN_KEYS`) |
| 소수 설정 (`lock_hours` · `sso_introspect_timeout`) | `lock_hours` 의 `nan` · `inf` 는 72시간. `sso_introspect_timeout` 에 숫자가 아닌 글을 적으면 회사 로그인을 꺼 두었어도 로그인 · 화면 설정이 500 | 숫자가 아니거나 `nan` · `inf` 면 기본값(0 · 5), 범위 0 ~ 72 · 0.5 ~ 60 | `settings.config_float` |
| 잠금 표의 STRICT 열 확인 | 서버를 켠 뒤 한 번 — 켜 둔 채 그 열이 없던 때의 백업을 복원하면 체크아웃이 500 | 잠금 표를 쓸 때마다 | `locks.ensure_schema` |
| 요청 JSON 의 `NaN` · `Infinity` · `1e999` | 받아서 저장함 (브라우저가 그 자료를 읽지 못함) | 400 「잘못된 JSON 요청 형식입니다.」 | `handler.do_POST` |
| 진척률 · 가중치에 온 끝없는 값의 글자(`"Infinity"`) | 진척률 100 · 가중치 무한대 | 0 (JS 서버 `ServerRules.clampProgress` 도 같음 — 공통 시험 사례에 더함) | `permission.clamp_progress` |
| 회사 로그인 JWT 의 `exp` 가 숫자가 아님 · 머리나 본문이 묶음(object)이 아님 | 500 (`exp` 가 `NaN` 이면 통과) | 401 `SSO_BAD_TOKEN` | `sso.verify_jwt` |
| 접속 로그의 멤버 | PM 전용 API · `/api/auth/me` · 권한이 없어 거절한 요청은 `-` | 로그인한 사람이면 늘 멤버 ID | `handler._signed_in` |
| 초기 암호로 PM 전용 API 를 부를 때의 문구 | 「암호를 변경한 뒤 사용할 수 있습니다.」 | 다른 API 와 같은 문구 (코드 `MUST_CHANGE_PASSWORD` 는 그대로) | 〃 |

### 구조만 바뀐 것 (동작 바뀜 없음)

- 외부 의존이 바뀌면 그것으로 만든 WBS 보기 결과도 기억에서 지움 (`dataset_io._ALSO`) — 답은 전에도 맞았고, WBS 를 저장할 때까지 메모리에 남던 것
- 관리자인지는 모두 `permission.is_sys_admin` 으로. 시간대 알림은 전역 변수 대신 `common.tz_unknown`. 함수 안의 import 를 파일 위로 (회사마다 고치는 `sso_custom` 만 그 자리에 이유와 함께)
- 120자 넘는 줄 260여 곳을 나눔 — 나누기 전 · 후 소스의 구문 나무(AST)가 같은 것을 확인함 (표를 만드는 SQL 두 곳은 줄바꿈 자리만 다름)

## 0.10.1 (0.10.0 과 견줌)

**동작 바뀜 없음.** API 경로 · 요청과 답의 칸 · DB 표 · 권한 · 저장 규칙 · 오류 코드 · app.ini 설정은 그대로입니다. 옛 함수와 새 함수에 같은 무작위 값을 24만 번 넣은 답, 같은 저장 요청 1,600건의 답과 DB 내용이 모두 같은 것을 확인함.

| 무엇 | 내용 |
|---|---|
| 자료형 표시 | 모든 함수의 인자 · 결과에 자료형을 적음 (`python tools/check_types.py` 가 mypy 로 확인) |
| 조건이 많은 함수 12개를 뜻 단위로 나눔 | `audit.diff_events` → `_row_events` · `_config_events` · `_baseline_events` · `_user_events` · `_member_events` / `files.FileStore.require_write` → `_check_subsystem` · `_check_row` · `_check_shared` / `save_stream` → `_check_limits` · `_receive` · `_next_version` · `_trash_old_versions` / `mirror_writer.MirrorWriter.write` → 표마다 한 함수 / `permission.merge_parts` → `_merge_groups`, `row_filter` → `_filter_row` · `_own_parts`, `can_write` → `_write_subsystem` · `_write_weekly`, `scope_view` → `_linked_tasks` · `_task_refs` / `row_stamp.self_stamp` → `_stamp_row` / `store.SaveJob.check` → `_key_check` · `_check_part` · `_apply_row_rules` (확인 중인 값은 `KeyCheck`) / `user_admin.save_user` → `_requested_roles` · `_keep_no_download` · `_fill_user` / `user_store.UserStore.sanitize_user_row` → `_leave_project` · `_role_block` · `_merged_roles` · `_account_role` · `_set_password` · `_self_fields_only` |
| 모든 오류를 받던 곳 | 9곳은 실제로 날 수 있는 오류만 받게 좁힘. 6곳(요청 하나 · 로그 · 자동 백업 · 서버 대기)은 서버가 멈추지 않게 그대로 두고 그 줄에 이유를 적음 |
| 오류를 바꿔 던지는 곳 | 원래 오류를 함께 남김 (`raise … from`) |
| `locks.keep_alive` | 잠금 연장 + 현황 읽기를 한 함수로 (`handler` 의 두 곳) |

## 0.10.0 (0.9.98 과 견줌)

### 동작이 바뀐 것

| 무엇 | 0.9.98 | 0.10.0 | 어디 |
|---|---|---|---|
| 켜고 끄는 설정 읽기 (`self_password_reset` · `access_log` · `chat` · `server_heartbeat` · `sso_enabled` · `sso_auto_register`) | 설정마다 다름. `self_password_reset` · `access_log` 는 `0` · `false` · `no` 만 끔이라 `off` 와 빈칸이 켬으로 읽힘 | `1 true yes on` = 켬, `0 false no off` = 끔, 빈칸이나 모르는 글자 = 그 설정의 기본값 (`access_log` · `sso_auto_register` 는 켬, 나머지는 끔) | `settings.config_on` |
| `self_password_reset` 을 켜 둔 채 고쳤을 때 | 화면 단추는 바로, API 는 서버를 다시 켜야 바뀜 | 둘 다 바로 | `handler.api_reset_password` |
| 숫자 설정 읽기 | 곳마다 다름. 첨부 · 세션 · 감사 설정은 `20.0` 같은 소수 글자를 기본값으로 바꿈 | 소수점 아래를 버린 정수로 읽고 범위에 맞춤, 숫자가 아니면 기본값 | `settings.config_int` |
| 맨 위 폴더의 `app.ini` | 찾기는 하지만 읽지 않음 | 찾지 않음 (`conf/app.ini` 하나) | `settings.load_app_config` |
| 로그인 · 권한 오류의 답 | 파일 올리기 · 내려받기, 시스템 백업, GET 요청의 답에는 `mustChangePassword`(백업은 `code` 도)가 없음 | 모든 곳이 같은 모양 `{ok, message, authRequired, code, mustChangePassword, …}` | `handler.send_auth_error` |
| TB_META 의 설정 글을 읽을 수 없을 때 | 말없이 기본값 | 기본값을 쓰고 서버 로그에 경고 | `meta.read` |

API 경로 · 요청 칸 · DB 표 · 권한 · 저장 규칙은 바뀌지 않음.

### 구조만 바뀐 것 (동작 바뀜 없음)

`store.py` 를 책임별로 나눔. 옛 소스와 새 소스에 같은 저장 요청 1,200건을 넣어 답과 DB 내용이 같은 것을 확인함.

| 0.9.98 | 0.10.0 | Java 설계서의 클래스 |
|---|---|---|
| `store.Store.save` · `load` · `body_rows` · `fill_lite` | `store.Store` (저장 한 건의 단계는 `store.SaveJob`: `check` → `write` → `write_history` → `result`) | `store/DataStore` |
| `store.Store._read_dataset` · `_read_view` · `_write_dataset` · `_write_parts` · `_part_rows` · `_read_bodies` · `_with_bodies` · `_memo` · `lite_view` · `public_value` | `dataset_io.DatasetIo` (다른 파일이 부르는 것은 앞의 `_` 를 뗌) | `store/DatasetIo` |
| `store.Store.list_projects` · `get_project` · `create_project` · `update_project` · `delete_project` · `project_codes` · `get_subsystem_names` | `project_store.ProjectStore` | `store/ProjectStore` |
| `store.Store.get_users` · `project_members` · `copy_users` · `register_user` · `change_password` · `self_reset_password` · `_sanitize_user_row` · `_clean_project_roles` | `user_store.UserStore` | `store/UserStore` |
| `store.Store._write_mirror` | `mirror_writer.MirrorWriter.write` | `store/MirrorWriter` |
| `store.self_stamp` · `same_rows` · `_prev_row` · `_same_link` | `row_stamp` | `store/RowStamp` |
| `store.Store.init_schema` · `_upgrade_*` · `_bootstrap_datasets` | `schema.SchemaStore` | (Java 는 새 표만 만듦) |
| `store.Store.chat_list` · `chat_send` · `chat_clear` | `chat_store.ChatStore.messages` · `send` · `clear` | 4단계 채팅 |
| `store.Store.connect` | `db.connect` | `db/Db` |
| `backup._meta_get` · `_meta_set` · `signup_approval` | `meta.read` · `write` · `signup_approval` · `system_title` | — |
| `handler._send_json` · `_require_user` · `_require_project_manager` | `send_json` · `require_user` · `require_project_manager` | `web/ApiController` |
| `locks._same` · `_run` · `_schema` | `locks.same_emp` · `run` · `ensure_schema` | `lock/LockService` |
| `approvals._same` · `_diff_keys` | `approvals.same_json` · `changed_keys` | `rule/ApprovalRules` |
| `permission._diff_keys` · `_ids` · `_mine` | `permission.changed_fields` · `link_ids` · `own_system` | `rule/PermissionRules` |
| `history._canon` | `history.compare_text` | `rule/HistoryRules` |
| `settings._cfg_int` · `_int_cfg` · `_on`, `sso._on`, `logger` 의 `num` | `settings.config_int` · `config_on` | `config/AppConfig` |

이름이 비슷해도 뜻이 다른 비교 함수는 합치지 않음: `same_json`(값이 글자까지 같은가) · `changed_keys`(모든 칸) · `changed_fields`(`_` 로 시작하는 칸은 빼고) · `same_emp`(대소문자 구분 없는 멤버 ID) · `same_rows`(순서만 다르면 같음).

읽기 기억(`DatasetIo._VIEW_CACHE` · `_MEMO`)을 고칠 때 잠금을 겁니다. 결과는 같습니다.

# 서버 API 목록 (자동 생성 — `python tools/list_api.py`)

- 화면(브라우저)은 이 경로들만 부른다. 서버를 다른 언어로 다시 만들 때도 이 목록과 요청 · 응답 모양을 지키면 화면은 그대로 쓴다.
- 공통: 로그인 뒤 요청은 머리 `Authorization: Bearer <세션 토큰>` · `X-Project-Id: <프로젝트 ID>`, 응답은 JSON `{ok: true|false, message, code, ...}`. 401 = 다시 로그인, 403 = 권한 없음.
- 요청 · 응답의 실제 예는 `tools/tests/test_server_api.py` (계약 시험 — 고친 뒤 모두 통과해야 함).

전체 62개

| 경로 | 방식 | 서버 함수 | 설명 |
|---|---|---|---|
| `/api/admin/backup/create` | POST (JSON) | `backup.api_create` | 시스템 전체 백업 만들기 (관리자, 업무 DB + 첨부파일 → backups/*.zip) |
| `/api/admin/backup/delete` | POST (JSON) | `backup.api_delete` | 시스템 백업 지우기 (관리자) |
| `/api/admin/backup/list` | POST (JSON) | `backup.api_list` | | create {withFiles} | restore {name} | delete {name} | settings {enabled, hours, keep, withFiles} |
| `/api/admin/backup/restore` | POST (JSON) | `backup.api_restore` | 시스템 백업으로 되돌리기 (관리자, 되돌리기 전 상태를 먼저 백업) |
| `/api/admin/backup/settings` | POST (JSON) | `backup.api_settings` | 자동 백업 설정 읽기 · 바꾸기 (관리자) |
| `/api/admin/system-title` | POST (JSON) | `handler.api_system_title` | 시스템 타이틀 (화면 왼쪽 위 · 브라우저 탭 이름) — 관리자만, 모든 프로젝트 공통 |
| `/api/admin/users/delete` | POST (JSON) | `user_admin.api_delete` | {empNo} |
| `/api/admin/users/list` | POST (JSON) | `user_admin.api_list` | 전체 사용자 + 프로젝트(서브시스템 목록) — 암호 정보는 내보내지 않음 |
| `/api/admin/users/save` | POST (JSON) | `user_admin.api_save` | {empNo, name, dept, lang, sysAdmin, projectRoles:{프로젝트:{role, subsystem, dept}}, pwdReset, isNew} |
| `/api/ai/ask` | POST (JSON) | `ai.api_ask` | {kind, question, context, history, reqId, dryRun} |
| `/api/ai/cancel` | POST (JSON) | `ai.api_cancel` | {reqId}                                    → 본인 요청 취소 (CLI 프로세스 묶음 종료) |
| `/api/ai/check` | POST (JSON) | `ai.api_check` | AI 도우미를 쓸 수 있는지 (켜짐 · 권한 · 남은 횟수) |
| `/api/ai/settings` | POST (JSON) | `ai.api_settings` | 관리 화면: Admin 은 켜기 · 시간당 횟수, Admin · PM 은 지금 프로젝트에서 끄기 (save 가 없으면 읽기만) |
| `/api/ai/status` | POST (JSON) | `ai.api_status` | {}                                         → 켜짐 · 준비 · 쓰임새 · 이번 시간 사용 횟수 |
| `/api/audit/download` | POST (JSON) | `audit.api_download` | {kind, target}         → 화면에서 만드는 파일(엑셀 · 워드 · PPT · JSON · CSV) 내려받기 허가 + 기록 |
| `/api/audit/event` | POST (JSON) | `audit.api_event` | {kind: MERGE, target, detail} → 화면에서만 알 수 있는 일(파일 Merge 반영) 기록 |
| `/api/audit/list` | POST (JSON) | `audit.api_list` | {from, to, emp, kind}  → 기록 (Admin · 그 프로젝트 PM) |
| `/api/auth/bootstrap` | POST (JSON) | `handler.api_bootstrap` | 로그인 화면용 기본 정보 (버전 · 프로젝트 이름 · 서브시스템 목록, 로그인 필요 없음) |
| `/api/auth/change-password` | POST (JSON) | `handler.api_change_password` | 멤버 선택 화면 암호 변경 (토큰 없이 멤버 ID + 현재 암호 검증) |
| `/api/auth/login` | POST (JSON) | `handler.api_login` | 멤버 ID · 암호 로그인 → 세션 토큰 (회사 공통 로그인을 켜면 관리자 비상용만) |
| `/api/auth/logout` | POST (JSON) | `handler.api_logout` | 세션 토큰 버리기 |
| `/api/auth/me` | POST (JSON) | `handler.api_me` | 지금 로그인한 사람 · 이 프로젝트에서의 권한 · 볼 수 있는 프로젝트 |
| `/api/auth/password` | POST (JSON) | `handler.api_password` | 로그인한 뒤 내 암호 바꾸기 |
| `/api/auth/register` | POST (JSON) | `handler.api_register` | 새 멤버 스스로 등록 (회사 공통 로그인을 켜면 쓰지 않음) |
| `/api/auth/reset-password` | POST (JSON) | `handler.api_reset_password` | [v3.0.2] 멤버 선택 화면 암호 초기화 (테스트 버전: 별도 인증 없음) — app.ini [security] self_password_reset=0 이면 거부 |
| `/api/auth/sso` | POST (JSON) | `handler.api_sso` | 회사 공통 로그인: 토큰 → 사번(sso.identify) → 이 프로그램의 멤버(권한은 프로그램 안에서 정한 그대로) |
| `/api/chat/clear` | POST (JSON) | `handler.api_chat_clear` | 채팅 글 지우기 (PM 이상) |
| `/api/chat/send` | POST (JSON) | `handler.api_chat_send` | 채팅 글 쓰기 |
| `/api/db/body` | POST (JSON) | `handler.api_db_body` | 본문 읽기 {key, ids} → {rows} — 주간보고(그 주) · 회의(고른 회의)를 열 때 |
| `/api/db/init` | POST (JSON) | `handler.api_db_init` | 화면 자료를 처음 상태로 (관리자) |
| `/api/db/load` | POST (JSON) | `handler.api_db_load` | 자료 묶음 읽기 {keys, full} → {data, revs} (권한에 맞게 거른 것). 주간보고 · 회의는 full 이 아니면 머리만(_lite) |
| `/api/db/save` | POST (JSON) | `handler.api_db_save` | 자료 묶음 저장 {payload, base revs} — 다른 사람이 먼저 고쳤으면 충돌로 알림 |
| `/api/db/test` | POST (JSON) | `handler.api_db_test` | DB 연결 확인 |
| `/api/files/delete` | POST (JSON) | `file_api.api_delete` | {id}      휴지통으로 |
| `/api/files/list` | POST (JSON) | `file_api.api_list` | {ownerType, ownerId} | {trash:true} |
| `/api/files/purge` | POST (JSON) | `file_api.api_purge` | {id}      완전 삭제 (PM · 관리자) |
| `/api/files/restore` | POST (JSON) | `file_api.api_restore` | {id}      되살리기 (PM · 관리자) |
| `/api/files/summary` | POST (JSON) | `file_api.api_summary` | 대상별 파일 수 · 사용량 · 정책 |
| `/api/locks/cancel` | POST (JSON) | `locks.api_cancel` | {scopes:[...]}            → 내 잠금 해제 (체크아웃 취소) |
| `/api/locks/checkin` | POST (JSON) | `locks.api_checkin` | {scopes:[...], memo}      → 내 잠금 해제 (저장은 화면이 먼저 함) |
| `/api/locks/checkout` | POST (JSON) | `locks.api_checkout` | {scopes:[...], memo}      → 잡은 것 · 남이 잡아 못 잡은 것 |
| `/api/locks/force-release` | POST (JSON) | `locks.api_force` | {scopes:[...], reason}    → PM · 관리자, 사유 필수, 기록 |
| `/api/locks/list` | POST (JSON) | `locks.api_list` | {}                        → {locks, log, mode, hours} |
| `/api/projects/clear-tasks` | POST (JSON) | `project_reset.api_clear_tasks` | {ids: [프로젝트 ID, ...]} |
| `/api/projects/copy-users` | POST (JSON) | `handler.api_projects_copy_users` | [v3.0.0] 다른 프로젝트의 사용자를 지금 프로젝트로 복사 (관리자) |
| `/api/projects/create` | POST (JSON) | `handler.api_projects_create` | 프로젝트 만들기 (관리자만) |
| `/api/projects/delete` | POST (JSON) | `handler.api_projects_delete` | 프로젝트 지우기 (관리자) |
| `/api/projects/list` | POST (JSON) | `handler.api_projects_list` | 내가 볼 수 있는 프로젝트 목록 |
| `/api/projects/members` | POST (JSON) | `handler.api_projects_members` | [v3.0.0] 다른 프로젝트의 사용자 목록 (복사할 사용자 고르기, 관리자) |
| `/api/projects/public` | POST (JSON) | `handler.api_projects_public` | [v3.0.0] 멤버 선택 화면의 프로젝트 선택 목록 (이름만, 보관된 프로젝트 제외) |
| `/api/projects/update` | POST (JSON) | `handler.api_projects_update` | 프로젝트 이름 · 상태(사용 중지) 바꾸기 (그 프로젝트의 PM · 관리자) |
| `/api/snapshots/delete` | POST (JSON) | `snapshots.api_delete` | 스냅샷(복원 지점) 지우기 |
| `/api/snapshots/get` | POST (JSON) | `snapshots.api_get` | 스냅샷(복원 지점) 하나 읽기 |
| `/api/snapshots/list` | POST (JSON) | `snapshots.api_list` | 스냅샷(복원 지점) 목록 |
| `/api/snapshots/save` | POST (JSON) | `snapshots.api_save` | {projectId, meta, payload} | list {projectId | all} | get {projectId, id} | delete {projectId, id} |
| `/api/files/upload` | POST (파일) |  | 첨부파일 올리기 (본문 = 파일 그대로) |
| `/api/admin/backup/upload` | POST (파일) |  | 시스템 백업 zip 올리기 (관리자) |
| `/api/db/ping` | GET |  | 서버 살아 있는지 (로그인 필요 없음) |
| `/api/files/download` | GET |  | 첨부파일 내려받기 |
| `/api/admin/backup/download` | GET |  | 시스템 백업 zip 내려받기 (관리자) |
| `/api/chat/messages` | GET |  | 채팅 글 목록 |
| `/static/js/config/app-config.js` | GET |  | 화면 설정 (conf/app.ini 로 그때그때 만듦 — 회사 로그인 설정 sso 포함) |

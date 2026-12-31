# 사내 웹 서비스 플랫폼으로 옮기기 — 안내서 (IOSTAR-PM Workgroup)

사내 플랫폼에 올려 **회사 공통 로그인**과 **사내 DB**를 쓰게 할 때 읽는 문서입니다.
사내 AI 에게 고칠 일을 맡길 때는 `AI_TASKS.md` 의 작업을 **하나씩** 붙여 넣으세요.

## 0. 먼저 알아 둘 것
- **화면(브라우저 쪽 `webapp/`)은 고치지 않습니다.** 서버(`server/`, 파이썬)와 설정(`conf/app.ini`)만 손댑니다.
- 고칠 곳은 처음부터 두 군데로 모아 두었습니다.

  | 할 일 | 고칠 파일 | 고치지 않는 것 |
  |---|---|---|
  | 회사 공통 로그인 | `conf/app.ini` 의 `[sso]` → 안 맞으면 `server/sso_custom.py` 의 `identify()` 하나 | `server/sso.py`, 화면 |
  | 사내 DB | `server/db.py` 한 파일 (+ 아래 3절의 SQL 몇 곳) | 화면, 나머지 서버 코드의 업무 로직 |
- **잘 옮겼는지는 시험으로 판단합니다.** 무엇을 고쳤든 마지막에 `python tools/tests/test_server_api.py` 가 **모두 통과**해야 합니다(지금 60건, 약 10초). 화면까지 보려면 `node tools/tests/e2e/run_e2e.js` (Node.js + Playwright 필요, 약 4분).
- 서버 API 목록: `docs/porting/API_LIST.md` (코드에서 자동 생성 — `python tools/list_api.py`).

## 1. 구조 한눈에
```
브라우저(webapp/, 고치지 않음) ──HTTP/JSON──▶ 파이썬 서버(server/) ──▶ DB(server/db.py, 지금 SQLite: data/*.db)
                                               │
                                               └─ 회사 로그인 확인 (server/sso.py → 플랫폼)
```
- 서버 실행: `python wbs_db_server.py` (Windows 는 `run_server.bat`). 포트 · DB 파일 이름 등은 `conf/app.ini [server]`.
- 플랫폼 앞단(게이트웨이 · nginx 등) 뒤에 둘 수 있습니다: 예시 `conf/nginx.conf.sample`.
- 파이썬 표준 라이브러리만 씁니다 (설치할 패키지 없음 — 사내 DB 드라이버만 더해짐).

## 2. 회사 공통 로그인
### 2-1. 동작
1. 사용자가 플랫폼에서 이 프로그램으로 들어옴 (플랫폼이 토큰을 쿠키 · 주소 · 브라우저 저장소 중 한 곳에 줌)
2. 멤버 선택 화면에 **[🏢 회사 계정으로 시작]** 만 보임 (멤버 ID · 암호 · 가입 칸은 숨김). 프로젝트를 고르고 누름
3. 서버 `POST /api/auth/sso` 가 토큰을 확인해 **사번**을 알아냄 → 이 프로그램의 멤버를 찾음
   - 처음 온 사번은 **일반 멤버로 자동 등록**(프로젝트 권한 없음) → PM · 관리자가 [프로젝트 설정 > 멤버] 또는 [Admin > 전체 멤버]에서 권한을 줌
4. **권한(관리자 · PM · PL · 멤버, 담당 서브시스템)은 지금처럼 이 프로그램 안에서 정한 것**을 씀. 회사 로그인은 "누구인지"만
5. 관리자 비상 로그인: 화면의 [관리자 비상 로그인]으로 멤버 ID · 암호 (기본 `sso_local_login=admin_only` — 플랫폼 장애 · 첫 설정 때)

### 2-2. 맞추는 순서 (토큰 방식을 아직 모를 때)
플랫폼 담당자에게 아래 세 가지를 물어보고 `conf/app.ini [sso]` 를 채웁니다.

| 물어볼 것 | 답에 따라 |
|---|---|
| ① 토큰이 어디에 오나요? | 쿠키 → `sso_token_cookie=쿠키이름` · 요청 머리 → `sso_token_header=머리이름` · 주소 `?token=` → `sso_token_query=token` · 브라우저 저장소(localStorage) → `sso_token_storage=키이름` |
| ② 토큰을 어떻게 확인하나요? | 확인용 주소(API)가 있음 → `sso_mode=introspect` + `sso_introspect_url=` · JWT(HS256) 비밀키를 줌 → `sso_mode=jwt` + `sso_jwt_secret=` · 앞단 게이트웨이가 확인하고 사번을 머리에 넣어 줌 → `sso_mode=header` + `sso_user_header=` + `sso_trusted_proxies=게이트웨이 주소` · 회사 SDK · 그 밖 → `sso_mode=custom` (`server/sso_custom.py`) |
| ③ 확인 결과에 사번 · 이름 · 부서가 어떤 이름으로 오나요? | `sso_field_emp` · `sso_field_name` · `sso_field_dept` (안쪽 항목은 점: `data.empNo`) |

그다음 `sso_enabled=1`. 서버를 다시 켤 필요 없음(요청마다 app.ini 를 읽음, 화면은 새로고침).

### 2-3. 확인
- `python tools/tests/test_server_api.py SsoTest` — 네 방식(jwt · introspect · cookie · header) · 자동 등록 · 비상 로그인 규칙 (8건)
- 실제 플랫폼: 플랫폼에서 들어와 [회사 계정으로 시작] → 오류 문구(아래)로 원인을 봄

| 화면 오류 (code) | 원인 · 조치 |
|---|---|
| 회사 로그인 토큰이 없습니다 (`SSO_NO_TOKEN`) | ① 의 토큰 위치 설정이 다름 |
| 서명이 맞지 않습니다 · 형식이 올바르지 않습니다 (`SSO_BAD_TOKEN`) | jwt 비밀키 · 방식(HS256 이 아니면 custom) |
| 확인 실패 (`SSO_REJECTED`) · 연결할 수 없습니다 (`SSO_UNREACHABLE`) | introspect 주소 · 방화벽 · 토큰 전달 방식 |
| 사번 항목이 없습니다 (`SSO_NO_EMP`) | ③ 항목 이름 (`data.empNo` 꼴) |
| 아직 참여 중인 프로젝트가 없습니다 (`NOT_PROJECT_MEMBER`) | 정상 — PM · 관리자가 프로젝트 멤버로 등록 |
| 멤버 ID 규칙에 맞지 않습니다 (`SSO_BAD_EMP`) | 사번에 영문 · 숫자 · `_ . -` 외 글자(한글 · 공백) — `sso_custom.py` 에서 바꿔 돌려줌 |

### 2-4. 알아 둘 것
- 로그인한 뒤의 세션은 이 프로그램의 것(12시간, 쓸 때마다 연장). 플랫폼 토큰이 먼저 끝나도 세션은 이어짐 — 더 짧게 하려면 `server/settings.py` 의 `SESSION_TTL_SEC`
- [Admin > 시스템 설정]의 「자리 비움 자동 잠금」은 암호로 다시 여는 기능이라, 회사 로그인에서는 꺼 두기를 권함
- 기존 멤버 ID 와 회사 사번이 다르면, 관리자가 [Admin > 전체 멤버]에서 사번으로 멤버를 새로 등록하고 권한을 옮김 (멤버 ID 를 바꾸는 기능은 없음)

## 3. 사내 DB
### 3-1. 지금 모습
- SQLite 파일 두 개: `data/wbs_enterprise.db`(업무 자료) · `data/audit_log.db`(감사 로그)
- **진짜 자료는 `TB_WBS_PART`(파티션마다 한 줄 — 서브시스템 · 행 ID · 사번으로 나눈 단위, 주간보고 · 회의 본문은 `BODY_JSON` 칸) + `TB_WBS_DATASET`(묶음마다 머리줄 · 통째 자료)** (`DATA_KEY` = `프로젝트ID::묶음이름`, 기본 프로젝트는 묶음 이름만 — 자세한 모양 `docs/DATA_MODEL.md` 4-1)
- `TB_WBS_TASK` · `TB_WBS_REQ` · `TB_WBS_VOC` · `TB_WBS_DELIVERABLE` · `TB_WBS_SUBSYSTEM` · `TB_WBS_CONFIG` · `TB_WBS_NOTICE` · `TB_WBS_COMMUNICATION` 은 **조회용 사본**(다른 시스템 · 보고서가 SQL 로 읽으라고 만든 것). 저장할 때마다 위 JSON 에서 다시 씀 — 없어도 프로그램은 동작
- 그 밖: `TB_PROJECT`(프로젝트 목록) · `TB_META`(설정 값) · `TB_WBS_CHAT` · `TB_ATTACH`(첨부 목록, 파일은 `upload/` 폴더) · `TB_LOCK` · `TB_LOCK_LOG`(체크아웃) · `TB_AUDIT_LOG`
- 표 정의는 각 파일의 `CREATE TABLE` (`server/schema.py` · `files.py` · `locks.py` · `audit.py`) — 처음 켤 때 없으면 만듦

### 3-2. 옮기는 방법 (DB 가 정해진 뒤)
1. `server/db.py` 만 그 DB 에 맞게 바꿈 — 파일 머리 설명에 무엇을 바꾸는지 적혀 있음
   - `connect()` · `connect_audit()`: 그 DB 의 드라이버로 연결. 서버 코드는 SQLite 연결처럼 `conn.execute(…).fetchone()` 꼴 · `?` 자리표시로 쓰므로, 연결을 감싸 맞춰 줌 (자세히: `AI_TASKS.md` 작업 4)
   - `upsert()`: MERGE(Oracle · MS SQL) · `ON CONFLICT … DO UPDATE`(PostgreSQL) · `REPLACE INTO`(MySQL)
   - `columns()` · `run_script()` · `IDENTITY` · `Error`
   - `snapshot_to_file()` · `file_is_sound()` · `restore_from_file()`: [Admin > 저장소 · DB · 백업]의 서버 전체 백업. 사내 DB 는 DB 백업 도구를 쓰는 편이 맞으므로 `NotImplementedError` 로 두어도 됨 (그 화면의 백업만 멈춤)
2. `db.py` 머리에 적힌 SQLite 꼴 SQL 몇 곳 (`LIMIT` · `COLLATE NOCASE` · 형 이름 `TEXT/REAL/INTEGER`)
3. 처음 켜면 표가 만들어짐 → 지금 자료 옮기기: 지금 프로그램에서 [Admin > 저장소 · DB · 백업] 대신 **프로젝트마다 [관리 > 자료 관리 > 💾 백업 · 복원]의 「프로젝트 백업 · 복원 (JSON)」** 으로 내려받아 새 서버에서 올리는 방법이 DB 종류와 상관없음
4. 시험: `python tools/tests/test_server_api.py` 모두 통과 (시험은 시험용 폴더를 새로 만들어 서버를 띄움 — 시험용 DB 연결 정보를 `conf/app.ini` 에 두면 됨)

### 3-3. DB 를 정하기 전에는
SQLite 그대로 플랫폼 서버에 올려도 됩니다 (수십 명 규모까지 충분, `data/` 폴더만 백업). DB 를 정하면 3-2 를 합니다.

## 4. 플랫폼에 올리기
- 파이썬 3.9 이상. `python wbs_db_server.py --host 0.0.0.0 --port 8080` (또는 app.ini)
- HTTPS 는 플랫폼 앞단이 맡는 것을 권함 (이 서버도 `certs/` 에 인증서가 있으면 HTTPS)
- 화면과 서버의 주소(도메인)가 다르면: 서버 실행 옵션 `--allow-origin https://화면주소` (같은 주소로 올리면 필요 없음)
- 써야 하는 폴더: `data/`(DB · `data/backups/`) · `upload/` · `logs/` (쓰기 권한)

## 5. 사내 AI 에게 맡길 때
- `AI_TASKS.md` 의 작업을 **한 번에 하나씩**. 각 작업은 열어 볼 파일 1~2개, 고칠 곳, 확인 시험이 적혀 있음
- 이 안내서(1~3절)와 `API_LIST.md` 를 함께 주면 이해가 빠름
- 사내 AI 가 고친 뒤 시험이 실패하면, 실패 문구를 그대로 다시 붙여 넣고 "이 시험이 통과하게 고쳐"라고 요청
- 화면 파일(`webapp/`) · `server/sso.py` · 업무 로직(`store.py` · `*_store.py` · `dataset_io.py` 의 저장 · 권한)을 고치려 하면 멈추게 하세요 — 이 작업들에는 필요 없음

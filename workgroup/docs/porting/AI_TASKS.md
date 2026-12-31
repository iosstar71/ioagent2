# 사내 AI 에게 맡길 작업 (한 번에 하나씩 붙여 넣기)

쓰는 법
- 아래 작업 하나를 통째로 복사해 사내 AI 에게 붙여 넣습니다. **[ ] 안은 플랫폼 담당자에게 받은 값으로 바꿔서.**
- 처음 한 번은 「작업 0」으로 규칙을 알려 줍니다.
- 작업이 끝나면 적힌 시험을 돌리고, 실패하면 출력 그대로를 붙여 넣으며 "이 시험이 통과하게 고쳐"라고 요청합니다.
- 작업 1~3(로그인)은 지금 할 수 있고, 작업 4~6(DB)은 DB 가 정해진 뒤에 합니다.

---

## 작업 0 — 규칙 (처음 한 번)
```
너는 IOSTAR-PM Workgroup 이라는 프로젝트 관리 프로그램을 사내 플랫폼에 맞추는 일을 돕는다.
프로그램 구조: 브라우저 화면(webapp/)은 고치지 않는다. 파이썬 서버(server/)와 설정(conf/app.ini)만 고친다.
규칙:
1. 내가 열어 보라는 파일만 읽고, 고치라는 곳만 고친다. webapp/ 폴더, server/sso.py, server/store.py · dataset_io.py · user_store.py · project_store.py 의 저장 · 권한 로직은 고치지 않는다.
2. 파이썬 표준 라이브러리를 우선 쓴다. 새 패키지가 필요하면 먼저 이유를 말한다.
3. 고친 뒤에는 바뀐 부분만 보여 준다 (파일 이름 + 고치기 전/후).
4. 확인은 "python tools/tests/test_server_api.py" — 모든 시험이 통과해야 끝난 것이다.
참고 문서: docs/porting/PORTING_GUIDE.md (전체 설명), docs/porting/API_LIST.md (서버 API 목록).
```

---

## 작업 1 — 회사 로그인 설정 채우기 (토큰 방식을 알게 되면)
```
conf/app.ini 의 [sso] 구역만 고쳐라. 각 줄 위의 ; 설명을 읽고 아래 값으로 채운다.
- 토큰이 오는 곳: [쿠키 이름 PORTAL_TOKEN / 요청 머리 이름 / 주소 ?token= / localStorage 키 이름 중 하나]
- 토큰 확인 방법: [확인 주소 https://… 에 Bearer 로 보내면 JSON 응답 / JWT HS256 비밀키 … / 게이트웨이가 X-User-Id 머리에 사번을 넣어 줌]
- 확인 결과 예시(JSON): [플랫폼이 돌려주는 응답 예를 그대로 붙여 넣기]
- 사번 · 이름 · 부서가 들어 있는 항목: 위 예시에서 찾아 sso_field_emp · sso_field_name · sso_field_dept 에 (안쪽 항목은 data.empNo 처럼 점으로)
- 회사 로그인 페이지 주소: [https://…]
마지막에 sso_enabled=1 로 한다. 다른 구역은 고치지 않는다.
```
확인: `python tools/tests/test_server_api.py SsoTest` 통과 → 실제 플랫폼에서 들어와 [🏢 회사 계정으로 시작] → 오류가 나면 `PORTING_GUIDE.md` 2-3 표

## 작업 2 — 설정만으로 안 맞을 때: 회사 SDK · 특수한 토큰
```
server/sso_custom.py 의 identify(token, headers, cfg) 함수 하나만 고쳐라 (파일 머리의 설명과 예를 먼저 읽는다).
- 입력 token: 브라우저가 보낸 토큰 문자열 (없으면 ""), headers: 요청 머리 (headers.get("이름")), cfg: app.ini [sso] 값
- 돌려줄 것: {"empNo": 사번, "name": 이름, "dept": 부서} — 확인 실패면 None
- 플랫폼의 확인 방법: [회사 SDK 이름 · 사용 예 / 확인 API 설명 / 토큰 형식 설명을 붙여 넣기]
- 사번에 영문 · 숫자 · _ . - 말고 다른 글자가 있으면 [바꾸는 규칙]으로 바꿔 돌려준다.
conf/app.ini 의 sso_mode=custom, sso_enabled=1 로 둔다. server/sso.py 는 고치지 않는다.
```
확인: `python tools/tests/test_server_api.py` 모두 통과 + 실제 플랫폼에서 로그인

## 작업 3 — 기존 멤버를 회사 사번으로 맞추기 (멤버 ID 가 사번과 다를 때만)
이건 코드가 아니라 관리자 작업입니다: [Admin > 전체 멤버]에서 사번으로 멤버를 새로 만들고, 예전 멤버의 프로젝트 권한을 같게 준 뒤 예전 멤버를 지움. 사람이 많으면 사내 AI 에게 아래처럼 맡길 수 있습니다.
```
tools/ 폴더에 rename_members.py 를 새로 만들어라. 서버가 켜진 상태에서 관리자 토큰으로
POST /api/admin/users/list 로 멤버를 읽고, [예전ID,사번] 두 열의 CSV 파일을 읽어
사번 멤버를 POST /api/admin/users/save 로 만들고(projectRoles · name · dept 를 예전 멤버와 같게, isNew=true),
예전 멤버는 POST /api/admin/users/delete 로 지운다. 요청 · 응답 모양은 tools/tests/test_server_api.py 의 test_52_admin_users 를 보고 맞춘다.
먼저 바꿀 목록을 보여 주고 y 를 입력해야 실행하게 한다.
```

---

## 작업 4 — DB 연결 바꾸기 (DB 가 정해진 뒤)
```
server/db.py 한 파일만 [Oracle / MS SQL / PostgreSQL / MySQL] 에 맞게 바꿔라. 파일 머리 설명을 먼저 읽는다.
- 드라이버: [oracledb / pyodbc / psycopg / pymysql], 연결 정보는 conf/app.ini 에 [db] 구역을 새로 만들어 읽는다 (암호는 환경 변수 [이름] 에서).
- connect() · connect_audit(): 그 드라이버로 연결해 "감싸는 연결"을 돌려준다. 나머지 서버 코드가 SQLite 연결을 쓰는 방식 그대로 되게:
  · conn.execute(sql, 값) 과 cur.execute(sql, 값) 모두 되고, execute 가 커서를 돌려줘 .fetchone() · .fetchall() 을 바로 이어 부를 수 있게
  · '?' 자리표시를 드라이버의 꼴(:1 · %s)로 바꿔 실행
  · conn.cursor() · conn.commit() · conn.close() · cur.rowcount
  · SQLite 의 PRAGMA 문은 보내지 않음
- upsert(): 이 DB 의 MERGE / ON CONFLICT 문으로.
- columns(): information_schema 등으로 열 이름 목록.
- run_script(): ';' 로 나눠 한 문장씩 실행.
- IDENTITY: 이 DB 의 자동 번호 기본 키 꼴. Error: 드라이버의 오류 클래스.
- snapshot_to_file() · file_is_sound() · restore_from_file(): raise NotImplementedError("DB 백업 도구를 쓰세요") 로 둔다.
다른 파일은 고치지 않는다.
```
확인: 아직 시험을 돌리지 말고 작업 5까지 한 뒤에

## 작업 5 — SQLite 꼴 SQL 고치기
```
server/db.py 머리 설명의 "서버 코드에 남아 있는 SQLite 꼴 SQL" 목록에 있는 곳만 [DB 이름] 에 맞게 고쳐라.
- LIMIT n / LIMIT -1 OFFSET n → 이 DB 의 꼴 (chat_store.py · locks.py · audit.py · files.py 에서 "LIMIT" 로 찾기)
- COLLATE NOCASE (files.py) → UPPER(열)
- CREATE TABLE 의 형 TEXT · REAL · INTEGER → 이 DB 의 형 (긴 JSON 이 들어가는 *_JSON · JSON_TEXT 열은 CLOB / NVARCHAR(MAX) / TEXT)
그 밖의 SQL 과 로직은 고치지 않는다. 고친 곳 목록을 파일 · 줄로 보여 준다.
```
확인: 시험용 DB 를 하나 만들어 `conf/app.ini` 에 연결 정보를 넣고 `python tools/tests/test_server_api.py` 모두 통과 (단, 서버 전체 백업 시험은 작업 4에서 NotImplementedError 로 두었으면 실패 → 작업 6)

## 작업 6 — 남은 시험 정리
```
python tools/tests/test_server_api.py 의 결과를 붙여 넣는다: [출력]
실패한 시험 중 서버 전체 백업 시험(test_55_system_backup_restore)은 사내 DB 에서 쓰지 않는 기능이므로, 그 시험만 db.KIND 가 "sqlite" 가 아니면 건너뛰게(skip) 고쳐라.
다른 실패는 시험을 고치지 말고 서버 코드(작업 4 · 5 에서 고친 곳)를 고쳐 통과시킨다.
```

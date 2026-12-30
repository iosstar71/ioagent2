# IOSTAR-PM Workgroup Java 서버 — 1단계 검증 결과 (전달용)

받은 소스를 고치지 않고 Linux · Temurin 21 계열 JDK 21 에서 빌드해, 원본 파이썬 0.9.98 서버와 나란히 켜서 비교했다.
빌드 성공 · `Phase1SmokeTest` 5/5 통과 · 기존 시험 `StartupTest` 통과(연결 파일로 실행).
**판정: 1단계 보류 — 아래 「반드시 고칠 것」 7건을 고친 뒤 2단계로 간다.** Windows 에서는 아직 아무도 켜 보지 않았다.

## 가. 반드시 고칠 것 (2단계 전)

1. **`run_server.bat` 59줄 — Windows 에서 자바 버전을 읽지 못할 것으로 보임** (소스를 읽고 판단, Windows 실행으로 확인할 것)
   - `for /f` 안의 명령이 따옴표로 시작하고 따옴표가 4개라 `cmd /c` 가 맨 앞과 맨 뒤 따옴표를 떼어 낸다. 그러면 버전이 비어 `JAVA_MAJOR=0` → 「Java 21 is required」로 끝난다.
   - 고치기: 앞에 `call` 을 붙인다 → `in ('call "%JAVA_CMD%" -version 2^>^&1 ^| findstr /i "version"')`
   - 폴더 이름에 빈칸 · 괄호 · 한글이 있는 곳(예 `C:\Program Files (x86)\…`)에서도 켜 본다. 괄호가 든 `%JAVA_CMD%` 를 `if ( … )` 묶음 안에서 `echo` 하면 묶음이 깨지니 `goto` 로 뺀다.
2. **DB 연결 설정 3개 중 첫 번째만 적용됨** — `Db.openPool`
   - `setConnectionInitSql("PRAGMA …; PRAGMA …; PRAGMA …")` 는 첫 문장만 실행된다. 실측: `journal_mode=wal`, `synchronous=2`(1 이어야 함), `busy_timeout=3000`(10000 이어야 함).
   - 고치기: `SQLiteConfig` 또는 연결 속성(`journal_mode`, `synchronous`, `busy_timeout`)으로 넣고, 연결에서 세 값을 다시 읽어 확인하는 단위 시험을 더한다.
3. **DB 검사 기준 (4) 가 정상 DB 를 거부함** — `DataStore.validate0998Schema`
   - 나눠 저장하는 묶음의 `JSON_TEXT` 가 글자 `null` 이면 정상인데 「Legacy」로 거부한다(실측: 종료 코드 2). 풀어서 **목록([ … ])일 때만** 예전 DB 로 본다.
   - 정의(`datasets.js`)에 없는 키는 건너뛴다. 키의 묶음 이름은 `::` 뒤쪽.
4. **거부할 DB 는 건드리지 않아야 함 · 빠진 검사**
   - 지금은 WAL 연결을 먼저 열어 거부한 DB 파일도 바뀐다(실측). 검사는 읽기 전용 연결로 하고, 통과한 뒤에만 WAL 로 연다.
   - `TB_WBS_PART` 표가 있는지도 본다(지금은 `no such table` 이라는 SQL 오류로 끝남).
   - 통과한 기존 DB 에 `second_admin` 표시가 없으면 원본 `ensure_second_admin` 과 같이 만든다(지금은 새 DB 에서만 함).
   - 이 검사는 4단계의 복원에서도 쓰므로 DB 파일 경로를 받는 함수로 나눈다.
5. **서버를 끄고 바로 켜면 「포트 사용 중」으로 끝남 (Linux)** — `AppMain.verifyPortAvailable`
   - `setReuseAddress(false)` 때문에, 방금까지 접속이 있었으면 약 1분 동안 켜지지 않는다(실측: 코드 2. 파이썬판은 바로 켜짐).
   - 고치기: Windows 가 아니면 `true`, Windows 는 지금처럼 `false`. 이미 다른 서버가 켜져 있으면 두 경우 모두 코드 2 여야 한다.
6. **화면 파일을 열 때마다 전부 다시 받음** — `StaticFiles.serveFile`
   - 원본은 `Last-Modified` 를 보내고 `If-Modified-Since` 가 오면 304 로 답한다. Java 판은 둘 다 없어, 새로 고칠 때마다 파일 160여 개(3.6MB)를 다시 보낸다.
   - 고치기: `Last-Modified`(초 단위) + 304. `Cache-Control: no-cache` 는 그대로 둔다.
7. **평범한 일이 ERROR 와 긴 오류 내역으로 남음**
   - 브라우저가 받다가 끊은 접속(`AsyncRequestNotUsableException`, `ClientAbortException`, `Connection reset` · `Broken pipe`)은 원본처럼 `[NET]` 한 줄(DEBUG)로. 새로 고침 · 창 닫기에서 늘 일어나 진짜 오류를 가린다.
   - 허용하지 않는 방식(`PUT` · `DELETE`)은 500 이 아니라 501, `/api/` 밖의 `POST`(예 `/foo`)는 404 JSON 「알 수 없는 API 경로입니다.」 두 경우 모두 ERROR 로그를 남기지 않는다. 지금은 로그인 없이도 로그를 크게 불릴 수 있다.

## 나. `lib/VERSION` (질문 5 의 답)

- `4.2.1-sqlite3.55.0.0` 이라는 글자는 **써도 된다.** 다만 Tomcat · Jackson 만 바뀌면 이 글자는 그대로라 섞인 것을 못 잡는다. 끝에 순번을 붙이고(`4.2.1-sqlite3.55.0.0-1`), jar 가 **하나라도** 바뀌면 순번을 올린다.
- 「`lib/` 가 있을 때만 검사」는 **조건을 바꿔야 한다.** `lib/` 를 빼먹고 설치한 경우가 바로 안내가 필요한 때인데, 지금은 그냥 통과한 뒤 `NoClassDefFoundError` 로 끝난다(실측: 코드 1).
  - **jar 로 실행 중이면 항상 검사**하고 `lib/` 가 없어도 같은 안내 + 코드 2. 클래스 폴더(`target/classes`)로 실행할 때(개발 · JUnit)만 건너뛴다.
  - 시험에서 jar 와 `target/lib` 를 따로 쓸 때를 위해 `lib` 자리는 작업 폴더가 아니라 **jar 가 있는 폴더 기준**으로 찾고, 빌드가 `target/lib/VERSION` 도 만든다.
  - `AppMain` 은 Spring 클래스를 바로 쓰므로 라이브러리가 없으면 `main` 에 들어가지도 못한다. **JDK 기본 클래스만 쓰는 시작 클래스**(예 `Launcher`)가 먼저 검사한 뒤 `AppMain` 을 부르게 하고, `run_server.bat` 도 그것을 켠다.
- 요구 버전이 세 곳(`pom.xml` · `AppConfig.java` · `build_release.py`)에 따로 적혀 있다. `pom.xml` 한 곳에 두고 빌드 때 jar 안의 속성 파일로 넣어 나머지는 그것을 읽는다. 프로그램 버전 `0.9.98` 도 `build_release.py` 에 직접 적지 말고 `conf/app.ini` 에서 읽는다.
- `lib\*` 로 읽으므로 예전 jar 가 남으면 두 버전이 함께 올라간다. 라이브러리 업데이트 안내에 「예전 `lib` 폴더를 지우고 넣기」를 적고, 빌드한 jar 이름 목록도 속성 파일에 넣어 켤 때 다르면 같은 안내로 멈춘다.

## 다. 3단계까지 고치면 되는 것

- `initial_data.json` 에 회의 · 주간보고가 있으면 머리 행에 `_body` · `_bodyN` · `_bodyV` 표시가 빠진다(원본 `store._split_rows`, ID 없는 행은 본문을 머리에 그대로 둠). 설치본의 초기 자료는 비어 있어 지금 운영에는 영향이 없으나, 로그인 · 자료 읽기를 넣는 단계에서 본문이 없는 것으로 보인다.
- 첫 실행 때 미러 표(Task · 산출물 · 요구사항 · VOC · 공지 · 게시판 · 서브시스템)를 채우지 않는다. `MirrorWriter` 를 만들 때 첫 실행에도 부른다.
- 요청 본문이 `{}` 가 아닌 목록 `[]` 이면 원본과 답이 다르다(지금 400). 400 이 더 알맞으니 그대로 두고 PORTING_NOTES 에 차이로 적는다.

## 라. 작은 것 (함께 고치면 좋음)

- 모르는 시작 옵션을 조용히 넘긴다. 원본(argparse)처럼 안내 후 코드 2.
- `X-Forwarded-For` 의 값을 `InetAddress.getByName` 으로 읽어, 숫자 주소가 아닌 이름이면 DNS 를 찾거나 `localhost` 를 127.0.0.1 로 바꾼다. 숫자 주소만 받는다(원본 `ipaddress`).
- 깨진 DB 의 종료 코드가 원본 1, Java 2. 안내가 더 나으니 2 로 두어도 되고 PORTING_NOTES 에 적는다.
- PORTING_NOTES 의 「실행하지 못함」을 이번 결과로 바꾸고, 예전 DB 검사 기준 설명을 위 3 · 4 로 고친다.

## 마. 원본과 같거나 문제없음을 확인한 것 (바꾸지 말 것)

- `app-config.js` 의 내용 · 빈칸 모양 · `0.0`, `app.ini` 를 고치면 다시 켜지 않아도 반영
- `ping` · `projects/public` · `bootstrap` 의 답, 보안 머리글, 막는 주소, 잘못된 JSON 400, 15MB 초과 413, 폴더 밖 접근 차단
- 원본은 폴더 목록(`/static/`)을 보여 주지만 Java 판은 403 — 더 안전하므로 그대로
- 크롬에서 첫 화면이 오류 없이 뜸 · 한글과 빈칸이 든 폴더 · 40곳에서 한꺼번에 1,600번 요청 오류 0 · HTTPS(PEM)
- 중지 신호 파일 · SIGTERM · Ctrl+C 기록, 로그 나누기(크기), 포트 사용 중이면 DB 를 만들지 않고 코드 2
- 새 DB 의 표와 열이 원본과 같음, 파이썬이 만든 DB 를 Java 가 열고 Java 가 만든 DB 를 파이썬이 엶
- 배포 3종: 일반 업데이트 2.4MB · 라이브러리 33MB · 전체 70MB(시험 환경의 Linux jre), 업데이트에 설정 · 자료가 들어가지 않음, jlink 로 줄인 자바로 켜짐

## 바. 다시 보낼 때

위 가 · 나 를 고친 소스와 함께 **실제로 돌린 기록**을 보낸다: `mvn clean package` 결과, `StartupTest`,
Windows 에서 `run_server.bat` 를 켠 화면(첫 화면이 뜬 것 · 같은 포트로 한 번 더 켰을 때 안내와 `echo %ERRORLEVEL%` = 2).
가 2 ~ 7 과 나 는 각각 시험 항목을 하나씩 더한다.

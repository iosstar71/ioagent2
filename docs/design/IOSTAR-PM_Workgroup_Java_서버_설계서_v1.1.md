# IOSTAR-PM Workgroup Java 서버 설계서 v1.1

- 작성: 2026-12-30 · v1.0(0.9.92 기준, Javalin)을 대신함
- 옮길 원본: **IOSTAR-PM Workgroup v0.9.98** 의 파이썬 서버 (`server/` 24개 파일, 약 5,800줄)
- 읽는 사람: 이 서버를 만드는 AI 또는 개발자. 만든 결과는 따로 검증을 받음 (11장)

---

## 0. 만들기 전에 꼭 지킬 것

1. **새로 설계하는 일이 아니라 그대로 옮기는 일이다.** 원본 파이썬 코드가 정답이다. 이 문서와 원본이 다르면 원본을 따르고, 다른 점을 `docs/PORTING_NOTES.md` 에 적는다.
2. **고치지 않는 것**: `webapp/` 전체(화면), `tools/tests/` 의 시험과 자료, API 주소 · 요청 · 응답 · 오류 코드 · 메시지, DB 표 모양, `conf/app.ini` 의 키 이름.
   화면이나 시험을 고쳐야만 돌아간다면 서버가 다르게 답하는 것이다. **서버를 고친다.**
3. **기능을 더하거나 빼지 않는다.** 원본에 잘못이 있어 보여도 그대로 옮기고 `PORTING_NOTES.md` 에 적는다.
4. **짐작으로 채우지 않는다.** 함수 하나를 옮길 때마다 원본 함수를 끝까지 읽는다. 못 한 부분은 `// TODO` 로 숨기지 말고 `PORTING_NOTES.md` 의 「안 한 것」에 적는다.
5. **시험을 돌리지 못했으면 통과했다고 쓰지 않는다.** 실행한 명령과 결과를 그대로 남긴다.
6. 단계(10장)마다 끊어서 만들고, 그 단계의 시험이 통과한 뒤 다음으로 간다.

### 함께 받는 것
`IOSTAR-PM-Workgroup_v0.9.98.zip` 하나에 모두 들어 있다.

| 폴더 | 쓰임 |
|---|---|
| `server/` | 옮길 원본 |
| `webapp/` | 화면. 그대로 배포본에 넣음 |
| `conf/app.ini` | 설정 |
| `docs/porting/API_LIST.md` | API 목록과 담당 함수 |
| `tools/tests/test_server_api.py` | 서버 시험 89건 — 요청 · 응답의 실제 예이자 합격 기준 |
| `tools/tests/fixtures/shared_rules_cases.json` | 규칙 시험 사례 430건 |
| `tools/tests/test_shared_rules.py` | 위 사례를 어느 함수에 어떻게 넣는지 |
| `tools/tests/e2e/run_e2e.js` | 화면 전체 시험 |

**실제 운영 자료(`data/*.db` · `upload/`)와 회사의 주소 · 비밀키 · DRM/SSO 문서는 다른 AI 에 넘기지 않는다.** 시험은 `fixtures/initial_sample.json` 으로 충분하다.

---

## 1. 정해진 것

| 항목 | 결정 |
|---|---|
| 목적 | 유지보수할 사람을 구하기 쉽게 하고, 회사 SSO 와 연결하기 위해서. 성능 때문이 아님 |
| 규모 | 부서 수십 ~ 100명, 서버 한 대. 전사로 커지면 이 서버를 키우지 않고 새로 만듦 |
| 틀 | **Spring Boot 최소 구성** (내장 Tomcat). 외부 WAS 에 올리지 않음 |
| 자바 | **Eclipse Temurin 21** |
| DB | **SQLite 그대로.** 나중에 커져도 PostgreSQL 까지. **Oracle 은 대상이 아님** |
| 화면 | 지금 소스 그대로 |
| 회사 시스템 | **완전히 분리.** 회사 스프링 프레임워크 · 회사 DB · 형상관리 · 배포 서버에 연결하지 않음. 닿는 곳은 나중의 SSO · DRM 둘뿐 |
| SSO | 지금 있는 네 방식만 그대로 옮김. 새 방식은 회사 정보를 받은 뒤 |
| DRM | SDK 를 아직 받지 못함. **올릴 때 풀기 · 내려받을 때 걸기 두 자리만** 만들고 지금은 그냥 통과 |
| 배포 | 자바 · 라이브러리 · 프로그램을 나누어, 평소에는 프로그램만 보냄 |

### 이번에 만들지 않는 것
Oracle · PostgreSQL 코드, OIDC/JWKS, DRM 제품 연동, 화면 수정, 새 API, Docker, 서비스 자동 등록, 여러 대로 나누기, Redis · Kafka 같은 별도 서버.

---

## 2. 라이브러리

| 쓰임 | 이름 | 버전 | 라이선스 |
|---|---|---|---|
| 웹 | `spring-boot-starter-web` | Spring Boot **4.2.1** | Apache 2.0 |
| DB 연결 | `spring-boot-starter-jdbc` (HikariCP 포함) | Boot 가 정한 것 | Apache 2.0 |
| SQLite | `org.xerial:sqlite-jdbc` | 3.55.0.0 | Apache 2.0 |
| 시험 | `spring-boot-starter-test` (시험 때만) | Boot 가 정한 것 | — |

- 위 조합으로 켜지고 원본 DB 를 읽는 것은 Linux 에서 견본으로 확인했다. 견본에는 JWT 라이브러리가 하나 더 있었고(49개, 34MB) **실제로는 넣지 않는다** — HS256 은 자바 기본 기능으로(7-3).
- Spring Boot 4 는 **Jackson 3** 을 쓴다. 패키지 이름이 `tools.jackson.*` 이다 (예전 `com.fasterxml.jackson.databind` 아님).
- **넣지 않는 것**: JPA/Hibernate, Spring Security, Spring Session, Lombok, MyBatis, Actuator, DevTools. SQL 은 직접 쓰고, 로그인 · 권한은 원본 규칙을 옮긴다.
- 라이브러리를 더해야 하면 이유와 라이선스를 `PORTING_NOTES.md` 에 적는다. GPL · AGPL · 유료는 쓰지 않는다. Oracle JDK 도 쓰지 않는다.
- 빌드는 Maven. 라이브러리 버전은 `pom.xml` 한 곳에서만 정한다.

---

## 3. 폴더와 클래스

### 3-1. 소스 폴더
```
iostar-pm-java/
├── pom.xml
├── src/main/java/com/iostar/pm/ …
├── src/test/java/com/iostar/pm/ …      규칙 시험(430건)
├── package/                            run_server.bat · 배포 꾸러미 만들기
└── docs/PORTING_NOTES.md               원본과 다른 점 · 안 한 것 · 시험 결과
```

### 3-2. 원본 파일 ↔ 클래스 (1대1, 이름과 책임을 같게)

| 원본 `server/` | Java `com.iostar.pm.` | 하는 일 |
|---|---|---|
| `main.py` | `AppMain` · `web/ServerLifecycle` | 시작 옵션, HTTPS, 중지, 시작 안내 |
| `handler.py` | `web/ApiController` · `web/ErrorHandler` · `web/WebFilter` · `web/StaticFiles` | 주소 연결, 오류 응답, 보안 머리글, 화면 파일 |
| `settings.py` · `admin_shared.py` | `config/AppConfig` · `config/SharedJson` | app.ini, 화면과 같이 쓰는 정의 읽기 |
| `common.py` | `common/ApiException` · `common/Times` · `common/Values` | 오류, 시각, 값 바꾸기 |
| `db.py` | `db/Db` | **연결 · upsert · 백업. SQLite 전용 문법은 이 클래스에만** |
| `store.py` | `store/DataStore` · `store/DatasetIo` · `store/ProjectStore` · `store/UserStore` · `store/MirrorWriter` · `store/RowStamp` | 자료 읽기 · 저장. 원본이 크므로 책임별로 나눔 |
| `permission.py` | `rule/PermissionRules` | 역할 · 행 규칙 · 보는 범위 |
| `approvals.py` | `rule/ApprovalRules` | 승인 규칙 |
| `history.py` | `rule/HistoryRules` | 변경 이력 |
| `security.py` · `session.py` | `auth/Passwords` · `auth/Sessions` · `auth/LoginThrottle` | 암호 · 세션 · 실패 제한 |
| `sso.py` · `sso_custom.py` | `auth/SsoService` · `auth/SsoCustom` | 회사 로그인 |
| `locks.py` | `lock/LockService` | 체크아웃 |
| `files.py` · `file_api.py` | `file/FileStore` · `file/FileApi` · `file/FileGate` | 첨부, DRM 자리 |
| `user_admin.py` | `admin/UserAdminApi` | 전체 멤버 · 가입 승인 |
| `backup.py` · `snapshots.py` · `project_reset.py` | `admin/BackupService` · `admin/SnapshotApi` · `admin/ProjectReset` | 백업 · 복원 지점 · 초기화 |
| `audit.py` · `logger.py` | `audit/AuditService` · `common/ServerLog` | 감사 로그 · 서버 로그 |

원본의 `admin_console/`(cmd 관리 명령)도 옮긴다 → `cli/AdminCli` (8장).

### 3-3. 코드 규칙
- 클래스 800줄, 메서드 150줄을 넘기지 않는다.
- 자료 행은 `LinkedHashMap<String, Object>` · `ArrayList<Object>` 로 다룬다. **자료마다 DTO 를 만들지 않는다.** 화면이 칸을 더해도 서버를 고치지 않게 하려는 것이다.
- 주석은 한국어로 「왜 이렇게 하는지」만. 서버 로그 · 콘솔 글은 영어, 화면에 가는 메시지는 원본의 한국어 글 그대로(화면의 영어 사전이 이 글자를 찾는다).
- 오류를 조용히 넘기지 않는다. 원본이 넘기는 곳만 이유를 적고 넘긴다.
- 역할 이름 · 자료 묶음 이름을 코드에 늘어놓지 않는다. 4장의 정의 파일에서 읽는다.

---

## 4. 화면과 같이 쓰는 정의 (가장 중요)

서버는 켤 때 화면 소스 안의 세 파일에서 JSON 을 **직접 읽는다.** Java 에 따로 적으면 화면과 서버의 규칙이 어긋나므로 복사하지 않는다.

| 파일 (`webapp/static/js/core/`) | 표시 | 내용 |
|---|---|---|
| `datasets.js` | `/*DATA-JSON*/ … /*DATA-JSON*/` | 자료 묶음, 나눔 단위, 본문 칸, 이력 · 체크아웃 대상 |
| `permissions.js` | `/*PERM-JSON*/ … /*PERM-JSON*/` | 역할별 권한, 행 규칙, 판별 기본값 |
| `approvals.js` | `/*APPROVAL-JSON*/ … /*APPROVAL-JSON*/` | 승인 대상과 방식 |

읽는 방법은 `settings.shared_json()` 과 같다. 파일이나 표시가 없으면 서버를 켜지 않고 이유를 알린다.

---

## 5. HTTP 약속

### 5-1. API
- `docs/porting/API_LIST.md` 의 **`/api/…` 57개와 `/static/js/config/app-config.js`** 를 모두 만든다. 신규 API 는 없다.
- 머리글: `Authorization: Bearer <토큰>`, `X-Project-Id`.
- 응답 JSON 은 UTF-8, 한글을 `\u` 로 바꾸지 않음, `Cache-Control: no-store`. 4,096바이트를 넘고 브라우저가 받을 수 있으면 gzip.
- 요청 본문 한도 15MB (넘으면 413). 첨부 · 백업 올리기는 **multipart 가 아니라 본문이 곧 파일**이며 따로 한도를 둔다. 큰 파일을 메모리에 통째로 올리지 않는다.

### 5-2. 오류
Spring Boot 의 기본 오류 화면과 기본 오류 JSON 을 쓰지 않는다. 모든 오류를 원본 모양으로 보낸다.

| 상태 | 뜻 |
|---|---|
| 400 | 잘못된 요청 · JSON |
| 401 | 다시 로그인 (`authRequired: true`) |
| 403 | 권한 없음 (`MUST_CHANGE_PASSWORD` · `PROJECT_LOCKED` · `PROJECT_ARCHIVED` · `DOWNLOAD_BLOCKED` …) |
| 404 | 없는 주소 · 자료 |
| 409 | 다른 사람이 먼저 저장함 (`conflicts` 목록) |
| 413 · 415 | 크기 · 종류 |
| 423 | 체크아웃 필요 · 다른 사람이 체크아웃 (`locked` · `locks` 목록) |
| 429 | 로그인 실패 반복 |
| 500 | 서버 오류. 원인 전체는 로그에만, 화면에는 원본과 같은 안내만 |

`code` · `message` · 그 밖의 칸은 원본 함수를 보고 그대로 맞춘다. 화면이 이 값으로 창을 띄운다.

### 5-3. 화면 파일
- `webapp/` 을 **폴더에서 직접** 보낸다(jar 안에 넣지 않음 — 화면만 따로 바꿀 수 있게). `Cache-Control: no-cache`.
- `app-config.js` 는 파일을 보내지 않고 `app.ini` 로 그때그때 만든다 (`handler._send_app_config`). `app.ini` 를 고치면 다시 켜지 않아도 다음 요청부터 화면 설정이 바뀐다.
- 원본의 막는 주소 앞머리 · 확장자(`BLOCKED_URL_PREFIXES` · `BLOCKED_URL_EXTENSIONS`)와 폴더 밖으로 나가는 주소(`..`)를 막는다. 폴더 목록은 보여 주지 않는다.
- 보안 머리글(CSP · nosniff · X-Frame-Options · Referrer-Policy · Permissions-Policy · HTTPS 일 때 HSTS)과 CORS 규칙은 `handler.end_headers` · `_origin_allowed` 와 같게 한다.

---

## 6. DB 와 저장

### 6-1. DB
- `data/wbs_enterprise.db` 와 `data/audit_log.db` 를 **변환 없이** 쓴다. 표와 열은 원본의 `CREATE TABLE` 을 그대로 옮긴다: 원본 자료 표(`TB_META` `TB_PROJECT` `TB_WBS_DATASET` `TB_WBS_PART` `TB_WBS_BODY` `TB_WBS_CHAT` `TB_LOCK` `TB_LOCK_LOG` `TB_ATTACH`), 감사 표(`TB_AUDIT_LOG`), 조회용 표(`_write_mirror` 가 쓰는 8개).
- **0.9.98 이 만든 DB 만 받는다.** 더 예전 모양의 DB 를 바꾸는 코드(`_upgrade_*`)는 옮기지 않는다. 예전 DB 면 「파이썬판 0.9.98 로 한 번 켠 뒤 쓰세요」라고 알리고 켜지 않는다.
  - 판별(읽기만 하고, 거절할 때 DB 를 바꾸지 않음): `TB_WBS_DATASET` 에 행이 있으면 ① `VER` 열 ② `TB_WBS_PART` · `TB_PROJECT` · `TB_META` 표 ③ `membership_v3` 와 `mirror_schema='2'` ④ 나눠 저장하는 묶음의 `JSON_TEXT` 에 **목록**이 남아 있지 않음(`null` 글자는 정상) ⑤ 64자리 암호 해시 없음
  - 없어도 정상: `TB_LOCK` · `TB_LOCK_LOG` · `TB_ATTACH` · `TB_AUDIT_LOG` · `second_admin`(없으면 만듦), `TB_LOCK.STRICT` 열(없으면 더함 — 원본도 잠금을 처음 쓸 때 더함)
  - 새 DB 만들기는 한 트랜잭션으로 — 중간에 꺼진 반쪽 DB 를 다음에 스스로 거절하지 않게. 백업 복원(4단계)도 덮어쓰기 **전에** 같은 판별
- 새로 설치하면 원본처럼 표를 만들고 `data/initial_data.json` 이 있으면 그것으로 시작한다. 초기 관리자는 `admin` · `admin2`, 초기 암호는 `1234`, 처음 들어오면 변경 필수.
- 파이썬 서버와 Java 서버를 **같은 DB 로 동시에 켜지 않는다.** 되돌릴 수 있게 전환 전에 `data` 폴더를 복사한다.
- 연결마다 `journal_mode=WAL`, `synchronous=NORMAL`, 기다림 10초. **쓰기는 잠금 하나로 한 줄로 세우고** 읽기는 잠금 없이 읽기 트랜잭션으로 한다.
- 나중에 PostgreSQL 로 갈 수 있게: SQLite 전용 문법은 `db/Db` 에만 두고, 다른 클래스는 `Db.upsert(…)` · `Db.columns(…)` 를 부른다. 남는 SQLite 꼴 SQL(`LIMIT -1 OFFSET` · `COLLATE NOCASE`)도 `Db` 의 함수로 감싼다. **PostgreSQL 코드를 미리 만들지는 않는다.**

### 6-2. 저장 순서
`store.save` 를 그대로 옮긴다. **검사의 순서와 거절 방식까지 결과에 영향을 주므로 바꾸지 않는다.**

체크아웃 확인 → (자료 · 나눔 단위마다) 볼 수 없는 행 → 상위 레벨 잠금 → 승인자 전용 저장 → 쓰기 권한 → 멤버 정보 거르기 → 행 규칙 → 승인 확인 → 승인된 값 지키기 → 바뀐 것이 있는지 → 버전 충돌 → 최종 수정 표시 → 담당 밖으로 옮긴 행 → 허용 칸만 고치기(`patch`) → 충돌이 있으면 여기서 409 → 진척률 보정 → 합치기 → 감사 · 변경 이력 → 버전 +1 → 쓰기 → 조회용 표 → 커밋

- 한 요청은 한 트랜잭션이다. 중간에 실패하면 아무것도 남지 않는다.
- 바뀐 나눔 단위만 쓴다. 응답에는 보는 범위로 거른 자료를 담는다.
- `ACTUAL_FIELDS` 같은 값은 권한 표에서 읽는다.

### 6-3. 파이썬에서 옮길 때 틀리기 쉬운 곳
| 파이썬 | Java 에서 주의할 것 |
|---|---|
| `x or ""` · `if x` | `None` 뿐 아니라 `""` · `0` · 빈 목록도 거짓. 공통 함수 하나로 만들어 쓸 것 |
| `1 == 1.0` 은 참 | `Integer` 와 `Double` 의 `equals` 는 거짓. 행 비교는 값으로 비교 |
| `json.dumps(…, sort_keys=True)` 비교 | 여기서는 `1` 과 `1.0` 이 다른 글자. 원본이 어느 비교를 쓰는지 함수마다 확인 |
| 정수는 정수로 저장 | `100` 이 `100.0` 으로 바뀌면 안 됨 |
| 사전의 순서 유지 | `LinkedHashMap`. `Map.of` · `HashMap` 은 순서가 섞이고 `null` 을 못 넣음 |
| 읽기 캐시의 자료를 고치지 않음 | 복사한 뒤 고칠 것 |
| 멤버 ID 비교는 대소문자 무시 | `Locale.ROOT` 로 소문자 |
| 글자 길이 · 자르기 | 이모지가 든 글에서 Java 의 `length()` 는 다르게 셈 |
| 시각 | app.ini 의 `timezone`(비면 서버 PC) 으로, 원본 `now_str` 과 같은 모양 |
| `_bodyV` | 본문이 같으면 늘 같은 값. 가능하면 원본과 같은 글자(정렬 · `", "` · `": "` · 한글 그대로)로 SHA-1 앞 16자 |

---

## 7. 로그인 · 파일 · SSO · DRM

### 7-1. 로그인
- 브라우저가 1차 해시(SHA-256 + 고정 소금)를 보내고, 서버는 `pbkdf2_sha256$600000$<소금>$<해시>` 로 저장한다. **기존 계정이 그대로 들어와야 한다.** `PBKDF2WithHmacSHA256` 에 1차 해시 글자를 암호로 넣고 길이는 256비트. 비교는 `MessageDigest.isEqual`.
- 세션은 메모리에 둔다. 토큰은 32바이트 난수. 만료(쉰 시간 · 최대 시간)와 5회 실패 60초 제한은 원본과 같게. **요청마다 멤버 정보를 다시 읽어** 권한 변경이 바로 반영되게 한다.

### 7-2. 첨부파일
- 크기 · 합계 · 개수 · 확장자 · 내용(실행 파일 표시) 검사, 버전, 휴지통, 권한은 `files.py` 그대로.
- 임시 파일에 다 받은 뒤 최종 이름으로 옮긴다. 실패하면 임시 파일을 지운다.
- 내려받을 때 한글 파일 이름이 깨지지 않게 하고, `upload/` 는 주소로 직접 열 수 없어야 한다.

### 7-3. SSO
- 지금 있는 네 방식 `introspect` · `jwt`(HS256) · `header` · `custom` 을 `sso.py` 와 같은 설정 키 · 오류 코드로 옮긴다. HS256 은 자바 기본 기능으로 한다.
- 「이 사람이 누구인가」를 알아내는 부분을 인터페이스 하나로 두어, 회사 방식을 받은 뒤 구현만 더할 수 있게 한다. 권한은 언제나 이 프로그램 안의 것을 쓴다.
- 관리자 비상 로그인(`sso_local_login=admin_only`)을 유지한다. `header` 방식은 `sso_trusted_proxies` 에서 온 요청만 믿는다.
- OIDC 는 나중에. 그때 **세션 토큰을 주소에 싣지 않는다**는 것만 미리 정해 둔다.

### 7-4. DRM 자리
```java
/** 파일이 서버로 들어오고 나가는 문. 지금은 그냥 통과. SDK 를 받으면 구현만 바꿈 */
public interface FileGate {
    /** 올린 파일: 암호가 걸려 있으면 풀어 out 에 쓰고 out 을, 아니면 in 을 돌려줌 */
    Path incoming(Path in, Path out, FileContext who) throws IOException;
    /** 내려줄 파일: 암호를 걸어야 하면 out 에 쓰고 out 을, 아니면 in 을 돌려줌 */
    Path outgoing(Path in, Path out, FileContext who) throws IOException;
}
```
- `FileContext` = 멤버 ID · 프로젝트 ID · 파일 이름 · 쓰임(첨부 등).
- 기본 구현 `PassThroughGate` 는 받은 파일을 그대로 돌려준다. 첨부 올리기 · 내려받기가 이 문을 지나게만 해 둔다. **내용 검사 · 크기 · SHA-256 은 `incoming` 을 지난 파일로 한다.**
- 임시 파일은 끝나면 반드시 지운다.
- **지금 만들지 않는 것**: 복호화 API, app.ini 의 DRM 항목, 화면 쪽 연결. 엑셀 · PPT · 워드는 브라우저가 만들고 읽으므로 나중에 화면도 조금 고쳐야 하며, 그 일은 화면 담당이 한다.
- 로그인한 사람 누구나 암호를 풀 수 있는 주소를 만들지 않는다. SDK 를 받은 뒤 보안팀과 권한 · 기록 방식을 정한다.

---

## 8. 시작 · 중지 · 관리 명령

### 8-1. 시작 옵션과 순서
- 원본과 같은 옵션: `--port --host --db --log-dir --log-date --silent --no-console --cert --key --no-tls --allow-origin --pbkdf2-iterations`. 옵션 > `app.ini` > 기본값.
- `app.ini` 가 유일한 설정이다. `app-config.js` 는 파이썬 `json.dumps` 와 같은 띄어쓰기(`", "` · `": "`)로 만든다(시험이 글자로 확인). `application.properties` 에는 Spring 을 끄고 켜는 값만 두고 사용자가 고칠 값을 두지 않는다. `app.ini` 는 UTF-8(BOM 허용), 줄 처음의 `;` 만 설명, 값 안의 `% # ;` 는 글자 그대로.
- 프로그램 폴더는 **실행한 폴더(작업 폴더)** 다. 시험이 폴더를 복사해 거기서 켜기 때문이다.
- **포트를 가장 먼저 확인한다.** 이미 쓰는 포트면 DB · 백업 · 계정에 손대지 않고 원본과 같은 영어 안내와 종료 코드 2 로 끝낸다. Spring 이 다른 준비를 먼저 하지 않게 순서에 주의한다.
- 인증서 두 파일(PEM)이 있으면 저절로 HTTPS(TLS 1.2 이상).
- `data/server.stop` 파일이 생기면 1초 안에 알아보고 깨끗하게 멈춘다. 종료 신호(Ctrl+C · SIGTERM)도 같다. 멈출 때 까닭을 로그에 남긴다.
- Spring 의 시작 그림과 기본 로그는 끈다.

### 8-2. 로그
`logs/server_YYYYMMDD.log` · `access_YYYYMMDD.log`. 줄 모양 · 수준 · 나누기 · 보관 기간은 `logger.py` · `admin_shared.py` 와 같게. 비밀번호 · 토큰 · 자료 내용은 남기지 않는다.

### 8-3. 관리 명령
원본 `admin_console/admin_cli.py` 와 같은 이름 · 옵션으로: `run_admin.bat status | start | stop | restart | logs | settings | users | backup | audit`. **서버 PC 에 파이썬이 필요 없게** 하는 것이 목적이다.
인증서 만들기(`make_cert`)는 옮기지 않는다. 회사 인증서를 받거나 개발 PC 에서 기존 도구로 만든다.

### 8-4. `run_server.bat`
자바를 찾는 순서: ① 폴더 안 `jre\bin\java.exe` ② `conf\java_path.txt` 에 적은 위치 ③ PC 의 `java`.
- 버전이 21 이상인지 확인하고, 아니면 「Java 21 is required」와 지금 버전을 보여 준다.
- PC 의 `JAVA_HOME` · `PATH` · 회사 메이븐/이클립스 설정을 바꾸지 않는다.
- 폴더 이름에 빈칸 · 한글이 있어도 켜져야 한다. 오류일 때만 창을 멈춰 둔다.
- 실행: `java -Xms64m -Xmx512m -Dfile.encoding=UTF-8 -cp "iostar-pm-server.jar;lib\*" com.iostar.pm.AppMain`

---

## 9. 배포 꾸러미

### 9-1. 설치한 폴더
```
IOSTAR-PM-Workgroup/
├── run_server.bat · run_admin.bat
├── iostar-pm-server.jar      우리 프로그램만 (라이브러리를 합치지 않음)
├── lib/                      라이브러리 + lib/VERSION
├── jre/                      (최초 설치본에만) Temurin 21 에서 추린 자바
├── webapp/                   화면
├── conf/app.ini
├── data/                     DB · backups/(시스템 백업) · snapshots/(복원 지점)
├── upload/ · logs/ · certs/
└── legal/ · docs/
```

### 9-2. 세 가지 꾸러미
| 꾸러미 | 들어가는 것 | 예상 크기 | 언제 |
|---|---|---|---|
| ① 최초 설치본 | 모두 | 약 70MB | 처음, 자바를 올릴 때 |
| ② 라이브러리 업데이트 | `lib/` + ③ | 약 35MB | 라이브러리가 바뀔 때 |
| ③ 일반 업데이트 | jar · `webapp/` · bat · `legal/` · `docs/` | 약 3 ~ 4MB | 평소 |

- Spring Boot 의 「한 파일로 합치기」(repackage)를 **쓰지 않는다.** 합치면 ③이 30MB 를 넘는다.
- ②③에는 `conf/app.ini` · `data/` · `upload/` · `certs/` · `logs/` 를 **넣지 않는다.** 새 설정 키는 없어도 기본값으로 돌아야 하고, 릴리즈 노트에 알린다.
- 켤 때 `lib/VERSION`(한 줄 글자, 예 `4.2.1-sqlite3.55.0.0-1`. jar 가 하나라도 바뀔 때만 끝 순번을 올림. jar 로 켜면 `lib/` 가 없어도 항상 검사하고 클래스 폴더로 켤 때만 건너뜀, 검사는 JDK 기본 클래스만 쓰는 시작 클래스에서)이 프로그램이 요구하는 것과 다르거나 없으면 「라이브러리 업데이트를 먼저 설치하세요」라는 뜻의 영어 안내를 내고 켜지 않는다.
- 회사가 `java.exe` 반입을 막을 수 있으므로 `jre/` 없이도(②를 설치본으로) 돌아야 한다.

### 9-3. 내장 자바 추리기
Windows 용 Temurin 21 JDK 에서:
```
jlink --add-modules java.base,java.logging,java.sql,java.naming,java.xml,java.management,java.net.http,java.desktop,java.instrument,java.security.jgss,jdk.crypto.ec,jdk.unsupported,jdk.charsets,jdk.management ^
      --strip-debug --no-man-pages --no-header-files --compress=zip-6 --output jre
```
v1.0 의 목록에는 `java.desktop` 이 없어 **Spring Boot 가 켜지지 않았다**(견본으로 확인). 위 목록으로는 Linux 에서 켜졌고 크기는 58MB, 압축하면 37MB 였다. Windows 에서는 다시 확인해야 한다.
`jre/legal/` 은 지우지 않는다(자바의 라이선스 문서).

---

## 10. 만드는 순서와 합격 기준

| 단계 | 만들 것 | 합격 기준 |
|---|---|---|
| **1. 켜지는지** | 시작 · 중지, app.ini, 로그, 화면 파일, `app-config.js`, `/api/db/ping`, `/api/projects/public`, `/api/auth/bootstrap`, DB 열기, `run_server.bat`, 꾸러미 | Windows 에서 켜지고 첫 화면이 뜸. 같은 포트로 두 번 켜면 안내 후 끝남 |
| **2. 규칙** | `rule/*` · `store/RowStamp` | `shared_rules_cases.json` **430건 모두 통과** (JUnit) |
| **3. 로그인 · 저장** | 세션 · 암호 · 프로젝트 · 멤버 · 읽기 · 저장 · 체크아웃 | 서버 시험 중 해당 묶음 통과, 파이썬이 만든 DB 로 로그인 · 읽기 · 저장 |
| **4. 나머지** | 첨부 · 백업 · 복원 지점 · 감사 · 초기화 · 채팅 · SSO · 관리 명령 | 서버 시험 **82건 통과** (아래 7건 제외) + 화면 전체 시험 실패 0 |

**1단계를 먼저 끝내 회사 PC 에서 켜 본다.** `java.exe` · SQLite 의 `.dll` · `.jar` 전달이 막히면 방법을 바꿔야 하므로 2단계부터는 그 뒤에 한다.

### 10-1. 시험을 Java 서버로 돌리는 방법
시험은 `wbs_db_server.py` 를 켠다. **시험은 고치지 않고**, 시험용으로 푼 폴더의 `wbs_db_server.py` 만 아래 연결 파일로 바꾼다(배포본에는 넣지 않음). 이 방법으로 원본 서버를 켜서 89건이 모두 통과하는 것을 확인했다.

```python
import json, os, signal, subprocess, sys
p = subprocess.Popen(json.loads(os.environ["IOSTAR_SERVER_CMD"]) + sys.argv[1:], cwd=os.getcwd())
for s in ("SIGTERM", "SIGINT", "SIGBREAK"):
    if hasattr(signal, s):
        signal.signal(getattr(signal, s), lambda *_: p.terminate())
sys.exit(p.wait())
```
```
IOSTAR_SERVER_CMD=["java","-cp","<절대 경로>/iostar-pm-server.jar:<절대 경로>/lib/*","com.iostar.pm.AppMain"]
python tools/tests/test_server_api.py
node tools/tests/e2e/run_e2e.js
```
- Windows 는 `-cp` 의 구분 글자가 `;`. Windows 에서 `terminate()` 는 강제 종료라 연결 파일만 끝나고 Java 가 남을 수 있다. **이 시험은 Linux(또는 WSL)에서 돌리고**, Windows 는 켜기 · 끄기 · 화면을 손으로 확인한다.
- 켜지고 10초 안에 `/api/db/ping` 이 답해야 한다.

**세지 않는 7건** — 파이썬 코드를 직접 부르거나 화면 소스를 검사하는 시험이라, 통과해도 Java 를 확인한 것이 아니다.

| 시험 | 대신 할 것 |
|---|---|
| `SharedFilesTest.test_ui_style_debt_not_increased` | 없음 (화면 검사) |
| `BodyUpgradeTest` 2건 | 없음 (예전 DB 는 받지 않음) |
| `TlsAndUpgradeTest.test_https_and_legacy_upgrade` | HTTPS 부분만 Java 시험으로 |
| `SessionMemoryTest.test_old_sessions_and_failures_are_dropped` | 같은 내용을 JUnit 으로 |
| `LoggerTest.test_logger_files` | 같은 내용을 JUnit 으로 |
| `StopSignalTest.test_signal_while_a_request_is_being_accepted` | 요청이 오가는 중에 종료 신호 → 깨끗하게 끝나는지 |

---

## 11. 넘겨줄 것과 검증

### 만든 쪽이 넘겨줄 것
1. 소스 전체(3-1 의 폴더). 빌드 결과물 · 라이브러리 · 개인 설정 파일은 빼고
2. `docs/PORTING_NOTES.md`: 원본과 다른 점과 이유 · 안 한 것 · 더한 라이브러리
3. 돌린 시험의 명령과 결과 원문 (실패한 것도 그대로)
4. 단계마다 나누어 보내면 검증이 쉬움 (1 → 2 → 3 → 4)

### 검증에서 볼 것
- `webapp/` · `tools/tests/` 가 v0.9.98 과 같은가
- 규칙 430건, 서버 시험 82건, 화면 전체 시험을 다시 돌림
- 같은 요청을 파이썬 서버와 Java 서버에 보내 응답을 비교
- 파이썬 DB 를 Java 로 열어 저장한 뒤 다시 파이썬으로 열기 (되돌릴 수 있는가)
- 동시에 저장할 때 자료가 사라지지 않는가, 저장 중 강제 종료 뒤 자료가 온전한가
- 권한 우회, 주소로 파일 열기, 로그에 비밀값이 남는지
- 정의 파일(4장)을 정말 읽는지, 복사해 적은 규칙이 없는지
- 라이브러리 목록과 라이선스, 꾸러미 세 가지의 내용과 크기

### 옮기는 동안
원본은 **v0.9.98 로 고정**한다. 그 사이 파이썬 서버가 바뀌면 바뀐 것만 모아 따로 전달하고, 4단계가 끝난 뒤 한꺼번에 반영한다. Java 서버가 검증을 통과할 때까지 파이썬 서버를 계속 쓴다.

---

## 12. 아직 정해지지 않은 것 (만드는 데는 지장 없음)

| 확인할 것 | 영향 |
|---|---|
| 회사 보안에서 `java.exe` · SQLite `.dll` 실행을 허용하는지 | 막히면 배포 방식 변경 |
| 퀵서브가 `.jar` 를 전달하는지, 크기 제한 | 꾸러미 ②③의 전달 방법 |
| 회사 SSO 방식 (OIDC · 토큰 · 전용 SDK) | 7-3 의 구현 추가 |
| DRM 제품과 SDK, 푼 파일을 서버에 두어도 되는지, 사용자 PC 가 저장할 때 저절로 암호를 거는지 | 7-4 의 구현 추가 |
| 운영 서버가 Windows 인지 Linux 인지 | Linux 면 `run_server.sh` 와 Linux 용 `jre` |

---

## 13. 다른 AI 에게 처음 줄 요청문 (복사해서 쓰기)

```
첨부한 설계서(v1.1)와 IOSTAR-PM-Workgroup_v0.9.98.zip 으로 파이썬 서버를 Java 서버로 옮겨 주세요.

- 설계서 0장을 먼저 지켜 주세요. 새로 설계하지 말고 server/ 의 파이썬 코드를 그대로 옮깁니다.
- webapp/ 과 tools/tests/ 는 고치지 마세요.
- 이번에는 10장의 1단계만 만들어 주세요. 끝나면 멈추고 결과를 알려 주세요.
- 시험을 돌렸으면 명령과 결과를 그대로 보여 주고, 돌리지 못했으면 돌리지 못했다고 써 주세요.
- 원본과 다르게 한 것, 못 한 것은 docs/PORTING_NOTES.md 에 적어 주세요.
```
단계가 끝날 때마다 「2단계를 진행해 주세요」처럼 이어 간다.

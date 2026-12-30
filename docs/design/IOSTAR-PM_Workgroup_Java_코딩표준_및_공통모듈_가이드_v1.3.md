# IOSTAR-PM Workgroup Java 서버 코딩 표준 및 공통 모듈 가이드 (v1.3)

* **적용 대상:** `IOSTAR-PM Workgroup` Java 서버 (`iostar-pm-java/`, Spring Boot 4.2.1 최소 구성 + Java 21 + SQLite)
* **기준 설계서:** `IOSTAR-PM_Workgroup_Java_서버_설계서_v1.1.md` (원본: Workgroup v0.9.98)
* **스킬 동기화:** `iostar-pm-java-standard` (아키텍트 관점 보완 6건 반영) — v1.3 내용으로 다시 맞출 것
* **목적:** 여러 개발자 또는 AI가 단계별(1\~4단계)로 개발·유지보수하더라도 **국내 자바(Spring) 실무 개발자가 직관적으로 읽고 수정할 수 있는 코드 품질, 동시성·보안 경계, 계약 불변성**을 일관되게 유지하기 위함
* **v1.3 바뀐 점:** v1.2 검토 결과를 반영 (맨 끝 「7. v1.2 에서 바뀐 곳」)

---

## 1. 기본 원칙 (외부 계약 vs 내부 코드)

1. **외부 계약은 원본(v0.9.98)과 100% 동일하게 유지한다.**
   * API URL(`/api/...`), 요청·응답 JSON 키(`empNo`, `pwdHash`, `projectRoles`, `wbsData` 등), DB 테이블·컬럼명(`TB_WBS_DATASET`, `DATA_KEY` 등), `conf/app.ini` 키, 오류 코드, 화면 전달 한국어 메시지는 임의로 변경하지 않는다.
   * **원본은 v0.9.98 로 고정한다.** 그 뒤 판에서 바뀐 점은 화면 담당이 목록으로 전달하며, 임의로 더 새 원본을 섞지 않는다.
   * **저장 순서 불변:** 설계서 6-2장의 검사 순서와 거절 방식은 결과에 영향을 주므로, 클래스를 나누거나 이름을 바꿀 때도 그대로 유지한다.
   * 설계서 3-2장의 패키지·클래스명(`AppMain`, `Launcher`, `Db`, `DataStore`, `PermissionRules`, `ApprovalRules`, `HistoryRules`, `RowStamp` 등)은 1:1 매핑을 유지한다.
   * **원본 추적성:** 내부 메서드를 국내 자바 표준 접두사로 정비하더라도 클래스 Javadoc 또는 메서드 주석에 대응하는 원본 Python 함수명을 남겨 추적성을 유지한다. 테스트가 참조하는 헬퍼명은 이름 정비판(6장 rev3)에서 함께 이관한다.
2. **내부 코드(변수명·메서드명·상수·공통 유틸)는 국내 자바 실무 표준으로 작성한다.**
   * 파이썬 원본의 짧은 축약어(`c`, `u`, `r`, `dk`, `pid`, `ph`, `pj`, `rj`)를 그대로 옮기지 않고, 역할과 자료형이 드러나는 풀네임을 사용한다.
3. **도메인 자료 행은 DTO를 만들지 않는다.**
   * WBS·요구사항·VOC·결함·보고서 등 업무 자료 행은 화면에서 컬럼이 추가돼도 서버를 수정하지 않도록 `LinkedHashMap<String, Object>`와 `ArrayList<Object>`로 다룬다.
   * 반대로 **서버 내부 전용 설정**(`SsoConfig`, `LockConfig`, `FilePolicy`, `LaunchOptions`)은 Java 21 `record` 또는 불변 객체로 타입 안전하게 관리한다.

---

## 2. 국내 자바 실무 기준 명명 규칙

### 2-1. 변수명 및 상수명

* **1\~2글자 약어 금지:** `c`, `p`, `r`, `u`, `m`, `h`, `b`, `dk`, `pid`, `emp` 대신 `configMap`, `projectInfo`, `rowMap`, `userRow`, `datasetKey`, `projectId`, `empNo`처럼 의미를 그대로 적는다.
  * 예외: 단순 반복 인덱스(`i`, `idx`), 1줄 람다 변수, 자바 관용 이름(`rs` = ResultSet, `ps` = PreparedStatement, `e` = 예외)
* **컬렉션 자료형 접미사 통일** *(Map/List 기반 구조에서 타입을 즉시 파악하기 위함)*:
  * `List` → `*List` (`userList`, `projectList`, `subsystemNameList`, `taskRowList`)
  * `Map` (묶음) → `*Map` (`configMap`, `revisionMap`, `responseMap`)
  * `Map` (단건 행) → `*Row` 또는 `*Info` (`userRow`, `projectInfo`, `taskRow`)
  * `Set` → `*Set` (`globalKeySet`, `allowedOriginSet`)
* **불리언 변수:** `is*`, `has*`, `can*`, `use*`, `allow*` 접두사 사용 (`isArchived`, `hasExistingData`, `isPartedDataset`, `useTls`).
* **상수(`UPPER_SNAKE_CASE`):** 반복되는 테이블명, 데이터셋 키, 메타 키, 오류 코드는 문자열 리터럴을 흩뿌리지 않고 상수로 정의한다 (`DATASET_PROJECT_USERS`, `META_SECOND_ADMIN`, `TABLE_WBS_DATASET`).

### 2-2. 메서드명 (국내 Spring/SI 표준 동사 접두사)

| 역할 | 표준 접두사 | 예시 |
| --- | --- | --- |
| **DB 조회 (SQL 을 직접 실행)** | `select*` | `selectProjectList()`, `selectMetaValue(conn, metaKey)` |
| **한 건 찾기 (없을 수 있음)** | `find*` | `findProjectById(projectId)` — 없으면 `null` 또는 `Optional`, 예외를 던지지 않음 |
| **DB 저장 · 수정 · 삭제** | `insert*` / `update*` / `upsert*` / `delete*` | `upsertDatasetHeader(...)`, `insertDefaultProject(...)`, `deletePartitionsByKey(...)` |
| **메모리 · 설정 조회** | `get*` | `getProjectConfig(projectId)`, `getCurrentConfig()`, `getUploadDir()` |
| **상태 · 권한 판별 (`boolean`)** | `is*` / `has*` / `can*` / `allows*` / `exists*` | `isSystemAdmin(userRow)`, `existsUserByEmpNo(...)`, `canWriteDataset(...)` |
| **유효성 검증 (실패 시 예외)** | `validate*` / `require*` | `validateSchemaVersion(dbFile)`, `trimAndValidateLength(...)`, `requireActiveProject(...)` |
| **파싱 · 변환 · 조립** | `parse*` / `format*` / `convert*` / `build*` | `parseJsonMap(rawJson)`, `formatTimestamp(...)`, `buildDatasetKey(projectId, datasetKey)` |

### 2-3. 파이썬 직역 → 국내 자바 표준 변환 예시

| 구분 | 지양 (파이썬 직역 스타일) | 권장 (국내 자바 실무 스타일) |
| --- | --- | --- |
| **공통 값 처리** | `Values.str(v)`, `Values.fit(v, limit, label)`, `Values.toNum(v)` | `Values.toStringOrEmpty(value)`, `Values.trimAndValidateLength(value, maxLength, fieldLabel)`, `Values.toDoubleOrZero(value)` |
| **키 · 파티션** | `SharedJson.dkey(pid, key)`, `SharedJson.partOf(key, row)` | `SharedJson.buildDatasetKey(projectId, datasetKey)`, `SharedJson.extractPartitionKey(datasetKey, rowMap)` |
| **설정 변수** | `c`, `up`, `ld`, `lp`, `ed`, `edName` | `configMap`, `uploadDirPath`, `logDirPath`, `resolvedLogDir`, `editionCode`, `editionName` |
| **DB 처리** | `dk`, `pj`, `rj`, `ph`, `hasEmp`, `touchDataset`, `execUpdate` | `datasetKey`, `partJson`, `revisionJson`, `passwordHash`, `existsUserByEmpNo`, `upsertDatasetHeader`, `executeUpdate` |
| **웹 계층** | `xff`, `q`, `pid`, `ApiController.sendJson` | `forwardedForHeader`, `queryString`, `projectId`, `HttpResponses.writeJson` |

---

## 3. 아키텍처 경계 및 동시성·보안 규약

### 3-1. 잠금 획득 순서 단일화 및 트랜잭션 내 외부 I/O 금지

* **잠금 순서 고정:** 교착 상태(Deadlock)를 막기 위해 모든 쓰기 경로는 반드시 **`Db.WRITE_LOCK` → DB 트랜잭션(`Connection`) → `AuditService` 내부 락** 순서를 따른다. 역순 획득을 금지한다. 감사 DB 에 쓰는 자리는 원본을 따른다.
* **잠금 안의 외부 호출 · 긴 파일 작업 금지:** DB 트랜잭션 또는 `WRITE_LOCK`을 점유한 상태에서 외부 네트워크 호출(SSO `introspect`, 원격 인증 등)이나 장시간 파일 복사를 수행하지 않는다. 외부 호출·검증은 잠금 밖에서 먼저 완료한 뒤 결과만 반영한다.
  * 잠금 안에서 하는 파일 작업은 원본처럼 **백업의 DB 사본 뜨기**와 **복원의 DB 교체** 둘뿐이다.
  * 첨부 받기 · 해시 계산 · 최종 이름 바꾸기 · 압축은 잠금 밖에서 한다.
* **읽고 나서 쓰는 일은 쓰기 트랜잭션으로 시작:** SQLite 는 읽기로 시작한 트랜잭션이 쓰기로 바뀔 때 다른 연결이 쓰고 있으면, `busy_timeout` 이 있어도 기다리지 않고 바로 `SQLITE_BUSY` 를 낸다.
  * `Db` 에 **쓰기 전용 연결 풀**(연결 1\~2개)을 따로 두고 `SQLiteConfig.setTransactionMode(TransactionMode.IMMEDIATE)` 를 건다. `initSchema` 를 포함한 모든 쓰기는 이 풀만 쓴다.
  * 읽기 풀에는 걸지 않는다. 걸면 `setAutoCommit(false)` 만으로 쓰기 잠금을 잡아 저장 중에 조회가 실패한다.
  * `SQLiteConnection.setCurrentTransactionMode(...)` 로 연결마다 바꾸는 방법은 효과가 없으므로 쓰지 않는다.

### 3-2. 캐시 보호와 복사 범위

* **캐시(`_VIEW_CACHE` 등) · 공유 저장소에서 받은 `Map`/`List` 는 그대로 고치지 않는다.** 고치려면(`put`, `remove`, `clear`, 정렬) 먼저 복사한다. 이때 **고칠 부분만** 복사하고 전체 자료를 통째로 복사하지 않는다 (WBS 3,000줄 규모에서 느려짐).
* **요청으로 들어온 자료는 저장 한 번에 맨 앞에서 한 번만 `Values.deepCopy(...)`** 하고, 그 뒤의 저장 단계는 그 복사본을 고친다. 단계마다 다시 복사하지 않는다.
* `RowStamp`, `PermissionRules`, `ApprovalRules` 의 규칙 함수가 돌려주는 값은 **반드시 받아서 쓴다.** 버리면 등록자 · 최종 수정 표시가 빠진 채 저장된다. 저장본(`stored`)은 어느 함수도 고치지 않는다.

### 3-3. 식별자별 대소문자 처리 분리 (`projectId` 보존)

* **계정 식별자(`empNo`):** `Values.normalizeMemberId` / `Values.isSameMemberId` (`Locale.ROOT` 소문자 기준)를 사용한다. 소문자로 바꾼 값은 **비교와 찾기 열쇠로만** 쓰고, 저장 · 응답에는 원래 적힌 글자를 그대로 쓴다.
* **프로젝트 ID · 파일 경로 키:** `projectId`는 `PROJECT_ID_RE` 규칙을 지키며 **원본 대소문자를 그대로 보존**한다. 절대 소문자로 정규화하지 않는다.
* **멀티테넌시 격리:** `SharedJson.buildDatasetKey(projectId, datasetKey)`를 우회하는 직접 SQL 문자열 조합을 금지한다.
  * 키 규칙: `GLOBAL_KEYS` 와 **기본 프로젝트(`DEFAULT`)는 키 그대로**, 나머지 프로젝트는 `projectId::key`.

### 3-4. 로그·감사 마스킹 및 민감정보 보호

* `ServerLog`, `AuditService`, 예외 메시지에 **비밀번호/해시(`pwdHash`), 세션/Bearer 토큰, 평문 SSO 인증 헤더, 내부 SQL 파라미터**를 기록하지 않는다.
* **서버 파일시스템 경로는 브라우저로 가는 응답에 넣지 않는다.** 서버 로그 · 콘솔에는 허용한다 (시작 로그의 `log dir` · `web`, `lib` 안내의 경로는 원본과 설계서가 일부러 남기는 것).
* 500 오류 응답에는 내부 원인 전체를 노출하지 않고 원본과 동일한 안내 문구만 반환하며, 상세 스택트레이스는 서버 로그에만 남긴다.

### 3-5. 오류 응답 계약 및 Jackson 3 타입 보존

* `HttpResponses` 및 `ErrorHandler`는 원본 `handler.py`의 오류 응답 계약을 유지한다:
  * `401`: `authRequired: true`
  * `403`: `code` (`MUST_CHANGE_PASSWORD`, `PROJECT_LOCKED`, `PROJECT_ARCHIVED`, `DOWNLOAD_BLOCKED` 등), `mustChangePassword`
  * `409`: `conflicts` 목록
  * `423`: `locked`, `locks` 목록
  * `400` / `413` / `415` / `429` / `500`: `ok: false`, `message`, (해당 시 `code`)
* **타입 보존:** `JsonUtil`은 `LinkedHashMap`/`ArrayList` 순서를 유지하고, 정수(`100`)가 실수(`100.0`)로 승격되지 않도록 라운드트립 기준을 지킨다.

### 3-6. `Launcher` 순수 JDK 제약 및 모듈 분리

* `com.iostar.pm.Launcher`는 **순수 `java.*` 표준 클래스만 import**한다. Spring, HikariCP, SQLite, 서드파티 라이브러리를 직접 참조하지 않으며, JAR 실행 시 `lib/VERSION` 및 JAR 목록 검증 후 리플렉션으로 `AppMain`을 기동한다.
* `DataStore`는 3단계에서 `DatasetIo`, `ProjectStore`, `UserStore`, `MirrorWriter`(초기 기동 + 증분 저장 공용), `RowStamp`로 책임을 분리한다.

---

## 4. 공통 모듈 표준화 (중복 로직 금지)

업무 로직(`rule/*`, `store/*`, `auth/*`, `lock/*`, `file/*`, `admin/*`)에서 저수준 변환·비교·JDBC·HTTP 응답 코드를 직접 작성하지 않고 아래 공통 모듈만 사용한다.

### 4-1. `common/Values.java` (값·변수 처리 단일 창구)

* **Null · 공백 · Truthy:** `truthy(v)`, `toStringOrEmpty(v)`, `trim(v)`, `isBlank(v)`, `isOn(v, defaultVal)`, `isOff(v)`
  * **빈칸 지우기:** `trim(v)` · `isBlank(v)` 는 파이썬 `str.strip()` 과 같은 글자를 지운다. Java `trim()` 은 전각 빈칸(U+3000)을, `strip()` 은 U+00A0 을 남기므로 그대로 쓰지 않고 공통 함수 안에서 맞추고 단위 시험을 둔다.
  * **글자로 바꾸기는 두 가지:** 원본이 `str(v or "")` 이면 `toStringOrEmpty(v)`(`null` · `0` · `false` · 빈 목록 → `""`), `str(v)` 이면 `toPythonString(v)`(`null` → `"None"`, `true` → `"True"`). 함수마다 원본을 보고 고른다.
* **멤버 ID 정규화:** `normalizeMemberId(v)` (`Locale.ROOT` 소문자), `isSameMemberId(a, b)` — `projectId`에는 미적용
* **숫자 변환:** `toInt(v, defaultVal)`, `toDoubleOrZero(v)`, `normalizeNumber(n)`
* **같은지 비교는 두 가지 — 하나로 통일하지 않는다.** 결과가 달라 「바뀐 것이 있는지」 · 충돌 판정에 영향을 준다. 함수마다 원본을 보고 고른다.
  * 원본이 `==` / `!=` → `pyEquals(a, b)` (`1` 과 `1.0` 이 **같음**, `Map`/`List` 재귀 값 비교)
  * 원본이 `json.dumps(..., sort_keys=True)` 비교 → `JsonUtil.toPythonJsonSorted(a)` 와 `(b)` 의 글자 비교 (`1` 과 `1.0` 이 **다름**)
* **코드포인트 안전 문자열 길이·자르기:** `trimAndValidateLength(v, limit, fieldLabel)` (원본 `fit` — 앞뒤 빈칸을 뺀 글을 **돌려주므로 반환값을 쓴다**), `truncateCodePoints(v, maxCodePoints)` — 이모지(서로게이트 쌍) 깨짐 방지. **사용자가 적은 글**의 길이 · 자르기에 `String.length()`/`substring()` 을 직접 쓰지 않는다 (주소 · 확장자 · 설정 줄 처리는 해당 없음)
* **방어 복사:** `deepCopy(v)` — 쓰는 자리와 범위는 3-2장

### 4-2. `common/JsonUtil.java` (Jackson 3 `tools.jackson.*` · 해시)

* `parseMap`, `parseList`, `parseAny`, `toJson` (항상 `LinkedHashMap` · `ArrayList` 순서 유지)
* `toPythonJson(v)`: 입력 순서 유지, `", "` / `": "`, 한글 미이스케이프 (`app-config.js` 호환)
* `toPythonJsonSorted(v)`: 원본의 `sort_keys=True` 비교(4-1장) 및 `_bodyV` 계산용
* `sha1Hex16(text)`, `sha256Hex(bytes)`: 본문 버전 `_bodyV` 및 첨부 해시 공용

### 4-3. `db/Db.java` (SQLite 방언 격리 · 트랜잭션 헬퍼)

* 모든 SQLite 전용 문법(`SQLiteConfig` WAL/`NORMAL`/`busy_timeout=10000`, `openReadOnly`, `upsert`, `columns`, `limitClause`, `orderNoCase`)은 `Db` 클래스 한 곳에만 둔다.
* `inWriteTransaction` 은 쓰기 전용 풀(IMMEDIATE), `inReadSnapshot` 은 읽기 풀을 쓴다 (3-1장).
* `inWriteTransaction`, `inReadSnapshot`, `executeUpdate`, `queryScalar` 헬퍼를 통해 `PreparedStatement`/`ResultSet` 자원 누수와 반복 코드를 제거한다.

### 4-4. `web/HttpResponses.java` (HTTP 요청·응답 공통)

* `readJsonBody` (15MB 초과 413, 잘못된 JSON 400), `writeJson` (UTF-8, `Cache-Control: no-store`, 4,096B 초과 gzip), 표준 오류 JSON 생성을 한 곳에 모아 `ApiController`, `StaticFiles`, `ErrorHandler`, `WebFilter` 간 중복을 제거한다.
* 스택트레이스 문자열화(`ServerLog.stackTrace`)와 근본 예외 탐색(`rootCause`)도 공통 유틸 1곳만 사용한다.

---

## 5. 코드 품질 게이트 (개발·리뷰 체크리스트)

* \[ \] **잠금·I/O 경계:** `WRITE_LOCK` → DB 트랜잭션 → 감사 락 순서 준수, 잠금 안의 외부 네트워크·장시간 파일 작업 금지
* \[ \] **쓰기 트랜잭션:** 모든 쓰기는 쓰기 전용 풀(IMMEDIATE) 사용, 「저장 중 조회」 · 「저장 중 저장」 시험 통과
* \[ \] **저장 순서:** 설계서 6-2장의 검사 순서 · 거절 방식 유지
* \[ \] **비교 · 변환:** `==` 와 `dumps` 비교, `str(v or "")` 와 `str(v)` 를 원본대로 구분
* \[ \] **불변·복사:** 캐시·공유 객체는 고칠 부분만 복사한 뒤 수정, 요청 자료는 저장 한 번에 한 번만 복사, 규칙 함수의 반환값 사용
* \[ \] **식별자·격리:** `projectId` 대소문자 보존, 멤버 ID 는 원래 글자로 저장, `SharedJson.buildDatasetKey` 경유(기본 프로젝트는 키 그대로)
* \[ \] **보안·로깅:** 비밀번호/토큰/헤더 마스킹, 응답에 서버 경로 없음, 오류 응답 계약(`authRequired`, `code`, `conflicts`, `locked`) 유지
* \[ \] **진입점 제약:** `Launcher`는 순수 `java.*` import만 사용
* \[ \] **크기 제한:** 클래스 **800줄** 이하, 메서드 **150줄** 이하
* \[ \] **숨김·예외·경고:** `// TODO` 0건, 빈 `catch` 금지(연결 닫기 · 임시 파일 지우기처럼 실패해도 할 일이 없는 곳만 그 줄에 이유를 적고 허용), `@SuppressWarnings("unchecked")`는 공통 경계 내부로만 제한
* \[ \] **언어·하드코딩:** 주석은 한국어(이유만), 로그·콘솔은 영어, 화면 메시지는 원본 한국어; 역할·데이터셋 하드코딩 금지
* \[ \] **단위 시험:** JUnit 5 시험은 `SharedJson.loadFromMaps` 또는 `@TempDir`만 사용해 실제 `webapp/` 무수정 유지

---

## 6. 적용 순서 (이름 정비와 기능 개발을 섞지 않음)

1. 1단계 재검증 결과의 「가」 2건(시험 자료의 `TB_WBS_BODY`, 쓰기 전용 풀)을 먼저 고친다.
2. **이름과 공통 모듈만 이 표준에 맞춘 판(rev3)을 따로 만들어 보낸다.** 시험이 부르는 이름은 바꿔도 되지만 **시험의 기대값은 바꾸지 않는다.** 기대값을 고쳐야 통과한다면 동작이 바뀐 것이다.
   * 주의: 지금의 `Values.str(v)` 는 `0` · `false` 를 `"0"` · `"false"` 로 바꾼다. `toStringOrEmpty` 로 옮기면 빈 글이 되므로, 이름만 일괄로 바꾸지 말고 부르는 곳마다 원본을 확인한다 (4-1장).
3. rev3 확인 뒤 2단계(로그인 · 세션 · 권한 규칙)를 시작한다.

정비하면서 바꾸지 않는 것: 설계서 3-2장의 클래스 이름, 종료 코드 2 와 영어 안내 글, 로그 줄의 모양, `Launcher` 가 `lib` 를 살피는 순서, `app-config.js` 의 글자.

---

## 7. v1.2 에서 바뀐 곳

| 장 | 바뀐 내용 |
| --- | --- |
| 1 | 원본 v0.9.98 고정, 저장 순서 불변을 더함 |
| 2-1 · 2-2 · 2-3 | 짧은 이름의 예외(`rs` · `ps` · `e`), `select*` 와 `find*` 의 구분, `exists*` 추가, `validateMaxLength` → `trimAndValidateLength` |
| 3-1 | 잠금 안에서 허용하는 파일 작업을 둘로 한정, 쓰기 전용 풀(IMMEDIATE) 추가 |
| 3-2 | 언제나 전체 `deepCopy` → 고칠 부분만 · 요청 자료는 한 번만, 반환값 사용 |
| 3-3 | 소문자 멤버 ID 는 비교용으로만, 기본 프로젝트는 키 그대로 |
| 3-4 | 서버 경로 금지는 브라우저 응답에만 |
| 4-1 · 4-2 | 비교 두 가지와 글자 변환 두 가지를 구분, 빈칸 지우기를 파이썬과 맞춤, `substring` 금지는 사용자가 적은 글에만 |
| 4-3 | 읽기 · 쓰기 풀 구분 |
| 5 | 위 내용을 점검표에 반영, 빈 `catch` 의 예외 |
| 6 | 적용 순서 (새 장). 이름 정비는 2단계와 따로 |

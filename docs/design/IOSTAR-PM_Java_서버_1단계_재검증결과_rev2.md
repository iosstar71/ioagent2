# IOSTAR-PM Workgroup Java 서버 — 1단계 재검증 결과 (rev2, 전달용)

받은 rev2 소스를 Linux · JDK 21 에서 빌드하고, 원본 파이썬 0.9.98 서버와 나란히 켜서 1차와 같은 비교를 다시 돌렸다.

**판정: 서버 동작은 합격에 가깝다. 아래 「가」 두 가지를 고치고 Windows 에서 켜 본 기록이 오면 1단계를 마친다. 2단계는 지금 시작해도 된다.**
1차에서 지적한 7건 가운데 6건과 `lib/VERSION` 은 실제로 돌려 고쳐진 것을 확인했다. 남은 하나(`run_server.bat`)는 소스로는 맞지만 Windows 에서 켜 보지 못했다.

## 가. 고칠 것 (두 가지)

1. **받은 그대로는 빌드가 끝나지 않음** — `mvn clean package` 가 시험 12건 중 1건 오류로 멈추고 jar 가 만들어지지 않는다.
   - `Phase1VerificationTest.rejectedDbUntouchedMissingPartRejectedAndSecondAdminAdded` → `no such table: TB_WBS_BODY`
   - 서버 코드가 아니라 **시험 자료의 잘못**이다. 실제 0.9.98 DB 에는 `TB_WBS_BODY` 표가 늘 있는데 `createMinimal0998Db` 가 만들지 않는다.
   - 고치기: `createMinimal0998Db` 에 아래 한 줄을 더한다. 더해서 돌려 보니 12건 모두 통과했다.
     `st.execute("CREATE TABLE TB_WBS_BODY (DATA_KEY TEXT NOT NULL, ROW_ID TEXT NOT NULL, BODY_JSON TEXT, PRIMARY KEY (DATA_KEY, ROW_ID))");`
2. **DB 가 잠깐 잠겨 있으면 기다리지 않고 바로 실패함** — `Db.openPool` (1차 때 못 찾은 것)
   - `busy_timeout=10000` 은 들어갔지만, `setAutoCommit(false)` 뒤에 **읽고 나서 쓰면** SQLite 는 기다리지 않고 `SQLITE_BUSY` 를 낸다.
   - 실측: 다른 프로그램이 DB 를 6초 쓰는 동안 켜면(`second_admin` 표시가 없는 DB) 파이썬은 기다렸다가 정상으로 켜지고, Java 는 1.5초 만에 코드 2 로 끝난다.
   - 고치기: **쓰기 전용 연결 풀을 하나 더 둔다.** 만드는 방법은 지금 풀과 같고 아래 한 줄만 더한다(연결 수 1~2). `initSchema` 와 앞으로의 모든 저장은 이 풀에서 연결을 받는다.
     `sqCfg.setTransactionMode(SQLiteConfig.TransactionMode.IMMEDIATE);`
   - 재 본 결과: 쓰는 동안에도 조회는 2ms 에 되고, 두 번째 저장은 앞 저장이 끝날 때까지(3초) 기다렸다가 성공했다.
   - **안 되는 방법 두 가지**(재 보고 확인): ① 지금 풀 하나에 이 줄을 걸면 `setAutoCommit(false)` 만 불러도 쓰기 잠금을 잡아, 저장 중에 `connectReadSnapshot()` 의 조회가 실패한다. ② 연결마다 `SQLiteConnection.setCurrentTransactionMode(IMMEDIATE)` 를 부르는 것은 효과가 없다.
   - 3단계의 저장은 모두 「읽고 → 비교하고 → 쓰기」라 이것이 없으면 저장이 실패한다. 두 경우(저장 중 조회 · 저장 중 저장)를 시험으로 더한다.

## 나. 1차 지적의 확인 결과

| 항목 | 결과 | 확인한 방법 |
|---|---|---|
| 1. `run_server.bat` | **Windows 확인 남음** | 소스로는 맞음(`call`, `goto`, `Launcher`). 켜 보지 못함 |
| 2. DB 연결 설정 3개 | 고쳐짐 | 단위 시험 통과. 위 가-2 를 보탤 것 |
| 3. 글자 `null` 허용 | 고쳐짐 | `null` 은 켜짐, 목록이 든 예전 DB 는 코드 2 |
| 4. 거부한 DB 를 건드리지 않음 | 고쳐짐 | DB 파일의 내용이 그대로. `TB_WBS_PART` 없음 · 깨진 파일도 안내 + 코드 2, `admin2` 만들어짐 |
| 5. 끄고 바로 켜기 | 고쳐짐 | 바로 켜짐. 두 번째 서버는 안내 + 코드 2 |
| 6. 화면 파일 304 | 고쳐짐 | 크롬에서 새로 고치면 응답 175개 중 171개가 304 |
| 7. 로그 | 고쳐짐 | 끊긴 접속 · `PUT` · `DELETE` · `/foo` 에 ERROR 없음, 501 · 404 |
| `lib/VERSION` | 고쳐짐 | `lib` 없음 · `VERSION` 없음 · 예전 번호 · jar 하나 빠짐 · 예전 jar 남음 → 모두 안내 + 코드 2, 정상이면 켜짐 |
| 작은 것 | 고쳐짐 | 모르는 옵션 코드 2, `X-Forwarded-For` 의 이름은 무시 |

그 밖에 다시 확인해 이상 없던 것: `StartupTest` 통과 · 크롬 첫 화면 · 한글과 빈칸이 든 폴더 · 40곳 1,600번 요청 오류 0 · HTTPS ·
강제로 끈 뒤 남은 WAL 자료를 그대로 이어 읽음 · 처음 만드는 도중에 꺼도 다시 켜면 정상 · 파이썬과 DB 를 서로 엶 · 배포 3종.

## 다. 적어 둘 것 (고치지 않아도 됨)

- 거부한 DB 가 WAL 방식이면 옆에 빈 `-wal` · `-shm` 파일이 남는다. DB 내용은 그대로이고 파이썬으로 열면 정리된다.
- `initial_data.json` 의 회의 · 주간보고 본문 나누기와 미러 표 채우기는 예정대로 3단계에서 한다(지금도 원본과 다름).
- PORTING_NOTES 5장의 Windows 확인 명령 `run_server.bat 2 & echo ERRORLEVEL=%ERRORLEVEL%` 는 한 줄이라 실행 전 값을 보인다. 두 줄로 나눠 `call run_server.bat 2` 다음 줄에서 `echo %ERRORLEVEL%` 로 본다.

## 라. 1단계를 마치려면 보낼 것

1. 가-1 · 가-2 를 고친 소스와 `mvn clean package` 의 끝부분(시험 14건 이상 통과)
2. Windows 에서 `run_server.bat` 로 켠 화면, 같은 포트로 한 번 더 켰을 때의 안내와 종료 코드 2, 빈칸 · 괄호가 든 폴더에서 켠 결과

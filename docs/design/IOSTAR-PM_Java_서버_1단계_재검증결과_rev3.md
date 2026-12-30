# IOSTAR-PM Workgroup Java 서버 — 1단계 재검증 결과 (rev3, 전달용)

받은 rev3 소스를 Linux · JDK 21 에서 빌드하고, 원본 파이썬 0.9.98 서버와 나란히 켜서 rev2 와 같은 비교를 다시 돌렸다. 새로 만든 공통 모듈은 파이썬과 같은 값을 넣어 결과를 맞대 보았다.

**판정: Linux 기준으로 1단계 합격. rev2 에서 남긴 두 가지가 모두 고쳐졌다. 1단계를 마치는 데 남은 것은 Windows 에서 켜 본 기록 하나다. 2단계를 시작해도 된다.**
아래 「가」는 1단계 동작에는 영향이 없지만 2 · 3단계가 그대로 쓰는 부분이라, **2단계 규칙을 짜기 전에** 먼저 고친다.

## 가. 2단계 규칙을 짜기 전에 고칠 것 (공통 모듈 4건)

1. **소수의 글자 모양이 파이썬과 다름** — `JsonUtil.formatNumber`, `Values.toPythonString` · `trim` 의 숫자
   - 0.001 보다 작거나 1,000만 이상인 소수에서 다르다: `0.0001` → Java `1.0E-4`, 파이썬 `0.0001` · `12345678.9` → `1.23456789E7`.
   - 영향: `_bodyV`(본문 표식)와 변경 비교에 쓰는 글자가 파이썬과 달라진다. 두 함수는 주석에 「파이썬과 동일한 출력」이라고 되어 있다.
   - 고치기: 아래 함수를 두 곳에서 함께 쓴다. 무작위 값 약 20만 개를 파이썬 `repr` 과 비교해, 실제로 쓰일 일이 없는 가장 작은 수(`5e-324`) 하나만 달랐다.
     ```java
     static String formatDouble(double value) {
         if (value == 0.0d) return (1.0d / value < 0) ? "-0.0" : "0.0";
         BigDecimal decimal = new BigDecimal(Double.toString(value)).stripTrailingZeros();
         int exponent = decimal.precision() - decimal.scale() - 1;
         if (exponent >= -4 && exponent < 16) {
             String text = decimal.toPlainString();
             return text.indexOf('.') < 0 ? text + ".0" : text;
         }
         String digits = decimal.unscaledValue().abs().toString();
         String mantissa = digits.length() == 1 ? digits : digits.charAt(0) + "." + digits.substring(1);
         return (value < 0 ? "-" : "") + mantissa + "e" + (exponent < 0 ? "-" : "+")
                 + String.format("%02d", Math.abs(exponent));
     }
     ```
2. **`Values.toDoubleOrZero` 가 위의 소수를 0 으로 바꿈** — `0.0001` 도 `12345678.9` 도 `0.0` 이 된다(파이썬은 그 값 그대로). 3단계의 미러 표에 틀린 숫자가 들어간다. 1번을 고치면 함께 풀린다.
3. **`Values.trim` · `toInt` · `pyEquals` 의 숫자 · 참거짓**

   | 함수 | 값 | 파이썬 | Java |
   |---|---|---|---|
   | `trim` (`str(v or "").strip()` 과 같다고 적힘) | `0` · `false` · `[]` · `{}` | `""` | `"0"` · `"false"` · `"[]"` · `"{}"` |
   | `trim` | `true` | `"True"` | `"true"` |
   | `toInt` | `true` · `false` | `1` · `0` | 기본값 |
   | `toInt` | `"1d"` · `"1f"` | 기본값 | `1` |
   | `pyEquals` | `1` 과 `true`, `0` 과 `false` | 같음 | 다름 |

   - `trim` 은 `toStringOrEmpty(value)` 를 거친 뒤 앞뒤 빈칸을 지우면 맞는다. `trimAndValidateLength` 도 이것을 쓰므로 함께 맞는다.
   - 원본에는 `str(v).strip()` 처럼 `or ""` 가 없는 곳도 있다(예: `req.get("empNo", "")`). 옮길 때 그 줄의 모양을 보고 고른다.
4. **`Db.inWriteTransaction` 안에서 또 부르면 10초 멈춘 뒤 실패함**
   - `WRITE_LOCK` 은 같은 스레드가 다시 들어갈 수 있어서, 안쪽 호출이 연결을 하나 더 받아 **자기 자신의 잠금**을 기다린다. 실측 10.0초 뒤 `SQLITE_BUSY`.
   - 지금은 겹쳐 부르는 곳이 없다. 3단계에서 저장 → 이력 → 미러처럼 나뉘면 생기기 쉽다.
   - 고치기: 트랜잭션 안인지 스레드마다 표시(`ThreadLocal<Boolean>`)해 두고, 겹쳐 부르면 **기다리지 말고 바로** `IllegalStateException` 을 던진다. 안쪽 함수에는 `Connection` 을 넘긴다.
     `WRITE_LOCK.isHeldByCurrentThread()` 로 판단하면 안 된다 — `initSchema` 가 잠금을 쥔 채 정상으로 부른다.

네 가지 모두 위 표의 값으로 단위 시험을 더한다.

## 나. rev2 지적의 확인 결과

| 항목 | 결과 | 확인한 방법 |
|---|---|---|
| 가-1. 빌드가 멈춤 | 고쳐짐 | 받은 그대로 `mvn clean package` 성공, 시험 17건 통과 |
| 가-2. DB 가 잠기면 바로 실패 | 고쳐짐 | 다른 프로그램이 6초 쓰는 동안 켜도 기다렸다가 정상으로 켜짐(파이썬과 같음). 20곳에서 읽고 쓰기 400번 + 조회 400번 → 오류 0, 마지막 값 400 |
| 이름 정비 (표준 v1.3) | 이상 없음 | 짧은 이름 · 예전 이름이 남아 있지 않음. API 응답 · DB · 종료 코드 · 로그가 rev2 와 같음 |
| `run_server.bat` | **Windows 확인 남음** | 소스로는 맞음 |

다시 확인해 이상 없던 것: 첫 화면(크롬) · 새로 고침 304 · 한글과 빈칸이 든 폴더 · HTTPS · 40곳 1,600번 요청 오류 0 · 예전 DB 와 깨진 DB 거부(내용 그대로) ·
강제로 끈 뒤 이어 읽기 · `lib` 검사 6가지 · 두 번 켜기 · 파이썬과 DB 를 서로 엶 · 원본 `StartupTest` · 배포 3종.

바로잡음: rev2 문서가 알려 준 `TB_WBS_BODY` 의 칸(`BODY_JSON`)은 잘못 적은 것이다. 원본은 `JSON_TEXT` · `UPDATED_AT` 이고, **rev3 의 시험 자료가 맞다.** 그대로 둔다.

## 다. 화면 파일 0.9.99

- 화면 파일을 Workgroup 0.9.99(2026-12-30 다시 만든 것)로 바꿔 배포본을 만들고 켜 보았다. 정상이고 버전도 0.9.99 로 나온다. **서버 코드는 바꿀 것이 없다.**
- 0.9.99 에서 계획 진척률 · 지연 판정이 바뀌었지만 화면이 계산한다. 서버에 이 계산을 만들지 않는다.
- 다음 소스부터 0.9.99 화면 파일을 기준으로 한다. 예전 DB 안내의 「0.9.98」은 DB 모양이 그대로라 고치지 않아도 된다.

## 라. 다음에 보낼 것

1. **Windows 확인** (1단계를 마치는 조건): `run_server.bat` 로 켠 화면, 같은 포트로 한 번 더 켰을 때의 안내와 종료 코드 2, 빈칸 · 괄호가 든 폴더에서 켠 결과
2. 「가」 4건과 단위 시험, 그리고 2단계(권한 · 승인 · 이력 · 행 표시 규칙)와 공통 시험 사례(`shared_rules_cases.json`) 전부 통과한 기록

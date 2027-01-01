# 제품군 공통 라이브러리 (계산 · 유틸) — 계획

- **상태**: 방향 확정, **착수는 Workgroup 이 안정된 뒤** (2027-01-01 사용자)
- **목적**: PM Hub · Bridge · Cost · Prism 이 따로 가진 **계산 · 유틸 코드**를 한 곳에서 관리. UI 모듈은 그다음
- **알릴 때**: Cost 나 Bridge 를 수정하게 되면 먼저 사용자에게 이 계획을 알림 (두 저장소의 `CLAUDE.md` 에도 적음, 2027-01-01 — 브랜치 `claude/clever-albattani-m4tfom`)

## 1. 지금 상태 (2027-01-01 조사 — PM Hub 0.12.1 ↔ Bridge 0.1.9(SimpleL 0.9.99 에 맞춘 판))

| | 같은 이름의 항목 | 코드가 다름 |
|---|---|---|
| 날짜 `day-util.js` | 19 | 5 |
| 숫자 `num-util.js` | 2 | 0 |
| 건수 · 판정 `metrics.js` | 82 | 20 |
| 진척률 `progress.js` + `wbs-engine.js` | 61 | 16 |
| 합 (PM Hub ↔ Bridge) | **164** | **41** |

- 글자로만 견준 것 — 코드가 다르다고 결과가 꼭 다른 것은 아님. 다른 것에 `weightedProgress` · `projectTotals` · `rollup` · `rootShares` · `reqStats` · `vocStats` · `defectStats` · `delivStats` 가 있음
- Bridge 에 없는 것: 일정 없는 Task 제외(`planned` · `tasksOf`), `curve` · `leafProgress` · `week-actual.js`, `text-util`
- Prism 은 Cost 의 계산 파일을 고치지 않고 `prism/vendor/cost/` 에 그대로 둠 (8개 모두 같음) → **이 방식을 따름**
- Cost 는 자기 유틸 `static/js/common/util.js` (`PC.num` · `isBlank` · `pyRound` · `monthRange`). `isBlank` 는 공백만 있는 글자도 빈칸으로 봄 (PM Hub `TextUtil.isBlank` 는 아님) → 그대로 바꾸면 금액이 달라질 수 있음

## 2. 묶음

| 묶음 | 내용 | 쓰는 곳 |
|---|---|---|
| 유틸 | 날짜 · 숫자 · 글자 | 모든 제품 |
| PM 계산 | 진척률 · 건수 · 주별 실적 | PM Hub · Bridge |
| 원가 계산 | 금액 · 단가 · MM 배분 | Cost · Prism (이미 같은 파일) |

PM 계산과 원가 계산은 섞지 않음. 저장소를 따로 만드는 것은 두 제품 이상이 실제로 쓰기 시작할 때 다시 봄.

## 3. 순서

1. **PM Hub**: 계산 파일이 직접 읽는 것(`projectConfig` · `wbsData` · `WeekView` · `WbsRef` · `WbsWeight` · `Baseline` · `RowRules` · `ServerRules`, 유틸은 `projectConfig` · `AppStore` · `APP_CONFIG` · `WBSEngine`)을 **인자로 넘겨받게** 바꿈. 수식 · 결과는 그대로. 라이브러리에서 업무 코드를 부르면 구조 검사 실패
2. **공통 시험**: 자료 + 정답을 라이브러리에 함께 둠 (지금의 `shared_rules_cases.json` · 계산 정답표를 넓힘). Python · Java 서버도 겹치는 규칙은 같은 정답으로
3. **Bridge**: 버전 번호와 함께 그대로 복사, 안에서 고치면 검사 실패. 숫자가 달라지는 항목을 먼저 목록으로 사용자에게 보임. Bridge 세션에서
4. **Cost**: 유틸만. 바꾸기 전후 금액을 견주며 (`make_golden.js`)
5. **UI**: 얽힘이 적은 것부터 — 아이콘 · 열 너비 · 차트 색 · 엑셀 압축 → 목록 엔진 · 표 선택 · 알림 창. 탭 · 테마 · 메뉴 틀 · 상세 패널 · 버튼 이벤트는 공통 부분을 떼어 낸 뒤. Cost 는 색 · 아이콘만 (화면 그리는 방식과 표 모듈이 다름)

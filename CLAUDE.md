# IOSTAR-Lens (로컬판) — 작업 규칙

브랜치 `iostar-lens` (저장소 ioagent2). 사용자와는 **한국어**, 커밋 메시지 · 도구 콘솔 출력은 영어.
설계는 `docs/DESIGN.md` — 결정이 생기면 그 문서도 고친다.

## 사용자가 정한 것 (다시 묻지 않기)
- PM Hub SimpleL 과 같은 방식: 폐쇄망 · 서버/포트 없음 · file:// 로 열기 · 외부 CDN 없음(라이브러리는 `vendor/`)
- 원천: CSV · xlsx 를 사용자가 골라 PC 안에서만 읽음 (업로드 · 복붙 아님)
- 읽을 수 없는 파일은 `읽을 수 없는 파일입니다. 원본 파일을 확인해 주세요.` 만 (원인 추정 · 보호 해제 없음). 내용 오류는 열 · 행 단위로 구체적으로
- 저장 IndexedDB(열 단위 · 코드화), 공유 · 백업은 앱이 만든 JSON
- 분석: 자체 열 단위 집계 엔진(Web Worker) + Apache ECharts. 목표 50만 행 × 20열
- **특정 자료 전용이 아님 (2026-12)**: 설비 상태 · 24시간 분석은 예시 중 하나. 메타정보(열 의미) + 분석 등록부로 다양한 자료를 같은 화면에서
- **로그인 없음 (2026-12)**
- **여러 표 조합도 메타정보로 (2026-12)**: 기준 표(설비 마스터 · 상태코드 등)는 따로 정의해 올리고, 실적 · 이력 표와의 관계를 "자료 모델"로 정의 — 특정 표를 코드에 넣지 않음 (`docs/DESIGN.md` 9)
- OLAP(다차원 분석) — 자료 모델 위에서 (자료 설정 › 자료 모델 · 다차원 분석). **조합이 너무 크면 경고하고 조합하지 않음** (2026-12, `Model.LIMITS`)
- **테마는 분석용 2가지 (2026-12)**: 밝음(기본) · 어두움. 화면 틀은 무채색, 색은 자료에만. 분류 색 8개 순서 고정(색각 이상 검증), 9번째부터 "기타" 회색, 축은 하나
- 화면 규칙은 SimpleL 과 같게: alert/confirm 대신 앱 안 창 · 알림 한 번에 하나 · 글자 크기 4단계(16 · 13 · 12 · 11, 단추 11) + 배율 · 인라인 style/onclick 금지(`data-act`) · 한국어 UI

## 버전 · 배포
- 버전 · 이름은 `conf/app.ini` 한 곳 → `python tools/app_config.py` (화면 설정 `js/config/app-config.js` + README · manual.html · RELEASE_NOTES.md 머리). 어긋나면 단위 시험 실패
- 올리는 규칙(SimpleL 과 같음): 양식 · 작은 수정 Z, 큰 기능 묶음 Y. 바뀐 점은 `RELEASE_NOTES.md`
- 배포 zip: `python tools/make_release.py <폴더>` → `IOSTAR-Lens-Local_v<버전>.zip` (안쪽 이름 영문만 — 한글 이름은 Windows 기본 압축 풀기가 깨짐)
- 매뉴얼 `manual.html` (그림 `img/manual/`) — 화면을 바꾸면 해당 절도 고침

## 보안 · 라이선스 (`docs/SECURITY.md`)
- 화면에 자료를 넣을 때는 반드시 `LensUi.esc`, 내려받는 CSV 는 `this.csvOf`(수식 주입 막기)로만. 외부 통신 · eval 금지
- 라이브러리를 올리면 LICENSE · NOTICE · THIRD_PARTY_NOTICES · SECURITY.md 지문을 함께 고침

## 코드 규칙
- `js/core/*` 는 공장 함수 모양 — 화면 · Worker · node 시험 공용. DOM 을 쓰지 않는다
- 계산(집계 · 구간 규칙)은 core 에만, 고치면 `node tools/tests/unit/run_unit.js` + 시험 항목 추가
- 새 그래프 · 분석 = `js/app/analyses.js` 의 `LIST` 에 항목 하나 (화면 코드 고치지 않음)
- 표 조합 = `js/core/model.js` (관계 · 가상 열 · 한도), OLAP 계산 = `js/core/olap.js` (계산식 · 행 · 열 다단계 큐브) — 화면은 `page-model.js` · `page-olap.js`
- **화면 이름 · 메뉴는 `js/app/screens.js` 한 곳** (2026-12 사용자: "다른 명칭과 이질감 없게, 누더기 소스 안 되게"). 안내 문장에 "N번 탭"을 쓰지 말고 `LensScreens.ref(id)` / `data-screen-ref`.
  탭 = 분석 화면(내 자료 · 다차원 분석 · 그래프 · 상태 구간), 자료 설정 ▾, ⚙ 환경설정 ▾. 첫 화면 = 내 자료 (DESIGN 13장)
- 앱 안의 낱말: 파일을 "올리기"가 아니라 **"읽기"** (서버로 보내지 않음), 저장 = "이 PC 에 저장", 자료 = 표 · 자료 모델, 지금 자료 = 분석 화면이 보는 것
- **OLAP 화면은 끌어 놓기 (2026-12 사용자, 파일럿 방식)**: 필터 · 열 · 행 영역, 열도 여러 단계, 셀 두 번 = 상세. 끌기 외에 누르기 메뉴 · 체크로도 넣을 수 있게 유지. 자료가 `olapAutoRows` 를 넘으면 자동 집계 안 함 → [집계] 안내 (2026-12 사용자)
- **한도는 한 곳** `js/core/limits.js` (환경설정 › 한도 · 측정 · PC 정보 에서 보고 바꿈) — 화면 · 엔진에 숫자 한도를 새로 쓰지 말고 여기에 더하고, 걸리면 `LensPage.limitHit(key, 내용)`
- 상태 구간: 하루 시작 시각(`intervals.dayStart`) · 거르기(항목에 딸린 열 값) — 사용자 요청 2026-12
- **서버판 자리 (구조만, 2026-12)**: 저장은 늘 `LensStore`(창구)로 — IndexedDB 를 직접 부르지 않음. 새 원천은 엔진 `SOURCES` 에 항목 하나. API 약속 `docs/SERVER_API.md`
- 저장된 표 id = `ds_<메타정보 id>` (같은 메타정보로 다시 저장하면 바뀜, 자료 모델은 메타정보 id 로 표를 찾음)
- 시험: 작은 수정 → 단위 시험, 화면 동작 → `node tools/tests/e2e/run_e2e.js` (약 30초, 실패 0 이 기준), 속도 → `--perf`

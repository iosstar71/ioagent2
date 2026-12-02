# IOSTAR-Lens 로컬판 — 보안 · 라이선스 점검 (회사 PC 사용 기준)

대상: IOSTAR-Lens 로컬판 v0.5.1 (`conf/app.ini`). 점검일 2026-12. 버전을 올리며 바뀐 내용이 있으면 이 문서도 고친다.

## 1. 동작 방식 요약

| 항목 | 내용 |
|---|---|
| 실행 | `index.html` 을 Chrome · Edge 로 파일로 엶 (file://). 설치 · 관리자 권한 불필요 |
| 서버 · 포트 | 없음 (열지 않음, 듣지 않음) |
| 외부 통신 | 없음 — 외부 CDN · 분석 도구 · 업데이트 확인 없음 (아래 3-1) |
| 로그인 | 없음 (회사 PC 계정으로 보호) |
| 읽는 파일 | 사용자가 파일 고르기 창에서 고른 CSV · 엑셀 · 앱 JSON 만 |
| 저장 | 이 PC · 이 브라우저 프로필의 IndexedDB(`iostar-lens`), 화면 설정은 localStorage(`IOSTAR_LENS_UI`) |
| 쓰는 파일 | 사용자가 누른 내려받기만 (CSV · JSON · 시험 자료) |

## 2. 라이선스

| 구성 | 라이선스 | 회사 내부 사용 | 의무 · 조치 |
|---|---|---|---|
| Lens 본체 (`index.html`, `manual.html`, `js/`, `css/`) | 이번에 새로 작성 — 외부 코드 복사 없음 | 가능 | 내부 사용 고지 `legal/LICENSE_ko.txt` (초안 — 법무 검토 후 확정) |
| Apache ECharts 6.1.0 (`vendor/echarts/`) | Apache License 2.0 (+ 포함된 ZRender · d3 일부 BSD-3-Clause) | 가능 (상업 · 내부 모두) | `LICENSE` · `NOTICE` 원문 동봉 ✔, 수정 없이 포함 ✔ |
| Pretendard 글꼴 1.3.9 (`fonts/`) | SIL Open Font License 1.1 | 가능 | 라이선스 원문 동봉 ✔, 글꼴 단독 판매 금지, 수정 없이 포함 ✔ |
| 엑셀 파일 형식 | 공개 국제표준 ECMA-376 / ISO/IEC 29500 | 가능 | 없음 ("Excel" 상표 문구 고지 ✔) |
| Playwright (시험 도구) | Apache License 2.0 | — | 배포 zip 에 들어가지 않음 |
| 샘플 자료 | 프로그램이 만든 가상 자료 | 가능 | 없음 |

오픈소스 고지: `THIRD_PARTY_NOTICES.txt` (배포 zip 에 포함).

## 3. 보안 점검 결과

### 3-1. 외부 통신
- 코드 전체에서 통신 코드를 찾음: 서버판 연결 틀 2곳(`SOURCES.remote`, `LensServerBackend`)뿐이고 로컬판 화면에서는 부르지 않음 (서버 주소 · 원천을 정해야만 동작, `docs/SERVER_API.md`)
- ECharts 6.1.0 에도 통신 코드(fetch · XMLHttpRequest · sendBeacon) 없음

### 3-2. 동적 코드 실행
- Lens 코드: `eval` · `new Function` 없음. 계산 측정값 식은 자체 해석기(`js/core/olap.js`)로 읽음
- 엔진 Web Worker 는 이미 읽힌 Lens 코드(함수)를 Blob 으로 묶어 띄움 — 외부 코드를 받지 않음 (file:// 에서 Worker 파일을 직접 열 수 없어서)
- ECharts: `new Function` 1곳 — 지도 자료를 문자열로 줄 때 `JSON.parse` 가 없는 브라우저용 예비 경로. Lens 는 지도를 쓰지 않아 실행되지 않음

### 3-3. 자료 안의 악성 내용 (스크립트 주입)
- 화면에 넣는 모든 글자는 이스케이프(`LensUi.esc`), 그래프 글자는 캔버스로 그림
- 시험: 파일 이름 · 열 이름 · 값에 `<img onerror>` · `<svg onload>` · `<script>` 를 넣은 CSV 로 읽기 결과 · 메타정보 · 그래프(도움말 풍선) · OLAP 를 돌림 → **실행된 것 없음**
- ECharts 알려진 취약점 CVE-2026-45249 (Lines 그래프 도움말 풍선 XSS, 6.1.0 미만) → **v0.5.1 에서 6.1.0 으로 올림**. Lens 는 Lines 그래프를 쓰지 않아 원래도 해당 경로는 없었음

### 3-4. 내려받는 CSV (CSV 수식 주입)
- 원본 자료의 `= + - @` 로 시작하는 글자 값이 엑셀에서 수식으로 실행되지 않도록 앞에 `'` 를 붙임 (숫자 · `-3` 같은 숫자 글자는 그대로). 모든 CSV 내려받기가 한 함수(`js/core/csv.js` `toCsv`)를 지남. 단위 · 화면 시험 있음

### 3-5. 큰 파일 · 깨진 파일
- 한도(환경설정 › 한도 · 측정 · PC 정보): 파일 하나 최대 행, 조합 메모리, OLAP 묶음 등 — 넘으면 잘라서 읽거나 하지 않고 알림
- 엑셀은 조각 단위로 풀고 읽음(파일 전체를 메모리에 올리지 않음). 엑셀이 아닌 파일 · 암호/DRM 파일 · 깨진 파일은 "읽을 수 없는 파일입니다. 원본 파일을 확인해 주세요."

### 3-6. 저장된 자료 (사용자 · 관리자 확인 사항)
- 브라우저 저장소와 JSON 백업 파일은 **암호화되지 않음** — 그 PC 의 Windows 계정으로 볼 수 있음 (엑셀 파일을 PC 에 두는 것과 같은 수준)
- 민감 자료는 회사 자료 등급 기준에 따라 다루고, 같이 쓰는 PC 에서는 7번 탭에서 저장한 자료를 지움
- 브라우저 사이트 데이터 삭제 시 저장 자료도 지워짐 → 필요한 것은 JSON 백업

## 4. 회사 PC 에서 확인할 것
- 브라우저 정책이 파일로 연 페이지 · Web Worker · IndexedDB 를 막지 않는지 → 8번 탭 [환경]: 엔진 "실행 중", IndexedDB "예"
- 배포 파일 지문 (SHA-256, v0.5.1):

```
b66b25aeb4df84e33199dc21694014d336d222cbd9deb0e5a7c14bd6aa0d0fd0  vendor/echarts/echarts.min.js   (npm echarts 6.1.0 dist, 수정 없음)
01dd73155fdfab7ce9b25224523e85a96927e21aef97f21957d41f1bfa7e3878  fonts/Pretendard-Regular.subset.woff2
4247dc5e260b92640c2cbd0e75091154647b71e1d5884116655e2903468c54cc  fonts/Pretendard-SemiBold.subset.woff2
78eb71c33101ee7d4f8d1b777d193a12d00f8a296e712a8c417cf27abe946397  fonts/Pretendard-Bold.subset.woff2
```

## 5. 다시 점검할 때
- 그래프 라이브러리를 올릴 때: npm 공식 패키지 `dist/echarts.min.js` 그대로, `LICENSE` · `NOTICE` 함께, 위 지문 · `THIRD_PARTY_NOTICES.txt` 버전 갱신, 화면 시험 전체
- 새 화면을 만들 때: `innerHTML` 에 자료를 넣으면 반드시 `LensUi.esc`, CSV 는 `this.csvOf` 로만

# IOSTAR-Lens 서버판 — 연결 구조와 API 약속 (틀)

로컬판(지금)은 서버 · 포트 없이 이 PC 에서만 동작한다. 이 문서는 나중에 **Lens 서버판**(PM Hub Workgroup 처럼 사내 서버 1대)을 만들 때
화면 코드를 바꾸지 않고 꽂을 수 있도록 **화면 쪽 연결 자리 3곳**과 **서버가 지켜야 할 API** 를 정해 둔다.
서버 코드는 아직 없다 (2026-12 사용자와 합의: 구조만).

| 자리 | 화면 · 엔진 코드 | 로컬판 | 서버판에서 |
|---|---|---|---|
| 1. 저장소 | `js/app/store.js` — `LensStore`(창구) → `LensLocalBackend` / `LensServerBackend` | IndexedDB | 메타정보 · 자료 모델 · 표를 여러 사람이 공유 |
| 2. 원천 | `js/core/engine-worker.js` — `SOURCES` (`file` / `remote`) | 파일(CSV · 엑셀) | 서버에 등록된 DB 조회 → CSV |
| 3. 계산 위치 | `js/app/engine.js` — `LensEngine.remote` | 이 PC 의 Web Worker | 자료가 DB 에 있으면 집계를 서버(DB)에서 |

현황은 화면 7번 탭 [저장소 · 원천]에 표시된다.

---

## 1. 저장소 (`LensServerBackend`)

화면은 `LensStore.listMetas()` 처럼 창구만 부른다. 서버판은 화면을 서버 주소로 열었을 때
`LensStore.use("server", { baseUrl: location.origin + "/lens" })` 로 바꾼다 (파일로 열면 늘 로컬).

모든 요청: JSON, 같은 출처 쿠키(세션) 사용, 실패는 HTTP 상태 코드(401 로그인 필요 · 403 권한 · 404 없음 · 409 충돌).

| 함수 | 요청 | 본문 / 응답 |
|---|---|---|
| `open` | `GET /api/lens/ping` | `{ ok: true, version }` |
| `listMetas` | `GET /api/lens/metas` | `[메타정보]` |
| `saveMeta` | `PUT /api/lens/metas/{id}` | 메타정보 그대로 (`docs/DESIGN.md` 2) |
| `deleteMeta` | `DELETE /api/lens/metas/{id}` | 204 |
| `listModels` · `saveModel` · `deleteModel` | `/api/lens/models[/{id}]` | 자료 모델 그대로 (`docs/DESIGN.md` 9-2) |
| `listDatasets` | `GET /api/lens/datasets` | `[{ id, name, metaId, file, rowCount, columns:[{name, role, type, kind, dict}], meta, saved }]` (열 자료 없이) |
| `saveDataset` | `PUT /api/lens/datasets/{id}` | `{ info, rowCount, rowNos, meta, columns:[{ name, role, type, kind, dict, data }] }` — `rowNos` · `data` 는 base64 (Int32 · Float64 그대로, 백업 JSON 과 같은 모양) |
| `loadDataset` | `GET /api/lens/datasets/{id}` | 위와 같은 모양 |
| `deleteDataset` | `DELETE /api/lens/datasets/{id}` | 204 |
| `usage` | `GET /api/lens/usage` | `{ usage, quota }` (없으면 null) |

- 서버는 열 자료를 **해석하지 않고 보관만** 한다 (파일 · SQLite BLOB). 해석 · 검증 · 계산은 화면 엔진이 그대로 한다
- 자료 id = `ds_<메타정보 id>` (같은 메타정보로 다시 저장하면 바뀜)
- 시험: `tools/tests/unit/run_unit.js` 의 "server backend speaks the /api/lens contract" (가짜 서버로 왕복)
- 원천 시험: `tools/tests/e2e/run_e2e.js` 의 "remote source works against a fake server" (요청을 가로챈 가짜 서버로 probe · load)

## 2. 원천 (`SOURCES.remote`)

엔진의 `probe` · `load` 는 `file`(File 객체) 또는 `source`(아래) 를 받는다. 행을 받은 뒤(메타정보 · 검증 · 열 저장)는 원천과 상관없이 같다.

```
source = { type: "remote", url: "<절대 주소>/api/lens/sources/<조회 id>/run", queryId, params: { from, to, ... }, name }
```

| 요청 | 본문 | 응답 |
|---|---|---|
| `GET /api/lens/sources` | — | `[{ id, name, params:[{ name, label, type }], columns:[머리줄] }]` 등록된 조회 목록 |
| `POST /api/lens/sources/{id}/run` | `{ queryId, params, maxRows }` | `text/csv; charset=utf-8` — 첫 줄 머리줄, 최대 `maxRows` 행 (한도 `readRows`) |

보안 규칙 (서버판에서 반드시):
- **브라우저는 SQL · DB 계정 · 접속 주소를 보내지도 받지도 않는다.** 조회문 · 계정은 서버 설정 파일에만, 조회는 id 로만 실행
- DB 계정은 **읽기 전용**, 조회문은 관리자가 등록 · 승인, 조건(params)은 자리표시자 바인딩만 (문자열 이어 붙이기 금지)
- 행 수는 서버가 `maxRows` 로 자름 → 넘으면 응답 머리 `X-Lens-Truncated: 1` 과 `Access-Control-Expose-Headers: X-Lens-Truncated`
  (이 머리를 함께 주지 않으면 브라우저가 화면에 감춤 — 시험에서 확인함)
- Worker 는 Blob 주소에서 돌므로 상대 주소를 못 푼다 → 화면이 **절대 주소** 를 넘김

## 3. 계산 위치 (`LensEngine.remote`)

`LensEngine.call(명령, 인자)` 하나가 모든 계산의 입구다. 서버판에서 자료가 DB 에만 있고 한도(행 수)를 넘으면
`LensEngine.remote = { handles(cmd, args), call(cmd, args) }` 를 끼워 `pivot` · `olap` · `histogram` 같은 집계 명령을
`POST /api/lens/engine/{cmd}` 로 보내고, 서버는 같은 결과 모양(`docs/DESIGN.md` · `js/core/aggregate.js` 의 반환값)으로 돌려준다.
로컬판은 `remote = null` (모두 이 PC 에서).

## 4. 서버판을 만들 때 (참고)

- 시작점: PM Hub Workgroup 서버(`workgroup/server/` — 세션 · 보안 · 로그 · 설정 app.ini)에서 **필요한 모듈만** 가져온다.
  WBS · 주간보고 · 체크아웃 잠금 · 감사 항목은 PM 전용이라 가져오지 않는다
- 화면: 서버 주소로 열리면 `LensStore.use("server", …)`, 7번 탭에서 원천 종류에 "DB 조회"가 나타남, 1번 탭 원천 고르기에 등록된 조회 목록
- 환경 · 승인이 큰 일: 폐쇄망 서버의 Python, DB 드라이버(Oracle · MSSQL — ODBC 등), 읽기 전용 계정, 조회문 등록 절차, 보안 점검

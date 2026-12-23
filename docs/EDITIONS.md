# 판(Standalone · Workgroup) 한 코드 구조

| 위치 | 내용 | 어느 판 |
|---|---|---|
| `index.html` · `manual.html` · `static/` | 화면 코드 한 벌 | 두 판 (Workgroup 은 `manual.html` 을 따로 씀) |
| `index.html` 의 `<!--#sa--> … <!--#/sa-->` | 📦 마스터 파일, 멤버 선택 화면, 샘플 프로젝트 등 | Standalone 에만 |
| `index.html` 의 `<template data-edition="workgroup"> … </template>` | 로그인 · 계정 등록, 채팅, 첨부, 잠금 표시, Workgroup 전용 스크립트 | Workgroup 에만 |
| `conf/app.ini` · `tools/` · `tools/tests/` | Standalone 설정 · 도구 · 시험 | Standalone |
| `workgroup/` | 서버(`server/`, `wbs_db_server.py`), 설정(`conf/app.ini`), 도구 · 시험(`tools/`), 배포 문서 | Workgroup |
| `workgroup/webapp/` | Workgroup 전용 화면 파일(채팅 · 잠금 · 첨부 · 도움말 보기 · 기능 켜고 끄기), 생성 파일(법적 고지 · 처음 자료), `workgroup.css`, localStorage `AppStore` | Workgroup |
| `workgroup/webapp/static/js/core/auth-server.js` · `server-watch.js` · `system-backup-server.js` | Workgroup 만의 기능 (회사 공통 로그인 · 가입 · 암호 스스로 초기화, 새 버전 알림 · 서버 연결 확인, 서버 전체 백업) — 공통 코드에 없는 이름만 더함 | Workgroup |

## 배포 · 시험
- Standalone: `python tools/make_release.py <폴더>` (index.html 을 Standalone 에 맞게 바꿔 담음), 시험 `node tools/tests/e2e/run_e2e.js`
- Workgroup: `python tools/edition.py assemble workgroup <폴더>` 로 예전 Workgroup 저장소와 같은 모양을 만든 뒤, 그 폴더에서
  `python tools/tests/test_server_api.py` · `node tools/tests/e2e/run_e2e.js` · `python tools/make_release.py <출력 폴더>`

## 고칠 때
- **덮어쓰기 파일은 없다** (0.9.34 — `workgroup/webapp/static/js/overrides/` 가 생기면 구조 검사 실패). Workgroup 만의 기능은 공통 코드에 없는 이름만 더하는 파일로.
- 같은 기능이 판마다 다르게 동작하면:
  - 저장소가 할 수 있는 일 — `SyncManager.backend()` 의 표시(`inBrowser` 자료가 이 브라우저에 · `files` 작업 폴더 · 파일 기능 · `quietSave` 묻지 않고 기록 · `accountsInBrowser` 계정이 브라우저에 · `shortLabel`)와 같은 이름의 함수(`ping` · `load` · `save` …)
  - 판의 기본값 — 권한 표 `permissions.js` 의 `editions` (`storage` 저장소 · 로그인 방식 · 보는 범위 …, `Edition.get`)
  - 화면 코드에 「SimpleL 이면」 분기(`isLocal()`)를 두지 않는다 (구조 검사 실패)
- 공통 메서드에 Workgroup 기능을 한두 줄 끼우는 경우는 연결 줄 — Workgroup 전용 객체가 있을 때만 부름:
  `typeof AttachManager !== "undefined" ? AttachManager.btnHtml(...) : ""`, 함수가 있을 때만: `if (this._applySso) this._applySso()`
- Workgroup 에만 필요한 화면 조각은 `index.html` 의 `<template data-edition="workgroup">` 안에 둔다.

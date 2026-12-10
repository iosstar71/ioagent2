# IOSTAR-PM Workgroup 서버 관리 프로그램

서버 PC 에서 Workgroup 서버를 켜고 끄고, 설정 · 계정 · 백업 · 감사 로그 · AI 도우미를 관리합니다.
**서버 프로그램은 그대로**입니다. 이 프로그램이 없어도 예전처럼 `run_server.bat` 으로 서버를 실행할 수 있습니다.

## 실행 방법 — 세 가지 중 고르기
`run_admin.bat` 을 실행하면 번호를 고르는 메뉴가 나옵니다.

| 번호 | 방식 | 필요한 것 |
|---|---|---|
| 1 | 서버만 실행 (`run_server.bat` 과 같음, 검은 창) | 파이썬 |
| 2 | 관리 화면 (Streamlit, 브라우저 http://localhost:8501) | 파이썬 + `python -m pip install -r requirements.txt` (한 번만) |
| 3 | cmd 관리 명령 (`python admin_cli.py status` 등) | 파이썬 (따로 설치할 것 없음) |
| 4 | AI 점검 · 설정 (`python admin_cli.py ai --test` 를 실행하고 cmd 를 열어 둠) | 파이썬 |

- `run_admin.bat 2` 처럼 번호를 주면 메뉴 없이 바로 실행합니다. `run_admin.bat cli status` 는 cmd 명령 하나를 실행합니다 (작업 스케줄러에서 쓰기 좋음).
- 관리 화면은 **서버 PC 에서만** 열립니다 (`.streamlit/config.toml` 의 `address = "127.0.0.1"`).
- 계정 · 백업 · 감사 로그 · AI 화면과 명령은 **관리자(Admin) 로그인**이 필요합니다. 초기 암호(1234)인 계정은 웹 화면에서 암호를 먼저 바꿔야 합니다.
- [중지] · `stop` 은 이 프로그램(2 · 3)으로 시작한 서버만 멈출 수 있습니다. `run_server.bat` 으로 띄운 서버는 그 창에서 Ctrl+C 로 멈춥니다.

### cmd 명령
```
python admin_cli.py status                      서버 상태
python admin_cli.py start | stop | restart      시작 · 중지 · 다시 시작
python admin_cli.py logs --lines 100 --problems 서버 로그 (문제 줄만)
python admin_cli.py settings                    app.ini 보기
python admin_cli.py settings server.port=8081   app.ini 바꾸기
python admin_cli.py users                       계정 목록          (관리자 암호를 물어봄)
python admin_cli.py backup [--create] [--with-files] [--restore 파일]
python admin_cli.py audit --from 2026-12-01 --kind AI
python admin_cli.py ai                          AI 상태 + 서버 PC 의 claude 점검 (버전 · 인증 · 모델)
python admin_cli.py ai --test                   claude 연결 · 인증 시험 (짧은 질문 한 번)
python admin_cli.py ai --on --per-hour 20       켜기 · 1시간 횟수 (서버가 꺼져 있으면 app.ini 에)
python admin_cli.py ai --model claude-sonnet-5-5 --timeout 180   app.ini [ai] 값 (restart 로 적용)
python admin_cli.py <명령> --help               명령마다 자세한 설명
```

## 폴더 구조 (고칠 곳 찾기)
```
admin_console/
  run_admin.bat           실행 방식 고르기 메뉴
  app.py                  관리 화면의 시작 파일 — 메뉴(PAGES) 정의
  admin_cli.py            cmd 관리 명령 — 명령마다 command_xxx() 함수 하나
  config.py               경로 · 기본값 (다른 파일은 여기 이름만 씀)
  services/               화면과 상관없는 일 — 화면 · cmd 가 함께 씀
    server_api.py           서버 API 호출 (로그인 · 계정 · 백업 · 감사 로그 · AI)
    server_process.py       서버 시작 · 중지 · 상태
    ini_file.py             app.ini 읽기 · 쓰기 (설명 줄을 지우지 않음)
    log_files.py            서버 로그 파일 읽기
  views/                  관리 화면 — 메뉴 하나 = 파일 하나, render() 가 그 화면을 그림
    common.py               로그인 칸 · 오류 표시 등 공통
    status_view.py  settings_view.py  log_view.py
    users_view.py   backup_view.py    audit_view.py  ai_view.py
  tests/test_admin_console.py   시험 (실제 서버를 띄워 모든 기능을 한 번씩)
  .streamlit/config.toml  화면 설정 (서버 PC 에서만 열림 · 포트 8501)
  .vscode/                VS Code 실행 · 디버그 설정
```

### 이렇게 고칩니다
- **새 화면**: `views/새이름_view.py` 에 `render()` 를 만들고 `app.py` 의 `PAGES` 에 한 줄 더함
- **새 cmd 명령**: `admin_cli.py` 에 `command_새이름(args)` 를 만들고 `build_parser()` 에 `add(...)` 한 줄
- **서버 기능 추가**: 서버 경로(예: `/api/admin/users/list`)를 `services/server_api.py` 의 `ServerApi` 에 함수로 더함 → 화면 · cmd 에서 그 함수를 부름
- **경로 · 기본값**: `config.py` 만 고침
- 서버 자료(DB)는 직접 열지 않고 늘 서버 API 로 다룹니다 — 권한 · 감사 로그 · 잠금 규칙을 서버가 그대로 지키게

## VS Code 에서 개발하기
1. VS Code 로 **`admin_console` 폴더**를 엽니다 (파일 > 폴더 열기). 확장 "Python" 을 설치하라는 안내가 나오면 설치.
2. 터미널에서 한 번: `python -m pip install -r requirements.txt`
3. **F5** → "서버 관리 프로그램 (Streamlit)" — 중단점을 걸고 디버그할 수 있습니다. 파일을 저장하면 화면 오른쪽 위 [Rerun] 으로 바로 반영.
4. 시험: 자료가 바뀌므로 **조립한 시험 폴더**에서 돌립니다
   ```
   python tools/edition.py assemble workgroup <시험 폴더>
   cd <시험 폴더>/admin_console
   python -m unittest tests.test_admin_console -v
   ```

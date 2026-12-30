# IOSTAR-PM Workgroup 서버 관리 프로그램

서버 PC 에서 Workgroup 서버를 켜고 끄고, 설정 · 계정 · 백업 · 감사 로그를 관리합니다.
**서버 프로그램은 그대로**입니다. 이 프로그램이 없어도 예전처럼 `run_server.bat` 으로 서버를 실행할 수 있습니다.

## 실행 방법 — 두 가지 중 고르기
`run_admin.bat` 을 실행하면 번호를 고르는 메뉴가 나옵니다. 파이썬만 있으면 되고 따로 설치할 것은 없습니다 (Windows 배포본은 함께 든 `python` 폴더를 먼저 씀).

| 번호 | 방식 |
|---|---|
| 1 | 서버만 실행 (`run_server.bat` 과 같음, 검은 창) |
| 2 | cmd 관리 명령 (`python admin_cli.py status` 등) |

- `run_admin.bat 2` 처럼 번호를 주면 메뉴 없이 바로 실행합니다 (예전 번호 3 도 같음). `run_admin.bat cli status` 는 cmd 명령 하나를 실행합니다 (작업 스케줄러에서 쓰기 좋음).
- 계정 · 백업 · 감사 로그 명령은 **관리자(Admin) 로그인**이 필요합니다. 초기 암호(1234)인 계정은 웹 화면에서 암호를 먼저 바꿔야 합니다.
- `stop` 은 서버에 중지를 요청해 서버가 스스로 정리하고 끝납니다 (`run_server.bat` 으로 띄운 서버도). 이 프로그램으로 띄운 서버가 8초 안에 답하지 않을 때만 강제로 멈춥니다.
- 예전의 관리 화면(Streamlit)은 0.9.88 에서 없앴습니다 — 같은 일은 웹 화면의 [Admin] 과 cmd 명령으로 합니다.

### cmd 명령
```
python admin_cli.py status                      서버 상태
python admin_cli.py start | stop | restart      시작 · 중지 · 다시 시작
python admin_cli.py logs --lines 100 --problems 서버 로그 (문제 줄만)
python admin_cli.py logs --kind access --follow  접속 로그를 계속 보기 (Ctrl+C 로 끝)
python admin_cli.py settings                    app.ini 보기
python admin_cli.py settings server.port=8081   app.ini 바꾸기
python admin_cli.py users                       계정 목록          (관리자 암호를 물어봄)
python admin_cli.py backup [--create] [--with-files] [--restore 파일]
python admin_cli.py audit --from 2026-12-01
python admin_cli.py <명령> --help               명령마다 자세한 설명
```

## 폴더 구조 (고칠 곳 찾기)
```
admin_console/
  run_admin.bat           실행 방식 고르기 메뉴
  admin_cli.py            cmd 관리 명령 — 명령마다 command_xxx() 함수 하나
  config.py               경로 · 기본값 (다른 파일은 여기 이름만 씀), 로그 규칙은 서버의 server/admin_shared.py 를 그대로 읽음
  services/               cmd 명령이 쓰는 일
    server_api.py           서버 API 호출 (로그인 · 계정 · 백업 · 감사 로그)
    server_process.py       서버 시작 · 중지 · 상태
    ini_file.py             app.ini 읽기 · 쓰기 (설명 줄을 지우지 않음)
    log_files.py            서버 로그 파일 읽기 (끝에서부터)
  tests/test_admin_console.py   시험 (실제 서버를 띄워 모든 명령을 한 번씩)
  .vscode/                VS Code 실행 · 디버그 설정
```

### 이렇게 고칩니다
- **새 cmd 명령**: `admin_cli.py` 에 `command_새이름(args)` 를 만들고 `build_parser()` 에 `add(...)` 한 줄
- **서버 기능 추가**: 서버 경로(예: `/api/admin/users/list`)를 `services/server_api.py` 의 `ServerApi` 에 함수로 더함 → cmd 에서 그 함수를 부름
- **경로 · 기본값**: `config.py` 만 고침
- 서버 자료(DB)는 직접 열지 않고 늘 서버 API 로 다룹니다 — 권한 · 감사 로그 · 잠금 규칙을 서버가 그대로 지키게

## VS Code 에서 개발하기
1. VS Code 로 **`admin_console` 폴더**를 엽니다 (파일 > 폴더 열기). 확장 "Python" 을 설치하라는 안내가 나오면 설치.
2. **F5** → "cmd 관리 명령 (상태)" — 중단점을 걸고 디버그할 수 있습니다 (`launch.json` 의 `args` 를 바꿔 다른 명령).
3. 시험: 자료가 바뀌므로 **조립한 시험 폴더**에서 돌립니다
   ```
   python tools/edition.py assemble workgroup <시험 폴더>
   cd <시험 폴더>/admin_console
   python -m unittest tests.test_admin_console -v
   ```

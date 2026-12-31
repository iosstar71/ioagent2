# -*- coding: utf-8 -*-
"""
관리 프로그램의 설정값 — 경로 · 기본값을 이 파일 한 곳에 모읍니다.
다른 파일은 여기의 이름만 가져다 씁니다 (경로를 직접 쓰지 않음).
"""
import importlib.util
from pathlib import Path
from types import ModuleType

# ── 폴더 · 파일 위치 ─────────────────────────────────────────────
# 이 파일은 <프로그램 폴더>/admin_console/config.py 에 있으므로, 한 단계 위가 서버 프로그램 폴더
PROGRAM_DIR = Path(__file__).resolve().parent.parent
APP_INI_PATH = PROGRAM_DIR / "conf" / "app.ini"          # 서버 설정 파일
SERVER_SCRIPT_PATH = PROGRAM_DIR / "wbs_db_server.py"    # 서버 시작 파일
DATA_DIR = PROGRAM_DIR / "data"                          # DB · 백업 · 감사 로그
SERVER_PID_FILE = DATA_DIR / "admin_console_server.pid"  # 이 프로그램이 시작한 서버의 프로세스 번호
STARTUP_CONSOLE_FILE = "startup_console.log"             # 로그 폴더 안: 이 프로그램이 띄운 서버의 창 출력 (시작하자마자 멈췄을 때 원인)


def _shared() -> ModuleType:
    """서버와 같이 쓰는 이름 · 형식 (server/admin_shared.py — 로그 줄 모양 · 로그 파일 이름 · 중지 신호 파일). 서버 설정은 읽지 않음"""
    spec = importlib.util.spec_from_file_location("admin_shared", PROGRAM_DIR / "server" / "admin_shared.py")
    if spec is None or spec.loader is None:
        raise ImportError("server/admin_shared.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


SHARED = _shared()
SERVER_STOP_FILE = DATA_DIR / SHARED.STOP_FILE_NAME      # 만들면 서버가 기록을 남기고 스스로 멈춤

# ── 서버 접속 ─────────────────────────────────────────────────────
# 관리 프로그램은 서버와 같은 PC 에서 돌리므로 늘 자기 자신(127.0.0.1)에 접속
SERVER_HOST_FOR_ADMIN = "127.0.0.1"
REQUEST_TIMEOUT_SECONDS = 15
# 브라우저가 암호를 보낼 때 쓰는 1차 해시의 덧붙임 값 — server/settings.py 의 PWD_SALT 와 반드시 같아야 함
PASSWORD_SALT = "WBS_OFFLINE_SECURITY_SALT_2026"

# ── 화면 표시 ─────────────────────────────────────────────────────
PROGRAM_TITLE = "IOSTAR-PM Workgroup 서버 관리"
LOG_LINES_DEFAULT = 300          # 서버 로그 화면에서 처음 보여 줄 줄 수
SERVER_START_WAIT_SECONDS = 10   # 서버를 시작한 뒤 응답을 기다리는 시간

# 프로젝트 안 역할: 서버 저장 값 → 화면 이름
PROJECT_ROLE_LABELS = {"PM": "PM", "PMO": "PMO", "LEAD": "PL", "MEMBER": "멤버", "VIEWER": "조회"}

# app.ini 에서 화면으로 고치면 안 되는 값 (배포 도구 · 판 정보)
READ_ONLY_INI_KEYS = {
    ("app", "product_name"),
    ("app", "edition"),
    ("app", "edition_name"),
    ("app", "version"),
}

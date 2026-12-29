# -*- coding: utf-8 -*-
"""
서버 프로그램 시작 · 중지 · 상태.

- 시작: 이 관리 프로그램이 wbs_db_server.py 를 따로 띄움 (관리 화면을 닫아도 서버는 계속 돎)
- 중지: 이 관리 프로그램이 시작한 서버만 멈출 수 있음 (프로세스 번호를 data/admin_console_server.pid 에 적어 둠)
        run_server.bat 으로 띄운 서버는 그 창에서 Ctrl+C 로 멈춥니다.
- 상태: 서버에 /api/db/ping 을 물어 봄 (프로세스가 살아 있어도 응답이 없으면 "응답 없음")
"""
import os
import signal
import subprocess
import sys
import time
from dataclasses import dataclass

import config
from services.server_api import ServerApi


@dataclass
class ServerStatus:
    is_responding: bool          # 서버가 요청에 답하는지
    version: str = ""            # 서버 버전 (응답할 때만)
    started_by_console: bool = False   # 이 관리 프로그램이 시작한 서버인지 (그래야 중지 가능)
    process_id: int = 0


_started: dict[int, subprocess.Popen] = {}   # 이 관리 프로그램이 이번에 띄운 서버 (끝났는지 poll 로 거둬야 리눅스에 끝난 프로세스가 남지 않음)


def _process_mark(process_id: int) -> str:
    """그 프로세스가 시작한 때 (같은 번호를 나중에 받은 다른 프로그램과 가르는 표시). 없는 프로세스 · 알 수 없으면 ''"""
    try:
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes
            kernel = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel.OpenProcess.restype = wintypes.HANDLE
            handle = kernel.OpenProcess(0x1000, False, process_id)   # PROCESS_QUERY_LIMITED_INFORMATION
            if not handle:
                return ""
            times = [wintypes.FILETIME() for _ in range(4)]
            ok = kernel.GetProcessTimes(wintypes.HANDLE(handle), *[ctypes.byref(t) for t in times])
            kernel.CloseHandle(wintypes.HANDLE(handle))
            return f"{times[0].dwHighDateTime}.{times[0].dwLowDateTime}" if ok else ""
        out = subprocess.run(["ps", "-o", "lstart=", "-p", str(process_id)], capture_output=True, text=True, env={**os.environ, "LC_ALL": "C"})
        return "_".join(out.stdout.split())
    except OSError:
        return ""


def _read_pid() -> int:
    """이 관리 프로그램이 띄운 서버의 프로세스 번호. PC 를 다시 켠 뒤 같은 번호를 다른 프로그램이 받았으면 0 (그 프로그램을 끄지 않게)"""
    try:
        number, _, mark = config.SERVER_PID_FILE.read_text().strip().partition(" ")
        process_id = int(number)
    except (OSError, ValueError):
        return 0
    return process_id if mark and mark == _process_mark(process_id) else 0


def _process_alive(process_id: int) -> bool:
    if process_id <= 0:
        return False
    if process_id in _started:
        if _started[process_id].poll() is None:
            return True
        del _started[process_id]
        return False
    if os.name == "nt":
        # Windows: tasklist 에 그 번호가 있는지 확인 (os.kill(pid, 0) 은 Windows 에서 프로세스를 끝내 버림)
        result = subprocess.run(["tasklist", "/FI", f"PID eq {process_id}", "/NH"], capture_output=True, text=True)
        return str(process_id) in result.stdout
    try:
        os.kill(process_id, 0)
        return True
    except OSError:
        return False


def get_status(api: ServerApi) -> ServerStatus:
    ping = api.ping()
    process_id = _read_pid()
    started_by_console = _process_alive(process_id)
    if not started_by_console:
        config.SERVER_PID_FILE.unlink(missing_ok=True)   # 이미 끝난 프로세스 번호는 지움
    return ServerStatus(is_responding=bool(ping), version=(ping or {}).get("version", ""),
                        started_by_console=started_by_console, process_id=process_id if started_by_console else 0)


def start_server(api: ServerApi) -> str:
    """서버를 띄우고 응답할 때까지 기다림. 결과 문장을 돌려줌"""
    if api.ping():
        return "서버가 이미 켜져 있습니다."
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    # --silent: 콘솔 대신 logs 폴더의 날짜별 파일에 기록 (서버 로그 화면에서 봄)
    command = [sys.executable, str(config.SERVER_SCRIPT_PATH), "--silent"]
    if os.name == "nt":
        # 관리 화면을 닫아도 서버가 함께 꺼지지 않게 + 검은 창을 띄우지 않음
        flags = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS | subprocess.CREATE_NO_WINDOW
        process = subprocess.Popen(command, cwd=config.PROGRAM_DIR, creationflags=flags,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        process = subprocess.Popen(command, cwd=config.PROGRAM_DIR, start_new_session=True,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    _started[process.pid] = process
    config.SERVER_PID_FILE.write_text(f"{process.pid} {_process_mark(process.pid)}")
    for _ in range(config.SERVER_START_WAIT_SECONDS * 2):
        time.sleep(0.5)
        if api.ping():
            return f"서버를 시작했습니다 (프로세스 {process.pid})."
        if not _process_alive(process.pid):
            config.SERVER_PID_FILE.unlink(missing_ok=True)
            return "서버가 시작되자마자 멈췄습니다. [서버 로그] 화면에서 원인을 확인하세요 (포트를 다른 프로그램이 쓰는 경우가 많음)."
    return "서버 프로세스는 떴지만 아직 응답이 없습니다. 잠시 뒤 상태를 다시 확인하세요."


def stop_server(api: ServerApi) -> str:
    process_id = _read_pid()
    if not _process_alive(process_id):
        if api.ping():
            return "이 관리 프로그램이 시작한 서버가 아니라 멈출 수 없습니다. 서버를 띄운 창(run_server.bat)에서 Ctrl+C 로 멈추세요."
        return "서버가 이미 꺼져 있습니다."
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(process_id), "/T", "/F"], capture_output=True)
    else:
        os.kill(process_id, signal.SIGTERM)
    for _ in range(20):
        time.sleep(0.25)
        if not _process_alive(process_id):
            break
    config.SERVER_PID_FILE.unlink(missing_ok=True)
    api.token = ""   # 서버가 다시 뜨면 예전 로그인은 무효
    return "서버를 멈췄습니다."


def restart_server(api: ServerApi) -> str:
    stop_message = stop_server(api)
    if api.ping():   # 멈추지 못했으면 (다른 창에서 띄운 서버) 그대로 알림
        return stop_message
    return start_server(api)

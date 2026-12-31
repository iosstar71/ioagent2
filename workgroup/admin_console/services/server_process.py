# -*- coding: utf-8 -*-
"""
서버 프로그램 시작 · 중지 · 상태.

- 시작: 이 관리 프로그램이 wbs_db_server.py 를 따로 띄움 (관리 화면을 닫아도 서버는 계속 돎)
- 중지: 이 관리 프로그램이 시작한 서버만 멈출 수 있음 (프로세스 번호를 data/admin_console_server.pid 에 적어 둠)
        먼저 중지 신호 파일(data/server.stop)로 서버가 기록을 남기고 스스로 멈추게 하고, 그래도 안 멈추면 강제로 끝냄.
        run_server.bat 으로 띄운 서버는 그 창에서 Ctrl+C 로 멈춥니다.
- 창 출력: 이 프로그램이 띄운 서버의 창 출력은 로그 폴더의 startup_console.log 에 (로그를 쓰기도 전에 멈춘 원인)
- 상태: 서버에 /api/db/ping 을 물어 봄 (프로세스가 살아 있어도 응답이 없으면 "응답 없음")
"""
from __future__ import annotations

import os
import signal
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import config
from services import log_files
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
            import ctypes  # Windows 에만 있는 기능이라 그 자리에서만 부름
            from ctypes import wintypes  # 위와 같음
            kernel = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel.OpenProcess.restype = wintypes.HANDLE
            handle = kernel.OpenProcess(0x1000, False, process_id)   # PROCESS_QUERY_LIMITED_INFORMATION
            if not handle:
                return ""
            times = [wintypes.FILETIME() for _ in range(4)]
            ok = kernel.GetProcessTimes(wintypes.HANDLE(handle), *[ctypes.byref(t) for t in times])
            kernel.CloseHandle(wintypes.HANDLE(handle))
            return f"{times[0].dwHighDateTime}.{times[0].dwLowDateTime}" if ok else ""
        out = subprocess.run(
            ["ps", "-o", "lstart=", "-p", str(process_id)],
            capture_output=True,
            text=True,
            env={**os.environ, "LC_ALL": "C"},
        )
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
    console = _console_file()
    with console.open("w", encoding="utf-8") as out:   # 창 출력(로그를 쓰기 전의 오류 포함)은 버리지 않고 파일로
        if os.name == "nt":
            # 관리 화면을 닫아도 서버가 함께 꺼지지 않게 + 검은 창을 띄우지 않음
            flags = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS | subprocess.CREATE_NO_WINDOW
            process = subprocess.Popen(
                command, cwd=config.PROGRAM_DIR, creationflags=flags, stdout=out, stderr=subprocess.STDOUT
            )
        else:
            process = subprocess.Popen(
                command, cwd=config.PROGRAM_DIR, start_new_session=True, stdout=out, stderr=subprocess.STDOUT
            )
    _started[process.pid] = process
    config.SERVER_PID_FILE.write_text(f"{process.pid} {_process_mark(process.pid)}")
    for _ in range(config.SERVER_START_WAIT_SECONDS * 2):
        time.sleep(0.5)
        if api.ping():
            return f"서버를 시작했습니다 (프로세스 {process.pid})."
        if not _process_alive(process.pid):
            config.SERVER_PID_FILE.unlink(missing_ok=True)
            reason = _last_console_line(console)
            return "서버가 시작되자마자 멈췄습니다." + (f" 원인: {reason}" if reason else f" {console} 를 확인하세요.")
    return "서버 프로세스는 떴지만 아직 응답이 없습니다. 잠시 뒤 상태를 다시 확인하세요."


def stop_server(api: ServerApi) -> str:
    process_id = _read_pid()
    if not _process_alive(process_id):
        if not api.ping():
            return "서버가 이미 꺼져 있습니다."
        # run_server.bat 등 다른 곳에서 띄운 서버도 같은 폴더의 신호 파일을 봄 — 프로세스 번호를 모르니 응답이 끊기기를 기다림
        _ask_stop()
        for _ in range(16):
            time.sleep(0.5)
            if not api.ping():
                config.SERVER_STOP_FILE.unlink(missing_ok=True)
                api.token = ""
                return "서버를 멈췄습니다."
        config.SERVER_STOP_FILE.unlink(missing_ok=True)
        return "서버가 중지 요청에 답하지 않습니다. 서버를 띄운 창(run_server.bat)에서 Ctrl+C 로 멈추세요."
    forced = not _wait_end(process_id, _ask_stop)
    if forced:   # 신호 파일에 답하지 않으면 (멈춘 서버) 강제로 — 이때는 서버 로그에 종료 기록이 남지 않음
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(process_id), "/T", "/F"], capture_output=True)
        else:
            os.kill(process_id, signal.SIGTERM)
        _wait_end(process_id)
    config.SERVER_STOP_FILE.unlink(missing_ok=True)
    config.SERVER_PID_FILE.unlink(missing_ok=True)
    api.token = ""   # 서버가 다시 뜨면 예전 로그인은 무효
    return "서버를 강제로 멈췄습니다 (중지 요청에 답하지 않음)." if forced else "서버를 멈췄습니다."


def _ask_stop() -> None:
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    config.SERVER_STOP_FILE.write_text("stop")


def _wait_end(process_id: int, start: Callable | None = None, seconds: float = 8) -> bool:
    """프로세스가 끝날 때까지 기다림 → 끝났으면 True"""
    if start:
        start()
    for _ in range(int(seconds * 4)):
        if not _process_alive(process_id):
            return True
        time.sleep(0.25)
    return not _process_alive(process_id)


def _console_file() -> Path:
    folder = log_files.log_folder()
    folder.mkdir(parents=True, exist_ok=True)
    return folder / config.STARTUP_CONSOLE_FILE


def _last_console_line(path: Path) -> str:
    """창 출력의 마지막 줄 (파이썬 오류면 맨 끝의 오류 한 줄)"""
    try:
        lines = [x.strip() for x in path.read_text(encoding="utf-8", errors="replace").splitlines() if x.strip()]
    except OSError:
        return ""
    return lines[-1][:300] if lines else ""


def restart_server(api: ServerApi) -> str:
    stop_message = stop_server(api)
    if api.ping():   # 멈추지 못했으면 (다른 창에서 띄운 서버) 그대로 알림
        return stop_message
    return start_server(api)

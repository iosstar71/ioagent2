# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 서버와 관리 프로그램(admin_console)이 같이 읽는 이름 · 형식 — 정의는 이 파일 한 곳

- 로그 파일 이름: server_YYYYMMDD[_N].log (서버 기록) · access_YYYYMMDD[_N].log (요청 한 줄씩)
- 로그 한 줄: [YYYY-MM-DD HH:MM:SS] LEVEL 내용   (LEVEL = DEBUG · INFO · WARN · ERROR, 다섯 칸)
- 서버 중지 신호 파일: data/server.stop — 관리 프로그램이 만들면 서버가 기록을 남기고 스스로 멈춤
이 파일은 다른 서버 모듈을 읽지 않음 (관리 프로그램이 서버 설정을 읽지 않고 가져다 쓸 수 있게)
"""
from __future__ import annotations

import re
from typing import Any

LEVELS = {"DEBUG": 10, "INFO": 20, "WARN": 30, "ERROR": 40}
FILE_RE = re.compile(r"^(server|access)_(\d{8})(?:_(\d+))?\.log$")
STOP_FILE_NAME = "server.stop"
_LINE_RE = re.compile(r"^\[[^\]]*\] (DEBUG|INFO |WARN |ERROR)")


def level_of(msg: Any) -> str:
    """수준을 주지 않은 줄의 수준 (줄 머리말로) — 새 코드는 write_server_log(..., level=) 로 직접 줌"""
    m = str(msg or "").lstrip()
    if m.startswith(("[ERROR]", "[LOG ERROR]")):
        return "ERROR"
    if m.startswith(("[WARN", "[TLS]", "[SECURITY")):
        return "WARN"
    if m.startswith("[NET]"):
        return "DEBUG"
    return "INFO"


def format_line(stamp: str, level: str, msg: Any) -> str:
    """한 줄 — 내용 머리말이 수준과 같으면([ERROR] …) 한 번만 씀"""
    text = str(msg or "").rstrip()
    if text.startswith(f"[{level}] "):
        text = text[len(level) + 3:]
    return f"[{stamp}] {level:<5} {text}\n"


def line_level(line: str) -> str:
    """로그 파일 한 줄의 수준 — 예전 모양([시각] [ERROR] …)의 줄도 머리말로 읽음"""
    m = _LINE_RE.match(line or "")
    if m:
        return m.group(1).strip()
    body = (line or "").split("] ", 1)[1] if "] " in (line or "") else (line or "")
    if body.startswith(("[AUDIT] write failed", "[BACKUP] auto backup failed")):
        return "ERROR"
    return level_of(body)


def file_key(name: str) -> tuple | None:
    """로그 파일 이름 → (종류, 날짜, 조각 번호) · 규칙에 맞지 않는 파일은 None"""
    m = FILE_RE.match(name or "")
    return (m.group(1), m.group(2), int(m.group(3) or 1)) if m else None

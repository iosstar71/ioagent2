# -*- coding: utf-8 -*-
"""
서버 로그 파일 읽기 — 서버는 logs/server_YYYYMMDD.log(서버 기록) · access_YYYYMMDD.log(요청) 에 날짜별로 기록합니다
(크기가 넘으면 _2 · _3, 보관 기간 · 크기 · 수준은 app.ini [log] — server/logger.py).
파일 이름 · 줄의 수준을 읽는 규칙은 서버와 같은 것(server/admin_shared.py — config.SHARED)을 씀.
"""
import os
from collections import deque
from pathlib import Path

import config
from services.ini_file import read_ini_values

LEVELS = config.SHARED.LEVELS
_BLOCK = 64 * 1024


def log_folder() -> Path:
    folder_name = read_ini_values(config.APP_INI_PATH).get(("server", "log_dir"), "logs")
    folder = Path(folder_name)
    return folder if folder.is_absolute() else config.PROGRAM_DIR / folder


def list_log_files(kind: str = "server") -> list:
    """최근 파일 먼저 (kind: server 서버 기록 · access 요청). 이름 규칙에 맞지 않는 파일(server_old.log …)은 뺌"""
    folder = log_folder()
    if not folder.exists():
        return []
    keyed = [(config.SHARED.file_key(p.name), p) for p in folder.glob(f"{kind}_*.log")]
    return [p for key, p in sorted(((k, p) for k, p in keyed if k and k[0] == kind), key=lambda x: x[0][1:], reverse=True)]


def folder_summary() -> dict:
    """로그 폴더의 파일 수 · 합계 크기(MB) · 보관 설정 (화면 머리 한 줄)"""
    files = [p for p in log_folder().glob("*.log")] if log_folder().exists() else []
    ini = read_ini_values(config.APP_INI_PATH)
    return {"count": len(files), "mb": round(sum(p.stat().st_size for p in files) / 1024 / 1024, 1),
            "keep_days": ini.get(("log", "log_keep_days"), "30"), "max_mb": ini.get(("log", "log_max_mb"), "100"),
            "level": ini.get(("log", "log_level"), "INFO")}


def line_level(line: str) -> str:
    return config.SHARED.line_level(line)


def is_problem(line: str, min_level: str = "WARN") -> bool:
    return LEVELS.get(line_level(line), 20) >= LEVELS.get(min_level, 30)


def _lines_from_end(path: Path):
    """파일 끝에서부터 한 줄씩 (큰 파일도 끝부분만 읽음)"""
    with path.open("rb") as file:
        file.seek(0, os.SEEK_END)
        pos, rest = file.tell(), b""
        while pos > 0:
            step = min(_BLOCK, pos)
            pos -= step
            file.seek(pos)
            parts = (file.read(step) + rest).split(b"\n")
            rest = parts.pop(0)
            for raw in reversed(parts):
                if raw.strip():
                    yield raw.decode("utf-8", errors="replace").rstrip("\r")
        if rest.strip():
            yield rest.decode("utf-8", errors="replace").rstrip("\r")


def read_last_lines(path: Path, line_count: int, contains: str = "", problems_only: bool = False, min_level: str = "") -> list:
    """파일 끝에서 line_count 줄 (거른 뒤 기준, 오래된 줄이 위). problems_only = WARN 이상, min_level 로 수준을 직접 정함"""
    keyword = contains.strip().lower()
    level = min_level or ("WARN" if problems_only else "")
    picked = deque()
    for line in _lines_from_end(path):
        if keyword and keyword not in line.lower():
            continue
        if level and not is_problem(line, level):
            continue
        picked.appendleft(line)
        if len(picked) >= line_count:
            break
    return list(picked)


def count_problem_lines(path: Path) -> int:
    with path.open(encoding="utf-8", errors="replace") as file:
        return sum(1 for line in file if is_problem(line))

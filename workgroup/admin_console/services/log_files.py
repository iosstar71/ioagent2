# -*- coding: utf-8 -*-
"""
서버 로그 파일 읽기 — 서버는 logs/server_YYYYMMDD.log 에 날짜별로 기록합니다 (server/logger.py).
"""
from collections import deque
from pathlib import Path

import config
from services.ini_file import read_ini_values

# 문제를 알리는 줄의 표시 (server 코드가 쓰는 머리말)
PROBLEM_MARKERS = ("[ERROR]", "[SECURITY", "[TLS]", "[AUDIT] write failed", "[LOG ERROR]")


def log_folder() -> Path:
    folder_name = read_ini_values(config.APP_INI_PATH).get(("server", "log_dir"), "logs")
    folder = Path(folder_name)
    return folder if folder.is_absolute() else config.PROGRAM_DIR / folder


def list_log_files() -> list:
    """최근 파일 먼저"""
    folder = log_folder()
    if not folder.exists():
        return []
    return sorted(folder.glob("server_*.log"), reverse=True)


def read_last_lines(path: Path, line_count: int, contains: str = "", problems_only: bool = False) -> list:
    """파일 끝에서 line_count 줄 (거른 뒤 기준). 큰 파일도 한 줄씩 읽어 메모리를 적게 씀"""
    keyword = contains.strip().lower()
    last_lines = deque(maxlen=line_count)
    with path.open(encoding="utf-8", errors="replace") as file:
        for line in file:
            if keyword and keyword not in line.lower():
                continue
            if problems_only and not any(marker in line for marker in PROBLEM_MARKERS):
                continue
            last_lines.append(line.rstrip("\n"))
    return list(last_lines)


def count_problem_lines(path: Path) -> int:
    with path.open(encoding="utf-8", errors="replace") as file:
        return sum(1 for line in file if any(marker in line for marker in PROBLEM_MARKERS))

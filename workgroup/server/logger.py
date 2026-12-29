# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 서버 로그 — 날짜별 파일 (항상), 보관 기간 · 크기 나눔 · 수준 · 접속 로그 따로

파일 (app.ini [server] log_dir, 기본 logs):
  server_YYYYMMDD.log   서버 기록 (시작 · 저장 · 체크아웃 · 백업 · 오류 — 오류는 원인 전체)
  access_YYYYMMDD.log   요청 한 줄씩 ([log] access_log=0 이면 남기지 않음)
  크기가 [log] max_mb 를 넘으면 같은 날 _2 · _3 … 로 이어 씀
  [log] keep_days 지난 파일은 서버가 지움 (시작할 때 · 날짜가 바뀔 때)
이름에 날짜를 넣는 방식: 열려 있는 파일의 이름을 바꾸지 않으므로 Windows 에서도 안전 (TimedRotatingFileHandler 는 이름 바꾸기가 실패함)
수준: 부르는 곳이 level= 로 줌 (주지 않으면 줄 머리말로 — admin_shared.level_of). [log] level 아래는 남기지 않음
줄 모양 · 파일 이름은 admin_shared.py 한 곳 (관리 프로그램이 같은 규칙으로 읽음)
"""
import datetime
import shutil
import sys
import threading
import time

from . import settings
from .admin_shared import LEVELS, file_key, format_line, level_of
from .common import now_dt, now_str

_state = {}            # kind -> {"file", "date", "part", "size"}
_lock = threading.Lock()
_disk = {"checked": 0.0, "warned": ""}   # 마지막으로 잰 시각 · 알린 날


def _cfg():
    c = settings.APP_CONFIG
    def num(k, d):
        try:
            return max(0, int(float(c.get(k, d))))
        except (TypeError, ValueError):
            return d
    lvl = str(c.get("log_level", "INFO")).strip().upper()
    return {"keep_days": num("log_keep_days", 30), "max_mb": num("log_max_mb", 100), "min_free_mb": num("log_min_free_mb", 1024),
            "level": LEVELS.get(lvl, 20), "access": str(c.get("access_log", "1")).strip().lower() not in ("0", "false", "no")}


def _name(kind, day, part):
    return f"{kind}_{day}.log" if part <= 1 else f"{kind}_{day}_{part}.log"


def _open(kind, day, cfg):
    """그 날짜의 마지막 조각을 열고, 크기 한도를 넘었으면 다음 조각"""
    folder = settings.LOG_DIR
    folder.mkdir(parents=True, exist_ok=True)
    part = 1
    while (folder / _name(kind, day, part + 1)).exists():
        part += 1
    limit = cfg["max_mb"] * 1024 * 1024
    path = folder / _name(kind, day, part)
    if limit and path.exists() and path.stat().st_size >= limit:
        part += 1
        path = folder / _name(kind, day, part)
    f = open(path, "a", encoding="utf-8", buffering=1)
    return {"file": f, "date": day, "part": part, "size": path.stat().st_size}


def cleanup(keep_days=None):
    """보관 기간이 지난 로그 파일 지우기 → 지운 파일 수"""
    if not settings.LOG_DIR or not settings.LOG_DIR.exists():
        return 0
    keep = _cfg()["keep_days"] if keep_days is None else keep_days
    if not keep:
        return 0
    cut = (now_dt() - datetime.timedelta(days=keep)).strftime("%Y%m%d")   # 파일 이름과 같은 프로젝트 시간대
    n = 0
    for p in settings.LOG_DIR.iterdir():
        k = file_key(p.name)
        if k and k[1] < cut:
            try:
                p.unlink()
                n += 1
            except OSError as e:
                sys.stderr.write(f"[LOG ERROR] cannot delete {p.name}: {e}\n")
    return n


def _disk_check(cfg):
    """남은 디스크를 한 시간마다 재고, 적으면 하루 한 번 알림 (로그 · DB · 백업이 같은 디스크)"""
    now = time.time()
    if now - _disk["checked"] < 3600:
        return None
    _disk["checked"] = now
    try:
        free = shutil.disk_usage(settings.LOG_DIR).free // (1024 * 1024)
    except OSError:
        return None
    day = now_dt().strftime("%Y%m%d")
    if free >= cfg["min_free_mb"] or _disk["warned"] == day:
        return None
    _disk["warned"] = day
    return f"Low disk space: {free:,}MB free in {settings.LOG_DIR} (app.ini [log] min_free_mb={cfg['min_free_mb']})"


def _write(kind, line, cfg):
    day = now_dt().strftime("%Y%m%d")
    st = _state.get(kind)
    new_day = not st or st["date"] != day
    limit = cfg["max_mb"] * 1024 * 1024
    if new_day or (limit and st["size"] >= limit):
        if st:
            st["file"].close()
        if new_day and kind == "server":
            cleanup(cfg["keep_days"])
        st = _state[kind] = _open(kind, day, cfg)
    st["file"].write(line)
    st["size"] += len(line.encode("utf-8"))


def write_server_log(msg, detail="", level=None):
    """서버 기록 한 줄 (detail: 파일에만 남기는 여러 줄 — 오류의 원인 전체, level: DEBUG · INFO · WARN · ERROR)"""
    cfg = _cfg()
    level = level if level in LEVELS else level_of(msg)
    if LEVELS[level] < cfg["level"]:
        return
    formatted = format_line(now_str(), level, msg)
    if settings.LOG_DIR:
        try:
            with _lock:
                _write("server", formatted + "".join("    " + x + "\n" for x in detail.rstrip().splitlines()), cfg)
                warn = _disk_check(cfg)
                if warn:
                    _write("server", format_line(now_str(), "WARN", warn), cfg)
        except Exception as e:
            sys.stderr.write(f"[LOG ERROR] {e}\n")
    if not settings.LOG_SILENT_MODE:
        sys.stderr.write(formatted)
        sys.stderr.flush()


def write_access_log(msg):
    """요청 한 줄 (접속 로그 파일만 — 콘솔 · 서버 기록에 섞지 않음)"""
    cfg = _cfg()
    if not cfg["access"] or not settings.LOG_DIR:
        return
    try:
        with _lock:
            _write("access", f"[{now_str()}] {msg.rstrip()}\n", cfg)
    except Exception as e:
        sys.stderr.write(f"[LOG ERROR] {e}\n")


def close_all():
    with _lock:
        for st in _state.values():
            try:
                st["file"].close()
            except OSError:
                pass
        _state.clear()

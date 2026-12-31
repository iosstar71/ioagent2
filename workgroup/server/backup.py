# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 시스템 전체 백업 · 복원 · 자동 백업 — 관리자

백업 파일: data/backups/system_<일시>_<구분>.zip
  manifest.json  — 만든 때 · 구분(manual/auto/before-restore/uploaded) · 첨부 포함 여부 · 버전
  db.sqlite      — 모든 프로젝트 · 사용자 계정 · 공정 유형 · 설정 (SQLite 온라인 백업)
  upload/...     — 첨부파일 (선택)
복원: 복원 직전 상태를 먼저 자동 백업 → DB 를 백업본으로 덮어씀(SQLite backup API) → 첨부가 들어 있으면 첨부 폴더도 바꿈
자동 백업(선택): 켜면 서버가 정해진 간격(시간)마다 만들고 최근 N개만 보관 — 설정은 DB(TB_META 'auto_backup')

  POST /api/admin/backup/list | create {withFiles} | restore {name} | delete {name} | settings {enabled, hours, keep,
    withFiles}
  GET  /api/admin/backup/download?name=
  POST /api/admin/backup/upload?name=   본문 = zip 파일
"""
from __future__ import annotations

import datetime
import json
import re
import shutil
import tempfile
import threading
import time
import urllib.parse
import zipfile
import zlib
from pathlib import Path
from typing import Any, TYPE_CHECKING

from . import meta
from .schema import SchemaStore
from . import db, settings
from .common import AuthError, from_ts, now_dt, now_str, to_int
from .logger import write_server_log
from . import audit, locks
from .request_body import body_length
from .settings import APP_CONFIG, DATA_DIR, DB_LOCK, UPLOAD_DIR

if TYPE_CHECKING:
    from .handler import WbsHttpHandler

BACKUP_DIR = DATA_DIR / "backups"
NAME_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,120}\.(zip|json)$")
MAX_UPLOAD = 4 * 1024 * 1024 * 1024
DEFAULT_AUTO = {"enabled": False, "hours": 24, "keep": 14, "withFiles": False, "last": ""}
_auto_lock = threading.Lock()


def _path(name: Any) -> Path:
    if not NAME_RE.match(str(name or "")):
        raise AuthError("백업 파일 이름이 올바르지 않습니다.", 400)
    p = (BACKUP_DIR / name).resolve()
    if p.parent != BACKUP_DIR.resolve():
        raise AuthError("백업 파일 이름이 올바르지 않습니다.", 400)
    return p


def auto_settings() -> dict:
    return meta.read("auto_backup", DEFAULT_AUTO)


def create(kind: str = "manual", with_files: bool = False, who: str = "system") -> str:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = now_dt().strftime("%Y%m%d_%H%M%S")
    name = f"system_{stamp}_{kind}.zip"
    path = BACKUP_DIR / name
    n = 1
    while path.exists():
        n += 1
        name = f"system_{stamp}_{kind}_{n}.zip"
        path = BACKUP_DIR / name
    with tempfile.TemporaryDirectory() as tmp:
        db_copy = f"{tmp}/db.sqlite"
        with DB_LOCK:
            db.snapshot_to_file(db_copy)
        files = 0
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.write(db_copy, "db.sqlite")
            if with_files and UPLOAD_DIR.exists():
                for f in sorted(UPLOAD_DIR.rglob("*")):
                    if f.is_file() and not f.name.endswith(".part"):
                        zf.write(f, "upload/" + f.relative_to(UPLOAD_DIR).as_posix())
                        files += 1
            zf.writestr(
                "manifest.json",
                json.dumps(
                    {
                        "app": "IOSTAR-PM",
                        "version": APP_CONFIG.get("version"),
                        "kind": kind,
                        "createdAt": now_str(),
                        "createdBy": who,
                        "withFiles": bool(with_files),
                        "files": files,
                    },
                    ensure_ascii=False,
                ),
            )
    write_server_log(f"[BACKUP] {name} created ({kind}, files={files}) by {who}")
    return name


def _manifest(path: Path) -> dict | None:
    try:
        with zipfile.ZipFile(path) as zf:
            return json.loads(zf.read("manifest.json").decode("utf-8"))
    # zip 이 아님 · 깨짐 · 암호 걸림 · 목록이 없음
    except (OSError, EOFError, KeyError, ValueError, RuntimeError, zipfile.BadZipFile, zlib.error):
        return None


def list_backups() -> list:
    out = []
    if BACKUP_DIR.exists():
        for p in sorted(BACKUP_DIR.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
            if not p.is_file() or not NAME_RE.match(p.name):
                continue
            if p.suffix == ".zip":
                m = _manifest(p) or {}
                out.append(
                    {
                        "name": p.name,
                        "type": "system",
                        "kind": m.get("kind", "?"),
                        "withFiles": bool(m.get("withFiles")),
                        "files": m.get("files", 0),
                        "createdAt": m.get("createdAt", ""),
                        "createdBy": m.get("createdBy", ""),
                        "size": p.stat().st_size,
                        "valid": bool(m),
                    }
                )
            else:  # 프로젝트 Task 초기화 전 자동 저장 (JSON, 내려받기만)
                out.append(
                    {
                        "name": p.name,
                        "type": "project-tasks",
                        "kind": "before-clear",
                        "withFiles": False,
                        "files": 0,
                        "createdAt": from_ts(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
                        "createdBy": "",
                        "size": p.stat().st_size,
                        "valid": True,
                    }
                )
    return out


KEEP_BEFORE_RESTORE = 5   # 복원 직전에 저절로 만든 백업은 최근 이만큼만 (사람이 만든 수동 백업은 지우지 않음)


def prune(keep: int, kind: str = "auto") -> None:
    made = [b for b in list_backups() if b["type"] == "system" and b["kind"] == kind]
    for b in made[max(1, int(keep)):]:
        (BACKUP_DIR / b["name"]).unlink(missing_ok=True)


def restore(name: str, who: str) -> str:
    path = _path(name)
    if path.suffix != ".zip" or not path.exists():
        raise AuthError("시스템 백업(zip) 파일을 찾을 수 없습니다.", 404)
    m = _manifest(path)
    if not m:
        raise AuthError("IOSTAR-PM 시스템 백업 파일이 아닙니다.", 400)
    before = create("before-restore", with_files=bool(m.get("withFiles")), who=who)
    with tempfile.TemporaryDirectory() as tmp:
        with zipfile.ZipFile(path) as zf:
            zf.extract("db.sqlite", tmp)
            if not db.file_is_sound(f"{tmp}/db.sqlite"):
                raise AuthError("백업 DB 가 손상되어 복원할 수 없습니다.", 400)
            with DB_LOCK:
                db.restore_from_file(f"{tmp}/db.sqlite")
            if m.get("withFiles"):
                old = UPLOAD_DIR.with_name(UPLOAD_DIR.name + "_old")
                shutil.rmtree(old, ignore_errors=True)
                if UPLOAD_DIR.exists():
                    UPLOAD_DIR.rename(old)
                UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
                for info in zf.infolist():
                    if info.filename.startswith("upload/") and not info.is_dir():
                        rel = info.filename[len("upload/"):]
                        target = (UPLOAD_DIR / rel).resolve()
                        if UPLOAD_DIR.resolve() not in target.parents:
                            continue
                        target.parent.mkdir(parents=True, exist_ok=True)
                        with zf.open(info) as s, open(target, "wb") as d:
                            shutil.copyfileobj(s, d)
                shutil.rmtree(old, ignore_errors=True)
    SchemaStore.init_schema()  # 이전 버전 백업이면 표 구조를 맞춤
    _clear_locks(who)
    prune(KEEP_BEFORE_RESTORE, "before-restore")
    write_server_log(f"[BACKUP] restored {name} by {who} (before-restore backup: {before})")
    return before


def _clear_locks(who: str) -> None:
    """[Workgroup] 시스템 복원 뒤에는 그 시점의 체크아웃 잠금을 모두 해제"""
    with DB_LOCK:
        conn = db.connect()
        try:
            cur = conn.cursor()
            locks.ensure_schema(cur)
            cur.execute("DELETE FROM TB_LOCK")
            conn.commit()
        finally:
            conn.close()


def auto_loop() -> None:
    """자동 백업 (선택): 켜져 있으면 간격이 지났을 때 만들고 최근 N개만 보관"""
    while True:
        try:
            with _auto_lock:
                cfg = auto_settings()
                if cfg.get("enabled"):
                    last = cfg.get("last") or ""
                    due = True
                    if last:
                        try:
                            due = (
                                now_dt() - datetime.datetime.strptime(last, "%Y-%m-%d %H:%M:%S")
                            ).total_seconds() >= float(cfg.get("hours", 24)) * 3600
                        except ValueError:
                            due = True
                    if due:
                        create("auto", bool(cfg.get("withFiles")), "auto")
                        cfg["last"] = now_str()
                        meta.write("auto_backup", cfg)
                        prune(cfg.get("keep", 14))
        except Exception as e:  # pragma: no cover - debt-ok: 백업 한 번의 실패로 자동 백업이 멈추지 않게 (로그에 남김)
            write_server_log(f"[BACKUP] auto backup failed: {e}", level="ERROR")
        time.sleep(300)


def start_auto() -> None:
    threading.Thread(target=auto_loop, name="auto-backup", daemon=True).start()


# ---- API ----
def _admin(handler: WbsHttpHandler, req: dict | None = None) -> dict:
    return handler.require_user(roles={"SYS_ADMIN"}, req=req)


def api_list(handler: WbsHttpHandler, req: dict) -> None:
    _admin(handler, req)
    handler.send_json(200, {"ok": True, "backups": list_backups(), "auto": auto_settings(), "folder": str(BACKUP_DIR)})


def api_create(handler: WbsHttpHandler, req: dict) -> None:
    """시스템 전체 백업 만들기 (관리자, 업무 DB + 첨부파일 → backups/*.zip)"""
    u = _admin(handler, req)
    name = create("manual", bool(req.get("withFiles")), u["empNo"])
    handler.send_json(200, {"ok": True, "name": name, "backups": list_backups()})


def api_restore(handler: WbsHttpHandler, req: dict) -> None:
    """시스템 백업으로 되돌리기 (관리자, 되돌리기 전 상태를 먼저 백업)"""
    u = _admin(handler, req)
    before = restore(str(req.get("name") or ""), u["empNo"])
    audit.by(handler, u, "RESTORE", str(req.get("name") or ""), f"복원 전 자동 백업: {before}", "")
    handler.send_json(200, {"ok": True, "before": before, "backups": list_backups()})


def api_delete(handler: WbsHttpHandler, req: dict) -> None:
    """시스템 백업 지우기 (관리자)"""
    _admin(handler, req)
    _path(str(req.get("name") or "")).unlink(missing_ok=True)
    handler.send_json(200, {"ok": True, "backups": list_backups()})


def api_settings(handler: WbsHttpHandler, req: dict) -> None:
    """자동 백업 설정 읽기 · 바꾸기 (관리자)"""
    _admin(handler, req)
    cfg = auto_settings()
    cfg.update(
        {
            "enabled": bool(req.get("enabled")),
            "withFiles": bool(req.get("withFiles")),
            "hours": max(1, min(24 * 30, to_int(req.get("hours")) or 24)),
            "keep": max(1, min(365, to_int(req.get("keep")) or 14)),
        }
    )
    meta.write("auto_backup", cfg)
    handler.send_json(200, {"ok": True, "auto": cfg})


def download(handler: WbsHttpHandler) -> None:
    q = urllib.parse.parse_qs(urllib.parse.urlparse(handler.path).query)
    try:
        u = _admin(handler)
        path = _path((q.get("name") or [""])[0])
        if not path.exists():
            raise AuthError("백업 파일을 찾을 수 없습니다.", 404)
        audit.guard_download(handler, u, "시스템 백업", path.name)
    except AuthError as ae:
        handler.send_auth_error(ae)
        return
    handler.send_response(200)
    handler.send_header("Content-Type", "application/octet-stream")
    handler.send_header("Content-Length", str(path.stat().st_size))
    handler.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + urllib.parse.quote(path.name, safe=""))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    with open(path, "rb") as f:
        shutil.copyfileobj(f, handler.wfile, 1024 * 256)


def upload(handler: WbsHttpHandler) -> None:
    """PC 에 보관한 시스템 백업(zip)을 서버 백업 목록에 올림 (복원은 목록에서)"""
    try:
        length = body_length(handler.headers)
        u = _admin(handler)
        if length <= 0 or length > MAX_UPLOAD:
            raise AuthError("백업 파일 크기가 올바르지 않습니다.", 413)
        BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        name = f"system_{now_dt().strftime('%Y%m%d_%H%M%S')}_uploaded.zip"
        path = BACKUP_DIR / name
        left = length
        with open(path, "wb") as out:
            while left > 0:
                chunk = handler.rfile.read(min(1024 * 256, left))
                if not chunk:
                    break
                out.write(chunk)
                left -= len(chunk)
        if left > 0 or not _manifest(path):
            path.unlink(missing_ok=True)
            raise AuthError("IOSTAR-PM 시스템 백업(zip) 파일이 아닙니다.", 400)
        write_server_log(f"[BACKUP] uploaded {name} by {u['empNo']}")
        handler.send_json(200, {"ok": True, "name": name, "backups": list_backups()})
    except AuthError as ae:
        handler.close_connection = True
        handler.send_auth_error(ae)


ROUTES = {
    "/api/admin/backup/list": api_list,
    "/api/admin/backup/create": api_create,
    "/api/admin/backup/restore": api_restore,
    "/api/admin/backup/delete": api_delete,
    "/api/admin/backup/settings": api_settings,
}
_ = settings

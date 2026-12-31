# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 프로젝트 복원 지점(스냅샷) — 서버 저장

올리기 · 복원 · 초기화 직전에 화면이 만든 프로젝트 스냅샷을 서버(data/snapshots/<프로젝트>/)에 보관 → 다른 PC 에서도 복원
프로젝트마다 최근 30개 보관. 권한: 그 프로젝트의 PM · 관리자 (관리자는 모든 프로젝트 목록)

  POST /api/snapshots/save {projectId, meta, payload} | list {projectId | all} | get {projectId, id} | delete
    {projectId, id}
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, TYPE_CHECKING

from .common import AuthError
from .permission import require_active
from .logger import write_server_log
from .settings import DATA_DIR
from .store import Store

if TYPE_CHECKING:
    from .handler import WbsHttpHandler

SNAP_DIR = DATA_DIR / "snapshots"
ID_RE = re.compile(r"^[A-Za-z0-9_\-]{1,80}$")
KEEP = 30


def _dir(pid: str) -> Path:
    if not ID_RE.match(str(pid or "")):
        raise AuthError("프로젝트가 올바르지 않습니다.", 400)
    return SNAP_DIR / pid


def _file(pid: str, sid: Any) -> Path:
    if not ID_RE.match(str(sid or "")):
        raise AuthError("스냅샷 ID 가 올바르지 않습니다.", 400)
    return _dir(pid) / f"{sid}.json"


def _list(pid: str) -> list:
    d = _dir(pid)
    out = []
    if d.exists():
        for p in d.glob("*.json"):
            try:
                with open(p, encoding="utf-8") as f:
                    out.append(json.load(f).get("meta") or {})
            except (OSError, ValueError, AttributeError) as ex:   # 못 읽음 · JSON 이 아님 · 모양이 다름
                write_server_log(f"[WARN] Unreadable restore point {p.name}: {ex}")
    return sorted(out, key=lambda m: str(m.get("createdAt", "")), reverse=True)


def _full_payload(payload: Any, pid: str) -> Any:
    """복원 지점은 본문까지 (화면은 본문 없이 머리만 가진 주간보고 · 회의가 있음)"""
    data = payload.get("data") if isinstance(payload, dict) and isinstance(payload.get("data"), dict) else payload
    Store.fill_lite(data, pid)
    return payload


def api_save(handler: WbsHttpHandler, req: dict) -> None:
    pid = str(req.get("projectId") or "")
    u = handler.require_project_manager(pid)
    require_active(u)
    meta = dict(req.get("meta") or {})
    sid = str(meta.get("id") or "")
    path = _file(pid, sid)
    meta.update({"projectId": pid, "savedBy": u["empNo"]})
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"meta": meta, "payload": _full_payload(req.get("payload") or {}, pid)}, f, ensure_ascii=False)
    for m in _list(pid)[KEEP:]:
        _file(pid, m.get("id")).unlink(missing_ok=True)
    handler.send_json(200, {"ok": True})


def api_list(handler: WbsHttpHandler, req: dict) -> None:
    """스냅샷(복원 지점) 목록"""
    if req.get("all"):
        handler.require_user(roles={"SYS_ADMIN"}, req=req)
        out = []
        if SNAP_DIR.exists():
            for d in SNAP_DIR.iterdir():
                if d.is_dir() and ID_RE.match(d.name):
                    out += _list(d.name)
        out.sort(key=lambda m: str(m.get("createdAt", "")), reverse=True)
        handler.send_json(200, {"ok": True, "snapshots": out})
        return
    pid = str(req.get("projectId") or "")
    handler.require_project_manager(pid)
    handler.send_json(200, {"ok": True, "snapshots": _list(pid)})


def api_get(handler: WbsHttpHandler, req: dict) -> None:
    """스냅샷(복원 지점) 하나 읽기"""
    pid = str(req.get("projectId") or "")
    handler.require_project_manager(pid)
    path = _file(pid, req.get("id"))
    if not path.exists():
        raise AuthError("스냅샷을 찾을 수 없습니다.", 404)
    with open(path, encoding="utf-8") as f:
        handler.send_json(200, dict(json.load(f), ok=True))


def api_delete(handler: WbsHttpHandler, req: dict) -> None:
    """스냅샷(복원 지점) 지우기"""
    pid = str(req.get("projectId") or "")
    require_active(handler.require_project_manager(pid))
    _file(pid, req.get("id")).unlink(missing_ok=True)
    handler.send_json(200, {"ok": True})


ROUTES = {
    "/api/snapshots/save": api_save,
    "/api/snapshots/list": api_list,
    "/api/snapshots/get": api_get,
    "/api/snapshots/delete": api_delete,
}

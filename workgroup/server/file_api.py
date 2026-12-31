# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 첨부파일 API

  POST /api/files/upload?ownerType=&ownerId=&system=&name=   본문 = 파일 내용 그대로 (JSON 아님)
  GET  /api/files/download?id=                               내려받기
  POST /api/files/summary                                    대상별 파일 수 · 사용량 · 정책
  POST /api/files/list     {ownerType, ownerId} | {trash:true}
  POST /api/files/delete   {id}      휴지통으로
  POST /api/files/restore  {id}      되살리기 (PM · 관리자)
  POST /api/files/purge    {id}      완전 삭제 (PM · 관리자)
"""
from __future__ import annotations

import shutil
import urllib.parse
from typing import TYPE_CHECKING

from . import audit
from .common import AuthError
from .files import FileStore, manager_only
from .permission import require_active
from .request_body import body_length
from .settings import FILE_MAX_BYTES

if TYPE_CHECKING:
    from .handler import WbsHttpHandler


def _file_of(handler: WbsHttpHandler, user: dict, req: dict) -> dict:
    f = FileStore.get(user["projectId"], str(req.get("id") or ""))
    if not f:
        raise AuthError("파일을 찾을 수 없습니다.", 404)
    return f


def upload(handler: WbsHttpHandler) -> None:
    """파일 올리기 — 본문을 디스크로 바로 흘려 저장 (메모리에 통째로 올리지 않음)"""
    q = urllib.parse.parse_qs(urllib.parse.urlparse(handler.path).query)
    arg = lambda k: (q.get(k) or [""])[0]  # noqa: E731
    try:
        length = body_length(handler.headers)
        user = handler.require_user()
        FileStore.check_owner(arg("ownerType"), arg("ownerId"))
        if length > FILE_MAX_BYTES:
            raise AuthError(f"파일이 너무 큽니다. (파일 1개 최대 {FILE_MAX_BYTES // 1024 // 1024}MB)", 413, "FILE_TOO_LARGE")
        system = FileStore.require_write(user, arg("ownerType"), arg("ownerId"), arg("system"))
        f = FileStore.save_stream(user, arg("ownerType"), arg("ownerId"), system, arg("name"), handler.rfile, length)
        FileStore.purge_expired()
        handler.send_json(200, {"ok": True, "file": FileStore.public(f)})
    except AuthError as ae:
        handler.close_connection = True  # 읽지 않은 본문이 남아 있을 수 있음
        handler.send_auth_error(ae)


def download(handler: WbsHttpHandler) -> None:
    q = urllib.parse.parse_qs(urllib.parse.urlparse(handler.path).query)
    try:
        user = handler.require_user()
        f = _file_of(handler, user, {"id": (q.get("id") or [""])[0]})
        if f["deletedAt"]:
            manager_only(user)
        FileStore.visible(user, f["ownerType"], f["ownerId"], [f])
        path = FileStore.open_path(f)
        audit.guard_download(handler, user, "첨부 파일", f["name"])
    except AuthError as ae:
        handler.send_auth_error(ae)
        return
    handler.send_response(200)
    handler.send_header("Content-Type", "application/octet-stream")
    handler.send_header("Content-Length", str(path.stat().st_size))
    handler.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + urllib.parse.quote(f["name"], safe=""))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    with open(path, "rb") as src:
        shutil.copyfileobj(src, handler.wfile, 65536)


def api_summary(handler: WbsHttpHandler, req: dict) -> None:
    user = handler.require_user(req=req)
    FileStore.purge_expired()
    out = FileStore.summary(user["projectId"])
    out.update({"ok": True, "policy": FileStore.policy()})
    handler.send_json(200, out)


def api_list(handler: WbsHttpHandler, req: dict) -> None:
    user = handler.require_user(req=req)
    if req.get("trash"):
        manager_only(user)
        files = FileStore.list(user["projectId"], trash=True)
    else:
        owner_type, owner_id = str(req.get("ownerType") or ""), str(req.get("ownerId") or "")
        FileStore.check_owner(owner_type, owner_id)
        files = FileStore.visible(user, owner_type, owner_id, FileStore.list(user["projectId"], owner_type, owner_id))
    handler.send_json(200, {"ok": True, "files": [FileStore.public(f) for f in files], "policy": FileStore.policy()})


def api_delete(handler: WbsHttpHandler, req: dict) -> None:
    user = handler.require_user(req=req)
    require_active(user)
    f = _file_of(handler, user, req)
    FileStore.require_write(user, f["ownerType"], f["ownerId"], f["system"], file=f)
    FileStore.trash(user, f)
    handler.send_json(200, {"ok": True})


def api_restore(handler: WbsHttpHandler, req: dict) -> None:
    user = handler.require_user(req=req)
    manager_only(user)
    require_active(user)
    f = _file_of(handler, user, req)
    FileStore.restore(user, f)
    handler.send_json(200, {"ok": True})


def api_purge(handler: WbsHttpHandler, req: dict) -> None:
    user = handler.require_user(req=req)
    manager_only(user)
    require_active(user)
    f = _file_of(handler, user, req)
    if not f["deletedAt"]:
        raise AuthError("휴지통에 있는 파일만 완전 삭제할 수 있습니다.", 400)
    FileStore.purge(f, user["empNo"])
    handler.send_json(200, {"ok": True})


ROUTES = {
    "/api/files/summary": api_summary,
    "/api/files/list": api_list,
    "/api/files/delete": api_delete,
    "/api/files/restore": api_restore,
    "/api/files/purge": api_purge,
}

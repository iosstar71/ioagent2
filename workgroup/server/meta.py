# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 서버 전체에 하나뿐인 설정 (TB_META — 시스템 타이틀 · 가입 승인 · 자동 백업)

  다른 저장과 한 transaction 으로 묶이는 표시(membership_v3 · mirror_schema · second_admin)는 그 저장을 하는 곳에서 바로 씀
"""
from __future__ import annotations

import json
from typing import Any

from . import db
from .logger import write_server_log
from .settings import DB_LOCK


def read(key: str, default: Any) -> dict:
    """저장된 값을 default 위에 덮어 돌려줌 (없거나 읽을 수 없으면 default)"""
    conn = db.connect()
    try:
        row = conn.execute("SELECT META_VALUE FROM TB_META WHERE META_KEY = ?", (key,)).fetchone()
    finally:
        conn.close()
    try:
        return dict(default, **json.loads(row[0])) if row else dict(default)
    except (TypeError, ValueError) as error:
        write_server_log(f"[WARN] TB_META {key} cannot be read - using the default: {error}", level="WARN")
        return dict(default)


def write(key: str, value: Any) -> None:
    with DB_LOCK:
        conn = db.connect()
        try:
            db.upsert(
                conn.cursor(),
                "TB_META",
                {"META_KEY": key, "META_VALUE": json.dumps(value, ensure_ascii=False)},
                ["META_KEY"],
            )
            conn.commit()
        finally:
            conn.close()


def system_title() -> str:
    """시스템 타이틀 (Admin > 시스템 설정, 모든 멤버 공통)"""
    return str(read("system_title", {"title": ""}).get("title") or "")[:40]


def signup_approval() -> bool:
    """스스로 가입한 멤버를 관리자 · PM 이 승인해야 들어오게 할지 — Admin > 시스템 설정 에서 정함 (처음 값 끔 = 승인 없이 바로)"""
    return bool(read("signup_approval", {"on": False}).get("on"))

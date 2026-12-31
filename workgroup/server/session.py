# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 멤버 선택 세션 · 멤버 선택 시도 제한"""
from __future__ import annotations

import secrets
import threading
import time

from .user_store import UserStore
from .settings import SESSION_MAX_SEC, SESSION_TTL_SEC
from .common import AuthError
from .security import must_change_password
from .permission import normalize_role


# ---------------------------------------------------------------------------
# 세션 (메모리 토큰)
# ---------------------------------------------------------------------------
class Sessions:
    _items: dict = {}
    _lock = threading.Lock()

    @classmethod
    def create(cls, user_row: dict, via_sso: bool = False) -> tuple:
        token = secrets.token_urlsafe(32)
        info = {
            "empNo": user_row["empNo"],
            "name": user_row.get("name") or user_row["empNo"],
            "role": normalize_role(user_row.get("role")),
            "subsystem": user_row.get("subsystem") or "",
            "dept": user_row.get("dept", ""),
            "lang": user_row.get("lang", "ko"),
            "mustChange": False if via_sso else must_change_password(user_row),   # 회사 로그인은 이 프로그램의 암호를 쓰지 않음
            "sso": bool(via_sso),
            "exp": time.time() + SESSION_TTL_SEC,
            "until": time.time() + SESSION_MAX_SEC,   # 쓰고 있어도 이 시각이 지나면 다시 로그인
        }
        with cls._lock:
            cls._items = {t: x for t, x in cls._items.items() if not cls._expired(x)}   # 로그아웃 없이 닫은 창의 세션이 쌓이지 않게
            cls._items[token] = info
        return token, info

    @staticmethod
    def _expired(info: dict) -> bool:
        return min(info["exp"], info["until"]) < time.time()

    @classmethod
    def get(cls, token: str) -> dict | None:
        with cls._lock:
            info = cls._items.get(token or "")
            if not info:
                return None
            if cls._expired(info):
                cls._items.pop(token, None)
                return None
            info["exp"] = time.time() + SESSION_TTL_SEC  # 사용 시 연장
            return info

    @classmethod
    def refresh_user(cls, token: str) -> dict | None:
        """권한 변경이 즉시 반영되도록 매 요청 시 최신 사용자 정보로 갱신"""
        info = cls.get(token)
        if not info:
            return None
        row = next((u for u in UserStore.get_users() if str(u.get("empNo", "")).lower() == info["empNo"].lower()), None)
        if not row:
            cls.drop(token)
            return None
        info.update(
            {
                "name": row.get("name") or info["name"],
                "role": normalize_role(row.get("role")),
                "dept": row.get("dept", ""),
                "subsystem": row.get("subsystem") or "",
                "lang": row.get("lang", info.get("lang", "ko")),
                "mustChange": False if info.get("sso") else must_change_password(row),
                "projectRoles": row.get("projectRoles") or {},
            }
        )
        return info

    @classmethod
    def drop(cls, token: str) -> None:
        with cls._lock:
            cls._items.pop(token or "", None)

    @classmethod
    def drop_user(cls, emp: str, keep: str | None = None) -> None:
        """암호를 바꾸거나 초기화하면 그 사람의 다른 로그인을 모두 끊음 (keep: 지금 이 창의 토큰은 남김)"""
        key = str(emp or "").lower()
        with cls._lock:
            cls._items = {t: x for t, x in cls._items.items() if t == keep or str(x.get("empNo", "")).lower() != key}


class LoginThrottle:
    """멤버 ID별 연속 실패 5회 시 60초간 멤버 선택/암호 변경 차단 (무차별 대입 방지)"""
    MAX_NAMES = 5000
    _fails: dict = {}
    _lock = threading.Lock()

    @classmethod
    def check(cls, emp: str) -> None:
        with cls._lock:
            cnt, until = cls._fails.get(emp.lower(), (0, 0))
            if until > time.time():
                raise AuthError(f"멤버 선택 5회 실패로 {int(until - time.time())}초 후 다시 시도할 수 있습니다.", 429)

    @classmethod
    def fail(cls, emp: str) -> bool:
        with cls._lock:
            if len(cls._fails) >= cls.MAX_NAMES:   # 없는 ID 를 바꿔 가며 넣어도 끝없이 쌓이지 않게 — 잠긴 것만 남김
                cls._fails = {k: v for k, v in cls._fails.items() if v[1] > time.time()}
            cnt = cls._fails.get(emp.lower(), (0, 0))[0] + 1
            cls._fails[emp.lower()] = (0, time.time() + 60) if cnt >= 5 else (cnt, 0)
            return cnt >= 5   # 이번 실패로 잠김 (감사 로그에 남김)

    @classmethod
    def ok(cls, emp: str) -> None:
        with cls._lock:
            cls._fails.pop(emp.lower(), None)


def public_user(info: dict) -> dict:
    out = {k: info.get(k) for k in ("empNo", "name", "role", "subsystem", "dept", "lang", "projectId", "baseRole")}
    out["noDownload"] = bool(info.get("noDownload"))
    out["mustChangePassword"] = bool(info.get("mustChange"))
    return out

# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 공통: 오류 형식 · 시각 · 역할 상수"""
from __future__ import annotations

import datetime
import math
import re
from typing import Any
from zoneinfo import ZoneInfo

from .settings import APP_CONFIG, DEFAULT_PROJECT, GLOBAL_KEYS, shared_json


def dkey(pid: str, key: str) -> str:
    """데이터셋 저장 키: 기본 프로젝트·공통 데이터는 키 그대로, 그 밖은 '프로젝트ID::키'"""
    return key if (key in GLOBAL_KEYS or pid == DEFAULT_PROJECT) else f"{pid}::{key}"


# 관리자 역할 = 권한 표(permissions.js PERM-JSON)의 write.master — 화면 Permission.isManager 와 같은 정의
MANAGER_ROLES = set(shared_json("permissions.js", "PERM-JSON")["write"]["master"])
USER_SELF_FIELDS = {"name", "dept", "lang"}


# 멤버 ID 규칙 — 가입 · 관리 화면 · 회사 로그인이 모두 이것만 씀
EMP_NO_RE = re.compile(r"^[A-Za-z0-9_.\-]{2,30}$")


def fit(value: Any, limit: int, label: str) -> str:
    """앞뒤 빈칸을 뺀 글. 길면 말없이 자르지 않고 알림 (잘린 값이 저장되면 넣은 사람이 모름)"""
    text = str(value or "").strip()
    if len(text) > limit:
        raise AuthError(f"{label}은(는) {limit}자까지 넣을 수 있습니다. (지금 {len(text)}자)", 400)
    return text


def to_int(value: Any, default: int = 0) -> int:
    """화면 · 파일에서 온 값 → 정수 (숫자가 아니면 default — 한 행의 잘못된 값으로 저장 전체가 멈추지 않게)"""
    try:
        number = int(float(value))
    except (TypeError, ValueError, OverflowError):
        return default
    return number if abs(number) < 2 ** 63 else default   # DB 정수 칸에 들어가지 않는 값


def to_float(value: Any) -> float:
    """숫자로 읽음 — 숫자가 아니거나 끝없는 값(nan · inf)은 0 (저장하면 화면이 그 자료를 읽지 못함)"""
    try:
        number = float(value or 0)
    except (TypeError, ValueError, OverflowError):
        return 0.0
    return number if math.isfinite(number) else 0.0


class SecurityError(Exception):
    """보안 정책 위반"""


class AuthError(Exception):
    """인증 필요 / 권한 없음"""

    def __init__(self, message: str, status: int = 401, code: str = "", extra: dict | None = None) -> None:
        super().__init__(message)
        self.extra = extra or {}   # 답에 함께 보낼 값 (예: 로그인 때 고를 수 있는 보관 프로젝트)
        self.status = status
        self.code = code


# 프로젝트 시간대 (app.ini [app] timezone) — 서버 PC 가 어느 나라에 있든 기록 시각은 이 시간대 하나로.
#  "Asia/Seoul" 같은 이름 또는 "+09:00" 같은 UTC 차이. 비우면 서버 PC 의 시간.
#  Windows 의 파이썬에는 시간대 자료(tzdata)가 없을 수 있어, 서머타임 없는 흔한 시간대는 UTC 차이로 바꿔 씀
FIXED_ZONES = {
    "Asia/Seoul": 540,
    "Asia/Tokyo": 540,
    "Asia/Shanghai": 480,
    "Asia/Hong_Kong": 480,
    "Asia/Taipei": 480,
    "Asia/Singapore": 480,
    "Asia/Manila": 480,
    "Asia/Kuala_Lumpur": 480,
    "Asia/Ho_Chi_Minh": 420,
    "Asia/Bangkok": 420,
    "Asia/Jakarta": 420,
    "Asia/Kolkata": 330,
    "Asia/Dubai": 240,
    "UTC": 0,
    "Etc/UTC": 0,
}


def tz_name() -> str:
    """app.ini 에 적은 시간대 (비었으면 서버 PC 시간)"""
    return str(APP_CONFIG.get("timezone", "")).strip()


def project_tz(name: str | None = None) -> datetime.tzinfo | None:
    """설정 값 → tzinfo (없거나 읽지 못하면 None = 서버 PC 시간)"""
    v = tz_name() if name is None else name.strip()
    if not v:
        return None
    m = re.fullmatch(r"(?:UTC|GMT)?([+-])(\d{1,2}):?(\d{2})?", v)
    if m:
        mins = int(m.group(2)) * 60 + int(m.group(3) or 0)
        return datetime.timezone(datetime.timedelta(minutes=mins if m.group(1) == "+" else -mins), v)
    try:
        return ZoneInfo(v)
    except (KeyError, ValueError, OSError):   # 시간대 자료가 없는 PC · 없는 이름
        if v in FIXED_ZONES:
            return datetime.timezone(datetime.timedelta(minutes=FIXED_ZONES[v]), v)
        return None


TZ = project_tz()


def tz_unknown() -> bool:
    """적어 둔 시간대를 이 PC 에서 읽지 못했나 — 로그 폴더가 정해진 뒤 서버가 알림을 남김 (main.py)"""
    return TZ is None and bool(tz_name())


def now_dt(zone: str = "") -> datetime.datetime:
    """app.ini 시간대의 지금 (시간대 표시 없는 datetime — 기록 · 파일 이름용). zone = 프로젝트 설정의 시간대가 있으면 그것으로"""
    tz = (project_tz(zone) if zone else None) or TZ
    return datetime.datetime.now(tz).replace(tzinfo=None) if tz else datetime.datetime.now()


def from_ts(ts: float) -> datetime.datetime:
    """time.time() 값 → 프로젝트 시간대의 datetime"""
    return datetime.datetime.fromtimestamp(ts, TZ).replace(tzinfo=None) if TZ else datetime.datetime.fromtimestamp(ts)


def now_str() -> str:
    return now_dt().strftime("%Y-%m-%d %H:%M:%S")

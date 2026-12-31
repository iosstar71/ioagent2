# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 요청 본문 읽기 — 길이 · JSON · 모양을 여기 한 곳에서 확인 (틀리면 400, API 함수는 맞는 모양만 받음)"""
from __future__ import annotations

import json
import math
import re
from email.message import Message
from io import BufferedIOBase
from typing import Any

from . import week_actual
from .common import AuthError
from .settings import DATASETS, MAX_BODY_BYTES, WHOLE

# 요청에 담는 묶음 · 목록의 모양 (모든 API 공통 — 글자 칸은 쓰는 곳에서 str 로 읽음)
SHAPES: dict[str, type] = {
    "changes": dict,
    "user": dict,
    "meta": dict,
    "payload": dict,
    "ids": list,
    "scopes": list,
}
# 나누지 않고 통째로 저장하는 자료의 모양 (적지 않은 것은 행 목록)
WHOLE_SHAPES: dict[str, type | tuple] = {"projectConfig": dict, "theme": str, "processTypes": (dict, list)}
# 짝을 잃은 이모지 반쪽이 있을 수 있는 본문인가 (정상 이모지도 \u 로 적을 수 있어 풀어 본 뒤 고침)
_SURROGATE = re.compile(rb"\\u[dD][89a-fA-F]")


def bad_request(message: str) -> AuthError:
    return AuthError(message, 400, "BAD_REQUEST")


def body_length(headers: Message) -> int:
    """본문 길이. 숫자가 아니거나 음수면 400 — 음수로 읽으면 연결이 끝날 때까지 크기 제한 없이 받게 됨"""
    text = str(headers.get("Content-Length") or "0").strip()
    if not re.fullmatch(r"[0-9]{1,18}", text):
        raise bad_request("요청 길이(Content-Length)가 올바르지 않습니다.")
    return int(text)


def _finite_number(text: str) -> float:
    """요청 JSON 의 소수 — 끝없는 값(NaN · Infinity · 1e999)은 거절. 저장하면 표준 JSON 이 아니어서 화면이 그 자료를 읽지 못함"""
    value = float(text)
    if not math.isfinite(value):
        raise ValueError(f"not a finite number: {text}")
    return value


def _mend(value: Any) -> Any:
    """잘린 이모지 반쪽 → 「�」 — UTF-8 로 적을 수 없는 글자라 하나만 있어도 저장 전체가 멈춤"""
    if isinstance(value, str):
        return value.encode("utf-16", "surrogatepass").decode("utf-16", "replace")
    if isinstance(value, list):
        return [_mend(item) for item in value]
    if isinstance(value, dict):
        return {_mend(key): _mend(item) for key, item in value.items()}
    return value


def read_json(headers: Message, stream: BufferedIOBase) -> dict:
    """요청 본문 → 묶음(object)"""
    length = body_length(headers)
    if length > MAX_BODY_BYTES:
        raise AuthError("요청 데이터 크기가 허용 한도(15MB)를 초과했습니다.", 413)
    try:
        raw = stream.read(length) if length else b"{}"
        req = json.loads(raw.decode("utf-8"), parse_float=_finite_number, parse_constant=_finite_number)
        if _SURROGATE.search(raw):
            req = _mend(req)
    except (OSError, ValueError, RecursionError) as e:   # 끊긴 전송 · JSON 이 아님 · 너무 깊은 JSON
        raise bad_request("잘못된 JSON 요청 형식입니다.") from e
    if not isinstance(req, dict):
        raise bad_request("잘못된 JSON 요청 형식입니다.")
    for name, shape in SHAPES.items():
        if req.get(name) is not None and not isinstance(req[name], shape):
            raise bad_request(f"요청 값의 모양이 올바르지 않습니다. ({name})")
    return req


def _part_ok(key: str, part: str, value: Any) -> bool:
    """저장할 파티션 하나의 모양: 서브시스템 = 행 목록 · 행 하나 = 묶음 · 통째 = 그 자료의 모양 (None = 지움)"""
    if value is None:
        return True
    if part == WHOLE and key in WHOLE_SHAPES:
        return isinstance(value, WHOLE_SHAPES[key])
    if DATASETS[key]["part"] in (None, "system"):
        return isinstance(value, list) and all(
            isinstance(row, dict) and (key != "actualsData" or week_actual.shape_ok(row)) for row in value
        )
    return isinstance(value, dict)


def _patch_ok(items: Any) -> bool:
    """허용 칸만 고치는 저장: [{id, uid, set: {칸: 값}, was: {칸: 값}}]"""
    return isinstance(items, list) and all(
        isinstance(item, dict) and all(isinstance(item.get(name) or {}, dict) for name in ("set", "was"))
        for item in items
    )


def check_changes(changes: dict) -> None:
    """저장할 자료의 모양 {자료: {parts, base, patch}} — 틀리면 아무것도 저장하지 않고 400"""
    for key, change in changes.items():
        if key not in DATASETS:
            continue
        if not isinstance(change, dict) or not all(
            isinstance(change.get(name) or {}, dict) for name in ("parts", "base", "patch")
        ):
            raise bad_request(f"저장할 자료의 모양이 올바르지 않습니다. ({key})")
        wrong = [p for p, value in (change.get("parts") or {}).items() if not _part_ok(key, p, value)]
        wrong += [p for p, items in (change.get("patch") or {}).items() if not _patch_ok(items)]
        if wrong:
            raise bad_request(f"저장할 자료의 모양이 올바르지 않습니다. ({key} · {wrong[0]})")

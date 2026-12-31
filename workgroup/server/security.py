# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 암호 해시 (PBKDF2)"""
from __future__ import annotations

import hashlib
import hmac
import secrets
from typing import Any

from . import settings
from .settings import PWD_RECORD_PREFIX, PWD_SALT


def hash_password(plain: str) -> str:
    return hashlib.sha256((plain + PWD_SALT).encode("utf-8")).hexdigest()


DEFAULT_PWD_HASH = hash_password("1234")
# 서버는 암호 원문을 받지 않음 — 길이 · 조합은 화면이 막고, 서버는 자주 쓰는 약한 암호만 막음 (API 를 직접 부르는 경우)
WEAK_PWD_HASHES = {
    hash_password(p)
    for p in (
        "1",
        "1234",
        "1111",
        "0000",
        "12345678",
        "123456789",
        "11111111",
        "00000000",
        "password",
        "password1",
        "qwer1234",
        "admin1234",
        "abcd1234",
        "qwerty",
        "1q2w3e4r",
        "a1234567",
        "test1234",
    )
}


def weak_pwd(client_hash: str) -> bool:
    return str(client_hash or "").lower() in WEAK_PWD_HASHES


def is_pwd_record(value: Any) -> bool:
    return isinstance(value, str) and value.startswith(PWD_RECORD_PREFIX)


def is_client_hash(value: Any) -> bool:
    v = str(value or "")
    return len(v) == 64 and all(c in "0123456789abcdef" for c in v.lower())


def make_pwd_record(client_hash: str, iterations: int | None = None) -> str:
    it = int(iterations or settings.PBKDF2_ITERATIONS)
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", str(client_hash).lower().encode("ascii"), salt, it)
    return f"{PWD_RECORD_PREFIX}{it}${salt.hex()}${dk.hex()}"


def verify_pwd(stored: Any, client_hash: str) -> bool:
    """저장값(빈 값=초기 암호 / PBKDF2 레코드 / 예전 SHA-256)과 브라우저 1차 해시 비교 (상수 시간)"""
    ch = str(client_hash or "").lower()
    if not is_client_hash(ch):
        return False
    if not stored:
        return hmac.compare_digest(ch, DEFAULT_PWD_HASH)
    if is_pwd_record(stored):
        try:
            _, it, salt_hex, dk_hex = stored.split("$")
            dk = hashlib.pbkdf2_hmac("sha256", ch.encode("ascii"), bytes.fromhex(salt_hex), int(it))
            return hmac.compare_digest(dk.hex(), dk_hex)
        except (ValueError, TypeError):
            return False
    return hmac.compare_digest(str(stored).lower(), ch)


def must_change_password(row: dict | None) -> bool:
    """초기 암호(1234) 사용 중이거나 관리자가 지정한 임시 암호이면 첫 멤버 선택 시 변경 필수"""
    return not (row or {}).get("pwdHash") or bool((row or {}).get("pwdTemp"))

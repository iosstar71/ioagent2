# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 회사 공통 로그인(SSO 토큰) — 토큰으로 "누구인지(사번 · 이름 · 부서)"만 알아냄

 권한(관리자 · PM · PL · 멤버, 담당 서브시스템)은 지금처럼 이 프로그램 안에서 정한다 (Admin > 전체 멤버, 프로젝트 설정 > 멤버).
 사내 플랫폼에 맞출 때 고치는 곳:
   1) conf/app.ini [sso] 의 값 (토큰이 오는 곳 · 확인 방법 · 항목 이름)
   2) 그래도 안 맞으면 sso_mode=custom 으로 두고 server/sso_custom.py 의 identify() 하나만 고친다
 이 파일의 나머지(토큰 찾기 · 확인 · 사용자 찾기/자동 등록)는 고치지 않아도 되게 만들었다. 시험: tools/tests/test_server_api.py 의 SsoTest
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import json
import math
import time
import urllib.error
import urllib.request
from http.client import HTTPException
from http.cookies import CookieError, SimpleCookie
from typing import Any, TYPE_CHECKING

from .common import AuthError
from .permission import is_sys_admin
from .settings import BASE_DIR, config_float, config_on, load_app_config

if TYPE_CHECKING:
    from .handler import WbsHttpHandler

MODES = ("jwt", "introspect", "header", "custom")
LOCAL_LOGIN = ("admin_only", "all", "off")


def config() -> dict:
    """app.ini [sso] (키 이름은 sso_ 로 시작 — 다른 구역과 겹치지 않게)"""
    c = load_app_config(BASE_DIR)
    g = lambda k, d="": str(c.get("sso_" + k, d) or d).strip()
    mode = g("mode", "introspect").lower()
    local = g("local_login", "admin_only").lower()
    return {
        "enabled": config_on("sso_enabled", cfg=c),
        "mode": mode if mode in MODES else "introspect",
        "token_cookie": g("token_cookie"),
        "token_header": g("token_header"),
        "token_query": g("token_query"),
        "token_storage": g("token_storage"),
        "jwt_secret": g("jwt_secret"),
        "jwt_issuer": g("jwt_issuer"),
        "introspect_url": g("introspect_url"),
        "introspect_timeout": config_float("sso_introspect_timeout", 5.0, 0.5, 60.0, c),
        "user_header": g("user_header", "X-User-Id"),
        "trusted_proxies": g("trusted_proxies", "127.0.0.1").split(),
        "field_emp": g("field_emp", "sub"),
        "field_name": g("field_name", "name"),
        "field_dept": g("field_dept", "dept"),
        "auto_register": config_on("sso_auto_register", True, cfg=c),
        "local_login": local if local in LOCAL_LOGIN else "admin_only",
        "login_url": g("login_url"),
    }


def client_config() -> dict:
    """화면(APP_CONFIG.sso)에 알려 줄 것 — 비밀값(jwt_secret 등)은 넣지 않는다"""
    c = config()
    if not c["enabled"]:
        return {"enabled": False}
    return {"enabled": True, "localLogin": c["local_login"], "loginUrl": c["login_url"],
            "tokenQuery": c["token_query"], "tokenStorage": c["token_storage"]}


def local_login_allowed(row: dict | None, cfg: dict | None = None) -> bool:
    """멤버 ID · 암호 로그인을 받을지 (SSO 를 켜면 기본은 관리자 비상용만)"""
    cfg = cfg or config()
    if not cfg["enabled"] or cfg["local_login"] == "all":
        return True
    if cfg["local_login"] == "off":
        return False
    return is_sys_admin(row)


# ---------------------------------------------------------------------------
# 1) 토큰 찾기: 요청 본문 ssoToken → 설정한 머리 → 설정한 쿠키 → Authorization: Bearer
# ---------------------------------------------------------------------------
def extract_token(handler: WbsHttpHandler, req: dict, cfg: dict) -> str:
    tok = str((req or {}).get("ssoToken") or "").strip()
    if tok:
        return tok
    if cfg["token_header"]:
        tok = str(handler.headers.get(cfg["token_header"], "") or "").strip()
        if tok.lower().startswith("bearer "):
            tok = tok[7:].strip()
        if tok:
            return tok
    if cfg["token_cookie"]:
        jar = SimpleCookie()
        try:
            jar.load(handler.headers.get("Cookie", "") or "")
        except CookieError:   # 읽을 수 없는 쿠키 = 없음
            jar = SimpleCookie()
        if cfg["token_cookie"] in jar:
            return jar[cfg["token_cookie"]].value.strip()
    auth = str(handler.headers.get("Authorization", "") or "")
    return auth[7:].strip() if auth.lower().startswith("bearer ") else ""


def _pick(data: Any, path: str) -> Any:
    """'data.user.empNo' 처럼 점으로 안쪽 항목"""
    cur = data
    for k in [p for p in str(path or "").split(".") if p]:
        if not isinstance(cur, dict):
            return None
        cur = cur.get(k)
    return cur


def _identity(data: Any, cfg: dict) -> dict:
    emp = _pick(data, cfg["field_emp"])
    if emp in (None, ""):
        raise AuthError(
            f"회사 로그인 정보에 사번 항목({cfg['field_emp']})이 없습니다. app.ini 의 sso_field_emp 를 확인하세요.",
            401,
            "SSO_NO_EMP",
        )
    return {"empNo": str(emp).strip(), "name": str(_pick(data, cfg["field_name"]) or "").strip(),
            "dept": str(_pick(data, cfg["field_dept"]) or "").strip()}


# ---------------------------------------------------------------------------
# 2) 확인 방법
# ---------------------------------------------------------------------------
def _b64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def verify_jwt(token: str, cfg: dict) -> dict:
    """HS256 서명 · 만료(exp) · 발급자(iss) 확인 — RS256 등 다른 방식이면 custom 으로"""
    if not cfg["jwt_secret"]:
        raise AuthError("app.ini 의 sso_jwt_secret 이 비어 있습니다.", 500, "SSO_CONFIG")
    try:
        head_b, body_b, sig_b = token.split(".")
        head = json.loads(_b64(head_b))
        body = json.loads(_b64(body_b))
        sig = _b64(sig_b)
    except ValueError as e:   # 조각 수 · base64 · 글자 · JSON 이 틀린 토큰
        raise AuthError("회사 로그인 토큰 형식이 올바르지 않습니다.", 401, "SSO_BAD_TOKEN") from e
    if not isinstance(head, dict) or not isinstance(body, dict):
        raise AuthError("회사 로그인 토큰 형식이 올바르지 않습니다.", 401, "SSO_BAD_TOKEN")
    if str(head.get("alg", "")).upper() != "HS256":
        raise AuthError(f"지원하지 않는 토큰 서명 방식입니다 ({head.get('alg')}). sso_mode=custom 으로 맞추세요.", 401, "SSO_BAD_TOKEN")
    want = hmac.new(cfg["jwt_secret"].encode("utf-8"), f"{head_b}.{body_b}".encode("ascii"), hashlib.sha256).digest()
    if not hmac.compare_digest(want, sig):
        raise AuthError("회사 로그인 토큰의 서명이 맞지 않습니다.", 401, "SSO_BAD_TOKEN")
    if body.get("exp") is not None and _expires_at(body["exp"]) < time.time():
        raise AuthError("회사 로그인이 만료되었습니다. 다시 로그인하세요.", 401, "SSO_EXPIRED")
    if cfg["jwt_issuer"] and body.get("iss") != cfg["jwt_issuer"]:
        raise AuthError("다른 곳에서 발급한 토큰입니다.", 401, "SSO_BAD_TOKEN")
    return body


def _expires_at(value: Any) -> float:
    """토큰의 만료 시각(초) — 숫자가 아니면 형식이 틀린 토큰 (nan 은 어떤 시각과 견주어도 지나지 않은 것이 되므로 함께 막음)"""
    try:
        at = float(value)
    except (TypeError, ValueError, OverflowError) as e:
        raise AuthError("회사 로그인 토큰 형식이 올바르지 않습니다.", 401, "SSO_BAD_TOKEN") from e
    if not math.isfinite(at):
        raise AuthError("회사 로그인 토큰 형식이 올바르지 않습니다.", 401, "SSO_BAD_TOKEN")
    return at


def verify_introspect(token: str, cfg: dict) -> dict:
    """플랫폼의 확인 주소에 토큰을 보내(Authorization: Bearer) 사용자 정보를 받음 — 200 + JSON 이면 통과"""
    if not cfg["introspect_url"]:
        raise AuthError("app.ini 의 sso_introspect_url 이 비어 있습니다.", 500, "SSO_CONFIG")
    rq = urllib.request.Request(
        cfg["introspect_url"], headers={"Authorization": "Bearer " + token, "Accept": "application/json"}
    )
    try:
        with urllib.request.urlopen(rq, timeout=cfg["introspect_timeout"]) as r:
            data = json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        raise AuthError(f"회사 로그인 확인 실패 ({e.code}). 다시 로그인하세요.", 401, "SSO_REJECTED") from e
    except (OSError, ValueError, HTTPException) as e:   # 연결 · 시간 초과 · 주소 · JSON 오류
        raise AuthError(f"회사 로그인 확인 주소에 연결할 수 없습니다 ({e.__class__.__name__}).", 502, "SSO_UNREACHABLE") from e
    if isinstance(data, dict) and data.get("active") is False:   # OAuth 토큰 확인(RFC 7662) 응답
        raise AuthError("회사 로그인이 만료되었습니다. 다시 로그인하세요.", 401, "SSO_EXPIRED")
    return data


def from_trusted_proxy(ip: str, cfg: dict | None = None) -> bool:
    """믿는 앞단(nginx · 게이트웨이 — app.ini sso_trusted_proxies)의 주소인가"""
    for net in (cfg or config())["trusted_proxies"]:
        try:
            if ipaddress.ip_address(ip) in ipaddress.ip_network(net, strict=False):
                return True
        except ValueError:
            continue
    return False


def client_ip(handler: WbsHttpHandler) -> str:
    """접속한 PC 의 주소. 믿는 앞단을 거쳐 왔으면 앞단이 적어 준 주소(X-Forwarded-For 의 맨 뒤부터 앞단이 아닌 첫 주소)
    — 그 밖에서 온 머리는 누구나 지어낼 수 있어 보지 않음"""
    ip, c = str(handler.client_address[0]), config()
    for hop in reversed(str(handler.headers.get("X-Forwarded-For") or "").split(",")):
        if not from_trusted_proxy(ip, c):
            break
        try:
            ip = str(ipaddress.ip_address(hop.strip()))
        except ValueError:
            break
    return ip


def verify_header(handler: WbsHttpHandler, cfg: dict) -> tuple:
    """앞단 게이트웨이(플랫폼)가 확인을 마치고 사번을 머리에 넣어 주는 방식 — 믿는 주소에서 온 요청만"""
    if not from_trusted_proxy(str(handler.client_address[0]), cfg):
        raise AuthError("믿을 수 있는 앞단(게이트웨이)을 거치지 않은 요청입니다. sso_trusted_proxies 를 확인하세요.", 403, "SSO_UNTRUSTED")
    emp = str(handler.headers.get(cfg["user_header"], "") or "").strip()
    if not emp:
        raise AuthError(f"회사 로그인 정보({cfg['user_header']} 머리)가 없습니다.", 401, "SSO_NO_TOKEN")
    data = {"sub": emp}
    for k in ("name", "dept"):
        v = handler.headers.get(f"{cfg['user_header']}-{k.title()}")
        if v:
            data[k] = v
    cfg = dict(cfg, field_emp="sub", field_name="name", field_dept="dept")
    return data, cfg


def identify(handler: WbsHttpHandler, req: dict) -> dict:
    """요청 → {empNo, name, dept}. 실패하면 AuthError"""
    c = config()
    if not c["enabled"]:
        raise AuthError("회사 공통 로그인이 꺼져 있습니다.", 400, "SSO_OFF")
    if c["mode"] == "header":
        data, c2 = verify_header(handler, c)
        return _identity(data, c2)
    token = extract_token(handler, req, c)
    if c["mode"] == "custom":
        from . import sso_custom   # 여기서 부름: 회사마다 고치는 파일 — 쓰지 않는 곳에서는 그 파일이 틀려도 서버가 켜지게
        out = sso_custom.identify(token, handler.headers, c)
        if not out or not out.get("empNo"):
            raise AuthError("회사 로그인 정보를 확인할 수 없습니다.", 401, "SSO_REJECTED")
        return {
            "empNo": str(out["empNo"]).strip(),
            "name": str(out.get("name") or ""),
            "dept": str(out.get("dept") or ""),
        }
    if not token:
        raise AuthError("회사 로그인 토큰이 없습니다. 회사 포털에서 다시 들어오세요.", 401, "SSO_NO_TOKEN")
    data = verify_jwt(token, c) if c["mode"] == "jwt" else verify_introspect(token, c)
    return _identity(data, c)

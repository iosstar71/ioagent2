# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] HTTP 요청 처리 · API 경로"""
from __future__ import annotations

import urllib.parse
import gzip
import json
import math
import pathlib
import time
import traceback
from http.server import SimpleHTTPRequestHandler
from typing import Any, Iterable

from . import db, meta
from .dataset_io import DatasetIo
from .project_store import ProjectStore
from .user_store import UserStore
from .chat_store import ChatStore
from . import settings
from .settings import (
    APP_CONFIG_URL,
    WEB_DIR,
    app_features,
    APP_NAME,
    BASE_DIR,
    BLOCKED_URL_EXTENSIONS,
    BLOCKED_URL_PREFIXES,
    CSP_PAGES,
    CSP_POLICY,
    DEFAULT_PROJECT,
    EXTRA_ALLOWED_ORIGINS,
    MAX_BODY_BYTES,
    PROJECT_ID_CHARS,
    VERSION,
    config_on,
    load_app_config,
)
from .common import AuthError, MANAGER_ROLES, SecurityError, now_str
from .security import verify_pwd
from .permission import (
    allows,
    can_access_project,
    effective_user,
    field_only,
    is_sys_admin,
    membership,
    project_admin,
    require_active,
)
from . import audit, backup, file_api, locks, project_reset, snapshots, sso, user_admin
from .files import FileStore
from .logger import write_access_log, write_server_log
from .store import Store
from .session import LoginThrottle, Sessions, public_user


def _finite_number(text: str) -> float:
    """요청 JSON 의 소수 — 끝없는 값(NaN · Infinity · 1e999)은 거절. 저장하면 표준 JSON 이 아니어서 화면이 그 자료를 읽지 못함"""
    value = float(text)
    if not math.isfinite(value):
        raise ValueError(f"not a finite number: {text}")
    return value


# ---------------------------------------------------------------------------
# HTTP 핸들러
# ---------------------------------------------------------------------------
class WbsHttpHandler(SimpleHTTPRequestHandler):
    timeout = 60   # 응답 없는 연결은 60초 뒤 닫음 (멈춘 연결이 스레드를 계속 잡고 있지 않게)

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(WEB_DIR), **kwargs)

    # 요청 한 줄은 접속 로그 파일(access_YYYYMMDD.log)에만 — 서버 기록 · 콘솔에 섞지 않음
    #  줄: 주소 · 멤버 · 요청 · 결과 코드 · 보낸 크기 · 걸린 시간 · 프로젝트 (응답을 다 보낸 뒤 한 번)
    def handle_one_request(self) -> None:
        self._acc: dict = {"t0": time.monotonic(), "code": None, "bytes": "-", "who": "-"}
        try:
            super().handle_one_request()
        finally:
            access = self._acc
            if access["code"] is not None:
                ms = int((time.monotonic() - access["t0"]) * 1000)
                pid = (self.headers.get("X-Project-Id") if getattr(self, "headers", None) else "") or "-"
                write_access_log(
                    f'{audit.ip_of(self)} {access["who"]} "{self.requestline}" {access["code"]} {access["bytes"]} '
                    f'{ms}ms project={pid}'
                )

    def log_request(self, code: int | str = "-", size: int | str = "-") -> None:
        self._acc["code"] = getattr(code, "value", code)

    def send_header(self, keyword: str, value: str) -> None:
        if keyword.lower() == "content-length":
            self._acc["bytes"] = value
        super().send_header(keyword, value)

    def log_message(self, fmt: str, *args: Any) -> None:
        # 응답 전에 끊긴 요청 · 잘못된 요청 (send_error) — 그 내용 그대로
        write_access_log(f"{audit.ip_of(self)} {fmt % args}")

    def _origin_allowed(self, origin: str | None) -> bool:
        """같은 서버 주소(Host)에서 연 화면만 API 호출 허용 (+ --allow-origin 으로 지정한 주소)"""
        if not origin or origin == "null":
            return False
        if origin in EXTRA_ALLOWED_ORIGINS:
            return True
        host = (self.headers.get("Host") or "").lower()
        return urllib.parse.urlparse(origin).netloc.lower() == host

    def end_headers(self) -> None:
        origin = self.headers.get("Origin")
        if origin and self._origin_allowed(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
            self.send_header(
                "Access-Control-Allow-Headers", "Content-Type, Authorization, Accept, Origin, X-Project-Id"
            )
        if getattr(self, "_csp", False):
            self.send_header("Content-Security-Policy", CSP_POLICY)
        if getattr(self, "_static", False):
            self.send_header("Cache-Control", "no-cache")
        if settings.TLS_ACTIVE:
            self.send_header("Strict-Transport-Security", "max-age=15552000")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        super().end_headers()

    def send_auth_error(self, error: AuthError) -> None:
        """인증 · 권한 오류의 답 — 파일 올리기 · 내려받기처럼 do_POST 를 거치지 않는 곳도 같은 모양"""
        self.send_json(
            error.status,
            {
                "ok": False,
                "message": str(error),
                "authRequired": error.status == 401,
                "code": error.code,
                "mustChangePassword": error.code == "MUST_CHANGE_PASSWORD",
                **error.extra,
            },
        )

    def send_json(self, status: int, payload: Any) -> None:
        """응답 보내기. 받는 쪽이 이미 연결을 끊었으면(브라우저 닫힘 · 시간 초과 · 보안 프로그램 차단) 한 줄만 기록하고 끝냄
        — 여기서 예외가 다시 나면 오류 처리 중 오류가 연쇄로 나서 로그가 넘치고 서버가 멈춘 것처럼 보임"""
        try:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            # 큰 응답(프로젝트 자료)은 브라우저가 받을 수 있으면 압축 — 자료 JSON 은 1/5 ~ 1/10 로 줄어듦
            gz = len(body) > 4096 and "gzip" in (self.headers.get("Accept-Encoding") or "").lower()
            if gz:
                body = gzip.compress(body, compresslevel=5)
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            if gz:
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Vary", "Accept-Encoding")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError, TimeoutError, OSError) as e:
            self.close_connection = True
            write_server_log(
                f"[NET] Client closed the connection before the response was sent ({e.__class__.__name__}) {self.path}"
            )

    def _token(self) -> str:
        auth = self.headers.get("Authorization", "")
        return auth[7:].strip() if auth.lower().startswith("bearer ") else ""

    def _project_id(self, req: dict | None = None) -> str:
        pid = str((req or {}).get("projectId") or self.headers.get("X-Project-Id") or DEFAULT_PROJECT).strip()
        return pid if pid and len(pid) <= 32 and set(pid) <= PROJECT_ID_CHARS else DEFAULT_PROJECT

    def _signed_in(self, allow_must_change: bool = False) -> dict:
        """로그인한 계정 (프로젝트의 역할은 아직 적용하지 않음) — 접속 로그의 멤버도 여기서 적음, 권한이 없어 거절한 요청에도 남음"""
        base = Sessions.refresh_user(self._token())
        if not base:
            raise AuthError("멤버 선택이 필요합니다. (세션 만료 또는 미인증)", 401)
        self._acc["who"] = base.get("empNo") or "-"
        if base.get("mustChange") and not allow_must_change:
            raise AuthError("초기 암호 또는 임시 암호를 사용 중입니다. 암호를 변경한 뒤 사용할 수 있습니다.", 403, "MUST_CHANGE_PASSWORD")
        return base

    def require_user(
        self, roles: Iterable[str] | None = None, allow_must_change: bool = False, req: dict | None = None
    ) -> dict:
        """멤버 선택 사용자 + 요청한 프로젝트(X-Project-Id)의 역할을 적용한 사용자 정보"""
        base = self._signed_in(allow_must_change)
        project = ProjectStore.get_project(self._project_id(req))
        if not project or not can_access_project(base, project):
            raise AuthError("이 프로젝트에 접근할 권한이 없습니다.", 403, "PROJECT_FORBIDDEN")
        # 관리자가 아니면 멤버 선택한 프로젝트에서만 작업 (자기가 PM 인 보관 프로젝트는 맨 위에서 골라 볼 수 있음 — 읽기 전용)
        if (
            not is_sys_admin(base)
            and base.get("loginProject")
            and project["id"] != base["loginProject"]
            and project["status"] != "ARCHIVED"
        ):
            raise AuthError("멤버 선택한 프로젝트에서만 작업할 수 있습니다. 다른 프로젝트는 다시 멤버 선택하세요.", 403, "PROJECT_LOCKED")
        info = effective_user(base, project)
        info["projectStatus"] = project["status"]
        if roles and info["role"] not in roles:
            raise AuthError("이 작업에 대한 권한이 없습니다.", 403)
        return info

    def do_OPTIONS(self) -> None:
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        try:
            if path == "/api/db/ping":
                self.send_json(
                    200,
                    {"ok": True, "version": VERSION, "message": f"{APP_NAME} DB Server Running", "authRequired": True},
                )
                return
            if path == "/api/files/download":
                file_api.download(self)
                return
            if path == "/api/admin/backup/download":
                backup.download(self)
                return
            if path == "/api/chat/messages":
                info = self.require_user()
                channel = urllib.parse.parse_qs(parsed.query).get("channel", ["전체"])[0]
                self.send_json(
                    200,
                    {
                        "ok": True,
                        "messages": ChatStore.messages(channel, info["projectId"]),
                        "channel": channel,
                        "serverTime": now_str(),
                    },
                )
                return
        except AuthError as ae:
            self.send_auth_error(ae)
            return
        lower = path.lower()
        if (
            any(lower.startswith(p) for p in BLOCKED_URL_PREFIXES)
            or pathlib.Path(lower).suffix in BLOCKED_URL_EXTENSIONS
        ):
            self.send_error(403, "Forbidden: Direct access to server or database files is restricted.")
            return
        if path == APP_CONFIG_URL:
            self._send_app_config()
            return
        self._csp = path in CSP_PAGES
        self._static = True  # 화면 파일은 매번 서버에 확인 (업그레이드 후 이전 화면이 캐시로 남지 않게)
        super().do_GET()

    def _send_app_config(self) -> None:
        """app.ini 를 바꾸면 화면 빌드 없이 바로 반영되도록 화면 설정을 즉시 만들어 보냄"""
        c = load_app_config(BASE_DIR)
        data = {
            "productName": c["product_name"],
            "brand": c["product_name"],
            "displayName": c.get("display_name", ""),
            "edition": c["edition"],
            "editionName": c["edition_name"],
            "version": c["version"],
            "defaultLang": c["default_lang"],
            "timezone": str(c.get("timezone", "")).strip(),
            "defaultTheme": c["default_theme"],
            "selfReset": config_on("self_password_reset", cfg=c),
            **app_features(c),
            "sso": sso.client_config(),
        }
        try:   # 시스템 타이틀 (Admin > 시스템 설정 에서 정함, 모든 멤버 공통)
            data["systemTitle"] = meta.system_title()
            data["signupApproval"] = meta.signup_approval()
        except Exception:   # debt-ok: DB 를 아직 못 여는 첫 실행에도 화면 설정은 보냄
            data["systemTitle"] = ""
        body = ("var APP_CONFIG = " + json.dumps(data, ensure_ascii=False) + ";\n").encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/javascript; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_HEAD(self) -> None:
        # GET 과 같은 차단 규칙·보안 헤더 적용 (서버·DB·인증서 파일 정보 노출 방지)
        path = urllib.parse.urlparse(self.path).path
        lower = path.lower()
        if (
            lower.startswith("/api/")
            or any(lower.startswith(p) for p in BLOCKED_URL_PREFIXES)
            or pathlib.Path(lower).suffix in BLOCKED_URL_EXTENSIONS
        ):
            self.send_error(403, "Forbidden")
            return
        self._csp = path in CSP_PAGES
        super().do_HEAD()

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length", 0) or 0)
        if urllib.parse.urlparse(self.path).path == "/api/files/upload":
            file_api.upload(self)  # 파일 내용 그대로 받는 요청 (JSON 아님, 크기 제한은 첨부파일 정책)
            return
        if urllib.parse.urlparse(self.path).path == "/api/admin/backup/upload":
            backup.upload(self)  # 시스템 백업 zip 그대로 받는 요청
            return
        if length > MAX_BODY_BYTES:
            self.send_json(413, {"ok": False, "message": "요청 데이터 크기가 허용 한도(15MB)를 초과했습니다."})
            return
        try:
            req = json.loads(
                self.rfile.read(length).decode("utf-8") if length else "{}",
                parse_float=_finite_number,
                parse_constant=_finite_number,
            )
        except (OSError, ValueError, RecursionError):  # 끊긴 전송 · JSON 이 아님 · 너무 깊은 JSON
            self.send_json(400, {"ok": False, "message": "잘못된 JSON 요청 형식입니다."})
            return
        path = urllib.parse.urlparse(self.path).path
        try:
            handler = self.ROUTES.get(path)
            if not handler:
                self.send_json(404, {"ok": False, "message": "알 수 없는 API 경로입니다."})
                return
            handler(self, req)
        except AuthError as ae:
            self.send_auth_error(ae)
        except SecurityError as se:
            self.send_json(403, {"ok": False, "message": str(se)})
        except Exception as e:  # pragma: no cover - debt-ok: 요청 하나의 예기치 못한 오류가 서버를 멈추지 않게 (원인은 로그에)
            write_server_log(f"[ERROR] {path}: {e.__class__.__name__}: {e}", detail=traceback.format_exc())
            # 내부 오류 문구 · 경로는 화면에 보내지 않음 (로그 파일에 원인 전체)
            self.send_json(500, {"ok": False, "message": f"서버 처리 중 오류가 났습니다 ({now_str()}). 관리자에게 서버 로그를 확인해 달라고 하세요."})

    # ---- 인증 API ----
    def api_bootstrap(self, req: dict) -> None:
        """로그인 화면용 기본 정보 (버전 · 프로젝트 이름 · 서브시스템 목록, 로그인 필요 없음)"""
        pid = self._project_id(req)
        if not ProjectStore.get_project(pid):
            pid = DEFAULT_PROJECT
        cfg, _ = Store.load(["projectConfig"], pid)
        self.send_json(
            200,
            {
                "ok": True,
                "version": VERSION,
                "projectName": (cfg.get("projectConfig") or {}).get("projectName", ""),
                "subsystems": ProjectStore.get_subsystem_names(pid),
                "signupApproval": meta.signup_approval(),
            },
        )

    def api_login(self, req: dict) -> None:
        """멤버 ID · 암호 로그인 → 세션 토큰 (회사 공통 로그인을 켜면 관리자 비상용만)"""
        emp = str(req.get("empNo", "")).strip()
        pwd_hash = str(req.get("pwdHash", ""))
        LoginThrottle.check(emp)
        row = next((u for u in UserStore.get_users() if str(u.get("empNo", "")).lower() == emp.lower()), None)
        if not row or not verify_pwd(row.get("pwdHash"), pwd_hash):
            if LoginThrottle.fail(emp):
                audit.write("LOGIN_FAIL", emp, audit.ip_of(self), "", emp, "5회 연속 실패 — 60초 잠금")
            write_server_log(f"[AUTH] Login failed: {emp} ({audit.ip_of(self)})", level="WARN")
            raise AuthError("멤버 ID 또는 암호가 일치하지 않습니다.", 401)
        if not sso.local_login_allowed(row):
            LoginThrottle.ok(emp)
            raise AuthError("회사 공통 로그인을 사용합니다. 회사 계정으로 로그인하세요.", 403, "SSO_ONLY")
        self._finish_login(row, req, emp)

    def api_sso(self, req: dict) -> None:
        """회사 공통 로그인: 토큰 → 사번(sso.identify) → 이 프로그램의 멤버(권한은 프로그램 안에서 정한 그대로)"""
        ident = sso.identify(self, req)
        row = user_admin.ensure_sso_user(ident, sso.config()["auto_register"])
        self._finish_login(row, req, row["empNo"], via_sso=True)

    def _finish_login(self, row: dict, req: dict, emp: str, via_sso: bool = False) -> None:
        # 멤버 선택할 프로젝트: 관리자는 선택하지 않아도 됨, 그 밖에는 참여 중인 프로젝트를 반드시 선택
        if row.get("pending"):
            LoginThrottle.ok(emp)
            raise AuthError("가입 승인을 기다리고 있습니다. 관리자 · PM 이 승인하면 들어올 수 있습니다.", 403, "SIGNUP_PENDING")
        login_pid = str(req.get("loginProject") or "").strip()
        project = ProjectStore.get_project(login_pid) if login_pid else None
        if is_sys_admin(row):
            login_pid = project["id"] if project else ""
        else:
            # 로그인 화면 목록에 없는(이름을 미리 보이지 않는) 보관 프로젝트 — 본인 확인이 끝난 이 사람이 볼 수 있는 것만 함께 알려 줌
            kept = {
                "archived": [
                    {"id": p["id"], "name": p["name"]}
                    for p in ProjectStore.list_projects()
                    if p.get("status") == "ARCHIVED" and can_access_project(row, p)
                ]
            }
            if not project:
                LoginThrottle.ok(emp)
                raise AuthError("멤버 선택할 프로젝트를 선택하세요.", 400, "PROJECT_REQUIRED", kept)
            if not membership(row, project["id"]):
                LoginThrottle.ok(emp)
                if via_sso and not UserStore.clean_project_roles(row.get("projectRoles")):
                    raise AuthError(
                        "회사 계정은 확인했습니다. 아직 참여 중인 프로젝트가 없습니다 — PM · 관리자에게 프로젝트 멤버 등록을 요청하세요.",
                        403,
                        "NOT_PROJECT_MEMBER",
                    )
                raise AuthError("선택한 프로젝트의 사용자가 아닙니다. 프로젝트를 확인하세요.", 403, "NOT_PROJECT_MEMBER", kept)
            if not can_access_project(row, project):
                LoginThrottle.ok(emp)
                raise AuthError("사용 중지(보관)된 프로젝트는 관리자 · PM 만 볼 수 있습니다.", 403, "PROJECT_ARCHIVED")
        LoginThrottle.ok(emp)
        token, info = Sessions.create(row, via_sso=via_sso)
        if req.get("lang") in ("ko", "en"):
            info["lang"] = req["lang"]
        info["projectRoles"] = row.get("projectRoles") or {}
        info["loginProject"] = login_pid
        write_server_log(
            f"[AUTH] Login{' (SSO)' if via_sso else ''}: {info['empNo']} ({info['role']}, {audit.ip_of(self)})"
        )
        eff = (
            effective_user(info, ProjectStore.get_project(login_pid) if login_pid else None)
            if login_pid
            else self._effective_for(info, req)
        )
        self.send_json(200, {"ok": True, "token": token, "user": public_user(eff), "loginProject": login_pid,
                              "projects": self._visible_projects(info)})

    def api_projects_public(self, req: dict) -> None:
        """멤버 선택 화면의 프로젝트 선택 목록 (이름만, 보관된 프로젝트 제외)"""
        self.send_json(
            200,
            {
                "ok": True,
                "projects": [
                    {"id": p["id"], "name": p["name"]}
                    for p in ProjectStore.list_projects()
                    if p.get("status") != "ARCHIVED"
                ],
            },
        )

    def api_projects_copy_users(self, req: dict) -> None:
        """다른 프로젝트의 사용자를 지금 프로젝트로 복사 (관리자)"""
        info = self.require_user(roles={"SYS_ADMIN"}, req=req)
        src = str(req.get("fromProject") or "")
        if not ProjectStore.get_project(src):
            raise AuthError("복사할 프로젝트를 찾을 수 없습니다.", 404)
        copied, skipped = UserStore.copy_users(info, src, info["projectId"], req.get("empNos"))
        if copied:
            audit.by(
                self,
                info,
                "MEMBER",
                ", ".join(str(x) for x in copied)[:200],
                f"다른 프로젝트({src})에서 복사",
                info["projectId"],
            )
        write_server_log(
            f"[PROJECT] Users copied {src} -> {info['projectId']}: {len(copied)} by {info['empNo']} "
            f"({audit.ip_of(self)})"
        )
        self.send_json(200, {"ok": True, "copied": copied, "skipped": skipped})

    def api_projects_members(self, req: dict) -> None:
        """다른 프로젝트의 사용자 목록 (복사할 사용자 고르기, 관리자)"""
        self.require_user(roles={"SYS_ADMIN"}, req=req)
        src = str(req.get("fromProject") or "")
        self.send_json(200, {"ok": True, "members": UserStore.project_members(src)})

    def _visible_projects(self, base: dict) -> list:
        # 관리자가 아니면 멤버 선택한 프로젝트와, 자기가 PM 인 보관 프로젝트(읽기 전용)만
        if not is_sys_admin(base) and base.get("loginProject"):
            return [
                p
                for p in ProjectStore.list_projects()
                if (p["id"] == base["loginProject"] or p["status"] == "ARCHIVED") and can_access_project(base, p)
            ]
        return [p for p in ProjectStore.list_projects() if can_access_project(base, p)]

    def _effective_for(self, base: dict, req: dict) -> dict:
        project = ProjectStore.get_project(self._project_id(req))
        if not project or not can_access_project(base, project):
            project = ProjectStore.get_project(DEFAULT_PROJECT)
        return effective_user(base, project)

    def api_logout(self, req: dict) -> None:
        """세션 토큰 버리기"""
        Sessions.drop(self._token())
        self.send_json(200, {"ok": True})

    def api_me(self, req: dict) -> None:
        """지금 로그인한 사람 · 이 프로젝트에서의 권한 · 볼 수 있는 프로젝트"""
        base = self._signed_in(allow_must_change=True)
        self.send_json(
            200,
            {
                "ok": True,
                "user": public_user(dict(self._effective_for(base, req), mustChange=base.get("mustChange"))),
                "projects": self._visible_projects(base),
            },
        )

    def _no_local_accounts(self) -> None:
        """회사 공통 로그인을 켜면(관리자 비상용 외) 이 프로그램의 암호 · 가입 기능을 쓰지 않음"""
        c = sso.config()
        if c["enabled"] and c["local_login"] != "all":
            raise AuthError("회사 공통 로그인을 사용합니다 — 암호 · 가입은 회사 계정에서 합니다.", 403, "SSO_ONLY")

    def _local_password_only(self, emp: str) -> None:
        """암호 바꾸기: 회사 공통 로그인을 켜면 이 프로그램의 암호로 들어올 수 있는 계정(관리자 비상용)만"""
        row = next((u for u in UserStore.get_users() if str(u.get("empNo", "")).lower() == str(emp).lower()), None)
        if not sso.local_login_allowed(row):
            raise AuthError("회사 공통 로그인을 사용합니다 — 암호 · 가입은 회사 계정에서 합니다.", 403, "SSO_ONLY")

    def api_register(self, req: dict) -> None:
        """새 멤버 스스로 등록 (회사 공통 로그인을 켜면 쓰지 않음)"""
        self._no_local_accounts()
        pid = str(req.get("projectId") or "").strip() or None
        emp = str((req.get("user") or {}).get("empNo", "")).strip()
        try:
            row = UserStore.register_user(req.get("user") or {}, pid, pending=meta.signup_approval())
        except AuthError as e:
            if e.status == 403:   # 비공개 프로젝트 가입 거부도 기록
                audit.write("MEMBER", emp, audit.ip_of(self), pid or "", emp, f"스스로 가입 거부: {e}")
            raise
        pending = bool(row.get("pending"))
        audit.write("MEMBER", emp, audit.ip_of(self), pid or "", emp, "스스로 가입 (승인 대기)" if pending else "스스로 가입 (조회)")
        write_server_log(
            f"[AUTH] New user registered: {row['empNo']} ({row['subsystem']}, {audit.ip_of(self)})"
            + (" - waiting for approval" if pending else "")
        )
        self.send_json(200, {"ok": True, "user": DatasetIo.public_value("projectUsers", [row])[0]})

    def api_change_password(self, req: dict) -> None:
        """멤버 선택 화면 암호 변경 (토큰 없이 멤버 ID + 현재 암호 검증)"""
        emp = str(req.get("empNo", "")).strip()
        if not emp:
            raise AuthError("멤버 ID를 입력하세요.", 400)
        # 현재 암호를 먼저 확인 — 회사 로그인을 켠 때 관리자 계정만 다른 답을 받아 드러나지 않게 (없는 ID 도 같은 답)
        LoginThrottle.check(emp)
        row = next((u for u in UserStore.get_users() if str(u.get("empNo", "")).lower() == emp.lower()), None)
        if not row or not verify_pwd(row.get("pwdHash"), str(req.get("oldHash", ""))):
            LoginThrottle.fail(emp)
            raise AuthError("현재 암호가 일치하지 않습니다.", 403)
        self._local_password_only(emp)
        self._change_password(emp, req)
        # 다른 PC 에 남은 로그인은 끊음 — 처음 들어와 암호를 바꾸는 이 창의 로그인(같은 멤버의 토큰)은 그대로
        mine = Sessions.get(self._token())
        Sessions.drop_user(
            emp, keep=self._token() if mine and str(mine.get("empNo", "")).lower() == emp.lower() else None
        )
        write_server_log(f"[AUTH] Password changed (login screen): {emp} ({audit.ip_of(self)})")
        self.send_json(200, {"ok": True, "message": "암호가 변경되었습니다."})

    def api_reset_password(self, req: dict) -> None:
        """멤버 선택 화면 암호 초기화 (본인 확인 없음, 시험용) — app.ini [security] self_password_reset=1 일 때만, 관리자 계정은 항상 거부"""
        self._no_local_accounts()
        if not config_on("self_password_reset", cfg=load_app_config(BASE_DIR)):
            raise AuthError("암호 초기화가 꺼져 있습니다. 관리자에게 요청하세요.", 403, "RESET_DISABLED")
        emp = str(req.get("empNo", "")).strip()
        if not emp:
            raise AuthError("멤버 ID를 입력하세요.", 400)
        LoginThrottle.check(emp)
        UserStore.self_reset_password(emp)
        Sessions.drop_user(emp)
        audit.write("PASSWORD", emp, audit.ip_of(self), "", emp, "멤버 선택 화면에서 기본 암호(1234)로 초기화")
        write_server_log(
            f"[AUTH] Password reset to default (login screen, no auth): {emp} ({audit.ip_of(self)})", level="WARN"
        )
        self.send_json(200, {"ok": True, "message": "암호를 1234로 초기화했습니다."})

    def _change_password(self, emp: str, req: dict) -> None:
        """암호 바꾸기 — 현재 암호가 틀린 때만 실패로 셈 (새 암호 규칙 · 같은 암호는 세지 않음: 5번이면 맞는 암호로도 못 들어가던 것)"""
        LoginThrottle.check(emp)
        try:
            UserStore.change_password(emp, str(req.get("oldHash", "")), str(req.get("newHash", "")))
        except AuthError as e:
            if e.status == 403:
                LoginThrottle.fail(emp)
            raise
        LoginThrottle.ok(emp)

    # ---- 데이터 API ----
    def api_db_test(self, req: dict) -> None:
        """DB 연결 확인"""
        self.require_user()
        conn = db.connect()
        conn.close()
        self.send_json(200, {"ok": True, "message": f"SQLite DB 연결 확인 ({settings.DB_PATH.name})"})

    def api_db_load(self, req: dict) -> None:
        """자료 묶음 읽기 {keys, full} → {data, revs} (권한에 맞게 거른 것). 주간보고 · 회의는 full 이 아니면 머리만(_lite)"""
        info = self.require_user(req=req)
        keys = req.get("keys")
        data, revs = Store.load(
            keys if isinstance(keys, list) else None, info["projectId"], info, full=bool(req.get("full"))
        )
        # [Workgroup] 불러올 때 잠금 현황을 함께 보냄 (주기 조회 없이 화면이 잠금 상태를 앎) + 내 잠금 연장
        lk = locks.run(lambda cur: locks.keep_alive(cur, info, info["projectId"]))
        self.send_json(200, {"ok": True, "data": data, "revs": revs, "locks": lk})

    def api_wbs_structure(self, req: dict) -> None:
        """다른 서브시스템 WBS 구조 {system} → {rows} — 복사용: 이름 · 레벨 · 가중치 · 계획 기간 · 산출물만 (실적 · 담당자 · 선행 없음)
        보는 범위가 담당 서브시스템뿐인 PL 도 「단계가 같은 서브시스템의 하위 Task 복사」를 쓰게. WBS 를 저장할 수 있는 역할만"""
        info = self.require_user(req=req)
        if not (
            allows(info["role"], "subsystemAll")
            or (allows(info["role"], "subsystemOwn") and not field_only(info["role"], "wbsData"))
        ):
            raise AuthError("WBS 를 저장할 수 있는 역할만 구조를 받을 수 있습니다.", 403)   # 멤버(실적 칸만)는 받지 않음
        sys_ = str(req.get("system") or "").strip()
        data, _ = Store.load(["wbsData"], info["projectId"])
        keep = ("level", "name", "weight", "pStart", "pEnd", "output")
        rows = [
            {k: t.get(k) for k in keep if k in t}
            for t in (data.get("wbsData") or [])
            if isinstance(t, dict) and str(t.get("system") or "").strip() == sys_
        ]
        self.send_json(200, {"ok": True, "rows": rows})

    def api_db_body(self, req: dict) -> None:
        """본문 읽기 {key, ids} → {rows} — 주간보고(그 주) · 회의(고른 회의)를 열 때"""
        info = self.require_user(req=req)
        ids = req["ids"] if isinstance(req.get("ids"), list) else []
        rows = Store.body_rows(str(req.get("key") or ""), ids[:2000], info["projectId"], info)
        self.send_json(200, {"ok": True, "rows": rows})

    def api_db_save(self, req: dict) -> None:
        """자료 묶음 저장 {payload, base revs} — 다른 사람이 먼저 고쳤으면 충돌로 알림"""
        info = self.require_user(req=req)
        require_active(info)
        changes = req.get("changes") or {}
        pid = info["projectId"]
        result = Store.save(info, changes, bool(req.get("force")), pid,
                            guard=lambda cur: locks.save_guard(cur, info, pid, changes, bool(req.get("lockBypass"))))
        for kind, target, detail in result.pop("audit", []):
            audit.by(self, info, kind, target, detail, pid)
        if result.get("locked"):
            lk = locks.run(lambda cur: locks.listing(cur, pid, False))
            self.send_json(423, dict(result, locks=lk, message="다른 사람이 체크아웃했거나 체크아웃하지 않은 서브시스템이 있어 저장하지 않았습니다."))
            return
        if result.get("ok"):
            result["locks"] = locks.run(lambda cur: locks.keep_alive(cur, info, pid))
        if result.get("conflict"):
            self.send_json(409, result)
            return
        if result.get("blocked"):
            write_server_log(
                f"[AUTH] Unauthorized save rejected: {info['empNo']} ({audit.ip_of(self)}) -> {result['blocked']}",
                level="WARN",
            )
        # 멤버 화면에서 암호를 초기화 · 지정하면 그 사람의 다른 로그인을 끊음 (거절된 줄은 빼고)
        refused = " ".join(result.get("blocked") or [])
        for emp, row in ((changes.get("projectUsers") or {}).get("parts") or {}).items():
            if (
                isinstance(row, dict)
                and (row.get("pwdReset") or row.get("pwdHash"))
                and f"projectUsers[{emp}]" not in refused
            ):
                Sessions.drop_user(emp, keep=self._token())
        self.send_json(200, result)

    # ---- 채팅 API ----
    def api_chat_send(self, req: dict) -> None:
        """채팅 글 쓰기"""
        info = self.require_user()
        require_active(info)
        message = str(req.get("message", "")).strip()
        if not message:
            self.send_json(400, {"ok": False, "message": "채팅 메시지 내용을 입력해주세요."})
            return
        msg = ChatStore.send(info, str(req.get("channel") or "전체"), message[:2000], info["projectId"])
        self.send_json(200, {"ok": True, "message": msg})

    def api_chat_clear(self, req: dict) -> None:
        """채팅 글 지우기 (PM 이상)"""
        info = self.require_user(roles=MANAGER_ROLES)
        require_active(info)
        ChatStore.clear(info["projectId"])
        self.send_json(200, {"ok": True, "message": "채팅 대화내역이 모두 삭제되었습니다."})

    # ---- 프로젝트 API ----
    def api_projects_list(self, req: dict) -> None:
        """내가 볼 수 있는 프로젝트 목록"""
        base = self.require_user()
        projects = self._visible_projects(base)
        codes = ProjectStore.project_codes([p["id"] for p in projects])
        for p in projects:
            p["code"] = codes.get(p["id"], "")
        if is_sys_admin(base):
            users = UserStore.get_users()
            for p in projects:
                p["memberCount"] = sum(1 for u in users if not is_sys_admin(u) and membership(u, p["id"]))
        self.send_json(200, {"ok": True, "projects": projects, "current": base["projectId"]})

    def api_projects_create(self, req: dict) -> None:
        """프로젝트 만들기 (관리자만)"""
        info = self.require_user()
        if not project_admin(info.get("baseRole")):
            raise AuthError("프로젝트는 관리자만 만들 수 있습니다.", 403)
        p = ProjectStore.create_project(info, req)
        write_server_log(f"[PROJECT] Created {p['id']} by {info['empNo']} ({audit.ip_of(self)})")
        self.send_json(200, {"ok": True, "project": p})

    def require_project_manager(self, pid: str) -> dict:
        """pid 프로젝트의 PM · 관리자 (지금 연 프로젝트가 아니어도 됨 — require_user 와 다른 점)"""
        base = self._signed_in()
        project = ProjectStore.get_project(pid)
        if not project:
            raise AuthError("프로젝트를 찾을 수 없습니다.", 404)
        eff = effective_user(base, project)
        if eff["role"] not in MANAGER_ROLES or not can_access_project(base, project):
            raise AuthError("이 프로젝트를 관리할 권한이 없습니다.", 403)
        return eff

    def api_projects_update(self, req: dict) -> None:
        """프로젝트 이름 · 상태(사용 중지) 바꾸기 (그 프로젝트의 PM · 관리자)"""
        pid = str(req.get("id") or "")
        eff = self.require_project_manager(pid)
        p = ProjectStore.update_project(pid, req, is_sys_admin(eff))
        self.send_json(200, {"ok": True, "project": p})

    def api_system_title(self, req: dict) -> None:
        """시스템 타이틀 (화면 왼쪽 위 · 브라우저 탭 이름) — 관리자만, 모든 프로젝트 공통"""
        info = self.require_user(roles={"SYS_ADMIN"}, req=req)
        title = " ".join(str(req.get("title") or "").split())[:40]
        meta.write("system_title", {"title": title})
        write_server_log(f"[ADMIN] System title set: {title or '(default)'} by {info['empNo']} ({audit.ip_of(self)})")
        self.send_json(200, {"ok": True, "title": title})

    def api_signup_approval(self, req: dict) -> None:
        """가입 승인 켜고 끄기 (Admin > 시스템 설정) — 관리자만, 모든 프로젝트 공통. 켜면 스스로 가입한 멤버는 관리자 · PM 이 승인해야 들어옴"""
        info = self.require_user(roles={"SYS_ADMIN"}, req=req)
        on = bool(req.get("on"))
        meta.write("signup_approval", {"on": on})
        audit.by(self, info, "SETTING", "signup_approval", "가입 승인 켬" if on else "가입 승인 끔", "")
        write_server_log(f"[ADMIN] Sign-up approval {'on' if on else 'off'} by {info['empNo']} ({audit.ip_of(self)})")
        self.send_json(200, {"ok": True, "on": on})

    def api_projects_delete(self, req: dict) -> None:
        """프로젝트 지우기 (관리자)"""
        info = self.require_user(roles={"SYS_ADMIN"}, req=req)
        pid = str(req.get("id") or "")
        ProjectStore.delete_project(pid)
        locks.release_all(pid, info["empNo"], "프로젝트 삭제")
        audit.by(self, info, "DELETE", pid, "프로젝트 삭제", "")
        FileStore.drop_project(pid)
        write_server_log(f"[PROJECT] Deleted {pid} by {info['empNo']} ({audit.ip_of(self)})")
        self.send_json(200, {"ok": True})

    ROUTES = {
        **file_api.ROUTES,
        **user_admin.ROUTES,
        **project_reset.ROUTES,
        **backup.ROUTES,
        **snapshots.ROUTES,
        **locks.ROUTES,
        **audit.ROUTES,
        "/api/projects/list": api_projects_list,
        "/api/projects/create": api_projects_create,
        "/api/projects/update": api_projects_update,
        "/api/projects/delete": api_projects_delete,
        "/api/projects/public": api_projects_public,
        "/api/projects/copy-users": api_projects_copy_users,
        "/api/projects/members": api_projects_members,
        "/api/auth/bootstrap": api_bootstrap,
        "/api/auth/login": api_login,
        "/api/auth/sso": api_sso,
        "/api/auth/logout": api_logout,
        "/api/auth/me": api_me,
        "/api/auth/register": api_register,
        "/api/admin/system-title": api_system_title,
        "/api/admin/signup-approval": api_signup_approval,
        "/api/auth/change-password": api_change_password,
        "/api/auth/reset-password": api_reset_password,
        "/api/db/test": api_db_test,
        "/api/db/load": api_db_load,
        "/api/db/body": api_db_body,
        "/api/wbs/structure": api_wbs_structure,
        "/api/db/save": api_db_save,
        "/api/chat/send": api_chat_send,
        "/api/chat/clear": api_chat_clear,
    }

# -*- coding: utf-8 -*-
"""
서버 API 호출 — 관리 프로그램이 서버의 자료(계정 · 백업 · 감사 로그 · AI 설정)를 다룰 때는 늘 이 파일을 거칩니다.

DB 파일을 직접 열지 않고 서버 API 를 부르는 이유:
  - 권한 검사 · 감사 로그 · 잠금 같은 서버 규칙을 그대로 따르기 위해
  - 서버가 DB 를 쓰는 중에 다른 프로그램이 같은 파일을 고치면 자료가 깨질 수 있기 때문

새 기능을 더할 때: 서버의 경로(예: "/api/admin/users/list")를 찾아 아래 "서버 기능" 쪽에 함수 하나를 더하면 됩니다.
파이썬 기본 기능(urllib)만 써서, 명령줄 도구(admin_cli.py)는 따로 설치할 것이 없습니다.
"""
import hashlib
import json
import ssl
import urllib.error
import urllib.parse
import urllib.request

import config
from services.ini_file import read_ini_values


class ServerApiError(Exception):
    """서버가 거절했거나(권한 · 입력 오류) 연결이 안 될 때. 화면에는 message 를 그대로 보여 줌"""

    def __init__(self, message: str, code: str = ""):
        super().__init__(message)
        self.message = message
        self.code = code


def server_base_url() -> str:
    """app.ini 의 포트와 인증서 파일 유무로 서버 주소를 만듦 (서버 main.py 와 같은 규칙: 인증서가 있으면 HTTPS)"""
    ini = read_ini_values(config.APP_INI_PATH)
    port = ini.get(("server", "port"), "8080")
    cert_file = config.PROGRAM_DIR / ini.get(("server", "cert_file"), "certs/server.crt")
    key_file = config.PROGRAM_DIR / ini.get(("server", "key_file"), "certs/server.key")
    scheme = "https" if cert_file.exists() and key_file.exists() else "http"
    return f"{scheme}://{config.SERVER_HOST_FOR_ADMIN}:{port}"


def browser_password_hash(plain_password: str) -> str:
    """서버는 암호를 그대로 받지 않고 브라우저와 같은 1차 해시를 받음 (server/security.py hash_password 와 같은 식)"""
    return hashlib.sha256((plain_password + config.PASSWORD_SALT).encode("utf-8")).hexdigest()


class ServerApi:
    """로그인 한 번 → 받은 토큰으로 서버 기능을 부름. 화면에서는 st.session_state 에 하나만 두고 씀"""

    def __init__(self, base_url: str = ""):
        self.base_url = base_url or server_base_url()
        self.token = ""
        self.login_user = {}   # 로그인한 관리자 정보 (empNo · name …)
        # 서버의 자체 서명 인증서는 이름이 서버 IP 로 되어 있어 127.0.0.1 접속에서는 확인이 실패함.
        # 같은 PC 안(127.0.0.1)으로만 접속하므로 그때만 인증서 확인을 생략 (다른 PC 로는 접속하지 않음)
        ssl_context = ssl._create_unverified_context() if self.base_url.startswith("https://127.0.0.1") else None
        # 회사 PC 의 프록시 설정(인터넷 옵션)을 따르면 127.0.0.1 요청까지 프록시로 가서 연결이 실패할 수 있음
        # → 이 PC 의 서버에만 접속하므로 프록시를 쓰지 않음
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=ssl_context))

    # ── 기본 통신 ─────────────────────────────────────────────────
    @property
    def is_logged_in(self) -> bool:
        return bool(self.token)

    def _send(self, path: str, body: dict = None, timeout: float = config.REQUEST_TIMEOUT_SECONDS):
        """요청 하나 보내기 → (HTTP 상태 번호, 받은 내용 bytes). body 가 None 이면 GET"""
        headers = {"Authorization": "Bearer " + self.token} if self.token else {}
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        request = urllib.request.Request(self.base_url + path, data=data, headers=headers, method="POST" if body is not None else "GET")
        try:
            with self.opener.open(request, timeout=timeout) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as error:   # 4xx · 5xx 도 서버가 보낸 설명(JSON)을 읽음
            return error.code, error.read()
        except (urllib.error.URLError, OSError) as error:
            reason = getattr(error, "reason", error)
            raise ServerApiError(f"서버에 연결할 수 없습니다 ({self.base_url}). 서버가 켜져 있는지, app.ini 의 포트가 맞는지 확인하세요. [{reason}]")

    def ping(self):
        """서버가 켜져 있으면 {"version": …}, 꺼져 있으면 None"""
        try:
            status, content = self._send("/api/db/ping", timeout=3)
            return json.loads(content) if status == 200 else None
        except (ServerApiError, ValueError):
            return None

    def call(self, path: str, body: dict = None) -> dict:
        """서버 API 한 번 호출 (POST JSON). 실패하면 ServerApiError"""
        status, content = self._send(path, body or {})
        try:
            result = json.loads(content.decode("utf-8"))
        except ValueError:
            raise ServerApiError(f"서버 응답을 읽을 수 없습니다 (HTTP {status}).")
        if status == 401 and path != "/api/auth/login":
            self.token = ""   # 세션이 끝났으면 다시 로그인하게
        if status >= 400 or result.get("ok") is False:
            raise ServerApiError(result.get("message") or f"요청이 거절되었습니다 (HTTP {status}).", result.get("code") or "")
        return result

    def call_raw(self, path: str) -> bytes:
        """파일 내려받기 (GET). 내용(bytes)을 돌려줌"""
        status, content = self._send(path, timeout=120)
        if status != 200:
            raise ServerApiError(f"내려받기가 거절되었습니다 (HTTP {status}).")
        return content

    # ── 로그인 ────────────────────────────────────────────────────
    def login(self, emp_no: str, plain_password: str) -> dict:
        """관리자(SYS_ADMIN)만 들어오게 함. 성공하면 로그인한 사람 정보"""
        result = self.call("/api/auth/login", {"empNo": emp_no.strip(), "pwdHash": browser_password_hash(plain_password)})
        user = result.get("user") or {}
        self.token = result.get("token", "")
        if "SYS_ADMIN" not in (user.get("baseRole"), user.get("role")):
            self.logout()
            raise ServerApiError("관리자(Admin) 계정만 관리 프로그램에 들어올 수 있습니다.")
        if user.get("mustChangePassword"):
            self.logout()
            raise ServerApiError("초기 암호(또는 임시 암호)를 쓰고 있습니다. 웹 화면에서 암호를 먼저 바꾼 뒤 들어오세요.")
        self.login_user = user
        return user

    def logout(self):
        if self.token:
            try:
                self.call("/api/auth/logout")
            except ServerApiError:
                pass
        self.token = ""
        self.login_user = {}

    # ── 서버 기능: 계정 ───────────────────────────────────────────
    def list_users(self) -> dict:
        """{"users": [...], "projects": [...]}"""
        return self.call("/api/admin/users/list")

    def save_user(self, user: dict, is_new: bool, reset_password: bool = False) -> dict:
        """user = {empNo, name, dept, sysAdmin, projectRoles: {프로젝트ID: {"role": "PM"|"LEAD"|"MEMBER", "subsystem": ""}}}"""
        return self.call("/api/admin/users/save", dict(user, isNew=is_new, pwdReset=reset_password))

    def delete_user(self, emp_no: str) -> dict:
        return self.call("/api/admin/users/delete", {"empNo": emp_no})

    # ── 서버 기능: 백업 ───────────────────────────────────────────
    def list_backups(self) -> dict:
        """{"backups": [...], "auto": {자동 백업 설정}, "folder": 백업 폴더}"""
        return self.call("/api/admin/backup/list")

    def create_backup(self, with_files: bool) -> dict:
        return self.call("/api/admin/backup/create", {"withFiles": with_files})

    def restore_backup(self, backup_name: str) -> dict:
        return self.call("/api/admin/backup/restore", {"name": backup_name})

    def delete_backup(self, backup_name: str) -> dict:
        return self.call("/api/admin/backup/delete", {"name": backup_name})

    def download_backup(self, backup_name: str) -> bytes:
        return self.call_raw("/api/admin/backup/download?name=" + urllib.parse.quote(backup_name))

    def save_auto_backup(self, enabled: bool, with_files: bool, every_hours: int, keep_count: int) -> dict:
        return self.call("/api/admin/backup/settings",
                         {"enabled": enabled, "withFiles": with_files, "hours": every_hours, "keep": keep_count})

    # ── 서버 기능: 감사 로그 ──────────────────────────────────────
    def audit_log(self, date_from: str = "", date_to: str = "", emp_no: str = "", kind: str = "") -> dict:
        """{"rows": [...], "kinds": {종류: 이름}, "keepDays": n, "max": n, "aiUsage": {...}(AI 종류일 때)}"""
        return self.call("/api/audit/list", {"from": date_from, "to": date_to, "emp": emp_no, "kind": kind, "allProjects": True})

    # ── 서버 기능: AI 도우미 ──────────────────────────────────────
    def ai_settings(self) -> dict:
        """{"enabled", "perHour", "base": {app.ini 값}, "offProjects": [...]}"""
        return self.call("/api/ai/settings")

    def check_ai(self, run_test: bool = False) -> dict:
        """서버 PC 의 claude CLI 점검: 위치 · 버전 · 인증 방식 · 쓸 옵션. run_test 면 짧은 질문을 실제로 한 번 보냄"""
        return self.call("/api/ai/check", {"test": run_test})

    def save_ai_settings(self, enabled: bool, per_hour: int) -> dict:
        return self.call("/api/ai/settings", {"save": True, "enabled": enabled, "perHour": per_hour})

    # ── 서버 기능: 프로젝트 ───────────────────────────────────────
    def list_projects(self) -> list:
        return self.call("/api/projects/list").get("projects", [])

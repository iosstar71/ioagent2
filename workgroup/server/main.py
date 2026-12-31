# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 서버 기동 (HTTP/HTTPS)"""
from __future__ import annotations

import argparse
import errno
import pathlib
import signal
import ssl
import sys
import threading
import time
import traceback
from http.server import ThreadingHTTPServer
from typing import Any, NoReturn

from .user_store import UserStore
from .schema import SchemaStore
from . import settings
from .settings import (
    APP_CONFIG,
    APP_NAME,
    BASE_DIR,
    config_on,
    DATA_DIR,
    EXTRA_ALLOWED_ORIGINS,
    FILE_MAX_BYTES,
    UPLOAD_DIR,
    WEB_DIR,
)
from . import common
from .admin_shared import STOP_FILE_NAME
from .logger import cleanup as cleanup_logs, close_all as close_logs, write_server_log
from . import backup, user_admin
from .files import FileStore
from .handler import WbsHttpHandler
from .permission import is_sys_admin


class WbsServer(ThreadingHTTPServer):
    """요청마다 스레드 처리. HTTPS 사용 시 TLS 연결 수립(handshake)도 요청 스레드에서 수행하여 느린 접속이 다른 접속을 막지 않도록 함"""
    daemon_threads = True
    request_queue_size = 128   # 파이썬 기본 5 — 여러 사람이 한꺼번에 들어오면 연결이 끊김 (대형 시험 P5)
    ssl_context: ssl.SSLContext | None = None
    stop_reason = ""   # 받은 종료 신호 이름 (SIGTERM · SIGBREAK)

    def handle_error(self, request: Any, client_address: Any) -> None:
        """요청 하나에서 난 오류로 서버가 멈추지 않게: 연결 끊김은 한 줄, 그 밖의 오류는 콘솔에 한 줄 · 로그 파일에 원인 전체"""
        etype, e = sys.exc_info()[:2]
        if etype and issubclass(etype, (BrokenPipeError, ConnectionAbortedError, ConnectionResetError, TimeoutError)):
            write_server_log(f"[NET] Connection closed by client {client_address[0]} ({etype.__name__})")
            return
        full = traceback.format_exc().strip()
        last = full.splitlines()[-1].strip()
        write_server_log(f"[ERROR] Request from {client_address[0]} failed: {last}", detail=full)   # 원인 전체는 로그 파일에만

    def finish_request(self, request: Any, client_address: Any) -> Any:
        if not self.ssl_context:
            return super().finish_request(request, client_address)
        try:
            request.settimeout(15)
            tls = self.ssl_context.wrap_socket(request, server_side=True)
            tls.settimeout(None)
        except (ssl.SSLError, OSError) as e:
            write_server_log(f"[TLS] Handshake failed from {client_address[0]}: {e.__class__.__name__}")
            return
        try:
            super().finish_request(tls, client_address)
        finally:
            try:
                tls.close()
            except OSError:
                pass


def make_tls_context(cert_file: pathlib.Path, key_file: pathlib.Path) -> ssl.SSLContext:
    """HTTPS: TLS 1.2 이상, 인증서(PEM)와 개인키(PEM) 파일 사용"""
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(certfile=str(cert_file), keyfile=str(key_file))
    return ctx


def _fail(msg: str, code: int = 2) -> NoReturn:
    """시작할 수 없음: 로그 파일과 창에 이유를 남기고 끝냄 (파이썬 오류 원문 대신)"""
    write_server_log(msg, level="ERROR")
    if settings.LOG_SILENT_MODE:
        sys.stderr.write(msg + "\n")
    close_logs()
    raise SystemExit(code)


def _bind(host: str, port: int) -> WbsServer:
    """포트를 가장 먼저 잡음 — 이미 쓰는 포트면 DB 준비 · 계정 만들기 · 자동 백업을 하지 않고 끝냄"""
    try:
        return WbsServer((host, port), WbsHttpHandler)
    except OSError as e:
        if e.errno in (errno.EADDRINUSE, 10048):
            _fail(
                f"[ERROR] Port {port} is already in use - another server (or program) is running on it. Stop it, or "
                "change [server] port in conf/app.ini."
            )
        if e.errno in (errno.EACCES, 10013):
            _fail(
                f"[ERROR] No permission to open port {port} on {host} - use a port above 1024 or ask the PC "
                "administrator."
            )
        _fail(f"[ERROR] Cannot open {host}:{port}: {e}")


def _watch_stop(server: WbsServer) -> None:
    """관리 프로그램이 data/server.stop 을 만들면 기록을 남기고 멈춤 (창 없이 띄운 서버도 깨끗하게 끄기 — 강제 종료는 기록이 남지 않음)"""
    flag = DATA_DIR / STOP_FILE_NAME
    flag.unlink(missing_ok=True)

    def loop() -> None:
        while True:
            time.sleep(1)
            if flag.exists():
                flag.unlink(missing_ok=True)
                write_server_log("[SHUTDOWN] Stop requested by the admin console.")
                server.shutdown()
                return
    threading.Thread(target=loop, name="stop-watch", daemon=True).start()


def _stop_on_signal(server: WbsServer) -> None:
    """종료 신호 → 대기 루프를 멈춤. 신호 자리에서 예외를 던지면 요청을 받는 순간에는 표준 서버 코드가 삼켜 서버가 꺼지지 않으므로,
    까닭을 적어 두고 다른 스레드가 shutdown() 을 부름 (대기 루프와 같은 스레드에서 부르면 서로 기다림)"""
    def on_signal(signum: int, frame: Any) -> None:
        server.stop_reason = signal.Signals(signum).name
        threading.Thread(target=server.shutdown, name="signal-stop", daemon=True).start()
    for name in ("SIGTERM", "SIGBREAK"):   # SIGBREAK = Windows 창의 Ctrl+Break
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), on_signal)


def _banner(scheme: str, port: int) -> None:
    """시작 안내: 창에는 표, 로그 파일에는 한 줄. 초기 암호(1234)는 아직 그 암호인 관리자 계정이 있을 때만 알림"""
    default = [u.get("empNo") for u in UserStore.get_users() if is_sys_admin(u) and not u.get("pwdHash")]
    tls = "ON (TLS 1.2+)" if settings.TLS_ACTIVE else "OFF - use --cert/--key to enable HTTPS"
    write_server_log(
        f"[START] Listening on {scheme}://<server-ip>:{port} (TLS {'ON' if settings.TLS_ACTIVE else 'OFF'}, DB "
        f"{settings.DB_PATH.name}, web {WEB_DIR})"
    )
    if default:
        write_server_log(
            f"[SECURITY WARNING] Administrator account(s) still on the initial password 1234: {', '.join(default)} - "
            "change it after the first login."
        )
    if settings.LOG_SILENT_MODE:
        return
    rows = [f"  * Browser URL        : {scheme}://127.0.0.1:{port}  (LAN: {scheme}://<server-ip>:{port})",
            f"  * Encryption (TLS)   : {tls}",
            f"  * Web root directory : {WEB_DIR}",
            f"  * Attachment folder  : {UPLOAD_DIR}  (max {FILE_MAX_BYTES // 1024 // 1024}MB per file)",
            f"  * SQLite DB file     : {settings.DB_PATH}",
            f"  * Log folder         : {settings.LOG_DIR}"]
    if default:
        rows.append(f"  * Initial password   : {', '.join(default)} / 1234  (change it after the first login)")
    line = "=" * 76
    print(
        "\n".join([line, f"[{APP_NAME}] Multi-user DB server started (login authentication required)"] + rows + [line]),
        flush=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=f"{APP_NAME} Secure Multi-User DB Server")
    cfg = APP_CONFIG
    parser.add_argument(
        "--port", type=int, default=int(cfg["port"]), help="HTTP Server Port (default: app.ini [server] port)"
    )
    parser.add_argument("--host", type=str, default=cfg["host"], help="Bind address (default: app.ini)")
    parser.add_argument(
        "--db", type=str, default=cfg["db_file"], help="SQLite DB file name inside ./data (default: app.ini)"
    )
    parser.add_argument(
        "--log-dir", type=str, default=cfg["log_dir"], help="Directory for daily log files (default: app.ini)"
    )
    parser.add_argument(
        "--log-date",
        action="store_true",
        help="Kept for old shortcuts: log files are always written (logs/server_YYYYMMDD.log, access_YYYYMMDD.log)",
    )
    parser.add_argument("--silent", action="store_true", help="Suppress console log (file only)")
    parser.add_argument("--no-console", action="store_true", help="Alias for --silent")
    parser.add_argument(
        "--cert", type=str, default="", help="HTTPS certificate file (PEM). Default: app.ini cert_file if it exists"
    )
    parser.add_argument(
        "--key", type=str, default="", help="HTTPS private key file (PEM). Default: app.ini key_file if it exists"
    )
    parser.add_argument("--no-tls", action="store_true", help="Start with HTTP even if certificate files exist")
    parser.add_argument(
        "--allow-origin", action="append", default=[], help="Extra origin allowed to call the API (repeatable)"
    )
    parser.add_argument("--pbkdf2-iterations", type=int, default=settings.PBKDF2_ITERATIONS, help=argparse.SUPPRESS)
    args = parser.parse_args()
    settings.PBKDF2_ITERATIONS = max(1000, int(args.pbkdf2_iterations))
    EXTRA_ALLOWED_ORIGINS.update(o.rstrip("/") for o in args.allow_origin if o)
    settings.LOG_SILENT_MODE = args.silent or args.no_console
    settings.LOG_DIR = (
        BASE_DIR / args.log_dir if not pathlib.Path(args.log_dir).is_absolute() else pathlib.Path(args.log_dir)
    )

    db_name = pathlib.Path(args.db).name
    if not db_name.lower().endswith((".db", ".sqlite", ".sqlite3")):
        _fail("[ERROR] --db accepts only a .db/.sqlite/.sqlite3 file name.")
    settings.DB_PATH = DATA_DIR / db_name

    removed = cleanup_logs()
    write_server_log(
        f"[START] {APP_NAME} server starting on {args.host}:{args.port} (log dir "
        f"{settings.LOG_DIR}{f', removed {removed} old log file(s)' if removed else ''})"
    )
    if common.tz_unknown():
        write_server_log(
            f"[WARN] app.ini timezone '{common.tz_name()}' unknown on this PC (install tzdata or use +09:00 form) - "
            "using server PC time",
            level="WARN",
        )
    server = _bind(args.host, args.port)
    scheme = "http"
    resolve = lambda v: pathlib.Path(v) if pathlib.Path(v).is_absolute() else BASE_DIR / v  # noqa: E731
    if (
        not (args.cert or args.key)
        and not args.no_tls
        and resolve(cfg["cert_file"]).exists()
        and resolve(cfg["key_file"]).exists()
    ):
        args.cert, args.key = cfg["cert_file"], cfg["key_file"]  # 인증서가 있으면 자동 HTTPS
    if (args.cert or args.key) and not args.no_tls:
        cert, key = resolve(args.cert), resolve(args.key)
        if not cert.exists() or not key.exists():
            server.server_close()
            _fail(f"[ERROR] Certificate or key file not found: {cert} / {key}")
        try:
            server.ssl_context = make_tls_context(cert, key)
        except (ssl.SSLError, OSError) as e:
            server.server_close()
            _fail(f"[ERROR] Cannot read the certificate or key ({cert.name} / {key.name}): {e}")
        settings.TLS_ACTIVE = True
        scheme = "https"
    SchemaStore.init_schema()
    FileStore.init_schema()
    user_admin.ensure_second_admin()
    # 멤버 선택 화면의 [암호 초기화](본인 확인 없이 1234 로)가 켜져 있으면 운영 서버에서는 위험하므로 알림
    if config_on("self_password_reset"):
        write_server_log(
            "[SECURITY WARNING] conf/app.ini [security] self_password_reset=1 - anyone can reset a password to 1234 "
            "on the login screen. Set it to 0 on a production server."
        )
    backup.start_auto()
    _watch_stop(server)
    _stop_on_signal(server)
    _banner(scheme, args.port)
    _serve(server)


def _serve(server: WbsServer) -> None:
    """요청 대기. Ctrl+C · 종료 신호 · 관리 프로그램의 중지 요청이면 기록을 남기고 끝냄"""
    errors = 0
    while True:
        try:
            server.serve_forever()
            break   # shutdown() — 관리 프로그램의 중지 요청 (기록은 _watch_stop 이 남김)
        except KeyboardInterrupt:
            write_server_log("[SHUTDOWN] Server stopped by user request (Ctrl+C).")
            break
        except Exception as e:   # debt-ok: 예기치 못한 오류로 대기 루프가 끝나면 다시 대기 (서버가 꺼지지 않게) — 같은 오류가 이어지면 조금씩 쉼
            if server.stop_reason:
                break
            errors += 1
            write_server_log(f"[ERROR] Server loop error, resuming: {e.__class__.__name__}: {e}")
            time.sleep(min(30, errors))
    if server.stop_reason:
        write_server_log(f"[SHUTDOWN] Server stopped by signal {server.stop_reason}.")
    server.server_close()
    close_logs()


if __name__ == "__main__":
    main()

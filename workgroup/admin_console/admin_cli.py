# -*- coding: utf-8 -*-
"""
IOSTAR-PM Workgroup 서버 관리 — 명령줄(cmd) 판. 화면(app.py)과 같은 services/ 를 씀.
파이썬 기본 기능만 쓰므로 따로 설치할 것이 없습니다.

사용 예 (admin_console 폴더에서):
    python admin_cli.py status                       서버 켜짐/꺼짐 · 버전 · 주소
    python admin_cli.py start | stop | restart       서버 시작 · 중지 · 다시 시작
    python admin_cli.py logs --lines 100 --problems  서버 로그 끝부분 (WARN · ERROR 줄만)
    python admin_cli.py logs --kind access --follow  요청 로그를 이어서 보기 (Ctrl+C 로 끝)
    python admin_cli.py logs --level ERROR --file server_20261229.log
    python admin_cli.py settings                     app.ini 값 모두 보기
    python admin_cli.py settings server.port=8081    app.ini 값 바꾸기 (여러 개 가능)
    python admin_cli.py users                        계정 목록                  ┐
    python admin_cli.py backup                       백업 목록                  │
    python admin_cli.py backup --create [--with-files]                          │ 관리자 로그인
    python admin_cli.py backup --restore <파일 이름>                            │ (암호를 물어봄)

새 명령을 더하려면: command_xxx(args) 함수를 만들고 build_parser() 에 한 줄 더함.
"""
from __future__ import annotations

import argparse
import getpass
import sys
import time
import unicodedata
from pathlib import Path
from typing import Callable

import config
from services import log_files, server_process
from services.ini_file import read_ini, write_ini_values
from services.server_api import ServerApi, ServerApiError


# ── 공통 ─────────────────────────────────────────────────────────
def print_table(rows: list, columns: list) -> None:
    """rows: dict 목록, columns: [(제목, 키)] — 칸 너비를 맞춰 출력"""
    if not rows:
        print("(없음)")
        return
    cells = [[str(row.get(key, "")) for _, key in columns] for row in rows]
    widths = [max(text_width(title), *(text_width(c[i]) for c in cells)) for i, (title, _) in enumerate(columns)]
    print("  ".join(pad(title, w) for (title, _), w in zip(columns, widths)))
    print("  ".join("-" * w for w in widths))
    for cell_row in cells:
        print("  ".join(pad(value, w) for value, w in zip(cell_row, widths)))


def text_width(text: str) -> int:
    """화면에서 차지하는 칸 수 (한글 · 한자 등은 두 칸)"""
    return sum(2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1 for ch in text)


def pad(text: str, width: int) -> str:
    return text + " " * max(0, width - text_width(text))


def logged_in_api(args: argparse.Namespace) -> ServerApi:
    """관리자 로그인한 ServerApi. 암호는 --password 가 없으면 화면에 보이지 않게 물어봄"""
    api = ServerApi()
    password = args.password or getpass.getpass(f"{args.user} 암호: ")
    api.login(args.user, password)
    return api


# ── 서버 ─────────────────────────────────────────────────────────
def command_status(args: argparse.Namespace) -> None:
    api = ServerApi()
    status = server_process.get_status(api)
    print(f"상태     : {'켜짐' if status.is_responding else '꺼짐'}")
    print(f"버전     : {status.version or '-'}")
    print(f"주소     : {api.base_url}")
    print(f"시작한 곳: {'이 관리 도구 (프로세스 ' + str(status.process_id) + ')' if status.started_by_console else '다른 창 또는 꺼짐'}")


def command_start(args: argparse.Namespace) -> None:
    print(server_process.start_server(ServerApi()))


def command_stop(args: argparse.Namespace) -> None:
    print(server_process.stop_server(ServerApi()))


def command_restart(args: argparse.Namespace) -> None:
    print(server_process.restart_server(ServerApi()))


def command_logs(args: argparse.Namespace) -> None:
    if args.file:
        path = log_files.log_folder() / args.file
        if not path.is_file():
            raise SystemExit(f"[오류] 파일이 없습니다: {path}")
    else:
        files = log_files.list_log_files(args.kind)
        if not files:
            print(f"로그 파일이 없습니다 ({log_files.log_folder()}).")
            return
        path = files[0]
    level = args.level or ("WARN" if args.problems else "")
    print(f"# {path}")
    for line in log_files.read_last_lines(path, args.lines, args.grep, min_level=level):
        print(line)
    if args.follow:
        follow(path, args.grep, level)


def follow(path: Path, keyword: str, level: str) -> None:
    """파일 끝에 새로 붙는 줄을 이어서 보여 줌 (Ctrl+C 로 끝)"""
    keyword = keyword.strip().lower()
    try:
        with path.open(encoding="utf-8", errors="replace") as file:
            file.seek(0, 2)
            while True:
                line = file.readline()
                if not line:
                    time.sleep(0.5)
                    continue
                if (keyword and keyword not in line.lower()) or (level and not log_files.is_problem(line, level)):
                    continue
                print(line.rstrip("\n"), flush=True)
    except KeyboardInterrupt:
        print()


def command_settings(args: argparse.Namespace) -> None:
    if not args.changes:
        for section in read_ini(config.APP_INI_PATH):
            print(f"[{section.name}]")
            for setting in section.settings:
                print(f"  {setting.key}={setting.value}")
        return
    changes = {}
    for item in args.changes:
        name, _, value = item.partition("=")
        section, _, key = name.partition(".")
        if not (section and key and _):
            raise SystemExit(f"'{item}' — 구역.키=값 꼴로 적어 주세요 (예: server.port=8081)")
        if (section, key) in config.READ_ONLY_INI_KEYS:
            raise SystemExit(f"{section}.{key} 는 바꿀 수 없는 값입니다.")
        changes[(section, key)] = value
    changed = write_ini_values(config.APP_INI_PATH, changes)
    print("바꿈: " + (", ".join(f"{s}.{k}" for s, k in changed) or "없음") + " — 서버를 다시 시작해야 적용됩니다.")


# ── 자료 (관리자 로그인) ─────────────────────────────────────────
def command_users(args: argparse.Namespace) -> None:
    data = logged_in_api(args).list_users()
    rows = [dict(u, admin="예" if u.get("sysAdmin") else "", initial="예" if u.get("pwdDefault") else "",
                 projects=", ".join(f"{pid}({config.PROJECT_ROLE_LABELS.get(r.get('role'), r.get('role'))})"
                                    for pid, r in (u.get("projectRoles") or {}).items()))
            for u in data.get("users", [])]
    print_table(
        rows,
        [
            ("멤버 ID", "empNo"),
            ("이름", "name"),
            ("소속", "dept"),
            ("관리자", "admin"),
            ("초기 암호", "initial"),
            ("프로젝트", "projects"),
        ],
    )


def command_backup(args: argparse.Namespace) -> None:
    api = logged_in_api(args)
    if args.create:
        print("백업했습니다: " + api.create_backup(args.with_files)["name"])
    elif args.restore:
        answer = input(f"지금 자료를 {args.restore} 로 바꿉니다. 계속할까요? (yes 입력): ")
        if answer.strip().lower() != "yes":
            print("취소했습니다.")
            return
        print("복원했습니다. 복원 전 자동 백업: " + api.restore_backup(args.restore).get("before", ""))
        return
    data = api.list_backups()
    print(f"백업 폴더: {data.get('folder', '')}")
    print_table(
        data.get("backups", []),
        [("파일", "name"), ("종류", "kind"), ("만든 때", "createdAt"), ("만든 사람", "createdBy"), ("크기", "size")],
    )


def command_audit(args: argparse.Namespace) -> None:
    result = logged_in_api(args).audit_log(args.date_from, args.date_to, args.emp, args.kind)
    print_table(
        result.get("rows", []),
        [
            ("시각", "at"),
            ("멤버", "emp"),
            ("프로젝트", "project"),
            ("종류", "kindName"),
            ("대상", "target"),
            ("내용", "detail"),
        ],
    )


# ── 명령 정의 ───────────────────────────────────────────────────
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=config.PROGRAM_TITLE + " (명령줄)",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="사용 예" + __doc__.split("사용 예", 1)[1].split("새 명령")[0],
    )
    commands = parser.add_subparsers(dest="command", required=True, metavar="명령")

    def add(name: str, function: Callable, help_text: str, needs_login: bool = False) -> argparse.ArgumentParser:
        sub = commands.add_parser(name, help=help_text)
        sub.set_defaults(function=function)
        if needs_login:
            sub.add_argument("--user", default="admin", help="관리자 멤버 ID (기본 admin)")
            sub.add_argument("--password", default="", help="암호 (비우면 물어봄 — 기록이 남지 않게 비우는 것을 권장)")
        return sub

    add("status", command_status, "서버 상태")
    add("start", command_start, "서버 시작 (로그는 logs 폴더)")
    add("stop", command_stop, "서버 중지")
    add("restart", command_restart, "서버 다시 시작")
    logs = add("logs", command_logs, "서버 로그 끝부분")
    logs.add_argument(
        "--lines", type=int, default=config.LOG_LINES_DEFAULT, help=f"보여 줄 줄 수 (기본 {config.LOG_LINES_DEFAULT})"
    )
    logs.add_argument(
        "--kind", choices=["server", "access"], default="server", help="server 서버 기록 (기본) · access 요청 한 줄씩"
    )
    logs.add_argument("--file", default="", metavar="파일", help="로그 폴더 안의 파일 이름 (비우면 가장 최근 파일)")
    logs.add_argument("--grep", default="", help="이 글자가 있는 줄만")
    logs.add_argument("--level", choices=list(log_files.LEVELS), default="", help="이 수준 이상만 (예: WARN · ERROR)")
    logs.add_argument("--problems", action="store_true", help="WARN · ERROR 줄만 (--level WARN 과 같음)")
    logs.add_argument("--follow", action="store_true", help="새로 붙는 줄을 이어서 보기 (Ctrl+C 로 끝)")
    settings = add("settings", command_settings, "app.ini 보기 · 바꾸기")
    settings.add_argument("changes", nargs="*", help="구역.키=값 (예: server.port=8081)")
    add("users", command_users, "계정 목록", needs_login=True)
    backup = add("backup", command_backup, "백업 목록 · 만들기 · 복원", needs_login=True)
    backup.add_argument("--create", action="store_true", help="지금 백업")
    backup.add_argument("--with-files", action="store_true", help="첨부파일도 함께")
    backup.add_argument("--restore", default="", metavar="파일", help="이 백업으로 복원")
    audit = add("audit", command_audit, "감사 로그", needs_login=True)
    audit.add_argument("--from", dest="date_from", default="", help="YYYY-MM-DD")
    audit.add_argument("--to", dest="date_to", default="", help="YYYY-MM-DD")
    audit.add_argument("--emp", default="", help="멤버 ID")
    audit.add_argument("--kind", default="", help="종류 (예: DELETE · RESET · DOWNLOAD)")
    return parser


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")   # Windows cmd 에서 한글이 깨지지 않게
    args = build_parser().parse_args()
    try:
        args.function(args)
    except ServerApiError as error:
        raise SystemExit("[오류] " + error.message) from error


if __name__ == "__main__":
    main()

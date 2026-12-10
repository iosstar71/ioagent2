# -*- coding: utf-8 -*-
"""
IOSTAR-PM Workgroup 서버 관리 — 명령줄(cmd) 판. 화면(app.py)과 같은 services/ 를 씀.
파이썬 기본 기능만 쓰므로 따로 설치할 것이 없습니다 (화면 판만 streamlit 필요).

사용 예 (admin_console 폴더에서):
    python admin_cli.py status                       서버 켜짐/꺼짐 · 버전 · 주소
    python admin_cli.py start | stop | restart       서버 시작 · 중지 · 다시 시작 (stop 은 이 도구로 시작한 서버만)
    python admin_cli.py logs --lines 100 --problems  서버 로그 끝부분 (문제 줄만)
    python admin_cli.py settings                     app.ini 값 모두 보기
    python admin_cli.py settings server.port=8081    app.ini 값 바꾸기 (여러 개 가능)
    python admin_cli.py users                        계정 목록                  ┐
    python admin_cli.py backup                       백업 목록                  │
    python admin_cli.py backup --create [--with-files]                          │ 관리자 로그인
    python admin_cli.py backup --restore <파일 이름>                            │ (암호를 물어봄)
    python admin_cli.py audit --from 2026-12-01 --kind AI                       │
    python admin_cli.py ai --on --per-hour 20        AI 도우미 켜기 · 끄기       ┘
    python admin_cli.py ai --test                    claude 연결 · 인증 시험 (서버 PC 의 CLI 버전 · 쓸 옵션도 보임)
    python admin_cli.py ai --model claude-sonnet-5-5 --timeout 180   app.ini [ai] 값 바꾸기 (restart 로 적용)

새 명령을 더하려면: command_xxx(args) 함수를 만들고 build_parser() 에 한 줄 더함.
"""
import argparse
import getpass
import sys

import config
from services import log_files, server_process
from services.ini_file import read_ini, write_ini_values
from services.server_api import ServerApi, ServerApiError


# ── 공통 ─────────────────────────────────────────────────────────
def print_table(rows: list, columns: list):
    """rows: dict 목록, columns: [(제목, 키)] — 칸 너비를 맞춰 출력"""
    if not rows:
        print("(없음)")
        return
    cells = [[str(row.get(key, "")) for _, key in columns] for row in rows]
    widths = [max(len(title), *(len(c[i]) for c in cells)) for i, (title, _) in enumerate(columns)]
    print("  ".join(title.ljust(w) for (title, _), w in zip(columns, widths)))
    print("  ".join("-" * w for w in widths))
    for cell_row in cells:
        print("  ".join(value.ljust(w) for value, w in zip(cell_row, widths)))


def logged_in_api(args) -> ServerApi:
    """관리자 로그인한 ServerApi. 암호는 --password 가 없으면 화면에 보이지 않게 물어봄"""
    api = ServerApi()
    password = args.password or getpass.getpass(f"{args.user} 암호: ")
    api.login(args.user, password)
    return api


# ── 서버 ─────────────────────────────────────────────────────────
def command_status(args):
    api = ServerApi()
    status = server_process.get_status(api)
    print(f"상태     : {'켜짐' if status.is_responding else '꺼짐'}")
    print(f"버전     : {status.version or '-'}")
    print(f"주소     : {api.base_url}")
    print(f"시작한 곳: {'이 관리 도구 (프로세스 ' + str(status.process_id) + ')' if status.started_by_console else '다른 창 또는 꺼짐'}")


def command_start(args):
    print(server_process.start_server(ServerApi()))


def command_stop(args):
    print(server_process.stop_server(ServerApi()))


def command_restart(args):
    print(server_process.restart_server(ServerApi()))


def command_logs(args):
    files = log_files.list_log_files()
    if not files:
        print(f"로그 파일이 없습니다 ({log_files.log_folder()}).")
        return
    for line in log_files.read_last_lines(files[0], args.lines, args.grep, args.problems):
        print(line)


def command_settings(args):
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
def command_users(args):
    data = logged_in_api(args).list_users()
    rows = [dict(u, admin="예" if u.get("sysAdmin") else "", initial="예" if u.get("pwdDefault") else "",
                 projects=", ".join(f"{pid}({config.PROJECT_ROLE_LABELS.get(r.get('role'), r.get('role'))})"
                                    for pid, r in (u.get("projectRoles") or {}).items()))
            for u in data.get("users", [])]
    print_table(rows, [("멤버 ID", "empNo"), ("이름", "name"), ("소속", "dept"), ("관리자", "admin"), ("초기 암호", "initial"), ("프로젝트", "projects")])


def command_backup(args):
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
    print_table(data.get("backups", []), [("파일", "name"), ("종류", "kind"), ("만든 때", "createdAt"), ("만든 사람", "createdBy"), ("크기", "size")])


def command_audit(args):
    result = logged_in_api(args).audit_log(args.date_from, args.date_to, args.emp, args.kind)
    print_table(result.get("rows", []), [("시각", "at"), ("멤버", "emp"), ("프로젝트", "project"), ("종류", "kindName"), ("대상", "target"), ("내용", "detail")])
    usage = result.get("aiUsage")
    if usage:
        print(f"\nAI 사용량: 질의 {usage['asks']} · 오류 {usage['errors']} · 거부 {usage['blocked']} · 보낸 글자 {usage['chars']:,} · 비용 ${usage['cost']:.2f}")


# app.ini [ai] 에 바로 쓰는 값: 명령줄 옵션 이름 → app.ini 키
AI_INI_OPTIONS = {"engine": "ai_engine", "model": "ai_model", "cli_cmd": "ai_cli_cmd", "timeout": "ai_timeout_sec",
                  "max_concurrent": "ai_max_concurrent", "roles": "ai_roles", "max_context_kb": "ai_max_context_kb",
                  "mask_project": "ai_mask_project", "log_text": "ai_log_text", "max_budget_usd": "ai_max_budget_usd"}


def print_ai_check(check: dict):
    print(f"  CLI 명령   : {check.get('cliCmd')}  →  {check.get('cliPath') or '찾을 수 없음'}")
    print(f"  CLI 버전   : {check.get('version') or '-'} ({'준비됨' if check.get('ready') else '준비 안 됨'})")
    print(f"  인증       : {'API 키 (환경 변수)' if check.get('auth') == 'api_key' else 'claude 로그인 (/login)'}")
    print(f"  모델       : {check.get('model') or 'CLI 기본'}")
    if check.get("options"):
        print(f"  쓸 옵션    : {' '.join(check['options'])}" + (" (지시문은 질문 앞에)" if check.get("systemInPrompt") else ""))
    test = check.get("test")
    if test:
        if test["ok"]:
            print(f"  연결 시험  : 성공 ({test['elapsedMs'] / 1000:.1f}초, 모델 {test.get('model') or '-'}) — 답: {test['reply'][:60]}")
        else:
            print(f"  연결 시험  : 실패 — {test['error']}")


def command_ai(args):
    """AI 도우미: 상태 · 점검 · 켜기/끄기 · app.ini [ai] 값 바꾸기"""
    ini_changes = {("ai", AI_INI_OPTIONS[name]): str(value) for name, value in vars(args).items()
                   if name in AI_INI_OPTIONS and value is not None}
    if ini_changes:
        changed = write_ini_values(config.APP_INI_PATH, ini_changes)
        print("app.ini [ai] 바꿈: " + (", ".join(key for _, key in changed) or "없음") + " — 서버를 다시 시작해야 적용됩니다 (restart).")

    wants_server_change = args.on or args.off or args.per_hour
    api = ServerApi()
    if not api.ping():
        # 서버가 꺼져 있으면 켜기/끄기 · 횟수도 app.ini 에 (서버 화면에서 저장한 값이 있으면 그 값이 앞섬)
        if wants_server_change:
            fallback = {}
            if args.on or args.off:
                fallback[("ai", "ai_enabled")] = "1" if args.on else "0"
            if args.per_hour:
                fallback[("ai", "ai_per_user_per_hour")] = str(args.per_hour)
            write_ini_values(config.APP_INI_PATH, fallback)
            print("서버가 꺼져 있어 app.ini 에 적었습니다. (관리 화면에서 저장한 AI 설정이 있으면 서버는 그 값을 먼저 씀)")
        print("\n[app.ini [ai]]")
        for section in read_ini(config.APP_INI_PATH):
            if section.name == "ai":
                for setting in section.settings:
                    print(f"  {setting.key}={setting.value}")
        print("\n서버가 꺼져 있어 CLI 점검 · 연결 시험은 서버를 켠 뒤에 됩니다 (python admin_cli.py start).")
        return

    api = logged_in_api(args)
    current = api.ai_settings()
    if wants_server_change:
        enabled = True if args.on else False if args.off else current["enabled"]
        current = api.save_ai_settings(enabled, args.per_hour or current["perHour"])
    print(f"AI 도우미: {'켬' if current['enabled'] else '끔'} · 멤버마다 1시간 {current['perHour']}번 · 끈 프로젝트: {', '.join(current.get('offProjects') or []) or '없음'}")
    if args.test:
        print("연결 시험 중… (claude 에 짧은 질문을 한 번 보냄)")
    print_ai_check(api.check_ai(run_test=args.test))


# ── 명령 정의 ───────────────────────────────────────────────────
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=config.PROGRAM_TITLE + " (명령줄)",
                                     formatter_class=argparse.RawDescriptionHelpFormatter, epilog="사용 예" + __doc__.split("사용 예", 1)[1].split("새 명령")[0])
    commands = parser.add_subparsers(dest="command", required=True, metavar="명령")

    def add(name, function, help_text, needs_login=False):
        sub = commands.add_parser(name, help=help_text)
        sub.set_defaults(function=function)
        if needs_login:
            sub.add_argument("--user", default="admin", help="관리자 멤버 ID (기본 admin)")
            sub.add_argument("--password", default="", help="암호 (비우면 물어봄 — 기록이 남지 않게 비우는 것을 권장)")
        return sub

    add("status", command_status, "서버 상태")
    add("start", command_start, "서버 시작 (로그는 logs 폴더)")
    add("stop", command_stop, "서버 중지 (이 도구로 시작한 서버만)")
    add("restart", command_restart, "서버 다시 시작")
    logs = add("logs", command_logs, "서버 로그 끝부분")
    logs.add_argument("--lines", type=int, default=config.LOG_LINES_DEFAULT)
    logs.add_argument("--grep", default="", help="이 글자가 있는 줄만")
    logs.add_argument("--problems", action="store_true", help="ERROR · SECURITY · TLS 줄만")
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
    audit.add_argument("--kind", default="", help="종류 (AI = AI 전체)")
    ai = add("ai", command_ai, "AI 도우미 상태 · 점검 · 설정", needs_login=True)
    ai.add_argument("--test", action="store_true", help="claude 에 짧은 질문을 한 번 보내 연결 · 인증 확인")
    ai.add_argument("--on", action="store_true", help="AI 켜기 (서버가 꺼져 있으면 app.ini 에)")
    ai.add_argument("--off", action="store_true", help="AI 끄기")
    ai.add_argument("--per-hour", type=int, default=0, help="멤버마다 1시간 요청 수")
    ai.add_argument("--engine", choices=["cli", "mock"], help="app.ini: cli = claude 실행 / mock = 시험 응답")
    ai.add_argument("--model", help="app.ini: 모델 (빈 값 \"\" = CLI 기본)")
    ai.add_argument("--cli-cmd", help="app.ini: claude 명령 (PATH 에 없으면 전체 경로)")
    ai.add_argument("--timeout", type=int, help="app.ini: 요청 하나를 기다리는 시간(초)")
    ai.add_argument("--max-concurrent", type=int, help="app.ini: 서버 전체 동시 요청 수")
    ai.add_argument("--roles", help="app.ini: 쓸 수 있는 역할 (예: \"SYS_ADMIN PM LEAD\", 빈 값 = 모두)")
    ai.add_argument("--max-context-kb", type=int, help="app.ini: 한 번에 보낼 크기(KB)")
    ai.add_argument("--mask-project", choices=["0", "1"], help="app.ini: 프로젝트 이름도 가림")
    ai.add_argument("--log-text", choices=["0", "1"], help="app.ini: 감사 로그에 질문 · 답 앞부분도 남김")
    ai.add_argument("--max-budget-usd", help="app.ini: 요청 하나의 비용 한도 (빈 값 = 없음)")
    return parser


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")   # Windows cmd 에서 한글이 깨지지 않게
    args = build_parser().parse_args()
    try:
        args.function(args)
    except ServerApiError as error:
        raise SystemExit("[오류] " + error.message)


if __name__ == "__main__":
    main()

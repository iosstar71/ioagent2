# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 감사 로그 (Workgroup) — 누가 · 언제 · 어디서(IP) · 무엇을 했는지

  기록은 서버가 함: 사람 · 시각 · IP 는 세션과 접속 정보로 정하고, 화면이 보내는 값은 '종류 · 범위' 설명에만 씀
  자료 DB 와 다른 파일(data/audit_log.db)에 둠 — 백업 복원 · 데이터 초기화로 지워지지 않게
  화면에서 지우거나 고칠 수 없음. 보관 기간(app.ini [audit] keep_days, 기본 365일)이 지난 줄은 서버가 정리

  POST /api/audit/list       {from, to, emp, kind}  → 기록 (Admin · 그 프로젝트 PM)
  POST /api/audit/download   {kind, target}         → 화면에서 만드는 파일(엑셀 · 워드 · PPT · JSON · CSV) 내려받기 허가 + 기록
                                                       다운로드가 제한된 멤버는 403 DOWNLOAD_BLOCKED
  POST /api/audit/event      {kind: MERGE, target, detail} → 화면에서만 알 수 있는 일(파일 Merge 반영) 기록
"""
from __future__ import annotations

import datetime
import threading
import time
from typing import Any, TYPE_CHECKING

from . import approvals, db, settings, sso
from .permission import is_sys_admin
from .common import AuthError, MANAGER_ROLES, now_dt, now_str
from .logger import write_server_log

if TYPE_CHECKING:
    from .handler import WbsHttpHandler

APPROVAL_MODES = {"off": "승인 안 씀", "pmo": "고객 PMO 승인"}   # 화면 #cfgApprovalMode 와 같은 이름
KINDS = {
    "DELETE": "자료 삭제",
    "RESET": "초기화",
    "RESTORE": "백업 복원",
    "MERGE": "파일 Merge 반영",
    "LOCK": "잠금 강제 해제",
    "DOWNLOAD": "다운로드",
    "DOWNLOAD_BLOCKED": "다운로드 거부",
    "LOGIN_FAIL": "로그인 실패 연속",
    "PASSWORD": "암호 초기화 · 지정",
    "PERMISSION": "권한 · 다운로드 제한 변경",
    "MEMBER": "멤버 추가 · 삭제",
    "BASELINE": "기준선 변경",
    "SETTING": "보안 설정 변경",
}
_LOCK = threading.Lock()
_last_purge = [0.0]
MAX_ROWS = 5000


def keep_days() -> int:
    return settings.config_int("keep_days", 365, 1, 3650)


def _connect() -> db.Connection:
    conn = db.connect_audit()
    conn.execute(f"""CREATE TABLE IF NOT EXISTS TB_AUDIT_LOG (
        LOG_ID {db.IDENTITY}, LOGGED_AT TEXT NOT NULL, EMP_NO TEXT, IP TEXT,
        PROJECT_ID TEXT, KIND TEXT NOT NULL, TARGET TEXT, DETAIL TEXT)""")
    conn.execute("CREATE INDEX IF NOT EXISTS IX_AUDIT_AT ON TB_AUDIT_LOG (LOGGED_AT)")
    return conn


def ip_of(handler: WbsHttpHandler) -> str:
    return sso.client_ip(handler)


def write(kind: str, emp: str = "", ip: str = "", pid: str = "", target: str = "", detail: str = "") -> None:
    """한 줄 기록. 기록이 실패해도 업무 요청은 막지 않음 (서버 로그에 남김)"""
    if kind not in KINDS:
        kind = "MEMBER" if kind == "USER" else kind
    try:
        with _LOCK:
            conn = _connect()
            try:
                conn.execute(
                    "INSERT INTO TB_AUDIT_LOG (LOGGED_AT, EMP_NO, IP, PROJECT_ID, KIND, TARGET, DETAIL) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (
                        now_str(),
                        str(emp or "")[:60],
                        str(ip or "")[:60],
                        str(pid or "")[:40],
                        kind,
                        str(target or "")[:300],
                        str(detail or "")[:2000],
                    ),
                )
                if time.time() - _last_purge[0] > 3600:
                    _last_purge[0] = time.time()
                    conn.execute(
                        "DELETE FROM TB_AUDIT_LOG WHERE LOGGED_AT < ?",
                        ((now_dt() - datetime.timedelta(days=keep_days())).strftime("%Y-%m-%d %H:%M:%S"),),
                    )
                conn.commit()
            finally:
                conn.close()
    except db.Error as e:
        write_server_log(f"[AUDIT] write failed ({kind} {target}): {e}", level="ERROR")


def by(
    handler: WbsHttpHandler, info: dict, kind: str, target: str = "", detail: str = "", pid: str | None = None
) -> None:
    """요청한 사람 · IP 로 기록"""
    write(
        kind,
        (info or {}).get("empNo", ""),
        ip_of(handler),
        pid if pid is not None else (info or {}).get("projectId", ""),
        target,
        detail,
    )


def query(
    pid: str | None = None, date_from: str = "", date_to: str = "", emp: str = "", kind: str = "", common: bool = False
) -> list:
    """pid 를 주면 그 프로젝트 기록만 — common(관리자)이면 프로젝트가 없는 기록(계정 · 서버 설정 · 로그인 실패)도 함께"""
    args: list = []
    sql = "SELECT LOGGED_AT, EMP_NO, IP, PROJECT_ID, KIND, TARGET, DETAIL FROM TB_AUDIT_LOG WHERE 1=1"
    if pid is not None:
        sql += " AND (PROJECT_ID = ? OR PROJECT_ID = '')" if common else " AND PROJECT_ID = ?"
        args.append(pid)
    if date_from:
        sql += " AND LOGGED_AT >= ?"
        args.append(str(date_from)[:10])
    if date_to:
        sql += " AND LOGGED_AT < date(?, '+1 day')"
        args.append(str(date_to)[:10])
    if emp:
        sql += " AND lower(EMP_NO) = lower(?)"
        args.append(str(emp)[:60])
    if kind:
        sql += " AND KIND = ?"
        args.append(str(kind)[:30])
    sql += " ORDER BY LOG_ID DESC LIMIT ?"
    args.append(MAX_ROWS)
    with _LOCK:
        conn = _connect()
        try:
            rows = conn.execute(sql, args).fetchall()
        finally:
            conn.close()
    return [
        {
            "at": r[0],
            "emp": r[1],
            "ip": r[2],
            "project": r[3],
            "kind": r[4],
            "kindName": KINDS.get(r[4], r[4]),
            "target": r[5],
            "detail": r[6],
        }
        for r in rows
    ]


# ---- 자료 저장 때 서버가 비교해서 찾는 일 (Store.save 가 부름) ----
ROW_KEYS = {k: d["audit"] for k, d in settings.DATASETS.items() if d.get("audit")}   # 자료 묶음 정의(datasets.js audit) 한 곳


def _row_id(key: str, row: dict) -> str:
    if not isinstance(row, dict):
        return ""
    if key == "deliverablesData":
        return f"{row.get('id', '')}:{row.get('name', '')}"
    return str(row.get("id", ""))


def _row_events(key: str, before: Any, after: Any) -> list:
    """사라진 행"""
    b = {_row_id(key, r) for r in (before or []) if isinstance(r, dict)}
    a = {_row_id(key, r) for r in (after or []) if isinstance(r, dict)}
    gone = sorted(x for x in b - a if x)
    # WBS 는 Task 를 넣고 빼면 번호가 다시 매겨지므로 건수로 판단 (ID 만 바뀐 것은 삭제가 아님)
    n = len(before or []) - len(after or []) if key == "wbsData" else len(gone)
    return [("DELETE", f"{ROW_KEYS[key]} {n}건", ", ".join(gone[:30]))] if n > 0 else []


def _baseline_events(before: Any, after: Any) -> list:
    """기준선 — 차수마다 새로 생긴 것 · 상태(승인 요청 → 승인 · 반려 · 요청 취소)가 바뀐 것"""
    before = before if isinstance(before, list) else []
    if before and not after:
        return [("BASELINE", "기준선 지우기", f"지운 기준선 {len(before)}개")]
    if not isinstance(after, list):
        return []
    out = []
    state = {"draft": "승인 요청", "confirmed": "확정", "rejected": "반려", "withdrawn": "요청 취소"}
    old = {str(x.get("no")): x for x in before if isinstance(x, dict)}
    for x in (r for r in after if isinstance(r, dict)):
        was, now = old.get(str(x.get("no"))), str(x.get("status") or "confirmed")   # 상태가 없는 기준선 = 확정
        if was is None or (was.get("status") or "confirmed") != now:
            out.append(("BASELINE", f"기준선 {x.get('no', '')} {state.get(now, now)}", str(x.get("reason") or "")))
    return out


def _config_events(before: Any, after: dict) -> list:
    """승인 방식 · 기준선"""
    before = before if isinstance(before, dict) else None
    was, now = approvals.mode(before) if before is not None else None, approvals.mode(after)
    out = (
        [("SETTING", "승인 방식", f"{APPROVAL_MODES.get(was, was)} → {APPROVAL_MODES.get(now, now)}")]
        if was and was != now
        else []
    )
    return out + _baseline_events((before or {}).get("baselines"), after.get("baselines"))


def _member_events(emp: str, old: dict | None, new: dict | None) -> list:
    """멤버 한 사람의 이 프로젝트 참여 정보 (없으면 None)"""
    if old is None:
        return [] if new is None else [("MEMBER", emp, f"추가 ({new.get('role', '')} · {new.get('subsystem', '')})")]
    if new is None:
        return [("MEMBER", emp, "삭제")]
    changed = []
    if old.get("role") != new.get("role") or old.get("subsystem") != new.get("subsystem"):
        changed.append(f"역할 {old.get('role')}/{old.get('subsystem')} → {new.get('role')}/{new.get('subsystem')}")
    if bool(old.get("noDownload")) != bool(new.get("noDownload")):
        changed.append("다운로드 " + ("금지" if new.get("noDownload") else "허용"))
    return [("PERMISSION", emp, " · ".join(changed))] if changed else []


def _user_events(before: Any, after: Any, pid: str) -> list:
    """멤버 · 권한 · 암호"""
    def by_emp(users: list) -> dict:
        return {str(u.get("empNo", "")).lower(): u for u in (users or []) if isinstance(u, dict)}

    def role_here(user: dict | None) -> dict | None:
        roles = (user or {}).get("projectRoles") or {}
        return roles.get(pid) if isinstance(roles, dict) else None

    out, old, new = [], by_emp(before), by_emp(after)
    for emp in sorted(set(old) | set(new)):
        out += _member_events(emp, role_here(old.get(emp)), role_here(new.get(emp)))
        pwd = pwd_event(old.get(emp), new.get(emp))
        if pwd:
            out.append(("PASSWORD", emp, pwd))
    return out


def diff_events(key: str, before: Any, after: Any, pid: str) -> list:
    """저장 전후 비교 → [(kind, target, detail)]: 사라진 행, 기준선 확정, 멤버 · 권한 변경"""
    if key in ROW_KEYS:
        return _row_events(key, before, after)
    if key == "projectConfig" and isinstance(after, dict):
        return _config_events(before, after)
    if key == "projectUsers":
        return _user_events(before, after, pid)
    return []


def pwd_event(before: dict | None, after: dict | None) -> str:
    """관리자 · PM 이 바꾼 암호 (초기화 · 임시 암호 지정) — 계정 하나에 한 건 (프로젝트마다 남기지 않음)"""
    if after is None or not before:
        return ""
    if before.get("pwdHash") and not after.get("pwdHash"):
        return "기본 암호(1234)로 초기화"
    if after.get("pwdHash") and after.get("pwdHash") != before.get("pwdHash") and after.get("pwdTemp"):
        return "임시 암호 지정"
    return ""


# ---- 다운로드 제한 ----
def no_download(info: dict) -> bool:
    """이 프로젝트에서 다운로드가 제한된 멤버인지 (관리자 · PM 은 제한하지 않음)"""
    return bool(info and info.get("noDownload")) and info.get("role") not in MANAGER_ROLES


def guard_download(handler: WbsHttpHandler, info: dict, kind_name: str, target: str = "") -> None:
    """서버가 내보내는 파일(백업 · 첨부) 앞에서: 제한된 멤버면 거부 + 기록"""
    if no_download(info):
        by(handler, info, "DOWNLOAD_BLOCKED", kind_name, target)
        raise AuthError("다운로드가 제한된 계정입니다 — PM 에게 요청하세요.", 403, "DOWNLOAD_BLOCKED")
    by(handler, info, "DOWNLOAD", kind_name, target)


# ---- API ----
def api_list(handler: WbsHttpHandler, req: dict) -> None:
    info = handler.require_user(req=req)
    if info["role"] not in MANAGER_ROLES:
        raise AuthError("감사 로그는 Admin · PM 만 볼 수 있습니다.", 403)
    admin = is_sys_admin(info)
    pid = None if (admin and req.get("allProjects")) else info["projectId"]
    kind = req.get("kind") or ""
    rows = query(pid, req.get("from") or "", req.get("to") or "", req.get("emp") or "", kind, common=admin)
    out = {"ok": True, "rows": rows, "kinds": KINDS, "keepDays": keep_days(), "max": MAX_ROWS}
    handler.send_json(200, out)



DOWNLOAD_NAMES = {
    "excel": "엑셀",
    "word": "워드",
    "ppt": "PPT",
    "json": "JSON 백업",
    "merge": "파일 Merge",
    "csv": "감사 로그 CSV",
    "file": "파일",
}


def api_download(handler: WbsHttpHandler, req: dict) -> None:
    info = handler.require_user(req=req)
    kind = str(req.get("kind") or "file")
    guard_download(handler, info, DOWNLOAD_NAMES.get(kind, "파일"), str(req.get("target") or "")[:300])
    handler.send_json(200, {"ok": True})


def api_event(handler: WbsHttpHandler, req: dict) -> None:
    info = handler.require_user(req=req)
    kind = str(req.get("kind") or "")
    if kind != "MERGE":
        raise AuthError("기록할 수 없는 종류입니다.", 400)
    by(handler, info, kind, str(req.get("target") or "")[:300], str(req.get("detail") or "")[:2000])
    handler.send_json(200, {"ok": True})


ROUTES = {
    "/api/audit/list": api_list,
    "/api/audit/download": api_download,
    "/api/audit/event": api_event,
}

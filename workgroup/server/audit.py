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
import datetime
import threading
import time

from . import approvals, db, settings, sso
from .common import AuthError, MANAGER_ROLES, now_dt, now_str
from .logger import write_server_log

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


def keep_days():
    return settings.config_int("keep_days", 365, 1, 3650)


def _connect():
    conn = db.connect_audit()
    conn.execute(f"""CREATE TABLE IF NOT EXISTS TB_AUDIT_LOG (
        LOG_ID {db.IDENTITY}, LOGGED_AT TEXT NOT NULL, EMP_NO TEXT, IP TEXT,
        PROJECT_ID TEXT, KIND TEXT NOT NULL, TARGET TEXT, DETAIL TEXT)""")
    conn.execute("CREATE INDEX IF NOT EXISTS IX_AUDIT_AT ON TB_AUDIT_LOG (LOGGED_AT)")
    return conn


def ip_of(handler):
    return sso.client_ip(handler)


def write(kind: str, emp: str = "", ip="", pid: str = "", target: str = "", detail: str = "") -> None:
    """한 줄 기록. 기록이 실패해도 업무 요청은 막지 않음 (서버 로그에 남김)"""
    if kind not in KINDS:
        kind = "MEMBER" if kind == "USER" else kind
    try:
        with _LOCK:
            conn = _connect()
            try:
                conn.execute("INSERT INTO TB_AUDIT_LOG (LOGGED_AT, EMP_NO, IP, PROJECT_ID, KIND, TARGET, DETAIL) VALUES (?, ?, ?, ?, ?, ?, ?)",
                             (now_str(), str(emp or "")[:60], str(ip or "")[:60], str(pid or "")[:40], kind, str(target or "")[:300], str(detail or "")[:2000]))
                if time.time() - _last_purge[0] > 3600:
                    _last_purge[0] = time.time()
                    conn.execute("DELETE FROM TB_AUDIT_LOG WHERE LOGGED_AT < ?", ((now_dt() - datetime.timedelta(days=keep_days())).strftime("%Y-%m-%d %H:%M:%S"),))
                conn.commit()
            finally:
                conn.close()
    except db.Error as e:
        write_server_log(f"[AUDIT] write failed ({kind} {target}): {e}", level="ERROR")


def by(handler, info, kind: str, target: str = "", detail: str = "", pid=None) -> None:
    """요청한 사람 · IP 로 기록"""
    write(kind, (info or {}).get("empNo", ""), ip_of(handler), pid if pid is not None else (info or {}).get("projectId", ""), target, detail)


def query(pid=None, date_from="", date_to="", emp: str = "", kind: str = "", common=False) -> list:
    """pid 를 주면 그 프로젝트 기록만 — common(관리자)이면 프로젝트가 없는 기록(계정 · 서버 설정 · 로그인 실패)도 함께"""
    sql, args = "SELECT LOGGED_AT, EMP_NO, IP, PROJECT_ID, KIND, TARGET, DETAIL FROM TB_AUDIT_LOG WHERE 1=1", []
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
    return [{"at": r[0], "emp": r[1], "ip": r[2], "project": r[3], "kind": r[4], "kindName": KINDS.get(r[4], r[4]), "target": r[5], "detail": r[6]} for r in rows]


# ---- 자료 저장 때 서버가 비교해서 찾는 일 (Store.save 가 부름) ----
ROW_KEYS = {k: d["audit"] for k, d in settings.DATASETS.items() if d.get("audit")}   # 자료 묶음 정의(datasets.js audit) 한 곳


def _row_id(key, row):
    if not isinstance(row, dict):
        return ""
    if key == "deliverablesData":
        return f"{row.get('id', '')}:{row.get('name', '')}"
    return str(row.get("id", ""))


def diff_events(key: str, before, after, pid: str):
    """저장 전후 비교 → [(kind, target, detail)]: 사라진 행, 기준선 확정, 멤버 · 권한 변경"""
    out = []
    if key in ROW_KEYS:
        b = {_row_id(key, r) for r in (before or []) if isinstance(r, dict)}
        a = {_row_id(key, r) for r in (after or []) if isinstance(r, dict)}
        gone = sorted(x for x in b - a if x)
        # WBS 는 Task 를 넣고 빼면 번호가 다시 매겨지므로 건수로 판단 (ID 만 바뀐 것은 삭제가 아님)
        if key == "wbsData":
            n = len(before or []) - len(after or [])
            if n > 0:
                out.append(("DELETE", f"{ROW_KEYS[key]} {n}건", ", ".join(gone[:30])))
        elif gone:
            out.append(("DELETE", f"{ROW_KEYS[key]} {len(gone)}건", ", ".join(gone[:30])))
    elif key == "projectConfig" and isinstance(after, dict):
        was, now = approvals.mode(before) if isinstance(before, dict) else None, approvals.mode(after)
        if was and was != now:
            out.append(("SETTING", "승인 방식", f"{APPROVAL_MODES.get(was, was)} → {APPROVAL_MODES.get(now, now)}"))
        bl_b = (before or {}).get("baselines") if isinstance(before, dict) else None
        bl_a = after.get("baselines")
        if bl_b and not bl_a:
            out.append(("BASELINE", "기준선 지우기", f"지운 기준선 {len(bl_b)}개"))
        elif isinstance(bl_a, list):   # 차수마다 새로 생긴 것 · 상태(승인 요청 → 승인 · 반려 · 요청 취소)가 바뀐 것을 기록
            state = {"draft": "승인 요청", "confirmed": "확정", "rejected": "반려", "withdrawn": "요청 취소"}
            old = {str(x.get("no")): x for x in (bl_b or []) if isinstance(x, dict)}
            for x in (r for r in bl_a if isinstance(r, dict)):
                was, now = old.get(str(x.get("no"))), x.get("status") or "confirmed"   # 상태가 없는 기준선 = 확정
                if was is None or (was.get("status") or "confirmed") != now:
                    out.append(("BASELINE", f"기준선 {x.get('no', '')} {state.get(now, now)}", str(x.get("reason") or "")))
    elif key == "projectUsers":
        bm = {str(u.get("empNo", "")).lower(): u for u in (before or []) if isinstance(u, dict)}
        am = {str(u.get("empNo", "")).lower(): u for u in (after or []) if isinstance(u, dict)}

        def mem(user):
            pr = (user or {}).get("projectRoles") or {}
            return pr.get(pid) if isinstance(pr, dict) else None
        for k in sorted(set(bm) | set(am)):
            o, n = mem(bm.get(k)), mem(am.get(k))
            if o is None and n is not None:
                out.append(("MEMBER", k, f"추가 ({n.get('role', '')} · {n.get('subsystem', '')})"))
            elif o is not None and n is None:
                out.append(("MEMBER", k, "삭제"))
            elif o is not None and n is not None:
                ch = []
                if o.get("role") != n.get("role") or o.get("subsystem") != n.get("subsystem"):
                    ch.append(f"역할 {o.get('role')}/{o.get('subsystem')} → {n.get('role')}/{n.get('subsystem')}")
                if bool(o.get("noDownload")) != bool(n.get("noDownload")):
                    ch.append("다운로드 " + ("금지" if n.get("noDownload") else "허용"))
                if ch:
                    out.append(("PERMISSION", k, " · ".join(ch)))
            p = pwd_event(bm.get(k), am.get(k))
            if p:
                out.append(("PASSWORD", k, p))
    return out


def pwd_event(before, after) -> str:
    """관리자 · PM 이 바꾼 암호 (초기화 · 임시 암호 지정) — 계정 하나에 한 건 (프로젝트마다 남기지 않음)"""
    if after is None or not before:
        return ""
    if before.get("pwdHash") and not after.get("pwdHash"):
        return "기본 암호(1234)로 초기화"
    if after.get("pwdHash") and after.get("pwdHash") != before.get("pwdHash") and after.get("pwdTemp"):
        return "임시 암호 지정"
    return ""


# ---- 다운로드 제한 ----
def no_download(info):
    """이 프로젝트에서 다운로드가 제한된 멤버인지 (관리자 · PM 은 제한하지 않음)"""
    return bool(info and info.get("noDownload")) and info.get("role") not in MANAGER_ROLES


def guard_download(handler, info, kind_name, target: str = "") -> None:
    """서버가 내보내는 파일(백업 · 첨부) 앞에서: 제한된 멤버면 거부 + 기록"""
    if no_download(info):
        by(handler, info, "DOWNLOAD_BLOCKED", kind_name, target)
        raise AuthError("다운로드가 제한된 계정입니다 — PM 에게 요청하세요.", 403, "DOWNLOAD_BLOCKED")
    by(handler, info, "DOWNLOAD", kind_name, target)


# ---- API ----
def api_list(handler, req: dict) -> None:
    info = handler.require_user(req=req)
    if info["role"] not in MANAGER_ROLES:
        raise AuthError("감사 로그는 Admin · PM 만 볼 수 있습니다.", 403)
    admin = info.get("baseRole") == "SYS_ADMIN"
    pid = None if (admin and req.get("allProjects")) else info["projectId"]
    kind = req.get("kind") or ""
    rows = query(pid, req.get("from") or "", req.get("to") or "", req.get("emp") or "", kind, common=admin)
    out = {"ok": True, "rows": rows, "kinds": KINDS, "keepDays": keep_days(), "max": MAX_ROWS}
    handler.send_json(200, out)



DOWNLOAD_NAMES = {"excel": "엑셀", "word": "워드", "ppt": "PPT", "json": "JSON 백업", "merge": "파일 Merge", "csv": "감사 로그 CSV", "file": "파일"}


def api_download(handler, req):
    info = handler.require_user(req=req)
    kind = str(req.get("kind") or "file")
    guard_download(handler, info, DOWNLOAD_NAMES.get(kind, "파일"), str(req.get("target") or "")[:300])
    handler.send_json(200, {"ok": True})


def api_event(handler, req):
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

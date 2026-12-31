# -*- coding: utf-8 -*-
"""[Workgroup] 서브시스템 체크아웃 · 체크인 (편집 잠금)

  범위(scope)
    SUB:<서브시스템>  그 서브시스템의 WBS · 요구사항 · 산출물 · VOC (DATASETS 의 part == "system")
    PROJECT          기준정보(프로젝트 기준정보 · 분야/서브시스템 · 표준 산출물) — 다른 사람이 잡고 있을 때만 막음

  규칙 (conf/app.ini [lock])
    lock_mode = required : 서브시스템 자료는 내가 체크아웃해야 저장 / advisory : 남이 잡은 것만 막음 / off : 사용 안 함
    lock_hours = 0       : 0 = 자동으로 풀지 않음(기본 — 체크인 · 강제 해제로만). 숫자면 유효 시간 — 그 사람이 저장 · 불러오기 · 잠금 조회를 할 때마다 다시 연장
  주기 신호(heartbeat) 없음 — 만료는 누군가 요청할 때 계산(lazy). 백그라운드 작업도 없음.

  API (POST)
    /api/locks/list           {}                        → {locks, log, mode, hours}
    /api/locks/checkout       {scopes:[...], memo}      → 잡은 것 · 남이 잡아 못 잡은 것
    /api/locks/checkin        {scopes:[...], memo}      → 내 잠금 해제 (저장은 화면이 먼저 함)
    /api/locks/cancel         {scopes:[...]}            → 내 잠금 해제 (변경을 버린 체크인)
    /api/locks/force-release  {scopes:[...], reason}    → PM · 관리자, 사유 필수, 기록
  저장(/api/db/save)이 막히면 423 {locked:[{key, part, scope, reason, empNo, name, since, lastAt}]}

  [Enterprise] 저장소를 바꿀 때는 이 파일의 SQL 만 옮기면 됨 (docs/ENTERPRISE_ROADMAP.md)
"""
from __future__ import annotations

import time
from typing import Any, Callable, TYPE_CHECKING

from .common import AuthError, MANAGER_ROLES, from_ts, now_str
from .logger import write_server_log
from . import audit, db
from .permission import can_write, is_sys_admin, owns_all, require_active
from .settings import DB_LOCK, app_features, load_app_config, BASE_DIR, dataset_keys

if TYPE_CHECKING:
    from .handler import WbsHttpHandler

# 체크아웃 = PL · PM 이 고치는 서브시스템 계획 자료 (WBS · 요구사항 · 산출물). VOC · 결함 · 패치 · 회의 · 멤버 실적은 체크아웃 없이
#  행 단위로 저장하고, 부딪히면 화면이 행 단위로 합침 (SyncManager._autoMerge)
LOCK_KEYS = dataset_keys("lock")   # 정의: static/js/core/datasets.js
PROJECT_KEYS = dataset_keys("base")   # 자료 묶음 정의(datasets.js base) 한 곳
PROJECT = "PROJECT"
MANAGER = MANAGER_ROLES


def settings() -> dict:
    return app_features(load_app_config(BASE_DIR))["lock"]


def scope_of(key: str, part: str) -> str | None:
    if key in LOCK_KEYS:
        return f"SUB:{part}"
    if key in PROJECT_KEYS:
        return PROJECT
    return None


def ensure_schema(cur: db.Cursor) -> None:
    db.run_script(cur, f"""
        CREATE TABLE IF NOT EXISTS TB_LOCK (
          PROJECT_ID TEXT NOT NULL, SCOPE TEXT NOT NULL, EMP_NO TEXT NOT NULL, USER_NAME TEXT,
          ACQUIRED_AT TEXT, LAST_AT TEXT, EXPIRES REAL, MEMO TEXT, STRICT INTEGER DEFAULT 0,
          PRIMARY KEY (PROJECT_ID, SCOPE)
        );
        CREATE TABLE IF NOT EXISTS TB_LOCK_LOG (
          LOG_ID {db.IDENTITY}, PROJECT_ID TEXT, SCOPE TEXT, EMP_NO TEXT, USER_NAME TEXT,
          ACTION TEXT, AT TEXT, BY_EMP TEXT, MEMO TEXT
        );
        """
    )
    # 예전 DB: 「멤버 입력도 잠금」 열을 더함. 확인했다고 기억해 두지 않음 — 서버를 켜 둔 채 예전 백업을 복원하면 열이 없는 표로 바뀜
    if "STRICT" not in [c.upper() for c in db.columns(cur, "TB_LOCK")]:
        cur.execute("ALTER TABLE TB_LOCK ADD COLUMN STRICT INTEGER DEFAULT 0")


def _log(cur: db.Cursor, pid: str, scope: str, emp: str, name: str, action: str, by: str = "", memo: str = "") -> None:
    cur.execute(
        "INSERT INTO TB_LOCK_LOG (PROJECT_ID, SCOPE, EMP_NO, USER_NAME, ACTION, AT, BY_EMP, MEMO) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (pid, scope, emp, name, action, now_str(), by, (memo or "")[:300]),
    )


def _row(row: tuple) -> dict:
    return {"scope": row[1], "empNo": row[2], "name": row[3], "since": row[4], "lastAt": row[5],
            # 빈칸 = 제한 없음
            "expiresAt": from_ts(row[6]).strftime("%Y-%m-%d %H:%M:%S") if row[6] - time.time() < NEVER_SEC / 2 else "",
            "memo": row[7] or "", "strict": bool(row[8]) if len(row) > 8 else False}


def same_emp(left: str | None, right: str | None) -> bool:
    return str(left or "").lower() == str(right or "").lower()


def active(cur: db.Cursor, pid: str) -> dict:
    """만료된 잠금을 정리하고(기록 남김) 살아 있는 잠금 목록을 돌려줌"""
    ensure_schema(cur)
    now = time.time()
    rows = cur.execute(
        "SELECT PROJECT_ID, SCOPE, EMP_NO, USER_NAME, ACQUIRED_AT, LAST_AT, EXPIRES, MEMO, STRICT FROM TB_LOCK WHERE "
        "PROJECT_ID = ?",
        (pid,),
    ).fetchall()
    out = {}
    for r in rows:
        if r[6] < now:
            cur.execute("DELETE FROM TB_LOCK WHERE PROJECT_ID = ? AND SCOPE = ?", (pid, r[1]))
            _log(cur, pid, r[1], r[2], r[3], "EXPIRE", "system", "유효 시간 지남")
            continue
        out[r[1]] = r
    return out


NEVER_SEC = 100 * 365 * 86400   # lock_hours = 0: 사실상 끝없음 (표의 EXPIRES 칸 모양은 그대로)


def _until() -> float:
    hours = settings()["hours"]
    return time.time() + (hours * 3600 if hours > 0 else NEVER_SEC)


def touch(cur: db.Cursor, user: dict, pid: str) -> None:
    """이 사용자가 활동함 → 그 사람의 잠금 유효 시간 연장"""
    ensure_schema(cur)
    cur.execute(
        "UPDATE TB_LOCK SET LAST_AT = ?, EXPIRES = ? WHERE PROJECT_ID = ? AND lower(EMP_NO) = lower(?) AND EXPIRES "
        ">= ?",
        (now_str(), _until(), pid, user["empNo"], time.time()),
    )


def keep_alive(cur: db.Cursor, user: dict, pid: str) -> dict:
    """내 잠금의 유효 시간을 늘리고 지금 현황을 돌려줌 (화면이 자료를 받을 때 · 저장할 때)"""
    touch(cur, user, pid)
    return listing(cur, pid, False)


def listing(cur: db.Cursor, pid: str, with_log: bool = True) -> dict:
    locks = [_row(r) for r in active(cur, pid).values()]
    data = {
        "locks": sorted(locks, key=lambda x: x["scope"]),
        "mode": settings()["mode"],
        "hours": settings()["hours"],
        "serverTime": now_str(),
    }
    if with_log:
        logs = cur.execute(
            "SELECT SCOPE, EMP_NO, USER_NAME, ACTION, AT, BY_EMP, MEMO FROM TB_LOCK_LOG WHERE PROJECT_ID = ? ORDER "
            "BY LOG_ID DESC LIMIT 40",
            (pid,),
        ).fetchall()
        data["log"] = [
            {"scope": l[0], "empNo": l[1], "name": l[2], "action": l[3], "at": l[4], "by": l[5], "memo": l[6] or ""}
            for l in logs
        ]
    return data


def can_take(user: dict, scope: str) -> bool:
    if scope == PROJECT:
        return user["role"] in MANAGER or (user["role"] == "LEAD" and owns_all(user.get("subsystem")))
    if scope.startswith("SUB:"):
        return any(can_write(user, k, scope[4:], None) for k in LOCK_KEYS)   # 멤버(허용 칸만) · 조회는 체크아웃하지 않음
    return False


def save_guard(cur: db.Cursor, user: dict, pid: str, changes: dict, bypass: bool = False) -> list:
    """저장 전 확인 → 막힌 항목 목록 (빈 목록이면 저장 가능)"""
    cfg = settings()
    if cfg["mode"] == "off":
        return []
    is_admin = is_sys_admin(user)
    if bypass and is_admin:
        return []
    locks = active(cur, pid)
    blocked = []
    for key, ch in (changes or {}).items():
        # 허용 칸만 고치는 행(patch): 체크아웃이 필요 없지만, 다른 사람이 「멤버 입력도 잠금」으로 잡았으면 막음
        for part in ((ch or {}).get("patch") or {}).keys():
            r = locks.get(scope_of(key, part) or "")
            if r and len(r) > 8 and r[8] and not same_emp(r[2], user["empNo"]):
                blocked.append(
                    {
                        "key": key,
                        "part": part,
                        "scope": r[1],
                        "reason": "STRICT",
                        "empNo": r[2],
                        "name": r[3],
                        "since": r[4],
                        "lastAt": r[5],
                    }
                )
        for part in ((ch or {}).get("parts") or {}).keys():
            scope = scope_of(key, part)
            if not scope or not can_write(user, key, part, None):
                continue  # 권한 없는 부분은 기존 권한 검사가 막음 (blocked)
            r = locks.get(scope)
            if r and not same_emp(r[2], user["empNo"]):
                blocked.append(
                    {
                        "key": key,
                        "part": part,
                        "scope": scope,
                        "reason": "LOCKED",
                        "empNo": r[2],
                        "name": r[3],
                        "since": r[4],
                        "lastAt": r[5],
                    }
                )
            elif not r and scope != PROJECT and cfg["mode"] == "required" and not (bypass and user["role"] in MANAGER):
                blocked.append({"key": key, "part": part, "scope": scope, "reason": "CHECKOUT_REQUIRED"})
    return blocked


def release_all(pid: str, by: str, reason: str) -> None:
    """프로젝트 초기화 · 복원 · 삭제 때 그 프로젝트 잠금을 모두 해제"""
    with DB_LOCK:
        conn = db.connect()
        try:
            cur = conn.cursor()
            ensure_schema(cur)
            for r in cur.execute(
                "SELECT SCOPE, EMP_NO, USER_NAME FROM TB_LOCK WHERE PROJECT_ID = ?", (pid,)
            ).fetchall():
                _log(cur, pid, r[0], r[1], r[2], "RESET", by, reason)
            cur.execute("DELETE FROM TB_LOCK WHERE PROJECT_ID = ?", (pid,))
            conn.commit()
        finally:
            conn.close()


def _scopes(req: dict) -> list:
    out = []
    for s in (req.get("scopes") or []):
        s = str(s or "").strip()[:80]
        if s == PROJECT or (s.startswith("SUB:") and len(s) > 4):
            out.append(s)
    if not out:
        raise AuthError("잠글 범위(서브시스템)를 고르세요.", 400)
    return out


def run(fn: Callable) -> Any:
    with DB_LOCK:
        conn = db.connect()
        try:
            cur = conn.cursor()
            result = fn(cur)
            conn.commit()
            return result
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------
def api_list(handler: WbsHttpHandler, req: dict) -> None:
    info = handler.require_user(req=req)

    def go(cur: db.Cursor) -> dict:
        touch(cur, info, info["projectId"])
        return listing(cur, info["projectId"])
    handler.send_json(200, dict(ok=True, **run(go)))


def api_checkout(handler: WbsHttpHandler, req: dict) -> None:
    info = handler.require_user(req=req)
    require_active(info)
    if settings()["mode"] == "off":
        raise AuthError("체크아웃 기능이 꺼져 있습니다. (app.ini [lock] lock_mode)", 400)
    scopes = _scopes(req)
    pid = info["projectId"]
    memo = str(req.get("memo") or "")[:300]
    strict = 1 if req.get("strict") else 0   # 멤버 입력(실적 · 상태 칸)도 잠금 — 대규모 재편성 때

    def go(cur: db.Cursor) -> dict:
        locks = active(cur, pid)
        got, taken, denied = [], [], []
        exp = _until()
        for s in scopes:
            if not can_take(info, s):
                denied.append(s)
                continue
            r = locks.get(s)
            if r and not same_emp(r[2], info["empNo"]):
                taken.append(_row(r))
                continue
            if r:
                cur.execute(
                    "UPDATE TB_LOCK SET LAST_AT = ?, EXPIRES = ?, STRICT = ? WHERE PROJECT_ID = ? AND SCOPE = ?",
                    (now_str(), exp, strict, pid, s),
                )
            else:
                cur.execute(
                    "INSERT INTO TB_LOCK (PROJECT_ID, SCOPE, EMP_NO, USER_NAME, ACQUIRED_AT, LAST_AT, EXPIRES, MEMO, "
                    "STRICT) VALUES (?,?,?,?,?,?,?,?,?)",
                    (pid, s, info["empNo"], info.get("name", ""), now_str(), now_str(), exp, memo, strict),
                )
                _log(cur, pid, s, info["empNo"], info.get("name", ""), "CHECKOUT", info["empNo"], memo)
            got.append(s)
        touch(cur, info, pid)
        return dict(got=got, taken=taken, denied=denied, **listing(cur, pid, False))
    res = run(go)
    if res["got"]:
        write_server_log(f"[LOCK] Checkout {pid} {res['got']} by {info['empNo']}")
    handler.send_json(200, dict(ok=not res["taken"] and not res["denied"], **res))


def _release(handler: WbsHttpHandler, req: dict, action: str) -> None:
    info = handler.require_user(req=req)
    require_active(info)
    scopes = _scopes(req)
    pid = info["projectId"]
    memo = str(req.get("memo") or req.get("reason") or "")[:300]
    force = action == "FORCE"
    if force:
        if info["role"] not in MANAGER:
            raise AuthError("강제 해제는 PM · 관리자만 할 수 있습니다.", 403)
        if not memo.strip():
            raise AuthError("강제 해제 사유를 입력하세요.", 400)

    def go(cur: db.Cursor) -> dict:
        locks = active(cur, pid)
        done = []
        for s in scopes:
            r = locks.get(s)
            if not r or (not force and not same_emp(r[2], info["empNo"])):
                continue
            cur.execute("DELETE FROM TB_LOCK WHERE PROJECT_ID = ? AND SCOPE = ?", (pid, s))
            _log(cur, pid, s, r[2], r[3], action, info["empNo"], memo)
            done.append(s)
        touch(cur, info, pid)
        return dict(released=done, **listing(cur, pid, False))
    res = run(go)
    if res["released"]:
        write_server_log(
            f"[LOCK] {action} {pid} {res['released']} by {info['empNo']}{' reason=' + memo if force else ''}"
        )
        if force:
            audit.by(handler, info, "LOCK", ", ".join(res["released"]), f"사유: {memo}")
    handler.send_json(200, dict(ok=True, **res))


def api_checkin(handler: WbsHttpHandler, req: dict) -> None:
    _release(handler, req, "CHECKIN")


def api_cancel(handler: WbsHttpHandler, req: dict) -> None:
    _release(handler, req, "CANCEL")


def api_force(handler: WbsHttpHandler, req: dict) -> None:
    _release(handler, req, "FORCE")


ROUTES = {
    "/api/locks/list": api_list,
    "/api/locks/checkout": api_checkout,
    "/api/locks/checkin": api_checkin,
    "/api/locks/cancel": api_cancel,
    "/api/locks/force-release": api_force,
}

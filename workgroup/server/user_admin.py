# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 전체 사용자 통합 관리 — 관리자 전용

  POST /api/admin/users/list     전체 사용자 + 프로젝트(서브시스템 목록) — 암호 정보는 내보내지 않음
  POST /api/admin/users/save     {empNo, name, dept, lang, sysAdmin, projectRoles:{프로젝트:{role, subsystem, dept}},
    pwdReset, isNew}
  POST /api/admin/users/delete   {empNo}

계정(멤버 ID · 이름 · 암호)은 하나이고, 프로젝트마다 참여 정보(역할 · 담당 서브시스템 · 부서)를 따로 둡니다.
"""
from __future__ import annotations

from typing import Any, Callable, TYPE_CHECKING

from .dataset_io import DatasetIo
from .mirror_writer import MirrorWriter
from .project_store import ProjectStore
from .user_store import UserStore
from .common import EMP_NO_RE, AuthError, dkey, fit, now_str
from .logger import write_server_log
from . import audit, db
from .permission import PERM, is_sys_admin, normalize_role, require_active
from .settings import DB_LOCK, DEFAULT_PROJECT, WHOLE
from .session import Sessions

if TYPE_CHECKING:
    from .handler import WbsHttpHandler

SECOND_ADMIN = {"empNo": "admin2", "name": "관리자2", "role": "SYS_ADMIN", "subsystem": "ALL", "dept": "시스템 총괄관리자",
                "pwdHash": "", "lang": "ko", "projectRoles": {}}


def _public(user: dict) -> dict:
    out = {k: v for k, v in user.items() if k not in ("pwdHash", "pwdTemp")}
    out["sysAdmin"] = is_sys_admin(user)
    out["pwdDefault"] = not user.get("pwdHash")
    out["projectRoles"] = UserStore.clean_project_roles(user.get("projectRoles"))
    return out


def list_all() -> dict:
    projects = [
        {
            "id": p["id"],
            "name": p["name"],
            "status": p["status"],
            "subsystems": ProjectStore.get_subsystem_names(p["id"]),
        }
        for p in ProjectStore.list_projects()
    ]
    return {"users": [_public(u) for u in UserStore.get_users() if isinstance(u, dict)], "projects": projects}


def note_left(cur: db.Cursor, emp: str, name: str, pids: list, who: str) -> None:
    """프로젝트에서 빠진 멤버의 이름을 그 프로젝트 설정(pastMembers)에 남김 — 그 사람이 한 일의 담당자가 이름으로 보이게 (화면 Who.left 와 같은 칸)"""
    if not str(name or "").strip():
        return
    for pid in pids:
        cfg, revs = DatasetIo.read_dataset(cur, dkey(pid, "projectConfig"))
        if not isinstance(cfg, dict):
            continue
        cfg = dict(cfg, pastMembers=dict(cfg.get("pastMembers") or {}, **{emp: str(name).strip()}))
        revs = dict(revs or {})
        revs[WHOLE] = {"rev": int((revs.get(WHOLE) or {}).get("rev", 0)) + 1, "by": who, "at": now_str()}
        DatasetIo.write_dataset(cur, dkey(pid, "projectConfig"), cfg, revs, who)


def _update(mutator: Callable, who: str) -> None:
    """사용자 목록을 읽어 고친 뒤 저장 (고친 멤버 ID의 버전을 올려 다른 화면의 저장 충돌 감지와 맞춤)"""
    with DB_LOCK:
        conn = db.connect()
        try:
            cur = conn.cursor()
            users, revs = DatasetIo.read_dataset(cur, "projectUsers")
            users = users or []
            before = {
                str(u.get("empNo", "")): (u.get("name"), set(UserStore.clean_project_roles(u.get("projectRoles"))))
                for u in users
                if isinstance(u, dict)
            }
            part = mutator(users)
            row: dict = next((u for u in users if u.get("empNo") == part), {})
            name, was = before.get(part, ("", set()))
            note_left(
                cur, part, str(name or ""), list(was - set(UserStore.clean_project_roles(row.get("projectRoles")))), who
            )
            revs[part] = {"rev": int((revs.get(part) or {}).get("rev", 0)) + 1, "by": who, "at": now_str()}
            DatasetIo.write_dataset(cur, "projectUsers", users, revs, who)
            MirrorWriter.write(cur, ["projectUsers"], DEFAULT_PROJECT)
            conn.commit()
        finally:
            conn.close()


def _requested_roles(req: dict) -> dict:
    """보낸 참여 정보에서 있는 프로젝트 · 줄 수 있는 역할만"""
    project_ids = {p["id"] for p in ProjectStore.list_projects()}
    roles = {k: v for k, v in UserStore.clean_project_roles(req.get("projectRoles")).items() if k in project_ids}
    for v in roles.values():
        if normalize_role(v["role"]) not in [r for r in PERM["roles"] if r != "SYS_ADMIN"]:
            v["role"] = "MEMBER"
    return roles


def _keep_no_download(row: dict, req: dict, roles: dict) -> None:
    """다운로드 제한은 그 프로젝트의 PM 이 멤버 화면에서 정함 — 이 화면이 보내지 않으면 그대로 둠"""
    old_roles = row["projectRoles"] if isinstance(row.get("projectRoles"), dict) else {}
    sent = req["projectRoles"] if isinstance(req.get("projectRoles"), dict) else {}
    for k, v in roles.items():
        if "noDownload" not in (sent.get(k) or {}) and (old_roles.get(k) or {}).get("noDownload") and v["role"] != "PM":
            v["noDownload"] = True


def _fill_user(row: dict, req: dict, name: str, roles: dict, want_admin: bool) -> None:
    """계정 한 줄에 이름 · 부서 · 참여 정보 · 역할 · 암호 초기화를 적음"""
    row.update({"name": name, "dept": fit(req.get("dept"), 100, "부서 · 직책"), "projectRoles": roles})
    if req.get("lang") in ("ko", "en"):
        row["lang"] = req["lang"]
    first = next(iter(roles.values()), None) or {"role": "MEMBER", "subsystem": ""}
    row["role"], row["subsystem"] = ("SYS_ADMIN", "ALL") if want_admin else (first["role"], first["subsystem"])
    if req.get("pwdReset"):
        row["pwdHash"], row["pwdTemp"] = "", False


def save_user(admin: dict, req: dict) -> str:
    emp = str(req.get("empNo") or "").strip()
    if not EMP_NO_RE.match(emp):
        raise AuthError("멤버 ID는 영문 · 숫자 · _ . - 로 2~30자여야 합니다.", 400)
    name = str(req.get("name") or "").strip()[:50]
    if not name:
        raise AuthError("이름을 입력하세요.", 400)
    roles = _requested_roles(req)
    key = emp.lower()
    want_admin = bool(req.get("sysAdmin")) or key == "admin"
    if key == str(admin["empNo"]).lower() and not want_admin:
        raise AuthError("자기 자신의 관리자 권한은 해제할 수 없습니다.", 400)

    def mutate(users: list) -> str:
        row = next((u for u in users if str(u.get("empNo", "")).lower() == key), None)
        if req.get("isNew") and row is not None:
            raise AuthError(f"이미 등록된 멤버 ID입니다: {emp}", 409)
        if row is None:
            row = {"empNo": emp, "pwdHash": "", "lang": "ko"}  # 새 계정: 초기 암호 1234, 첫 멤버 선택 때 변경
            users.append(row)
        _keep_no_download(row, req, roles)
        _fill_user(row, req, name, roles, want_admin)
        return row["empNo"]

    _update(mutate, admin["empNo"])
    return f"Saved {emp} (sysAdmin={want_admin}, projects={','.join(roles) or '-'})"


def delete_user(admin: dict, emp: Any) -> None:
    key = str(emp or "").strip().lower()
    if key == "admin":
        raise AuthError("기본 관리자(admin) 계정은 삭제할 수 없습니다.", 400)
    if key == str(admin["empNo"]).lower():
        raise AuthError("지금 멤버 선택한 계정은 삭제할 수 없습니다.", 400)

    def mutate(users: list) -> str:
        row = next((u for u in users if str(u.get("empNo", "")).lower() == key), None)
        if row is None:
            raise AuthError("사용자를 찾을 수 없습니다.", 404)
        users.remove(row)
        return row["empNo"]

    _update(mutate, admin["empNo"])


def ensure_sso_user(ident: dict, auto_register: bool) -> dict:
    """회사 로그인으로 들어온 사번 → 이 프로그램의 멤버 (없으면 자동 등록: 일반 멤버 · 프로젝트 없음 — 권한은 PM · 관리자가 줌)"""
    emp = str(ident.get("empNo") or "").strip()
    if not EMP_NO_RE.match(emp):
        raise AuthError(f"회사 사번({emp})이 이 프로그램의 멤버 ID 규칙(영문 · 숫자 · _ . - 2~30자)에 맞지 않습니다.", 400, "SSO_BAD_EMP")
    key = emp.lower()
    row = next((u for u in UserStore.get_users() if str(u.get("empNo", "")).lower() == key), None)
    name, dept = str(ident.get("name") or "").strip()[:50], str(ident.get("dept") or "").strip()[:100]
    if row is None and not auto_register:
        raise AuthError(f"이 프로그램에 등록되지 않은 사번입니다({emp}). 관리자에게 멤버 등록을 요청하세요.", 403, "SSO_NOT_REGISTERED")
    if row is not None and (not name or row.get("name") == name) and (not dept or row.get("dept") == dept):
        return row

    def mutate(users: list) -> str:
        r = next((u for u in users if str(u.get("empNo", "")).lower() == key), None)
        if r is None:
            r = {"empNo": emp, "role": "VIEWER", "subsystem": "-",   # 담당 미지정: PM 이 역할 · 담당을 정할 때까지 공통 자료만
                 "pwdHash": "", "lang": "ko", "projectRoles": {},
                 "registeredAt": now_str(), "sso": True}
            users.append(r)
        if name:
            r["name"] = name
        r.setdefault("name", emp)
        if dept:
            r["dept"] = dept
        return r["empNo"]

    _update(mutate, "SSO")
    write_server_log(f"[USER] {'Updated' if row else 'Registered'} from company login: {emp}")
    return next(u for u in UserStore.get_users() if str(u.get("empNo", "")).lower() == key)


def ensure_second_admin() -> None:
    """관리자 계정을 하나 더 둠 (admin2 / 초기 암호 1234) — 없을 때 한 번만 만듦"""
    with DB_LOCK:
        conn = db.connect()
        try:
            cur = conn.cursor()
            if cur.execute("SELECT 1 FROM TB_META WHERE META_KEY = 'second_admin'").fetchone():
                return
            users, revs = DatasetIo.read_dataset(cur, "projectUsers")
            users = users or []
            if not any(str(u.get("empNo", "")).lower() == "admin2" for u in users):
                at = next((i for i, u in enumerate(users) if str(u.get("empNo", "")).lower() == "admin"), -1) + 1
                users.insert(at, dict(SECOND_ADMIN))
                revs["admin2"] = {"rev": 1, "by": "system", "at": now_str()}
                DatasetIo.write_dataset(cur, "projectUsers", users, revs, "system")
                write_server_log("[INIT] Second system administrator account created (admin2)")
            db.upsert(cur, "TB_META", {"META_KEY": "second_admin", "META_VALUE": "1"}, ["META_KEY"])
            conn.commit()
        finally:
            conn.close()


# ---- API ----
def api_list(handler: WbsHttpHandler, req: dict) -> None:
    handler.require_user(roles={"SYS_ADMIN"}, req=req)
    out = list_all()
    out["ok"] = True
    handler.send_json(200, out)


def api_save(handler: WbsHttpHandler, req: dict) -> None:
    admin = handler.require_user(roles={"SYS_ADMIN"}, req=req)
    before = next(
        (
            u
            for u in UserStore.get_users()
            if str(u.get("empNo", "")).lower() == str(req.get("empNo") or "").strip().lower()
        ),
        None,
    )
    done = save_user(admin, req)
    write_server_log(f"[USER] {done} by {admin['empNo']} ({audit.ip_of(handler)})")
    if req.get("pwdReset"):
        Sessions.drop_user(str(req.get("empNo") or "").strip())  # 초기화한 사람의 다른 로그인은 끊음
    after = next(
        (
            u
            for u in UserStore.get_users()
            if str(u.get("empNo", "")).lower() == str(req.get("empNo") or "").strip().lower()
        ),
        None,
    )
    for pid in sorted(set(((before or {}).get("projectRoles") or {})) | set(((after or {}).get("projectRoles") or {}))):
        for kind, target, detail in audit.diff_events(
            "projectUsers", [before] if before else [], [after] if after else [], pid
        ):
            if kind != "PASSWORD":   # 암호는 계정 하나에 한 건 — 아래
                audit.by(handler, admin, kind, target, detail, pid)
    pwd = audit.pwd_event(before, after)
    if pwd:
        audit.by(handler, admin, "PASSWORD", str(req.get("empNo") or ""), pwd, "")
    if before is None or is_sys_admin(before) != bool(req.get("sysAdmin")):
        audit.by(
            handler,
            admin,
            "PERMISSION" if before else "MEMBER",
            str(req.get("empNo") or ""),
            ("새 계정" if before is None else "") + (" · 관리자" if req.get("sysAdmin") else ""),
            "",
        )
    handler.send_json(200, dict(list_all(), ok=True))


def api_delete(handler: WbsHttpHandler, req: dict) -> None:
    admin = handler.require_user(roles={"SYS_ADMIN"}, req=req)
    delete_user(admin, req.get("empNo"))
    write_server_log(f"[USER] Deleted {req.get('empNo')} by {admin['empNo']} ({audit.ip_of(handler)})")
    audit.by(handler, admin, "MEMBER", str(req.get("empNo") or ""), "계정 삭제", "")
    handler.send_json(200, dict(list_all(), ok=True))


def api_approve(handler: WbsHttpHandler, req: dict) -> None:
    """가입 승인 — 관리자, 또는 그 멤버가 가입한 프로젝트의 멤버 관리 역할(권한 표 write.users: PM). 반려는 지금처럼 멤버 빼기 · 계정 삭제"""
    info = handler.require_user(req=req)
    require_active(info)
    admin = is_sys_admin(info)
    if not admin and normalize_role(info.get("role")) not in PERM["write"]["users"]:
        raise AuthError("이 작업에 대한 권한이 없습니다.", 403)
    emp = str(req.get("empNo") or "").strip()
    row = next(
        (u for u in UserStore.get_users() if isinstance(u, dict) and str(u.get("empNo", "")).lower() == emp.lower()),
        None,
    )
    pid = info["projectId"]
    if row and not admin and pid not in (row.get("projectRoles") or {}):
        raise AuthError("이 프로젝트에 가입한 멤버만 그 프로젝트의 PM 이 승인할 수 있습니다.", 403)
    if not row or not row.get("pending"):
        raise AuthError("가입 승인을 기다리는 멤버가 아닙니다.", 400)

    def mutate(users: list) -> str:
        u = next(x for x in users if str(x.get("empNo", "")).lower() == emp.lower())
        u.pop("pending", None)
        u["approvedBy"] = info["empNo"]
        u["approvedAt"] = now_str()
        return u["empNo"]
    _update(mutate, f"approve({info['empNo']})")
    # 승인한 사람이 열어 둔 프로젝트가 아니라 가입한 프로젝트의 기록으로
    for p in sorted(UserStore.clean_project_roles(row.get("projectRoles"))) or [""]:
        audit.by(handler, info, "MEMBER", row["empNo"], "가입 승인", p)
    write_server_log(f"[AUTH] Sign-up approved: {row['empNo']} by {info['empNo']} ({audit.ip_of(handler)})")
    handler.send_json(200, {"ok": True})


ROUTES = {
    "/api/admin/users/approve": api_approve,
    "/api/admin/users/list": api_list,
    "/api/admin/users/save": api_save,
    "/api/admin/users/delete": api_delete,
}

# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 멤버 계정 (목록 · 프로젝트 역할 · 가입 · 암호)"""
from __future__ import annotations

import hmac
from typing import Any

from . import db
from .settings import DB_LOCK, DEFAULT_PROJECT, PROJECT_ID_CHARS, READ_NO_LOCK
from .common import AuthError, EMP_NO_RE, MANAGER_ROLES, USER_SELF_FIELDS, fit, now_str
from .security import DEFAULT_PWD_HASH, is_client_hash, make_pwd_record, verify_pwd, weak_pwd
from .permission import is_sys_admin, membership, normalize_role
from .dataset_io import DatasetIo
from .mirror_writer import MirrorWriter
from .project_store import ProjectStore

SIGNUP_FIELDS = ("pending", "approvedBy", "approvedAt")   # 가입 대기 · 승인 기록 — 자료 저장으로는 바뀌지 않음


class UserStore:
    @classmethod
    def get_users(cls) -> list:
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = db.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                value, _ = DatasetIo.read_view(conn.cursor(), "projectUsers")   # 요청마다 부름(세션 갱신) — 읽기 캐시, 돌려준 값은 읽기만
                return value or []
            finally:
                conn.close()

    @classmethod
    def project_members(cls, pid: str) -> list:
        users = cls.get_users()
        return [
            {"empNo": u.get("empNo"), "name": u.get("name"), **(membership(u, pid) or {})}
            for u in users
            if not is_sys_admin(u) and membership(u, pid)
        ]

    @classmethod
    def copy_users(cls, user: dict, src: str, dst: str, emp_nos: list | None = None) -> tuple:
        """다른 프로젝트의 사용자(참여 정보: 역할·담당·부서)를 이 프로젝트로 복사. 이미 참여 중인 사용자는 건너뜀"""
        if src == dst:
            raise AuthError("같은 프로젝트에서는 복사할 수 없습니다.", 400)
        wanted = {str(e).lower() for e in emp_nos} if isinstance(emp_nos, list) else None
        copied, skipped = [], []
        with DB_LOCK:
            conn = db.connect()
            try:
                cur = conn.cursor()
                users, revs = DatasetIo.read_dataset(cur, "projectUsers")
                for u in users or []:
                    a = membership(u, src)
                    emp = str(u.get("empNo", ""))
                    if is_sys_admin(u) or not a or (wanted is not None and emp.lower() not in wanted):
                        continue
                    if membership(u, dst):
                        skipped.append(emp)
                        continue
                    u.setdefault("projectRoles", {})[dst] = dict(cls.clean_project_roles({src: a})[src])
                    revs[emp] = {
                        "rev": int((revs.get(emp) or {}).get("rev", 0)) + 1,
                        "by": f"copy({src}->{dst}) {user['empNo']}",
                        "at": now_str(),
                    }
                    copied.append(emp)
                if copied:
                    DatasetIo.write_dataset(cur, "projectUsers", users, revs, user["empNo"])
                    MirrorWriter.write(cur, ["projectUsers"], dst)
                    conn.commit()
            finally:
                conn.close()
        return copied, skipped

    @staticmethod
    def clean_project_roles(value: Any) -> dict:
        out: dict = {}
        if isinstance(value, dict):
            for k, v in value.items():
                if isinstance(v, dict) and str(k) and set(str(k)) <= PROJECT_ID_CHARS:
                    role = normalize_role(v.get("role"))
                    out[str(k)] = {
                        "role": "PM" if role == "SYS_ADMIN" else role,
                        "subsystem": str(v.get("subsystem") or ""),
                        "dept": str(v.get("dept") or ""),
                    }
                    if v.get("noDownload") and out[str(k)]["role"] != "PM":
                        out[str(k)]["noDownload"] = True   # 다운로드 제한 (프로젝트별)
        return out

    @staticmethod
    def _leave_project(user: dict, part: str | None, stored: Any, pid: str, is_admin: bool) -> Any:
        """이 프로젝트에서 빼기 → 남길 계정 (None = 계정 삭제, "BLOCK…" = 막음)"""
        if user["role"] not in MANAGER_ROLES or str(part).lower() == "admin" or not stored:
            return "BLOCK"
        if str(part).lower() == str(user.get("empNo", "")).lower():
            return "BLOCK:자기 자신은 뺄 수 없습니다"
        if is_sys_admin(stored):
            return None if is_admin else "BLOCK"
        roles = UserStore.clean_project_roles(stored.get("projectRoles"))
        roles.pop(pid, None)
        return dict(stored, projectRoles=roles) if roles else None   # 마지막 프로젝트에서 빠지면 계정 삭제

    @staticmethod
    def _role_block(user: dict, row: dict, stored: Any, pid: str, own: bool, is_admin: bool) -> str:
        """역할 · 참여 정보를 바꿀 수 없는 까닭 (바꿀 수 있으면 "")"""
        stored_admin = is_sys_admin(stored)
        if is_admin:
            if own and stored_admin and normalize_role(row.get("role")) != "SYS_ADMIN":
                return "BLOCK:자기 관리자 권한은 스스로 해제할 수 없습니다"   # 관리자가 없어지지 않게 (다른 관리자가 해제)
            return ""
        if stored_admin:
            return "BLOCK:관리자 계정은 관리자만 고칩니다"
        if stored and not membership(stored, pid):
            return "BLOCK"  # 다른 프로젝트 사용자를 이 프로젝트에서 덮어쓰기 방지
        # 자기 역할 바꾸기 · 자기 빼기 (PM 이 없는 프로젝트가 되지 않게)
        if own and user["role"] in MANAGER_ROLES and isinstance(row.get("projectRoles"), dict):
            mine = UserStore.clean_project_roles(row["projectRoles"]).get(pid) or {}
            if mine.get("role") != normalize_role((membership(stored, pid) or {}).get("role")):
                return "BLOCK:자기 역할은 스스로 바꿀 수 없습니다"
        return ""

    @staticmethod
    def _merged_roles(row: dict, stored: Any, pid: str, manager: bool) -> dict:
        """참여 정보: 다른 프로젝트 항목은 보존하고 이 프로젝트 항목만 반영"""
        roles = dict(UserStore.clean_project_roles((stored or {}).get("projectRoles")))
        sent = UserStore.clean_project_roles(row.get("projectRoles"))
        if pid in sent:
            roles[pid] = sent[pid]
        elif stored and pid in roles and manager and isinstance(row.get("projectRoles"), dict):
            roles.pop(pid)  # 이 프로젝트에서 빼기 (참여 정보를 지운 채 저장)
        elif not stored or pid not in roles:
            role = normalize_role(row.get("role"))
            roles[pid] = {"role": role if role != "SYS_ADMIN" else "MEMBER",
                          "subsystem": str(row.get("subsystem") or ""), "dept": str(row.get("dept") or "")}
        return roles

    @staticmethod
    def _account_role(row: dict, stored: Any, want_admin: bool, is_admin: bool) -> str:
        """계정의 역할 — 관리자가 새로 만들거나 관리자 계정을 낮출 때는 고른 역할 그대로 (저장본의 SYS_ADMIN 을 읽어 MEMBER 로 바뀌지 않게)"""
        if want_admin:
            return "SYS_ADMIN"
        chosen = is_admin and (stored is None or is_sys_admin(stored))
        role = normalize_role(row.get("role")) if chosen else normalize_role((stored or row).get("role"))
        return "MEMBER" if role == "SYS_ADMIN" else role

    @staticmethod
    def _set_password(row: dict, stored: Any, pid: str, own: bool, manager: bool, is_admin: bool) -> str:
        """암호 초기화 · 임시 암호 지정을 row 에 적음 → 막은 까닭 (괜찮으면 "")"""
        reset = bool(row.pop("pwdReset", False)) and manager
        new_pwd = str(row.pop("pwdHash", "") or "")
        row.pop("pwdTemp", None)
        given = is_client_hash(new_pwd)
        others = [k for k in UserStore.clean_project_roles((stored or {}).get("projectRoles")) if k != pid]
        if (reset or given) and manager and not is_admin and not own and others:
            return "BLOCK:다른 프로젝트에도 참여하는 멤버라 암호는 관리자만 바꿉니다"
        if given and weak_pwd(new_pwd) and not reset:
            return "BLOCK:추측하기 쉬운 암호는 사용할 수 없습니다"
        if reset:
            row["pwdHash"] = ""  # 관리자/PM 암호 초기화 → 기본값(1234), 다음 멤버 선택 시 변경 필수
            row["pwdTemp"] = False
        elif manager and given:
            row["pwdHash"] = make_pwd_record(new_pwd)  # 관리자가 지정한 임시 암호 (본인 암호면 임시가 아님)
            row["pwdTemp"] = not own
        else:
            row["pwdHash"] = (stored or {}).get("pwdHash", "")
            row["pwdTemp"] = bool((stored or {}).get("pwdTemp", False))
        return ""

    @staticmethod
    def _self_fields_only(row: dict, stored: dict, pid: str) -> dict:
        """멤버가 자기 정보를 고칠 때 — 허용한 칸만 받고 나머지는 저장본 그대로"""
        safe = dict(stored, **{f: row[f] for f in USER_SELF_FIELDS if f in row})
        # 부서는 프로젝트별 참여 정보에도 있음 — 화면은 그쪽을 읽으므로 함께 (예전: 계정 부서만 바뀌어 화면에 안 보임)
        if "dept" in USER_SELF_FIELDS and "dept" in row and pid in (safe.get("projectRoles") or {}):
            safe["projectRoles"] = dict(
                safe["projectRoles"], **{pid: dict(safe["projectRoles"][pid], dept=str(row.get("dept") or ""))}
            )
        return safe

    @staticmethod
    def sanitize_user_row(user: dict, part: str | None, incoming: Any, stored: Any, pid: str = DEFAULT_PROJECT) -> Any:
        """사용자 정보는 프로젝트별 (계정·암호는 하나) → 저장할 계정 (None = 계정 삭제, "BLOCK:까닭" = 막음)
        - 이 프로젝트에서 바뀌는 것은 그 프로젝트의 참여 정보(projectRoles[pid] = 역할·담당·부서)와 이름·언어·암호 초기화뿐
        - 삭제 = 이 프로젝트에서 빼기 (다른 프로젝트 참여가 없으면 계정 삭제)
        - 다른 프로젝트에만 있는 멤버 ID는 관리자만 이 프로젝트에 추가 가능 (그 밖에는 [다른 프로젝트에서 복사] 사용)
        - 관리자 계정은 관리자만 고침 · 암호는 계정 하나를 여러 프로젝트가 함께 쓰므로, 다른 프로젝트에도 참여하는 멤버는 관리자만 바꿈
          (PM 이 남의 암호를 정해 관리자나 다른 프로젝트 PM 으로 들어가지 못하게)"""
        is_admin = is_sys_admin(user)
        manager = user["role"] in MANAGER_ROLES
        if incoming is None:
            return UserStore._leave_project(user, part, stored, pid, is_admin)
        own = str(part).lower() == str(user.get("empNo", "")).lower()
        row = {k: v for k, v in incoming.items() if k not in ("otherProjects", "_new")}   # 보기용 건수 · 새 행 표시는 저장하지 않음
        blocked = UserStore._role_block(user, row, stored, pid, own, is_admin)
        if blocked:
            return blocked
        want_admin = is_admin and normalize_role(row.get("role")) == "SYS_ADMIN"   # 관리자 지정 · 해제는 관리자만
        row["projectRoles"] = UserStore.clean_project_roles((stored or {}).get("projectRoles")) if want_admin \
            else UserStore._merged_roles(row, stored, pid, manager)
        # 가입 대기 · 승인 기록은 서버만 바꿈 ([가입 승인] api_approve) — 이름 · 소속만 고쳐 저장해도 승인된 것이 되지 않게
        row = {k: v for k, v in row.items() if k not in SIGNUP_FIELDS}
        row.update({f: stored[f] for f in SIGNUP_FIELDS if (stored or {}).get(f)})
        row["role"] = UserStore._account_role(row, stored, want_admin, is_admin)
        blocked = UserStore._set_password(row, stored, pid, own, manager, is_admin)
        if blocked:
            return blocked
        if not manager:
            if not stored:
                return "BLOCK"
            row = UserStore._self_fields_only(row, stored, pid)
        if str(part).lower() == "admin":
            row["role"] = "SYS_ADMIN"
        return row

    # ---- 사용자 등록 / 암호 ----
    @classmethod
    def register_user(cls, new_user: dict, pid: str | None = None, pending: bool = False) -> dict:
        emp = str(new_user.get("empNo", "")).strip()
        if not EMP_NO_RE.match(emp):
            raise AuthError("멤버 ID는 영문/숫자/_.- 2~30자로 입력하세요.", 400)
        pwd = str(new_user.get("pwdHash", "")).lower()
        if not is_client_hash(pwd) or hmac.compare_digest(pwd, DEFAULT_PWD_HASH):
            raise AuthError("암호 형식이 올바르지 않습니다.", 400)
        if weak_pwd(pwd):
            raise AuthError("추측하기 쉬운 암호는 사용할 수 없습니다.", 400)
        row: dict = {
            "empNo": emp,
            "name": fit(new_user.get("name"), 50, "이름") or emp,
            "role": "VIEWER",  # 자가 등록은 조회만 — 관리자 · PM 이 역할을 올려 줌
            # 스스로 고른 담당은 하나만 · 전체(ALL)는 안 됨 — 비우면 미지정("-": 공통 자료와 다른 서브시스템 요약만 봄)
            "subsystem": next(
                (x.strip() for x in str(new_user.get("subsystem", "")).split(",") if x.strip() and x.strip() != "ALL"),
                "-",
            ),
            "dept": fit(new_user.get("dept"), 100, "부서 · 직책"),
            "pwdHash": make_pwd_record(pwd),
            "lang": "en" if new_user.get("lang") == "en" else "ko",
            "registeredAt": now_str(),
        }
        # 자가 등록은 멤버 선택 화면에서 고른 프로젝트의 일반 사용자로
        project = ProjectStore.get_project(pid) if pid else None
        if not project or project.get("status") == "ARCHIVED":
            raise AuthError("가입할 프로젝트를 선택하세요.", 400)
        if project.get("restricted") and emp.lower() not in {str(m).lower() for m in project.get("members") or []}:
            raise AuthError("비공개 프로젝트에는 스스로 가입할 수 없습니다. 관리자 · PM 에게 등록을 요청하세요.", 403, "RESTRICTED")
        row["projectRoles"] = {project["id"]: {"role": "VIEWER", "subsystem": row["subsystem"], "dept": row["dept"]}}
        if pending:
            row["pending"] = True   # 가입 승인 대기 — 관리자 · PM 이 [가입 승인] 하기 전에는 들어오지 못함
        with DB_LOCK:
            conn = db.connect()
            try:
                cur = conn.cursor()
                users, revs = DatasetIo.read_dataset(cur, "projectUsers")
                users = users or []
                if any(str(u.get("empNo", "")).lower() == emp.lower() for u in users):
                    raise AuthError(f"이미 등록된 멤버 ID({emp})입니다.", 409)
                users.append(row)
                revs[emp] = {
                    "rev": int((revs.get(emp) or {}).get("rev", 0)) + 1,
                    "by": f"self-register({emp})",
                    "at": now_str(),
                }
                DatasetIo.write_dataset(cur, "projectUsers", users, revs, f"self-register({emp})")
                MirrorWriter.write(cur, ["projectUsers"])
                conn.commit()
            finally:
                conn.close()
        return row

    @classmethod
    def change_password(cls, emp: str, old_hash: str, new_hash: str) -> None:
        new_hash = str(new_hash or "").lower()
        if not is_client_hash(new_hash):
            raise AuthError("암호 형식이 올바르지 않습니다.", 400)
        if hmac.compare_digest(new_hash, DEFAULT_PWD_HASH) or hmac.compare_digest(
            new_hash, str(old_hash or "").lower()
        ):
            raise AuthError("초기 암호나 현재 암호와 다른 새 암호를 입력하세요.", 400)
        if weak_pwd(new_hash):
            raise AuthError("추측하기 쉬운 암호는 사용할 수 없습니다.", 400)
        with DB_LOCK:
            conn = db.connect()
            try:
                cur = conn.cursor()
                users, revs = DatasetIo.read_dataset(cur, "projectUsers")
                target = next((u for u in (users or []) if str(u.get("empNo", "")).lower() == emp.lower()), None)
                if not target:
                    raise AuthError("사용자를 찾을 수 없습니다.", 404)
                if not verify_pwd(target.get("pwdHash"), old_hash):
                    raise AuthError("현재 암호가 일치하지 않습니다.", 403)
                target["pwdHash"] = make_pwd_record(new_hash)
                target["pwdTemp"] = False
                target["pwdChangedAt"] = now_str()
                key = target["empNo"]
                revs[key] = {
                    "rev": int((revs.get(key) or {}).get("rev", 0)) + 1,
                    "by": f"password({emp})",
                    "at": now_str(),
                }
                DatasetIo.write_dataset(cur, "projectUsers", users, revs, emp)
                conn.commit()
            finally:
                conn.close()

    @classmethod
    def self_reset_password(cls, emp: str) -> None:
        """멤버 선택 화면 암호 초기화 → 기본값(1234), 다음 멤버 선택 때 변경 필수"""
        with DB_LOCK:
            conn = db.connect()
            try:
                cur = conn.cursor()
                users, revs = DatasetIo.read_dataset(cur, "projectUsers")
                target = next((u for u in (users or []) if str(u.get("empNo", "")).lower() == emp.lower()), None)
                if not target:
                    raise AuthError(f"등록되지 않은 멤버 ID({emp})입니다.", 404)
                if is_sys_admin(target):   # 본인 확인이 없는 경로라 관리자 권한을 넘겨주게 됨
                    raise AuthError("관리자 계정은 이 화면에서 초기화할 수 없습니다. 다른 관리자에게 요청하세요.", 403, "RESET_ADMIN")
                target["pwdHash"] = ""
                target["pwdTemp"] = False
                target["pwdChangedAt"] = now_str()
                key = target["empNo"]
                revs[key] = {
                    "rev": int((revs.get(key) or {}).get("rev", 0)) + 1,
                    "by": f"password-reset({emp})",
                    "at": now_str(),
                }
                DatasetIo.write_dataset(cur, "projectUsers", users, revs, emp)
                conn.commit()
            finally:
                conn.close()

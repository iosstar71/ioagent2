# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 권한 · 프로젝트 역할 · 저장 단위(파티션) 규칙"""

import json
import re

from .settings import BASE_DIR, DATASETS, DEFAULT_PROJECT, WEB_DIR, WHOLE
from .common import MANAGER_ROLES


# ---------------------------------------------------------------------------
# 권한 표 — 화면과 같은 파일(static/js/core/permissions.js)의 /*PERM-JSON*/ 사이 JSON (한 곳)
# ---------------------------------------------------------------------------
def _load_perm():
    for base in (WEB_DIR, BASE_DIR.parent):   # 조립한 폴더(webapp/) · 개발 폴더(저장소 맨 위)
        f = base / "static" / "js" / "core" / "permissions.js"
        if f.exists():
            m = re.search(r"/\*PERM-JSON\*/(.*?)/\*PERM-JSON\*/", f.read_text(encoding="utf-8"), re.S)
            if m:
                return json.loads(m.group(1))
    raise RuntimeError("permissions.js (권한 표)를 찾지 못했습니다: webapp/static/js/core/permissions.js")


PERM = _load_perm()


def allows(role, name) -> bool:
    """권한 표에서 role 이 name 목록(write 의 범위 이름 또는 seeAll · upperLock)에 있는가"""
    return role in (PERM["write"].get(name) or PERM.get(name) or [])


def normalize_role(role) -> str:
    r = str(role or "").upper()
    if r in ("SYS_ADMIN", "ADMIN"):
        return "SYS_ADMIN"
    if r == "PM":
        return "PM"
    if r == "PMO":
        return "PMO"
    if r in ("LEAD", "LEADER", "TOTAL_LEAD"):
        return "LEAD"
    if r in ("VIEWER", "EXEC"):
        return "VIEWER"
    return "MEMBER"


def membership(row_or_info, pid):
    """[v3.0.0] 프로젝트 참여 정보: 사용자 행의 projectRoles[프로젝트ID] = {role, subsystem, dept} (있으면 그 프로젝트 사용자)"""
    roles = (row_or_info or {}).get("projectRoles")
    a = roles.get(pid) if isinstance(roles, dict) else None
    return a if isinstance(a, dict) else None


def is_sys_admin(row_or_info):
    return normalize_role((row_or_info or {}).get("baseRole") or (row_or_info or {}).get("role")) == "SYS_ADMIN"


def effective_user(base, project, row=None):
    """[v3.0.0] 사용자 정보는 프로젝트별: 관리자는 모든 프로젝트 관리자, 그 밖에는 그 프로젝트의 참여 정보(역할·담당·부서)"""
    out = dict(base)
    pid = (project or {}).get("id", DEFAULT_PROJECT)
    out["projectId"] = pid
    out["baseRole"] = base.get("role")
    if base.get("role") == "SYS_ADMIN":
        return out
    a = membership(row if row is not None else base, pid)
    if a:
        role = normalize_role(a.get("role"))
        out["role"] = "PM" if role == "SYS_ADMIN" else role
        out["subsystem"] = str(a.get("subsystem") or "ALL")
        if a.get("dept"):
            out["dept"] = a.get("dept")
        # 다운로드 제한은 PM 이 아닌 멤버에게만 (server/audit.py)
        out["noDownload"] = bool(a.get("noDownload")) and out["role"] != "PM"
    else:
        out["role"], out["subsystem"] = "MEMBER", ""
    return out


def can_access_project(base, project):
    """[v3.0.0] 관리자는 모든 프로젝트, 그 밖의 사용자는 참여 중인 프로젝트만"""
    if not project:
        return False
    if base.get("role") == "SYS_ADMIN":
        return True
    return membership(base, project.get("id")) is not None


def project_users_view(users, pid):
    """[v3.0.0] 프로젝트 화면에 보이는 사용자: 관리자 + 이 프로젝트 참여자 (다른 프로젝트 참여 정보는 숨김)"""
    out = []
    for u in users or []:
        if not isinstance(u, dict):
            continue
        if is_sys_admin(u):
            out.append(dict(u, projectRoles={}))
        elif membership(u, pid):
            out.append(dict(u, projectRoles={pid: membership(u, pid)}))
    return out


def clamp_progress(key, value):
    """[v3.0.0] 진척률(계획·실적)은 0~100 만 저장 (화면 입력 검사와 별도로 서버에서도 보정)"""
    if key != "wbsData" or not isinstance(value, list):
        return value
    for t in value:
        if not isinstance(t, dict):
            continue
        for f in ("aProg", "pProg"):
            if f in t:
                try:
                    v = float(t[f] or 0)
                except (TypeError, ValueError):
                    v = 0.0
                t[f] = int(v) if float(v).is_integer() and 0 <= v <= 100 else min(100.0, max(0.0, v))
        if "weight" in t:
            try:
                t["weight"] = max(0.0, float(t["weight"] or 0))
            except (TypeError, ValueError):
                t["weight"] = 0.0
    return value


# ---------------------------------------------------------------------------
# 파티션 (js/data-store.js Partition 과 동일 로직)
# ---------------------------------------------------------------------------
def part_of(key, row):
    field = DATASETS[key]["part"]
    if not field:
        return WHOLE
    v = row.get(field, "") if isinstance(row, dict) else ""
    return "" if v is None else str(v)


def split_parts(key, value):
    field = DATASETS[key]["part"]
    out = {}
    if not field or not isinstance(value, list):
        out[WHOLE] = value
        return out
    for row in value:
        p = part_of(key, row)
        if field == "system":
            out.setdefault(p, []).append(row)
        else:
            out[p] = row
    return out


def merge_parts(key, base, changed):
    field = DATASETS[key]["part"]
    if not field:
        return changed[WHOLE] if WHOLE in changed else base
    base = base if isinstance(base, list) else []
    if field == "system":
        order, groups = [], {}
        for r in base:
            p = part_of(key, r)
            if p not in groups:
                groups[p] = []
                order.append(p)
            groups[p].append(r)
        for p, rows in changed.items():
            if p not in groups:
                order.append(p)
            groups[p] = rows if isinstance(rows, list) else []
        return [r for p in order for r in groups.get(p, [])]
    out, seen = [], set()
    for r in base:
        p = part_of(key, r)
        seen.add(p)
        if p in changed:
            if changed[p]:
                out.append(changed[p])
        else:
            out.append(r)
    for p, row in changed.items():
        if p not in seen and row:
            out.append(row)
    return out


def owns(own, sys):
    """담당 서브시스템 값: "ALL" 또는 "A" · "A,B" (쉼표로 여러 개) — 화면 SubsysList 와 같은 규칙"""
    items = [x.strip() for x in str(own or "ALL").split(",") if x.strip()]
    return not items or "ALL" in items or str(sys or "").strip() in items


def owns_all(own):
    items = [x.strip() for x in str(own or "ALL").split(",") if x.strip()]
    return not items or "ALL" in items


def can_write(user, key, part, row):
    """저장 권한 — 권한 표(PERM["write"]) 대로 (화면 Permission.canWritePart 와 같은 규칙)"""
    role = user["role"]
    scope = DATASETS[key]["scope"]
    own = str(user.get("subsystem") or "ALL")
    if scope in ("master", "pref", "system"):
        return allows(role, scope)
    if scope == "users":
        return allows(role, "users") or str(part).lower() == str(user["empNo"]).lower()
    if scope == "subsystem":
        return allows(role, "subsystemAll") or (allows(role, "subsystemOwn") and owns(own, part))
    if scope == "weekly":
        if allows(role, "weeklyAll"):
            return True
        if not allows(role, "weeklyOwn"):
            return False
        if owns_all(own):
            return True
        r = row or {}
        return r.get("scope") == "SYS" and owns(own, r.get("scopeValue", ""))
    if scope == "shared":
        return allows(role, "shared")
    if scope == "personal":
        r = row or {}
        return str(r.get("owner", "")).lower() == str(user["empNo"]).lower()
    return False


# ---------------------------------------------------------------------------
# 보는 범위: seeAll 역할 · 담당 ALL · 프로젝트 설정 「담당 외 조회 허용」이 아니면 담당 서브시스템 + 공통만 보냄
#  wbsData 에는 담당 밖이라도 ① 서브시스템 최상위(레벨 1) 요약 ② 내 Task 의 선행 Task ③ 보이는 외부 의존의 관련 Task 를
#  _ref 로 붙임 (WBS 번호 · 선행 경고 · 외부 의존 경고가 전체 자료와 같게 계산되게, 화면은 따로 들고 저장하지 않음)
# ---------------------------------------------------------------------------
COMMON_SYS = {"", "ALL", "공통", "PMO"}
VIEW_KEYS = {"wbsData", "reqMasterData", "vocData", "defectData", "patchData", "deliverablesData", "dependencyData",
             "meetingsData", "weeklyReportsData"}
REF_FIELDS = ("id", "_uid", "system", "level", "name", "pStart", "pEnd", "aStart", "aEnd", "pProg", "aProg", "weight", "isLeaf", "status", "pred")


def sees_all(user, cfg) -> bool:
    if not user:
        return True
    return allows(user.get("role"), "seeAll") or owns_all(user.get("subsystem")) or bool((cfg or {}).get("viewAllSubsystems"))


def _mine(user, sys) -> bool:
    return str(sys or "").strip() in COMMON_SYS or owns(user.get("subsystem"), sys)


def _ids(text):
    return [x for x in re.split(r"[,;\s]+", str(text or "")) if x]


def row_visible(key, r, user) -> bool:
    if not isinstance(r, dict):
        return True
    if key == "dependencyData":
        return _mine(user, r.get("system")) or any(owns(user.get("subsystem"), s) for s in (r.get("systems") or []))
    if key == "meetingsData":
        name = str(user.get("name") or "")
        return (_mine(user, r.get("system")) or (name and r.get("host") == name)
                or any(isinstance(a, dict) and name and a.get("assignee") == name for a in (r.get("actionItems") or [])))
    if key == "weeklyReportsData":
        return r.get("scope") == "SYS" and owns(user.get("subsystem"), r.get("scopeValue", ""))
    return _mine(user, r.get("system"))


def scope_view(key, rows, revs, user, cfg, deps=None):
    """보는 범위로 거른 (rows, revs) — 걸러지지 않는 사용자 · 자료는 그대로"""
    if key not in VIEW_KEYS or not isinstance(rows, list) or sees_all(user, cfg):
        return rows, revs
    kept = [r for r in rows if row_visible(key, r, user)]
    parts = set(split_parts(key, kept).keys())
    out_revs = {p: v for p, v in (revs or {}).items() if p in parts}
    if key == "wbsData":
        mine_ids = {str(r.get("id")) for r in kept if isinstance(r, dict)}
        want = set()
        for r in kept:
            if isinstance(r, dict):
                want.update(_ids(r.get("pred")))
        for d in deps or []:
            if isinstance(d, dict) and row_visible("dependencyData", d, user):
                want.update(_ids(d.get("tasks")))
        refs = [dict({f: r[f] for f in REF_FIELDS if f in r}, _ref=True) for r in rows
                if isinstance(r, dict) and str(r.get("id")) not in mine_ids
                and (int(r.get("level") or 0) == 1 or str(r.get("id")) in want)]
        kept = kept + refs
    return kept, out_revs


def upper_changed(rows_in, rows_db, level, check_weight) -> bool:
    """상위 레벨(1 ~ level) 행의 추가 · 삭제 · 이름 (수동 가중치면 가중치) 변경이 있는가 — 일정은 하위에서 계산되어 보지 않음"""
    def pick(rows):
        out = {}
        for r in rows or []:
            if isinstance(r, dict) and not r.get("_ref") and 1 <= int(r.get("level") or 0) <= level:
                # WBS 번호로 맞춤 — _uid 는 화면이 붙이는 값이라 예전에 저장된 행(엑셀 · 초기 자료)에는 없을 수 있음
                out[str(r.get("id"))] = (str(r.get("name") or ""), float(r.get("weight") or 0) if check_weight else 0)
        return out
    return pick(rows_in) != pick(rows_db)


def own_rows(key, value, revs, user, pid=DEFAULT_PROJECT):
    """[v2.4.0] 개인 데이터(todosData)는 본인 항목과 그 버전 정보만 돌려줌
    [v3.0.0] 사용자 목록은 이 프로젝트의 사용자(관리자 + 참여자)만"""
    # 투입 인력은 PM · 관리자만 봄
    if key == "staffingData" and user and user.get("role") not in MANAGER_ROLES:
        return [], {}
    if key == "projectUsers" and value is not None:
        rows = project_users_view(value, pid)
        ids = {str(u.get("empNo", "")) for u in rows}
        return rows, {p: v for p, v in (revs or {}).items() if p in ids}
    if DATASETS.get(key, {}).get("scope") != "personal" or not user:
        return value, revs
    me = str(user.get("empNo", "")).lower()
    rows = [r for r in (value or []) if isinstance(r, dict) and str(r.get("owner", "")).lower() == me]
    ids = {str(r.get("id", "")) for r in rows}
    return rows, {p: v for p, v in (revs or {}).items() if p in ids}

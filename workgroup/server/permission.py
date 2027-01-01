# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 권한 · 프로젝트 역할 · 저장 단위(파티션) 규칙"""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

from .common import AuthError, to_float, to_int
from .settings import DATASETS, DEFAULT_PROJECT, WHOLE, dataset_keys, shared_json


# 권한 표 — 화면과 같은 파일(static/js/core/permissions.js)의 /*PERM-JSON*/ 사이 JSON (한 곳)
PERM = shared_json("permissions.js", "PERM-JSON")


EDITION = PERM["editions"]["WORKGROUP"]   # 판별 기본값 — 이 서버는 Workgroup


def project_admin(role: str | None) -> bool:
    """프로젝트를 만들고 · 지우는 역할 (권한 표 editions.WORKGROUP.projectAdmin — 화면 ProjectManager.isAdmin 과 같은 값)"""
    return normalize_role(role) in EDITION["projectAdmin"]


def allows(role: str | None, name: str) -> bool:
    """권한 표에서 role 이 name 목록(write 의 범위 이름 또는 seeAll · upperLock)에 있는가"""
    return role in (PERM["write"].get(name) or PERM.get(name) or [])


def normalize_role(role: str | None) -> str:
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


def membership(row_or_info: dict | None, pid: str) -> dict | None:
    """프로젝트 참여 정보: 사용자 행의 projectRoles[프로젝트ID] = {role, subsystem, dept} (있으면 그 프로젝트 사용자)"""
    roles = (row_or_info or {}).get("projectRoles")
    a = roles.get(pid) if isinstance(roles, dict) else None
    return a if isinstance(a, dict) else None


def is_sys_admin(row_or_info: dict | None) -> bool:
    return normalize_role((row_or_info or {}).get("baseRole") or (row_or_info or {}).get("role")) == "SYS_ADMIN"


def effective_user(base: dict, project: dict | None, row: dict | None = None) -> dict:
    """사용자 정보는 프로젝트별: 관리자는 모든 프로젝트 관리자, 그 밖에는 그 프로젝트의 참여 정보(역할·담당·부서)"""
    out = dict(base)
    pid = (project or {}).get("id", DEFAULT_PROJECT)
    out["projectId"] = pid
    out["baseRole"] = base.get("role")
    out["projectStatus"] = (project or {}).get("status", "ACTIVE")
    if is_sys_admin(base):
        return out
    a = membership(row if row is not None else base, pid)
    if a:
        role = normalize_role(a.get("role"))
        out["role"] = "PM" if role == "SYS_ADMIN" else role
        out["subsystem"] = str(a.get("subsystem") or "")
        if a.get("dept"):
            out["dept"] = a.get("dept")
        # 다운로드 제한은 PM 이 아닌 멤버에게만 (server/audit.py)
        out["noDownload"] = bool(a.get("noDownload")) and out["role"] != "PM"
    else:
        out["role"], out["subsystem"] = "MEMBER", ""
    return out


def can_access_project(base: dict, project: dict | None) -> bool:
    """관리자는 모든 프로젝트, 그 밖의 사용자는 참여 중인 프로젝트만 — 보관(사용 중지)한 프로젝트는 권한 표 archivedView 역할(관리자 · PM)만"""
    if not project:
        return False
    if is_sys_admin(base):
        return True
    m = membership(base, str(project.get("id") or ""))
    if m is None:
        return False
    return project.get("status") != "ARCHIVED" or normalize_role(m.get("role")) in PERM["archivedView"]


def require_active(user: dict) -> None:
    """보관(사용 중지)한 프로젝트를 바꾸는 요청은 관리자만 — 프로젝트를 바꾸는 API 는 모두 이것을 부름 (자료 저장은 store.save 앞)"""
    if user.get("projectStatus") == "ARCHIVED" and not is_sys_admin(user):
        raise AuthError("보관된 프로젝트는 읽기 전용입니다.", 403, "PROJECT_ARCHIVED")


def project_users_view(users: list, pid: str) -> list:
    """프로젝트 화면에 보이는 사용자: 관리자 + 이 프로젝트 참여자 (다른 프로젝트 참여 정보는 숨김)"""
    out = []
    for u in users or []:
        if not isinstance(u, dict):
            continue
        if is_sys_admin(u):
            out.append(dict(u, projectRoles={}))
        elif membership(u, pid):   # 다른 프로젝트는 이름 없이 건수만 — 화면이 「다른 프로젝트에도 참여」를 알게 (암호 · 빼기 안내)
            others = len([k for k in (u.get("projectRoles") or {}) if k != pid])
            out.append(dict(u, projectRoles={pid: membership(u, pid)}, **({"otherProjects": others} if others else {})))
    return out


def moved_out(refused: dict, kept: dict | None) -> list:
    """담당 밖으로 옮긴 행: 거절한 파티션의 행이 받아 줄 파티션의 저장본에 있던 행이면 받아 줄 파티션도 저장하지 않음
    (옮겨 간 쪽은 거절, 빠진 쪽만 저장되어 행이 사라지던 것) — JS ServerRules.movedOut 과 같음"""
    def key_of(row: dict | None) -> str:
        if not isinstance(row, dict):
            return ""
        if row.get("_uid"):
            return str(row["_uid"])
        return "#" + str(row["id"]) if row.get("id") not in (None, "") else ""
    gone = {key_of(r) for rows in (refused or {}).values() for r in _as_list(rows)} - {""}
    return sorted(p for p, rows in (kept or {}).items() if any(key_of(r) in gone for r in _as_list(rows)))


def clamp_progress(key: str, value: Any) -> Any:
    """진척률(계획·실적)은 0~100 만 저장 (화면 입력 검사와 별도로 서버에서도 보정)"""
    if key != "wbsData" or not isinstance(value, list):
        return value
    for t in value:
        if not isinstance(t, dict):
            continue
        for f in ("aProg", "pProg"):
            if f in t:
                v = min(100.0, max(0.0, to_float(t[f])))
                t[f] = int(v) if v.is_integer() else v
        # 빈 가중치는 빈 칸 그대로 (계산은 빈 칸 = 1 — 0 으로 바꾸면 저장한 뒤 그 행이 계산에서 빠짐)
        if "weight" in t and t["weight"] not in ("", None):
            t["weight"] = max(0.0, to_float(t["weight"]))
    return value


# ---------------------------------------------------------------------------
# 파티션 (js/data-store.js Partition 과 동일 로직)
# ---------------------------------------------------------------------------
def part_of(key: str, row: Any) -> str:
    field = DATASETS[key]["part"]
    if not field:
        return WHOLE
    v = row.get(field, "") if isinstance(row, dict) else ""
    return "" if v is None else str(v)


def split_parts(key: str, value: Any) -> dict:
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


def split_groups(key: str, value: Any) -> dict:
    """파티션별 행 목록 (처음 나온 순서) — 서버 저장 모양(TB_WBS_PART). 행 ID 로 나누는 자료도 목록으로 (같은 ID 가 둘이어도 잃지 않음)"""
    out: dict = {}
    for row in value or []:
        out.setdefault(part_of(key, row), []).append(row)
    return out


def _merge_groups(key: str, base: list, changed: dict) -> list:
    """서브시스템으로 나눈 묶음 — 바뀐 서브시스템의 행을 통째로 바꿈 (순서는 처음 나온 차례)"""
    groups: dict = {}
    for r in base:
        groups.setdefault(part_of(key, r), []).append(r)
    for p, rows in changed.items():
        groups[p] = rows if isinstance(rows, list) else []
    return [r for rows in groups.values() for r in rows]


def merge_parts(key: str, base: Any, changed: dict) -> Any:
    """저장된 값에 바뀐 파티션을 넣은 값 (빈 값으로 온 행은 지움)"""
    field = DATASETS[key]["part"]
    if not field:
        return changed[WHOLE] if WHOLE in changed else base
    base = base if isinstance(base, list) else []
    if field == "system":
        return _merge_groups(key, base, changed)
    out, seen = [], set()
    for r in base:
        p = part_of(key, r)
        seen.add(p)
        row = changed[p] if p in changed else r
        if row or p not in changed:
            out.append(row)
    return out + [row for p, row in changed.items() if p not in seen and row]


def owns(own: Any, sys: Any) -> bool:
    """담당 서브시스템 값: "ALL" 또는 "A" · "A,B" (쉼표로 여러 개) — 화면 SubsysList 와 같은 규칙. 빈 값 = 담당 없음 (전체 아님)"""
    items = [x.strip() for x in str(own or "").split(",") if x.strip()]
    return "ALL" in items or str(sys or "").strip() in items


def owns_all(own: Any) -> bool:
    return "ALL" in [x.strip() for x in str(own or "").split(",")]


# ---------------------------------------------------------------------------
# 행 단위 규칙 — 화면 RowRules(static/js/core/permissions.js) 와 같은 규칙, 표는 PERM["rows"]
# ---------------------------------------------------------------------------
def _rule(role: str, rule: str, key: str) -> bool:
    return role in ((PERM.get("rows") or {}).get(rule) or {}).get(key, [])


def field_only(role: str, key: str) -> bool:
    return _rule(role, "fieldOnly", key)


def row_fields(key: str) -> list:
    return ((PERM.get("rows") or {}).get("fields") or {}).get(key, [])


def set_once(key: str) -> list:
    """비어 있을 때만 넣을 수 있는 칸 (첨부 열쇠 fileKey)"""
    return ((PERM.get("rows") or {}).get("setOnce") or {}).get(key, [])


def _rkey(row: Any) -> str:
    if not isinstance(row, dict):
        return ""
    return str(row["id"]) if row.get("id") is not None else str(row.get("_uid") or "")


def is_me(value: Any, user: dict) -> bool:
    """사람 칸(담당자 · 요청자 · 주관)이 이 사용자인가 — 멤버 ID 로 저장 (예전 자료의 이름 글자도 받음). JS RowRules.isMe 와 같은 규칙"""
    s = str(value or "").strip()
    if not s or not user:
        return False
    return s.lower() == str(user.get("empNo") or "").lower() or (
        bool(str(user.get("name") or "").strip()) and s == str(user.get("name")).strip()
    )


def row_mine(key: str, row: dict, user: dict) -> bool:
    if not isinstance(row, dict) or not user:
        return False
    me = str(user.get("empNo") or "").lower()
    return (
        (row.get("regBy") and str(row["regBy"]).lower() == me)
        or (row.get("authorEmpNo") and str(row["authorEmpNo"]).lower() == me)
        or (key == "meetingsData" and is_me(row.get("host"), user))
    )


def owner_of(row: dict, rows: Any) -> str:
    """WBS Task 담당자 — 비어 있으면 가장 가까운 위 Task 의 담당자"""
    if str(row.get("owner") or "").strip():
        return str(row["owner"]).strip()
    by_id = {str(r.get("id")): r for r in rows or [] if isinstance(r, dict)}
    rid = str(row.get("id") or "")
    k = rid.rfind(".")
    while k > 0:
        up = by_id.get(rid[:k])
        if up and str(up.get("owner") or "").strip():
            return str(up["owner"]).strip()
        k = rid.rfind(".", 0, k)
    return ""


def _as_list(value: Any) -> list:
    return value if isinstance(value, list) else ([value] if isinstance(value, dict) else [])


def changed_fields(left: dict, right: dict) -> list:
    return [f for f in set(left) | set(right) if not f.startswith("_") and left.get(f) != right.get(f)]


def _find_row(out: Any, it: Any) -> dict | None:
    """patch 대상 행: 고유 키(_uid)로, 그 키를 가진 행이 없으면 WBS 번호 + 이름이 같은 행 (번호가 밀려도 다른 Task 에 들어가지 않게)"""
    uid = str(it.get("uid") or "")
    if uid:
        hit = next((r for r in out if isinstance(r, dict) and str(r.get("_uid") or "") == uid), None)
        if hit is not None:
            return hit
    rid = str(it.get("id") or "")
    hit = next((r for r in out if isinstance(r, dict) and _rkey(r) == rid and (not uid or not r.get("_uid"))), None)
    if hit is not None and it.get("nm") is not None and str(hit.get("name") or "") != str(it.get("nm") or ""):
        return None
    return hit


def _own_parts(key: str, user: dict, new: dict, old: dict) -> dict:
    """남의 행을 고쳐 보냈을 때 받을 것만 — 남의 글은 댓글 · 상태, 남의 회의는 내 Action Item 만"""
    r = dict(old)
    if key != "meetingsData":
        r.update({f: new[f] for f in row_fields(key) if f in new})
        return r
    mine = {str(a.get("id")): a for a in (new.get("actionItems") or []) if isinstance(a, dict)}
    r["actionItems"] = [dict(mine[str(a.get("id"))], owner=a.get("owner")) if isinstance(a, dict)
                        and is_me(a.get("owner"), user) and str(a.get("id")) in mine else a
                        for a in (old.get("actionItems") or [])]
    r.update({f: new[f] for f in set_once(key) if new.get(f) and not old.get(f)})   # 남의 회의에 처음 첨부할 때의 열쇠
    return r


def _filter_row(key: str, user: dict, new: Any, old: Any) -> tuple:
    """행 하나 → (받을 행, 되돌렸나)"""
    if old is None or row_mine(key, old, user):
        return new, False
    if new is None:   # 남의 행 지우기 → 그대로 둠
        return old, True
    if _rule(user["role"], "deleteOwn", key):   # 고치기는 됨 (멤버의 VOC · 결함 · 패치)
        return new, False
    if _rule(user["role"], "createOwn", key):   # 조회: 남의 행은 못 고침
        return old, bool(changed_fields(new, old))
    r = _own_parts(key, user, new, old)   # editOwn
    return r, bool(changed_fields(new, r))


def row_filter(key: str, user: dict, incoming: Any, stored: Any) -> tuple:
    """행 단위 규칙이 있는 역할(deleteOwn · createOwn · editOwn)의 저장: 남의 행은 서버 값을 그대로 두고 허용된 것만 받음
    → (받을 값, 되돌린 행 수). 화면이 열 때 채운 값(기본 판정 · 단계 등)이 남의 행에 섞여 와도 막지 않고 버림 — 화면이 미리 잠그므로 보통 0"""
    if not any(_rule(user["role"], rule, key) for rule in ("deleteOwn", "createOwn", "editOwn")):
        return incoming, 0
    if not (isinstance(incoming, list) or (incoming is None and isinstance(stored, list))):
        r, reverted = _filter_row(key, user, incoming, stored if isinstance(stored, dict) else None)
        return r, int(reverted)
    before = {_rkey(r): r for r in _as_list(stored)}
    sent = {_rkey(r) for r in incoming or []}
    done = [_filter_row(key, user, r, before.get(_rkey(r))) for r in incoming or []]
    gone = [_filter_row(key, user, None, r) for k, r in before.items() if k not in sent]
    return [r for r, _ in done] + [r for r, _ in gone if r is not None], sum(back for _, back in done + gone)


def apply_patch(key: str, user: dict, rows: Any, items: Any, stamp: str) -> tuple:
    """허용 칸만 고치는 역할의 바뀐 칸 목록 [{id, uid, nm, set, was}] 을 서버 행에 반영 → (새 행 목록, 충돌 [{id, fields}], 거부 [{id, why}])
    충돌 = 그 칸을 다른 사람이 먼저 바꿈(was ≠ 서버 값) — 그 행은 서버 값 그대로
    거부 why: missing(지워짐 · 옮겨짐) · notleaf(하위 Task 가 생김) · owner(담당이 아님) · field(허용 칸이 아님)"""
    fields, once = set(row_fields(key)), set_once(key)
    own = key in ((PERM.get("rows") or {}).get("ownTaskOnly") or [])
    name = str(user.get("name") or "").strip()   # 최종 수정 · 실적 입력 표시 (사람이 읽는 이름)
    out = [dict(r) if isinstance(r, dict) else r for r in rows or []]
    conflicts, refused = [], []
    for it in items or []:
        if not isinstance(it, dict):
            continue
        r = _find_row(out, it)
        st, was = it.get("set") or {}, it.get("was") or {}
        why = (
            "missing"
            if r is None
            else "field"
            if not isinstance(st, dict) or any(f not in fields or (r.get(f) and f in once) for f in st)
            else "notleaf"
            if key == "wbsData"
            and any(isinstance(x, dict) and str(x.get("id") or "").startswith(_rkey(r) + ".") for x in out)
            else "owner"
            if own and not is_me(owner_of(r, out), user)
            else ""
        )
        if r is None or why:
            refused.append({"id": str(it.get("id") or ""), "why": why})
            continue
        bad = [f for f in st if r.get(f) != was.get(f) and r.get(f) != st[f]]
        if bad:
            conflicts.append({"id": _rkey(r), "fields": bad})
            continue
        r.update(st)
        r["_upd"], r["_updBy"] = stamp, name or user["empNo"]   # 최종 수정한 사람 · 시각
        if key == "wbsData":
            r["aBy"], r["aAt"] = name, stamp   # 실적을 마지막으로 넣은 사람 · 시각 (미입력 표시)
    return out, conflicts, refused


def _write_subsystem(role: str, key: str, own: str, part: str | None) -> bool:
    if allows(role, "subsystemAll"):
        return True
    if _rule(role, "createOwn", key):   # 조회: VOC 등록 · 자기 VOC 만 (row_filter)
        return owns(own, part)
    return allows(role, "subsystemOwn") and not field_only(role, key) and owns(own, part)


def _write_weekly(role: str, own: str, row: dict | None) -> bool:
    if allows(role, "weeklyAll"):
        return True
    if not allows(role, "weeklyOwn"):
        return False
    r = row or {}
    return owns_all(own) or (r.get("scope") == "SYS" and owns(own, r.get("scopeValue", "")))


def can_write(user: dict, key: str, part: str | None, row: dict | None) -> bool:
    """저장 권한 — 권한 표(PERM["write"]) 대로 (화면 Permission.canWritePart 와 같은 규칙)"""
    role = user["role"]
    scope = DATASETS[key]["scope"]
    own = str(user.get("subsystem") or "")
    if scope in ("master", "pref", "system", "staffing", "shared"):
        return allows(role, scope)
    if scope == "users":
        return allows(role, "users") or str(part).lower() == str(user["empNo"]).lower()
    if scope == "subsystem":
        return _write_subsystem(role, key, own, part)
    if scope == "weekly":
        return _write_weekly(role, own, row)
    if scope == "actuals":   # 지난 주 실적 등록: PM 전체, PL 담당 서브시스템
        return allows(role, "weeklyAll") or (allows(role, "weeklyOwn") and owns(own, part))
    if scope == "risk":   # 리스크 · 이슈: PM 전체, PL 담당 서브시스템 (프로젝트 공통 행은 PM)
        return allows(role, "subsystemAll") or (allows(role, "riskOwn") and str(part or "") != "" and owns(own, part))
    if scope == "personal":
        return str((row or {}).get("owner", "")).lower() == str(user["empNo"]).lower()
    return False   # history = 서버만 기록 (화면이 보낸 이력은 받지 않음)


# ---------------------------------------------------------------------------
# 보는 범위: seeAll 역할 · 담당 ALL · 프로젝트 설정 「담당 외 조회 허용」이 아니면 담당 서브시스템 + 공통만 보냄
#  wbsData 에는 담당 밖이라도 ① 서브시스템 최상위(레벨 1) 요약 ② 내 Task 의 선행 Task ③ 보이는 외부 의존의 관련 Task 를
#  _ref 로 붙임 (WBS 번호 · 선행 경고 · 외부 의존 경고가 전체 자료와 같게 계산되게, 화면은 따로 들고 저장하지 않음)
# ---------------------------------------------------------------------------
COMMON_SYS = set(PERM["view"]["commonSystems"])   # 권한 표 한 곳 (화면 ServerRules 와 같음)
VIEW_KEYS = set(dataset_keys("view"))
REF_LITE = tuple(PERM["view"]["refLite"])
REF_FIELDS = tuple(PERM["view"]["refFields"])


def sees_all(user: dict | None, cfg: dict) -> bool:
    if not user:
        return True
    # 처음 값 = 허용 (끄면 담당만)
    return (
        allows(user.get("role"), "seeAll")
        or owns_all(user.get("subsystem"))
        or (cfg or {}).get("viewAllSubsystems") is not False
    )


def own_system(user: dict, sys: Any) -> bool:
    return str(sys or "").strip() in COMMON_SYS or owns(user.get("subsystem"), sys)


def link_ids(text: Any) -> list:
    # "1.2SS+3" → 1.2
    return [
        re.sub(r"(.)(FS|SS|FF)([+-]\d+)?$", r"\1", x, flags=re.I) for x in re.split(r"[,;\s]+", str(text or "")) if x
    ]


def row_visible(key: str, row: Any, user: dict) -> bool:
    if not isinstance(row, dict):
        return True
    if key == "dependencyData":
        return own_system(user, row.get("system")) or any(
            owns(user.get("subsystem"), s) for s in (row.get("systems") or [])
        )
    if key == "meetingsData":
        return (own_system(user, row.get("system")) or is_me(row.get("host"), user)
                or any(isinstance(a, dict) and is_me(a.get("owner"), user) for a in (row.get("actionItems") or [])))
    if key == "weeklyReportsData":
        return row.get("scope") == "SYS" and owns(user.get("subsystem"), row.get("scopeValue", ""))
    return own_system(user, row.get("system"))


def _linked_tasks(kept: list, user: dict, deps: list | None) -> tuple:
    """보이는 Task 의 선행 · 보이는 외부 의존이 가리키는 Task → (번호, 고유 키). 고유 키가 먼저 — 번호는 다른 PL 이 줄을 끼우면 바뀜"""
    links = [(r.get("pred"), r.get("predUids")) for r in kept if isinstance(r, dict)]
    links += [
        (d.get("tasks"), d.get("taskUids"))
        for d in deps or []
        if isinstance(d, dict) and row_visible("dependencyData", d, user)
    ]
    ids: set = set()
    uids: set = set()
    for text, keys in links:
        if isinstance(keys, list) and keys:
            uids.update(str(u) for u in keys)
        else:
            ids.update(link_ids(text))
    return ids, uids


def _task_refs(rows: list, kept: list, linked: tuple) -> list:
    """담당 밖 Task 의 요약 행 — 1레벨과 연결된 Task 는 이름까지, 나머지는 「프로젝트 전체 공정률」을 다시 계산할 숫자만"""
    mine = {str(r.get("id")) for r in kept if isinstance(r, dict)}
    ids, uids = linked
    refs = []
    for r in rows:
        if not isinstance(r, dict) or str(r.get("id")) in mine:
            continue
        if to_int(r.get("level")) == 1 or str(r.get("id")) in ids or (r.get("_uid") and str(r["_uid"]) in uids):
            refs.append(dict({f: r[f] for f in REF_FIELDS if f in r}, _ref=True))
        else:
            refs.append(dict({f: r[f] for f in REF_LITE if f in r}, _ref=True, _refLite=True))
    return refs


def scope_view(key: str, rows: Any, revs: dict | None, user: dict, cfg: dict, deps: list | None = None) -> tuple:
    """보는 범위로 거른 (rows, revs) — 걸러지지 않는 사용자 · 자료는 그대로
    화면 JS 서버(SimpleL)의 ServerRules.scopeView 와 같은 규칙. 켜고 끔은 권한 표 editions.viewScope"""
    if not EDITION.get("viewScope") or key not in VIEW_KEYS or not isinstance(rows, list) or sees_all(user, cfg):
        return rows, revs
    kept = [r for r in rows if row_visible(key, r, user)]
    parts = set(split_parts(key, kept).keys())
    out_revs = {p: v for p, v in (revs or {}).items() if p in parts}
    if key == "wbsData":
        kept = kept + _task_refs(rows, kept, _linked_tasks(kept, user, deps))
    return kept, out_revs


REPORT_METRICS = ("totalPlan", "totalActual", "achieveRate")
REPORT_TASK = ("pProg", "aProg", "aStart", "aEnd", "status")


def _put(target: dict, source: Any, keys: tuple) -> dict:
    return {**target, **{k: source[k] for k in keys if isinstance(source, dict) and k in source}}


def _dicts(rows: Any) -> list:
    return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []


def _row_sys(row: Any) -> Any:
    """표 한 줄(목록 · dict)의 서브시스템"""
    if isinstance(row, dict):
        return row.get("sys")
    return row[1] if isinstance(row, list) and len(row) > 1 else None


def _own_rows(stored: Any, incoming: Any, own: Callable[[Any], bool]) -> list:
    """서브시스템마다 한 줄인 표: 담당 서브시스템의 줄만 들어온 값으로"""
    fresh = {_row_sys(r): r for r in incoming or [] if own(_row_sys(r))} if isinstance(incoming, list) else {}
    return [fresh.get(_row_sys(r), r) for r in stored or []]


def _own_numbers(snap: dict, incoming: dict, own: Callable[[Any], bool]) -> dict:
    """주간보고 숫자 가운데 서브시스템별인 것 (화면 ServerRules._ownNumbers 와 같음) — 다른 서브시스템의 줄은 저장된 것 그대로"""
    now, new = snap.get("metrics") or {}, incoming.get("metrics") or {}
    raw = {k: v for k, v in (new.get("sysRaw") or {}).items() if own(k)}
    groups = {g.get("name"): g for g in _dicts(incoming.get("sdlc"))}
    return {
        **snap,
        "metrics": {
            **now,
            "subsystemRows": _own_rows(now.get("subsystemRows"), new.get("subsystemRows"), own),
            "sysRaw": {**(now.get("sysRaw") or {}), **raw},
        },
        "sdlc": [
            {**g, "rows": _own_rows(g.get("rows"), groups[g.get("name")].get("rows"), own)}
            if g.get("name") in groups else g
            for g in _dicts(snap.get("sdlc"))
        ],
        "reqProg": _own_rows(snap.get("reqProg"), incoming.get("reqProg"), own),
        "delayed": [r for r in _dicts(snap.get("delayed")) if not own(r.get("system"))]
        + [r for r in _dicts(incoming.get("delayed")) if own(r.get("system"))],
    }


def _report_task(stored: dict, incoming: dict | None) -> dict:
    """주간보고의 Task 한 줄: 숫자 · 상태, 내용은 둘 다 프로그램이 넣은 모양(Task 이름으로 시작)일 때만"""
    if not incoming or stored.get("manual"):
        return stored
    row, name = _put(stored, incoming, REPORT_TASK), str(stored.get("name") or "")
    texts = [re.sub(r"^⚠\uFE0F?\s*", "", str(t.get("detail") or "")) for t in (stored, incoming)]
    if name and all(text.startswith(name) for text in texts):
        row["detail"] = incoming.get("detail")
    return row


def _numbers_note(user: dict, incoming: Any, stored: Any) -> bool:
    """담당 서브시스템의 실적이 바뀌어 작성 완료한 보고서를 업데이트하는 저장인가"""
    done = [
        isinstance(r, dict) and (r.get("status") or "DONE") == "DONE" and isinstance(r.get("snapshot"), dict)
        for r in (incoming, stored)
    ]
    if not allows(user["role"], "weeklyOwn") or not all(done):
        return False
    note = incoming.get("updateNote")
    systems = note.get("sys") if isinstance(note, dict) else None
    if not isinstance(systems, list) or not systems:
        return False
    if note == stored.get("updateNote") and incoming.get("revision") == stored.get("revision"):
        return False
    return all(owns(user.get("subsystem"), s) for s in systems)


def report_numbers(user: dict, incoming: Any, stored: Any) -> dict | None:
    """작성 완료한 주간보고의 숫자만 고치기 → 저장본에 숫자 칸만 얹은 보고서, 해당 없으면 None (화면 ServerRules.reportNumbers)"""
    if not _numbers_note(user, incoming, stored):
        return None
    def own(system: Any) -> bool:
        return owns(user.get("subsystem"), system)

    source, note = incoming["snapshot"], incoming["updateNote"]
    snap = _own_numbers(_put(stored["snapshot"], source, ("baseline",)), source, own)
    snap["metrics"] = _put(snap["metrics"], source.get("metrics"), REPORT_METRICS)
    fresh = {t.get("id"): t for t in _dicts(incoming.get("currentWeekTasks")) if own(t.get("system"))}
    stamps = incoming.get("numAt") if isinstance(incoming.get("numAt"), dict) else {}
    return {
        **stored,
        "snapshot": snap,
        "currentWeekTasks": [_report_task(t, fresh.get(t.get("id"))) for t in stored.get("currentWeekTasks") or []],
        "revision": to_int(stored.get("revision")) + 1,
        "updatedBy": user.get("empNo") or "",
        "updateNote": note,
        "numAt": {**(stored.get("numAt") or {}), **{s: str(stamps.get(s) or "") for s in note["sys"]}},
    }


def upper_changed(rows_in: Any, rows_db: Any, level: int, check_weight: bool) -> bool:
    """상위 레벨(1 ~ level) 행의 추가 · 삭제 · 이름 (수동 가중치면 가중치) 변경이 있는가 — 일정은 하위에서 계산되어 보지 않음"""
    def pick(rows: Any) -> dict:
        out = {}
        for r in rows or []:
            if isinstance(r, dict) and not r.get("_ref") and 1 <= to_int(r.get("level")) <= level:
                # WBS 번호로 맞춤 — _uid 는 화면이 붙이는 값이라 예전에 저장된 행(엑셀 · 초기 자료)에는 없을 수 있음
                out[str(r.get("id"))] = (str(r.get("name") or ""), to_float(r.get("weight")) if check_weight else 0)
        return out
    return pick(rows_in) != pick(rows_db)


def mask_name(name: Any) -> str:
    """성명 가림: 첫 낱말의 처음 · 끝 글자만 (화면 RowRules.maskName 과 같음)"""
    s = str(name or "")
    w, sep, rest = s.partition(" ")
    m = w if len(w) <= 1 else (w[0] + "*" if len(w) == 2 else w[0] + "*" * (len(w) - 2) + w[-1])
    return m + sep + rest


def staff_open(row: dict) -> bool:
    """투입 인력에서 아직 사람이 정해지지 않은 자리 (화면 RowRules.staffOpen 과 같음)"""
    return (
        str(row.get("empNo") or "").strip().upper() in ("", "TBD")
        and re.match(r"\s*($|tbd|미정)", str(row.get("name") or ""), re.I) is not None
    )


def staff_view(user: dict) -> str:
    s, role = PERM.get("staffing") or {}, user.get("role")
    if role in s.get("full", []):
        return "full"
    if role in s.get("maskedIfAll", []) and owns_all(user.get("subsystem")):
        return "masked"
    return ""


def own_rows(key: str, value: Any, revs: dict | None, user: dict | None, pid: str = DEFAULT_PROJECT) -> tuple:
    """개인 데이터(todosData)는 본인 항목과 그 버전 정보만 돌려줌
    사용자 목록은 이 프로젝트의 사용자(관리자 + 참여자)만"""
    # 투입 인력: PM · PMO 전체(실명) · 경영진(조회 + 담당 전체) 요약(성명 가림) · 그 밖은 보지 않음
    if key == "staffingData" and user:
        view = staff_view(user)
        if view == "full":
            return value, revs
        if view == "masked":
            return [
                r if staff_open(r) else dict(r, name=mask_name(r.get("name")), empNo="***")
                for r in value or []
                if isinstance(r, dict)
            ], revs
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

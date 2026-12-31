# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 권한 · 프로젝트 역할 · 저장 단위(파티션) 규칙"""

import re

from .common import AuthError, to_int
from .settings import DATASETS, DEFAULT_PROJECT, WHOLE, dataset_keys, shared_json


# 권한 표 — 화면과 같은 파일(static/js/core/permissions.js)의 /*PERM-JSON*/ 사이 JSON (한 곳)
PERM = shared_json("permissions.js", "PERM-JSON")


EDITION = PERM["editions"]["WORKGROUP"]   # 판별 기본값 — 이 서버는 Workgroup


def project_admin(role: str) -> bool:
    """프로젝트를 만들고 · 지우는 역할 (권한 표 editions.WORKGROUP.projectAdmin — 화면 ProjectManager.isAdmin 과 같은 값)"""
    return normalize_role(role) in EDITION["projectAdmin"]


def allows(role: str, name: str) -> bool:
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


def membership(row_or_info, pid: str):
    """프로젝트 참여 정보: 사용자 행의 projectRoles[프로젝트ID] = {role, subsystem, dept} (있으면 그 프로젝트 사용자)"""
    roles = (row_or_info or {}).get("projectRoles")
    a = roles.get(pid) if isinstance(roles, dict) else None
    return a if isinstance(a, dict) else None


def is_sys_admin(row_or_info) -> bool:
    return normalize_role((row_or_info or {}).get("baseRole") or (row_or_info or {}).get("role")) == "SYS_ADMIN"


def effective_user(base, project, row=None):
    """사용자 정보는 프로젝트별: 관리자는 모든 프로젝트 관리자, 그 밖에는 그 프로젝트의 참여 정보(역할·담당·부서)"""
    out = dict(base)
    pid = (project or {}).get("id", DEFAULT_PROJECT)
    out["projectId"] = pid
    out["baseRole"] = base.get("role")
    out["projectStatus"] = (project or {}).get("status", "ACTIVE")
    if base.get("role") == "SYS_ADMIN":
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


def can_access_project(base, project) -> bool:
    """관리자는 모든 프로젝트, 그 밖의 사용자는 참여 중인 프로젝트만 — 보관(사용 중지)한 프로젝트는 권한 표 archivedView 역할(관리자 · PM)만"""
    if not project:
        return False
    if base.get("role") == "SYS_ADMIN":
        return True
    m = membership(base, project.get("id"))
    if m is None:
        return False
    return project.get("status") != "ARCHIVED" or normalize_role(m.get("role")) in PERM["archivedView"]


def require_active(user: dict) -> None:
    """보관(사용 중지)한 프로젝트를 바꾸는 요청은 관리자만 — 프로젝트를 바꾸는 API 는 모두 이것을 부름 (자료 저장은 store.save 앞)"""
    if user.get("projectStatus") == "ARCHIVED" and user.get("baseRole") != "SYS_ADMIN":
        raise AuthError("보관된 프로젝트는 읽기 전용입니다.", 403, "PROJECT_ARCHIVED")


def project_users_view(users, pid: str):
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


def moved_out(refused, kept):
    """담당 밖으로 옮긴 행: 거절한 파티션의 행이 받아 줄 파티션의 저장본에 있던 행이면 받아 줄 파티션도 저장하지 않음
    (옮겨 간 쪽은 거절, 빠진 쪽만 저장되어 행이 사라지던 것) — JS ServerRules.movedOut 과 같음"""
    def key_of(row):
        if not isinstance(row, dict):
            return ""
        if row.get("_uid"):
            return str(row["_uid"])
        return "#" + str(row["id"]) if row.get("id") not in (None, "") else ""
    gone = {key_of(r) for rows in (refused or {}).values() for r in _as_list(rows)} - {""}
    return sorted(p for p, rows in (kept or {}).items() if any(key_of(r) in gone for r in _as_list(rows)))


def clamp_progress(key: str, value):
    """진척률(계획·실적)은 0~100 만 저장 (화면 입력 검사와 별도로 서버에서도 보정)"""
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
        # 빈 가중치는 빈 칸 그대로 (계산은 빈 칸 = 1 — 0 으로 바꾸면 저장한 뒤 그 행이 계산에서 빠짐)
        if "weight" in t and t["weight"] not in ("", None):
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


def split_parts(key: str, value):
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


def split_groups(key: str, value):
    """파티션별 행 목록 (처음 나온 순서) — 서버 저장 모양(TB_WBS_PART). 행 ID 로 나누는 자료도 목록으로 (같은 ID 가 둘이어도 잃지 않음)"""
    out = {}
    for row in value or []:
        out.setdefault(part_of(key, row), []).append(row)
    return out


def merge_parts(key: str, base, changed):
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


def owns(own, sys) -> bool:
    """담당 서브시스템 값: "ALL" 또는 "A" · "A,B" (쉼표로 여러 개) — 화면 SubsysList 와 같은 규칙. 빈 값 = 담당 없음 (전체 아님)"""
    items = [x.strip() for x in str(own or "").split(",") if x.strip()]
    return "ALL" in items or str(sys or "").strip() in items


def owns_all(own) -> bool:
    return "ALL" in [x.strip() for x in str(own or "").split(",")]


# ---------------------------------------------------------------------------
# 행 단위 규칙 — 화면 RowRules(static/js/core/permissions.js) 와 같은 규칙, 표는 PERM["rows"]
# ---------------------------------------------------------------------------
def _rule(role, rule, key):
    return role in ((PERM.get("rows") or {}).get(rule) or {}).get(key, [])


def field_only(role: str, key: str):
    return _rule(role, "fieldOnly", key)


def row_fields(key):
    return ((PERM.get("rows") or {}).get("fields") or {}).get(key, [])


def set_once(key):
    """비어 있을 때만 넣을 수 있는 칸 (첨부 열쇠 fileKey)"""
    return ((PERM.get("rows") or {}).get("setOnce") or {}).get(key, [])


def _rkey(row):
    if not isinstance(row, dict):
        return ""
    return str(row["id"]) if row.get("id") is not None else str(row.get("_uid") or "")


def is_me(value, user):
    """사람 칸(담당자 · 요청자 · 주관)이 이 사용자인가 — 멤버 ID 로 저장 (예전 자료의 이름 글자도 받음). JS RowRules.isMe 와 같은 규칙"""
    s = str(value or "").strip()
    if not s or not user:
        return False
    return s.lower() == str(user.get("empNo") or "").lower() or (bool(str(user.get("name") or "").strip()) and s == str(user.get("name")).strip())


def row_mine(key, row, user):
    if not isinstance(row, dict) or not user:
        return False
    me = str(user.get("empNo") or "").lower()
    return ((row.get("regBy") and str(row["regBy"]).lower() == me) or (row.get("authorEmpNo") and str(row["authorEmpNo"]).lower() == me)
            or (key == "meetingsData" and is_me(row.get("host"), user)))


def owner_of(row, rows):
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


def _as_list(value):
    return value if isinstance(value, list) else ([value] if isinstance(value, dict) else [])


def changed_fields(left, right):
    return [f for f in set(left) | set(right) if not f.startswith("_") and left.get(f) != right.get(f)]


def _find_row(out, it):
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


def row_filter(key: str, user: dict, incoming, stored) -> tuple:
    """행 단위 규칙이 있는 역할(deleteOwn · createOwn · editOwn)의 저장: 남의 행은 서버 값을 그대로 두고 허용된 것만 받음
    → (받을 값, 되돌린 행 수). 화면이 열 때 채운 값(기본 판정 · 단계 등)이 남의 행에 섞여 와도 막지 않고 버림 — 화면이 미리 잠그므로 보통 0"""
    role = user["role"]
    d, c, e = _rule(role, "deleteOwn", key), _rule(role, "createOwn", key), _rule(role, "editOwn", key)
    if not (d or c or e):
        return incoming, 0

    def one(new, old):
        """(받을 행, 되돌렸나)"""
        if old is None or row_mine(key, old, user):
            return new, False
        if new is None:                       # 남의 행 지우기 → 그대로 둠
            return old, True
        if d:                               # 고치기는 됨 (멤버의 VOC · 결함 · 패치)
            return new, False
        if c:                               # 조회: 남의 행은 못 고침
            return old, bool(changed_fields(new, old))
        r = dict(old)                         # editOwn: 남의 글은 댓글 · 상태, 남의 회의는 내 Action Item 만
        if key == "meetingsData":
            mine_ai = {str(a.get("id")): a for a in (new.get("actionItems") or []) if isinstance(a, dict)}
            r["actionItems"] = [dict(mine_ai[str(a.get("id"))], owner=a.get("owner")) if isinstance(a, dict)
                                and is_me(a.get("owner"), user) and str(a.get("id")) in mine_ai else a
                                for a in (old.get("actionItems") or [])]
            for f in set_once(key):   # 남의 회의에 처음 첨부할 때의 열쇠
                if new.get(f) and not old.get(f):
                    r[f] = new[f]
        else:
            for f in row_fields(key):
                if f in new:
                    r[f] = new[f]
        return r, bool(changed_fields(new, r))

    if isinstance(incoming, list) or (incoming is None and isinstance(stored, list)):
        B = {_rkey(r): r for r in _as_list(stored)}
        seen, out, reverted = set(), [], 0
        for x in incoming or []:
            k = _rkey(x)
            seen.add(k)
            r, rv = one(x, B.get(k))
            out.append(r)
            reverted += rv
        for k, b in B.items():
            if k not in seen:
                r, rv = one(None, b)
                if r is not None:
                    out.append(r)
                reverted += rv
        return out, reverted
    r, rv = one(incoming, stored if isinstance(stored, dict) else None)
    return r, int(rv)


def apply_patch(key: str, user: dict, rows, items, stamp) -> tuple:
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
        why = ("missing" if r is None else "field" if not isinstance(st, dict) or any(f not in fields or (r.get(f) and f in once) for f in st)
               else "notleaf" if key == "wbsData" and any(isinstance(x, dict) and str(x.get("id") or "").startswith(_rkey(r) + ".") for x in out)
               else "owner" if own and not is_me(owner_of(r, out), user)
               else "")
        if why:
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


def can_write(user: dict, key: str, part, row):
    """저장 권한 — 권한 표(PERM["write"]) 대로 (화면 Permission.canWritePart 와 같은 규칙)"""
    role = user["role"]
    scope = DATASETS[key]["scope"]
    own = str(user.get("subsystem") or "")
    if scope in ("master", "pref", "system", "staffing"):
        return allows(role, scope)
    if scope == "users":
        return allows(role, "users") or str(part).lower() == str(user["empNo"]).lower()
    if scope == "subsystem":
        if allows(role, "subsystemAll"):
            return True
        if _rule(role, "createOwn", key):   # 조회: VOC 등록 · 자기 VOC 만 (row_filter)
            return owns(own, part)
        return allows(role, "subsystemOwn") and not field_only(role, key) and owns(own, part)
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
    if scope == "history":
        return False   # 서버만 기록 (화면이 보낸 이력은 받지 않음)
    if scope == "risk":   # 리스크 · 이슈: PM 전체, PL 담당 서브시스템 (프로젝트 공통 행은 PM)
        return allows(role, "subsystemAll") or (allows(role, "riskOwn") and str(part or "") != "" and owns(own, part))
    if scope == "personal":
        r = row or {}
        return str(r.get("owner", "")).lower() == str(user["empNo"]).lower()
    return False


# ---------------------------------------------------------------------------
# 보는 범위: seeAll 역할 · 담당 ALL · 프로젝트 설정 「담당 외 조회 허용」이 아니면 담당 서브시스템 + 공통만 보냄
#  wbsData 에는 담당 밖이라도 ① 서브시스템 최상위(레벨 1) 요약 ② 내 Task 의 선행 Task ③ 보이는 외부 의존의 관련 Task 를
#  _ref 로 붙임 (WBS 번호 · 선행 경고 · 외부 의존 경고가 전체 자료와 같게 계산되게, 화면은 따로 들고 저장하지 않음)
# ---------------------------------------------------------------------------
COMMON_SYS = set(PERM["view"]["commonSystems"])   # 권한 표 한 곳 (화면 ServerRules 와 같음)
VIEW_KEYS = set(dataset_keys("view"))
REF_LITE = tuple(PERM["view"]["refLite"])
REF_FIELDS = tuple(PERM["view"]["refFields"])


def sees_all(user: dict, cfg: dict) -> bool:
    if not user:
        return True
    return allows(user.get("role"), "seeAll") or owns_all(user.get("subsystem")) or (cfg or {}).get("viewAllSubsystems") is not False   # 처음 값 = 허용 (끄면 담당만)


def own_system(user: dict, sys) -> bool:
    return str(sys or "").strip() in COMMON_SYS or owns(user.get("subsystem"), sys)


def link_ids(text) -> list:
    return [re.sub(r"(.)(FS|SS|FF)([+-]\d+)?$", r"\1", x, flags=re.I) for x in re.split(r"[,;\s]+", str(text or "")) if x]   # "1.2SS+3" → 1.2


def row_visible(key: str, row, user: dict) -> bool:
    if not isinstance(row, dict):
        return True
    if key == "dependencyData":
        return own_system(user, row.get("system")) or any(owns(user.get("subsystem"), s) for s in (row.get("systems") or []))
    if key == "meetingsData":
        return (own_system(user, row.get("system")) or is_me(row.get("host"), user)
                or any(isinstance(a, dict) and is_me(a.get("owner"), user) for a in (row.get("actionItems") or [])))
    if key == "weeklyReportsData":
        return row.get("scope") == "SYS" and owns(user.get("subsystem"), row.get("scopeValue", ""))
    return own_system(user, row.get("system"))


def scope_view(key: str, rows, revs, user: dict, cfg: dict, deps=None) -> tuple:
    """보는 범위로 거른 (rows, revs) — 걸러지지 않는 사용자 · 자료는 그대로
    화면 JS 서버(SimpleL)의 ServerRules.scopeView 와 같은 규칙. 켜고 끔은 권한 표 editions.viewScope"""
    if not EDITION.get("viewScope") or key not in VIEW_KEYS or not isinstance(rows, list) or sees_all(user, cfg):
        return rows, revs
    kept = [r for r in rows if row_visible(key, r, user)]
    parts = set(split_parts(key, kept).keys())
    out_revs = {p: v for p, v in (revs or {}).items() if p in parts}
    if key == "wbsData":
        mine_ids = {str(r.get("id")) for r in kept if isinstance(r, dict)}
        want, want_u = set(), set()

        def link(ids, uids) -> None:   # 고유 키로 — 번호는 다른 PL 이 줄을 끼우면 바뀜
            if isinstance(uids, list) and uids:
                want_u.update(str(u) for u in uids)
            else:
                want.update(link_ids(ids))
        for r in kept:
            if isinstance(r, dict):
                link(r.get("pred"), r.get("predUids"))
        for d in deps or []:
            if isinstance(d, dict) and row_visible("dependencyData", d, user):
                link(d.get("tasks"), d.get("taskUids"))
        refs = []
        for r in rows:
            if not isinstance(r, dict) or str(r.get("id")) in mine_ids:
                continue
            if to_int(r.get("level")) == 1 or str(r.get("id")) in want or (r.get("_uid") and str(r["_uid"]) in want_u):
                refs.append(dict({f: r[f] for f in REF_FIELDS if f in r}, _ref=True))
            else:   # 「프로젝트 전체 공정률」을 기준일로 다시 계산할 숫자만 (이름 · 담당자 없이)
                refs.append(dict({f: r[f] for f in REF_LITE if f in r}, _ref=True, _refLite=True))
        kept = kept + refs
    return kept, out_revs


def upper_changed(rows_in, rows_db, level, check_weight) -> bool:
    """상위 레벨(1 ~ level) 행의 추가 · 삭제 · 이름 (수동 가중치면 가중치) 변경이 있는가 — 일정은 하위에서 계산되어 보지 않음"""
    def pick(rows):
        out = {}
        for r in rows or []:
            if isinstance(r, dict) and not r.get("_ref") and 1 <= to_int(r.get("level")) <= level:
                # WBS 번호로 맞춤 — _uid 는 화면이 붙이는 값이라 예전에 저장된 행(엑셀 · 초기 자료)에는 없을 수 있음
                out[str(r.get("id"))] = (str(r.get("name") or ""), float(r.get("weight") or 0) if check_weight else 0)
        return out
    return pick(rows_in) != pick(rows_db)


def mask_name(name):
    """성명 가림: 첫 낱말의 처음 · 끝 글자만 (화면 RowRules.maskName 과 같음)"""
    s = str(name or "")
    w, sep, rest = s.partition(" ")
    m = w if len(w) <= 1 else (w[0] + "*" if len(w) == 2 else w[0] + "*" * (len(w) - 2) + w[-1])
    return m + sep + rest


def staff_open(row):
    """투입 인력에서 아직 사람이 정해지지 않은 자리 (화면 RowRules.staffOpen 과 같음)"""
    return str(row.get("empNo") or "").strip().upper() in ("", "TBD") and re.match(r"\s*($|tbd|미정)", str(row.get("name") or ""), re.I) is not None


def staff_view(user):
    s, role = PERM.get("staffing") or {}, user.get("role")
    if role in s.get("full", []):
        return "full"
    if role in s.get("maskedIfAll", []) and owns_all(user.get("subsystem")):
        return "masked"
    return ""


def own_rows(key: str, value, revs, user: dict, pid: str = DEFAULT_PROJECT) -> tuple:
    """개인 데이터(todosData)는 본인 항목과 그 버전 정보만 돌려줌
    사용자 목록은 이 프로젝트의 사용자(관리자 + 참여자)만"""
    # 투입 인력: PM · PMO 전체(실명) · 경영진(조회 + 담당 전체) 요약(성명 가림) · 그 밖은 보지 않음
    if key == "staffingData" and user:
        view = staff_view(user)
        if view == "full":
            return value, revs
        if view == "masked":
            return [r if staff_open(r) else dict(r, name=mask_name(r.get("name")), empNo="***") for r in value or [] if isinstance(r, dict)], revs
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

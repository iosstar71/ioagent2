# -*- coding: utf-8 -*-
"""승인 공통 — 화면과 같은 정의 표(static/js/core/approvals.js 의 APPROVAL-JSON)와 같은 규칙 (화면 Approvals)
같은 결과인지는 공통 시험 사례(tools/tests/fixtures/shared_rules_cases.json)로 확인"""
from __future__ import annotations

import json
from typing import Any, Callable

from .settings import shared_json

APPROVALS = shared_json("approvals.js", "APPROVAL-JSON")
ROLES = {"PM": ["PM"], "PMO": ["PMO"], "ANY": ["PM", "PMO"]}


def mode(cfg: dict) -> str:
    """승인 방식 — 예전 자료는 「PM 단독 기준선 확정」(baselinePmSolo) 체크로 읽음"""
    m = (cfg or {}).get("approvalMode")
    return str(m) if m in APPROVALS["modes"] else ("off" if (cfg or {}).get("baselinePmSolo") else "pmo")


def approvers(kind: str, cfg: dict, roles: list | None) -> list:
    """승인할 역할 — 승인 없음 · 그 역할의 멤버가 프로젝트에 없으면 [] (바로 확정)"""
    who = APPROVALS["modes"][mode(cfg)].get(kind)
    return [r for r in ROLES[who] if r in (roles or [])] if who else []


def needs(kind: str, cfg: dict, roles: list, role: str) -> bool:
    a = approvers(kind, cfg, roles)
    return bool(a) and role not in a


def can_decide(kind: str, cfg: dict, roles: list, role: str) -> bool:
    return role in (approvers(kind, cfg, roles) or ["PM", "SYS_ADMIN"])


def status(kind: str, item: Any) -> str:
    k = APPROVALS["kinds"][kind]
    return (item or {}).get(k["field"]) or k["plain"]


def items(kind: str, value: Any) -> list:
    k = APPROVALS["kinds"][kind]
    v = (value or {}).get(k["list"]) if k.get("list") else value
    return [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []


def waiting(kind: str, value: Any) -> list:
    k = APPROVALS["kinds"][kind]
    return [x for x in items(kind, value) if x.get(k["field"]) == k["wait"]]


def moves(kind: str, decider: bool) -> list:
    k = APPROVALS["kinds"][kind]
    return [(k["wait"], k["off"])] + ([(k["wait"], k["ok"]), (k["wait"], k["no"])] if decider else [])


def _move(kind: str, before: Any, after: Any, decider: bool) -> bool:
    return (status(kind, before), status(kind, after)) in moves(kind, decider)


def same_json(left: Any, right: Any) -> bool:
    return json.dumps(left, sort_keys=True) == json.dumps(right, sort_keys=True)


def changed_keys(left: Any, right: Any) -> list:
    return [f for f in set(left) | set(right) if not same_json(left.get(f), right.get(f))]


def gate(kind: str, cfg: dict, roles: list, role: str, incoming: Any, stored: Any) -> str:
    """자료를 고칠 수 있는 사람(PM)의 저장: 승인 없이 승인된 값이 되는 바꾸기를 막음. "" = 통과"""
    k = APPROVALS["kinds"][kind]
    need, decider = needs(kind, cfg, roles, role), can_decide(kind, cfg, roles, role)
    inc, old = items(kind, incoming), items(kind, stored)
    by_key = {str(x.get(k["match"])): x for x in old}
    if need and any(not any(str(y.get(k["match"])) == str(x.get(k["match"])) for y in inc) for x in old):
        return "remove"
    for x in inc:
        b, s1 = by_key.get(str(x.get(k["match"]))), status(kind, x)
        if b is None:
            if need and s1 != k["wait"]:   # 필요 없는 사람은 그대로 (파일 · 복원에 대기 건이 들어 있을 수 있음)
                return "new"
            continue
        if status(kind, b) != s1 and not _move(kind, b, x, decider):
            return "status"
        if need and status(kind, b) != k["wait"] and changed_keys(b, x):   # 승인된 뒤 날짜 · 사유 · 가중치만 바꾸면 승인받은 것과 달라짐
            return "edit"
    return ""


def decision_only(kind: str, cfg: dict, roles: list, role: str, incoming: Any, stored: Any) -> bool:
    """자료를 고칠 권한이 없는 승인자(PMO)의 저장: 승인 · 반려와 그 기록 칸만 바뀌었나"""
    if not can_decide(kind, cfg, roles, role):
        return False
    k = APPROVALS["kinds"][kind]
    a, b = items(kind, incoming), items(kind, stored)
    if len(a) != len(b) or same_json(a, b):
        return False
    keep = {k["field"], *k["stamp"]}
    return all(
        same_json(x, y)
        or (_move(kind, y, x, True) and status(kind, x) != k["off"] and all(f in keep for f in changed_keys(x, y)))
        for x, y in zip(a, b)
    )


def keep_marks(
    kind: str, cfg: dict, roles: list, role: str, manage: bool, incoming: Any, stored_part: Any, stored_all: Any
) -> tuple:
    """승인이 필요한 사람의 저장: 이미 결정된 대상(기준선)이 행에 적어 둔 값은 저장본 그대로 둠 → (행 목록, 되돌린 행 수) — 화면 Approvals.keepMarks 와 같음"""
    k = APPROVALS["kinds"][kind]
    nos = [str(x.get(k["match"])) for x in items(kind, cfg) if not manage or status(kind, x) != k["wait"]]
    if not isinstance(incoming, list) or not nos or not needs(kind, cfg, roles, role):
        return incoming, 0

    def rows_of(value: Any) -> list:
        return [r for r in value if isinstance(r, dict)] if isinstance(value, list) else []

    def marks_in(row: dict, name: str) -> dict:
        v = row.get(name)
        return v if isinstance(v, dict) else {}

    here = {r.get("_uid") for r in rows_of(incoming) if r.get("_uid")}
    by_uid = {r["_uid"]: r for r in rows_of(stored_all) if r.get("_uid")}
    by_id = {str(r.get("id")): r for r in rows_of(stored_part) if r.get("_uid") not in here}
    out, n = [], 0
    for r in incoming:
        if not isinstance(r, dict):
            out.append(r)
            continue
        was = by_uid.get(r.get("_uid")) or by_id.get(str(r.get("id"))) or {}
        fixed = r
        for f in k["marks"]["fields"]:
            now, old = marks_in(r, f), marks_in(was, f)
            bad = [no for no in nos if not same_json(now.get(no), old.get(no))]
            if not bad:
                continue
            v = {no: x for no, x in now.items() if no not in bad}
            v.update({no: old[no] for no in bad if no in old})
            fixed = dict(fixed)
            if v:
                fixed[f] = v
            else:
                fixed.pop(f, None)
        n += fixed is not r
        out.append(fixed)
    return out, n


def marks_of(key: str) -> list:
    return [n for n, k in APPROVALS["kinds"].items() if (k.get("marks") or {}).get("key") == key]


def kinds_of(key: str) -> list:
    return [n for n, k in APPROVALS["kinds"].items() if k["key"] == key]


def with_list(kind: str, stored: Any, incoming: Any) -> Any:
    k = APPROVALS["kinds"][kind]
    return dict(stored or {}, **{k["list"]: incoming.get(k["list"])}) if k.get("list") else incoming


def member_roles(users: list, pid: str, normalize: Callable) -> list:
    """프로젝트 멤버의 역할 목록 (승인할 역할이 프로젝트에 있는지)"""
    out = []
    for u in users or []:
        a = ((u or {}).get("projectRoles") or {}).get(pid) if isinstance((u or {}).get("projectRoles"), dict) else None
        if isinstance(a, dict):
            out.append(normalize(a.get("role")))
    return out

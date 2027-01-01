# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 저장할 때 서버가 붙이는 값 (등록자 · 최종 수정 · 실적 입력자) — 화면 쪽 ServerRules.stamp 와 같은 규칙"""
from __future__ import annotations

import re
from typing import Any, Callable

from .settings import DATASETS, dataset_keys
from .permission import PERM, link_ids

ACTUAL_FIELDS = tuple(PERM["actualFields"])   # 권한 표 한 곳 (화면 ServerRules 와 같음)
STAMP_KEYS = set(dataset_keys("stamp"))
REG_KEYS = set(dataset_keys("reg"))   # 새 행의 등록자(regBy) — 정의: static/js/core/datasets.js


def same_rows(left: Any, right: Any) -> bool:
    if isinstance(left, list) and isinstance(right, list):
        k = lambda r: str(r.get("_uid") or r.get("id")) if isinstance(r, dict) else ""  # noqa: E731
        return sorted(left, key=k) == sorted(right, key=k)
    return left == right


def _prev_row(rows: Any, stored: Any) -> Callable:
    """저장본의 같은 행: 고유 키(_uid) 먼저, 없으면 번호 — WBS 번호는 줄을 끼우면 밀리므로 번호만 보면 다른 Task 와 비교됨
    (번호가 같아도 그 저장본 행이 다른 자리에 살아 있으면 다른 행). 화면 ServerRules._prevRow 와 같은 규칙"""
    stored = [r for r in stored if isinstance(r, dict)]
    by_u, by_i = {str(r["_uid"]): r for r in stored if r.get("_uid")}, {str(r.get("id")): r for r in stored}
    alive = {str(r["_uid"]) for r in rows if isinstance(r, dict) and r.get("_uid")}

    def find(row: dict) -> dict | None:
        u = by_u.get(str(row["_uid"])) if row.get("_uid") else None
        if u is not None:
            return u
        i = by_i.get(str(row.get("id")))
        return i if i is not None and not (i.get("_uid") and str(i["_uid"]) in alive) else None
    return find


# 프로그램이 채우는 연결 키 · 실적 확정 표시 — 자료를 고친 것이 아님 (화면 ServerRules.AUTO)
AUTO_LINK_KEYS = {"reqUid", "predUids", "taskUids", "sourceUid", "confirmAt", "confirmBy"}
# Task 를 번호로 적는 칸 · 그 고유 키 (화면 ServerRules.LINKS)
LINKS = {
    "wbsData": ("pred", "predUids"),
    "dependencyData": ("tasks", "taskUids"),
    "communicationsData": ("taskId", "taskUids"),
}


def _same_link(left: Any, right: Any, link: tuple | None) -> bool:
    """번호가 밀려 글자만 바뀐 연결은 같은 것: 두 쪽 모두 고유 키가 있으면 키 + 관계 종류 · 여유일로, 없으면 글자로 견줌 (화면 ServerRules._sameLink)"""
    if not link:
        return True

    def parts(row: dict) -> list:
        return [x for x in re.split(r"[,;\s]+", str(row.get(link[0]) or "")) if x]

    def keyed(row: dict) -> bool:
        return isinstance(row.get(link[1]), list) and len(row[link[1]]) == len(parts(row))
    by_key = keyed(left) and keyed(right)

    def sig(row: dict) -> list:
        ids = link_ids(row.get(link[0]))
        return [str(row[link[1]][i]) + p[len(ids[i]):] if by_key else p for i, p in enumerate(parts(row))]
    return sig(left) == sig(right)


def _stamp_row(key: str, by: tuple, row: dict, prev: Any, skip: set, link: tuple | None) -> None:
    """행 하나 — by = (저장하는 사람, 저장 시각), prev = 저장된 같은 행 (없으면 새 행)"""
    user, at = by
    name = str(user.get("name") or "")
    if prev is None:
        if not row.get("regBy") and key in REG_KEYS:
            row["regBy"] = user["empNo"]
    elif prev.get("regBy") and row.get("regBy") != prev.get("regBy"):
        row["regBy"] = prev["regBy"]   # 등록자는 바꿀 수 없음
    if key == "wbsData" and prev is not None and any(row.get(f) != prev.get(f) for f in ACTUAL_FIELDS):
        row["aBy"], row["aAt"] = name, at
    # 최종 수정한 사람 · 시각 — 누가 고치든 (화면의 값보다 서버 값이 우선)
    if key in STAMP_KEYS and (
        prev is None
        or any(row.get(f) != prev.get(f) for f in set(row) | set(prev) if not str(f).startswith("_") and f not in skip)
        or not _same_link(row, prev, link)
    ):
        row["_upd"], row["_updBy"] = at, name or user["empNo"]
        return
    for f in ("_upd", "_updBy") if prev is not None else ():
        if f in prev:
            row[f] = prev[f]
        else:
            row.pop(f, None)


def self_stamp(key: str, user: dict, incoming: Any, stored: Any, at: str) -> Any:
    """저장 때 서버가 붙이는 값: 새 행의 등록자(regBy) · WBS 실적을 바꾼 사람 · 시각(aBy · aAt) · 최종 수정(_upd · _updBy)
    SimpleL 의 JS 서버도 같은 규칙 (static/js/core/server-rules.js ServerRules.stamp)"""
    if not isinstance(incoming, (list, dict)):
        return incoming
    rows = incoming if isinstance(incoming, list) else [incoming]
    prev_of = _prev_row(rows, stored if isinstance(stored, list) else [stored] if isinstance(stored, dict) else [])
    link = LINKS.get(key)
    # 계산 값 · 연결 키 · 다시 매긴 WBS 번호는 고친 것이 아님
    skip = (
        set(DATASETS[key].get("volatile") or [])
        | AUTO_LINK_KEYS
        | ({"id"} if key == "wbsData" else set())
        | ({link[0]} if link else set())
    )
    for row in rows:
        if isinstance(row, dict):
            _stamp_row(key, (user, at), row, prev_of(row), skip, link)
    return incoming

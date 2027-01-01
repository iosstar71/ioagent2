# -*- coding: utf-8 -*-
"""주별 실적 — WBS 를 저장할 때 그 주의 실적을 actualsData 에 남김 (화면 static/js/common/calc/week-actual.js 와 같은 규칙)

  행 하나 = 서브시스템 × 주: {id, system, week: 그 주의 마지막 날, v: {Task 고유 키: 실적%}, confirmAt, confirmBy, base}
  v 는 그 주에 바뀐 Task 만 — 어느 주의 값 = 그 주까지의 마지막 기록. base = 기록을 시작한 주(그때의 실적 모두)
  confirmAt · confirmBy = 그 주까지의 실적을 확정한 시각 · 사람 — 마지막으로 확정한 주까지가 모두 확정이고 그 실적은 잠김 (취소한 뒤에만 고침)
"""
from __future__ import annotations

import datetime
from typing import Any

from .common import to_float

DAY = "%Y-%m-%d"


def num(value: Any) -> int | float:
    """실적% — JSON 에 적는 모양까지 화면과 같게 (45.0 → 45)"""
    number = to_float(value)
    return int(number) if float(number).is_integer() else number


def week_end(day: datetime.date, start_day: int) -> str:
    """그날이 든 주의 마지막 날 (start_day: 0 일요일 ~ 6 토요일 — 화면 DayUtil.weekStart 와 같음)"""
    back = ((day.weekday() + 1) % 7 - start_day + 7) % 7
    return (day + datetime.timedelta(days=6 - back)).strftime(DAY)


def row_of(rows: list, system: str, week: str) -> dict | None:
    """그 주의 행 (주 시작 요일을 바꾼 뒤에도 — 그 7일 안의 기록)"""
    first = (datetime.datetime.strptime(week, DAY) - datetime.timedelta(days=6)).strftime(DAY)
    return next((r for r in rows if isinstance(r, dict) and str(r.get("system") or "") == system
                 and first <= str(r.get("week") or "") <= week), None)


def shape_ok(row: dict) -> bool:
    """저장해도 되는 모양인가 — 주는 날짜(YYYY-MM-DD), v 는 묶음. 틀린 행이 남으면 그 뒤의 저장이 모두 멈춤"""
    try:
        datetime.datetime.strptime(row.get("week") or "", DAY)
    except (TypeError, ValueError):
        return False
    return isinstance(row.get("v") or {}, dict)


def starts(rows: list) -> dict:
    """서브시스템 → 기록을 시작한 주"""
    out: dict = {}
    for row in rows:
        if isinstance(row, dict) and row.get("base") and row.get("week"):
            system = str(row.get("system") or "")
            out[system] = min(out.get(system) or row["week"], row["week"])
    return out


def index_of(rows: list) -> dict:
    """Task 고유 키 → [(주, 실적%)] (주 순서)"""
    out: dict = {}
    kept = [r for r in rows if isinstance(r, dict) and isinstance(r.get("v"), dict) and r.get("week")]
    for row in sorted(kept, key=lambda r: str(r["week"])):
        for uid, value in row["v"].items():
            out.setdefault(uid, []).append((str(row["week"]), num(value)))
    return out


def value_at(index: dict, chain: list, week: str) -> int | float:
    """그 주까지의 마지막 값 — 자기 기록이 없으면 가장 가까운 위 Task(나누기 전 Task)의 기록, 그것도 없으면 0"""
    for uid in chain:
        known = [value for at, value in index.get(uid, []) if at <= week]
        if known:
            return known[-1]
    return 0


def task_key(task: dict) -> str:
    return str(task.get("_uid") or task.get("id") or "")


def leaves(tasks: list) -> list:
    """최하위 Task 와 그 위 Task 의 키 → [(Task, [키, 위 Task 키 …])]"""
    by_id = {str(t.get("id") or ""): t for t in tasks}
    parents = {tid.rpartition(".")[0] for tid in by_id}
    out = []
    for task in tasks:   # 번호가 겹치는 줄도 빠뜨리지 않게 줄마다
        tid = str(task.get("id") or "")
        if tid in parents and tid:
            continue
        chain, up = [task_key(task)], tid.rpartition(".")[0]
        while up:
            if up in by_id:
                chain.append(task_key(by_id[up]))
            up = up.rpartition(".")[0]
        out.append((task, chain))
    return out


ACTUAL = ("aProg", "aStart", "aEnd")


def through(rows: Any) -> str:
    """마지막으로 확정한 주 (없으면 "") — rows 는 서브시스템 하나의 기록"""
    return max((str(r.get("week") or "") for r in rows or [] if isinstance(r, dict) and r.get("confirmAt")), default="")


def covers(last: str, week: str) -> bool:
    """그 주(마지막 날)가 확정되었나 (주 시작 요일을 바꾼 뒤에도 — 그 7일 안)"""
    return bool(last) and last > (datetime.datetime.strptime(week, DAY) - datetime.timedelta(days=7)).strftime(DAY)


def _actual(task: dict) -> tuple:
    return num(task.get("aProg")), str(task.get("aStart") or ""), str(task.get("aEnd") or "")


def _wanted(task: dict, chain: list, stored: tuple, index: dict, week: str) -> dict:
    """확정한 주에 이 최하위 Task 가 가져야 할 실적 · 실제 일자 — stored = (저장본의 최하위 Task, 저장본의 모든 Task)"""
    leaf, was = stored
    own = leaf.get(chain[0])
    if own is not None:
        return {f: own[f] for f in ACTUAL if f in own}
    value = value_at(index, chain, week)
    near = next((key for key in chain if key in was), None)
    source: dict = {}   # 실제 일자: 저장본엔 없고 기록만 있는 Task(지웠다 되살린 것)는 자기 것, 나눈 Task 는 나누기 전 것
    if value and chain[0] not in was and chain[0] in index:
        source = task
    elif near is not None and (value or near in leaf):
        source = was[near]
    end = (source.get("aEnd") or "") if value >= 100 else ""
    return {"aProg": value, "aStart": source.get("aStart") or "", "aEnd": end}


def keep(rows: list, prev: Any, recs: Any, week: str) -> tuple:
    """이번 주를 확정한 서브시스템의 저장: 최하위 Task 의 실적 · 실제 일자를 확정한 것으로 → (행 목록, 사람이 적었다가 되돌린 건수). 계획 · 구조는 보지 않음
    prev · recs = 모든 서브시스템의 저장본 · 기록 (다른 서브시스템에서 옮겨 온 Task 도 저장본 그대로)
    확정할 때 있던 Task = 저장본 그대로. 그 뒤에 더한 Task = 기록의 값 (나눈 Task 는 원래 Task 의 실적, 새 Task 는 0) — 화면 WeekActual.changed 와 같음"""
    old = [r for r in prev or [] if isinstance(r, dict)]
    groups: dict = {}
    for task in old:
        groups.setdefault(str(task.get("system") or ""), []).append(task)
    stored = {task_key(t): t for g in groups.values() for t, _ in leaves(g)}, {task_key(t): t for t in old}
    index, back, count = index_of(recs), {}, 0
    for task, chain in leaves([r for r in rows if isinstance(r, dict)]):
        want = _wanted(task, chain, stored, index, week)
        if _actual(task) != _actual(want):
            back[id(task)] = want
            count += chain[0] in stored[0] or _actual(task) != (0, "", "")
    return [
        {**{f: v for f, v in t.items() if f not in ACTUAL}, **back[id(t)]} if id(t) in back else t for t in rows
    ], count


def guard(rows: list, prev: Any, stamp: tuple) -> list:
    """기록을 저장할 때: 앞뒤로 모두 확정인 주는 저장본 그대로(확정 취소를 먼저), 새로 확정한 행에는 서버가 시각 · 이름을 적음"""
    stored = [r for r in prev or [] if isinstance(r, dict)]
    till, old = min(through(stored), through(rows)), {r.get("id"): r for r in stored}
    out = [r for r in stored if str(r.get("week")) <= till]
    for row in rows:
        if str(row.get("week")) <= till:
            continue
        if row.get("base") and row.get("id") not in old:
            row = {**row, "base": stamp[0]}
        if row.get("confirmAt"):
            was = old.get(row.get("id")) or {}
            at, by = (was["confirmAt"], was.get("confirmBy")) if was.get("confirmAt") else stamp
            row = {**row, "confirmAt": at, "confirmBy": by}
        out.append(row)
    return out


def _changes(tasks: list, index: dict, first: bool, week: str) -> dict:
    """한 서브시스템 → 적을 값 {키: 실적%}"""
    values: dict = {}
    for task, chain in leaves(tasks):
        now = num(task.get("aProg"))
        if now != (0 if first else value_at(index, chain, week)):
            values[chain[0]] = now
    return values


def record(wbs: Any, rows: Any, systems: list, week: str, stamp: tuple) -> tuple:
    """저장할 때 이번 주 기록: 지금 실적이 기록의 마지막 값과 다른 Task 만 → (행 목록, 바뀐 서브시스템). stamp = (시각, 이름)"""
    out = list(rows or [])
    begun, index = starts(out), index_of(out)
    parts = []
    for system in systems:
        tasks = [t for t in wbs or [] if isinstance(t, dict) and str(t.get("system") or "") == system]
        if not tasks:
            continue
        first = system not in begun
        values = _changes(tasks, index, first, week)
        if not (values or first):
            continue
        old = row_of(out, system, week)
        row = {"id": f"WA-{week}-{system}", "system": system, "week": week, **(old or {})}
        row["v"] = {**(row.get("v") or {}), **values}
        if first:
            row["base"] = stamp[0]
        elif row.get("base") is True:   # 0.12.1 전의 기록: 지금까지가 첫 기록
            row["base"] = row.get("_upd") or stamp[0]
        # 이번 저장 전에 확정한 주: 잠긴 값 그대로이고 옮긴 Task 가 이어 쓰던 값을 적을 뿐이라 「바뀐 실적」이 아님
        if (old or {}).get("confirmAt") in (None, "", stamp[0]):
            row["_upd"], row["_updBy"] = stamp
        if old is None:
            out.append(row)
        else:
            out[out.index(old)] = row
        parts.append(system)
    return out, parts

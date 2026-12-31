# -*- coding: utf-8 -*-
"""주별 실적 — WBS 를 저장할 때 그 주의 실적을 actualsData 에 남김 (화면 static/js/common/calc/week-actual.js 와 같은 규칙)

  행 하나 = 서브시스템 × 주: {id, system, week: 그 주의 마지막 날, v: {Task 고유 키: 실적%}, done, base}
  v 는 그 주에 바뀐 Task 만 — 어느 주의 값 = 그 주까지의 마지막 기록. done = 그 주에 등록함, base = 기록을 시작한 주(그때의 실적 모두)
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
    for tid, task in by_id.items():
        if tid in parents and tid:
            continue
        chain, up = [task_key(task)], tid.rpartition(".")[0]
        while up:
            if up in by_id:
                chain.append(task_key(by_id[up]))
            up = up.rpartition(".")[0]
        out.append((task, chain))
    return out


def _changes(tasks: list, before: dict, index: dict, first: bool, week: str) -> tuple:
    """한 서브시스템 → (적을 값 {키: 실적%}, 실적을 등록했나)"""
    values: dict = {}
    done = False
    for task, chain in leaves(tasks):
        now, was = num(task.get("aProg")), before.get(chain[0])
        known = None if first else value_at(index, chain, week)
        if now != (known or 0):
            values[chain[0]] = now
        # 이미 기록된 값(나눈 Task 가 이어받은 값 · 지난 주 등록이 따라온 값)은 이번 주 등록이 아님
        if now != known and (now != 0 if was is None else was != now):
            done = True
    return values, done


def record(wbs: Any, prev: Any, rows: Any, systems: list, week: str, stamp: tuple) -> tuple:
    """저장할 때 이번 주 기록: 지금 실적이 기록의 마지막 값과 다른 Task 만 → (행 목록, 바뀐 서브시스템). stamp = (시각, 이름)"""
    out = list(rows or [])
    begun, index = starts(out), index_of(out)
    before = {task_key(t): num(t.get("aProg")) for t in prev or [] if isinstance(t, dict)}
    parts = []
    for system in systems:
        tasks = [t for t in wbs or [] if isinstance(t, dict) and str(t.get("system") or "") == system]
        if not tasks:
            continue
        first = system not in begun
        values, done = _changes(tasks, before, index, first, week)
        old = row_of(out, system, week)
        if not (values or first or (done and not (old or {}).get("done"))):
            continue
        row = {"id": f"WA-{week}-{system}", "system": system, "week": week, **(old or {})}
        row["v"] = {**(row.get("v") or {}), **values}
        row.update({name: True for name, on in (("base", first), ("done", done)) if on})
        row["_upd"], row["_updBy"] = stamp
        if old is None:
            out.append(row)
        else:
            out[out.index(old)] = row
        parts.append(system)
    return out, parts

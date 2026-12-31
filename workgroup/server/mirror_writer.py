# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 외부 조회용 관계형 표(미러) 쓰기"""
from __future__ import annotations

import json
from typing import Any, Iterable

from . import db
from .settings import DEFAULT_PROJECT
from .common import dkey, now_str, to_int
from .dataset_io import DatasetIo


def _txt(row: dict, field: str) -> Any:
    """빈 값(null)이 NOT NULL 칸 · 다음 저장을 막지 않게"""
    return "" if row.get(field) is None else row.get(field)


def _num(value: Any) -> float:
    return float(value or 0) if str(value or "0").replace(".", "", 1).replace("-", "", 1).isdigit() else 0.0


def _task_line(pid: str, seq: int, task: dict) -> tuple:
    return (
        pid,
        seq,
        _txt(task, "id"),
        to_int(task.get("level")) or 1,
        _txt(task, "system"),
        _txt(task, "name"),
        _num(task.get("weight")),
        _txt(task, "reqId"),
        _txt(task, "pStart"),
        _txt(task, "pEnd"),
        _txt(task, "aStart"),
        _txt(task, "aEnd"),
        _num(task.get("pProg")),
        _num(task.get("aProg")),
        _txt(task, "output"),
        _txt(task, "status"),
    )


def _deliverable_line(pid: str, seq: int, deliverable: dict) -> tuple:
    return (
        pid,
        seq,
        _txt(deliverable, "round"),
        _txt(deliverable, "system"),
        _txt(deliverable, "phase"),
        _txt(deliverable, "name"),
        _txt(deliverable, "dueDate"),
        _txt(deliverable, "doneDate"),
        _txt(deliverable, "status"),
        _txt(deliverable, "owner"),
        _txt(deliverable, "note"),
    )


def _req_line(pid: str, seq: int, req: dict) -> tuple:
    return (pid, _txt(req, "id"), _txt(req, "system"), _txt(req, "name"), _txt(req, "type"), _txt(req, "priority"),
            _txt(req, "accept"), _txt(req, "status"), seq)


def _voc_line(pid: str, seq: int, voc: dict) -> tuple:
    return (
        pid,
        _txt(voc, "id"),
        _txt(voc, "system"),
        _txt(voc, "priority"),
        _txt(voc, "title"),
        _txt(voc, "requester"),
        _txt(voc, "regDate"),
        _txt(voc, "dueDate"),
        _txt(voc, "status"),
        _txt(voc, "action"),
        seq,
    )


# 서브시스템으로 나눈 자료 → (표, 한 줄의 값)
BY_SYSTEM = {
    "wbsData": ("TB_WBS_TASK", _task_line),
    "deliverablesData": ("TB_WBS_DELIVERABLE", _deliverable_line),
    "reqMasterData": ("TB_WBS_REQ", _req_line),
    "vocData": ("TB_WBS_VOC", _voc_line),
}


class MirrorWriter:
    # ---- 외부 조회용 관계형 미러 테이블 (프로젝트별, PROJECT_ID 컬럼) ----
    @staticmethod
    def _rows(cur: db.Cursor, pid: str, key: str) -> list:
        return DatasetIo.read_dataset(cur, dkey(pid, key))[0] or []

    @classmethod
    def _write_config(cls, cur: db.Cursor, pid: str) -> None:
        cfg = DatasetIo.read_dataset(cur, dkey(pid, "projectConfig"))[0] or {}
        theme = DatasetIo.read_dataset(cur, "theme")[0] or "light"
        cur.execute("DELETE FROM TB_WBS_CONFIG WHERE PROJECT_ID = ?", (pid,))
        cur.execute(
            "INSERT INTO TB_WBS_CONFIG VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                pid,
                cfg.get("projectStartDate", ""),
                cfg.get("projectEndDate", ""),
                cfg.get("reportDate", ""),
                to_int(cfg.get("weekStartDay"), 5),
                theme,
                json.dumps(cfg.get("holidays", []), ensure_ascii=False),
                json.dumps(cls._rows(cur, pid, "standardDeliverablesMeta"), ensure_ascii=False),
                json.dumps(cfg, ensure_ascii=False),
                json.dumps(
                    DatasetIo.public_value("projectUsers", DatasetIo.read_dataset(cur, "projectUsers")[0] or []),
                    ensure_ascii=False,
                ),
                now_str(),
            ),
        )

    @classmethod
    def _write_subsystems(cls, cur: db.Cursor, pid: str) -> None:
        cur.execute("DELETE FROM TB_WBS_SUBSYSTEM WHERE PROJECT_ID = ?", (pid,))
        for i, s_ in enumerate(cls._rows(cur, pid, "subsystemsMeta")):
            code = s_.get("code") or s_.get("name") or f"SYS_{i + 1}"
            db.upsert(
                cur,
                "TB_WBS_SUBSYSTEM",
                {
                    "PROJECT_ID": pid,
                    "SUBSYSTEM_CODE": code,
                    "SUBSYSTEM_NAME": s_.get("name") or code,
                    "DOMAIN_NAME": s_.get("domain", ""),
                    "PROJ_TYPE": s_.get("type", "SDLC"),
                    "SDLC_CODE": s_.get("sdlcCode", ""),
                    "WEIGHT": _num(s_.get("weight")),
                    "PM_NAME": s_.get("pm", ""),
                    "DESCRIPTION": s_.get("desc", ""),
                    "SORT_ORDER": i,
                },
                ["PROJECT_ID", "SUBSYSTEM_CODE"],
            )

    @staticmethod
    def _write_by_system(cur: db.Cursor, pid: str, key: str, only: Iterable | None) -> None:
        """서브시스템으로 나눈 표 — 저장한 파티션(서브시스템)만 지우고 다시 넣음. 순서 번호 = 파티션 순서 × 100000 + 그 안 순서"""
        table, values = BY_SYSTEM[key]
        groups = DatasetIo.part_rows(cur, dkey(pid, key), only)
        if only is None:
            cur.execute(f"DELETE FROM {table} WHERE PROJECT_ID = ?", (pid,))
        for p in only or ():
            cur.execute(f"DELETE FROM {table} WHERE PROJECT_ID = ? AND SUBSYSTEM_NAME = ?", (pid, p))
        for ordn, _p, rows in groups:
            for i, row in enumerate(rows or [], 1):
                if isinstance(row, dict):
                    line = values(pid, ordn * 100000 + i, row)
                    cur.execute(f"INSERT INTO {table} VALUES ({', '.join('?' * len(line))})", line)

    @classmethod
    def _write_notices(cls, cur: db.Cursor, pid: str) -> None:
        cur.execute("DELETE FROM TB_WBS_NOTICE WHERE PROJECT_ID = ?", (pid,))
        for n in cls._rows(cur, pid, "noticesData"):
            cur.execute(
                "INSERT INTO TB_WBS_NOTICE VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    pid,
                    str(n.get("id", "")),
                    n.get("title", ""),
                    n.get("content", ""),
                    n.get("author", ""),
                    n.get("authorEmpNo", ""),
                    n.get("date", ""),
                    n.get("priority", ""),
                    1 if n.get("isPinned") else 0,
                    int(_num(n.get("viewCount"))),
                ),
            )

    @classmethod
    def _write_communications(cls, cur: db.Cursor, pid: str) -> None:
        cur.execute("DELETE FROM TB_WBS_COMMUNICATION WHERE PROJECT_ID = ?", (pid,))
        for c in cls._rows(cur, pid, "communicationsData"):
            cur.execute(
                "INSERT INTO TB_WBS_COMMUNICATION VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    pid,
                    str(c.get("id", "")),
                    c.get("channel", ""),
                    str(c.get("taskId", "")),
                    c.get("author", ""),
                    c.get("authorEmpNo", ""),
                    c.get("role", ""),
                    c.get("content", ""),
                    c.get("date", ""),
                    json.dumps(c.get("replies", []), ensure_ascii=False),
                ),
            )

    @classmethod
    def write(cls, cur: db.Cursor, keys: Iterable[str], pid: str = DEFAULT_PROJECT, parts: dict | None = None) -> None:
        """외부 조회용 관계형 표. parts = {자료: 저장한 파티션} 이면 그 파티션 줄만 다시 씀 (없으면 통째로)"""
        keys = set(keys)
        if keys & {"projectUsers", "theme"}:   # 공통 데이터가 바뀌면 모든 프로젝트의 설정 표(사용자 목록 포함)를 갱신
            for (other,) in cur.execute("SELECT PROJECT_ID FROM TB_PROJECT").fetchall():
                if other != pid:
                    cls._write_config(cur, other)
            keys.add("projectConfig")
        if keys & {"projectConfig", "standardDeliverablesMeta"}:
            cls._write_config(cur, pid)
        if "subsystemsMeta" in keys:
            cls._write_subsystems(cur, pid)
        for key in BY_SYSTEM:
            if key in keys:
                cls._write_by_system(cur, pid, key, (parts or {}).get(key))
        if "noticesData" in keys:
            cls._write_notices(cur, pid)
        if "communicationsData" in keys:
            cls._write_communications(cur, pid)

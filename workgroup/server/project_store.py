# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 프로젝트 목록 · 만들기 · 바꾸기 · 지우기"""
from __future__ import annotations

import json
import time
import uuid
from typing import Iterable

from . import approvals, db
from .settings import DATASETS, DB_LOCK, DEFAULT_PROJECT, READ_NO_LOCK, WHOLE
from .common import AuthError, dkey, fit, now_str
from .permission import is_sys_admin, split_parts
from .dataset_io import DatasetIo
from .mirror_writer import MirrorWriter


class ProjectStore:
    # ---- 프로젝트 목록 / 생성 / 수정 / 삭제 ----
    @staticmethod
    def project_row(row: tuple) -> dict:
        return {
            "id": row[0],
            "name": row[1] or row[0],
            "status": row[2] or "ACTIVE",
            "restricted": bool(row[3]),
            "members": json.loads(row[4] or "[]"),
            "createdAt": row[5] or "",
            "createdBy": row[6] or "",
            "sort": row[7] or 0,
        }

    @classmethod
    def list_projects(cls) -> list:
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = db.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                rows = conn.execute(
                    "SELECT PROJECT_ID, PROJECT_NAME, STATUS, RESTRICTED, MEMBERS_JSON, CREATED_AT, CREATED_BY, "
                    "SORT_ORDER "
                    "FROM TB_PROJECT ORDER BY SORT_ORDER, CREATED_AT"
                ).fetchall()
            finally:
                conn.close()
        return [cls.project_row(r) for r in rows]

    @classmethod
    def get_project(cls, pid: str) -> dict | None:
        return next((p for p in cls.list_projects() if p["id"] == pid), None)

    @staticmethod
    def new_project_id(used: Iterable[str]) -> str:
        """내부 번호: 다시 쓰지 않고 다른 PC · 서버에서 만든 것과도 겹치지 않음 (화면 ProjectContext.newId 와 같은 꼴).
        사람이 보고 바꾸는 번호는 약칭(projectConfig.fileCode) — 내부 번호는 저장 열쇠라 바꾸지 않음"""
        while True:
            pid = f"PRJ_{format(int(time.time() * 1000), 'X')}_{uuid.uuid4().hex[:6].upper()}"
            if pid not in used:
                return pid

    @classmethod
    def project_codes(cls, pids: list) -> dict:
        """{프로젝트: 약칭} — 프로젝트 목록 표시용"""
        with READ_NO_LOCK:
            conn = db.connect()
            conn.execute("BEGIN")
            try:
                cur = conn.cursor()
                return {
                    p: str((DatasetIo.read_view(cur, dkey(p, "projectConfig"))[0] or {}).get("fileCode") or "")
                    for p in pids
                }
            finally:
                conn.close()

    @classmethod
    def create_project(cls, user: dict, req: dict) -> dict:
        name = fit(req.get("name"), 100, "프로젝트 이름")
        if not name:
            raise AuthError("프로젝트 이름을 입력하세요.", 400)
        start = str(req.get("startDate") or "")[:10]
        end = str(req.get("endDate") or "")[:10]
        if not (len(start) == 10 and len(end) == 10 and start <= end):
            raise AuthError("프로젝트 시작일과 종료일을 확인하세요.", 400)
        copy_from = str(req.get("copyFrom") or "")
        with DB_LOCK:
            conn = db.connect()
            try:
                cur = conn.cursor()
                ids = [r[0] for r in cur.execute("SELECT PROJECT_ID FROM TB_PROJECT").fetchall()]
                pid = cls.new_project_id(ids)
                src_cfg: dict = {}
                src_subs: list = []
                src_std = None
                if copy_from and copy_from in ids:
                    src_cfg = DatasetIo.read_dataset(cur, dkey(copy_from, "projectConfig"))[0] or {}
                    src_subs = DatasetIo.read_dataset(cur, dkey(copy_from, "subsystemsMeta"))[0] or []
                    src_std = DatasetIo.read_dataset(cur, dkey(copy_from, "standardDeliverablesMeta"))[0]
                # 도메인 · 서브시스템 목록은 고를 때만 (화면 ProjectManager._template 과 같음)
                with_subs = bool(req.get("copySubsystems", True))
                drop = DATASETS["projectConfig"]["copyDrop"] + (
                    [] if with_subs else DATASETS["projectConfig"]["copySubs"]
                )
                cfg = {k: v for k, v in src_cfg.items() if k not in drop}
                cfg.update({"projectName": name, "projectStartDate": start, "projectEndDate": end, "reportDate": start,
                            # 화면 ProjectManager._template 과 같음
                            "approvalMode": approvals.mode(src_cfg) if src_cfg else approvals.APPROVALS["start"]})
                if req.get("code"):
                    cfg["fileCode"] = str(req["code"]).strip()[:20]
                # 소통 채널은 프로젝트별: 전체 + 이 프로젝트의 서브시스템
                subs_for_ch = src_subs if with_subs else []
                cfg["channels"] = ["전체"] + [
                    str(x.get("code") or x.get("name"))
                    for x in subs_for_ch
                    if isinstance(x, dict) and (x.get("code") or x.get("name"))
                ]
                data = {
                    "projectConfig": cfg,
                    "subsystemsMeta": subs_for_ch,
                    "wbsData": [],
                    "deliverablesData": [],
                    "reqMasterData": [],
                    "vocData": [],
                    "defectData": [],
                    "patchData": [],
                    "dependencyData": [],
                    "riskData": [],
                    "actualsData": [],
                    "historyData": [],
                    "staffingData": [],
                    "noticesData": [],
                    "communicationsData": [],
                    "meetingsData": [],
                    "weeklyReportsData": [],
                    "todosData": [],
                }
                if src_std is not None:
                    data["standardDeliverablesMeta"] = src_std
                for key, value in data.items():
                    DatasetIo.write_dataset(
                        cur,
                        dkey(pid, key),
                        value,
                        {p: {"rev": 1, "by": "create", "at": now_str()} for p in split_parts(key, value)},
                        user["empNo"],
                    )
                members = [user["empNo"]] if req.get("restricted") else []
                cur.execute(
                    "INSERT INTO TB_PROJECT VALUES (?, ?, 'ACTIVE', ?, ?, ?, ?, ?)",
                    (
                        pid,
                        name,
                        1 if req.get("restricted") else 0,
                        json.dumps(members),
                        now_str(),
                        user["empNo"],
                        len(ids),
                    ),
                )
                # 만든 사람이 관리자가 아니면 새 프로젝트의 PM 으로 지정
                if not is_sys_admin(user):
                    users, revs = DatasetIo.read_dataset(cur, "projectUsers")
                    me = next(
                        (u for u in users or [] if str(u.get("empNo", "")).lower() == user["empNo"].lower()), None
                    )
                    if me is not None:
                        me.setdefault("projectRoles", {})[pid] = {"role": "PM", "subsystem": "ALL"}
                        revs[me["empNo"]] = {
                            "rev": int((revs.get(me["empNo"]) or {}).get("rev", 0)) + 1,
                            "by": "create-project",
                            "at": now_str(),
                        }
                        DatasetIo.write_dataset(cur, "projectUsers", users, revs, user["empNo"])
                MirrorWriter.write(cur, DATASETS.keys(), pid)
                conn.commit()
            finally:
                conn.close()
        return cls.get_project(pid) or {}

    @classmethod
    def update_project(cls, pid: str, req: dict, is_admin: bool) -> dict:
        p = cls.get_project(pid)
        if not p:
            raise AuthError("프로젝트를 찾을 수 없습니다.", 404)
        name = fit(req.get("name"), 100, "프로젝트 이름") or p["name"]
        status = req.get("status") if req.get("status") in ("ACTIVE", "ARCHIVED") else p["status"]
        restricted = bool(req.get("restricted")) if "restricted" in req else p["restricted"]
        members = req["members"] if isinstance(req.get("members"), list) else p["members"]
        members = [str(m)[:30] for m in members][:500]
        if pid == DEFAULT_PROJECT:
            restricted, status = False, "ACTIVE"  # 기본 프로젝트는 항상 공개·사용 중
        if not is_admin and p["status"] == "ARCHIVED":
            raise AuthError("보관된 프로젝트는 읽기 전용입니다.", 403, "PROJECT_ARCHIVED")
        if status != p["status"] and not is_admin:
            raise AuthError("보관/복원은 관리자만 할 수 있습니다.", 403)
        with DB_LOCK:
            conn = db.connect()
            try:
                cur = conn.cursor()
                cur.execute(
                    "UPDATE TB_PROJECT SET PROJECT_NAME = ?, STATUS = ?, RESTRICTED = ?, MEMBERS_JSON = ? WHERE "
                    "PROJECT_ID = ?",
                    (name, status, 1 if restricted else 0, json.dumps(members, ensure_ascii=False), pid),
                )
                if name != p["name"]:
                    cfg, revs = DatasetIo.read_dataset(cur, dkey(pid, "projectConfig"))
                    if isinstance(cfg, dict):
                        cfg["projectName"] = name
                        revs[WHOLE] = {
                            "rev": int((revs.get(WHOLE) or {}).get("rev", 0)) + 1,
                            "by": "rename",
                            "at": now_str(),
                        }
                        DatasetIo.write_dataset(cur, dkey(pid, "projectConfig"), cfg, revs, "rename")
                conn.commit()
            finally:
                conn.close()
        return cls.get_project(pid) or {}

    @classmethod
    def delete_project(cls, pid: str) -> None:
        if pid == DEFAULT_PROJECT:
            raise AuthError("기본 프로젝트는 삭제할 수 없습니다.", 400)
        if not cls.get_project(pid):
            raise AuthError("프로젝트를 찾을 수 없습니다.", 404)
        with DB_LOCK:
            conn = db.connect()
            try:
                cur = conn.cursor()
                cur.execute("DELETE FROM TB_WBS_DATASET WHERE DATA_KEY LIKE ?", (pid + "::%",))
                cur.execute("DELETE FROM TB_WBS_BODY WHERE DATA_KEY LIKE ?", (pid + "::%",))
                cur.execute("DELETE FROM TB_WBS_PART WHERE DATA_KEY LIKE ?", (pid + "::%",))
                for t in (
                    "TB_WBS_CONFIG",
                    "TB_WBS_SUBSYSTEM",
                    "TB_WBS_TASK",
                    "TB_WBS_DELIVERABLE",
                    "TB_WBS_REQ",
                    "TB_WBS_VOC",
                    "TB_WBS_NOTICE",
                    "TB_WBS_COMMUNICATION",
                    "TB_WBS_CHAT",
                ):
                    cur.execute(f"DELETE FROM {t} WHERE PROJECT_ID = ?", (pid,))
                cur.execute("DELETE FROM TB_PROJECT WHERE PROJECT_ID = ?", (pid,))
                users, revs = DatasetIo.read_dataset(cur, "projectUsers")
                changed = False
                for u in users or []:
                    if isinstance(u.get("projectRoles"), dict) and pid in u["projectRoles"]:
                        u["projectRoles"].pop(pid)
                        key = u["empNo"]  # 판(rev)도 올림 — 화면이 가진 예전 판으로 덮어쓰지 않게
                        revs[key] = {
                            "rev": int((revs.get(key) or {}).get("rev", 0)) + 1,
                            "by": "delete-project",
                            "at": now_str(),
                        }
                        changed = True
                if changed:
                    DatasetIo.write_dataset(cur, "projectUsers", users, revs, "delete-project")
                conn.commit()
            finally:
                conn.close()

    @classmethod
    def get_subsystem_names(cls, pid: str = DEFAULT_PROJECT) -> list:
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = db.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                value, _ = DatasetIo.read_dataset(conn.cursor(), dkey(pid, "subsystemsMeta"))
                return [s.get("name") for s in (value or []) if isinstance(s, dict) and s.get("name")]
            finally:
                conn.close()

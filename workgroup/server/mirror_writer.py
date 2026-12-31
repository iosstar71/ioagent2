# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 외부 조회용 관계형 표(미러) 쓰기"""
import json

from . import db
from .settings import DEFAULT_PROJECT
from .common import dkey, now_str, to_int
from .dataset_io import DatasetIo


class MirrorWriter:
    # ---- 외부 조회용 관계형 미러 테이블 (프로젝트별, PROJECT_ID 컬럼) ----
    @classmethod
    def write(cls, cur, keys, pid: str = DEFAULT_PROJECT, parts=None) -> None:
        """외부 조회용 관계형 표. parts = {자료: 저장한 파티션} 이면 그 파티션 줄만 다시 씀 (없으면 통째로)"""
        keys = set(keys)
        if "projectUsers" in keys or "theme" in keys:
            # 공통 데이터가 바뀌면 모든 프로젝트의 설정 미러(사용자 목록 포함)를 갱신
            pids = [r[0] for r in cur.execute("SELECT PROJECT_ID FROM TB_PROJECT").fetchall()] or [pid]
            for other in pids:
                if other != pid:
                    cls.write(cur, {"projectConfig"}, other)
            keys.add("projectConfig")
        get = lambda k: (DatasetIo.read_dataset(cur, dkey(pid, k))[0] or [])  # noqa: E731
        txt = lambda r, f: "" if r.get(f) is None else r.get(f)  # noqa: E731 — 빈 값(null)이 NOT NULL 칸 · 다음 저장을 막지 않게
        num = lambda v: float(v or 0) if str(v or "0").replace(".", "", 1).replace("-", "", 1).isdigit() else 0.0  # noqa: E731
        if keys & {"projectConfig", "standardDeliverablesMeta"}:
            cfg = DatasetIo.read_dataset(cur, dkey(pid, "projectConfig"))[0] or {}
            theme = DatasetIo.read_dataset(cur, "theme")[0] or "light"
            cur.execute("DELETE FROM TB_WBS_CONFIG WHERE PROJECT_ID = ?", (pid,))
            cur.execute(
                "INSERT INTO TB_WBS_CONFIG VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (pid, cfg.get("projectStartDate", ""), cfg.get("projectEndDate", ""), cfg.get("reportDate", ""),
                 to_int(cfg.get("weekStartDay"), 5), theme, json.dumps(cfg.get("holidays", []), ensure_ascii=False),
                 json.dumps(get("standardDeliverablesMeta"), ensure_ascii=False), json.dumps(cfg, ensure_ascii=False),
                 json.dumps(DatasetIo.public_value("projectUsers", DatasetIo.read_dataset(cur, "projectUsers")[0] or []), ensure_ascii=False), now_str()),
            )
        if "subsystemsMeta" in keys:
            cur.execute("DELETE FROM TB_WBS_SUBSYSTEM WHERE PROJECT_ID = ?", (pid,))
            for i, s_ in enumerate(get("subsystemsMeta")):
                code = s_.get("code") or s_.get("name") or f"SYS_{i + 1}"
                db.upsert(cur, "TB_WBS_SUBSYSTEM", {"PROJECT_ID": pid, "SUBSYSTEM_CODE": code, "SUBSYSTEM_NAME": s_.get("name") or code,
                                                    "DOMAIN_NAME": s_.get("domain", ""), "PROJ_TYPE": s_.get("type", "SDLC"), "SDLC_CODE": s_.get("sdlcCode", ""),
                                                    "WEIGHT": num(s_.get("weight")), "PM_NAME": s_.get("pm", ""), "DESCRIPTION": s_.get("desc", ""), "SORT_ORDER": i},
                          ["PROJECT_ID", "SUBSYSTEM_CODE"])
        # 서브시스템으로 나눈 표 — 저장한 파티션(서브시스템)만 지우고 다시 넣음. 순서 번호 = 파티션 순서 × 100000 + 그 안 순서
        mirrors = {
            "wbsData": ("TB_WBS_TASK", lambda seq, t: "INSERT INTO TB_WBS_TASK VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        lambda seq, t: (pid, seq, txt(t, "id"), to_int(t.get("level")) or 1, txt(t, "system"), txt(t, "name"),
                                        num(t.get("weight")), txt(t, "reqId"), txt(t, "pStart"), txt(t, "pEnd"),
                                        txt(t, "aStart"), txt(t, "aEnd"), num(t.get("pProg")), num(t.get("aProg")), txt(t, "output"), txt(t, "status"))),
            "deliverablesData": ("TB_WBS_DELIVERABLE", lambda seq, d: "INSERT INTO TB_WBS_DELIVERABLE VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                                 lambda seq, d: (pid, seq, txt(d, "round"), txt(d, "system"), txt(d, "phase"), txt(d, "name"), txt(d, "dueDate"),
                                                 txt(d, "doneDate"), txt(d, "status"), txt(d, "owner"), txt(d, "note"))),
            "reqMasterData": ("TB_WBS_REQ", lambda seq, r: "INSERT INTO TB_WBS_REQ VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                              lambda seq, r: (pid, txt(r, "id"), txt(r, "system"), txt(r, "name"), txt(r, "type"), txt(r, "priority"),
                                              txt(r, "accept"), txt(r, "status"), seq)),
            "vocData": ("TB_WBS_VOC", lambda seq, v: "INSERT INTO TB_WBS_VOC VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        lambda seq, v: (pid, txt(v, "id"), txt(v, "system"), txt(v, "priority"), txt(v, "title"), txt(v, "requester"),
                                        txt(v, "regDate"), txt(v, "dueDate"), txt(v, "status"), txt(v, "action"), seq)),
        }
        for k, (table, sql, vals) in mirrors.items():
            if k not in keys:
                continue
            only = (parts or {}).get(k)
            groups = DatasetIo.part_rows(cur, dkey(pid, k), only)
            if only is None:
                cur.execute(f"DELETE FROM {table} WHERE PROJECT_ID = ?", (pid,))
            else:
                for p in only:
                    cur.execute(f"DELETE FROM {table} WHERE PROJECT_ID = ? AND SUBSYSTEM_NAME = ?", (pid, p))
            for ordn, _p, rows in groups:
                for i, row in enumerate(rows or [], 1):
                    if isinstance(row, dict):
                        seq = ordn * 100000 + i
                        cur.execute(sql(seq, row), vals(seq, row))
        if "noticesData" in keys:
            cur.execute("DELETE FROM TB_WBS_NOTICE WHERE PROJECT_ID = ?", (pid,))
            for n in get("noticesData"):
                cur.execute("INSERT INTO TB_WBS_NOTICE VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                            (pid, str(n.get("id", "")), n.get("title", ""), n.get("content", ""), n.get("author", ""), n.get("authorEmpNo", ""),
                             n.get("date", ""), n.get("priority", ""), 1 if n.get("isPinned") else 0, int(num(n.get("viewCount")))))
        if "communicationsData" in keys:
            cur.execute("DELETE FROM TB_WBS_COMMUNICATION WHERE PROJECT_ID = ?", (pid,))
            for c in get("communicationsData"):
                cur.execute("INSERT INTO TB_WBS_COMMUNICATION VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                            (pid, str(c.get("id", "")), c.get("channel", ""), str(c.get("taskId", "")), c.get("author", ""), c.get("authorEmpNo", ""),
                             c.get("role", ""), c.get("content", ""), c.get("date", ""), json.dumps(c.get("replies", []), ensure_ascii=False)))

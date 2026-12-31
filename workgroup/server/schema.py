# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 표 만들기 · 처음 자료 · 예전 DB 맞추기 (서버가 켜질 때 한 번)"""
from __future__ import annotations

import json

from . import db
from .settings import BODY_FIELDS, DATASETS, DB_LOCK, DEFAULT_PROJECT, INITIAL_DATA_PATH, MIRROR_SCHEMA_VERSION
from .common import now_str
from .security import is_client_hash, is_pwd_record, make_pwd_record
from .permission import is_sys_admin, normalize_role, split_parts
from .logger import write_server_log
from .dataset_io import DatasetIo
from .mirror_writer import MirrorWriter
from .project_store import ProjectStore
from .user_store import UserStore


class SchemaStore:
    @classmethod
    def init_schema(cls) -> str:
        with DB_LOCK:
            conn = db.connect()
            try:
                db.run_script(conn, 
                    """
                    CREATE TABLE IF NOT EXISTS TB_WBS_DATASET (
                      DATA_KEY TEXT PRIMARY KEY,
                      JSON_TEXT TEXT,
                      PART_REVS_JSON TEXT,
                      UPDATED_AT TEXT,
                      UPDATED_BY TEXT
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_PART (
                      DATA_KEY TEXT NOT NULL,
                      PART TEXT NOT NULL,
                      ORD INTEGER,
                      JSON_TEXT TEXT,
                      BODY_JSON TEXT,
                      REV_JSON TEXT,
                      PRIMARY KEY (DATA_KEY, PART)
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_BODY (
                      DATA_KEY TEXT NOT NULL,
                      ROW_ID TEXT NOT NULL,
                      JSON_TEXT TEXT,
                      UPDATED_AT TEXT,
                      PRIMARY KEY (DATA_KEY, ROW_ID)
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_CHAT (
                      MSG_ID TEXT PRIMARY KEY,
                      CHANNEL TEXT DEFAULT '전체',
                      SENDER_NAME TEXT NOT NULL,
                      SENDER_EMP_NO TEXT,
                      USER_ROLE TEXT,
                      MESSAGE TEXT NOT NULL,
                      CREATED_AT TEXT,
                      PROJECT_ID TEXT DEFAULT 'DEFAULT'
                    );
                    """
                )
                conn.commit()
                if "VER" not in db.columns(conn.cursor(), "TB_WBS_DATASET"):   # 쓸 때마다 +1 — 읽기 캐시가 바뀐 것을 알아봄
                    conn.execute("ALTER TABLE TB_WBS_DATASET ADD COLUMN VER INTEGER DEFAULT 0")
                    conn.commit()
                cls._bootstrap_datasets(conn)
                cls._upgrade_password_records(conn)
                cls._upgrade_multi_project(conn)
                cls._upgrade_memberships(conn)
                cls._upgrade_bodies(conn)
                cls._upgrade_parts(conn)
            finally:
                conn.close()
        return "SQLite 표준 테이블(TB_WBS_DATASET 외) 확인 및 초기화가 완료되었습니다."

    # ---- 사용자 정보 프로젝트별: 지금 접근할 수 있던 프로젝트마다 참여 정보(역할·담당·부서)를 만들어 둠 (1회) ----
    @classmethod
    def _upgrade_memberships(cls, conn: db.Connection) -> None:
        cur = conn.cursor()
        if cur.execute("SELECT 1 FROM TB_META WHERE META_KEY = 'membership_v3'").fetchone():
            return
        users, revs = DatasetIo.read_dataset(cur, "projectUsers")
        projects = [
            ProjectStore.project_row(r)
            for r in cur.execute(
                "SELECT PROJECT_ID, PROJECT_NAME, STATUS, RESTRICTED, MEMBERS_JSON, CREATED_AT, CREATED_BY, "
                "SORT_ORDER FROM TB_PROJECT"
            ).fetchall()
        ]
        changed = False
        for u in users or []:
            if not isinstance(u, dict) or is_sys_admin(u):
                continue
            pr = UserStore.clean_project_roles(u.get("projectRoles"))
            emp = str(u.get("empNo", "")).lower()
            for p in projects:
                old_access = not p["restricted"] or emp in {str(m).lower() for m in p["members"]}
                if old_access and p["id"] not in pr:
                    role = normalize_role(u.get("role"))
                    pr[p["id"]] = {
                        "role": "PM" if role == "SYS_ADMIN" else role,
                        "subsystem": str(u.get("subsystem") or ""),
                        "dept": str(u.get("dept") or ""),
                    }
            if pr != u.get("projectRoles"):
                u["projectRoles"] = pr
                changed = True
        if changed:
            DatasetIo.write_dataset(cur, "projectUsers", users, revs or {}, "upgrade-v3")
        db.upsert(cur, "TB_META", {"META_KEY": "membership_v3", "META_VALUE": now_str()}, ["META_KEY"])
        conn.commit()

    # ---- 여러 프로젝트: 프로젝트 목록 · 외부 조회용 미러 테이블 (정의가 바뀌면 자료에서 다시 만듦) ----
    @classmethod
    def _upgrade_multi_project(cls, conn: db.Connection) -> None:
        cur = conn.cursor()
        db.run_script(cur, 
            """
            CREATE TABLE IF NOT EXISTS TB_PROJECT (
              PROJECT_ID TEXT PRIMARY KEY, PROJECT_NAME TEXT, STATUS TEXT DEFAULT 'ACTIVE',
              RESTRICTED INTEGER DEFAULT 0, MEMBERS_JSON TEXT DEFAULT '[]',
              CREATED_AT TEXT, CREATED_BY TEXT, SORT_ORDER INTEGER DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS TB_META (META_KEY TEXT PRIMARY KEY, META_VALUE TEXT);
            """
        )
        if not cur.execute("SELECT 1 FROM TB_PROJECT WHERE PROJECT_ID = ?", (DEFAULT_PROJECT,)).fetchone():
            cfg = DatasetIo.read_dataset(cur, "projectConfig")[0] or {}
            cur.execute("INSERT INTO TB_PROJECT VALUES (?, ?, 'ACTIVE', 0, '[]', ?, 'system', 0)",
                        (DEFAULT_PROJECT, cfg.get("projectName") or "기본 프로젝트", now_str()))
        row = cur.execute("SELECT META_VALUE FROM TB_META WHERE META_KEY = 'mirror_schema'").fetchone()
        if not row or row[0] != MIRROR_SCHEMA_VERSION:
            # 조회용 미러 테이블은 데이터셋에서 다시 만들 수 있으므로 새 구조로 재생성
            for t in (
                "TB_WBS_CONFIG",
                "TB_WBS_SUBSYSTEM",
                "TB_WBS_TASK",
                "TB_WBS_DELIVERABLE",
                "TB_WBS_REQ",
                "TB_WBS_VOC",
                "TB_WBS_NOTICE",
                "TB_WBS_COMMUNICATION",
            ):
                cur.execute(f"DROP TABLE IF EXISTS {t}")
            db.run_script(
                cur,
                """
                CREATE TABLE TB_WBS_CONFIG (
                  PROJECT_ID TEXT PRIMARY KEY, PROJECT_START_DATE TEXT, PROJECT_END_DATE TEXT, REPORT_DATE TEXT,
                  WEEK_START_DAY INTEGER DEFAULT 5, THEME TEXT DEFAULT 'light',
                  HOLIDAYS_JSON TEXT, STD_DELIV_JSON TEXT, FULL_CONFIG_JSON TEXT, USERS_JSON TEXT, UPDATED_AT TEXT
                );
                CREATE TABLE TB_WBS_SUBSYSTEM (
                  PROJECT_ID TEXT, SUBSYSTEM_CODE TEXT, SUBSYSTEM_NAME TEXT NOT NULL, DOMAIN_NAME TEXT, PROJ_TYPE TEXT,
                  SDLC_CODE TEXT, WEIGHT REAL, PM_NAME TEXT, DESCRIPTION TEXT, SORT_ORDER INTEGER DEFAULT 0,
                  PRIMARY KEY (PROJECT_ID, SUBSYSTEM_CODE)
                );
                CREATE TABLE TB_WBS_TASK (
                  PROJECT_ID TEXT, ROW_SEQ INTEGER, WBS_ID TEXT, LVL INTEGER, SUBSYSTEM_NAME TEXT, TASK_NAME TEXT,
                  WEIGHT REAL, REQ_ID TEXT, PLAN_START TEXT, PLAN_END TEXT, ACT_START TEXT, ACT_END TEXT,
                  PLAN_PROG REAL, ACT_PROG REAL, OUTPUT_NOTE TEXT, STATUS TEXT, PRIMARY KEY (PROJECT_ID, ROW_SEQ)
                );
                CREATE TABLE TB_WBS_DELIVERABLE (
                  PROJECT_ID TEXT, DELIV_ID INTEGER, SUBMIT_ROUND TEXT, SUBSYSTEM_NAME TEXT, PHASE_NAME TEXT,
                  DELIV_NAME TEXT, PLAN_DATE TEXT, ACT_DATE TEXT, STATUS TEXT, MANAGER_NAME TEXT, REMARKS TEXT,
                  PRIMARY KEY (PROJECT_ID, DELIV_ID)
                );
                CREATE TABLE TB_WBS_REQ (
                  PROJECT_ID TEXT, REQ_ID TEXT, SUBSYSTEM_NAME TEXT, REQ_NAME TEXT, REQ_TYPE TEXT,
                  PRIORITY TEXT, ACCEPT_YN TEXT, STATUS TEXT, SORT_ORDER INTEGER DEFAULT 0
                );
                CREATE TABLE TB_WBS_VOC (
                  PROJECT_ID TEXT, VOC_ID TEXT, SUBSYSTEM_NAME TEXT, PRIORITY TEXT, VOC_TITLE TEXT, REQUESTER TEXT,
                  REQ_DATE TEXT, TARGET_DATE TEXT, STATUS TEXT, ACTION_NOTE TEXT, SORT_ORDER INTEGER DEFAULT 0
                );
                CREATE TABLE TB_WBS_NOTICE (
                  PROJECT_ID TEXT, NOTICE_ID TEXT, TITLE TEXT, CONTENT TEXT, AUTHOR TEXT, AUTHOR_EMP_NO TEXT,
                  NOTICE_DATE TEXT, PRIORITY TEXT, IS_PINNED INTEGER DEFAULT 0, VIEW_COUNT INTEGER DEFAULT 0
                );
                CREATE TABLE TB_WBS_COMMUNICATION (
                  PROJECT_ID TEXT, COMM_ID TEXT, CHANNEL TEXT, TASK_ID TEXT, AUTHOR TEXT, AUTHOR_EMP_NO TEXT,
                  USER_ROLE TEXT, CONTENT TEXT, POST_DATE TEXT, REPLIES_JSON TEXT
                );
                """,
            )
            for (pid,) in cur.execute("SELECT PROJECT_ID FROM TB_PROJECT").fetchall():
                MirrorWriter.write(cur, DATASETS.keys(), pid)
            db.upsert(cur, "TB_META", {"META_KEY": "mirror_schema", "META_VALUE": MIRROR_SCHEMA_VERSION}, ["META_KEY"])
        conn.commit()

    # ---- 예전 SHA-256 암호 → PBKDF2 레코드로 일괄 전환 (같은 암호로 계속 멤버 선택 가능) ----
    @classmethod
    def _upgrade_password_records(cls, conn: db.Connection) -> None:
        cur = conn.cursor()
        users, revs = DatasetIo.read_dataset(cur, "projectUsers")
        if not users:
            return
        n = 0
        for u in users:
            if (
                isinstance(u, dict)
                and u.get("pwdHash")
                and not is_pwd_record(u["pwdHash"])
                and is_client_hash(u["pwdHash"])
            ):
                u["pwdHash"] = make_pwd_record(u["pwdHash"])
                n += 1
        if n:
            DatasetIo.write_dataset(cur, "projectUsers", users, revs, "security-upgrade")
            conn.commit()
            write_server_log(f"[SECURITY] Upgraded {n} password record(s) to PBKDF2-SHA256", level="INFO")

    # ---- 최초 기동: 초기 데이터 적재 ----
    @classmethod
    def _bootstrap_datasets(cls, conn: db.Connection) -> None:
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM TB_WBS_DATASET")
        if cur.fetchone()[0] > 0:
            return
        data = {}
        if INITIAL_DATA_PATH.exists():
            try:
                data = json.loads(INITIAL_DATA_PATH.read_text(encoding="utf-8"))
            except (OSError, ValueError) as ex:
                write_server_log(f"[WARN] Failed to read initial_data.json: {ex}")
        users = data.get("projectUsers") or []
        if not any(str(u.get("empNo", "")).lower() == "admin" for u in users):
            users.insert(
                0,
                {
                    "empNo": "admin",
                    "name": "관리자",
                    "role": "SYS_ADMIN",
                    "subsystem": "ALL",
                    "dept": "",
                    "pwdHash": "",
                    "lang": "ko",
                },
            )
        data["projectUsers"] = users
        for key in DATASETS:
            if key in data:
                DatasetIo.write_dataset(
                    cur,
                    key,
                    data[key],
                    {p: {"rev": 1, "by": "bootstrap", "at": now_str()} for p in split_parts(key, data[key])},
                    "bootstrap",
                )
        conn.commit()
        write_server_log("[INIT] Datasets initialized (initial_data.json)")

    # ---- 예전 DB: 자료 묶음 안에 든 본문을 TB_WBS_BODY 로 (몇 번 돌아도 같음) ----
    @classmethod
    def _upgrade_bodies(cls, conn: db.Connection) -> None:
        cur = conn.cursor()
        n = 0
        for (dk,) in cur.execute("SELECT DATA_KEY FROM TB_WBS_DATASET").fetchall():
            base = str(dk).split("::")[-1]
            if base not in BODY_FIELDS:
                continue
            value, revs = DatasetIo.read_dataset(cur, dk)
            if isinstance(value, list) and any(
                isinstance(r, dict) and any(f in r for f in BODY_FIELDS[base]) for r in value
            ):
                DatasetIo.write_dataset(cur, dk, value, revs, "upgrade-body")
                n += 1
        conn.commit()
        if n:
            write_server_log(f"[UPGRADE] Moved weekly report / meeting bodies to TB_WBS_BODY ({n} dataset(s))")

    # ---- 예전 DB: 한 덩어리로 저장된 나눠 저장하는 묶음 → 파티션 줄 (몇 번 돌아도 같음) ----
    @classmethod
    def _upgrade_parts(cls, conn: db.Connection) -> None:
        cur = conn.cursor()
        n = 0
        for dk, who in cur.execute(
            "SELECT DATA_KEY, UPDATED_BY FROM TB_WBS_DATASET WHERE JSON_TEXT IS NOT NULL"
        ).fetchall():
            if not DatasetIo.parted(dk):
                continue
            value, revs = DatasetIo.read_dataset(cur, dk)
            if isinstance(value, list):
                DatasetIo.write_dataset(cur, dk, value, revs, who or "upgrade-parts")
                n += 1
        conn.commit()
        if n:
            write_server_log(f"[UPGRADE] Stored datasets by partition ({n} dataset(s))")

# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 데이터 저장소 (SQLite)"""
import hashlib
import hmac
import contextlib
import json
import re
import time
import uuid

from . import db, history
from .settings import (
    BODY_FIELDS,
    DATASETS,
    DB_LOCK,
    DEFAULT_PROJECT,
    INITIAL_DATA_PATH,
    MIRROR_SCHEMA_VERSION,
    PROJECT_ID_CHARS,
    WHOLE,
    dataset_keys,
)
from .common import AuthError, EMP_NO_RE, MANAGER_ROLES, USER_SELF_FIELDS, dkey, now_str, to_int
from .security import DEFAULT_PWD_HASH, is_client_hash, is_pwd_record, make_pwd_record, verify_pwd
from .permission import (
    _ids as link_ids,
    split_groups,
    PERM,
    allows,
    apply_patch,
    baseline_only,
    can_write,
    field_only,
    owns,
    row_filter,
    row_visible,
    scope_view,
    sees_all,
    upper_changed,
    clamp_progress,
    is_sys_admin,
    membership,
    merge_parts,
    normalize_role,
    own_rows,
    split_parts,
)
from .logger import write_server_log
from .audit import diff_events as audit_diff


# ---------------------------------------------------------------------------
# 저장소
# ---------------------------------------------------------------------------
ACTUAL_FIELDS = tuple(PERM["actualFields"])   # 권한 표 한 곳 (화면 ServerRules 와 같음)
READ_NO_LOCK = contextlib.nullcontext()   # 읽기 전용 경로 — 쓰기만 DB_LOCK 으로 한 줄로 세움
STAMP_KEYS = set(dataset_keys("stamp"))
REG_KEYS = set(dataset_keys("reg"))   # 새 행의 등록자(regBy) — 정의: static/js/core/datasets.js


def same_rows(a, b):
    if isinstance(a, list) and isinstance(b, list):
        k = lambda r: str(r.get("_uid") or r.get("id")) if isinstance(r, dict) else ""  # noqa: E731
        return sorted(a, key=k) == sorted(b, key=k)
    return a == b


def _prev_row(rows, stored):
    """저장본의 같은 행: 고유 키(_uid) 먼저, 없으면 번호 — WBS 번호는 줄을 끼우면 밀리므로 번호만 보면 다른 Task 와 비교됨
    (번호가 같아도 그 저장본 행이 다른 자리에 살아 있으면 다른 행). 화면 ServerRules._prevRow 와 같은 규칙"""
    stored = [r for r in stored if isinstance(r, dict)]
    by_u, by_i = {str(r["_uid"]): r for r in stored if r.get("_uid")}, {str(r.get("id")): r for r in stored}
    alive = {str(r["_uid"]) for r in rows if isinstance(r, dict) and r.get("_uid")}

    def find(r):
        u = by_u.get(str(r["_uid"])) if r.get("_uid") else None
        if u is not None:
            return u
        i = by_i.get(str(r.get("id")))
        return i if i is not None and not (i.get("_uid") and str(i["_uid"]) in alive) else None
    return find


AUTO_LINK_KEYS = {"reqUid", "predUids", "taskUids", "sourceUid"}   # 프로그램이 채우는 연결 키 (화면 ServerRules.AUTO)
LINKS = {"wbsData": ("pred", "predUids"), "dependencyData": ("tasks", "taskUids")}   # Task 를 번호로 적는 칸 · 그 고유 키 (화면 ServerRules.LINKS)


def _same_link(a, b, link):
    """번호가 밀려 글자만 바뀐 연결은 같은 것: 두 쪽 모두 고유 키가 있으면 키 + 관계 종류 · 여유일로, 없으면 글자로 견줌 (화면 ServerRules._sameLink)"""
    if not link:
        return True

    def parts(r):
        return [x for x in re.split(r"[,;\s]+", str(r.get(link[0]) or "")) if x]

    def keyed(r):
        return isinstance(r.get(link[1]), list) and len(r[link[1]]) == len(parts(r))
    by_key = keyed(a) and keyed(b)

    def sig(r):
        ids = link_ids(r.get(link[0]))
        return [str(r[link[1]][i]) + p[len(ids[i]):] if by_key else p for i, p in enumerate(parts(r))]
    return sig(a) == sig(b)


def self_stamp(key, user, incoming, stored):
    """저장 때 서버가 붙이는 값: 새 행의 등록자(regBy) · WBS 실적을 바꾼 사람 · 시각(aBy · aAt) · 최종 수정(_upd · _updBy)
    SimpleL 의 JS 서버도 같은 규칙 (static/js/core/server-rules.js ServerRules.stamp)"""
    if not isinstance(incoming, (list, dict)):
        return incoming
    rows = incoming if isinstance(incoming, list) else [incoming]
    prev_of = _prev_row(rows, stored if isinstance(stored, list) else [stored] if isinstance(stored, dict) else [])
    link = LINKS.get(key)
    skip = set(DATASETS[key].get("volatile") or []) | AUTO_LINK_KEYS | ({"id"} if key == "wbsData" else set()) | ({link[0]} if link else set())   # 계산 값 · 연결 키 · 다시 매긴 WBS 번호는 고친 것이 아님
    name = str(user.get("name") or "")
    for r in rows:
        if not isinstance(r, dict):
            continue
        prev = prev_of(r)
        if prev is None and not r.get("regBy") and key in REG_KEYS:
            r["regBy"] = user["empNo"]
        elif prev is not None and prev.get("regBy") and r.get("regBy") != prev.get("regBy"):
            r["regBy"] = prev["regBy"]   # 등록자는 바꿀 수 없음
        if key == "wbsData" and prev is not None and any(r.get(f) != prev.get(f) for f in ACTUAL_FIELDS):
            r["aBy"], r["aAt"] = name, now_str()
        # 최종 수정한 사람 · 시각 — 누가 고치든 (화면의 값보다 서버 값이 우선)
        if key in STAMP_KEYS and (prev is None or any(r.get(f) != prev.get(f) for f in set(r) | set(prev) if not str(f).startswith("_") and f not in skip) or not _same_link(r, prev, link)):
            r["_upd"], r["_updBy"] = now_str(), name or user["empNo"]
        elif prev is not None:
            for f in ("_upd", "_updBy"):
                if f in prev:
                    r[f] = prev[f]
                else:
                    r.pop(f, None)
    return incoming


class Store:
    @staticmethod
    def connect():
        return db.connect()

    @classmethod
    def init_schema(cls):
        with DB_LOCK:
            conn = cls.connect()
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
                      CREATED_AT TEXT
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_CONFIG (
                      PROJECT_ID TEXT PRIMARY KEY DEFAULT 'DEFAULT_PROJ',
                      PROJECT_START_DATE TEXT, PROJECT_END_DATE TEXT, REPORT_DATE TEXT,
                      WEEK_START_DAY INTEGER DEFAULT 5, THEME TEXT DEFAULT 'light',
                      HOLIDAYS_JSON TEXT, STD_DELIV_JSON TEXT, FULL_CONFIG_JSON TEXT, USERS_JSON TEXT,
                      UPDATED_AT TEXT
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_SUBSYSTEM (
                      SUBSYSTEM_CODE TEXT PRIMARY KEY, SUBSYSTEM_NAME TEXT NOT NULL,
                      DOMAIN_NAME TEXT, PROJ_TYPE TEXT, SDLC_CODE TEXT, WEIGHT REAL,
                      PM_NAME TEXT, DESCRIPTION TEXT, SORT_ORDER INTEGER DEFAULT 0
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_TASK (
                      ROW_SEQ INTEGER PRIMARY KEY, WBS_ID TEXT, LVL INTEGER, SUBSYSTEM_NAME TEXT,
                      TASK_NAME TEXT, WEIGHT REAL, REQ_ID TEXT, PLAN_START TEXT, PLAN_END TEXT,
                      ACT_START TEXT, ACT_END TEXT, PLAN_PROG REAL, ACT_PROG REAL, OUTPUT_NOTE TEXT
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_DELIVERABLE (
                      DELIV_ID INTEGER PRIMARY KEY, SUBMIT_ROUND TEXT, SUBSYSTEM_NAME TEXT, PHASE_NAME TEXT,
                      DELIV_NAME TEXT, PLAN_DATE TEXT, ACT_DATE TEXT, STATUS TEXT, MANAGER_NAME TEXT, REMARKS TEXT
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_REQ (
                      REQ_ID TEXT, SUBSYSTEM_NAME TEXT, REQ_NAME TEXT, REQ_TYPE TEXT,
                      PRIORITY TEXT, ACCEPT_YN TEXT, STATUS TEXT, SORT_ORDER INTEGER DEFAULT 0
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_VOC (
                      VOC_ID TEXT, SUBSYSTEM_NAME TEXT, PRIORITY TEXT, VOC_TITLE TEXT, REQUESTER TEXT,
                      REQ_DATE TEXT, TARGET_DATE TEXT, STATUS TEXT, ACTION_NOTE TEXT, SORT_ORDER INTEGER DEFAULT 0
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_NOTICE (
                      NOTICE_ID TEXT, TITLE TEXT, CONTENT TEXT, AUTHOR TEXT, AUTHOR_EMP_NO TEXT,
                      NOTICE_DATE TEXT, PRIORITY TEXT, IS_PINNED INTEGER DEFAULT 0, VIEW_COUNT INTEGER DEFAULT 0
                    );
                    CREATE TABLE IF NOT EXISTS TB_WBS_COMMUNICATION (
                      COMM_ID TEXT, CHANNEL TEXT, TASK_ID TEXT, AUTHOR TEXT, AUTHOR_EMP_NO TEXT,
                      USER_ROLE TEXT, CONTENT TEXT, POST_DATE TEXT, REPLIES_JSON TEXT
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

    # ---- [v3.0.0] 사용자 정보 프로젝트별: 지금 접근할 수 있던 프로젝트마다 참여 정보(역할·담당·부서)를 만들어 둠 (1회) ----
    @classmethod
    def _upgrade_memberships(cls, conn):
        cur = conn.cursor()
        if cur.execute("SELECT 1 FROM TB_META WHERE META_KEY = 'membership_v3'").fetchone():
            return
        users, revs = cls._read_dataset(cur, "projectUsers")
        projects = [cls._project_row(r) for r in cur.execute(
            "SELECT PROJECT_ID, PROJECT_NAME, STATUS, RESTRICTED, MEMBERS_JSON, CREATED_AT, CREATED_BY, SORT_ORDER FROM TB_PROJECT").fetchall()]
        changed = False
        for u in users or []:
            if not isinstance(u, dict) or is_sys_admin(u):
                continue
            pr = cls._clean_project_roles(u.get("projectRoles"))
            emp = str(u.get("empNo", "")).lower()
            for p in projects:
                old_access = not p["restricted"] or emp in {str(m).lower() for m in p["members"]}
                if old_access and p["id"] not in pr:
                    role = normalize_role(u.get("role"))
                    pr[p["id"]] = {"role": "PM" if role == "SYS_ADMIN" else role, "subsystem": str(u.get("subsystem") or "ALL")[:200],
                                   "dept": str(u.get("dept") or "")[:100]}
            if pr != u.get("projectRoles"):
                u["projectRoles"] = pr
                changed = True
        if changed:
            cls._write_dataset(cur, "projectUsers", users, revs or {}, "upgrade-v3")
        db.upsert(cur, "TB_META", {"META_KEY": "membership_v3", "META_VALUE": now_str()}, ["META_KEY"])
        conn.commit()

    # ---- [v1.0.10] 여러 프로젝트: 프로젝트 목록 테이블, 채팅 프로젝트 구분, 조회용 미러 테이블에 PROJECT_ID 추가 ----
    @classmethod
    def _upgrade_multi_project(cls, conn):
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
        cols = db.columns(cur, "TB_WBS_CHAT")
        if "PROJECT_ID" not in cols:
            cur.execute("ALTER TABLE TB_WBS_CHAT ADD COLUMN PROJECT_ID TEXT DEFAULT 'DEFAULT'")
        if not cur.execute("SELECT 1 FROM TB_PROJECT WHERE PROJECT_ID = ?", (DEFAULT_PROJECT,)).fetchone():
            cfg = cls._read_dataset(cur, "projectConfig")[0] or {}
            cur.execute("INSERT INTO TB_PROJECT VALUES (?, ?, 'ACTIVE', 0, '[]', ?, 'system', 0)",
                        (DEFAULT_PROJECT, cfg.get("projectName") or "기본 프로젝트", now_str()))
        row = cur.execute("SELECT META_VALUE FROM TB_META WHERE META_KEY = 'mirror_schema'").fetchone()
        if not row or row[0] != MIRROR_SCHEMA_VERSION:
            # 조회용 미러 테이블은 데이터셋에서 다시 만들 수 있으므로 새 구조로 재생성
            for t in ("TB_WBS_CONFIG", "TB_WBS_SUBSYSTEM", "TB_WBS_TASK", "TB_WBS_DELIVERABLE", "TB_WBS_REQ", "TB_WBS_VOC",
                      "TB_WBS_NOTICE", "TB_WBS_COMMUNICATION"):
                cur.execute(f"DROP TABLE IF EXISTS {t}")
            db.run_script(cur, 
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
                  PROJECT_ID TEXT, ROW_SEQ INTEGER, WBS_ID TEXT, LVL INTEGER, SUBSYSTEM_NAME TEXT, TASK_NAME TEXT, WEIGHT REAL,
                  REQ_ID TEXT, PLAN_START TEXT, PLAN_END TEXT, ACT_START TEXT, ACT_END TEXT, PLAN_PROG REAL, ACT_PROG REAL,
                  OUTPUT_NOTE TEXT, STATUS TEXT, PRIMARY KEY (PROJECT_ID, ROW_SEQ)
                );
                CREATE TABLE TB_WBS_DELIVERABLE (
                  PROJECT_ID TEXT, DELIV_ID INTEGER, SUBMIT_ROUND TEXT, SUBSYSTEM_NAME TEXT, PHASE_NAME TEXT, DELIV_NAME TEXT,
                  PLAN_DATE TEXT, ACT_DATE TEXT, STATUS TEXT, MANAGER_NAME TEXT, REMARKS TEXT, PRIMARY KEY (PROJECT_ID, DELIV_ID)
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
                """
            )
            for (pid,) in cur.execute("SELECT PROJECT_ID FROM TB_PROJECT").fetchall():
                cls._write_mirror(cur, DATASETS.keys(), pid)
            db.upsert(cur, "TB_META", {"META_KEY": "mirror_schema", "META_VALUE": MIRROR_SCHEMA_VERSION}, ["META_KEY"])
        conn.commit()

    # ---- [v1.0.10] v1.0.9 이하 SHA-256 암호 → PBKDF2 레코드로 일괄 전환 (같은 암호로 계속 멤버 선택 가능) ----
    @classmethod
    def _upgrade_password_records(cls, conn):
        cur = conn.cursor()
        users, revs = cls._read_dataset(cur, "projectUsers")
        if not users:
            return
        n = 0
        for u in users:
            if isinstance(u, dict) and u.get("pwdHash") and not is_pwd_record(u["pwdHash"]) and is_client_hash(u["pwdHash"]):
                u["pwdHash"] = make_pwd_record(u["pwdHash"])
                n += 1
        if n:
            cls._write_dataset(cur, "projectUsers", users, revs, "security-upgrade")
            conn.commit()
            write_server_log(f"[SECURITY] Upgraded {n} password record(s) to PBKDF2-SHA256")

    # ---- 최초 기동: v1.0.5 관계형 데이터 이관 또는 초기 데이터 적재 ----
    @classmethod
    def _bootstrap_datasets(cls, conn):
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM TB_WBS_DATASET")
        if cur.fetchone()[0] > 0:
            return
        data = cls._legacy_load(conn)
        source = "migrated from v1.0.5 relational tables"
        if not data.get("wbsData") and not data.get("projectConfig"):
            data, source = {}, "initial_data.json"
            if INITIAL_DATA_PATH.exists():
                try:
                    data = json.loads(INITIAL_DATA_PATH.read_text(encoding="utf-8"))
                except Exception as ex:
                    write_server_log(f"[WARN] Failed to read initial_data.json: {ex}")
        users = data.get("projectUsers") or []
        if not any(str(u.get("empNo", "")).lower() == "admin" for u in users):
            users.insert(0, {"empNo": "admin", "name": "관리자", "role": "SYS_ADMIN", "subsystem": "ALL", "dept": "", "pwdHash": "", "lang": "ko"})
        data["projectUsers"] = users
        for key in DATASETS:
            if key in data:
                cls._write_dataset(cur, key, data[key], {p: {"rev": 1, "by": "bootstrap", "at": now_str()} for p in split_parts(key, data[key])}, "bootstrap")
        conn.commit()
        write_server_log(f"[INIT] Datasets initialized ({source})")

    @staticmethod
    def _legacy_load(conn):
        """v1.0.5 이하 관계형 테이블 + TB_WBS_EXTRA_JSON 에서 데이터 복원"""
        out = {}
        cur = conn.cursor()
        try:
            cur.execute("SELECT FULL_CONFIG_JSON, USERS_JSON, STD_DELIV_JSON, THEME FROM TB_WBS_CONFIG LIMIT 1")
            row = cur.fetchone()
            if row:
                if row[0]:
                    out["projectConfig"] = json.loads(row[0])
                if row[1]:
                    out["projectUsers"] = json.loads(row[1])
                if row[2]:
                    out["standardDeliverablesMeta"] = json.loads(row[2])
                if row[3]:
                    out["theme"] = row[3]
            cur.execute("SELECT SUBSYSTEM_CODE, SUBSYSTEM_NAME, DOMAIN_NAME, PROJ_TYPE, SDLC_CODE, WEIGHT, PM_NAME, DESCRIPTION FROM TB_WBS_SUBSYSTEM ORDER BY SORT_ORDER")
            out["subsystemsMeta"] = [
                {"code": r[0], "name": r[1], "domain": r[2], "type": r[3], "sdlcCode": r[4], "weight": r[5], "pm": r[6], "desc": r[7]}
                for r in cur.fetchall()
            ]
            cur.execute("SELECT WBS_ID, LVL, SUBSYSTEM_NAME, TASK_NAME, WEIGHT, REQ_ID, PLAN_START, PLAN_END, ACT_START, ACT_END, PLAN_PROG, ACT_PROG, OUTPUT_NOTE FROM TB_WBS_TASK ORDER BY ROW_SEQ")
            out["wbsData"] = [
                {"id": r[0], "level": r[1], "system": r[2], "name": r[3], "weight": r[4], "reqId": r[5], "pStart": r[6],
                 "pEnd": r[7], "aStart": r[8], "aEnd": r[9], "pProg": r[10], "aProg": r[11], "output": r[12]}
                for r in cur.fetchall()
            ]
            cur.execute("SELECT DELIV_ID, SUBMIT_ROUND, SUBSYSTEM_NAME, PHASE_NAME, DELIV_NAME, PLAN_DATE, ACT_DATE, STATUS, MANAGER_NAME, REMARKS FROM TB_WBS_DELIVERABLE ORDER BY DELIV_ID")
            out["deliverablesData"] = [
                {"id": r[0], "round": r[1], "system": r[2], "phase": r[3], "name": r[4], "dueDate": r[5], "doneDate": r[6], "status": r[7], "owner": r[8], "note": r[9]}
                for r in cur.fetchall()
            ]
            cur.execute("SELECT REQ_ID, SUBSYSTEM_NAME, REQ_NAME, REQ_TYPE, PRIORITY, ACCEPT_YN, STATUS FROM TB_WBS_REQ ORDER BY SORT_ORDER")
            out["reqMasterData"] = [
                {"id": r[0], "system": r[1], "name": r[2], "type": r[3], "priority": r[4], "accept": r[5], "status": r[6]}
                for r in cur.fetchall()
            ]
            cur.execute("SELECT VOC_ID, SUBSYSTEM_NAME, PRIORITY, VOC_TITLE, REQUESTER, REQ_DATE, TARGET_DATE, STATUS, ACTION_NOTE FROM TB_WBS_VOC ORDER BY SORT_ORDER")
            out["vocData"] = [
                {"id": r[0], "system": r[1], "priority": r[2], "title": r[3], "requester": r[4], "regDate": r[5], "dueDate": r[6], "status": r[7], "action": r[8]}
                for r in cur.fetchall()
            ]
        except db.Error as ex:
            if "no such table" not in str(ex):   # 예전 표가 없는 것은 정상
                write_server_log(f"[WARN] Failed to read an old table: {ex}")
        try:
            cur.execute("SELECT DATA_KEY, JSON_TEXT FROM TB_WBS_EXTRA_JSON")
            for k, txt in cur.fetchall():
                if k in DATASETS and txt:
                    out[k] = json.loads(txt)
        except db.Error as ex:
            if "no such table" not in str(ex):   # 예전 표가 없는 것은 정상
                write_server_log(f"[WARN] Failed to read an old table: {ex}")
        return {k: v for k, v in out.items() if v not in (None, [], {})}

    # ---- 데이터셋 입출력 ----
    # 저장 모양: 나눠 저장하는 자료 묶음(정의의 part — 서브시스템 · 행 ID · 사번)은 TB_WBS_PART 에 파티션마다 한 줄
    #   (순서 ORD · 머리 JSON_TEXT · 본문 BODY_JSON {행ID: 본문} · 버전 REV_JSON, 지운 파티션은 머리 없이 버전만).
    #   TB_WBS_DATASET 은 묶음마다 한 줄 — 수정 시각 · 사람 · VER(쓸 때마다 +1). 통째 자료(프로젝트 설정 등)는 예전처럼 JSON_TEXT 에.
    #   예전 모양(묶음 한 덩어리가 JSON_TEXT 에, 본문은 TB_WBS_BODY)은 그대로 읽고, 시작할 때 · 다음에 쓸 때 나눈 모양으로 바꿈
    @staticmethod
    def _parted(key):
        return bool(DATASETS.get(str(key).split("::")[-1], {}).get("part"))

    @staticmethod
    def _legacy(cur, key):
        """예전 모양(한 덩어리)으로 저장된 묶음인가"""
        row = cur.execute("SELECT JSON_TEXT IS NOT NULL FROM TB_WBS_DATASET WHERE DATA_KEY = ?", (key,)).fetchone()
        return bool(row and row[0])

    @classmethod
    def _read_dataset(cls, cur, key):
        cur.execute("SELECT JSON_TEXT, PART_REVS_JSON FROM TB_WBS_DATASET WHERE DATA_KEY = ?", (key,))
        row = cur.fetchone()
        if not row:
            return None, {}
        if row[0] is not None or not cls._parted(key):
            value = json.loads(row[0]) if row[0] else None
            revs = json.loads(row[1]) if row[1] else {}
            return value, revs
        value, revs = [], {}
        for p, j, r in cur.execute("SELECT PART, JSON_TEXT, REV_JSON FROM TB_WBS_PART WHERE DATA_KEY = ? ORDER BY ORD, PART", (key,)).fetchall():
            if r:
                revs[p] = json.loads(r)
            if j is not None:
                value.extend(json.loads(j))
        return value, revs

    # 읽기 전용 경로(load · body_rows)의 풀어 둔 자료 — 같은 내용이면 JSON 을 다시 풀지 않음 (대형: 로그인 한 번의 3할)
    #  같은 내용 = 수정 시각 · 버전 · 글 길이가 같음. 저장하면 그 자료는 지움. 돌려준 값은 읽기만 할 것 (고치면 캐시가 바뀜)
    _VIEW_CACHE = {}
    _VIEW_MAX = 256

    # 읽기 결과 기억: 입력이 같은 객체(위 캐시에서 나온 값)이면 계산 결과를 그대로 — 입력이 바뀌면 객체가 달라 새로 계산
    _MEMO = {}

    @classmethod
    def _memo(cls, tag, inputs, fn):
        k = (tag, tuple(id(o) for o in inputs))
        hit = cls._MEMO.get(k)
        if hit and all(a is b for a, b in zip(hit[0], inputs)):
            return hit[1]
        out = fn()
        if len(cls._MEMO) >= 4096:
            cls._MEMO.clear()
        cls._MEMO[k] = (inputs, out)
        return out

    @classmethod
    def _forget(cls, key):
        """그 자료 묶음으로 만든 기억만 지움 (다른 묶음의 보기 결과는 그대로 — 저장이 잦아도 읽기가 다시 계산하지 않게)"""
        base = str(key).split("::")[-1]
        for k in [k for k in cls._MEMO if base in k[0]]:
            cls._MEMO.pop(k, None)

    @classmethod
    def _read_view(cls, cur, key):
        cur.execute("SELECT UPDATED_AT, VER, LENGTH(PART_REVS_JSON), LENGTH(JSON_TEXT) FROM TB_WBS_DATASET WHERE DATA_KEY = ?", (key,))
        head = cur.fetchone()
        if not head:
            return None, {}
        hit = cls._VIEW_CACHE.get(key)
        if hit and hit[0] == head:
            return hit[1], hit[2]
        if hit:
            cls._forget(key)   # 바뀐 자료 — 예전 값으로 만든 결과가 메모리에 남지 않게
        value, revs = cls._read_dataset(cur, key)
        if len(cls._VIEW_CACHE) >= cls._VIEW_MAX:
            cls._VIEW_CACHE.clear()
        cls._VIEW_CACHE[key] = (head, value, revs)
        return value, revs

    @classmethod
    def _touch(cls, cur, key, who, json_text=None, revs_text=None):
        """묶음 머리줄: 수정 시각 · 사람 · VER +1 (읽기 캐시가 바뀐 것을 알아봄)"""
        cls._VIEW_CACHE.pop(key, None)
        cls._forget(key)
        old = cur.execute("SELECT VER FROM TB_WBS_DATASET WHERE DATA_KEY = ?", (key,)).fetchone()
        db.upsert(cur, "TB_WBS_DATASET", {"DATA_KEY": key, "JSON_TEXT": json_text, "PART_REVS_JSON": revs_text,
                                           "UPDATED_AT": now_str(), "UPDATED_BY": who, "VER": int((old and old[0]) or 0) + 1}, ["DATA_KEY"])

    @classmethod
    def _write_dataset(cls, cur, key, value, revs, who):
        """묶음 통째로 쓰기 (처음 자료 · 초기화 · 복원 · 예전 모양 바꾸기). 평소 저장은 바뀐 파티션만 (_write_parts)"""
        if not cls._parted(key) or not isinstance(value, list):
            if cls._parted(key):   # 나눠 저장하는 묶음이 비어 있음(None)
                cur.execute("DELETE FROM TB_WBS_PART WHERE DATA_KEY = ?", (key,))
                cur.execute("DELETE FROM TB_WBS_BODY WHERE DATA_KEY = ?", (key,))
            cls._touch(cur, key, who, json.dumps(value, ensure_ascii=False), json.dumps(revs, ensure_ascii=False))
            return
        base = str(key).split("::")[-1]
        if base in BODY_FIELDS and cls._legacy(cur, key):   # 예전 모양: 머리만 있는 행에 본문 표(TB_WBS_BODY)의 본문을 다시 붙여 함께 옮김
            value = [dict(r, **b) if isinstance(r, dict) and (b := cls._read_bodies(cur, key, [r.get("id")]).get(str(r.get("id", "")))) and not r.get("_lite") else r
                     for r in value]
        kept = cls._read_bodies(cur, key) if base in BODY_FIELDS else {}
        cur.execute("DELETE FROM TB_WBS_PART WHERE DATA_KEY = ?", (key,))
        groups = split_groups(base, value)
        for ordn, (p, rows) in enumerate(groups.items()):
            heads, bodies = cls._split_rows(base, rows, kept)
            cur.execute("INSERT INTO TB_WBS_PART (DATA_KEY, PART, ORD, JSON_TEXT, BODY_JSON, REV_JSON) VALUES (?, ?, ?, ?, ?, ?)",
                        (key, p, ordn, json.dumps(heads, ensure_ascii=False), json.dumps(bodies, ensure_ascii=False) if bodies else None,
                         json.dumps(revs[p], ensure_ascii=False) if p in (revs or {}) else None))
        for p, r in (revs or {}).items():   # 지운 파티션의 버전 (다른 사람이 지운 것을 저장 충돌로 알아봄)
            if p not in groups:
                cur.execute("INSERT INTO TB_WBS_PART (DATA_KEY, PART, ORD, JSON_TEXT, BODY_JSON, REV_JSON) VALUES (?, ?, ?, NULL, NULL, ?)",
                            (key, p, len(groups), json.dumps(r, ensure_ascii=False)))
        cur.execute("DELETE FROM TB_WBS_BODY WHERE DATA_KEY = ?", (key,))
        cls._touch(cur, key, who)

    @classmethod
    def _write_parts(cls, cur, key, changed, revs, who):
        """바뀐 파티션만 쓰기 — changed = {파티션: 그 파티션의 행 목록 · 행 · None(지움)}. 나머지 파티션 줄은 그대로"""
        if not cls._parted(key) or cls._legacy(cur, key) or not cur.execute("SELECT 1 FROM TB_WBS_DATASET WHERE DATA_KEY = ?", (key,)).fetchone():
            value, _ = cls._read_dataset(cur, key)
            return cls._write_dataset(cur, key, merge_parts(str(key).split("::")[-1], value, changed), revs, who)
        base = str(key).split("::")[-1]
        kept = cls._read_bodies(cur, key, list(changed.keys())) if base in BODY_FIELDS else {}
        top = cur.execute("SELECT COALESCE(MAX(ORD), -1) FROM TB_WBS_PART WHERE DATA_KEY = ?", (key,)).fetchone()[0]
        for p, val in changed.items():
            rev = json.dumps(revs[p], ensure_ascii=False) if p in (revs or {}) else None
            old = cur.execute("SELECT ORD, JSON_TEXT IS NOT NULL FROM TB_WBS_PART WHERE DATA_KEY = ? AND PART = ?", (key, p)).fetchone()
            rows = val if isinstance(val, list) else ([val] if isinstance(val, dict) else [])
            if not rows:
                db.upsert(cur, "TB_WBS_PART", {"DATA_KEY": key, "PART": p, "ORD": old[0] if old else top + 1, "JSON_TEXT": None, "BODY_JSON": None, "REV_JSON": rev},
                          ["DATA_KEY", "PART"])
                continue
            if not (old and old[1]):   # 새 파티션(또는 지웠다 다시 생김) — 맨 뒤 (merge_parts 와 같은 순서)
                top += 1
            heads, bodies = cls._split_rows(base, rows, kept)
            db.upsert(cur, "TB_WBS_PART", {"DATA_KEY": key, "PART": p, "ORD": old[0] if (old and old[1]) else top,
                                           "JSON_TEXT": json.dumps(heads, ensure_ascii=False),
                                           "BODY_JSON": json.dumps(bodies, ensure_ascii=False) if bodies else None, "REV_JSON": rev}, ["DATA_KEY", "PART"])
        cls._touch(cur, key, who)

    @classmethod
    def _part_rows(cls, cur, key, only=None):
        """[(파티션 순서, 파티션, 행 목록)] — only 를 주면 그 파티션만 (지운 파티션은 빈 목록)"""
        if cls._parted(key) and not cls._legacy(cur, key):
            got = {p: (o, json.loads(j) if j else []) for p, o, j in cur.execute("SELECT PART, ORD, JSON_TEXT FROM TB_WBS_PART WHERE DATA_KEY = ?", (key,)).fetchall()
                   if only is None or p in only}
            out = [(o, p, rows) for p, (o, rows) in got.items()]
            return sorted(out, key=lambda x: (x[0] if x[0] is not None else 0, x[1]))
        value, _ = cls._read_dataset(cur, key)
        groups = split_groups(str(key).split("::")[-1], value if isinstance(value, list) else [])
        return [(i, p, rows) for i, (p, rows) in enumerate(groups.items()) if only is None or p in only]

    # ---- 본문 (BODY_FIELDS): 주간보고 · 회의 행의 본문 칸은 파티션 줄의 BODY_JSON 에 따로 (로그인 때는 머리만 보냄) ----
    @staticmethod
    def _split_rows(base, rows, kept):
        """행 목록 → (머리 목록, {행ID: 본문}). _lite 행(화면이 본문을 받지 않은 채 저장)은 저장된 본문(kept)을 그대로 둠"""
        fields = BODY_FIELDS.get(base)
        if not fields:
            return rows, {}
        heads, bodies = [], {}
        for r in rows:
            if not isinstance(r, dict):
                heads.append(r)
                continue
            h = dict(r)
            rid = str(h.get("id", "") or "")
            lite = h.pop("_lite", None)
            if lite and rid:
                for f in fields:
                    h.pop(f, None)
                if rid in kept:
                    bodies[rid] = kept[rid]
            else:
                body = {f: h.pop(f) for f in fields if f in h}
                if not rid:
                    h.update(body)   # ID 없는 행은 나눌 수 없음 — 머리에 그대로
                elif body:
                    bodies[rid] = body
                    h["_body"] = True
                    h["_bodyN"] = {f: len(v) for f, v in body.items() if isinstance(v, list)}
                    # 본문 내용 표식 — 화면이 이미 받은 본문이 지금과 같은지 (같으면 다시 받지 않음)
                    h["_bodyV"] = hashlib.sha1(json.dumps(body, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()[:16]
                else:
                    h.pop("_body", None)
                    h.pop("_bodyN", None)
                    h.pop("_bodyV", None)
            heads.append(h)
        return heads, bodies

    @classmethod
    def _read_bodies(cls, cur, key, ids=None):
        """{행ID: 본문} — ids 를 주면 그 행만 (본문 자료는 파티션 = 행 ID)"""
        legacy = cls._legacy(cur, key)
        table, col = ("TB_WBS_BODY", "ROW_ID") if legacy else ("TB_WBS_PART", "PART")
        text = "JSON_TEXT" if legacy else "BODY_JSON"
        if ids is None:
            rows = cur.execute(f"SELECT {col}, {text} FROM {table} WHERE DATA_KEY = ?", (key,)).fetchall()
        else:
            ids = [str(i) for i in ids]
            rows = []
            for i in range(0, len(ids), 500):
                chunk = ids[i:i + 500]
                rows += cur.execute(f"SELECT {col}, {text} FROM {table} WHERE DATA_KEY = ? AND {col} IN ({','.join('?' * len(chunk))})",
                                    [key] + chunk).fetchall()
        out = {}
        for rid, t in rows:
            if not t:
                continue
            v = json.loads(t)
            if legacy:
                out[rid] = v
            else:
                out.update(v)
        return out

    @classmethod
    def _with_bodies(cls, cur, key, rows, ids=None):
        """머리 + 본문 (ids 를 주면 그 행만 본문을 붙임). 붙인 행은 _lite 없음"""
        want = None if ids is None else {str(i) for i in ids}
        bodies = cls._read_bodies(cur, key, None if want is None else list(want))
        out = []
        for r in rows or []:
            rid = str(r.get("id", "")) if isinstance(r, dict) else ""
            if isinstance(r, dict) and rid in bodies and (want is None or rid in want):
                out.append(dict(r, **bodies[rid]))
            else:
                out.append(r)
        return out

    @staticmethod
    def lite_view(base, rows):
        """화면에 보낼 목록: 본문이 있는 행에 _lite 표시 (본문은 /api/db/body 로)"""
        if base not in BODY_FIELDS or not isinstance(rows, list):
            return rows
        return [dict(r, _lite=True) if isinstance(r, dict) and r.get("_body") else r for r in rows]

    @classmethod
    def body_rows(cls, key, ids, pid=DEFAULT_PROJECT, user=None):
        """열 때 부르는 본문: 권한으로 거른 목록에서 ids 행만 머리 + 본문"""
        if key not in BODY_FIELDS:
            raise AuthError("본문을 따로 불러오는 자료가 아닙니다.", 400)
        want = {str(i) for i in (ids or [])}
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = cls.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                cur = conn.cursor()
                value, r = cls._read_view(cur, dkey(pid, key))
                value, _ = own_rows(key, value, r, user, pid)
                if user:
                    value, _ = scope_view(key, value, {}, user, cls._read_view(cur, dkey(pid, "projectConfig"))[0] or {})
                rows = [x for x in (value or []) if isinstance(x, dict) and str(x.get("id", "")) in want]
                return cls._with_bodies(cur, dkey(pid, key), rows)
            finally:
                conn.close()

    @classmethod
    def fill_lite(cls, data, pid=DEFAULT_PROJECT):
        """화면이 보낸 자료(복원 지점 등)의 _lite 행을 서버의 본문으로 채움"""
        if not isinstance(data, dict):
            return data
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = cls.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                cur = conn.cursor()
                for base in BODY_FIELDS:
                    rows = data.get(base)
                    if not isinstance(rows, list) or not any(isinstance(x, dict) and x.get("_lite") for x in rows):
                        continue
                    ids = [str(x.get("id")) for x in rows if isinstance(x, dict) and x.get("_lite")]
                    full = cls._with_bodies(cur, dkey(pid, base), rows, ids)
                    data[base] = [{k: v for k, v in x.items() if k != "_lite"} if isinstance(x, dict) else x for x in full]
            finally:
                conn.close()
        return data

    # ---- 예전 DB: 자료 묶음 안에 든 본문을 TB_WBS_BODY 로 (몇 번 돌아도 같음) ----
    @classmethod
    def _upgrade_bodies(cls, conn):
        cur = conn.cursor()
        n = 0
        for (dk,) in cur.execute("SELECT DATA_KEY FROM TB_WBS_DATASET").fetchall():
            base = str(dk).split("::")[-1]
            if base not in BODY_FIELDS:
                continue
            value, revs = cls._read_dataset(cur, dk)
            if isinstance(value, list) and any(isinstance(r, dict) and any(f in r for f in BODY_FIELDS[base]) for r in value):
                cls._write_dataset(cur, dk, value, revs, "upgrade-body")
                n += 1
        conn.commit()
        if n:
            write_server_log(f"[UPGRADE] Moved weekly report / meeting bodies to TB_WBS_BODY ({n} dataset(s))")

    # ---- 예전 DB: 한 덩어리로 저장된 나눠 저장하는 묶음 → 파티션 줄 (몇 번 돌아도 같음) ----
    @classmethod
    def _upgrade_parts(cls, conn):
        cur = conn.cursor()
        n = 0
        for (dk, who) in cur.execute("SELECT DATA_KEY, UPDATED_BY FROM TB_WBS_DATASET WHERE JSON_TEXT IS NOT NULL").fetchall():
            if not cls._parted(dk):
                continue
            value, revs = cls._read_dataset(cur, dk)
            if isinstance(value, list):
                cls._write_dataset(cur, dk, value, revs, who or "upgrade-parts")
                n += 1
        conn.commit()
        if n:
            write_server_log(f"[UPGRADE] Stored datasets by partition ({n} dataset(s))")

    @staticmethod
    def public_value(key, value):
        """응답에서 암호 해시 제거"""
        if key == "projectUsers" and isinstance(value, list):
            return [{k: v for k, v in dict(u, pwdHash="").items() if k not in ("pwdReset",)} for u in value if isinstance(u, dict)]
        return value

    @classmethod
    def load(cls, keys=None, pid=DEFAULT_PROJECT, user=None, full=False):
        """full=True: 본문까지 (프로젝트 내보내기 · 서버 안 쓰임). 아니면 본문 자료는 머리만(_lite)"""
        keys = [k for k in (keys or DATASETS.keys()) if k in DATASETS]
        data, revs = {}, {}
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = cls.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                cur = conn.cursor()
                cfg = cls._read_view(cur, dkey(pid, "projectConfig"))[0] or {}
                deps = cls._read_view(cur, dkey(pid, "dependencyData"))[0] if "wbsData" in keys and user and not sees_all(user, cfg) else None
                u = user or {}
                for k in keys:
                    value, r = cls._read_view(cur, dkey(pid, k))
                    # 같은 자료 · 같은 보기 조건이면 앞 사람이 만든 결과를 그대로 (대형: 동시 로그인 때 사람마다 다시 거르지 않게)
                    who = (u.get("role"), u.get("subsystem"), u.get("empNo") if k in ("todosData", "staffingData") else "",
                           u.get("name") if k == "meetingsData" else "")
                    value, r = cls._memo(("own", pid, k) + who, (value, r), lambda: own_rows(k, value, r, user, pid))
                    if user:
                        view = bool(cfg.get("viewAllSubsystems"))
                        value, r = cls._memo(("scope", pid, k, view) + who, (value, r, deps), lambda: scope_view(k, value, r, user, cfg, deps))
                    if k in BODY_FIELDS and isinstance(value, list):
                        value = cls._with_bodies(cur, dkey(pid, k), value) if full else cls._memo(("lite", k), (value,), lambda: cls.lite_view(k, value))
                    if value is not None:
                        data[k] = cls._memo(("pub", k), (value,), lambda: cls.public_value(k, value))
                    revs[k] = r
            finally:
                conn.close()
        return data, revs

    @classmethod
    def get_users(cls):
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = cls.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                value, _ = cls._read_view(conn.cursor(), "projectUsers")   # 요청마다 부름(세션 갱신) — 읽기 캐시, 돌려준 값은 읽기만
                return value or []
            finally:
                conn.close()

    @classmethod
    def get_subsystem_names(cls, pid=DEFAULT_PROJECT):
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = cls.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                value, _ = cls._read_dataset(conn.cursor(), dkey(pid, "subsystemsMeta"))
                return [s.get("name") for s in (value or []) if isinstance(s, dict) and s.get("name")]
            finally:
                conn.close()

    @classmethod
    def save(cls, user, changes, force=False, pid=DEFAULT_PROJECT, guard=None):
        """changes = {key: {"parts": {part: rows|row|None}, "base": {part: rev}}}
        guard(cur) → 막힌 항목 목록 ([Workgroup] 체크아웃 잠금 — server/locks.py). 하나라도 있으면 아무것도 저장하지 않음"""
        who = f"{user.get('name', '')}({user['empNo']})"
        blocked = []
        with DB_LOCK:
            conn = cls.connect()
            try:
                cur = conn.cursor()
                if guard:
                    locked = guard(cur)
                    if locked:
                        conn.commit()
                        return {"ok": False, "locked": locked}
                current = {}
                conflicts = []
                row_conflicts = []
                row_refused = []
                accepted = {}
                for key, ch in (changes or {}).items():
                    if key not in DATASETS or not isinstance(ch, dict):
                        continue
                    # 저장본은 읽기 캐시에서 (다시 풀지 않음) — 고치지 않고 새 목록 · 새 행으로만 다룸. 버전표는 복사해서 고침
                    value, revs = cls._read_view(cur, dkey(pid, key))
                    revs = dict(revs or {})
                    current[key] = (value, revs)
                    server_parts = split_parts(key, value) if value is not None else {}
                    parts = ch.get("parts") or {}
                    base = ch.get("base") or {}
                    ok_parts = {}
                    cfg_now = (cls._read_view(cur, dkey(pid, "projectConfig"))[0] or {}) if key in ("wbsData", "meetingsData", "weeklyReportsData") else {}
                    for p, incoming in parts.items():
                        if isinstance(incoming, list):
                            incoming = [x for x in incoming if not (isinstance(x, dict) and x.get("_ref"))]   # 보기용 요약 행은 저장하지 않음
                        # 보는 범위 밖의 행(회의 · 주간보고)을 ID 로 덮어쓰지 못하게
                        if key in ("meetingsData", "weeklyReportsData") and isinstance(server_parts.get(p), dict) and not sees_all(user, cfg_now) \
                                and not row_visible(key, server_parts.get(p), user):
                            blocked.append(f"{key}[{p}]")
                            continue
                        # WBS 상위 레벨(1 ~ N) 행의 추가 · 삭제 · 이름 · (수동) 가중치는 PM 만 — 일정은 하위에서 계산되어 보지 않음
                        if key == "wbsData" and allows(user["role"], "upperLock") and not (user["role"] == "LEAD" and cfg_now.get("leadUpperEdit")):
                            n = to_int(cfg_now.get("upperLevel")) or PERM["upperLevel"]
                            if upper_changed(incoming if isinstance(incoming, list) else [], server_parts.get(p) or [], n,
                                             cfg_now.get("wbsWeightMode") == "MANUAL"):
                                blocked.append(f"{key}[{p}] (상위 레벨)")
                                continue
                        # 고객 PMO: 기준선 변경안 확정 · 반려만 (그 밖의 프로젝트 설정은 서버 값 그대로)
                        if key == "projectConfig" and allows(user["role"], "baselineConfirm") and not can_write(user, key, p, None) \
                                and baseline_only(incoming, server_parts.get(p)):
                            ok_parts[p] = dict(server_parts.get(p), baselines=incoming["baselines"])
                            if int(base.get(p, 0) or 0) != int((revs.get(p) or {}).get("rev", 0)) and not force:
                                info = revs.get(p) or {}
                                conflicts.append({"key": key, "part": p, "by": info.get("by", ""), "at": info.get("at", "")})
                            continue
                        row_for_perm = incoming if isinstance(incoming, dict) else server_parts.get(p)
                        if DATASETS[key]["scope"] == "weekly" and incoming is None:
                            row_for_perm = server_parts.get(p)
                        if not can_write(user, key, p, row_for_perm if isinstance(row_for_perm, dict) else None):
                            blocked.append(f"{key}[{p}]")
                            continue
                        # 주간보고: 다른 서브시스템 보고서로 바꿔 쓰기 방지 / 할 일: 다른 사람 항목을 내 것으로 덮어쓰기 방지
                        if DATASETS[key]["scope"] in ("weekly", "personal") and isinstance(server_parts.get(p), dict) and not can_write(user, key, p, server_parts.get(p)):
                            blocked.append(f"{key}[{p}]")
                            continue
                        if key == "projectUsers":
                            incoming = cls._sanitize_user_row(user, p, incoming, server_parts.get(p), pid)
                            if isinstance(incoming, str):   # 막은 까닭
                                blocked.append(f"{key}[{p}]" + (f" ({incoming[6:]})" if incoming.startswith("BLOCK:") else ""))
                                continue
                        # 행 단위 규칙: 자기 등록만 지우기 · 남의 회의는 내 Action Item 만 · 남의 글은 댓글만 … — 남의 행은 서버 값 그대로
                        incoming, reverted = row_filter(key, user, incoming, server_parts.get(p))
                        if reverted:
                            blocked.append(f"{key}[{p}] (남의 항목 {reverted}건은 그대로 둠)")
                        if same_rows(incoming, server_parts.get(p)):   # 되돌리고 나니 바뀐 것이 없음 (순서만 다른 것도 같게)
                            continue
                        server_rev = (revs.get(p) or {}).get("rev", 0)
                        if int(base.get(p, 0) or 0) != int(server_rev) and not force:
                            info = revs.get(p) or {}
                            conflicts.append({"key": key, "part": p, "by": info.get("by", ""), "at": info.get("at", "")})
                        ok_parts[p] = self_stamp(key, user, incoming, server_parts.get(p))
                    # 허용 칸만 고치는 역할(멤버: WBS 실적 · 상태 칸) — 체크아웃 · 파티션 버전 없이 행 단위로 반영
                    for p, items in (ch.get("patch") or {}).items():
                        whole = DATASETS[key]["part"] is None   # 통째 자료(투입 인력): 행마다 담당 확인은 apply_patch
                        if p in ok_parts or not field_only(user["role"], key) \
                                or not (whole or (allows(user["role"], "subsystemOwn") and owns(user.get("subsystem"), p))) \
                                or not isinstance(server_parts.get(p), list):
                            blocked.append(f"{key}[{p}]")
                            continue
                        rows, rc, refused = apply_patch(key, user, server_parts.get(p), items, now_str())
                        row_conflicts += [dict(c, key=key, part=p) for c in rc]
                        row_refused += [dict(x, key=key, part=p) for x in refused]
                        if refused:
                            blocked.append(f"{key}[{p}] ({len(refused)}행: 담당 Task · 허용 칸 아님)")
                        if rows != server_parts.get(p):
                            ok_parts[p] = rows
                    if ok_parts:
                        accepted[key] = ok_parts
                if conflicts and not force:
                    return {"ok": False, "conflict": True, "conflicts": conflicts}

                out_data, out_revs = {}, {}
                events = []
                hist_add = []
                for key, ok_parts in accepted.items():
                    value, revs = current[key]
                    for p in ok_parts:   # 진척률 보정은 바뀐 파티션만 (나머지 행은 저장본 그대로 — 캐시 객체를 고치지 않음)
                        ok_parts[p] = clamp_progress(key, [dict(r) if isinstance(r, dict) else r for r in ok_parts[p]]) if isinstance(ok_parts[p], list) else ok_parts[p]
                    merged = merge_parts(key, value, ok_parts)
                    events += audit_diff(key, value, merged, pid)
                    if key in history.KEYS:   # 변경 이력: 바뀌기 전 행 (주간보고 스냅샷은 이것으로 그 시각의 목록을 다시 만듦)
                        hist_add += history.changes(key, value if isinstance(value, list) else [], merged if isinstance(merged, list) else [],
                                                    now_str(), user.get("name") or user["empNo"])
                    for p in ok_parts:
                        revs[p] = {"rev": int((revs.get(p) or {}).get("rev", 0)) + 1, "by": who, "at": now_str()}
                    if cls._parted(key):   # 바뀐 파티션 줄만 씀 (나머지 서브시스템 · 행은 그대로)
                        sp = split_parts(key, merged) if isinstance(merged, list) else {}
                        cls._write_parts(cur, dkey(pid, key), {p: sp.get(p) for p in ok_parts}, revs, who)
                    else:
                        cls._write_dataset(cur, dkey(pid, key), merged, revs, who)
                    stored, _ = cls._read_view(cur, dkey(pid, key))   # 본문을 뗀 머리 (본문 자료) — 다음 읽기도 이 캐시를 씀
                    out_data[key], out_revs[key] = own_rows(key, cls.public_value(key, cls.lite_view(key, stored)), revs, user, pid)
                    cfg_out = cls._read_view(cur, dkey(pid, "projectConfig"))[0] or {}
                    deps_out = cls._read_view(cur, dkey(pid, "dependencyData"))[0] if key == "wbsData" else None
                    out_data[key], out_revs[key] = scope_view(key, out_data[key], out_revs[key], user, cfg_out, deps_out)
                    if key == "projectConfig" and isinstance(merged, dict) and merged.get("projectName"):
                        cur.execute("UPDATE TB_PROJECT SET PROJECT_NAME = ? WHERE PROJECT_ID = ?", (str(merged["projectName"])[:100], pid))
                if hist_add:
                    hv, hr = cls._read_view(cur, dkey(pid, "historyData"))
                    hv, hr = (hv if isinstance(hv, list) else []) + hist_add, dict(hr or {})
                    touched = {e["system"] for e in hist_add}
                    for p in touched:
                        hr[p] = {"rev": int((hr.get(p) or {}).get("rev", 0)) + 1, "by": who, "at": now_str()}
                    hsp = split_parts("historyData", hv)
                    cls._write_parts(cur, dkey(pid, "historyData"), {p: hsp.get(p) for p in touched}, hr, who)   # 이력이 붙은 서브시스템만
                    hv, hr = cls._read_view(cur, dkey(pid, "historyData"))
                    cfg_h = cls._read_view(cur, dkey(pid, "projectConfig"))[0] or {}
                    out_data["historyData"], out_revs["historyData"] = scope_view("historyData", hv, hr, user, cfg_h)
                cls._write_mirror(cur, accepted.keys(), pid, {k: set(v) for k, v in accepted.items()})
                conn.commit()
                return {"ok": True, "data": out_data, "revs": out_revs, "blocked": blocked, "audit": events, "rowConflicts": row_conflicts, "rowRefused": row_refused,
                        "message": f"저장 완료 ({', '.join(out_data.keys()) or '변경 없음'})"}
            finally:
                conn.close()

    @staticmethod
    def _clean_project_roles(value):
        out = {}
        if isinstance(value, dict):
            for k, v in value.items():
                if isinstance(v, dict) and str(k) and set(str(k)) <= PROJECT_ID_CHARS:
                    role = normalize_role(v.get("role"))
                    out[str(k)] = {"role": "PM" if role == "SYS_ADMIN" else role, "subsystem": str(v.get("subsystem") or "ALL")[:200],
                                   "dept": str(v.get("dept") or "")[:100]}
                    if v.get("noDownload") and out[str(k)]["role"] != "PM":
                        out[str(k)]["noDownload"] = True   # 다운로드 제한 (프로젝트별)
        return out

    @staticmethod
    def _sanitize_user_row(user, part, incoming, stored, pid=DEFAULT_PROJECT):
        """[v3.0.0] 사용자 정보는 프로젝트별 (계정·암호는 하나):
        - 이 프로젝트에서 바뀌는 것은 그 프로젝트의 참여 정보(projectRoles[pid] = 역할·담당·부서)와 이름·언어·암호 초기화뿐
        - 삭제 = 이 프로젝트에서 빼기 (다른 프로젝트 참여가 없으면 계정 삭제)
        - 다른 프로젝트에만 있는 멤버 ID는 관리자만 이 프로젝트에 추가 가능 (그 밖에는 [다른 프로젝트에서 복사] 사용)
        - 관리자 계정은 관리자만 고침 · 암호는 계정 하나를 여러 프로젝트가 함께 쓰므로, 다른 프로젝트에도 참여하는 멤버는 관리자만 바꿈
          (PM 이 남의 암호를 정해 관리자나 다른 프로젝트 PM 으로 들어가지 못하게)"""
        is_admin = user.get("baseRole", user["role"]) == "SYS_ADMIN"
        manager = user["role"] in MANAGER_ROLES
        stored_admin = is_sys_admin(stored)
        if incoming is None:
            if not manager or str(part).lower() == "admin" or not stored:
                return "BLOCK"
            if str(part).lower() == str(user.get("empNo", "")).lower():
                return "BLOCK:자기 자신은 뺄 수 없습니다"
            if stored_admin:
                return None if is_admin else "BLOCK"
            pr = Store._clean_project_roles(stored.get("projectRoles"))
            pr.pop(pid, None)
            if not pr:
                return None  # 마지막 프로젝트에서 빠지면 계정 삭제
            return dict(stored, projectRoles=pr)
        row = dict(incoming)
        own = str(part).lower() == str(user.get("empNo", "")).lower()
        if stored_admin and not is_admin:
            return "BLOCK:관리자 계정은 관리자만 고칩니다"
        if stored and not stored_admin and not membership(stored, pid) and not is_admin:
            return "BLOCK"  # 다른 프로젝트 사용자를 이 프로젝트에서 덮어쓰기 방지
        if own and manager and not is_admin and isinstance(row.get("projectRoles"), dict):   # 자기 역할 바꾸기 · 자기 빼기 (PM 이 없는 프로젝트가 되지 않게)
            mine = Store._clean_project_roles(row["projectRoles"]).get(pid) or {}
            if mine.get("role") != normalize_role((membership(stored, pid) or {}).get("role")):
                return "BLOCK:자기 역할은 스스로 바꿀 수 없습니다"
        # 관리자 지정·해제는 관리자만
        want_admin = normalize_role(row.get("role")) == "SYS_ADMIN"
        if not is_admin:
            want_admin = stored_admin
        # 참여 정보: 다른 프로젝트 항목은 보존하고 이 프로젝트 항목만 반영
        pr = dict(Store._clean_project_roles((stored or {}).get("projectRoles")))
        new_pr = Store._clean_project_roles(row.get("projectRoles"))
        row.pop("_new", None)
        if not want_admin:
            if pid in new_pr:
                pr[pid] = new_pr[pid]
            elif stored and pid in pr and manager and isinstance(row.get("projectRoles"), dict):
                pr.pop(pid)  # 이 프로젝트에서 빼기 (참여 정보를 지운 채 저장)
            elif not stored or pid not in pr:
                pr[pid] = {"role": normalize_role(row.get("role")) if normalize_role(row.get("role")) != "SYS_ADMIN" else "MEMBER",
                           "subsystem": str(row.get("subsystem") or "ALL")[:200], "dept": str(row.get("dept") or "")[:100]}
        row["projectRoles"] = pr
        row["role"] = "SYS_ADMIN" if want_admin else (normalize_role(row.get("role")) if is_admin and stored is None else normalize_role((stored or row).get("role")))
        if row["role"] == "SYS_ADMIN" and not want_admin:
            row["role"] = "MEMBER"
        reset = bool(row.pop("pwdReset", False)) and manager
        incoming_pwd = str(row.pop("pwdHash", "") or "")
        row.pop("pwdTemp", None)
        if (reset or is_client_hash(incoming_pwd)) and manager and not is_admin and not own \
                and [k for k in Store._clean_project_roles((stored or {}).get("projectRoles")) if k != pid]:
            return "BLOCK:다른 프로젝트에도 참여하는 멤버라 암호는 관리자만 바꿉니다"
        if reset:
            row["pwdHash"] = ""  # 관리자/PM 암호 초기화 → 기본값(1234), 다음 멤버 선택 시 변경 필수
            row["pwdTemp"] = False
        elif manager and is_client_hash(incoming_pwd):
            row["pwdHash"] = make_pwd_record(incoming_pwd)  # 관리자가 지정한 임시 암호
            row["pwdTemp"] = True
        else:
            row["pwdHash"] = (stored or {}).get("pwdHash", "")
            row["pwdTemp"] = bool((stored or {}).get("pwdTemp", False))
        if not manager:
            if not stored:
                return "BLOCK"
            safe = dict(stored)
            for f in USER_SELF_FIELDS:
                if f in row:
                    safe[f] = row[f]
            row = safe
        if str(part).lower() == "admin":
            row["role"] = "SYS_ADMIN"
        return row

    @classmethod
    def copy_users(cls, user, src, dst, emp_nos=None):
        """[v3.0.0] 다른 프로젝트의 사용자(참여 정보: 역할·담당·부서)를 이 프로젝트로 복사. 이미 참여 중인 사용자는 건너뜀"""
        if src == dst:
            raise AuthError("같은 프로젝트에서는 복사할 수 없습니다.", 400)
        wanted = {str(e).lower() for e in emp_nos} if isinstance(emp_nos, list) else None
        copied, skipped = [], []
        with DB_LOCK:
            conn = cls.connect()
            try:
                cur = conn.cursor()
                users, revs = cls._read_dataset(cur, "projectUsers")
                for u in users or []:
                    a = membership(u, src)
                    emp = str(u.get("empNo", ""))
                    if is_sys_admin(u) or not a or (wanted is not None and emp.lower() not in wanted):
                        continue
                    if membership(u, dst):
                        skipped.append(emp)
                        continue
                    u.setdefault("projectRoles", {})[dst] = dict(Store._clean_project_roles({src: a})[src])
                    revs[emp] = {"rev": int((revs.get(emp) or {}).get("rev", 0)) + 1, "by": f"copy({src}->{dst}) {user['empNo']}", "at": now_str()}
                    copied.append(emp)
                if copied:
                    cls._write_dataset(cur, "projectUsers", users, revs, user["empNo"])
                    cls._write_mirror(cur, ["projectUsers"], dst)
                    conn.commit()
            finally:
                conn.close()
        return copied, skipped

    @classmethod
    def project_members(cls, pid):
        users = cls.get_users()
        return [{"empNo": u.get("empNo"), "name": u.get("name"), **membership(u, pid)} for u in users if not is_sys_admin(u) and membership(u, pid)]

    # ---- 외부 조회용 관계형 미러 테이블 (프로젝트별, PROJECT_ID 컬럼) ----
    @classmethod
    def _write_mirror(cls, cur, keys, pid=DEFAULT_PROJECT, parts=None):
        """외부 조회용 관계형 표. parts = {자료: 저장한 파티션} 이면 그 파티션 줄만 다시 씀 (없으면 통째로)"""
        keys = set(keys)
        if "projectUsers" in keys or "theme" in keys:
            # 공통 데이터가 바뀌면 모든 프로젝트의 설정 미러(사용자 목록 포함)를 갱신
            pids = [r[0] for r in cur.execute("SELECT PROJECT_ID FROM TB_PROJECT").fetchall()] or [pid]
            for other in pids:
                if other != pid:
                    cls._write_mirror(cur, {"projectConfig"}, other)
            keys.add("projectConfig")
        get = lambda k: (cls._read_dataset(cur, dkey(pid, k))[0] or [])  # noqa: E731
        txt = lambda r, f: "" if r.get(f) is None else r.get(f)  # noqa: E731 — 빈 값(null)이 NOT NULL 칸 · 다음 저장을 막지 않게
        num = lambda v: float(v or 0) if str(v or "0").replace(".", "", 1).replace("-", "", 1).isdigit() else 0.0  # noqa: E731
        if keys & {"projectConfig", "standardDeliverablesMeta"}:
            cfg = cls._read_dataset(cur, dkey(pid, "projectConfig"))[0] or {}
            theme = cls._read_dataset(cur, "theme")[0] or "light"
            cur.execute("DELETE FROM TB_WBS_CONFIG WHERE PROJECT_ID = ?", (pid,))
            cur.execute(
                "INSERT INTO TB_WBS_CONFIG VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (pid, cfg.get("projectStartDate", ""), cfg.get("projectEndDate", ""), cfg.get("reportDate", ""),
                 to_int(cfg.get("weekStartDay"), 5), theme, json.dumps(cfg.get("holidays", []), ensure_ascii=False),
                 json.dumps(get("standardDeliverablesMeta"), ensure_ascii=False), json.dumps(cfg, ensure_ascii=False),
                 json.dumps(Store.public_value("projectUsers", cls._read_dataset(cur, "projectUsers")[0] or []), ensure_ascii=False), now_str()),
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
            groups = cls._part_rows(cur, dkey(pid, k), only)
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

    # ---- [v1.0.10] 프로젝트 목록 / 생성 / 수정 / 삭제 ----
    @staticmethod
    def _project_row(r):
        return {"id": r[0], "name": r[1] or r[0], "status": r[2] or "ACTIVE", "restricted": bool(r[3]),
                "members": json.loads(r[4] or "[]"), "createdAt": r[5] or "", "createdBy": r[6] or "", "sort": r[7] or 0}

    @classmethod
    def list_projects(cls):
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = cls.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                rows = conn.execute("SELECT PROJECT_ID, PROJECT_NAME, STATUS, RESTRICTED, MEMBERS_JSON, CREATED_AT, CREATED_BY, SORT_ORDER "
                                    "FROM TB_PROJECT ORDER BY SORT_ORDER, CREATED_AT").fetchall()
            finally:
                conn.close()
        return [cls._project_row(r) for r in rows]

    @classmethod
    def get_project(cls, pid):
        return next((p for p in cls.list_projects() if p["id"] == pid), None)

    @staticmethod
    def new_project_id(used):
        """내부 번호: 다시 쓰지 않고 다른 PC · 서버에서 만든 것과도 겹치지 않음 (화면 ProjectContext.newId 와 같은 꼴).
        사람이 보고 바꾸는 번호는 약칭(projectConfig.fileCode) — 내부 번호는 저장 열쇠라 바꾸지 않음"""
        while True:
            pid = f"PRJ_{format(int(time.time() * 1000), 'X')}_{uuid.uuid4().hex[:6].upper()}"
            if pid not in used:
                return pid

    @classmethod
    def project_codes(cls, pids):
        """{프로젝트: 약칭} — 프로젝트 목록 표시용"""
        with READ_NO_LOCK:
            conn = cls.connect()
            conn.execute("BEGIN")
            try:
                cur = conn.cursor()
                return {p: str((cls._read_view(cur, dkey(p, "projectConfig"))[0] or {}).get("fileCode") or "") for p in pids}
            finally:
                conn.close()

    @classmethod
    def create_project(cls, user, req):
        name = str(req.get("name") or "").strip()[:100]
        if not name:
            raise AuthError("프로젝트 이름을 입력하세요.", 400)
        start = str(req.get("startDate") or "")[:10]
        end = str(req.get("endDate") or "")[:10]
        if not (len(start) == 10 and len(end) == 10 and start <= end):
            raise AuthError("프로젝트 시작일과 종료일을 확인하세요.", 400)
        copy_from = str(req.get("copyFrom") or "")
        with DB_LOCK:
            conn = cls.connect()
            try:
                cur = conn.cursor()
                ids = [r[0] for r in cur.execute("SELECT PROJECT_ID FROM TB_PROJECT").fetchall()]
                pid = cls.new_project_id(ids)
                src_cfg, src_subs, src_std = {}, [], None
                if copy_from and copy_from in ids:
                    src_cfg = cls._read_dataset(cur, dkey(copy_from, "projectConfig"))[0] or {}
                    src_subs = cls._read_dataset(cur, dkey(copy_from, "subsystemsMeta"))[0] or []
                    src_std = cls._read_dataset(cur, dkey(copy_from, "standardDeliverablesMeta"))[0]
                with_subs = bool(req.get("copySubsystems", True))   # 도메인 · 서브시스템 목록은 고를 때만 (화면 ProjectManager._template 과 같음)
                drop = DATASETS["projectConfig"]["copyDrop"] + ([] if with_subs else DATASETS["projectConfig"]["copySubs"])
                cfg = {k: v for k, v in src_cfg.items() if k not in drop}
                cfg.update({"projectName": name, "projectStartDate": start, "projectEndDate": end, "reportDate": start})
                if req.get("code"):
                    cfg["fileCode"] = str(req["code"]).strip()[:20]
                # [v3.0.0] 소통 채널은 프로젝트별: 전체 + 이 프로젝트의 서브시스템
                subs_for_ch = src_subs if with_subs else []
                cfg["channels"] = ["전체"] + [str(x.get("code") or x.get("name")) for x in subs_for_ch if isinstance(x, dict) and (x.get("code") or x.get("name"))]
                data = {
                    "projectConfig": cfg,
                    "subsystemsMeta": subs_for_ch,
                    "wbsData": [], "deliverablesData": [], "reqMasterData": [], "vocData": [], "defectData": [], "patchData": [], "dependencyData": [], "riskData": [], "historyData": [], "staffingData": [],
                    "noticesData": [], "communicationsData": [], "meetingsData": [], "weeklyReportsData": [], "todosData": [],
                }
                if src_std is not None:
                    data["standardDeliverablesMeta"] = src_std
                for key, value in data.items():
                    cls._write_dataset(cur, dkey(pid, key), value,
                                       {p: {"rev": 1, "by": "create", "at": now_str()} for p in split_parts(key, value)}, user["empNo"])
                members = [user["empNo"]] if req.get("restricted") else []
                cur.execute("INSERT INTO TB_PROJECT VALUES (?, ?, 'ACTIVE', ?, ?, ?, ?, ?)",
                            (pid, name, 1 if req.get("restricted") else 0, json.dumps(members), now_str(), user["empNo"], len(ids)))
                # 만든 사람이 관리자가 아니면 새 프로젝트의 PM 으로 지정
                if user.get("baseRole", user["role"]) != "SYS_ADMIN":
                    users, revs = cls._read_dataset(cur, "projectUsers")
                    me = next((u for u in users or [] if str(u.get("empNo", "")).lower() == user["empNo"].lower()), None)
                    if me is not None:
                        me.setdefault("projectRoles", {})[pid] = {"role": "PM", "subsystem": "ALL"}
                        revs[me["empNo"]] = {"rev": int((revs.get(me["empNo"]) or {}).get("rev", 0)) + 1, "by": "create-project", "at": now_str()}
                        cls._write_dataset(cur, "projectUsers", users, revs, user["empNo"])
                cls._write_mirror(cur, DATASETS.keys(), pid)
                conn.commit()
            finally:
                conn.close()
        return cls.get_project(pid)

    @classmethod
    def update_project(cls, pid, req, is_admin):
        p = cls.get_project(pid)
        if not p:
            raise AuthError("프로젝트를 찾을 수 없습니다.", 404)
        name = str(req.get("name") if req.get("name") is not None else p["name"]).strip()[:100] or p["name"]
        status = req.get("status") if req.get("status") in ("ACTIVE", "ARCHIVED") else p["status"]
        restricted = bool(req.get("restricted")) if "restricted" in req else p["restricted"]
        members = req.get("members") if isinstance(req.get("members"), list) else p["members"]
        members = [str(m)[:30] for m in members][:500]
        if pid == DEFAULT_PROJECT:
            restricted, status = False, "ACTIVE"  # 기본 프로젝트는 항상 공개·사용 중
        if not is_admin and p["status"] == "ARCHIVED":
            raise AuthError("보관된 프로젝트는 읽기 전용입니다.", 403, "PROJECT_ARCHIVED")
        if status != p["status"] and not is_admin:
            raise AuthError("보관/복원은 관리자만 할 수 있습니다.", 403)
        with DB_LOCK:
            conn = cls.connect()
            try:
                cur = conn.cursor()
                cur.execute("UPDATE TB_PROJECT SET PROJECT_NAME = ?, STATUS = ?, RESTRICTED = ?, MEMBERS_JSON = ? WHERE PROJECT_ID = ?",
                            (name, status, 1 if restricted else 0, json.dumps(members, ensure_ascii=False), pid))
                if name != p["name"]:
                    cfg, revs = cls._read_dataset(cur, dkey(pid, "projectConfig"))
                    if isinstance(cfg, dict):
                        cfg["projectName"] = name
                        revs[WHOLE] = {"rev": int((revs.get(WHOLE) or {}).get("rev", 0)) + 1, "by": "rename", "at": now_str()}
                        cls._write_dataset(cur, dkey(pid, "projectConfig"), cfg, revs, "rename")
                conn.commit()
            finally:
                conn.close()
        return cls.get_project(pid)

    @classmethod
    def delete_project(cls, pid):
        if pid == DEFAULT_PROJECT:
            raise AuthError("기본 프로젝트는 삭제할 수 없습니다.", 400)
        if not cls.get_project(pid):
            raise AuthError("프로젝트를 찾을 수 없습니다.", 404)
        with DB_LOCK:
            conn = cls.connect()
            try:
                cur = conn.cursor()
                cur.execute("DELETE FROM TB_WBS_DATASET WHERE DATA_KEY LIKE ?", (pid + "::%",))
                cur.execute("DELETE FROM TB_WBS_BODY WHERE DATA_KEY LIKE ?", (pid + "::%",))
                cur.execute("DELETE FROM TB_WBS_PART WHERE DATA_KEY LIKE ?", (pid + "::%",))
                for t in ("TB_WBS_CONFIG", "TB_WBS_SUBSYSTEM", "TB_WBS_TASK", "TB_WBS_DELIVERABLE", "TB_WBS_REQ", "TB_WBS_VOC",
                          "TB_WBS_NOTICE", "TB_WBS_COMMUNICATION", "TB_WBS_CHAT"):
                    cur.execute(f"DELETE FROM {t} WHERE PROJECT_ID = ?", (pid,))
                cur.execute("DELETE FROM TB_PROJECT WHERE PROJECT_ID = ?", (pid,))
                users, revs = cls._read_dataset(cur, "projectUsers")
                changed = False
                for u in users or []:
                    if isinstance(u.get("projectRoles"), dict) and pid in u["projectRoles"]:
                        u["projectRoles"].pop(pid)
                        changed = True
                if changed:
                    cls._write_dataset(cur, "projectUsers", users, revs, "delete-project")
                conn.commit()
            finally:
                conn.close()

    # ---- 사용자 등록 / 암호 ----
    @classmethod
    def register_user(cls, new_user, pid=None):
        emp = str(new_user.get("empNo", "")).strip()
        if not EMP_NO_RE.match(emp):
            raise AuthError("멤버 ID는 영문/숫자/_.- 2~30자로 입력하세요.", 400)
        pwd = str(new_user.get("pwdHash", "")).lower()
        if not is_client_hash(pwd) or hmac.compare_digest(pwd, DEFAULT_PWD_HASH):
            raise AuthError("암호 형식이 올바르지 않습니다.", 400)
        row = {
            "empNo": emp,
            "name": str(new_user.get("name", "")).strip()[:50] or emp,
            "role": "VIEWER",  # 자가 등록은 조회만 — 관리자 · PM 이 역할을 올려 줌
            # 스스로 고른 담당은 하나만 · 전체(ALL)는 안 됨 — 비우면 미지정("-": 공통 자료와 다른 서브시스템 요약만 봄)
            "subsystem": next((x.strip() for x in str(new_user.get("subsystem", "")).split(",") if x.strip() and x.strip() != "ALL"), "-")[:50],
            "dept": str(new_user.get("dept", "")).strip()[:100],
            "pwdHash": make_pwd_record(pwd),
            "lang": "en" if new_user.get("lang") == "en" else "ko",
            "registeredAt": now_str(),
        }
        # [v3.0.0] 자가 등록은 멤버 선택 화면에서 고른 프로젝트의 일반 사용자로
        project = cls.get_project(pid) if pid else None
        if not project or project.get("status") == "ARCHIVED":
            raise AuthError("가입할 프로젝트를 선택하세요.", 400)
        row["projectRoles"] = {project["id"]: {"role": "VIEWER", "subsystem": row["subsystem"], "dept": row["dept"]}}
        with DB_LOCK:
            conn = cls.connect()
            try:
                cur = conn.cursor()
                users, revs = cls._read_dataset(cur, "projectUsers")
                users = users or []
                if any(str(u.get("empNo", "")).lower() == emp.lower() for u in users):
                    raise AuthError(f"이미 등록된 멤버 ID({emp})입니다.", 409)
                users.append(row)
                revs[emp] = {"rev": int((revs.get(emp) or {}).get("rev", 0)) + 1, "by": f"self-register({emp})", "at": now_str()}
                cls._write_dataset(cur, "projectUsers", users, revs, f"self-register({emp})")
                cls._write_mirror(cur, ["projectUsers"])
                conn.commit()
            finally:
                conn.close()
        return row

    @classmethod
    def change_password(cls, emp, old_hash, new_hash):
        new_hash = str(new_hash or "").lower()
        if not is_client_hash(new_hash):
            raise AuthError("암호 형식이 올바르지 않습니다.", 400)
        if hmac.compare_digest(new_hash, DEFAULT_PWD_HASH) or hmac.compare_digest(new_hash, str(old_hash or "").lower()):
            raise AuthError("초기 암호나 현재 암호와 다른 새 암호를 입력하세요.", 400)
        with DB_LOCK:
            conn = cls.connect()
            try:
                cur = conn.cursor()
                users, revs = cls._read_dataset(cur, "projectUsers")
                target = next((u for u in (users or []) if str(u.get("empNo", "")).lower() == emp.lower()), None)
                if not target:
                    raise AuthError("사용자를 찾을 수 없습니다.", 404)
                if not verify_pwd(target.get("pwdHash"), old_hash):
                    raise AuthError("현재 암호가 일치하지 않습니다.", 403)
                target["pwdHash"] = make_pwd_record(new_hash)
                target["pwdTemp"] = False
                target["pwdChangedAt"] = now_str()
                key = target["empNo"]
                revs[key] = {"rev": int((revs.get(key) or {}).get("rev", 0)) + 1, "by": f"password({emp})", "at": now_str()}
                cls._write_dataset(cur, "projectUsers", users, revs, emp)
                conn.commit()
            finally:
                conn.close()

    @classmethod
    def self_reset_password(cls, emp):
        """[v3.0.2] 멤버 선택 화면 암호 초기화 → 기본값(1234), 다음 멤버 선택 때 변경 필수"""
        with DB_LOCK:
            conn = cls.connect()
            try:
                cur = conn.cursor()
                users, revs = cls._read_dataset(cur, "projectUsers")
                target = next((u for u in (users or []) if str(u.get("empNo", "")).lower() == emp.lower()), None)
                if not target:
                    raise AuthError(f"등록되지 않은 멤버 ID({emp})입니다.", 404)
                if is_sys_admin(target):   # 본인 확인이 없는 경로라 관리자 권한을 넘겨주게 됨
                    raise AuthError("관리자 계정은 이 화면에서 초기화할 수 없습니다. 다른 관리자에게 요청하세요.", 403, "RESET_ADMIN")
                target["pwdHash"] = ""
                target["pwdTemp"] = False
                target["pwdChangedAt"] = now_str()
                key = target["empNo"]
                revs[key] = {"rev": int((revs.get(key) or {}).get("rev", 0)) + 1, "by": f"password-reset({emp})", "at": now_str()}
                cls._write_dataset(cur, "projectUsers", users, revs, emp)
                conn.commit()
            finally:
                conn.close()

    # ---- 채팅 ----
    @classmethod
    def chat_list(cls, channel, pid=DEFAULT_PROJECT):
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = cls.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                cur = conn.cursor()
                sql = "SELECT MSG_ID, CHANNEL, SENDER_NAME, SENDER_EMP_NO, USER_ROLE, MESSAGE, CREATED_AT FROM TB_WBS_CHAT"
                if channel == "전체":
                    cur.execute(sql + " WHERE PROJECT_ID = ? ORDER BY CREATED_AT DESC LIMIT 300", (pid,))
                else:
                    cur.execute(sql + " WHERE PROJECT_ID = ? AND CHANNEL = ? ORDER BY CREATED_AT DESC LIMIT 300", (pid, channel))
                rows = list(reversed(cur.fetchall()))
            finally:
                conn.close()
        return [{"id": r[0], "channel": r[1], "senderName": r[2], "senderEmpNo": r[3], "userRole": r[4], "message": r[5], "createdAt": r[6]} for r in rows]

    @classmethod
    def chat_send(cls, user, channel, message, pid=DEFAULT_PROJECT):
        msg_id = "CHAT-" + uuid.uuid4().hex   # 서버가 붙임 — 같은 때 보낸 글 · 다른 프로젝트 글을 덮지 않게
        created = now_str()
        with DB_LOCK:
            conn = cls.connect()
            try:
                conn.execute("INSERT INTO TB_WBS_CHAT (MSG_ID, CHANNEL, SENDER_NAME, SENDER_EMP_NO, USER_ROLE, MESSAGE, CREATED_AT, PROJECT_ID) "
                             "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (msg_id, channel, user["name"], user["empNo"], user["role"], message, created, pid))
                conn.commit()
            finally:
                conn.close()
        return {"id": msg_id, "channel": channel, "senderName": user["name"], "senderEmpNo": user["empNo"],
                "userRole": user["role"], "message": message, "createdAt": created}

    @classmethod
    def chat_clear(cls, pid=DEFAULT_PROJECT):
        with DB_LOCK:
            conn = cls.connect()
            try:
                conn.execute("DELETE FROM TB_WBS_CHAT WHERE PROJECT_ID = ?", (pid,))
                conn.commit()
            finally:
                conn.close()

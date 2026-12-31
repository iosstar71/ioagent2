# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 첨부파일 저장소

정책 (conf/app.ini [files] 에서 바꿀 수 있음)
  - 크기      : 파일 1개 최대 20MB, 프로젝트별 합계 5GB
  - 유형      : 허용 확장자만 (문서 · 이미지 · 압축). 실행 파일은 확장자를 바꿔도 내용으로 거부
  - 저장 위치 : upload/<프로젝트>/<연월>/<임의 이름> — 웹 루트(webapp) 밖, 원래 파일 이름은 DB 에만 기록
  - 버전      : 같은 이름으로 다시 올리면 새 버전, 이전 버전은 최근 10개까지 보관 (넘으면 휴지통)
  - 삭제      : 휴지통으로 이동 → 30일 뒤 자동으로 완전 삭제 (그 전에는 PM · 관리자가 되살릴 수 있음)
  - 권한      : 올리기 · 삭제 = 그 서브시스템을 저장할 수 있는 사람 (멤버는 담당 서브시스템에 올리고, 지우기는 자기가 올린 파일만),
                내려받기 = 프로젝트 참여자 전체
"""
from __future__ import annotations

import datetime
import hashlib
import re
import secrets
import shutil
import time
from pathlib import Path
from typing import Any

from . import db
from .common import MANAGER_ROLES, AuthError, now_dt, now_str
from .logger import write_server_log
from .permission import (
    VIEW_KEYS,
    own_system,
    can_write,
    field_only,
    owns,
    require_active,
    row_filter,
    row_visible,
    sees_all,
)
from .settings import (
    DB_LOCK,
    FILE_ALLOWED_EXTENSIONS,
    FILE_KEEP_VERSIONS,
    FILE_MAX_BYTES,
    FILE_OWNER_TYPES,
    FILE_PROJECT_QUOTA_BYTES,
    FILE_TRASH_DAYS,
    UPLOAD_DIR,
)
from .store import Store

OWNER_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
FILE_ID_RE = re.compile(r"^[0-9a-f]{32}$")
# 실행 파일 · 스크립트의 시작 바이트 (확장자를 바꿔 올려도 거부)
BLOCKED_SIGNATURES = (b"MZ", b"\x7fELF", b"#!", b"\xca\xfe\xba\xbe", b"\xcf\xfa\xed\xfe")
COLS = (
    "FILE_ID, PROJECT_ID, OWNER_TYPE, OWNER_ID, SUBSYSTEM, FILE_NAME, FILE_SIZE, SHA256, VERSION, STORED_PATH, "
    "UPLOADED_BY, UPLOADED_NAME, UPLOADED_AT, DELETED_AT, DELETED_BY"
)


def is_uploader(user: dict, file: dict) -> bool:
    return str(file.get("uploadedBy") or "").lower() == str(user["empNo"]).lower()


def clean_file_name(name: Any) -> tuple:
    """경로 · 제어 문자를 뺀 파일 이름과 확장자"""
    name = str(name or "").replace("\\", "/").split("/")[-1]
    name = "".join(ch for ch in name if ch >= " " and ch not in '<>:"|?*').strip(" .")
    if not name:
        raise AuthError("파일 이름이 올바르지 않습니다.", 400)
    if len(name) > 150:
        raise AuthError("파일 이름이 너무 깁니다. (150자 이하)", 400)
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in FILE_ALLOWED_EXTENSIONS:
        raise AuthError(
            f"올릴 수 없는 파일 유형입니다: .{ext or '(확장자 없음)'}  (허용: {', '.join(sorted(FILE_ALLOWED_EXTENSIONS))})",
            415,
            "FILE_TYPE",
        )
    return name, ext


class FileStore:
    _last_purge = 0.0

    @staticmethod
    def policy() -> dict:
        return {"maxBytes": FILE_MAX_BYTES, "quotaBytes": FILE_PROJECT_QUOTA_BYTES, "trashDays": FILE_TRASH_DAYS,
                "keepVersions": FILE_KEEP_VERSIONS, "extensions": sorted(FILE_ALLOWED_EXTENSIONS),
                "maxCount": {t: c["max"] for t, c in FILE_OWNER_TYPES.items()}}

    @classmethod
    def init_schema(cls) -> None:
        with DB_LOCK:
            conn = db.connect()
            try:
                conn.execute("""CREATE TABLE IF NOT EXISTS TB_ATTACH (
                    FILE_ID TEXT PRIMARY KEY, PROJECT_ID TEXT NOT NULL, OWNER_TYPE TEXT NOT NULL,
                    OWNER_ID TEXT NOT NULL, SUBSYSTEM TEXT,
                    FILE_NAME TEXT NOT NULL, FILE_SIZE INTEGER NOT NULL, SHA256 TEXT, VERSION INTEGER NOT NULL,
                    STORED_PATH TEXT NOT NULL, UPLOADED_BY TEXT, UPLOADED_NAME TEXT, UPLOADED_AT TEXT,
                    DELETED_AT TEXT, DELETED_BY TEXT)""")
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS IX_ATTACH_OWNER ON TB_ATTACH (PROJECT_ID, OWNER_TYPE, OWNER_ID)"
                )
                conn.commit()
            finally:
                conn.close()
        cls.purge_expired(force=True)

    @staticmethod
    def _row(row: tuple) -> dict:
        return {
            "id": row[0],
            "projectId": row[1],
            "ownerType": row[2],
            "ownerId": row[3],
            "system": row[4] or "",
            "name": row[5],
            "size": row[6],
            "sha256": row[7],
            "version": row[8],
            "path": row[9],
            "uploadedBy": row[10],
            "uploadedName": row[11],
            "uploadedAt": row[12],
            "deletedAt": row[13] or "",
            "deletedBy": row[14] or "",
        }

    @staticmethod
    def public(item: dict) -> dict:
        return {k: v for k, v in item.items() if k not in ("path", "projectId")}

    # ---- 권한 ----
    @staticmethod
    def owner_row(pid: str, owner_type: str, owner_id: str) -> dict | None:
        """첨부 대상 행(서버에 저장된 것) — 아직 저장 전인 새 행이면 None"""
        key = FILE_OWNER_TYPES[owner_type]["dataset"]
        data, _ = Store.load([key], pid)
        return next(
            (row for row in data.get(key) or [] if isinstance(row, dict) and str(row.get("fileKey") or "") == owner_id),
            None,
        )

    @staticmethod
    def _check_subsystem(user: dict, dataset: str, system: str, file: dict | None) -> None:
        """산출물처럼 서브시스템 담당이 관리하는 자료 — 멤버는 자기가 올린 것만 지움"""
        member = bool(system) and field_only(user["role"], dataset) and owns(user.get("subsystem"), system)
        if not member and (not system or not can_write(user, dataset, system, None)):
            raise AuthError(f"담당 서브시스템이 아니어서 첨부파일을 바꿀 수 없습니다. ({system or '서브시스템 없음'})", 403)
        if member and file is not None and not is_uploader(user, file):
            raise AuthError("자기가 올린 첨부파일만 지울 수 있습니다. 다른 파일은 PL · PM 에게 요청하세요.", 403)

    @staticmethod
    def _check_row(user: dict, dataset: str, system: str, row: dict | None) -> None:
        """그 행을 고칠 수 있는 사람만 (화면 Permission.rowEditMode 와 같은 규칙) — 허용 칸만 고치는 멤버의 요구사항은 안 됨"""
        if not system or not can_write(user, dataset, system, row):
            raise AuthError(f"담당 서브시스템이 아니어서 첨부파일을 바꿀 수 없습니다. ({system or '서브시스템 없음'})", 403)
        if row is None or row_filter(dataset, user, [dict(row, fileKey="")], [row])[1]:
            raise AuthError("이 항목을 고칠 수 있는 사람만 첨부파일을 바꿀 수 있습니다.", 403)

    @staticmethod
    def _check_shared(user: dict, cfg: dict, row: dict | None) -> None:
        """공지 · 게시글 · 회의 — 그 자료를 쓸 수 없는 역할(조회)은 첨부도 못 함 (아직 저장 전인 새 글도), 글은 글쓴이와 PM · 관리자만"""
        if not can_write(user, cfg["dataset"], "", None):
            raise AuthError("첨부파일을 올리거나 지울 권한이 없습니다. (조회 전용)", 403)
        author = str((row or {}).get("authorEmpNo") or "").lower() if cfg["rule"] == "author" else ""
        if author and user["role"] not in MANAGER_ROLES and author != str(user["empNo"]).lower():
            raise AuthError("글쓴이와 PM · 관리자만 첨부파일을 바꿀 수 있습니다.", 403)

    @classmethod
    def require_write(
        cls, user: dict, owner_type: str, owner_id: str, fallback: str = "", file: dict | None = None
    ) -> str:
        """올리기(file=None) · 삭제(file=지울 파일) 권한 확인 → 대상의 서브시스템"""
        require_active(user)
        cfg = FILE_OWNER_TYPES[owner_type]
        row = cls.owner_row(user["projectId"], owner_type, owner_id)
        system = str((row or {}).get("system") or fallback or "")
        if cfg["rule"] == "subsystem":
            cls._check_subsystem(user, cfg["dataset"], system, file)
            return system
        if cfg["rule"] == "row":
            cls._check_row(user, cfg["dataset"], system, row)
        else:
            cls._check_shared(user, cfg, row)
        if file is not None and user["role"] not in MANAGER_ROLES and not is_uploader(user, file):
            raise AuthError("올린 사람과 PM · 관리자만 첨부파일을 지울 수 있습니다.", 403)
        return system

    @classmethod
    def visible(cls, user: dict, owner_type: str, owner_id: str, files: list) -> list:
        """보는 범위 밖(담당이 아닌 서브시스템) 대상의 첨부는 목록 · 내려받기 불가 — 자료와 같은 규칙(permission.row_visible)
        대상 행이 아직 없으면(저장 전 · 지운 행) 파일에 적힌 서브시스템으로 가림"""
        key = FILE_OWNER_TYPES[owner_type]["dataset"]
        if key not in VIEW_KEYS:
            return files
        cfg = (Store.load(["projectConfig"], user["projectId"])[0] or {}).get("projectConfig") or {}
        if sees_all(user, cfg):
            return files
        row = cls.owner_row(user["projectId"], owner_type, owner_id)
        kept = (
            files
            if row is not None and row_visible(key, row, user)
            else []
            if row is not None
            else [f for f in files if own_system(user, f.get("system"))]
        )
        if files and not kept:
            raise AuthError("보는 범위(담당 서브시스템) 밖의 첨부 파일입니다.", 403)
        return kept

    @staticmethod
    def check_owner(owner_type: str, owner_id: str) -> None:
        if owner_type not in FILE_OWNER_TYPES or not OWNER_ID_RE.match(str(owner_id or "")):
            raise AuthError("첨부 대상이 올바르지 않습니다.", 400)

    # ---- 조회 ----
    @classmethod
    def get(cls, pid: str, file_id: str) -> dict | None:
        if not FILE_ID_RE.match(str(file_id or "")):
            return None
        conn = db.connect()
        try:
            r = conn.execute(
                f"SELECT {COLS} FROM TB_ATTACH WHERE FILE_ID = ? AND PROJECT_ID = ?", (file_id, pid)
            ).fetchone()
        finally:
            conn.close()
        return cls._row(r) if r else None

    @classmethod
    def list(cls, pid: str, owner_type: str | None = None, owner_id: str | None = None, trash: bool = False) -> list:
        sql = f"SELECT {COLS} FROM TB_ATTACH WHERE PROJECT_ID = ? AND DELETED_AT IS {'NOT NULL' if trash else 'NULL'}"
        args = [pid]
        if owner_type and owner_id:
            sql += " AND OWNER_TYPE = ? AND OWNER_ID = ?"
            args += [owner_type, owner_id]
        conn = db.connect()
        try:
            rows = conn.execute(sql + " ORDER BY FILE_NAME COLLATE NOCASE, VERSION DESC", args).fetchall()
        finally:
            conn.close()
        return [cls._row(r) for r in rows]

    @classmethod
    def summary(cls, pid: str) -> dict:
        conn = db.connect()
        try:
            counts: dict = {}
            for t, o, n in conn.execute(
                "SELECT OWNER_TYPE, OWNER_ID, COUNT(DISTINCT LOWER(FILE_NAME)) FROM TB_ATTACH "
                "WHERE PROJECT_ID = ? AND DELETED_AT IS NULL GROUP BY OWNER_TYPE, OWNER_ID",
                (pid,),
            ):
                counts.setdefault(t, {})[o] = n
            used = conn.execute(
                "SELECT COALESCE(SUM(FILE_SIZE), 0) FROM TB_ATTACH WHERE PROJECT_ID = ?", (pid,)
            ).fetchone()[0]
            trash = conn.execute(
                "SELECT COUNT(*) FROM TB_ATTACH WHERE PROJECT_ID = ? AND DELETED_AT IS NOT NULL", (pid,)
            ).fetchone()[0]
        finally:
            conn.close()
        return {"counts": counts, "usedBytes": used, "trashCount": trash}

    # ---- 올리기 ----
    @classmethod
    def _check_limits(cls, pid: str, owner_type: str, owner_id: str, name: str, length: int) -> None:
        """파일 하나의 크기 · 한 건에 붙일 수 있는 수 · 프로젝트 저장 한도"""
        if length <= 0:
            raise AuthError("빈 파일은 올릴 수 없습니다.", 400)
        if length > FILE_MAX_BYTES:
            raise AuthError(f"파일이 너무 큽니다. (파일 1개 최대 {FILE_MAX_BYTES // 1024 // 1024}MB)", 413, "FILE_TOO_LARGE")
        limit = FILE_OWNER_TYPES[owner_type]["max"]
        if limit:
            names = {f["name"].lower() for f in cls.list(pid, owner_type, owner_id)}
            if name.lower() not in names and len(names) >= limit:
                raise AuthError(f"파일은 한 건에 {limit}개까지 붙일 수 있습니다. 필요 없는 파일을 지운 뒤 올리세요.", 400, "FILE_COUNT")
        if cls.summary(pid)["usedBytes"] + length > FILE_PROJECT_QUOTA_BYTES:
            raise AuthError(
                f"프로젝트 첨부파일 저장 한도({FILE_PROJECT_QUOTA_BYTES // 1024 // 1024}MB)를 넘습니다. 휴지통을 비우거나 필요 없는 파일을 지우세요.",
                413,
                "FILE_QUOTA",
            )

    @staticmethod
    def _receive(stream: Any, length: int, dst: Path) -> str:
        """받은 내용을 dst 에 씀 (다 받을 때까지는 .part) → SHA-256"""
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_name(dst.name + ".part")
        digest = hashlib.sha256()
        left = length
        try:
            with open(tmp, "wb") as out:
                while left > 0:
                    chunk = stream.read(min(65536, left))
                    if not chunk:
                        raise AuthError("파일 전송이 중간에 끊겼습니다. 다시 올리세요.", 400)
                    if left == length and chunk.startswith(BLOCKED_SIGNATURES):
                        raise AuthError("실행 파일 · 스크립트는 올릴 수 없습니다.", 415, "FILE_TYPE")
                    digest.update(chunk)
                    out.write(chunk)
                    left -= len(chunk)
            tmp.replace(dst)
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
        return digest.hexdigest()

    @staticmethod
    def _next_version(cur: db.Cursor, key: tuple) -> int:
        return (
            cur.execute(
                "SELECT COALESCE(MAX(VERSION), 0) FROM TB_ATTACH WHERE PROJECT_ID = ? AND OWNER_TYPE = ? AND "
                "OWNER_ID = ? "
                "AND LOWER(FILE_NAME) = ?",
                key,
            ).fetchone()[0]
            + 1
        )

    @staticmethod
    def _trash_old_versions(cur: db.Cursor, key: tuple, now: str) -> None:
        """이전 버전은 최근 N개까지만 보관 — 넘는 것은 휴지통으로"""
        old = cur.execute(
            "SELECT FILE_ID FROM TB_ATTACH WHERE PROJECT_ID = ? AND OWNER_TYPE = ? AND OWNER_ID = ? AND "
            "LOWER(FILE_NAME) = ? "
            "AND DELETED_AT IS NULL ORDER BY VERSION DESC LIMIT -1 OFFSET ?",
            key + (FILE_KEEP_VERSIONS,),
        ).fetchall()
        for (fid,) in old:
            cur.execute("UPDATE TB_ATTACH SET DELETED_AT = ?, DELETED_BY = ? WHERE FILE_ID = ?", (now, "(버전 정리)", fid))

    @classmethod
    def save_stream(
        cls, user: dict, owner_type: str, owner_id: str, system: str, name: str, stream: Any, length: int
    ) -> dict:
        pid = user["projectId"]
        name, _ext = clean_file_name(name)
        cls._check_limits(pid, owner_type, owner_id, name, length)
        file_id = secrets.token_hex(16)
        rel = f"{pid}/{now_dt().strftime('%Y%m')}/{file_id}"
        digest = cls._receive(stream, length, UPLOAD_DIR / rel)
        now = now_str()
        key = (pid, owner_type, owner_id, name.lower())
        with DB_LOCK:
            conn = db.connect()
            try:
                cur = conn.cursor()
                ver = cls._next_version(cur, key)
                cur.execute(f"INSERT INTO TB_ATTACH ({COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL)",
                            (file_id, pid, owner_type, owner_id, system, name, length, digest, ver, rel,
                             user["empNo"], user.get("name", ""), now))
                cls._trash_old_versions(cur, key, now)
                conn.commit()
            finally:
                conn.close()
        write_server_log(f"[FILE] upload {pid} {owner_type}/{owner_id} '{name}' v{ver} {length:,}B by {user['empNo']}")
        return cls.get(pid, file_id) or {}

    # ---- 삭제 · 복원 ----
    @classmethod
    def _set_deleted(cls, pid: str, file_id: str, deleted_at: str | None, who: str | None) -> None:
        with DB_LOCK:
            conn = db.connect()
            try:
                conn.execute(
                    "UPDATE TB_ATTACH SET DELETED_AT = ?, DELETED_BY = ? WHERE FILE_ID = ? AND PROJECT_ID = ?",
                    (deleted_at, who, file_id, pid),
                )
                conn.commit()
            finally:
                conn.close()

    @classmethod
    def trash(cls, user: dict, item: dict) -> None:
        cls._set_deleted(item["projectId"], item["id"], now_str(), user["empNo"])
        write_server_log(f"[FILE] trash {item['projectId']} '{item['name']}' v{item['version']} by {user['empNo']}")

    @classmethod
    def restore(cls, user: dict, item: dict) -> None:
        cls._set_deleted(item["projectId"], item["id"], None, None)
        write_server_log(f"[FILE] restore {item['projectId']} '{item['name']}' v{item['version']} by {user['empNo']}")

    @classmethod
    def purge(cls, item: dict, who: str = "auto") -> None:
        (UPLOAD_DIR / item["path"]).unlink(missing_ok=True)
        with DB_LOCK:
            conn = db.connect()
            try:
                conn.execute("DELETE FROM TB_ATTACH WHERE FILE_ID = ?", (item["id"],))
                conn.commit()
            finally:
                conn.close()
        write_server_log(f"[FILE] purge {item['projectId']} '{item['name']}' v{item['version']} by {who}")

    @classmethod
    def purge_expired(cls, force: bool = False) -> int:
        """휴지통 보존 기간이 지난 파일을 완전 삭제 (서버 시작 때 + 1시간에 한 번)"""
        if not force and time.time() - cls._last_purge < 3600:
            return 0
        cls._last_purge = time.time()
        limit = (now_dt() - datetime.timedelta(days=FILE_TRASH_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
        conn = db.connect()
        try:
            rows = conn.execute(
                f"SELECT {COLS} FROM TB_ATTACH WHERE DELETED_AT IS NOT NULL AND DELETED_AT <= ?", (limit,)
            ).fetchall()
        finally:
            conn.close()
        for r in rows:
            cls.purge(cls._row(r))
        return len(rows)

    @classmethod
    def trash_project(cls, pid: str, who: str) -> int:
        """프로젝트 Task 정보 초기화: 그 프로젝트의 첨부파일을 모두 휴지통으로 (보존 기간 뒤 자동 삭제)"""
        with DB_LOCK:
            conn = db.connect()
            try:
                n = conn.execute(
                    "UPDATE TB_ATTACH SET DELETED_AT = ?, DELETED_BY = ? WHERE PROJECT_ID = ? AND DELETED_AT IS NULL",
                    (now_str(), f"{who} (Task 초기화)", pid),
                ).rowcount
                conn.commit()
            finally:
                conn.close()
        return n

    @classmethod
    def drop_project(cls, pid: str) -> None:
        """프로젝트를 지우면 그 프로젝트의 첨부파일도 모두 삭제"""
        with DB_LOCK:
            conn = db.connect()
            try:
                conn.execute("DELETE FROM TB_ATTACH WHERE PROJECT_ID = ?", (pid,))
                conn.commit()
            finally:
                conn.close()
        target = (UPLOAD_DIR / pid).resolve()
        if target.parent == UPLOAD_DIR and target.is_dir():
            shutil.rmtree(target, ignore_errors=True)

    @staticmethod
    def open_path(item: dict) -> Path:
        path = (UPLOAD_DIR / item["path"]).resolve()
        if UPLOAD_DIR not in path.parents or not path.is_file():
            raise AuthError("파일이 저장소에 없습니다. 관리자에게 문의하세요.", 404)
        return path


def manager_only(user: dict) -> None:
    if user["role"] not in MANAGER_ROLES:
        raise AuthError("PM · 관리자만 할 수 있습니다.", 403)


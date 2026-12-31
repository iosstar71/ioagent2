# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] DB 연결과 DB 종류마다 다른 부분 — 이 파일 한 곳 (지금은 SQLite)

 다른 DB(Oracle · MS SQL · PostgreSQL · MySQL)로 옮길 때는 이 파일의 함수만 그 DB 에 맞게 바꾼다.
 (순서 · 확인 방법: docs/porting/PORTING_GUIDE.md 「DB 옮기기」)

 나머지 서버 코드가 지키는 약속:
   - 연결은 connect() · connect_audit() 로만 얻는다 (sqlite3 를 직접 부르지 않음)
   - 자리표시는 '?' — 드라이버가 다른 꼴(:1 · %s)을 쓰면 connect() 가 돌려주는 연결에서 바꿔 준다
   - "있으면 바꾸고 없으면 넣기"는 upsert(), 열 목록은 columns(), 여러 문장 실행은 run_script()
   - 자동 번호 열은 IDENTITY, 오류 종류는 Error
 서버 코드에 남아 있는 SQLite 꼴 SQL (다른 DB 로 옮길 때 함께 고칠 곳 — 모두 SELECT 의 끝부분):
   - "LIMIT n" / "LIMIT -1 OFFSET n" (chat_store.py · locks.py · audit.py · files.py) → Oracle · MS SQL 은 OFFSET … FETCH
   - "COLLATE NOCASE" (files.py 첨부 목록 정렬) → UPPER(열)
   - 형 이름 TEXT · REAL · INTEGER (CREATE TABLE) → 그 DB 의 형
"""
from __future__ import annotations

import sqlite3
from pathlib import Path

from . import settings

KIND = "sqlite"
Error = sqlite3.Error
Connection = sqlite3.Connection   # 다른 파일의 자료형 표시도 이 이름만 씀
Cursor = sqlite3.Cursor
# 자동 번호 기본 키 열 — 예) Oracle: "NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY", PostgreSQL: "BIGSERIAL PRIMARY KEY"
IDENTITY = "INTEGER PRIMARY KEY AUTOINCREMENT"


def _open(path: Path | str) -> Connection:
    settings.DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=10)
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    return conn


def connect() -> Connection:
    """업무 자료 DB (프로젝트 · 멤버 · WBS 등)"""
    return _open(settings.DB_PATH)


def connect_audit() -> Connection:
    """감사 로그 DB — SQLite 는 따로 파일(data/audit_log.db), 다른 DB 에서는 같은 DB 에 표만 두어도 됨"""
    return _open(settings.DATA_DIR / "audit_log.db")


def run_script(conn_or_cur: Cursor | Connection, sql: str) -> None:
    """';' 로 이은 여러 문장 (CREATE TABLE 등)"""
    conn_or_cur.executescript(sql)


def upsert(cur: Cursor, table: str, row: dict, keys: list) -> None:
    """기본 키(keys)가 같은 줄이 있으면 바꾸고, 없으면 넣음. row = {열 이름: 값} (열 순서 그대로)
    다른 DB: Oracle · MS SQL 은 MERGE, PostgreSQL 은 INSERT … ON CONFLICT (keys) DO UPDATE, MySQL 은 REPLACE INTO"""
    cols = list(row.keys())
    cur.execute(
        f"INSERT OR REPLACE INTO {table} ({', '.join(cols)}) VALUES ({', '.join('?' for _ in cols)})",
        [row[c] for c in cols],
    )


def columns(cur: Cursor, table: str) -> list:
    """표의 열 이름 목록 (예전 DB 에 열을 더할 때) — 다른 DB 는 information_schema.columns 등"""
    return [r[1] for r in cur.execute(f"PRAGMA table_info({table})").fetchall()]


def snapshot_to_file(path: Path | str) -> None:
    """업무 자료 DB 전체를 파일 하나로 (시스템 백업 zip 안의 db.sqlite).
    다른 DB: 그 DB 의 백업 도구를 쓰는 편이 맞음 — 이 함수와 restore_from_file 을 NotImplementedError 로 두면
    [Admin > 저장소 · DB · 백업]의 서버 전체 백업만 멈추고 나머지는 그대로 동작한다 (프로젝트 하나 백업(JSON)은 DB 와 무관)"""
    src = connect()
    dst = sqlite3.connect(str(path))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()


def file_is_sound(path: Path | str) -> bool:
    """백업 파일이 손상되지 않았는지"""
    src = sqlite3.connect(str(path))
    try:
        return src.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    finally:
        src.close()


def restore_from_file(path: Path | str) -> None:
    """snapshot_to_file 로 만든 파일로 업무 자료 DB 전체를 되돌림"""
    src = sqlite3.connect(str(path))
    try:
        dst = connect()
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()

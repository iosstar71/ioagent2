# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 채팅 글"""
import uuid

from . import db
from .settings import DB_LOCK, DEFAULT_PROJECT, READ_NO_LOCK
from .common import now_str


class ChatStore:
    # ---- 채팅 ----
    @classmethod
    def messages(cls, channel: str, pid: str = DEFAULT_PROJECT) -> list:
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = db.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                cur = conn.cursor()
                sql = (
                    "SELECT MSG_ID, CHANNEL, SENDER_NAME, SENDER_EMP_NO, USER_ROLE, MESSAGE, CREATED_AT "
                    "FROM TB_WBS_CHAT"
                )
                if channel == "전체":
                    cur.execute(sql + " WHERE PROJECT_ID = ? ORDER BY CREATED_AT DESC LIMIT 300", (pid,))
                else:
                    cur.execute(
                        sql + " WHERE PROJECT_ID = ? AND CHANNEL = ? ORDER BY CREATED_AT DESC LIMIT 300", (pid, channel)
                    )
                rows = list(reversed(cur.fetchall()))
            finally:
                conn.close()
        return [
            {
                "id": r[0],
                "channel": r[1],
                "senderName": r[2],
                "senderEmpNo": r[3],
                "userRole": r[4],
                "message": r[5],
                "createdAt": r[6],
            }
            for r in rows
        ]

    @classmethod
    def send(cls, user: dict, channel: str, message: str, pid: str = DEFAULT_PROJECT) -> dict:
        msg_id = "CHAT-" + uuid.uuid4().hex   # 서버가 붙임 — 같은 때 보낸 글 · 다른 프로젝트 글을 덮지 않게
        created = now_str()
        with DB_LOCK:
            conn = db.connect()
            try:
                conn.execute(
                    "INSERT INTO TB_WBS_CHAT (MSG_ID, CHANNEL, SENDER_NAME, SENDER_EMP_NO, USER_ROLE, MESSAGE, "
                    "CREATED_AT, PROJECT_ID) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (msg_id, channel, user["name"], user["empNo"], user["role"], message, created, pid),
                )
                conn.commit()
            finally:
                conn.close()
        return {"id": msg_id, "channel": channel, "senderName": user["name"], "senderEmpNo": user["empNo"],
                "userRole": user["role"], "message": message, "createdAt": created}

    @classmethod
    def clear(cls, pid: str = DEFAULT_PROJECT) -> None:
        with DB_LOCK:
            conn = db.connect()
            try:
                conn.execute("DELETE FROM TB_WBS_CHAT WHERE PROJECT_ID = ?", (pid,))
                conn.commit()
            finally:
                conn.close()

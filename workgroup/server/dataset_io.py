# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 자료 묶음의 읽기 · 쓰기 (파티션 · 본문 따로 저장 · 읽기 캐시) — 권한은 보지 않음"""
from __future__ import annotations

import hashlib
import json
import threading
from typing import Any, Callable, Iterable

from . import db
from .settings import BODY_FIELDS, DATASETS
from .common import now_str
from .permission import merge_parts, split_groups


class DatasetIo:
    # ---- 데이터셋 입출력 ----
    # 저장 모양: 나눠 저장하는 자료 묶음(정의의 part — 서브시스템 · 행 ID · 사번)은 TB_WBS_PART 에 파티션마다 한 줄
    #   (순서 ORD · 머리 JSON_TEXT · 본문 BODY_JSON {행ID: 본문} · 버전 REV_JSON, 지운 파티션은 머리 없이 버전만).
    #   TB_WBS_DATASET 은 묶음마다 한 줄 — 수정 시각 · 사람 · VER(쓸 때마다 +1). 통째 자료(프로젝트 설정 등)는 예전처럼 JSON_TEXT 에.
    #   예전 모양(묶음 한 덩어리가 JSON_TEXT 에, 본문은 TB_WBS_BODY)은 그대로 읽고, 시작할 때 · 다음에 쓸 때 나눈 모양으로 바꿈
    @staticmethod
    def parted(key: str) -> bool:
        return bool(DATASETS.get(str(key).split("::")[-1], {}).get("part"))

    @staticmethod
    def _legacy(cur: db.Cursor, key: str) -> bool:
        """예전 모양(한 덩어리)으로 저장된 묶음인가"""
        row = cur.execute("SELECT JSON_TEXT IS NOT NULL FROM TB_WBS_DATASET WHERE DATA_KEY = ?", (key,)).fetchone()
        return bool(row and row[0])

    @classmethod
    def read_dataset(cls, cur: db.Cursor, key: str) -> tuple:
        cur.execute("SELECT JSON_TEXT, PART_REVS_JSON FROM TB_WBS_DATASET WHERE DATA_KEY = ?", (key,))
        row = cur.fetchone()
        if not row:
            return None, {}
        if row[0] is not None or not cls.parted(key):
            value = json.loads(row[0]) if row[0] else None
            revs = json.loads(row[1]) if row[1] else {}
            return value, revs
        value, revs = [], {}
        for p, j, r in cur.execute(
            "SELECT PART, JSON_TEXT, REV_JSON FROM TB_WBS_PART WHERE DATA_KEY = ? ORDER BY ORD, PART", (key,)
        ).fetchall():
            if r:
                revs[p] = json.loads(r)
            if j is not None:
                value.extend(json.loads(j))
        return value, revs

    # 읽기 전용 경로(load · body_rows)의 풀어 둔 자료 — 같은 내용이면 JSON 을 다시 풀지 않음 (대형: 로그인 한 번의 3할)
    #  같은 내용 = 수정 시각 · 버전 · 글 길이가 같음. 저장하면 그 자료는 지움. 돌려준 값은 읽기만 할 것 (고치면 캐시가 바뀜)
    _VIEW_CACHE: dict = {}
    _VIEW_MAX = 256

    # 읽기 결과 기억: 입력이 같은 객체(위 캐시에서 나온 값)이면 계산 결과를 그대로 — 입력이 바뀌면 객체가 달라 새로 계산
    _MEMO: dict = {}
    _CACHE_LOCK = threading.Lock()   # 위 두 기억을 고치는 동안만 (읽기 · 저장 스레드가 함께 씀) — 잡은 채 DB 를 읽지 않음

    @classmethod
    def memo(cls, tag: tuple, inputs: Any, fn: Callable) -> Any:
        k = (tag, tuple(id(o) for o in inputs))
        hit = cls._MEMO.get(k)
        if hit and all(a is b for a, b in zip(hit[0], inputs)):
            return hit[1]
        out = fn()
        with cls._CACHE_LOCK:
            if len(cls._MEMO) >= 4096:
                cls._MEMO.clear()
            cls._MEMO[k] = (inputs, out)
        return out

    # 다른 묶음의 보기 결과를 만들 때 함께 쓰는 묶음 (외부 의존이 바뀌면 WBS 의 보는 범위도 다시 만듦 — store.load 의 deps)
    _ALSO = {"dependencyData": "wbsData"}

    @classmethod
    def _forget(cls, key: str) -> None:
        """그 자료 묶음으로 만든 기억만 지움 (다른 묶음의 보기 결과는 그대로 — 저장이 잦아도 읽기가 다시 계산하지 않게)"""
        base = str(key).split("::")[-1]
        gone = {base, cls._ALSO.get(base, base)}
        with cls._CACHE_LOCK:
            for k in [k for k in cls._MEMO if gone.intersection(k[0])]:
                cls._MEMO.pop(k, None)

    @classmethod
    def read_view(cls, cur: db.Cursor, key: str) -> tuple:
        cur.execute(
            "SELECT UPDATED_AT, VER, LENGTH(PART_REVS_JSON), LENGTH(JSON_TEXT) FROM TB_WBS_DATASET WHERE DATA_KEY = ?",
            (key,),
        )
        head = cur.fetchone()
        if not head:
            return None, {}
        hit = cls._VIEW_CACHE.get(key)
        if hit and hit[0] == head:
            return hit[1], hit[2]
        if hit:
            cls._forget(key)   # 바뀐 자료 — 예전 값으로 만든 결과가 메모리에 남지 않게
        value, revs = cls.read_dataset(cur, key)
        with cls._CACHE_LOCK:
            if len(cls._VIEW_CACHE) >= cls._VIEW_MAX:
                cls._VIEW_CACHE.clear()
            cls._VIEW_CACHE[key] = (head, value, revs)
        return value, revs

    @classmethod
    def _touch(
        cls, cur: db.Cursor, key: str, who: str, json_text: str | None = None, revs_text: str | None = None
    ) -> None:
        """묶음 머리줄: 수정 시각 · 사람 · VER +1 (읽기 캐시가 바뀐 것을 알아봄)"""
        with cls._CACHE_LOCK:
            cls._VIEW_CACHE.pop(key, None)
        cls._forget(key)
        old = cur.execute("SELECT VER FROM TB_WBS_DATASET WHERE DATA_KEY = ?", (key,)).fetchone()
        db.upsert(
            cur,
            "TB_WBS_DATASET",
            {
                "DATA_KEY": key,
                "JSON_TEXT": json_text,
                "PART_REVS_JSON": revs_text,
                "UPDATED_AT": now_str(),
                "UPDATED_BY": who,
                "VER": int((old and old[0]) or 0) + 1,
            },
            ["DATA_KEY"],
        )

    @classmethod
    def write_dataset(cls, cur: db.Cursor, key: str, value: Any, revs: dict | None, who: str) -> None:
        """묶음 통째로 쓰기 (처음 자료 · 초기화 · 복원 · 예전 모양 바꾸기). 평소 저장은 바뀐 파티션만 (write_parts)"""
        if not cls.parted(key) or not isinstance(value, list):
            if cls.parted(key):   # 나눠 저장하는 묶음이 비어 있음(None)
                cur.execute("DELETE FROM TB_WBS_PART WHERE DATA_KEY = ?", (key,))
                cur.execute("DELETE FROM TB_WBS_BODY WHERE DATA_KEY = ?", (key,))
            cls._touch(cur, key, who, json.dumps(value, ensure_ascii=False), json.dumps(revs, ensure_ascii=False))
            return
        base = str(key).split("::")[-1]
        if base in BODY_FIELDS and cls._legacy(cur, key):  # 예전 모양: 머리만 있는 행에 본문 표(TB_WBS_BODY)의 본문을 다시 붙여 함께 옮김
            value = [
                dict(r, **b)
                if isinstance(r, dict)
                and (b := cls.read_bodies(cur, key, [r.get("id")]).get(str(r.get("id", ""))))
                and not r.get("_lite")
                else r
                for r in value
            ]
        kept = cls.read_bodies(cur, key) if base in BODY_FIELDS else {}
        cur.execute("DELETE FROM TB_WBS_PART WHERE DATA_KEY = ?", (key,))
        groups = split_groups(base, value)
        for ordn, (p, rows) in enumerate(groups.items()):
            heads, bodies = cls._split_rows(base, rows, kept)
            cur.execute(
                "INSERT INTO TB_WBS_PART (DATA_KEY, PART, ORD, JSON_TEXT, BODY_JSON, REV_JSON) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (
                    key,
                    p,
                    ordn,
                    json.dumps(heads, ensure_ascii=False),
                    json.dumps(bodies, ensure_ascii=False) if bodies else None,
                    json.dumps(revs[p], ensure_ascii=False) if revs and p in revs else None,
                ),
            )
        for p, r in (revs or {}).items():   # 지운 파티션의 버전 (다른 사람이 지운 것을 저장 충돌로 알아봄)
            if p not in groups:
                cur.execute(
                    "INSERT INTO TB_WBS_PART (DATA_KEY, PART, ORD, JSON_TEXT, BODY_JSON, REV_JSON) "
                    "VALUES (?, ?, ?, NULL, NULL, ?)",
                    (key, p, len(groups), json.dumps(r, ensure_ascii=False)),
                )
        cur.execute("DELETE FROM TB_WBS_BODY WHERE DATA_KEY = ?", (key,))
        cls._touch(cur, key, who)

    @classmethod
    def write_parts(cls, cur: db.Cursor, key: str, changed: Any, revs: dict | None, who: str) -> Any:
        """바뀐 파티션만 쓰기 — changed = {파티션: 그 파티션의 행 목록 · 행 · None(지움)}. 나머지 파티션 줄은 그대로"""
        if (
            not cls.parted(key)
            or cls._legacy(cur, key)
            or not cur.execute("SELECT 1 FROM TB_WBS_DATASET WHERE DATA_KEY = ?", (key,)).fetchone()
        ):
            value, _ = cls.read_dataset(cur, key)
            return cls.write_dataset(cur, key, merge_parts(str(key).split("::")[-1], value, changed), revs, who)
        base = str(key).split("::")[-1]
        kept = cls.read_bodies(cur, key, list(changed.keys())) if base in BODY_FIELDS else {}
        top = cur.execute("SELECT COALESCE(MAX(ORD), -1) FROM TB_WBS_PART WHERE DATA_KEY = ?", (key,)).fetchone()[0]
        for p, val in changed.items():
            rev = json.dumps(revs[p], ensure_ascii=False) if revs and p in revs else None
            old = cur.execute(
                "SELECT ORD, JSON_TEXT IS NOT NULL FROM TB_WBS_PART WHERE DATA_KEY = ? AND PART = ?", (key, p)
            ).fetchone()
            rows = val if isinstance(val, list) else ([val] if isinstance(val, dict) else [])
            if not rows:
                db.upsert(
                    cur,
                    "TB_WBS_PART",
                    {
                        "DATA_KEY": key,
                        "PART": p,
                        "ORD": old[0] if old else top + 1,
                        "JSON_TEXT": None,
                        "BODY_JSON": None,
                        "REV_JSON": rev,
                    },
                    ["DATA_KEY", "PART"],
                )
                continue
            if not (old and old[1]):   # 새 파티션(또는 지웠다 다시 생김) — 맨 뒤 (merge_parts 와 같은 순서)
                top += 1
            heads, bodies = cls._split_rows(base, rows, kept)
            db.upsert(
                cur,
                "TB_WBS_PART",
                {
                    "DATA_KEY": key,
                    "PART": p,
                    "ORD": old[0] if (old and old[1]) else top,
                    "JSON_TEXT": json.dumps(heads, ensure_ascii=False),
                    "BODY_JSON": json.dumps(bodies, ensure_ascii=False) if bodies else None,
                    "REV_JSON": rev,
                },
                ["DATA_KEY", "PART"],
            )
        cls._touch(cur, key, who)

    @classmethod
    def part_rows(cls, cur: db.Cursor, key: str, only: Iterable | None = None) -> list:
        """[(파티션 순서, 파티션, 행 목록)] — only 를 주면 그 파티션만 (지운 파티션은 빈 목록)"""
        if cls.parted(key) and not cls._legacy(cur, key):
            got = {
                p: (o, json.loads(j) if j else [])
                for p, o, j in cur.execute(
                    "SELECT PART, ORD, JSON_TEXT FROM TB_WBS_PART WHERE DATA_KEY = ?", (key,)
                ).fetchall()
                if only is None or p in only
            }
            out = [(o, p, rows) for p, (o, rows) in got.items()]
            return sorted(out, key=lambda x: (x[0] if x[0] is not None else 0, x[1]))
        value, _ = cls.read_dataset(cur, key)
        groups = split_groups(str(key).split("::")[-1], value if isinstance(value, list) else [])
        return [(i, p, rows) for i, (p, rows) in enumerate(groups.items()) if only is None or p in only]

    # ---- 본문 (BODY_FIELDS): 주간보고 · 회의 행의 본문 칸은 파티션 줄의 BODY_JSON 에 따로 (로그인 때는 머리만 보냄) ----
    @staticmethod
    def _split_rows(base: Any, rows: Any, kept: dict) -> tuple:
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
                    h["_bodyV"] = hashlib.sha1(
                        json.dumps(body, ensure_ascii=False, sort_keys=True).encode("utf-8")
                    ).hexdigest()[:16]
                else:
                    h.pop("_body", None)
                    h.pop("_bodyN", None)
                    h.pop("_bodyV", None)
            heads.append(h)
        return heads, bodies

    @classmethod
    def read_bodies(cls, cur: db.Cursor, key: str, ids: Iterable | None = None) -> dict:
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
                rows += cur.execute(
                    f"SELECT {col}, {text} FROM {table} WHERE DATA_KEY = ? AND {col} IN ({','.join('?' * len(chunk))})",
                    [key] + chunk,
                ).fetchall()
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
    def with_bodies(cls, cur: db.Cursor, key: str, rows: Any, ids: Iterable | None = None) -> Any:
        """머리 + 본문 (ids 를 주면 그 행만 본문을 붙임). 붙인 행은 _lite 없음"""
        want = None if ids is None else {str(i) for i in ids}
        bodies = cls.read_bodies(cur, key, None if want is None else list(want))
        out = []
        for r in rows or []:
            rid = str(r.get("id", "")) if isinstance(r, dict) else ""
            if isinstance(r, dict) and rid in bodies and (want is None or rid in want):
                out.append(dict(r, **bodies[rid]))
            else:
                out.append(r)
        return out

    @staticmethod
    def lite_view(base: Any, rows: Any) -> Any:
        """화면에 보낼 목록: 본문이 있는 행에 _lite 표시 (본문은 /api/db/body 로)"""
        if base not in BODY_FIELDS or not isinstance(rows, list):
            return rows
        return [dict(r, _lite=True) if isinstance(r, dict) and r.get("_body") else r for r in rows]

    @staticmethod
    def public_value(key: str, value: Any) -> Any:
        """응답에서 암호 해시 제거"""
        if key == "projectUsers" and isinstance(value, list):
            return [
                {k: v for k, v in dict(u, pwdHash="").items() if k not in ("pwdReset",)}
                for u in value
                if isinstance(u, dict)
            ]
        return value

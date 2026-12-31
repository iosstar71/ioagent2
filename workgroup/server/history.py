# -*- coding: utf-8 -*-
"""변경 이력 — VOC · 요구사항 · 결함 · 패치가 저장될 때 바뀌기 전 행을 historyData 에 남김 (화면 static/js/core/history.js 와 같은 규칙)

  이력 한 줄 {k: 자료 묶음, u: 행 열쇠(_uid), system, until: 이 시각 전까지 이 값, by, row: 그때의 행 | None(아직 없던 행)}
  주간보고 작성 완료 스냅샷은 목록 대신 시각만 두고, 보고서를 볼 때 화면이 이력 + 지금 자료로 그 시각의 목록을 다시 만듦
"""
from __future__ import annotations

import copy
import json
from typing import Any

from .settings import dataset_keys

KEYS = dataset_keys("history")   # 정의: static/js/core/datasets.js


def _key(row: Any) -> str:
    return str((row.get("_uid") or row.get("id") or "") if isinstance(row, dict) else "")


# 프로그램이 붙이는 칸 — 비교에서 뺌 (화면 ChangeHistory.AUTO 와 같은 목록)
AUTO = ("_uid", "reqUid", "predUids", "sourceUid", "_upd", "_updBy")


def compare_text(row: dict) -> str:
    return (
        json.dumps({k: v for k, v in row.items() if k not in AUTO}, sort_keys=True, ensure_ascii=False)
        if isinstance(row, dict)
        else json.dumps(row)
    )


def changes(key: str, old_rows: Any, new_rows: Any, at: str, by: str) -> list:
    """이전 행 목록과 새 행 목록을 비교 → 바뀐 행 · 지운 행(바뀌기 전 값) · 새 행(row None) 이력 줄.
    같은 행 = 고유 키(_uid), 한쪽에 없으면 ID (화면 ChangeHistory.changes 와 같은 규칙)"""
    out = []
    old_rows = [r for r in (old_rows or []) if isinstance(r, dict)]
    by_uid = {str(r["_uid"]): r for r in old_rows if r.get("_uid")}
    by_id = {str(r["id"]): r for r in old_rows if r.get("id") not in (None, "")}
    used = set()
    for n in (new_rows or []):
        if not isinstance(n, dict):
            continue
        o = (n.get("_uid") and by_uid.get(str(n["_uid"]))) or (
            n.get("id") not in (None, "") and by_id.get(str(n["id"]))
        )
        if not o:
            out.append(
                {"k": key, "u": _key(n), "system": str(n.get("system") or ""), "until": at, "by": by, "row": None}
            )
            continue
        used.add(id(o))
        if compare_text(n) != compare_text(o):
            out.append(
                {
                    "k": key,
                    "u": _key(n),
                    "system": str(o.get("system") or ""),
                    "until": at,
                    "by": by,
                    "row": copy.deepcopy(o),
                }
            )
    for o in old_rows:
        if id(o) not in used:
            out.append(
                {
                    "k": key,
                    "u": _key(o),
                    "system": str(o.get("system") or ""),
                    "until": at,
                    "by": by,
                    "row": copy.deepcopy(o),
                }
            )
    return out

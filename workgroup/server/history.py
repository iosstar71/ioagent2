# -*- coding: utf-8 -*-
"""변경 이력 — VOC · 요구사항이 저장될 때 바뀌기 전 행을 historyData 에 남김 (화면 static/js/core/history.js 와 같은 규칙)

  이력 한 줄 {k: 자료 묶음, u: 행 열쇠(_uid), system, until: 이 시각 전까지 이 값, by, row: 그때의 행 | None(아직 없던 행)}
  주간보고 작성 완료 스냅샷은 목록 대신 시각만 두고, 보고서를 볼 때 화면이 이력 + 지금 자료로 그 시각의 목록을 다시 만듦
"""
import copy
import json

KEYS = ("vocData", "reqMasterData")


def _key(r):
    return str((r.get("_uid") or r.get("id") or "") if isinstance(r, dict) else "")


def _canon(r):
    return json.dumps({k: v for k, v in r.items() if k not in ("_upd", "_updBy")}, sort_keys=True, ensure_ascii=False) if isinstance(r, dict) else json.dumps(r)


def changes(key, old_rows, new_rows, at, by):
    """이전 행 목록과 새 행 목록을 비교 → 바뀐 행 · 지운 행(바뀌기 전 값) · 새 행(row None) 이력 줄"""
    out = []
    old = {_key(r): r for r in (old_rows or []) if isinstance(r, dict) and _key(r)}
    cur = {_key(r): r for r in (new_rows or []) if isinstance(r, dict) and _key(r)}
    for u, r in old.items():
        n = cur.get(u)
        if n is None or _canon(n) != _canon(r):
            out.append({"k": key, "u": u, "system": str(r.get("system") or ""), "until": at, "by": by, "row": copy.deepcopy(r)})
    for u, r in cur.items():
        if u not in old:
            out.append({"k": key, "u": u, "system": str(r.get("system") or ""), "until": at, "by": by, "row": None})
    return out

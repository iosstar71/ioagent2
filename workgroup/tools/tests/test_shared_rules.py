# -*- coding: utf-8 -*-
"""JS · Python 규칙 두 벌의 공통 시험 사례 (fixtures/shared_rules_cases.json) — Python 쪽.
JS 쪽은 저장소 맨 위 tools/tests/unit/run_unit.js 가 같은 파일을 읽음. 실행: python tools/tests/test_shared_rules.py"""
import datetime
import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]   # 조립한 Workgroup 폴더 · 저장소의 workgroup/
sys.path.insert(0, str(ROOT))

from server import approvals, history, permission, row_stamp, week_actual  # noqa: E402

CASES = json.loads((pathlib.Path(__file__).parent / "fixtures" / "shared_rules_cases.json").read_text(encoding="utf-8"))["cases"]


def run(fn, a):
    if fn == "stamp":
        row_stamp.now_str = lambda: a["now"]
        return row_stamp.self_stamp(a["key"], a["user"], a["incoming"], a["stored"])
    if fn == "upperChanged":
        return permission.upper_changed(a["rowsIn"], a["rowsDb"], a["level"], a["checkWeight"])
    if fn == "clampProgress":
        return permission.clamp_progress(a["key"], a["value"])
    if fn == "scopeView":
        return list(permission.scope_view(a["key"], a["rows"], a["revs"], a["user"], a["cfg"], a["deps"]))
    if fn == "rowVisible":
        return bool(permission.row_visible(a["key"], a["row"], a["user"]))
    if fn == "ownRows":
        return list(permission.own_rows(a["key"], a["value"], a["revs"], a["user"]))
    if fn == "historyChanges":
        return history.changes(a["key"], a["old"], a["new"], a["at"], a["by"])
    if fn == "owns":
        return permission.owns(a["own"], a["sys"])
    if fn == "movedOut":
        return permission.moved_out(a["refused"], a["kept"])
    if fn == "saveRow":   # 역할 × 목록 × 동작: store.save 의 ① 권한 ③ 행 규칙 → refused · kept(남의 행은 서버 값) · saved
        inc, st = a["incoming"], a["stored"]
        first = lambda v: (v[0] if v else None) if isinstance(v, list) else v
        if not permission.can_write(a["user"], a["key"], a["part"], a.get("row") or first(inc) or first(st)):
            return "refused"
        return "kept" if permission.row_filter(a["key"], a["user"], inc, st)[1] else "saved"
    if fn == "approvalMode":
        return approvals.mode(a["cfg"])
    if fn == "approvers":
        return approvals.approvers(a["kind"], a["cfg"], a["roles"])
    if fn == "canDecide":
        return approvals.can_decide(a["kind"], a["cfg"], a["roles"], a["role"])
    if fn == "approvalGate":
        return approvals.gate(a["kind"], a["cfg"], a["roles"], a["role"], a["incoming"], a["stored"])
    if fn == "approvalMarks":
        return list(approvals.keep_marks(a["kind"], a["cfg"], a["roles"], a["role"], a["manage"], a["incoming"], a["storedPart"], a["storedAll"]))
    if fn == "approvalDecisionOnly":
        return approvals.decision_only(a["kind"], a["cfg"], a["roles"], a["role"], a["incoming"], a["stored"])
    if fn == "weekEnd":
        return week_actual.week_end(datetime.date.fromisoformat(a["iso"]), a["wsd"])
    if fn == "weekRecord":
        return list(week_actual.record(a["wbs"], a["rows"], a["systems"], a["week"], ("N", "me")))
    if fn == "weekThrough":
        through = week_actual.through(a["rows"])
        return [through, week_actual.covers(through, a["week"])]
    if fn == "weekKeep":
        rows, kept = week_actual.keep(a["rows"], a["prev"])
        return [kept, rows]
    if fn == "weekGuard":
        return week_actual.guard(a["rows"], a["prev"], ("N", "me"))
    if fn == "isMe":
        return bool(permission.is_me(a["v"], a["user"]))
    raise KeyError(fn)


def norm(v):
    """JSON 으로 오간 값 비교 (100 == 100.0, 튜플 = 목록)"""
    return json.loads(json.dumps(v, sort_keys=True))


class SharedRulesTest(unittest.TestCase):
    def test_cases(self):
        for c in CASES:
            with self.subTest(c["fn"] + ": " + c["name"]):
                got = norm(run(c["fn"], json.loads(json.dumps(c["args"]))))
                want = norm(c["want"])
                if c["fn"] == "historyChanges":   # 줄 순서는 약속하지 않음
                    got, want = sorted(got, key=json.dumps), sorted(want, key=json.dumps)
                self.assertEqual(got, want)


if __name__ == "__main__":
    unittest.main(verbosity=1)

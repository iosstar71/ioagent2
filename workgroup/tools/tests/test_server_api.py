# -*- coding: utf-8 -*-
"""
DB 서버 API 자동 테스트 (Python 표준 라이브러리만 사용)

프로그램 폴더를 임시 폴더로 복사한 뒤 빈 DB 로 wbs_db_server.py 를 기동하여 검증합니다.
(실제 운영 DB data/wbs_enterprise.db 는 건드리지 않음)

사용법 (프로그램 폴더에서):
    python tools/tests/test_server_api.py
"""
import base64
import hmac
import hashlib
import json
import os
import re
import shutil
import socket
import sqlite3
import ssl
import http.client
import signal
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SALT = "WBS_OFFLINE_SECURITY_SALT_2026"


def h(pwd):
    return hashlib.sha256((pwd + SALT).encode("utf-8")).hexdigest()


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def copy_program(dst, lock_mode="off", lock_hours=None):
    """프로그램 폴더(설정 · 서버 · 화면 · 초기 데이터)를 시험용 폴더로 복사
    [Workgroup] 기존 저장 · 권한 시험은 체크아웃 잠금을 끄고(lock_mode=off), 잠금 시험(LockApiTest)은 required 로"""
    shutil.copy(ROOT / "wbs_db_server.py", dst / "wbs_db_server.py")
    for d in ("conf", "server", "webapp"):
        shutil.copytree(ROOT / d, dst / d, ignore=shutil.ignore_patterns("__pycache__"))
    ini = dst / "conf" / "app.ini"
    text = ini.read_text(encoding="utf-8")
    text = "\n".join(("lock_mode=" + lock_mode) if l.startswith("lock_mode=") else (("lock_hours=" + str(lock_hours)) if lock_hours and l.startswith("lock_hours=") else l)
                     for l in text.split("\n"))
    text = text.replace("self_password_reset=0", "self_password_reset=1")   # 시험용 경로도 확인 (배포 기본값은 0 — test_45)
    ini.write_text(text, encoding="utf-8")
    (dst / "data").mkdir()
    # the package starts empty; tests start from the sample fixture
    sample = (ROOT / "tools" / "tests" / "fixtures" / "initial_sample.json").read_text(encoding="utf-8")
    (dst / "data" / "initial_data.json").write_text(sample, encoding="utf-8")
    (dst / "webapp" / "static" / "js" / "core" / "initial-data.js").write_text("window.AX_INITIAL_DATA = " + sample + ";\n", encoding="utf-8")


class ServerApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="axpmys_test_"))
        copy_program(cls.tmp)
        cls.port = free_port()
        cls.base = f"http://127.0.0.1:{cls.port}"
        cls.pwd = {}
        cls.proc = subprocess.Popen([sys.executable, "wbs_db_server.py", "--port", str(cls.port), "--host", "127.0.0.1", "--silent"],
                                    cwd=cls.tmp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                urllib.request.urlopen(cls.base + "/api/db/ping", timeout=1)
                break
            except Exception:
                time.sleep(0.2)
        cls.admin = cls.ready("admin")

    def test_zz_log_files(self):
        """로그 파일은 항상 (--silent 여도): 서버 기록에 시작 줄, 요청은 접속 로그에만"""
        logs = self.tmp / "logs"
        srv = list(logs.glob("server_*.log"))
        acc = list(logs.glob("access_*.log"))
        self.assertTrue(srv and acc, list(logs.iterdir()) if logs.exists() else "no logs folder")
        time.sleep(0.3)
        self.assertIn("[START]", srv[0].read_text(encoding="utf-8"))
        self.assertIn("/api/", "".join(p.read_text(encoding="utf-8") for p in acc))
        self.assertNotIn("/api/db/ping", srv[0].read_text(encoding="utf-8"))
        # 접속 로그 한 줄: 주소 · 멤버 · 요청 · 코드 · 크기 · 걸린 시간 · 프로젝트
        self.assertRegex("".join(p.read_text(encoding="utf-8") for p in acc), r'127\.0\.0\.1 \S+ "POST /api/[^"]+" 200 \d+ \d+ms project=')

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=20)
        shutil.rmtree(cls.tmp, ignore_errors=True)

    @classmethod
    def call(cls, path, body=None, token=None, method="POST", project=None):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = "Bearer " + token
        if project:
            headers["X-Project-Id"] = project
        data = None if method == "GET" else json.dumps(body or {}).encode()
        req = urllib.request.Request(cls.base + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    @classmethod
    def login(cls, emp, pwd, project="DEFAULT"):
        return cls.call("/api/auth/login", {"empNo": emp, "pwdHash": h(pwd), "loginProject": project})

    @classmethod
    def ready(cls, emp, project="DEFAULT"):
        """멤버 선택 → 초기 암호면 변경(필수) → 사용 가능한 토큰 반환"""
        cur = cls.pwd.get(emp, "1234")
        s, d = cls.login(emp, cur, project)
        assert s == 200, (emp, s, d)
        if d["user"].get("mustChangePassword"):
            new = "Test" + emp.replace("_", "") + "2026"
            s2, d2 = cls.call("/api/auth/change-password", {"empNo": emp, "oldHash": h(cur), "newHash": h(new)})
            assert s2 == 200, d2
            cls.pwd[emp] = new
            s, d = cls.login(emp, new, project)
        return d["token"]

    def app_config(self):
        txt = urllib.request.urlopen(self.base + "/static/js/config/app-config.js").read().decode("utf-8")
        return json.loads(txt[txt.index("{"):txt.rindex("}") + 1])

    def load(self, keys, token=None, project=None):
        s, d = self.call("/api/db/load", {"keys": keys}, token or self.admin, project=project)
        self.assertEqual(s, 200)
        return d["data"], d["revs"]

    # ---------------------------------------------------------------- 인증
    def test_01_auth_required(self):
        s, _ = self.call("/api/db/load", {})
        self.assertEqual(s, 401)

    def test_02_ping_and_static_block(self):
        s, d = self.call("/api/db/ping", method="GET")
        self.assertEqual(s, 200)
        self.assertTrue(d["ok"])
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(self.base + "/data/wbs_enterprise.db")
        self.assertEqual(ctx.exception.code, 403)

    def test_03_password_hash_hidden(self):
        data, _ = self.load(["projectUsers"])
        self.assertTrue(all(u.get("pwdHash", "") == "" for u in data["projectUsers"]))

    # ---------------------------------------------------------------- 권한 / 충돌
    def test_10_member_saves_only_own_subsystem(self):
        token = self.ready("lead_lee")  # MEMBER / W1 — 다른 서브시스템(W2)은 받지도 못함 → 관리자 자료로 W2 를 보내 봄
        data, revs = self.load(["wbsData"], token)
        adata, arevs = self.load(["wbsData"])
        leaf = lambda rows: next(x for x in rows if x["level"] >= 3)
        w1 = [dict(r) for r in data["wbsData"] if r["system"] == "W1" and not r.get("_ref")]
        w2 = [dict(r) for r in adata["wbsData"] if r["system"] == "W2"]
        leaf(w1)["name"] += "_T"
        leaf(w2)["name"] += "_T"
        base = {"W1": revs["wbsData"]["W1"]["rev"], "W2": arevs["wbsData"]["W2"]["rev"]}
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": w1, "W2": w2}, "base": base}}}, token)
        self.assertEqual(s, 200)
        self.assertIn("wbsData[W2]", r["blocked"])
        saved = r["data"]["wbsData"]
        self.assertTrue(any(x["name"].endswith("_T") and x["system"] == "W1" for x in saved))
        adata, _ = self.load(["wbsData"])
        self.assertFalse(any(x["name"].endswith("_T") and x["system"] == "W2" for x in adata["wbsData"]))

    def test_11b_dependency_saved_per_main_subsystem(self):
        """외부 의존(dependencyData): 대표 서브시스템(system) 단위로 저장 · 권한 — 멤버는 자기 서브시스템 것만"""
        row = lambda sid, sys_: {"_uid": "dep-" + sid, "id": sid, "system": sys_, "systems": [sys_, "W2"], "dir": "받음", "type": "일반작업", "cat": "방화벽",
                                 "title": "방화벽 " + sid, "status": "요청", "tasks": "", "taskUids": [], "log": []}
        data, revs = self.load(["dependencyData"])
        base = {k: v["rev"] for k, v in (revs.get("dependencyData") or {}).items()}
        s, r = self.call("/api/db/save", {"changes": {"dependencyData": {"parts": {"W1": [row("DEP-01", "W1")], "W2": [row("DEP-02", "W2")]},
                                                                          "base": {"W1": base.get("W1", 0), "W2": base.get("W2", 0)}}}}, self.admin)
        self.assertEqual(s, 200, r)
        data, revs = self.load(["dependencyData"])
        self.assertEqual(sorted(x["id"] for x in data["dependencyData"]), ["DEP-01", "DEP-02"])
        self.assertEqual(data["dependencyData"][0]["systems"][1], "W2")
        token = self.ready("lead_lee")  # MEMBER / W1
        w1, w2 = row("DEP-01", "W1"), row("DEP-02", "W2")
        w1["status"] = w2["status"] = "완료"
        s, r = self.call("/api/db/save", {"changes": {"dependencyData": {"parts": {"W1": [w1], "W2": [w2]},
                                                                          "base": {"W1": revs["dependencyData"]["W1"]["rev"], "W2": revs["dependencyData"]["W2"]["rev"]}}}}, token)
        self.assertEqual(s, 200, r)
        self.assertIn("dependencyData[W2]", r["blocked"])
        self.assertEqual({x["id"] for x in r["data"]["dependencyData"]}, {"DEP-01"})   # 멤버(W1)에게는 W1 이 관련된 것만 보임
        adata, _ = self.load(["dependencyData"])
        saved = {x["id"]: x["status"] for x in adata["dependencyData"]}
        self.assertEqual(saved, {"DEP-01": "완료", "DEP-02": "요청"})

    def test_11b2_save_writes_only_changed_partitions(self):
        """저장은 바뀐 파티션 줄만 씀 — 다른 서브시스템의 WBS 줄 · 외부 조회용 표 줄은 그대로"""
        data, revs = self.load(["wbsData"])
        parts = {}
        for t in data["wbsData"]:
            if not t.get("_ref"):
                parts.setdefault(t.get("system", ""), []).append(t)
        if len(parts) < 2:
            self.skipTest("서브시스템이 둘 이상인 시험 자료가 필요")
        a, b = sorted(parts)[:2]
        db_path = str(self.tmp / "data" / "wbs_enterprise.db")
        def snap():
            conn = sqlite3.connect(db_path)
            row = conn.execute("SELECT JSON_TEXT FROM TB_WBS_PART WHERE DATA_KEY LIKE '%wbsData' AND PART=?", (b,)).fetchone()
            seqs = conn.execute("SELECT GROUP_CONCAT(ROW_SEQ) FROM TB_WBS_TASK WHERE SUBSYSTEM_NAME=?", (b,)).fetchone()
            conn.close()
            return row, seqs
        before = snap()
        rows = [dict(t) for t in parts[a]]
        rows[-1]["name"] = rows[-1].get("name", "") + " (P2)"
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {a: rows}, "base": {a: revs["wbsData"][a]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200, r)
        self.assertEqual(snap(), before)   # B 파티션 줄 · B 의 외부 조회용 줄은 손대지 않음
        data2, revs2 = self.load(["wbsData"])
        self.assertTrue(any(t.get("name", "").endswith("(P2)") for t in data2["wbsData"]))
        self.assertEqual(revs2["wbsData"][a]["rev"], revs["wbsData"][a]["rev"] + 1)
        self.assertEqual(revs2["wbsData"][b], revs["wbsData"][b])

    def test_11c_weekly_and_meeting_bodies_on_demand(self):
        """주간보고 · 회의: 목록은 머리만(_lite), 본문은 /api/db/body · full 로. 머리만 저장해도 본문 유지, 행을 지우면 본문도 지움"""
        wr = {"id": "WR-BODY-1", "scope": "ALL", "scopeValue": "", "status": "DONE", "weekNo": 3, "currentWeekSummary": "요약",
              "currentWeekTasks": [{"id": "T1", "name": "작업"}], "nextWeekTasks": [], "snapshot": {"takenAt": "x", "reqs": [1, 2, 3]}}
        mt = {"id": "MTG-BODY-1", "system": "ALL", "title": "회의", "date": "2027-01-05", "status": "완료", "notes": "메모",
              "agendas": [{"title": "안건", "decision": "결정"}], "attendees": [{"name": "갑"}], "actionItems": [{"id": "A1", "title": "할 일"}]}
        s, r = self.call("/api/db/save", {"changes": {"weeklyReportsData": {"parts": {wr["id"]: wr}, "base": {}},
                                                      "meetingsData": {"parts": {mt["id"]: mt}, "base": {}}}}, self.admin)
        self.assertEqual(s, 200, r)
        got = next(x for x in r["data"]["weeklyReportsData"] if x["id"] == wr["id"])
        self.assertTrue(got.get("_lite"))
        self.assertNotIn("snapshot", got)
        data, revs = self.load(["weeklyReportsData", "meetingsData"])
        w = next(x for x in data["weeklyReportsData"] if x["id"] == wr["id"])
        m = next(x for x in data["meetingsData"] if x["id"] == mt["id"])
        self.assertTrue(w["_lite"] and m["_lite"])
        self.assertNotIn("currentWeekTasks", w)
        self.assertNotIn("agendas", m)
        self.assertEqual(m["actionItems"][0]["id"], "A1")          # Action Item 은 머리 (체크할 일 · 현황이 씀)
        self.assertEqual(m["notes"], "메모")
        self.assertEqual(m["_bodyN"]["agendas"], 1)
        s, b = self.call("/api/db/body", {"key": "weeklyReportsData", "ids": [wr["id"]]}, self.admin)
        self.assertEqual(s, 200, b)
        self.assertEqual(b["rows"][0]["snapshot"]["reqs"], [1, 2, 3])
        self.assertNotIn("_lite", b["rows"][0])
        # 머리만(_lite) 바꿔 저장 → 본문은 그대로
        m2 = dict(m, status="취소")
        s, r = self.call("/api/db/save", {"changes": {"meetingsData": {"parts": {mt["id"]: m2}, "base": {mt["id"]: revs["meetingsData"][mt["id"]]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200, r)
        s, b = self.call("/api/db/body", {"key": "meetingsData", "ids": [mt["id"]]}, self.admin)
        self.assertEqual((b["rows"][0]["status"], b["rows"][0]["agendas"][0]["decision"]), ("취소", "결정"))
        # 본문째 저장 → 바뀐 본문, 표식(_bodyV)도 바뀜
        full = dict(b["rows"][0], agendas=[{"title": "안건", "decision": "바뀐 결정"}])
        _, revs = self.load(["meetingsData"])
        s, r = self.call("/api/db/save", {"changes": {"meetingsData": {"parts": {mt["id"]: full}, "base": {mt["id"]: revs["meetingsData"][mt["id"]]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200, r)
        v2 = next(x for x in r["data"]["meetingsData"] if x["id"] == mt["id"])["_bodyV"]
        self.assertNotEqual(v2, m["_bodyV"])
        # 내보내기(full) = 본문까지
        s, d = self.call("/api/db/load", {"keys": ["meetingsData"], "full": True}, self.admin)
        fm = next(x for x in d["data"]["meetingsData"] if x["id"] == mt["id"])
        self.assertEqual(fm["agendas"][0]["decision"], "바뀐 결정")
        self.assertNotIn("_lite", fm)
        # 행 삭제 → 본문도 지움
        _, revs = self.load(["weeklyReportsData", "meetingsData"])
        s, r = self.call("/api/db/save", {"changes": {"weeklyReportsData": {"parts": {wr["id"]: None}, "base": {wr["id"]: revs["weeklyReportsData"][wr["id"]]["rev"]}},
                                                      "meetingsData": {"parts": {mt["id"]: None}, "base": {mt["id"]: revs["meetingsData"][mt["id"]]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200, r)
        s, b = self.call("/api/db/body", {"key": "weeklyReportsData", "ids": [wr["id"]]}, self.admin)
        self.assertEqual(b["rows"], [])
        conn = sqlite3.connect(str(self.tmp / "data" / "wbs_enterprise.db"))
        left = conn.execute("SELECT COUNT(*) FROM TB_WBS_PART WHERE PART IN (?, ?) AND (BODY_JSON IS NOT NULL OR JSON_TEXT IS NOT NULL)", (wr["id"], mt["id"])).fetchone()[0]
        conn.close()
        self.assertEqual(left, 0)

    def test_11d_large_json_is_gzipped_when_asked(self):
        """큰 응답은 브라우저가 gzip 을 받을 수 있다고 하면 압축 (받지 못하면 그대로)"""
        import gzip
        req = urllib.request.Request(self.base + "/api/db/load", data=json.dumps({"keys": ["wbsData"]}).encode(),
                                     headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.admin, "Accept-Encoding": "gzip"}, method="POST")
        with urllib.request.urlopen(req, timeout=10) as r:
            self.assertEqual(r.headers.get("Content-Encoding"), "gzip")
            raw = r.read()
        self.assertTrue(json.loads(gzip.decompress(raw))["ok"])
        s, d = self.call("/api/db/load", {"keys": ["wbsData"]}, self.admin)   # Accept-Encoding 없음 → 압축 안 함
        self.assertEqual(s, 200)

    def _user(self, emp, role, sub):
        req = {"isNew": True, "empNo": emp, "name": emp, "dept": "", "sysAdmin": False, "projectRoles": {"DEFAULT": {"role": role, "subsystem": sub}}}
        s, d = self.call("/api/admin/users/save", req, self.admin)
        if s == 409:
            req["isNew"] = False
            s, d = self.call("/api/admin/users/save", req, self.admin)
        self.assertEqual(s, 200, d)
        return self.ready(emp)

    def test_11k_permission_review_fixes(self):
        """검토서 9 (0.9.85): A1 담당 밖으로 옮긴 행은 빠지는 쪽도 저장 안 함 · A9 빈 담당 = 담당 없음 · PERM-02 멤버는 다른 구조 못 받음"""
        tok = self._user("pk_lead", "LEAD", "W1")
        data, revs = self.load(["vocData"], tok)
        w1 = [dict(v) for v in data["vocData"] if v["system"] == "W1"]
        w2 = [dict(v) for v in data["vocData"] if v["system"] == "W2"]
        self.assertTrue(w1, "sample has W1 VOC")
        moved = dict(w1[0], system="W2")
        base = {k: (revs["vocData"].get(k) or {}).get("rev", 0) for k in ("W1", "W2")}
        s, r = self.call("/api/db/save", {"changes": {"vocData": {"parts": {"W1": w1[1:], "W2": w2 + [moved]}, "base": base}}}, tok)
        self.assertEqual(s, 200, r)
        self.assertIn("vocData[W1] (담당 밖으로 옮긴 행)", r.get("blocked") or [], r)
        data, _ = self.load(["vocData"], self.admin)
        self.assertTrue(any(v["id"] == w1[0]["id"] and v["system"] == "W1" for v in data["vocData"]), "row kept in W1")
        # A9: 담당이 빈 PL 은 아무 서브시스템도 고치지 못함 (예전: 전체 담당)
        none = self._user("pk_none", "LEAD", "")
        data, revs = self.load(["vocData"], self.admin)
        w2 = [dict(v) for v in data["vocData"] if v["system"] == "W2"]
        if w2:
            w2[0]["title"] = str(w2[0].get("title") or "") + "_x"
            s, r = self.call("/api/db/save", {"changes": {"vocData": {"parts": {"W2": w2}, "base": {"W2": revs["vocData"]["W2"]["rev"]}}}}, none)
            self.assertIn("vocData[W2]", r.get("blocked") or [], r)
        # PERM-02: 멤버(실적 칸만)는 다른 서브시스템 WBS 구조를 받지 못함, PL 은 받음
        mem = self._user("pk_mem", "MEMBER", "W1")
        s, _ = self.call("/api/wbs/structure", {"system": "W2"}, mem)
        self.assertEqual(s, 403)
        s, r = self.call("/api/wbs/structure", {"system": "W2"}, tok)
        self.assertEqual(s, 200, r)

    def test_11l_member_rows_self_admin_dept_restricted(self):
        """PERM-03 관리자 스스로 해제 막음 · 관리자 계정을 낮추면 고른 역할 · PERM-04 본인 부서 · PERM-05 비공개 프로젝트 스스로 가입 막음"""
        users, revs = self.load(["projectUsers"])
        me = next(u for u in users["projectUsers"] if u["empNo"] == "admin")
        row = dict(me, role="PM", projectRoles={"DEFAULT": {"role": "PM", "subsystem": "ALL"}})
        s, r = self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"admin": row}, "base": {"admin": revs["projectUsers"]["admin"]["rev"]}}}}, self.admin)
        self.assertTrue(any("admin" in b for b in r.get("blocked") or []), r)
        # 본인 부서: 프로젝트별 참여 정보에도 반영
        tok = self._user("pk_dept", "MEMBER", "W1")
        users, revs = self.load(["projectUsers"], tok)
        mine = dict(next(u for u in users["projectUsers"] if u["empNo"] == "pk_dept"), dept="새부서")
        s, r = self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"pk_dept": mine}, "base": {"pk_dept": revs["projectUsers"]["pk_dept"]["rev"]}}}}, tok)
        self.assertEqual(s, 200, r)
        users, _ = self.load(["projectUsers"])
        got = next(u for u in users["projectUsers"] if u["empNo"] == "pk_dept")
        self.assertEqual(got.get("dept"), "새부서", got)
        # 비공개 프로젝트에는 스스로 가입하지 못함
        s, r = self.call("/api/projects/create", {"name": "비공개시험", "startDate": "2028-01-01", "endDate": "2028-06-30", "restricted": True}, self.admin)
        self.assertEqual(s, 200, r)
        pid = r["project"]["id"]
        s, r = self.call("/api/auth/register", {"user": {"empNo": "pk_self", "name": "pk_self", "pwdHash": h("Abcd2026")}, "projectId": pid})
        self.assertEqual(s, 403, r)

    def test_11j_risk_issue_by_role(self):
        """리스크 · 이슈(riskData): 서브시스템 단위 — PM 전체, PL 담당 서브시스템만, 프로젝트 공통("")은 PM 만, 멤버 · 조회는 못 고침. 보는 범위는 담당 + 공통"""
        row = lambda rid, sys_: {"_uid": "rsk-" + rid, "id": rid, "kind": "리스크", "title": "위험 " + rid, "system": sys_, "impact": "중", "action": "",
                                 "owner": "", "due": "", "status": "진행", "source": "", "regDate": "2027-01-04", "log": []}
        _, revs = self.load(["riskData"])
        base = lambda rv, ks: {k: (rv.get("riskData") or {}).get(k, {}).get("rev", 0) for k in ks}
        s, r = self.call("/api/db/save", {"changes": {"riskData": {"parts": {"W1": [row("RSK-01", "W1")], "W2": [row("RSK-02", "W2")], "": [row("RSK-03", "")]},
                                                                   "base": base(revs, ["W1", "W2", ""])}}}, self.admin)
        self.assertEqual(s, 200, r)
        self.assertFalse(r.get("blocked"), r)
        lead = self._user("rk_lead", "LEAD", "W1")
        data, revs = self.load(["riskData"], lead)
        self.assertEqual(sorted(x["id"] for x in data["riskData"]), ["RSK-01", "RSK-03"])      # 담당 + 공통
        edit = lambda rid: dict(next(x for x in data["riskData"] if x["id"] == rid), kind="이슈")
        s, r = self.call("/api/db/save", {"changes": {"riskData": {"parts": {"W1": [edit("RSK-01")], "W2": [row("RSK-02", "W2")], "": [edit("RSK-03")]},
                                                                   "base": base(revs, ["W1", "W2", ""])}}}, lead)
        self.assertEqual(s, 200, r)
        self.assertEqual(sorted(r.get("blocked") or []), ["riskData[W2]", "riskData[]"])
        member = self._user("rk_member", "MEMBER", "W1")
        mdata, mrevs = self.load(["riskData"], member)
        s, r = self.call("/api/db/save", {"changes": {"riskData": {"parts": {"W1": [dict(x, status="종료") for x in mdata["riskData"] if x["system"] == "W1"]},
                                                                   "base": base(mrevs, ["W1"])}}}, member)
        self.assertIn("riskData[W1]", r.get("blocked") or [], r)
        adata, _ = self.load(["riskData"])
        saved = {x["id"]: (x["kind"], x["status"]) for x in adata["riskData"]}
        self.assertEqual(saved, {"RSK-01": ("이슈", "진행"), "RSK-02": ("리스크", "진행"), "RSK-03": ("리스크", "진행")})

    def test_11k_change_history_recorded_by_server(self):
        """변경 이력: VOC · 요구사항을 저장하면 서버가 바뀌기 전 행을 historyData 에 남김 (주간보고 스냅샷은 이것으로 그 시각의 목록을 다시 만듦).
        화면이 historyData 를 직접 보내면 받지 않음"""
        data, revs = self.load(["vocData", "historyData"])
        n0 = len(data.get("historyData") or [])
        v = next(x for x in data["vocData"] if x.get("system") == "W1")
        part = [x for x in data["vocData"] if x.get("system") == "W1"]
        before = v.get("status")
        for x in part:
            if x is v:
                x["status"] = "완료" if before != "완료" else "진행"
        s, r = self.call("/api/db/save", {"changes": {"vocData": {"parts": {"W1": part}, "base": {"W1": revs["vocData"]["W1"]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200, r)
        self.assertIn("historyData", r["data"])          # 화면도 바로 받음 (지난 보고서를 다시 열 때)
        data2, revs2 = self.load(["historyData"])
        new = (data2.get("historyData") or [])[n0:]
        hit = [e for e in new if e["k"] == "vocData" and e["u"] == (v.get("_uid") or v.get("id"))]
        self.assertEqual(len(hit), 1, new)
        self.assertEqual(hit[0]["row"]["status"], before)
        self.assertEqual(hit[0]["system"], "W1")
        s, r = self.call("/api/db/save", {"changes": {"historyData": {"parts": {"W1": []}, "base": {"W1": revs2["historyData"]["W1"]["rev"]}}}}, self.admin)
        self.assertIn("historyData[W1]", r.get("blocked") or [], r)

    def test_11f_view_scope_default_all(self):
        """담당 외 서브시스템 조회: 설정이 없으면(처음 값) 조회 멤버도 다른 서브시스템 상세 행을 받음 · 끄면 담당만 (2026-12-29 사용자)"""
        cfg, revs = self.load(["projectConfig"])
        c = {k: v for k, v in cfg["projectConfig"].items() if k != "viewAllSubsystems"}
        s, r = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": c}, "base": {"*": revs["projectConfig"]["*"]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200, r)
        try:
            tok = self._user("pv_viewer2", "VIEWER", "W1")
            data, _ = self.load(["wbsData"], tok)
            self.assertTrue(any(t["system"] == "W2" and t["level"] > 1 and not t.get("_ref") for t in data["wbsData"]))
        finally:
            cfg, revs = self.load(["projectConfig"])
            c = dict(cfg["projectConfig"], viewAllSubsystems=False)
            s, r = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": c}, "base": {"*": revs["projectConfig"]["*"]["rev"]}}}}, self.admin)
            self.assertEqual(s, 200, r)

    def test_11e_view_scope_by_role(self):
        """보는 범위: 조회 · 멤버는 담당 서브시스템 + 공통(PMO · ALL)만, WBS 다른 서브시스템은 최상위 요약 · 선행만 _ref. PMO 는 전체"""
        tok = self._user("pv_viewer", "VIEWER", "W1")
        data, revs = self.load(["wbsData", "vocData", "meetingsData", "weeklyReportsData"], tok)
        own = [t for t in data["wbsData"] if not t.get("_ref")]
        self.assertEqual(sorted({t["system"] for t in own}), ["PMO", "W1"])
        refs = [t for t in data["wbsData"] if t.get("_ref")]
        self.assertTrue(any(t["level"] == 1 and t["system"] == "W2" for t in refs))          # 번호 · 전체 공정률용 최상위 요약
        # 하위 Task 요약은 숫자만(_refLite) — 이름은 선행 · 외부 의존 관련 Task 에만
        self.assertFalse(any(t["level"] > 1 and t["system"] == "A1" and t.get("name") for t in refs if t["id"] not in
                             {p for x in own for p in str(x.get("pred") or "").replace(",", " ").split()}))
        lite = [t for t in data["wbsData"] if t.get("_refLite")]   # 「프로젝트 전체」 다시 계산용 — 숫자만, 이름 · 담당자 없음
        self.assertTrue(lite and all("name" not in t and "owner" not in t for t in lite))
        self.assertEqual(sorted({v["system"] for v in data["vocData"]}), ["PMO", "W1"])
        self.assertTrue(all(m["system"] in ("W1", "PMO", "ALL") for m in data["meetingsData"]))
        self.assertEqual(set(revs["wbsData"]), {"PMO", "W1"})
        # 조회는 담당 서브시스템 WBS 를 저장 못 함 (VOC 등록만 — test_11i)
        w1 = [v for v in own if v["system"] == "W1"]
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": w1}, "base": {"W1": revs["wbsData"]["W1"]["rev"]}}}}, tok)
        self.assertIn("wbsData[W1]", r.get("blocked") or [], r)
        pmo = self._user("pv_pmo", "PMO", "W1")
        data2, revs2 = self.load(["vocData", "meetingsData"], pmo)
        self.assertGreater(len({v["system"] for v in data2["vocData"]}), 2)                 # PMO 는 전체
        s, r = self.call("/api/db/save", {"changes": {"vocData": {"parts": {"W2": [v for v in data2["vocData"] if v["system"] == "W2"]},
                                                                   "base": {"W2": revs2["vocData"]["W2"]["rev"]}}}}, pmo)
        self.assertIn("vocData[W2]", r.get("blocked") or [], r)                             # PMO 는 자료를 고치지 않음
        m = dict(data2["meetingsData"][0], title=data2["meetingsData"][0]["title"] + " (PMO)")
        s, r = self.call("/api/db/save", {"changes": {"meetingsData": {"parts": {m["id"]: m}, "base": {m["id"]: revs2["meetingsData"][m["id"]]["rev"]}}}}, pmo)
        self.assertNotIn(f"meetingsData[{m['id']}]", r.get("blocked") or [], r)          # 회의는 됨

    def test_11f_upper_levels_locked_for_lead_and_member(self):
        """PL · 멤버는 WBS 상위 레벨(1 ~ 2) 행을 추가 · 삭제 · 이름 변경 못 함 (하위는 됨), 보기용 _ref 행은 저장되지 않음"""
        tok = self.ready("lead_lee")   # MEMBER / W1
        data, revs = self.load(["wbsData"], tok)
        w1 = [dict(t) for t in data["wbsData"] if t["system"] == "W1" and not t.get("_ref")]
        base = {"W1": revs["wbsData"]["W1"]["rev"]}
        leaf = next(t for t in w1 if t["level"] >= 3)
        leaf["name"] += "_하위"
        for i, t in enumerate(w1):   # 화면이 붙이는 행 키(_uid)는 DB 에 없던 행이어도 상위 변경으로 보지 않음
            t["_uid"] = "u_test_%d" % i
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": w1 + [{"id": "9.9", "system": "W1", "level": 1, "_ref": True}]}, "base": base}}}, tok)
        self.assertEqual(s, 200, r)
        self.assertNotIn("wbsData[W1] (상위 레벨)", r.get("blocked") or [])
        self.assertFalse(any(t.get("id") == "9.9" for t in r["data"]["wbsData"] if not t.get("_ref")))
        data, revs = self.load(["wbsData"], tok)
        w1 = [dict(t) for t in data["wbsData"] if t["system"] == "W1" and not t.get("_ref")]
        up = next(t for t in w1 if t["level"] == 2)
        up["name"] += "_상위"
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": w1}, "base": {"W1": revs["wbsData"]["W1"]["rev"]}}}}, tok)
        self.assertIn("wbsData[W1] (상위 레벨)", r.get("blocked") or [], r)

    def test_11h_member_actuals_patch(self):
        """멤버: 자기 담당 Task(담당자가 비면 위 Task 의 담당자)의 실적 칸만 — 체크아웃 · 파티션 버전 없이 행 단위로, 먼저 고친 칸은 충돌"""
        tok = self._user("pa_mem", "MEMBER", "W1")
        data, revs = self.load(["wbsData"], self.admin)
        w1 = [dict(t) for t in data["wbsData"] if t["system"] == "W1"]
        grp = next(t for t in w1 if t["level"] == 3 and sum(1 for k in w1 if str(k["id"]).startswith(t["id"] + ".")) >= 2)
        kids = [t for t in w1 if str(t["id"]).startswith(grp["id"] + ".")]
        other = next(t for t in w1 if t["level"] == 4 and not str(t["id"]).startswith(grp["id"] + "."))
        grp["owner"] = "pa_mem"
        for k in kids:
            k["owner"] = ""
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": w1}, "base": {"W1": revs["wbsData"]["W1"]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200, r)
        a, b = kids[0], kids[1]
        val = 41 if a.get("aProg") != 41 else 42
        patch = [{"id": a["id"], "set": {"aProg": val, "aStart": "2027-01-04"}, "was": {"aProg": a.get("aProg"), "aStart": a.get("aStart")}},
                 {"id": other["id"], "set": {"aProg": 40}, "was": {"aProg": other.get("aProg")}},     # 남의 Task
                 {"id": b["id"], "set": {"pEnd": "2030-01-01"}, "was": {"pEnd": b.get("pEnd")}}]     # 계획 칸
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {}, "base": {}, "patch": {"W1": patch}}}}, tok)
        self.assertEqual(s, 200, r)
        self.assertIn("wbsData[W1] (2행: 담당 Task · 허용 칸 아님)", r["blocked"])
        data, _ = self.load(["wbsData"], self.admin)
        row = {t["id"]: t for t in data["wbsData"]}
        self.assertEqual((row[a["id"]]["aProg"], row[a["id"]]["aBy"]), (val, "pa_mem"))
        self.assertEqual((row[other["id"]].get("aProg"), row[b["id"]].get("pEnd")), (other.get("aProg"), b.get("pEnd")))
        # 다른 사람이 먼저 바꾼 칸 → 그 행은 서버 값 그대로 (충돌 목록)
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"patch": {"W1": [{"id": a["id"], "set": {"aProg": 5}, "was": {"aProg": 0}}]}}}}, tok)
        self.assertEqual((s, [c["id"] for c in r["rowConflicts"]]), (200, [a["id"]]), r)
        # 파티션 통째 저장은 멤버에게 막힘
        data, revs = self.load(["wbsData"], tok)
        mine = [t for t in data["wbsData"] if t["system"] == "W1" and not t.get("_ref")]
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": mine}, "base": {"W1": revs["wbsData"]["W1"]["rev"]}}}}, tok)
        self.assertIn("wbsData[W1]", r.get("blocked") or [], r)

    def test_11i_row_rules(self):
        """멤버: VOC 는 고치기 · 등록, 지우기는 자기 등록만 / 조회: VOC 등록 · 자기 VOC 만 (체크아웃 없이)"""
        mem, viewer = self._user("rr_mem", "MEMBER", "W1"), self._user("rr_view", "VIEWER", "W1")
        data, revs = self.load(["vocData"], self.admin)
        w1 = [t for t in data["vocData"] if t.get("system") == "W1"]
        self.assertTrue(w1)
        # 멤버가 남의 VOC 를 지움 → 막힘
        s, r = self.call("/api/db/save", {"changes": {"vocData": {"parts": {"W1": w1[1:]}, "base": {"W1": revs["vocData"]["W1"]["rev"]}}}}, mem)
        self.assertIn("vocData[W1] (남의 항목 1건은 그대로 둠)", r.get("blocked") or [], r)
        self.assertTrue(any(v["id"] == w1[0]["id"] for v in self.load(["vocData"])[0]["vocData"]))   # 지워지지 않음
        # 조회: 새 VOC 등록 → 등록자(regBy) = 본인, 남의 VOC 고치기 → 서버 값 그대로
        data, revs = self.load(["vocData"], self.admin)
        w1 = [t for t in data["vocData"] if t.get("system") == "W1"]
        new = {"id": "VOC-T-1", "system": "W1", "title": "현업 요청", "status": "진행전"}
        s, r = self.call("/api/db/save", {"changes": {"vocData": {"parts": {"W1": w1 + [new]}, "base": {"W1": revs["vocData"]["W1"]["rev"]}}}}, viewer)
        self.assertEqual((s, r.get("blocked")), (200, []), r)
        got = next(t for t in r["data"]["vocData"] if t["id"] == "VOC-T-1")
        self.assertEqual(got["regBy"], "rr_view")
        self.assertEqual(got["_updBy"], "rr_view")   # 최종 수정한 사람 (서버가 붙임)
        data, revs = self.load(["vocData"], viewer)
        rows = [dict(t) for t in data["vocData"] if t.get("system") == "W1"]
        next(t for t in rows if t["id"] != "VOC-T-1")["title"] += "_x"
        s, r = self.call("/api/db/save", {"changes": {"vocData": {"parts": {"W1": rows}, "base": {"W1": revs["vocData"]["W1"]["rev"]}}}}, viewer)
        self.assertIn("vocData[W1] (남의 항목 1건은 그대로 둠)", r.get("blocked") or [], r)
        self.assertFalse(any(v["title"].endswith("_x") for v in self.load(["vocData"])[0]["vocData"]))

    def test_11g_wbs_structure_for_copy(self):
        """다른 서브시스템 WBS 구조(복사용): 이름 · 레벨 · 가중치 · 계획 기간 · 산출물만, 조회 역할은 못 받음"""
        tok = self.ready("lead_lee")   # MEMBER / W1 — W2 상세는 받지 못하지만 구조는 받음
        s, d = self.call("/api/wbs/structure", {"system": "W2"}, tok)
        self.assertEqual(s, 200, d)
        self.assertTrue(d["rows"] and all(set(r) <= {"level", "name", "weight", "pStart", "pEnd", "output"} for r in d["rows"]))
        v = self._user("pv_viewer2", "VIEWER", "W1")
        self.assertEqual(self.call("/api/wbs/structure", {"system": "W2"}, v)[0], 403)

    def test_13_member_with_two_subsystems(self):
        """담당 서브시스템 여러 개("W1,W2"): 둘 다 저장, 다른 곳은 막힘 (화면 SubsysList 와 같은 규칙)"""
        s, d = self.call("/api/admin/users/list", {}, self.admin)
        self.assertEqual(s, 200)
        u = next(x for x in d["users"] if x["empNo"] == "lead_lee")
        roles = u.get("projectRoles") or {}
        old = dict(roles.get("DEFAULT") or {"role": "MEMBER", "subsystem": "W1"})
        req = {"isNew": False, "empNo": "lead_lee", "name": u["name"], "dept": u.get("dept", ""), "sysAdmin": False, "pwdReset": False,
               "projectRoles": dict(roles, DEFAULT=dict(old, subsystem="W1,W2"))}
        s, r = self.call("/api/admin/users/save", req, self.admin)
        self.assertEqual(s, 200, r)
        try:
            token = self.ready("lead_lee")
            data, revs = self.load(["wbsData"], token)
            w2 = [dict(x) for x in data["wbsData"] if x["system"] == "W2" and not x.get("_ref")]
            next(x for x in w2 if x["level"] >= 3)["name"] += "_M"   # 상위 레벨(1 ~ 2)은 PL · 멤버가 바꾸지 못함
            s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W2": w2}, "base": {"W2": revs["wbsData"]["W2"]["rev"]}}}}, token)
            self.assertEqual(s, 200, r)
            self.assertNotIn("wbsData[W2]", r.get("blocked") or [])
            self.assertTrue(any(x["name"].endswith("_M") and x["system"] == "W2" for x in r["data"]["wbsData"]))
        finally:
            req["projectRoles"] = dict(roles, DEFAULT=old)
            self.call("/api/admin/users/save", req, self.admin)

    def test_11_member_cannot_write_master(self):
        token = self.ready("lead_park")
        s, r = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": {"x": 1}}, "base": {"*": 1}}}}, token)
        self.assertEqual(s, 200)
        self.assertIn("projectConfig[*]", r["blocked"])

    def test_14_staffing_by_role(self):
        """투입 인력: PM 전체 · PMO 전체(실명, 고침 — 프로젝트 설정은 막힘) · 경영진(조회 + 전체) 요약(성명 가림) · PL · 멤버 · 조회(담당) 없음"""
        data, revs = self.load(["staffingData"])
        rows = [{"_uid": "stf-t1", "empNo": "TBD", "name": "TBD", "subsystem": "W2", "plan": {"2026-01": 0.5}, "actual": {}, "manual": {}},
                {"_uid": "stf-t2", "empNo": "w1_dev", "name": "홍길동 선임", "subsystem": "W1", "plan": {"2026-01": 1}, "actual": {}, "manual": {}}]
        s, r = self.call("/api/db/save", {"changes": {"staffingData": {"parts": {"*": rows}, "base": {"*": (revs["staffingData"].get("*") or {}).get("rev", 0)}}}}, self.admin)
        self.assertEqual(s, 200, r)
        self.assertEqual(len(self.load(["staffingData"])[0]["staffingData"]), 2)
        lead = self.ready("lead_lee")   # LEAD / W1
        # PL: 보지 않음 · 실적 고치기도 통째 저장도 막힘
        self.assertEqual(self.load(["staffingData"], lead)[0]["staffingData"], [])
        patch = [{"id": "stf-t2", "set": {"actual": {"2026-01": 0.9}}, "was": {"actual": {}}}]
        for ch in ({"patch": {"*": patch}}, {"parts": {"*": []}, "base": {"*": 99}}):
            s, r = self.call("/api/db/save", {"changes": {"staffingData": ch}}, lead)
            self.assertIn("staffingData[*]", " ".join(r.get("blocked") or []))
        full = {x["_uid"]: x for x in self.load(["staffingData"])[0]["staffingData"]}
        self.assertEqual((len(full), full["stf-t2"]["actual"]), (2, {}))
        # PMO: 담당과 관계없이 전체 · 실명 · 저장 / 경영진: 요약(성명 가림) / 멤버 · 조회(담당 W1): 없음
        names = lambda tok: sorted((x["name"], x["empNo"]) for x in self.load(["staffingData"], tok)[0]["staffingData"])
        pmo = self._user("st_pmo", "PMO", "W1")
        self.assertEqual(names(pmo), [("TBD", "TBD"), ("홍길동 선임", "w1_dev")])
        data, revs = self.load(["staffingData"], pmo)
        rows = [dict(x, plan={"2026-01": 0.8}) if x["_uid"] == "stf-t1" else x for x in data["staffingData"]]
        s, r = self.call("/api/db/save", {"changes": {"staffingData": {"parts": {"*": rows}, "base": {"*": revs["staffingData"]["*"]["rev"]}}}}, pmo)
        self.assertEqual((s, r.get("blocked") or []), (200, []), r)
        got = {x["_uid"]: x for x in self.load(["staffingData"])[0]["staffingData"]}
        self.assertEqual((got["stf-t1"]["plan"], got["stf-t2"]["actual"]), ({"2026-01": 0.8}, {}))
        s, r = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": {"x": 1}}, "base": {"*": 1}}}}, pmo)
        self.assertIn("projectConfig[*]", r.get("blocked") or [])
        self.assertEqual(names(self._user("st_exec", "VIEWER", "ALL")), [("TBD", "TBD"), ("홍*동 선임", "***")])
        for tok in (self._user("st_mem", "MEMBER", "W1"), self._user("st_view", "VIEWER", "W1")):
            self.assertEqual(self.load(["staffingData"], tok)[0]["staffingData"], [])

    def test_14b_baseline_draft_confirm(self):
        """기준선 변경안: PM 이 올리고 고객 PMO 가 승인 · 반려 — PMO 는 그 밖의 프로젝트 설정을 바꾸지 못함 (승인 공통)"""
        def admin_save(**kw):   # 승인 방식은 저장본 기준 — 확정한 기준선 1 은 「승인 안 씀」일 때 넣고 고객 PMO 승인으로 돌림
            cfg, revs = self.load(["projectConfig"])
            s, r = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": dict(cfg["projectConfig"], **kw)}, "base": {"*": revs["projectConfig"]["*"]["rev"]}}}}, self.admin)
            self.assertEqual((s, r.get("blocked")), (200, []), r)
        admin_save(approvalMode="off")
        admin_save(baselines=[{"no": 1, "date": "2027-01-04", "by": "PM", "reason": "착수"},
                              {"no": 2, "date": "2027-03-02", "by": "PM", "reason": "일정 조정", "status": "draft"}])
        admin_save(approvalMode="pmo")
        pmo = self._user("bl_pmo", "PMO", "ALL")
        cfg, revs = self.load(["projectConfig"], pmo)
        rev = revs["projectConfig"]["*"]["rev"]
        bad = dict(cfg["projectConfig"], projectName="가로채기")
        bad["baselines"] = [dict(b) for b in bad["baselines"]]
        bad["baselines"][1].update(status="confirmed", decidedBy="bl_pmo")
        bad["baselines"][1]["reason"] = "사유 바꾸기"   # 결정 칸 밖을 바꾸면 막힘
        s, r = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": bad}, "base": {"*": rev}}}}, pmo)
        self.assertIn("projectConfig[*]", r.get("blocked") or [], r)
        ok = dict(cfg["projectConfig"], reportDate="2030-01-01", projectName="가로채기")   # 그 밖의 설정은 서버 값 그대로
        ok["baselines"] = [dict(b) for b in ok["baselines"]]
        ok["baselines"][1].update(status="confirmed", decidedBy="bl_pmo", decidedAt="2027-03-03")
        s, r = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": ok}, "base": {"*": rev}}}}, pmo)
        self.assertEqual((s, r.get("blocked")), (200, []), r)
        got = self.load(["projectConfig"])[0]["projectConfig"]
        self.assertEqual((got["baselines"][1]["status"], got.get("reportDate"), got.get("projectName")),
                         ("confirmed", cfg["projectConfig"].get("reportDate"), cfg["projectConfig"].get("projectName")))
        # 확정된 것을 다시 바꾸기는 막힘
        cfg, revs = self.load(["projectConfig"], pmo)
        again = dict(cfg["projectConfig"])
        again["baselines"] = [dict(b) for b in again["baselines"]]
        again["baselines"][1]["status"] = "rejected"
        s, r = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": again}, "base": {"*": revs["projectConfig"]["*"]["rev"]}}}}, pmo)
        self.assertIn("projectConfig[*]", r.get("blocked") or [], r)
        # 승인 공통 (서버 역할의 승인 확인): 승인할 PMO 가 있으면 PM 은 확정한 기준선을 바로 넣지 못함 · 승인 안 씀으로 바꾸면 바로 확정
        pm = self._user("bl_pm", "PM", "ALL")

        def pm_save(change):
            cfg, revs = self.load(["projectConfig"], pm)
            c = dict(cfg["projectConfig"], baselines=[dict(b) for b in cfg["projectConfig"]["baselines"]])
            change(c)
            return self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": c}, "base": {"*": revs["projectConfig"]["*"]["rev"]}}}}, pm)[1]
        # Task 에 적힌 기준선 값(bHist · bW)도 승인 대상: 직접 저장해도 승인된 값 그대로, 같이 고친 다른 칸은 저장됨
        def task_save(change):
            data, revs = self.load(["wbsData"], self.admin)
            part = data["wbsData"][0]["system"]
            rows = [t for t in data["wbsData"] if t.get("system") == part]
            t = [x for x in rows if x.get("isLeaf")][0]
            change(t)
            r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {part: rows}, "base": {part: revs["wbsData"][part]["rev"]}}}, "lockBypass": True}, self.admin)[1]
            return r, [x for x in self.load(["wbsData"], self.admin)[0]["wbsData"] if x["id"] == t["id"]][0]
        pm_save(lambda c: c.update(approvalMode="off"))
        first = {"1": ["2027-01-04", "2027-01-08", 1]}
        r, t = task_save(lambda t: t.update(bHist=first, bW={"1": 10}))
        self.assertEqual((r.get("blocked"), t.get("bHist")), ([], first), r)      # 승인 안 씀이면 그대로 저장
        pm_save(lambda c: c.update(approvalMode="pmo"))
        r, t = task_save(lambda t: t.update(bHist={"1": ["2027-01-04", "2027-06-30", 1]}, bW={"1": 90}, note="비고 고침"))
        self.assertEqual((t.get("bHist"), t.get("bW"), t.get("note")), (first, {"1": 10}, "비고 고침"), r)
        self.assertTrue([b for b in r.get("blocked") or [] if "승인된 기준선 값 1건" in b], r)
        third = {"no": 3, "date": "2027-04-01", "by": "PM", "reason": "직접"}
        self.assertIn("projectConfig[*] (승인 필요)", pm_save(lambda c: c["baselines"].append(dict(third))).get("blocked") or [])
        # PROC-02: 결정이 끝난 기준선의 날짜 · 사유는 승인 없이 못 바꿈
        self.assertIn("projectConfig[*] (승인 필요)", pm_save(lambda c: c["baselines"][0].update(date="2027-02-02")).get("blocked") or [])
        self.assertEqual(pm_save(lambda c: c.update(approvalMode="off")).get("blocked"), [])
        # PROC-01: 누가 승인 방식을 바꿨는지 기록에 남음
        log = self.call("/api/audit/list", {"kind": "SETTING"}, self.admin)[1]["rows"]
        self.assertTrue([r for r in log if r["target"] == "승인 방식" and r["detail"] == "고객 PMO 승인 → 승인 안 씀" and r["emp"] == "bl_pm"], log[:5])
        self.assertEqual(pm_save(lambda c: c["baselines"].append(dict(third))).get("blocked"), [])
        self.assertEqual([b.get("status", "confirmed") for b in self.load(["projectConfig"])[0]["projectConfig"]["baselines"]], ["confirmed", "confirmed", "confirmed"])

    def test_12_conflict_and_force(self):
        data, revs = self.load(["vocData"])
        v = data["vocData"]
        part = v[0]["system"]
        rows = [x for x in v if x["system"] == part]
        base = {part: revs["vocData"][part]["rev"]}
        rows[0]["title"] += "_A"
        s, _ = self.call("/api/db/save", {"changes": {"vocData": {"parts": {part: rows}, "base": base}}}, self.admin)
        self.assertEqual(s, 200)
        rows[0]["title"] += "_B"
        s, r = self.call("/api/db/save", {"changes": {"vocData": {"parts": {part: rows}, "base": base}}}, self.admin)
        self.assertEqual(s, 409)
        self.assertEqual(r["conflicts"][0]["part"], part)
        s, r = self.call("/api/db/save", {"changes": {"vocData": {"parts": {part: rows}, "base": base}}, "force": True}, self.admin)
        self.assertEqual(s, 200)

    # ---------------------------------------------------------------- 사용자
    def test_20_register_and_login(self):
        s, _ = self.call("/api/auth/register", {"user": {"empNo": "t_user", "name": "테스터", "subsystem": "W1", "pwdHash": h("abcd"), "lang": "en"}})
        self.assertEqual(s, 400)  # 가입할 프로젝트 필수
        s, _ = self.call("/api/auth/register", {"user": {"empNo": "t_user", "name": "테스터", "subsystem": "W1", "pwdHash": h("abcd"), "lang": "en"}, "projectId": "DEFAULT"})
        self.assertEqual(s, 200)
        s, d = self.login("t_user", "abcd")
        self.assertEqual(s, 200)
        self.assertEqual(d["user"]["role"], "VIEWER")   # 자가 등록은 조회만
        self.assertFalse(d["user"]["mustChangePassword"])
        s, _ = self.call("/api/auth/register", {"user": {"empNo": "t_user", "name": "dup", "subsystem": "W1", "pwdHash": h("abcd")}, "projectId": "DEFAULT"})
        self.assertEqual(s, 409)
        # 스스로 전체(ALL)를 고를 수 없음 → 담당 미지정: 서브시스템 상세는 받지 않음
        s, _ = self.call("/api/auth/register", {"user": {"empNo": "t_all", "name": "전체", "subsystem": "ALL", "pwdHash": h("abcd")}, "projectId": "DEFAULT"})
        self.assertEqual(s, 200)
        s, d = self.login("t_all", "abcd")
        self.assertEqual(d["user"]["subsystem"], "-")
        data, _ = self.load(["wbsData"], d["token"])
        self.assertFalse(any(t.get("system") == "W1" and not t.get("_ref") for t in data["wbsData"]))

    def test_21_change_password_and_reset(self):
        s, _ = self.call("/api/auth/change-password", {"empNo": "qa_han", "oldHash": h("1234"), "newHash": h("zzzz")})
        self.assertEqual(s, 200)
        s, d = self.login("qa_han", "zzzz")
        self.assertEqual(s, 200)
        self.assertFalse(d["user"]["mustChangePassword"])
        data, revs = self.load(["projectUsers"])
        row = next(u for u in data["projectUsers"] if u["empNo"] == "qa_han")
        row.update({"pwdHash": "", "pwdReset": True})
        s, _ = self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"qa_han": row}, "base": {"qa_han": revs["projectUsers"]["qa_han"]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200)
        s, d = self.login("qa_han", "1234")
        self.assertEqual(s, 200)
        self.assertTrue(d["user"]["mustChangePassword"])  # 초기화 후 첫 멤버 선택 → 변경 필수

    def test_21b_password_rules_logout_and_other_sessions(self):
        """검토서 9 A5 · A6 · A8: 현재 암호가 틀린 때만 실패로 셈, 로그아웃한 토큰은 못 씀, 암호를 바꾸면 다른 로그인이 끊김"""
        s, d = self.call("/api/admin/users/save", {"isNew": True, "empNo": "qa_pw", "name": "PW", "sysAdmin": False,
                                                   "projectRoles": {"DEFAULT": {"role": "MEMBER", "subsystem": "W1"}}}, self.admin)
        self.assertEqual(s, 200, d)
        t1 = self.ready("qa_pw")
        cur = self.pwd["qa_pw"]
        for _ in range(6):   # 규칙에 안 맞는 새 암호(지금 암호와 같음) — 실패로 세지 않음
            s, _ = self.call("/api/auth/change-password", {"empNo": "qa_pw", "oldHash": h(cur), "newHash": h(cur)})
            self.assertEqual(s, 400)
        self.assertEqual(self.login("qa_pw", cur)[0], 200)
        t2 = self.login("qa_pw", cur)[1]["token"]
        s, _ = self.call("/api/auth/change-password", {"empNo": "qa_pw", "oldHash": h(cur), "newHash": h("Qa2026pw!")}, t1)
        self.assertEqual(s, 200)
        self.pwd["qa_pw"] = "Qa2026pw!"
        self.assertEqual(self.call("/api/auth/me", {}, t1)[0], 200)    # 바꾼 창은 그대로
        self.assertEqual(self.call("/api/auth/me", {}, t2)[0], 401)    # 다른 PC 의 로그인은 끊김
        self.assertEqual(self.call("/api/auth/logout", {}, t1)[0], 200)
        self.assertEqual(self.call("/api/auth/me", {}, t1)[0], 401)    # 잠금 · 로그아웃 뒤 새로고침해도 못 들어감
        t3 = self.login("qa_pw", "Qa2026pw!")[1]["token"]
        data, revs = self.load(["projectUsers"])
        row = next(u for u in data["projectUsers"] if u["empNo"] == "qa_pw")
        row.update({"pwdHash": "", "pwdReset": True})
        s, _ = self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"qa_pw": row}, "base": {"qa_pw": revs["projectUsers"]["qa_pw"]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200)
        self.assertEqual(self.call("/api/auth/me", {}, t3)[0], 401)    # 관리자가 초기화해도 끊김
        self.pwd["qa_pw"] = "1234"
        # 처음 들어와 로그인 화면에서 암호를 바꾸는 창(그 멤버의 토큰)은 그대로, 다른 PC 의 로그인은 끊김
        t4, t5 = self.login("qa_pw", "1234")[1]["token"], self.login("qa_pw", "1234")[1]["token"]
        s, d = self.call("/api/auth/change-password", {"empNo": "qa_pw", "oldHash": h("1234"), "newHash": h("Qa2026pw#")}, t4)
        self.assertEqual(s, 200, d)
        self.pwd["qa_pw"] = "Qa2026pw#"
        self.assertEqual(self.call("/api/auth/me", {}, t4)[0], 200)
        self.assertEqual(self.call("/api/auth/me", {}, t5)[0], 401)
        # PWD-04: 자주 쓰는 약한 암호는 서버도 막음 / PWD-03: 없는 ID 도 「현재 암호 불일치」로 같은 답
        s, d = self.call("/api/auth/change-password", {"empNo": "qa_pw", "oldHash": h("Qa2026pw#"), "newHash": h("12345678")})
        self.assertEqual(s, 400, d)
        self.assertEqual(self.call("/api/auth/change-password", {"empNo": "no_such_id", "oldHash": h("x"), "newHash": h("Abcd2026x")})[0], 403)
        # PWD-07: 관리자가 초기화하면 감사 로그에 계정 하나 한 건
        rows = self.call("/api/audit/list", {"kind": "PASSWORD"}, self.admin)[1]["rows"]
        self.assertEqual(len([r for r in rows if r["target"] == "qa_pw"]), 1, rows)

    def test_22_login_throttle(self):
        last = None
        for _ in range(6):
            last, _ = self.login("pm_throttle_check", "wrong")
        self.assertEqual(last, 429)

    # ---------------------------------------------------------------- 다운로드 제한 · 감사 로그
    def test_23_download_limit_and_audit_log(self):
        data, revs = self.load(["projectUsers"])
        row = next(u for u in data["projectUsers"] if u["empNo"] == "lead_park")
        row["projectRoles"]["DEFAULT"]["noDownload"] = True
        s, _ = self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"lead_park": row}, "base": {"lead_park": revs["projectUsers"]["lead_park"]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200)
        token = self.ready("lead_park")
        s, d = self.call("/api/auth/me", {}, token)
        self.assertTrue(d["user"]["noDownload"])
        s, d = self.call("/api/audit/download", {"kind": "excel", "target": "WBS"}, token)
        self.assertEqual((s, d.get("code")), (403, "DOWNLOAD_BLOCKED"))
        s, _ = self.call("/api/audit/download", {"kind": "ppt", "target": "종합보고서"}, self.admin)
        self.assertEqual(s, 200)
        s, _ = self.call("/api/audit/list", {}, token)
        self.assertEqual(s, 403)   # Admin · PM 만
        s, _ = self.call("/api/audit/event", {"kind": "DELETE"}, self.admin)
        self.assertEqual(s, 400)   # 화면은 Merge 반영만 알릴 수 있음
        # 행이 사라진 저장 → 서버가 비교해서 '자료 삭제' 로 남김
        vd, vr = self.load(["vocData"])
        part = vd["vocData"][0]["system"]
        rows = [x for x in vd["vocData"] if x["system"] == part]
        gone = rows.pop()["id"]
        s, _ = self.call("/api/db/save", {"changes": {"vocData": {"parts": {part: rows}, "base": {part: vr["vocData"][part]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200)
        s, d = self.call("/api/audit/list", {}, self.admin)
        self.assertEqual(s, 200)
        kinds = {r["kind"] for r in d["rows"]}
        self.assertTrue({"PERMISSION", "DOWNLOAD_BLOCKED", "DOWNLOAD", "DELETE", "LOGIN_FAIL"} <= kinds, kinds)
        dele = next(r for r in d["rows"] if r["kind"] == "DELETE")
        self.assertIn(gone, dele["detail"])
        self.assertTrue(dele["ip"] and dele["emp"] == "admin")
        s, d = self.call("/api/audit/list", {"kind": "DOWNLOAD_BLOCKED", "emp": "lead_park"}, self.admin)
        self.assertEqual([r["target"] for r in d["rows"]], ["엑셀"])
        # 감사 로그는 자료 DB 와 다른 파일 (백업 복원 · 초기화로 지워지지 않음)
        self.assertTrue((self.tmp / "data" / "audit_log.db").exists())
        data, revs = self.load(["projectUsers"])
        row = next(u for u in data["projectUsers"] if u["empNo"] == "lead_park")
        row["projectRoles"]["DEFAULT"].pop("noDownload", None)
        self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"lead_park": row}, "base": {"lead_park": revs["projectUsers"]["lead_park"]["rev"]}}}}, self.admin)

    # ---------------------------------------------------------------- 보안 (v1.0.10)
    def test_23_default_password_must_change(self):
        s, d = self.login("pmo_kim", self.pwd.get("pmo_kim", "1234"))
        self.assertEqual(s, 200)
        if d["user"]["mustChangePassword"]:
            s, r = self.call("/api/db/load", {"keys": ["wbsData"]}, d["token"])
            self.assertEqual(s, 403)
            self.assertEqual(r.get("code"), "MUST_CHANGE_PASSWORD")
            s, _ = self.call("/api/auth/change-password", {"empNo": "pmo_kim", "oldHash": h("1234"), "newHash": h("1234")})
            self.assertEqual(s, 400)  # 초기 암호로 변경 불가

    def test_24_pbkdf2_storage_and_no_raw_hash(self):
        conn = sqlite3.connect(str(self.tmp / "data" / "wbs_enterprise.db"))
        users = db_read(conn, "projectUsers")
        conn.close()
        stored = [u["pwdHash"] for u in users if u.get("pwdHash")]
        self.assertTrue(stored)
        self.assertTrue(all(p.startswith("pbkdf2_sha256$") for p in stored))
        self.assertFalse(any(h(v) in stored for v in ("1234", "zzzz")))

    def test_25_member_cannot_set_password_via_dataset(self):
        token = self.ready("lead_lee")
        data, revs = self.load(["projectUsers"], token)
        me = next(u for u in data["projectUsers"] if u["empNo"] == "lead_lee")
        me["pwdHash"] = h("hacked1")
        self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"lead_lee": me}, "base": {"lead_lee": revs["projectUsers"]["lead_lee"]["rev"]}}}}, token)
        self.assertEqual(self.login("lead_lee", "hacked1")[0], 401)

    def test_26_security_headers(self):
        with urllib.request.urlopen(self.base + "/index.html") as r:
            csp = r.headers.get("Content-Security-Policy", "")
        self.assertIn("script-src 'self';", csp)
        self.assertNotIn("unsafe-inline' ; script", csp)
        with urllib.request.urlopen(urllib.request.Request(self.base + "/index.html", method="HEAD")) as r:
            self.assertIn("script-src 'self';", r.headers.get("Content-Security-Policy", ""))
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(urllib.request.Request(self.base + "/data/wbs_enterprise.db", method="HEAD"))
        self.assertEqual(ctx.exception.code, 403)
        req = urllib.request.Request(self.base + "/api/db/ping", headers={"Origin": "http://evil.example"})
        with urllib.request.urlopen(req) as r:
            self.assertIsNone(r.headers.get("Access-Control-Allow-Origin"))

    def test_27_app_ini_config(self):
        """app.ini 의 제품 이름·버전·기본 언어가 서버와 화면 설정에 그대로 반영"""
        import configparser
        cp = configparser.ConfigParser(interpolation=None)
        cp.read(self.tmp / "conf" / "app.ini", encoding="utf-8")
        s, d = self.call("/api/db/ping", method="GET")
        self.assertEqual(d["version"], "ver" + cp["app"]["version"])
        with urllib.request.urlopen(self.base + "/static/js/config/app-config.js") as r:
            js = r.read().decode("utf-8")
        self.assertIn('"defaultLang": "ko"', js)
        self.assertIn('"productName": "%s"' % cp["app"]["product_name"], js)
        # 기본 테마 ([ui] 섹션) 이 화면 설정에 전달
        if cp.has_section("ui"):
            th = cp["ui"].get("default_theme", "light").strip().lower()
            th = {"urban-slate": "light", "electric": "pop"}.get(th, th)
            self.assertIn('"defaultTheme": "%s"' % (th if th in ("light", "dark", "pop") else "light"), js)
        # Pretendard 글꼴 파일은 화면에서 받을 수 있어야 함 (CSP font-src 'self')
        with urllib.request.urlopen(self.base + "/static/fonts/Pretendard-Regular.subset.woff2") as r:
            self.assertEqual(r.status, 200)
            self.assertGreater(len(r.read()), 200000)

    def test_28_personal_todos_private(self):
        """내 할 일(todosData)은 본인 항목만 내려받고, 다른 사람 항목은 읽기·고치기·지우기 모두 불가"""
        member = self.ready("lead_lee")
        mine = {"id": "TD-admin-1", "owner": "admin", "kind": "todo", "title": "ADMIN-PRIVATE", "done": False}
        s, r = self.call("/api/db/save", {"changes": {"todosData": {"parts": {"TD-admin-1": mine}, "base": {}}}}, self.admin)
        self.assertEqual(s, 200, r)
        self.assertEqual([t["id"] for t in r["data"]["todosData"]], ["TD-admin-1"])
        theirs = {"id": "TD-lee-1", "owner": "lead_lee", "kind": "todo", "title": "LEE-PRIVATE", "done": False}
        s, r = self.call("/api/db/save", {"changes": {"todosData": {"parts": {"TD-lee-1": theirs}, "base": {}}}}, member)
        self.assertEqual(s, 200, r)
        # 저장 응답·불러오기 모두 본인 항목만 (버전 정보 포함)
        self.assertEqual([t["id"] for t in r["data"]["todosData"]], ["TD-lee-1"])
        self.assertEqual(set(r["revs"]["todosData"].keys()), {"TD-lee-1"})
        data, revs = self.load(["todosData"], member)
        self.assertEqual([t["title"] for t in data["todosData"]], ["LEE-PRIVATE"])
        self.assertNotIn("TD-admin-1", revs["todosData"])
        data, _ = self.load(["todosData"], self.admin)
        self.assertEqual([t["title"] for t in data["todosData"]], ["ADMIN-PRIVATE"])
        # 다른 사람 항목을 내 것으로 바꿔 쓰기 / 지우기 / 남의 이름으로 만들기 → 거부
        hijack = dict(mine, owner="lead_lee", title="HIJACK")
        s, r = self.call("/api/db/save", {"changes": {"todosData": {"parts": {"TD-admin-1": hijack, "TD-x": dict(theirs, id="TD-x", owner="admin")}, "base": {"TD-admin-1": 1}}}}, member)
        self.assertEqual(s, 200, r)
        self.assertIn("todosData[TD-admin-1]", r["blocked"])
        self.assertIn("todosData[TD-x]", r["blocked"])
        s, r = self.call("/api/db/save", {"changes": {"todosData": {"parts": {"TD-admin-1": None}, "base": {"TD-admin-1": 1}}}}, member)
        self.assertIn("todosData[TD-admin-1]", r["blocked"])
        data, _ = self.load(["todosData"], self.admin)
        self.assertEqual([t["title"] for t in data["todosData"]], ["ADMIN-PRIVATE"])

    # ---------------------------------------------------------------- 여러 프로젝트 (v1.0.10)
    def test_40_project_isolation(self):
        s, r = self.call("/api/projects/create", {"name": "2차 확산 과제", "startDate": "2028-01-01", "endDate": "2028-12-31", "copyFrom": "DEFAULT"}, self.admin)
        self.assertEqual(s, 200, r)
        pid = r["project"]["id"]
        s, r = self.call("/api/projects/list", {}, self.admin)
        self.assertIn(pid, [p["id"] for p in r["projects"]])
        data, revs = self.load(["projectConfig", "subsystemsMeta", "wbsData"], project=pid)
        self.assertEqual(data["projectConfig"]["projectName"], "2차 확산 과제")
        self.assertTrue(data["subsystemsMeta"])  # 기준정보 복사
        self.assertEqual(data["wbsData"], [])
        row = {"id": "1", "level": 1, "system": "W1", "name": "NEW-PROJECT-TASK", "isLeaf": True}
        s, _ = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": [row]}, "base": {"W1": 0}}}}, self.admin, project=pid)
        self.assertEqual(s, 200)
        d_default, _ = self.load(["wbsData"])
        self.assertFalse(any(t["name"] == "NEW-PROJECT-TASK" for t in d_default["wbsData"]))
        d_new, _ = self.load(["wbsData"], project=pid)
        self.assertEqual([t["name"] for t in d_new["wbsData"]], ["NEW-PROJECT-TASK"])
        conn = sqlite3.connect(str(self.tmp / "data" / "wbs_enterprise.db"))
        n = conn.execute("SELECT COUNT(*) FROM TB_WBS_TASK WHERE PROJECT_ID = ?", (pid,)).fetchone()[0]
        conn.close()
        self.assertEqual(n, 1)
        type(self).pid = pid

    def test_41_project_users_and_login(self):
        """사용자 정보는 프로젝트별 · 멤버 선택 시 프로젝트 선택 · 관리자 외에는 멤버 선택한 프로젝트만"""
        pid = self.pid
        self.ready("lead_park")  # 초기 암호 변경
        # 멤버 선택: 프로젝트 미선택 → 400 (관리자는 미선택 가능), 참여하지 않은 프로젝트 → 403
        s, d = self.login("lead_park", self.pwd["lead_park"], "")
        self.assertEqual((s, d.get("code")), (400, "PROJECT_REQUIRED"))
        s, d = self.login("lead_park", self.pwd["lead_park"], pid)
        self.assertEqual((s, d.get("code")), (403, "NOT_PROJECT_MEMBER"))
        s, d = self.call("/api/auth/login", {"empNo": "admin", "pwdHash": h(self.pwd["admin"])})
        self.assertEqual(s, 200, d)
        # 새 프로젝트 사용자 목록: 관리자만 (DEFAULT 참여자는 보이지 않음)
        data, _ = self.load(["projectUsers"], project=pid)
        self.assertTrue(all(u["role"] == "SYS_ADMIN" for u in data["projectUsers"]))
        # 다른 프로젝트에서 사용자 복사 (관리자) → 역할·담당 함께 복사, 이미 있으면 건너뜀
        s, r = self.call("/api/projects/members", {"fromProject": "DEFAULT"}, self.admin, project=pid)
        self.assertIn("lead_park", [m["empNo"] for m in r["members"]])
        s, r = self.call("/api/projects/copy-users", {"fromProject": "DEFAULT", "empNos": ["lead_park", "lead_lee"]}, self.admin, project=pid)
        self.assertEqual(sorted(r["copied"]), ["lead_lee", "lead_park"])
        s, r = self.call("/api/projects/copy-users", {"fromProject": "DEFAULT", "empNos": ["lead_park"]}, self.admin, project=pid)
        self.assertEqual(r["skipped"], ["lead_park"])
        member_tok = self.ready("lead_lee")
        s, r = self.call("/api/projects/copy-users", {"fromProject": "DEFAULT"}, member_tok)
        self.assertEqual(s, 403)
        data, revs = self.load(["projectUsers"], project=pid)
        self.assertEqual(sorted(u["empNo"] for u in data["projectUsers"] if u["role"] != "SYS_ADMIN"), ["lead_lee", "lead_park"])
        self.assertEqual(set(next(u for u in data["projectUsers"] if u["empNo"] == "lead_park")["projectRoles"].keys()), {pid})
        # 이 프로젝트에서만 PM 으로 (부서도 프로젝트별)
        row = next(u for u in data["projectUsers"] if u["empNo"] == "lead_park")
        row["projectRoles"] = {pid: {"role": "PM", "subsystem": "ALL", "dept": "2차 PMO"}}
        s, _ = self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"lead_park": row}, "base": {"lead_park": revs["projectUsers"]["lead_park"]["rev"]}}}}, self.admin, project=pid)
        self.assertEqual(s, 200)
        s, d = self.login("lead_park", self.pwd["lead_park"], pid)
        self.assertEqual(s, 200, d)
        token = d["token"]
        self.assertEqual((d["user"]["role"], d["user"]["dept"]), ("PM", "2차 PMO"))
        # 멤버 선택한 프로젝트만: 다른 프로젝트 접근·목록 불가
        s, d = self.call("/api/db/load", {"keys": ["wbsData"]}, token, project="DEFAULT")
        self.assertEqual((s, d.get("code")), (403, "PROJECT_LOCKED"))
        _, lst = self.call("/api/projects/list", {}, token, project=pid)
        self.assertEqual([p["id"] for p in lst["projects"]], [pid])
        # 기본 프로젝트에서는 원래 역할(LEAD) 그대로
        _, d = self.login("lead_park", self.pwd["lead_park"], "DEFAULT")
        self.assertEqual(d["user"]["role"], "LEAD")
        # PM 은 자기 프로젝트 기준정보 수정 가능, 다른 프로젝트에만 있는 멤버 ID를 덮어쓰기는 불가
        cfg, revs = self.load(["projectConfig"], token, project=pid)
        cfg["projectConfig"]["projectName"] = "2차 확산 과제(수정)"
        s, r = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": cfg["projectConfig"]}, "base": {"*": revs["projectConfig"]["*"]["rev"]}}}}, token, project=pid)
        self.assertEqual(r.get("blocked"), [])
        s, r = self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"qa_han": {"empNo": "qa_han", "name": "가로채기", "role": "MEMBER"}}, "base": {}}}}, token, project=pid)
        self.assertIn("projectUsers[qa_han]", r["blocked"])
        # 이 프로젝트에서 사용자 삭제 = 이 프로젝트에서만 빠짐 (기본 프로젝트 멤버 선택은 그대로)
        data, revs = self.load(["projectUsers"], token, project=pid)
        s, r = self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"lead_lee": None}, "base": {"lead_lee": revs["projectUsers"]["lead_lee"]["rev"]}}}}, token, project=pid)
        self.assertEqual(r.get("blocked"), [])
        s, d = self.login("lead_lee", self.pwd["lead_lee"], pid)
        self.assertEqual(s, 403)
        s, d = self.login("lead_lee", self.pwd["lead_lee"], "DEFAULT")
        self.assertEqual(s, 200)
        s, r = self.call("/api/projects/list", {}, self.admin)
        self.assertEqual(next(p for p in r["projects"] if p["id"] == pid)["name"], "2차 확산 과제(수정)")
        # 공개 프로젝트 목록 (멤버 선택 화면용): 이름만
        s, r = self.call("/api/projects/public", {})
        self.assertEqual(s, 200)
        self.assertIn(pid, [p["id"] for p in r["projects"]])
        self.assertEqual(set(r["projects"][0].keys()), {"id", "name"})

    def test_42_project_create_delete_admin_only(self):
        s, r = self.call("/api/projects/create", {"name": "보안 과제", "startDate": "2028-01-01", "endDate": "2028-06-30"}, self.admin)
        pid = r["project"]["id"]
        cfg, _ = self.load(["projectConfig"], project=pid)
        self.assertEqual(cfg["projectConfig"]["channels"][0], "전체")  # 소통 채널은 프로젝트별
        token = self.ready("lead_lee")
        s, r = self.call("/api/projects/create", {"name": "x", "startDate": "2028-01-01", "endDate": "2028-06-30"}, token)
        self.assertEqual(s, 403)
        s, r = self.call("/api/db/load", {"keys": ["wbsData"]}, token, project=pid)
        self.assertEqual(s, 403)
        s, _ = self.call("/api/projects/delete", {"id": pid}, token)
        self.assertEqual(s, 403)
        s, _ = self.call("/api/projects/delete", {"id": pid}, self.admin)
        self.assertEqual(s, 200)
        s, _ = self.call("/api/db/load", {"keys": ["wbsData"]}, self.admin, project=pid)
        self.assertEqual(s, 403)

    def test_44_progress_range(self):
        """진척률은 0~100 만 저장"""
        data, revs = self.load(["wbsData"])
        rows = [dict(r) for r in data["wbsData"] if r["system"] == "A1"]
        rows[-1]["aProg"] = 150
        rows[-2]["aProg"] = -5
        rows[-3]["weight"] = -1
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"A1": rows}, "base": {"A1": revs["wbsData"]["A1"]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200)
        data, _ = self.load(["wbsData"])
        a1 = [r for r in data["wbsData"] if r["system"] == "A1"]
        self.assertEqual((a1[-1]["aProg"], a1[-2]["aProg"], a1[-3]["weight"]), (100, 0, 0))

    def test_45_self_password_reset(self):
        """멤버 선택 화면 암호 초기화 → 1234 로 멤버 선택되고 변경 필수"""
        s, d = self.call("/api/auth/reset-password", {"empNo": "pmo_kim"})
        self.assertEqual(s, 200, d)
        s, d = self.login("pmo_kim", "1234")
        self.assertEqual(s, 200, d)
        self.assertTrue(d["user"].get("mustChangePassword"))
        self.pwd.pop("pmo_kim", None)
        s, _ = self.call("/api/auth/reset-password", {"empNo": "nobody_x"})
        self.assertEqual(s, 404)
        # 관리자 계정은 설정이 켜져 있어도 거부 · 암호 그대로 / 배포 기본값은 꺼짐
        s, d = self.call("/api/auth/reset-password", {"empNo": "ADMIN"})
        self.assertEqual((s, d.get("code")), (403, "RESET_ADMIN"))
        s, _ = self.login("admin", self.pwd["admin"])
        self.assertEqual(s, 200)
        self.assertIn("\nself_password_reset=0", (ROOT / "conf" / "app.ini").read_text(encoding="utf-8"))
        # 서버를 켜 둔 채 off 로 끄면 API 도 바로 거절 (전에는 off 를 켬으로 읽었고, 화면 단추만 바로 바뀌고 API 는 다시 켤 때까지 받음)
        ini = self.tmp / "conf" / "app.ini"
        was = ini.read_text(encoding="utf-8")
        try:
            ini.write_text(was.replace("self_password_reset=1", "self_password_reset=off"), encoding="utf-8")
            s, d = self.call("/api/auth/reset-password", {"empNo": "pmo_kim"})
            self.assertEqual((s, d.get("code"), d.get("mustChangePassword")), (403, "RESET_DISABLED", False))
        finally:
            ini.write_text(was, encoding="utf-8")

    def test_43_chat_per_project(self):
        self.call("/api/chat/send", {"channel": "전체", "message": "only-in-project"}, self.admin, project=self.pid)
        _, d = self.call("/api/chat/messages?channel=%EC%A0%84%EC%B2%B4", token=self.admin, method="GET")
        self.assertFalse(any(m["message"] == "only-in-project" for m in d["messages"]))
        _, d = self.call("/api/chat/messages?channel=%EC%A0%84%EC%B2%B4", token=self.admin, method="GET", project=self.pid)
        self.assertTrue(any(m["message"] == "only-in-project" for m in d["messages"]))

    # ---------------------------------------------------------------- 첨부파일
    def upload(self, token, name, body, system="W1", owner="Ftest0001", length=None, kind="deliverable", project=None):
        q = urllib.parse.urlencode({"ownerType": kind, "ownerId": owner, "system": system, "name": name})
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            conn.putrequest("POST", "/api/files/upload?" + q)
            conn.putheader("Content-Type", "application/octet-stream")
            conn.putheader("Content-Length", str(len(body) if length is None else length))
            if token:
                conn.putheader("Authorization", "Bearer " + token)
            if project:
                conn.putheader("X-Project-Id", project)
            conn.endheaders()
            if length is None:
                conn.send(body)
            r = conn.getresponse()
            return r.status, json.loads(r.read() or b"{}")
        finally:
            conn.close()

    def test_50_attachments(self):
        """첨부파일: 올리기(버전) · 유형/크기 제한 · 권한 · 내려받기 · 휴지통 · 되살리기 · 완전 삭제"""
        lee, park = self.ready("lead_lee"), self.ready("lead_park")  # W1 담당 / W2 담당
        pdf = b"%PDF-1.4 iostar attachment test"
        s, d = self.upload(lee, "화면설계서.pdf", pdf)
        self.assertEqual((s, d["file"]["version"], d["file"]["size"]), (200, 1, len(pdf)), d)
        s, d = self.upload(lee, "화면설계서.pdf", pdf + b" v2")
        self.assertEqual((s, d["file"]["version"]), (200, 2))
        fid = d["file"]["id"]
        # 제한: 멤버 선택 필요 · 담당이 아닌 서브시스템 · 허용하지 않는 확장자 · 실행 파일 내용 · 20MB 초과 · 빈 파일
        self.assertEqual(self.upload(None, "a.pdf", pdf)[0], 401)
        self.assertEqual(self.upload(lee, "a.pdf", pdf, system="W2", owner="Ftest0002")[0], 403)
        self.assertEqual(self.upload(lee, "tool.exe", pdf)[0], 415)
        self.assertEqual(self.upload(lee, "fake.pdf", b"MZ\x90\x00binary")[0], 415)
        s, d = self.upload(lee, "big.zip", b"", length=20 * 1024 * 1024 + 1)
        self.assertEqual((s, d.get("code")), (413, "FILE_TOO_LARGE"))
        self.assertEqual(self.upload(lee, "empty.txt", b"")[0], 400)
        self.assertEqual(self.upload(lee, "x.pdf", pdf, owner="../etc")[0], 400)
        # 목록 · 요약 (파일 이름 기준 1개, 버전 2개) · 정책
        s, d = self.call("/api/files/list", {"ownerType": "deliverable", "ownerId": "Ftest0001"}, lee)
        self.assertEqual((s, [f["version"] for f in d["files"]]), (200, [2, 1]))
        self.assertEqual(self.call("/api/files/list", {"ownerType": "deliverable", "ownerId": "Ftest0001"}, park)[0], 403)   # 보는 범위 밖(W2 담당)
        self.assertNotIn("path", d["files"][0])
        s, d = self.call("/api/files/summary", {}, park)
        self.assertEqual(d["counts"]["deliverable"]["Ftest0001"], 1)
        self.assertEqual((d["policy"]["maxBytes"], d["policy"]["trashDays"], "hwp" in d["policy"]["extensions"]), (20 * 1024 * 1024, 30, True))
        # 내려받기: 보는 범위 안의 참여자 / 담당 밖 · 멤버 선택 없이는 불가 / 저장 폴더는 웹으로 직접 열 수 없음
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(urllib.request.Request(self.base + "/api/files/download?id=" + fid, headers={"Authorization": "Bearer " + park}))
        self.assertEqual(ctx.exception.code, 403)
        req = urllib.request.Request(self.base + "/api/files/download?id=" + fid, headers={"Authorization": "Bearer " + lee})
        with urllib.request.urlopen(req) as r:
            self.assertEqual(r.read(), pdf + b" v2")
            self.assertIn("attachment", r.headers.get("Content-Disposition", ""))
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(self.base + "/api/files/download?id=" + fid)
        self.assertEqual(ctx.exception.code, 401)
        stored = list((self.tmp / "upload" / "DEFAULT").rglob(fid))
        self.assertEqual(len(stored), 1)
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(self.base + "/upload/" + stored[0].relative_to(self.tmp / "upload").as_posix())
        self.assertEqual(ctx.exception.code, 404)
        # 삭제(휴지통): 담당자만 / 휴지통 보기 · 되살리기 · 완전 삭제: PM · 관리자만
        self.assertEqual(self.call("/api/files/delete", {"id": fid}, park)[0], 403)
        self.assertEqual(self.call("/api/files/delete", {"id": fid}, lee)[0], 200)
        _, d = self.call("/api/files/list", {"ownerType": "deliverable", "ownerId": "Ftest0001"}, lee)
        self.assertEqual([f["version"] for f in d["files"]], [1])
        self.assertEqual(self.call("/api/files/list", {"trash": True}, lee)[0], 403)
        self.assertEqual(self.call("/api/files/purge", {"id": fid}, lee)[0], 403)
        s, d = self.call("/api/files/list", {"trash": True}, self.admin)
        self.assertEqual((s, [f["id"] for f in d["files"]]), (200, [fid]))
        self.assertEqual(self.call("/api/files/restore", {"id": fid}, self.admin)[0], 200)
        _, d = self.call("/api/files/list", {"ownerType": "deliverable", "ownerId": "Ftest0001"}, lee)
        self.assertEqual(len(d["files"]), 2)
        self.assertEqual(self.call("/api/files/purge", {"id": fid}, self.admin)[0], 400)  # 휴지통에 있는 것만
        self.call("/api/files/delete", {"id": fid}, lee)
        self.assertEqual(self.call("/api/files/purge", {"id": fid}, self.admin)[0], 200)
        self.assertFalse(stored[0].exists())
        # 다른 프로젝트에서는 보이지 않음
        s, d = self.call("/api/files/list", {"ownerType": "deliverable", "ownerId": "Ftest0001"}, self.admin, project=self.pid)
        self.assertEqual((s, d["files"]), (200, []))

    def test_50b_member_attachments(self):
        """ERR-03: 멤버는 담당 서브시스템의 산출물에 첨부하고(행과 잇는 열쇠는 처음 한 번만) 자기가 올린 파일만 지움"""
        mem, lee = self._user("at_mem", "MEMBER", "W1"), self.ready("lead_lee")
        _, revs = self.load(["deliverablesData"])
        rows = [{"id": 9001, "_uid": "ud1", "system": "W1", "round": "1차", "name": "멤버 첨부", "status": "진행"}]
        s, d = self.call("/api/db/save", {"changes": {"deliverablesData": {"parts": {"W1": rows}, "base": {"W1": ((revs.get("deliverablesData") or {}).get("W1") or {}).get("rev", 0)}}}}, self.admin)
        self.assertEqual((s, d.get("blocked")), (200, []), d)

        def link(key, was):
            return self.call("/api/db/save", {"changes": {"deliverablesData": {"patch": {"W1": [{"id": "9001", "uid": "ud1", "set": {"fileKey": key}, "was": {"fileKey": was}}]}}}}, mem)[1]
        self.assertEqual(link("Fmem0001", None).get("rowRefused"), [])
        self.assertTrue(link("Fmem0002", "Fmem0001").get("rowRefused"))   # 이미 있는 열쇠를 바꾸면 먼저 올린 파일이 끊어짐
        row = next(x for x in self.load(["deliverablesData"])[0]["deliverablesData"] if x.get("_uid") == "ud1")
        self.assertEqual(row["fileKey"], "Fmem0001")
        s, d = self.upload(mem, "내것.pdf", b"%PDF-1.4 m", owner="Fmem0001")
        self.assertEqual(s, 200, d)
        mine = d["file"]["id"]
        other = self.upload(lee, "리더.pdf", b"%PDF-1.4 l", owner="Fmem0001")[1]["file"]["id"]
        self.assertEqual(self.upload(mem, "a.pdf", b"%PDF-1.4 m", system="W2", owner="Fmem0009")[0], 403)   # 담당 밖
        self.assertEqual(self.call("/api/files/delete", {"id": other}, mem)[0], 403)                       # 남이 올린 파일
        self.assertEqual(self.call("/api/files/delete", {"id": mine}, mem)[0], 200)
        self.assertEqual(self.call("/api/files/delete", {"id": other}, lee)[0], 200)
        view = self._user("at_view", "VIEWER", "W1")
        self.assertEqual(self.upload(view, "a.pdf", b"%PDF-1.4 m", owner="Fmem0001")[0], 403)

    def test_50c_list_attachments(self):
        """요구사항 · VOC · 결함 첨부: 그 행을 고칠 수 있는 사람만, 한 건에 5개까지, 삭제는 올린 사람과 PM · 관리자, 보는 범위 밖은 목록도 안 보임"""
        mem, lee, park = self._user("lt_mem", "MEMBER", "W1"), self.ready("lead_lee"), self.ready("lead_park")
        view = self._user("lt_view", "VIEWER", "W1")
        _, revs = self.load(["vocData", "defectData", "reqMasterData"])
        kinds = {"voc": "vocData", "defect": "defectData", "req": "reqMasterData"}
        data = self.load(list(kinds.values()))[0]
        for kind, key in kinds.items():
            rows = [r for r in data.get(key) or [] if r.get("system") == "W1"] + [{"id": "LT-" + kind, "_uid": "lt_" + kind, "system": "W1", "title": "첨부", "name": "첨부", "fileKey": "Flt" + kind}]
            s, d = self.call("/api/db/save", {"changes": {key: {"parts": {"W1": rows}, "base": {"W1": ((revs.get(key) or {}).get("W1") or {}).get("rev", 0)}}}}, self.admin)
            self.assertEqual((s, d.get("blocked")), (200, []), d)
            up = lambda who, name="a.pdf": self.upload(who, name, b"%PDF-1.4 x", kind=kind, owner="Flt" + kind)
            self.assertEqual(up(mem)[0], 403 if kind == "req" else 200, kind)    # 멤버의 요구사항은 상태 칸만
            self.assertEqual(up(view)[0], 403, kind)                                # 조회: 남이 등록한 것
            self.assertEqual(up(park)[0], 403, kind)                                # 담당 밖 PL
            s, d = up(lee, "lee.pdf")
            self.assertEqual(s, 200, (kind, d))
            self.assertEqual(self.call("/api/files/delete", {"id": d["file"]["id"]}, mem)[0], 403, kind)
            self.assertEqual(self.call("/api/files/list", {"ownerType": kind, "ownerId": "Flt" + kind}, park)[0], 403, kind)
            self.assertEqual(self.upload(lee, "x.pdf", b"%PDF", kind=kind, owner="Fnone")[0], 403, kind)   # 없는 행에는 붙일 수 없음
            codes = [up(lee, f"n{i}.pdf")[0] for i in range(5)]
            self.assertEqual(codes.count(400), 5 - (5 - (1 if kind == "req" else 2)), kind)
        # 조회가 스스로 등록한 VOC 에는 붙일 수 있음
        rows = [r for r in self.load(["vocData"])[0]["vocData"] if r.get("system") == "W1"]
        rev = self.load(["vocData"])[1]["vocData"]["W1"]["rev"]
        s, d = self.call("/api/db/save", {"changes": {"vocData": {"parts": {"W1": rows + [{"id": "LT-own", "_uid": "lt_own", "system": "W1", "title": "내 VOC", "fileKey": "Fltown"}]}, "base": {"W1": rev}}}}, view)
        self.assertEqual((s, d.get("blocked")), (200, []), d)
        self.assertEqual(self.upload(view, "own.pdf", b"%PDF-1.4 x", kind="voc", owner="Fltown")[0], 200)

    def test_51_post_attachments_limit(self):
        """공지 · 게시물 · 회의록 첨부: 한 건에 5개까지, 같은 이름은 새 버전, 삭제는 올린 사람과 PM · 관리자"""
        lee, park = self.ready("lead_lee"), self.ready("lead_park")
        for kind in ("notice", "post", "meeting"):
            owner = "Fpost" + kind
            for i in range(5):
                s, d = self.upload(lee, f"첨부{i}.pdf", b"%PDF-1.4 x", kind=kind, owner=owner)
                self.assertEqual(s, 200, (kind, i, d))
            s, d = self.upload(lee, "첨부5.pdf", b"%PDF-1.4 x", kind=kind, owner=owner)
            self.assertEqual((s, d.get("code")), (400, "FILE_COUNT"), kind)
            s, d = self.upload(lee, "첨부0.pdf", b"%PDF-1.4 y", kind=kind, owner=owner)  # 같은 이름 = 새 버전 (개수에 넣지 않음)
            self.assertEqual((s, d["file"]["version"]), (200, 2), kind)
            fid = d["file"]["id"]
            self.assertEqual(self.call("/api/files/delete", {"id": fid}, park)[0], 403, kind)  # 올린 사람이 아님
            self.assertEqual(self.call("/api/files/delete", {"id": fid}, lee)[0], 200, kind)
        s, d = self.call("/api/files/summary", {}, park)
        self.assertEqual((d["counts"]["notice"]["Fpostnotice"], d["policy"]["maxCount"]["notice"], d["policy"]["maxCount"]["deliverable"]), (5, 5, 0))
        self.assertEqual(self.upload(lee, "a.pdf", b"%PDF", kind="wbs", owner="Fx")[0], 400)

    def test_52_admin_users(self):
        """전체 사용자 통합 관리(관리자 전용) + 두 번째 관리자 admin2"""
        self.assertEqual(self.call("/api/admin/users/list", {}, self.ready("lead_lee"))[0], 403)
        s, d = self.call("/api/admin/users/list", {}, self.admin)
        self.assertEqual(s, 200, d)
        by = {u["empNo"]: u for u in d["users"]}
        self.assertTrue(by["admin2"]["sysAdmin"] and by["admin"]["sysAdmin"])
        self.assertNotIn("pwdHash", by["admin"])
        self.assertIn("DEFAULT", by["lead_lee"]["projectRoles"])
        self.assertTrue(any(p["id"] == "DEFAULT" and "W1" in p["subsystems"] for p in d["projects"]))
        admin2 = self.ready("admin2", project="")  # 관리자는 프로젝트를 고르지 않아도 멤버 선택
        self.assertEqual(self.call("/api/admin/users/list", {}, admin2)[0], 200)
        # 새 사용자 등록 + 두 프로젝트에 서로 다른 역할
        req = {"isNew": True, "empNo": "ua_new", "name": "통합관리 시험", "dept": "QA", "sysAdmin": False,
               "projectRoles": {"DEFAULT": {"role": "LEAD", "subsystem": "W2"}, self.pid: {"role": "PM", "subsystem": "ALL"}, "NOPE": {"role": "PM"}}}
        s, d = self.call("/api/admin/users/save", req, self.admin)
        self.assertEqual(s, 200, d)
        row = next(u for u in d["users"] if u["empNo"] == "ua_new")
        self.assertEqual((sorted(row["projectRoles"]), row["projectRoles"]["DEFAULT"]["role"], row["pwdDefault"]), (sorted(["DEFAULT", self.pid]), "LEAD", True))
        self.assertEqual(self.call("/api/admin/users/save", req, self.admin)[0], 409)  # 같은 멤버 ID으로 다시 등록
        s, d = self.login("ua_new", "1234", self.pid)
        self.assertEqual((s, d["user"]["role"]), (200, "PM"))
        # 권한 바꾸기 · 지킬 규칙 · 삭제
        req.update({"isNew": False, "projectRoles": {"DEFAULT": {"role": "MEMBER", "subsystem": "W1"}}})
        s, d = self.call("/api/admin/users/save", req, self.admin)
        self.assertEqual(sorted(next(u for u in d["users"] if u["empNo"] == "ua_new")["projectRoles"]), ["DEFAULT"])
        self.assertEqual(self.login("ua_new", "1234", self.pid)[0], 403)
        s, d = self.call("/api/admin/users/save", {"empNo": "admin", "name": "관리자", "sysAdmin": False}, admin2)
        self.assertTrue(s == 200 and next(u for u in d["users"] if u["empNo"] == "admin")["sysAdmin"])  # admin 은 항상 관리자
        self.assertEqual(self.call("/api/admin/users/save", {"empNo": "admin2", "name": "관리자2", "sysAdmin": False}, admin2)[0], 400)  # 자기 권한 해제 불가
        self.assertEqual(self.call("/api/admin/users/delete", {"empNo": "admin"}, self.admin)[0], 400)
        s, d = self.call("/api/admin/users/delete", {"empNo": "ua_new"}, self.admin)
        self.assertEqual((s, any(u["empNo"] == "ua_new" for u in d["users"])), (200, False))
        # 뺀 멤버의 이름은 그 프로젝트 설정에 남음 (담당자가 ID 글자로 바뀌지 않게) — 역할 바꾸기로 빠진 프로젝트 · 계정 삭제 둘 다
        for p in ("DEFAULT", self.pid):
            cfg = self.load(["projectConfig"], project=p)[0]["projectConfig"]
            self.assertEqual((cfg.get("pastMembers") or {}).get("ua_new"), "통합관리 시험", p)

    def test_53_clear_project_tasks(self):
        """프로젝트 Task 정보 초기화: 기준정보 유지 · 서버 백업 파일 · 권한 (PM 은 자기 프로젝트 1개, 여러 개는 관리자)"""
        pid = self.pid
        row = {"id": "9.9", "level": 1, "system": "W1", "name": "CLEAR-ME", "pProg": 0, "aProg": 0}
        _, revs = self.load(["wbsData"], project=pid)
        s, d = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": [row]}, "base": {"W1": (revs["wbsData"].get("W1") or {}).get("rev", 0)}},
                                                     "noticesData": {"parts": {"N-CLR": {"id": "N-CLR", "title": "x"}}, "base": {}}}}, self.admin, project=pid)
        self.assertEqual(s, 200, d)
        self.call("/api/chat/send", {"channel": "전체", "message": "clear-me"}, self.admin, project=pid)
        lee = self.ready("lead_lee")
        self.assertEqual(self.call("/api/projects/clear-tasks", {"ids": [pid]}, lee, project=pid)[0], 403)
        self.assertEqual(self.call("/api/projects/clear-tasks", {"ids": ["DEFAULT", pid]}, self.ready("pmo_kim"))[0], 403)
        self.assertEqual(self.call("/api/projects/clear-tasks", {"ids": ["NOPE"]}, self.admin)[0], 404)
        before_default, _ = self.load(["wbsData"])
        s, d = self.call("/api/projects/clear-tasks", {"ids": [pid]}, self.admin, project=pid)
        self.assertEqual(s, 200, d)
        res = d["results"][0]
        self.assertTrue(res["counts"]["wbsData"] >= 1 and res["counts"]["noticesData"] >= 1)
        self.assertTrue((self.tmp / "data" / "backups" / res["backup"]).exists())
        data, _ = self.load(["projectConfig", "subsystemsMeta", "wbsData", "noticesData"], project=pid)
        self.assertEqual((data["wbsData"], data["noticesData"]), ([], []))
        self.assertTrue(data["projectConfig"].get("projectName") and len(data["subsystemsMeta"]) > 0)
        _, d = self.call("/api/chat/messages?channel=%EC%A0%84%EC%B2%B4", token=self.admin, method="GET", project=pid)
        self.assertFalse(any(m["message"] == "clear-me" for m in d["messages"]))
        after_default, _ = self.load(["wbsData"])
        self.assertEqual(len(after_default["wbsData"]), len(before_default["wbsData"]))  # 다른 프로젝트는 그대로
        # 지우기 전 화면에서 그 행을 다시 저장하면 충돌로 알려 줌 (지운 자료가 몰래 되살아나지 않게)
        s, d = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": [row]}, "base": {"W1": 1}}}}, self.admin, project=pid)
        self.assertEqual(s, 409, d)

    def test_54_lead_scope(self):
        """총괄리더는 담당 서브시스템만 (담당 ALL 이면 전체)"""
        for emp, sub in (("lead_w1", "W1"), ("lead_all", "ALL")):
            s, d = self.call("/api/admin/users/save", {"isNew": True, "empNo": emp, "name": emp, "sysAdmin": False,
                                                       "projectRoles": {"DEFAULT": {"role": "LEAD", "subsystem": sub}}}, self.admin)
            self.assertEqual(s, 200, d)
        w1, al = self.ready("lead_w1"), self.ready("lead_all")
        data, revs = self.load(["wbsData"], token=al)
        rows = {p: [r for r in data["wbsData"] if r["system"] == p] for p in ("W1", "W2")}
        base = {p: (revs["wbsData"].get(p) or {}).get("rev", 0) for p in ("W1", "W2")}
        s, d = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W2": rows["W2"]}, "base": {"W2": base["W2"]}}}}, w1)
        self.assertIn("wbsData[W2]", d.get("blocked", []))
        s, d = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": rows["W1"]}, "base": {"W1": base["W1"]}}}}, w1)
        self.assertEqual((s, d.get("blocked")), (200, []), d)
        s, d = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W2": rows["W2"]}, "base": {"W2": base["W2"]}}}}, al)
        self.assertEqual((s, d.get("blocked")), (200, []), d)

    def test_54b_weekly_actuals(self):
        """주별 실적: 실적을 고친 저장은 서버가 이번 주 기록에 남기고, 지난 주는 담당 PL · PM 만 등록 (멤버 · 다른 담당은 거부)"""
        for emp, role, sub in (("wa_pl", "LEAD", "W1"), ("wa_pl2", "LEAD", "W2"), ("wa_mem", "MEMBER", "W1")):
            s, d = self.call("/api/admin/users/save", {"isNew": True, "empNo": emp, "name": emp, "sysAdmin": False,
                                                       "projectRoles": {"DEFAULT": {"role": role, "subsystem": sub}}}, self.admin)
            self.assertEqual(s, 200, d)
        lead, other, member = (self.ready(e) for e in ("wa_pl", "wa_pl2", "wa_mem"))
        data, revs = self.load(["wbsData"])
        rows = [r for r in data["wbsData"] if r["system"] == "W1"]
        for i, r in enumerate(rows):
            r["_uid"] = r.get("_uid") or "wa_%d" % i
        ids = [str(r["id"]) for r in rows]
        leaf = next(r for r in rows if not any(i.startswith(str(r["id"]) + ".") for i in ids))
        save = lambda key, part, val, base, who: self.call(  # noqa: E731
            "/api/db/save", {"changes": {key: {"parts": {part: val}, "base": {part: base}}}}, who)
        s, d = save("wbsData", "W1", rows, revs["wbsData"]["W1"]["rev"], lead)
        self.assertEqual((s, d.get("blocked")), (200, []), d)
        leaf["aProg"] = 7 if leaf.get("aProg") != 7 else 8
        s, d = save("wbsData", "W1", rows, self.load(["wbsData"])[1]["wbsData"]["W1"]["rev"], lead)
        self.assertEqual((s, d.get("blocked")), (200, []), d)
        data, revs = self.load(["actualsData"])
        now = max((r for r in data["actualsData"] if r["system"] == "W1"), key=lambda r: r["week"])
        self.assertEqual((now["v"][leaf["_uid"]], now.get("confirmAt"), now["_updBy"]), (leaf["aProg"], None, "wa_pl"), now)
        # 지난 주 등록
        day = time.strftime("%Y-%m-%d", time.localtime(time.mktime(time.strptime(now["week"], "%Y-%m-%d")) - 7 * 86400 + 7200))
        mine = [r for r in data["actualsData"] if r["system"] == "W1"]
        past = {"id": "WA-" + day + "-W1", "system": "W1", "week": day, "v": {leaf["_uid"]: 5}}
        rev = revs["actualsData"]["W1"]["rev"]
        for who in (other, member):
            s, d = save("actualsData", "W1", mine + [past], rev, who)
            self.assertEqual((s, d.get("blocked")), (200, ["actualsData[W1]"]), d)
        s, d = save("actualsData", "W1", mine + [past], rev, lead)
        self.assertEqual((s, d.get("blocked")), (200, []), d)
        kept, revs = self.load(["actualsData"])
        self.assertIn(past["id"], [r["id"] for r in kept["actualsData"]])
        # 모양이 틀린 기록은 받지 않음 (남으면 다음 저장이 멈춤)
        for wrong in ({"week": 5}, {"week": "언젠가"}, {"v": [1]}):
            s, d = save("actualsData", "W1", [{**past, **wrong}], revs["actualsData"]["W1"]["rev"], lead)
            self.assertEqual((s, d.get("code")), (400, "BAD_REQUEST"), d)
        # 실적 확정: 시각 · 이름은 서버가 적고, 확정한 뒤의 실적 저장은 저장본 그대로 (계획은 받음)
        part = lambda key: [r for r in self.load([key])[0][key] if r["system"] == "W1"]  # noqa: E731
        rev = lambda key: self.load([key])[1][key]["W1"]["rev"]  # noqa: E731
        rows = [{**r, "confirmAt": "2000-01-01 00:00:00", "confirmBy": "x"} if r["week"] == now["week"] else r for r in part("actualsData")]
        for who in (other, member):
            s, d = save("actualsData", "W1", rows, rev("actualsData"), who)
            self.assertEqual((s, d.get("blocked")), (200, ["actualsData[W1]"]), d)
        s, d = save("actualsData", "W1", rows, rev("actualsData"), lead)
        self.assertEqual((s, d.get("blocked")), (200, []), d)
        row = next(r for r in part("actualsData") if r["week"] == now["week"])
        self.assertEqual((row["confirmBy"], row["confirmAt"] > "2026"), ("wa_pl", True), row)
        wbs = part("wbsData")
        mine = next(r for r in wbs if r["_uid"] == leaf["_uid"])
        mine.update(aProg=55, output="확정 뒤 산출물", aStart="2026-01-02")
        before = [r["v"] for r in part("actualsData")]
        add = {**mine, "_uid": "wa_new", "id": mine["id"] + "9", "aProg": 60}
        wbs.insert(wbs.index(mine) + 1, add)
        s, d = save("wbsData", "W1", wbs, rev("wbsData"), lead)
        self.assertEqual((s, len(d.get("blocked"))), (200, 1), d)
        got = next(r for r in part("wbsData") if r["_uid"] == leaf["_uid"])
        self.assertEqual((got["aProg"], got["output"]), (leaf["aProg"], "확정 뒤 산출물"), got)
        self.assertEqual(got.get("aStart", ""), leaf.get("aStart", ""), got)
        new = next(r for r in part("wbsData") if r["_uid"] == "wa_new")   # 확정한 뒤에 더한 Task 는 0 부터, 기록은 그대로
        self.assertEqual((new["aProg"], new["aStart"], new["aEnd"], [r["v"] for r in part("actualsData")]), (0, "", "", before), new)
        wbs.remove(add)
        # 확정한 기록은 고쳐 보내도 그대로, 확정을 취소하면 다시 고칠 수 있음
        s, d = save("actualsData", "W1", [{**r, "v": {**r["v"], leaf["_uid"]: 99}} for r in part("actualsData")], rev("actualsData"), lead)
        self.assertEqual(next(r for r in part("actualsData") if r["week"] == now["week"])["v"][leaf["_uid"]], leaf["aProg"], d)
        s, d = save("actualsData", "W1", [{**r, "confirmAt": "", "confirmBy": ""} for r in part("actualsData")], rev("actualsData"), lead)
        self.assertEqual((s, d.get("blocked")), (200, []), d)
        s, d = save("wbsData", "W1", wbs, rev("wbsData"), lead)
        got = next(r for r in part("wbsData") if r["_uid"] == leaf["_uid"])
        self.assertEqual((d.get("blocked"), got["aProg"]), ([], 55), d)

    def test_55_system_backup_restore(self):
        """시스템 전체 백업(첨부 선택) · 목록 · 내려받기 · 올리기 · 복원 · 자동 백업 설정 — 관리자 전용"""
        self.assertEqual(self.call("/api/admin/backup/list", {}, self.ready("pmo_kim"))[0], 403)
        s, d = self.call("/api/admin/backup/create", {"withFiles": False}, self.admin)
        self.assertEqual(s, 200, d)
        name = d["name"]
        s, d = self.call("/api/admin/backup/create", {"withFiles": True}, self.admin)
        with_files = next(b for b in d["backups"] if b["name"] == d["name"])
        self.assertTrue(with_files["withFiles"])
        # 백업 뒤에 바꾼 공지는 복원하면 사라짐
        self.call("/api/db/save", {"changes": {"noticesData": {"parts": {"N-AFTER": {"id": "N-AFTER", "title": "after backup"}}, "base": {}}}}, self.admin)
        req = urllib.request.Request(self.base + "/api/admin/backup/download?name=" + name, headers={"Authorization": "Bearer " + self.admin})
        with urllib.request.urlopen(req) as r:
            blob = r.read()
        self.assertEqual(blob[:2], b"PK")
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        conn.request("POST", "/api/admin/backup/upload", body=blob, headers={"Authorization": "Bearer " + self.admin, "Content-Type": "application/octet-stream"})
        up = json.loads(conn.getresponse().read()); conn.close()
        self.assertTrue(up["ok"] and up["name"].endswith("_uploaded.zip"), up)
        s, d = self.call("/api/admin/backup/restore", {"name": up["name"]}, self.admin)
        self.assertEqual(s, 200, d)
        self.assertTrue(any(b["name"] == d["before"] and b["kind"] == "before-restore" for b in d["backups"]))
        admin = self.ready("admin")  # 계정은 백업 시점 그대로라 다시 멤버 선택
        data, _ = self.load(["noticesData"], token=admin)
        self.assertFalse(any(n.get("id") == "N-AFTER" for n in data["noticesData"]))
        type(self).admin = admin
        s, d = self.call("/api/admin/backup/settings", {"enabled": True, "hours": 12, "keep": 3, "withFiles": False}, admin)
        self.assertEqual((s, d["auto"]["enabled"], d["auto"]["hours"], d["auto"]["keep"]), (200, True, 12, 3))
        self.call("/api/admin/backup/settings", {"enabled": False}, admin)
        self.assertEqual(self.call("/api/admin/backup/restore", {"name": "../x.zip"}, admin)[0], 400)

    def test_56_server_snapshots(self):
        """복원 지점(스냅샷)을 서버에 보관 — PM 은 자기 프로젝트, 관리자는 모두"""
        pm = self.ready("pmo_kim")
        meta = {"id": "BKP-T1", "createdAt": "2027-06-04 10:00:00", "actionType": "시험", "wbsCount": 1}
        s, d = self.call("/api/snapshots/save", {"projectId": "DEFAULT", "meta": meta, "payload": {"wbsData": [{"id": "1"}]}}, pm)
        self.assertEqual(s, 200, d)
        self.assertEqual(self.call("/api/snapshots/save", {"projectId": "DEFAULT", "meta": meta, "payload": {}}, self.ready("lead_lee"))[0], 403)
        s, d = self.call("/api/snapshots/list", {"projectId": "DEFAULT"}, pm)
        self.assertEqual([m["id"] for m in d["snapshots"]][:1], ["BKP-T1"])
        s, d = self.call("/api/snapshots/get", {"projectId": "DEFAULT", "id": "BKP-T1"}, pm)
        self.assertEqual(d["payload"]["wbsData"][0]["id"], "1")
        self.assertEqual(self.call("/api/snapshots/list", {"all": True}, pm)[0], 403)
        s, d = self.call("/api/snapshots/list", {"all": True}, self.admin)
        self.assertTrue(any(m["id"] == "BKP-T1" for m in d["snapshots"]))
        self.assertEqual(self.call("/api/snapshots/delete", {"projectId": "DEFAULT", "id": "BKP-T1"}, pm)[0], 200)

    # ---------------------------------------------------------------- 채팅
    # ---------------------------------------------------------------- 0.9.66 점검에서 찾은 오류 (다시 생기지 않게)
    def _member(self, emp, roles):
        s, d = self.call("/api/admin/users/save", {"isNew": True, "empNo": emp, "name": emp, "dept": "", "sysAdmin": False, "projectRoles": roles}, self.admin)
        self.assertEqual(s, 200, d)

    def _save_user(self, emp, token, project=None, **change):
        data, revs = self.load(["projectUsers"], token, project)
        row = next(u for u in data["projectUsers"] if u["empNo"] == emp)
        return self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {emp: dict(row, **change)}, "base": {emp: revs["projectUsers"][emp]["rev"]}}}}, token, project=project)

    def test_60_pm_cannot_take_over_admin_or_other_project_accounts(self):
        s, r = self.call("/api/projects/create", {"name": "옆 과제", "startDate": "2028-01-01", "endDate": "2028-06-30"}, self.admin)
        other = r["project"]["id"]
        self._member("q_pm", {"DEFAULT": {"role": "PM", "subsystem": "ALL"}})
        self._member("q_two", {"DEFAULT": {"role": "MEMBER", "subsystem": "W1"}, other: {"role": "PM", "subsystem": "ALL"}})
        self._member("q_one", {"DEFAULT": {"role": "MEMBER", "subsystem": "W1"}})
        pm = self.ready("q_pm")
        for emp in ("q_two", "q_one"):
            self.ready(emp)
        for change in ({"pwdReset": True}, {"pwdHash": h("Hijack2026")}):   # 다른 프로젝트의 PM 이기도 한 멤버
            s, r = self._save_user("q_two", pm, **change)
            self.assertTrue(r.get("blocked"), (change, r))
            self.assertEqual(self.login("q_two", self.pwd["q_two"])[0], 200)
        for change in ({"pwdReset": True}, {"name": "바뀐 관리자"}, {"pwdHash": h("Hijack2026")}):
            s, r = self._save_user("admin", pm, **change)
            self.assertTrue(r.get("blocked"), (change, r))
        self.assertEqual(self.login("admin", self.pwd["admin"])[0], 200)
        s, r = self._save_user("q_one", pm, pwdReset=True)   # 이 프로젝트에만 있는 멤버는 PM 이 초기화
        self.assertEqual((s, r.get("blocked")), (200, []))
        self.assertEqual(self.login("q_one", "1234")[0], 200)
        self.assertEqual(self._save_user("q_two", self.admin, pwdReset=True)[1].get("blocked"), [])   # 관리자는 누구나

    def test_60b_pm_cannot_demote_or_remove_oneself(self):
        self._member("q_self", {"DEFAULT": {"role": "PM", "subsystem": "ALL"}})
        pm = self.ready("q_self")
        for change in ({"projectRoles": {"DEFAULT": {"role": "MEMBER", "subsystem": "ALL"}}}, {"projectRoles": {}}):
            s, r = self._save_user("q_self", pm, **change)
            self.assertTrue(r.get("blocked"), (change, r))
        self.assertEqual(self._save_user("q_self", pm, name="이름만")[1].get("blocked"), [])
        s, r = self.call("/api/db/save", {"changes": {"projectUsers": {"parts": {"q_self": None}, "base": {}}}, "force": True}, pm)
        self.assertTrue(r.get("blocked"), r)

    def test_61_project_number_never_reused(self):
        ids = []
        for i in range(4):
            s, r = self.call("/api/projects/create", {"name": f"번호 {i}", "code": f"T-{i}", "startDate": "2028-01-01", "endDate": "2028-06-30"}, self.admin)
            self.assertEqual(s, 200, r)
            pid = r["project"]["id"]
            self.assertNotIn(pid, ids)
            self.assertRegex(pid, r"^[A-Za-z0-9_-]{1,32}$")   # 화면이 받아들이는 꼴 (project-context.js)
            ids.append(pid)
            lst = self.call("/api/projects/list", {}, self.admin)[1]["projects"]
            self.assertEqual(next(p for p in lst if p["id"] == pid)["code"], f"T-{i}")   # 눈에 보이는 번호 = 약칭
            self.assertEqual(self.call("/api/projects/delete", {"id": pid}, self.admin)[0], 200)

    def test_62_copy_leaves_out_what_belongs_to_the_source(self):
        cfg, revs = self.load(["projectConfig"])
        conf = dict(cfg["projectConfig"], fileCode="SRC-1", baselines=[{"no": 1, "status": "confirmed"}], milestones=[{"id": "m", "name": "x"}])
        s, _ = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": conf}, "base": {"*": revs["projectConfig"]["*"]["rev"]}}}}, self.admin)
        self.assertEqual(s, 200)
        s, r = self.call("/api/projects/create", {"name": "복사본", "startDate": "2028-01-01", "endDate": "2028-06-30", "copyFrom": "DEFAULT"}, self.admin)
        new = self.load(["projectConfig"], project=r["project"]["id"])[0]["projectConfig"]
        self.assertFalse(new.get("baselines") or new.get("milestones") or new.get("fileCode") == "SRC-1", new)

    def test_62b_copy_without_the_subsystem_list(self):
        s, r = self.call("/api/projects/create", {"name": "목록 없이", "startDate": "2028-01-01", "endDate": "2028-06-30", "copyFrom": "DEFAULT", "copySubsystems": False}, self.admin)
        self.assertEqual(s, 200, r)
        d = self.load(["subsystemsMeta", "projectConfig"], project=r["project"]["id"])[0]
        src = self.load(["projectConfig"])[0]["projectConfig"]
        self.assertEqual((d["subsystemsMeta"], "domains" in d["projectConfig"], d["projectConfig"]["channels"]), ([], False, ["전체"]))
        self.assertEqual(d["projectConfig"].get("idPrefixConfig"), src.get("idPrefixConfig"))

    def test_63_odd_values_do_not_stop_later_saves(self):
        s, r = self.call("/api/projects/create", {"name": "빈 값", "startDate": "2028-01-01", "endDate": "2028-06-30"}, self.admin)
        pid = r["project"]["id"]
        row = {"_uid": "u1", "id": "1", "level": "abc", "name": None, "system": "S", "pStart": None}
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"S": [row]}, "base": {"S": 0}}}}, self.admin, project=pid)
        self.assertEqual(s, 200, r)
        cfg, revs = self.load(["projectConfig"], project=pid)
        s, r = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": dict(cfg["projectConfig"], weekStartDay="월")}, "base": {"*": revs["projectConfig"]["*"]["rev"]}}}}, self.admin, project=pid)
        self.assertEqual(s, 200, r)

    def test_64_archived_project_is_read_only_and_open_to_admin_and_pm_only(self):
        s, r = self.call("/api/projects/create", {"name": "끝난 과제", "startDate": "2028-01-01", "endDate": "2028-06-30"}, self.admin)
        pid = r["project"]["id"]
        self._member("q_arc", {pid: {"role": "PM", "subsystem": "ALL"}})
        self._member("q_arc_pl", {pid: {"role": "LEAD", "subsystem": "S"}})
        pm = self.ready("q_arc", pid)
        pl = self.ready("q_arc_pl", pid)
        self.assertEqual(self.call("/api/projects/update", {"id": pid, "status": "ARCHIVED"}, self.admin)[0], 200)
        # AUTH-07: 보관한 프로젝트는 관리자 · PM 만 (권한 표 archivedView) — PL 은 들어오지 못하고, 이미 들어온 창도 읽지 못함
        s, d = self.login("q_arc_pl", self.pwd["q_arc_pl"], pid)
        self.assertEqual((s, d.get("code")), (403, "PROJECT_ARCHIVED"), d)
        self.assertEqual(self.call("/api/db/load", {"keys": ["wbsData"]}, pl, project=pid)[0], 403)
        self.assertEqual(self.login("q_arc", self.pwd["q_arc"], pid)[0], 200)
        row = {"_uid": "u1", "id": "1", "level": 1, "name": "t", "system": "S"}
        for path, body in (("/api/db/save", {"changes": {"wbsData": {"parts": {"S": [row]}, "base": {"S": 0}}}}), ("/api/chat/send", {"channel": "전체", "message": "x"}),
                           ("/api/chat/clear", {}), ("/api/projects/update", {"id": pid, "name": "바꿈"})):
            self.assertEqual(self.call(path, body, pm, project=pid)[0], 403, path)
        self.assertEqual(self.call("/api/db/load", {"keys": ["wbsData"]}, pm, project=pid)[0], 200)
        # 0.9.92 재점검 NEW-02: 보관 프로젝트를 바꾸는 API 는 모두 거절. 읽기 · 계정 자신의 일만 됨 — 새 API 를 만들면 둘 중 하나에 넣어야 통과
        import re
        src = "".join(f.read_text(encoding="utf-8") for f in (self.tmp / "server").glob("*.py"))
        paths = set(re.findall(r'^\s+"(/api/[a-z/_-]+)":', src, re.M)) | set(re.findall(r'ROUTES = \{"(/api/[a-z/_-]+)"', src))
        own = {p for p in paths if p.startswith("/api/auth/")} | {
            "/api/db/ping", "/api/db/test", "/api/db/load", "/api/db/body", "/api/chat/messages", "/api/files/list", "/api/files/summary", "/api/snapshots/list", "/api/snapshots/get",
            "/api/locks/list", "/api/projects/list", "/api/projects/public", "/api/audit/list", "/api/audit/download", "/api/audit/event", "/api/wbs/structure"}
        body = {"id": pid, "projectId": pid, "ids": [pid], "meta": {"id": "snap1"}, "payload": {}, "scopes": ["SUB:S"], "reason": "x", "channel": "전체", "message": "x", "changes": {}, "empNo": "q_arc_pl"}
        for p in sorted(paths - own):
            s, d = self.call(p, body, pm, project=pid)
            self.assertEqual(s, 403, (p, d))
        for p in ("/api/files/restore", "/api/files/purge", "/api/snapshots/save", "/api/snapshots/delete", "/api/locks/checkout", "/api/locks/checkin", "/api/locks/cancel", "/api/locks/force-release"):
            self.assertEqual(self.call(p, body, pm, project=pid)[1].get("code"), "PROJECT_ARCHIVED", p)
        self.assertEqual(self.upload(pm, "a.txt", b"x", owner="Farc", kind="notice", project=pid)[0], 403)
        # NEW-03: 보관 프로젝트뿐인 PM — 로그인 전 목록에는 없고, 암호가 맞은 뒤에만 자기가 볼 수 있는 것을 알려 줌 (PL · 틀린 암호에는 안 알려 줌)
        self.assertNotIn(pid, [p["id"] for p in self.call("/api/projects/public")[1]["projects"]])
        for where, status in (("", 400), ("DEFAULT", 403)):
            s, d = self.login("q_arc", self.pwd["q_arc"], where)
            self.assertEqual((s, [p["id"] for p in d["archived"]]), (status, [pid]), d)
            self.assertEqual(self.login("q_arc_pl", self.pwd["q_arc_pl"], where)[1]["archived"], [])
        self.assertNotIn("archived", self.login("q_arc", "wrong-password", "")[1])
        # ERR-04: 다른 프로젝트로 들어온 PM 도 자기가 PM 인 보관 프로젝트를 목록에서 골라 볼 수 있음 (읽기만). 다른 사용 중 프로젝트는 그대로 멤버 선택으로
        ids = {}
        for name in ("지금 과제", "옆 과제 2"):
            ids[name] = self.call("/api/projects/create", {"name": name, "startDate": "2028-01-01", "endDate": "2028-06-30"}, self.admin)[1]["project"]["id"]
        now, side = ids["지금 과제"], ids["옆 과제 2"]
        self._member("q_arc2", {pid: {"role": "PM", "subsystem": "ALL"}, now: {"role": "PM", "subsystem": "ALL"}, side: {"role": "PM", "subsystem": "ALL"}})
        self._member("q_arc3", {pid: {"role": "MEMBER", "subsystem": "S"}, now: {"role": "PM", "subsystem": "ALL"}})
        two, three = self.ready("q_arc2", now), self.ready("q_arc3", now)
        self.assertEqual({p["id"] for p in self.call("/api/projects/list", {}, two, project=now)[1]["projects"]}, {now, pid})
        self.assertEqual({p["id"] for p in self.call("/api/projects/list", {}, two, project=pid)[1]["projects"]}, {now, pid})   # 보관 프로젝트 안에서 돌아올 곳
        self.assertEqual(self.call("/api/db/load", {"keys": ["wbsData"]}, two, project=pid)[0], 200)
        self.assertEqual(self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"S": [row]}, "base": {"S": 0}}}}, two, project=pid)[0], 403)
        self.assertEqual(self.upload(two, "a.pdf", b"%PDF-1.4", project=pid)[0], 403)
        self.assertEqual(self.call("/api/db/load", {"keys": ["wbsData"]}, two, project=side)[1].get("code"), "PROJECT_LOCKED")
        self.assertEqual({p["id"] for p in self.call("/api/projects/list", {}, three, project=now)[1]["projects"]}, {now})      # 그 프로젝트에서 PM 이 아니면 안 보임
        self.assertEqual(self.call("/api/db/load", {"keys": ["wbsData"]}, three, project=pid)[0], 403)

    def test_65b_signup_approval_setting(self):
        """가입 승인 (Admin > 시스템 설정): 처음 값(끔)은 바로 들어옴, 켜면 관리자 · 그 프로젝트 PM 이 승인해야 들어옴"""
        self.assertFalse(self.app_config().get("signupApproval"))
        reg = lambda emp, pid="DEFAULT": self.call("/api/auth/register", {"user": {"empNo": emp, "name": emp, "pwdHash": h("Join2026x!")}, "projectId": pid})
        s, d = reg("join_free")
        self.assertEqual(s, 200, d)
        self.assertFalse(d["user"].get("pending"))
        self.assertEqual(self.login("join_free", "Join2026x!")[0], 200)
        s, r = self.call("/api/projects/create", {"name": "가입 승인 과제", "startDate": "2028-01-01", "endDate": "2028-06-30"}, self.admin)
        pid = r["project"]["id"]
        self._member("q_join_pm", {pid: {"role": "PM", "subsystem": "ALL"}})
        self._member("q_join_pl", {pid: {"role": "LEAD", "subsystem": "S"}})
        pm, pl = self.ready("q_join_pm", pid), self.ready("q_join_pl", pid)
        self.assertEqual(self.call("/api/admin/signup-approval", {"on": True}, pm, project=pid)[0], 403)   # PM 은 설정을 못 바꿈
        self.assertEqual(self.call("/api/admin/signup-approval", {"on": True}, self.admin)[0], 200)
        self.assertTrue(self.app_config().get("signupApproval"))
        try:
            s, d = reg("join_wait", pid)
            self.assertEqual(s, 200, d)
            self.assertTrue(d["user"]["pending"])
            s, d = self.login("join_wait", "Join2026x!", pid)
            self.assertEqual((s, d.get("code")), (403, "SIGNUP_PENDING"), d)
            self.assertEqual(self.call("/api/admin/users/approve", {"empNo": "join_wait"}, pl, project=pid)[0], 403)        # PL 은 승인 못함
            self.assertEqual(self.call("/api/admin/users/approve", {"empNo": "join_wait"}, self.admin)[0], 200)  # 관리자는 어느 프로젝트 창에서도
            self.assertEqual(self.login("join_wait", "Join2026x!", pid)[0], 200)
            self.assertEqual(self.call("/api/admin/users/approve", {"empNo": "join_wait"}, pm, project=pid)[0], 400)         # 이미 승인됨
            rows = self.call("/api/audit/list", {"kind": "MEMBER"}, pm, project=pid)[1]["rows"]   # ERR-07: 기록은 가입한 프로젝트로 (관리자는 다른 프로젝트 창에서 승인)
            self.assertTrue([r for r in rows if r["target"] == "join_wait" and r["detail"] == "가입 승인"], rows)
            # ERR-05: 가입 대기 멤버의 이름만 고쳐 저장해도 대기가 풀리지 않고, 대기 · 승인 기록을 자료 저장으로 넣지 못함
            reg("join_wait3", pid)
            s, d = self._save_user("join_wait3", pm, pid, name="이름 고침", pending=False, approvedBy="q_join_pm")
            self.assertEqual((s, d.get("blocked")), (200, []), d)
            row = next(u for u in self.load(["projectUsers"], project=pid)[0]["projectUsers"] if u["empNo"] == "join_wait3")
            self.assertEqual((row["name"], row.get("pending"), row.get("approvedBy")), ("이름 고침", True, None))
            self.assertEqual(self.login("join_wait3", "Join2026x!", pid)[1].get("code"), "SIGNUP_PENDING")
            reg("join_wait2", pid)
            self.assertEqual(self.call("/api/admin/users/approve", {"empNo": "join_wait2"}, pm, project="DEFAULT")[0], 403)  # 다른 프로젝트 창에서는 안 됨
            self.assertEqual(self.call("/api/admin/users/approve", {"empNo": "join_wait2"}, pm, project=pid)[0], 200)        # 그 프로젝트 PM
            users = {u["empNo"]: u for u in self.load(["projectUsers"], project=pid)[0]["projectUsers"]}
            self.assertEqual((users["join_wait2"].get("pending"), users["join_wait2"]["approvedBy"]), (None, "q_join_pm"))
        finally:
            self.call("/api/admin/signup-approval", {"on": False}, self.admin)

    def test_65_self_registration_uses_one_id_rule(self):
        for emp in ("홍길동", "x", "a:b", "a" * 31):
            s, _ = self.call("/api/auth/register", {"user": {"empNo": emp, "name": emp, "pwdHash": h("Ghost2026")}, "projectId": "DEFAULT"})
            self.assertEqual(s, 400, emp)

    def test_66_audit_log_shows_only_that_project(self):
        s, r = self.call("/api/projects/create", {"name": "감사 옆 과제", "startDate": "2028-01-01", "endDate": "2028-06-30"}, self.admin)
        pid = r["project"]["id"]
        self._member("q_aud", {pid: {"role": "PM", "subsystem": "ALL"}})
        self.call("/api/audit/download", {"kind": "excel", "target": "WBS"}, self.admin, project="DEFAULT")
        self.call("/api/audit/download", {"kind": "ppt", "target": "WBS"}, self.admin, project=pid)
        s, d = self.call("/api/audit/list", {}, self.ready("q_aud", pid), project=pid)
        self.assertEqual(s, 200, d)
        self.assertTrue(d["rows"])
        self.assertEqual({r.get("project") for r in d["rows"]} - {pid}, set())

    def test_66b_long_values_are_refused_not_cut(self):
        s, d = self.call("/api/projects/create", {"name": "가" * 101, "startDate": "2028-01-01", "endDate": "2028-06-30"}, self.admin)
        self.assertEqual(s, 400, d)
        self.assertIn("100자", json.dumps(d, ensure_ascii=False))
        many = ",".join(f"SUBSYS{i:02d}" for i in range(40))   # 350자 남짓 — 담당이 많은 사람도 끝까지 남아야 함
        roles = {"DEFAULT": {"role": "LEAD", "subsystem": many, "dept": ""}}
        s, d = self.call("/api/admin/users/save", {"empNo": "q_many", "name": "많은담당", "isNew": True, "projectRoles": roles}, self.admin)
        self.assertEqual(s, 200, d)
        s, d = self.call("/api/admin/users/list", {}, self.admin)
        row = next(u for u in d["users"] if u["empNo"] == "q_many")
        self.assertEqual(row["projectRoles"]["DEFAULT"]["subsystem"], many)

    def test_66c_audit_log_keeps_the_pc_address_behind_a_proxy(self):
        req = urllib.request.Request(self.base + "/api/audit/download", data=json.dumps({"kind": "excel", "target": "프록시"}).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.admin, "X-Forwarded-For": "8.8.8.8, 10.1.2.3"})
        urllib.request.urlopen(req, timeout=10).read()
        s, d = self.call("/api/audit/list", {}, self.admin)
        self.assertIn("10.1.2.3", json.dumps(d))
        self.assertNotIn("8.8.8.8", json.dumps(d))   # 앞단이 적은 것이 아닌 앞쪽 값은 누구나 지어낼 수 있음

    def test_67_every_api_checks_who_is_asking(self):
        """모든 API 전수: 로그인 없이는 공개된 것만, 조회 권한(VIEWER)으로는 관리 API 를 하나도 못 씀 — 새 API 를 만들고 확인을 빠뜨리면 여기서 실패"""
        import re
        src = "".join(f.read_text(encoding="utf-8") for f in (self.tmp / "server").glob("*.py"))
        paths = sorted(set(re.findall(r'^\s+"(/api/[a-z/_-]+)":', src, re.M)) | set(re.findall(r'ROUTES = \{"(/api/[a-z/_-]+)"', src)))
        self.assertGreater(len(paths), 40)
        public = {"/api/db/ping", "/api/db/test", "/api/auth/bootstrap", "/api/auth/login", "/api/auth/sso", "/api/auth/register", "/api/auth/logout",
                  "/api/auth/change-password", "/api/auth/reset-password", "/api/projects/public"}
        self._member("q_view", {"DEFAULT": {"role": "VIEWER", "subsystem": "W1"}})
        view = self.ready("q_view")
        for p in paths:
            if p not in public:
                self.assertEqual(self.call(p, {})[0], 401, "no login: " + p)
            if re.match(r"/api/(admin|snapshots|audit/list|projects/(create|update|delete|clear-tasks|copy-users|members)|locks/force-release|chat/clear)", p):
                self.assertEqual(self.call(p, {"id": "DEFAULT", "projectId": "DEFAULT", "ids": ["DEFAULT"], "empNo": "admin", "scopes": ["SUB:W1"], "reason": "x"}, view)[0], 403, "viewer: " + p)

    def test_67b_people_with_the_same_name_do_not_share_what_was_read(self):
        """담당만 보기인 프로젝트: 이름 · 역할 · 서브시스템이 같은 두 사람 — 앞 사람의 읽기 결과(그 사람이 주관하는 회의)가 뒷사람에게 가지 않음"""
        s, r = self.call("/api/projects/create", {"name": "같은 이름", "startDate": "2028-01-01", "endDate": "2028-06-30"}, self.admin)
        pid = r["project"]["id"]
        for emp in ("q_same1", "q_same2"):
            s, d = self.call("/api/admin/users/save", {"empNo": emp, "name": "김같음", "isNew": True,
                                                       "projectRoles": {pid: {"role": "MEMBER", "subsystem": "W1"}}}, self.admin)
            self.assertEqual(s, 200, d)
        one, two = self.ready("q_same1", pid), self.ready("q_same2", pid)
        s, d = self.call("/api/db/load", {"keys": ["projectConfig"]}, self.admin, project=pid)
        cfg = dict(d["data"]["projectConfig"], viewAllSubsystems=False)
        base = {p: v["rev"] for p, v in d["revs"]["projectConfig"].items()}
        meeting = {"id": "M-SAME", "title": "둘만의 회의", "system": "W2", "date": "2028-02-01", "host": "q_same1", "actionItems": []}
        s, d = self.call("/api/db/save", {"changes": {"projectConfig": {"parts": {"*": cfg}, "base": base},
                                                      "meetingsData": {"parts": {"M-SAME": meeting}, "base": {}}}}, self.admin, project=pid)
        self.assertEqual((s, d.get("ok")), (200, True), d)
        seen = [[m["id"] for m in self.call("/api/db/load", {"keys": ["meetingsData"]}, t, project=pid)[1]["data"]["meetingsData"]] for t in (one, two)]
        self.assertEqual(seen, [["M-SAME"], []])

    def test_67c_access_log_names_the_caller(self):
        """접속 로그의 멤버: PM 만 쓰는 API(프로젝트 고치기 · 복원 지점) · 내 정보 · 권한이 없어 거절한 요청도"""
        self._member("q_log", {"DEFAULT": {"role": "VIEWER", "subsystem": "W1"}})
        token = self.ready("q_log")
        for path, want in (("/api/projects/update", 403), ("/api/snapshots/get", 403), ("/api/auth/me", 200)):
            self.assertEqual(self.call(path, {"id": "DEFAULT", "projectId": "DEFAULT"}, token)[0], want, path)
        time.sleep(0.3)
        log = "".join(p.read_text(encoding="utf-8") for p in (self.tmp / "logs").glob("access_*.log"))
        for path in ("/api/projects/update", "/api/snapshots/get", "/api/auth/me"):
            self.assertRegex(log, r'127\.0\.0\.1 q_log "POST ' + path)

    def test_67d_endless_numbers_are_refused(self):
        """NaN · Infinity · 1e999 는 표준 JSON 이 아니어서 저장하면 화면이 그 자료를 읽지 못함"""
        for text in ("NaN", "Infinity", "-Infinity", "1e999"):
            req = urllib.request.Request(self.base + "/api/db/save", data=('{"changes": {}, "x": ' + text + "}").encode(), method="POST",
                                         headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.admin})
            with self.assertRaises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(req, timeout=10)
            self.assertEqual(e.exception.code, 400, text)

    def _raw(self, path, body, length=None, token=None):
        """길이 · 본문을 그대로 보냄 → 답의 상태 (답 없이 끊기면 예외)"""
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            c.putrequest("POST", path)
            c.putheader("Content-Length", str(len(body)) if length is None else length)
            if token:
                c.putheader("Authorization", "Bearer " + token)
            c.endheaders(body)
            return c.getresponse().status
        finally:
            c.close()

    def test_67e_body_length_must_be_a_number(self):
        """음수 길이는 연결이 끝날 때까지 크기 제한 없이 읽었고, 숫자가 아니면 답 없이 끊겼음"""
        for path in ("/api/auth/bootstrap", "/api/files/upload?ownerType=notice&ownerId=1&name=a.txt", "/api/admin/backup/upload"):
            for length in ("-1", "-5", "abc", "1.5", "9" * 30):
                self.assertEqual(self._raw(path, b"{}", length, self.admin), 400, (path, length))
        self.assertEqual(self._raw("/api/auth/bootstrap", b"{}", "99999999999"), 413)

    def test_67f_odd_values_never_break_an_api(self):
        """모든 API: 묶음이 아닌 JSON 은 400, 어느 칸에 틀린 모양이 와도 서버 오류(500)가 없음"""
        src = "".join(p.read_text(encoding="utf-8") for p in (self.tmp / "server").glob("*.py"))
        routes = sorted(set(re.findall(r'"(/api/[\w/\-]+)"\s*:', src)))
        fields = sorted(set(re.findall(r'req(?:\.get\(|\[)"(\w+)"', src)) - {"projectId"})
        self.assertGreater(len(routes), 50)
        self.assertGreater(len(fields), 40)
        for path in routes:
            for body in (b"[]", b"123", b"null", b'"x"'):
                self.assertEqual(self._raw(path, body, None, self.admin), 400, (path, body))
        # 로그인을 끊거나 자료를 통째로 바꾸는 API 는 빼고 (다른 시험의 자료를 지키려고 — 모양 확인은 같은 자리에서 함)
        skip = ("logout", "restore", "delete", "clear", "reset", "register", "users/save", "projects/create", "projects/update", "system-title")
        bad = []
        for path in (p for p in routes if not any(x in p for x in skip)):
            for value in ("abc", -1, 1e300, [1], [None], {"a": 1}, True, "\ud83d"):
                for only in (fields if path == "/api/admin/backup/settings" else [None]):
                    s, _ = self.call(path, {only: value} if only else {f: value for f in fields}, self.admin)
                    if s >= 500:
                        bad.append((path, only, value, s))
        for field, path in (("user", "/api/auth/register"), ("ids", "/api/projects/clear-tasks"), ("changes", "/api/db/save"), ("scopes", "/api/locks/checkin")):
            for value in ("abc", 1, True, [1] if field in ("user", "changes") else {"a": 1}):
                self.assertEqual(self.call(path, {field: value}, self.admin)[0], 400, (path, value))
        self.assertEqual(bad, [])

    def test_67g_rows_of_a_wrong_shape_are_refused(self):
        """저장하는 행: 모양이 틀리면 400 이고 저장본은 그대로 · 틀린 숫자는 0 · 잘린 이모지는 「�」 로 바꿔 저장"""
        def save(key, parts, **more):
            return self.call("/api/db/save", {"changes": {key: dict({"parts": parts, "base": {}}, **more)}, "force": True}, self.admin)
        good = [{"_uid": "sh1", "id": "SHAPE-1", "system": "W1", "title": "ok", "status": "진행"}]
        self.assertEqual(save("vocData", {"W1": good})[0], 200)
        for rows in ([dict(good[0], title=["x"])], [dict(good[0], dueDate={"a": 1})], [None], ["x"], "x", 1, {"a": 1}):
            self.assertEqual(save("vocData", {"W1": rows})[0], 400, rows)
        self.assertEqual(save("noticesData", {"shape-n": "x"})[0], 400)
        self.assertEqual(save("projectConfig", {"*": ["x"]})[0], 400)
        for change in ({"patch": {"W1": 1}}, {"patch": {"W1": [1]}}, {"patch": {"W1": [{"id": "1", "was": "x"}]}}, {"patch": 1}, {"base": 1}):
            self.assertEqual(self.call("/api/db/save", {"changes": {"wbsData": change}}, self.admin)[0], 400, change)
        self.assertEqual([r["title"] for r in self.load(["vocData"])[0]["vocData"] if r["system"] == "W1"], ["ok"])
        config = self.load(["projectConfig"])[0]["projectConfig"]   # 기준선 칸이 한 번 틀리게 저장되면 다음 저장까지 막혔음
        for lines in (5, ["x"], [{"no": 1, "status": [1]}], config.get("baselines") or []):
            self.assertEqual(save("projectConfig", {"*": dict(config, baselines=lines)})[0], 200, lines)
        for count in ("1-", "\u00b2", "abc", 1e300):   # 조회수
            row = {"id": "shape-n", "title": "공지", "viewCount": count}
            self.assertEqual(save("noticesData", {"shape-n": row})[0], 200, count)
        self.assertEqual(save("vocData", {"W1": [dict(good[0], title="회의 \ud83d", note="정상 \U0001F600")]})[0], 200)
        row = next(r for r in self.load(["vocData"])[0]["vocData"] if r["id"] == "SHAPE-1")
        self.assertEqual([row["title"], row["note"]], ["회의 \ufffd", "정상 \U0001F600"])
        save("vocData", {"W1": []})
        save("noticesData", {"shape-n": None})

    def test_68_a_viewer_cannot_attach_anything(self):
        """0.9.92 재점검 NEW-01: 조회 전용은 산출물 · 회의 · 공지 · 게시글 어디에도 파일을 못 올림 (아직 저장 전인 새 글 포함) — 멤버는 올림"""
        view, mem = self._user("nv_view", "VIEWER", "W1"), self._user("nv_mem", "MEMBER", "W1")
        for kind in ("deliverable", "meeting", "notice", "post"):
            self.assertEqual(self.upload(view, "a.txt", b"x", owner="Fnew" + kind, kind=kind)[0], 403, kind)
        for kind in ("meeting", "notice", "post"):
            self.assertEqual(self.upload(mem, "a.txt", b"x", owner="Fnew" + kind, kind=kind)[0], 200, kind)

    def test_30_chat(self):
        s, _ = self.call("/api/chat/send", {"channel": "전체", "message": "hello"}, self.admin)
        self.assertEqual(s, 200)
        s, d = self.call("/api/chat/messages?channel=%EC%A0%84%EC%B2%B4", token=self.admin, method="GET")
        self.assertEqual(s, 200)
        self.assertTrue(any(m["message"] == "hello" for m in d["messages"]))
        for m in ("first", "second"):   # 화면이 같은 번호를 보내도 앞 글을 덮지 않음
            self.assertEqual(self.call("/api/chat/send", {"channel": "전체", "message": m, "id": "same"}, self.admin)[0], 200)
        d = self.call("/api/chat/messages?channel=%EC%A0%84%EC%B2%B4", token=self.admin, method="GET")[1]
        self.assertEqual({"first", "second"} - {m["message"] for m in d["messages"]}, set())


class LockApiTest(unittest.TestCase):
    """[Workgroup] 서브시스템 체크아웃 · 체크인 (lock_mode=required)"""
    call = ServerApiTest.__dict__["call"]
    login = ServerApiTest.__dict__["login"]
    ready = ServerApiTest.__dict__["ready"]

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="axpmys_lock_"))
        copy_program(cls.tmp, "required")
        cls.port = free_port()
        cls.base = f"http://127.0.0.1:{cls.port}"
        cls.pwd = {}
        cls.proc = subprocess.Popen([sys.executable, "wbs_db_server.py", "--port", str(cls.port), "--host", "127.0.0.1", "--silent"],
                                    cwd=cls.tmp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                urllib.request.urlopen(cls.base + "/api/db/ping", timeout=1)
                break
            except Exception:
                time.sleep(0.2)
        cls.admin = cls.ready("admin")
        for emp in ("wg_a", "wg_b"):
            s, d = cls.call("/api/admin/users/save", {"isNew": True, "empNo": emp, "name": emp.upper(), "sysAdmin": False,
                                                      "projectRoles": {"DEFAULT": {"role": "LEAD", "subsystem": "W1"}}}, cls.admin)
            assert s == 200, d
        cls.a, cls.b = cls.ready("wg_a"), cls.ready("wg_b")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=20)
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def save_w1(self, token, suffix, bypass=False):
        s, d = self.call("/api/db/load", {"keys": ["wbsData"]}, token)
        rows = [r for r in d["data"]["wbsData"] if r["system"] == "W1"]
        leaf = next(r for r in rows if r.get("level", 1) >= 3)   # 상위 레벨은 PM 만 (PL 은 하위 Task)
        leaf["name"] = leaf["name"].split("#")[0] + "#" + suffix
        body = {"changes": {"wbsData": {"parts": {"W1": rows}, "base": {"W1": d["revs"]["wbsData"]["W1"]["rev"]}}}}
        if bypass:
            body["lockBypass"] = True
        return self.call("/api/db/save", body, token)

    def test_9_checkout_works_after_restoring_an_older_backup(self):
        """서버를 켜 둔 채 잠금 표에 STRICT 열이 없던 때의 백업을 복원해도 체크아웃이 됨"""
        import io
        import sqlite3
        import zipfile
        s, d = self.call("/api/admin/backup/create", {"withFiles": False}, self.admin)
        self.assertEqual(s, 200, d)
        req = urllib.request.Request(self.base + "/api/admin/backup/download?name=" + d["name"], headers={"Authorization": "Bearer " + self.admin})
        made = zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(req, timeout=10).read()))
        old = self.tmp / "old.sqlite"
        old.write_bytes(made.read("db.sqlite"))
        conn = sqlite3.connect(old)
        conn.executescript("DROP TABLE TB_LOCK; CREATE TABLE TB_LOCK (PROJECT_ID TEXT NOT NULL, SCOPE TEXT NOT NULL, EMP_NO TEXT NOT NULL,"
                           " USER_NAME TEXT, ACQUIRED_AT TEXT, LAST_AT TEXT, EXPIRES REAL, MEMO TEXT, PRIMARY KEY (PROJECT_ID, SCOPE));")
        conn.close()
        blob = io.BytesIO()
        with zipfile.ZipFile(blob, "w") as zf:
            zf.writestr("manifest.json", made.read("manifest.json"))
            zf.writestr("db.sqlite", old.read_bytes())
        req = urllib.request.Request(self.base + "/api/admin/backup/upload", data=blob.getvalue(), method="POST",
                                     headers={"Authorization": "Bearer " + self.admin, "Content-Type": "application/octet-stream"})
        name = json.loads(urllib.request.urlopen(req, timeout=10).read())["name"]
        s, d = self.call("/api/admin/backup/restore", {"name": name}, self.admin)
        self.assertEqual(s, 200, d)
        type(self).admin, type(self).a, type(self).b = self.ready("admin"), self.ready("wg_a"), self.ready("wg_b")
        s, d = self.call("/api/locks/checkout", {"scopes": ["SUB:W1"]}, self.a)
        self.assertEqual((s, d.get("got")), (200, ["SUB:W1"]), d)
        self.call("/api/locks/cancel", {"scopes": ["SUB:W1"]}, self.a)

    def test_1_checkout_blocks_others(self):
        s, d = self.call("/api/locks/checkout", {"scopes": ["SUB:W1"], "memo": "설계 일정"}, self.a)
        self.assertEqual((s, d["ok"], d["got"]), (200, True, ["SUB:W1"]), d)
        s, d = self.save_w1(self.b, "b")
        self.assertEqual(s, 423, d)
        self.assertEqual((d["locked"][0]["reason"], d["locked"][0]["empNo"]), ("LOCKED", "wg_a"))
        s, d = self.call("/api/locks/checkout", {"scopes": ["SUB:W1"]}, self.b)
        self.assertFalse(d["ok"])
        self.assertEqual(d["taken"][0]["empNo"], "wg_a")
        s, d = self.save_w1(self.a, "a")
        self.assertEqual(s, 200, d)
        self.assertTrue(any(l["scope"] == "SUB:W1" for l in d["locks"]["locks"]))
        s, d = self.call("/api/db/load", {"keys": ["meetingsData"]}, self.b)
        self.assertEqual(d["locks"]["locks"][0]["empNo"], "wg_a")
        s, d = self.call("/api/locks/checkin", {"scopes": ["SUB:W1"], "memo": "끝"}, self.a)
        self.assertEqual(d["released"], ["SUB:W1"])

    def test_2_checkout_required(self):
        s, d = self.save_w1(self.b, "b2")
        self.assertEqual((s, d["locked"][0]["reason"]), (423, "CHECKOUT_REQUIRED"), d)
        self.call("/api/locks/checkout", {"scopes": ["SUB:W1"]}, self.b)
        s, d = self.save_w1(self.b, "b2")
        self.assertEqual(s, 200, d)
        s, d = self.call("/api/locks/cancel", {"scopes": ["SUB:W1"]}, self.b)
        self.assertEqual(d["released"], ["SUB:W1"])

    def test_3_force_release_and_bypass(self):
        self.call("/api/locks/checkout", {"scopes": ["SUB:W1"]}, self.a)
        self.assertEqual(self.call("/api/locks/force-release", {"scopes": ["SUB:W1"], "reason": "x"}, self.b)[0], 403)
        self.assertEqual(self.call("/api/locks/force-release", {"scopes": ["SUB:W1"]}, self.admin)[0], 400)
        s, d = self.save_w1(self.admin, "adm", bypass=True)
        self.assertEqual(s, 200, d)
        s, d = self.call("/api/locks/force-release", {"scopes": ["SUB:W1"], "reason": "퇴근"}, self.admin)
        self.assertEqual(d["released"], ["SUB:W1"])
        s, d = self.call("/api/locks/list", {}, self.admin)
        self.assertEqual(d["log"][0]["action"], "FORCE")
        self.assertEqual(d["log"][0]["memo"], "퇴근")

    def test_3b_checkout_is_kept_by_default(self):
        """체크아웃은 그 사람의 것 — 기본은 시간이 지나도 풀지 않음 (lock_hours = 0)"""
        self.call("/api/locks/checkout", {"scopes": ["SUB:W1"]}, self.a)
        s, d = self.call("/api/locks/list", {}, self.b)
        self.assertEqual(d["hours"], 0)
        con = sqlite3.connect(str(self.tmp / "data" / "wbs_enterprise.db"))
        left = con.execute("SELECT EXPIRES FROM TB_LOCK WHERE SCOPE = 'SUB:W1'").fetchone()[0] - time.time()
        con.close()
        self.assertGreater(left, 50 * 365 * 86400)
        self.assertEqual([l["expiresAt"] for l in d["locks"] if l["scope"] == "SUB:W1"], [""])   # 화면은 「제한 없음」 (100년 뒤 날짜를 보이지 않음)
        self.call("/api/locks/cancel", {"scopes": ["SUB:W1"]}, self.a)

    def test_4_expiry(self):
        self.call("/api/locks/checkout", {"scopes": ["SUB:W1"]}, self.a)
        con = sqlite3.connect(str(self.tmp / "data" / "wbs_enterprise.db"))
        con.execute("UPDATE TB_LOCK SET EXPIRES = 1")
        con.commit()
        con.close()
        s, d = self.call("/api/locks/checkout", {"scopes": ["SUB:W1"]}, self.b)
        self.assertTrue(d["ok"], d)
        s, d = self.call("/api/locks/list", {}, self.b)
        self.assertIn("EXPIRE", [l["action"] for l in d["log"]])
        self.call("/api/locks/cancel", {"scopes": ["SUB:W1"]}, self.b)


    def test_5_member_entries_and_strict_lock(self):
        """체크아웃 대상 = WBS · 요구사항 · 산출물 (PL · PM). 멤버는 체크아웃하지 않고 실적을 행 단위로 — PL 의 「멤버 입력도 잠금」이면 막힘.
        VOC 는 체크아웃 없이 (PL 이 잡고 있어도 저장). 번호가 밀려도 고유 키로 같은 Task, 하위가 생긴 Task 는 거부"""
        s, d = self.call("/api/admin/users/save", {"isNew": True, "empNo": "wg_m", "name": "WG_M", "sysAdmin": False,
                                                  "projectRoles": {"DEFAULT": {"role": "MEMBER", "subsystem": "W1"}}}, self.admin)
        self.assertIn(s, (200, 409), d)
        m = self.ready("wg_m")
        s, d = self.call("/api/locks/checkout", {"scopes": ["SUB:W1"]}, m)
        self.assertEqual(d.get("denied"), ["SUB:W1"], d)   # 멤버는 체크아웃 못 함
        # 관리자가 W1 묶음에 담당 · 고유 키를 넣음
        s, d = self.call("/api/db/load", {"keys": ["wbsData"]}, self.admin)
        rows = [r for r in d["data"]["wbsData"] if r["system"] == "W1"]
        grp = next(r for r in rows if r["level"] == 3 and sum(1 for k in rows if str(k["id"]).startswith(r["id"] + ".")) >= 2)
        for i, r in enumerate(rows):
            r["_uid"] = "lk_%d" % i
            if str(r["id"]).startswith(grp["id"] + "."):
                r["owner"] = ""
        grp["owner"] = "WG_M"
        kids = [r for r in rows if str(r["id"]).startswith(grp["id"] + ".")]
        body = {"changes": {"wbsData": {"parts": {"W1": rows}, "base": {"W1": d["revs"]["wbsData"]["W1"]["rev"]}}}, "lockBypass": True}
        self.assertEqual(self.call("/api/db/save", body, self.admin)[0], 200)
        leaf = kids[0]
        item = lambda v, row=leaf: {"id": row["id"], "uid": row["_uid"], "nm": row["name"], "set": {"aProg": v}, "was": {"aProg": row.get("aProg")}}  # noqa: E731
        # PL(wg_a) 이 「멤버 입력도 잠금」으로 체크아웃 → 멤버 실적 막힘(423) / 보통 체크아웃이면 저장됨
        s, d = self.call("/api/locks/checkout", {"scopes": ["SUB:W1"], "strict": True}, self.a)
        self.assertTrue(d["ok"] and d["locks"][0]["strict"], d)
        s, d = self.call("/api/db/save", {"changes": {"wbsData": {"patch": {"W1": [item(33)]}}}}, m)
        self.assertEqual((s, d["locked"][0]["reason"]), (423, "STRICT"), d)
        # VOC 는 체크아웃 대상이 아님 — PL 이 W1 을 잡고 있어도 멤버가 저장
        s, d = self.call("/api/db/load", {"keys": ["vocData"]}, m)
        voc = [dict(v) for v in d["data"]["vocData"] if v.get("system") == "W1"]
        voc[0]["action"] = (voc[0].get("action") or "") + " (멤버)"
        s, r = self.call("/api/db/save", {"changes": {"vocData": {"parts": {"W1": voc}, "base": {"W1": d["revs"]["vocData"]["W1"]["rev"]}}}}, m)
        self.assertEqual((s, r.get("blocked")), (200, []), r)
        self.call("/api/locks/cancel", {"scopes": ["SUB:W1"]}, self.a)
        self.call("/api/locks/checkout", {"scopes": ["SUB:W1"]}, self.a)
        s, d = self.call("/api/db/save", {"changes": {"wbsData": {"patch": {"W1": [item(33)]}}}}, m)
        self.assertEqual((s, d.get("blocked")), (200, []), d)
        # PL 이 묶음 맨 앞에 Task 를 끼워 번호가 밀림 → 멤버의 옛 번호 patch 도 고유 키로 같은 Task 에
        s, d = self.call("/api/db/load", {"keys": ["wbsData"]}, self.a)
        cur = [r for r in d["data"]["wbsData"] if r["system"] == "W1"]
        at = next(i for i, r in enumerate(cur) if r["_uid"] == leaf["_uid"])
        for r in cur:
            if str(r["id"]).startswith(grp["id"] + "."):
                r["id"] = grp["id"] + "." + str(int(r["id"][len(grp["id"]) + 1:].split(".")[0]) + 1) + r["id"][len(grp["id"]) + 1:][len(r["id"][len(grp["id"]) + 1:].split(".")[0]):]
        cur.insert(at, {"_uid": "lk_new", "id": leaf["id"], "system": "W1", "level": leaf["level"], "name": "끼운 Task", "isLeaf": True, "aProg": 0})
        s, r = self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": cur}, "base": {"W1": d["revs"]["wbsData"]["W1"]["rev"]}}}}, self.a)
        self.assertEqual((s, r.get("blocked")), (200, []), r)
        s, d = self.call("/api/db/save", {"changes": {"wbsData": {"patch": {"W1": [dict(item(55), was={"aProg": 33})]}}}}, m)
        self.assertEqual(s, 200, d)
        got = {r["_uid"]: r for r in self.call("/api/db/load", {"keys": ["wbsData"]}, self.admin)[1]["data"]["wbsData"] if r.get("_uid")}
        self.assertEqual((got[leaf["_uid"]]["aProg"], got["lk_new"].get("aProg")), (55, 0))
        # 하위 Task 가 생긴 Task 는 거부 (실적은 하위에서 계산)
        s, d = self.call("/api/db/load", {"keys": ["wbsData"]}, self.a)
        cur = [r for r in d["data"]["wbsData"] if r["system"] == "W1"]
        lf = next(r for r in cur if r["_uid"] == leaf["_uid"])
        cur.insert(cur.index(lf) + 1, {"_uid": "lk_sub", "id": lf["id"] + ".1", "system": "W1", "level": lf["level"] + 1, "name": "쪼갠 Task", "isLeaf": True})
        self.assertEqual(self.call("/api/db/save", {"changes": {"wbsData": {"parts": {"W1": cur}, "base": {"W1": d["revs"]["wbsData"]["W1"]["rev"]}}}}, self.a)[0], 200)
        s, d = self.call("/api/db/save", {"changes": {"wbsData": {"patch": {"W1": [dict(item(70), was={"aProg": 55})]}}}}, m)
        self.assertEqual([x["why"] for x in d.get("rowRefused") or []], ["notleaf"], d)
        self.call("/api/locks/cancel", {"scopes": ["SUB:W1"]}, self.a)

class SharedFilesTest(unittest.TestCase):
    """화면 스타일 부채(!important · 인라인 스타일 · 고정 색)가 늘지 않았는지"""

    def test_ui_style_debt_not_increased(self):
        r = subprocess.run([sys.executable, str(ROOT / "tools" / "check_ui_debt.py")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout)


class TlsAndUpgradeTest(unittest.TestCase):
    """HTTPS(사내 CA 인증서 검증) + v1.0.9 이하 SHA-256 암호 → PBKDF2 자동 전환"""

    def test_https_and_legacy_upgrade(self):
        tmp = Path(tempfile.mkdtemp(prefix="axpmys_tls_"))
        try:
            copy_program(tmp)
            subprocess.run([sys.executable, str(ROOT / "tools" / "make_cert.py"), "--out", str(tmp / "certs")],
                           check=True, stdout=subprocess.DEVNULL)
            # v1.0.9 형식 DB: 암호를 SHA-256 1차 해시 그대로 저장
            port = free_port()
            sys.path.insert(0, str(tmp))
            try:
                import importlib
                cfg = importlib.import_module("server.settings")
                cfg.DB_PATH = tmp / "data" / "wbs_enterprise.db"
                cfg.LOG_SILENT_MODE = True
                importlib.import_module("server.schema").SchemaStore.init_schema()
                conn = sqlite3.connect(str(cfg.DB_PATH))
                users = db_read(conn, "projectUsers")
                for u in users:
                    if u["empNo"] == "qa_han":
                        u["pwdHash"] = h("Legacy99x")
                conn.execute("UPDATE TB_WBS_DATASET SET JSON_TEXT=? WHERE DATA_KEY='projectUsers'", (json.dumps(users),))
                conn.commit()
                conn.close()
            finally:
                sys.path.remove(str(tmp))
                for m in [m for m in sys.modules if m == "server" or m.startswith("server.")]:
                    sys.modules.pop(m, None)
            proc = subprocess.Popen([sys.executable, "wbs_db_server.py", "--port", str(port), "--host", "127.0.0.1", "--silent",
                                     "--cert", "certs/server.crt", "--key", "certs/server.key"],
                                    cwd=tmp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                ctx = ssl.create_default_context(cafile=str(tmp / "certs" / "ca.crt"))  # 인증서 검증 + 호스트 이름 확인
                base = f"https://127.0.0.1:{port}"
                for _ in range(50):
                    try:
                        urllib.request.urlopen(base + "/api/db/ping", timeout=1, context=ctx)
                        break
                    except Exception:
                        time.sleep(0.2)
                with urllib.request.urlopen(base + "/index.html", context=ctx) as r:
                    self.assertIn("max-age", r.headers.get("Strict-Transport-Security", ""))
                req = urllib.request.Request(base + "/api/auth/login", data=json.dumps({"empNo": "qa_han", "pwdHash": h("Legacy99x"), "loginProject": "DEFAULT"}).encode(),
                                             headers={"Content-Type": "application/json"}, method="POST")
                with urllib.request.urlopen(req, context=ctx) as r:
                    self.assertEqual(r.status, 200)
                with self.assertRaises(Exception):
                    urllib.request.urlopen(f"http://127.0.0.1:{port}/api/db/ping", timeout=3)
            finally:
                proc.terminate()
                proc.wait(timeout=20)
            conn = sqlite3.connect(str(tmp / "data" / "wbs_enterprise.db"))
            users = db_read(conn, "projectUsers")
            conn.close()
            qa = next(u for u in users if u["empNo"] == "qa_han")
            self.assertTrue(qa["pwdHash"].startswith("pbkdf2_sha256$"))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class BodyUpgradeTest(unittest.TestCase):
    """예전 DB: 주간보고 · 회의 자료 묶음 안에 든 본문을 TB_WBS_BODY 로 옮김 (몇 번 돌아도 같음)"""

    def test_upgrade_moves_bodies(self):
        tmp = Path(tempfile.mkdtemp(prefix="axpmys_body_"))
        try:
            copy_program(tmp)
            sys.path.insert(0, str(tmp))
            try:
                import importlib
                cfg = importlib.import_module("server.settings")
                cfg.DB_PATH = tmp / "data" / "wbs_enterprise.db"
                cfg.LOG_SILENT_MODE = True
                SchemaStore = importlib.import_module("server.schema").SchemaStore
                DatasetIo = importlib.import_module("server.dataset_io").DatasetIo
                SchemaStore.init_schema()
                conn = sqlite3.connect(str(cfg.DB_PATH))
                rows = [{"id": "WR-OLD", "weekNo": 1, "snapshot": {"reqs": [1]}, "currentWeekTasks": [{"id": "T"}]}, {"id": "WR-NOBODY", "weekNo": 2}]
                conn.execute("INSERT OR REPLACE INTO TB_WBS_DATASET (DATA_KEY, JSON_TEXT, PART_REVS_JSON) VALUES ('weeklyReportsData', ?, '{}')", (json.dumps(rows),))
                conn.commit()
                conn.close()
                SchemaStore.init_schema()
                SchemaStore.init_schema()
                conn = sqlite3.connect(str(cfg.DB_PATH))
                heads = db_read(conn, "weeklyReportsData")
                bodies = db_bodies(conn, "weeklyReportsData")
                legacy = conn.execute("SELECT JSON_TEXT FROM TB_WBS_DATASET WHERE DATA_KEY='weeklyReportsData'").fetchone()[0]
                conn.close()
                self.assertIsNone(legacy)   # 파티션 줄로 바뀜
                self.assertNotIn("snapshot", heads[0])
                self.assertTrue(heads[0]["_body"])
                self.assertNotIn("_body", heads[1])
                self.assertEqual({k: v["snapshot"]["reqs"] for k, v in bodies.items()}, {"WR-OLD": [1]})

            finally:
                sys.path.remove(str(tmp))
                for m in [m for m in sys.modules if m == "server" or m.startswith("server.")]:
                    sys.modules.pop(m, None)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_upgrade_whole_dataset_to_partitions(self):
        """예전 모양(묶음 한 덩어리 + 본문 표)이 시작할 때 파티션 줄로 바뀜 — 행 · 순서 · 버전 · 본문 그대로"""
        tmp = Path(tempfile.mkdtemp(prefix="axpmys_part_"))
        try:
            copy_program(tmp)
            sys.path.insert(0, str(tmp))
            try:
                import importlib
                cfg = importlib.import_module("server.settings")
                cfg.DB_PATH = tmp / "data" / "wbs_enterprise.db"
                cfg.LOG_SILENT_MODE = True
                SchemaStore = importlib.import_module("server.schema").SchemaStore
                DatasetIo = importlib.import_module("server.dataset_io").DatasetIo
                SchemaStore.init_schema()
                conn = sqlite3.connect(str(cfg.DB_PATH))
                wbs = [{"id": "1", "system": "B", "name": "b1"}, {"id": "2", "system": "A", "name": "a1"}, {"id": "2.1", "system": "B", "name": "b2"}]
                revs = {"A": {"rev": 3, "by": "x", "at": "t"}, "B": {"rev": 5, "by": "y", "at": "t"}, "GONE": {"rev": 2, "by": "z", "at": "t"}}
                conn.execute("INSERT OR REPLACE INTO TB_WBS_DATASET (DATA_KEY, JSON_TEXT, PART_REVS_JSON) VALUES ('wbsData', ?, ?)", (json.dumps(wbs), json.dumps(revs)))
                conn.execute("INSERT OR REPLACE INTO TB_WBS_DATASET (DATA_KEY, JSON_TEXT, PART_REVS_JSON) VALUES ('meetingsData', ?, '{}')",
                             (json.dumps([{"id": "M1", "title": "t", "_body": True}]),))
                conn.execute("INSERT OR REPLACE INTO TB_WBS_BODY (DATA_KEY, ROW_ID, JSON_TEXT) VALUES ('meetingsData', 'M1', ?)", (json.dumps({"agendas": [{"t": 1}]}),))
                conn.commit()
                conn.close()
                SchemaStore.init_schema()
                conn = sqlite3.connect(str(cfg.DB_PATH))
                cur = conn.cursor()
                value, r = DatasetIo.read_dataset(cur, "wbsData")
                parts = cur.execute("SELECT PART, JSON_TEXT IS NOT NULL FROM TB_WBS_PART WHERE DATA_KEY='wbsData' ORDER BY ORD").fetchall()
                body = DatasetIo.read_bodies(cur, "meetingsData", ["M1"])
                old_bodies = cur.execute("SELECT COUNT(*) FROM TB_WBS_BODY").fetchone()[0]
                conn.close()
                self.assertEqual([x["id"] for x in value], ["1", "2.1", "2"])   # 파티션(서브시스템)끼리 모임 — 서버 merge_parts 와 같은 순서
                self.assertEqual(r, revs)                                       # 지운 파티션(GONE)의 버전도 남음
                self.assertEqual(parts, [("B", 1), ("A", 1), ("GONE", 0)])
                self.assertEqual(body, {"M1": {"agendas": [{"t": 1}]}})
                self.assertEqual(old_bodies, 0)
            finally:
                sys.path.remove(str(tmp))
                for m in [m for m in sys.modules if m == "server" or m.startswith("server.")]:
                    sys.modules.pop(m, None)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


def db_read(conn, key):
    """DB 의 자료 묶음 하나 — 예전 한 덩어리(JSON_TEXT) 또는 파티션 줄(TB_WBS_PART)을 이어 붙임 (서버 DatasetIo.read_dataset 과 같은 모양)"""
    row = conn.execute("SELECT JSON_TEXT FROM TB_WBS_DATASET WHERE DATA_KEY=?", (key,)).fetchone()
    if row and row[0] is not None:
        return json.loads(row[0])
    out = []
    for (j,) in conn.execute("SELECT JSON_TEXT FROM TB_WBS_PART WHERE DATA_KEY=? ORDER BY ORD, PART", (key,)).fetchall():
        if j:
            out.extend(json.loads(j))
    return out


def db_bodies(conn, key):
    """파티션 줄의 본문 {행ID: 본문}"""
    out = {}
    for (b,) in conn.execute("SELECT BODY_JSON FROM TB_WBS_PART WHERE DATA_KEY=? AND BODY_JSON IS NOT NULL", (key,)).fetchall():
        out.update(json.loads(b))
    return out


def set_ini(dst, **kv):
    """시험 중 app.ini 값 바꾸기 (AI 설정은 요청마다 읽으므로 서버를 다시 켜지 않아도 됨)"""
    ini = dst / "conf" / "app.ini"
    lines = ini.read_text(encoding="utf-8").split("\n")
    for k, v in kv.items():
        lines = [(f"{k}={v}" if l.startswith(k + "=") else l) for l in lines]
    ini.write_text("\n".join(lines), encoding="utf-8")


class SsoTest(unittest.TestCase):
    """회사 공통 로그인 (app.ini [sso], server/sso.py) — 토큰으로 누구인지만, 권한은 프로그램 안의 것"""
    call = ServerApiTest.__dict__["call"]
    login = ServerApiTest.__dict__["login"]
    SECRET = "test-secret-2026"

    @classmethod
    def setUpClass(cls):
        import http.server
        import threading

        class Introspect(http.server.BaseHTTPRequestHandler):   # 사내 플랫폼의 토큰 확인 주소 흉내
            def do_GET(self):
                tok = self.headers.get("Authorization", "")[7:]
                if tok == "good-token":
                    body, code = {"active": True, "data": {"empNo": "pmo_kim", "userName": "김PMO", "deptName": "PMO팀"}}, 200
                elif tok == "inactive-token":
                    body, code = {"active": False}, 200
                else:
                    body, code = {"error": "invalid"}, 401
                raw = json.dumps(body).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def log_message(self, *a):
                pass

        cls.idp = http.server.HTTPServer(("127.0.0.1", 0), Introspect)
        threading.Thread(target=cls.idp.serve_forever, daemon=True).start()
        cls.tmp = Path(tempfile.mkdtemp(prefix="axpmys_sso_"))
        copy_program(cls.tmp)
        set_ini(cls.tmp, sso_enabled=1, sso_mode="jwt", sso_jwt_secret=cls.SECRET, sso_jwt_issuer="portal",
                sso_introspect_url=f"http://127.0.0.1:{cls.idp.server_address[1]}/check", sso_login_url="https://portal.example/login")
        cls.port = free_port()
        cls.base = f"http://127.0.0.1:{cls.port}"
        cls.proc = subprocess.Popen([sys.executable, "wbs_db_server.py", "--port", str(cls.port), "--host", "127.0.0.1", "--silent"],
                                    cwd=cls.tmp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                urllib.request.urlopen(cls.base + "/api/db/ping", timeout=1)
                break
            except Exception:
                time.sleep(0.2)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=20)
        cls.idp.shutdown()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        set_ini(self.tmp, sso_mode="jwt", sso_field_emp="sub", sso_field_name="name", sso_field_dept="dept", sso_auto_register=1,
                sso_local_login="admin_only", sso_token_cookie="", sso_trusted_proxies="127.0.0.1")

    def jwt(self, sub, secret=None, exp=None, iss="portal", **extra):
        enc = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b"=").decode()
        head, body = enc({"alg": "HS256", "typ": "JWT"}), enc(dict({"sub": sub, "iss": iss, "exp": exp or time.time() + 600}, **extra))
        sig = hmac.new((secret or self.SECRET).encode(), f"{head}.{body}".encode(), hashlib.sha256).digest()
        return f"{head}.{body}." + base64.urlsafe_b64encode(sig).rstrip(b"=").decode()

    def sso(self, token=None, project="DEFAULT", headers=None):
        hd = dict({"Content-Type": "application/json"}, **(headers or {}))
        body = {"loginProject": project}
        if token is not None:
            body["ssoToken"] = token
        req = urllib.request.Request(self.base + "/api/auth/sso", data=json.dumps(body).encode(), headers=hd, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    def test_01_app_config_tells_the_screen_but_not_the_secret(self):
        txt = urllib.request.urlopen(self.base + "/static/js/config/app-config.js").read().decode()
        cfg = json.loads(txt[txt.index("{"):txt.rindex("}") + 1])
        self.assertEqual(cfg["sso"]["enabled"], True)
        self.assertEqual(cfg["sso"]["localLogin"], "admin_only")
        self.assertEqual(cfg["sso"]["loginUrl"], "https://portal.example/login")
        self.assertNotIn(self.SECRET, txt)

    def test_02_jwt_login_uses_the_program_role_and_skips_the_password_change(self):
        s, d = self.sso(self.jwt("PMO_KIM"))   # 사번 대소문자 무시
        self.assertEqual(s, 200, d)
        self.assertEqual(d["user"]["empNo"], "pmo_kim")
        self.assertEqual(d["user"]["role"], "PM")
        self.assertFalse(d["user"]["mustChangePassword"])   # 초기 암호 상태여도 회사 로그인은 암호 변경을 묻지 않음
        s2, d2 = self.call("/api/db/load", {"keys": ["wbsData"]}, d["token"], project="DEFAULT")
        self.assertEqual(s2, 200, d2)

    def test_03_bad_signature_expired_wrong_issuer_and_missing_token_are_refused(self):
        self.assertEqual(self.sso(self.jwt("pmo_kim", secret="other"))[0], 401)
        for odd in ("soon", float("nan"), float("inf"), [1]):   # 만료 시각이 숫자가 아님 → 서버 오류(500)가 아니라 틀린 토큰
            s, d = self.sso(self.jwt("pmo_kim", exp=odd))
            self.assertEqual((s, d.get("code")), (401, "SSO_BAD_TOKEN"), d)
        s, d = self.sso(self.jwt("pmo_kim", exp=time.time() - 5))
        self.assertEqual((s, d.get("code")), (401, "SSO_EXPIRED"))
        self.assertEqual(self.sso(self.jwt("pmo_kim", iss="elsewhere"))[0], 401)
        s, d = self.sso("")
        self.assertEqual((s, d.get("code")), (401, "SSO_NO_TOKEN"))

    def test_04_new_employee_is_registered_as_member_without_projects(self):
        s, d = self.sso(self.jwt("new_emp1", name="신입사원", dept="개발1팀"))
        self.assertEqual((s, d.get("code")), (403, "NOT_PROJECT_MEMBER"), d)
        self.assertIn("회사 계정은 확인했습니다", d["message"])
        admin = self.ready_admin()
        s, d = self.call("/api/admin/users/list", {}, admin)
        row = next(u for u in d["users"] if u["empNo"] == "new_emp1")
        self.assertEqual((row["name"], row["dept"], row["sysAdmin"], row["projectRoles"]), ("신입사원", "개발1팀", False, {}))
        set_ini(self.tmp, sso_auto_register=0)
        s, d = self.sso(self.jwt("stranger9"))
        self.assertEqual((s, d.get("code")), (403, "SSO_NOT_REGISTERED"))

    def test_05_password_login_only_for_the_admin_in_emergencies(self):
        s, d = self.login("pmo_kim", "1234")
        self.assertEqual((s, d.get("code")), (403, "SSO_ONLY"))
        self.assertEqual(self.login("admin", self.admin_pwd())[0], 200)
        s, d = self.call("/api/auth/register", {"user": {"empNo": "x_reg", "pwdHash": h("Abcd1234x")}, "projectId": "DEFAULT"})
        self.assertEqual((s, d.get("code")), (403, "SSO_ONLY"))
        for path, body in (("/api/auth/change-password", {"empNo": "pmo_kim", "oldHash": h("1234"), "newHash": h("Abcd1234x")}), ("/api/auth/reset-password", {"empNo": "pmo_kim"})):
            self.assertEqual(self.call(path, body)[0], 403, path)   # 암호를 쓰지 않는 계정에 암호를 만들지 못함
        set_ini(self.tmp, sso_local_login="off")
        self.assertEqual(self.login("admin", self.admin_pwd())[0], 403)
        set_ini(self.tmp, sso_local_login="all")
        self.assertEqual(self.login("pmo_kim", "1234")[0], 200)

    def test_06_introspect_mode_asks_the_platform(self):
        set_ini(self.tmp, sso_mode="introspect", sso_field_emp="data.empNo", sso_field_name="data.userName", sso_field_dept="data.deptName")
        s, d = self.sso("good-token")
        self.assertEqual((s, d["user"]["empNo"]), (200, "pmo_kim"), d)
        self.assertEqual(self.sso("bad-token")[0], 401)
        s, d = self.sso("inactive-token")
        self.assertEqual((s, d.get("code")), (401, "SSO_EXPIRED"))

    def test_07_token_in_a_cookie(self):
        set_ini(self.tmp, sso_token_cookie="PORTAL_TOKEN")
        s, d = self.sso(None, headers={"Cookie": "a=1; PORTAL_TOKEN=" + self.jwt("pmo_kim")})
        self.assertEqual(s, 200, d)

    def test_08_gateway_header_mode_trusts_only_listed_addresses(self):
        set_ini(self.tmp, sso_mode="header")
        s, d = self.sso(None, headers={"X-User-Id": "pmo_kim"})
        self.assertEqual(s, 200, d)
        set_ini(self.tmp, sso_trusted_proxies="10.9.9.9")
        s, d = self.sso(None, headers={"X-User-Id": "pmo_kim"})
        self.assertEqual((s, d.get("code")), (403, "SSO_UNTRUSTED"))

    def admin_pwd(self):
        return self.__class__.__dict__.get("_admin_pwd", "1234")

    def ready_admin(self):
        s, d = self.login("admin", self.admin_pwd())
        if d["user"].get("mustChangePassword"):
            self.call("/api/auth/change-password", {"empNo": "admin", "oldHash": h("1234"), "newHash": h("Ssoadmin2026x")})
            self.__class__._admin_pwd = "Ssoadmin2026x"
            s, d = self.login("admin", "Ssoadmin2026x")
        return d["token"]


class SessionMemoryTest(unittest.TestCase):
    """로그아웃 없이 닫은 창의 세션 · 없는 ID 의 로그인 실패가 서버 메모리에 쌓이지 않음"""

    def test_old_sessions_and_failures_are_dropped(self):
        sys.path.insert(0, str(ROOT))
        try:
            from server.session import LoginThrottle, Sessions
            old, info = Sessions.create({"empNo": "a1", "role": "MEMBER"})
            info["exp"] = 0
            new, _ = Sessions.create({"empNo": "a2", "role": "MEMBER"})
            self.assertNotIn(old, Sessions._items)
            self.assertIn(new, Sessions._items)
            LoginThrottle.MAX_NAMES = 10
            for _ in range(5):
                LoginThrottle.fail("locked")
            for i in range(30):
                LoginThrottle.fail(f"nobody{i}")
            self.assertLessEqual(len(LoginThrottle._fails), 12)
            self.assertIn("locked", LoginThrottle._fails)
        finally:
            sys.path.remove(str(ROOT))
            for m in [m for m in sys.modules if m == "server" or m.startswith("server.")]:
                sys.modules.pop(m, None)


class ConfigTest(unittest.TestCase):
    """app.ini 값 읽기: 끄는 글자(off)와 빈칸이 켬으로 읽히던 것 · 숫자가 아닌 값 · 켜 둔 채 고친 값"""

    def test_switches_and_numbers(self):
        sys.path.insert(0, str(ROOT))
        tmp = Path(tempfile.mkdtemp(prefix="axpmys_cfg_"))
        try:
            from server import settings
            on, num = settings.config_on, settings.config_int
            for text, first, second in (("1", True, True), ("ON", True, True), ("yes", True, True), ("0", False, False), ("off", False, False), ("OFF", False, False),
                                        ("no", False, False), ("", False, True), ("maybe", False, True), (None, False, True)):
                cfg = {} if text is None else {"x": text}
                self.assertEqual((on("x", False, cfg), on("x", True, cfg)), (first, second), text)
            self.assertEqual([num("x", 20, 1, 200, {"x": v}) for v in ("30", "20.0", "999", "0", "", "abc", "inf")], [30, 20, 200, 1, 20, 20, 20])
            dec = settings.config_float
            self.assertEqual([dec("x", 5.0, 0.5, 60.0, {"x": v}) for v in ("2.5", "0", "99", "", "abc", "nan", "inf", "1e999")], [2.5, 0.5, 60.0, 5.0, 5.0, 5.0, 5.0, 5.0])
            hours = [settings.app_features({"lock_hours": v})["lock"]["hours"] for v in ("0", "24", "0.01", "100", "-3", "", "abc", "nan", "inf")]
            self.assertEqual(hours, [0.0, 24.0, 0.05, 72.0, 0.0, 0.0, 0.0, 0.0, 0.0])
            # 회사 로그인을 쓰지 않아도 읽는 설정 — 틀린 값 하나로 로그인 전체가 막히지 않게
            from server import sso
            keep, sso.load_app_config = sso.load_app_config, lambda _: {"sso_introspect_timeout": "abc"}
            try:
                self.assertEqual(sso.config()["introspect_timeout"], 5.0)
            finally:
                sso.load_app_config = keep
            self.assertEqual(settings.app_features({"chat": "off", "server_heartbeat": ""})["features"], {"chat": False, "server_heartbeat": False})
            # 켜 둔 채 고치면 다음 읽기부터 바로 · 맨 위 폴더의 app.ini 는 보지 않음
            (tmp / "conf").mkdir()
            ini = tmp / "conf" / "app.ini"
            ini.write_text("[security]\nself_password_reset=1\n", encoding="utf-8")
            self.assertTrue(on("self_password_reset", cfg=settings.load_app_config(tmp)))
            ini.write_text("[security]\nself_password_reset=off\n", encoding="utf-8")
            self.assertFalse(on("self_password_reset", cfg=settings.load_app_config(tmp)))
            ini.unlink()
            (tmp / "app.ini").write_text("[server]\nport=9999\n", encoding="utf-8")
            self.assertEqual(settings.load_app_config(tmp)["port"], "8080")
        finally:
            sys.path.remove(str(ROOT))
            for m in [m for m in sys.modules if m == "server" or m.startswith("server.")]:
                sys.modules.pop(m, None)
            shutil.rmtree(tmp, ignore_errors=True)


class ReadCacheTest(unittest.TestCase):
    """읽기 결과 기억: 외부 의존이 바뀌면 그것으로 만든 WBS 보기도 지움 (WBS 를 저장할 때까지 메모리에 쌓이던 것)"""

    def test_dependency_change_drops_wbs_views(self):
        sys.path.insert(0, str(ROOT))
        try:
            from server.dataset_io import DatasetIo
            DatasetIo.memo(("scope", "P1", "wbsData", False), ([1],), lambda: "wbs")
            DatasetIo.memo(("scope", "P1", "vocData", False), ([2],), lambda: "voc")
            DatasetIo._forget("P1::dependencyData")
            self.assertEqual([out for _, out in DatasetIo._MEMO.values()], ["voc"])
        finally:
            sys.path.remove(str(ROOT))
            for m in [m for m in sys.modules if m == "server" or m.startswith("server.")]:
                sys.modules.pop(m, None)


class LoggerTest(unittest.TestCase):
    """서버 로그: 날짜 파일 · 크기 나눔(_2) · 보관 기간 정리 · 수준 · 접속 로그 따로 · 오류 원인 전체는 파일에만"""

    def test_logger_files(self):
        tmp = Path(tempfile.mkdtemp(prefix="axpmys_log_"))
        sys.path.insert(0, str(ROOT))
        try:
            from server import logger, settings
            settings.LOG_DIR, settings.LOG_SILENT_MODE = tmp, True
            settings.APP_CONFIG.update({"log_max_mb": "0", "log_keep_days": "30", "log_level": "INFO", "access_log": "1"})
            (tmp / "server_20000101.log").write_text("old")
            (tmp / "access_20000101_2.log").write_text("old")
            (tmp / "notes.txt").write_text("keep")
            self.assertEqual(logger.cleanup(), 2)
            self.assertTrue((tmp / "notes.txt").exists())
            logger.write_server_log("[INFO] hello")
            logger.write_server_log("[NET] dropped")                       # DEBUG — INFO 에서는 남지 않음
            logger.write_server_log("[ERROR] boom", detail="Traceback\n  line 1\nValueError: x")
            logger.write_access_log("127.0.0.1 GET /api/db/ping 200")
            logger.close_all()
            srv = sorted(tmp.glob("server_*.log"))
            acc = sorted(tmp.glob("access_*.log"))
            self.assertEqual((len(srv), len(acc)), (1, 1))
            text = srv[0].read_text(encoding="utf-8")
            self.assertRegex(text, r"\] INFO  hello\n")                       # 줄마다 수준 (같은 머리말은 한 번만)
            self.assertNotIn("dropped", text)
            self.assertIn("    ValueError: x", text)
            self.assertNotIn("GET /api", text)
            self.assertIn("GET /api/db/ping", acc[0].read_text(encoding="utf-8"))
            # 크기 나눔: 1MB 한도를 넘으면 같은 날 _2
            settings.APP_CONFIG["log_max_mb"] = "1"
            srv[0].write_text("x" * (1024 * 1024 + 10))
            logger.write_server_log("[INFO] after limit")
            logger.close_all()
            parts = sorted(p.name for p in tmp.glob("server_*.log"))
            self.assertEqual(len(parts), 2, parts)
            self.assertTrue(parts[1].endswith("_2.log"), parts)
            self.assertEqual(logger.level_of("[SECURITY WARNING] x"), "WARN")
            self.assertEqual(logger.level_of("[TLS] x"), "WARN")
            # 부르는 곳이 정한 수준이 머리말보다 먼저: [log] level=WARN 이어도 백업 실패(ERROR)는 남고, 정상 기록(INFO)은 빠짐
            settings.APP_CONFIG.update({"log_max_mb": "0", "log_level": "WARN"})
            logger.write_server_log("[BACKUP] auto backup failed: disk", level="ERROR")
            logger.write_server_log("[SECURITY] Upgraded 1 password record(s)", level="INFO")
            logger.close_all()
            text = "".join(p.read_text(encoding="utf-8") for p in tmp.glob("server_*.log"))
            self.assertIn("ERROR [BACKUP] auto backup failed", text)
            self.assertNotIn("Upgraded", text)
            # 관리 프로그램이 읽는 규칙 (admin_shared — 예전 모양 줄도)
            from server import admin_shared as sh
            self.assertEqual([sh.line_level("[2026-01-01 00:00:00] WARN  [AUTH] Login failed: x"), sh.line_level("[2026-01-01 00:00:00] [ERROR] old"),
                              sh.line_level("[2026-01-01 00:00:00] [AUDIT] write failed (x)"), sh.line_level("[2026-01-01 00:00:00] [START] up")], ["WARN", "ERROR", "ERROR", "INFO"])
            self.assertEqual([sh.file_key("server_20261229_2.log"), sh.file_key("server_old.log")], [("server", "20261229", 2), None])
        finally:
            sys.path.remove(str(ROOT))
            for m in [m for m in sys.modules if m == "server" or m.startswith("server.")]:
                sys.modules.pop(m, None)
            shutil.rmtree(tmp, ignore_errors=True)


class StartupTest(unittest.TestCase):
    """서버 시작 · 끝: 쓰고 있는 포트면 이유 한 줄로 끝남(DB 를 만들지 않음) · 중지 신호 파일 · 종료 신호는 기록을 남기고 끝남"""

    def _run(self, tmp, port):
        return subprocess.Popen([sys.executable, "wbs_db_server.py", "--port", str(port), "--host", "127.0.0.1", "--silent"],
                                cwd=tmp, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8")

    def _log(self, tmp):
        return "".join(p.read_text(encoding="utf-8") for p in (tmp / "logs").glob("server_*.log"))

    def _wait_up(self, port):
        for _ in range(50):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/api/db/ping", timeout=1)
                return True
            except Exception:
                time.sleep(0.2)
        return False

    def test_port_in_use_stop_file_and_signal(self):
        tmp = Path(tempfile.mkdtemp(prefix="axpmys_start_"))
        blocker = socket.socket()
        try:
            copy_program(tmp)
            blocker.bind(("127.0.0.1", 0))
            blocker.listen(1)
            port = blocker.getsockname()[1]
            p = self._run(tmp, port)
            out, _ = p.communicate(timeout=30)
            self.assertEqual(p.returncode, 2, out)
            self.assertIn("already in use", out)
            self.assertNotIn("Traceback", out)
            self.assertRegex(self._log(tmp), r"ERROR Port \d+ is already in use")
            self.assertFalse((tmp / "data" / "wbs_enterprise.db").exists(), "the port is taken first, before the DB is made")
            blocker.close()
            port = free_port()
            p = self._run(tmp, port)
            self.assertTrue(self._wait_up(port))
            (tmp / "data" / "server.stop").write_text("stop")
            p.communicate(timeout=20)
            self.assertEqual(p.returncode, 0)
            self.assertIn("[SHUTDOWN] Stop requested by the admin console.", self._log(tmp))
            self.assertFalse((tmp / "data" / "server.stop").exists())
            self.assertIn("still on the initial password 1234: admin", self._log(tmp))
            if os.name != "nt":
                p = self._run(tmp, port)
                self.assertTrue(self._wait_up(port))
                p.terminate()
                p.communicate(timeout=20)
                self.assertIn("[SHUTDOWN] Server stopped by signal SIGTERM.", self._log(tmp))
        finally:
            blocker.close()
            shutil.rmtree(tmp, ignore_errors=True)


class StopSignalTest(unittest.TestCase):
    """종료 신호가 요청을 받는 바로 그 순간에 와도 서버가 꺼짐 (신호 자리에서 던진 예외를 표준 서버 코드가 삼켜 꺼지지 않던 결함)"""

    @unittest.skipIf(os.name == "nt", "SIGTERM")
    def test_signal_while_a_request_is_being_accepted(self):
        import threading
        from server import main
        logs, was_log, was_sig = [], main.write_server_log, signal.getsignal(signal.SIGTERM)

        class Srv(main.WbsServer):
            def verify_request(self, request, client_address):   # 표준 서버가 예외를 삼키는 자리
                os.kill(os.getpid(), signal.SIGTERM)
                return False
        srv = Srv(("127.0.0.1", 0), main.WbsHttpHandler)
        guard = threading.Timer(10, srv.shutdown)   # 고장 나면 여기서 끝나고 까닭이 비어 실패
        try:
            main.write_server_log = lambda msg, **kw: logs.append(msg)
            main._stop_on_signal(srv)
            guard.start()
            socket.create_connection(srv.server_address, timeout=5).close()
            t = time.time()
            main._serve(srv)
            self.assertLess(time.time() - t, 8)
            self.assertIn("[SHUTDOWN] Server stopped by signal SIGTERM.", logs)
        finally:
            guard.cancel()
            main.write_server_log = was_log
            signal.signal(signal.SIGTERM, was_sig)
            for m in [m for m in sys.modules if m == "server" or m.startswith("server.")]:   # 다른 시험은 자기 복사본의 모듈을 다시 읽음
                sys.modules.pop(m, None)


class ProgramFilesTest(unittest.TestCase):
    """배치 파일은 CRLF (LF 면 cmd 가 레이블 · goto 를 잘못 읽음), run_server.bat 이 읽는 app.ini 이름은 한 번만"""

    def test_batch_files(self):
        bats = sorted(ROOT.rglob("*.bat"))
        self.assertTrue(bats)
        for b in bats:
            data = b.read_bytes()
            self.assertNotRegex(data, rb"(?<!\r)\n", f"{b.name} has LF-only lines")
        keys = [l.split("=", 1)[0].strip() for l in (ROOT / "conf" / "app.ini").read_text(encoding="utf-8").splitlines() if "=" in l and not l.lstrip().startswith(";")]
        for k in ("product_name", "edition_name", "version", "port"):
            self.assertLessEqual(keys.count(k), 1, f"app.ini has '{k}' more than once - run_server.bat reads keys without sections")


    def test_package_leaves_out_tool_leftovers(self):
        """배포 zip 에 개발 도구가 남긴 폴더(.mypy_cache · .ruff_cache · .vscode …)가 들어가지 않음"""
        sys.path.insert(0, str(ROOT / "tools"))
        made = [ROOT / ".some_cache" / "x.txt", ROOT / "server" / ".some_cache" / "x.txt"]
        try:
            import make_release
            for p in made:
                p.parent.mkdir(exist_ok=True)
                p.write_text("x", encoding="utf-8")
            names = [rel.as_posix() for _, rel in make_release.iter_files()]
        finally:
            sys.path.remove(str(ROOT / "tools"))
            for p in made:
                shutil.rmtree(p.parent, ignore_errors=True)
        self.assertIn("server/handler.py", names)
        self.assertEqual([n for n in names if n.startswith(".") or "/." in n or "__pycache__" in n], [])


if __name__ == "__main__":
    # JS · Python 규칙 두 벌의 공통 시험 사례도 함께 (tools/tests/test_shared_rules.py)
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from test_shared_rules import SharedRulesTest  # noqa: E402,F401
    unittest.main(verbosity=2)

# -*- coding: utf-8 -*-
"""대형 프로젝트 서버 부하 측정 (PLAN_large_project.md P5)

  python tools/perf/server_load.py <대형 시험 JSON> [--readers 150] [--writers 30]

  - 이 폴더(조립한 Workgroup)의 서버를 임시 폴더에 복사해 대형 자료로 띄움 (실제 data/ 는 건드리지 않음)
  - 측정: 서버 첫 기동(자료 적재) · 로그인 자료(관리자 · PL · 멤버) 크기와 시간 · 주간보고 본문 한 주 ·
    저장(서브시스템 하나 WBS · 주간보고 한 건) · 동시 사용(조회 N명 + 저장 M명이 한꺼번에)
  - 결과는 표로 출력 (시간은 ms, 크기는 KB)
"""
import json
import shutil
import socket
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SALT = "WBS_OFFLINE_SECURITY_SALT_2026"   # 화면 core/pwd-hash.js 와 같은 값
sys.path.insert(0, str(ROOT))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def h(pwd):
    """화면이 보내는 1차 해시 (core/pwd-hash.js 와 같은 소금)"""
    import hashlib
    return hashlib.sha256((pwd + SALT).encode("utf-8")).hexdigest()


class Client:
    def __init__(self, base):
        self.base = base

    def call(self, path, body=None, token=None, timeout=300):
        headers = {"Content-Type": "application/json", "Accept-Encoding": "gzip"}
        if token:
            headers["Authorization"] = "Bearer " + token
        req = urllib.request.Request(self.base + path, data=json.dumps(body or {}).encode(), headers=headers, method="POST")
        t0 = time.perf_counter()
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read()
                wire = len(raw)
                if r.headers.get("Content-Encoding") == "gzip":
                    import gzip
                    raw = gzip.decompress(raw)
                return r.status, json.loads(raw), (time.perf_counter() - t0) * 1000, wire, len(raw)
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}"), (time.perf_counter() - t0) * 1000, 0, 0


def main():
    args = sys.argv[1:]
    src = Path(args[0])
    readers = int(args[args.index("--readers") + 1]) if "--readers" in args else 150
    writers = int(args[args.index("--writers") + 1]) if "--writers" in args else 30
    payload = json.loads(src.read_text(encoding="utf-8"))
    data = dict(payload.get("data") or payload)
    users = payload.get("users") or data.get("projectUsers") or []
    data["projectUsers"] = [dict(u, pwdHash="") for u in users if str(u.get("empNo")).lower() != "admin"]

    tmp = Path(tempfile.mkdtemp(prefix="pmhub_load_"))
    shutil.copy(ROOT / "wbs_db_server.py", tmp / "wbs_db_server.py")
    for d in ("conf", "server", "webapp"):
        shutil.copytree(ROOT / d, tmp / d, ignore=shutil.ignore_patterns("__pycache__"))
    ini = tmp / "conf" / "app.ini"
    ini.write_text("\n".join("lock_mode=off" if l.startswith("lock_mode=") else l for l in ini.read_text(encoding="utf-8").split("\n")), encoding="utf-8")
    (tmp / "data").mkdir()
    (tmp / "data" / "initial_data.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    c = Client(base)
    t0 = time.perf_counter()
    proc = subprocess.Popen([sys.executable, "wbs_db_server.py", "--port", str(port), "--host", "127.0.0.1", "--silent"], cwd=tmp,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    rows = []
    try:
        for _ in range(600):
            try:
                urllib.request.urlopen(base + "/api/db/ping", timeout=1)
                break
            except Exception:
                time.sleep(0.1)
        rows.append(("server first start (load initial data into DB)", (time.perf_counter() - t0) * 1000, ""))
        db = tmp / "data"
        size_mb = sum(f.stat().st_size for f in db.rglob("*.db*")) / 1048576
        rows.append(("DB file size", None, f"{size_mb:.1f} MB"))

        tokens = {}

        def ready(emp):
            s, d, *_ = c.call("/api/auth/login", {"empNo": emp, "pwdHash": h("1234"), "loginProject": "DEFAULT"})
            if s != 200:
                raise RuntimeError(f"login {emp}: {s} {d}")
            if d["user"].get("mustChangePassword"):
                new = "Load" + emp.replace("_", "") + "2028!"
                c.call("/api/auth/change-password", {"empNo": emp, "oldHash": h("1234"), "newHash": h(new)})
                s, d, *_ = c.call("/api/auth/login", {"empNo": emp, "pwdHash": h(new), "loginProject": "DEFAULT"})
            tokens[emp] = d["token"]
            return d["token"]

        admin = ready("admin")
        lead = next(u for u in users if u.get("role") == "LEAD" and str(u.get("subsystem")).endswith("2"))
        member = next(u for u in users if u.get("role") == "MEMBER" and u.get("subsystem") == lead["subsystem"])
        ready(lead["empNo"]), ready(member["empNo"])

        def measure(label, path, body, tok, n=3):
            times, wire, size, last = [], 0, 0, None
            for _ in range(n):
                s, d, ms, wire, size = c.call(path, body, tok)
                times.append(ms)
                last = d
            rows.append((label, statistics.median(times), f"{size / 1024:,.0f} KB (sent {wire / 1024:,.0f} KB gzip)"))
            return last

        full = measure("login data — admin (all, weekly/meeting heads only)", "/api/db/load", {"keys": None}, admin)
        measure("login data — PL (own subsystem + common)", "/api/db/load", {"keys": None}, tokens[lead["empNo"]])
        measure("login data — member", "/api/db/load", {"keys": None}, tokens[member["empNo"]])
        measure("admin load with all bodies (old way, full=true)", "/api/db/load", {"keys": None, "full": True}, admin, n=1)
        reps = full["data"].get("weeklyReportsData") or []
        wk = max((r.get("weekNo") or 0) for r in reps) if reps else 0
        ids = [r["id"] for r in reps if r.get("weekNo") == wk - 1]
        measure(f"weekly report bodies — one week ({len(ids)} reports)", "/api/db/body", {"key": "weeklyReportsData", "ids": ids}, admin)
        revs = full["revs"]

        # 저장: PL 이 자기 서브시스템 WBS 한 묶음 (Task 하나 실적 변경)
        sysc = lead["subsystem"]
        wbs_part = [t for t in full["data"]["wbsData"] if t.get("system") == sysc and not t.get("_ref")]

        def save_wbs(tok, part, rev):
            leaf = next(t for t in part if t.get("isLeaf"))
            leaf["aProg"] = min(100, float(leaf.get("aProg") or 0) + 1)
            return c.call("/api/db/save", {"changes": {"wbsData": {"parts": {sysc: part}, "base": {sysc: rev}}}}, tok)

        s, d, ms, *_ = save_wbs(admin, wbs_part, revs["wbsData"][sysc]["rev"])
        rows.append((f"save — one subsystem WBS ({len(wbs_part)} rows)", ms, f"status {s}"))
        # 저장: 주간보고 한 건 (작성 완료 스냅샷 포함)
        s1, d1, *_ = c.call("/api/db/load", {"keys": ["weeklyReportsData"], "full": True}, admin)
        one = next((r for r in d1["data"]["weeklyReportsData"] if r.get("snapshot")), None)
        if one:
            pk = next(iter(k for k in d1["revs"]["weeklyReportsData"] if k == one["id"]), one["id"])
            one["issuesNotes"] = (one.get("issuesNotes") or "") + " ."
            s, d, ms, *_ = c.call("/api/db/save", {"changes": {"weeklyReportsData": {"parts": {pk: one}, "base": {pk: d1["revs"]["weeklyReportsData"][pk]["rev"]}}}}, admin)
            rows.append((f"save — one weekly report ({len(json.dumps(one)) / 1024:,.0f} KB)", ms, f"status {s}"))

        # 동시 사용: 조회 readers 명이 로그인 자료를 받는 동안 writers 명이 저장
        leads = [u for u in users if u.get("role") == "LEAD"]
        for u in leads[:writers]:
            if u["empNo"] not in tokens:
                ready(u["empNo"])
        reader_users = [u for u in users if u.get("role") in ("MEMBER", "VIEWER", "PMO")][:readers]
        for u in reader_users:
            if u["empNo"] not in tokens:
                ready(u["empNo"])
        s, fresh, *_ = c.call("/api/db/load", {"keys": ["wbsData"]}, admin)
        res = {"read": [], "write": [], "err": 0, "reset": 0}
        lock = threading.Lock()
        start = threading.Event()

        def guard(fn):
            def run(u):
                try:
                    fn(u)
                except Exception:   # 연결이 끊김 (서버 대기열이 넘침 등)
                    with lock:
                        res["reset"] += 1
            return run

        @guard
        def reader(u):
            start.wait()
            st, _, ms, *_ = c.call("/api/db/load", {"keys": None}, tokens[u["empNo"]])
            with lock:
                res["read"].append(ms)
                res["err"] += st != 200

        @guard
        def writer(u):
            start.wait()
            sc = u["subsystem"]
            part = [t for t in fresh["data"]["wbsData"] if t.get("system") == sc]
            if not part or sc not in fresh["revs"]["wbsData"]:
                return
            leaf = next((t for t in part if t.get("isLeaf")), part[-1])
            leaf["aProg"] = min(100, float(leaf.get("aProg") or 0) + 1)
            st, _, ms, *_ = c.call("/api/db/save", {"changes": {"wbsData": {"parts": {sc: part}, "base": {sc: fresh["revs"]["wbsData"][sc]["rev"]}}}}, tokens[u["empNo"]])
            with lock:
                res["write"].append(ms)
                res["err"] += st != 200

        th = [threading.Thread(target=reader, args=(u,)) for u in reader_users] + [threading.Thread(target=writer, args=(u,)) for u in leads[:writers]]
        for t in th:
            t.start()
        t1 = time.perf_counter()
        start.set()
        for t in th:
            t.join()
        wall = (time.perf_counter() - t1) * 1000

        def pct(a, p):
            a = sorted(a)
            return a[min(len(a) - 1, int(len(a) * p))] if a else 0
        rows.append((f"concurrent — {len(res['read'])} readers: median / 95% / max", statistics.median(res["read"]) if res["read"] else 0,
                     f"{pct(res['read'], .95):,.0f} / {max(res['read'] or [0]):,.0f} ms"))
        rows.append((f"concurrent — {len(res['write'])} savers: median / 95% / max", statistics.median(res["write"]) if res["write"] else 0,
                     f"{pct(res['write'], .95):,.0f} / {max(res['write'] or [0]):,.0f} ms"))
        rows.append(("concurrent — all done (wall clock), errors", wall, f"errors {res['err']} · connections reset {res['reset']}"))
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\nServer load — {src.name}")
    for label, ms, note in rows:
        print(f"  {label:<62} {'' if ms is None else f'{ms:>9,.0f} ms'}  {note}")


if __name__ == "__main__":
    main()

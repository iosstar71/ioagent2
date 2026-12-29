# -*- coding: utf-8 -*-
"""
관리 프로그램 시험 — 실제 서버를 띄워 모든 화면 · cmd 명령 · 서버 기능을 한 번씩 부름.

자료가 바뀌므로 소스 폴더가 아니라 조립한 시험 폴더에서 돌립니다:
    python tools/edition.py assemble workgroup <시험 폴더>
    cd <시험 폴더>/admin_console
    python -m unittest tests.test_admin_console -v
"""
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

CONSOLE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(CONSOLE_DIR))

import config  # noqa: E402
from services import log_files, server_process  # noqa: E402
from services.ini_file import read_ini, read_ini_values, write_ini_values  # noqa: E402
from services.server_api import ServerApi, ServerApiError, browser_password_hash  # noqa: E402

ADMIN_ID = "admin"
TEST_PASSWORD = "Admin-Test-2026"
VIEW_FILES = ["status_view", "settings_view", "log_view", "users_view", "backup_view", "audit_view"]


class IniFileTest(unittest.TestCase):
    def test_write_keeps_comments_and_adds_missing_key(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "app.ini"
            shutil.copy(config.APP_INI_PATH, path)
            before = path.read_text(encoding="utf-8")
            changed = write_ini_values(path, {("server", "port"): "9099", ("server", "new_key"): "x"})
            after = path.read_text(encoding="utf-8")
            self.assertEqual(set(changed), {("server", "port"), ("server", "new_key")})
            self.assertEqual(read_ini_values(path)[("server", "port")], "9099")
            self.assertEqual(read_ini_values(path)[("server", "new_key")], "x")
            self.assertEqual(before.count(";"), after.count(";"), "comment lines must stay")
            db_file = next(s for sec in read_ini(path) for s in sec.settings if s.key == "db_file")
            self.assertIn("SQLite", db_file.description, "description comes from the ; lines above")


class ServerTest(unittest.TestCase):
    """서버 시작 → 관리자 암호 바꾸기 → 로그인 → 기능 → 화면 → 서버 중지 (순서대로)"""

    @classmethod
    def setUpClass(cls):
        cls.api = ServerApi()
        message = server_process.start_server(cls.api)
        if not cls.api.ping():
            raise RuntimeError("server did not start: " + message)
        try:   # 새 서버의 관리자는 초기 암호 → 시험용 암호로
            cls.api.call("/api/auth/change-password", {"empNo": ADMIN_ID, "oldHash": browser_password_hash("1234"),
                                                       "newHash": browser_password_hash(TEST_PASSWORD)})
        except ServerApiError:
            pass   # 이미 바뀐 경우
        cls.api.login(ADMIN_ID, TEST_PASSWORD)

    @classmethod
    def tearDownClass(cls):
        begin = time.time()
        message = server_process.stop_server(cls.api)
        print(message)
        assert time.time() - begin < 4, "a stopped server must be noticed at once (no finished process left behind)"
        assert message == "서버를 멈췄습니다.", "the server stops itself on the stop file (forced kill leaves no log line)"
        assert "[SHUTDOWN] Stop requested by the admin console." in log_files.list_log_files()[0].read_text(encoding="utf-8")

    def test_1_status(self):
        status = server_process.get_status(self.api)
        self.assertTrue(status.is_responding)
        self.assertTrue(status.started_by_console)
        self.assertTrue(status.version.endswith(read_ini_values(config.APP_INI_PATH)[("app", "version")]))

    def test_2_login_rules(self):
        other = ServerApi()
        with self.assertRaises(ServerApiError):
            other.login(ADMIN_ID, "wrong-password")
        with self.assertRaises(ServerApiError) as caught:
            other.login("admin2", "1234")   # 초기 암호 계정은 웹에서 먼저 바꾸게
        self.assertIn("암호", caught.exception.message)

    def test_2b_ignores_pc_proxy_setting(self):
        import os
        saved = {k: os.environ.get(k) for k in ("HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy")}
        os.environ.update({"HTTP_PROXY": "http://127.0.0.1:9", "http_proxy": "http://127.0.0.1:9", "NO_PROXY": "", "no_proxy": ""})
        try:
            self.assertTrue(ServerApi().ping(), "requests to this PC must not go through the PC proxy")
        finally:
            for key, value in saved.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value

    def test_3_users(self):
        projects = self.api.list_users()["projects"]
        roles = {projects[0]["id"]: {"role": "LEAD"}} if projects else {}
        self.api.save_user({"empNo": "console_test", "name": "시험", "dept": "QA", "sysAdmin": False, "projectRoles": roles}, is_new=True)
        users = {u["empNo"]: u for u in self.api.list_users()["users"]}
        self.assertIn("console_test", users)
        self.api.save_user(dict(users["console_test"], name="시험2"), is_new=False, reset_password=True)
        self.assertEqual({u["empNo"]: u for u in self.api.list_users()["users"]}["console_test"]["name"], "시험2")
        self.api.delete_user("console_test")
        self.assertNotIn("console_test", {u["empNo"] for u in self.api.list_users()["users"]})

    def test_4_backup(self):
        name = self.api.create_backup(with_files=False)["name"]
        self.assertIn(name, [b["name"] for b in self.api.list_backups()["backups"]])
        self.assertGreater(len(self.api.download_backup(name)), 100)
        self.api.save_auto_backup(enabled=False, with_files=False, every_hours=24, keep_count=7)
        self.assertEqual(self.api.list_backups()["auto"]["keep"], 7)
        self.api.delete_backup(name)
        self.assertNotIn(name, [b["name"] for b in self.api.list_backups()["backups"]])

    def test_5_audit(self):
        self.assertTrue(self.api.audit_log()["rows"])

    def test_6_log_file(self):
        files = log_files.list_log_files()
        self.assertTrue(files, "server started with --silent writes logs/server_YYYYMMDD.log")
        self.assertTrue(log_files.read_last_lines(files[0], 50))
        # 이름 규칙에 맞지 않는 파일은 목록에서 뺌 (예전에는 목록을 만들다 멈춤) · 수준으로 거르기 · 끝에서부터 읽기
        stray = log_files.log_folder() / "server_old.log"
        stray.write_text("x")
        try:
            self.assertNotIn(stray, log_files.list_log_files())
        finally:
            stray.unlink()
        sample = log_files.log_folder() / "access_20000101_3.log"
        sample.write_text("".join(f"[2000-01-01 00:00:{i:02d}] {'WARN ' if i % 3 == 0 else 'INFO '} line {i}\n" for i in range(30)), encoding="utf-8")
        try:
            self.assertEqual(log_files.read_last_lines(sample, 2), ["[2000-01-01 00:00:28] INFO  line 28", "[2000-01-01 00:00:29] INFO  line 29"])
            self.assertEqual(len(log_files.read_last_lines(sample, 100, min_level="WARN")), 10)
            self.assertEqual(log_files.read_last_lines(sample, 1, problems_only=True), ["[2000-01-01 00:00:27] WARN  line 27"])
        finally:
            sample.unlink()
        import admin_cli
        self.assertEqual((admin_cli.text_width("멤버 ID"), admin_cli.pad("가", 4)), (7, "가  "))

    def test_6b_command_line(self):
        def run(*arguments):
            result = subprocess.run([sys.executable, str(CONSOLE_DIR / "admin_cli.py"), *arguments], cwd=CONSOLE_DIR,
                                    capture_output=True, text=True, encoding="utf-8", timeout=60)
            self.assertEqual(result.returncode, 0, result.stderr)
            return result.stdout
        self.assertIn("켜짐", run("status"))
        self.assertIn("[server]", run("settings"))
        self.assertIn("admin2", run("users", "--password", TEST_PASSWORD))
        self.assertIn("백업했습니다", run("backup", "--create", "--password", TEST_PASSWORD))
        self.assertTrue(run("logs", "--lines", "5"))

    def test_7_every_screen_draws_without_error(self):
        try:
            from streamlit.testing.v1 import AppTest
        except ImportError:
            self.skipTest("streamlit not installed (screen version only)")
        for view in VIEW_FILES:
            with self.subTest(view=view):
                script = f"import sys; sys.path.insert(0, {str(CONSOLE_DIR)!r})\nfrom views import {view}\n{view}.render()\n"
                app = AppTest.from_string(script, default_timeout=30)
                app.session_state["server_api"] = self.api
                app.run()
                self.assertFalse(app.exception, f"{view}: {[e.value for e in app.exception]}")
                self.assertFalse(app.error, f"{view}: {[e.value for e in app.error]}")
        # 서버가 답하지 않으면 로그인 칸 대신 안내 + [서버 시작]
        app = AppTest.from_string(f"import sys; sys.path.insert(0, {str(CONSOLE_DIR)!r})\nfrom views import users_view\nusers_view.render()\n", default_timeout=30)
        app.session_state["server_api"] = ServerApi("http://127.0.0.1:9")
        app.run()
        self.assertFalse(app.exception)
        self.assertTrue(app.warning and "서버" in app.warning[0].value)
        self.assertIn("서버 시작", [b.label for b in app.button])


if __name__ == "__main__":
    unittest.main(verbosity=2)

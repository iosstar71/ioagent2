#!/usr/bin/env python3
"""자료형 검사 (개발 때만 — 배포본에 안 들어감): 화면 소스 전체(두 판, jsconfig.json)를 TypeScript 로 검사, 오류가 하나라도 있으면 실패.
없는 함수 · 칸을 부르는 줄 · 맞지 않는 값 · 같은 이름을 두 번 적은 것 · 실행되지 않는 줄 · 쓰지 않는 지역 이름을 찾음
 (눌러 봐야 드러나는 오류 — 함수를 지우거나 옮기고 부르는 곳을 남긴 경우).

  python tools/check_types.py
정의는 types/types.js (자료 칸 = docs/DATA_MODEL.md) · types/globals.d.ts (브라우저 쪽 이름). 전역 이름은 소스에서 바로 읽으므로 따로 적지 않는다.
서버 · 관리 프로그램(Python)은 mypy 로 같은 검사 (개발 때만 — pip install mypy, 없으면 [SKIP]).
TypeScript 를 받을 수 없는 곳(인터넷 없음)에서는 건너뛰고 [SKIP] 을 알림. Console output is English (shared tool rule).
"""
import importlib.util
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NPX = shutil.which("npx")


def tsc(*args):
    return subprocess.run([NPX, "-y", "-p", "typescript@5.6.3", "tsc", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")


PY = {"server": ROOT / "workgroup", "admin_cli.py": ROOT / "workgroup" / "admin_console"}


def check_python():
    """서버 · 관리 프로그램의 자료형 → 틀린 줄 목록 (mypy 가 없으면 None). Windows 에서 도는 프로그램이라 그 기준으로"""
    if importlib.util.find_spec("mypy") is None:
        return None
    left = []
    with tempfile.TemporaryDirectory() as tmp:
        for what, folder in PY.items():
            if (folder / what).exists():
                r = subprocess.run([sys.executable, "-m", "mypy", what, "--platform", "win32", "--python-version", "3.10", "--disallow-untyped-defs",
                                    "--no-error-summary", "--cache-dir", tmp], cwd=folder, capture_output=True, text=True, encoding="utf-8")
                left += [x for x in (r.stdout + r.stderr).splitlines() if x.strip()]
    return left


if __name__ == "__main__":
    wrong = check_python()
    if wrong:
        print("\n".join(wrong))
        print(f"[FAIL] server types: {len(wrong)} line(s)")
        sys.exit(1)
    print("[SKIP] server types: mypy is not installed (pip install mypy)" if wrong is None else "[OK] server types: 0 errors")
    if not NPX or tsc("--version").returncode:
        print("[SKIP] types: TypeScript is not available here (needs Node and the npm registry)")
        sys.exit(0)
    r = tsc("-p", "jsconfig.json", "--pretty", "false")
    if r.returncode:
        print(r.stdout + r.stderr)
        print(f"[FAIL] types: {r.stdout.count('error TS')} error(s) - fix the code, or types/ when a field changed")
        sys.exit(1)
    print("[OK] types: 0 errors in the whole screen source (both editions)")

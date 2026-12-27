#!/usr/bin/env python3
"""자료형 검사 (개발 때만 — 배포본에 안 들어감): jsconfig.json 의 파일을 TypeScript 로 검사, 오류가 하나라도 있으면 실패.

  python tools/check_types.py
정의는 types/types.js (자료 칸 = docs/DATA_MODEL.md) · types/globals.d.ts (전역 이름). 칸 · 전역 이름을 바꾸면 여기도 함께 고친다.
TypeScript 를 받을 수 없는 곳(인터넷 없음)에서는 건너뛰고 [SKIP] 을 알림. Console output is English (shared tool rule).
"""
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NPX = shutil.which("npx")


def tsc(*args):
    return subprocess.run([NPX, "-y", "-p", "typescript@5.6.3", "tsc", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")


if __name__ == "__main__":
    if not NPX or tsc("--version").returncode:
        print("[SKIP] types: TypeScript is not available here (needs Node and the npm registry)")
        sys.exit(0)
    r = tsc("-p", "jsconfig.json", "--pretty", "false")
    if r.returncode:
        print(r.stdout + r.stderr)
        print(f"[FAIL] types: {r.stdout.count('error TS')} error(s) - fix the code, or types/ when a field or a global name changed")
        sys.exit(1)
    print("[OK] types: 0 errors")

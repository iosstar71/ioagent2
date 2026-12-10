# -*- coding: utf-8 -*-
"""Fake `claude` CLI for the AI server tests: writes what it was given (args, cwd, env, stdin) to $ANTHROPIC_FAKE_PIDFILE.json.
   stdin containing NOLOGIN -> CLI auth error, FAIL -> exit 1, SLEEP -> start a child process, write both pids to $ANTHROPIC_FAKE_PIDFILE, wait."""
import json
import os
import subprocess
import sys
import time

# ANTHROPIC_FAKE_OLD=1: 예전 버전처럼 --restricted · --tools · --system-prompt-file · --bare 를 모름 (주면 unknown option 오류)
OLD = os.environ.get("ANTHROPIC_FAKE_OLD") == "1"
NEW_ONLY = ["--restricted", "--tools", "--system-prompt-file", "--bare", "--strict-mcp-config", "--no-session-persistence", "--max-budget-usd"]
if "--version" in sys.argv:
    print("1.0.0 (Fake Claude old)" if OLD else "9.9.9 (Fake Claude)")
    sys.exit(0)
if "--help" in sys.argv:
    print("Options:\n  -p, --print\n  --output-format <format>\n  --model <model>\n  --system-prompt <prompt>\n  --disallowedTools <tools...>")
    if not OLD:
        print("\n".join("  " + o for o in NEW_ONLY))
    sys.exit(0)
if OLD:
    for o in NEW_ONLY:
        if o in sys.argv:
            sys.stderr.write(f"error: unknown option '{o}'\n")
            sys.exit(1)
stdin = sys.stdin.read()
if "NOLOGIN" in stdin:
    print(json.dumps({"type": "result", "is_error": True, "result": "Not logged in · Please run /login"}))
    sys.exit(1)
if "FAIL" in stdin:
    sys.stderr.write("fake failure for test\n")
    sys.exit(1)
if "SLEEP" in stdin:
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
    with open(os.environ["ANTHROPIC_FAKE_PIDFILE"], "w") as f:
        f.write(f"{os.getpid()} {child.pid}")
    time.sleep(60)
system = ""
if "--system-prompt-file" in sys.argv:
    with open(sys.argv[sys.argv.index("--system-prompt-file") + 1], encoding="utf-8") as f:
        system = f.read()
info = {"args": sys.argv[1:], "cwd": os.getcwd(), "files": sorted(os.listdir(".")), "env": sorted(os.environ), "stdin": stdin, "system": system}
# written to a file: the server turns aliases (M01 …) in the reply back into names, so the reply cannot show what was sent
with open(os.environ["ANTHROPIC_FAKE_PIDFILE"] + ".json", "w", encoding="utf-8") as f:
    json.dump(info, f, ensure_ascii=False)
print(json.dumps({"type": "result", "is_error": False, "result": "fake answer for M01", "total_cost_usd": 0.0012,
                  "modelUsage": {"claude-haiku-fake": {}, "claude-fake-model": {}}}, ensure_ascii=False))

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Server change log gate: workgroup/server changed -> docs/SERVER_CHANGES.md must say what changed.

  python tools/check_server_log.py           fail when the server source differs from the last recorded one
  python tools/check_server_log.py --mark    record the current source (refused while the log itself is unchanged)

Comments, blank lines and formatting do not count (the syntax tree is compared). Run by check_structure.py.
"""
import ast
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SERVER = ROOT / "workgroup" / "server"
LOG = ROOT / "workgroup" / "docs" / "SERVER_CHANGES.md"
MARK = ROOT / "tools" / "server_log.json"


def _digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def _code(path):
    """Source without comments and docstrings."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        body = getattr(node, "body", None)
        if isinstance(body, list) and body and isinstance(body[0], ast.Expr) and isinstance(getattr(body[0], "value", None), ast.Constant) \
                and isinstance(body[0].value.value, str):
            node.body = body[1:] or [ast.Pass()]
    return ast.unparse(tree)


def current():
    return {"server": {p.name: _digest(_code(p)) for p in sorted(SERVER.glob("*.py"))}, "log": _digest(LOG.read_text(encoding="utf-8"))}


def changed(now, was):
    return sorted(f for f in set(now["server"]) | set(was["server"]) if now["server"].get(f) != was["server"].get(f))


def errors():
    if not SERVER.exists():
        return []
    was = json.loads(MARK.read_text(encoding="utf-8"))
    files = changed(current(), was)
    return [f"workgroup/server changed ({', '.join(files)}): write it in workgroup/docs/SERVER_CHANGES.md, then run tools/check_server_log.py --mark"] if files else []


def main():
    if "--mark" not in sys.argv:
        errs = errors()
        print("\n".join(errs) or "[OK] server change log")
        return 1 if errs else 0
    now = current()
    if MARK.exists():
        was = json.loads(MARK.read_text(encoding="utf-8"))
        if changed(now, was) and now["log"] == was["log"]:
            print("[FAIL] SERVER_CHANGES.md is unchanged - write what changed first")
            return 1
    MARK.write_text(json.dumps(now, indent=1) + "\n", encoding="utf-8")
    print("[OK] marked")
    return 0


if __name__ == "__main__":
    sys.exit(main())

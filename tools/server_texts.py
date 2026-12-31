#!/usr/bin/env python3
"""List the Korean messages the Workgroup server sends to the screen (used by tools/check_i18n.js).

Only what a user can read: AuthError(...) and bad_request(...) texts and "error" / "message" / "note" values of responses.
Holes of f-strings are printed as {}. Logs and audit rows are left out.
"""
import ast
import glob
import json
import os
import re
import sys

KO = re.compile("[가-힣]")


def text_of(n):
    if isinstance(n, ast.Constant) and isinstance(n.value, str):
        return [n.value]
    if isinstance(n, ast.JoinedStr):
        return ["".join(v.value if isinstance(v, ast.Constant) else "{}" for v in n.values)]
    if isinstance(n, ast.IfExp):
        return text_of(n.body) + text_of(n.orelse)
    return []


def texts(tree):
    for n in ast.walk(tree):
        if isinstance(n, ast.Call) and getattr(n.func, "attr", getattr(n.func, "id", "")) in ("AuthError", "bad_request"):
            for a in n.args:
                yield from ((n.lineno, t) for t in text_of(a))
        elif isinstance(n, ast.Dict):
            for k, v in zip(n.keys, n.values):
                if isinstance(k, ast.Constant) and k.value in ("error", "message", "note"):
                    yield from ((v.lineno, t) for t in text_of(v))
        elif isinstance(n, ast.Return) and n.value is not None:
            yield from ((n.lineno, t[6:]) for t in text_of(n.value) if t.startswith("BLOCK:"))


def main(folder):
    out = []
    for f in sorted(glob.glob(os.path.join(folder, "*.py"))):
        with open(f, encoding="utf-8") as fp:
            tree = ast.parse(fp.read())
        out += [{"file": f, "line": line, "text": t} for line, t in texts(tree) if KO.search(t)]
    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1])

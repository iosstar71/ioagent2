"""Structure ratchet: same kind of feature = same source structure, names and data fields (CLAUDE.md 1-1).

Checks
  1. Registered lists (static/js/core/lists.js LIST-JSON): object <Name>List with render(), table id <name>Table and
     tbody <name>TableBody present in the screen, rows drawn through VList.render in its file, standard field names.
  2. Rows built by hand (tbody.innerHTML = ...map(<tr>), innerHTML += <tr>, createElement("tr")) outside VList,
     counted per file — must not go up (documents · report previews · dialogs that are not lists stay in the count).
  3. Old field names / values that were replaced by the standard (targetDate, closedDate, assignee, "진행중" ...),
     counted per file — must not go up (Excel upload aliases that read old files are the only allowed uses).
Usage
  python tools/check_structure.py            check (counts that went down are written back as the new baseline)
  python tools/check_structure.py --report   print counts only
Console output is English only (shared tool rule).
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "static" / "js"
BASE = ROOT / "tools" / "structure_debt.json"
SKIP = {"i18n-en.js", "sample-snapshot.js", "initial-data.js", "vlist.js", "app-config.js", "report-viewer-template.js"}
STD_TITLE = {"name", "title"}
STD_OWNER = {"", "owner", "requester", "host"}
STD_DATES = {"regDate", "dueDate", "doneDate", "addedDate", "patchDate", "needDate", "promiseDate", "date"}
OLD_FIELDS = ["targetDate", "closedDate", "defectStatus", "defectJudge", "reproSteps", "vocType", "reqDate", "assignee", "remarks", "pDate", "aDate"]
OLD_RE = re.compile(r"(?<![A-Za-z0-9_$])(" + "|".join(OLD_FIELDS) + r")(?![A-Za-z0-9_$])|\"진행중\"")
ROW_RE = re.compile(r"\.innerHTML\s*=\s*[^;]*?\.map\([^;]*?<tr|\.innerHTML\s*\+=\s*`\s*<tr|createElement\(\"tr\"\)", re.S)


def shared_json(path, mark):
    s = path.read_text(encoding="utf-8")
    m = re.search(r"/\*" + mark + r"\*/([\s\S]*?)/\*" + mark + r"\*/", s)
    return json.loads(m.group(1))


def js_files():
    for p in sorted(JS.rglob("*.js")):
        if p.name not in SKIP:
            yield p


def counts():
    rows, old = {}, {}
    for p in js_files():
        s = p.read_text(encoding="utf-8")
        rel = str(p.relative_to(JS))
        n = len(ROW_RE.findall(s))
        if n: rows[rel] = n
        o = len(OLD_RE.findall(s))
        if o: old[rel] = o
    return {"rows": rows, "old": old}


def registry_errors():
    errs = []
    lists = shared_json(JS / "core" / "lists.js", "LIST-JSON")
    data = shared_json(JS / "core" / "datasets.js", "DATA-JSON")
    html = "".join(p.read_text(encoding="utf-8") for p in sorted((ROOT / "partials").glob("*.html")))
    for k, d in lists.items():
        f = JS / d["file"]
        if not f.exists():
            errs.append(f"{k}: file {d['file']} not found"); continue
        s = f.read_text(encoding="utf-8")
        if not d["obj"].endswith("List"): errs.append(f"{k}: object name {d['obj']} must end with List")
        if not re.search(r"(var|const|let)\s+" + d["obj"] + r"\s*=", s): errs.append(f"{k}: {d['obj']} is not defined in {d['file']}")
        if not re.search(d["obj"] + r"\.render\s*=|\brender\s*\(", s): errs.append(f"{k}: {d['obj']}.render missing")
        if "VList.render(" not in s: errs.append(f"{k}: rows are not drawn through VList.render in {d['file']}")
        if not d["table"].endswith("Table"): errs.append(f"{k}: table id {d['table']} must end with Table")
        body = d["table"] + "Body"
        for ident in (d["table"], body):
            if f'id="{ident}"' not in html and f'"{ident}"' not in s and f"id=\"{ident}\"" not in s:
                errs.append(f"{k}: element #{ident} not found in screen markup or {d['file']}")
        if d.get("data") and d["data"] not in data: errs.append(f"{k}: data {d['data']} not in datasets.js")
        if d.get("title") not in STD_TITLE: errs.append(f"{k}: title field {d.get('title')} is not a standard name {sorted(STD_TITLE)}")
        if d.get("owner", "") not in STD_OWNER: errs.append(f"{k}: owner field {d.get('owner')} is not a standard name")
        for x in d.get("dates", []):
            if x not in STD_DATES: errs.append(f"{k}: date field {x} is not a standard name")
    return errs


def main():
    cur = counts()
    errs = registry_errors()
    if "--report" in sys.argv:
        print(json.dumps(cur, indent=1, ensure_ascii=False)); [print("  -", e) for e in errs]; return 0
    base = json.loads(BASE.read_text(encoding="utf-8")) if BASE.exists() else None
    if base is None or "--init" in sys.argv:
        BASE.write_text(json.dumps(cur, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"[INIT] baseline written ({sum(cur['rows'].values())} hand-built row sites, {sum(cur['old'].values())} old names)")
        base = cur
    up, lower = [], False
    for kind in ("rows", "old"):
        for f, n in cur[kind].items():
            b = base.get(kind, {}).get(f, 0)
            if n > b: up.append(f"{kind} {f}: {b} -> {n}")
        for f, b in base.get(kind, {}).items():
            if cur[kind].get(f, 0) < b: lower = True
    if lower and not up:
        BASE.write_text(json.dumps(cur, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    for e in errs: print("  [LIST]", e)
    for u in up: print("  [UP]", u, "(use VList.render / standard field names)")
    if errs or up:
        print("[FAIL] structure check"); return 1
    print(f"[OK] structure: {len(shared_json(JS / 'core' / 'lists.js', 'LIST-JSON'))} lists on the common engine, hand-built row sites {sum(cur['rows'].values())}, old names {sum(cur['old'].values())}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Per-file maintenance debt + "touched files must get cleaner" gate.

Why: the rule "clean up a screen whenever you change it" (CLAUDE.md 1-2) was only text. The other two
checks (check_ui_debt / check_structure) only fail when a total goes UP, so a file could be changed
without any clean-up. This check counts debt PER FILE and, for every file changed in the working tree
(git diff against HEAD, or --base REV), the "touch" kinds must go down (or already be 0).

Kinds (lines containing "debt-ok" are not counted — put the reason after it):
  touch kinds (a changed file must reduce each one that is not 0):
    typeof    typeof X !== "undefined" / === "function" where X is loaded in both editions
              (engine files that the unit tests load without the app are exempt)
    inline    style="..." attributes (fixed values; values built with ${...} are not counted)
    hex       fixed #hex colours in JS / HTML
    oldcolor  old colour variable names (--bg-main --bg-card --border-color --text-main --text-muted --success
              --warning --danger --tint-info --tint-ok --tint-warn --chip-bg) -> standard names
    esc       HTML escaping re-implemented in a file (replace / typeof fallback) -> escapeHtml; short aliases are fine
    catch     catch blocks that neither report nor use the error (not only empty ones), outside screen-setting reads/writes (storage, focus, selection)
    status    status words compared directly (=== "완료" ...) -> Metrics.isDone / isDel / isProg / isHold / isReady

Usage:
  python tools/check_debt.py              check (baseline tools/debt_baseline.json; lower counts are written back)
  python tools/check_debt.py --base REV   touched files = git diff REV
  python tools/check_debt.py --report     per-area table (and docs/DEBT_STATUS.md)
  python tools/check_debt.py --init       write the current counts as the baseline
Console output is English only.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = ROOT / "tools" / "debt_baseline.json"
STATUS_MD = ROOT / "docs" / "DEBT_STATUS.md"
SKIP = {"i18n-en.js", "icons.js", "legal-text.js", "initial-data.js", "sample-snapshot.js", "app-config.js", "report-viewer-template.js"}
ENGINE = {"modules/wbs/metrics.js", "modules/wbs/phase-map.js", "modules/wbs/progress.js", "modules/wbs/baseline.js", "modules/wbs/wbs-engine.js", "modules/wbs/wbs-presets.js", "modules/wbs/wbs-pred.js", "modules/wbs/wbs-number.js", "core/migrate.js", "core/datasets.js",
          "core/permissions.js", "core/data-registry.js", "core/server-rules.js", "core/history.js", "core/row-merge.js", "core/pwd-hash.js"}
TOUCH = ["typeof", "inline", "hex", "oldcolor", "esc", "catch", "status"]
RATCHET = []
OLD = re.compile(r"var\(--(bg-main|bg-card|border-color|text-main|text-muted|success|warning|danger|tint-info|tint-ok|tint-warn|chip-bg)[,)]")
HEX = re.compile(r"(?<![\w&])#[0-9a-fA-F]{6}\b|(?<![\w&])#[0-9a-fA-F]{3}\b")
SETTING = re.compile(r"(local|session)Storage|AppStore\.(get|set|remove)Item|\.focus\(|setSelectionRange|execCommand|\.select\(\)|PointerCapture|getSelection|navigator\.storage")
STATUS = re.compile(r"[!=]==\s*\"(완료|진행|진행전|보류|삭제|대기)\"")


def files():
    out = []
    for base in [ROOT / "static" / "js", ROOT / "workgroup" / "webapp" / "static" / "js"]:
        out += [p for p in base.rglob("*.js") if p.name not in SKIP]
    out += sorted((ROOT / "partials").glob("*.html"))
    return out


def rel(p):
    return p.relative_to(ROOT).as_posix()


def both_editions_globals():
    """names defined by scripts that both editions load (not inside <!--#sa--> or the Workgroup template)"""
    s = (ROOT / "partials" / "16_modals_scripts.html").read_text(encoding="utf-8")
    cut = [(m.start(), m.end()) for m in re.finditer(r"<!--#sa-->[\s\S]*?<!--#/sa-->|<template data-edition=\"workgroup\">[\s\S]*?</template>", s)]
    names = set()
    # 보고용 HTML(tools/make_single_html.py REPORT_SKIP)이 빼는 파일 — 그 이름의 확인은 필요함
    report_skip = ("static/js/common/i18n-en.js", "static/js/core/sample-snapshot.js")
    for m in re.finditer(r'<script src="(static/js/[^"]+\.js)"', s):
        if any(a <= m.start() < b for a, b in cut) or m.group(1) in report_skip:
            continue
        p = ROOT / m.group(1)
        if not p.exists():
            continue
        for d in re.finditer(r"^(?:var|let|const|function|class)\s+([A-Za-z_$][\w$]*)|^window\.([A-Za-z_$][\w$]*)\s*=", p.read_text(encoding="utf-8"), re.M):
            names.add(d.group(1) or d.group(2))
    return names


def count(p, glob_names):
    r = rel(p)
    text = p.read_text(encoding="utf-8")
    c = {k: 0 for k in TOUCH + RATCHET}
    js = p.suffix == ".js"
    short = r.replace("static/js/", "")
    typeof_re = re.compile(r"typeof\s+([A-Za-z_$][\w$]*)(?:\.\w+)?\s*[!=]==\s*\"(undefined|function)\"")
    lines = text.split("\n")
    for i, line in enumerate(lines):
        if "debt-ok" in line:
            continue
        if js and short not in ENGINE:
            c["typeof"] += sum(1 for m in typeof_re.finditer(line) if m.group(1) in glob_names)
        for m in re.finditer(r'style="([^"]*)"', line):
            if "${" in m.group(1):
                continue
            if m.group(1).replace(" ", "").rstrip(";") in ("display:none",):
                continue   # 열고 닫는 숨김 (화면 코드가 style.display 로 바꿈)
            c["inline"] += 1
        c["hex"] += len(HEX.findall(line)) if (js or "style=" in line) else 0
        c["oldcolor"] += len(OLD.findall(line))
        if js and not re.search(r"function\s+escape(Html|Attr|Xml)\s*\(", line) and re.search(r"\b(const|let|var)\s+esc\w*\s*=|function\s+esc\w*\s*\(|^\s*_?esc\w*\([^)]*\)\s*\{", line) and \
                (re.search(r"replace\(|typeof escape", line) or re.search(r"function\s+esc\w*\s*\(|^\s*_?esc\w*\([^)]*\)\s*\{\s*$", line)):
            c["esc"] += 1   # HTML 이스케이프를 파일 안에서 다시 만든 것 (escapeHtml · escapeXml 을 가리키는 짧은 이름은 괜찮음)
        if js:
            c["status"] += len(STATUS.findall(line))
    if js:
        c["catch"] = len(silent_catches("\n".join(lines)))
    return c


def silent_catches(text):
    """line numbers of catch blocks (also .catch(() => ...)) that neither report nor use the error"""
    out, lines = [], text.split("\n")
    for m in re.finditer(r"\bcatch\s*(?:\(\s*(\w*)\s*\))?\s*\{|\.catch\(\s*\(?(\w*)\)?\s*=>", text):
        arrow = m.group(0).startswith(".")
        op, cl, depth, k = ("(", ")", 1, m.end()) if arrow else ("{", "}", 1, m.end())
        while depth and k < len(text):
            depth += (text[k] == op) - (text[k] == cl)
            k += 1
        body, name = text[m.end():k - 1], m.group(2) if arrow else m.group(1)
        if arrow and text[:m.start()].endswith(".json()"):   # JSON 이 아닌 서버 답 — 부른 쪽이 상태 코드로 판단
            continue
        if re.search(r"console\.|showToast|\bthrow\b", body) or (name and re.search(rf"\b{name}\b", body)):
            continue
        i = text.count("\n", 0, m.start())
        end = text.count("\n", 0, k)
        if any("debt-ok" in x for x in lines[i:end + 1]):
            continue
        # 화면 설정 읽기 · 쓰기(저장소 · 포커스 · 포인터 · 선택)는 조용히 넘겨도 됨 — try 블록(위 5줄)까지 봄
        if SETTING.search("\n".join(lines[max(0, i - 5):i + 1])):
            continue
        out.append(i + 1)
    return out


def touched(base):
    def git(*a):
        try:
            return subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split("\n")
        except Exception:
            return []
    names = set(x.strip() for x in git("diff", "--name-only", base) if x.strip())
    names |= set(x.strip() for x in git("ls-files", "--others", "--exclude-standard") if x.strip())
    return names


def area(r):
    if r.startswith("partials/"):
        return r
    parts = r.split("/")
    return "/".join(parts[:-1])


def main():
    args = sys.argv[1:]
    g = both_editions_globals()
    now = {rel(p): count(p, g) for p in files()}
    if "--init" in args:
        BASE.write_text(json.dumps({k: v for k, v in sorted(now.items()) if any(v.values())}, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
        print(f"[OK] baseline written ({len(now)} files)")
        return 0
    if "--report" in args:
        tot = {}
        for r, c in now.items():
            a = tot.setdefault(area(r), {k: 0 for k in TOUCH + RATCHET})
            for k in c:
                a[k] += c[k]
        keys = TOUCH + RATCHET
        lines = ["| area | " + " | ".join(keys) + " |", "|---" * (len(keys) + 1) + "|"]
        for a in sorted(tot):
            if any(tot[a].values()):
                lines.append(f"| {a} | " + " | ".join(str(tot[a][k]) for k in keys) + " |")
        all_ = {k: sum(t[k] for t in tot.values()) for k in keys}
        lines.append("| **total** | " + " | ".join(str(all_[k]) for k in keys) + " |")
        md = ("# Maintenance debt by area (generated by tools/check_debt.py --report)\n\n"
              "A changed file must reduce each of its touch kinds (typeof inline hex oldcolor esc catch status).\n\n" + "\n".join(lines) + "\n")
        STATUS_MD.write_text(md, encoding="utf-8")
        print("\n".join(lines))
        return 0
    base = json.loads(BASE.read_text(encoding="utf-8")) if BASE.exists() else {}
    rev = args[args.index("--base") + 1] if "--base" in args else "HEAD"
    changed = touched(rev)
    # 「줄었는지」는 커밋된 기준과 비교 (작업 중에 기준 파일이 이미 낮아져도 같은 결과)
    try:
        ref = json.loads(subprocess.run(["git", "show", f"{rev}:tools/debt_baseline.json"], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    except Exception:
        ref = base
    errs, notes, lowered = [], [], False
    # 새 파일(커밋된 기준에 없음 — 큰 파일을 나눈 것 등)은 파일별로 보지 않고, 바뀐 파일 + 새 파일의 합계가 늘지 않으면 됨 (옮긴 코드)
    new_files = [r for r in now if r not in ref and r in changed]
    if new_files:
        group = set(new_files) | {r for r in changed if r in now}
        for k in TOUCH + RATCHET:
            before, after = sum((ref.get(r) or {}).get(k, 0) for r in group), sum(now[r][k] for r in group)
            if after > before:
                errs.append(f"[UP] changed + new files together: {k} {before} -> {after} (moving code into a new file must not add debt)")
    for r, c in now.items():
        b = base.get(r, {})
        if r in new_files:
            continue
        for k in TOUCH + RATCHET:
            was = b.get(k, 0)
            if c[k] > was:
                errs.append(f"[UP] {r}: {k} {was} -> {c[k]}")
        if r in changed and r in ref:
            for k in TOUCH:
                was = ref[r].get(k, 0)
                if was and c[k] >= was:
                    errs.append(f"[TOUCHED] {r}: {k} still {c[k]} (was {was}) - this file changed, reduce it (or mark a needed line with debt-ok: reason)")
            left = {k: c[k] for k in TOUCH if c[k]}
            if left:
                notes.append(f"  {r}: left " + ", ".join(f"{k} {v}" for k, v in left.items()))
    if errs:
        print("\n".join(errs))
        if notes:
            print("changed files, debt left:\n" + "\n".join(notes))
        print("[FAIL] maintenance debt")
        return 1
    new = {}
    for r, c in now.items():
        b = base.get(r, {})
        if any(c.values()):
            new[r] = {k: min(c[k], b.get(k, c[k])) if r in base else c[k] for k in c}
        if r in base and any(c[k] < b.get(k, 0) for k in c):
            lowered = True
    if lowered or set(new) != set(base):
        BASE.write_text(json.dumps(dict(sorted(new.items())), ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    if notes:
        print("changed files, debt left:\n" + "\n".join(notes))
    tot = {k: sum(c[k] for c in now.values()) for k in TOUCH + RATCHET}
    print("[OK] maintenance debt not increased; changed files got cleaner (" + ", ".join(f"{k} {v}" for k, v in tot.items()) + ")")
    return 0


if __name__ == "__main__":
    sys.exit(main())

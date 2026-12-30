"""UI style debt ratchet (counts must never go up).

Counts, per screen and in total:
  - inline style="..." attributes in index.html (per tab pane; everything else = "shell")
  - hard-coded hex colours inside those inline styles
  - !important in every static/css/*.css
  - hard-coded hex colours in CSS files other than themes.css (must be 0), var(--name) nobody defines
  - hard-coded hex colours in JS modules (static/js/modules/<module>, static/js/common, static/js/core)
  - inline style="..." written inside JS (screen pieces built in code), per module

Usage:
  python tools/check_ui_debt.py           check against tools/ui_debt.json (fail if any count went up;
                                          counts that went down are written back = new, lower baseline)
  python tools/check_ui_debt.py --report  print the table only
  python tools/check_ui_debt.py --init    write the current counts as the baseline (first time only)
Console output is English only (shared tool rule).
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "webapp" if (ROOT / "webapp" / "index.html").exists() else ROOT
BASE = ROOT / "tools" / "ui_debt.json"
HEX = re.compile(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b")
SKIP_JS = {"i18n-en.js", "icons.js", "legal-text.js", "initial-data.js", "sample-snapshot.js", "app-config.js"}


def html_counts():
    html = (WEB / "index.html").read_text(encoding="utf-8")
    if WEB == ROOT and (ROOT / "tools" / "edition.py").exists():   # 한 코드 저장소: Standalone 에 나가는 화면만 셈 (Workgroup 은 조립한 폴더에서 따로)
        import sys as _s; _s.path.insert(0, str(ROOT / "tools")); import edition
        html = edition.render(html, "standalone")
    starts = [(m.start(), m.group(1)) for m in re.finditer(r'<div[^>]*\bid="(tab-[a-z-]+)"[^>]*class="tab-pane|<div[^>]*class="tab-pane[^"]*"[^>]*\bid="(tab-[a-z-]+)"', html)]
    starts = [(pos, a) for pos, a in starts if a]
    if not starts:  # attribute order differs
        starts = [(m.start(), m.group(1)) for m in re.finditer(r'id="(tab-[a-z-]+)"[^>]*class="tab-pane', html)]
    starts.sort()
    # 마지막 화면 뒤의 대화상자(창)들은 "modals" 로 따로 셈
    if starts:
        m = re.compile(r'<div[^>]*class="modal-overlay').search(html, starts[-1][0])
        if m:
            starts.append((m.start(), "modals"))
    regions = []
    for i, (pos, name) in enumerate(starts):
        end = starts[i + 1][0] if i + 1 < len(starts) else len(html)
        regions.append((name, pos, end))
    out = {}
    styles = list(re.finditer(r'style="([^"]*)"', html))
    for m in styles:
        name = next((n for n, a, b in regions if a <= m.start() < b), "shell")
        o = out.setdefault(name, {"inline": 0, "inline_hex": 0})
        o["inline"] += 1
        o["inline_hex"] += len(HEX.findall(m.group(1)))
    return out


def css_counts():
    return {"important": sum(re.sub(r"/\*.*?\*/", "", f.read_text(encoding="utf-8"), flags=re.S).count("!important") for f in (WEB / "static" / "css").glob("*.css"))}


def css_colour_errors():
    """Screen CSS: no #colours outside themes.css, no var(--name) that nobody defines (both must stay 0)."""
    dirs = [WEB / "static" / "css", ROOT / "workgroup" / "webapp" / "static" / "css"]
    files = sorted({f for d in dirs if d.exists() for f in d.glob("*.css")})
    blank = lambda s: re.sub(r"/\*.*?\*/", lambda m: m[0] if "debt-ok" in m[0] else re.sub(r"[^\n]", " ", m[0]), s, flags=re.S)
    css = {f: blank(f.read_text(encoding="utf-8")) for f in files}
    js = "".join(f.read_text(encoding="utf-8") for d in {WEB, ROOT / "workgroup" / "webapp"} if (d / "static" / "js").exists() for f in (d / "static" / "js").rglob("*.js"))
    known = set(re.findall(r"(--[\w-]+)[\"']?\s*[:,]", "".join(css.values()) + js + (WEB / "index.html").read_text(encoding="utf-8")))
    made = tuple(re.findall(r"setProperty\(\s*[`\"'](--[\w-]+)(?:\$\{|[\"']\s*\+)", js)) or ("--?",)   # names built while running (--wse-l1 …)
    errs = []
    for f, s in css.items():
        for i, line in enumerate(s.split("\n")):
            if f.name != "themes.css" and "debt-ok" not in line and re.search(r"#[0-9a-fA-F]{3,8}\b(?=[^{}]*(?:[;}]|$))(?!\s*\{)", re.sub(r"^[^{}:;]*\{", "", line)) and not re.match(r"\s*#[\w-]+[^:;]*[{,]?\s*$", line):
                errs.append(f"{f.name}:{i + 1}: fixed colour (use a theme name, or a colour name from the top of themes.css)")
            errs += [f"{f.name}:{i + 1}: {v} is not defined in any theme" for v in re.findall(r"var\((--[\w-]+)\)", line) if v not in known and not v.startswith(made)]
    return errs


def js_counts():
    out = {}
    js = WEB / "static" / "js"
    for f in sorted(js.rglob("*.js")):
        if f.name in SKIP_JS:
            continue
        rel = f.relative_to(js).parts
        key = "js/" + ("modules/" + rel[1] if rel[0] == "modules" else rel[0])
        text = f.read_text(encoding="utf-8")
        # colours in comments do not count
        text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
        text = re.sub(r"(^|[^:])//[^\n]*", r"\1", text)
        out[key] = out.get(key, 0) + len(HEX.findall(text))
    return out


def js_inline_counts():
    out = {}
    js = WEB / "static" / "js"
    for f in sorted(js.rglob("*.js")):
        if f.name in SKIP_JS:
            continue
        rel = f.relative_to(js).parts
        key = "js/" + ("modules/" + rel[1] if rel[0] == "modules" else rel[0])
        text = re.sub(r"/\*.*?\*/", "", f.read_text(encoding="utf-8"), flags=re.S)
        out[key] = out.get(key, 0) + text.count('style="')
    return out


# 선택된 메뉴(1단 · 2단 서브메뉴 · 옆 메뉴)의 배경 · 글자색은 themes.css 「선택된 메뉴」 한 곳에만.
#  여러 파일(@layer 가 다름)에 나뉘어 있으면 패치 때마다 이기는 규칙이 바뀌어 색이 되돌아감 (Light 서브메뉴 검은 바탕 반복)
MENU_TARGET = re.compile(r"(\.g-sub\.active|\.g-group\.active(:hover)?|\.g-side-item\.active|\.g-side-group\.cur \.g-side-title)\s*$")
MENU_COLOUR = re.compile(r"(^|;)\s*(background(-color)?|color)\s*:")


def menu_colour_rules():
    bad = []
    for f in sorted((WEB / "static" / "css").glob("*.css")):
        s = f.read_text(encoding="utf-8")
        if f.name == "themes.css" and "/* @menu-standard */" in s:
            a, b = s.index("/* @menu-standard */"), s.index("/* @end-menu-standard */")
            s = s[:a] + " " * (b - a) + s[b:]
        s = re.sub(r"/\*.*?\*/", lambda m: re.sub(r"[^\n]", " ", m.group(0)), s, flags=re.S)
        for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", s):
            parts = [" ".join(x.split()) for x in m.group(1).split(",")]
            if any(MENU_TARGET.search(x) for x in parts) and MENU_COLOUR.search(m.group(2)):
                line = s.count("\n", 0, m.start(1) + len(m.group(1)) - len(m.group(1).lstrip())) + 1
                bad.append(f"{f.name}:{line} {' '.join(m.group(1).split())[:90]}")
    return bad


def current():
    cur = {"css_important": css_counts()["important"], "html": html_counts(), "js_hex": js_counts(), "js_inline": js_inline_counts()}
    cur["total"] = {
        "css_important": cur["css_important"],
        "html_inline": sum(v["inline"] for v in cur["html"].values()),
        "html_inline_hex": sum(v["inline_hex"] for v in cur["html"].values()),
        "js_hex": sum(cur["js_hex"].values()),
        "js_inline": sum(cur["js_inline"].values()),
    }
    return cur


def flat(d, prefix=""):
    for k, v in d.items():
        if isinstance(v, dict):
            yield from flat(v, f"{prefix}{k}.")
        else:
            yield f"{prefix}{k}", v


def report(cur):
    t = cur["total"]
    print(f"[UI debt] !important={t['css_important']}  inline styles={t['html_inline']} (hex {t['html_inline_hex']})  js hex colours={t['js_hex']}  js inline styles={t['js_inline']}")
    rows = sorted(cur["html"].items(), key=lambda x: -x[1]["inline"])
    print("  screen               inline  hex")
    for name, v in rows:
        print(f"  {name:<20} {v['inline']:>6} {v['inline_hex']:>4}")
    print("  js module            hex  inline")
    for name in sorted(cur["js_hex"], key=lambda n: -(cur["js_hex"][n] + cur["js_inline"].get(n, 0))):
        if cur["js_hex"][name] or cur["js_inline"].get(name):
            print(f"  {name:<20} {cur['js_hex'][name]:>4} {cur['js_inline'].get(name, 0):>6}")


def main():
    # 한 코드 저장소: index.html 은 partials/*.html 을 합친 것 — 따로 고쳐져 어긋나면 먼저 멈춤
    if WEB == ROOT and (ROOT / "tools" / "build_index.py").exists():
        sys.path.insert(0, str(ROOT / "tools"))
        import build_index
        if not build_index.in_sync():
            print("[FAIL] index.html differs from partials/*.html - edit partials/ and run: python tools/build_index.py")
            return 1
    menu = menu_colour_rules()
    if menu:
        print("[FAIL] selected-menu colours must live only in themes.css /* @menu-standard */ block:")
        for x in menu:
            print("   - " + x)
        return 1
    colour = css_colour_errors()
    if colour:
        print("[FAIL] colours in screen CSS:")
        for x in colour:
            print("   - " + x)
        return 1
    cur = current()
    if "--report" in sys.argv:
        report(cur)
        return 0
    if "--init" in sys.argv or not BASE.exists():
        BASE.write_text(json.dumps(cur, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        report(cur)
        print(f"[OK] baseline written: {BASE.relative_to(ROOT)}")
        return 0
    base = json.loads(BASE.read_text(encoding="utf-8"))
    b, c = dict(flat(base)), dict(flat(cur))
    worse = [(k, b.get(k, 0), v) for k, v in c.items() if not k.startswith("total.") and v > b.get(k, 0)]
    better = [(k, b.get(k, 0), v) for k, v in c.items() if not k.startswith("total.") and v < b.get(k, 0)]
    if worse:
        print("[FAIL] UI style debt went up (use theme variables / CSS classes instead):")
        for k, old, new in worse:
            print(f"   - {k}: {old} -> {new}")
        return 1
    if better or c != b:
        BASE.write_text(json.dumps(cur, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        for k, old, new in better:
            print(f"   - {k}: {old} -> {new} (lower, baseline updated)")
    t = cur["total"]
    print(f"[OK] UI style debt not increased (!important {t['css_important']}, inline {t['html_inline']}, js hex {t['js_hex']}, js inline {t['js_inline']})")
    return 0


if __name__ == "__main__":
    sys.exit(main())

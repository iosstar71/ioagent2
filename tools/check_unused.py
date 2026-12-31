"""Definitions that nothing uses (always 0) - called by check_structure.py.

  - CSS: a class or id in a rule that no screen, script or server text has; a variable nobody reads or nobody defines
  - English dictionary (i18n-en.js): an entry whose words are not in any screen or script any more
  - old names of the screen style that no longer exists (neo)
A class built from pieces ("lvl-" + n) counts as used when its first piece is in the source.
Usage: python tools/check_unused.py     Console output is English only (shared tool rule).
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WG = ROOT / "workgroup"
SAMPLE = ROOT / "static" / "js" / "core" / "sample-snapshot.js"   # data, not code: only its names are translated
DICT = ROOT / "static" / "js" / "common" / "i18n-en.js"
# Same names as PM Hub Cost (docs: CLAUDE.md 3) - defined for the product family even when this program does not read them yet
FAMILY_VARS = {"--c2", "--c3", "--c5", "--focus", "--primary-hover"}
OLD_NAME = re.compile(r"(?<![A-Za-z0-9])(?:ui-neo|neo-[a-z]+|neo[A-Z]\w+)")
SEPARATOR = re.compile(r"\{\w+\}|[·:()\[\]/,|~+%\d<>\"'“”—\-=→▾▸.!?\\]+|[\U0001F000-\U0001FFFF\u2190-\u2BFF\uFE0F]+")


def read(p):
    return p.read_text(encoding="utf-8")


def code_files():
    for base in (ROOT / "static" / "js", WG / "webapp" / "static" / "js"):
        yield from (p for p in sorted(base.rglob("*.js")) if p not in (DICT, SAMPLE))


def css_files():
    return sorted((ROOT / "static" / "css").glob("*.css")) + sorted((WG / "webapp" / "static" / "css").glob("*.css"))


def css_errors(src):
    css = {p: re.sub(r"/\*.*?\*/", "", read(p), flags=re.S) for p in css_files()}
    words = set(re.findall(r"[A-Za-z_][\w-]*", src))
    pieces = tuple(set(re.findall(r"([A-Za-z][\w-]*-)(?:\$\{|[\"'`]\s*\+)", src)))
    var_pieces = tuple(set(re.findall(r"(--[\w-]*-)(?:\$\{|[\"'`]\s*\+)", src)))
    everything = "\n".join(css.values())
    for p, text in css.items():
        for sel in set(re.findall(r"([^{};]+)\{", text)):
            for kind, name in re.findall(r"([.#])([A-Za-z_][\w-]*)", sel):
                if name not in words and not name.startswith(pieces) and name != "u_":
                    yield f"{p.name}: nothing has {kind}{name}"
        for var in sorted(set(re.findall(r"(--[\w-]+)\s*:", text))):
            if var not in FAMILY_VARS and not var.startswith(var_pieces or ("\0",)) and f"var({var}" not in everything and var not in src:
                yield f"{p.name}: nobody reads {var}"
    # the other way round: a colour that is read but defined nowhere (a misspelled or removed name shows its fallback, or nothing)
    defined = set(re.findall(r"(--[\w-]+)\s*:", everything + src)) | set(re.findall(r"setProperty\(\s*[\"'`](--[\w-]+)[\"'`]", src))
    for var in sorted(set(re.findall(r"var\((--[\w-]+)\s*[,)]", everything + src)) - defined):
        if not var.startswith(var_pieces or ("\0",)):
            yield f"nothing defines {var}"


# patterns written with a choice of words inside, so the pieces above are not found as they stand
KEEP_PATTERNS = ()


def dictionary_errors(src):
    flat = re.sub(r"(?:\s|\\n)+", " ", src.replace("&amp;", "&"))   # "\\n" in a string is a blank on the screen
    words = set(re.findall(r"[A-Za-z]+", src))
    for pat in re.findall(r"^    \[/(.*?)/[a-z]*, ", read(DICT), re.M):
        plain = re.sub(r"\(\?[:!=]|\(\[[^\]]*\]\+?\)|\([^()]*\)\??|\[[^\]]*\]|\\[dswSD]\+?|\\(.)", lambda m: m.group(1) or "\0", pat)
        runs = [r.strip() for r in re.split(r"[\0^$?*+|]|\.\*|\.\+", plain) if re.search("[가-힣]", r)]
        if any(r not in flat for r in runs) and not any(x in pat for x in KEEP_PATTERNS):
            yield f"i18n-en.js: no screen matches the pattern /{pat[:60]}/"
    for key in re.findall(r'^    ("(?:[^"\\]|\\.)*"):', read(DICT), re.M):
        ko = re.sub(r"\s+", " ", json.loads(key))
        gone = [x.strip() for x in SEPARATOR.split(ko) if x and re.search("[가-힣]", x) and x.strip() not in flat]
        gone += [w for w in re.findall(r"[A-Za-z]{3,}", re.sub(r"\{\w+\}", " ", ko)) if w not in words]
        if gone:
            yield f"i18n-en.js: no screen says '{ko[:60]}'"


def errors():
    pages = [p for p in (ROOT / "index.html", ROOT / "manual.html", WG / "webapp" / "manual.html") if p.exists()]
    src = "\n".join(read(p) for p in [*code_files(), *pages, *sorted((WG / "server").glob("*.py"))])
    out = sorted(set(css_errors(src))) + list(dictionary_errors(src + read(SAMPLE)))
    for p in [*code_files(), *css_files(), *sorted((ROOT / "partials").glob("*.html"))]:
        out += [f"{p.relative_to(ROOT)}: old name '{m}'" for m in sorted(set(OLD_NAME.findall(read(p))))]
    return out


if __name__ == "__main__":
    found = errors()
    for e in found:
        print("  [UNUSED]", e)
    print("[FAIL] unused definitions" if found else "[OK] no unused definitions")
    sys.exit(1 if found else 0)

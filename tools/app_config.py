# -*- coding: utf-8 -*-
"""IOSTAR-Lens: conf/app.ini -> js/config/app-config.js + version stamps in docs (single source of truth).

usage: python tools/app_config.py           build config + stamp docs
       python tools/app_config.py --check   exit 1 if anything is out of sync
"""
import configparser
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULTS = {"brand": "IOSTAR-Lens", "edition": "LOCAL", "edition_name": "로컬판", "edition_code": "Local",
            "version": "0.0.0", "default_lang": "ko", "default_theme": "light"}
OUT = "js/config/app-config.js"

# 머리 줄의 정해진 꼴만 바꿈 (릴리즈 노트의 예전 버전 항목은 그대로)
DOC_STAMPS = [
    ("README.txt", [r"(IOSTAR-Lens 로컬판 v)\d+\.\d+\.\d+"]),
    ("manual.html", [r"(<title>IOSTAR-Lens 매뉴얼 v)\d+\.\d+\.\d+", r"(<span class=\"m-ver\">v)\d+\.\d+\.\d+"]),
    ("RELEASE_NOTES.md", [r"(지금 버전: v)\d+\.\d+\.\d+"]),
]


def load(root=None):
    cfg = dict(DEFAULTS)
    path = Path(root or ROOT) / "conf" / "app.ini"
    cp = configparser.ConfigParser(inline_comment_prefixes=(";", "#"))
    cp.read(path, encoding="utf-8-sig")
    for section in cp.sections():
        for k, v in cp.items(section):
            cfg[k] = v.strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", cfg["version"]):
        raise SystemExit("[ERR] version must be X.Y.Z: " + cfg["version"])
    return cfg


def client_config(c):
    return {"brand": c["brand"], "edition": c["edition"].upper(), "editionName": c["edition_name"], "editionCode": c["edition_code"],
            "version": c["version"], "defaultLang": c["default_lang"], "defaultTheme": c["default_theme"]}


def config_text(c):
    return ("// IOSTAR-Lens 제품 설정 — conf/app.ini 에서 자동 생성 (직접 고치지 말고 app.ini 를 고친 뒤 python tools/app_config.py)\n"
            "var APP_CONFIG = " + json.dumps(client_config(c), ensure_ascii=False) + ";\n")


def package_name(c=None):
    c = c or load()
    return f"{c['brand']}-{c['edition_code']}_v{c['version']}"


def stamp(text, patterns, version):
    for p in patterns:
        text = re.sub(p, lambda m: m.group(1) + version, text)
    return text


def run(check=False, root=None):
    root = Path(root or ROOT)
    c = load(root)
    bad = []
    out = root / OUT
    want = config_text(c)
    if not out.exists() or out.read_text(encoding="utf-8") != want:
        bad.append(OUT)
        if not check:
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(want, encoding="utf-8")
    for rel, pats in DOC_STAMPS:
        f = root / rel
        if not f.exists():
            continue
        t = f.read_text(encoding="utf-8")
        if not any(re.search(p, t) for p in pats):
            bad.append(rel + " (no version stamp)")
            continue
        n = stamp(t, pats, c["version"])
        if n != t:
            bad.append(rel)
            if not check:
                f.write_text(n, encoding="utf-8")
    if check:
        if bad:
            print("[FAIL] out of sync with conf/app.ini v" + c["version"] + ": " + ", ".join(bad))
            return 1
        print("[OK] version " + c["version"] + " in sync")
        return 0
    print("[OK] v" + c["version"] + (" updated: " + ", ".join(bad) if bad else " (already in sync)"))
    return 0


if __name__ == "__main__":
    sys.exit(run(check="--check" in sys.argv))

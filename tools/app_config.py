# -*- coding: utf-8 -*-
"""[IOSTAR-PM Standalone] conf/app.ini → static/js/config/app-config.js · 배포 파일 이름"""
import configparser
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULTS = {"brand": "IOSTAR-PM", "display_name": "PM Hub", "edition": "STANDALONE", "edition_name": "Standalone",
            "version": "1.0.0", "default_lang": "ko", "default_theme": "light", "base_path": "/pprjmgmt"}


# 테마 값은 light · dark · pop (제품군 표준). 예전 값 urban-slate · electric 도 받아 새 이름으로, 모르는 값은 light
THEME_OLD = {"urban-slate": "light", "electric": "pop"}


def theme_name(v):
    v = str(v or "").strip().lower()
    v = THEME_OLD.get(v, v)
    return v if v in ("light", "dark", "pop") else "light"


def load(root=None):
    cfg = dict(DEFAULTS)
    path = Path(root or ROOT) / "conf" / "app.ini"
    if path.exists():
        cp = configparser.ConfigParser(interpolation=None)   # 값 안의 % · # · ; 는 글자 그대로 (설명은 줄 처음의 ; 만)
        cp.read(path, encoding="utf-8-sig")
        for section in cp.sections():
            for k, v in cp.items(section):
                cfg[k] = v.strip()
    return cfg


def base_path(c):
    v = "/" + str(c.get("base_path", "") or "").strip().strip("/")
    return "" if v == "/" else v


def client_config(c):
    return {"brand": c["brand"], "displayName": c["display_name"], "productName": c["display_name"], "edition": c["edition"].upper(), "editionName": c["edition_name"],
            "version": c["version"], "defaultLang": c["default_lang"], "timezone": str(c.get("timezone", "")).strip(), "defaultTheme": theme_name(c.get("default_theme")), "basePath": base_path(c),
            "lock": {"mode": "off", "hours": 4}}


def folder_name(c):
    return base_path(c).strip("/") or "pprjmgmt"


def package_name(cfg=None):
    """배포 파일 이름: IOSTAR-PM-Standalone_v1.0.0 (안에는 배포 폴더 pprjmgmt/)"""
    c = cfg or load()
    return f"{c['brand']}-{c['edition_name']}_v{c['version']}"


def build(root=None):
    out = Path(root or ROOT) / "static" / "js" / "config" / "app-config.js"
    out.write_text("// [IOSTAR-PM Standalone] 화면 설정 (conf/app.ini 에서 자동 생성 - 직접 수정 금지)\n"
                   "/** @type {Record<string, any>} */\nvar APP_CONFIG = " + json.dumps(client_config(load(root)), ensure_ascii=False) + ";\n", encoding="utf-8")
    print(f"[OK] {out.relative_to(Path(root or ROOT))} built ({out.stat().st_size:,} bytes)")


# 안내서 · 매뉴얼 머리의 버전 표기를 app.ini 버전으로 (버전을 올릴 때 이 스크립트를 돌림 — 손으로 고치다 빠뜨리지 않게)
#  머리 줄의 정해진 꼴만 바꿈 (릴리즈 노트의 예전 버전은 그대로)
DOC_STAMPS = [
    ("conf/app.ini", "README.txt", [r"(IOSTAR-PM SimpleL v)\d+(?:\.\d+)+", r"(IOSTAR-PM-SimpleL_v)\d+(?:\.\d+)+"]),
    ("conf/app.ini", "manual.html", [r"(<title>IOSTAR-PM SimpleL v)\d+(?:\.\d+)+", r"(<p>IOSTAR-PM SimpleL v)\d+(?:\.\d+)+"]),
    ("workgroup/conf/app.ini", "workgroup/README.txt", [r"(PM Hub — IOSTAR-PM Workgroup v)\d+(?:\.\d+)+"]),
    ("workgroup/conf/app.ini", "workgroup/webapp/manual.html", [r"(<title>PM Hub \(IOSTAR-PM Workgroup\) v)\d+(?:\.\d+)+", r"(<p>IOSTAR-PM Workgroup v)\d+(?:\.\d+)+"]),
]


def stamp_docs(root=None):
    base = Path(root or ROOT)
    for ini, doc, pats in DOC_STAMPS:
        ini_p, doc_p = base / ini, base / doc
        if not ini_p.exists() or not doc_p.exists():
            continue
        ver = load(ini_p.parent.parent)["version"]
        text = doc_p.read_text(encoding="utf-8")
        new = text
        for pat in pats:
            new = re.sub(pat, lambda m: m.group(1) + ver, new)
        if new != text:
            doc_p.write_text(new, encoding="utf-8")
            print(f"[OK] {doc} version -> {ver}")


if __name__ == "__main__":
    build()
    stamp_docs()

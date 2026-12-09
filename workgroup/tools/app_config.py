# -*- coding: utf-8 -*-
"""
[IOSTAR-PM 공용] app.ini 읽기 — 서버·빌드·배포 도구가 함께 사용 (국내판·Standard·Neo 공용 파일)

app.ini 에는 제품마다 다른 값(제품 이름, 판, 버전, 기본 언어, 포트, DB 파일 등)만 둡니다.
"""
import configparser
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULTS = {
    "product_name": "IOSTAR-PM", "display_name": "", "edition": "KR", "version": "0.0.0", "default_lang": "ko",
    "default_ui": "standard", "allow_ui_switch": "1", "default_theme": "light",
    "host": "0.0.0.0", "port": "8080", "db_file": "wbs_enterprise.db", "log_dir": "logs",
    "cert_file": "certs/server.crt", "key_file": "certs/server.key",
}
# 판 코드 → 표시 이름 (app.ini 의 edition_name 으로 바꿀 수 있음, 국내판은 표시하지 않음)
EDITION_NAMES = {"KR": "", "MAIN": "", "STANDARD": "Standard", "NEO": "Neo", "WORKGROUP": "Workgroup", "ENTERPRISE": "Enterprise"}
FEATURE_KEYS = ("chat", "server_heartbeat", "db_oracle", "local_file_sync")


# 테마 값은 light · dark · pop (제품군 표준). 예전 값 urban-slate · electric 도 받아 새 이름으로, 모르는 값은 light
THEME_OLD = {"urban-slate": "light", "electric": "pop"}


def theme_name(v):
    v = str(v or "").strip().lower()
    v = THEME_OLD.get(v, v)
    return v if v in ("light", "dark", "pop") else "light"


def _on(v, default="0"):
    return str(v if v is not None else default).strip().lower() in ("1", "true", "yes", "on")


def features(c):
    """[Workgroup] 기능 켜고 끄기 + 잠금 설정 (화면 · 서버 공용)"""
    mode = str(c.get("lock_mode", "required")).strip().lower()
    try:
        hours = max(0.05, min(72.0, float(c.get("lock_hours", "4"))))
    except ValueError:
        hours = 4.0
    return {"features": dict({k: _on(c.get(k)) for k in FEATURE_KEYS}, ai=_on(c.get("ai_enabled"))),
            "lock": {"mode": mode if mode in ("required", "advisory", "off") else "required", "hours": hours}}



def load(root=None):
    """app.ini → 평탄한 dict (없는 값은 기본값)"""
    path = Path(root or ROOT) / "conf" / "app.ini"
    if not path.exists():
        path = Path(root or ROOT) / "app.ini"  # v3.5.0 이하 위치
    cfg = dict(DEFAULTS)
    if path.exists():
        cp = configparser.ConfigParser(inline_comment_prefixes=(";", "#"))
        cp.read(path, encoding="utf-8-sig")
        for section in cp.sections():
            for k, v in cp.items(section):
                cfg[k] = v.strip()
    cfg["default_lang"] = "en" if cfg.get("default_lang", "ko").lower() == "en" else "ko"
    cfg["edition"] = cfg.get("edition", "KR").upper()
    if not cfg.get("edition_name"):
        cfg["edition_name"] = EDITION_NAMES.get(cfg["edition"], cfg["edition"])
    cfg["default_ui"] = "neo" if str(cfg.get("default_ui", "")).lower() == "neo" else "standard"
    cfg["allow_ui_switch"] = "0" if str(cfg.get("allow_ui_switch", "1")).strip() in ("0", "false", "no") else "1"
    cfg["default_theme"] = theme_name(cfg.get("default_theme", ""))
    return cfg


def client_config(c):
    """화면용 설정 값 (서버의 /js/app-config.js 와 같은 내용)"""
    return {"productName": c["product_name"], "brand": c["product_name"], "displayName": c.get("display_name", ""), "edition": c["edition"], "editionName": c["edition_name"],
            "version": c["version"], "defaultLang": c["default_lang"], "timezone": str(c.get("timezone", "")).strip(),
            "defaultUi": c["default_ui"], "uiSwitch": c["allow_ui_switch"] == "1", "defaultTheme": c["default_theme"], **features(c)}


def package_name(cfg=None):
    """배포 파일 이름: 통합판 IOSTAR-PM_v2.3.0 / 이전 분리판 IOSTAR-PM-Standard_v1.0.1"""
    c = cfg or load()
    suffix = "-" + c["edition_name"] if c.get("edition_name") else ""
    return f"{c['product_name']}{suffix}_v{c['version']}"


def client_js(cfg=None):
    """화면용 설정 (webapp/static/js/config/app-config.js 내용)"""
    c = cfg or load()
    data = client_config(c)
    return ("// [IOSTAR-PM] 화면 설정 (app.ini 에서 자동 생성 - 직접 수정 금지, DB 서버는 이 파일을 app.ini 로 즉시 만들어 보냄)\n"
            "var APP_CONFIG = " + json.dumps(data, ensure_ascii=False) + ";\n")


def build(root=None):
    out = Path(root or ROOT) / "webapp" / "static" / "js" / "config" / "app-config.js"
    out.write_text(client_js(load(root)), encoding="utf-8")
    print(f"[OK] {out.relative_to(Path(root or ROOT))} built ({out.stat().st_size:,} bytes)")


if __name__ == "__main__":
    build()

# -*- coding: utf-8 -*-
"""
[IOSTAR-PM 공용] 배포용 zip 생성기 (이름 · 버전은 app.ini)

- js/initial-data.js · 매뉴얼 · 법적 고지 · 화면 설정을 최신으로 다시 빌드한 뒤
  <제품>[-판]_v<버전>.zip 을 생성합니다. (예: IOSTAR-PM_v1.2.0.zip, IOSTAR-PM-Standard_v1.0.1.zip)
- 한글 파일명이 Windows 탐색기·알집 등에서 깨지지 않도록
  zip 항목에 UTF-8 파일명 플래그(General purpose bit 11)를 명시합니다.
  (v1.0.5 배포본은 파일명이 '#Uc81c...' 형태로 깨져 있었음)

사용법 (프로그램 폴더에서):
    python tools/make_release.py            → ../IOSTAR-PM_v<버전>.zip
    python tools/make_release.py <출력폴더>
"""
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

import app_config  # noqa: E402
import build_initial_data  # noqa: E402
import build_legal  # noqa: E402

# 제품 이름·판·버전은 app.ini 에서 읽음
CFG = app_config.load()
VERSION = CFG["version"]
PKG = app_config.package_name(CFG)
EXCLUDE_DIRS = {"logs", "__pycache__", "node_modules", "certs", "python", "upload", "backups", "snapshots"}
EXCLUDE_SUFFIX = {".pyc", ".db", ".db-wal", ".db-shm", ".zip", ".nupkg"}


def iter_files():
    for p in sorted(ROOT.rglob("*")):
        rel = p.relative_to(ROOT)
        # 점(.)으로 시작하는 것은 모두 개발용 (.git · .vscode · .mypy_cache · .ruff_cache …) — 이름을 하나씩 적으면 새 도구가 생길 때마다 샘
        if any(part in EXCLUDE_DIRS or part.startswith(".") for part in rel.parts):
            continue
        if p.is_dir() or p.suffix in EXCLUDE_SUFFIX:
            continue
        yield p, rel


def make(out_dir: Path) -> Path:
    build_initial_data.build()
    build_legal.build()
    app_config.build()
    out = out_dir / f"{PKG}.zip"
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path, rel in iter_files():
            info = zipfile.ZipInfo.from_file(path, arcname=f"{PKG}/{rel.as_posix()}")
            info.flag_bits |= 0x800  # UTF-8 파일명 플래그
            info.compress_type = zipfile.ZIP_DEFLATED
            with open(path, "rb") as f:
                data = f.read()
            # 시험하느라 켜 두었어도 배포본에는 본인 확인 없는 암호 초기화를 끈 설정으로 담음
            # Windows 배치 파일은 CRLF 로 (LF 면 cmd 가 레이블 · goto 를 잘못 읽음 — 저장소 설정과 상관없이)
            if path.suffix.lower() in (".bat", ".cmd"):
                data = re.sub(rb"\r?\n", b"\r\n", data)
            if rel.as_posix() == "conf/app.ini":
                data = re.sub(rb"(?m)^self_password_reset\s*=.*$", b"self_password_reset=0", data)
            zf.writestr(info, data)
    return out


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    target = Path(args[0]) if args else ROOT.parent
    target.mkdir(parents=True, exist_ok=True)
    result = make(target)
    print(f"[OK] {result} created ({result.stat().st_size:,} bytes)")

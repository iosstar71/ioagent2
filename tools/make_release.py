# -*- coding: utf-8 -*-
"""[IOSTAR-PM SimpleL] 배포 zip 만들기 (--tablet: 태블릿용 단일 HTML 도 — tools/make_single_html.py, 요청할 때만) — 전사 시스템 하위 폴더(pprjmgmt)에 그대로 올리는 정적 파일(HTML · CSS · JS)만

    python tools/make_release.py [출력폴더]          → IOSTAR-PM-SimpleL_v1.9.0.zip (안에 배포 폴더 pprjmgmt/ 하나 — 웹 주소 /pprjmgmt)
    python tools/make_release.py [출력폴더] --root   → IOSTAR-PM-SimpleL_v1.9.0_root.zip (zip 맨 위에 index.html — 배포 플랫폼이 루트의 index 로 여는 경우)
      화면은 모든 경로를 상대 주소로 쓰므로 어느 주소(루트 · 하위 폴더)에 올려도 같게 동작

- 넣는 것: index.html · static/ · legal/ · README.txt (서버 프로그램 없음, 자료는 각 사용자 브라우저에 저장)
- 풀었을 때 크기가 5MB 를 넘으면 실패 (한도 10MB)
"""
import re
import sys
import zipfile
import edition
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

import app_config  # noqa: E402
import build_initial_data  # noqa: E402

CFG = app_config.load()
PKG = app_config.package_name(CFG)
FOLDER = app_config.folder_name(CFG)
INCLUDE = ["index.html", "manual.html", "static", "legal", "README.txt"]
EXCLUDE_SUFFIX = {".pyc", ".db", ".db-wal", ".db-shm", ".log"}
LIMIT = 10 * 1024 * 1024
PACKAGE_MAX = LIMIT // 2


def workgroup_only():
    """index.html 에서 Workgroup 판 표시(<template data-edition="workgroup">) 안에서만 불러오는 파일 — SimpleL 배포본에서 뺌"""
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    blocks = re.findall(r'<template data-edition="workgroup">(.*?)</template>', html, flags=re.S)
    ref = lambda t: set(re.findall(r'(?:src|href)="([^"?#]+\.(?:js|css))', t))
    inside = set().union(*[ref(b) for b in blocks]) if blocks else set()
    outside = ref(re.sub(r'<template data-edition="workgroup">.*?</template>', "", html, flags=re.S))
    return inside - outside


def iter_files():
    skip = workgroup_only()
    for item in INCLUDE:
        p = ROOT / item
        paths = [p] if p.is_file() else sorted(x for x in p.rglob("*") if x.is_file())
        for f in paths:
            if "__pycache__" in f.parts or f.suffix in EXCLUDE_SUFFIX or f.relative_to(ROOT).as_posix() in skip:
                continue
            yield f, f.relative_to(ROOT)


def make(out_dir: Path, root: bool = False) -> Path:
    edition._require_built_index()
    build_initial_data.build()
    app_config.build()
    app_config.stamp_docs()
    files = list(iter_files())
    total = sum(f.stat().st_size for f, _ in files)
    if total > PACKAGE_MAX:
        raise SystemExit(f"[ERROR] package is {total / 1048576:.2f}MB (> {PACKAGE_MAX / 1048576:.0f}MB). Remove files before release.")
    out = out_dir / f"{PKG}{'_root' if root else ''}.zip"
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path, rel in files:
            info = zipfile.ZipInfo.from_file(path, arcname=rel.as_posix() if root else f"{FOLDER}/{rel.as_posix()}")
            info.flag_bits |= 0x800  # UTF-8 파일명
            info.compress_type = zipfile.ZIP_DEFLATED
            data = path.read_bytes()
            if rel.as_posix() == "index.html":   # 판 표시(<template data-edition> · <!--#sa-->)를 Standalone 에 맞게
                data = edition.render(data.decode("utf-8"), "standalone").encode("utf-8")
            zf.writestr(info, data)
        # 보고용 HTML 의 틀 (생성 파일 — 저장소에는 없음)
        import make_single_html
        tpl = make_single_html.report_template_js().encode("utf-8")
        rel = "static/js/report-viewer-template.js"
        info = zipfile.ZipInfo(rel if root else f"{FOLDER}/{rel}", date_time=zipfile.ZipInfo.from_file(ROOT / "index.html").date_time)
        info.flag_bits |= 0x800
        info.compress_type = zipfile.ZIP_DEFLATED
        zf.writestr(info, tpl)
        total += len(tpl)
        if total > LIMIT:
            raise SystemExit(f"[ERROR] package with the report template is {total / 1048576:.2f}MB (> {LIMIT / 1048576:.0f}MB).")
    print(f"[OK] {out} ({out.stat().st_size / 1048576:.2f}MB zip, {total / 1048576:.2f}MB unpacked, {len(files)} files, limit {LIMIT / 1048576:.0f}MB)")
    return out


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    target = Path(args[0]) if args else ROOT.parent
    target.mkdir(parents=True, exist_ok=True)
    make(target, root="--root" in sys.argv)
    if "--tablet" in sys.argv:   # 태블릿 · 휴대용 단일 HTML (시험용 — 사용자가 요청할 때만)
        import make_single_html
        make_single_html.build(target)

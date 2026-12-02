# -*- coding: utf-8 -*-
"""IOSTAR-Lens release zip: python tools/make_release.py <out_dir>
-> <out_dir>/IOSTAR-Lens-Local_v<version>.zip with folder IOSTAR-Lens/ (ASCII names only, tools/ and dev files excluded)."""
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import app_config  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
INCLUDE = ["index.html", "manual.html", "README.txt", "RELEASE_NOTES.md", "THIRD_PARTY_NOTICES.txt", "legal", "css", "js", "vendor", "fonts", "docs", "img"]


def main():
    if app_config.run(check=True) != 0:
        print("[ERR] run python tools/app_config.py first")
        return 1
    out_dir = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    name = app_config.package_name()
    path = out_dir / (name + ".zip")
    n = 0
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for item in INCLUDE:
            p = ROOT / item
            files = [p] if p.is_file() else sorted(x for x in p.rglob("*") if x.is_file()) if p.exists() else []
            for f in files:
                arc = "IOSTAR-Lens/" + f.relative_to(ROOT).as_posix()
                if not arc.isascii():
                    print("[ERR] non-ASCII path (Windows unzip breaks): " + arc)
                    return 1
                z.write(f, arc)
                n += 1
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None
    print(f"[OK] {path.name}: {n} files, {path.stat().st_size // 1024:,} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())

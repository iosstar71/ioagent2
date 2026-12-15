# -*- coding: utf-8 -*-
"""[IOSTAR-PM SimpleL] 태블릿 · 휴대용 단일 HTML 만들기 — 파일 하나만 기기에 복사해 브라우저로 엽니다

    python tools/make_single_html.py [출력폴더]   → IOSTAR-PM-SimpleL_v{버전}_tablet.html
    (tools/make_release.py 가 zip 과 함께 만듦)

- SimpleL 판 index.html 에 CSS · JS · 글꼴 · 그림 · 사용자 매뉴얼을 모두 넣음 (외부 파일 · 외부 주소 없음)
- 글꼴 · 그림은 data: 주소로 (CSS 의 url(...) 과 JS 안의 static/img/ 경로)
- 한 파일 안의 <script> 를 쓰므로 CSP 의 script-src 에 'unsafe-inline' 을 더함 (폴더판은 그대로 'self' 만)
"""
import base64
import json
import mimetypes
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import app_config  # noqa: E402
import edition  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
MIME = {".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".gif": "image/gif"}


def data_uri(path: Path) -> str:
    mime = MIME.get(path.suffix.lower()) or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode()}"


def inline_css(rel: str) -> str:
    css_path = ROOT / rel
    css = css_path.read_text(encoding="utf-8")
    def repl(m):
        target = (css_path.parent / m.group(2)).resolve()
        return f'url("{data_uri(target)}")' if target.exists() else m.group(0)
    css = re.sub(r'url\((["\']?)([^)"\']+\.(?:woff2|png|svg|jpg|gif))\1\)', repl, css)
    return f'<style data-src="{rel}">\n{css}\n</style>'


def inline_js(rel: str) -> str:
    js = (ROOT / rel).read_text(encoding="utf-8")
    for img in sorted(set(re.findall(r'static/img/[\w.-]+', js))):
        if (ROOT / img).exists():
            js = js.replace(img, data_uri(ROOT / img))
    # HTML 이 <script> 안을 읽을 때 "</script" 와 "<!--" 는 스크립트를 끊거나 삼킬 수 있음 → JS 안에서 같은 뜻의 다른 글자로
    js = js.replace("</script", "<\\/script").replace("<!--", "<\\!--")
    return f'<script data-src="{rel}">\n{js}\n</script>'


def render_html(skip=()) -> str:
    """SimpleL 화면 전체를 한 HTML 로 (skip: 넣지 않을 js — 보고용 틀은 영어 사전 · 샘플을 뺌)"""
    edition._require_built_index()
    html = edition.render((ROOT / "index.html").read_text(encoding="utf-8"), "standalone")
    html = html.replace("script-src 'self';", "script-src 'self' 'unsafe-inline';", 1)
    html = re.sub(r'<link rel="stylesheet" href="(static/css/[\w.-]+\.css)">', lambda m: inline_css(m.group(1)), html)
    html = re.sub(r'<script src="(static/js/[\w./-]+\.js)"></script>', lambda m: "" if m.group(1) in skip else inline_js(m.group(1)), html)
    html = re.sub(r'(src|href)="(static/img/[\w.-]+)"', lambda m: f'{m.group(1)}="{data_uri(ROOT / m.group(2))}"' if (ROOT / m.group(2)).exists() else m.group(0), html)
    manual = (ROOT / "manual.html").read_text(encoding="utf-8")
    tag = f'<script data-src="inline-manual">window.INLINE_MANUAL_HTML = {json.dumps(manual, ensure_ascii=False).replace("</", "<\\/").replace("<!--", "\\u003c!--")};</script>\n'
    k = html.rfind("</body>")   # 마지막 것 — 앞의 "</body>" 는 화면 코드(내보내기 HTML)의 글
    html = html[:k] + tag + html[k:]
    outside = re.sub(r'<(script|style)\b[^>]*>.*?</\1>', "", html, flags=re.S)   # 화면 코드가 만드는 글(내보내기 HTML 등)은 빼고 확인
    left = re.findall(r'(?:src|href)="(static/[^"]+)"', outside)
    if left:
        raise SystemExit(f"[ERROR] not inlined: {left[:5]}")
    return html


# 보고용 HTML 의 틀 (ReportView.exportHtml 이 자료를 <!--IOSTAR_REPORT_DATA--> 자리에 넣음) — gzip + base64 로 작게,
#  프로그램은 누를 때만 이 js 를 불러와 브라우저의 DecompressionStream 으로 풂
REPORT_SKIP = ("static/js/common/i18n-en.js", "static/js/core/sample-snapshot.js")


def report_template_js() -> str:
    import gzip
    html = render_html(REPORT_SKIP)
    html = html.replace("<head>", "<head>\n<!--IOSTAR_REPORT_DATA-->", 1)
    gz = base64.b64encode(gzip.compress(html.encode("utf-8"), 9)).decode()
    return f'// 생성 파일 (tools/make_release.py) — 보고용 HTML 의 틀 (ReportView)\nwindow.REPORT_VIEWER_GZ = "{gz}";\n'


def build(out_dir: Path) -> Path:
    cfg = app_config.load()
    html = render_html()
    out = out_dir / f"{app_config.package_name(cfg)}_tablet.html"
    out.write_text(html, encoding="utf-8")
    print(f"[OK] {out} ({out.stat().st_size / 1048576:.2f}MB, one file)")
    return out


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    target = Path(args[0]) if args else ROOT.parent
    target.mkdir(parents=True, exist_ok=True)
    build(target)

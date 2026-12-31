# -*- coding: utf-8 -*-
"""Write docs/porting/API_LIST.md from the server's route table (handler.ROUTES) so the list never drifts from the code.
   Run from the program folder:  python tools/list_api.py
"""
import inspect
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from server.handler import WbsHttpHandler  # noqa: E402

GET_ONLY = {  # do_GET 에서 따로 처리하는 경로
    "/api/db/ping": "서버 살아 있는지 (로그인 필요 없음)",
    "/api/files/download": "첨부파일 내려받기",
    "/api/admin/backup/download": "시스템 백업 zip 내려받기 (관리자)",
    "/api/chat/messages": "채팅 글 목록",
    "/static/js/config/app-config.js": "화면 설정 (conf/app.ini 로 그때그때 만듦 — 회사 로그인 설정 sso 포함)",
}
RAW_POST = {"/api/files/upload": "첨부파일 올리기 (본문 = 파일 그대로)", "/api/admin/backup/upload": "시스템 백업 zip 올리기 (관리자)"}


def first_line(fn, path):
    doc = (inspect.getdoc(fn) or "").split("\n")[0].strip()
    if doc:
        return doc
    lines = (inspect.getdoc(sys.modules[fn.__module__]) or "").split("\n")
    for i, line in enumerate(lines):   # 모듈 머리 설명의 "POST /api/... 설명" 줄 (더 들여 쓴 다음 줄은 이어진 설명)
        if path in line:
            depth, text = len(line) - len(line.lstrip()), [line.split(path, 1)[1].strip(" :—-")]
            for more in lines[i + 1:]:
                if not more.strip() or len(more) - len(more.lstrip()) <= depth:
                    break
                text.append(more.strip())
            return " ".join(text)
    return ""


def main():
    rows = []
    for path, fn in sorted(WbsHttpHandler.ROUTES.items()):
        mod = fn.__module__.replace("server.", "")
        rows.append((path, "POST (JSON)", f"{mod}.{fn.__name__}", first_line(fn, path)))
    rows += [(p, "POST (파일)", "", d) for p, d in RAW_POST.items()]
    rows += [(p, "GET", "", d) for p, d in GET_ONLY.items()]
    out = ["# 서버 API 목록 (자동 생성 — `python tools/list_api.py`)", "",
           "- 화면(브라우저)은 이 경로들만 부른다. 서버를 다른 언어로 다시 만들 때도 이 목록과 요청 · 응답 모양을 지키면 화면은 그대로 쓴다.",
           "- 공통: 로그인 뒤 요청은 머리 `Authorization: Bearer <세션 토큰>` · `X-Project-Id: <프로젝트 ID>`, 응답은 JSON `{ok: true|false, message, code, ...}`. 401 = 다시 로그인, 403 = 권한 없음.",
           "- 요청 · 응답의 실제 예는 `tools/tests/test_server_api.py` (계약 시험 — 고친 뒤 모두 통과해야 함).", "",
           f"전체 {len(rows)}개", "", "| 경로 | 방식 | 서버 함수 | 설명 |", "|---|---|---|---|"]
    out += [f"| `{p}` | {m} | {('`' + f + '`') if f else ''} | {d} |" for p, m, f, d in rows]
    dst = ROOT / "docs" / "porting" / "API_LIST.md"
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"[OK] {dst.relative_to(ROOT)} ({len(rows)} routes)")


if __name__ == "__main__":
    main()

# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 회사 공통 로그인 — 사내 플랫폼 전용 확인 (app.ini sso_mode=custom 일 때만 부름)

 jwt · introspect · header 세 방식으로 맞지 않을 때 이 함수 하나만 고친다.
   token   : 브라우저가 보낸 토큰 (요청 본문 ssoToken · 설정한 머리 · 쿠키 · Authorization 순서로 찾은 것, 없으면 "")
   headers : 요청 머리 전체 (headers.get("이름"))
   cfg     : app.ini [sso] 값 (sso.config())
 돌려줄 것: {"empNo": "사번", "name": "이름", "dept": "부서"} — 모르면 None (로그인 거절)
 권한은 여기서 정하지 않는다 (프로그램 안의 Admin > 전체 멤버 · 프로젝트 멤버에서 정함)

 예) 플랫폼 SDK 를 쓰는 경우
     from company_sso import verify
     info = verify(token)
     return {"empNo": info.user_id, "name": info.user_name, "dept": info.dept_name} if info else None
"""
from __future__ import annotations

from typing import Any



def identify(token: str, headers: Any, cfg: dict) -> dict | None:
    return None

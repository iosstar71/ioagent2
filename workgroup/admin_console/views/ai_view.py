# -*- coding: utf-8 -*-
"""[AI 도우미] 서버 전체 켜기/끄기 · 멤버마다 1시간 요청 수 (웹 화면 [관리 > 감사 로그]의 AI 설정과 같은 값)"""
import streamlit as st

from views.common import get_api, require_login, run_server_action


def render():
    api = get_api()
    st.header("AI 도우미")
    if not require_login(api):
        return
    current = run_server_action(api.ai_settings)
    if current is None:
        return
    base = current.get("base") or {}
    st.caption(f"app.ini 값: 사용 {'켬' if base.get('enabled') else '끔'} · 1시간 {base.get('perHour', '-')}번 — 여기서 저장하면 이 값보다 앞섭니다 (서버를 다시 시작하지 않아도 바로 적용).")

    with st.form("ai_form"):
        enabled = st.toggle("AI 도우미 사용", value=bool(current.get("enabled")))
        per_hour = st.number_input("멤버마다 1시간에 보낼 수 있는 요청 수", min_value=1, max_value=1000,
                                   value=int(current.get("perHour") or 30))
        if st.form_submit_button("저장", type="primary"):
            if run_server_action(lambda: api.save_ai_settings(enabled, int(per_hour)), "저장했습니다."):
                st.rerun()

    off_projects = current.get("offProjects") or []
    st.markdown("**AI 를 끈 프로젝트**: " + (", ".join(off_projects) if off_projects else "없음"))
    st.caption("프로젝트별 끄기는 그 프로젝트의 PM 이 웹 화면 [관리 > 감사 로그]에서 바꿉니다. 사용량은 [감사 로그] 화면에서 종류 'AI 전체'로 조회하세요.")

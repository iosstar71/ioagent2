# -*- coding: utf-8 -*-
"""
IOSTAR-PM Workgroup 서버 관리 프로그램 (Streamlit)

실행:  admin_console 폴더에서  streamlit run app.py   (또는 run_admin.bat, VS Code 에서는 F5)
구조:  README.md 참고 — 화면은 views/, 화면과 상관없는 일은 services/, 경로 · 기본값은 config.py

새 화면을 더하려면:
  1) views/새화면_view.py 에 render() 를 만들고
  2) 아래 PAGES 에 한 줄 더함
"""
import streamlit as st

import config
from views import ai_view, audit_view, backup_view, log_view, settings_view, status_view, users_view
from views.common import get_api

# 메뉴 (묶음 이름 → 화면 목록). 아이콘 이름: https://fonts.google.com/icons
PAGES = {
    "서버": [
        st.Page(status_view.render, title="서버 상태", icon=":material/dns:", url_path="status", default=True),
        st.Page(settings_view.render, title="설정 (app.ini)", icon=":material/tune:", url_path="settings"),
        st.Page(log_view.render, title="서버 로그", icon=":material/article:", url_path="logs"),
    ],
    "자료 (관리자 로그인)": [
        st.Page(users_view.render, title="계정", icon=":material/group:", url_path="users"),
        st.Page(backup_view.render, title="백업", icon=":material/backup:", url_path="backup"),
        st.Page(audit_view.render, title="감사 로그", icon=":material/policy:", url_path="audit"),
        st.Page(ai_view.render, title="AI 도우미", icon=":material/smart_toy:", url_path="ai"),
    ],
}


def sidebar_login_box():
    """왼쪽 아래: 로그인한 사람 · 로그아웃"""
    api = get_api()
    with st.sidebar:
        st.divider()
        if api.is_logged_in:
            st.caption(f"로그인: {api.login_user.get('name', '')} ({api.login_user.get('empNo', '')})")
            if st.button("로그아웃"):
                api.logout()
                st.rerun()
        else:
            st.caption("로그인 전 — 서버 · 설정 · 로그 화면만 쓸 수 있음")


def main():
    st.set_page_config(page_title=config.PROGRAM_TITLE, page_icon=":material/dns:", layout="wide")
    st.sidebar.title(config.PROGRAM_TITLE)
    navigation = st.navigation(PAGES)
    sidebar_login_box()
    navigation.run()


main()

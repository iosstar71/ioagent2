# -*- coding: utf-8 -*-
"""
여러 화면이 함께 쓰는 것: 서버 API 객체 · 로그인 확인 · 크기 표시.
"""
import streamlit as st

from services.server_api import ServerApi, ServerApiError


def get_api() -> ServerApi:
    """화면을 다시 그려도(Streamlit 은 누를 때마다 파일을 처음부터 다시 실행) 로그인이 유지되게 session_state 에 하나만 둠"""
    if "server_api" not in st.session_state:
        st.session_state["server_api"] = ServerApi()
    return st.session_state["server_api"]


def require_login(api: ServerApi) -> bool:
    """로그인이 안 되어 있으면 로그인 칸을 그리고 False. 서버 자료를 다루는 화면 맨 위에서 부름"""
    if api.is_logged_in:
        return True
    if not api.ping():
        _server_off_notice(api)
        return False
    st.info("이 화면은 서버 자료를 다루므로 관리자(Admin) 로그인이 필요합니다.")
    with st.form("login_form"):
        emp_no = st.text_input("멤버 ID", value="admin")
        password = st.text_input("암호", type="password")
        submitted = st.form_submit_button("로그인", type="primary")
    if submitted:
        try:
            api.login(emp_no, password)
            st.rerun()
        except ServerApiError as error:
            st.error(error.message)
    return False


def _server_off_notice(api: ServerApi):
    """서버가 답하지 않으면 로그인 칸 대신 안내 + [서버 시작]"""
    from services import server_process   # 화면 공통 모듈이 서버 시작 모듈에 늘 묶이지 않게 여기서 가져옴
    st.warning(f"서버가 답하지 않습니다 ({api.base_url}). 서버를 먼저 시작하세요.")
    st.caption("run_server.bat 으로 이미 켰다면: 그 창이 열려 있는지, conf/app.ini 의 [server] port 가 같은지 확인하세요. "
               "다른 폴더의 서버를 켰다면 이 관리 프로그램은 자기 폴더의 app.ini 만 읽습니다.")
    if st.button("서버 시작", type="primary"):
        with st.spinner("서버를 시작하는 중…"):
            st.toast(server_process.start_server(api))
        st.rerun()


def run_server_action(action, success_message: str = ""):
    """서버 API 를 부르는 단추 동작을 감쌈: 실패하면 빨간 글, 성공하면 초록 글. 결과를 돌려줌 (실패면 None)"""
    try:
        result = action()
    except ServerApiError as error:
        st.error(error.message)
        return None
    if success_message:
        st.success(success_message)
    return result


def format_size(byte_count: int) -> str:
    size = float(byte_count or 0)
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024 or unit == "GB":
            return f"{size:,.0f} {unit}" if unit == "B" else f"{size:,.1f} {unit}"
        size /= 1024
    return ""


def folder_size(path) -> int:
    if not path.exists():
        return 0
    return sum(f.stat().st_size for f in path.rglob("*") if f.is_file())

# -*- coding: utf-8 -*-
"""[서버 상태] 켜짐/꺼짐 · 시작/중지/다시 시작 · 폴더 크기 · 오늘 로그의 문제 줄 수"""
import streamlit as st

import config
from services import log_files, server_process
from services.ini_file import read_ini_values
from views.common import folder_size, format_size, get_api


def render():
    api = get_api()
    st.header("서버 상태")
    status = server_process.get_status(api)
    ini = read_ini_values(config.APP_INI_PATH)

    # ── 켜짐/꺼짐 ──
    column_state, column_version, column_url = st.columns(3)
    column_state.metric("상태", "켜짐" if status.is_responding else "꺼짐")
    column_version.metric("서버 버전", status.version or "-")
    column_url.metric("접속 주소 (이 PC)", api.base_url.replace(config.SERVER_HOST_FOR_ADMIN, "localhost"))
    if status.is_responding and not status.started_by_console:
        st.caption("이 서버는 다른 창(run_server.bat 등)에서 시작되었습니다. 멈추려면 그 창에서 Ctrl+C 를 누르세요.")

    # ── 시작 · 중지 ──
    button_start, button_stop, button_restart, _ = st.columns([1, 1, 1, 3])
    if button_start.button("시작", disabled=status.is_responding, type="primary", width="stretch"):
        with st.spinner("서버를 시작하는 중…"):
            st.toast(server_process.start_server(api))
        st.rerun()
    if button_stop.button("중지", disabled=not status.started_by_console, width="stretch"):
        st.toast(server_process.stop_server(api))
        st.rerun()
    if button_restart.button("다시 시작", disabled=not status.started_by_console, width="stretch",
                             help="설정(app.ini)을 바꾼 뒤 적용할 때"):
        with st.spinner("서버를 다시 시작하는 중…"):
            st.toast(server_process.restart_server(api))
        st.rerun()

    # ── 폴더 크기 ──
    st.subheader("저장 공간")
    db_file = config.DATA_DIR / ini.get(("server", "db_file"), "wbs_enterprise.db")
    upload_dir = config.PROGRAM_DIR / ini.get(("files", "upload_dir"), "upload")
    backup_dir = config.DATA_DIR / "backups"
    column_db, column_upload, column_backup = st.columns(3)
    column_db.metric("자료 DB", format_size(db_file.stat().st_size if db_file.exists() else 0))
    column_upload.metric("첨부파일", format_size(folder_size(upload_dir)))
    column_backup.metric("백업", format_size(folder_size(backup_dir)))
    st.caption(f"프로그램 폴더: {config.PROGRAM_DIR}")

    # ── 오늘 로그 ──
    st.subheader("최근 로그")
    files = log_files.list_log_files()
    if not files:
        st.caption("로그 파일이 없습니다 (이 관리 프로그램으로 서버를 시작하면 logs 폴더에 날짜별로 남습니다).")
        return
    latest = files[0]
    problem_count = log_files.count_problem_lines(latest)
    if problem_count:
        st.warning(f"{latest.name}: 문제 줄 {problem_count}건 — [서버 로그] 화면에서 확인하세요.")
    else:
        st.success(f"{latest.name}: 문제 줄 없음")

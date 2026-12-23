# -*- coding: utf-8 -*-
"""[서버 로그] logs 폴더의 서버 기록 · 접속 로그 끝부분 보기 · 글자 거르기 · 문제 줄만"""
import streamlit as st

import config
from services import log_files

KINDS = {"server": "서버 기록", "access": "접속 로그 (요청)"}


def render():
    st.header("서버 로그")
    info = log_files.folder_summary()
    st.caption(f"{log_files.log_folder()} — 파일 {info['count']}개 · 합계 {info['mb']}MB · 보관 {info['keep_days']}일 · "
               f"파일 하나 최대 {info['max_mb']}MB · 수준 {info['level']} (app.ini [log])")
    kind = st.radio("종류", list(KINDS), format_func=KINDS.get, horizontal=True)
    files = log_files.list_log_files(kind)
    if not files:
        st.info(f"로그 파일이 없습니다 ({log_files.log_folder()}). 서버를 시작하면 날짜별 파일이 생깁니다.")
        return
    column_file, column_lines, column_filter, column_problem = st.columns([2, 1, 2, 1])
    selected = column_file.selectbox("파일", files, format_func=lambda path: f"{path.name} ({path.stat().st_size / 1024 / 1024:.1f}MB)")
    line_count = column_lines.number_input("줄 수", min_value=50, max_value=5000, value=config.LOG_LINES_DEFAULT, step=50)
    keyword = column_filter.text_input("포함할 글자")
    problems_only = column_problem.checkbox("문제 줄만", help="ERROR · SECURITY · TLS · WARN 등", disabled=kind != "server")
    lines = log_files.read_last_lines(selected, int(line_count), keyword, problems_only and kind == "server")
    st.caption(f"{len(lines):,}줄 (최근 줄이 아래)")
    st.code("\n".join(lines) or "(해당 줄 없음)", language=None)
    if st.button("새로 읽기"):
        st.rerun()

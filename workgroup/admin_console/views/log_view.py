# -*- coding: utf-8 -*-
"""[서버 로그] logs/server_YYYYMMDD.log 의 끝부분 보기 · 글자 거르기 · 문제 줄만"""
import streamlit as st

import config
from services import log_files


def render():
    st.header("서버 로그")
    files = log_files.list_log_files()
    if not files:
        st.info(f"로그 파일이 없습니다 ({log_files.log_folder()}). 이 관리 프로그램으로 서버를 시작하면 날짜별 파일이 생깁니다.")
        return
    column_file, column_lines, column_filter, column_problem = st.columns([2, 1, 2, 1])
    selected = column_file.selectbox("파일", files, format_func=lambda path: path.name)
    line_count = column_lines.number_input("줄 수", min_value=50, max_value=5000, value=config.LOG_LINES_DEFAULT, step=50)
    keyword = column_filter.text_input("포함할 글자")
    problems_only = column_problem.checkbox("문제 줄만", help="ERROR · SECURITY · TLS 등")
    lines = log_files.read_last_lines(selected, int(line_count), keyword, problems_only)
    st.caption(f"{len(lines):,}줄 (최근 줄이 아래)")
    st.code("\n".join(lines) or "(해당 줄 없음)", language=None)
    if st.button("새로 읽기"):
        st.rerun()

# -*- coding: utf-8 -*-
"""[감사 로그] 누가 언제 무엇을 했는지 (로그인 · 다운로드 · 권한 변경 · 기준선 …) — 모든 프로젝트"""
import datetime

import pandas as pd
import streamlit as st

from views.common import get_api, require_login, run_server_action

ALL_KINDS = ""
def render():
    api = get_api()
    st.header("감사 로그")
    if not require_login(api):
        return
    today = datetime.date.today()
    # 종류 이름표는 서버가 알려 줌 — 처음 한 번 받아 두고 고르기 칸에 씀
    kind_names = st.session_state.get("audit_kind_names") or {}
    kind_options = [ALL_KINDS] + list(kind_names)

    with st.form("audit_filter"):
        column_from, column_to, column_emp, column_kind = st.columns(4)
        date_from = column_from.date_input("시작일", value=today - datetime.timedelta(days=7))
        date_to = column_to.date_input("종료일", value=today)
        emp_no = column_emp.text_input("멤버 ID (비우면 모두)")
        kind = column_kind.selectbox("종류", kind_options,
                                     format_func=lambda k: "전체" if k == ALL_KINDS else kind_names.get(k, k))
        st.form_submit_button("조회", type="primary")

    result = run_server_action(lambda: api.audit_log(str(date_from), str(date_to), emp_no.strip(), kind))
    if result is None:
        return
    if not kind_names and result.get("kinds"):
        st.session_state["audit_kind_names"] = result["kinds"]
        st.rerun()
    rows = result.get("rows") or []
    st.caption(f"{len(rows):,}건 (최대 {result.get('max', 0):,}건까지 보임, 보관 {result.get('keepDays', 0)}일)")
    if not rows:
        return
    table = pd.DataFrame(rows)[["at", "emp", "ip", "project", "kindName", "target", "detail"]]
    table.columns = ["시각", "멤버 ID", "IP", "프로젝트", "종류", "대상", "내용"]
    st.dataframe(table, hide_index=True, width="stretch")
    st.download_button("CSV 내려받기", table.to_csv(index=False).encode("utf-8-sig"),
                       file_name=f"audit_{date_from}_{date_to}.csv", mime="text/csv")

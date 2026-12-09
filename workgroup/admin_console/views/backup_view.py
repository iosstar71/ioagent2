# -*- coding: utf-8 -*-
"""[백업] 서버 전체 백업 만들기 · 내려받기 · 복원 · 삭제 · 자동 백업 설정"""
import pandas as pd
import streamlit as st

from views.common import format_size, get_api, require_login, run_server_action

KIND_LABELS = {"manual": "수동", "auto": "자동", "before-restore": "복원 전 자동", "before-clear": "Task 초기화 전"}


def _auto_backup_form(api, auto: dict):
    with st.form("auto_backup_form"):
        st.markdown("**자동 백업**")
        enabled = st.toggle("사용", value=bool(auto.get("enabled")))
        with_files = st.checkbox("첨부파일도 함께", value=bool(auto.get("withFiles")))
        every_hours = st.number_input("몇 시간마다", min_value=1, max_value=720, value=int(auto.get("hours") or 24))
        keep_count = st.number_input("남길 개수 (오래된 것부터 지움)", min_value=1, max_value=365, value=int(auto.get("keep") or 14))
        if st.form_submit_button("자동 백업 설정 저장"):
            run_server_action(lambda: api.save_auto_backup(enabled, with_files, int(every_hours), int(keep_count)), "저장했습니다.")


def render():
    api = get_api()
    st.header("백업")
    if not require_login(api):
        return
    data = run_server_action(api.list_backups)
    if data is None:
        return
    backups = data.get("backups", [])
    st.caption(f"백업 폴더: {data.get('folder', '')}")

    # ── 새 백업 ──
    column_files, column_button, _ = st.columns([2, 1, 3])
    with_files = column_files.checkbox("첨부파일도 함께 백업", value=False)
    if column_button.button("지금 백업", type="primary"):
        with st.spinner("백업하는 중…"):
            if run_server_action(lambda: api.create_backup(with_files), "백업했습니다."):
                st.rerun()

    # ── 목록 ──
    if not backups:
        st.info("백업이 없습니다.")
    else:
        table = pd.DataFrame([{
            "파일": b["name"], "종류": KIND_LABELS.get(b.get("kind"), b.get("kind")), "만든 때": b.get("createdAt", ""),
            "만든 사람": b.get("createdBy", ""), "첨부 포함": "예" if b.get("withFiles") else "",
            "크기": format_size(b.get("size", 0)), "정상": "예" if b.get("valid") else "손상"} for b in backups])
        st.dataframe(table, hide_index=True, width="stretch")

        selected_name = st.selectbox("백업 파일 고르기", [b["name"] for b in backups])
        selected = next(b for b in backups if b["name"] == selected_name)
        column_download, column_restore, column_delete = st.columns(3)
        if column_download.button("내려받기 준비"):
            content = run_server_action(lambda: api.download_backup(selected_name))
            if content:
                column_download.download_button("파일 저장", content, file_name=selected_name)
        with column_restore.popover("복원", disabled=selected.get("type") != "system"):
            st.warning("지금 자료를 이 백업으로 바꿉니다. 복원 전 상태는 자동으로 백업됩니다. 다른 사람이 작업 중이면 먼저 알리세요.")
            if st.button("복원 실행", type="primary"):
                result = run_server_action(lambda: api.restore_backup(selected_name))
                if result:
                    st.success(f"복원했습니다. 복원 전 자동 백업: {result.get('before', '')}")
        with column_delete.popover("삭제"):
            st.warning(f"{selected_name} 파일을 지웁니다.")
            if st.button("삭제 실행"):
                if run_server_action(lambda: api.delete_backup(selected_name), "삭제했습니다."):
                    st.rerun()

    st.divider()
    _auto_backup_form(api, data.get("auto") or {})

# -*- coding: utf-8 -*-
"""[계정] 멤버 계정 목록 · 추가 · 고치기 · 암호 초기화 · 삭제 (웹 화면 [관리 > 계정]과 같은 서버 기능)"""
import pandas as pd
import streamlit as st

import config
from views.common import get_api, require_login, run_server_action

NEW_ACCOUNT = "(새 계정)"


def _users_table(users: list, projects: list) -> pd.DataFrame:
    project_names = {p["id"]: p["name"] for p in projects}
    rows = []
    for user in users:
        roles = user.get("projectRoles") or {}
        rows.append({
            "멤버 ID": user.get("empNo", ""),
            "이름": user.get("name", ""),
            "소속": user.get("dept", ""),
            "관리자": "예" if user.get("sysAdmin") else "",
            "초기 암호": "예" if user.get("pwdDefault") else "",
            "참여 프로젝트": ", ".join(f"{project_names.get(pid, pid)}({config.PROJECT_ROLE_LABELS.get(r.get('role'), r.get('role'))})"
                                   for pid, r in roles.items()),
        })
    return pd.DataFrame(rows)


def _edit_form(api, selected_user: dict, projects: list):
    """계정 하나를 고치는 칸. selected_user 가 빈 dict 면 새 계정"""
    is_new = not selected_user
    role_codes = list(config.PROJECT_ROLE_LABELS)
    with st.form("user_form", clear_on_submit=is_new):
        emp_no = st.text_input("멤버 ID", value=selected_user.get("empNo", ""), disabled=not is_new,
                               help="영문 · 숫자 · _ . - 로 2~30자")
        name = st.text_input("이름", value=selected_user.get("name", ""))
        dept = st.text_input("소속", value=selected_user.get("dept", ""))
        is_admin = st.checkbox("시스템 관리자", value=bool(selected_user.get("sysAdmin")))
        st.markdown("**프로젝트별 역할** (참여하지 않으면 '참여 안 함')")
        old_roles = selected_user.get("projectRoles") or {}
        new_roles = {}
        for project in projects:
            options = ["참여 안 함"] + [config.PROJECT_ROLE_LABELS[code] for code in role_codes]
            old_role = (old_roles.get(project["id"]) or {}).get("role")
            chosen = st.selectbox(project["name"], options,
                                  index=role_codes.index(old_role) + 1 if old_role in role_codes else 0,
                                  key=f"role_{project['id']}")
            if chosen != "참여 안 함":
                code = role_codes[options.index(chosen) - 1]
                new_roles[project["id"]] = dict(old_roles.get(project["id"]) or {}, role=code)
        reset_password = False if is_new else st.checkbox("암호를 1234 로 초기화 (다음 로그인 때 바꾸게 함)")
        submitted = st.form_submit_button("추가" if is_new else "저장", type="primary")
    if submitted:
        user = {"empNo": emp_no.strip(), "name": name.strip(), "dept": dept.strip(), "sysAdmin": is_admin, "projectRoles": new_roles}
        if run_server_action(lambda: api.save_user(user, is_new=is_new, reset_password=reset_password),
                             "추가했습니다. 첫 암호는 1234 입니다." if is_new else "저장했습니다."):
            st.rerun()


def render():
    api = get_api()
    st.header("계정")
    if not require_login(api):
        return
    data = run_server_action(api.list_users)
    if data is None:
        return
    users, projects = data.get("users", []), data.get("projects", [])
    st.dataframe(_users_table(users, projects), hide_index=True, width="stretch")

    choices = [NEW_ACCOUNT] + [f"{u['empNo']} · {u.get('name', '')}" for u in users]
    choice = st.selectbox("고칠 계정", choices)
    selected_user = {} if choice == NEW_ACCOUNT else users[choices.index(choice) - 1]
    _edit_form(api, selected_user, projects)

    if selected_user:
        with st.expander("계정 삭제"):
            st.warning(f"{selected_user['empNo']} 계정을 지웁니다. 이 사람이 쓴 자료는 남습니다.")
            if st.button("삭제", key="delete_user"):
                if run_server_action(lambda: api.delete_user(selected_user["empNo"]), "삭제했습니다."):
                    st.rerun()

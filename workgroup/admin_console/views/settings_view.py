# -*- coding: utf-8 -*-
"""
[설정] conf/app.ini 를 화면에서 고침.
app.ini 의 설명 줄(;)을 그대로 도움말로 보여 주므로, app.ini 에 새 값을 더하면 이 화면에도 저절로 나타납니다.
"""
import streamlit as st

import config
from services import server_process
from services.ini_file import read_ini, write_ini_values
from views.common import get_api

# 0/1 로만 쓰는 값은 켜기/끄기 단추로 보여 줌
SWITCH_VALUES = ("0", "1")


def _input_for(setting, widget_key: str) -> str:
    """설정 한 줄의 입력 칸을 그리고 입력된 값을 돌려줌"""
    label = setting.key
    help_text = setting.description or None
    if (setting.section, setting.key) in config.READ_ONLY_INI_KEYS:
        st.text_input(label, value=setting.value, help=help_text, key=widget_key, disabled=True)
        return setting.value
    if setting.value in SWITCH_VALUES:
        is_on = st.toggle(label, value=setting.value == "1", help=help_text, key=widget_key)
        return "1" if is_on else "0"
    return st.text_input(label, value=setting.value, help=help_text, key=widget_key)


def render():
    st.header("설정 (app.ini)")
    st.caption(f"파일: {config.APP_INI_PATH} — 저장한 값은 서버를 다시 시작해야 적용됩니다. 각 칸의 ⓘ 에 app.ini 의 설명이 있습니다.")
    if not config.APP_INI_PATH.exists():
        st.error("app.ini 파일을 찾을 수 없습니다.")
        return

    sections = read_ini(config.APP_INI_PATH)
    tabs = st.tabs([section.name for section in sections])
    with st.form("ini_form"):
        new_values = {}
        for tab, section in zip(tabs, sections):
            with tab:
                for setting in section.settings:
                    new_values[(section.name, setting.key)] = _input_for(setting, f"ini_{section.name}_{setting.key}")
        submitted = st.form_submit_button("저장", type="primary")

    if submitted:
        changed = write_ini_values(config.APP_INI_PATH, new_values)
        if not changed:
            st.info("바뀐 값이 없습니다.")
            return
        st.success("저장했습니다: " + ", ".join(f"[{section}] {key}" for section, key in changed))
        api = get_api()
        if server_process.get_status(api).started_by_console:
            if st.button("지금 서버 다시 시작"):
                st.toast(server_process.restart_server(api))
        else:
            st.caption("서버를 다른 창에서 띄웠다면 그 창에서 멈춘 뒤 다시 실행하세요.")

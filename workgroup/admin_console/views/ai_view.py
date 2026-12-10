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

    st.subheader("서버 PC 의 claude 점검")
    column_check, column_test, _ = st.columns([1, 1, 3])
    check_result = None
    if column_check.button("점검", help="CLI 위치 · 버전 · 인증 방식 · 쓸 옵션"):
        check_result = run_server_action(lambda: api.check_ai(run_test=False))
    if column_test.button("연결 시험", help="claude 에 짧은 질문을 한 번 보냄 (요금이 조금 듦)"):
        with st.spinner("claude 에 묻는 중…"):
            check_result = run_server_action(lambda: api.check_ai(run_test=True))
    if check_result:
        _show_check(check_result)
    st.caption("모델 · CLI 명령 · 기다리는 시간 같은 값은 [설정 (app.ini)] 의 ai 탭에서 바꿉니다 (서버 다시 시작).")

    off_projects = current.get("offProjects") or []
    st.markdown("**AI 를 끈 프로젝트**: " + (", ".join(off_projects) if off_projects else "없음"))
    st.caption("프로젝트별 끄기는 그 프로젝트의 PM 이 웹 화면 [관리 > 감사 로그]에서 바꿉니다. 사용량은 [감사 로그] 화면에서 종류 'AI 전체'로 조회하세요.")


def _show_check(check: dict):
    rows = {
        "CLI 명령": f"{check.get('cliCmd')} → {check.get('cliPath') or '찾을 수 없음'}",
        "CLI 버전": f"{check.get('version') or '-'} ({'준비됨' if check.get('ready') else '준비 안 됨'})",
        "인증": "API 키 (환경 변수)" if check.get("auth") == "api_key" else "claude 로그인 (/login)",
        "모델": check.get("model") or "CLI 기본",
        "쓸 옵션": " ".join(check.get("options") or []) + (" (지시문은 질문 앞에)" if check.get("systemInPrompt") else ""),
    }
    for label, value in rows.items():
        st.markdown(f"**{label}** : {value}")
    test = check.get("test")
    if test:
        if test["ok"]:
            st.success(f"연결 시험 성공 — {test['elapsedMs'] / 1000:.1f}초, 모델 {test.get('model') or '-'}, 답: {test['reply'][:80]}")
        else:
            st.error(f"연결 시험 실패 — {test['error']}")

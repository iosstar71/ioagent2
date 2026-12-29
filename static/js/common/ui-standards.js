// =============================================================================
// 버튼 · 바로가기 스타일 표준
// -----------------------------------------------------------------------------
//  모든 화면의 .btn 버튼을 "기능"에 따라 같은 색상·모양으로 표시합니다.
//   save       : 저장 · 적용 · 반영 · 그 창의 주된 동작          (파랑, 채움)
//   refresh    : 새로고침 · 동기화 · 다시 계산                 (파랑, 테두리)
//   add        : 추가 · 등록 · 만들기 · 작성                  (파랑, 채움)
//   delete     : 한 건 삭제 🗑 — ButtonStandard.del 만 부름   (줄 안 = 빨간 아이콘만, 글자가 있으면 빨간 글자 + 테두리)
//   danger     : 전체 삭제 · 초기화처럼 되돌리기 어려운 것     (빨강, 채움)
//   close      : ✕ 창 닫기 · 목록에서 빼기(takeOff, 자료는 남음) (회색 아이콘만)
//   warn       : 주의가 필요한 동작 (잠금 · 암호 초기화)    (주황, 채움)
//   cancel     : 취소 · 닫기 · 돌아가기                       (회색, 테두리)
//   nav        : 화면 이동 · 보기 · 바로가기                   (남색, 연한 배경)
//   excel-down / excel-up : 엑셀 다운로드(초록 채움) / 엑셀 업로드(초록 테두리)
//   word-down  / word-up  : 워드 다운로드(파랑 채움) / 워드 업로드(파랑 테두리)
//   json-down  / json-up  : JSON 다운로드(회색 채움) / JSON 업로드(회색 테두리)
//   file-down  : 그 밖의 다운로드 (파워포인트 · HTML)            (회색, 테두리)
//   neutral    : 수정 · 편집 · 변경 · 복사 · 채우기 같은 보조 동작                              (회색, 테두리)
//  ※ HTML 에서 data-btn="종류" 로 직접 지정할 수 있으며, 지정이 없으면 문구·동작으로 자동 분류합니다.
// =============================================================================
var ButtonStandard = {
  TYPES: ["save", "refresh", "add", "delete", "danger", "close", "warn", "cancel", "nav", "excel-down", "excel-up", "word-down", "word-up", "json-down", "json-up", "file-down", "neutral"],
  COLORS: { "btn-danger": "danger", "btn-warning": "warn", "btn-primary": "save", "btn-success": "save", "btn-secondary": "neutral", "btn-outline": "neutral", "btn-info": "neutral" },
  STYLE_PROPS: ["background", "background-color", "color", "border-color", "border"],

  _icon(type, icon, word, click, args, o) {
    const t = o.title || word;
    return `<button type="button" class="btn ${o.xs ? "btn-xs" : "btn-sm"}${o.text ? "" : " btn-ico"}${o.cls ? " " + o.cls : ""}" data-btn="${type}" data-click="${click}" data-click-args="${args}"`
      + ` title="${escapeAttr(I18N.t(t))}" aria-label="${escapeAttr(I18N.t(word))}"${o.off ? " disabled" : ""}>${Icons.svg(icon)}${o.text ? `<span>${escapeHtml(I18N.t(word))}</span>` : ""}</button>`;
  },
  // 한 건 삭제 단추 — 모든 화면이 이것만 부름 (args = UiEvents.args(...)). o: { title, text(글자도 보임), off(못 누름), xs, cls }
  del(click, args, o) { return this._icon("delete", "🗑", "삭제", click, args, o || {}); },
  // 목록에서 빼기 (자료는 남음 — 참석자 · 연결한 Task · 보고서 항목)
  takeOff(click, args, title) { return this._icon("close", "✕", "빼기", click, args, { title, xs: true }); },

  classify(btn) {
    const text = (btn.getAttribute("data-label-ko") || btn.textContent || "").replace(/\s+/g, " ").trim();
    const oc = UiEvents.describe(btn);
    const t = text + " " + oc;
    const has = re => re.test(t);
    const up = /업로드|올리기|올려|로드|복원|Upload|Restore|Load|\.click\(\)/i.test(t);
    const down = /다운|내려받|Download|export/i.test(t);
    if (/변경 취소|Discard/i.test(text)) return "cancel";
    if (/암호 초기화|비번 초기화|🔄 초기화/.test(text) || /resetProjectUserPassword/.test(oc)) return "warn";
    if (/엑셀|XLSX|Excel|xlsx/i.test(t)) return up && !/download|Download|다운/.test(text) ? "excel-up" : "excel-down";
    if (/워드|Word|exportDocx|exportMeetingDocx|downloadDocx/i.test(t)) return up && !down ? "word-up" : "word-down";
    if (/JSON|json|백업 다운|DDL/i.test(t) && (up || down)) return up && !/다운|Download/i.test(text) ? "json-up" : "json-down";
    if (/^[✕×]$/.test(text)) return "close";
    if (has(/초기화|전체 삭제|완전 삭제|Delete all|Reset|Clear|clearAll/) && !/선택 해제/.test(text)) return "danger";
    if (has(/삭제|🗑|Delete|delete|remove/) && !/선택 해제/.test(text)) return "delete";
    if (has(/잠금|Lock/)) return "warn";
    if (/다운로드|Download/i.test(text) && !/업로드|Upload/i.test(text)) return "file-down";
    if (/취소|닫기|작업자 선택으로|멤버 선택으로|Cancel|Close|Back to/i.test(text)) return "cancel";
    if (/저장|작성 완료|적용|반영|작업자 선택|멤버 선택|확인|변경$|전송|완료$|Save|Apply|Login|Complete|Send|Done|^OK$/i.test(text)) return "save";
    if (/새로고침|동기화|다시 불러|재계산|다시 계산|재확인|재연결|연결 테스트|업데이트|Refresh|Sync|Recalc|Reconnect|Test Connection/i.test(text)) return "refresh";
    if (/^[➕+＋]|추가|등록|만들기|작성|게시|Add|Register|Generate|Post|New/i.test(text)) return "add";
    if (/이동|보기|열기|바로가기|미리보기|📍|도움말|◀|▶|Go to|View|Open|Preview|Help/i.test(text)) return "nav";
    if (/설정|회의록|Settings|Minutes/i.test(text)) return "nav";
    if (/전체 선택|선택 해제|수정|편집|✏️|복사|채우기|옮기기|맞추기|매기기|정리|PPT|Select|Edit|Copy|Fill|Move|Renumber/i.test(text)) return "neutral";
    return null;
  },

  apply(root) {
    const scope = root && root.querySelectorAll ? root : document;
    const list = scope.matches && scope.matches(".btn") ? [scope] : [];
    scope.querySelectorAll(".btn").forEach(b => list.push(b));
    list.forEach(btn => {
      if (btn.classList.contains("tab-btn") || btn.closest(".tab-bar")) return;
      let type = btn.getAttribute("data-btn");
      if (!type) {
        type = this.classify(btn) || this.COLORS[Object.keys(this.COLORS).find(c => btn.classList.contains(c))];
        if (!type) return;
        btn.setAttribute("data-btn", type);
      }
      if (btn.getAttribute("data-btn-styled") === "1") return;
      // 색은 종류(data-btn) 하나로 — 색 클래스가 남으면 테마마다 다르게 보임 (Dark · Pop)
      btn.classList.remove(...Object.keys(this.COLORS));
      // 기능 색상이 적용되도록 개별 인라인 색상 지정 제거 (크기·여백은 유지)
      this.STYLE_PROPS.forEach(p => btn.style.removeProperty(p));
      btn.setAttribute("data-btn-styled", "1");
    });
  },

  init() {
    this.apply(document.body);
    if (typeof MutationObserver === "undefined") return;
    let pending = null;
    new MutationObserver(muts => {
      if (pending) return;
      pending = setTimeout(() => {
        pending = null;
        muts.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) this.apply(n); }));
        this.apply(document.body);
      }, 30);
    }).observe(document.body, { childList: true, subtree: true });
  }
};
window.ButtonStandard = ButtonStandard;

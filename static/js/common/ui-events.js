// =============================================================================
// 화면 이벤트 연결 (CSP script-src 'self' 대응)
// -----------------------------------------------------------------------------
//  HTML 안의 onclick="..." 같은 인라인 스크립트는 콘텐츠 보안 정책(CSP)에서 차단되므로
//  모든 화면 동작을 아래 선언형 속성으로 연결합니다.
//
//    data-click="객체.함수"             실행할 함수 (전역 객체/함수 경로)
//    data-click-args='["값", 1]'        인자 (JSON 배열)
//      특수 인자: "$value" 입력값 · "$trim" 앞뒤 공백 제거 입력값 · "$num" 숫자 입력값(없으면 0)
//                 "$int" 정수 입력값 · "$checked" 체크 여부 · "$split" 쉼표 구분 목록
//                 "$event" 이벤트 객체 · "$this" 요소 자체
//    data-click-key="Enter"             (키 이벤트) 해당 키일 때만 실행
//    data-click-stop="1"                상위 요소의 같은 이벤트 처리 중단 (stopPropagation)
//    data-click-prevent="1"             기본 동작 취소 (preventDefault)
//  지원 이벤트: click · change · input · keydown · keyup · keypress
//  자바스크립트 템플릿에서는 UiEvents.args(...) 로 인자 속성 값을 만듭니다.
//
//  ※ 이 파일은 다른 js 파일보다 먼저 로드합니다. (index.html 스크립트 목록 첫 줄)
// =============================================================================
// 날짜 칸에 자판으로 쓸 때: 브라우저는 월 · 일 · 연도 한 자리를 칠 때마다 "바뀜"을 알림 — 그때마다 저장하고 화면을 다시 그리면
//  쓰던 칸이 사라져 "05" 만 쳐도 5월로 저장되고 나머지는 들어가지 않음(연도 첫 자리에서는 0002년). 다 쓰고 칸을 떠날 때(또는 Enter · 단축키) 한 번만 알림
//  자판을 쓰지 않고 달력에서 고른 값은 그대로 바로 반영
var DateTyping = {
  _el: null, _from: "", _changed: false,
  _isDate(el) { return !!el && el.tagName === "INPUT" && /^(date|month|week|time|datetime-local)$/.test(el.type); },
  init() {
    window.addEventListener("keydown", e => this._key(e), true);
    window.addEventListener("change", e => {
      if (!e.isTrusted || e.target !== this._el) return;
      this._changed = true;
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener("focusout", e => { if (e.target === this._el) this.done(); }, true);
  },
  _key(e) {
    if (["Control", "Shift", "Alt", "Meta", "Tab", "Escape"].indexOf(e.key) !== -1) return;   // Tab · Esc 는 칸을 떠날 때 처리
    if (e.key === "Enter" || e.ctrlKey || e.metaKey || e.altKey) { if (e.target === this._el) this.done(); return; }
    if (!this._isDate(e.target) || e.target === this._el) return;
    this._el = e.target; this._from = e.target.value; this._changed = false;
  },
  // 다 썼음: 온전한 날짜(또는 모두 지움)면 "바뀜"을 한 번 알리고, 쓰다 만 날짜 · 있을 수 없는 연도면 원래 값으로
  done() {
    const el = this._el, changed = this._changed;
    this._el = null;
    if (!el) return;
    const bad = el.validity.badInput || (/^date/.test(el.type) && el.value && !/^(19|20|21)\d\d-/.test(el.value));
    if (bad) {
      el.value = this._from;
      showToast(I18N.t("⚠️ 날짜를 끝까지 쓰지 않았거나 연도가 맞지 않아 원래 값으로 되돌렸습니다."), "warning");
    } else if (changed && el.value !== this._from) el.dispatchEvent(new Event("change", { bubbles: true }));
  }
};
window.DateTyping = DateTyping;

var UiEvents = {
  TYPES: ["click", "change", "input", "keydown", "keyup", "keypress"],

  // 템플릿용: 인자 배열 → HTML 속성에 안전한 JSON 문자열
  args(...list) {
    return escapeAttr(JSON.stringify(list));
  },

  init() {
    if (this._ready) return;
    this._ready = true;
    DateTyping.init();
    this.TYPES.forEach(type => document.addEventListener(type, e => this.dispatch(type, e), false));
    window.addEventListener("unhandledrejection", e => this._failed(e.reason));   // 확인 창 · 타이머에서 시작한 작업
  },

  // const 로 만든 전역은 window 에 없어 이름마다 적음
  CONST_ROOTS: { BackupHistoryManager: () => BackupHistoryManager, DbConnector: () => DbConnector, ExcelSync: () => ExcelSync, ReportExporter: () => ReportExporter, SmartMergeCenter: () => SmartMergeCenter, JsonCollabManager: () => JsonCollabManager, GanttRenderer: () => GanttRenderer, DashboardChart: () => DashboardChart, WBSEngine: () => WBSEngine, DocxBuilder: () => DocxBuilder },
  // 전역 이름 해석 (var/function 은 window 에, const/let 은 아래 목록으로)
  root(name) {
    if (name in window) return window[name];
    const get = this.CONST_ROOTS[name];
    return get ? get() : undefined;
  },

  resolve(path) {
    const parts = String(path || "").split(".");
    let owner = null;
    let cur = this.root(parts[0]);
    for (let i = 1; i < parts.length && cur !== undefined && cur !== null; i++) {
      owner = cur;
      cur = cur[parts[i]];
    }
    return typeof cur === "function" ? { fn: cur, owner: owner || window } : null;
  },

  _arg(v, el, e) {
    if (typeof v !== "string" || v.charAt(0) !== "$") return v;
    switch (v) {
      case "$value": return el.value;
      case "$trim": return String(el.value || "").trim();
      case "$num": return parseFloat(el.value) || 0;
      case "$int": return parseInt(el.value, 10);
      case "$checked": return !!el.checked;
      case "$split": return String(el.value || "").split(",").map(s => s.trim()).filter(Boolean);
      case "$event": return e;
      case "$this": return el;
    }
    return v;
  },

  run(el, type, e) {
    const path = el.getAttribute("data-" + type);
    const target = this.resolve(path);
    if (!target) {
      console.error(`[UiEvents] 함수를 찾을 수 없습니다: ${path}`);
      return;
    }
    let raw = [];
    const a = el.getAttribute(`data-${type}-args`);
    if (a) {
      try { raw = JSON.parse(a); } catch (err) { console.error("[UiEvents] 인자 형식 오류:", a); return; }
    }
    const args = (Array.isArray(raw) ? raw : [raw]).map(v => this._arg(v, el, e));
    return target.fn.apply(target.owner, args);
  },

  // 처리 중에 난 오류는 조용히 넘기지 않음 — 콘솔 + 알림 (취소는 오류가 아님, 같은 내용은 3초에 한 번)
  _failed(err) {
    if (err && err.name === "AbortError") return;
    console.error("[UiEvents]", err);
    const m = String((err && err.message) || err || ""), now = Date.now();
    if (this._lastFail && this._lastFail.m === m && now - this._lastFail.at < 3000) return;
    this._lastFail = { m, at: now };
    showToast(I18N.tf("⚠️ 작업을 끝내지 못했습니다: {m}", { m }), "error");
  },

  // 작업 중인 버튼은 다시 눌리지 않음: 결과가 Promise 면 끝날 때까지,
  // 다운로드 · 내보내기 버튼(data-btn="...-down", data-busy)은 최소 0.9초 동안 잠그고 돌아가는 표시
  _busy(el, result) {
    if (!el || el.tagName !== "BUTTON") return;
    const isPromise = result && typeof result.then === "function";
    const lock = isPromise || /-down$/.test(el.getAttribute("data-btn") || "") || el.hasAttribute("data-busy");
    if (!lock) return;
    el.classList.add("is-busy"); el.setAttribute("aria-busy", "true");
    const done = () => { el.classList.remove("is-busy"); el.removeAttribute("aria-busy"); };
    const minWait = new Promise(r => setTimeout(r, 900));
    Promise.all([isPromise ? result.catch(err => this._failed(err)) : null, minWait]).then(done);
  },
  // 숫자 칸(min · max)과 필수 칸(required): 벗어나면 빨간 테두리 + 안내 (값은 각 화면 규칙대로 처리)
  _validate(el) {
    if (!el || el.tagName !== "INPUT") return;
    let msg = "";
    if (el.required && !String(el.value).trim()) msg = "필수 입력입니다";
    else if (el.type === "number" && el.value !== "") {
      const v = parseFloat(el.value), lo = el.min !== "" ? parseFloat(el.min) : null, hi = el.max !== "" ? parseFloat(el.max) : null;
      if (isNaN(v) || (lo !== null && v < lo) || (hi !== null && v > hi)) msg = `${lo !== null ? lo : ""} ~ ${hi !== null ? hi : ""} 사이 값`;
    }
    if (msg) UiForm.invalid(el, msg); else UiForm.clear(el);
  },

  dispatch(type, e) {
    if ((type === "input" || type === "change") && e.target && e.target.tagName === "INPUT") this._validate(e.target);
    let el = e.target;
    while (el && el !== document && el.nodeType === 1) {
      if (el.hasAttribute("data-" + type)) {
        const key = el.getAttribute(`data-${type}-key`);
        if (!key || key.split("|").indexOf(e.key) !== -1) {
          if (type === "click" && el.tagName === "A" && el.getAttribute("href") === "#") e.preventDefault();
          if (el.hasAttribute(`data-${type}-prevent`)) e.preventDefault();
          if (type === "click" && el.classList && el.classList.contains("is-busy")) { e.preventDefault(); break; }
          try {
            const result = this.run(el, type, e);
            if (type === "click") this._busy(el, result);
          } catch (err) {
            this._failed(err);
          }
          if (el.hasAttribute(`data-${type}-stop`)) break;
        }
      }
      el = el.parentNode;
    }
  },

  // 버튼 분류·탭 활성 표시용: 연결된 동작을 문자열로 (이전 onclick 속성 문자열 대체)
  describe(el, type = "click") {
    if (!el) return "";
    return `${el.getAttribute("data-" + type) || ""}(${el.getAttribute(`data-${type}-args`) || ""})`;
  }
};

function escapeAttr(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// -----------------------------------------------------------------------------
// 여러 문장으로 된 이전 인라인 동작을 함수로 옮긴 공통 처리기
// -----------------------------------------------------------------------------
var UiH = {
  // 표 편집용 배열 (const/let 전역은 window 에 없으므로 직접 참조)
  _array(name) {
    switch (name) {
      case "wbsData": return wbsData;
      case "subsystemsMeta": return subsystemsMeta;
      case "standardDeliverablesMeta": return standardDeliverablesMeta;
      case "projectUsers": return projectUsers;
      case "deliverablesData": return deliverablesData;
      case "reqMasterData": return reqMasterData;
      case "vocData": return vocData;
      case "_editingSdlcPhasesTemp": return _editingSdlcPhasesTemp;
      case "projectConfig.holidays": return projectConfig.holidays;
    }
    throw new Error("UiH: 알 수 없는 데이터 " + name);
  },
  _after(fns) {
    fns.forEach(n => {
      const t = UiEvents.resolve(n);
      if (t) t.fn.call(t.owner);
    });
  },
  // 표의 한 칸 수정: UiH.set("wbsData", 3, "name", 값, "persistChanges", ...)
  set(name, idx, field, value, ...after) {
    const arr = this._array(name);
    if (!arr || !arr[idx]) return false;
    // 진척률(계획·실적)은 0~100, 가중치는 0 이상만 — 범위를 벗어나면 저장하지 않고 원래 값으로 되돌림
    const bad = (this.PCT_FIELDS.indexOf(field) !== -1 && !this.validPct(value)) || (field === "weight" && !(Number(value) >= 0));
    if (bad) {
      showToast(field === "weight" ? "⚠️ 가중치는 0 이상으로 입력하세요." : "⚠️ 진척률은 0 ~ 100 사이로 입력하세요. (마이너스·100 초과 불가)");
      const redraw = { wbsData: "renderWbsTable" }[name];
      const t = redraw && UiEvents.resolve(redraw);
      if (t) t.fn.call(t.owner);
      return false;
    }
    const before = arr[idx][field];
    arr[idx][field] = value;
    if (name === "wbsData" && field === "aProg") fillActualDates(arr[idx], before);   // 실적 > 0 → 실제 시작일, 100% → 실제 종료일
    if (name === "wbsData" && field === "aEnd" && value && !Metrics.taskDoneDay(arr[idx])) showToast(I18N.tf("ℹ️ 실제 종료일을 넣었지만 실적이 {p}% 라 아직 완료가 아닙니다. 끝난 Task 면 실적을 100% 로 넣으세요.", { p: parseFloat(arr[idx].aProg) || 0 }));
    this._after(after);
    return true;
  },
  PCT_FIELDS: ["aProg", "pProg"],
  validPct(v) { const n = Number(v); return v !== "" && v !== null && !isNaN(n) && n >= 0 && n <= 100; },
  // 표의 한 행 삭제: UiH.removeAt("vocData", 3, "VocList.render", ...)
  removeAt(name, idx, ...after) {
    const arr = this._array(name);
    if (!arr) return;
    if (!Permission.canDeleteRow(name, arr[idx])) return;
    arr.splice(idx, 1);
    this._after(after);
  },

  clickEl(id) { const el = document.getElementById(id); if (el) el.click(); },
  focusEl(id) { const el = document.getElementById(id); if (el) el.focus(); },
  // 멤버 ID 칸에서 Enter: 암호를 묻지 않는 방식이면 바로 시작, 아니면 암호 칸으로
  loginEmpKeys(e) {
    if (e.key !== "Enter") return;
    if (AuthManager.lockMode === "LOGIN" && AuthManager.idOnlyLogin && AuthManager.idOnlyLogin()) AuthManager.unlock();
    else this.focusEl("inputSecurityPassword");
  },
  loginKeys(e) {
    if (e.key === "Enter") AuthManager.unlock();
    else if (e.key === "Escape") AuthManager.cancelUnlock();
  },
  domainFilter(domainId, subsysId, renderFn) {
    onDomainFilterChanged(domainId, subsysId);
    this._after([renderFn]);
  },
  rebuildToast(msg) { rebuildAll(); showToast(msg); },
  setValueRun(id, value, fn) {
    const el = document.getElementById(id);
    if (el) el.value = value;
    this._after([fn]);
  },
  meetingDiscard() {
    MeetingManager.discardDraft();
    MeetingManager.render();
  }
};

window.UiEvents = UiEvents;
window.UiH = UiH;
window.escapeAttr = escapeAttr;
UiEvents.init();

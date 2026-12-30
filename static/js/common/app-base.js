// [Project Mgmt] 공통 기반: 버전 · 알림(토스트) · 확인 창 · HTML 이스케이프
// =============================================================================
// Project Mgmt - 코어 앱 엔진
// =============================================================================
// 제품 이름·버전은 app.ini → js/app-config.js (APP_CONFIG) 에서 읽음
const APP_VERSION = (function () {
  const c = APP_CONFIG;
  // 사내 표시 이름: PM Hub · 브랜드 · 판: IOSTAR-PM Standalone
  const name = c.displayName || c.productName || "PM Hub";
  const brand = c.brand || "IOSTAR-PM";
  const edName = c.editionName || "Simple";
  return { version: c.version, variant: edName, name, brand, product: `${brand} ${edName}`,
    title: `${brand} ${edName} v${c.version}`, edition: c.edition || "STANDALONE", editionName: edName };
})();

// 인페이지 토스트 알림 및 비차단 확인 모달 헬퍼
let _confirmCallback = null;
// 알림 (2026-11 사용자와 정함): 한 번에 하나만, 지금 화면 제목 줄 바로 아래 가운데에 글 길이만큼의 상자
//  일상(완료 · 안내) 3초 · 주의 6초 뒤 사라짐, 오류는 ✕ 를 누를 때까지 — 오류가 떠 있는 동안 다른 메시지는 오류를 덮지 않고 닫은 뒤에 보임
//  색은 아이콘 · 글자에만 (오류만 연한 빨강 바탕), 앞 표시는 테마와 상관없이 선 아이콘
//  종류: showToast(글, "warning" | "error") 또는 글 맨 앞 기호(⚠️ = 주의, ⛔ ❌ 🚫 = 오류)
var Notice = {
  TIME: { info: 3000, warn: 6000 },
  ICON: { info: "🔔", warn: "⚠", error: "⛔" },
  _cur: null,       // { el, kind }
  _pending: null,   // 오류가 떠 있는 동안 들어온 마지막 일상 · 주의 메시지
  kindOf(msg, kind) {
    if (kind === "error" || /^\s*(⛔|❌|🚫)/.test(msg)) return "error";
    if (kind === "warning" || kind === "warn" || /^\s*⚠/.test(msg)) return "warn";
    return "info";
  },
  // 글 맨 앞 이모지는 앞 표시 아이콘과 겹치므로 뺌
  _text(msg) { return msg.replace(/^\s*(?:[\u2190-\u2BFF\u2600-\u27BF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|\uD83E[\uDD00-\uDFFF])[\uFE0F\u200D]*\s*/, ""); },
  show(message, kind) {
    const msg = String(message == null ? "" : message), k = this.kindOf(msg, kind);
    if (this._cur && this._cur.kind === "error" && k !== "error") { this._pending = { msg, k, at: Date.now() }; return; }
    this._render(msg, k);
  },
  _host() {
    let c = document.getElementById("toastContainer");
    if (!c) { c = document.createElement("div"); c.id = "toastContainer"; document.body.appendChild(c); }
    c.className = "notice-host";
    c.setAttribute("data-icons-skip", "");
    return c;
  },
  // 자리: 지금 화면의 고정 칸(제목 줄 · 서브탭) 바로 아래, 제목 시작 자리. 대화 상자 · 로그인 화면처럼 제목 줄이 안 보이면 화면 위 왼쪽
  _place(c) {
    const pane = document.querySelector(".tab-pane.active");
    const heads = pane ? Array.prototype.filter.call(pane.querySelectorAll(":scope > .sub-header-bar, :scope > .master-subtab-bar"), e => e.offsetParent !== null) : [];
    const modal = Array.prototype.some.call(document.querySelectorAll(".modal-overlay, .security-lock-overlay"), m => getComputedStyle(m).display !== "none" && m.offsetParent !== null);
    const last = heads.length && !modal ? heads[heads.length - 1].getBoundingClientRect() : null;
    const box = pane && !modal ? pane.getBoundingClientRect() : null;
    c.style.setProperty("--nt-top", (last && last.bottom > 0 ? Math.round(last.bottom + 6) : 16) + "px");
    // 가로: 화면 제목이 시작하는 자리(제목 줄의 첫 글자)에 맞춤. 제목 줄이 없으면 화면 왼쪽 + 여백
    const title = heads.length && !modal ? (heads[0].querySelector("h1, h2, h3") || heads[0].firstElementChild || heads[0]) : null;
    const left = title ? title.getBoundingClientRect().left : (box ? box.left + 16 : 16);
    c.style.setProperty("--nt-left", Math.round(Math.max(8, left)) + "px");
    c.style.setProperty("--nt-maxw", Math.round(Math.max(240, (box ? box.right : window.innerWidth) - left - 24)) + "px");
  },
  _render(msg, k) {
    const c = this._host();
    this._place(c);
    if (this._cur) { clearTimeout(this._cur.timer); this._cur.el.remove(); }
    const el = document.createElement("div");
    el.className = `notice-box notice-${k}`;
    el.setAttribute("role", k === "error" ? "alert" : "status");
    const ico = document.createElement("span");
    ico.className = "notice-ico";
    ico.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${Icons.MAP[this.ICON[k]] || ""}</svg>`;
    const t = document.createElement("span");
    t.className = "notice-text";
    t.textContent = this._text(msg);
    const x = document.createElement("button");
    x.type = "button";
    x.className = "notice-x";
    x.title = I18N.t("닫기");
    x.textContent = "✕";
    x.addEventListener("click", () => this._close(el));
    el.append(ico, t, x);
    c.appendChild(el);
    const cur = { el, kind: k, timer: 0 };
    if (k !== "error") cur.timer = setTimeout(() => this._close(el), this.TIME[k]);
    this._cur = cur;
  },
  _close(el) {
    if (!this._cur || this._cur.el !== el) { el.remove(); return; }
    clearTimeout(this._cur.timer);
    el.remove();
    const wasError = this._cur.kind === "error";
    this._cur = null;
    // 오류를 닫으면, 그동안 들어온 메시지(10초 안 것)를 이어서 보여 줌
    const p = this._pending;
    this._pending = null;
    if (wasError && p && Date.now() - p.at < 10000) this._render(p.msg, p.k);
  }
};
window.Notice = Notice;
function showToast(message, kind) { Notice.show(message, kind); }
window.alert = showToast;

// 묻는 창: opts = { ok, kind, extra }
//  ok = 단추에 쓸 「할 일」(삭제 · 복원 · 적용 … — 「확인」은 쓰지 않음, docs/BUTTON_NAMES.md)
//  kind = 단추 색: danger(자료가 없어짐) · warn(지금 자료가 바뀜, 되돌릴 수 있음) · 없으면 save
//  extra = 글 아래에 놓을 고르기 칸 (HTML — 값은 그 칸의 모듈이 들고 있음, 예: WbsKeep)
function openConfirmDialog(message, onConfirm, opts) {
  const modal = document.getElementById("confirmDialogModal");
  const msgEl = document.getElementById("confirmDialogMessage");
  if (modal && msgEl) {
    msgEl.textContent = message;
    const box = document.getElementById("confirmDialogExtra");
    box.innerHTML = opts.extra || "";
    box.hidden = !opts.extra;
    if (opts.extra) I18N.translateTree(box);
    const ok = document.getElementById("confirmDialogOkBtn");
    ok.textContent = I18N.t(opts.ok);
    ok.dataset.btn = opts.kind || "save";
    _confirmCallback = onConfirm;
    modal.style.display = "flex";
  } else if (typeof onConfirm === "function") {
    onConfirm();
  }
}
function closeConfirmDialog(confirmed) {
  const modal = document.getElementById("confirmDialogModal");
  if (modal) modal.style.display = "none";
  const cb = _confirmCallback;
  _confirmCallback = null;
  if (confirmed && typeof cb === "function") cb();
}

// 앱 안 입력 대화상자 (브라우저 prompt() 대신): openPromptDialog("제목", "처음 값", 값 => {...}, { ok: "적용", multiline: true })
//  opts.ok = 단추에 쓸 「할 일」 (openConfirmDialog 와 같음). Enter(여러 줄은 Ctrl+Enter) = 그 단추, Esc = 취소. 빈 값은 확인되지 않음
function openPromptDialog(title, value, onOk, opts) {
  let m = document.getElementById("promptDialogModal");
  if (!m) {
    m = document.createElement("div");
    m.className = "modal-overlay"; m.id = "promptDialogModal";
    m.innerHTML = `<div class="modal prompt-modal"><div class="card-title"><span id="promptDialogTitle"></span></div>
      <div id="promptDialogBody"></div><div class="prompt-hint" id="promptDialogHint"></div>
      <div class="prompt-actions"><button type="button" class="btn btn-sm" data-btn="cancel" data-click="closePromptDialog" data-click-args='[false]'>취소</button>
      <button type="button" class="btn btn-sm" data-btn="save" id="promptDialogOkBtn" data-click="closePromptDialog" data-click-args='[true]'></button></div></div>`;
    document.body.appendChild(m);
    m.addEventListener("keydown", e => {
      const f = document.getElementById("promptDialogField");
      if (e.key === "Escape") closePromptDialog(false);
      else if (e.key === "Enter" && (!f || f.tagName !== "TEXTAREA" || e.ctrlKey || e.metaKey)) { e.preventDefault(); closePromptDialog(true); }
    });
  }
  document.getElementById("promptDialogTitle").textContent = title;
  const okText = I18N.t(opts.ok);
  document.getElementById("promptDialogOkBtn").textContent = okText;
  document.getElementById("promptDialogHint").textContent = opts.hint ? I18N.t(opts.hint) : I18N.tf("{key} {ok} · Esc 취소", { key: opts.multiline ? "Ctrl+Enter" : "Enter", ok: okText });
  const body = document.getElementById("promptDialogBody");
  m._checks = !!opts.checks;
  // opts.checks: [{ v, t, checked }] — 여러 개 고르기 (확인하면 고른 값 배열, 하나 이상) · opts.radio: 그 가운데 하나만
  if (opts.checks) {
    body.innerHTML = `<div class="prompt-checks" id="promptDialogChecks">${opts.checks.map(c => `<label class="prompt-check"><input type="${opts.radio ? "radio" : "checkbox"}" name="promptPick" value="${escapeAttr(c.v)}" ${c.checked ? "checked" : ""}> <span>${escapeHtml(c.t)}</span></label>`).join("")}</div>`;
  } else body.innerHTML = opts.multiline ? `<textarea id="promptDialogField" class="prompt-field" rows="5"></textarea>` : `<input id="promptDialogField" class="prompt-field" type="${opts.password ? "password" : "text"}" autocomplete="off">`;
  const f = document.getElementById("promptDialogField") || body.querySelector("input");
  if (!opts.checks) f.value = value == null ? "" : String(value);
  m._onOk = onOk;
  m.style.display = "flex";
  if (I18N.translateTree) I18N.translateTree(m);
  setTimeout(() => { if (!f) return; f.focus(); if (f.select && !opts.checks) f.select(); }, 30);
}
function closePromptDialog(ok) {
  const m = document.getElementById("promptDialogModal");
  if (!m) return;
  const f = document.getElementById("promptDialogField");
  const v = m._checks ? [...document.querySelectorAll("#promptDialogChecks input:checked")].map(x => x.value) : (f ? f.value.trim() : "");
  if (ok && !v.length) { if (m._checks) return showToast("⚠️ 하나 이상 고르세요."); UiForm.invalid(f, "값을 입력하세요"); return; }
  m.style.display = "none";
  const cb = m._onOk; m._onOk = null;
  if (ok && typeof cb === "function") cb(v);
}

// 입력 오류 표시: UiForm.invalid(입력칸, "안내") / UiForm.clear(입력칸) — 빨간 테두리 + 마우스를 올리면 안내
var UiForm = {
  invalid(el, msg) {
    if (!el) return;
    el.classList.add("is-invalid"); el.setAttribute("aria-invalid", "true");
    if (msg) { if (!el.hasAttribute("data-title-orig")) el.setAttribute("data-title-orig", el.getAttribute("title") || ""); el.title = msg; }
  },
  clear(el) {
    if (!el || !el.classList.contains("is-invalid")) return;
    el.classList.remove("is-invalid"); el.removeAttribute("aria-invalid");
    if (el.hasAttribute("data-title-orig")) { el.title = el.getAttribute("data-title-orig"); el.removeAttribute("data-title-orig"); }
  }
};
window.UiForm = UiForm;

// [보안 강화] XSS 공격 방어 문자열 이스케이프 함수
function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

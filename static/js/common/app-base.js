// [Project Mgmt] 공통 기반: 버전 · 알림(토스트) · 확인 창 · HTML 이스케이프
// =============================================================================
// Project Mgmt - 코어 앱 엔진
// =============================================================================
// 제품 이름·버전은 app.ini → js/app-config.js (APP_CONFIG) 에서 읽음
const APP_VERSION = (function () {
  const c = typeof APP_CONFIG !== "undefined" ? APP_CONFIG : { brand: "IOSTAR-PM", displayName: "PM Hub", version: "1.0.0", edition: "STANDALONE", editionName: "Standalone" };
  // 사내 표시 이름: PM Hub · 브랜드 · 판: IOSTAR-PM Standalone
  const name = c.displayName || c.productName || "PM Hub";
  const brand = c.brand || "IOSTAR-PM";
  const edName = c.editionName || "Simple";
  return { version: c.version, variant: edName, name, brand, product: `${brand} ${edName}`,
    title: `${brand} ${edName} v${c.version}`, edition: c.edition || "STANDALONE", editionName: edName };
})();

// 인페이지 토스트 알림 및 비차단 확인 모달 헬퍼
let _confirmCallback = null;
// 알림 — 종류마다 자리가 다름 (2026-11 사용자와 정함)
//  일상(완료 · 안내, 짧은 글): 지금 화면 제목 줄의 저장 상태 자리에 쨍한 색 글상자로 몇 초
//  주의 · 긴 안내: 화면 가운데, 몇 초 뒤 사라짐 · 오류: 화면 가운데, ✕ 를 누를 때까지 — 가운데 상자는 늘 ✕ 가 있음
//  종류: showToast(글, "warning" | "error") 또는 글 맨 앞 기호(⚠️ = 주의, ⛔ ❌ 🚫 = 오류)
var Notice = {
  LINE_MAX: 60,   // 이보다 긴 일상 메시지는 제목 줄에 다 안 들어가므로 가운데 상자로
  kindOf(msg, kind) {
    if (kind === "error" || /^\s*(⛔|❌|🚫)/.test(msg)) return "error";
    if (kind === "warning" || kind === "warn" || /^\s*⚠/.test(msg)) return "warn";
    return "info";
  },
  // 대화 상자가 열려 있으면 제목 줄이 가려지므로 가운데 상자로
  _modalOpen() {
    return Array.prototype.some.call(document.querySelectorAll(".modal-overlay"), m => m.offsetParent !== null && getComputedStyle(m).display !== "none");
  },
  _titleSlot() {
    if (this._modalOpen()) return null;
    const pane = document.querySelector(".tab-pane.active");
    return pane ? Array.prototype.find.call(pane.querySelectorAll(".sync-toolbar"), e => e.offsetParent !== null) || null : null;
  },
  show(message, kind) {
    const msg = String(message == null ? "" : message), k = this.kindOf(msg, kind);
    const slot = k === "info" && msg.length <= this.LINE_MAX ? this._titleSlot() : null;
    return slot ? this._line(slot, msg) : this._box(msg, k);
  },
  _line(slot, msg) {
    slot.querySelectorAll(".notice-line").forEach(e => e.remove());
    const el = document.createElement("span");
    el.className = "notice-line";
    el.setAttribute("role", "status");
    // 앞의 종 아이콘: 원래 있던 「저장됨」 같은 글과 한눈에 구분되도록 (글자 없이 아이콘만 — 짧게)
    const tag = document.createElement("span");
    tag.className = "notice-tag";
    tag.setAttribute("aria-hidden", "true");
    tag.textContent = "🔔";
    const t = document.createElement("span");
    t.className = "notice-msg";
    t.textContent = msg;
    el.append(tag, t);
    el.title = msg;
    slot.insertBefore(el, slot.firstChild);
    slot.classList.add("has-notice");
    setTimeout(() => { el.remove(); if (!slot.querySelector(".notice-line")) slot.classList.remove("has-notice"); }, 3500);
  },
  _box(msg, k) {
    let c = document.getElementById("toastContainer");
    if (!c) { c = document.createElement("div"); c.id = "toastContainer"; document.body.appendChild(c); }
    c.className = "notice-center";
    const el = document.createElement("div");
    el.className = `notice-box notice-${k}`;
    el.setAttribute("role", k === "error" ? "alert" : "status");
    const t = document.createElement("div");
    t.className = "notice-text";
    t.textContent = msg;
    const x = document.createElement("button");
    x.type = "button";
    x.className = "notice-x";
    x.title = "닫기";
    x.textContent = "✕";
    x.addEventListener("click", () => el.remove());
    el.append(t, x);
    c.appendChild(el);
    if (k !== "error") setTimeout(() => el.remove(), 5000);
  }
};
window.Notice = Notice;
function showToast(message, kind) { Notice.show(message, kind); }
window.alert = showToast;

function openConfirmDialog(message, onConfirm) {
  const modal = document.getElementById("confirmDialogModal");
  const msgEl = document.getElementById("confirmDialogMessage");
  if (modal && msgEl) {
    msgEl.textContent = message;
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

// 앱 안 입력 대화상자 (브라우저 prompt() 대신): openPromptDialog("제목", "처음 값", 값 => {...}, { multiline: true })
//  Enter(여러 줄은 Ctrl+Enter) = 확인, Esc = 취소. 빈 값은 확인되지 않음
function openPromptDialog(title, value, onOk, opts = {}) {
  let m = document.getElementById("promptDialogModal");
  if (!m) {
    m = document.createElement("div");
    m.className = "modal-overlay"; m.id = "promptDialogModal";
    m.innerHTML = `<div class="modal prompt-modal"><div class="card-title"><span id="promptDialogTitle"></span></div>
      <div id="promptDialogBody"></div><div class="prompt-hint" id="promptDialogHint"></div>
      <div class="prompt-actions"><button type="button" class="btn btn-secondary btn-sm" data-click="closePromptDialog" data-click-args='[false]'>취소</button>
      <button type="button" class="btn btn-primary btn-sm" data-click="closePromptDialog" data-click-args='[true]'>확인</button></div></div>`;
    document.body.appendChild(m);
    m.addEventListener("keydown", e => {
      const f = document.getElementById("promptDialogField");
      if (e.key === "Escape") closePromptDialog(false);
      else if (e.key === "Enter" && (!f || f.tagName !== "TEXTAREA" || e.ctrlKey || e.metaKey)) { e.preventDefault(); closePromptDialog(true); }
    });
  }
  document.getElementById("promptDialogTitle").textContent = title;
  document.getElementById("promptDialogHint").textContent = opts.multiline ? "Ctrl+Enter 확인 · Esc 취소" : "Enter 확인 · Esc 취소";
  const body = document.getElementById("promptDialogBody");
  m._checks = !!opts.checks;
  // opts.checks: [{ v, t, checked }] — 여러 개 고르기 (확인하면 고른 값 배열, 하나 이상)
  if (opts.checks) {
    body.innerHTML = `<div class="prompt-checks" id="promptDialogChecks">${opts.checks.map(c => `<label class="prompt-check"><input type="checkbox" value="${escapeAttr(c.v)}" ${c.checked ? "checked" : ""}> <span>${escapeHtml(c.t)}</span></label>`).join("")}</div>`;
    if (opts.hint) document.getElementById("promptDialogHint").textContent = opts.hint;
  } else body.innerHTML = opts.multiline ? `<textarea id="promptDialogField" class="prompt-field" rows="5"></textarea>` : `<input id="promptDialogField" class="prompt-field" type="text">`;
  const f = document.getElementById("promptDialogField") || body.querySelector("input");
  if (!opts.checks) f.value = value == null ? "" : String(value);
  m._onOk = onOk;
  m.style.display = "flex";
  if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(m);
  setTimeout(() => { if (!f) return; f.focus(); if (f.select && !opts.checks) f.select(); }, 30);
}
function closePromptDialog(ok) {
  const m = document.getElementById("promptDialogModal");
  if (!m) return;
  const f = document.getElementById("promptDialogField");
  const v = m._checks ? [...document.querySelectorAll("#promptDialogChecks input:checked")].map(x => x.value) : (f ? f.value.trim() : "");
  if (ok && !v.length) { if (m._checks) return showToast("⚠️ 하나 이상 고르세요."); if (typeof UiForm !== "undefined") UiForm.invalid(f, "값을 입력하세요"); return; }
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

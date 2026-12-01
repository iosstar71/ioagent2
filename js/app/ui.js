// =============================================================================
// IOSTAR-Lens — 화면 공통 (SimpleL 과 같은 규칙)
//  - 브라우저 alert / confirm / prompt 대신 앱 안 창(LensDialog)
//  - 알림은 한 번에 하나, 화면 제목 줄 아래 왼쪽 (일상 3초 · 주의 6초 · 오류는 ✕ 까지)
//  - 테마 2가지(밝음 기본 · 어두움), 글자 크기는 --fs-scale 하나만 바꿈
//  - 인라인 onclick 없이 data-act 속성 + 한 곳에서 처리(LensUi.on)
// =============================================================================
var LensUi = {
  // 분석용 테마 2가지 — 화면 틀은 무채색, 색은 그래프 자료에만 (css/lens.css 머리 설명)
  THEMES: [
    { id: "light", name: "밝음", note: "기본 · 보고 · 인쇄" },
    { id: "dark", name: "어두움", note: "관제 화면 · 큰 모니터" }
  ],
  SCALES: [{ v: 1, name: "보통" }, { v: 1.15, name: "크게" }, { v: 1.3, name: "아주 크게" }],
  KEY: "IOSTAR_LENS_UI",
  acts: {},

  esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },
  $(sel, root) { return (root || document).querySelector(sel); },
  $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); },

  pref(k, v) {
    let o = {};
    try { o = JSON.parse(localStorage.getItem(this.KEY) || "{}"); } catch (e) { o = {}; }
    if (v === undefined) return o[k];
    o[k] = v;
    try { localStorage.setItem(this.KEY, JSON.stringify(o)); } catch (e) { /* 화면 설정만 — 저장 못 해도 동작 */ }
    return v;
  },

  applyTheme(id) {
    if (!this.THEMES.some(t => t.id === id)) id = this.THEMES[0].id;
    document.body.setAttribute("data-theme", id);
    this.pref("theme", id);
    document.dispatchEvent(new CustomEvent("lens-theme"));
  },
  applyScale(v) {
    v = parseFloat(v);
    if (!this.SCALES.some(s => s.v === v)) v = 1;
    if (v === 1) document.documentElement.style.removeProperty("--fs-scale");
    else document.documentElement.style.setProperty("--fs-scale", String(v));
    this.pref("scale", v);
    document.dispatchEvent(new CustomEvent("lens-theme"));
  },

  // 클릭 · 바꿈을 한 곳에서
  on(name, fn) { this.acts[name] = fn; },
  bind() {
    document.addEventListener("click", e => {
      const el = e.target.closest("[data-act]");
      if (!el || el.disabled) return;
      const fn = this.acts[el.getAttribute("data-act")];
      if (fn) { e.preventDefault(); fn(el, e); }
    });
    document.addEventListener("change", e => {
      const el = e.target.closest("[data-change]");
      if (!el) return;
      const fn = this.acts[el.getAttribute("data-change")];
      if (fn) fn(el, e);
    });
  },

  // 작업 중 단추: 누른 뒤 끝날 때까지 다시 못 누름
  async busy(btn, fn) {
    if (btn) { btn.disabled = true; btn.classList.add("is-busy"); }
    try { return await fn(); } finally { if (btn) { btn.disabled = false; btn.classList.remove("is-busy"); } }
  },

  fmtInt(n) { return n == null || !isFinite(n) ? "-" : Math.round(n).toLocaleString("ko-KR"); },
  fmtNum(n, d) {
    if (n == null || !isFinite(n)) return "-";
    const a = Math.abs(n);
    const dd = d != null ? d : a >= 1000 ? 0 : a >= 10 ? 1 : 2;
    return n.toLocaleString("ko-KR", { maximumFractionDigits: dd });
  },
  fmtBytes(b) {
    if (b == null || !isFinite(b)) return "-";
    const u = ["B", "KB", "MB", "GB"];
    let i = 0;
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
    return (i ? b.toFixed(1) : b) + " " + u[i];
  },
  fmtMs(ms) { return ms == null ? "-" : ms >= 1000 ? (ms / 1000).toFixed(2) + "초" : Math.round(ms) + "ms"; },
  fmtTime(ms, withSec) {
    if (ms == null || !isFinite(ms)) return "";
    const d = new Date(ms), p = n => (n < 10 ? "0" : "") + n;
    return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) + " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + (withSec ? ":" + p(d.getUTCSeconds()) + (d.getUTCMilliseconds() ? "." + String(d.getUTCMilliseconds()).padStart(3, "0") : "") : "");
  },

  download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
};

// 알림 (한 번에 하나)
var LensNotice = {
  timer: null,
  show(text, kind) {
    kind = kind || "info";
    const box = document.getElementById("lensNotice");
    if (!box) return;
    clearTimeout(this.timer);
    const icon = kind === "error" ? "⛔" : kind === "warning" ? "⚠" : "ℹ";
    box.className = "notice notice-" + kind + " is-open";
    box.innerHTML = '<span class="notice-icon">' + icon + '</span><span class="notice-text"></span><button type="button" class="notice-close" data-act="noticeClose" title="닫기">✕</button>';
    box.querySelector(".notice-text").textContent = text;
    if (kind !== "error") this.timer = setTimeout(() => this.hide(), kind === "warning" ? 6000 : 3000);
  },
  hide() { const box = document.getElementById("lensNotice"); if (box) box.className = "notice"; }
};

// 앱 안 창
var LensDialog = {
  _open(opts) {
    return new Promise(resolve => {
      const wrap = document.createElement("div");
      wrap.className = "dlg-overlay";
      wrap.innerHTML =
        '<div class="dlg" role="dialog" aria-modal="true">' +
        '<div class="dlg-head"></div><div class="dlg-body"></div>' +
        (opts.input != null ? '<input type="text" class="dlg-input">' : "") +
        '<div class="dlg-foot"></div></div>';
      wrap.querySelector(".dlg-head").textContent = opts.title || "알림";
      const body = wrap.querySelector(".dlg-body");
      if (opts.html) body.innerHTML = opts.html; else body.textContent = opts.message || "";
      const foot = wrap.querySelector(".dlg-foot");
      const input = wrap.querySelector(".dlg-input");
      if (input) input.value = opts.input;
      const close = v => { wrap.remove(); document.removeEventListener("keydown", key); resolve(v); };
      (opts.buttons || [{ label: "확인", value: true, kind: "save" }]).forEach(b => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn";
        btn.setAttribute("data-btn", b.kind || "neutral");
        btn.textContent = b.label;
        // value "collect": 창을 닫기 전에 opts.collect(창) 결과를 돌려줌 (체크 상자 목록 등)
        btn.addEventListener("click", () => close(b.value === "input" ? (input ? input.value : "") : b.value === "collect" ? opts.collect(wrap) : b.value));
        foot.appendChild(btn);
      });
      const key = e => {
        if (e.key === "Escape") close(opts.cancelValue !== undefined ? opts.cancelValue : null);
        if (e.key === "Enter" && input && document.activeElement === input) close(input.value);
      };
      document.addEventListener("keydown", key);
      document.body.appendChild(wrap);
      (input || foot.querySelector("button:last-child")).focus();
    });
  },
  form(title, html, collect, okLabel, extra) {
    return this._open({ title, html, collect, cancelValue: null, buttons: (extra || []).concat([{ label: "취소", value: null, kind: "cancel" }, { label: okLabel || "적용", value: "collect", kind: "save" }]) });
  },
  alert(message, title) { return this._open({ title: title || "알림", message }); },
  alertHtml(html, title) { return this._open({ title: title || "알림", html }); },
  confirm(message, title, okLabel) {
    return this._open({ title: title || "확인", message, cancelValue: false, buttons: [{ label: "취소", value: false, kind: "cancel" }, { label: okLabel || "확인", value: true, kind: "save" }] });
  },
  prompt(message, value, title) {
    return this._open({ title: title || "입력", message, input: value || "", cancelValue: null, buttons: [{ label: "취소", value: null, kind: "cancel" }, { label: "확인", value: "input", kind: "save" }] });
  }
};

// 읽을 수 없는 파일 — 이 문장만 (원인 추정 · 보호 해제 안내 없음)
var UNREADABLE_MSG = "읽을 수 없는 파일입니다. 원본 파일을 확인해 주세요.";

window.LensUi = LensUi;
window.LensNotice = LensNotice;
window.LensDialog = LensDialog;

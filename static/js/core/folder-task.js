// =============================================================================
// 시간이 걸리는 일의 진행 표시 · 취소 (FolderTask) — 작업 폴더 일 · 프로그램 시작(저장소 열기 · 프로젝트 열기)
// -----------------------------------------------------------------------------
//  폴더 확인 · 옮기기 · 읽기 · 가져오기 · 프로젝트 열기처럼 시간이 걸리는 일을 화면 가운데 상자로 보여 주고 [취소]를 받음
//   - opts: note(설명) · stallText(응답 없을 때 글) · cancelLabel(단추 글) · onCancel · cancelText(취소 알림, "" 이면 알림 없음)
//   - 한 번에 하나만 (돌고 있으면 새 작업은 시작하지 않음). 상자가 화면을 덮어 다른 단추를 누를 수 없음
//   - 취소는 파일과 파일 사이에서 (task.step · task.check). 파일 하나를 쓰는 중이면 그 파일은 닫히기 전까지 원래대로라 깨지지 않음
//   - 응답 없는 읽기(끊긴 네트워크 드라이브)는 task.wait 로 기다림 — [취소]하면 기다림을 버리고 바로 빠져나옴 (늦게 끝난 결과는 버림)
//   - 일정 시간 진행이 없으면 「응답이 없습니다」 안내. 되돌릴 수 없는 단계에서는 task.lock() 으로 [취소]를 막음
//   - 끝나든 취소되든 실패하든 상자는 반드시 닫힘 (finally)
// =============================================================================
var FolderTask = {
  CANCEL: { cancelled: true },
  STALL_MS: 15000,
  _t: null,

  busy() { return !!this._t; },
  // fn(task) 의 결과를 돌려줌. 취소되면 opts.onCancel(task) 를 부른 뒤 null
  async run(title, fn, opts = {}) {
    if (this._t) { showToast(I18N.t("ℹ️ 작업 폴더 작업이 진행 중입니다. 끝나거나 취소한 뒤 다시 하세요."), "warning"); return null; }
    let rej;
    const cancelled = new Promise((_, r) => { rej = r; });
    cancelled.catch(() => {});   // debt-ok: 취소 신호 — 받는 쪽이 처리
    const t = {
      cancelled: false, locked: false, last: Date.now(),
      step: (text, i, n) => { t.check(); t.last = Date.now(); this._render(text, i, n); },
      check: () => { if (t.cancelled) throw this.CANCEL; },
      wait: async p => { t.check(); const r = await Promise.race([p, cancelled]); t.check(); t.last = Date.now(); return r; },
      lock: () => { t.locked = true; this._render(); },
      _rej: () => rej(this.CANCEL)
    };
    this._t = t;
    this._opts = opts;
    this._open(title, opts.note);
    const timer = setInterval(() => this._stall(Date.now() - t.last > this.STALL_MS), 1000);
    try {
      const r = await fn(t);
      if (t.cancelled && !t.locked) throw this.CANCEL;   // 마지막 파일을 쓰는 중에 누른 [취소]도 취소로 (되돌림)
      return r;
    } catch (e) {
      if (e !== this.CANCEL) throw e;
      try { if (opts.onCancel) await opts.onCancel(t); } catch (ce) { console.error("[FolderTask] undo", ce); }
      if (opts.cancelText !== "") showToast(opts.cancelText || I18N.t("⏹ 작업을 취소했습니다. 바뀐 것은 없습니다."), "warning");
      return null;
    } finally {
      clearInterval(timer);
      this._t = null;
      this._close();
    }
  },
  // 바로 「응답 없음」 안내 (예: 다른 탭이 저장소를 잡고 있다는 알림을 받았을 때)
  stallNow() { if (this._t) { this._t.last = 0; this._stall(true); } },
  cancel() {
    const t = this._t;
    if (!t || t.locked || t.cancelled) return;
    t.cancelled = true;
    t._rej();
    this._render(I18N.t("취소하는 중…"));
  },

  // ---- 상자 (로그인 화면 위에도 뜸 — 이벤트는 직접 붙임: 시작할 때는 화면 이벤트 연결 전일 수 있음) ----
  _el() {
    let el = document.getElementById("ftOverlay");
    if (el) return el;
    el = document.createElement("div");
    el.id = "ftOverlay";
    el.className = "ft-overlay";
    el.hidden = true;
    el.innerHTML = `<div class="ft-box" role="alertdialog" aria-live="polite">
      <div class="ft-title"></div><div class="ft-step"></div><progress class="ft-bar" max="100" value="0"></progress>
      <div class="ft-note"></div><div class="ft-stall" hidden></div>
      <div class="ft-acts"><button type="button" class="btn btn-secondary btn-sm ft-cancel"></button></div></div>`;
    el.querySelector(".ft-cancel").addEventListener("click", () => this.cancel());
    document.body.appendChild(el);
    return el;
  },
  _open(title, note) {
    const el = this._el();
    el.querySelector(".ft-title").textContent = title;
    el.querySelector(".ft-note").textContent = note || "";
    el.querySelector(".ft-cancel").textContent = (this._opts && this._opts.cancelLabel) || I18N.t("취소");
    this._render(I18N.t("준비하는 중…"));
    this._stall(false);
    clearTimeout(this._showTimer);
    this._showTimer = setTimeout(() => { if (this._t) el.hidden = false; }, 400);   // 금방 끝나는 일은 상자를 띄우지 않음 (깜빡임)
  },
  _render(text, i, n) {
    const el = document.getElementById("ftOverlay"), t = this._t;
    if (!el) return;
    if (text !== undefined) el.querySelector(".ft-step").textContent = n ? `${text} (${i}/${n})` : text;
    const bar = el.querySelector(".ft-bar");
    bar.hidden = !n;
    if (n) bar.value = Math.round(Math.min(1, i / n) * 100);
    const btn = el.querySelector(".ft-cancel");
    btn.disabled = !t || t.locked || t.cancelled;
    btn.title = t && t.locked ? I18N.t("되돌릴 수 없는 단계입니다 — 곧 끝납니다") : "";
  },
  _stall(on) {
    const s = document.querySelector("#ftOverlay .ft-stall");
    if (!s) return;
    s.hidden = !on;
    s.textContent = on ? ((this._opts && this._opts.stallText) || I18N.t("⚠️ 응답이 없습니다 — 폴더가 네트워크 드라이브라면 연결을 확인하세요. [취소]로 멈출 수 있습니다.")) : "";
  },
  _close() { clearTimeout(this._showTimer); const el = document.getElementById("ftOverlay"); if (el) el.hidden = true; }
};
window.FolderTask = FolderTask;

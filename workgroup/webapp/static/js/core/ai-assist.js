// =============================================================================
// [Workgroup] AI 도우미 창 (서버: server/ai.py, 설계 docs/design/PLAN_workgroup_ai.md)
//  - 머리줄 [✨] · 주간보고 메일 · 내 업무에서 엶. 쓰임새를 고르고 [보내기]를 눌러야 보냄 (자동으로 보내지 않음)
//  - 보낼 요약은 AiContext(공통), 이름 · 연락처 가림 · 허용 필드 · 횟수 제한 · 감사 로그는 서버가 함
//  - AI 답은 글자 그대로 보여 줌 (HTML 로 만들지 않음 — 답이 자료 속 글을 되풀이할 수 있음)
//  - 대화는 창을 켜 둔 동안만 (저장하지 않음). 자료를 바꾸는 일은 하지 않음 — 메일 본문에 넣기만 화면 글을 바꿈
// =============================================================================
var AiAssist = {
  st: { kind: "project_qa", status: null, busy: false, reqId: "", messages: [], draft: {} },

  enabled() { return typeof Features !== "undefined" && Features.on("ai"); },
  // 기능이 켜져 있으면 들어가는 단추들(.ai-entry)을 보임
  init() {
    const on = this.enabled();
    document.querySelectorAll(".ai-entry").forEach(b => { b.hidden = !on; });
  },

  _el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  },
  _btn(cls, text, fn, title) {
    const b = this._el("button", cls, text);
    b.type = "button";
    if (title) b.title = title;
    b.addEventListener("click", fn);
    return b;
  },
  _drawer() { return document.getElementById("aiDrawer"); },

  // 창은 바로 열고 상태는 뒤에서 받음 (약속을 돌려주지 않아 단추에 "작업 중" 표시가 붙지 않음)
  open(kind) {
    if (!this.enabled()) return;
    const d = this._drawer();
    if (!d) return;
    if (kind && AiContext.KINDS[kind]) this.st.kind = kind;
    d.hidden = false;
    this.render();
    this._loadStatus();
  },
  async _loadStatus() {
    const res = await ServerBackend.request("/api/ai/status", {});
    this.st.status = res.ok ? res : { ok: false, message: res.message || I18N.t("AI 도우미 상태를 확인하지 못했습니다.") };
    this.render();
    const inp = document.getElementById("aiInput");
    if (inp && !inp.disabled) inp.focus();
  },
  close() {
    const d = this._drawer();
    if (d) d.hidden = true;
  },
  setKind(kind) {
    if (this.st.busy || !AiContext.KINDS[kind]) return;
    this._saveDraft();
    this.st.kind = kind;
    this.render();
  },
  _saveDraft() {
    const inp = document.getElementById("aiInput");
    if (inp) this.st.draft[this.st.kind] = inp.value;
  },
  _draftOf(kind) {
    if (kind in this.st.draft) return this.st.draft[kind];
    return I18N.t((AiContext.KINDS[kind] || {}).question || "");
  },
  // 쓸 수 없을 때의 안내 (없으면 "")
  _blockText() {
    const s = this.st.status;
    if (!s) return I18N.t("AI 도우미 상태를 확인하는 중…");
    if (!s.ok) return s.message;
    if (s.blocked === "DOWNLOAD_BLOCKED") return I18N.t("다운로드가 제한된 계정은 AI 도우미를 쓸 수 없습니다 — PM 에게 요청하세요.");
    if (s.blocked === "AI_ROLE") return I18N.t("AI 도우미를 쓸 수 있는 역할이 아닙니다.");
    if (!s.enabled) return I18N.t("AI 도우미가 꺼져 있습니다.");
    if (!s.ready) return I18N.t("서버에서 AI 프로그램(claude CLI)을 찾을 수 없습니다. 관리자에게 알려 주세요.");
    return "";
  },

  render() {
    const d = this._drawer();
    if (!d || d.hidden) return;
    const s = this.st.status, block = this._blockText(), canSend = !block && !this.st.busy;
    d.replaceChildren();

    const head = this._el("div", "ai-head");
    const title = this._el("div", "ai-title");
    title.append(this._el("b", "", "✨ " + I18N.t("AI 도우미")));
    if (s && s.engine === "mock") title.append(this._el("span", "ai-badge", I18N.t("시험 응답")));
    head.append(title, this._btn("btn btn-sm", "✕", () => this.close(), I18N.t("닫기")));
    d.append(head);

    const chips = this._el("div", "ai-kinds");
    chips.setAttribute("role", "group");
    const allowed = s && s.kinds ? s.kinds.map(k => k.kind) : Object.keys(AiContext.KINDS);
    allowed.filter(k => AiContext.KINDS[k]).forEach(k => {
      const b = this._btn("ai-kind" + (k === this.st.kind ? " active" : ""), I18N.t(AiContext.label(k)), () => this.setKind(k));
      b.disabled = this.st.busy;
      chips.append(b);
    });
    d.append(chips);

    if (block) d.append(this._el("div", "ai-note ai-note-warn", block));

    const prev = this._el("details", "ai-preview");
    prev.append(this._el("summary", "", I18N.t("보낼 내용 미리보기 (이름 · 연락처를 가린 뒤)")));
    const pre = this._el("pre", "ai-preview-text", I18N.t("열면 서버에서 가린 결과를 받아 보여 줍니다."));
    prev.append(pre);
    prev.addEventListener("toggle", () => { if (prev.open && canSend) this._preview(pre); });
    d.append(prev);

    const log = this._el("div", "ai-log");
    log.id = "aiLog";
    const msgs = this.st.messages.filter(m => m.kind === this.st.kind);
    if (!msgs.length) log.append(this._el("div", "ai-empty", I18N.t("쓰임새를 고르고 질문을 확인한 뒤 [보내기]를 누르세요. AI 는 자료를 읽기만 하고 바꾸지 않습니다.")));
    msgs.forEach(m => log.append(this._msgEl(m)));
    if (this.st.busy) log.append(this._el("div", "ai-msg ai-msg-wait", I18N.t("AI 가 답을 쓰는 중…")));
    d.append(log);

    const foot = this._el("div", "ai-foot");
    const inp = this._el("textarea", "ai-input");
    inp.id = "aiInput";
    inp.rows = 3;
    inp.value = this._draftOf(this.st.kind);
    inp.disabled = !canSend;
    inp.placeholder = I18N.t("질문 (Enter 보내기 · Shift+Enter 줄바꿈)");
    inp.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send(); } });
    inp.addEventListener("input", () => { this.st.draft[this.st.kind] = inp.value; });
    const row = this._el("div", "ai-foot-row");
    const lim = s && s.limits ? I18N.tf("이번 1시간 {used}/{max}회", { used: s.limits.used, max: s.limits.perHour }) : "";
    row.append(this._el("span", "ai-hint", lim));
    if (this.st.busy) row.append(this._btn("btn btn-sm", I18N.t("취소"), () => this.cancel()));
    else {
      const send = this._btn("btn btn-primary btn-sm", I18N.t("보내기"), () => this.send());
      send.disabled = !canSend;
      row.append(send);
    }
    foot.append(inp, row, this._el("div", "ai-hint", I18N.t("AI 답은 제안입니다 — 수치는 화면에서 확인하세요. 보낸 기록(누가 · 언제 · 크기)은 감사 로그에 남습니다.")));
    d.append(foot);
    log.scrollTop = log.scrollHeight;
  },

  _msgEl(m) {
    const box = this._el("div", "ai-msg " + (m.role === "user" ? "ai-msg-user" : (m.error ? "ai-msg-err" : "ai-msg-ai")));
    box.append(this._el("div", "ai-msg-text", m.text));
    if (m.meta) box.append(this._el("div", "ai-hint", m.meta));
    if (m.role === "ai" && !m.error && m.kind === "weekly_polish" && document.getElementById("mrBody")) {
      box.append(this._btn("btn btn-sm", I18N.t("메일 본문에 넣기"), () => this.applyMailBody(m.text),
        I18N.t("화면의 메일 본문만 바꿉니다 (저장 · 발송은 하지 않음)")));
    }
    return box;
  },

  _body(dryRun) {
    const kind = this.st.kind;
    const inp = document.getElementById("aiInput");
    const question = String(inp ? inp.value : this._draftOf(kind)).trim();
    const history = this.st.messages.filter(m => m.kind === kind && !m.error).slice(-6).map(m => ({ role: m.role, text: m.text }));
    return { kind, question, context: AiContext.build(kind), history, dryRun: !!dryRun };
  },

  async _preview(pre) {
    pre.textContent = I18N.t("가린 결과를 받는 중…");
    const res = await ServerBackend.request("/api/ai/ask", this._body(true));
    if (!res.ok) { pre.textContent = res.message || I18N.t("미리보기를 받지 못했습니다."); return; }
    pre.textContent = I18N.tf("가린 이름 {m}곳 · 연락처 {c}곳 · {n}자", { m: res.masked.members, c: res.masked.contacts, n: res.promptChars.toLocaleString() }) + "\n\n" + res.preview;
  },

  async send() {
    if (this.st.busy || this._blockText()) return;
    const body = this._body(false);
    if (!body.question) { showToast(I18N.t("질문을 입력하세요."), "warning"); return; }
    const kind = body.kind;
    this.st.messages.push({ role: "user", kind, text: body.question });
    this.st.draft[kind] = "";
    this.st.busy = true;
    this.st.reqId = "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    body.reqId = this.st.reqId;
    this.render();
    const wait = ((this.st.status && this.st.status.limits && this.st.status.limits.timeoutSec) || 120) * 1000 + 15000;
    const res = await ServerBackend.request("/api/ai/ask", body, "POST", wait);
    this.st.busy = false;
    this.st.reqId = "";
    if (res.ok) {
      const meta = (res.engine === "mock" ? I18N.t("시험 응답") + " · " : "") + I18N.tf("{s}초 · 가린 이름 {m}곳", { s: (res.elapsedMs / 1000).toFixed(1), m: res.masked.members });
      this.st.messages.push({ role: "ai", kind, text: res.reply, meta });
      if (this.st.status && this.st.status.limits) this.st.status.limits.used++;
    } else {
      this.st.messages.push({ role: "ai", kind, error: true, text: res.message || I18N.t("AI 요청이 실패했습니다.") });
    }
    this.render();
  },

  async cancel() {
    if (!this.st.reqId) return;
    await ServerBackend.request("/api/ai/cancel", { reqId: this.st.reqId });
  },

  applyMailBody(text) {
    const b = document.getElementById("mrBody");
    if (!b) return;
    b.value = text;
    showToast(I18N.t("메일 본문을 AI 가 다듬은 글로 바꿨습니다. 수치를 확인한 뒤 복사하세요."));
  }
};
window.AiAssist = AiAssist;
document.addEventListener("DOMContentLoaded", () => AiAssist.init());

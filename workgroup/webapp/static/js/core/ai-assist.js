// =============================================================================
// [Workgroup] AI 도우미 창 (서버: server/ai.py, 설계 docs/design/PLAN_workgroup_ai.md)
//  - 머리줄 [✨] · 주간보고 메일 · 내 업무에서 엶. 쓰임새를 고르고 [보내기]를 눌러야 보냄 (자동으로 보내지 않음)
//  - 보낼 요약은 AiContext(공통), 이름 · 연락처 가림 · 허용 필드 · 횟수 제한 · 감사 로그는 서버가 함
//  - AI 답은 글자 그대로 보여 줌 (HTML 로 만들지 않음 — 답이 자료 속 글을 되풀이할 수 있음)
//  - 대화는 창을 켜 둔 동안만 (저장하지 않음). AI 는 자료를 바꾸지 않음 — 메일 본문에 넣기는 화면 글만,
//    회의록 Action Item 초안 · VOC 분류 제안은 사용자가 고른 것만 [선택한 것 반영] → 기존 저장 경로
//    (Action Item = 회의 Action Item 등록과 같이 바로 저장, VOC = 목록에서 고친 것과 같이 [저장]을 눌러야 기록)
// =============================================================================
var AiAssist = {
  st: { kind: "project_qa", status: null, busy: false, reqId: "", messages: [], draft: {}, offline: false },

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
    this.st.offline = !!res.network;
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
    if (s.blocked === "AI_PROJECT_OFF") return I18N.t("이 프로젝트에서는 AI 도우미를 꺼 두었습니다 — Admin · PM 에게 요청하세요.");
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
    d.append(head, this._connEl());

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
    d.append(this._infoEl(s));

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
    // 한글 입력 중(조합 중) Enter 는 글자 확정에 쓰이고 keydown 이 다시 오지 않으므로, 확정되는 순간 보냄
    inp.addEventListener("keydown", e => {
      if (e.key !== "Enter" || e.shiftKey) return;
      e.preventDefault();
      if (e.isComposing || e.keyCode === 229) this._sendAfterCompose = true;
      else this.send();
    });
    inp.addEventListener("compositionend", () => {
      if (!this._sendAfterCompose) return;
      this._sendAfterCompose = false;
      setTimeout(() => this.send(), 0);
    });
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

  // 연결 상태 · 모델 · 인증 방식 한 줄
  _connEl() {
    const s = this.st.status, row = this._el("div", "ai-conn");
    let state = "wait", text = I18N.t("연결 확인 중…");
    if (this.st.offline) { state = "bad"; text = I18N.t("서버 연결 끊김 — 잠시 뒤 다시 열어 보세요"); }
    else if (s && !s.ok) { state = "bad"; text = s.message; }
    else if (s && !s.enabled) { state = "bad"; text = I18N.t("AI 꺼짐"); }
    else if (s && !s.ready) { state = "bad"; text = I18N.t("AI 프로그램 없음 (서버)"); }
    else if (s) {
      state = "ok";
      const parts = [I18N.t("연결됨")];
      parts.push(I18N.tf("모델 {m}", { m: s.model || I18N.t("CLI 기본 (첫 답 뒤 표시)") }));
      if (s.engine !== "mock") parts.push(s.auth === "api_key" ? I18N.t("인증 API 키") : I18N.t("인증 claude 로그인"));
      if (s.cli && s.engine !== "mock") parts.push("CLI " + s.cli);
      text = parts.join(" · ");
    }
    row.append(this._el("span", "ai-conn-dot ai-conn-" + state), this._el("span", "", text));
    return row;
  },

  // AI 에 보내는 것 · 가리는 것 · 보내지 않는 것 (접어 둠)
  _infoEl(s) {
    const box = this._el("details", "ai-info");
    box.append(this._el("summary", "", I18N.t("AI 에 보내는 것 · 가리는 것")));
    const kind = s && s.kinds ? s.kinds.find(k => k.kind === this.st.kind) : null;
    const items = [
      kind && kind.sends ? I18N.t("이 쓰임새가 보내는 자료") + ": " + I18N.t(kind.sends) : "",
      I18N.t("쓰임새마다 정해진 요약만 보냅니다 — 프로젝트 전체 자료 · 다른 프로젝트 · 파일은 보내지 않습니다."),
      I18N.t("멤버 이름 · 멤버 ID 는 M01 같은 별칭으로 바꿔 보내고, 답에서 다시 실명으로 보여 줍니다."),
      I18N.t("전화번호 · 이메일 · 주민등록번호 꼴은 [가림] 으로 지워서 보냅니다."),
      s && s.maskProject ? I18N.t("프로젝트 이름도 「프로젝트」로 가립니다 (서버 설정).") : "",
      I18N.t("보내지 않은 자료(멤버 명단 · 인원수 · 투입 인력 · 금액 · 게시판 등)에 대한 질문에는 답하지 못합니다 — 화면에서 확인하세요."),
      I18N.t("감사 로그에는 누가 · 언제 · 보낸 크기만 남고, 질문 · 답 글은 남기지 않습니다 (서버 설정에 따라 다름)."),
    ].filter(Boolean);
    const ul = this._el("ul", "ai-info-list");
    items.forEach(t => ul.append(this._el("li", "", t)));
    box.append(ul);
    return box;
  },

  _msgEl(m) {
    const box = this._el("div", "ai-msg " + (m.role === "user" ? "ai-msg-user" : (m.error ? "ai-msg-err" : "ai-msg-ai")));
    box.append(this._el("div", "ai-msg-text", m.text));
    if (m.role === "ai" && !m.error && m.plan) box.append(this._planEl(m));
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
    if (this.st.busy) return;
    const block = this._blockText();
    if (block) { showToast(block, "warning"); return; }   // 단추가 눌렸는데 쓸 수 없는 상태면 이유를 알림 (말없이 끝내지 않음)
    let kind = this.st.kind;
    try {
      const body = this._body(false);
      if (!body.question) { showToast(I18N.t("질문을 입력하세요."), "warning"); return; }
      kind = body.kind;
      this.st.messages.push({ role: "user", kind, text: body.question });
      this.st.draft[kind] = "";
      this.st.busy = true;
      this.st.reqId = "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      body.reqId = this.st.reqId;
      this.render();
      const wait = ((this.st.status && this.st.status.limits && this.st.status.limits.timeoutSec) || 120) * 1000 + 15000;
      const res = await ServerBackend.request("/api/ai/ask", body, "POST", wait);
      this.st.offline = !!res.network;
      if (res.ok) {
        if (res.model && this.st.status) this.st.status.model = res.model;
        const meta = (res.engine === "mock" ? I18N.t("시험 응답") + " · " : "") + I18N.tf("{s}초 · 가린 이름 {m}곳", { s: (res.elapsedMs / 1000).toFixed(1), m: res.masked.members })
          + (res.model && res.engine !== "mock" ? " · " + res.model : "");
        const msg = { role: "ai", kind, text: res.reply, meta };
        if ("proposal" in res) this._makePlan(msg, res.proposal);
        this.st.messages.push(msg);
        if (this.st.status && this.st.status.limits) this.st.status.limits.used++;
      } else {
        this.st.messages.push({ role: "ai", kind, error: true, text: res.message || I18N.t("AI 요청이 실패했습니다.") });
      }
    } catch (e) {   // 자료 요약을 만들다 난 오류 등 — 화면에 보이게
      console.error("[AI] send failed", e);
      this.st.messages.push({ role: "ai", kind, error: true, text: I18N.t("요청을 보내지 못했습니다") + ": " + (e && e.message || e) });
    } finally {
      this.st.busy = false;
      this.st.reqId = "";
      this.render();
    }
  },

  async cancel() {
    if (!this.st.reqId) return;
    await ServerBackend.request("/api/ai/cancel", { reqId: this.st.reqId });
  },

  // ---- 제안 → [선택한 것 반영] ----
  // 보낼 때의 회의 · VOC 목록을 기준으로 항목을 만듦 (다른 회의로 옮겨도 그 회의에 넣음)
  _makePlan(msg, proposal) {
    if (msg.kind === "meeting_actions") {
      const m = AiContext._meeting();
      msg.target = m ? m.id : "";
      const mt = m ? MeetingManager._findMeeting(m.id) : null;   // 남의 회의(멤버)에는 Action Item 을 더할 수 없음 — 반영 단추를 처음부터 빼기
      msg.plan = mt && Permission.canEditMeeting(mt) ? AiContext.planActions(mt, proposal) : [];
    } else if (msg.kind === "voc_triage") {
      msg.plan = AiContext.planVoc(vocData, proposal, r => Permission.rowEditMode("vocData", r) === null);
      msg.dups = ((proposal && proposal.duplicates) || []).filter(d => (d.ids || []).length > 1);
    } else return;
    msg.picked = msg.plan.map(() => true);
    if (!proposal) msg.planNote = I18N.t("AI 답에서 제안 목록(JSON)을 읽지 못했습니다 — 다시 물어보세요.");
  },
  _planRows(m) {
    if (m.kind === "meeting_actions") {
      const mtg = MeetingManager._findMeeting(m.target);
      return { key: "actionItems", old: (mtg && mtg.actionItems) || [] };
    }
    return { key: "vocData", old: vocData };
  },
  _planLine(m, it) {
    if (m.kind === "meeting_actions") {
      return [it.title, [it.assignee, it.targetDate].filter(Boolean).join(" · "), it.content];
    }
    const lbl = { vocType: I18N.t("판정"), severity: I18N.t("심각도"), priority: I18N.t("우선순위") };
    const cur = { vocType: Metrics.judgeOf(it.row), severity: it.row.severity || "-", priority: it.row.priority || "-" };
    return [`${it.id} ${it.row.title || ""}`, Object.keys(it.patch).map(f => `${lbl[f]} ${cur[f]} → ${it.patch[f]}`).join(" · "), it.reason];
  },
  _planEl(m) {
    const box = this._el("div", "ai-plan");
    if (m.planNote) { box.append(this._el("div", "ai-note ai-note-warn", m.planNote)); return box; }
    if (!m.plan.length) {
      box.append(this._el("div", "ai-hint", m.kind === "voc_triage" ? I18N.t("바꿀 VOC 가 없습니다 (이미 같은 값 · 없는 ID · 담당 아닌 서브시스템은 뺌).") : I18N.t("새로 넣을 Action Item 이 없습니다 (이미 있는 제목은 뺌).")));
    }
    m.plan.forEach((it, i) => {
      const row = this._el("label", "ai-plan-row");
      const cb = this._el("input");
      cb.type = "checkbox";
      cb.checked = !!m.picked[i];
      cb.disabled = !!m.applied;
      cb.addEventListener("change", () => { m.picked[i] = cb.checked; this._planSum(m, sum, go); });
      const txt = this._el("div", "ai-plan-text");
      const [head, sub, note] = this._planLine(m, it);
      txt.append(this._el("b", "", head));
      if (sub) txt.append(this._el("div", "ai-plan-sub", sub));
      if (note) txt.append(this._el("div", "ai-hint", note));
      row.append(cb, txt);
      box.append(row);
    });
    (m.dups || []).forEach(d => box.append(this._el("div", "ai-hint", I18N.tf("중복 후보: {ids} — {why}", { ids: d.ids.join(", "), why: d.reason || "" }))));
    const sum = this._el("span", "ai-hint");
    const go = this._btn("btn btn-primary btn-sm", I18N.t("선택한 것 반영"), () => this.applyPlan(m));
    if (m.plan.length) {
      const foot = this._el("div", "ai-plan-foot");
      foot.append(sum, go);
      box.append(foot);
      this._planSum(m, sum, go);
    }
    return box;
  },
  _picked(m) { return m.plan.filter((_, i) => m.picked[i]); },
  // 반영하면 바뀌는 건수 (DataCheck.diff — 복원 · 합치기 확인과 같은 기준)
  _planSum(m, sum, go) {
    if (m.applied) { sum.textContent = m.applied; go.disabled = true; return; }
    const { key, old } = this._planRows(m), items = this._picked(m);
    const d = DataCheck.diff(old, AiContext.afterRows(m.kind, old, items));
    sum.textContent = key === "vocData" ? I18N.tf("VOC 수정 {n}건", { n: d.change }) : I18N.tf("Action Item 추가 {n}건", { n: d.add });
    go.disabled = !items.length;
  },
  async applyPlan(m) {
    const items = this._picked(m);
    if (!items.length || m.applied) return;
    if (m.kind === "meeting_actions") {
      const mtg = MeetingManager._findMeeting(m.target);
      if (!mtg) { showToast(I18N.t("회의를 찾을 수 없습니다."), "error"); return; }
      if (!Array.isArray(mtg.actionItems)) mtg.actionItems = [];
      items.forEach(it => mtg.actionItems.push({ id: MeetingManager.generateActionItemId(mtg), meetingId: mtg.id, title: it.title, content: it.content,
        requester: mtg.host || "", assignee: it.assignee, system: mtg.system, meetingDate: mtg.date, targetDate: it.targetDate, status: "진행중" }));
      const res = await MeetingManager._saveNow();
      MeetingManager.render();
      m.applied = I18N.tf("Action Item {n}건을 넣었습니다.", { n: items.length });
      showToast(res && res.ok === false ? I18N.t("Action Item 을 넣었지만 저장하지 못했습니다 — [저장]을 다시 누르세요.") : m.applied, res && res.ok === false ? "warning" : undefined);
    } else {
      items.forEach(it => Object.assign(it.row, it.patch));
      VocRules.REDRAW.forEach(n => { const t = UiEvents.resolve(n); if (t) t.fn.call(t.owner); });
      persistChanges();
      m.applied = I18N.tf("VOC {n}건을 고쳤습니다 — [저장]을 눌러야 기록됩니다.", { n: items.length });
      showToast(m.applied);
    }
    this.render();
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

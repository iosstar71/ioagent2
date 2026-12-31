// =============================================================================
// 내 할 일 (TodoCenter) — 홈 스타일 [✅ 내 할 일]
// -----------------------------------------------------------------------------
//  - 내가 등록한 할 일: 제목 · 마감일 · 중요도 · (선택) WBS/VOC/요구사항/회의 연결 · 완료 체크 · 수정 · 삭제
//  - 확인할 일 (자동): 지연 과업 · 7일 안 마감 과업 · 미조치 VOC · 확인할 산출물 · 미완료 Action Item
//      → [할 일로 담기] (내 할 일로 복사, 원본과 연결) · [7일 숨김]
//  - 저장: todosData (행마다 owner = 작업자 ID). 본인 항목만 보고 고칠 수 있음
//      (DB 서버는 본인 항목만 내려주고, 다른 사람 항목 저장은 거부)
// =============================================================================
var TodoCenter = {
  PRI: { H: "높음", M: "보통", L: "낮음" },
  LINKS: { WBS: "WBS", VOC: "VOC", REQ: "요구사항", MTG: "회의", DEP: "외부 의존", DLV: "산출물" },
  KEY_MINE: "IOSTAR_TODO_MINE_",
  filter: "open",
  _editing: null,

  // ---- 데이터 ----
  me() {
    const u = AuthManager.getCurrentUser();
    return String((u && u.empNo) || "").toLowerCase();
  },
  rows() { const me = this.me(); return (todosData || []).filter(r => r && String(r.owner || "").toLowerCase() === me); },
  todos() { return this.rows().filter(r => (r.kind || "todo") === "todo"); },
  hides() { return this.rows().filter(r => r.kind === "hide"); },
  rep() { return DayUtil.rep(); },
  newId(prefix) { return `${prefix}-${this.me()}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`; },

  async save() {
    try { await SyncManager.save(["todosData"], { notify: false }); } catch (e) { console.warn("todo save failed", e); }
    this.render();
    this.updateCounts();
  },

  // 내 담당만 (작업자별 기억) — 기본: 담당 서브시스템이 정해진 작업자는 켬
  mine() {
    try {
      const v = AppStore.getItem(this.KEY_MINE + this.me());
      if (v === "1" || v === "0") return v === "1";
    } catch (e) {}
    return !!CheckList.ownSystem();
  },
  toggleMine() {
    try { AppStore.setItem(this.KEY_MINE + this.me(), this.mine() ? "0" : "1"); } catch (e) {}
    this.render();
    this.updateCounts();
  },

  isHidden(key) {
    const today = this.rep();
    return this.hides().some(h => h.key === key && (!h.until || h.until >= today));
  },

  // ---- 확인할 일 (자동) ----
  autoGroups() {
    const c = CheckList.collect(null, this.mine());
    const g = [
      { key: "delay", icon: "🔴", title: "지연 Task", items: c.delayed.map(x => ({ k: `WBS:${x.t._uid || x.t.id}`, type: "WBS", id: x.t.id, title: `${x.t.id} ${x.t.name || ""}`, sub: `${x.t.system || ""} · 계획 ${Metrics.f1(x.t.pProg)}% / 실적 ${Metrics.f1(x.t.aProg)}%`, dueDate: x.t.pEnd, tag: `-${Metrics.f1(x.gap)}%p` })) },
      { key: "soon", icon: "⏰", title: `${CheckList.DUE_DAYS}일 안 마감`, items: c.dueSoon.map(t => ({ k: `WBS:${t._uid || t.id}`, type: "WBS", id: t.id, title: `${t.id} ${t.name || ""}`, sub: `${t.system || ""} · 실적 ${Metrics.f1(t.aProg)}%`, dueDate: t.pEnd })) },
      { key: "pred", icon: "⛓", title: "선행 지연 영향", items: c.predHit.map(x => ({ k: `PRED:${x.t._uid || x.t.id}`, type: "WBS", id: x.t.id, title: `${x.t.id} ${x.t.name || ""}`, sub: WbsStatusView.tip(x.r).replace(/\n/g, " · "), dueDate: x.t.pStart, tag: "⛓" })) },
      { key: "dep", icon: "🔗", title: "외부 의존 주의", items: c.deps.map(v => ({ k: `DEP:${v.dep._uid || v.dep.id}`, type: "DEP", id: v.dep.id, title: `${v.dep.id} ${v.dep.title || ""}`, sub: `${v.dep.party || ""} · ${DepList.warnLabel(v.warn.code)} · ${DepList.why(v.warn)}`, dueDate: v.need, tag: DepList.warnLabel(v.warn.code) })) },
      { key: "voc", icon: "📣", title: "미조치 VOC", items: c.vocs.map(v => ({ k: `VOC:${v._uid || v.id}`, type: "VOC", id: v.id, title: `${v.id} ${v.title || ""}`, sub: `${v.system || ""} · ${v.priority || ""} · ${v.status || ""}`, dueDate: v.dueDate })) },
      { key: "deliv", icon: "📑", title: "확인할 산출물", items: c.delivs.map(d => ({ k: `DLV:${d._uid || d.id}`, type: "DLV", id: d.id, title: d.name || "", sub: `${d.system || ""} · ${d.round || ""} · ${d.status || ""}`, dueDate: d.dueDate })) },
      { key: "act", icon: "⚡", title: "미완료 Action Item", items: c.actions.map(a => ({ k: `ACT:${a._mtg}:${a._uid || a.id || a.title}`, type: "MTG", id: a._mtg, title: a.title || "", sub: `${a.owner || ""} · ${a.system || ""}`, dueDate: a.dueDate })) }
    ];
    let hidden = 0;
    g.forEach(x => { const before = x.items.length; x.items = x.items.filter(i => !this.isHidden(i.k)); hidden += before - x.items.length; });
    return { groups: g, hidden };
  },

  // ---- 내 할 일 ----
  sorted(list) {
    const pr = { H: 0, M: 1, L: 2 };
    return list.slice().sort((a, b) => (a.done - b.done) || String(a.dueDate || "9999").localeCompare(String(b.dueDate || "9999")) || ((pr[a.priority] ?? 1) - (pr[b.priority] ?? 1)) || String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  },
  stats() {
    const today = this.rep(), soon = DayUtil.addDays(today, CheckList.DUE_DAYS);
    const open = this.todos().filter(t => !t.done);
    let wk = null;
    try { wk = WBSEngine.getWeekRange(today, projectConfig.weekStartDay); } catch (e) { console.warn("[todo-center]", e); }
    const wkStart = wk ? (wk.start || wk.startDate || wk[0]) : DayUtil.addDays(today, -6);
    return {
      open: open.length,
      late: open.filter(t => Metrics.isPast(t.dueDate, today)).length,
      today: open.filter(t => t.dueDate === today).length,
      soon: open.filter(t => t.dueDate && t.dueDate > today && t.dueDate <= soon).length,
      doneWeek: this.todos().filter(t => t.done && t.doneAt && t.doneAt >= wkStart).length
    };
  },

  // 연결 { type, id, uid }: 고유 키(uid)로 따라감 — 번호(id)는 WBS 에 줄을 끼우거나 ID 를 바꾸면 다른 항목이 됨
  _rowsOf(type) { return { WBS: wbsData, VOC: vocData, REQ: reqMasterData, MTG: meetingsData, DEP: dependencyData, DLV: deliverablesData }[type] || []; },
  _link(type, id) {
    const r = id && this._rowsOf(type).find(x => String(x.id) === id);
    return r ? { type, id, uid: r._uid || "" } : null;
  },
  // 연결한 항목 (지워졌거나 볼 수 없으면 undefined)
  _linked(link) { return this._rowsOf(link.type).find(x => (link.uid ? x._uid === link.uid : String(x.id) === link.id)); },
  _linkHtml(link) {
    const r = this._linked(link), label = `${escapeHtml(I18N.t(this.LINKS[link.type] || link.type))} ${escapeHtml(r ? r.id : link.id)}`;
    return r ? `<button type="button" class="todo-link" data-click="TodoCenter.openLink" data-click-args="${UiEvents.args(link.type, r.id)}" title="연결된 항목 열기">${label}</button>`
      : `<span class="todo-link is-gone" title="${escapeAttr(I18N.t("연결한 항목이 지워졌거나 볼 수 없는 서브시스템의 것입니다."))}">${label}</span>`;
  },

  // 할 일 내용은 여러 줄 (줄바꿈은 Shift+Enter)
  MAX_TITLE: 1000,
  // 입력칸에서 Enter = 추가, Shift+Enter = 줄바꿈 (한글 입력 중 조합 Enter 는 무시)
  enterAdd(e) {
    if (!e || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    this.add();
  },
  add() {
    const v = id => { const el = document.getElementById(id); return el ? String(el.value || "").trim() : ""; };
    const title = v("todoNewTitle");
    if (!title) { showToast("할 일 내용을 입력하세요."); const el = document.getElementById("todoNewTitle"); if (el) el.focus(); return; }
    const lt = v("todoNewLinkType"), lid = v("todoNewLinkId");
    const link = this._link(lt, lid);
    if (lt && lid && !link) showToast(`⚠️ [${this.LINKS[lt]}] ${lid} 을(를) 찾을 수 없어 연결 없이 등록합니다.`);
    todosData.push({
      id: this.newId("TD"), owner: this.me(), kind: "todo", title: title.slice(0, this.MAX_TITLE),
      dueDate: v("todoNewDue"), priority: this.PRI[v("todoNewPri")] ? v("todoNewPri") : "M",
      link, done: false, doneAt: "", createdAt: DayUtil.stamp()
    });
    this.save();
  },
  _find(id) { return this.todos().find(t => t.id === id); },
  toggle(id) {
    const t = this._find(id);
    if (!t) return;
    t.done = !t.done;
    t.doneAt = t.done ? this.rep() : "";
    this.save();
  },
  remove(id) {
    const i = (todosData || []).findIndex(t => t.id === id && String(t.owner || "").toLowerCase() === this.me());
    if (i === -1) return;
    todosData.splice(i, 1);
    if (this._editing === id) this._editing = null;
    this.save();
  },
  clearDone() {
    const me = this.me();
    const before = todosData.length;
    todosData = todosData.filter(t => !(String(t.owner || "").toLowerCase() === me && (t.kind || "todo") === "todo" && t.done));
    if (todosData.length !== before) this.save();
  },
  edit(id) { this._editing = this._editing === id ? null : id; this.render(); },
  saveEdit(id) {
    const t = this._find(id);
    if (!t) return;
    const v = sel => { const el = document.querySelector(sel); return el ? String(el.value || "").trim() : ""; };
    const title = v(`[data-todo-edit="title"]`);
    if (!title) return showToast("할 일 내용을 입력하세요.");
    t.title = title.slice(0, this.MAX_TITLE);
    t.dueDate = v(`[data-todo-edit="dueDate"]`);
    t.priority = this.PRI[v(`[data-todo-edit="pri"]`)] ? v(`[data-todo-edit="pri"]`) : "M";
    const lt = v(`[data-todo-edit="linkType"]`), lid = v(`[data-todo-edit="linkId"]`);
    const link = this._link(lt, lid) || (t.link && t.link.type === lt && t.link.id === lid ? t.link : null);   // 지금 볼 수 없는 항목의 연결도 손대지 않았으면 그대로
    if (lt && lid && !link) return showToast(`⚠️ [${this.LINKS[lt]}] ${lid} 을(를) 찾을 수 없습니다. ID 를 확인하세요.`);
    t.link = link;   // 종류나 ID 를 비우면 연결 없음
    this._editing = null;
    this.save();
  },
  setFilter(f) { this.filter = f; this.render(); },

  // 확인할 일 → 내 할 일로 담기
  fromAuto(key) {
    const item = this.autoGroups().groups.reduce((a, g) => a.concat(g.items), []).find(i => i.k === key);
    if (!item) return;
    if (this.todos().some(t => t.autoKey === key && !t.done)) return showToast("이미 내 할 일에 담겨 있습니다.");
    const link = this._link(item.type, String(item.id));
    todosData.push({
      id: this.newId("TD"), owner: this.me(), kind: "todo", title: item.title.slice(0, this.MAX_TITLE), dueDate: item.dueDate || "",
      priority: key.indexOf("WBS:") === 0 && /^-/.test(item.tag || "") ? "H" : "M", link, autoKey: key,
      done: false, doneAt: "", createdAt: DayUtil.stamp()
    });
    showToast("✅ 내 할 일에 담았습니다.");
    this.save();
  },
  hide(key) {
    todosData.push({ id: this.newId("TH"), owner: this.me(), kind: "hide", key, until: DayUtil.addDays(this.rep(), 7), createdAt: DayUtil.stamp() });
    this.save();
  },
  unhideAll() {
    const me = this.me();
    todosData = todosData.filter(t => !(String(t.owner || "").toLowerCase() === me && t.kind === "hide"));
    this.save();
  },

  openLink(type, id) {
    if (type === "WBS") {
      return CheckList.openTask(id);
    }
    if (type === "VOC") return GShell.reveal("tab-voc", id);
    if (type === "REQ") return GShell.reveal("tab-req", id);
    if (type === "DLV") return GShell.reveal("tab-deliverables", id);
    if (type === "MTG") { GShell.go("tab-meeting"); return MeetingManager.openMinutesForMeeting(id); }
    if (type === "DEP") return DepList.openRecord(id);
  },

  // 홈 단추 · 메뉴 배지용: 기한 지남 + 오늘 마감 (내가 등록한 할 일)
  urgent() { const s = this.stats(); return s.late + s.today; },
  updateCounts() {
    const el = document.getElementById("homeTodoCount");
    if (!el) return;
    const n = this.me() ? this.urgent() : 0;
    el.hidden = !n;
    el.textContent = String(n);
    el.title = n ? `기한 지남·오늘 마감 ${n}건` : "";
  },

  // ---- 화면 ----
  due(iso) {
    if (!iso) return '<span class="todo-due none">마감 없음</span>';
    const n = DayUtil.daysLeft(iso);
    return `<span class="todo-due${n < 0 ? " late" : n === 0 ? " today" : n <= 2 ? " near" : ""}" title="${escapeAttr(iso)}">${DayUtil.dueText(iso)}</span>`;
  },
  render() {
    const box = document.getElementById("homeTodoContainer");
    if (!box || box.style.display === "none") return;
    const s = this.stats();
    const auto = this.autoGroups();
    const autoTotal = auto.groups.reduce((a, g) => a + g.items.length, 0);
    const all = this.sorted(this.todos());
    const list = this.filter === "done" ? all.filter(t => t.done) : this.filter === "all" ? all : all.filter(t => !t.done);
    const A = (...a) => UiEvents.args(...a);
    const own = CheckList.ownSystem();
    const priOpts = cur => Object.keys(this.PRI).map(k => `<option value="${k}" ${k === cur ? "selected" : ""}>${this.PRI[k]}</option>`).join("");
    const row = t => {
      if (this._editing === t.id) {
        return `<li class="todo-item editing">
          <textarea data-todo-edit="title" class="todo-edit-title" rows="${Math.min(6, Math.max(2, String(t.title).split("\n").length))}" maxlength="1000" aria-label="할 일 내용">${escapeHtml(t.title)}</textarea>
          <input type="date" data-todo-edit="dueDate" value="${escapeAttr(t.dueDate || "")}" aria-label="마감일">
          <select data-todo-edit="pri" aria-label="중요도">${priOpts(t.priority)}</select>
          <select data-todo-edit="linkType" aria-label="연결할 항목 종류" title="연결할 항목 (선택)"><option value="">연결 없음</option>${Object.keys(this.LINKS).map(k => `<option value="${k}" ${t.link && t.link.type === k ? "selected" : ""}>${this.LINKS[k]}</option>`).join("")}</select>
          <input type="text" data-todo-edit="linkId" value="${escapeAttr(t.link ? (this._linked(t.link) || t.link).id : "")}" placeholder="ID (예: 1.2.1.1, VOC-06)" aria-label="연결할 항목 ID">
          <button type="button" class="btn btn-xs" data-btn="save" data-click="TodoCenter.saveEdit" data-click-args="${A(t.id)}">저장</button>
          <button type="button" class="btn btn-xs" data-btn="cancel" data-click="TodoCenter.edit" data-click-args="${A(t.id)}">취소</button>
        </li>`;
      }
      const link = t.link ? this._linkHtml(t.link) : "";
      return `<li class="todo-item${t.done ? " done" : ""}">
        <input type="checkbox" class="todo-check" ${t.done ? "checked" : ""} data-change="TodoCenter.toggle" data-change-args="${A(t.id)}" aria-label="완료">
        <span class="todo-pri pri-${escapeAttr(t.priority || "M")}" title="중요도 ${escapeAttr(this.PRI[t.priority] || "보통")}"></span>
        <span class="todo-title" data-i18n-skip>${escapeHtml(t.title).replace(/\n/g, "<br>")}</span>
        ${link}
        ${t.done ? `<span class="todo-due none">${escapeHtml(t.doneAt || "")} 완료</span>` : this.due(t.dueDate)}
        <span class="todo-actions">
          <button type="button" class="todo-icon" data-click="TodoCenter.edit" data-click-args="${A(t.id)}" title="수정" aria-label="수정">✏️</button>
          ${ButtonStandard.del("TodoCenter.remove", A(t.id))}
        </span>
      </li>`;
    };
    const tile = (label, n, cls) => `<div class="todo-tile ${cls}"><span>${label}</span><b>${n}</b></div>`;
    box.innerHTML = `
      <div class="todo-home">
        <div class="todo-tiles">
          ${tile("기한 지남", s.late, s.late ? "late" : "")}
          ${tile("오늘 마감", s.today, s.today ? "today" : "")}
          ${tile(`${CheckList.DUE_DAYS}일 안 마감`, s.soon, "")}
          ${tile("남은 할 일", s.open, "")}
          ${tile("이번 주 완료", s.doneWeek, "ok")}
          ${tile("확인 알림 (자동)", autoTotal, autoTotal ? "auto" : "")}
        </div>
        <div class="todo-grid">
          ${(() => {
            const openTodo = SecFold.isOpen("mw:todo", true);
            const openAuto = SecFold.isOpen("mw:auto", true);
            const openCnt = all.filter(t => !t.done).length, doneCnt = all.filter(t => t.done).length;
            const todoBrief = `진행 ${openCnt} · 완료 ${doneCnt}${s.late ? ` · <span class="wr-brief-warn">지남 ${s.late}</span>` : ""}`;
            const autoBrief = autoTotal ? `<span class="wr-brief-warn">확인 필요 ${autoTotal}건</span>` : "없음";
            return `
          <section class="card todo-panel wr-sec-card${openTodo ? "" : " is-collapsed"}" data-fold-group="mw" data-fold-key="mw:todo">
            <div class="todo-head wr-sec-head">
              <button type="button" class="wr-sec-toggle" data-click="SecFold.toggle" data-click-args='["mw:todo"]' aria-expanded="${openTodo ? "true" : "false"}">
                <span class="wr-sec-chev">▾</span>
                <span class="wr-sec-title">📝 내가 등록한 할 일</span>
                <span class="wr-sec-brief">${todoBrief}</span>
              </button>
              <div class="todo-filters" role="group" aria-label="보기">
                ${[["open", "진행 중", openCnt], ["done", "완료", doneCnt], ["all", "전체", all.length]].map(([k, l, n]) =>
                  `<button type="button" class="todo-filter${this.filter === k ? " active" : ""}" data-click="TodoCenter.setFilter" data-click-args="${A(k)}" aria-pressed="${this.filter === k}">${l} <b>${n}</b></button>`).join("")}
              </div>
            </div>
            <div class="wr-sec-body">
              <div class="todo-form">
                <textarea id="todoNewTitle" class="todo-new-title" rows="2" maxlength="1000" placeholder="할 일을 입력하고 Enter (줄바꿈은 Shift+Enter, 예: 2차 산출물 검토 의견 회신)" aria-label="할 일 내용" data-keydown="TodoCenter.enterAdd" data-keydown-key="Enter" data-keydown-args='["$event"]'></textarea>
                <input type="date" id="todoNewDue" aria-label="마감일" title="마감일">
                <select id="todoNewPri" aria-label="중요도" title="중요도">${priOpts("M")}</select>
                <select id="todoNewLinkType" aria-label="연결할 항목 종류" title="연결할 항목 (선택)">
                  <option value="">연결 없음</option>${Object.keys(this.LINKS).map(k => `<option value="${k}">${this.LINKS[k]}</option>`).join("")}
                </select>
                <input type="text" id="todoNewLinkId" placeholder="ID (예: 1.2.1.1, VOC-06)" aria-label="연결할 항목 ID">
                <button type="button" class="btn btn-sm" data-btn="add" data-click="TodoCenter.add">➕ 추가</button>
              </div>
              ${list.length ? `<ul class="todo-list">${list.map(row).join("")}</ul>`
                : `<div class="todo-empty">${this.filter === "done" ? "완료한 할 일이 없습니다." : "등록한 할 일이 없습니다. 위에 입력하거나, 오른쪽 확인할 일에서 [할 일로 담기]를 누르세요."}</div>`}
              ${all.some(t => t.done) ? `<div class="todo-foot"><button type="button" class="btn btn-xs" data-btn="danger" data-click="TodoCenter.clearDone">🗑️ 완료 항목 전체 삭제</button><span>내 할 일은 본인만 볼 수 있습니다.</span></div>` : `<div class="todo-foot"><span>내 할 일은 본인만 볼 수 있습니다.</span></div>`}
            </div>
          </section>
          <section class="card todo-panel wr-sec-card${openAuto ? "" : " is-collapsed"}" data-fold-group="mw" data-fold-key="mw:auto">
            <div class="todo-head wr-sec-head">
              <button type="button" class="wr-sec-toggle" data-click="SecFold.toggle" data-click-args='["mw:auto"]' aria-expanded="${openAuto ? "true" : "false"}">
                <span class="wr-sec-chev">▾</span>
                <span class="wr-sec-title">🔔 확인 알림 <small>(자동)</small></span>
                <span class="wr-sec-brief">${autoBrief}</span>
              </button>
              <label class="todo-mine"><input type="checkbox" data-change="TodoCenter.toggleMine" ${this.mine() ? "checked" : ""}> 내 담당만${own ? ` (${escapeHtml(own)})` : ""}</label>
            </div>
            <div class="wr-sec-body">
              <div class="todo-auto-hint">기준일 ${escapeHtml(this.rep())} · 마감 ${CheckList.DUE_DAYS}일 이내 · 원본 데이터가 처리되면 자동으로 사라집니다.
                ${auto.hidden ? ` · <span>숨긴 항목 ${auto.hidden}건</span> <button type="button" class="todo-linkbtn" data-click="TodoCenter.unhideAll">다시 보기</button>` : ""}</div>
              ${auto.groups.map(g => `
                <div class="todo-auto-group">
                  <div class="todo-auto-title"><span>${g.icon} <span>${g.title}</span></span><b>${g.items.length}</b></div>
                  ${g.items.length ? `<ul class="todo-auto-list">${g.items.slice(0, 6).map(i => `
                    <li>
                      <button type="button" class="todo-auto-main" data-click="TodoCenter.openLink" data-click-args="${A(i.type, String(i.id))}">
                        <span class="todo-auto-name" data-i18n-skip>${escapeHtml(i.title)}</span><span class="todo-auto-sub">${escapeHtml(i.sub)}</span></button>
                      ${i.tag ? `<span class="todo-gap">${escapeHtml(i.tag)}</span>` : this.due(i.dueDate)}
                      <button type="button" class="todo-icon" data-click="TodoCenter.fromAuto" data-click-args="${A(i.k)}" title="내 할 일로 담기" aria-label="내 할 일로 담기">＋</button>
                      <button type="button" class="todo-icon" data-click="TodoCenter.hide" data-click-args="${A(i.k)}" title="7일 동안 숨기기" aria-label="7일 동안 숨기기">⤫</button>
                    </li>`).join("")}</ul>${g.items.length > 6 ? `<div class="todo-more">외 ${g.items.length - 6}건</div>` : ""}` : `<div class="todo-auto-empty">✓ 없음</div>`}
                </div>`).join("")}
            </div>
          </section>`;
          })()}
        </div>
      </div>`;
    ButtonStandard.apply(box);
    I18N.translateTree(box);
  }
};

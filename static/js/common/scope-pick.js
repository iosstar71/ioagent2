// =============================================================================
// 맨 위 「도메인 › 서브시스템」 — 모든 화면의 조회 범위를 한 곳에서 고름 (2026-12-29 사용자)
//  - 화면마다의 도메인 · 서브시스템 필터는 이 범위 안에서만 좁힘 (목록에 범위 밖 이름이 나오지 않음)
//  - 보고서(PPT · 주간보고 · 메일)는 이 범위를 따르지 않음
//  - 멤버 · 프로젝트마다 기억 (화면 설정 — 자료가 아님), 처음에는 내 담당
//  - Workgroup: 창에서 내 담당을 체크아웃 · 체크인 (LockManager — 판 전용 객체라 있을 때만)
// =============================================================================
var Scope = {
  KEY: "IOSTAR_SCOPE::",
  _sel: null,
  _for: "",
  _key() { return this.KEY + ProjectContext.current + "::" + ((AuthManager.currentUser || {}).empNo || "_"); },
  // 고른 서브시스템 이름 (빈 배열 = 전체)
  list() {
    if (this._for !== this._key()) { this._sel = null; this._for = this._key(); }   // 프로젝트 · 멤버가 바뀌면 그 사람의 범위를 다시 읽음
    if (!this._sel) {
      let v = null;
      try { v = JSON.parse(AppStore.getItem(this._key()) || "null"); } catch (e) { v = null; }   // debt-ok: 화면 설정 읽기 — 없거나 깨졌으면 처음 값
      // 처음 값: 내 담당 (전체 담당이면 전체)
      this._sel = Array.isArray(v) ? v : (Permission.canEditAllSubsystems() || SubsysList.isAll(Permission.ownSubsystem()) ? [] : Permission.ownSubsystems());
    }
    const all = getAllSubsystemNames();
    return this._sel.filter(x => all.includes(x));
  },
  isAll() { return !this.list().length; },
  has(sys) { const l = this.list(); return !l.length || l.includes(String(sys || "").trim()); },
  // 화면 필터(도메인 · 서브시스템)와 함께: 범위 안 + 고른 도메인 + 고른 서브시스템
  match(sys, d, s) {
    const x = String(sys || "").trim();
    return this.has(x) && (!d || d === "ALL" || WBSEngine.getSubsystemDomain(x) === d) && (!s || s === "ALL" || x === s);
  },
  systems() { return getAllSubsystemNames().filter(x => this.has(x)); },
  domains() { const set = new Set(this.systems().map(x => WBSEngine.getSubsystemDomain(x))); return getProjectDomains().filter(d => set.has(d)); },
  first() { return this.list()[0] || ""; },
  // 내 담당 (수정할 수 있는 서브시스템) — 전체 담당이면 모두
  mine() {
    return SubsysList.isAll(Permission.ownSubsystem()) || Permission.canEditAllSubsystems() ? getAllSubsystemNames() : Permission.ownSubsystems().filter(x => x !== "ALL");
  },
  set(names, quiet) {
    const all = getAllSubsystemNames();
    const v = [...new Set(names)].filter(x => all.includes(x));
    this._sel = v.length === all.length ? [] : v;
    try { AppStore.setItem(this._key(), JSON.stringify(this._sel)); } catch (e) { console.warn("[scope]", e); }
    ScopePick.paint();
    updateAllSubsystemFilterDropdowns();
    MasterSyncEngine.syncAll(false, "scope");
    if (!quiet) showToast(this.isAll() ? I18N.t("모든 서브시스템을 봅니다.") : I18N.tf("조회 범위: {s}", { s: ScopePick.label() }));
  },
  // 다른 화면에서 한 건으로 갈 때 범위 밖이면 범위에 더함 (알림)
  include(sys) {
    const x = String(sys || "").trim();
    if (!x || this.has(x)) return false;
    this.set(this.list().concat([x]), true);
    showToast(I18N.tf("{s} 를 조회 범위에 더했습니다.", { s: x }));
    return true;
  },
};
window.Scope = Scope;

// 맨 위 단추 · 고르기 창
var ScopePick = {
  _draft: [],
  _q: "",
  btn() { return document.getElementById("gScopeBtn"); },
  // 단추 글자: 전체 · 생산 · 생산 › 생산계획 외 2 · 생산 외 1 › 5개
  label() {
    const sel = Scope.list();
    if (!sel.length) return I18N.t("전체");
    const doms = [...new Set(sel.map(x => WBSEngine.getSubsystemDomain(x)))];
    if (doms.length > 1) return I18N.tf("{d} 외 {n}", { d: doms[0], n: doms.length - 1 }) + " › " + I18N.tf("{n}개", { n: sel.length });
    const inDom = getAllSubsystemNames().filter(x => WBSEngine.getSubsystemDomain(x) === doms[0]);
    if (inDom.every(x => sel.includes(x))) return doms[0];
    return doms[0] + " › " + (sel.length === 1 ? sel[0] : I18N.tf("{s} 외 {n}", { s: sel[0], n: sel.length - 1 }));
  },
  locks() { return typeof LockManager === "object" && LockManager.active() ? LockManager : null; },   // Workgroup 체크아웃이 켜져 있을 때만 (브라우저에도 LockManager 함수가 있어 object 로 확인)
  paint() {
    const b = this.btn();
    if (!b) return;
    const lk = this.locks(), n = lk ? lk.mySystems().length : 0;
    b.querySelector(".gs-val").textContent = this.label();
    const cnt = b.querySelector(".gs-lock");
    cnt.hidden = !n;
    cnt.textContent = "🔒 " + n;
    b.title = I18N.t("조회할 도메인 · 서브시스템 (모든 화면 공통)") + (Scope.isAll() ? "" : "\n" + Scope.list().join(", "));
  },
  toggle() {
    const m = document.getElementById("gScopeMenu");
    if (!m.hidden) return this.close();
    GShell.closeMenus();
    const seen = this.shown(), sel = Scope.list().filter(x => seen.includes(x));
    this._draft = sel.length ? sel : seen;   // 전체 = 모두 체크한 모양 (0개는 「하나 이상 고르세요」)
    this._q = "";
    m.hidden = false;
    this.render();
    const lk = this.locks();
    if (lk) lk.refresh(true).then(() => { if (!m.hidden) this.render(); });   // 열 때 한 번 (주기 통신 없음)
    const q = m.querySelector(".gs-search");
    if (q) q.focus();
  },
  close() { const m = document.getElementById("gScopeMenu"); if (m) m.hidden = true; },
  _on(x) { return this._draft.includes(x); },
  pick(sys) {
    this._draft = this._on(sys) ? this._draft.filter(x => x !== sys) : this._draft.concat([sys]);
    this.render();
  },
  // 고를 수 있는 서브시스템 (담당만 보는 역할은 담당만)
  shown() { return Permission.seesAll() ? getAllSubsystemNames() : Scope.mine(); },
  // 도메인별 묶음 [이름, 서브시스템들] — 내 담당을 앞에
  groups() {
    const mine = Scope.mine(), by = new Map(getProjectDomains().map(d => [d, []]));
    this.shown().forEach(x => { const d = WBSEngine.getSubsystemDomain(x); if (!by.has(d)) by.set(d, []); by.get(d).push(x); });
    return [...by].filter(g => g[1].length).map(([d, subs]) => [d, subs.filter(x => mine.includes(x)).concat(subs.filter(x => !mine.includes(x)))]);
  },
  // 도메인 체크 칸: 그 도메인 전체를 고르거나 뺌
  pickDomain(d) {
    const subs = (this.groups().find(g => g[0] === d) || [d, []])[1], on = subs.every(x => this._on(x));
    this._draft = on ? this._draft.filter(x => !subs.includes(x)) : [...new Set(this._draft.concat(subs))];
    this.render();
  },
  pickAll() { this._draft = this.shown(); this.render(); },
  pickNone() { this._draft = []; this.render(); },
  pickMine() { this._draft = Scope.mine(); this.render(); },
  // 접은 도메인 (멤버 · 프로젝트마다 기억 — 처음에는 모두 펼침)
  _foldKey() { return Scope._key() + "::FOLD"; },
  folded() {
    try { const v = JSON.parse(AppStore.getItem(this._foldKey()) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }   // debt-ok: 화면 설정 읽기 — 깨졌으면 모두 펼침
  },
  _setFold(v) { AppStore.setItem(this._foldKey(), JSON.stringify(v)); this.render(); },
  fold(d) { const f = this.folded(); this._setFold(f.includes(d) ? f.filter(x => x !== d) : f.concat([d])); },
  // 하나라도 펼쳐져 있으면 모두 접고, 모두 접혀 있으면 모두 펼침
  foldAll() { const doms = this.groups().map(g => g[0]), f = this.folded(); this._setFold(doms.every(d => f.includes(d)) ? [] : doms); },
  search(v) { this._q = String(v || "").trim().toLowerCase(); this.render(true); },
  apply() { if (!this._draft.length) return; Scope.set(this._draft); this.close(); },
  _hit(x) {
    if (!this._q) return true;
    const m = (subsystemsMeta || []).find(s => s.name === x) || {};
    return [x, m.code, WBSEngine.getSubsystemDomain(x), m.pm && Who.name(m.pm)].filter(Boolean).join(" ").toLowerCase().includes(this._q);
  }

};

// 창 그리기 — 도메인마다 한 묶음 (체크 칸 = 도메인 전체, 화살표 = 접기 · 펼치기)
Object.assign(ScopePick, {
  render(bodyOnly) {
    const m = document.getElementById("gScopeMenu");
    if (!m || m.hidden) return;
    const old = m.querySelector(".gs-body"), top = old ? old.scrollTop : 0, on = document.activeElement, at = on && m.contains(on) ? on.dataset.gs : "";
    const t = x => escapeHtml(I18N.t(x)), btn = (fn, x) => `<button type="button" class="btn btn-xs" data-gs="${fn}" data-click="ScopePick.${fn}">${t(x)}</button>`;
    const groups = this.groups(), mine = Scope.mine(), mineAll = mine.length === getAllSubsystemNames().length, lk = this.locks(), folded = this.folded();
    const body = groups.map(([d, subs]) => this._groupHtml(d, subs, lk, mineAll ? null : mine, folded.includes(d) && !this._q)).join("")
      || `<div class="u-c-muted u-p-15">${t("서브시스템이 없습니다.")}</div>`;
    if (bodyOnly && old) old.innerHTML = body;
    else {
      const n = this._draft.length, total = this.shown().length, outAll = lk && n < total && this._draft.filter(x => Permission.canWriteSubsystem(x) && !lk.holder(x)).length;
      m.innerHTML = `<div class="gs-head"><input type="text" class="gs-search" data-gs="q" value="${escapeAttr(this._q)}" placeholder="${escapeAttr(I18N.t("서브시스템 · 코드 · 담당 PM 찾기"))}" data-input="ScopePick.search" data-input-args='["$value"]'></div>`
        + `<div class="gs-tools">${btn("pickAll", "전체 선택")}${btn("pickNone", "전체 해제")}${mineAll ? "" : btn("pickMine", "내 담당만")}<span class="u-flex1"></span>${btn("foldAll", groups.every(g => folded.includes(g[0])) ? "모두 펼치기" : "모두 접기")}</div>`
        + `<div class="gs-body">${body}</div>`
        + `<div class="gs-foot"><span class="gs-count${n ? "" : " none"}">${escapeHtml(!n ? I18N.t("하나 이상 고르세요") : n === total ? I18N.tf("전체 {n}개", { n }) : I18N.tf("선택 {n} / {t}개", { n, t: total }))}</span>`
        + (outAll ? `<button type="button" class="btn btn-xs" data-btn="save" data-click="ScopePick.checkoutPicked">🔒 ${escapeHtml(I18N.tf("선택한 내 담당 모두 체크아웃 ({n})", { n: outAll }))}</button>` : "")
        + `<span class="u-flex1"></span><button type="button" class="btn btn-xs" data-btn="cancel" data-click="ScopePick.close">${t("닫기")}</button>`
        + `<button type="button" class="btn btn-primary btn-xs" data-click="ScopePick.apply"${n ? "" : " disabled"}>${t("적용")}</button></div>`;
    }
    m.querySelectorAll("[data-part]").forEach(c => { c.indeterminate = true; });   // 일부만 고른 도메인 (–)
    m.querySelector(".gs-body").scrollTop = top;
    const again = at && !bodyOnly && [...m.querySelectorAll("[data-gs]")].find(e => e.dataset.gs === at);   // 다시 그려도 자판 위치 그대로
    if (again) again.focus();
    if (Icons.apply) Icons.apply(m);
    I18N.translateTree(m);
  },
  _groupHtml(d, subs, lk, mine, fold) {
    const list = subs.filter(x => this._hit(x)), n = subs.filter(x => this._on(x)).length;
    if (!list.length) return "";
    return `<div class="gs-grp"><div class="gs-grp-head"><label><input type="checkbox" data-gs="${escapeAttr("d:" + d)}"${n === subs.length ? " checked" : n ? " data-part" : ""} data-change="ScopePick.pickDomain" data-change-args="${UiEvents.args(d)}">`
      + `<span data-i18n-skip="text">${escapeHtml(d)}</span> <small>${n} / ${subs.length}</small></label>`
      + `<button type="button" class="gs-fold" data-gs="${escapeAttr("f:" + d)}" data-click="ScopePick.fold" data-click-args="${UiEvents.args(d)}" aria-expanded="${!fold}" title="${escapeAttr(I18N.t(fold ? "펼치기" : "접기"))}">${fold ? "▾" : "▴"}</button></div>`
      + (fold ? "" : `<div class="gs-rows">${list.map(x => this._rowHtml(x, lk, !mine || mine.includes(x), !!mine)).join("")}</div>`) + `</div>`;
  },
  _rowHtml(x, lk, edit, mark) {
    return `<div class="gs-row"><label title="${escapeAttr(x)}"><input type="checkbox" data-gs="${escapeAttr("s:" + x)}"${this._on(x) ? " checked" : ""} data-change="ScopePick.pick" data-change-args="${UiEvents.args(x)}">`
      + `<span data-i18n-skip="text">${escapeHtml(x)}</span>${edit && mark ? `<em class="gs-mine">${escapeHtml(I18N.t("내 담당"))}</em>` : ""}</label>${lk ? this._lockHtml(x, lk, edit) : ""}</div>`;
  },
  // 체크아웃 상태: 내 담당 = [체크아웃] / [체크인], 참조 = 편집 중인 사람만 (단추 없음)
  _lockHtml(x, lk, edit) {
    const h = lk.holder(x);
    if (h && lk.mine(x)) return `<span class="gs-lk mine">${escapeHtml(I18N.t("내가 편집 중"))}</span>`
      + `<button type="button" class="btn btn-xs" data-btn="save" data-click="ScopePick.checkin" data-click-args="${UiEvents.args(x)}">${escapeHtml(I18N.t("체크인"))}</button>`;
    if (h) return `<span class="gs-lk other">🔒 <span data-i18n-skip="text">${escapeHtml(lk.who(h))}</span> ${escapeHtml(I18N.t("편집 중"))}</span>`;
    if (edit && Permission.canWriteSubsystem(x)) return `<button type="button" class="btn btn-xs" data-click="ScopePick.checkout" data-click-args="${UiEvents.args(x)}">${escapeHtml(I18N.t("체크아웃"))}</button>`;
    return "";
  },
  // 체크아웃하면 그 서브시스템을 조회 범위에 더함
  async checkout(sys) {
    const lk = this.locks();
    if (!lk) return;
    await lk.checkout(sys);
    if (lk.mine(sys)) { if (!this._on(sys)) this._draft.push(sys); Scope.include(sys); }
    this.paint(); this.render();
  },
  async checkoutPicked() {
    const lk = this.locks();
    if (!lk) return;
    const list = this._draft.filter(x => Permission.canWriteSubsystem(x) && !lk.holder(x));
    if (list.length) await lk.checkout(list);
    Scope.set(this._draft, true);
    this.paint(); this.render();
  },
  async checkin(sys) {
    const lk = this.locks();
    if (!lk) return;
    await lk.checkin([sys]);
    this.paint(); this.render();
  }
});
window.ScopePick = ScopePick;

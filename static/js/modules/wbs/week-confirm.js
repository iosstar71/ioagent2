// =============================================================================
// 실적 확정 창 (WeekConfirm) — WBS 의 [실적 확정] · 현황의 미확정 안내 · 지난 주차 등록 · 주간보고 [작성 완료]가 같은 창을 씀
// -----------------------------------------------------------------------------
//  - 단위 = 서브시스템 × 주. 확정하기 전에 볼 건수(기한 지난 미완료 · 종료일 없는 완료 · 일정 없음)를 함께 보임 — 바뀐 실적이 없어도 확정할 수 있음
//  - 확정 · 취소는 누르는 즉시 저장 (저장하지 않은 실적도 함께). 확정하면 그 주의 실적은 잠김
//  규칙은 common/calc/week-actual.js, 확정했는지 · 저장은 core/week-view.js
// =============================================================================
var WeekConfirm = {
  _ctx: null,   // { iso, week, systems, need: 모두 확정해야 하는 창(작성 완료)인가, done: 창이 닫힐 때 }

  // [실적 확정]: 맨 위 조회 범위 안의 서브시스템
  open() { this._show({ iso: DayUtil.rep(), systems: Scope.systems() }); },
  // 지난 주차 등록 막대의 [실적 확정]: 그 주에 내가 확정할 것만
  forWeek(week, systems) { return this._show({ iso: week, systems }); },
  // 작성 완료 · 숫자 업데이트 앞: 모두 확정했으면 true, 아니면 창을 열어 모두 확정하면 true (권한이 없으면 안내만)
  async ensure(iso, systems) {
    const left = WeekView.unconfirmed(iso, systems).list;
    if (!left.length) return true;
    const others = left.filter(s => !WeekView.canRegister(s));
    if (others.length) { showToast(I18N.tf("🔒 실적을 확정해야 작성 완료할 수 있습니다. 담당 PL 이 먼저 확정해야 합니다: {s}", { s: others.join(", ") }), "warning"); return false; }
    return this._show({ iso, systems, need: true });
  },

  _show(opt) {
    const week = WeekView.target(opt.iso);
    if (!week) { showToast(I18N.t("ℹ️ 주별 실적 기록을 시작하기 전 주차입니다. 기준일을 이번 주로 바꾼 뒤 확정해 주세요."), "warning"); return Promise.resolve(false); }
    this._end(false);
    return new Promise(done => {
      this._ctx = Object.assign({}, opt, { week, done, picks: null });
      const el = document.createElement("div");
      el.id = "weekConfirmModal";
      el.className = "wwt-overlay";
      el.innerHTML = `<div class="wwt-dialog" role="dialog" aria-modal="true">
        <div class="wwt-head"><b class="wwt-title" id="wcTitle"></b><button type="button" class="btn btn-sm btn-ico" data-btn="close" data-click="WeekConfirm.close" title="닫기">✕</button></div>
        <div class="wwt-body"><div class="wwt-box">
          <div class="wwt-lead" id="wcLead"></div>
          <div class="wwt-scroll wc-scroll"><table class="matrix-table wwt-table"><thead><tr>
            <th><input type="checkbox" id="wcAll" data-change="WeekConfirm.pickAll" data-change-args='["$checked"]' aria-label="모두 고르기"></th>
            <th>서브시스템</th><th>상태</th><th>기한 지난 미완료</th><th>종료일 없는 완료</th><th>일정 없음</th></tr></thead><tbody id="wcBody"></tbody></table></div>
          <div class="wwt-note">${escapeHtml(I18N.t("확정하면 그 주차까지의 실적이 저장되고 잠깁니다 (확정하지 않은 앞 주차 포함). 고치려면 확정을 취소하세요 — 뒤 주차의 확정도 함께 취소됩니다."))}</div>
          <div class="wwt-foot" id="wcFoot"></div>
        </div></div></div>`;
      document.body.appendChild(el);
      this.render();
    });
  },
  close() { this._end(false); },
  _end(ok) {
    const c = this._ctx, el = document.getElementById("weekConfirmModal");
    this._ctx = null;
    if (el) el.remove();
    if (c) c.done(ok);
  },

  // 서브시스템마다: 확정했나 · 확정할 것이 있나 · 확정하기 전에 볼 건수 (그 주의 실적 기준)
  _rows() {
    const { iso, week, systems } = this._ctx, left = new Set(WeekView.unconfirmed(iso, systems).list);
    return WeekView.asOf(iso, () => systems.map(sys => {
      const rows = wbsData.filter(t => t && t.system === sys), last = WeekView.rows().filter(r => r.system === sys && r.confirmAt && WeekActual.covers(r.week, week)).sort((a, b) => (a.week < b.week ? -1 : 1))[0];
      return { sys, can: WeekView.canRegister(sys), on: !!last, by: last, need: left.has(sys),
        late: Metrics.tasksPast(rows, DayUtil.rep()).length, noEnd: rows.filter(wbsNoEnd).length, noPlan: WBSEngine.noPlanRows(rows).length };
    }));
  },
  render() {
    const c = this._ctx, list = this._rows(), left = list.filter(x => x.need), esc = escapeHtml, no = WeekFmt.label(c.week);
    if (!c.picks) c.picks = new Set(left.filter(x => x.can).map(x => x.sys));
    const text = (id, s) => { document.getElementById(id).textContent = s; }, num = n => (n ? `<b class="u-c-danger">${n}</b>` : "0");
    text("wcTitle", I18N.tf("✅ 실적 확정 — {w} (~ {d})", { w: no, d: c.week }));
    text("wcLead", (c.need ? I18N.t("작성 완료하려면 먼저 실적을 확정해야 합니다.") + " " : "") + (left.length ? I18N.tf("확정하지 않은 서브시스템 {n}개 / 전체 {t}개", { n: left.length, t: list.length }) : I18N.t("모두 확정했습니다.")));
    VList.render("wcBody", list, { all: true, key: x => x.sys, row: x => `<tr>
      <td class="u-tc"><input type="checkbox" ${c.picks.has(x.sys) ? "checked" : ""} ${x.can ? "" : "disabled"} data-change="WeekConfirm.pick" data-change-args="${UiEvents.args(x.sys, "$checked")}" aria-label="${escapeAttr(x.sys)}"></td>
      <td><b data-i18n-skip>${esc(x.sys)}</b></td>
      <td>${x.on ? `<span class="status-tag tag-completed">${esc(I18N.t("확정"))}</span> <span class="u-fs-xs u-c-muted" data-i18n-skip>${esc(`${x.by.confirmBy || ""} ${String(x.by.confirmAt).slice(0, 16)}`)}</span>`
        : x.need ? `<span class="status-tag tag-progress">${esc(I18N.t("미확정"))}</span>` : `<span class="u-c-muted">${esc(I18N.t("이 주차에 할 일 없음"))}</span>`}</td>
      <td class="u-tc">${num(x.late)}</td><td class="u-tc">${num(x.noEnd)}</td><td class="u-tc">${num(x.noPlan)}</td></tr>`,
      empty: `<tr><td colspan="6" class="u-tc u-c-muted">${esc(I18N.t("조회할 서브시스템이 없습니다."))}</td></tr>` });
    const pick = list.filter(x => c.picks.has(x.sys) && x.can), on = pick.filter(x => x.on).length, off = pick.length - on, all = /** @type {HTMLInputElement} */ (document.getElementById("wcAll"));
    all.checked = pick.length > 0 && pick.length === list.filter(x => x.can).length;
    all.disabled = !list.some(x => x.can);
    document.getElementById("wcFoot").innerHTML = `${list.some(x => x.can) ? `<button type="button" class="btn btn-sm" data-btn="save" ${off ? "" : "disabled"} data-click="WeekConfirm.confirm">${esc(I18N.tf("실적 확정 ({n})", { n: off }))}</button>
      <button type="button" class="btn btn-sm" data-btn="neutral" ${on ? "" : "disabled"} data-click="WeekConfirm.cancel">${esc(I18N.tf("확정 취소 ({n})", { n: on }))}</button>` : ""}
      <button type="button" class="btn btn-sm" data-btn="close" data-click="WeekConfirm.close">닫기</button>`;
    const box = document.getElementById("weekConfirmModal");
    ButtonStandard.apply(box);
    I18N.translateTree(box);
  },
  pick(sys, on) { if (on) this._ctx.picks.add(sys); else this._ctx.picks.delete(sys); this.render(); },
  pickAll(on) { this._ctx.picks = new Set(on ? this._ctx.systems.filter(s => WeekView.canRegister(s)) : []); this.render(); },
  _picked(on) { const c = this._ctx; return [...c.picks].filter(s => WeekView.canRegister(s) && WeekView.confirmed(s, c.week) === on); },

  async confirm() {
    const c = this._ctx, list = this._picked(false), r = await WeekView.confirm(list, c.week);
    if (!r.ok && !r.nothing) return showToast(I18N.t("❌ 저장하지 못해 실적을 확정하지 않았습니다. 다시 눌러 주세요."), "error");
    showToast(I18N.tf("✅ 서브시스템 {n}개의 실적을 확정했습니다.", { n: list.length }));
    if (this._ctx !== c) return;
    if (!WeekView.unconfirmed(c.iso, c.systems).list.length) this._end(true); else { c.picks = null; this.render(); }
    await WeekRegister.confirmed();
  },
  async cancel() {
    const c = this._ctx, list = this._picked(true), r = await WeekView.unconfirm(list, c.week);
    if (!r.ok && !r.nothing) return showToast(I18N.t("❌ 저장하지 못해 확정을 취소하지 못했습니다. 다시 눌러 주세요."), "error");
    showToast(I18N.tf("↩️ 서브시스템 {n}개의 실적 확정을 취소했습니다. 실적을 고친 뒤 다시 확정해 주세요.", { n: list.length }));
    if (this._ctx === c) { c.picks = null; this.render(); }
  }
};
window.WeekConfirm = WeekConfirm;

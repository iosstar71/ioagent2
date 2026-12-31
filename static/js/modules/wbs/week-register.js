// =============================================================================
// 미등록 실적 안내 · 지난 주차 실적 등록 (WeekRegister)
// -----------------------------------------------------------------------------
//  - 알림: 기준일을 바꾸면 오늘(이 PC 의 날짜) 전에 끝난 주 가운데 실적을 등록하지 않은 주를 알림 — 모든 사람이 보고,
//    등록 단추는 등록할 수 있는 사람(PM 전체 · PL 담당)에게만. 다른 사람이 기준일을 바꾼 주에는 처음 들어올 때 한 번
//  - 등록: WBS 화면을 그 주차의 기준일로 열고(위 한 줄 표시), [저장]하면 다음 주차로. 끝나면 원래 기준일로 돌아옴
//    등록하는 동안 옮긴 기준일은 저장하지 않음 (config — DataRegistry.get 이 원래 기준일로 돌려 줌)
//  그 주의 값을 화면에 넣고 고친 값을 적는 일은 core/week-view.js (WeekView)
// =============================================================================
var WeekRegister = {
  active: null,   // { week: 등록 중인 주, no: 주차, total: 처음 남은 주 수, back: 원래 기준일 }

  // ---- 알림 ----
  _off() { return !AuthManager.currentUser || ProjectContext.readOnly() || (typeof ReportView !== "undefined" && ReportView.active); },
  // 등록하지 않은 주 가운데 내가 등록할 수 있는 것만
  _mine(list) { return list.map(x => Object.assign({}, x, { systems: x.systems.filter(s => WeekView.canRegister(s)) })).filter(x => x.systems.length); },
  _key(k) { return `PPRJMGMT_WEEK_${k}::${ProjectContext.current}::${Permission.user().empNo || ""}`; },
  _read(k) { try { return JSON.parse(AppStore.getItem(this._key(k)) || "null"); } catch (e) { console.warn("[WeekRegister]", e); return null; } },
  _write(k, v) { try { AppStore.setItem(this._key(k), JSON.stringify(v)); } catch (e) { console.warn("[WeekRegister]", e); } },
  _weekText(list) {
    const no = x => I18N.tf("{n}주차", { n: x.no });
    return list.length > 4 ? I18N.tf("{a} ~ {b} 중 {n}개 주차", { a: no(list[0]), b: no(list[list.length - 1]), n: list.length }) : list.map(no).join(", ");
  },
  // 「오늘 하루 보지 않기」 뒤에 새로 빠진 주 · 서브시스템이 생기면 다시 알림
  _sig(list) { return list.flatMap(x => x.systems.map(s => `${x.week}|${s}`)); },

  async notice() {
    this._write("SEEN", { date: projectConfig.reportDate, week: WeekView.thisWeek() });
    if (this._off() || this.active) return;
    const all = WeekView.missing(), sig = this._sig(all), hide = this._read("HIDE");
    if (!all.length || (hide && hide.day === DayUtil.today() && sig.every(x => hide.sig.includes(x)))) return;
    const mine = this._mine(all), list = mine.length ? mine : all, systems = [...new Set(list.flatMap(x => x.systems))];
    const text = I18N.tf("{w} 실적이 등록되지 않았습니다. ({s})", { w: this._weekText(list), s: systems.join(", ") });
    const more = I18N.t(mine.length ? "등록 후 주간보고를 업데이트해 주세요." : "현황이 실제와 다를 수 있습니다.");
    const buttons = mine.length
      ? [{ id: "go", label: "실적 등록 (WBS 화면)", cls: "btn-primary" }, { id: "later", label: "나중에", cls: "btn-secondary" }]
      : [{ id: "ok", label: "확인", cls: "btn-primary" }];
    const choice = await SyncUI.ask("미등록 실적 안내", `${text}\n${more}`, buttons,
      `<label class="u-flex u-ai-center u-gap-6 u-fs-sm"><input type="checkbox" id="weekNoticeHide"> ${escapeHtml(I18N.t("오늘 하루 보지 않기"))}</label>`);
    const box = /** @type {HTMLInputElement|null} */ (document.getElementById("weekNoticeHide"));
    if (box && box.checked) this._write("HIDE", { day: DayUtil.today(), sig });
    if (choice === "go") this.start();
  },
  // 로그인을 마쳤을 때: 다른 사람이 기준일을 바꾼 주에 처음 들어왔으면 한 번
  entered() {
    this.active = null;
    this._bar();
    const seen = this._read("SEEN");
    if (!seen || (seen.date !== projectConfig.reportDate && seen.week !== WeekView.thisWeek())) this.notice();
  },

  // ---- 등록 ----
  // 등록하는 동안 저장 · 비교에 쓰는 설정은 원래 기준일로
  config() { return this.active ? Object.assign({}, projectConfig, { reportDate: this.active.back }) : projectConfig; },
  // 등록하는 동안 설정을 새로 받음 (저장 · 새로고침) — 받은 기준일은 끝났을 때 돌아갈 날, 화면은 등록 중인 주 그대로
  tookConfig(cfg) {
    if (!this.active || !this.active.week) return;
    this.active.back = cfg.reportDate || this.active.back;
    cfg.reportDate = this.active.week;
  },
  start() {
    const list = this._mine(WeekView.missing());
    if (!list.length) return;
    GShell.go("tab-wbs");
    this.active = { week: "", no: 0, total: list.length, back: projectConfig.reportDate };
    this._go(list[0]);
  },
  _go(x) {
    const box = document.querySelector("#tab-wbs .table-container"), top = box ? box.scrollTop : 0;
    this.active.week = x.week;
    this.active.no = x.no;
    this._bar();
    setReportDate(x.week);
    if (box) box.scrollTop = top;   // 다음 주차로 넘어가도 보던 줄 그대로
  },
  // 저장을 마칠 때마다 (SyncManager.save): 이 주차를 다 등록했으면 다음 주차로, 남은 주차가 없으면 끝
  saved(r) {
    if (!this.active) return;
    const left = this._mine(WeekView.missing()), cur = left.find(x => x.week === this.active.week);
    if (!cur) { if (left.length) this._go(left[0]); else this._finish(); return; }
    if (projectConfig.reportDate !== cur.week) this._go(cur); else this._bar();
    if (r.nothing) showToast(I18N.t("ℹ️ 바뀐 실적이 없습니다. 실적이 그대로면 [변동 없음]을 눌러 주세요."), "warning");
  },
  // [변동 없음]: 이 주차에 남은 서브시스템은 앞 주와 같은 실적으로 등록
  async noChange() {
    if (!this.active) return;
    WeekView.capture();
    const cur = this._mine(WeekView.missing()).find(x => x.week === this.active.week);
    if (cur) cur.systems.forEach(s => { WeekView.rowFor(s, cur.week).done = true; });
    await SyncManager.save(["wbsData", "actualsData"], { notify: true });
  },
  // [닫기] · 등록이 끝남 → 원래 기준일로
  close() {
    if (!this.active) return;
    const back = this.active.back;
    this.leave();
    setReportDate(back);
  },
  leave() {
    if (!this.active) return;
    this.active = null;
    this._bar();
  },
  async _finish() {
    this.close();
    if (!WeeklyReportManager.staleForMe().length) { showToast(I18N.t("✅ 실적 등록 완료")); return; }
    const choice = await SyncUI.ask("실적 등록 완료", I18N.t("주간보고 업데이트가 필요합니다."),
      [{ id: "go", label: "주간보고 업데이트", cls: "btn-primary" }, { id: "later", label: "나중에", cls: "btn-secondary" }]);
    if (choice === "go") await WeeklyReportManager.updateStale();
  },

  // WBS 화면 위 한 줄 (등록하는 동안 가중치 산식 안내 줄은 감춰 표 높이를 지킴)
  _bar() {
    const el = document.getElementById("wbsRegisterBar"), formula = document.getElementById("wbsWeightFormulaBar"), a = this.active;
    if (!el) return;
    el.hidden = !a;
    if (formula) formula.hidden = !!a;
    if (!a) { el.innerHTML = ""; return; }
    const left = this._mine(WeekView.missing()), cur = left.find(x => x.week === a.week), nth = Math.max(1, a.total - left.length + 1);
    const own = getAllSubsystemNames().filter(s => WeekView.canRegister(s));
    const rest = cur && cur.systems.length < own.length ? I18N.tf("남은 서브시스템: {s}", { s: cur.systems.join(", ") }) : "";
    const how = I18N.t(left.length > 1 ? "실적을 입력하고 [저장]하면 다음 주차로 넘어갑니다." : "실적을 입력하고 [저장]하면 등록이 끝납니다.");
    el.innerHTML = `<b>${escapeHtml(I18N.tf("{n}주차 등록 중 ({i}/{t})", { n: a.no, i: nth, t: Math.max(a.total, nth) }))}</b>
      <span class="wbs-register-text" title="${escapeAttr(`${how} ${rest}`)}">${escapeHtml(how)}${rest ? ` <b data-i18n-skip>${escapeHtml(rest)}</b>` : ""}</span>
      <button type="button" class="btn btn-sm" data-btn="neutral" data-click="WeekRegister.noChange" title="${escapeAttr(I18N.t("이 주차에 바뀐 실적이 없음 — 앞 주차와 같은 실적으로 등록합니다"))}">${escapeHtml(I18N.t("변동 없음"))}</button>
      <button type="button" class="btn btn-sm" data-btn="close" data-click="WeekRegister.close">${escapeHtml(I18N.t("닫기"))}</button>`;
  }
};
window.WeekRegister = WeekRegister;

// =============================================================================
// 외부 의존 · 선행 Task 현황 (DepStatus) — 현황 › 지연·이슈 카드와 주간보고(작성 · 보기 · PPT · 메일)가 같은 자료를 씀
//  - 계산: 외부 의존 경고 Metrics.depView · 필요일 분포 Metrics.depBuckets, 선행 Task WBSEngine.predStatus
//  - 주간보고: 후보 = 보고 범위의 미완료 외부 의존 중 경고(지연 · 주의 · 미확인) 또는 필요일이 reportDays 안 + 선행 Task 현황.
//    고른 것 · 한 줄 조치는 보고서의 depItems { 열쇠: { off, action } } 에, 작성 완료 때 실린 줄을 스냅샷 depReport 로
//  - 보고 · 현황에서는 Task 진척 다음에 둠 (내 Task 가 먼저)
// =============================================================================
var DepStatus = {
  _f: { dep: "ALL", pred: "ALL" },
  _touched: false,   // 주간보고 작성 화면에서 [✓] 를 눌러 외부 의존 자료가 바뀜 → 작성 완료 때 함께 저장
  OPEN_WARN: ["late", "warn", "stale"],
  REASON_CLS: { delayed: "tag-delayed", notStarted: "tag-hold", chain: "tag-hold", started: "tag-pred", soon: "tag-pred" },
  BUCKET_LABEL: { past: "필요일 지남", thisWeek: "이번 주", nextWeek: "다음 주", weeks2to4: "2 ~ 4주 뒤", later: "그 뒤" },

  _esc(s) { return escapeHtml(String(s == null ? "" : s)); },
  _sysOf(d) { return (d.systems && d.systems.length ? d.systems : [d.system]).filter(Boolean); },
  _md(iso) { return iso ? String(iso).slice(5) : "-"; },
  _left(n) { return n === null || n === undefined ? "" : n >= 0 ? `D-${n}` : `D+${-n}`; },

  // systems: 범위 서브시스템 목록 (null = 전체)
  collect(systems) {
    const ref = DayUtil.rep(), rules = DepList.rules();
    const all = DepList.views();
    const views = all.filter(v => !systems || this._sysOf(v.dep).some(s => systems.indexOf(s) !== -1));
    const wk = WBSEngine.getWeekRange(ref, projectConfig.weekStartDay);
    const chainIds = new Set();
    all.forEach(v => { if (this.OPEN_WARN.indexOf(v.warn.code) !== -1) v.tasks.forEach(x => chainIds.add(String(x.id))); });
    const preds = WBSEngine.predStatus(wbsData || [], ref, { aheadDays: rules.predAheadDays, chainIds }).rows
      .filter(r => !systems || systems.indexOf(r.task.system) !== -1);
    const ps = { rows: preds.length, tasks: new Set(preds.map(r => r.task)).size, delayed: 0, notStarted: 0, chain: 0, started: 0, soon: 0 };
    preds.forEach(r => { ps[r.reason]++; });
    let done = 0, live = 0;
    views.forEach(v => { if (v.dep.status === "취소") return; live++; if (v.dep.status === "완료") done++; });
    return {
      ref, wk, rules, views, open: DepList._sorted(views.filter(v => v.warn.code !== "none")),
      stats: Metrics.depStats(views), donePct: live ? Math.round(done / live * 100) : 0,
      buckets: Metrics.depBuckets(views, ref, wk.end), preds, predStats: ps
    };
  },

  // ---- 한 줄 모양 (현황 · 보고 공통) ----
  startText(r) {
    if (r.taskStarted) return I18N.t("진행 중");
    if (r.startLeft === null) return "-";
    return r.startLeft >= 0 ? I18N.tf("시작까지 D-{n}", { n: r.startLeft }) : I18N.tf("시작 지남 D+{n}", { n: -r.startLeft });
  },
  // 보고 자료에는 한국어 그대로 넣고(스냅샷 · PPT), 화면에 보일 때 번역 (translateTree)
  predStateKo(p, ref) {
    const st = WBSEngine.getTaskStatus(p, ref), a = Math.round(parseFloat(p.aProg) || 0);
    return a > 0 ? `${st.label} ${a}%` : st.label;
  },
  predState(p, ref) {
    const st = WBSEngine.getTaskStatus(p, ref), a = Math.round(parseFloat(p.aProg) || 0);
    return a > 0 ? `${I18N.t(st.label)} ${a}%` : I18N.t(st.label);
  },
  reasonLabel(code) { return I18N.t(WBSEngine.PRED_STATUS_REASON[code] || code); },
  warnTag(code, label) { return `<span class="status-tag ${DepList.WARN_CLS[code] || ""}">${this._esc(label)}</span>`; },

  // ---- 현황 › 지연·이슈 ----
  kpiHtml(c) {
    const s = c.stats, p = c.predStats;
    const depTone = s.late ? "kpi-tone-bad" : s.warn || s.stale ? "kpi-tone-warn" : "kpi-tone-ok";
    const predTone = p.delayed ? "kpi-tone-bad" : p.rows ? "kpi-tone-warn" : "kpi-tone-ok";
    const b = (n, cls) => `<b class="${n ? cls : ""}">${n}</b>`;
    return `<div class="kpi-card ${depTone} u-pointer" data-click="GShell.go" data-click-args='["tab-dep"]'>
        <div class="kpi-title">🔗 ${this._esc(I18N.tf("외부 의존 (완료율 {n}%)", { n: c.donePct }))}</div>
        <div class="kpi-value">${s.open}<span class="u-fs-sm u-c-muted"> / ${s.total}</span></div>
        <div class="kpi-sub"><span>${I18N.t("지연")}</span> ${b(s.late, "u-c-danger")} · <span>${I18N.t("주의")}</span> ${b(s.warn, "u-c-warning")} · <span>${I18N.t("미확인")}</span> ${b(s.stale, "u-c-warning")}</div>
      </div>
      <div class="kpi-card ${predTone} u-pointer" data-click="GShell.go" data-click-args='["tab-wbs"]'>
        <div class="kpi-title">⛓ ${this._esc(I18N.tf("선행 Task (영향 Task {n})", { n: p.tasks }))}</div>
        <div class="kpi-value">${p.rows}</div>
        <div class="kpi-sub"><span>${I18N.t("선행 지연")}</span> ${b(p.delayed, "u-c-danger")} · <span>${I18N.t("선행 미착수")}</span> ${b(p.notStarted, "u-c-warning")} · <span>${I18N.t("외부 의존 연쇄")}</span> ${b(p.chain, "u-c-warning")}</div>
      </div>`;
  },
  setFilter(which, val) {
    this._f[which] = val;
    if (typeof SimpleDashboardV2 !== "undefined") SimpleDashboardV2.renderOps();
  },
  _chip(which, val, label, n, bad) {
    const on = this._f[which] === val;
    return `<button type="button" class="neo-chip${bad && n ? " bad" : ""}${on ? " active" : ""}" data-click="DepStatus.setFilter" data-click-args='${UiEvents.args(which, val)}'><span>${this._esc(I18N.t(label))}</span> <b>${n}</b></button>`;
  },
  _secHead(sec, open, title, brief, tail) {
    return `<div class="card-title wr-sec-head u-flex u-jc-between u-ai-center u-wrap u-gap-8">
        <button type="button" class="wr-sec-toggle" data-v2-act="ops-sec-toggle" data-v2-sec="${sec}" aria-expanded="${open ? "true" : "false"}">
          <span class="wr-sec-chev">▾</span><span class="wr-sec-title">${title}</span><span class="wr-sec-brief">${brief}</span>
        </button>${tail || ""}</div>`;
  },
  depCardHtml(c, open) {
    const s = c.stats, f = this._f.dep, bk = c.buckets;
    const wl = typeof WeekFmt !== "undefined" ? (iso => WeekFmt.label(iso)) : (() => "");
    const nextStart = WBSEngine.addDays(c.wk.end, 1);
    const sub = { thisWeek: wl(c.wk.start), nextWeek: wl(nextStart) };
    let rows = c.open;
    if (this.OPEN_WARN.indexOf(f) !== -1 || f === "ok") rows = rows.filter(v => v.warn.code === f);
    else if (Metrics.DEP_DIR.indexOf(f) !== -1) rows = rows.filter(v => (v.dep.dir || "받음") === f);
    else if (f.indexOf("b:") === 0) rows = (bk[f.slice(2)] || []).slice();
    const boxes = Metrics.DEP_BUCKETS.map(k => {
      const n = bk[k].length, tone = k === "past" && n ? " is-bad" : k === "thisWeek" && n ? " is-warn" : "";
      return `<button type="button" class="dep-bk${tone}${f === "b:" + k ? " active" : ""}" data-click="DepStatus.setFilter" data-click-args='${UiEvents.args("dep", f === "b:" + k ? "ALL" : "b:" + k)}'>
          <span class="dep-bk-lbl"><span>${this._esc(I18N.t(this.BUCKET_LABEL[k]))}</span>${sub[k] ? ` <span class="u-c-muted">(${this._esc(sub[k])})</span>` : ""}</span><span class="dep-bk-n">${n}</span></button>`;
    }).join("");
    const dirN = d => c.open.filter(v => (v.dep.dir || "받음") === d).length;
    const chips = this._chip("dep", "ALL", "전체", s.open) + this._chip("dep", "late", "지연", s.late, true) + this._chip("dep", "warn", "주의", s.warn)
      + this._chip("dep", "stale", "미확인", s.stale) + this._chip("dep", "받음", "받음", dirN("받음")) + this._chip("dep", "제공", "제공", dirN("제공"));
    const body = rows.map(v => {
      const d = v.dep, k = d._uid || d.id, first = v.tasks.find(x => x.task);
      const taskTxt = v.tasks.length ? `${this._esc(v.tasks[0].id)}${first && first.task.pStart ? ` (${this._md(first.task.pStart)})` : ""}${v.tasks.length > 1 ? ` <span>${this._esc(I18N.tf("외 {n}", { n: v.tasks.length - 1 }))}</span>` : ""}` : "-";
      const left = v.warn.left === null || v.warn.left === undefined ? "" : this._left(v.warn.left);
      return `<tr class="u-pointer" data-click="DepList.openRecord" data-click-args='${UiEvents.args(k)}'>
          <td>${this.warnTag(v.warn.code, DepList.warnLabel(v.warn.code))}</td>
          <td><b class="u-c-primary">${this._esc(d.id)}</b></td>
          <td>${this._esc(I18N.t(d.dir || "받음"))}</td>
          <td>${this._esc(I18N.t(d.type || ""))}${d.type === "일반작업" && d.cat ? ` · ${this._esc(I18N.t(d.cat))}` : ""}</td>
          <td>${this._esc(this._sysOf(d).join(", "))}</td>
          <td class="u-tl" title="${this._esc(DepList.why(v.warn))}">${this._esc(d.title)}</td>
          <td>${this._esc(d.party || "-")}</td>
          <td>${taskTxt}</td>
          <td>${this._esc(d.owner || "-")}</td>
          <td>${this._esc(this._md(v.need))}</td>
          <td class="${v.warn.code === "late" ? "u-c-danger u-bold" : v.warn.code === "warn" ? "u-c-warning u-bold" : ""}">${left || "-"}</td>
          <td><span class="status-tag ${DepList.STATUS_CLS[d.status || "요청전"] || ""}">${this._esc(I18N.t(d.status || "요청전"))}</span></td>
          <td class="${v.warn.code === "stale" ? "u-c-warning u-bold" : ""}">${this._esc(d.checkedAt ? this._md(d.checkedAt) : "-")}</td>
        </tr>`;
    }).join("");
    const brief = `<span>${I18N.tf("미완료 {n}", { n: s.open })}</span> · <span class="${s.late ? "wr-brief-warn" : ""}">${I18N.tf("지연 {n}", { n: s.late })}</span> · <span>${I18N.tf("주의 {n}", { n: s.warn })}</span> · <span>${I18N.tf("미확인 {n}", { n: s.stale })}</span>`;
    return `<div class="card u-mt-12 wr-sec-card${open ? "" : " is-collapsed"}" data-ops-sec="dep">
        ${this._secHead("dep", open, "🔗 " + this._esc(I18N.t("외부 의존 현황")), brief, `<span class="neo-chips" role="group">${chips}</span>`)}
        <div class="wr-sec-body">
          <div class="dep-bk-row">${boxes}</div>
          <div class="table-container"><table class="matrix-table dep-st-table">
            <thead><tr><th>경고</th><th>ID</th><th>방향</th><th>유형 · 분류</th><th>서브시스템</th><th>내용</th><th>상대 부서 · 업체</th><th>관련 Task (시작)</th><th>담당자</th><th>필요일</th><th>남은 날</th><th>상태</th><th>최근 확인일</th></tr></thead>
            <tbody>${body || `<tr><td colspan="13" class="u-tc u-c-muted u-p-15">${this._esc(I18N.t("해당하는 외부 의존이 없습니다."))}</td></tr>`}</tbody>
          </table></div>
        </div></div>`;
  },
  predCardHtml(c, open) {
    const p = c.predStats, f = this._f.pred;
    const rows = f === "ALL" ? c.preds : c.preds.filter(r => r.reason === f);
    const chips = this._chip("pred", "ALL", "전체", p.rows) + this._chip("pred", "delayed", "선행 지연", p.delayed, true) + this._chip("pred", "notStarted", "선행 미착수", p.notStarted)
      + this._chip("pred", "chain", "외부 의존 연쇄", p.chain) + this._chip("pred", "started", "선행 미완료 상태에서 시작", p.started) + this._chip("pred", "soon", "곧 시작 · 선행 미완료", p.soon);
    const body = rows.map(r => {
      const t = r.task, q = r.pred;
      return `<tr>
          <td>${this._esc(t.system || "-")}</td>
          <td class="u-tl"><button type="button" class="wbs-id-link" data-click="CheckList.openTask" data-click-args='${UiEvents.args(t.id)}'>${this._esc(t.id)}</button> ${this._esc(t.name)}</td>
          <td>${this._esc(this._md(t.pStart))}</td>
          <td class="u-tl"><button type="button" class="wbs-id-link" data-click="CheckList.openTask" data-click-args='${UiEvents.args(q.id)}'>${this._esc(q.id)}</button> ${this._esc(q.name)}</td>
          <td>${this._esc(this.predState(q, c.ref))}</td>
          <td>${this._esc(this._md(q.pEnd))}</td>
          <td><span class="status-tag ${this.REASON_CLS[r.reason]}">${this._esc(this.reasonLabel(r.reason))}</span></td>
          <td class="${r.reason === "delayed" ? "u-c-danger u-bold" : "u-c-warning u-bold"}">${this._esc(this.startText(r))}</td>
          <td>${this._esc(t.owner || "-")}</td>
        </tr>`;
    }).join("");
    const brief = `<span>${I18N.tf("선행 때문에 시작이 위험한 Task {n}", { n: p.tasks })}</span> · <span class="${p.delayed ? "wr-brief-warn" : ""}">${I18N.tf("선행 지연 {n}", { n: p.delayed })}</span> · <span>${I18N.tf("선행 미착수 {n}", { n: p.notStarted })}</span>`;
    return `<div class="card u-mt-12 wr-sec-card${open ? "" : " is-collapsed"}" data-ops-sec="pred">
        ${this._secHead("pred", open, "⛓ " + this._esc(I18N.t("선행 Task 현황")), brief, `<span class="neo-chips" role="group">${chips}</span>`)}
        <div class="wr-sec-body">
          <div class="table-container"><table class="matrix-table dep-st-table">
            <thead><tr><th>서브시스템</th><th>영향 받는 Task</th><th>계획 시작</th><th>선행 Task</th><th>선행 상태</th><th>선행 계획 종료</th><th>사유</th><th>영향</th><th>담당자</th></tr></thead>
            <tbody>${body || `<tr><td colspan="9" class="u-tc u-c-muted u-p-15">${this._esc(I18N.t("선행 때문에 시작이 위험한 Task 가 없습니다."))}</td></tr>`}</tbody>
          </table></div>
        </div></div>`;
  },

  // ---- 주간보고 ----
  _repSystems(rep) {
    const sc = rep && rep.scope ? rep.scope : "ALL";
    return sc === "ALL" ? null : WeeklyReportManager.scopeSystems(sc, rep.scopeValue || "");
  },
  // 보고에 실을 후보 (자료 순: 외부 의존 → 선행). on = 체크됨, action = 한 줄 조치
  reportRows(rep) {
    const c = this.collect(this._repSystems(rep || {})), items = (rep && rep.depItems) || {};
    const out = [];
    const push = (key, row) => { const it = items[key] || {}; out.push(Object.assign(row, { key, on: !it.off, action: it.action || "" })); };
    c.open.filter(v => this.OPEN_WARN.indexOf(v.warn.code) !== -1 || (v.need && v.warn.left !== null && v.warn.left <= c.rules.reportDays)).forEach(v => {
      const d = v.dep;
      push("D:" + (d._uid || d.id), {
        kind: "dep", depKey: d._uid || d.id, system: this._sysOf(d).join(", "), id: d.id, title: d.title || "",
        cat: (d.type || "") + (d.type === "일반작업" && d.cat ? ` · ${d.cat}` : ""), party: d.party || "",
        date: this._md(v.need), left: v.warn.left === null || v.warn.left === undefined ? "" : this._left(v.warn.left),
        warnCode: v.warn.code, warn: Metrics.DEP_WARN_LABEL[v.warn.code] || "-", owner: d.owner || ""
      });
    });
    c.preds.forEach(r => {
      const t = r.task, q = r.pred;
      push("P:" + (t._uid || t.id) + "<" + (q._uid || q.id), {
        kind: "pred", system: t.system || "", id: t.id, title: `${t.name} ← ${q.id} ${q.name}`, cat: "",
        party: `선행 ${this.predStateKo(q, c.ref)} · 종료 ${this._md(q.pEnd)}`,
        date: `시작 ${this._md(t.pStart)}`, left: "", warnCode: r.reason === "delayed" ? "late" : "warn",
        warn: WBSEngine.PRED_STATUS_REASON[r.reason], owner: t.owner || ""
      });
    });
    return out;
  },
  // 보고서에 실린 줄 (스냅샷 · 보기 · PPT · 메일)
  reportData(rep) {
    return this.reportRows(rep).filter(r => r.on).map(r => ({ kind: r.kind, system: r.system, id: r.id, title: r.title, cat: r.cat, party: r.party, date: r.date, left: r.left, warnCode: r.warnCode, warn: r.warn, owner: r.owner, action: r.action }));
  },
  // "일반작업 · 설비 정지" 처럼 자료에 한국어로 든 분류 → 조각마다 번역
  catLabel(cat) { return String(cat || "").split(" · ").map(x => I18N.t(x)).join(" · "); },
  kindKo(k) { return k === "dep" ? "외부 의존" : "선행"; },
  kindLabel(k) { return I18N.t(this.kindKo(k)); },
  _item(key) {
    const rep = WeeklyReportManager.currentWeekReport;
    if (!rep) return null;
    if (!rep.depItems || typeof rep.depItems !== "object") rep.depItems = {};
    if (!rep.depItems[key]) rep.depItems[key] = {};
    return rep.depItems[key];
  },
  _clean(key) {
    const rep = WeeklyReportManager.currentWeekReport, it = rep && rep.depItems && rep.depItems[key];
    if (it && !it.off && !it.action) delete rep.depItems[key];
  },
  toggleItem(key, on) {
    const it = this._item(key);
    if (!it) return;
    if (on) delete it.off; else it.off = true;
    this._clean(key);
    this.renderWrite();
  },
  setAction(key, value) {
    const it = this._item(key);
    if (!it) return;
    it.action = String(value || "").trim();
    if (!it.action) delete it.action;
    this._clean(key);
    WeeklyReportManager.renderSizeMeter();
  },
  // [✓] = 외부 의존 대장의 최근 확인일 (한 줄 조치를 확인 기록에)
  confirm(key, depKey) {
    const rep = WeeklyReportManager.currentWeekReport, it = rep && rep.depItems && rep.depItems[key];
    DepList.check(depKey, it && it.action ? it.action : I18N.t("주간보고에서 확인"));
    this._touched = true;
    this.renderWrite();
  },
  renderWrite() {
    const box = document.getElementById("wrDepBody");
    const rep = WeeklyReportManager.currentWeekReport;
    if (!box || !rep) return;
    const rows = this.reportRows(rep), R = DepList.rules();
    const brief = document.getElementById("wrBrief_deps");
    if (brief) brief.textContent = I18N.tf("자동 수집 {n}건 · 체크한 것만 보고서에 실림", { n: rows.length });
    const crit = document.getElementById("wrDepCriteria");
    if (crit) crit.textContent = I18N.tf("수집 기준: 보고 범위의 미완료 외부 의존 중 지연 · 주의 · 미확인, 필요일 {n}일 이내 + 선행 지연 · 미착수 Task", { n: R.reportDays });
    box.innerHTML = rows.length ? rows.map(r => `<tr class="${r.on ? "" : "wr-dep-off"}">
        <td class="u-tc"><input type="checkbox"${r.on ? " checked" : ""} data-change="DepStatus.toggleItem" data-change-args='${UiEvents.args(r.key, "$checked")}'></td>
        <td>${r.kind === "dep" ? "🔗" : "⛓"} ${this._esc(this.kindLabel(r.kind))}</td>
        <td class="u-tc">${this._esc(r.system)}</td>
        <td class="u-tc"><b class="u-c-primary">${this._esc(r.id)}</b></td>
        <td>${this._esc(r.title)}${r.cat ? ` <span class="u-c-muted u-fs-xs">(${this._esc(this.catLabel(r.cat))})</span>` : ""}</td>
        <td class="u-fs-xs">${this._esc(r.party || "-")}</td>
        <td class="u-tc">${this._esc(r.date)}${r.left ? ` <b class="${r.warnCode === "late" ? "u-c-danger" : "u-c-warning"}">${this._esc(r.left)}</b>` : ""}</td>
        <td class="u-tc">${this.warnTag(r.warnCode, I18N.t(r.warn))}</td>
        <td><input type="text" class="u-w100" value="${this._esc(r.action)}" placeholder="${this._esc(I18N.t("이번 주 진행 · 조치 (한 줄)"))}" data-change="DepStatus.setAction" data-change-args='${UiEvents.args(r.key, "$value")}'></td>
        <td class="u-tc">${r.kind === "dep" ? `<button type="button" class="btn btn-xs" title="${this._esc(I18N.t("담당자가 이번 주 확인 — 외부 의존 화면의 최근 확인일에도 남김"))}" data-click="DepStatus.confirm" data-click-args='${UiEvents.args(r.key, r.depKey)}'>✓</button>` : ""}</td>
      </tr>`).join("")
      : `<tr><td colspan="10" class="u-tc u-c-muted u-p-15">${this._esc(I18N.t("보고할 외부 의존 · 선행 현안이 없습니다."))}</td></tr>`;
    I18N.translateTree(box.closest(".wr-sec-card") || box);
  }
};
window.DepStatus = DepStatus;

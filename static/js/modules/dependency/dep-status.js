// =============================================================================
// 외부 의존 · 선행 Task 현황 (DepStatus) — 현황 › 지연·이슈 카드와 주간보고(작성 · 보기 · PPT · 메일)가 같은 자료를 씀
//  - 계산: 외부 의존 경고 Metrics.depView · 필요일 분포 Metrics.depBuckets, 선행 Task WBSEngine.predStatus
//  - 주간보고: 보고 범위의 미완료 외부 의존 중 경고(지연 · 주의 · 미확인) 또는 필요일이 reportDays 안 + 선행 Task 현황을
//    자동으로 실음 (줄마다 고르거나 조치를 적지 않음 — 2026-12 사용자). 조치 칸 = 외부 의존의 최근 진행 기록. 작성 완료 때 스냅샷 depReport 로
//  - 보고 · 현황에서는 Task 진척 다음에 둠 (내 Task 가 먼저)
// =============================================================================
var DepStatus = {
  _f: { dep: "ALL", pred: "ALL" },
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
    views.forEach(v => { if (v.dep.status === "취소") return; live++; if (Metrics.isDone(v.dep)) done++; });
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
  setFilter(which, val) {
    this._f[which] = val;
    SimpleDashboardV2.renderOps();
  },
  _chip(which, val, label, n, bad) {
    const on = this._f[which] === val;
    return `<button type="button" class="filter-chip${bad && n ? " bad" : ""}${on ? " active" : ""}" data-click="DepStatus.setFilter" data-click-args='${UiEvents.args(which, val)}'><span>${this._esc(I18N.t(label))}</span> <b>${n}</b></button>`;
  },
  // 현황 › 지연·이슈 「지연 · 미결 현황」 카드의 [외부 의존] 보기 (경고 칩 · 필요일 칸 · 표)
  depBodyHtml(c) {
    const s = c.stats, f = this._f.dep, bk = c.buckets;
    const wl = (iso => WeekFmt.label(iso));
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
          <td data-i18n-skip>${this._esc(this._sysOf(d).join(", "))}</td>
          <td class="u-tl" title="${this._esc(DepList.why(v.warn))}"><span data-i18n-skip>${this._esc(d.title)}</span></td>
          <td data-i18n-skip>${this._esc(d.party || "-")}</td>
          <td>${taskTxt}</td>
          <td data-i18n-skip>${this._esc(Who.name(d.owner) || "-")}</td>
          <td>${this._esc(this._md(v.need))}</td>
          <td class="${v.warn.code === "late" ? "u-c-danger u-bold" : v.warn.code === "warn" ? "u-c-warning u-bold" : ""}">${left || "-"}</td>
          <td><span class="status-tag ${DepList.STATUS_CLS[d.status || "요청전"] || ""}">${this._esc(I18N.t(d.status || "요청전"))}</span></td>
          <td class="${v.warn.code === "stale" ? "u-c-warning u-bold" : ""}">${this._esc(d.checkedAt ? this._md(d.checkedAt) : "-")}</td>
        </tr>`;
    }).join("");
    return `<div class="filter-chips u-mb-8" role="group">${chips}</div>
          <div class="dep-bk-row">${boxes}</div>
          <div class="table-container"><table class="matrix-table dep-st-table">
            <thead><tr><th>경고</th><th>ID</th><th>방향</th><th>유형 · 분류</th><th>서브시스템</th><th>내용</th><th>상대 부서 · 업체</th><th>관련 Task (시작)</th><th>담당자</th><th>필요일</th><th>남은 날</th><th>상태</th><th>최근 확인일</th></tr></thead>
            <tbody>${body || `<tr><td colspan="13" class="u-tc u-c-muted u-p-15">${this._esc(I18N.t("해당하는 외부 의존이 없습니다."))}</td></tr>`}</tbody>
          </table></div>`;
  },
  // 같은 카드의 [선행 Task] 보기
  predBodyHtml(c) {
    const p = c.predStats, f = this._f.pred;
    const rows = f === "ALL" ? c.preds : c.preds.filter(r => r.reason === f);
    const chips = this._chip("pred", "ALL", "전체", p.rows) + this._chip("pred", "delayed", "선행 지연", p.delayed, true) + this._chip("pred", "notStarted", "선행 미착수", p.notStarted)
      + this._chip("pred", "chain", "외부 의존 연쇄", p.chain) + this._chip("pred", "started", "선행 미완료 상태에서 시작", p.started) + this._chip("pred", "soon", "곧 시작 · 선행 미완료", p.soon);
    const body = rows.map(r => {
      const t = r.task, q = r.pred;
      return `<tr>
          <td data-i18n-skip>${this._esc(t.system || "-")}</td>
          <td class="u-tl"><button type="button" class="wbs-id-link" data-click="CheckList.openTask" data-click-args='${UiEvents.args(t.id)}'>${this._esc(t.id)}</button> <span data-i18n-skip>${this._esc(t.name)}</span></td>
          <td>${this._esc(this._md(t.pStart))}</td>
          <td class="u-tl"><button type="button" class="wbs-id-link" data-click="CheckList.openTask" data-click-args='${UiEvents.args(q.id)}'>${this._esc(q.id)}</button> <span data-i18n-skip>${this._esc(q.name)}</span></td>
          <td>${this._esc(this.predState(q, c.ref))}</td>
          <td>${this._esc(this._md(q.pEnd))}</td>
          <td><span class="status-tag ${this.REASON_CLS[r.reason]}">${this._esc(this.reasonLabel(r.reason))}</span></td>
          <td class="${r.reason === "delayed" ? "u-c-danger u-bold" : "u-c-warning u-bold"}">${this._esc(this.startText(r))}</td>
          <td data-i18n-skip>${this._esc(Who.name(t.owner) || "-")}</td>
        </tr>`;
    }).join("");
    return `<div class="filter-chips u-mb-8" role="group">${chips}</div>
          <div class="table-container"><table class="matrix-table dep-st-table">
            <thead><tr><th>서브시스템</th><th>영향 받는 Task</th><th>계획 시작</th><th>선행 Task</th><th>선행 상태</th><th>선행 계획 종료</th><th>사유</th><th>영향</th><th>담당자</th></tr></thead>
            <tbody>${body || `<tr><td colspan="9" class="u-tc u-c-muted u-p-15">${this._esc(I18N.t("선행 때문에 시작이 위험한 Task 가 없습니다."))}</td></tr>`}</tbody>
          </table></div>`;
  },

  // ---- 주간보고 ----
  _repSystems(rep) {
    const sc = rep && rep.scope ? rep.scope : "ALL";
    return sc === "ALL" ? null : WeeklyReportManager.scopeSystems(sc, rep.scopeValue || "");
  },
  // 보고에 싣는 줄 (자료 순: 외부 의존 → 선행). action = 외부 의존의 최근 진행 기록 (선행은 비움)
  reportRows(rep) {
    const c = this.collect(this._repSystems(rep || {}));
    const out = [];
    const push = (key, row) => out.push(Object.assign({ key, action: "" }, row));
    c.open.filter(v => this.OPEN_WARN.indexOf(v.warn.code) !== -1 || (v.need && v.warn.left !== null && v.warn.left <= c.rules.reportDays)).forEach(v => {
      const d = v.dep;
      push("D:" + (d._uid || d.id), {
        kind: "dep", depKey: d._uid || d.id, system: this._sysOf(d).join(", "), id: d.id, title: d.title || "",
        cat: (d.type || "") + (d.type === "일반작업" && d.cat ? ` · ${d.cat}` : ""), party: d.party || "",
        date: this._md(v.need), left: v.warn.left === null || v.warn.left === undefined ? "" : this._left(v.warn.left),
        warnCode: v.warn.code, warn: Metrics.DEP_WARN_LABEL[v.warn.code] || "-", owner: Who.name(d.owner) || "",
        action: (Array.isArray(d.log) && d.log[0] && d.log[0].text !== "등록") ? String(d.log[0].text || "") : ""
      });
    });
    c.preds.forEach(r => {
      const t = r.task, q = r.pred;
      push("P:" + (t._uid || t.id) + "<" + (q._uid || q.id), {
        kind: "pred", system: t.system || "", id: t.id, title: `${t.name} ← ${q.id} ${q.name}`, cat: "",
        party: `선행 ${this.predStateKo(q, c.ref)} · 종료 ${this._md(q.pEnd)}`,
        date: `시작 ${this._md(t.pStart)}`, left: "", warnCode: r.reason === "delayed" ? "late" : "warn",
        warn: WBSEngine.PRED_STATUS_REASON[r.reason], owner: Who.name(t.owner) || ""
      });
    });
    return out;
  },
  // 보고서에 실린 줄 (스냅샷 · 보기 · PPT · 메일)
  reportData(rep) {
    return this.reportRows(rep).map(r => ({ kind: r.kind, system: r.system, id: r.id, title: r.title, cat: r.cat, party: r.party, date: r.date, left: r.left, warnCode: r.warnCode, warn: r.warn, owner: r.owner, action: r.action }));
  },
  // "일반작업 · 설비 정지" 처럼 자료에 한국어로 든 분류 → 조각마다 번역
  catLabel(cat) { return String(cat || "").split(" · ").map(x => I18N.t(x)).join(" · "); },
  kindKo(k) { return k === "dep" ? "외부 의존" : "선행"; },
  kindLabel(k) { return I18N.t(this.kindKo(k)); },
  // 주간보고 작성 화면: 보고서에 자동으로 실릴 줄 (보기만)
  renderWrite() {
    const box = document.getElementById("wrDepBody");
    const rep = WeeklyReportManager.currentWeekReport;
    if (!box || !rep) return;
    const rows = this.reportRows(rep), R = DepList.rules();
    const brief = document.getElementById("wrBrief_deps");
    if (brief) brief.textContent = I18N.tf("자동 수집 {n}건", { n: rows.length });
    const crit = document.getElementById("wrDepCriteria");
    if (crit) crit.textContent = I18N.tf("수집 기준: 보고 범위의 미완료 외부 의존 중 지연 · 주의, 필요일 {n}일 이내 + 선행 지연 · 미착수 Task (모두 보고서에 실림)", { n: R.reportDays });
    box.innerHTML = rows.length ? rows.map(r => `<tr>
        <td>${r.kind === "dep" ? "🔗" : "⛓"} ${this._esc(this.kindLabel(r.kind))}</td>
        <td class="u-tc" data-i18n-skip>${this._esc(r.system)}</td>
        <td class="u-tc"><b class="u-c-primary">${this._esc(r.id)}</b></td>
        <td><span data-i18n-skip>${this._esc(r.title)}</span>${r.cat ? ` <span class="u-c-muted u-fs-xs">(${this._esc(this.catLabel(r.cat))})</span>` : ""}</td>
        <td class="u-fs-xs"${r.kind === "dep" ? " data-i18n-skip" : ""}>${this._esc(r.party || "-")}</td>
        <td class="u-tc">${this._esc(r.date)}${r.left ? ` <b class="${r.warnCode === "late" ? "u-c-danger" : "u-c-warning"}">${this._esc(r.left)}</b>` : ""}</td>
        <td class="u-tc">${this.warnTag(r.warnCode, I18N.t(r.warn))}</td>
        <td class="u-fs-xs">${this._esc(r.action || "-")}</td>
      </tr>`).join("")
      : `<tr><td colspan="8" class="u-tc u-c-muted u-p-15">${this._esc(I18N.t("보고할 외부 의존 · 선행 현안이 없습니다."))}</td></tr>`;
    I18N.translateTree(box.closest(".wr-sec-card") || box);
  }
};
window.DepStatus = DepStatus;

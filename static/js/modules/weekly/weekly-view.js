// =============================================================================
// 주간보고 보기 (WeeklyView) — [보고 > 주간보고 보기] 탭: 작성한 주간보고를 앱 화면 그대로 (진척 현황처럼)
//  - 앱 테마 · 글자 크기 4단계 · 앱 표 · 앱 S-커브를 그대로 씀 (별도 창 · 별도 꾸밈 없음)
//  - [HTML 내보내기] = 지금 보이는 이 화면을 파일 하나로 (꾸밈 CSS 를 파일 안에 넣음, 접기/펴기는 그대로 동작)
//  - 자료는 HtmlWeeklyReport.collect (주간보고 · WBS · 요구사항 · VOC · 결함 · 회의 · 패치), 건수 기준은 Metrics
// =============================================================================
var WeeklyView = {
  sys: "ALL",
  _col: null,

  render(weekNum) {
    const box = document.getElementById("rpViewBody");
    if (!box) return;
    const col = this._col = HtmlWeeklyReport.collect(weekNum);
    const d = col.payload, p = d.project;
    const info = document.getElementById("rpViewInfo");
    if (info) info.textContent = I18N.tf("서브시스템 {d} / {t} 작성 완료", { d: col.doneCnt, t: col.totalSys });
    const opts = [`<option value="ALL">${escapeHtml(I18N.t("전체 서브시스템"))}</option>`]
      .concat(d.sysReports.map(r => `<option value="${escapeHtml(r.system)}"${this.sys === r.system ? " selected" : ""}>${escapeHtml(r.system)}</option>`)).join("");
    box.innerHTML = `
      <div class="card wv-head">
        <div class="wv-head-main">
          <div class="wv-title">${escapeHtml(p.name)} · ${escapeHtml(p.weekLabel)}</div>
          <div class="wv-meta">${escapeHtml(I18N.tf("보고 기간 {a} ~ {b} · 기준일 {r} · 작성 {w}", { a: p.startDate, b: p.endDate, r: p.refDate, w: p.author }))}</div>
        </div>
        <label class="wv-filter" data-wv-noexport>${escapeHtml(I18N.t("서브시스템"))}
          <select data-change="WeeklyView.setSys" data-change-args='["$value"]'>${opts}</select></label>
      </div>
      ${this._kpis(d)}
      ${this._narr(d)}
      <div class="card wv-sec"><div class="card-title"><span>📈 ${escapeHtml(I18N.t("공정 S-커브 (계획 대비 실적)"))}</span></div>
        <canvas id="wvScurve" class="wv-scurve"></canvas></div>
      ${this._subsystems(d)}
      ${this._meetings(d)}
      ${this._patches(d)}
      ${this._details(d)}`;
    ButtonStandard.apply(box);
    I18N.translateTree(box);
    setTimeout(() => {
      try { DashboardChart.renderSCurve("wvScurve", wbsData, p.refDate, projectConfig.weekStartDay || 1, this.sys); } catch (e) { console.warn("[WeeklyView] S-curve", e); }
    }, 30);
  },
  setSys(v) { this.sys = v || "ALL"; this.render(ReportTabs.viewWeek()); },
  _in(sys) { return this.sys === "ALL" || sys === this.sys || sys === "ALL"; },

  // ---- 핵심 숫자 4칸 ----
  _kpis(d) {
    const rows = (d.metrics && d.metrics.subsystemRows) || [];
    let plan, act, achv;
    if (this.sys === "ALL") { plan = parseFloat(d.metrics.totalPlan) || 0; act = parseFloat(d.metrics.totalActual) || 0; achv = parseFloat(d.metrics.achieveRate) || Metrics.achv(plan, act, 1); }
    else { const r = rows.find(x => x[1] === this.sys) || []; plan = parseFloat(r[6]) || 0; act = parseFloat(r[7]) || 0; achv = parseFloat(r[8]) || Metrics.achv(plan, act, 1); }
    const req = Metrics.reqStats(d.reqs.filter(r => r && this._in(r.system)));
    const delayed = d.wbs.filter(t => t.isLeaf && t.status === "지연" && this._in(t.system));
    const defOpen = Metrics.defectStats(d.defects.filter(x => this._in(x.system)), d.project.refDate).open;
    const vocOpen = Metrics.vocOpen(d.vocs.filter(v => this._in(v.system))).length;
    const wk = this._week(d.patches.filter(x => this._in(x.system)), "date");
    const card = (title, value, sub, cls) => `<div class="kpi-card ${cls}"><div class="kpi-title">${escapeHtml(title)}</div><div class="kpi-value">${value}</div><div class="wv-kpi-sub">${sub}</div></div>`;
    return `<div class="wv-kpis">
      ${card(I18N.t("공정 진척률 (실적)"), `${act}%`, escapeHtml(I18N.tf("계획 {p}% · 달성률 {a}%", { p: plan, a: achv })), achv >= 95 ? "kpi-b-success" : "kpi-b-danger")}
      ${card(I18N.t("요구사항 이행"), `${req.done} / ${req.total}`, escapeHtml(I18N.tf("진행 {n}건 · 완료율 {r}%", { n: req.prog, r: req.rate })), "kpi-b-primary")}
      ${card(I18N.t("관리 리스크"), `${delayed.length + defOpen + vocOpen}`, escapeHtml(I18N.tf("지연 Task {a} · 미결 결함 {b} · 미조치 VOC {c}", { a: delayed.length, b: defOpen, c: vocOpen })), delayed.length + defOpen ? "kpi-b-danger" : "kpi-b-success")}
      ${card(I18N.t("금주 패치"), `${wk.cur.length}`, escapeHtml(I18N.tf("이후 계획 {n}건", { n: wk.next.length })), "kpi-b-accent")}
    </div>`;
  },

  // ---- PM 총괄(또는 서브시스템) 요약 ----
  _narr(d) {
    const rep = this.sys === "ALL" ? d.pmReport : (d.sysReports.find(r => r.system === this.sys) || d.pmReport);
    const box = (cls, t, body) => `<div class="wv-narr-box ${cls}"><div class="wv-narr-label">${escapeHtml(t)}</div><div class="wv-narr-text">${escapeHtml(body)}</div></div>`;
    const title = this.sys === "ALL" ? I18N.t("PM 총괄 요약") : I18N.tf("[{s}] 서브시스템 요약", { s: this.sys });
    return `<div class="card wv-sec"><div class="card-title"><span>📝 ${escapeHtml(title)}</span><span class="wv-muted">${escapeHtml(I18N.tf("작성 {a}", { a: rep.author || "-" }))}</span></div>
      <div class="wv-narr">
        ${box("wv-ok", I18N.t("금주 실적"), rep.currentWeekSummary || I18N.t("작성된 내용이 없습니다."))}
        ${box("wv-plan", I18N.t("차주 계획"), rep.nextWeekSummary || I18N.t("작성된 내용이 없습니다."))}
        ${box("wv-issue", I18N.t("현안 · 리스크 · 지원 요청"), rep.issuesNotes || I18N.t("특이사항 없음"))}
      </div></div>`;
  },

  // 표 한 개: cols = [[머리글, 행 → 칸 HTML, 칸 class]] (머리글 칸 수 = 행 칸 수)
  _table(cols, rows, empty) {
    if (!rows.length) return `<div class="wv-empty">${escapeHtml(empty)}</div>`;
    return `<div class="table-container wv-table"><table class="m-table"><thead><tr>${cols.map(c => `<th>${escapeHtml(c[0])}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(r => `<tr>${cols.map(c => `<td class="${c[2] || ""}">${c[1](r)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  },
  _pct(v) { return `${Math.round(parseFloat(v) || 0)}%`; },
  _tag(st) {
    const s = String(st || "-");
    const cls = /완료|종결|요구 반영|DONE/.test(s) ? "tag-completed" : /지연|심각|긴급/.test(s) ? "tag-delayed" : /진행|검토/.test(s) ? "tag-progress" : "tag-ready";
    return `<span class="status-tag ${cls}">${escapeHtml(s)}</span>`;
  },
  // 금주 · 이후로 나누기 (날짜 필드 key, 주간보고 주차 기준)
  _week(list, key) {
    const p = (this._col || {}).payload ? this._col.payload.project : {};
    const cur = list.filter(x => x[key] && x[key] >= p.startDate && x[key] <= p.endDate);
    const next = list.filter(x => x[key] && x[key] > p.endDate);
    return { cur, next };
  },

  // ---- 서브시스템별 보고 (접고 펴기) ----
  _subsystems(d) {
    const rows = (d.metrics && d.metrics.subsystemRows) || [];
    const reps = d.sysReports.filter(r => this.sys === "ALL" || r.system === this.sys);
    const taskCols = [[I18N.t("WBS ID"), t => escapeHtml(t.wbsId || ""), "u-tc"], [I18N.t("Task"), t => escapeHtml(t.name || "")],
      [I18N.t("담당"), t => escapeHtml(t.owner || ""), "u-tc"], [I18N.t("계획 기간"), t => escapeHtml(`${t.pStart || ""} ~ ${t.pEnd || ""}`), "u-tc"],
      [I18N.t("계획"), t => this._pct(t.pProg), "u-tc"], [I18N.t("실적"), t => (t.aProg === undefined ? "-" : this._pct(t.aProg)), "u-tc"],
      [I18N.t("상태"), t => this._tag(t.status), "u-tc"], [I18N.t("내용"), t => escapeHtml(t.detail || "")]];
    return `<div class="card wv-sec"><div class="card-title"><span>🏢 ${escapeHtml(I18N.t("서브시스템별 보고"))}</span></div>
      ${reps.map(r => {
        const m = rows.find(x => x[1] === r.system) || [];
        return `<details class="wv-sys" open><summary><b>${escapeHtml(r.system)}</b>
          <span class="wv-muted">${escapeHtml(I18N.tf("작성 {a}", { a: r.author }))}</span>${this._tag(r.status === "DONE" ? I18N.t("작성 완료") : I18N.t("작성 중"))}
          <span class="wv-sys-prog">${escapeHtml(I18N.tf("계획 {p}% · 실적 {a}%", { p: m[6] === undefined ? "-" : parseFloat(m[6]) || 0, a: m[7] === undefined ? "-" : parseFloat(m[7]) || 0 }))}</span></summary>
          <div class="wv-narr wv-narr-2">
            <div class="wv-narr-box wv-ok"><div class="wv-narr-label">${escapeHtml(I18N.t("금주 실적"))}</div><div class="wv-narr-text">${escapeHtml(r.currentWeekSummary || "-")}</div></div>
            <div class="wv-narr-box wv-plan"><div class="wv-narr-label">${escapeHtml(I18N.t("차주 계획"))}</div><div class="wv-narr-text">${escapeHtml(r.nextWeekSummary || "-")}</div></div>
          </div>
          <div class="wv-sub">${escapeHtml(I18N.tf("금주 Task {n}", { n: r.currentWeekTasks.length }))}</div>
          ${this._table(taskCols, r.currentWeekTasks, I18N.t("금주 Task 가 없습니다."))}
          <div class="wv-sub">${escapeHtml(I18N.tf("차주 Task {n}", { n: r.nextWeekTasks.length }))}</div>
          ${this._table(taskCols.filter(c => c[0] !== I18N.t("실적")), r.nextWeekTasks, I18N.t("차주 Task 가 없습니다."))}
        </details>`;
      }).join("")}</div>`;
  },

  // ---- 회의 (금주 실적 · 이후 계획) ----
  _meetings(d) {
    const list = d.meetings.filter(m => m && this._in(m.system || "ALL") && m.status !== "삭제").sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const w = this._week(list, "date");
    const cols = [[I18N.t("일시"), m => escapeHtml(`${m.date || ""} ${m.startTime || ""}${m.endTime ? "~" + m.endTime : ""}`), "u-tc"],
      [I18N.t("서브시스템"), m => escapeHtml(m.system || "ALL"), "u-tc"], [I18N.t("회의명"), m => escapeHtml(m.title || "")],
      [I18N.t("주관"), m => escapeHtml(m.host || ""), "u-tc"], [I18N.t("결정 · 요약"), m => escapeHtml(m.summary || "")], [I18N.t("상태"), m => this._tag(m.status), "u-tc"]];
    return `<div class="card wv-sec"><div class="card-title"><span>📅 ${escapeHtml(I18N.t("회의"))}</span></div>
      <div class="wv-sub">${escapeHtml(I18N.tf("금주 회의 {n}", { n: w.cur.length }))}</div>${this._table(cols, w.cur, I18N.t("금주 회의가 없습니다."))}
      <div class="wv-sub">${escapeHtml(I18N.tf("이후 회의 계획 {n}", { n: w.next.length }))}</div>${this._table(cols, w.next.slice(0, 20), I18N.t("예정된 회의가 없습니다."))}</div>`;
  },

  // ---- 패치 (금주 · 이후) ----
  _patches(d) {
    const list = d.patches.filter(x => x && this._in(x.system) && x.status !== "삭제").sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const w = this._week(list, "date");
    const cols = [[I18N.t("ID"), x => escapeHtml(x.id || ""), "u-tc"], [I18N.t("패치일자"), x => escapeHtml(x.date || ""), "u-tc"],
      [I18N.t("서브시스템"), x => escapeHtml(x.system || ""), "u-tc"], [I18N.t("패치 내용"), x => escapeHtml(x.content || "")],
      [I18N.t("패치대상"), x => escapeHtml((x.targets || []).join(", ")), "u-tc"], [I18N.t("상태"), x => this._tag(x.status || "진행전"), "u-tc"]];
    return `<div class="card wv-sec"><div class="card-title"><span>🚀 ${escapeHtml(I18N.t("패치"))}</span></div>
      <div class="wv-sub">${escapeHtml(I18N.tf("금주 패치 {n}", { n: w.cur.length }))}</div>${this._table(cols, w.cur, I18N.t("금주 패치가 없습니다."))}
      <div class="wv-sub">${escapeHtml(I18N.tf("이후 패치 계획 {n}", { n: w.next.length }))}</div>${this._table(cols, w.next, I18N.t("예정된 패치가 없습니다."))}</div>`;
  },

  // ---- 상세: 지연 Task · 요구사항 · 결함 · VOC (접고 펴기) ----
  _details(d) {
    const ref = d.project.refDate;
    const delayed = d.wbs.filter(t => t.isLeaf && t.status === "지연" && this._in(t.system));
    const reqs = Metrics.reqStats(d.reqs.filter(r => r && this._in(r.system))).list;
    const defs = Metrics.defectStats(d.defects.filter(x => this._in(x.system)), ref).list;
    const vocs = Metrics.vocStats(d.vocs.filter(v => this._in(v.system))).list;
    const sec = (title, n, cols, rows, open) => `<details class="wv-sys"${open ? " open" : ""}><summary><b>${escapeHtml(title)}</b><span class="wv-count">${n}</span></summary>${this._table(cols, rows, I18N.t("해당 항목이 없습니다."))}</details>`;
    return `<div class="card wv-sec"><div class="card-title"><span>🔍 ${escapeHtml(I18N.t("상세 (지연 · 요구사항 · 결함 · VOC)"))}</span></div>
      ${sec(I18N.t("지연 Task"), delayed.length, [[I18N.t("서브시스템"), t => escapeHtml(t.system), "u-tc"], [I18N.t("WBS ID"), t => escapeHtml(t.id), "u-tc"], [I18N.t("Task"), t => escapeHtml(t.name)],
        [I18N.t("담당"), t => escapeHtml(t.owner), "u-tc"], [I18N.t("계획 종료"), t => escapeHtml(t.pEnd), "u-tc"], [I18N.t("계획 / 실적"), t => `${t.pProg}% / <b>${t.aProg}%</b>`, "u-tc"]], delayed, true)}
      ${sec(I18N.t("요구사항"), reqs.length, [[I18N.t("ID"), r => escapeHtml(r.id), "u-tc"], [I18N.t("서브시스템"), r => escapeHtml(r.system), "u-tc"], [I18N.t("요구사항"), r => escapeHtml(r.name)],
        [I18N.t("유형"), r => escapeHtml(r.type || ""), "u-tc"], [I18N.t("우선순위"), r => escapeHtml(r.priority || ""), "u-tc"], [I18N.t("상태"), r => this._tag(r.status), "u-tc"]], reqs, false)}
      ${sec(I18N.t("테스트 결함"), defs.length, [[I18N.t("ID"), x => escapeHtml(x.id), "u-tc"], [I18N.t("서브시스템"), x => escapeHtml(x.system), "u-tc"], [I18N.t("결함 제목"), x => escapeHtml(x.title || "")],
        [I18N.t("판정"), x => escapeHtml(Metrics.defectJudgeOf(x)), "u-tc"], [I18N.t("목표일"), x => escapeHtml(x.targetDate || ""), "u-tc"], [I18N.t("상태"), x => this._tag(x.status), "u-tc"]], defs, false)}
      ${sec(I18N.t("VOC"), vocs.length, [[I18N.t("ID"), v => escapeHtml(v.id), "u-tc"], [I18N.t("서브시스템"), v => escapeHtml(v.system), "u-tc"], [I18N.t("요청 제목"), v => escapeHtml(v.title || "")],
        [I18N.t("판정"), v => escapeHtml(Metrics.judgeOf(v)), "u-tc"], [I18N.t("목표일"), v => escapeHtml(v.targetDate || ""), "u-tc"], [I18N.t("상태"), v => this._tag(v.status), "u-tc"]], vocs, false)}
    </div>`;
  },

  // ---- [HTML 내보내기]: 지금 보이는 화면을 파일 하나로 ----
  exportHtml() {
    const box = document.getElementById("rpViewBody");
    if (!box || !this._col) return;
    const clone = box.cloneNode(true);
    const canv = box.querySelectorAll("canvas"), cc = clone.querySelectorAll("canvas");
    canv.forEach((c, i) => { const img = document.createElement("img"); img.className = "wv-scurve"; img.alt = ""; try { img.src = c.toDataURL("image/png"); } catch (e) {} cc[i].replaceWith(img); });
    clone.querySelectorAll("[data-wv-noexport]").forEach(e => e.remove());
    // 앱 꾸밈을 그대로 (글꼴 파일 경로는 파일 밖이라 빼고 PC 글꼴로)
    let css = "";
    Array.prototype.forEach.call(document.styleSheets, sh => {
      try { Array.prototype.forEach.call(sh.cssRules, r => { if (!/^@font-face/.test(r.cssText)) css += r.cssText + "\n"; }); } catch (e) { console.warn("[WeeklyView] css", e); }
    });
    const theme = document.body.getAttribute("data-theme") || "urban-slate";
    const cls = document.body.className.split(/\s+/).filter(c => c && c !== "app-shell" && c !== "neo-detail-open" && c !== "rec-panel-open").join(" ");
    const html = `<!DOCTYPE html>
<html lang="${I18N.lang === "en" ? "en" : "ko"}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(this._col.docNo)}</title>
<style>${css.replace(/<\/style/gi, "<\\/style")}</style>
<style>body { overflow: auto; height: auto; padding: 20px 28px; } .wv-export-foot { margin-top: 16px; color: var(--text-muted); font-size: var(--fs-xs, 11px); }</style>
</head><body class="${escapeHtml(cls)}" data-theme="${escapeHtml(theme)}">
<div class="wv-root">${clone.innerHTML}</div>
<div class="wv-export-foot">${escapeHtml(I18N.tf("내보낸 때 {t} · {p}", { t: DayUtil.stamp(16), p: APP_VERSION.title }))}</div>
</body></html>`;
    const name = this._col.fileName;
    ExcelSync._triggerDownload(new Blob([html], { type: "text/html;charset=utf-8" }), name);
    showToast(I18N.tf("🌐 [HTML 내보내기] {f} — 받은 파일 하나를 브라우저로 열면 이 화면과 같습니다.", { f: name }));
  }
};
window.WeeklyView = WeeklyView;

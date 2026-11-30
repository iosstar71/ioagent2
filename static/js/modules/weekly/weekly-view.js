// =============================================================================
// 주간보고 보기 (WeeklyView) — [보고 > 주간보고 보기] 탭: 작성한 주간보고를 앱 화면 그대로 (진척 현황처럼)
//  - 앱 테마 · 글자 크기 4단계 · 앱 표 · 앱 S-커브를 그대로 씀 (별도 창 · 별도 꾸밈 없음)
//  - [HTML 내보내기] = 지금 보이는 이 화면을 파일 하나로 (꾸밈 CSS 를 파일 안에 넣음, 접기/펴기는 그대로 동작)
//  - [Word 내보내기] = 이 화면과 같은 내용을 Word 문서 양식으로 (WeeklyExport.toDocxBlob — 표 · 제목 · S-커브 그림)
//    화면의 서브시스템 고르기와 상관없이 늘 전체. 그림은 쪽을 넘겨 나뉘지 않아 남은 자리가 모자라면 앞 쪽이 비므로,
//    S-커브는 핵심 숫자 바로 아래(첫 쪽 위 — 늘 들어감)에 두고 나머지 순서는 화면과 같음
//    화면과 Word 가 같은 열 정의(_taskCols 등 — [머리글, 행 → 글, class, 상태 표시])와 같은 행 고르기를 씀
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

  // ---- 핵심 숫자 4칸 (화면 · Word 공통 값) ----
  _kpiData(d) {
    const rows = (d.metrics && d.metrics.subsystemRows) || [];
    let plan, act, achv;
    if (this.sys === "ALL") { plan = parseFloat(d.metrics.totalPlan) || 0; act = parseFloat(d.metrics.totalActual) || 0; achv = parseFloat(d.metrics.achieveRate) || Metrics.achv(plan, act, 1); }
    else { const r = rows.find(x => x[1] === this.sys) || []; plan = parseFloat(r[6]) || 0; act = parseFloat(r[7]) || 0; achv = parseFloat(r[8]) || Metrics.achv(plan, act, 1); }
    const req = Metrics.reqStats(d.reqs.filter(r => r && this._in(r.system)));
    const delayed = d.wbs.filter(t => t.isLeaf && t.status === "지연" && this._in(t.system));
    const defOpen = Metrics.defectStats(d.defects.filter(x => this._in(x.system)), d.project.refDate).open;
    const vocOpen = Metrics.vocOpen(d.vocs.filter(v => this._in(v.system))).length;
    const wk = this._week(d.patches.filter(x => this._in(x.system)), "date");
    return [
      { t: I18N.t("공정 진척률 (실적)"), v: `${act}%`, sub: I18N.tf("계획 {p}% · 달성률 {a}%", { p: plan, a: achv }), cls: achv >= 95 ? "kpi-b-success" : "kpi-b-danger" },
      { t: I18N.t("요구사항 이행"), v: `${req.done} / ${req.total}`, sub: I18N.tf("진행 {n}건 · 완료율 {r}%", { n: req.prog, r: req.rate }), cls: "kpi-b-primary" },
      { t: I18N.t("관리 리스크"), v: `${delayed.length + defOpen + vocOpen}`, sub: I18N.tf("지연 Task {a} · 미결 결함 {b} · 미조치 VOC {c}", { a: delayed.length, b: defOpen, c: vocOpen }), cls: delayed.length + defOpen ? "kpi-b-danger" : "kpi-b-success" },
      { t: I18N.t("금주 패치"), v: `${wk.cur.length}`, sub: I18N.tf("이후 계획 {n}건", { n: wk.next.length }), cls: "kpi-b-accent" }
    ];
  },
  _kpis(d) {
    return `<div class="wv-kpis">${this._kpiData(d).map(k => `<div class="kpi-card ${k.cls}"><div class="kpi-title">${escapeHtml(k.t)}</div><div class="kpi-value">${escapeHtml(k.v)}</div><div class="wv-kpi-sub">${escapeHtml(k.sub)}</div></div>`).join("")}</div>`;
  },

  // ---- PM 총괄(또는 서브시스템) 요약 ----
  _narrRep(d) { return this.sys === "ALL" ? d.pmReport : (d.sysReports.find(r => r.system === this.sys) || d.pmReport); },
  _narrTitle() { return this.sys === "ALL" ? I18N.t("PM 총괄 요약") : I18N.tf("[{s}] 서브시스템 요약", { s: this.sys }); },
  _narr(d) {
    const rep = this._narrRep(d);
    const box = (cls, t, body) => `<div class="wv-narr-box ${cls}"><div class="wv-narr-label">${escapeHtml(t)}</div><div class="wv-narr-text">${escapeHtml(body)}</div></div>`;
    const title = this._narrTitle();
    return `<div class="card wv-sec"><div class="card-title"><span>📝 ${escapeHtml(title)}</span><span class="wv-muted">${escapeHtml(I18N.tf("작성 {a}", { a: rep.author || "-" }))}</span></div>
      <div class="wv-narr">
        ${box("wv-ok", I18N.t("금주 실적"), rep.currentWeekSummary || I18N.t("작성된 내용이 없습니다."))}
        ${box("wv-plan", I18N.t("차주 계획"), rep.nextWeekSummary || I18N.t("작성된 내용이 없습니다."))}
        ${box("wv-issue", I18N.t("현안 · 리스크 · 지원 요청"), rep.issuesNotes || I18N.t("특이사항 없음"))}
      </div></div>`;
  },

  // 표 한 개: cols = [[머리글, 행 → 칸 글, 칸 class, 상태 표시]] (머리글 칸 수 = 행 칸 수, Word 도 같은 열)
  _table(cols, rows, empty) {
    if (!rows.length) return `<div class="wv-empty">${escapeHtml(empty)}</div>`;
    return `<div class="table-container wv-table"><table class="m-table"><thead><tr>${cols.map(c => `<th>${escapeHtml(c[0])}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(r => `<tr>${cols.map(c => { const v = c[1](r); return `<td class="${c[2] || ""}">${c[3] ? this._tag(v) : escapeHtml(v)}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;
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
  _taskCols(next) {
    const cols = [[I18N.t("WBS ID"), t => t.wbsId || "", "u-tc"], [I18N.t("Task"), t => t.name || ""],
      [I18N.t("담당"), t => t.owner || "", "u-tc"], [I18N.t("계획 기간"), t => `${t.pStart || ""} ~ ${t.pEnd || ""}`, "u-tc"],
      [I18N.t("계획"), t => this._pct(t.pProg), "u-tc"], [I18N.t("실적"), t => (t.aProg === undefined ? "-" : this._pct(t.aProg)), "u-tc"],
      [I18N.t("상태"), t => t.status, "u-tc", true], [I18N.t("내용"), t => t.detail || ""]];
    return next ? cols.filter(c => c[0] !== I18N.t("실적")) : cols;
  },
  _sysReps(d) { return d.sysReports.filter(r => this.sys === "ALL" || r.system === this.sys); },
  _sysProg(d, r) {
    const m = ((d.metrics && d.metrics.subsystemRows) || []).find(x => x[1] === r.system) || [];
    return I18N.tf("계획 {p}% · 실적 {a}%", { p: m[6] === undefined ? "-" : parseFloat(m[6]) || 0, a: m[7] === undefined ? "-" : parseFloat(m[7]) || 0 });
  },
  _subsystems(d) {
    const reps = this._sysReps(d);
    const taskCols = this._taskCols(false);
    return `<div class="card wv-sec"><div class="card-title"><span>🏢 ${escapeHtml(I18N.t("서브시스템별 보고"))}</span></div>
      ${reps.map(r => {
        return `<details class="wv-sys" open><summary><b>${escapeHtml(r.system)}</b>
          <span class="wv-muted">${escapeHtml(I18N.tf("작성 {a}", { a: r.author }))}</span>${this._tag(r.status === "DONE" ? I18N.t("작성 완료") : I18N.t("작성 중"))}
          <span class="wv-sys-prog">${escapeHtml(this._sysProg(d, r))}</span></summary>
          <div class="wv-narr wv-narr-2">
            <div class="wv-narr-box wv-ok"><div class="wv-narr-label">${escapeHtml(I18N.t("금주 실적"))}</div><div class="wv-narr-text">${escapeHtml(r.currentWeekSummary || "-")}</div></div>
            <div class="wv-narr-box wv-plan"><div class="wv-narr-label">${escapeHtml(I18N.t("차주 계획"))}</div><div class="wv-narr-text">${escapeHtml(r.nextWeekSummary || "-")}</div></div>
          </div>
          <div class="wv-sub">${escapeHtml(I18N.tf("금주 Task {n}", { n: r.currentWeekTasks.length }))}</div>
          ${this._table(taskCols, r.currentWeekTasks, I18N.t("금주 Task 가 없습니다."))}
          <div class="wv-sub">${escapeHtml(I18N.tf("차주 Task {n}", { n: r.nextWeekTasks.length }))}</div>
          ${this._table(this._taskCols(true), r.nextWeekTasks, I18N.t("차주 Task 가 없습니다."))}
        </details>`;
      }).join("")}</div>`;
  },

  // ---- 회의 (금주 실적 · 이후 계획) ----
  _meetingRows(d) {
    const list = d.meetings.filter(m => m && this._in(m.system || "ALL") && m.status !== "삭제").sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const w = this._week(list, "date");
    return { cur: w.cur, next: w.next.slice(0, 20) };
  },
  _meetingCols() {
    return [[I18N.t("일시"), m => `${m.date || ""} ${m.startTime || ""}${m.endTime ? "~" + m.endTime : ""}`, "u-tc"],
      [I18N.t("서브시스템"), m => m.system || "ALL", "u-tc"], [I18N.t("회의명"), m => m.title || ""],
      [I18N.t("주관"), m => m.host || "", "u-tc"], [I18N.t("결정 · 요약"), m => m.summary || ""], [I18N.t("상태"), m => m.status, "u-tc", true]];
  },
  _meetings(d) {
    const w = this._meetingRows(d), cols = this._meetingCols();
    return `<div class="card wv-sec"><div class="card-title"><span>📅 ${escapeHtml(I18N.t("회의"))}</span></div>
      <div class="wv-sub">${escapeHtml(I18N.tf("금주 회의 {n}", { n: w.cur.length }))}</div>${this._table(cols, w.cur, I18N.t("금주 회의가 없습니다."))}
      <div class="wv-sub">${escapeHtml(I18N.tf("이후 회의 계획 {n}", { n: w.next.length }))}</div>${this._table(cols, w.next, I18N.t("예정된 회의가 없습니다."))}</div>`;
  },

  // ---- 패치 (금주 · 이후) ----
  _patchRows(d) {
    const list = d.patches.filter(x => x && this._in(x.system) && x.status !== "삭제").sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return this._week(list, "date");
  },
  _patchCols() {
    return [[I18N.t("ID"), x => x.id || "", "u-tc"], [I18N.t("패치일자"), x => x.date || "", "u-tc"],
      [I18N.t("서브시스템"), x => x.system || "", "u-tc"], [I18N.t("패치 내용"), x => x.content || ""],
      [I18N.t("패치대상"), x => (x.targets || []).join(", "), "u-tc"], [I18N.t("상태"), x => x.status || "진행전", "u-tc", true]];
  },
  _patches(d) {
    const w = this._patchRows(d), cols = this._patchCols();
    return `<div class="card wv-sec"><div class="card-title"><span>🚀 ${escapeHtml(I18N.t("패치"))}</span></div>
      <div class="wv-sub">${escapeHtml(I18N.tf("금주 패치 {n}", { n: w.cur.length }))}</div>${this._table(cols, w.cur, I18N.t("금주 패치가 없습니다."))}
      <div class="wv-sub">${escapeHtml(I18N.tf("이후 패치 계획 {n}", { n: w.next.length }))}</div>${this._table(cols, w.next, I18N.t("예정된 패치가 없습니다."))}</div>`;
  },

  // ---- 상세: 지연 Task · 요구사항 · 결함 · VOC (접고 펴기) — [제목, 열, 행, 처음 펼침] ----
  _detailDefs(d) {
    const ref = d.project.refDate;
    const delayed = d.wbs.filter(t => t.isLeaf && t.status === "지연" && this._in(t.system));
    const reqs = Metrics.reqStats(d.reqs.filter(r => r && this._in(r.system))).list;
    const defs = Metrics.defectStats(d.defects.filter(x => this._in(x.system)), ref).list;
    const vocs = Metrics.vocStats(d.vocs.filter(v => this._in(v.system))).list;
    return [
      [I18N.t("지연 Task"), [[I18N.t("서브시스템"), t => t.system, "u-tc"], [I18N.t("WBS ID"), t => t.id, "u-tc"], [I18N.t("Task"), t => t.name],
        [I18N.t("담당"), t => t.owner, "u-tc"], [I18N.t("계획 종료"), t => t.pEnd, "u-tc"], [I18N.t("계획 / 실적"), t => `${t.pProg}% / ${t.aProg}%`, "u-tc"]], delayed, true],
      [I18N.t("요구사항"), [[I18N.t("ID"), r => r.id, "u-tc"], [I18N.t("서브시스템"), r => r.system, "u-tc"], [I18N.t("요구사항"), r => r.name],
        [I18N.t("유형"), r => r.type || "", "u-tc"], [I18N.t("우선순위"), r => r.priority || "", "u-tc"], [I18N.t("상태"), r => r.status, "u-tc", true]], reqs, false],
      [I18N.t("테스트 결함"), [[I18N.t("ID"), x => x.id, "u-tc"], [I18N.t("서브시스템"), x => x.system, "u-tc"], [I18N.t("결함 제목"), x => x.title || ""],
        [I18N.t("판정"), x => Metrics.defectJudgeOf(x), "u-tc"], [I18N.t("목표일"), x => x.targetDate || "", "u-tc"], [I18N.t("상태"), x => x.status, "u-tc", true]], defs, false],
      [I18N.t("VOC"), [[I18N.t("ID"), v => v.id, "u-tc"], [I18N.t("서브시스템"), v => v.system, "u-tc"], [I18N.t("요청 제목"), v => v.title || ""],
        [I18N.t("판정"), v => Metrics.judgeOf(v), "u-tc"], [I18N.t("목표일"), v => v.targetDate || "", "u-tc"], [I18N.t("상태"), v => v.status, "u-tc", true]], vocs, false]
    ];
  },
  _details(d) {
    const sec = ([title, cols, rows, open]) => `<details class="wv-sys"${open ? " open" : ""}><summary><b>${escapeHtml(title)}</b><span class="wv-count">${rows.length}</span></summary>${this._table(cols, rows, I18N.t("해당 항목이 없습니다."))}</details>`;
    return `<div class="card wv-sec"><div class="card-title"><span>🔍 ${escapeHtml(I18N.t("상세 (지연 · 요구사항 · 결함 · VOC)"))}</span></div>
      ${this._detailDefs(d).map(sec).join("")}
    </div>`;
  },

  // 전체 S-커브를 화면 밖 캔버스에 그려 그림으로 (화면에서 서브시스템을 골라 두었어도 Word 는 전체)
  _scurvePng(refDate) {
    const host = document.createElement("div");
    host.className = "wv-offscreen";
    host.innerHTML = `<canvas id="wvScurveDoc"></canvas>`;
    document.body.appendChild(host);
    try {
      DashboardChart.renderSCurve("wvScurveDoc", wbsData, refDate, projectConfig.weekStartDay || 1, "ALL");
      const c = document.getElementById("wvScurveDoc");
      return { data: c.toDataURL("image/png"), w: c.width, h: c.height };
    } catch (e) { console.warn("[WeeklyView] S-curve image", e); return null; }
    finally { host.remove(); }
  },

  // ---- [Word 내보내기]: 이 화면과 같은 내용을 Word 문서 양식으로 (A4 가로 · 엑셀/워드 양식 색) — 늘 전체 서브시스템 ----
  exportWord() {
    if (!this._col) return;
    const keepSys = this.sys;
    this.sys = "ALL";
    try { this._exportWord(); } finally { this.sys = keepSys; }
  },
  _exportWord() {
    const d = this._col.payload, p = d.project;
    const tbl = (title, cols, rows, empty) => ({ title, headers: cols.map(c => c[0]), widths: cols.map(c => (c[2] === "u-tc" ? 8 : 24)),
      // 날짜 범위는 Word 칸에서 날짜 중간이 꺾이지 않게 「시작일 / ~ 종료일」 두 줄로
      rows: rows.map(r => cols.map(c => { const v = c[1](r); return v === undefined || v === null ? "" : String(v).replace(/^(\d{4}-\d{2}-\d{2}) ~ (\d{4}-\d{2}-\d{2})$/, "$1\n~ $2"); })), empty });
    const narr = this._narrRep(d);
    const sections = [
      { title: I18N.t("핵심 숫자"), info: this._kpiData(d).map(k => [k.t, `${k.v}  (${k.sub})`]) },
      { title: I18N.t("공정 S-커브 (계획 대비 실적)"), image: this._scurvePng(p.refDate) },
      { title: this._narrTitle(), texts: [[I18N.t("금주 실적"), narr.currentWeekSummary || I18N.t("작성된 내용이 없습니다.")],
        [I18N.t("차주 계획"), narr.nextWeekSummary || I18N.t("작성된 내용이 없습니다.")], [I18N.t("현안 · 리스크 · 지원 요청"), narr.issuesNotes || I18N.t("특이사항 없음")]] }
    ];
    this._sysReps(d).forEach(r => sections.push({
      title: `${I18N.t("서브시스템별 보고")} — ${r.system}`,
      info: [[I18N.t("작성"), r.author || "-"], [I18N.t("진척"), this._sysProg(d, r)]],
      texts: [[I18N.t("금주 실적"), r.currentWeekSummary || "-"], [I18N.t("차주 계획"), r.nextWeekSummary || "-"]],
      tables: [tbl(I18N.tf("금주 Task {n}", { n: r.currentWeekTasks.length }), this._taskCols(false), r.currentWeekTasks, I18N.t("금주 Task 가 없습니다.")),
        tbl(I18N.tf("차주 Task {n}", { n: r.nextWeekTasks.length }), this._taskCols(true), r.nextWeekTasks, I18N.t("차주 Task 가 없습니다."))]
    }));
    const mt = this._meetingRows(d), pt = this._patchRows(d);
    sections.push({ title: I18N.t("회의"), tables: [tbl(I18N.tf("금주 회의 {n}", { n: mt.cur.length }), this._meetingCols(), mt.cur, I18N.t("금주 회의가 없습니다.")),
      tbl(I18N.tf("이후 회의 계획 {n}", { n: mt.next.length }), this._meetingCols(), mt.next, I18N.t("예정된 회의가 없습니다."))] });
    sections.push({ title: I18N.t("패치"), tables: [tbl(I18N.tf("금주 패치 {n}", { n: pt.cur.length }), this._patchCols(), pt.cur, I18N.t("금주 패치가 없습니다.")),
      tbl(I18N.tf("이후 패치 계획 {n}", { n: pt.next.length }), this._patchCols(), pt.next, I18N.t("예정된 패치가 없습니다."))] });
    sections.push({ title: I18N.t("상세 (지연 · 요구사항 · 결함 · VOC)"),
      tables: this._detailDefs(d).map(([title, cols, rows]) => tbl(`${title} ${rows.length}`, cols, rows, I18N.t("해당 항목이 없습니다."))) });
    const model = { projName: p.name, weekLabel: p.weekLabel, scopeLabel: I18N.t("전체 서브시스템"), docNo: this._col.docNo, author: p.author,
      basis: I18N.tf("보고 기간 {a} ~ {b} · 기준일 {r}", { a: p.startDate, b: p.endDate, r: p.refDate }), sections };
    const name = this._col.fileName.replace(/\.html?$/i, "") + ".docx";
    ExcelSync._triggerDownload(WeeklyExport.toDocxBlob(model, true), name);
    showToast(I18N.tf("📄 [Word 내보내기] {f} — 주간보고 보기와 같은 내용입니다.", { f: name }));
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

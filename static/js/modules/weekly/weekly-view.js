// =============================================================================
// 주간보고 보기 (WeeklyView) — [보고 > 주간보고 보기] 탭: 작성한 주간보고를 앱 화면 그대로 (진척 현황처럼)
//  - 앱 테마 · 글자 크기 4단계 · 앱 표 · 앱 S-커브 · 주간보고 작성과 동일한 접기/요약 카드(.wr-sec-card) 적용
//  - [HTML 다운로드] = 지금 보이는 이 화면을 파일 하나로 (꾸밈 CSS 와 접기/펴기 스크립트를 파일 안에 넣음)
//  - [워드 다운로드] = 이 화면과 같은 내용을 Word 문서 양식으로 (WeeklyExport.toDocxBlob — 표 · 제목 · S-커브 그림)
//    화면의 서브시스템 고르기와 상관없이 늘 전체. 그림은 쪽을 넘겨 나뉘지 않아 남은 자리가 모자라면 앞 쪽이 비므로,
//    S-커브는 핵심 숫자 바로 아래(첫 쪽 위 — 늘 들어감)에 두고 나머지 순서는 화면과 같음
//    화면과 Word 가 같은 열 정의(_taskCols 등 — [머리글, 행 → 글, class, 상태 표시])와 같은 행 고르기를 씀
//  - 자료는 HtmlWeeklyReport.collect (주간보고 · WBS · 요구사항 · VOC · 결함 · 회의 · 패치), 건수 기준은 Metrics
// =============================================================================
var WeeklyView = {
  sys: "ALL",
  _col: null,
  _secDefaults: { narr: true, scurve: true, subsystems: true, deps: true, meetings: false, patches: false, details: false },
  _secOpen: null,
  _scurveDrawn: false,

  _ensureSecState() {
    if (!this._secOpen) this._secOpen = Object.assign({}, this._secDefaults);
    return this._secOpen;
  },

  _isSecOpen(key) {
    const st = this._ensureSecState();
    return st[key] !== false;
  },

  applySectionStates() {
    const st = this._ensureSecState();
    const box = document.getElementById("rpViewBody");
    if (box) {
      box.querySelectorAll(".wr-sec-card[data-wv-sec]").forEach(card => {
        const key = card.getAttribute("data-wv-sec");
        const isOpen = st[key] !== false;
        card.classList.toggle("is-collapsed", !isOpen);
        const btn = card.querySelector(".wr-sec-toggle");
        if (btn) btn.setAttribute("aria-expanded", isOpen ? "true" : "false");
      });
    }
    const allBtn = document.getElementById("btnWvSecAllToggle");
    if (allBtn) {
      const allOpen = Object.keys(this._secDefaults).every(k => st[k] !== false);
      allBtn.textContent = allOpen ? I18N.t("▴ 핵심만 보기") : I18N.t("▾ 전체 펼침");
    }
  },

  toggleSection(key) {
    const st = this._ensureSecState();
    const next = !(st[key] !== false);
    st[key] = next;
    this.applySectionStates();
    if (key === "scurve" && next) setTimeout(() => this._drawSCurve(), 20);
  },

  toggleAllSections() {
    const st = this._ensureSecState();
    const allOpen = Object.keys(this._secDefaults).every(k => st[k] !== false);
    Object.keys(this._secDefaults).forEach(k => { st[k] = allOpen ? this._secDefaults[k] : true; });
    this.applySectionStates();
    if (st.scurve !== false) setTimeout(() => this._drawSCurve(), 20);
  },

  _secCard(key, titleHtml, briefHtml, bodyHtml, rightHtml) {
    const open = this._isSecOpen(key);
    return `<div class="card wv-sec wr-sec-card${open ? "" : " is-collapsed"}" data-wv-sec="${escapeHtml(key)}">
      <div class="card-title wr-sec-head">
        <button type="button" class="wr-sec-toggle" data-click="WeeklyView.toggleSection" data-click-args='["${escapeHtml(key)}"]' aria-expanded="${open ? "true" : "false"}">
          <span class="wr-sec-chev" aria-hidden="true">▾</span>
          <span class="wr-sec-title">${titleHtml}</span>
          <span class="wr-sec-brief">${briefHtml || ""}</span>
        </button>
        ${rightHtml || ""}
      </div>
      <div class="wr-sec-body">${bodyHtml}</div>
    </div>`;
  },

  _drawSCurve() {
    if (!this._col || !this._col.payload) return;
    const p = this._col.payload.project;
    const c = document.getElementById("wvScurve");
    if (!c || !c.offsetParent) return;
    try {
      DashboardChart.renderSCurve("wvScurve", WBSEngine.projectRows(), p.refDate, WeekFmt.wsd(), this.sys, WeeklyExport.savedCurve(this._col.payload, this.sys));
      this._scurveDrawn = true;
    } catch (e) { console.warn("[WeeklyView] S-curve", e); }
  },

  render(weekNum) {
    const box = document.getElementById("rpViewBody");
    if (!box) return;
    // [Workgroup] 그 주의 본문(주간보고 · 회의)을 먼저 받음 — 받은 뒤 다시 그림 (BodyLoad)
    if (!BodyLoad.weekReady(weekNum)) { BodyLoad.week(weekNum).then(ok => { if (ok) this.render(weekNum); }); return; }
    const col = this._col = HtmlWeeklyReport.collect(weekNum);
    const d = col.payload, p = d.project;
    this._scurveDrawn = false;
    const info = document.getElementById("rpViewInfo");
    if (info) info.textContent = I18N.tf("서브시스템 {d} / {t} 작성 완료", { d: col.doneCnt, t: col.totalSys });
    const opts = [`<option value="ALL">${escapeHtml(I18N.t("전체 서브시스템"))}</option>`]
      .concat(d.sysReports.map(r => `<option value="${escapeHtml(r.system)}"${this.sys === r.system ? " selected" : ""} data-i18n-skip>${escapeHtml(r.system)}</option>`)).join("");
    box.innerHTML = `
      <div class="card wv-head">
        <div class="wv-head-main">
          <div class="wv-title"><span data-i18n-skip>${escapeHtml(p.name)}</span> · ${escapeHtml(p.weekLabel)}</div>
          <div class="wv-meta">${escapeHtml(I18N.tf("보고 기간 {a} ~ {b} · 기준일 {r} · 작성 {w}", { a: p.startDate, b: p.endDate, r: p.refDate, w: p.author }))}</div>
        </div>
        <label class="wv-filter" data-wv-noexport>${escapeHtml(I18N.t("서브시스템"))}
          <select data-change="WeeklyView.setSys" data-change-args='["$value"]'>${opts}</select></label>
      </div>
      ${this._kpis(d)}
      ${this._narr(d)}
      ${this._scurveSec(d)}
      ${this._subsystems(d)}
      ${this._risks(d)}
      ${this._deps(d)}
      ${this._meetings(d)}
      ${this._patches(d)}
      ${this._details(d)}`;
    this.applySectionStates();
    ButtonStandard.apply(box);
    I18N.translateTree(box);
    setTimeout(() => { if (this._isSecOpen("scurve")) this._drawSCurve(); }, 30);
  },
  setSys(v) { this.sys = v || "ALL"; this.render(ReportTabs.viewWeek()); },
  _in(sys) { return this.sys === "ALL" || sys === this.sys || sys === "ALL"; },

  _delayedCnt(d) { return WeeklyExport.delayedCount(d.metrics, this.sys === "ALL" ? "" : this.sys); },
  _progNums(d) {
    const rows = (d.metrics && d.metrics.subsystemRows) || [];
    const v = this.sys === "ALL" ? WBSEngine.totalProgress(d.metrics) : WBSEngine.rowProgress(rows.find(x => x[1] === this.sys) || []);
    return { plan: v.plan, act: v.actual, achv: v.rate };
  },

  // 이 화면의 범위에서 실적을 확정하지 않은 서브시스템 (작성 완료본이면 없음)
  _off(d) { return !d.unconfirmed ? null : this.sys === "ALL" ? d.unconfirmed : Object.assign({}, d.unconfirmed, { list: d.unconfirmed.list.filter(s => s === this.sys) }); },
  _tmp(d) { const t = WeekView.tmpText(this._off(d)); return t ? ` (${t})` : ""; },
  _foot(d) { const t = WeekView.footText(this._off(d)); return t ? `<div class="uc-foot" data-i18n-skip>${escapeHtml(t)}</div>` : ""; },

  // ---- 핵심 숫자 4칸 (화면 · Word 공통 값) ----
  _kpiData(d) {
    const { plan, act, achv } = this._progNums(d);
    const req = Metrics.reqStats(d.reqs.filter(r => r && this._in(r.system)));
    const delayed = this._delayedCnt(d);
    const defOpen = Metrics.defectStats(d.defects.filter(x => this._in(x.system)), d.project.refDate).open;
    const vocOpen = Metrics.vocOpen(d.vocs.filter(v => this._in(v.system))).length;
    const wk = this._week(d.patches.filter(x => this._in(x.system)), "patchDate");
    return [
      { t: I18N.t("공정 진척률 (실적)"), v: `${Metrics.f1(act)}%${this._tmp(d)}`, sub: I18N.tf("계획 {p}% · 달성률 {a}", { p: Metrics.f1(plan), a: Metrics.rateText(achv) }), cls: { ok: "kpi-b-success", warn: "kpi-b-warning", bad: "kpi-b-danger" }[Metrics.rateLevel(achv, d.rateRule)] },
      { t: I18N.t("요구사항 이행"), v: `${req.done} / ${req.total}`, sub: I18N.tf("진행 {n}건 · 완료율 {r}", { n: req.prog, r: req.rateText }), cls: "kpi-b-primary" },
      { t: I18N.t("미결 현안"), v: `${delayed + defOpen + vocOpen}`, sub: I18N.tf("지연 Task {a} · 미결 결함 {b} · 미조치 VOC {c}", { a: delayed, b: defOpen, c: vocOpen }), cls: delayed + defOpen ? "kpi-b-danger" : "kpi-b-success" },
      { t: I18N.t("금주 패치"), v: `${wk.cur.length}`, sub: I18N.tf("이후 계획 {n}건", { n: wk.next.length }), cls: "kpi-b-accent" }
    ];
  },
  _kpis(d) {
    return `<div class="wv-kpis">${this._kpiData(d).map(k => `<div class="kpi-card ${k.cls}"><div class="kpi-title">${escapeHtml(k.t)}</div><div class="kpi-value">${escapeHtml(k.v)}</div><div class="wv-kpi-sub">${escapeHtml(k.sub)}</div></div>`).join("")}</div>`;
  },

  // ---- PM 총괄(또는 서브시스템) 요약 (주간보고 작성과 동일한 요약 뱃지·본문 구조) ----
  _narrRep(d) { return this.sys === "ALL" ? d.pmReport : (d.sysReports.find(r => r.system === this.sys) || d.pmReport); },
  _narrTitle() { return this.sys === "ALL" ? I18N.t("PM 총괄 요약") : I18N.tf("[{s}] 서브시스템 요약", { s: this.sys }); },
  _narrBrief(rep) {
    const parts = [];
    if ((rep.currentWeekSummary || "").trim()) parts.push(I18N.t("실적"));
    if ((rep.nextWeekSummary || "").trim()) parts.push(I18N.t("계획"));
    if ((rep.issuesNotes || "").trim()) parts.push(I18N.t("현안"));
    if (!parts.length) return escapeHtml(I18N.t("미작성"));
    const first = String(rep.currentWeekSummary || rep.nextWeekSummary || rep.issuesNotes || "").trim().split(/\r?\n/)[0] || "";
    const shortT = TextUtil.cut(first, 36, "…");
    return `${escapeHtml(parts.join("·"))} (${parts.length}/3)${shortT ? ` · ${escapeHtml(shortT)}` : ""}`;
  },
  _narr(d) {
    const rep = this._narrRep(d);
    const box = (cls, t, body) => `<div class="wv-narr-box ${cls}"><div class="wv-narr-label">${escapeHtml(t)}</div><div class="wv-narr-text" data-i18n-skip>${escapeHtml(body)}</div></div>`;
    const body = `<div class="wv-narr">
      ${box("wv-ok", I18N.t("금주 실적"), rep.currentWeekSummary || I18N.t("작성된 내용이 없습니다."))}
      ${box("wv-plan", I18N.t("차주 계획"), rep.nextWeekSummary || I18N.t("작성된 내용이 없습니다."))}
      ${box("wv-issue", I18N.t("현안 · 리스크 · 지원 요청"), rep.issuesNotes || I18N.t("특이사항 없음"))}
    </div>`;
    return this._secCard(
      "narr",
      `📝 ${escapeHtml(this._narrTitle())}`,
      this._narrBrief(rep),
      body,
      `<span class="wv-muted wv-head-right">${escapeHtml(I18N.tf("작성 {who}", { who: rep.author || "-" }))}</span>`
    );
  },

  // ---- 공정 S-커브 ----
  _scurveSec(d) {
    const { plan, act, achv } = this._progNums(d);
    const achvHtml = (Metrics.rateLevel(achv, d.rateRule) !== "ok") ? `<span class="wr-brief-warn">${Metrics.rateText(achv)}</span>` : Metrics.rateText(achv);
    const brief = `${escapeHtml(I18N.tf("계획 {p}% · 실적 {a}% · 달성률 ", { p: Metrics.f1(plan), a: Metrics.f1(act) }))}${achvHtml}${escapeHtml(this._tmp(d))}`;
    return this._secCard(
      "scurve",
      `📈 ${escapeHtml(I18N.t("공정 S-커브 (계획 대비 실적)"))}`,
      brief,
      `<canvas id="wvScurve" class="wv-scurve"></canvas>`
    );
  },

  // 표 한 개: cols = [[머리글, 행 → 칸 글, 칸 class, 상태 표시, 번역할 열]] — 다섯째는 프로그램이 정한 말(구분 · 유형 …)인 열만, 나머지는 사람이 적은 값이라 그대로 (머리글 칸 수 = 행 칸 수, Word 도 같은 열)
  _table(cols, rows, empty) {
    if (!rows.length) return `<div class="wv-empty">${escapeHtml(empty)}</div>`;
    return `<div class="table-container wv-table"><table class="m-table"><thead><tr>${cols.map(c => `<th>${escapeHtml(c[0])}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(r => `<tr>${cols.map(c => { const v = c[1](r), own = !c[3] && !(typeof c[4] === "function" ? c[4](r) : c[4]);
        return `<td class="${c[2] || ""}"${own ? " data-i18n-skip" : ""}>${c[3] ? this._tag(v, typeof c[3] === "function" ? c[3](r) : "") : escapeHtml(v)}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;
  },
  _pct(v) { return `${Metrics.f1(v)}%`; },
  // cls 를 주면 그 색 (상태 칸 정의의 4번째가 함수일 때 — 글자로 색을 짐작하지 않음)
  _tag(st, given) {
    const s = String(st || "-");
    const cls = given || (/완료|종결|DONE/.test(s) ? "tag-completed" : /지연|심각|긴급/.test(s) ? "tag-delayed" : /진행|검토/.test(s) ? "tag-progress" : "tag-ready");
    return `<span class="status-tag ${cls}">${escapeHtml(s)}</span>`;
  },
  // 금주 · 이후로 나누기 (날짜 필드 key, 주간보고 주차 기준)
  _week(list, key) {
    const p = (this._col || {}).payload ? this._col.payload.project : {};
    const cur = list.filter(x => x[key] && x[key] >= p.startDate && x[key] <= p.endDate);
    const next = list.filter(x => x[key] && x[key] > p.endDate);
    return { cur, next };
  },

  // ---- 서브시스템별 보고 (접고 펴기 + 3개 요약 영역 모두 표시) ----
  _taskCols(next) {
    const cols = [[I18N.t("WBS ID"), t => t.wbsId || "", "u-tc"], [I18N.t("Task"), t => t.name || ""],
      [I18N.t("담당"), t => Who.name(t.owner) || "", "u-tc"], [I18N.t("계획 기간"), t => `${t.pStart || ""} ~ ${t.pEnd || ""}`, "u-tc"],
      [I18N.t("계획"), t => this._pct(t.pProg), "u-tc"], [I18N.t("실적"), t => (t.aProg === undefined ? "-" : this._pct(t.aProg)), "u-tc"],
      [I18N.t("상태"), t => t.status, "u-tc", true], [I18N.t("내용"), t => t.detail || ""]];
    return next ? cols.filter(c => c[0] !== I18N.t("실적")) : cols;
  },
  _sysReps(d) { return d.sysReports.filter(r => this.sys === "ALL" || r.system === this.sys); },
  _sysProg(d, r) {
    const m = ((d.metrics && d.metrics.subsystemRows) || []).find(x => x[1] === r.system) || [];
    return I18N.tf("계획 {p}% · 실적 {a}%", { p: m[6] === undefined ? "-" : Metrics.f1(m[6]), a: m[7] === undefined ? "-" : Metrics.f1(m[7]) });
  },
  _subsystems(d) {
    const reps = this._sysReps(d);
    const taskCols = this._taskCols(false);
    const doneCnt = reps.filter(r => r.status === "DONE").length;
    const curTotal = reps.reduce((acc, r) => acc + (r.currentWeekTasks || []).length, 0);
    const nxtTotal = reps.reduce((acc, r) => acc + (r.nextWeekTasks || []).length, 0);
    const delTotal = reps.reduce((acc, r) => acc + (r.currentWeekTasks || []).filter(t => t.status === "지연").length, 0);
    const delHtml = delTotal ? ` · <span class="wr-brief-warn">${escapeHtml(I18N.tf("지연 {n}", { n: delTotal }))}</span>` : "";
    const brief = `${escapeHtml(I18N.tf("작성완료 {d} / {t} · 금주 {c}건 · 차주 {n}건", { d: doneCnt, t: reps.length, c: curTotal, n: nxtTotal }))}${delHtml}`;
    const body = reps.map(r => {
      const cDel = (r.currentWeekTasks || []).filter(t => t.status === "지연").length;
      const sysBrief = `${escapeHtml(I18N.tf("금주 {c}건 · 차주 {n}건", { c: r.currentWeekTasks.length, n: r.nextWeekTasks.length }))}${cDel ? ` · <span class="wr-brief-warn">${escapeHtml(I18N.tf("지연 {n}", { n: cDel }))}</span>` : ""}`;
      return `<details class="wv-sys" open><summary><b class="${WeekView.cls(d.unconfirmed, r.system)}" data-i18n-skip>${escapeHtml(r.system)}</b>
        ${this._tag(r.status === "DONE" ? I18N.t("작성 완료") : I18N.t("작성 중"))}
        <span class="wr-sec-brief">${sysBrief}</span>
        <span class="wv-sys-prog${WeekView.cls(d.unconfirmed, r.system)}">${escapeHtml(I18N.tf("작성 {who}", { who: r.author }))} · ${escapeHtml(this._sysProg(d, r))}</span></summary>
        <div class="wv-narr wv-sys-narr">
          <div class="wv-narr-box wv-ok"><div class="wv-narr-label">${escapeHtml(I18N.t("금주 실적"))}</div><div class="wv-narr-text" data-i18n-skip>${escapeHtml(r.currentWeekSummary || "-")}</div></div>
          <div class="wv-narr-box wv-plan"><div class="wv-narr-label">${escapeHtml(I18N.t("차주 계획"))}</div><div class="wv-narr-text" data-i18n-skip>${escapeHtml(r.nextWeekSummary || "-")}</div></div>
          <div class="wv-narr-box wv-issue"><div class="wv-narr-label">${escapeHtml(I18N.t("현안 · 리스크 · 지원 요청"))}</div><div class="wv-narr-text"${r.issuesNotes ? " data-i18n-skip" : ""}>${escapeHtml(r.issuesNotes || I18N.t("특이사항 없음"))}</div></div>
        </div>
        <div class="wv-sub">${escapeHtml(I18N.tf("금주 Task {n}", { n: r.currentWeekTasks.length }))}</div>
        ${this._table(taskCols, r.currentWeekTasks, I18N.t("금주 Task 가 없습니다."))}
        <div class="wv-sub">${escapeHtml(I18N.tf("차주 Task {n}", { n: r.nextWeekTasks.length }))}</div>
        ${this._table(this._taskCols(true), r.nextWeekTasks, I18N.t("차주 Task 가 없습니다."))}
      </details>`;
    }).join("");
    return this._secCard("subsystems", `🏢 ${escapeHtml(I18N.t("서브시스템별 보고"))}`, brief, this._foot(d) + body);
  },

  // ---- 리스크 · 이슈 (위: 등록한 것, 아래: 자동 도출 — 요약 한 줄, 펼치면 상세) ----
  _riskRows(d) { return ((d.riskReport && d.riskReport.items) || []).filter(r => this.sys === "ALL" || !r.system || r.system === this.sys); },
  _riskCols() {
    return [[I18N.t("구분"), r => I18N.t(r.kind), "u-tc", r => r.kind === "이슈" ? "tag-delayed" : "tag-ready"], ["ID", r => r.id, "u-tc"], [I18N.t("서브시스템"), r => r.system || I18N.t("공통"), "u-tc"],
      [I18N.t("제목"), r => r.title], [I18N.t("영향"), r => I18N.t(r.impact || "-"), "u-tc", false, true], [I18N.t("대응"), r => r.action || "-"], [I18N.t("담당자"), r => Who.name(r.owner) || "-", "u-tc"], [I18N.t("완료 예정일"), r => r.dueDate || "-", "u-tc"]];
  },
  _risks(d) {
    if (!d.riskReport) return "";
    const rows = this._riskRows(d);
    return this._secCard("risks", `⚠️ ${escapeHtml(I18N.t("리스크 · 이슈"))}`, escapeHtml(I18N.tf("등록 {n}건", { n: rows.length })), this._table(this._riskCols(), rows, I18N.t("등록한 리스크 · 이슈가 없습니다.")));
  },

  // ---- 외부 의존 · 선행 현안 (Task 진척 다음, 작성 화면에서 체크한 줄) ----
  _depRows(d) { return (d.depReport || []).filter(r => this.sys === "ALL" || String(r.system || "").split(/,\s*/).indexOf(this.sys) !== -1); },
  _depCols() {
    return [[I18N.t("경고"), r => r.warn, "u-tc", r => DepList.WARN_CLS[r.warnCode] || "tag-ready"], [I18N.t("구분"), r => DepStatus.kindLabel(r.kind), "u-tc", false, true], [I18N.t("서브시스템"), r => r.system, "u-tc"],
      [I18N.t("내용"), r => r.title + (r.cat ? ` (${DepStatus.catLabel(r.cat)})` : "")], [I18N.t("상대 · 선행"), r => r.party || "-", "", false, r => r.kind !== "dep"],
      [I18N.t("필요일 · 시작"), r => [r.date, r.left].filter(Boolean).join(" "), "u-tc", false, true], [I18N.t("최근 진행 기록"), r => r.action || "-", "", false, true], [I18N.t("담당자"), r => Who.name(r.owner) || "-", "u-tc"]];
  },
  _depBrief(rows) {
    const dep = rows.filter(r => r.kind === "dep"), cnt = c => dep.filter(r => r.warnCode === c).length;
    return I18N.tf("{n}건 — 외부 의존 {d} (지연 {l} · 주의 {w} · 미확인 {s}) · 선행 Task {p}", { n: rows.length, d: dep.length, l: cnt("late"), w: cnt("warn"), s: cnt("stale"), p: rows.length - dep.length });
  },
  _deps(d) {
    const rows = this._depRows(d);
    return this._secCard("deps", `🔗 ${escapeHtml(I18N.t("외부 의존 · 선행 현안"))}`, escapeHtml(this._depBrief(rows)), this._table(this._depCols(), rows, I18N.t("보고할 외부 의존 · 선행 현안이 없습니다.")));
  },

  // ---- 회의 (금주 실적 · 이후 계획) ----
  _meetingRows(d) {
    const list = d.meetings.filter(m => m && this._in(m.system || "ALL") && !Metrics.isDel(m) && !Metrics.isCancel(m)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const w = this._week(list, "date");
    return { cur: w.cur, next: w.next.slice(0, 20) };
  },
  _meetingCols() {
    return [[I18N.t("일시"), m => `${m.date || ""} ${m.startTime || ""}${m.endTime ? "~" + m.endTime : ""}`, "u-tc"],
      [I18N.t("서브시스템"), m => m.system || "ALL", "u-tc"], [I18N.t("회의명"), m => m.title || ""],
      [I18N.t("주관"), m => Who.name(m.host) || "", "u-tc"], [I18N.t("결정 · 요약"), m => m.summary || ""], [I18N.t("상태"), m => m.status, "u-tc", true]];
  },
  _meetings(d) {
    const w = this._meetingRows(d), cols = this._meetingCols();
    const firstList = w.cur.length ? w.cur : w.next;
    let preview = "";
    if (firstList.length) {
      const t0 = String(firstList[0].title || "").trim();
      const shortT = TextUtil.cut(t0, 20, "…");
      const total = w.cur.length + w.next.length;
      if (shortT) preview = total > 1 ? ` · <span data-i18n-skip>${escapeHtml(shortT)}</span> ${escapeHtml(I18N.tf("외 {n}", { n: total - 1 }))}` : ` · <span data-i18n-skip>${escapeHtml(shortT)}</span>`;
    }
    const brief = `${escapeHtml(I18N.tf("금주 {c}건 · 이후 {n}건", { c: w.cur.length, n: w.next.length }))}${preview}`;
    const body = `<div class="wv-sub">${escapeHtml(I18N.tf("금주 회의 {n}", { n: w.cur.length }))}</div>${this._table(cols, w.cur, I18N.t("금주 회의가 없습니다."))}
      <div class="wv-sub">${escapeHtml(I18N.tf("이후 회의 계획 {n}", { n: w.next.length }))}</div>${this._table(cols, w.next, I18N.t("예정된 회의가 없습니다."))}`;
    return this._secCard("meetings", `📅 ${escapeHtml(I18N.t("회의"))}`, brief, body);
  },

  // ---- 패치 (금주 · 이후) ----
  _patchRows(d) {
    const w = PatchList.forWeek(d.project.startDate, d.project.endDate, null, d.patches.filter(x => x && this._in(x.system) && !Metrics.isDel(x)));   // PPT · 메일과 같은 기준
    return { cur: w.current, next: w.planned };
  },
  _patchCols() {
    return [[I18N.t("ID"), x => x.id || "", "u-tc"], [I18N.t("패치일자"), x => x.patchDate || "", "u-tc"],
      [I18N.t("서브시스템"), x => x.system || "", "u-tc"], [I18N.t("패치 내용"), x => x.title || ""],
      [I18N.t("패치대상"), x => (x.targets || []).join(", "), "u-tc", false, true], [I18N.t("상태"), x => x.status || "진행전", "u-tc", true]];
  },
  _patches(d) {
    const w = this._patchRows(d), cols = this._patchCols();
    const pDone = Metrics.countOf(w.cur).done;
    const curTxt = pDone ? I18N.tf("금주 {c}건 · 완료 {d}", { c: w.cur.length, d: pDone }) : I18N.tf("금주 {c}건", { c: w.cur.length });
    const brief = escapeHtml(`${curTxt} · ${I18N.tf("이후 계획 {n}건", { n: w.next.length })}`);
    const body = `<div class="wv-sub">${escapeHtml(I18N.tf("금주 패치 {n}", { n: w.cur.length }))}</div>${this._table(cols, w.cur, I18N.t("금주 패치가 없습니다."))}
      <div class="wv-sub">${escapeHtml(I18N.tf("이후 패치 계획 {n}", { n: w.next.length }))}</div>${this._table(cols, w.next, I18N.t("예정된 패치가 없습니다."))}`;
    return this._secCard("patches", `🚀 ${escapeHtml(I18N.t("패치"))}`, brief, body);
  },

  // ---- 상세: 지연 Task · 요구사항 · 결함 · VOC (접고 펴기 + 주간보고 작성과 동일한 축약 요약) ----
  _detailDefs(d) {
    const ref = d.project.refDate;
    // 예전 자료에는 계획 종료일이 없음 → 지금 WBS 에서
    const delayed = d.delayed.filter(t => this._in(t.system)).map(t => (t.pEnd ? t : Object.assign({ pEnd: (wbsData.find(x => x.id === t.id) || {}).pEnd }, t))), delCnt = this._delayedCnt(d);
    const reqS = Metrics.reqStats(d.reqs.filter(r => r && this._in(r.system)));
    const defS = Metrics.defectStats(d.defects.filter(x => this._in(x.system)), ref);
    const vocS = Metrics.vocStats(d.vocs.filter(v => this._in(v.system)));
    const vocOpen = Metrics.vocOpen(d.vocs.filter(v => this._in(v.system))).length;
    return [
      [I18N.t("지연 Task"), [[I18N.t("서브시스템"), t => t.system, "u-tc"], [I18N.t("WBS ID"), t => t.id, "u-tc"], [I18N.t("Task"), t => t.name],
        [I18N.t("담당"), t => Who.name(t.owner), "u-tc"], [I18N.t("계획 종료"), t => t.pEnd, "u-tc"], [I18N.t("계획 / 실적"), t => `${Metrics.f1(t.pProg)}% / ${Metrics.f1(t.aProg)}%`, "u-tc"]],
        delayed, true, delCnt ? `<b class="wr-brief-warn">${delCnt}건</b>` : "0건"],
      [I18N.t("요구사항"), [[I18N.t("ID"), r => r.id, "u-tc"], [I18N.t("서브시스템"), r => r.system, "u-tc"], [I18N.t("요구사항"), r => r.name],
        [I18N.t("유형"), r => r.type || "", "u-tc", false, true], [I18N.t("우선순위"), r => r.priority || "", "u-tc", false, true], [I18N.t("상태"), r => r.status, "u-tc", true]],
        reqS.list, false, escapeHtml(I18N.tf("전체 {t}건 · 완료 {d} · 진행 {p}", { t: reqS.total, d: reqS.done, p: reqS.prog }))],
      [I18N.t("테스트 결함"), [[I18N.t("ID"), x => x.id, "u-tc"], [I18N.t("서브시스템"), x => x.system, "u-tc"], [I18N.t("결함 제목"), x => x.title || ""],
        [I18N.t("판정"), x => Metrics.defectJudgeOf(x), "u-tc", false, true], [I18N.t("목표일"), x => x.dueDate || "", "u-tc"], [I18N.t("상태"), x => x.status, "u-tc", true]],
        defS.list, false, `${escapeHtml(I18N.tf("전체 {t}건 · 미결 ", { t: defS.total }))}<b${defS.open ? ' class="wr-brief-warn"' : ""}>${defS.open}</b>`],
      [I18N.t("VOC"), [[I18N.t("ID"), v => v.id, "u-tc"], [I18N.t("서브시스템"), v => v.system, "u-tc"], [I18N.t("요청 제목"), v => v.title || ""],
        [I18N.t("판정"), v => Metrics.judgeOf(v), "u-tc", false, true], [I18N.t("목표일"), v => v.dueDate || "", "u-tc"], [I18N.t("상태"), v => v.status, "u-tc", true]],
        vocS.list, false, `${escapeHtml(I18N.tf("전체 {t}건 · 미결 ", { t: vocS.total }))}<b${vocOpen ? ' class="wr-brief-warn"' : ""}>${vocOpen}</b>`]
    ];
  },
  _details(d) {
    const ref = d.project.refDate;
    const delCnt = this._delayedCnt(d);
    const reqTotal = Metrics.reqStats(d.reqs.filter(r => r && this._in(r.system))).total;
    const defOpen = Metrics.defectStats(d.defects.filter(x => this._in(x.system)), ref).open;
    const vocOpen = Metrics.vocOpen(d.vocs.filter(v => this._in(v.system))).length;
    const brief = `${escapeHtml(I18N.t("지연"))} <b${delCnt ? ' class="wr-brief-warn"' : ""}>${delCnt}</b> · REQ ${reqTotal} · ${escapeHtml(I18N.t("VOC 미결"))} <b${vocOpen ? ' class="wr-brief-warn"' : ""}>${vocOpen}</b> · ${escapeHtml(I18N.t("결함 미결"))} <b${defOpen ? ' class="wr-brief-warn"' : ""}>${defOpen}</b>`;
    const sec = ([title, cols, rows, open, subBrief]) => `<details class="wv-sys"${open ? " open" : ""}><summary><b>${escapeHtml(title)}</b><span class="wr-sec-brief">${subBrief || `${rows.length}건`}</span></summary>${this._table(cols, rows, I18N.t("해당 항목이 없습니다."))}</details>`;
    return this._secCard(
      "details",
      `🔍 ${escapeHtml(I18N.t("상세 (지연 · 요구사항 · 결함 · VOC)"))}`,
      brief,
      this._detailDefs(d).map(sec).join("")
    );
  },

  // 전체 S-커브를 화면 밖 캔버스에 그려 그림으로 (화면에서 서브시스템을 골라 두었어도 Word 는 전체)
  _scurvePng(refDate, scopeSys) {
    const host = document.createElement("div");
    host.className = "wv-offscreen";
    host.innerHTML = `<canvas id="wvScurveDoc"></canvas>`;
    document.body.appendChild(host);
    try {
      DashboardChart.renderSCurve("wvScurveDoc", WBSEngine.projectRows(), refDate, WeekFmt.wsd(), scopeSys || "ALL", WeeklyExport.savedCurve(this._col.payload, scopeSys));
      const c = /** @type {HTMLCanvasElement} */ (document.getElementById("wvScurveDoc"));
      return { data: c.toDataURL("image/png"), w: c.width, h: c.height };
    } catch (e) { console.warn("[WeeklyView] S-curve image", e); return null; }
    finally { host.remove(); }
  },

  // ---- [워드 다운로드]: 이 화면과 같은 내용을 Word 문서 양식으로 (A4 세로 · 엑셀/워드 양식 색) — 늘 전체 서브시스템 ----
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
    /** @type {any[]} */
    const sections = [
      { title: I18N.t("핵심 숫자"), info: this._kpiData(d).map(k => [k.t, `${k.v}  (${k.sub})`]), note: WeekView.footText(this._off(d)) },
      { title: I18N.t("공정 S-커브 (계획 대비 실적)"), image: this._scurvePng(p.refDate, "ALL") },
      { title: this._narrTitle(), texts: [[I18N.t("금주 실적"), narr.currentWeekSummary || I18N.t("작성된 내용이 없습니다.")],
        [I18N.t("차주 계획"), narr.nextWeekSummary || I18N.t("작성된 내용이 없습니다.")], [I18N.t("현안 · 리스크 · 지원 요청"), narr.issuesNotes || I18N.t("특이사항 없음")]] }
    ];
    this._sysReps(d).forEach(r => sections.push({
      title: `${I18N.t("서브시스템별 보고")} — ${r.system}`,
      info: [[I18N.t("작성"), r.author || "-"], [I18N.t("진척"), this._sysProg(d, r)]], mute: WeekView.isOff(d.unconfirmed, r.system),
      texts: [
        [I18N.t("금주 실적"), r.currentWeekSummary || "-"],
        [I18N.t("차주 계획"), r.nextWeekSummary || "-"],
        [I18N.t("현안 · 리스크 · 지원 요청"), r.issuesNotes || I18N.t("특이사항 없음")]
      ],
      tables: [tbl(I18N.tf("금주 Task {n}", { n: r.currentWeekTasks.length }), this._taskCols(false), r.currentWeekTasks, I18N.t("금주 Task 가 없습니다.")),
        tbl(I18N.tf("차주 Task {n}", { n: r.nextWeekTasks.length }), this._taskCols(true), r.nextWeekTasks, I18N.t("차주 Task 가 없습니다."))]
    }));
    if (d.riskReport) {
      const rr = this._riskRows(d);
      sections.push({ title: I18N.t("리스크 · 이슈"),
        tables: [tbl(I18N.tf("등록 {n}건", { n: rr.length }), this._riskCols(), rr, I18N.t("등록한 리스크 · 이슈가 없습니다."))] });
    }
    const dr = this._depRows(d);
    sections.push({ title: I18N.t("외부 의존 · 선행 현안"), tables: [tbl(this._depBrief(dr), this._depCols(), dr, I18N.t("보고할 외부 의존 · 선행 현안이 없습니다."))] });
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
    ExcelSync._triggerDownload(WeeklyExport.toDocxBlob(model), name);
    showToast(I18N.tf("📄 [워드 다운로드] {f} — 주간보고 보기와 같은 내용입니다.", { f: name }));
  },

  // ---- [HTML 다운로드]: 지금 보이는 화면을 파일 하나로 ----
  exportHtml() {
    const box = document.getElementById("rpViewBody");
    if (!box || !this._col) return;
    const p = this._col.payload.project;
    const clone = box.cloneNode(true);
    const canv = box.querySelectorAll("canvas"), cc = clone.querySelectorAll("canvas");
    canv.forEach((c, i) => {
      const img = document.createElement("img");
      img.className = "wv-scurve";
      img.alt = "";
      let src = "";
      if (this._scurveDrawn && c.width > 0 && c.height > 0) {
        try { src = c.toDataURL("image/png"); } catch (e) {}   // debt-ok: 그림을 못 바꾸면(보안 막힘) 그림 없이
      }
      if (!src) {
        const png = this._scurvePng(p.refDate, this.sys);
        if (png && png.data) src = png.data;
      }
      if (src) img.src = src;
      cc[i].replaceWith(img);
    });
    clone.querySelectorAll("[data-wv-noexport]").forEach(e => e.remove());
    // 앱 꾸밈을 그대로 (글꼴 파일 경로는 파일 밖이라 빼고 PC 글꼴로)
    let css = "";
    Array.prototype.forEach.call(document.styleSheets, sh => {
      try { Array.prototype.forEach.call(sh.cssRules, r => { if (!/^@font-face/.test(r.cssText)) css += r.cssText + "\n"; }); } catch (e) { console.warn("[WeeklyView] css", e); }
    });
    const theme = document.body.getAttribute("data-theme") || "light";
    const cls = document.body.className.split(/\s+/).filter(c => c && c !== "app-shell" && c !== "wbs-detail-open" && c !== "rec-panel-open").join(" ");
    const foldScript = `(function(){document.addEventListener("click",function(e){var b=e.target&&e.target.closest?e.target.closest(".wr-sec-toggle"):null;if(!b)return;var c=b.closest(".wr-sec-card");if(!c)return;var col=c.classList.toggle("is-collapsed");b.setAttribute("aria-expanded",col?"false":"true");});})();`;
    const html = `<!DOCTYPE html>
<html lang="${I18N.lang === "en" ? "en" : "ko"}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(this._col.docNo)}</title>
<style>${css.replace(/<\/style/gi, "<\\/style")}</style>
<style>body { overflow: auto; height: auto; padding: 20px 28px; } .wv-export-foot { margin-top: 16px; color: var(--muted); font-size: var(--fs-xs, 11px); }</style>
</head><body class="${escapeHtml(cls)}" data-theme="${escapeHtml(theme)}">
<div class="wv-root">${clone.innerHTML}</div>
<div class="wv-export-foot">${escapeHtml(I18N.tf("내보낸 때 {t} · {p}", { t: DayUtil.stamp(16), p: APP_VERSION.title }))}</div>
<script>${foldScript}<\/script>
</body></html>`;
    const name = this._col.fileName;
    ExcelSync._triggerDownload(new Blob([html], { type: "text/html;charset=utf-8" }), name);
    showToast(I18N.tf("🌐 [HTML 다운로드] {f} — 받은 파일 하나를 브라우저로 열면 이 화면과 같습니다.", { f: name }));
  }
};
window.WeeklyView = WeeklyView;

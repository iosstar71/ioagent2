// =============================================================================
// IOSTAR-PM Simple — 현황 화면 2종 (SimpleDashboardV2)
//  1) tab-progress-v2 : 공정 · WBS 진척 (대표 히어로 배너 + S-커브 + 서브시스템별 공정 + WBS 기준일 지연 목록)
//  2) tab-ops-v2      : 통합 현황 · 지연 점검 (요구사항 · VOC · 결함 · Action Item 통합 KPI + 기준일 지연 트래커 + 서브시스템별 요약)
// =============================================================================
var SimpleDashboardV2 = {
  _opsFilter: { domain: "ALL", system: "ALL", kind: "ALL" },
  _opsSecOpen: { tracker: true, subsys: false, patch: false },
  _opsSecDefaults: { tracker: true, subsys: false, patch: false },
  _progFilter: { domain: "ALL", system: "ALL" },
  _bound: false,

  _esc(s) { return escapeHtml(s); },

  _refDate() {
    return DayUtil.rep();
  },

  _diffDays(dueDate, refDate) {
    if (!dueDate) return null;
    const t0 = new Date(String(refDate).slice(0, 10) + "T00:00:00");
    const t1 = new Date(String(dueDate).slice(0, 10) + "T00:00:00");
    if (isNaN(t0.getTime()) || isNaN(t1.getTime())) return null;
    return Math.round((t1 - t0) / 86400000);
  },

  // 서브시스템을 정하지 않은 기록(회의 「전체」 · 빈칸)은 「공통」
  _sysName(sys) { return !sys || sys === "ALL" ? "공통" : sys; },
  _domOf(sys) {
    return (WBSEngine.getSubsystemDomain) ? WBSEngine.getSubsystemDomain(sys) : "";
  },

  // 한 줄 요약 배너 (KPI 카드 대신 — 2026-12 사용자: 카드는 자리만 차지). 조각을 누르면 그 목록 (kind = 아래 지연 · 미결 현황 필터, tab = 화면)
  //  items: [{ label, n, of?, bad?, badLabel?, kind?, tab? }]
  _lineBanner(items) {
    const esc = this._esc.bind(this);
    const seg = x => {
      const act = x.kind ? `data-v2-act="ops-kind" data-v2-val="${esc(x.kind)}"` : x.tab ? `data-v2-act="go-tab" data-v2-tab="${esc(x.tab)}"` : "";
      const badTxt = x.badLabel && x.bad ? ` <span class="ops-line-bad">(<span>${esc(x.badLabel)}</span> ${x.bad})</span>` : "";
      return `<button type="button" class="ops-line-seg${x.bad ? " is-bad" : ""}" ${act}><span>${esc(x.label)}</span> <b>${x.n}</b>${x.of !== undefined ? `<span class="u-c-muted">/${x.of}</span>` : ""}${badTxt}</button>`;
    };
    return `<div class="ops-line u-mb-12">${items.map(seg).join('<span class="ops-line-dot">·</span>')}</div>`;
  },

  // 지연 판정은 WBS 화면과 같은 엔진 하나 — 지연 기준(%p)은 프로젝트 설정을 따름
  _isWbsDelayed(t, refDate) { return !!t && WBSEngine.getTaskStatus(t, refDate).code === "delayed"; },

  _bind() {
    if (this._bound) return;
    this._bound = true;
    document.addEventListener("change", (e) => {
      const el = e.target;
      if (el.hasAttribute("data-v2-prog-filter")) {
        const k = el.getAttribute("data-v2-prog-filter");
        this._progFilter[k] = el.value;
        if (k === "domain") this._progFilter.system = "ALL";
        this.renderProgress();
      } else if (el.hasAttribute("data-v2-ops-filter")) {
        const k = el.getAttribute("data-v2-ops-filter");
        this._opsFilter[k] = el.value;
        if (k === "domain") this._opsFilter.system = "ALL";
        this.renderOps();
      }
    });
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-v2-act]");
      if (!btn) return;
      const act = btn.getAttribute("data-v2-act");
      if (act === "go-tab") {
        const tab = btn.getAttribute("data-v2-tab");
        const key = btn.getAttribute("data-v2-key") || "";
        if (key && tab === "tab-wbs") CheckList.openTask(key);
        else if (key && tab === "tab-meeting") MeetingManager.openAction(key);
        else if (key) GShell.reveal(tab, key);
        else GShell.go(tab);
      } else if (act === "ops-kind") {
        this._opsFilter.kind = btn.getAttribute("data-v2-val") || "ALL";
        this._opsSecOpen.tracker = true;
        this.renderOps();
      } else if (act === "export-delay-xlsx") {
        this.exportDelayExcel();
      } else if (act === "ops-sec-toggle") {
        const k = btn.getAttribute("data-v2-sec");
        if (k) this._toggleOpsSec(k);
      } else if (act === "ops-sec-all") {
        this._toggleAllOpsSec();
      }
    });
  },

  _syncOpsSecDom() {
    const root = document.getElementById("opsV2Root");
    if (!root) return;
    const keys = Object.keys(this._opsSecDefaults);
    keys.forEach(k => {
      const card = root.querySelector(`.wr-sec-card[data-ops-sec="${k}"]`);
      if (!card) return;
      const open = !!this._opsSecOpen[k];
      card.classList.toggle("is-collapsed", !open);
      const tgl = card.querySelector(".wr-sec-toggle");
      if (tgl) tgl.setAttribute("aria-expanded", open ? "true" : "false");
    });
    const allBtn = root.querySelector('[data-v2-act="ops-sec-all"]');
    if (allBtn) {
      const visibleKeys = keys.filter(k => !!root.querySelector(`.wr-sec-card[data-ops-sec="${k}"]`));
      const allOpen = visibleKeys.length > 0 && visibleKeys.every(k => !!this._opsSecOpen[k]);
      allBtn.textContent = allOpen ? "▴ 핵심만 보기" : "▾ 전체 펼침";
      if (I18N.translateTree) I18N.translateTree(allBtn);
    }
  },
  _toggleOpsSec(k) {
    this._opsSecOpen[k] = !this._opsSecOpen[k];
    this._syncOpsSecDom();
  },
  _toggleAllOpsSec() {
    const root = document.getElementById("opsV2Root");
    const keys = Object.keys(this._opsSecDefaults).filter(k => !root || !!root.querySelector(`.wr-sec-card[data-ops-sec="${k}"]`));
    const allOpen = keys.length > 0 && keys.every(k => !!this._opsSecOpen[k]);
    keys.forEach(k => { this._opsSecOpen[k] = allOpen ? !!this._opsSecDefaults[k] : true; });
    this._syncOpsSecDom();
  },

  // 이름이 바뀌었거나 지워진 도메인 · 서브시스템이 필터에 남아 있으면 「전체」로 (남겨 두면 고르기는 「전체」인데 0건)
  // 맨 위 조회 범위(Scope) 안에서만 — 숫자 · 표 · 차트 모두
  _scopedSystems(filter) {
    const allSys = Scope.systems();
    if (filter.domain !== "ALL" && !Scope.domains().includes(filter.domain)) filter.domain = "ALL";
    if (filter.system !== "ALL" && !allSys.includes(filter.system)) filter.system = "ALL";
    return allSys.filter(s => {
      if (filter.domain !== "ALL" && this._domOf(s) !== filter.domain) return false;
      if (filter.system !== "ALL" && s !== filter.system) return false;
      return true;
    });
  },

  _filterBarHtml(prefix, filter, extraRightHtml) {
    const domains = Scope.domains();
    const allSys = Scope.systems();
    const sysOpts = filter.domain === "ALL" ? allSys : allSys.filter(s => this._domOf(s) === filter.domain);
    const esc = this._esc.bind(this);
    return `
      <div class="filter-toolbar u-mb-12">
        ${domains.length ? `<div class="filter-item">
          <label class="u-bold">🗂️ 도메인:</label>
          <select data-v2-${prefix}-filter="domain">
            <option value="ALL">전체 도메인</option>
            ${domains.map(d => `<option value="${esc(d)}"${filter.domain === d ? " selected" : ""} data-i18n-skip>${esc(d)}</option>`).join("")}
          </select>
        </div>` : ""}
        <div class="filter-item">
          <label class="u-bold">🏢 서브시스템:</label>
          <select data-v2-${prefix}-filter="system">
            <option value="ALL">전체 서브시스템 (${sysOpts.length})</option>
            ${sysOpts.map(s => `<option value="${esc(s)}"${filter.system === s ? " selected" : ""} data-i18n-skip>${esc(s)}</option>`).join("")}
          </select>
        </div>
        ${extraRightHtml || ""}
      </div>`;
  },

  _heroBannerHtml(wp, achv, gap, refDate, left) {
    const esc = this._esc.bind(this);
    const projName = (projectConfig.projectName) || "프로젝트";
    const dayTxt = (WBSEngine.getDayOfWeekText) ? WBSEngine.getDayOfWeekText(refDate) : "";
    const wkLabel = (WeekFmt.full) ? WeekFmt.full(refDate)
      : ((document.getElementById("globalReportWeek")?.textContent || "").trim() || "-");
    const pmUser = (projectUsers || []).find(u => (ProjectContext.member(u) || {}).role === "PM");   // 이 프로젝트에서의 역할만 (다른 프로젝트의 PM 이 나오지 않게)
    const pmName = (pmUser && pmUser.name) || "-";
    const rule = Metrics.rateRule(projectConfig), level = Metrics.rateLevel(achv, rule);
    const statusLabel = level === "ok" ? "🟢 정상 범위" : (level === "warn" ? "🟡 공정 주의 관찰" : "🔴 공정 지연 경보");
    const gapText = gap > 0 ? I18N.tf("공정 GAP: {v}%p (계획보다 높음)", { v: `+${Metrics.f1(gap)}` })
      : gap < 0 ? I18N.tf("공정 GAP: {v}%p (계획보다 낮음)", { v: Metrics.f1(gap) }) : I18N.t("공정 GAP: 0.0%p (계획과 같음)");
    const ruleTip = esc(I18N.tf("판정 기준 — 계획 대비 달성률 {o}% 이상 정상 · {w}% 이상 주의 · 그 아래 지연", { o: rule.ok, w: rule.warn }));

    return `
      <div class="card hero-banner u-mb-12">
        <div class="hero-row">
          <div class="hero-main">
            <span class="hero-status" data-level="${level}" title="${ruleTip}">${statusLabel}</span>
            <h2 class="hero-title" data-i18n-skip>${esc(projName)}</h2>
            <div class="hero-meta">공정 기준일: <b>${esc(refDate)}${dayTxt ? ` (${dayTxt})` : ""}</b> | 대상: <b>${esc(wkLabel)}</b> | 총괄 PM: <b data-i18n-skip>${esc(pmName)}</b>${Scope.isAll() ? "" : ` | <b title="${esc(ScopePick.label())}">${esc(I18N.tf("선택 {n}개 기준", { n: Scope.list().length }))}</b>`}</div>
          </div>
          <div class="hero-kpi">
            <div class="hero-rate-box">
              <div class="hero-kpi-label">계획 대비 달성률 <span class="w-note">${left ? "(서브시스템 가중치 반영 · PMO 제외)" : "(서브시스템 가중치 반영)"}</span></div>
              <div class="hero-rate">${Metrics.rateText(achv)}</div>
              <div class="hero-gap" data-level="${level}">${gapText}</div>
            </div>
            <div class="hero-pills">
              <div class="hero-pill">목표 계획: <b>${Metrics.f1(wp.plan)}%</b></div>
              <div class="hero-pill">누적 실적: <b>${Metrics.f1(wp.actual)}%</b></div>
            </div>
          </div>
        </div>
      </div>`;
  },

  // ===========================================================================
  // 탭 1: 공정 · WBS 진척 (tab-progress-v2)
  // ===========================================================================
  renderProgress() {
    this._bind();
    const root = document.getElementById("progressV2Root");
    if (!root) return;
    const refDate = this._refDate();
    const f = this._progFilter;
    const systems = this._scopedSystems(f);
    const whole = f.domain === "ALL" && f.system === "ALL" && Scope.isAll();
    const inScope = sys => whole || systems.includes(sys);
    const esc = this._esc.bind(this);

    const tasks = (Array.isArray(wbsData) ? wbsData : []).filter(t => t && inScope(t.system));
    const leaves = tasks.filter(t => t.isLeaf !== false);
    const roots = tasks.filter(t => t.level === 1);
    const wp = WBSEngine.weightedProgress(roots);
    const achv = Metrics.achv(wp.plan, wp.actual, 1);
    const gap = Math.round((wp.actual - wp.plan) * 10) / 10;

    // WBS와 동일한 지연 기준 적용
    const delayed = leaves.filter(t => this._isWbsDelayed(t, refDate)).map(t => {
      const pEndDiff = t.pEnd ? this._diffDays(t.pEnd, refDate) : null;
      const overdueDays = (pEndDiff !== null && pEndDiff < 0) ? Math.abs(pEndDiff) : 0;
      const progGap = Math.round(((parseFloat(t.aProg) || 0) - (parseFloat(t.pProg) || 0)) * 10) / 10;
      return { ...t, overdueDays, progGap };
    }).sort((a, b) => (b.overdueDays - a.overdueDays) || (a.progGap - b.progGap));

    // 마감 임박 = 프로젝트 설정의 임박 일수 (확인 알림과 같은 목록)
    const dueDays = WBSEngine.dueDays(), upcoming = leaves.filter(t => {
      if (!t.pEnd || (parseFloat(t.aProg) || 0) >= 100) return false;
      const d = this._diffDays(t.pEnd, refDate);
      return d !== null && d >= 0 && d <= dueDays;
    });

    const sysRows = systems.map(sys => {
      const sLeaves = leaves.filter(t => t.system === sys);
      const swp = WBSEngine.sysProgress(sys, tasks);
      const sRate = Metrics.achv(swp.plan, swp.actual, 1), sGap = Math.round((swp.actual - swp.plan) * 10) / 10;
      const sDel = sLeaves.filter(t => this._isWbsDelayed(t, refDate)).length;
      const sDone = sLeaves.filter(t => (parseFloat(t.aProg) || 0) >= 100).length;
      return `<tr>
        <td class="u-tl" data-i18n-skip><b>${esc(this._domOf(sys) || "-")}</b></td>
        <td class="u-tl"><b data-i18n-skip>${esc(sys)}</b></td>
        <td>${sLeaves.length}건 (완료 ${sDone})</td>
        <td>${Metrics.f1(swp.plan)}%</td>
        <td><b>${Metrics.f1(swp.actual)}%</b></td>
        <td class="${sGap < 0 && -sGap >= WBSEngine.delayGap() ? "u-c-danger u-bold" : (sGap >= 0 ? "u-c-success u-bold" : "")}">${sGap > 0 ? "+" : ""}${Metrics.f1(sGap)}%p</td>
        <td><b>${Metrics.rateText(sRate)}</b></td>
        <td>${sDel ? `<b class="u-c-danger">${sDel}건</b>` : "0건"}</td>
      </tr>`;
    }).join("");

    // 담당 서브시스템만 보는 사용자: 아래 숫자는 담당 기준, 맨 위에 프로젝트 전체 공정률 한 줄 (서버 요약)
    const tot = Permission.seesAll() ? null : WBSEngine.projectTotals();
    const pmoOut = WBSEngine.leftOut(roots.map(t => t.system)).length > 0;
    const bl = Baseline.summary(wbsData, projectConfig);   // 기준선 대비 (고객 · PMO 보고 숫자) — 기준선을 확정한 뒤에만
    root.innerHTML = `
      ${bl.has && bl.plan !== null ? `<div class="pv2-scope-note">📐 <span>${esc(BaselineUI.progText(bl))}</span> <span class="u-c-muted">${esc(I18N.tf("(현재 계획 기준 {p}%)", { p: Metrics.f1(bl.curPlan) }))}</span></div>` : ""}
      ${tot ? `<div class="pv2-scope-note"><span>${esc(I18N.tf("프로젝트 전체 공정률: 계획 {p}% · 실적 {a}%", { p: Metrics.f1(tot.plan), a: Metrics.f1(tot.actual) }))}</span> <span class="u-c-muted">${esc(I18N.t("(아래는 담당 서브시스템 기준)"))}</span></div>` : ""}
      ${this._heroBannerHtml(wp, achv, gap, refDate, pmoOut)}
      ${this._filterBarHtml("prog", f, `<div class="filter-item u-ml-auto"><span class="list-summary">기준일 ${esc(refDate)} · 최하위 Task ${leaves.length}건 · 지연 ${delayed.length}건</span></div>`)}

      ${this._lineBanner([
        { label: "지연 Task", n: delayed.length, bad: delayed.length, tab: "tab-wbs" },
        { label: I18N.tf("{n}일 안 종료 예정 Task", { n: dueDays }), n: upcoming.length, tab: "tab-wbs" }
      ])}

      <div class="card u-mb-12">
        <div class="card-title u-flex u-jc-between u-ai-center">
          <span>📈 공정 S-커브 (계획 vs 실적 추이)</span>
          <span class="u-fs-xs u-c-muted"><span>조회 범위:</span> ${whole ? "<span>프로젝트 전체</span>" : `<span data-i18n-skip>${esc(f.system !== "ALL" ? f.system : f.domain !== "ALL" ? f.domain : ScopePick.label())}</span>`}</span>
        </div>
        <div class="sd-chart-box">
          <canvas class="sd-chart-canvas" id="scurveV2Canvas"></canvas>
        </div>
      </div>

      <div class="card u-mb-12">
        <div class="card-title"><span>🏢 서브시스템별 WBS 공정 현황</span></div>
        <div class="table-container">
          <table class="matrix-table">
            <thead>
              <tr><th>도메인</th><th>서브시스템</th><th>Leaf Task</th><th>계획 진척</th><th>실적 진척</th><th>편차</th><th>달성률</th><th>지연 Task</th></tr>
            </thead>
            <tbody>${sysRows || `<tr><td colspan="8" class="u-tc u-c-muted u-p-15">조회할 서브시스템이 없습니다.</td></tr>`}</tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-title u-flex u-jc-between u-ai-center">
          <span>🚨 기준일(${esc(refDate)}) 기준 WBS 지연 Task 목록 (${delayed.length}건)</span>
          <span class="u-fs-xs u-c-muted">행을 클릭하면 WBS 화면의 해당 작업으로 이동합니다</span>
        </div>
        <div class="table-container">
          <table class="matrix-table">
            <thead>
              <tr><th class="lw-95">서브시스템</th><th class="lw-100">WBS ID</th><th>Task 명</th><th class="lw-95">담당자</th><th class="lw-100">계획 종료일</th><th class="lw-125">지연 사유</th><th class="lw-95">계획 / 실적</th></tr>
            </thead>
            <tbody id="v2DelayTaskBody"></tbody>
          </table>
        </div>
      </div>
    `;
    // 목록 공통 엔진 (줄이 많으면 보이는 부분만 · 찾기)
    if (document.getElementById("v2DelayTaskBody")) VList.render("v2DelayTaskBody", delayed, { key: t => t.id, row: t => `<tr class="u-pointer" data-v2-act="go-tab" data-v2-tab="tab-wbs" data-v2-key="${esc(t.id)}">
                    <td data-i18n-skip><b>${esc(t.system || "-")}</b></td>
                    <td><code>${esc(t.id || "-")}</code></td>
                    <td class="u-tl" data-i18n-skip>${esc(t.name || "-")}</td>
                    <td data-i18n-skip>${esc(Who.name(t.owner) || "-")}</td>
                    <td>${esc(t.pEnd || "-")}</td>
                    <td><span class="ai-due is-late">${t.overdueDays > 0 ? `D+${t.overdueDays} 종료초과` : `진척 ${Metrics.f1(t.progGap)}%p 지연`}</span></td>
                    <td>${Metrics.f1(t.pProg)}% / <b>${Metrics.f1(t.aProg)}%</b></td>
                  </tr>`,
      empty: `<tr><td colspan="7" class="u-tc u-c-muted u-p-20">✅ 기준일 기준 지연된 WBS Task가 없습니다.</td></tr>` });

    if (DashboardChart.renderSCurve) {
      setTimeout(() => {
        const scSys = (f.system !== "ALL") ? f.system : "ALL";
        const scData = whole ? wbsData : tasks;
        try {
          DashboardChart.renderSCurve("scurveV2Canvas", scData, refDate, WeekFmt.wsd(), scSys);
        } catch (e) { console.warn("[simple-dashboard-v2]", e); }
      }, 40);
    }
  },

  // ===========================================================================
  // 탭 2: 통합 현황 · 지연 점검 (tab-ops-v2)
  // ===========================================================================
  _collectOpsData(filter) {
    const refDate = this._refDate();
    const systems = this._scopedSystems(filter);
    const whole = filter.domain === "ALL" && filter.system === "ALL" && Scope.isAll();
    const inScope = sys => whole || !sys || sys === "ALL" || sys === "공통" || systems.includes(sys);

    const reqs = (Array.isArray(reqMasterData) ? reqMasterData : [])
      .filter(r => r && !Metrics.isDel(r) && inScope(r.system));
    const reqDone = reqs.filter(r => Metrics.isDone(r)).length;
    const reqOpen = reqs.length - reqDone;
    const wbsAll = (Array.isArray(wbsData) ? wbsData : []);
    // 지연에서 보류는 뺌 — 요구사항 · VOC · 결함 모두 (목록의 「지연」 단추 · 단계별 진척 · 보고서와 같음, Metrics.vocLate)
    const reqDelayed = reqs.filter(r => {
      if (Metrics.isDone(r) || Metrics.isHold(r)) return false;
      const linked = wbsAll.filter(t => t && t.isLeaf !== false && t.reqId === r.id);
      return linked.some(t => Metrics.reqLateTask(t, refDate));
    });

    const vocs = (Array.isArray(vocData) ? vocData : [])
      .filter(v => v && !Metrics.isDel(v) && inScope(v.system));
    const vocDone = vocs.filter(v => Metrics.isDone(v)).length;
    const vocOpen = vocs.length - vocDone;
    const vocDelayed = vocs.filter(v => Metrics.vocLate(v, refDate));

    // 테스트 결함은 기준일까지 접수된 것 (단계별 진척 · 보고서와 같은 집계)
    const ds = Metrics.defectStats((defectData || []).filter(d => d && inScope(d.system)), refDate), defs = ds.list;
    const defDone = ds.closed, defOpen = ds.open, defSevere = ds.severeOpen;
    const defDelayed = defs.filter(d => Metrics.vocLate(d, refDate));

    const acts = SimpleEnhancements.collectAllActions().filter(a => inScope(a.system));
    const actDone = acts.filter(a => a.done).length;
    const actOpen = acts.length - actDone;
    const actDelayed = acts.filter(a => !a.done && a.dueDate && a.dueDate < refDate);

    const delayItems = [];
    reqDelayed.forEach(r => {
      const linked = wbsAll.filter(t => t && t.isLeaf !== false && t.reqId === r.id && Metrics.reqLateTask(t, refDate));
      const earliest = linked.map(t => t.pEnd).filter(Boolean).sort()[0] || "";
      const diff = earliest ? this._diffDays(earliest, refDate) : null;
      delayItems.push({
        kind: "요구사항", tab: "tab-req", id: r.id, system: this._sysName(r.system),
        title: r.name || r.id, who: "-", dueDate: earliest || "-",
        delayDays: (diff !== null && diff < 0) ? Math.abs(diff) : 0,
        delayLabel: (diff !== null && diff < 0) ? `D+${Math.abs(diff)} 지연` : "연계 WBS 지연",
        judge: r.origin === "추가" ? "추가" : "초기", status: r.status || "진행전"
      });
    });
    vocDelayed.forEach(v => {
      const dd = Math.abs(this._diffDays(v.dueDate, refDate) || 0);
      delayItems.push({
        kind: "VOC", tab: "tab-voc", id: v.id, system: this._sysName(v.system),
        title: v.title || v.id, who: Who.name(v.requester) || "-", dueDate: v.dueDate,
        delayDays: dd, delayLabel: `D+${dd} 지연`,
        judge: (Metrics.judgeOf ? Metrics.judgeOf(v) : (v.judge || "미판정")),
        status: v.status || "진행전"
      });
    });
    defDelayed.forEach(d => {
      const due = d.dueDate || "";
      const dd = Math.abs(this._diffDays(due, refDate) || 0);
      delayItems.push({
        kind: "결함", tab: "tab-defects", id: d.id, system: this._sysName(d.system),
        title: d.title || d.id, who: Who.name(d.requester) || "-", dueDate: due,
        delayDays: dd, delayLabel: `D+${dd} 지연`,
        judge: (Metrics.defectJudgeOf ? Metrics.defectJudgeOf(d) : (d.judge || "미판정")),
        status: (DefectList._getDefectStatus(d))
      });
    });
    actDelayed.forEach(a => {
      const dd = Math.abs(this._diffDays(a.dueDate, refDate) || 0);
      delayItems.push({
        kind: "Action Item", tab: "tab-meeting", key: MeetingManager.actionKey(a.raw), id: a.raw.id || a.meetingDate || "-", system: this._sysName(a.system),
        title: `${a.title} (${a.meetingTitle})`, who: Who.name(a.owner) || "-", dueDate: a.dueDate,
        delayDays: dd, delayLabel: `D+${dd} 지연`,
        judge: "회의후속", status: "미결"
      });
    });
    delayItems.sort((a, b) => b.delayDays - a.delayDays);

    return { refDate, systems, reqs, reqDone, reqOpen, reqDelayed, vocs, vocDone, vocOpen, vocDelayed, defs, defDone, defOpen, defSevere, defDelayed, acts, actDone, actOpen, actDelayed, delayItems };
  },

  // 지연 · 미결 현황 카드 (구분 단추 · 표 — 외부 의존 · 선행 Task 는 DepStatus 의 표)
  _opsTrackerHtml(f, d, dc) {
    const esc = this._esc.bind(this), openTracker = !!this._opsSecOpen.tracker;
    const chipCls = (k, bad) => `filter-chip${bad ? " bad" : ""}${f.kind === k ? " active" : ""}`;
    const trackerBrief = d.delayItems.length
      ? `<span class="wr-brief-warn">지연 ${d.delayItems.length}건</span> · REQ ${d.reqDelayed.length} · VOC ${d.vocDelayed.length} · 결함 ${d.defDelayed.length} · AI ${d.actDelayed.length}`
      : "지연 0건";
    return `
      <div class="card u-mb-12 wr-sec-card${openTracker ? "" : " is-collapsed"}" data-ops-sec="tracker">
        <div class="card-title wr-sec-head u-flex u-jc-between u-ai-center u-wrap u-gap-8">
          <button type="button" class="wr-sec-toggle" data-v2-act="ops-sec-toggle" data-v2-sec="tracker" aria-expanded="${openTracker ? "true" : "false"}">
            <span class="wr-sec-chev">▾</span>
            <span class="wr-sec-title">🚨 지연 · 미결 현황 (기준일 ${esc(d.refDate)})</span>
            <span class="wr-sec-brief">${trackerBrief}</span>
          </button>
          <span class="filter-chips" role="group">
            <button type="button" class="${chipCls("ALL", d.delayItems.length > 0)}" data-v2-act="ops-kind" data-v2-val="ALL">전체 지연 <b>${d.delayItems.length}</b></button>
            <button type="button" class="${chipCls("요구사항", d.reqDelayed.length > 0)}" data-v2-act="ops-kind" data-v2-val="요구사항">요구사항 <b>${d.reqDelayed.length}</b></button>
            <button type="button" class="${chipCls("VOC", d.vocDelayed.length > 0)}" data-v2-act="ops-kind" data-v2-val="VOC">VOC <b>${d.vocDelayed.length}</b></button>
            <button type="button" class="${chipCls("결함", d.defDelayed.length > 0)}" data-v2-act="ops-kind" data-v2-val="결함">결함 <b>${d.defDelayed.length}</b></button>
            <button type="button" class="${chipCls("Action Item", d.actDelayed.length > 0)}" data-v2-act="ops-kind" data-v2-val="Action Item">Action Item <b>${d.actDelayed.length}</b></button>
            <button type="button" class="${chipCls("외부 의존", dc.stats.late > 0)}" data-v2-act="ops-kind" data-v2-val="외부 의존">외부 의존 <b>${dc.open.length}</b></button>
            <button type="button" class="${chipCls("선행 Task", dc.predStats.delayed > 0)}" data-v2-act="ops-kind" data-v2-val="선행 Task">선행 Task <b>${dc.predStats.rows}</b></button>
          </span>
        </div>
        <div class="wr-sec-body">
          ${f.kind === "외부 의존" ? DepStatus.depBodyHtml(dc) : f.kind === "선행 Task" ? DepStatus.predBodyHtml(dc) : `
          <div class="table-container">
            <table class="matrix-table">
              <thead>
                <tr><th class="lw-95">구분</th><th class="lw-95">서브시스템</th><th class="lw-110">ID</th><th>내용</th><th class="lw-85">요청/담당</th><th class="lw-100">목표/기한일</th><th class="lw-110">지연</th><th class="lw-90">판정</th><th class="lw-75">상태</th></tr>
              </thead>
              <tbody id="v2DelayAllBody"></tbody>
            </table>
          </div>`}
        </div>
      </div>`;
  },

  // 서브시스템별 요구사항 · VOC · 결함 · Action Item 요약 카드
  _opsSubsysHtml(d) {
    const esc = this._esc.bind(this), openSubsys = !!this._opsSecOpen.subsys;
    const pct = (a, b) => Metrics.f1(Metrics.pct(a, b));
    let subsysDelayTotal = 0;
    // 서브시스템 없이 등록한 것(회의 공통 Action Item …)은 「공통」 한 줄로 — 줄의 합 = 위의 통합 지연
    const all = getAllSubsystemNames(), rest = [d.reqs, d.vocs, d.defs, d.acts].some(l => l.some(x => !all.includes(x.system)));
    const sysRows = d.systems.concat(rest ? [null] : []).map(name => {
      const of = l => l.filter(x => name === null ? !all.includes(x.system) : x.system === name), sys = name === null ? I18N.t("공통") : name;
      const sr = of(d.reqs), srDel = of(d.reqDelayed).length;
      const srDone = sr.filter(x => Metrics.isDone(x)).length;
      const sv = of(d.vocs);
      const svOpen = sv.filter(x => !Metrics.isDone(x)).length;
      const svDel = of(d.vocDelayed).length;
      const sd = of(d.defs);
      const sdOpen = sd.filter(x => !Metrics.isDone((DefectList._getDefectStatus(x)))).length;
      const sdSev = sd.filter(x => !Metrics.isDone((DefectList._getDefectStatus(x))) && (Metrics.defectJudgeOf(x) === "결함(심각)")).length;
      const sdDel = of(d.defDelayed).length;
      const sa = of(d.acts);
      const saOpen = sa.filter(x => !x.done).length;
      const saDel = of(d.actDelayed).length;
      const totDel = srDel + svDel + sdDel + saDel;
      subsysDelayTotal += totDel;
      return `<tr>
        <td class="u-tl"><b data-i18n-skip>${esc(sys)}</b></td>
        <td>${srDone}/${sr.length} (${pct(srDone, sr.length)}%)${srDel ? ` · <b class="u-c-danger">지연 ${srDel}</b>` : ""}</td>
        <td>미결 ${svOpen}/${sv.length}${svDel ? ` · <b class="u-c-danger">지연 ${svDel}</b>` : ""}</td>
        <td>미결 ${sdOpen}/${sd.length}${sdSev ? ` · <b class="u-c-danger">심각 ${sdSev}</b>` : ""}${sdDel ? ` · <b class="u-c-danger">지연 ${sdDel}</b>` : ""}</td>
        <td>미결 ${saOpen}/${sa.length}${saDel ? ` · <b class="u-c-danger">지연 ${saDel}</b>` : ""}</td>
        <td>${totDel ? `<b class="u-c-danger">${totDel}건</b>` : "0건"}</td>
      </tr>`;
    }).join("");
    const subsysBrief = `${d.systems.length}개 서브시스템 · 지연 합계 ${subsysDelayTotal ? `<span class="wr-brief-warn">${subsysDelayTotal}건</span>` : "0건"}`;
    return `
      <div class="card u-mt-12 wr-sec-card${openSubsys ? "" : " is-collapsed"}" data-ops-sec="subsys">
        <div class="card-title wr-sec-head">
          <button type="button" class="wr-sec-toggle" data-v2-act="ops-sec-toggle" data-v2-sec="subsys" aria-expanded="${openSubsys ? "true" : "false"}">
            <span class="wr-sec-chev">▾</span>
            <span class="wr-sec-title">📊 서브시스템별 4대 영역 통합 현황 요약</span>
            <span class="wr-sec-brief">${subsysBrief}</span>
          </button>
        </div>
        <div class="wr-sec-body">
          <div class="table-container">
            <table class="matrix-table">
              <thead>
                <tr><th>서브시스템</th><th>요구사항 (완료/전체 · 지연)</th><th>VOC (미결/전체 · 지연)</th><th>테스트 결함 (미결/전체 · 심각 · 지연)</th><th>회의 Action Item (미결/전체 · 지연)</th><th>합계 지연</th></tr>
              </thead>
              <tbody>${sysRows || `<tr><td colspan="6" class="u-tc u-c-muted u-p-15">조회할 서브시스템이 없습니다.</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>`;
  },

  // 패치 카드 (금주 진행 · 이후 계획) — systems: 고른 도메인 · 서브시스템 (null = 전체)
  _opsPatchHtml(systems) {
    const esc = this._esc.bind(this), openPatch = !!this._opsSecOpen.patch;
    const wk = PatchList.forWeek(null, null, systems);
    const rowFn = arr => arr.length
      ? arr.map(r => `<tr><td class="u-tc">${esc(r.patchDate || "-")}</td><td class="u-tc"><b data-i18n-skip>${esc(r.system || "-")}</b></td><td class="u-tl" data-i18n-skip>${esc(r.title || "-")}</td><td class="u-tc">${esc(PatchList.formatTargets(r.targets))}</td><td class="u-tc">${esc(r.status || "진행전")}</td></tr>`).join("")
      : `<tr><td colspan="5" class="u-tc u-c-muted u-p-12">해당 패치 항목이 없습니다.</td></tr>`;
    return `
      <div class="card u-mt-12 wr-sec-card${openPatch ? "" : " is-collapsed"}" data-ops-sec="patch">
        <div class="card-title wr-sec-head">
          <button type="button" class="wr-sec-toggle" data-v2-act="ops-sec-toggle" data-v2-sec="patch" aria-expanded="${openPatch ? "true" : "false"}">
            <span class="wr-sec-chev">▾</span>
            <span class="wr-sec-title">🚀 패치 현황</span>
            <span class="wr-sec-brief">금주 ${wk.current.length}건 · 이후 계획 ${wk.planned.length}건</span>
          </button>
          <button type="button" class="btn btn-sm" data-btn="nav" data-click="GShell.go" data-click-args='["tab-patch"]'>패치 목록 열기 →</button>
        </div>
        <div class="wr-sec-body">
          <div class="patch-dash-stack">
            <div>
              <div class="u-fs-sm u-bold u-mb-6">📅 금주 진행 패치 (${esc(wk.range.start)} ~ ${esc(wk.range.end)})</div>
              <div class="u-ox-hidden table-container"><table class="matrix-table patch-dash-tbl"><thead><tr><th class="lw-96">일자</th><th class="lw-92">서브시스템</th><th>패치내용</th><th class="lw-155">패치대상</th><th class="lw-76">상태</th></tr></thead><tbody>${rowFn(wk.current)}</tbody></table></div>
            </div>
            <div class="u-mt-10">
              <div class="u-fs-sm u-bold u-mb-6">🗓️ 이후 패치 계획</div>
              <div class="u-ox-hidden table-container"><table class="matrix-table patch-dash-tbl"><thead><tr><th class="lw-96">일자</th><th class="lw-92">서브시스템</th><th>패치내용</th><th class="lw-155">패치대상</th><th class="lw-76">상태</th></tr></thead><tbody>${rowFn(wk.planned)}</tbody></table></div>
            </div>
          </div>
        </div>
      </div>`;
  },

  renderOps() {
    this._bind();
    const root = document.getElementById("opsV2Root");
    if (!root) return;
    const f = this._opsFilter;
    const d = this._collectOpsData(f);
    const esc = this._esc.bind(this);
    const allOpsOpen = ["tracker", "subsys", "patch"].every(k => this._opsSecOpen[k]);
    // 외부 의존 · 선행 Task · 리스크 · 패치도 도메인 · 서브시스템 필터를 그대로
    const systems = f.domain === "ALL" && f.system === "ALL" && Scope.isAll() ? null : d.systems;
    const dc = DepStatus.collect(systems);

    root.innerHTML = `
      ${this._filterBarHtml("ops", f, `
        <div class="filter-item u-ml-auto u-flex u-gap-8 u-ai-center">
          <span class="list-summary">기준일 ${esc(d.refDate)} · 통합 지연 <b class="u-c-danger">${d.delayItems.length}건</b>${Scope.isAll() ? "" : ` · <b title="${esc(ScopePick.label())}">${esc(I18N.tf("선택 {n}개 기준", { n: Scope.list().length }))}</b>`}</span>
          <button type="button" class="btn btn-sm" data-btn="neutral" data-v2-act="ops-sec-all">${allOpsOpen ? "▴ 핵심만 보기" : "▾ 전체 펼침"}</button>
          <button type="button" class="btn btn-sm" data-btn="excel-down" data-v2-act="export-delay-xlsx">📥 지연 통합 엑셀</button>
        </div>
      `)}

      ${this._lineBanner([
        { label: "요구사항 미결", n: d.reqOpen, of: d.reqs.length, bad: d.reqDelayed.length, badLabel: "연계 WBS 지연", kind: "요구사항" },
        { label: "VOC 미결", n: d.vocOpen, of: d.vocs.length, bad: d.vocDelayed.length, badLabel: "목표일 지연", kind: "VOC" },
        { label: "테스트 결함 미결", n: d.defOpen, of: d.defs.length, bad: d.defSevere, badLabel: "심각", kind: "결함" },
        { label: "Action Item 미결", n: d.actOpen, of: d.acts.length, bad: d.actDelayed.length, badLabel: "기한 지연", kind: "Action Item" },
        { label: "외부 의존 미완료", n: dc.stats.open, bad: dc.stats.late, badLabel: "지연", kind: "외부 의존" },
        { label: "선행 영향 Task", n: dc.predStats.tasks, bad: dc.predStats.delayed, badLabel: "선행 지연", kind: "선행 Task" }
      ])}
      ${RiskIssue.cardHtml(systems)}
      ${this._opsTrackerHtml(f, d, dc)}
      ${this._opsSubsysHtml(d)}
      ${this._opsPatchHtml(systems)}
    `;
    const filteredDelays = f.kind === "ALL" ? d.delayItems : d.delayItems.filter(x => x.kind === f.kind);   // 외부 의존 · 선행 Task 는 DepStatus 표
    // 목록 공통 엔진 (줄이 많으면 보이는 부분만 · 찾기)
    if (document.getElementById("v2DelayAllBody")) VList.render("v2DelayAllBody", filteredDelays, { key: x => `${x.kind}:${x.key || x.id}`, row: x => `<tr class="u-pointer" data-v2-act="go-tab" data-v2-tab="${esc(x.tab)}" data-v2-key="${esc(x.key || x.id)}">
                      <td><b>${esc(x.kind)}</b></td>
                      <td data-i18n-skip>${esc(x.system)}</td>
                      <td><code>${esc(x.id)}</code></td>
                      <td class="u-tl" data-i18n-skip>${esc(x.title)}</td>
                      <td data-i18n-skip>${esc(x.who)}</td>
                      <td>${esc(x.dueDate)}</td>
                      <td><span class="ai-due is-late">${esc(x.delayLabel)}</span></td>
                      <td>${esc(x.judge)}</td>
                      <td>${esc(x.status)}</td>
                    </tr>`,
      empty: `<tr><td colspan="9" class="u-tc u-c-muted u-p-20">✅ 기준일 기준 지연된 항목이 없습니다.</td></tr>` });
    if (ButtonStandard.apply) ButtonStandard.apply(root);
    if (I18N.translateTree) I18N.translateTree(root);
  },

  exportDelayExcel() {
    const d = this._collectOpsData(this._opsFilter);
    const san = v => ExcelSync.sanitizeFormulaInjection(v);
    const header = ["구분", "서브시스템", "ID", "내용", "요청/담당자", "완료 예정일", "지연", "판정", "상태"];
    const colWidths = [14, 14, 14, 42, 14, 14, 15, 14, 12];
    const sheetRows = [{ cells: header, styleId: 1, height: 24 }];
    d.delayItems.forEach(x => {
      sheetRows.push({
        cells: [san(x.kind), san(x.system), san(x.id), san(x.title), san(x.who), san(x.dueDate), san(x.delayLabel), san(x.judge), san(x.status)],
        styleId: 2,
        height: 20
      });
    });
    const blob = ExcelSync._buildXlsxBlob([{ name: "기준일지연통합", colWidths, rows: sheetRows }]);
    const fname = ExcelSync.reportName("기준일지연통합", [], "xlsx");
    ExcelSync._triggerDownload(blob, fname);
    showToast(`기준일(${d.refDate}) 지연 통합 엑셀(${fname}, ${d.delayItems.length}건)을 내려받았습니다.`);
  }
};
window.SimpleDashboardV2 = SimpleDashboardV2;

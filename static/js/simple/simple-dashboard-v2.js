// =============================================================================
// IOSTAR-PM Simple — 신규 대시보드 비교용 2종 (SimpleDashboardV2)
//  1) tab-progress-v2 : 공정 · WBS 진척 (대표 히어로 배너 + S-커브 + 서브시스템별 공정 + WBS 기준일 지연 목록)
//  2) tab-ops-v2      : 통합 현황 · 지연 점검 (요구사항 · VOC · 결함 · Action Item 통합 KPI + 기준일 지연 트래커 + 서브시스템별 요약)
//  ※ 기존 Summary(tab-home) / Dashboard(tab-dashboard)와 비교할 수 있도록 별도 탭으로 병행 제공
// =============================================================================
var SimpleDashboardV2 = {
  _opsFilter: { domain: "ALL", system: "ALL", kind: "ALL" },
  _opsSecOpen: { tracker: true, dep: true, pred: true, subsys: false, patch: false },
  _opsSecDefaults: { tracker: true, dep: true, pred: true, subsys: false, patch: false },
  _progFilter: { domain: "ALL", system: "ALL" },
  _bound: false,

  _esc(s) {
    return typeof escapeHtml === "function"
      ? escapeHtml(String(s == null ? "" : s))
      : String(s == null ? "" : s).replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  },

  _refDate() {
    return (typeof getGlobalReportDate === "function" ? getGlobalReportDate() : null)
      || (typeof projectConfig !== "undefined" && projectConfig.reportDate)
      || DayUtil.today();
  },

  _diffDays(targetDate, refDate) {
    if (!targetDate) return null;
    const t0 = new Date(String(refDate).slice(0, 10) + "T00:00:00");
    const t1 = new Date(String(targetDate).slice(0, 10) + "T00:00:00");
    if (isNaN(t0.getTime()) || isNaN(t1.getTime())) return null;
    return Math.round((t1 - t0) / 86400000);
  },

  _domOf(sys) {
    return (typeof WBSEngine !== "undefined" && WBSEngine.getSubsystemDomain) ? WBSEngine.getSubsystemDomain(sys) : "";
  },

  // WBS 화면(wbs-engine.js / wbs-table.js)과 100% 동일한 지연 판정 기준
  _isWbsDelayed(t, refDate) {
    if (!t) return false;
    if (t.status === "지연") return true;
    const p = parseFloat(t.pProg) || 0;
    const a = parseFloat(t.aProg) || 0;
    if (a >= 100) return false;
    if (t.pEnd && t.pEnd < refDate) return true;
    if (p > 0 && a < p) return true;
    return false;
  },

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
        if (typeof GShell !== "undefined") {
          if (key && typeof GShell.reveal === "function") GShell.reveal(tab, key);
          else GShell.go(tab);
        }
      } else if (act === "ops-kind") {
        this._opsFilter.kind = btn.getAttribute("data-v2-val") || "ALL";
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
      if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(allBtn);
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

  _scopedSystems(filter) {
    const allSys = (typeof getAllSubsystemNames === "function" ? getAllSubsystemNames() : []);
    return allSys.filter(s => {
      if (filter.domain !== "ALL" && this._domOf(s) !== filter.domain) return false;
      if (filter.system !== "ALL" && s !== filter.system) return false;
      return true;
    });
  },

  _filterBarHtml(prefix, filter, extraRightHtml) {
    const domains = (typeof projectConfig !== "undefined" && Array.isArray(projectConfig.domains)) ? projectConfig.domains : [];
    const allSys = (typeof getAllSubsystemNames === "function" ? getAllSubsystemNames() : []);
    const sysOpts = filter.domain === "ALL" ? allSys : allSys.filter(s => this._domOf(s) === filter.domain);
    const esc = this._esc.bind(this);
    return `
      <div class="filter-toolbar u-mb-12">
        ${domains.length ? `<div class="filter-item">
          <label class="u-bold">🗂️ 도메인:</label>
          <select data-v2-${prefix}-filter="domain">
            <option value="ALL">전체 도메인</option>
            ${domains.map(d => `<option value="${esc(d)}"${filter.domain === d ? " selected" : ""}>${esc(d)}</option>`).join("")}
          </select>
        </div>` : ""}
        <div class="filter-item">
          <label class="u-bold">🏢 서브시스템:</label>
          <select data-v2-${prefix}-filter="system">
            <option value="ALL">전체 서브시스템 (${sysOpts.length})</option>
            ${sysOpts.map(s => `<option value="${esc(s)}"${filter.system === s ? " selected" : ""}>${esc(s)}</option>`).join("")}
          </select>
        </div>
        ${extraRightHtml || ""}
      </div>`;
  },

  _heroBannerHtml(wp, achv, gap, refDate) {
    const esc = this._esc.bind(this);
    const projName = (typeof projectConfig !== "undefined" && projectConfig.projectName) || "프로젝트";
    const dayTxt = (typeof WBSEngine !== "undefined" && WBSEngine.getDayOfWeekText) ? WBSEngine.getDayOfWeekText(refDate) : "";
    const wkLabel = (typeof WeekFmt !== "undefined" && WeekFmt.full) ? WeekFmt.full(refDate)
      : ((document.getElementById("globalReportWeek")?.textContent || "").trim() || "-");
    const pmUser = (typeof projectUsers !== "undefined" && Array.isArray(projectUsers))
      ? projectUsers.find(u => u && (u.role === "PM" || (u.projectRoles && u.projectRoles[ProjectContext?.current]?.role === "PM")))
      : null;
    const pmName = (pmUser && pmUser.name) || (typeof projectConfig !== "undefined" && projectConfig.pmName) || "-";
    const level = achv >= 90 ? "ok" : (achv >= 80 ? "warn" : "bad");
    const statusLabel = level === "ok" ? "🟢 정상 공정 궤도" : (level === "warn" ? "🟡 공정 주의 관찰" : "🔴 공정 지연 경보");
    const gapText = gap >= 0 ? `+${Math.round(gap)}%p (계획 이상 추진)` : `${Math.round(gap)}%p (계획 대비 지연)`;

    return `
      <div class="card hero-banner u-mb-12">
        <div class="hero-row">
          <div class="hero-main">
            <span class="hero-status" data-level="${level}">${statusLabel}</span>
            <h2 class="hero-title">${esc(projName)}</h2>
            <div class="hero-meta">공정 기준일: <b>${esc(refDate)}${dayTxt ? ` (${dayTxt})` : ""}</b> | 대상: <b>${esc(wkLabel)}</b> | 총괄 PM: <b>${esc(pmName)}</b></div>
          </div>
          <div class="hero-kpi">
            <div class="hero-rate-box">
              <div class="hero-kpi-label">계획 대비 달성률 <span class="w-note">(서브시스템 가중치 반영)</span></div>
              <div class="hero-rate">${achv}%</div>
              <div class="hero-gap" data-level="${level}">공정 GAP: ${gapText}</div>
            </div>
            <div class="hero-pills">
              <div class="hero-pill">목표 계획: <b>${Math.round(wp.plan)}%</b></div>
              <div class="hero-pill">누적 실적: <b>${Math.round(wp.actual)}%</b></div>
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
    const whole = (f.domain === "ALL" && f.system === "ALL");
    const inScope = sys => whole || systems.includes(sys);
    const esc = this._esc.bind(this);

    const tasks = (typeof wbsData !== "undefined" && Array.isArray(wbsData) ? wbsData : []).filter(t => t && inScope(t.system));
    const leaves = tasks.filter(t => t.isLeaf !== false);
    const roots = tasks.filter(t => t.level === 1);
    const wp = (roots.length && typeof WBSEngine !== "undefined" && WBSEngine.weightedProgress)
      ? WBSEngine.weightedProgress(roots)
      : {
          plan: leaves.length ? Math.round(leaves.reduce((s, t) => s + (parseFloat(t.pProg) || 0), 0) / leaves.length * 10) / 10 : 0,
          actual: leaves.length ? Math.round(leaves.reduce((s, t) => s + (parseFloat(t.aProg) || 0), 0) / leaves.length * 10) / 10 : 0
        };
    const achv = (typeof Metrics !== "undefined" && Metrics.achv) ? Metrics.achv(wp.plan, wp.actual, 1) : (wp.plan > 0 ? Math.round((wp.actual / wp.plan) * 1000) / 10 : 100);
    const gap = Math.round((wp.actual - wp.plan) * 10) / 10;

    // WBS와 동일한 지연 기준 적용
    const delayed = leaves.filter(t => this._isWbsDelayed(t, refDate)).map(t => {
      const pEndDiff = t.pEnd ? this._diffDays(t.pEnd, refDate) : null;
      const overdueDays = (pEndDiff !== null && pEndDiff < 0) ? Math.abs(pEndDiff) : 0;
      const progGap = Math.round(((parseFloat(t.aProg) || 0) - (parseFloat(t.pProg) || 0)) * 10) / 10;
      return { ...t, overdueDays, progGap };
    }).sort((a, b) => (b.overdueDays - a.overdueDays) || (a.progGap - b.progGap));

    const upcoming = leaves.filter(t => {
      if (!t.pEnd || (parseFloat(t.aProg) || 0) >= 100) return false;
      const d = this._diffDays(t.pEnd, refDate);
      return d !== null && d >= 0 && d <= 7;
    });

    const sysRows = systems.map(sys => {
      const sRoots = tasks.filter(t => t.system === sys && t.level === 1);
      const sLeaves = leaves.filter(t => t.system === sys);
      const swp = (sRoots.length && typeof WBSEngine !== "undefined" && WBSEngine.weightedProgress)
        ? WBSEngine.weightedProgress(sRoots)
        : {
            plan: sLeaves.length ? Math.round(sLeaves.reduce((a, t) => a + (parseFloat(t.pProg) || 0), 0) / sLeaves.length * 10) / 10 : 0,
            actual: sLeaves.length ? Math.round(sLeaves.reduce((a, t) => a + (parseFloat(t.aProg) || 0), 0) / sLeaves.length * 10) / 10 : 0
          };
      const sRate = (typeof Metrics !== "undefined" && Metrics.achv) ? Metrics.achv(swp.plan, swp.actual, 1) : 100;
      const sGap = Math.round((swp.actual - swp.plan) * 10) / 10;
      const sDel = sLeaves.filter(t => this._isWbsDelayed(t, refDate)).length;
      const sDone = sLeaves.filter(t => (parseFloat(t.aProg) || 0) >= 100).length;
      return `<tr>
        <td class="u-tl"><b>${esc(this._domOf(sys) || "-")}</b></td>
        <td class="u-tl"><b>${esc(sys)}</b></td>
        <td>${sLeaves.length}건 (완료 ${sDone})</td>
        <td>${swp.plan.toFixed(1)}%</td>
        <td><b>${swp.actual.toFixed(1)}%</b></td>
        <td class="${sGap < -5 ? "u-c-danger u-bold" : (sGap >= 0 ? "u-c-success u-bold" : "")}">${sGap >= 0 ? "+" : ""}${sGap.toFixed(1)}%p</td>
        <td><b>${sRate}%</b></td>
        <td>${sDel ? `<b class="u-c-danger">${sDel}건</b>` : "0건"}</td>
      </tr>`;
    }).join("");

    // 담당 서브시스템만 보는 사용자: 아래 숫자는 담당 기준, 맨 위에 프로젝트 전체 공정률 한 줄 (서버 요약)
    const tot = Permission.seesAll() ? null : WBSEngine.projectTotals();
    const bl = Baseline.summary(wbsData, projectConfig);   // 기준선 대비 (고객 · PMO 보고 숫자) — 기준선을 확정한 뒤에만
    root.innerHTML = `
      ${bl.has && bl.plan !== null ? `<div class="pv2-scope-note">📐 <span>${esc(BaselineUI.progText(bl))}</span> <span class="u-c-muted">${esc(I18N.tf("(현재 계획 기준 {p}%)", { p: bl.curPlan }))}</span></div>` : ""}
      ${tot ? `<div class="pv2-scope-note"><span>${esc(I18N.tf("프로젝트 전체 공정률: 계획 {p}% · 실적 {a}%", { p: tot.plan, a: tot.actual }))}</span> <span class="u-c-muted">${esc(I18N.t("(아래는 담당 서브시스템 기준)"))}</span></div>` : ""}
      ${this._heroBannerHtml(wp, achv, gap, refDate)}
      ${this._filterBarHtml("prog", f, `<div class="filter-item u-ml-auto"><span class="list-summary">기준일 ${esc(refDate)} · 최하위 Task ${leaves.length}건 · 지연 ${delayed.length}건</span></div>`)}

      <div class="ops-kpi-grid u-mb-12">
        <div class="kpi-card kpi-tone-info">
          <div class="kpi-title">종합 계획 진척</div>
          <div class="kpi-value">${wp.plan.toFixed(1)}%</div>
          <div class="kpi-sub">기준일(${esc(refDate)}) 목표</div>
        </div>
        <div class="kpi-card ${achv >= 95 ? "kpi-tone-ok" : (achv >= 85 ? "kpi-tone-warn" : "kpi-tone-bad")}">
          <div class="kpi-title">종합 실적 진척 (달성률 ${achv}%)</div>
          <div class="kpi-value">${wp.actual.toFixed(1)}%</div>
          <div class="kpi-sub">계획 대비 편차 <b>${gap >= 0 ? "+" : ""}${gap.toFixed(1)}%p</b></div>
        </div>
        <div class="kpi-card ${delayed.length > 0 ? "kpi-tone-bad" : "kpi-tone-ok"}">
          <div class="kpi-title">기준일 WBS 지연 Task</div>
          <div class="kpi-value">${delayed.length}건</div>
          <div class="kpi-sub">WBS 기준 지연(계획 대비 미달 · 종료 초과)</div>
        </div>
        <div class="kpi-card kpi-tone-warn">
          <div class="kpi-title">완료 임박 Task (D-7)</div>
          <div class="kpi-value">${upcoming.length}건</div>
          <div class="kpi-sub">기준일로부터 7일 이내 종료 예정</div>
        </div>
      </div>

      <div class="card u-mb-12">
        <div class="card-title u-flex u-jc-between u-ai-center">
          <span>📈 공정 S-커브 (계획 vs 실적 추이)</span>
          <span class="u-fs-xs u-c-muted">조회 범위: ${whole ? "프로젝트 전체" : esc(f.system !== "ALL" ? f.system : f.domain)}</span>
        </div>
        <div style="width:100%;height:260px;position:relative;">
          <canvas id="scurveV2Canvas" style="width:100%;height:260px;display:block;"></canvas>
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
              <tr><th style="width:95px;">서브시스템</th><th style="width:100px;">WBS ID</th><th>Task 명</th><th style="width:95px;">담당자</th><th style="width:100px;">계획 종료일</th><th style="width:125px;">지연 사유</th><th style="width:95px;">계획 / 실적</th></tr>
            </thead>
            <tbody>
              ${delayed.length === 0
                ? `<tr><td colspan="7" class="u-tc u-c-muted u-p-20">✅ 기준일 기준 지연된 WBS Task가 없습니다.</td></tr>`
                : delayed.slice(0, 40).map(t => `<tr class="u-pointer" data-v2-act="go-tab" data-v2-tab="tab-wbs" data-v2-key="${esc(t.name || t.id)}">
                    <td><b>${esc(t.system || "-")}</b></td>
                    <td><code>${esc(t.id || "-")}</code></td>
                    <td class="u-tl">${esc(t.name || "-")}</td>
                    <td>${esc(t.owner || "-")}</td>
                    <td>${esc(t.pEnd || "-")}</td>
                    <td><span class="ai-due is-late">${t.overdueDays > 0 ? `D+${t.overdueDays} 종료초과` : `진척 ${t.progGap}%p 지연`}</span></td>
                    <td>${Math.round(parseFloat(t.pProg) || 0)}% / <b>${Math.round(parseFloat(t.aProg) || 0)}%</b></td>
                  </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    if (typeof DashboardChart !== "undefined" && typeof DashboardChart.renderSCurve === "function") {
      setTimeout(() => {
        const scSys = (f.system !== "ALL") ? f.system : "ALL";
        const scData = whole ? wbsData : tasks;
        try {
          DashboardChart.renderSCurve("scurveV2Canvas", scData, refDate, (projectConfig && projectConfig.weekStartDay) || 1, scSys);
        } catch (e) {}
      }, 40);
    }
  },

  // ===========================================================================
  // 탭 2: 통합 현황 · 지연 점검 (tab-ops-v2)
  // ===========================================================================
  _collectOpsData(filter) {
    const refDate = this._refDate();
    const systems = this._scopedSystems(filter);
    const whole = (filter.domain === "ALL" && filter.system === "ALL");
    const inScope = sys => whole || !sys || sys === "ALL" || sys === "공통" || systems.includes(sys);

    const reqs = (typeof reqMasterData !== "undefined" && Array.isArray(reqMasterData) ? reqMasterData : [])
      .filter(r => r && r.status !== "삭제" && inScope(r.system));
    const reqDone = reqs.filter(r => r.status === "완료").length;
    const reqOpen = reqs.length - reqDone;
    const wbsAll = (typeof wbsData !== "undefined" && Array.isArray(wbsData) ? wbsData : []);
    const reqDelayed = reqs.filter(r => {
      if (r.status === "완료") return false;
      const linked = wbsAll.filter(t => t && t.isLeaf !== false && t.reqId === r.id);
      return linked.some(t => this._isWbsDelayed(t, refDate));
    });

    const vocs = (typeof vocData !== "undefined" && Array.isArray(vocData) ? vocData : [])
      .filter(v => v && v.status !== "삭제" && v.category !== "버그" && inScope(v.system));
    const vocDone = vocs.filter(v => v.status === "완료" || v.status === "요구 반영").length;
    const vocOpen = vocs.length - vocDone;
    const vocDelayed = vocs.filter(v => v.status !== "완료" && v.status !== "요구 반영" && v.targetDate && v.targetDate < refDate);

    const defs = (typeof defectData !== "undefined" && Array.isArray(defectData) ? defectData : [])
      .filter(d => {
        if (!d || !inScope(d.system)) return false;
        const st = typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : (d.defectStatus || d.status);
        return st !== "삭제";
      });
    const defDone = defs.filter(d => (typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : (d.defectStatus || d.status)) === "완료").length;
    const defOpen = defs.length - defDone;
    const defSevere = defs.filter(d => {
      const st = typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : (d.defectStatus || d.status);
      const j = typeof Metrics !== "undefined" && Metrics.defectJudgeOf ? Metrics.defectJudgeOf(d) : (d.defectJudge || "미판정");
      return st !== "완료" && j === "결함(심각)";
    }).length;
    const defDelayed = defs.filter(d => {
      const st = typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : (d.defectStatus || d.status);
      const due = d.dueDate || d.targetDate || "";
      return st !== "완료" && due && due < refDate;
    });

    const acts = (typeof SimpleEnhancements !== "undefined" && SimpleEnhancements.collectAllActions ? SimpleEnhancements.collectAllActions() : [])
      .filter(a => a && inScope(a.system));
    const actDone = acts.filter(a => a.done).length;
    const actOpen = acts.length - actDone;
    const actDelayed = acts.filter(a => !a.done && a.due && a.due < refDate);

    const delayItems = [];
    reqDelayed.forEach(r => {
      const linked = wbsAll.filter(t => t && t.isLeaf !== false && t.reqId === r.id && this._isWbsDelayed(t, refDate));
      const earliest = linked.map(t => t.pEnd).filter(Boolean).sort()[0] || "";
      const diff = earliest ? this._diffDays(earliest, refDate) : null;
      delayItems.push({
        kind: "요구사항", tab: "tab-req", id: r.id, system: r.system || "-",
        title: r.name || r.id, who: "-", due: earliest || "-",
        delayDays: (diff !== null && diff < 0) ? Math.abs(diff) : 0,
        delayLabel: (diff !== null && diff < 0) ? `D+${Math.abs(diff)} 지연` : "연계 WBS 지연",
        judge: r.origin === "추가" ? "추가" : "초기", status: r.status || "진행전"
      });
    });
    vocDelayed.forEach(v => {
      const dd = Math.abs(this._diffDays(v.targetDate, refDate) || 0);
      delayItems.push({
        kind: "VOC", tab: "tab-voc", id: v.id, system: v.system || "-",
        title: v.title || v.id, who: v.requester || "-", due: v.targetDate,
        delayDays: dd, delayLabel: `D+${dd} 지연`,
        judge: (typeof Metrics !== "undefined" && Metrics.judgeOf ? Metrics.judgeOf(v) : (v.vocType || "미판정")),
        status: v.status || "진행전"
      });
    });
    defDelayed.forEach(d => {
      const due = d.dueDate || d.targetDate || "";
      const dd = Math.abs(this._diffDays(due, refDate) || 0);
      delayItems.push({
        kind: "결함", tab: "tab-defects", id: d.id, system: d.system || "-",
        title: d.title || d.id, who: d.requester || "-", due,
        delayDays: dd, delayLabel: `D+${dd} 지연`,
        judge: (typeof Metrics !== "undefined" && Metrics.defectJudgeOf ? Metrics.defectJudgeOf(d) : (d.defectJudge || "미판정")),
        status: (typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : (d.defectStatus || "진행전"))
      });
    });
    actDelayed.forEach(a => {
      const dd = Math.abs(this._diffDays(a.due, refDate) || 0);
      delayItems.push({
        kind: "Action Item", tab: "tab-meeting", id: (a.raw && a.raw.id) || a.meetingDate || "-", system: a.system || "-",
        title: `${a.title} (${a.meetingTitle})`, who: a.owner || "-", due: a.due,
        delayDays: dd, delayLabel: `D+${dd} 지연`,
        judge: "회의후속", status: "미결"
      });
    });
    delayItems.sort((a, b) => b.delayDays - a.delayDays);

    return { refDate, systems, reqs, reqDone, reqOpen, reqDelayed, vocs, vocDone, vocOpen, vocDelayed, defs, defDone, defOpen, defSevere, defDelayed, acts, actDone, actOpen, actDelayed, delayItems };
  },

  renderOps() {
    this._bind();
    const root = document.getElementById("opsV2Root");
    if (!root) return;
    const f = this._opsFilter;
    const d = this._collectOpsData(f);
    const esc = this._esc.bind(this);
    const pct = (a, b) => b > 0 ? Math.round((a / b) * 100) : 0;

    const filteredDelays = f.kind === "ALL" ? d.delayItems : d.delayItems.filter(x => x.kind === f.kind);
    const chipCls = (k, bad) => `neo-chip${bad ? " bad" : ""}${f.kind === k ? " active" : ""}`;

    let subsysDelayTotal = 0;
    const sysRows = d.systems.map(sys => {
      const sr = d.reqs.filter(x => x.system === sys);
      const srDone = sr.filter(x => x.status === "완료").length;
      const sv = d.vocs.filter(x => x.system === sys);
      const svOpen = sv.filter(x => x.status !== "완료" && x.status !== "요구 반영").length;
      const svDel = d.vocDelayed.filter(x => x.system === sys).length;
      const sd = d.defs.filter(x => x.system === sys);
      const sdOpen = sd.filter(x => (typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(x) : x.defectStatus) !== "완료").length;
      const sdSev = sd.filter(x => (typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(x) : x.defectStatus) !== "완료" && (typeof Metrics !== "undefined" && Metrics.defectJudgeOf(x) === "결함(심각)")).length;
      const sdDel = d.defDelayed.filter(x => x.system === sys).length;
      const sa = d.acts.filter(x => x.system === sys);
      const saOpen = sa.filter(x => !x.done).length;
      const saDel = d.actDelayed.filter(x => x.system === sys).length;
      const totDel = svDel + sdDel + saDel;
      subsysDelayTotal += totDel;
      return `<tr>
        <td class="u-tl"><b>${esc(sys)}</b></td>
        <td>${srDone}/${sr.length} (${pct(srDone, sr.length)}%)</td>
        <td>미결 ${svOpen}/${sv.length}${svDel ? ` · <b class="u-c-danger">지연 ${svDel}</b>` : ""}</td>
        <td>미결 ${sdOpen}/${sd.length}${sdSev ? ` · <b class="u-c-danger">심각 ${sdSev}</b>` : ""}${sdDel ? ` · <b class="u-c-danger">지연 ${sdDel}</b>` : ""}</td>
        <td>미결 ${saOpen}/${sa.length}${saDel ? ` · <b class="u-c-danger">지연 ${saDel}</b>` : ""}</td>
        <td>${totDel ? `<b class="u-c-danger">${totDel}건</b>` : "0건"}</td>
      </tr>`;
    }).join("");

    const hasPatch = typeof SimplePatch !== "undefined";
    const openTracker = !!this._opsSecOpen.tracker;
    const openSubsys = !!this._opsSecOpen.subsys;
    const openPatch = !!this._opsSecOpen.patch;
    const openDep = !!this._opsSecOpen.dep, openPred = !!this._opsSecOpen.pred;
    const allOpsOpen = openTracker && openDep && openPred && openSubsys && (!hasPatch || openPatch);
    // 외부 의존 · 선행 Task (DepStatus) — 도메인 · 서브시스템 필터를 그대로
    const dc = DepStatus.collect(f.domain === "ALL" && f.system === "ALL" ? null : d.systems);
    const trackerBrief = d.delayItems.length
      ? `<span class="wr-brief-warn">지연 ${d.delayItems.length}건</span> · REQ ${d.reqDelayed.length} · VOC ${d.vocDelayed.length} · 결함 ${d.defDelayed.length} · AI ${d.actDelayed.length}`
      : "지연 0건";
    const subsysBrief = `${d.systems.length}개 서브시스템 · 지연 합계 ${subsysDelayTotal ? `<span class="wr-brief-warn">${subsysDelayTotal}건</span>` : "0건"}`;

    root.innerHTML = `
      ${this._filterBarHtml("ops", f, `
        <div class="filter-item u-ml-auto u-flex u-gap-8 u-ai-center">
          <span class="list-summary">기준일 ${esc(d.refDate)} · 통합 지연 <b class="u-c-danger">${d.delayItems.length}건</b></span>
          <button type="button" class="btn btn-sm" data-btn="neutral" data-v2-act="ops-sec-all">${allOpsOpen ? "▴ 핵심만 보기" : "▾ 전체 펼침"}</button>
          <button type="button" class="btn btn-sm" data-btn="excel-down" data-v2-act="export-delay-xlsx">📥 지연 통합 엑셀</button>
        </div>
      `)}

      <div class="ops-kpi-grid u-mb-12">
        <div class="kpi-card ${d.reqDelayed.length ? "kpi-tone-bad" : "kpi-tone-ok"} u-pointer" data-v2-act="go-tab" data-v2-tab="tab-req">
          <div class="kpi-title">📌 요구사항 (완료율 ${pct(d.reqDone, d.reqs.length)}%)</div>
          <div class="kpi-value">${d.reqOpen}건 <span class="u-fs-sm u-c-muted">/ ${d.reqs.length}</span></div>
          <div class="kpi-sub">미결 ${d.reqOpen} · 연계 WBS 지연 <b class="${d.reqDelayed.length ? "u-c-danger" : ""}">${d.reqDelayed.length}건</b></div>
        </div>
        <div class="kpi-card ${d.vocDelayed.length ? "kpi-tone-bad" : "kpi-tone-info"} u-pointer" data-v2-act="go-tab" data-v2-tab="tab-voc">
          <div class="kpi-title">💬 VOC (처리율 ${pct(d.vocDone, d.vocs.length)}%)</div>
          <div class="kpi-value">${d.vocOpen}건 <span class="u-fs-sm u-c-muted">/ ${d.vocs.length}</span></div>
          <div class="kpi-sub">미결 ${d.vocOpen} · 목표일 지연 <b class="${d.vocDelayed.length ? "u-c-danger" : ""}">${d.vocDelayed.length}건</b></div>
        </div>
        <div class="kpi-card ${d.defDelayed.length || d.defSevere ? "kpi-tone-bad" : "kpi-tone-ok"} u-pointer" data-v2-act="go-tab" data-v2-tab="tab-defects">
          <div class="kpi-title">🐞 테스트 결함 (조치율 ${pct(d.defDone, d.defs.length)}%)</div>
          <div class="kpi-value">${d.defOpen}건 <span class="u-fs-sm u-c-muted">/ ${d.defs.length}</span></div>
          <div class="kpi-sub">심각 미결 <b class="${d.defSevere ? "u-c-danger" : ""}">${d.defSevere}</b> · 목표일 지연 <b class="${d.defDelayed.length ? "u-c-danger" : ""}">${d.defDelayed.length}건</b></div>
        </div>
        <div class="kpi-card ${d.actDelayed.length ? "kpi-tone-bad" : "kpi-tone-warn"} u-pointer" data-v2-act="go-tab" data-v2-tab="tab-meeting">
          <div class="kpi-title">⚡ 회의 Action Item (완료율 ${pct(d.actDone, d.acts.length)}%)</div>
          <div class="kpi-value">${d.actOpen}건 <span class="u-fs-sm u-c-muted">/ ${d.acts.length}</span></div>
          <div class="kpi-sub">미결 ${d.actOpen} · 기한 지연 <b class="${d.actDelayed.length ? "u-c-danger" : ""}">${d.actDelayed.length}건</b></div>
        </div>
        ${DepStatus.kpiHtml(dc)}
      </div>

      ${RiskIssue.cardHtml(f.domain === "ALL" && f.system === "ALL" ? null : d.systems)}

      <div class="card u-mb-12 wr-sec-card${openTracker ? "" : " is-collapsed"}" data-ops-sec="tracker">
        <div class="card-title wr-sec-head u-flex u-jc-between u-ai-center u-wrap u-gap-8">
          <button type="button" class="wr-sec-toggle" data-v2-act="ops-sec-toggle" data-v2-sec="tracker" aria-expanded="${openTracker ? "true" : "false"}">
            <span class="wr-sec-chev">▾</span>
            <span class="wr-sec-title">🚨 기준일(${esc(d.refDate)}) 기준 4대 영역 지연 통합 트래커</span>
            <span class="wr-sec-brief">${trackerBrief}</span>
          </button>
          <span class="neo-chips" role="group">
            <button type="button" class="${chipCls("ALL", d.delayItems.length > 0)}" data-v2-act="ops-kind" data-v2-val="ALL">전체 <b>${d.delayItems.length}</b></button>
            <button type="button" class="${chipCls("요구사항", d.reqDelayed.length > 0)}" data-v2-act="ops-kind" data-v2-val="요구사항">요구사항 <b>${d.reqDelayed.length}</b></button>
            <button type="button" class="${chipCls("VOC", d.vocDelayed.length > 0)}" data-v2-act="ops-kind" data-v2-val="VOC">VOC <b>${d.vocDelayed.length}</b></button>
            <button type="button" class="${chipCls("결함", d.defDelayed.length > 0)}" data-v2-act="ops-kind" data-v2-val="결함">결함 <b>${d.defDelayed.length}</b></button>
            <button type="button" class="${chipCls("Action Item", d.actDelayed.length > 0)}" data-v2-act="ops-kind" data-v2-val="Action Item">Action Item <b>${d.actDelayed.length}</b></button>
          </span>
        </div>
        <div class="wr-sec-body">
          <div class="table-container">
            <table class="matrix-table">
              <thead>
                <tr><th style="width:95px;">구분</th><th style="width:95px;">서브시스템</th><th style="width:110px;">ID</th><th>내용</th><th style="width:85px;">요청/담당</th><th style="width:100px;">목표/기한일</th><th style="width:110px;">지연</th><th style="width:90px;">판정</th><th style="width:75px;">상태</th></tr>
              </thead>
              <tbody>
                ${filteredDelays.length === 0
                  ? `<tr><td colspan="9" class="u-tc u-c-muted u-p-20">✅ 기준일 기준 지연된 항목이 없습니다.</td></tr>`
                  : filteredDelays.map(x => `<tr class="u-pointer" data-v2-act="go-tab" data-v2-tab="${esc(x.tab)}" data-v2-key="${esc(x.id)}">
                      <td><b>${esc(x.kind)}</b></td>
                      <td>${esc(x.system)}</td>
                      <td><code>${esc(x.id)}</code></td>
                      <td class="u-tl">${esc(x.title)}</td>
                      <td>${esc(x.who)}</td>
                      <td>${esc(x.due)}</td>
                      <td><span class="ai-due is-late">${esc(x.delayLabel)}</span></td>
                      <td>${esc(x.judge)}</td>
                      <td>${esc(x.status)}</td>
                    </tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      ${DepStatus.depCardHtml(dc, openDep)}
      ${DepStatus.predCardHtml(dc, openPred)}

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
                <tr><th>서브시스템</th><th>요구사항 (완료/전체)</th><th>VOC (미결/전체 · 지연)</th><th>테스트 결함 (미결/전체 · 심각 · 지연)</th><th>회의 Action Item (미결/전체 · 지연)</th><th>합계 지연</th></tr>
              </thead>
              <tbody>${sysRows || `<tr><td colspan="6" class="u-tc u-c-muted u-p-15">조회할 서브시스템이 없습니다.</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>

      ${(() => {
        if (!hasPatch) return "";
        const wk = SimplePatch.forWeek(null, null, d.allowedSystems || null);
        const rowFn = arr => arr.length
          ? arr.slice(0, 8).map(r => `<tr><td class="u-tc">${esc(r.date || "-")}</td><td class="u-tc"><b>${esc(r.system || "-")}</b></td><td class="u-tl">${esc(r.content || "-")}</td><td class="u-tc">${esc(SimplePatch.formatTargets(r.targets))}</td><td class="u-tc">${esc(r.status || "진행전")}</td></tr>`).join("")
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
              <div class="table-container" style="overflow-x:hidden;"><table class="matrix-table patch-dash-tbl"><thead><tr><th style="width:96px;">일자</th><th style="width:92px;">서브시스템</th><th>패치내용</th><th style="width:155px;">패치대상</th><th style="width:76px;">상태</th></tr></thead><tbody>${rowFn(wk.current)}</tbody></table></div>
            </div>
            <div class="u-mt-10">
              <div class="u-fs-sm u-bold u-mb-6">🗓️ 이후 패치 계획</div>
              <div class="table-container" style="overflow-x:hidden;"><table class="matrix-table patch-dash-tbl"><thead><tr><th style="width:96px;">일자</th><th style="width:92px;">서브시스템</th><th>패치내용</th><th style="width:155px;">패치대상</th><th style="width:76px;">상태</th></tr></thead><tbody>${rowFn(wk.planned)}</tbody></table></div>
            </div>
          </div>
        </div>
      </div>`;
      })()}
    `;
    if (typeof ButtonStandard !== "undefined" && ButtonStandard.apply) ButtonStandard.apply(root);
    if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(root);
  },

  exportDelayExcel() {
    const d = this._collectOpsData(this._opsFilter);
    if (typeof ExcelSync === "undefined" || typeof ExcelSync._buildXlsxBlob !== "function") {
      if (typeof showToast === "function") showToast("엑셀 출력 엔진을 찾을 수 없습니다.", "error");
      return;
    }
    const san = v => typeof ExcelSync.sanitizeFormulaInjection === "function" ? ExcelSync.sanitizeFormulaInjection(v) : String(v == null ? "" : v);
    const header = ["구분", "서브시스템", "ID", "내용", "요청/담당자", "목표/기한일", "지연", "판정", "상태"];
    const colWidths = [14, 14, 14, 42, 14, 14, 15, 14, 12];
    const sheetRows = [{ cells: header, styleId: 1, height: 24 }];
    d.delayItems.forEach(x => {
      sheetRows.push({
        cells: [san(x.kind), san(x.system), san(x.id), san(x.title), san(x.who), san(x.due), san(x.delayLabel), san(x.judge), san(x.status)],
        styleId: 2,
        height: 20
      });
    });
    const blob = ExcelSync._buildXlsxBlob([{ name: "기준일지연통합", colWidths, rows: sheetRows }]);
    const stamp = String(d.refDate || "").replace(/-/g, "");
    const fname = typeof ExcelSync.reportName === "function"
      ? ExcelSync.reportName("기준일지연통합", [], "xlsx")
      : `기준일지연통합_${stamp}.xlsx`;
    if (typeof ExcelSync._triggerDownload === "function") ExcelSync._triggerDownload(blob, fname);
    if (typeof showToast === "function") showToast(`기준일(${d.refDate}) 지연 통합 엑셀(${fname}, ${d.delayItems.length}건)을 내려받았습니다.`);
  }
};
window.SimpleDashboardV2 = SimpleDashboardV2;

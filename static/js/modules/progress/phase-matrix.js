// [Project Mgmt] 단계별 진척 현황 (SDLC · REQ 매트릭스)
// -------------------------------------------------------------
// [요건 8] 단계별 진척 현황 (단계별 매트릭스 + 요구사항별 진척 + 요구사항·산출물·VOC 종합 진척표)
// -------------------------------------------------------------
// 종합 진척 현황표 (서브시스템 한 줄 + 합계) · 단계별 진척표 (서브시스템 유형마다 한 표)
const PhaseMatrix = {
  u: null,   // 실적을 확정하지 않은 서브시스템 (WeekView.unconfirmed — 그릴 때마다)
  // 종합 진척 현황표 머리글
  _headHtml() {
    return `
      <tr>
        <th rowspan="2" class="pm-w-dom">도메인</th>
        <th rowspan="2" class="pm-w-sys">서브시스템</th>
        <th rowspan="2" class="pm-w-type">관리유형</th>
        <th rowspan="2" class="pm-w-wt" title="종합 진척률 = 서브시스템별 진척률 × 서브시스템 가중치">가중치</th>
        <th colspan="3" class="col-phase">WBS 공정 진척</th>
        <th colspan="5" class="col-req">🎯 요구사항(REQ) 진척</th>
        <th colspan="5" class="col-voc">💬 VOC 현황</th>
        <th colspan="5" class="col-deliv">🐞 테스트 결함 현황</th>
      </tr>
      <tr>
        <th>계획</th><th>실적</th><th>달성률</th>
        <th>전체</th><th>추가</th><th>진행</th><th>완료</th><th>완료율</th>
        <th>접수</th><th>미판정</th><th>미결</th><th>완료</th><th>처리율</th>
        <th>전체</th><th>미결</th><th>심각 미결</th><th>완료</th><th>조치율</th>
      </tr>
    `;
  },

  // 달성률 칸 색: 확정하지 않은 서브시스템은 회색, 나쁨(빨강)은 그대로
  _rate(rate, uc) { const c = PhaseView.rateCls(rate); return uc && c !== "rate-bad" ? uc : c; },

  // 서브시스템 한 줄 — 건수는 sum 에 더해 합계 줄에서 씀
  _sysRowHtml(sys, sum) {
    const meta = subsystemsMeta.find(m => m.name === sys) || { type: "SDLC" }, uc = WeekView.cls(this.u, sys);
    const domain = WBSEngine.getSubsystemDomain(sys);
    const { plan: wP, actual: wA, rate: wRate } = WBSEngine.sysProgress(sys);

    const mgmt = WBSEngine.isMgmtSystem(sys);   // 사업관리(PMO)는 요구사항이 없음 → "-" (합계에도 안 넣음)
    const rs = Metrics.reqStats(mgmt ? [] : reqMasterData.filter(r => r.system === sys)), sReqs = rs.list, rPrg = rs.prog, rCmp = rs.done, rRate = rs.rateText;
    sum.req += sReqs.length; sum.reqAdd += rs.added; sum.reqProg += rPrg; sum.reqDone += rCmp;

    // VOC와 테스트 결함 분리 집계
    const sysVocs = vocData.filter(v => v && v.system === sys);
    const vs = Metrics.vocStats(sysVocs);
    const vOpen = vs.total - vs.done;
    const ds = Metrics.defectStats((defectData || []).filter(d => d && d.system === sys), projectConfig.reportDate);   // 기준일까지 접수된 것 (아래 결함 카드 · 보고서와 같음)
    const dTot = ds.total, dDone = ds.closed, dOpen = ds.open, dSev = ds.severeOpen, dDefRate = ds.rateText;
    sum.voc += vs.total; sum.vocUnd += vs.undecided; sum.vocOpen += vOpen; sum.vocDone += vs.done;
    sum.def += dTot; sum.defOpen += dOpen; sum.defSev += dSev; sum.defDone += dDone;

    const curSpec = WBSEngine.getSubsystemSdlcSpec(sys);
    const typeBadge = meta.type === "REQ"
      ? `<span class="status-tag tag-completed">개선타입(REQ)</span>`
      : `<span class="status-tag tag-progress" data-i18n-skip>${escapeHtml(curSpec ? curSpec.name : "SDLC")}</span>`;
    return `<tr>
      <td><span class="badge pm-dom" data-i18n-skip>${escapeHtml(domain)}</span></td>
      <td class="${uc}"><strong data-i18n-skip>${escapeHtml(sys)}</strong></td>
      <td>${typeBadge}</td>
      <td class="ai-c">${WBSEngine.sysWeightText(sys)}</td>
      <td class="${uc}">${Metrics.f1(wP)}%</td>
      <td class="${uc}"><strong>${Metrics.f1(wA)}%</strong></td>
      <td class="u-bold ${this._rate(wRate, uc)}">${Metrics.rateText(wRate)}</td>
      ${mgmt ? `<td class="rate-na">-</td>`.repeat(5) : `<td>${sReqs.length}건</td>
      <td>${rs.added ? `<b>${rs.added}건</b>` : "0"}</td>
      <td>${rPrg}건</td>
      <td><strong>${rCmp}건</strong></td>
      <td class="u-bold u-c-success">${rRate}</td>`}
      <td>${vs.total}건</td>
      <td class="${vs.undecided ? "u-c-warning u-bold" : ""}">${vs.undecided}건</td>
      <td>${vOpen}건</td>
      <td><strong>${vs.done}건</strong></td>
      <td class="u-bold">${vs.rateText}</td>
      <td>${dTot}건</td>
      <td class="${dOpen ? "u-c-danger u-bold" : ""}">${dOpen}건</td>
      <td class="${dSev ? "u-c-danger u-bold" : ""}">${dSev}건</td>
      <td><strong>${dDone}건</strong></td>
      <td class="u-bold u-c-info">${dDefRate}</td>
    </tr>`;
  },

  // 합계 줄 — 진척률 = 서브시스템별 진척률 × 서브시스템 가중치 (종합 현황의 진척률과 같은 계산)
  _totalRowHtml(allSystems, avg, sum) {
    return `<tr class="matrix-total-row">
      <td colspan="4"><strong>[선택 범위 합계 (${allSystems.length}개 서브시스템)]</strong>${WBSEngine.leftOut(allSystems).length ? ` <span class="u-fs-xs u-c-muted">진척률은 PMO 제외</span>` : ""}</td>
      <td>${Metrics.f1(avg.plan)}%</td>
      <td><strong>${Metrics.f1(avg.actual)}%</strong>${WeekView.tmpTag(this.u)}</td>
      <td><b>${Metrics.rateText(avg.rate)}</b></td>
      <td><b>${sum.req}건</b></td>
      <td><b>${sum.reqAdd}건</b></td>
      <td><b>${sum.reqProg}건</b></td>
      <td><b>${sum.reqDone}건</b></td>
      <td class="u-c-success"><b>${Metrics.pctText(sum.reqDone, sum.req)}</b></td>
      <td><b>${sum.voc}건</b></td>
      <td class="u-c-warning"><b>${sum.vocUnd}건</b></td>
      <td><b>${sum.vocOpen}건</b></td>
      <td><b>${sum.vocDone}건</b></td>
      <td><b>${Metrics.pctText(sum.vocDone, sum.voc)}</b></td>
      <td><b>${sum.def}건</b></td>
      <td class="${sum.defOpen ? "u-c-danger" : ""}"><b>${sum.defOpen}건</b></td>
      <td class="${sum.defSev ? "u-c-danger" : ""}"><b>${sum.defSev}건</b></td>
      <td><b>${sum.defDone}건</b></td>
      <td class="u-c-info"><b>${Metrics.pctText(sum.defDone, sum.def)}</b></td>
    </tr>`;
  },

  // 단계별 진척표의 서브시스템 한 줄 — 소계 줄이 합칠 값은 totalStats 에 모음 (WBSEngine.mixProgress)
  _phaseRowHtml(sys, phases, totalStats) {
    const domain = WBSEngine.getSubsystemDomain(sys);
    const sysTasks = WBSEngine.tasksOf(wbsData).filter(d => d.system === sys);

    const uc = WeekView.cls(this.u, sys);
    let phTds = "";
    phases.forEach(ph => {
      const phTasks = sysTasks.filter(t => WBSEngine.matchTaskToPhase(t, ph, wbsData));
      const { plan: pAvg, actual: aAvg, rate, raw: phRaw } = WBSEngine.leafProgress(phTasks);
      if (phTasks.length) totalStats[ph.key].push({ sys, raw: phRaw, part: WBSEngine.partSum(phTasks) });
      if (pAvg <= 0 && aAvg <= 0) { phTds += `<td class="rate-na">-</td><td class="rate-na">-</td><td class="rate-na">-</td>`; return; }   // 계획 전
      // 칸 아래: 지연 Task 수 · 기준선 대비 밀린 일수 (누르면 그 단계 Task 를 WBS 에서)
      const iss = WBSEngine.phaseIssues(phTasks, projectConfig.reportDate, t => Baseline.varOf(t, projectConfig));
      phTds += `<td class="${uc}">${Metrics.f1(pAvg)}%</td><td class="${uc}"><strong>${Metrics.f1(aAvg)}%</strong></td><td class="pm-cell ${this._rate(rate, uc)}" data-click="PhaseView.openWbs" data-click-args="${UiEvents.args(sys, ph.name)}" title="${escapeAttr(I18N.tf("{s} · {p} Task 를 WBS 에서 보기", { s: sys, p: ph.name }))}">${Metrics.rateText(rate)}${PhaseView.issueHtml(iss)}</td>`;
    });

    const { plan: rootP, actual: rootA, rate: rootRate, raw } = WBSEngine.sysProgress(sys);
    const rootNA = rootP <= 0 && rootA <= 0;   // 계획 전: "-" 로 표시 (합계에는 0% 로 들어감)

    totalStats.all.push({ sys, raw });

    return `
      <tr>
        <td><span class="badge pm-dom" data-i18n-skip>${escapeHtml(domain)}</span></td>
        <td class="${uc}"><strong data-i18n-skip>${escapeHtml(sys)}</strong></td>
        ${phTds}
        ${rootNA ? `<td class="col-total rate-na">-</td><td class="col-total rate-na">-</td><td class="col-total rate-na">-</td>` : `<td class="col-total${uc}">${Metrics.f1(rootP)}%</td>
        <td class="col-total${uc}"><strong>${Metrics.f1(rootA)}%</strong></td>
        <td class="col-total ${this._rate(rootRate, uc)}">${Metrics.rateText(rootRate)}</td>`}
      </tr>
    `;
  },

  // 그룹 소계 줄
  _phaseTotalHtml(spec, totalStats) {
    let sumPhTds = "";
    spec.phases.forEach(ph => {
      const { plan: totP, actual: totA, rate: totRate } = WBSEngine.mixProgress(totalStats[ph.key]);
      if (totP <= 0 && totA <= 0) { sumPhTds += `<td class="rate-na">-</td><td class="rate-na">-</td><td class="rate-na">-</td>`; return; }
      sumPhTds += `<td>${Metrics.f1(totP)}%</td><td><strong>${Metrics.f1(totA)}%</strong></td><td class="u-bold ${PhaseView.rateCls(totRate)}">${Metrics.rateText(totRate)}</td>`;
    });
    const { plan: allP, actual: allA, rate: allRate } = WBSEngine.mixProgress(totalStats.all);

    return `
      <tr class="matrix-total-row">
        <td colspan="2"><strong>[<span data-i18n-skip>${escapeHtml(spec.name)}</span> <span>그룹 소계</span>]</strong></td>
        ${sumPhTds}
        <td class="col-total sdlc-sum">${Metrics.f1(allP)}%</td>
        <td class="col-total sdlc-sum"><strong>${Metrics.f1(allA)}%</strong></td>
        <td class="col-total sdlc-sum u-c-primary u-bold">${Metrics.rateText(allRate)}</td>
      </tr>
    `;
  },

  // 유형 하나의 표 (머리 · 서브시스템 줄 · 소계)
  _groupHtml({ kind, spec, systems }, sIdx) {
    const topThs = spec.phases.map(p => `<th colspan="3" class="col-phase sdlc-ph ${sIdx === 0 ? "" : "sdlc-ph-alt"}" data-i18n-skip>${escapeHtml(p.name)} (${p.weight}%)</th>`).join("");
    const subThs = spec.phases.map(() => `<th>계획</th><th>실적</th><th>달성률</th>`).join("");
    const totalStats = { all: [] };
    spec.phases.forEach(ph => { totalStats[ph.key] = []; });
    const rowsHtml = systems.map(sys => this._phaseRowHtml(sys, spec.phases, totalStats)).join("") + this._phaseTotalHtml(spec, totalStats);
    return `
      <div class="u-mb-16">
        <div class="pm-group-head${sIdx === 0 ? "" : " alt"}">
          <span class="u-bold u-fs-sm u-c-primary">
            📂 <span>${kind === "REQ" ? "개선과제 유형:" : "SDLC 유형:"}</span> <span data-i18n-skip>${escapeHtml(spec.name)}</span>${spec.desc ? ` (<span data-i18n-skip>${escapeHtml(spec.desc)}</span>)` : ""} — <span>${I18N.tf("소속 서브시스템 {n}개", { n: systems.length })}</span>
          </span>
        </div>
        <div class="table-container">
          <table class="matrix-table">
            <thead>
              <tr>
                <th rowspan="2" class="pm-w-dom">도메인</th>
                <th rowspan="2" class="pm-w-sys">서브시스템</th>
                ${topThs}
                <th colspan="3" class="col-total sdlc-ph-total">그룹 합계</th>
              </tr>
              <tr>
                ${subThs}
                <th>계획</th><th>실적</th><th>달성률</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  }
};

function renderPhaseMatrix() {
  const phaseCardContainer = document.getElementById("phaseMatrixContainer");
  const intTbody = document.getElementById("integratedProgressBody");
  if (!phaseCardContainer || !intTbody) return;

  const dFilterEl = document.getElementById("matrixDomainFilter");
  const sFilterEl = document.getElementById("matrixSubsystemFilter");
  const selDomain = (dFilterEl && dFilterEl.value) ? dFilterEl.value : "ALL";
  const selSubsys = (sFilterEl && sFilterEl.value) ? sFilterEl.value : "ALL";

  const allSystemsRaw = getAllSubsystemNames();
  const allSystems = allSystemsRaw.filter(sys => Scope.match(sys, selDomain, selSubsys));   // 맨 위 조회 범위 + 화면 필터

  // 서브시스템별 요구사항(REQ) · VOC · 테스트 결함 종합 진척 현황표
  const thead = document.querySelector("#integratedProgressTable thead");
  if (thead) thead.innerHTML = PhaseMatrix._headHtml();
  const sum = { req: 0, reqAdd: 0, reqProg: 0, reqDone: 0, voc: 0, vocUnd: 0, vocOpen: 0, vocDone: 0, def: 0, defOpen: 0, defSev: 0, defDone: 0 };
  PhaseMatrix.u = WeekView.unconfirmed(projectConfig.reportDate, allSystems);
  document.getElementById("pmUnconfirmed").innerHTML = WeekView.lineHtml(PhaseMatrix.u);
  const rowsHtml = allSystems.map(sys => PhaseMatrix._sysRowHtml(sys, sum)).join("");
  const selRoots = wbsData.filter(d => d.level === 1 && allSystems.includes(d.system));
  const avg = WBSEngine.weightedProgress(selRoots);
  intTbody.innerHTML = rowsHtml + PhaseMatrix._totalRowHtml(allSystems, avg, sum);

  // 단계별 진척: 서브시스템 유형(SDLC · 개선과제)마다 한 표
  const groups = WBSEngine.phaseGroups(allSystems);
  const sdlcCard = document.getElementById("phaseMatrixCard");
  if (sdlcCard) sdlcCard.style.display = groups.length ? "" : "none";
  phaseCardContainer.innerHTML = groups.map((grp, i) => PhaseMatrix._groupHtml(grp, i)).join("");

  ReqProgress.render(allSystems);
  PhaseView.renderDeliv(allSystems, getActiveDeliverableRounds());
  PhaseView.renderVoc(allSystems, selDomain === "ALL" && selSubsys === "ALL");
  const vocTxt = sum.vocOpen ? ` · <span class="wr-brief-warn">미결 VOC ${sum.vocOpen}건</span>` : "";
  const defTxt = sum.defOpen ? ` · <span class="wr-brief-warn">미결 결함 ${sum.defOpen}건</span>` : "";
  SecFold.setBrief("pmBrief_integrated", `${allSystems.length}개 서브시스템 · 실적 ${Metrics.f1(avg.actual)}% (달성 ${Metrics.rateText(avg.rate)})${vocTxt}${defTxt}`);
  SecFold.setBrief("pmBrief_sdlc", `${groups.length}개 유형 · ${allSystems.length}개 서브시스템`);
  SecFold.applyGroup("pm");
}

// Phase 진척 [2] 칸 표시 · [3] 단계별 산출물 · [4] 단계별 VOC · 테스트 결함 (셈은 WBSEngine · Metrics · VocBoard)
var PhaseView = {
  rateCls(r) { return r === null ? "rate-na" : { ok: "rate-good", warn: "rate-warn", bad: "rate-bad" }[Metrics.rateLevel(r)]; },
  issueHtml(iss) {
    const parts = [];
    if (iss.delayed) parts.push(`<span class="pm-iss-del">${escapeHtml(I18N.tf("지연 {n}", { n: iss.delayed }))}</span>`);
    if (iss.slip) parts.push(`<span class="pm-iss-slip">${escapeHtml(I18N.tf("기준선 +{n}일", { n: iss.slip }))}</span>`);
    return parts.length ? `<div class="pm-iss">${parts.join("")}</div>` : "";
  },
  // 그 서브시스템 · 단계의 Task 를 WBS 에서 (단계별 조회 + 서브시스템 조회)
  openWbs(sys, phase) {
    GShell.go("tab-wbs");
    setTimeout(() => {
      const set = (id, v) => { const el = /** @type {HTMLSelectElement} */ (document.getElementById(id)); if (el) el.value = v; };
      set("wbsDomainFilter", "ALL"); set("wbsSubsystemFilter", sys); set("wbsStatusFilter", "ALL"); set("wbsMaxLevelFilter", "5");
      renderWbsTable();
      set("wbsPhaseFilter", phase);
      renderWbsTable();
    }, 150);
  },
  renderDeliv(systems, rounds) {
    const t = document.getElementById("phaseDelivTable");
    if (!t) return;
    const order = (standardDeliverablesMeta || []).map(d => d.phase);
    const rows = Metrics.delivByPhase(deliverablesData.filter(d => systems.includes(d.system)), rounds, projectConfig.reportDate, order);
    const tot = Metrics.delivStats(deliverablesData.filter(d => systems.includes(d.system)), rounds);
    const late = rows.reduce((a, r) => a + r.late, 0);
    t.innerHTML = `<thead><tr><th class="pm-w-phase">단계</th>${rounds.map(r => `<th>${escapeHtml(r)} (완료/전체)</th>`).join("")}<th>완료 / 전체</th><th>계획 제출일 지남</th><th>완료율</th></tr></thead>
      <tbody id="phaseDelivBody"></tbody>`;
    VList.render("phaseDelivBody", rows.concat(rows.length ? [null] : []), { all: true, row: r => (r ? `<tr><td class="u-tl"><b${r.phase ? " data-i18n-skip" : ""}>${escapeHtml(r.phase || "미지정")}</b></td>${rounds.map(x => `<td>${r.byRound[x].done} / ${r.byRound[x].total}</td>`).join("")}
        <td>${r.done} / ${r.total}</td><td>${r.late ? `<b class="u-c-danger">${r.late}</b>` : 0}</td><td class="u-bold ${r.total ? this.rateCls(r.rate) : ""}">${r.rateText}</td></tr>`
        : `<tr class="matrix-total-row"><td class="u-tl"><b>${I18N.t("합계")}</b></td>${rounds.map(x => `<td><b>${rows.reduce((a, r) => a + r.byRound[x].done, 0)} / ${rows.reduce((a, r) => a + r.byRound[x].total, 0)}</b></td>`).join("")}
        <td><b>${tot.done} / ${tot.total}</b></td><td><b>${late}</b></td><td class="u-bold u-c-info">${tot.rateText}</td></tr>`),   // 맨 끝 null = 합계 줄
      empty: `<tr><td class="u-tc u-c-muted u-p-15" colspan="${rounds.length + 4}">${I18N.t("조회 조건에 해당하는 산출물이 없습니다.")}</td></tr>` });
    I18N.translateTree(t);
  },
  renderVoc(systems, whole) {
    const box = document.getElementById("phaseVocStageBox");
    if (!box) return;
    const scope = whole ? vocData : vocData.filter(v => systems.includes(v.system));
    box.innerHTML = VocBoard.stageTable(scope);
    const d = document.getElementById("phaseDefectBox"), defs = whole ? defectData : defectData.filter(x => systems.includes(x.system));
    d.hidden = !Metrics.hasTestStage(defs, projectConfig.reportDate);
    if (!d.hidden) document.getElementById("phaseDefectBody").innerHTML = VocBoard.defectHtml(defs, projectConfig.reportDate);
    {
      const vocN = Metrics.vocStats(scope).total, vocOpen = Metrics.vocOpen(scope).length;   // 아래 카드와 같은 건수 (삭제 제외)
      const defTxt = d.hidden ? "" : ` · 결함 ${Metrics.defectStats(defs, projectConfig.reportDate).total}건`;
      SecFold.setBrief("pmBrief_voc", `VOC ${vocN}건 · ${vocOpen ? `<span class="wr-brief-warn">미결 ${vocOpen}건</span>` : "미결 0건"}${defTxt}`);
    }
    I18N.translateTree(document.getElementById("phaseVocCard"));
  }
};
window.PhaseView = PhaseView;

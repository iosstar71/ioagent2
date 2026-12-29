// [Project Mgmt] 단계별 진척 현황 (SDLC · REQ 매트릭스)
// -------------------------------------------------------------
// [요건 8] 단계별 진척 현황 (단계별 매트릭스 + 요구사항별 진척 + 요구사항·산출물·VOC 종합 진척표)
// -------------------------------------------------------------
// 종합 진척 현황표 (서브시스템 한 줄 + 합계) · 단계별 진척표 (서브시스템 유형마다 한 표)
const PhaseMatrix = {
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

  // 서브시스템 한 줄 — 건수는 sum 에 더해 합계 줄에서 씀
  _sysRowHtml(sys, sum) {
    const meta = subsystemsMeta.find(m => m.name === sys) || { type: "SDLC" };
    const domain = WBSEngine.getSubsystemDomain(sys);
    const sysRoot = wbsData.find(d => d.system === sys && d.level === 1);
    const wP = sysRoot ? sysRoot.pProg : 0;
    const wA = sysRoot ? sysRoot.aProg : 0;
    const wRate = Metrics.achv(wP, wA);

    const mgmt = WBSEngine.isMgmtSystem(sys);   // 사업관리(PMO)는 요구사항이 없음 → "-" (합계에도 안 넣음)
    const rs = Metrics.reqStats(mgmt ? [] : reqMasterData.filter(r => r.system === sys)), sReqs = rs.list, rPrg = rs.prog, rCmp = rs.done, rRate = rs.rate;
    sum.req += sReqs.length; sum.reqAdd += rs.added; sum.reqProg += rPrg; sum.reqDone += rCmp;

    // VOC와 테스트 결함 분리 집계
    const sysVocs = vocData.filter(v => v && v.system === sys && v.category !== "버그");
    const vs = Metrics.vocStats(sysVocs);
    const vOpen = vs.total - vs.done;
    const sysDefs = (defectData || []).filter(d => {
      if (!d || d.system !== sys) return false;
      const st = DefectList._getDefectStatus(d);
      return !Metrics.isDel(st);
    });
    const dTot = sysDefs.length;
    const dDone = sysDefs.filter(d => Metrics.isDone((DefectList._getDefectStatus(d)))).length;
    const dOpen = dTot - dDone;
    const dSev = sysDefs.filter(d => !Metrics.isDone((DefectList._getDefectStatus(d))) && Metrics.defectJudgeOf(d) === "결함(심각)").length;
    const dDefRate = Metrics.pct(dDone, dTot);
    sum.voc += vs.total; sum.vocUnd += vs.undecided; sum.vocOpen += vOpen; sum.vocDone += vs.done;
    sum.def += dTot; sum.defOpen += dOpen; sum.defSev += dSev; sum.defDone += dDone;

    const curSpec = WBSEngine.getSubsystemSdlcSpec(sys);
    const typeBadge = meta.type === "REQ"
      ? `<span class="status-tag tag-completed">개선타입(REQ)</span>`
      : `<span class="status-tag tag-progress">${escapeHtml(curSpec ? curSpec.name : "SDLC")}</span>`;
    return `<tr>
      <td><span class="badge pm-dom">${escapeHtml(domain)}</span></td>
      <td><strong>${escapeHtml(sys)}</strong></td>
      <td>${typeBadge}</td>
      <td class="ai-c">${WBSEngine.sysWeightText(sys)}</td>
      <td>${wP}%</td>
      <td><strong>${wA}%</strong></td>
      <td class="u-bold ${PhaseView.rateCls(wRate)}">${wRate}%</td>
      ${mgmt ? `<td class="rate-na">-</td>`.repeat(5) : `<td>${sReqs.length}건</td>
      <td>${rs.added ? `<b>${rs.added}건</b>` : "0"}</td>
      <td>${rPrg}건</td>
      <td><strong>${rCmp}건</strong></td>
      <td class="u-bold u-c-success">${rRate}%</td>`}
      <td>${vs.total}건</td>
      <td class="${vs.undecided ? "u-c-warning u-bold" : ""}">${vs.undecided}건</td>
      <td>${vOpen}건</td>
      <td><strong>${vs.done}건</strong></td>
      <td class="u-bold">${vs.rate}%</td>
      <td>${dTot}건</td>
      <td class="${dOpen ? "u-c-danger u-bold" : ""}">${dOpen}건</td>
      <td class="${dSev ? "u-c-danger u-bold" : ""}">${dSev}건</td>
      <td><strong>${dDone}건</strong></td>
      <td class="u-bold u-c-info">${dDefRate}%</td>
    </tr>`;
  },

  // 합계 줄 — 진척률 = 서브시스템별 진척률 × 서브시스템 가중치 (종합 현황의 진척률과 같은 계산)
  _totalRowHtml(allSystems, avg, sum) {
    return `<tr class="matrix-total-row">
      <td colspan="4"><strong>[선택 범위 합계 (${allSystems.length}개 서브시스템)]</strong>${WBSEngine.leftOut(allSystems).length ? ` <span class="u-fs-xs u-c-muted">진척률은 PMO 제외</span>` : ""}</td>
      <td>${avg.plan}%</td>
      <td><strong>${avg.actual}%</strong></td>
      <td><b>${avg.rate}%</b></td>
      <td><b>${sum.req}건</b></td>
      <td><b>${sum.reqAdd}건</b></td>
      <td><b>${sum.reqProg}건</b></td>
      <td><b>${sum.reqDone}건</b></td>
      <td class="u-c-success"><b>${Metrics.pct(sum.reqDone, sum.req)}%</b></td>
      <td><b>${sum.voc}건</b></td>
      <td class="u-c-warning"><b>${sum.vocUnd}건</b></td>
      <td><b>${sum.vocOpen}건</b></td>
      <td><b>${sum.vocDone}건</b></td>
      <td><b>${Metrics.pct(sum.vocDone, sum.voc)}%</b></td>
      <td><b>${sum.def}건</b></td>
      <td class="${sum.defOpen ? "u-c-danger" : ""}"><b>${sum.defOpen}건</b></td>
      <td class="${sum.defSev ? "u-c-danger" : ""}"><b>${sum.defSev}건</b></td>
      <td><b>${sum.defDone}건</b></td>
      <td class="u-c-info"><b>${Metrics.pct(sum.defDone, sum.def)}%</b></td>
    </tr>`;
  },

  // 단계별 진척표의 서브시스템 한 줄 — 단계 합계 · 전체 합계는 totalStats 에 더함
  _phaseRowHtml(sys, phases, totalStats) {
    const domain = WBSEngine.getSubsystemDomain(sys);
    const sysTasks = wbsData.filter(d => d.system === sys && d.isLeaf);
    let sysTotalP = 0, sysTotalA = 0, sysTotalW = 0;

    let phTds = "";
    phases.forEach(ph => {
      const phTasks = sysTasks.filter(t => WBSEngine.matchTaskToPhase(t, ph, wbsData));
      let pAvg = 0, aAvg = 0, wSum = 0;
      if (phTasks.length > 0) {
        const v = WBSEngine.leafProgress(phTasks), eSum = v.all;
        wSum = v.w; pAvg = v.p; aAvg = v.a;
        // 단계 합계는 서브시스템 가중치를 곱해 합침 (서브시스템 안은 100 기준 점수) — 아직 계획 전(계획 0 · 실적 0)인 칸은 합계에서 뺌
        if (!(pAvg <= 0 && aAvg <= 0)) {
          const sf = WBSEngine.sysWeight(sys) || 1;
          totalStats[ph.key].p += pAvg * eSum * sf;
          totalStats[ph.key].a += aAvg * eSum * sf;
          totalStats[ph.key].w += eSum * sf;
        }
      }
      if (pAvg <= 0 && aAvg <= 0) { phTds += `<td class="rate-na">-</td><td class="rate-na">-</td><td class="rate-na">-</td>`; return; }   // 계획 전
      const rate = Metrics.achv(pAvg, aAvg);
      // 칸 아래: 지연 Task 수 · 기준선 대비 밀린 일수 (누르면 그 단계 Task 를 WBS 에서)
      const iss = WBSEngine.phaseIssues(phTasks, projectConfig.reportDate, t => Baseline.varOf(t, projectConfig));
      phTds += `<td>${pAvg}%</td><td><strong>${aAvg}%</strong></td><td class="pm-cell ${PhaseView.rateCls(rate)}" data-click="PhaseView.openWbs" data-click-args="${UiEvents.args(sys, ph.name)}" title="${escapeAttr(I18N.tf("{s} · {p} Task 를 WBS 에서 보기", { s: sys, p: ph.name }))}">${rate}%${PhaseView.issueHtml(iss)}</td>`;
      sysTotalP += pAvg * wSum;
      sysTotalA += aAvg * wSum;
      sysTotalW += wSum;
    });

    const sysRoot = wbsData.find(d => d.system === sys && d.level === 1);
    const rootP = sysRoot ? sysRoot.pProg : (sysTotalW > 0 ? Math.round(sysTotalP / sysTotalW) : 0);
    const rootA = sysRoot ? sysRoot.aProg : (sysTotalW > 0 ? Math.round(sysTotalA / sysTotalW) : 0);
    const rootRate = Metrics.achv(rootP, rootA);
    const rootNA = rootP <= 0 && rootA <= 0;   // 계획 전: "-" 로 표시하고 합계에서 뺌

    // 전체 = 서브시스템 진척률 × 서브시스템 가중치 (기준정보)
    const sysW = WBSEngine.sysWeight(sys) || 1;
    if (!rootNA) {
      totalStats.all.p += rootP * sysW;
      totalStats.all.a += rootA * sysW;
      totalStats.all.w += sysW;
    }

    return `
      <tr>
        <td><span class="badge pm-dom">${escapeHtml(domain)}</span></td>
        <td><strong>${escapeHtml(sys)}</strong></td>
        ${phTds}
        ${rootNA ? `<td class="col-total rate-na">-</td><td class="col-total rate-na">-</td><td class="col-total rate-na">-</td>` : `<td class="col-total">${rootP}%</td>
        <td class="col-total"><strong>${rootA}%</strong></td>
        <td class="col-total ${PhaseView.rateCls(rootRate)}">${rootRate}%</td>`}
      </tr>
    `;
  },

  // 그룹 소계 줄
  _phaseTotalHtml(spec, totalStats) {
    let sumPhTds = "";
    spec.phases.forEach(ph => {
      if (!totalStats[ph.key].w) { sumPhTds += `<td class="rate-na">-</td><td class="rate-na">-</td><td class="rate-na">-</td>`; return; }
      const totW = totalStats[ph.key].w || 1;
      const totP = Math.round(totalStats[ph.key].p / totW);
      const totA = Math.round(totalStats[ph.key].a / totW);
      const totRate = Metrics.achv(totP, totA);
      sumPhTds += `<td>${totP}%</td><td><strong>${totA}%</strong></td><td class="u-bold ${PhaseView.rateCls(totRate)}">${totRate}%</td>`;
    });
    const allW = totalStats.all.w || 1;
    const allP = Math.round(totalStats.all.p / allW);
    const allA = Math.round(totalStats.all.a / allW);
    const allRate = Metrics.achv(allP, allA);

    return `
      <tr class="matrix-total-row">
        <td colspan="2"><strong>[<span>${escapeHtml(spec.name)}</span> <span>그룹 소계</span>]</strong></td>
        ${sumPhTds}
        <td class="col-total sdlc-sum">${allP}%</td>
        <td class="col-total sdlc-sum"><strong>${allA}%</strong></td>
        <td class="col-total sdlc-sum u-c-primary u-bold">${allRate}%</td>
      </tr>
    `;
  },

  // 유형 하나의 표 (머리 · 서브시스템 줄 · 소계)
  _groupHtml({ kind, spec, systems }, sIdx) {
    const topThs = spec.phases.map(p => `<th colspan="3" class="col-phase sdlc-ph ${sIdx === 0 ? "" : "sdlc-ph-alt"}">${escapeHtml(p.name)} (${p.weight}%)</th>`).join("");
    const subThs = spec.phases.map(() => `<th>계획</th><th>실적</th><th>달성률</th>`).join("");
    const totalStats = { all: { p: 0, a: 0, w: 0 } };
    spec.phases.forEach(ph => { totalStats[ph.key] = { p: 0, a: 0, w: 0 }; });
    const rowsHtml = systems.map(sys => this._phaseRowHtml(sys, spec.phases, totalStats)).join("") + this._phaseTotalHtml(spec, totalStats);
    return `
      <div class="u-mb-16">
        <div class="pm-group-head${sIdx === 0 ? "" : " alt"}">
          <span class="u-bold u-fs-sm u-c-primary">
            📂 <span>${kind === "REQ" ? "개선과제 유형:" : "SDLC 유형:"}</span> <span>${escapeHtml(spec.name)}</span>${spec.desc ? ` (<span>${escapeHtml(spec.desc)}</span>)` : ""} — <span>${I18N.tf("소속 서브시스템 {n}개", { n: systems.length })}</span>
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
  const allSystems = allSystemsRaw.filter(sys => {
    if (selDomain !== "ALL" && WBSEngine.getSubsystemDomain(sys) !== selDomain) return false;
    if (selSubsys !== "ALL" && sys !== selSubsys) return false;
    return true;
  });

  // 서브시스템별 요구사항(REQ) · VOC · 테스트 결함 종합 진척 현황표
  const thead = document.querySelector("#integratedProgressTable thead");
  if (thead) thead.innerHTML = PhaseMatrix._headHtml();
  const sum = { req: 0, reqAdd: 0, reqProg: 0, reqDone: 0, voc: 0, vocUnd: 0, vocOpen: 0, vocDone: 0, def: 0, defOpen: 0, defSev: 0, defDone: 0 };
  const rowsHtml = allSystems.map(sys => PhaseMatrix._sysRowHtml(sys, sum)).join("");
  const selRoots = wbsData.filter(d => d.level === 1 && allSystems.includes(d.system));
  const { plan, actual } = selRoots.length ? WBSEngine.weightedProgress(selRoots) : { plan: 0, actual: 0 };
  const avg = { plan, actual, rate: Metrics.achv(plan, actual) };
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
  SecFold.setBrief("pmBrief_integrated", `${allSystems.length}개 서브시스템 · 실적 ${avg.actual}% (달성 ${avg.rate}%)${vocTxt}${defTxt}`);
  SecFold.setBrief("pmBrief_sdlc", `${groups.length}개 유형 · ${allSystems.length}개 서브시스템`);
  SecFold.applyGroup("pm");
}

// Phase 진척 [2] 칸 표시 · [3] 단계별 산출물 · [4] 단계별 VOC · 테스트 결함 (셈은 WBSEngine · Metrics · VocBoard)
var PhaseView = {
  rateCls(r) { return { ok: "rate-good", warn: "rate-warn", bad: "rate-bad" }[Metrics.rateLevel(r)]; },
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
      <tbody>${rows.length ? rows.map(r => `<tr><td class="u-tl"><b>${escapeHtml(r.phase || "미지정")}</b></td>${rounds.map(x => `<td>${r.byRound[x].done} / ${r.byRound[x].total}</td>`).join("")}
        <td>${r.done} / ${r.total}</td><td>${r.late ? `<b class="u-c-danger">${r.late}</b>` : 0}</td><td class="u-bold ${this.rateCls(r.rate)}">${r.rate}%</td></tr>`).join("")
        : `<tr><td class="u-tc u-c-muted u-p-15" colspan="${rounds.length + 4}">${I18N.t("조회 조건에 해당하는 산출물이 없습니다.")}</td></tr>`}
        ${rows.length ? `<tr class="matrix-total-row"><td class="u-tl"><b>${I18N.t("합계")}</b></td>${rounds.map(x => `<td><b>${rows.reduce((a, r) => a + r.byRound[x].done, 0)} / ${rows.reduce((a, r) => a + r.byRound[x].total, 0)}</b></td>`).join("")}
        <td><b>${tot.done} / ${tot.total}</b></td><td><b>${late}</b></td><td class="u-bold u-c-info">${tot.rate}%</td></tr>` : ""}</tbody>`;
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
      const vocOpen = scope.filter(v => v && !Metrics.isDone(v) && v.status !== "제외").length;
      const defTxt = d.hidden ? "" : ` · 결함 ${Metrics.defectStats(defs, projectConfig.reportDate).total}건`;
      SecFold.setBrief("pmBrief_voc", `VOC ${scope.length}건 · ${vocOpen ? `<span class="wr-brief-warn">미결 ${vocOpen}건</span>` : "미결 0건"}${defTxt}`);
    }
    I18N.translateTree(document.getElementById("phaseVocCard"));
  }
};
window.PhaseView = PhaseView;

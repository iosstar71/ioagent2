// =============================================================================
// VOC · 결함 현황 (대시보드 · Phase 현황 · Summary 가 같이 씀) — 셈은 모두 Metrics
//  - stageTable : 단계 × 판정 표 (합계 행)
//  - defect     : 테스트 결함 현황 카드 (통합테스트 단계 접수가 있을 때만) + 소진 차트(SVG)
// =============================================================================
var VocBoard = {
  _bar(done, tot) {
    const pct = Metrics.pct(done, tot);
    return `<div class="voc-bar"><div class="voc-bar-track"><div class="${Metrics.rateLevel(pct)}" style="width:${pct}%;"></div></div><span>${pct}%</span></div>`;
  },

  // VOC 현황 (테스트 결함 현황과 동일한 KPI + 서브시스템별 현황 + 판정별 현황 레이아웃, 단계 제외)
  stageTable(list) {
    const valid = (list || []).filter(v => v && !Metrics.isDel(v));
    const st = Metrics.vocStats(valid);
    const open = st.total - st.done;
    const kpi = (label, val, cls) => `<div class="df-kpi${cls ? " " + cls : ""}"><span>${label}</span><b>${val}</b></div>`;
    const sysNames = Array.from(new Set(valid.map(v => v.system || "공통")));
    const sysRows = sysNames.length
      ? sysNames.map(sys => {
          const sub = valid.filter(v => (v.system || "공통") === sys);
          const done = sub.filter(v => Metrics.VOC_DONE.indexOf(v.status) !== -1).length;
          const op = sub.length - done;
          return `<tr><td class="u-tl"><b>${escapeHtml(sys)}</b></td><td>${sub.length}</td><td>${op ? `<b class="u-c-danger">${op}</b>` : 0}</td><td>${done}</td><td>${this._bar(done, sub.length)}</td></tr>`;
        }).join("")
      : `<tr><td colspan="5" class="u-tc u-c-muted u-p-12">등록된 VOC가 없습니다.</td></tr>`;

    return `<div class="df-kpis">
        ${kpi("전체 VOC", st.total)}${kpi("미결", open, open ? "df-warn" : "")}${kpi("미판정", st.undecided, st.undecided ? "df-bad" : "")}
        ${kpi("처리율", st.rate + "%")}${kpi("완료", st.done)}
      </div>
      <div class="df-body u-grid u-cols-15-1 u-gap-14 u-ai-start-x">
        <table class="matrix-table">
          <thead><tr><th>서브시스템</th><th>전체</th><th>미결</th><th>완료</th><th class="lw-160">처리율</th></tr></thead>
          <tbody>${sysRows}</tbody>
        </table>
        <table class="matrix-table df-sev">
          <thead><tr><th>판정</th><th>전체</th><th>미결</th><th>처리율</th></tr></thead>
          <tbody>${Metrics.VOC_JUDGE.map(j => {
            const sub = valid.filter(v => Metrics.judgeOf(v) === j);
            const tot = sub.length;
            const op = sub.filter(v => Metrics.VOC_DONE.indexOf(v.status) === -1).length;
            return `<tr><td class="u-tl">${escapeHtml(j)}</td><td>${tot}</td><td>${op ? `<b class="u-c-danger">${op}</b>` : 0}</td><td>${tot ? Math.round(((tot - op) / tot) * 100) + "%" : "-"}</td></tr>`;
          }).join("")}</tbody>
        </table>
      </div>`;
  },


  defectHtml(list, refDate) {
    const d = Metrics.defectStats(list, refDate);
    const allDef = d.list || [];
    const stageOf = x => x.testStage || x.stage || "통합테스트";
    const stages = [...new Set(DefectList.STAGES.concat(allDef.map(stageOf)))];   // 목록에 없는 구분(엑셀 · 예전 자료)도 한 줄로 — 줄의 합 = 전체
    const judges = Metrics.DEFECT_JUDGES;
    const kpi = (label, val, cls) => `<div class="df-kpi${cls ? " " + cls : ""}"><span>${label}</span><b>${val}</b></div>`;
    const stageRows = stages.map(st => {
      const sub = allDef.filter(x => stageOf(x) === st);
      const done = sub.filter(x => Metrics.VOC_DONE.indexOf(x.status) !== -1 || Metrics.isDone(x)).length;
      const open = sub.length - done;
      return `<tr><td class="u-tl"><b>${escapeHtml(st)}</b></td><td>${sub.length}</td><td>${open ? `<b class="u-c-danger">${open}</b>` : 0}</td><td>${done}</td><td>${this._bar(done, sub.length)}</td></tr>`;
    }).join("");

    return `<div class="df-kpis">
        ${kpi("전체 결함", d.total)}${kpi("미결", d.open, d.open ? "df-warn" : "")}${kpi("결함(심각) 미결", d.severeOpen, d.severeOpen ? "df-bad" : "")}
        ${kpi("해결률", d.rate + "%")}${kpi("미판정", d.undecided, d.undecided ? "df-warn" : "")}
      </div>
      <div class="df-body u-grid u-cols-15-1 u-gap-14 u-ai-start-x">
        <table class="matrix-table">
          <thead><tr><th>테스트 구분</th><th>전체</th><th>미결</th><th>완료</th><th class="lw-160">조치율</th></tr></thead>
          <tbody>${stageRows}</tbody>
        </table>
        <table class="matrix-table df-sev">
          <thead><tr><th>판정</th><th>전체</th><th>미결</th><th>조치율</th></tr></thead>
          <tbody>${judges.map(j => {
            const tot = (d.byJudge && d.byJudge[j]) || 0, op = (d.openByJudge && d.openByJudge[j]) || 0;
            return `<tr><td class="u-tl">${escapeHtml(j)}</td><td>${tot}</td><td>${op ? `<b class="u-c-danger">${op}</b>` : 0}</td><td>${tot ? Math.round(((tot - op) / tot) * 100) + "%" : "-"}</td></tr>`;
          }).join("")}</tbody>
        </table>
      </div>`;
  }
};
window.VocBoard = VocBoard;

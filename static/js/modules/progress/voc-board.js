// =============================================================================
// VOC · 결함 현황 (대시보드 · Phase 현황 · Summary 가 같이 씀) — 셈은 모두 Metrics
//  - stageTable : 단계 × 판정 표 (합계 행)
//  - defect     : 테스트 결함 현황 카드 (통합테스트 단계 접수가 있을 때만) + 소진 차트(SVG)
// =============================================================================
var VocBoard = {

  // VOC 현황 (테스트 결함 현황과 동일한 KPI + 서브시스템별 현황 + 판정별 현황 레이아웃, 단계 제외)
  stageTable(list) {
    const valid = (list || []).filter(v => v && v.status !== "삭제" && v.category !== "버그");
    const st = Metrics.vocStats(valid);
    const open = st.total - st.done;
    const kpi = (label, val, cls) => `<div class="df-kpi${cls ? " " + cls : ""}"><span>${label}</span><b>${val}</b></div>`;
    const bar = (done, tot) => {
      const pct = tot ? Math.round((done / tot) * 100) : 0;
      return `<div style="display:flex;align-items:center;gap:8px;"><div style="flex:1;height:8px;background:var(--border-color,#e2e6ec);border-radius:999px;overflow:hidden;"><div style="width:${pct}%;height:100%;background:${pct >= 80 ? "var(--success,#15803d)" : (pct >= 50 ? "var(--warning,#d97706)" : "var(--danger,#dc2626)")};"></div></div><span style="min-width:34px;text-align:right;font-weight:700;">${pct}%</span></div>`;
    };
    const sysNames = Array.from(new Set(valid.map(v => v.system || "공통")));
    const sysRows = sysNames.length
      ? sysNames.map(sys => {
          const sub = valid.filter(v => (v.system || "공통") === sys);
          const done = sub.filter(v => Metrics.VOC_DONE.indexOf(v.status) !== -1).length;
          const op = sub.length - done;
          return `<tr><td class="u-tl"><b>${escapeHtml(sys)}</b></td><td>${sub.length}</td><td>${op ? `<b class="u-c-danger">${op}</b>` : 0}</td><td>${done}</td><td>${bar(done, sub.length)}</td></tr>`;
        }).join("")
      : `<tr><td colspan="5" class="u-tc u-c-muted u-p-12">등록된 VOC가 없습니다.</td></tr>`;

    return `<div class="df-kpis">
        ${kpi("전체 VOC", st.total)}${kpi("미결", open, open ? "df-warn" : "")}${kpi("미판정", st.undecided, st.undecided ? "df-bad" : "")}
        ${kpi("처리율", st.rate + "%")}${kpi("완료", st.done)}
      </div>
      <div class="df-body" style="display:grid;grid-template-columns:1.5fr 1fr;gap:14px;align-items:start;">
        <table class="matrix-table">
          <thead><tr><th>서브시스템</th><th>전체</th><th>미결</th><th>완료</th><th style="width:160px;">처리율</th></tr></thead>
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

  // 결함 소진 차트: 누적 발생 · 누적 해결 선 + 잔여 막대 (색은 테마 --chart-*)
  burnSvg(series) {
    if (!series || series.length < 2) return `<div class="u-c-muted u-fs-sm u-p-12">${I18N.t("추이를 그리려면 접수일이 2일 이상 필요합니다.")}</div>`;
    const W = 720, H = 200, L = 34, R = 10, T = 12, B = 26;
    const max = Math.max(1, ...series.map(s => s.opened));
    const x = i => L + (W - L - R) * i / (series.length - 1), y = v => T + (H - T - B) * (1 - v / max);
    const bw = Math.max(1, (W - L - R) / series.length * 0.6);
    const line = k => series.map((s, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(s[k]).toFixed(1)}`).join("");
    const ticks = [0, Math.round(max / 2), max].filter((v, i, a) => a.indexOf(v) === i);
    const step = Math.max(1, Math.ceil(series.length / 8));
    return `<svg class="burn-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${escapeAttr(I18N.t("결함 소진 추이"))}">
      ${ticks.map(v => `<line class="bn-grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="bn-axis" x="${L - 4}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
      ${series.map((s, i) => s.remain ? `<rect class="bn-remain" x="${(x(i) - bw / 2).toFixed(1)}" y="${y(s.remain).toFixed(1)}" width="${bw.toFixed(1)}" height="${(y(0) - y(s.remain)).toFixed(1)}"/>` : "").join("")}
      <path class="bn-open" d="${line("opened")}"/><path class="bn-closed" d="${line("closed")}"/>
      ${series.map((s, i) => i % step === 0 || i === series.length - 1 ? `<text class="bn-axis" x="${x(i)}" y="${H - 8}" text-anchor="middle">${s.date.slice(5)}</text>` : "").join("")}
    </svg>
    <div class="bn-legend"><span class="bn-lg-open"></span>${I18N.t("누적 발생")} <span class="bn-lg-closed"></span>${I18N.t("누적 해결")} <span class="bn-lg-remain"></span>${I18N.t("잔여")}</div>`;
  },

  defectHtml(list, refDate) {
    const d = Metrics.defectStats(list, refDate);
    const allDef = d.list || [];
    const stages = ["단위테스트", "통합테스트", "UAT(현업)", "시운전"];
    const judges = Metrics.DEFECT_JUDGES;
    const kpi = (label, val, cls) => `<div class="df-kpi${cls ? " " + cls : ""}"><span>${label}</span><b>${val}</b></div>`;
    const bar = (done, tot) => {
      const pct = tot ? Math.round((done / tot) * 100) : 0;
      return `<div style="display:flex;align-items:center;gap:8px;"><div style="flex:1;height:8px;background:var(--border-color,#e2e6ec);border-radius:999px;overflow:hidden;"><div style="width:${pct}%;height:100%;background:${pct >= 80 ? "var(--success,#15803d)" : (pct >= 50 ? "var(--warning,#d97706)" : "var(--danger,#dc2626)")};"></div></div><span style="min-width:34px;text-align:right;font-weight:700;">${pct}%</span></div>`;
    };
    const stageRows = stages.map(st => {
      const sub = allDef.filter(x => (x.testStage || x.stage || "통합테스트") === st);
      const done = sub.filter(x => Metrics.VOC_DONE.indexOf(x.status) !== -1 || x.defectStatus === "완료").length;
      const open = sub.length - done;
      return `<tr><td class="u-tl"><b>${escapeHtml(st)}</b></td><td>${sub.length}</td><td>${open ? `<b class="u-c-danger">${open}</b>` : 0}</td><td>${done}</td><td>${bar(done, sub.length)}</td></tr>`;
    }).join("");

    return `<div class="df-kpis">
        ${kpi("전체 결함", d.total)}${kpi("미결", d.open, d.open ? "df-warn" : "")}${kpi("결함(심각) 미결", d.severeOpen, d.severeOpen ? "df-bad" : "")}
        ${kpi("해결률", d.rate + "%")}${kpi("미판정", d.undecided, d.undecided ? "df-warn" : "")}
      </div>
      <div class="df-body" style="display:grid;grid-template-columns:1.5fr 1fr;gap:14px;align-items:start;">
        <table class="matrix-table">
          <thead><tr><th>테스트 구분</th><th>전체</th><th>미결</th><th>완료</th><th style="width:160px;">조치율</th></tr></thead>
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

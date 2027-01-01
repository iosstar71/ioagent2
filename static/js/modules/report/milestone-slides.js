// =============================================================================
// 종합보고서 — 기본 장 그리기 (MilestoneDeck.BASE): 표지 · 사업 개요 · 현황 · 로드맵 · 요구사항 · 리스크 · 운영 · 서브시스템 · 향후 일정
// -----------------------------------------------------------------------------
//  K = MilestoneDeck._tools 가 만든 도구 (milestone-deck.js). 나중에 더한 절은 milestone-sections.js (MilestoneDeck.EXTRA)
//  어느 장을 어떤 순서로 넣는지는 milestone-outline.js 의 OUTLINE
// =============================================================================
MilestoneDeck.BASE = {
  // 표지
  cover(K) {
    const { c, O, W, Hh, CLR, R, T, p, badge, slides, T_INFO, docNo } = K;
    const els = [
      R(0, 0, W, Hh, CLR.WHITE),
      R(W - 0.38, 0, 0.38, Hh * 0.68, CLR.DIV_L),
      R(W - 0.38, Hh * 0.68, 0.38, Hh * 0.32, CLR.DIV_R),
      T(0.85, 0.55, 7.0, 0.30, [p("PROJECT MILESTONE REPORT  ·  CONFIDENTIAL", 9.0, { bold: true, color: CLR.MUTE })]),
      R(0.85, 0.90, 1.40, 0.045, CLR.DIV_L),
      T(0.85, 2.30, 11.6, 0.85, [p(O.title, O.title.length > 30 ? 24.0 : 30.0, { bold: true, color: CLR.INK })], { anchor: "ctr" }),
      T(0.85, 3.16, 10.6, 0.45, [p(O.subtitle, 13.5, { color: CLR.SUB })]),
      R(0.85, 4.30, 11.2, 1.98, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.8 }),
      R(0.85, 4.30, 11.2, 0.04, CLR.INK)
    ];
    badge(els, 0.85, 1.82, 2.00, 0.34, `${T_INFO.name} (${T_INFO.eng})`, CLR.DIV_L, CLR.WHITE, 9.6);
    const pmLead = (c.subStats[0] && c.subStats[0].pm) || "[직접 작성 필요]";
    const mRows = [
      ["사업 기간", `${c.startDate} ~ ${c.endDate}`, "보고 기준일", c.refDate],
      ["고객사 / 주관부서", "[직접 작성 필요: 고객사명 / 주관부서]", "수행사 / 총괄PM", `[직접 작성 필요] / ${pmLead}`],
      ["적용 범위", c.order.join(" · ") || "-", "문서 번호", docNo]
    ];
    mRows.forEach(([k1, v1, k2, v2], i) => {
      const ry = 4.48 + i * 0.54;
      els.push(T(1.05, ry, 1.65, 0.42, [p(k1, 9.2, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
      els.push(T(2.70, ry, 3.70, 0.42, [p(v1, 9.0, { bold: v1.includes("[직접"), color: v1.includes("[직접") ? CLR.MAN_FG : CLR.BODY })], { anchor: "ctr" }));
      els.push(T(6.55, ry, 1.65, 0.42, [p(k2, 9.2, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
      els.push(T(8.20, ry, 3.70, 0.42, [p(v2, 9.0, { bold: v2.includes("[직접"), color: v2.includes("[직접") ? CLR.MAN_FG : CLR.BODY })], { anchor: "ctr" }));
      if (i < 2) els.push(R(1.05, ry + 0.48, 10.8, 0.01, CLR.LINE));
    });
    els.push(T(0.85, 6.72, 11.2, 0.30, [p("※ 앱 내 실적·WBS·요건·VOC·결함 데이터는 자동 반영되며, 수기 항목은 [✎ 직접 작성 필요]로 표기되어 있습니다.", 7.8, { color: CLR.MUTE })]));
    slides.push({ name: "표지", els });
  },

  // 사업 개요 · 거버넌스 · 추진체계
  overview(K) {
    const { c, CLR, R, T, linesP, secHead, head16, drawTable, slides, typeId, T_INFO, cut } = K;
    const km = typeId === "kickoff" ? `${c.projName} 공식 착수 — ${c.order.length}개 서브시스템별 고객-수행 전담 R&R 및 거버넌스 체계 수립`
      : typeId === "completion" ? `${c.projName} 최종 사업 성과 총괄 및 운영 조직 전환·거버넌스 종결 매핑`
      : `${c.projName} 12개월 통합 추진 — ${c.order.length}개 서브시스템별 고객-수행 전담 R&R 및 보고 체계 운영 중`;
    const els = head16("1. 사업 개요 · 거버넌스 및 추진체계", km);
    secHead(els, 0.35, 1.12, 6.15, "사업 개요 및 계약·매출·예산 현황", { manual: true });
    drawTable(els, 0.35, 1.40, 6.15, 2.45, ["구분", "주요 내용"], [
      ["사업명", c.projName],
      ["추진 배경/목적", "[직접 작성 필요: 사업 추진 배경 및 핵심 목표 기재]"],
      ["사업 기간", `${c.startDate} ~ ${c.endDate} (기준일: ${c.refDate})`],
      ["사업 범위", c.subStats.map(s => `${s.code}(${s.weight})`).join(" · ") || "-"],
      ["계약/매출/예산", "[직접 작성 필요: 총 계약금액 OO억원 / 투입 공수 OO M/M / 기성 집행률 OO%]"],
      ["핵심 목표 KPI", "[직접 작성 필요: 정량 목표 KPI 2~3건 기재]"]
    ], [1.35, 4.80], { aligns: ["ctr", "l"], size: 7.8 });

    secHead(els, 0.35, 3.98, 6.15, "거버넌스 · 보고 및 의사소통 체계", { manual: true });
    drawTable(els, 0.35, 4.26, 6.15, 2.75, ["회의체 / 보고", "주기", "참석 대상", "주요 안건"], [
      ["경영진 보고회", "단계별(착수/중간/완료)", "[직접 작성: 고객사 임원/PM]", "전략 방향, 범위 변경(CR), 핵심 의사결정"],
      ["주간 통합공정회의", "매주 정례", "고객사 PMO · 수행 PM/PL", "주간 진척률, 지연 만회대책, 품질·결함 점검"],
      ["서브시스템 실무협의", "수시 (주 1~2회)", "파트별 고객 담당 · 수행 PL", "요건 확정, 인터페이스·화면 설계, 현업 VOC"],
      ["변화관리/운영 협의체", "월 1회 (전환기 격주)", "[직접 작성: 현업/운영팀]", "현업 교육, UAT, Cut-over 및 안정화 준비"]
    ], [1.45, 1.15, 1.55, 2.00], { aligns: ["l", "ctr", "l", "l"], size: 7.4 });

    secHead(els, 6.72, 1.12, 6.26, "서브시스템별 추진조직 및 R&R", { badge: "수행 담당 자동" });
    drawTable(els, 6.72, 1.40, 6.26, 3.65, ["서브시스템", "가중치", "고객사 담당 (직접작성)", "수행사 PL (자동)", "핵심 역할 및 범위"],
      cut(c.subStats, 7, s => [s.code, s.weight, `[직접 작성: ${s.domain} 담당]`, s.pm, s.desc || `${s.domain} 영역 구축`], "개 서브시스템"),
      [0.85, 0.55, 1.45, 1.10, 2.31], { aligns: ["ctr", "ctr", "l", "ctr", "l"], size: 7.4 });

    secHead(els, 6.72, 5.18, 6.26, `${T_INFO.tag} 시점 거버넌스 핵심 안건`, { manual: true });
    els.push(R(6.72, 5.46, 6.26, 1.55, CLR.MAN_BG, { line: CLR.MAN_BD, lineW: 0.8 }));
    els.push(T(6.84, 5.52, 6.02, 1.42, linesP(
      "• [직접 작성 필요] 범위 변경(CR) 및 계약/예산 관련 경영진 승인 안건 기재\n" +
      "• [직접 작성 필요] 투입 인력·조직 변경 사항 및 고객사 현업 전담자(Key-User) 확정 요청\n" +
      "• [직접 작성 필요] 차기 마일스톤 관문 통과 기준 및 의사결정 일정 합의 사항", 7.8, { color: CLR.MAN_FG }), { tight: true }));
    slides.push({ name: "사업개요·거버넌스", els });
  },

  // As-Is vs To-Be 핵심 변화 비교 (착수/중간/완료 전 단계 유지)
  asis(K) {
    const { c, W, CLR, R, T, p, secHead, head16, drawTable, slides, typeId, T_INFO, cut, restHead } = K;
    const stageCol = typeId === "kickoff" ? "착수 목표 검증 기준" : typeId === "completion" ? "최종 개선 성과 (검증 결과)" : "중간 반영 현황 (설계·구현)";
    const km = typeId === "kickoff" ? "전사 영역별 현행 문제점(As-Is)을 진단하고 목표 모델(To-Be) 및 핵심 개선 KPI 기준을 정의함"
      : typeId === "completion" ? "As-Is 대비 To-Be 목표 모델 최종 구현 및 정량·정성 개선 성과 검증 완료"
      : "전사 영역별 목표 모델(To-Be) 설계·구현 반영 현황 및 현장 협의 Gap을 중간 점검함";
    const els = head16(`2. As-Is vs To-Be 핵심 변화 비교 (${T_INFO.tag})`, km);
    secHead(els, 0.35, 1.12, W - 0.70, "서브시스템별 As-Is(현행) vs To-Be(목표) 비교 매트릭스", { manual: true });
    const rows3 = cut(c.subStats, 5, s => [
      `${s.code}\n(${s.domain})`,
      `[직접 작성: ${s.code} 현행 업무·시스템 Pain Point 기재]`,
      s.desc ? `${s.desc}\n[직접 작성: 목표 개선 효과 보완]` : `[직접 작성: ${s.code} 목표 모델(To-Be) 기재]`,
      `• 공정 실적 ${Metrics.f1(s.aProg)}% (계획 ${Metrics.f1(s.pProg)}%, 달성 ${Metrics.rateText(s.rate)})\n• 요건 완료 ${s.reqsDone} / 진행 ${s.reqsProg} / 전체 ${s.reqs.length}건`,
      `[직접 작성: ${s.code} 현장 협의 Gap · 의사결정 사항]`
    ], "개 서브시스템");
    drawTable(els, 0.35, 1.40, W - 0.70, 3.85, ["영역", "As-Is (현행 문제점)", "To-Be (목표 변화 모습)", stageCol, "협의 Gap / 검증 의견"],
      rows3, [0.95, 2.75, 3.05, 2.85, 3.03], { aligns: ["ctr", "l", "l", "l", "l"], size: 7.4 });

    secHead(els, 0.35, 5.38, W - 0.70, `핵심 정량 개선 목표(KPI) ${T_INFO.tag} 기준${restHead(c.subStats, 3)}`, { manual: true });
    c.subStats.slice(0, 3).forEach((s, i) => {
      const kx = 0.35 + i * 4.25;
      els.push(R(kx, 5.66, 4.12, 1.36, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
      els.push(R(kx, 5.66, 4.12, 0.04, i === 0 ? CLR.DIV_L : (i === 1 ? CLR.DIV_R : CLR.INK)));
      els.push(T(kx + 0.12, 5.74, 3.88, 0.24, [p(`${s.code} 핵심 개선 지표 (${s.domain})`, 8.6, { bold: true, color: CLR.INK })], { tight: true }));
      els.push(T(kx + 0.12, 6.00, 3.88, 0.32, [p("[직접 작성: As-Is 수치 → To-Be 목표 수치]", 8.0, { bold: true, color: CLR.MAN_FG })], { tight: true }));
      els.push(T(kx + 0.12, 6.34, 3.88, 0.62, [p(`현재 진척 ${Metrics.f1(s.aProg)}% / 계획 ${Metrics.f1(s.pProg)}% · 요건 ${s.reqs.length}건 관리 중`, 7.4, { color: CLR.SUB })], { tight: true }));
    });
    slides.push({ name: "As-Is vs To-Be", els });
  },

  // 종합 현황 대시보드 (Executive Summary)
  dashboard(K) {
    const { c, W, CLR, R, T, p, linesP, secHead, head16, drawTable, axis, xOf, slides, cut } = K;
    const totalLv = Metrics.rateLevel(c.totalRate);
    const km = `기준일(${c.refDate}) 전체 공정 실적 ${Metrics.f1(c.totalAct)}%(계획 ${Metrics.f1(c.totalPlan)}%, 달성률 ${Metrics.rateText(c.totalRate)}) · 지연 과업 ${c.allDelayed.length}건 · 미결 결함 ${c.allDefsOpen.length}건`;
    const els = head16("3. 종합 현황 대시보드 (Executive Summary)", km);
    const kpis = [
      ["전체 계획 진척률", `${Metrics.f1(c.totalPlan)}%`, `기준일 ${c.refDate}`, CLR.INK],
      ["전체 실적 진척률", `${Metrics.f1(c.totalAct)}%${WeekView.tmpText(c.unconfirmed) ? " (잠정)" : ""}`, `완료 ${c.taskN.done} / 진행 ${c.taskN.prog + c.taskN.late} / 총 ${c.taskN.total}`, CLR.BLUE],
      ["계획 대비 달성률", Metrics.rateText(c.totalRate), c.totalRate === null ? "계획 전" : totalLv === "ok" ? `정상 기준(${Metrics.rateRule(projectConfig).ok}%↑) 충족` : "만회 대책 필요", totalLv === "ok" ? CLR.OK_FG : totalLv === "warn" ? CLR.ORG : CLR.RED],
      ["핵심 지연 과업", `${c.allDelayed.length}건`, c.allDelayed.length ? "집중 만회 관리 대상" : "지연 과업 없음", c.allDelayed.length ? CLR.RED : CLR.OK_FG],
      ["미결 테스트 결함", `${c.allDefsOpen.length}건`, `전체 VOC ${c.vocs.length}건 관리`, c.allDefsOpen.length ? CLR.ORG : CLR.OK_FG]
    ];
    kpis.forEach(([lbl, val, sub, col], i) => {
      const kx = 0.35 + i * 2.55;
      els.push(R(kx, 1.12, 2.43, 0.92, CLR.WHITE, { line: CLR.LINE_D, lineW: 0.8 }));
      els.push(R(kx, 1.12, 0.055, 0.92, col));
      els.push(T(kx + 0.12, 1.16, 2.22, 0.22, [p(lbl, 7.6, { bold: true, color: CLR.SUB })], { tight: true }));
      els.push(T(kx + 0.12, 1.38, 2.22, 0.38, [p(val, 15.5, { bold: true, color: col })], { tight: true }));
      els.push(T(kx + 0.12, 1.78, 2.22, 0.22, [p(sub, 6.9, { color: CLR.MUTE })], { tight: true }));
    });

    // Left: S-Curve Vector Chart
    secHead(els, 0.35, 2.16, 5.85, "월별 공정 S-Curve (계획 vs 실적 추이)", { badge: "WBS 자동" });
    const gx = 0.72, gy = 2.54, gw = 5.35, gh = 2.85;
    els.push(R(0.35, 2.44, 5.85, 3.32, CLR.WHITE, { line: CLR.LINE, lineW: 0.7 }));
    [0, 25, 50, 75, 100].forEach(v => {
      const yy = gy + gh * (1 - v / 100);
      els.push(R(gx, yy, gw, 0.008, CLR.LINE));
      els.push(T(0.30, yy - 0.09, 0.38, 0.18, [p(`${v}%`, 6.8, { color: CLR.MUTE, align: "r" })], { anchor: "ctr", tight: true }));
    });
    // 실제 WBS 로 계산한 월말 계획 · 실적 (대시보드 S-커브와 같은 계산), 눈금 = 프로젝트 실제 기간
    //  기준일의 계획 · 실적도 한 점으로 (기준일이 월말과 겹치면 한 번만)
    const ends = [c.startDate];
    for (let last = DayUtil.monthEnd(c.startDate); last < c.endDate; last = DayUtil.monthEnd(DayUtil.addDays(last, 1))) ends.push(last);
    ends.push(c.endDate);
    if (c.refDate > c.startDate && c.refDate < c.endDate && !ends.includes(c.refDate)) ends.push(c.refDate);
    const pts = WBSEngine.curve(ends.sort(), c.refDate), now = (v, k, total) => 1 - Math.min(100, v.date === c.refDate ? parseFloat(total) || 0 : v[k]) / 100;
    const planPts = pts.map(v => [xOf(v.date), now(v, "plan", c.totalPlan)]);
    const actPts = pts.filter(v => v.actual !== null).map(v => [xOf(v.date), now(v, "actual", c.totalAct)]);
    axis.cells.forEach(c2 => { if (c2.label) els.push(T(gx + gw * c2.x0, gy + gh + 0.04, gw * (c2.x1 - c2.x0), 0.18, [p(c2.label, 6.8, { color: CLR.SUB, align: "ctr" })], { anchor: "ctr", tight: true })); });
    const estTo = pts.reduce((n, v, i) => (v.est ? i : n), -1);
    els.push({ t: "poly", x: gx, y: gy, w: gw, h: gh, pts: planPts, color: "94A3B8", width: 1.8 });
    els.push(...ExecDeck.actualLines({ x: gx, y: gy, w: gw, h: gh, color: CLR.DIV_L, width: 2.5 }, actPts, estTo));
    els.push(T(gx, gy + gh + 0.22, gw, 0.18, [p(`─ 계획 공정률    ─ 실적 공정률 (기준일 ${Metrics.f1(c.totalAct)}%)${estTo >= 0 ? "    점선 = 주별 기록 전의 추정" : ""}`, 7.0, { color: CLR.SUB, align: "ctr" })], { anchor: "ctr", tight: true }));

    // Right: Subsystem Integrated Matrix
    MilestoneDeck._grayFoot(c, els);
    secHead(els, 6.40, 2.16, 6.58, "서브시스템별 진척 · 요구사항 · VOC · 결함 통합 현황", { badge: "전체 자동 집계" });
    const matRows = cut(c.subStats, 6, s => [
      MilestoneDeck._gray(c, s.code, `${s.code} (${s.domain})`), s.weight, ...[`${Metrics.f1(s.pProg)}%`, `${Metrics.f1(s.aProg)}%`, Metrics.rateText(s.rate)].map(v => MilestoneDeck._gray(c, s.code, v)), `${s.delayed.length}건`,
      `${s.reqsDone}/${s.reqs.length}${s.crCnt ? `+CR${s.crCnt}` : ""}`, `VOC${s.vocs.length}/결${s.defsOpen}`, s.status
    ], "개 서브시스템");
    matRows.push(["합계 / 전체", "100%", `${Metrics.f1(c.totalPlan)}%`, `${Metrics.f1(c.totalAct)}%${WeekView.tmpText(c.unconfirmed) ? "(잠정)" : ""}`, Metrics.rateText(c.totalRate), `${c.allDelayed.length}건`,
      `${c.reqN.done}/${c.reqN.total}`, `VOC${c.vocs.length}/결${c.allDefsOpen.length}`, { ok: "정상", warn: "주의", bad: "지연" }[totalLv]]);
    drawTable(els, 6.40, 2.44, 6.58, 3.32, ["서브시스템", "가중치", "계획", "실적", "달성률", "지연", "요건(완/전)", "VOC/결함", "상태"],
      matRows, [1.20, 0.55, 0.52, 0.52, 0.64, 0.52, 0.90, 1.05, 0.68], { size: 7.4, highlightCol: 8 });

    secHead(els, 0.35, 5.88, W - 0.70, "PMO 종합 평가 및 경영진 핵심 보고 사항", { manual: true });
    els.push(R(0.35, 6.16, W - 0.70, 0.86, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
    els.push(T(0.47, 6.20, W - 0.94, 0.78, linesP(
      `• [자동 요약] 기준일(${c.refDate}) 기준 전체 계획 ${Metrics.f1(c.totalPlan)}% 대비 실적 ${Metrics.f1(c.totalAct)}%(달성률 ${Metrics.rateText(c.totalRate)}), 지연 과업 ${c.allDelayed.length}건 관리 중.\n` +
      `• [집중 관리] 지연/주의 서브시스템: ${c.subStats.filter(s => s.status !== "정상").map(s => `${s.code}(${Metrics.rateText(s.rate)}, 지연 ${s.delayed.length}건)`).join(" · ") || "없음(전 파트 정상)"}.\n` +
      "• [직접 작성 필요] 경영진 핵심 보고 코멘트 및 의사결정 요청 요약 기재", 7.7, { color: CLR.BODY }), { tight: true }));
    slides.push({ name: "종합 대시보드", els });
  },

  // 마스터 로드맵 및 주요 마일스톤
  roadmap(K) {
    const { c, W, CLR, R, T, p, linesP, badge, head16, fitPt, axis, xOf, paintKit, drawTrapLane, slides, lv2Pal, restText } = K;
    const els = head16("4. 마스터 로드맵 및 주요 마일스톤",
      `전체 ${c.subStats.length}개 서브시스템 WBS 마스터 일정 — 기준일(${c.refDate}) 진행 단계 맑은 강조 및 병행 트랙 반전 사다리꼴 적용`);
    const lx = 0.35, lw = 1.30, gx = lx + lw + 0.08, gw = 9.75, rx = gx + gw + 0.10, rw = W - rx - 0.35;
    // 눈금 = 프로젝트 실제 기간 (막대와 같은 비율)
    axis.groups.forEach(g => badge(els, gx + gw * g.x0, 1.12, Math.max(0.01, gw * (g.x1 - g.x0) - 0.04), 0.24, g.label, CLR.BG_TH, CLR.INK, 7.6, CLR.LINE_D));
    axis.cells.forEach(c2 => { if (c2.label) els.push(T(gx + gw * c2.x0, 1.38, gw * (c2.x1 - c2.x0), 0.20, [p(c2.label, 7.1, { color: CLR.SUB, align: "ctr" })], { anchor: "ctr", tight: true })); });
    els.push(R(gx, 1.59, gw, 0.015, CLR.LINE_D));
    els.push(T(rx, 1.34, rw, 0.24, [p("진척 · 상태", 7.6, { bold: true, color: CLR.SUB, align: "ctr" })], { anchor: "ctr", tight: true }));

    // 주요 마일스톤: 주간보고 로드맵과 같은 자리 잡기 (ExecDeck._paint msPlace — 겹치면 아랫줄, 줄 수만큼 띠가 높아짐)
    const ms = paintKit().msPlace(c.milestones, gx, gw), msBandH = Math.max(0.44, 0.06 + ms.rows * 0.19);
    els.push(R(lx, 1.65, W - 0.70, msBandH, CLR.BG_SUB, { line: CLR.LINE, lineW: 0.6 }));
    els.push(R(lx, 1.65, 0.05, msBandH, CLR.DIV_L));
    els.push(T(lx + 0.08, 1.65, lw - 0.10, msBandH, [p("주요 마일스톤", 8.0, { bold: true, color: CLR.INK, align: "ctr" })], { anchor: "ctr", tight: true }));
    ms.pos.forEach(q => {
      const ry = 1.70 + q.row * 0.19;
      els.push(R(q.mx - 0.045, ry + 0.04, 0.09, 0.09, q.past ? "94A3B8" : CLR.DIV_L, { shape: "diamond" }));
      els.push(T(q.lxMs, ry - 0.01, q.lblW, 0.19, [p(q.lbl, fitPt(q.lbl, q.lblW, 0.19, 7.0, 5.4), { bold: !q.past, color: q.past ? CLR.SUB : CLR.INK, align: q.placeLeft ? "r" : "l" })], { anchor: "ctr", tight: true }));
    });
    const laneTop = 1.65 + msBandH + 0.07;

    const showSubs = c.subStats.slice(0, 5);
    // 레인은 6.37in 안에서 끝남 — 아래 기준일 꼬리표 · 범례와 겹치지 않게 (마일스톤 줄이 늘면 레인이 낮아짐)
    const laneH = Math.min(1.00, (6.37 - laneTop + 0.07) / Math.max(1, showSubs.length) - 0.07);
    showSubs.forEach((s, idx) => {
      const ly = laneTop + idx * (laneH + 0.07);
      els.push(R(lx, ly, lw + 0.08 + gw, laneH, CLR.WHITE, { line: CLR.LINE, lineW: 0.7 }));
      els.push(R(lx, ly, 0.05, laneH, CLR.DIV_R));
      els.push(T(lx + 0.10, ly + 0.08, lw - 0.14, 0.28, [p(s.code, 10.0, { bold: true, color: CLR.INK })], { tight: true }));
      els.push(T(lx + 0.10, ly + 0.38, lw - 0.14, laneH - 0.42, linesP(`${s.domain}\n${s.pm}`, 7.1, { color: CLR.SUB }), { tight: true }));
      axis.cells.slice(1).forEach(c2 => els.push(R(gx + gw * c2.x0, ly + 0.04, 0.008, laneH - 0.08, CLR.BG_TH)));
      drawTrapLane(els, gx, ly, gw, laneH, s.code);
      els.push(R(rx, ly, rw, laneH, CLR.WHITE, { line: CLR.LINE, lineW: 0.7 }));
      const stBg = s.status === "지연" ? CLR.RED_BG : s.status === "주의" ? CLR.ORG_BG : CLR.OK_BG;
      const stFg = s.status === "지연" ? CLR.RED : s.status === "주의" ? CLR.ORG : CLR.OK_FG;
      badge(els, rx + 0.08, ly + 0.16, rw - 0.16, 0.26, `${s.status} · ${Metrics.rateText(s.rate)}`, stBg, stFg, 7.6);
      els.push(T(rx + 0.04, ly + 0.48, rw - 0.08, 0.38, [p(`실적 ${Metrics.f1(s.aProg)}% / 계획 ${Metrics.f1(s.pProg)}%`, 7.1, { color: CLR.SUB, align: "ctr" })], { anchor: "ctr", tight: true }));
    });
    const refX = gx + gw * xOf(c.refDate);
    const totalLaneH = (laneTop - 1.62) + showSubs.length * (laneH + 0.07) - 0.04;   // 기준일 선: 마일스톤 띠부터 마지막 레인 끝까지
    els.push(R(refX, 1.62, 0.022, totalLaneH, CLR.REF));
    badge(els, refX - 0.52, 1.62 + totalLaneH + 0.02, 1.04, 0.23, `기준일 ${c.refDate.slice(5)}`, CLR.REF, CLR.WHITE, 7.3);
    lv2Pal.forEach((st, i) => {
      const bx = 0.35 + i * 1.08;
      els.push(R(bx, 6.82, 0.15, 0.12, st.bg, { line: st.bd, lineW: 0.8 }));
      els.push(T(bx + 0.19, 6.79, 0.82, 0.18, [p(`Lv2 ${i + 1}단계`, 7.0, { color: CLR.SUB })], { anchor: "ctr", tight: true }));
    });
    const laneRest = restText(c.subStats, 5, "개 서브시스템");
    if (laneRest) els.push(T(W - 2.55, 6.79, 2.20, 0.18, [p(laneRest, 7.4, { color: CLR.MUTE, align: "r" })], { anchor: "ctr", tight: true }));
    els.push(T(5.90, 6.79, 4.8, 0.18, [p("※ 기준일 진행 단계는 맑은 채도 1톤 강조 + 1.6pt 테두리 적용", 7.0, { color: CLR.MUTE })], { anchor: "ctr", tight: true }));
    slides.push({ name: "마스터 로드맵", els });
  },

  // 전사 요구사항 · VOC · 품질(결함) 현황
  reqvoc(K) {
    const { c, CLR, R, T, p, linesP, secHead, head16, drawTable, slides, cut, restText, restHead } = K;
    const km = `요구사항 ${c.reqN.total}건(완료 ${c.reqN.done}, 진행 ${c.reqN.prog}) · 현업 VOC ${c.vocs.length}건 · 미결 결함 ${c.allDefsOpen.length}건 관리 현황`;
    const els = head16("5. 전사 요구사항 · 현업 VOC · 품질(결함) 현황", km);
    secHead(els, 0.35, 1.12, 6.15, "서브시스템별 요구사항 및 변경(CR) 현황", { badge: "요구사항 자동" });
    const rRows = cut(c.subStats, 6, s => [
      s.code, String(s.reqs.length), String(s.reqsDone), String(s.reqsProg),
      String(s.reqsWait), String(s.crCnt),
      s.reqs.slice(0, 2).map(r => r.name).concat(restText(s.reqs, 2) || []).join(" / ") || "-"
    ], "개 서브시스템");
    rRows.push(["합계", String(c.reqN.total), String(c.reqN.done), String(c.reqN.prog),
      String(c.reqN.wait), String(c.reqN.added), "삭제·중복 항목 제외 기준"]);
    drawTable(els, 0.35, 1.40, 6.15, 2.35, ["파트", "전체", "완료", "진행", "대기/보류", "CR", "주요 요구사항"],
      rRows, [0.75, 0.45, 0.45, 0.45, 0.68, 0.42, 2.95], { aligns: ["ctr", "ctr", "ctr", "ctr", "ctr", "ctr", "l"], size: 7.4 });

    // Visual horizontal progress bars for Req/VOC
    secHead(els, 0.35, 3.88, 6.15, `서브시스템별 요구사항 착수·완료율 및 VOC 처리 현황${restHead(c.subStats, 5)}`, { badge: "자동 시각화" });
    els.push(R(0.35, 4.16, 6.15, 2.86, CLR.WHITE, { line: CLR.LINE, lineW: 0.7 }));
    c.subStats.slice(0, 5).forEach((s, i) => {
      const by = 4.30 + i * 0.52;
      const reqPct = Metrics.pct(s.reqsDone + s.reqsProg, s.reqs.length);
      const vocPct = Metrics.pct(s.vocsDone, s.vocs.length);
      els.push(T(0.48, by, 0.78, 0.38, [p(s.code, 8.2, { bold: true, color: CLR.INK })], { anchor: "ctr", tight: true }));
      els.push(R(1.32, by + 0.04, 3.60, 0.13, CLR.BG_TH, { shape: "round" }));
      if (reqPct > 0) els.push(R(1.32, by + 0.04, Math.max(0.08, 3.60 * reqPct / 100), 0.13, CLR.INK, { shape: "round" }));
      els.push(T(5.00, by, 1.40, 0.18, [p(`요건 착수 ${Metrics.pctText(s.reqsDone + s.reqsProg, s.reqs.length)}`, 6.8, { color: CLR.INK })], { anchor: "ctr", tight: true }));
      els.push(R(1.32, by + 0.22, 3.60, 0.13, CLR.BG_TH, { shape: "round" }));
      if (vocPct > 0) els.push(R(1.32, by + 0.22, Math.max(0.08, 3.60 * vocPct / 100), 0.13, CLR.DIV_R, { shape: "round" }));
      els.push(T(5.00, by + 0.19, 1.40, 0.18, [p(`VOC 완료 ${Metrics.pctText(s.vocsDone, s.vocs.length)}`, 6.8, { color: CLR.SUB })], { anchor: "ctr", tight: true }));
    });

    secHead(els, 6.72, 1.12, 6.26, "주요 현업 VOC · 결함 · 이슈 조치 현황", { badge: "VOC/결함 자동" });
    const topVocs = c.vocs.slice().sort((a, b) => (Number(Metrics.isDone(a)) - Number(Metrics.isDone(b))) || (Number(Metrics.judgeOf(b) === "오류") - Number(Metrics.judgeOf(a) === "오류")));
    const vRows = topVocs.length ? cut(topVocs, 8, v => [
      v.id || "-", v.system || "-", Metrics.judgeOf(v) === "오류" ? `오류(${v.severity || "보통"})` : (Metrics.judgeOf(v)),
      String(v.title || ""), v.status || "-", String(v.dueDate || "-").slice(5), String(v.action || "-")
    ]) : [["-", "-", "-", "등록된 VOC/결함 항목 없음", "정상", "-", "-"]];
    drawTable(els, 6.72, 1.40, 6.26, 4.30, ["ID", "파트", "유형", "요청 · 결함 내용", "상태", "목표", "조치 현황"],
      vRows, [0.85, 0.50, 0.78, 1.68, 0.50, 0.55, 1.40], { aligns: ["ctr", "ctr", "ctr", "l", "ctr", "ctr", "l"], size: 7.1, highlightCol: 4 });

    secHead(els, 6.72, 5.82, 6.26, "품질 검증 및 테스트 완료 기준", { manual: true });
    els.push(R(6.72, 6.10, 6.26, 0.92, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
    els.push(T(6.84, 6.14, 6.02, 0.84, linesP(
      "• 통합테스트 및 사용자 인수테스트(UAT) 전 치명/높음 등급 결함 조치율 100% 달성 기준 적용\n" +
      "• [직접 작성 필요] 성능·보안·데이터 정합성 검증 목표치 및 고객사 품질팀 검수 기준 기재", 7.6, { color: CLR.BODY }), { tight: true }));
    slides.push({ name: "요구사항·VOC·결함", els });
  },

  // 지연 · 핵심 이슈 · 리스크 및 만회 대책
  risk(K) {
    const { c, W, CLR, R, T, p, secHead, head16, drawTable, slides, cut } = K;
    const km = c.allDelayed.length ? `핵심 지연 과업 ${c.allDelayed.length}건 식별 — 원인 분석 및 단기 만회 대책 수립 완료, 경영진 의사결정 안건 병행 보고`
      : "현재 기준일 대비 지연 과업 0건 — 하반기 주요 리스크 사전 예방 및 경영진 의사결정 안건 중심 관리";
    const els = head16("6. 지연 과업 · 핵심 리스크 및 만회 대책", km);
    secHead(els, 0.35, 1.12, W - 0.70, "핵심 지연 과업 상세 및 만회 대책 (WBS 자동 집계)", { badge: "지연 과업 자동" });
    const dRows = c.allDelayed.length ? cut(c.allDelayed, 6, t => [
      t.id || "-", t.system || "-", t.name || "-", `${Metrics.f1(t.pProg)}% / ${Metrics.f1(t.aProg)}%`,
      "[직접 작성: 지연 원인 요약]", "[직접 작성: 만회 대책 및 인력/일정 조치]", t.pEnd || "-", Who.name(t.owner) || "-"
    ]) : [["-", "전체", "현재 기준일 대비 지연 과업 없음", "정상", "-", "계획 일정 준수 관리 중", "-", "-"]];
    drawTable(els, 0.35, 1.40, W - 0.70, 2.38, ["WBS ID", "파트", "지연 과업명", "계획/실적", "지연 원인", "만회 대책 및 조치", "예정일", "담당"],
      dRows, [0.75, 0.55, 2.30, 0.90, 2.65, 3.15, 0.95, 0.95], { aligns: ["ctr", "ctr", "l", "ctr", "l", "l", "ctr", "ctr"], size: 7.4, highlightCol: 3 });

    secHead(els, 0.35, 3.92, 6.25, "핵심 리스크 및 사전 예방 방안", { manual: true });
    drawTable(els, 0.35, 4.20, 6.25, 2.82, ["등급", "영역", "리스크 내용", "사전 예방 / 대응 방안"], [
      ["높음", "일정", "[직접 작성: 핵심 연계/설계 지연 리스크]", "[직접 작성: 단기 만회 인력/일정 대책]"],
      ["높음", "기술", "[직접 작성: 인터페이스·데이터 정합성 리스크]", "[직접 작성: 사전 파일럿 및 부하 검증]"],
      ["중간", "현업", "[직접 작성: 현업 테스트/교육 참여 부족]", "[직접 작성: Key-User 사전 지정 및 프로토타입 공개]"],
      ["중간", "운영", "[직접 작성: 오픈 직후 장애 및 초기 혼선]", "[직접 작성: 병행 운영 및 합동 상황실 가동]"]
    ], [0.60, 0.65, 2.30, 2.70], { aligns: ["ctr", "ctr", "l", "l"], size: 7.4, highlightCol: 0 });

    secHead(els, 6.80, 3.92, 6.18, "고객사 경영진 의사결정 및 지원 요청 안건", { manual: true });
    els.push(R(6.80, 4.20, 6.18, 2.82, CLR.MAN_BG, { line: CLR.MAN_BD, lineW: 0.9 }));
    ["안건 1. 범위 변경(CR) 및 우선순위 의사결정", "안건 2. 테스트 환경·인프라 및 현장 접근 협조", "안건 3. 현업 Key-User 및 변화관리·교육 참여 지원"].forEach((at, i) => {
      const ay = 4.30 + i * 0.88;
      els.push(R(6.94, ay, 5.90, 0.78, CLR.WHITE, { line: CLR.LINE_D, lineW: 0.6 }));
      els.push(R(6.94, ay, 0.05, 0.78, CLR.MAN_BD));
      els.push(T(7.06, ay + 0.04, 5.70, 0.22, [p(at, 8.2, { bold: true, color: CLR.INK })], { tight: true }));
      els.push(T(7.06, ay + 0.28, 5.70, 0.46, [p("[직접 작성 필요: 구체적 요청 내용, 의사결정 희망 기한 및 미결정 시 영향도 기재]", 7.4, { color: CLR.MAN_FG })], { tight: true }));
    });
    slides.push({ name: "지연·리스크·의사결정", els });
  },

  // 운영 · 안정화 · 변화관리(CM) 계획 (단계별 맞춤)
  ops(K) {
    const { CLR, R, T, p, linesP, manualTag, head16, slides, typeId } = K;
    const cmTitle = typeId === "kickoff" ? "7. 운영 · 안정화 · 변화관리(CM) 사전 계획"
      : typeId === "completion" ? "7. 운영 이관 · 안정화 및 변화관리(CM) 실행 현황"
      : "7. 운영 · 안정화 · 변화관리(CM) 중간 준비 현황";
    const cmKm = typeId === "kickoff" ? "초기부터 현업 참여(Key-User)·교육·운영 이관 체계를 사전 설계해 오픈 후 현장 정착 리스크를 최소화함"
      : typeId === "completion" ? "전사 시스템 오픈 완료에 따른 합동 안정화 상황실 가동, SLA 장애 대응 및 현업 교육·운영 이관을 체계적으로 수행함"
      : "단순 오픈을 넘어 현장 정착을 목표로, 하반기 변화관리(교육·소통)·Cut-over·안정화(SLA) 체계를 조기 수립함";
    const els = head16(cmTitle, cmKm);
    const colsCm = [
      ["① 변화관리(CM) · 현업 교육", CLR.DIV_L, [
        ["현업 참여 (Key-User)", "[직접 작성 필요: 파트별 현업 Key-User 명단 및 참여 일정]\n프로토타입 선체험 및 현장 요구(VOC) 조기 반영으로 수용도 제고"],
        ["맞춤형 교육 로드맵", "• 관리자/반장 선행 교육 (UAT 연계)\n• 현장 사용자 실습 교육 (교대조별 분할 실시)\n• 운영자 기술 전수 및 매뉴얼 배포"],
        ["현장 소통 · 정착 점검", "현업 문의 채널(헬프데스크/메신저) 운영 및 오픈 후 사용률·정착도 주간 모니터링"]
      ]],
      ["② Cut-over · 데이터 이관 · 오픈", CLR.DIV_R, [
        ["기준정보 · 데이터 이관", "[직접 작성 필요: 레거시 기준정보 정제 담당 및 일정]\n사전 모의 이관(리허설) 3회 수행 후 데이터 정합성 100% 검증"],
        ["단계적 오픈 전략", "• 파일럿 라인/파트 선검증 후 전사 확대 적용\n• 오픈 초기 2주간 기존 업무-신규 시스템 병행 검증 운영"],
        ["비상 복구 (Rollback)", "[직접 작성 필요: 치명 장애 시 2시간 내 구 시스템 복귀 기준 및 최종 의사결정권자]"]
      ]],
      ["③ 오픈 후 안정화 · 운영 전환(SLA)", CLR.INK, [
        ["집중 안정화 조직", "[직접 작성 필요: 안정화 기간(예: 4~5주), 수행사 상주 인원 및 고객사 합동 상황실 비상연락망]"],
        ["장애 대응 SLA 기준", "• 긴급(업무중단): 15분 내 인지 / 2시간 내 복구\n• 일반(기능오류): 1시간 내 인지 / 당일 조치\n• 단순문의: 헬프데스크 상시 지원"],
        ["운영 이관 완료 조건", "① 치명/높음 결함 0건  ② 운영자 단독 장애대응 훈련 통과\n③ 운영 매뉴얼·소스·계정 인수인계 확인 완료"]
      ]]
    ];
    colsCm.forEach(([ct, ac, blks], idx) => {
      const cx = 0.35 + idx * 4.25, cw = 4.12;
      els.push(R(cx, 1.12, cw, 5.90, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.8 }));
      els.push(R(cx, 1.12, cw, 0.36, ac));
      els.push(T(cx + 0.12, 1.14, cw - 0.24, 0.32, [p(ct, 9.0, { bold: true, color: CLR.WHITE })], { anchor: "ctr", tight: true }));
      manualTag(els, cx + cw - 1.14, 1.54);
      blks.forEach(([bt, bd], bi) => {
        const by = 1.82 + bi * 1.68;
        els.push(R(cx + 0.12, by, cw - 0.24, 1.56, CLR.WHITE, { line: CLR.LINE, lineW: 0.7 }));
        els.push(T(cx + 0.22, by + 0.06, cw - 0.44, 0.24, [p(`■ ${bt}`, 8.3, { bold: true, color: CLR.INK })], { tight: true }));
        els.push(T(cx + 0.22, by + 0.32, cw - 0.44, 1.18, linesP(bd, 7.5, { color: CLR.BODY }), { tight: true }));
      });
    });
    slides.push({ name: "운영·안정화·변화관리", els });
  },

  // 서브시스템별 상세 현황 (담당자별 1장)
  subsys(K) {
    const { c, W, CLR, R, T, p, linesP, secHead, head16, drawTable, axis, xOf, drawTrapLane, slides, T_INFO, moreRow, restText } = K;
    c.subStats.forEach((s, sIdx) => {
      const km = `계획 ${Metrics.f1(s.pProg)}% 대비 실적 ${Metrics.f1(s.aProg)}%(달성률 ${Metrics.rateText(s.rate)}, ${s.status}) · 지연 ${s.delayed.length}건 · 요건 ${s.reqsDone}/${s.reqs.length}건 · 미결 결함 ${s.defsOpen}건`;
      const els = head16(`8-${sIdx + 1}. 서브시스템 상세 현황 — ${s.code} (${s.domain})`, km);

      // Top owner strip + 4 KPIs
      els.push(R(0.35, 1.10, 5.45, 0.62, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
      els.push(T(0.45, 1.13, 5.25, 0.26, [p(`고객사 담당: [직접 작성 필요: ${s.domain} 담당자]`, 7.9, { bold: true, color: CLR.MAN_FG })], { anchor: "ctr", tight: true }));
      els.push(T(0.45, 1.40, 5.25, 0.26, [p(`수행사 담당: ${s.pm}  |  도메인: ${s.domain} (가중치 ${s.weight})`, 7.9, { color: CLR.INK })], { anchor: "ctr", tight: true }));
      const sKpis = [
        ["계획 / 실적", `${Metrics.f1(s.pProg)}% / ${Metrics.f1(s.aProg)}%`, CLR.INK],
        ["달성률 / 상태", `${Metrics.rateText(s.rate)} (${s.status})`, s.status === "지연" ? CLR.RED : s.status === "주의" ? CLR.ORG : CLR.OK_FG],
        ["지연 과업", `${s.delayed.length}건`, s.delayed.length ? CLR.RED : CLR.OK_FG],
        ["요건 / 결함", `완${s.reqsDone}·진${s.reqsProg} / 결${s.defsOpen}`, s.defsOpen ? CLR.RED : CLR.INK]
      ];
      sKpis.forEach(([kl, kv, col], ki) => {
        const kx = 5.95 + ki * 1.77;
        els.push(R(kx, 1.10, 1.69, 0.62, CLR.WHITE, { line: CLR.LINE_D, lineW: 0.7 }));
        els.push(T(kx + 0.08, 1.13, 1.53, 0.20, [p(kl, 7.1, { color: CLR.MUTE })], { tight: true }));
        els.push(T(kx + 0.08, 1.35, 1.53, 0.32, [p(kv, 9.4, { bold: true, color: col })], { anchor: "ctr", tight: true }));
      });

      // Mini Roadmap
      secHead(els, 0.35, 1.82, W - 0.70, `${s.code} 추진 로드맵 (${c.startDate.slice(0, 7)} ~ ${c.endDate.slice(0, 7)} · 기준일 ${c.refDate.slice(5)} 진행 단계 강조)`, { badge: "WBS 자동" });
      const rmX = 0.35, rmW = W - 0.70;
      axis.cells.forEach(c2 => { if (c2.label) els.push(T(rmX + rmW * c2.x0, 2.08, rmW * (c2.x1 - c2.x0), 0.18, [p(c2.label, 6.9, { color: CLR.MUTE, align: "ctr" })], { anchor: "ctr", tight: true })); });
      els.push(R(rmX, 2.26, rmW, 1.14, CLR.WHITE, { line: CLR.LINE, lineW: 0.7 }));
      drawTrapLane(els, rmX, 2.26, rmW, 1.14, s.code);
      els.push(R(rmX + rmW * xOf(c.refDate), 2.22, 0.02, 1.22, CLR.REF));

      // Bottom Left: As-Is->To-Be & Ops/CM
      secHead(els, 0.35, 3.54, 6.10, `${s.code} As-Is → To-Be 핵심 변화 및 ${T_INFO.tag} 검증`, { manual: true });
      els.push(R(0.35, 3.82, 6.10, 1.48, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
      els.push(T(0.47, 3.88, 5.86, 1.36, linesP(
        `• 추진 범위: ${s.desc || s.code}\n` +
        `• [직접 작성 필요] As-Is(현행 문제) → To-Be(목표 개선) 핵심 변화 포인트 기재\n` +
        `• 현재 실적: 공정 ${Metrics.f1(s.aProg)}% / 요건 ${s.reqsDone}건 완료 · ${s.reqsProg}건 진행 중`, 7.8, { color: CLR.BODY }), { tight: true }));

      secHead(els, 0.35, 5.42, 6.10, `${s.code} 운영 이관 · 안정화 · 변화관리 체크포인트`, { manual: true });
      els.push(R(0.35, 5.70, 6.10, 1.32, CLR.MAN_BG, { line: CLR.MAN_BD, lineW: 0.8 }));
      els.push(T(0.47, 5.76, 5.86, 1.20, linesP(
        `• [직접 작성 필요] ${s.code} 현업 교육·UAT 대상자 및 운영 담당자 이관 일정 기재\n` +
        `• [직접 작성 필요] 오픈 전 데이터 정제/전환 및 안정화 기간 집중 점검 항목 기재`, 7.7, { color: CLR.MAN_FG }), { tight: true }));

      // Bottom Right: Delays / VOC / Defects & Next Plan
      secHead(els, 6.68, 3.54, 6.30, `${s.code} 주요 지연 · 이슈 · VOC 및 조치 계획`, { badge: "자동 집계" });
      const issRows = [];
      s.delayed.slice(0, 2).forEach(t => issRows.push([`지연 ${t.id}`, t.name, `실적 ${Metrics.f1(t.aProg)}% · 만회 조치 중`]));
      s.vocs.filter(v => !Metrics.isDone(v)).slice(0, 3 - issRows.length).forEach(v => issRows.push([v.id || "VOC", v.title || "-", v.action || v.status || "-"]));
      const openVocs = s.vocs.filter(v => !Metrics.isDone(v)), late = Math.min(2, s.delayed.length);
      issRows.push(...moreRow([["지연 Task", s.delayed.length - late], ["VOC", openVocs.length - (issRows.length - late)]]));
      if (!issRows.length) issRows.push(["정상", "현재 미결 지연·이슈 없음", "계획 일정 정상 추진 중"]);
      drawTable(els, 6.68, 3.82, 6.30, 2.15, ["구분 / ID", "핵심 이슈 · 지연 내용", "조치 계획 / 상태"],
        issRows, [1.35, 2.95, 2.00], { aligns: ["ctr", "l", "l"], size: 7.4, highlightCol: 0 });

      secHead(els, 6.68, 6.08, 6.30, "차기 핵심 추진 계획", { badge: "WBS 자동" });
      const upTasks = WBSEngine.tasksOf(c.wbs).filter(t => t.system === s.code && !Metrics.isDone(t));
      const nextStr = upTasks.length ? upTasks.slice(0, 3).map(t => `• ${t.name} (${String(t.pEnd || "").slice(5)} 목표, ${Metrics.f1(t.aProg)}%)`).concat(restText(upTasks, 3) || []).join("\n") : "• 잔여 과업 완료 및 운영 이관 점검";
      els.push(R(6.68, 6.36, 6.30, 0.66, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
      els.push(T(6.78, 6.39, 6.10, 0.60, linesP(nextStr, 7.3, { color: CLR.BODY }), { tight: true }));

      slides.push({ name: `상세-${s.code}`, els });
    });
  },

  // 향후 추진 일정 및 고객사 협조 요청사항
  next(K) {
    const { c, CLR, R, T, linesP, secHead, head16, drawTable, slides, typeId, T_INFO, TH, moreRow } = K;
    const km = typeId === "completion" ? "시스템 오픈 후 집중 안정화(1~3개월) 및 운영팀 완전 이관, 향후 고도화(Phase 2) 과제 제언"
      : `잔여 마일스톤(${c.milestones.filter(m => m.date >= c.refDate).length}건) 준수를 위한 단계별 집중 일정 및 고객사 협조 요청사항`;
    const els = head16("9. 향후 추진 일정 및 고객사 협조 요청사항", km);

    secHead(els, 0.35, 1.12, 6.35, "주요 마일스톤 및 단계별 향후 추진 일정", { badge: "마일스톤 자동" });
    // 7건이 넘으면 지난 마일스톤부터 뺌 (향후 일정 장이므로 앞으로의 것이 먼저 보이게)
    const upFrom = c.milestones.filter(m => m.date < c.refDate).length, msList = c.milestones.slice(Math.max(0, Math.min(upFrom, c.milestones.length - 7)));
    const msRows = c.milestones.length ? msList.slice(0, 7).map(m => [
      m.date || "-", m.scope || "전체", m.name || "-", m.note || (m.date <= c.refDate ? "완료 / 점검" : "추진 예정")
    ]).concat(moreRow([["지난 마일스톤", c.milestones.length - msList.length], ["이후 마일스톤", msList.length - 7]])) : [[c.endDate, "전체", "최종 오픈 및 안정화", "목표 일정 준수"]];
    drawTable(els, 0.35, 1.40, 6.35, 5.62, ["목표 일자", "범위", "마일스톤 / 관문", "핵심 추진 내용"],
      msRows, [1.05, 0.75, 1.95, 2.60], { aligns: ["ctr", "ctr", "l", "l"], size: 7.6 });

    secHead(els, 6.92, 1.12, 6.06, "고객사 의사결정 및 현업 협조 요청사항", { manual: true });
    drawTable(els, 6.92, 1.40, 6.06, 3.75, ["우선", "분야", "구체적 협조 요청 내용", "희망 기한", "고객 주관"], [
      ["긴급", "범위/CR", "[직접 작성: 추가 요건(CR) 공식 범위 승인]", "[직접 작성]", "[직접 작성]"],
      ["긴급", "인프라", "[직접 작성: 연계/통합테스트 환경 및 계정 개통]", "[직접 작성]", "[직접 작성]"],
      ["상", "현장/설비", "[직접 작성: 시운전·연동 테스트 현장 접근 협조]", "[직접 작성]", "[직접 작성]"],
      ["상", "변화관리", "[직접 작성: 현업 Key-User 및 UAT/교육 일정 확정]", "[직접 작성]", "[직접 작성]"],
      ["중", "기준정보", "[직접 작성: 이관 대상 마스터 데이터 사전 정제]", "[직접 작성]", "[직접 작성]"],
      ["중", "운영이관", "[직접 작성: 합동 안정화 상황실 및 운영 담당자 지정]", "[직접 작성]", "[직접 작성]"]
    ], [0.52, 0.85, 2.74, 0.90, 1.05], { aligns: ["ctr", "ctr", "l", "ctr", "ctr"], size: 7.4, highlightCol: 0 });

    secHead(els, 6.92, 5.30, 6.06, "보고서 편집 및 제출 안내", { badge: "안내" });
    els.push(R(6.92, 5.58, 6.06, 1.44, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
    els.push(T(7.04, 5.64, 5.82, 1.32, linesP(
      "• 노란색 음영 및 [✎ 직접 작성 필요] 표기 항목은 앱 외부 정보(매출/예산·거버넌스·고객 담당자·As-Is/To-Be·운영/변화관리)로 제출 전 PM/PL이 보완합니다.\n" +
      "• WBS 진척률, S-Curve, 마스터/서브시스템 로드맵, 요구사항·VOC·결함·지연 표는 현재 프로젝트 데이터에서 자동 생성되었습니다.\n" +
      `• 현재 적용 양식: 16:9 와이드 고밀도 · ${T_INFO.name} · ${TH.name}`, 7.5, { color: CLR.BODY }), { tight: true }));
    slides.push({ name: "향후일정·협조요청", els });
  }
};

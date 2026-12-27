// 주간보고 PPT 장표 부품: 진척 · 일정 장표 — 종합 진척 · S-커브 · 로드맵 · 단계별 매트릭스 (ExecDeck.SLIDES — 도구 K 는 deck-kit.js)
Object.assign(ExecDeck.SLIDES, {
  summary(K) {
    const { c, opt, D } = K;
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateLevel, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones } = K;
    // Slide 2: Executive Summary
    if (on("summary")) {
      mark("종합 진척 현황 (Executive Summary)");
      const totalP = num(c.m.totalPlan), totalA = num(c.m.totalActual);
      const achv = parseFloat(c.m.achieveRate) || (totalP > 0 ? Math.round((totalA / totalP) * 1000) / 10 : 100);
      const gap = Math.round((totalA - totalP) * 10) / 10;
      const delCnt = delayedList.length || 0;
      const okSys = rows.filter(r => rateLevel(Metrics.achv(num(r[6]), num(r[7]))) === "ok" && (parseInt(r[9], 10) || 0) === 0).length;
      const warnSys = Math.max(0, rows.length - okSys);
      const headSt = statusInfo(achv, 0);
      const nextMs = milestones.find(x => x.date && x.date >= refDate) || milestones[0];
      const dDay = nextMs && nextMs.date ? Math.ceil((new Date(nextMs.date) - new Date(refDate)) / 86400000) : null;
      const bl = c.data.baseline;   // 기준선 대비 (주간보고 스냅샷 — 작성 완료 시점 값)

      const els = headA4(`종합 진척 현황 — 전사 달성률 ${achv}% (${headSt.label}), 계획 ${Math.round(totalP)}% 대비 실적 ${Math.round(totalA)}%`);
      const kpis = [
        { title: "종합 공정 진척률", pill: headSt.label, pFg: headSt.fg, pBg: headSt.bg, valCol: CLR.INK, val: `${Math.round(totalA)}%`, sub: `계획 ${Math.round(totalP)}% 대비 ${gap >= 0 ? "+" : ""}${gap}%p · 달성률 ${achv}%` + (bl && bl.has && bl.plan !== null && bl.plan !== undefined ? ` · 기준선 계획 ${bl.plan}% (SPI ${bl.spi === null ? "-" : bl.spi.toFixed(2)})` : ""), prog: Math.min(100, totalA), barCol: CLR.DIV_L },
        { title: "서브시스템 상태", pill: warnSys ? `주의 ${warnSys}` : "정상", pFg: warnSys ? CLR.WARN : CLR.INK, pBg: warnSys ? CLR.ORG_BG : CLR.OK_BG, valCol: CLR.INK, val: `${okSys}/${rows.length || c.order.length} 정상`, sub: rows.map(r => `${r[1]}(${r[8] || "-"})`).slice(0, 4).join(" · ") || "-", prog: rows.length ? Math.round((okSys / rows.length) * 100) : 100, barCol: "374151" },
        { title: "지연 Task 현황", pill: delCnt > 0 ? "관리 필요" : "지연 없음", pFg: delCnt > 0 ? CLR.RED : CLR.INK, pBg: delCnt > 0 ? CLR.RED_BG : CLR.OK_BG, valCol: delCnt > 0 ? CLR.RED : CLR.INK, val: `${delCnt}건`, sub: delayedList.slice(0, 3).map(d => `${d.system}(${d.aProg - d.pProg}%p)`).join(" · ") || "지연 과업 없음", prog: null },
        { title: "다음 주요 마일스톤", pill: dDay !== null ? (dDay <= 14 ? "임박" : "예정") : "미등록", pFg: dDay !== null && dDay <= 14 ? CLR.WARN : CLR.SUB, pBg: CLR.BG_TH, valCol: CLR.INK, val: dDay !== null ? (dDay >= 0 ? `D-${dDay}` : `D+${Math.abs(dDay)}`) : "-", sub: nextMs ? `${String(nextMs.date || "").slice(2).replace(/-/g, ".")} ${nextMs.name}` : "마일스톤 없음", prog: null }
      ];
      kpis.forEach((k, i) => {
        const x = 0.36 + i * 2.58, y = 0.84, cw = 2.44, ch = 1.16;
        els.push(R(x, y, cw, ch, "FFFFFF", { shape: "round", line: CLR.LINE_D }));
        els.push(T(x + 0.12, y + 0.08, 1.55, 0.22, [p(k.title, TYPO.TH, { bold: true, color: CLR.SUB })], { anchor: "ctr" }));
        els.push(R(x + cw - 0.72, y + 0.09, 0.60, 0.20, k.pBg, { shape: "round", pill: true }));
        els.push(T(x + cw - 0.72, y + 0.09, 0.60, 0.20, [p(k.pill, TYPO.CAP, { bold: true, color: k.pFg, align: "ctr" })], { anchor: "ctr" }));
        els.push(T(x + 0.12, y + 0.32, cw - 0.24, 0.38, [p(k.val, TYPO.KPI - 2, { bold: true, color: k.valCol })], { anchor: "ctr" }));
        if (k.prog !== null) {
          els.push(R(x + 0.12, y + 0.76, cw - 0.24, 0.06, "E5E7EB", { shape: "round", pill: true }));
          els.push(R(x + 0.12, y + 0.76, Math.max(0.08, (cw - 0.24) * k.prog / 100), 0.06, k.barCol, { shape: "round", pill: true }));
        }
        els.push(T(x + 0.12, y + 0.88, cw - 0.24, 0.22, this.fit([p(k.sub, TYPO.CAP, { color: CLR.MUTE })], cw - 0.24, 0.22), { anchor: "ctr" }));
      });

      // PM 총괄 주간보고 요약 배너 (금주 요약 · 차주 계획 · 주요 현안)
      const pmSrc = c.pmRep || c.integ || {};
      const firstLine = s => String(s || "").split(/\r?\n/).map(v => v.trim()).filter(Boolean)[0] || "";
      const pmCur = firstLine(pmSrc.currentWeekSummary) || firstLine(c.integ && c.integ.currentWeekSummary) || "금주 종합 실적 요약 미작성";
      const pmNxt = firstLine(pmSrc.nextWeekSummary) || firstLine(c.integ && c.integ.nextWeekSummary) || "차주 종합 계획 미작성";
      const pmIssRaw = firstLine(pmSrc.issuesNotes) || firstLine(c.integ && c.integ.issuesNotes) || "";
      const pmIss = (pmIssRaw && pmIssRaw !== "특이사항 없음") ? pmIssRaw : "특이 현안 없음";
      const pmBoxY = 2.08, pmBoxH = 0.84, pmBoxW = W - 0.72;
      els.push(R(0.36, pmBoxY, pmBoxW, pmBoxH, CLR.BG_SUB, { shape: "round", line: CLR.LINE_D }));
      els.push(R(0.36, pmBoxY, 0.06, pmBoxH, CLR.DIV_L));
      const pmCols = [
        { lbl: "■ 금주 총괄 요약", val: pmCur, col: CLR.INK },
        { lbl: "■ 차주 추진 계획", val: pmNxt, col: CLR.INK },
        { lbl: "⚠ 주요 현안 · 지원 요청", val: pmIss, col: (pmIss !== "특이 현안 없음") ? CLR.RED : CLR.MUTE }
      ];
      const pmColW = (pmBoxW - 0.30) / 3;
      pmCols.forEach((colObj, ci) => {
        const cx = 0.50 + ci * pmColW;
        if (ci > 0) els.push(R(cx - 0.08, pmBoxY + 0.12, 0.01, pmBoxH - 0.24, CLR.LINE_D));
        els.push(T(cx, pmBoxY + 0.07, pmColW - 0.16, 0.20, [p(colObj.lbl, TYPO.CAP, { bold: true, color: ci === 2 && pmIss !== "특이 현안 없음" ? CLR.RED : CLR.DIV_L })]));
        els.push(T(cx, pmBoxY + 0.28, pmColW - 0.16, 0.50, this.fit([p(colObj.val, TYPO.BODY, { color: colObj.col })], pmColW - 0.16, 0.50)));
      });

      els.push(T(0.36, 3.00, 6.2, 0.24, [p("■ 서브시스템별 진척 및 상태 요약", TYPO.SUB, { bold: true, color: CLR.INK })]));
      const showRows = rows.slice(0, 6);
      const rowsN = Math.max(2, Math.ceil(showRows.length / 2));
      const cardW = 3.04, cardH = rowsN <= 2 ? 1.76 : 1.14, gapX = 0.16, gapY = 0.12;
      showRows.forEach((r, idx) => {
        const col = idx % 2, rw = Math.floor(idx / 2);
        const x = 0.36 + col * (cardW + gapX), y = 3.28 + rw * (cardH + gapY);
        const sp = num(r[6]), sa = num(r[7]), sr = Metrics.achv(sp, sa), sDel = parseInt(r[9], 10) || 0;
        const st = statusInfo(sr, sDel);
        els.push(R(x, y, cardW, cardH, "FFFFFF", { shape: "round", line: CLR.LINE_D }));
        if (st.label !== "정상") els.push(R(x, y, 0.05, cardH, st.label === "지연" ? CLR.RED : CLR.ORG));
        els.push(T(x + 0.14, y + 0.10, 1.9, 0.26, [p(r[1], TYPO.SUB, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
        els.push(R(x + cardW - 0.68, y + 0.11, 0.56, 0.22, st.bg, { shape: "round", pill: true }));
        els.push(T(x + cardW - 0.68, y + 0.11, 0.56, 0.22, [p(st.label, TYPO.CAP, { bold: true, color: st.fg, align: "ctr" })], { anchor: "ctr" }));
        els.push(T(x + 0.14, y + 0.37, cardW - 0.28, 0.20, [p(`${r[0] || "-"}  ·  담당 ${r[3] || "-"}`, TYPO.CAP, { color: CLR.MUTE })]));
        els.push(T(x + 0.14, y + 0.62, 1.2, 0.30, [p(`${Math.round(sa)}%`, TYPO.TITLE - 1, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
        els.push(T(x + 1.25, y + 0.65, cardW - 1.38, 0.24, [p(`계획 ${Math.round(sp)}% · 달성률 ${sr}%`, TYPO.BODY, { color: rateColor(sr), align: "r", bold: rateLevel(sr) !== "ok" })], { anchor: "ctr" }));
        els.push(R(x + 0.14, y + 0.98, cardW - 0.28, 0.07, "E5E7EB", { shape: "round", pill: true }));
        els.push(R(x + 0.14, y + 0.98, Math.max(0.08, (cardW - 0.28) * Math.min(100, sa) / 100), 0.07, st.label === "지연" ? CLR.RED : st.label === "주의" ? CLR.ORG : CLR.DIV_L, { shape: "round", pill: true }));
        if (cardH >= 1.5) {
          const rep = c.sysReps.find(xRep => xRep.scopeValue === r[1]);
          const note = (rep && rep.currentWeekSummary) ? rep.currentWeekSummary : `지연 Task ${sDel}건 · Leaf Task ${r[5] || 0}건`;
          els.push(T(x + 0.14, y + 1.14, cardW - 0.28, 0.54, this.fit([p(note, TYPO.BODY, { color: CLR.SUB })], cardW - 0.28, 0.54)));
        }
      });

      const rx = 6.78, rw = W - rx - 0.36;
      els.push(T(rx, 3.00, rw, 0.24, [p("■ 주요 현안 및 핵심 조치 (Top 3)", TYPO.SUB, { bold: true, color: CLR.INK })]));
      els.push(R(rx, 3.28, rw, 3.64, CLR.BG_SUB, { shape: "round", line: CLR.LINE_D }));
      const actions = delayedList.slice(0, 3).map(d => ({
        tag: d.system || "WBS", title: `${d.id} ${d.name}`,
        desc: `계획 ${d.pProg}% / 실적 ${d.aProg}% (${d.aProg - d.pProg}%p) · ${Who.name(d.owner) || "-"}`, urgent: (d.aProg - d.pProg) <= -20
      }));
      if (actions.length < 3 && pmIss !== "특이 현안 없음") {
        actions.push({ tag: "현안", title: "주간보고 핵심 이슈", desc: pmIss, urgent: true });
      }
      if (!actions.length) actions.push({ tag: "정상", title: "주요 지연 · 특이 현안 없음", desc: "전 서브시스템 정상 진행 중입니다.", urgent: false });
      actions.slice(0, 3).forEach((a, i) => {
        const ay = 3.40 + i * 1.15;
        els.push(R(rx + 0.14, ay, rw - 0.28, 1.05, "FFFFFF", { shape: "round", line: CLR.LINE_D }));
        els.push(R(rx + 0.24, ay + 0.12, 0.24, 0.24, a.urgent ? CLR.RED : CLR.DIV_L, { shape: "ellipse" }));
        els.push(T(rx + 0.24, ay + 0.12, 0.24, 0.24, [p(String(i + 1), TYPO.CAP, { bold: true, color: "FFFFFF", align: "ctr" })], { anchor: "ctr" }));
        els.push(R(rx + 0.56, ay + 0.13, 0.54, 0.20, CLR.BG_TH, { shape: "round", pill: true }));
        els.push(T(rx + 0.56, ay + 0.13, 0.54, 0.20, [p(a.tag, TYPO.CAP, { bold: true, color: CLR.INK, align: "ctr" })], { anchor: "ctr" }));
        els.push(T(rx + 0.24, ay + 0.42, rw - 0.48, 0.26, this.fit([p(a.title, TYPO.TH, { bold: true, color: CLR.INK })], rw - 0.48, 0.26)));
        els.push(T(rx + 0.24, ay + 0.70, rw - 0.48, 0.28, this.fit([p(a.desc, TYPO.CAP, { color: a.urgent ? CLR.RED : CLR.SUB })], rw - 0.48, 0.28)));
      });
      addSlide({ name: "종합 진척 현황", els });
    }
  },
  scurve(K) {
    const { c, opt, D } = K;
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateLevel, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones } = K;
    // Slide 3: 공정 S-커브 (주별 달성률 이중축 포함)
    if (on("scurve")) {
      mark("공정 S-커브 (종합 · 주별 달성률 · 서브시스템별)");
      const sc = this.scurve(c);
      const totalP = num(c.m.totalPlan), totalA = num(c.m.totalActual);
      const achv = parseFloat(c.m.achieveRate) || (totalP > 0 ? Math.round((totalA / totalP) * 1000) / 10 : 100);
      const els = headA4(`공정 S-커브 (종합 · 서브시스템별) — 누적 실적 ${sc.actNow}% (달성률 ${achv}%)`);

      els.push(R(0.36, 0.86, 7.36, 3.74, "FFFFFF", { shape: "round", line: CLR.LINE_D }));
      els.push(T(0.50, 0.94, 2.35, 0.24, [p("■ 공정 S-커브 · 주별 달성률", TYPO.SUB, { bold: true, color: CLR.INK })]));
      els.push(R(2.96, 0.99, 0.14, 0.14, CLR.ORG_SOFT, { line: CLR.ORG }));
      els.push(T(3.14, 0.94, 1.56, 0.24, [p("주별 달성률 (우측 축)", TYPO.CAP, { color: CLR.SUB })], { anchor: "ctr" }));
      els.push(R(4.74, 1.05, 0.24, 0.03, "9CA3AF"));
      els.push(T(5.01, 0.94, 1.15, 0.24, [p(`누적 계획 (${sc.planNow}%)`, TYPO.CAP, { color: CLR.SUB })], { anchor: "ctr" }));
      els.push(R(6.20, 1.04, 0.24, 0.045, CLR.INK));
      els.push(T(6.47, 0.94, 1.18, 0.24, [p(`누적 실적 (${sc.actNow}%)`, TYPO.CAP, { bold: true, color: CLR.INK })], { anchor: "ctr" }));

      const gx = 0.86, gy = 1.44, gw = 6.26, gh = 2.74;
      [0, 25, 50, 75, 100].forEach(v => {
        const yy = gy + gh - gh * v / 100;
        els.push(R(gx, yy, gw, 0.01, CLR.LINE));
        els.push(T(0.42, yy - 0.10, 0.39, 0.20, [p(`${v}%`, TYPO.CAP, { color: CLR.MUTE, align: "r" })], { anchor: "ctr" }));
      });
      [0, 100, 150].forEach(v => {
        const yy = gy + gh - gh * (v / 150);
        if (v === 100) els.push(R(gx, yy, gw, 0.012, "FDBA74"));
        els.push(T(gx + gw + 0.05, yy - 0.10, 0.44, 0.20, [p(`${v}%`, TYPO.CAP, { bold: v === 100, color: CLR.WARN })], { anchor: "ctr" }));
      });

      const n = Math.max(1, sc.labels.length - 1);
      const step = Math.max(1, Math.ceil(sc.labels.length / 10));
      const achvSeries = sc.actual.map((a, i) => {
        if (a === null) return null;
        if (i === sc.repIndex) return Math.min(150, achv);   // 기준 주차 = 종합 달성률 그대로
        const pv = sc.plan[i] || 0;
        return pv <= 0 ? (a > 0 ? 150 : 100) : Math.min(150, Math.round((a / pv) * 100));
      });
      const lastActIdx = achvSeries.reduce((acc, v, i) => v !== null ? i : acc, -1);
      achvSeries.forEach((ar, i) => {
        if (ar === null) return;
        const bw = Math.max(0.04, Math.min(0.11, gw / (n + 1) * 0.62));
        const bh = Math.max(0.03, gh * (ar / 150));
        const bx = gx + gw * i / n - bw / 2, by = gy + gh - bh;
        els.push(R(bx, by, bw, bh, CLR.ORG_SOFT, { line: CLR.ORG, lineW: 0.5 }));
        if (i === 0 || i === lastActIdx || (i % 3 === 0 && i < lastActIdx - 1)) {
          els.push(T(bx - 0.12, Math.max(gy - 0.18, by - 0.17), bw + 0.24, 0.16, [p(String(ar), 6.5, { bold: i === lastActIdx, color: CLR.WARN, align: "ctr" })], { anchor: "ctr", tight: true }));
        }
      });

      sc.labels.forEach((l, i) => { if (i % step === 0 || i === n) els.push(T(gx + gw * i / n - 0.25, gy + gh + 0.04, 0.50, 0.22, [p(l, TYPO.CAP, { color: CLR.MUTE, align: "ctr" })])); });
      if (sc.repIndex >= 0) {
        const rxLine = gx + gw * sc.repIndex / n;
        els.push(R(rxLine, gy - 0.04, 0.02, gh + 0.04, CLR.REF));
        els.push(R(rxLine - 0.34, gy - 0.24, 0.68, 0.19, CLR.REF, { shape: "round", pill: true }));
        els.push(T(rxLine - 0.34, gy - 0.24, 0.68, 0.19, [p("기준일", 6.8, { bold: true, color: "FFFFFF", align: "ctr" })], { anchor: "ctr" }));
      }
      if (sc.plan.length > 1) els.push({ t: "poly", x: gx, y: gy, w: gw, h: gh, color: "9CA3AF", width: 1.8, pts: sc.plan.map((v, i) => [i / n, 1 - v / 100]) });
      const actPts = sc.actual.map((v, i) => v === null ? null : [i / n, 1 - v / 100]).filter(Boolean);
      if (actPts.length > 1) els.push({ t: "poly", x: gx, y: gy, w: gw, h: gh, color: CLR.INK, width: 2.3, pts: actPts });
      sc.known.forEach(i => els.push(R(gx + gw * i / n - 0.045, gy + gh - gh * sc.actual[i] / 100 - 0.045, 0.09, 0.09, CLR.INK, { shape: "ellipse", line: "FFFFFF" })));

      const sx = 7.86, sw = W - sx - 0.36;
      els.push(R(sx, 0.86, sw, 3.74, CLR.BG_SUB, { shape: "round", line: CLR.LINE_D }));
      els.push(T(sx + 0.14, 0.96, sw - 0.28, 0.26, [p("■ 금주 진척 요약", TYPO.SUB, { bold: true, color: CLR.INK })]));
      [
        ["계획 / 실적", `${Math.round(totalP)}% / ${Math.round(totalA)}%`, CLR.INK],
        ["종합 달성률", `${achv}%`, rateColor(achv)],
        ["계획 대비 편차", `${totalA - totalP >= 0 ? "+" : ""}${Math.round((totalA - totalP) * 10) / 10}%p`, totalA >= totalP ? CLR.INK : CLR.RED],
        ["지연 Task", `${delayedList.length || 0}건`, delayedList.length > 0 ? CLR.RED : CLR.INK],
        ["주간보고 작성", `${c.done.length} / ${c.order.length} 완료`, CLR.INK]
      ].forEach(([k, v, col], i) => {
        const my = 1.34 + i * 0.62;
        els.push(R(sx + 0.12, my, sw - 0.24, 0.50, "FFFFFF", { shape: "round", line: CLR.LINE }));
        els.push(T(sx + 0.22, my, 1.22, 0.50, [p(k, TYPO.BODY, { color: CLR.SUB })], { anchor: "ctr" }));
        els.push(T(sx + 1.40, my, sw - 1.62, 0.50, [p(v, TYPO.SUB, { bold: true, color: col, align: "r" })], { anchor: "ctr" }));
      });

      // 서브시스템별 작은 S-커브: 한 줄에 2개씩 — 이 쪽에는 처음 2개, 나머지는 다음 쪽부터 (쪽마다 2개 × 3줄)
      const miniTitle = "■ 서브시스템별 누적 공정 및 달성률 추이 (실적 / 계획 · 달성률)";
      const MINI_COLS = 2, MINI_GAP = 0.14, mw = (W - 0.72 - MINI_GAP) / MINI_COLS;
      const drawMini = (dst, r, mx, my, mh) => {
        const sp = num(r[6]), sa = num(r[7]), sr = Metrics.achv(sp, sa);
        dst.push(R(mx, my, mw, mh, "FFFFFF", { shape: "round", line: CLR.LINE_D }));
        dst.push(T(mx + 0.12, my + 0.10, 2.2, 0.24, [p(r[1], TYPO.SUB, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
        dst.push(T(mx + 2.3, my + 0.10, mw - 2.42, 0.24, [p(`${Math.round(sa)}%/${Math.round(sp)}% (${sr}%)`, TYPO.CAP, { bold: rateLevel(sr) !== "ok", color: rateColor(sr), align: "r" })], { anchor: "ctr" }));
        const cgx = mx + 0.14, cgy = my + 0.44, cgw = mw - 0.28, cgh = mh - 0.60;
        [0, 50, 100].forEach(v => dst.push(R(cgx, cgy + cgh - cgh * v / 100, cgw, 0.01, CLR.LINE)));
        const ratio = sc.planNow > 0 ? (sp / sc.planNow) : 1, aRatio = sc.actNow > 0 ? (sa / sc.actNow) : 1;
        sc.actual.forEach((v, i) => {
          if (v === null) return;
          const pv = Math.min(100, (sc.plan[i] || 0) * ratio), av = Math.min(100, v * aRatio);
          const ar = pv > 0 ? Math.min(150, Math.round((av / pv) * 100)) : 100;
          const bw = Math.max(0.025, cgw / (n + 1) * 0.55), bh = Math.max(0.02, cgh * (ar / 150));
          dst.push(R(cgx + cgw * i / n - bw / 2, cgy + cgh - bh, bw, bh, "FFEDD5"));
        });
        const pPts = sc.plan.map((v, i) => [i / n, 1 - Math.min(100, Math.round(v * ratio)) / 100]);
        const aPts = sc.actual.map((v, i) => v === null ? null : [i / n, 1 - Math.min(100, Math.round(v * aRatio)) / 100]).filter(Boolean);
        if (pPts.length > 1) dst.push({ t: "poly", x: cgx, y: cgy, w: cgw, h: cgh, color: "9CA3AF", width: 1.3, pts: pPts });
        if (aPts.length > 1) dst.push({ t: "poly", x: cgx, y: cgy, w: cgw, h: cgh, color: sr < 90 ? CLR.WARN : CLR.INK, width: 1.9, pts: aPts });
        if (sc.repIndex >= 0) dst.push(R(cgx + cgw * sc.repIndex / n, cgy, 0.015, cgh, CLR.REF));
      };
      els.push(T(0.36, 4.72, W - 0.72, 0.24, [p(miniTitle, TYPO.SUB, { bold: true, color: CLR.INK })]));
      rows.slice(0, MINI_COLS).forEach((r, idx) => drawMini(els, r, 0.36 + idx * (mw + MINI_GAP), 5.00, 2.04));
      const restMini = rows.slice(MINI_COLS), PER_PAGE = MINI_COLS * 3;
      const morePages = Math.ceil(restMini.length / PER_PAGE);
      addSlide({ name: "공정 S-커브", els });
      for (let pg = 0; pg < morePages; pg++) {
        const pEls = headA4(`공정 S-커브 — 서브시스템별${morePages > 1 ? ` (${pg + 1}/${morePages})` : ""}`);
        pEls.push(T(0.36, 0.86, W - 0.72, 0.24, [p(miniTitle, TYPO.SUB, { bold: true, color: CLR.INK })]));
        const mh = 1.92;
        restMini.slice(pg * PER_PAGE, (pg + 1) * PER_PAGE).forEach((r, idx) =>
          drawMini(pEls, r, 0.36 + (idx % MINI_COLS) * (mw + MINI_GAP), 1.16 + Math.floor(idx / MINI_COLS) * (mh + 0.14), mh));
        addSlide({ name: "공정 S-커브 (서브시스템별)", els: pEls });
      }
    }
  },
  roadmap(K) {
    const { c, opt, D } = K;
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateLevel, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, hasCross, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones } = K;
    // 통합 추진 로드맵: 서브시스템 4개씩 장을 나눔 (L2 + L3 를 같은 규칙으로 — drawRoadmapLane full)
    if (on("roadmap")) {
      mark("통합 추진 로드맵 (마스터 일정)");
      // 한 장에 서브시스템 최대 4개 (L3 까지 보이는 줄 높이) · 2레벨이면 8개 — 넘으면 고르게 나눠 「(계속)」 장
      const RM_PER_PAGE = rmStyle === "gantt" ? 4 : ExecDeck.roadmapLevel(opt.roadmapLevel).per, rmChunks = [];
      const totalRows = rows.length;
      const pages = Math.max(1, Math.ceil(totalRows / RM_PER_PAGE)), perPage = Math.max(1, Math.ceil(totalRows / pages));
      for (let i = 0; i < totalRows; i += perPage) rmChunks.push(rows.slice(i, i + perPage));
      if (!rmChunks.length) rmChunks.push([]);
      const baseRmTitle = `추진 로드맵 — 전체 ${totalRows || c.order.length}개 서브시스템 마스터 일정`;

      rmChunks.forEach((laneList, pageIdx) => {
        const els = headA4(pageTitle(baseRmTitle, pageIdx, rmChunks.length));
        const lx = 0.36, lw = 1.18, gx = lx + lw + 0.08, gw = W - gx - 0.36;
        const tlX = rmStyle === "gantt" ? (gx + 1.18) : gx;
        const tlW = rmStyle === "gantt" ? (gw - 1.18 - 0.68) : gw;

        // 눈금 = 프로젝트 실제 기간 (막대와 같은 비율)
        axis.groups.forEach(g => {
          const qx = tlX + tlW * g.x0, qw = tlW * (g.x1 - g.x0);
          els.push(R(qx, 0.84, Math.max(0.01, qw - 0.03), 0.24, CLR.BG_TH, { line: CLR.LINE_D }));
          if (g.label) els.push(T(qx, 0.84, Math.max(0.01, qw - 0.03), 0.24, [p(g.label, TYPO.CAP, { bold: true, color: CLR.INK, align: "ctr" })], { anchor: "ctr" }));
        });
        axis.cells.forEach(c2 => { if (c2.label) els.push(T(tlX + tlW * c2.x0, 1.10, tlW * (c2.x1 - c2.x0), 0.22, [p(c2.label, TYPO.CAP, { color: CLR.SUB, align: "ctr" })], { anchor: "ctr" })); });
        els.push(R(tlX, 1.32, tlW, 0.012, CLR.LINE_D));

        // 주요 마일스톤: 모두 표시, 글자가 겹치면 아랫줄 (줄 수만큼 띠가 높아짐)
        const { pos: msPos, rows: msRows } = msPlace(milestones, tlX, tlW);
        const msBandH = Math.max(0.42, 0.06 + msRows * 0.19);
        els.push(R(lx, 1.38, W - 0.72, msBandH, CLR.BG_SUB, { line: CLR.LINE }));
        els.push(R(lx, 1.38, 0.045, msBandH, CLR.DIV_L));
        els.push(T(lx + 0.08, 1.38, lw - 0.10, msBandH, [p("주요 마일스톤", TYPO.TH, { bold: true, color: CLR.INK, align: "ctr" })], { anchor: "ctr" }));
        msPos.forEach(q => {
          const y0 = 1.41 + q.row * 0.19;
          els.push(R(q.mx - 0.045, y0 + 0.05, 0.09, 0.09, q.past ? "94A3B8" : CLR.DIV_L, { shape: "diamond" }));
          els.push(T(q.lxMs, y0, q.lblW, 0.19, [p(q.lbl, fitBoxFont(q.lbl, q.lblW, 0.19, 6.8, 5.4), { bold: !q.past, color: CLR.INK, align: q.placeLeft ? "r" : "l" })], { anchor: "ctr", tight: true }));
        });
        const laneTop = 1.38 + msBandH + 0.08, laneArea = Hh - 0.64 - laneTop;

        const nLane = Math.max(1, laneList.length);
        const laneGap = 0.065;
        // 줄 높이: 단계가 겹치는 서브시스템(위아래 두 칸)은 1.5배
        const wt = laneList.map(r => (rmStyle !== "gantt" && hasCross(r[1]) ? 1.5 : 1)), wtSum = wt.reduce((a, b) => a + b, 0) || 1;
        const laneHs = wt.map(k => Math.min(1.42 * k, (laneArea - laneGap * (nLane - 1)) * k / wtSum));
        const laneYs = laneHs.map((h, i) => laneTop + laneHs.slice(0, i).reduce((a, b) => a + b + laneGap, 0));
        // 배경 · 눈금선 · 이름을 먼저 모두 그리고, 그림은 그 위에 (다음 줄 배경이 위 줄 그림을 덮어 잘려 보이지 않게)
        laneList.forEach((r, idx) => {
          const ly = laneYs[idx], laneH = laneHs[idx];
          els.push(R(lx, ly, W - 0.72, laneH, "FFFFFF", { line: CLR.LINE }));
          els.push(R(lx, ly, 0.045, laneH, CLR.DIV_R));
          const low = laneH < 0.76, titleTop = low ? ly + laneH / 2 - 0.22 : ly + Math.max(0.12, laneH * 0.22);
          const domTop = titleTop + (low ? 0.21 : 0.28);
          els.push(T(lx + 0.10, titleTop, lw - 0.14, 0.26, [p(r[1], TYPO.SUB, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
          els.push(T(lx + 0.10, domTop, lw - 0.14, 0.24, [p(r[0] || "-", TYPO.CAP, { color: CLR.MUTE })]));
          axis.cells.slice(1).forEach(c2 => els.push(R(tlX + tlW * c2.x0, ly + 0.04, 0.008, laneH - 0.08, "F1F5F9")));
        });
        laneList.forEach((r, idx) => drawRoadmapLane(els, gx, laneYs[idx], gw, laneHs[idx], r[1], false, { full: true }));

        const refX = tlX + tlW * xOf(refDate);
        // 기준일: 월 줄의 빨간 꼬리표 + 아래 끝까지 세로선 (범례를 가리지 않음)
        const lanesEnd = laneTop + laneHs.reduce((a, b) => a + b, 0) + (nLane - 1) * laneGap;
        els.push(R(refX, 1.10, 0.02, lanesEnd - 1.10, CLR.REF));
        els.push(R(refX - 0.46, 1.10, 0.92, 0.2, CLR.REF));
        els.push(T(refX - 0.46, 1.10, 0.92, 0.2, [p(`기준일 ${refDate.slice(5)}`, TYPO.CAP, { bold: true, color: "FFFFFF", align: "ctr" })], { anchor: "ctr" }));

        if (rmStyle === "gantt") {
          const gLegs = [
            ["15803D", "완료", 0.62],
            [P.ganttMain || "2563EB", "정상 진행", 0.88],
            ["F47725", "주의", 0.62],
            ["DC2626", "지연", 0.62]
          ];
          let gxLeg = 0.36;
          gLegs.forEach(([col, txt, w]) => {
            els.push(R(gxLeg, Hh - 0.54, 0.13, 0.11, col, { shape: "round" }));
            els.push(T(gxLeg + 0.17, Hh - 0.57, w, 0.18, [p(txt, 7.0, { color: CLR.SUB })], { anchor: "ctr" }));
            gxLeg += 0.17 + w + 0.08;
          });
          els.push(T(gxLeg + 0.08, Hh - 0.57, 4.6, 0.18, [p("|  연한 막대: 계획 기간 · 진한 채움: 실적 %", 7.0, { color: CLR.MUTE })], { anchor: "ctr" }));
        } else {
          lv2Pal.forEach((st, i) => {
            const bx = 0.36 + i * 1.06;
            els.push(R(bx, Hh - 0.56, 0.15, 0.12, st.bg, { shape: "round", line: st.bd }));
            els.push(T(bx + 0.19, Hh - 0.58, 0.80, 0.18, [p(`Lv2 ${i + 1}단계`, 7.0, { color: CLR.SUB })], { anchor: "ctr" }));
          });
          els.push(T(0.36 + 5 * 1.06 + 0.12, Hh - 0.58, 3.2, 0.18, [p("※ 기준일 진행 단계는 1톤 진하게 강조", 7.0, { color: CLR.MUTE })], { anchor: "ctr" }));
        }
        addSlide({ name: pageTitle("추진 로드맵", pageIdx, rmChunks.length), els });
      });
    }
  },
  reqvoc(K) {
    const { c, opt, D } = K;
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateLevel, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones } = K;
    // Slide 5: 단계별 공정 · 요구사항 · VOC · 결함 매트릭스
    if (on("reqvoc")) {
      mark("단계별 공정 · 요구사항 · VOC · 결함 매트릭스");
      const els = headA4("단계별 진척 현황 (WBS · 요구사항 · VOC · 테스트 결함)");
      const reqs = c.data.reqs || [];
      const domainOf = sys => ((rows.find(r => r[1] === sys) || [])[0]) || (WBSEngine.getSubsystemDomain(sys));
      const tr = c.order.map(sys => {
        const row = rows.find(r => r[1] === sys) || [];
        const wp = num(row[6]), wa = num(row[7]), wr = Metrics.achv(wp, wa);
        const rq = reqs.filter(r => r.system === sys && !Metrics.isDel(r));
        const rd = rq.filter(r => Metrics.isDone(r)).length, rr = Metrics.pct(rd, rq.length);
        const vc = allVocs.filter(v => v.system === sys && !Metrics.isDel(v) && v.category !== "버그");
        const vs = Metrics.vocStats(vc);
        const df = allDefs.filter(d => d.system === sys);
        const dfDone = df.filter(d => Metrics.isDone((DefectList._getDefectStatus(d)))).length;
        const dfOpen = df.length - dfDone, dfRate = Metrics.pct(dfDone, df.length);
        return [
          domainOf(sys), { text: sys, bold: true, color: CLR.INK }, WBSEngine.sysWeightText(sys),
          `${Math.round(wp)}%`, { text: `${Math.round(wa)}%`, bold: true }, { text: `${wr}%`, bold: rateLevel(wr) !== "ok", color: rateColor(wr) },
          ...(WBSEngine.isMgmtSystem(sys) ? ["-", "-", "-"] : [`${rq.length}`, `${rd}`, `${rr}%`]),
          `${vs.total}`, `${vs.done}`, `${vs.rate}%`,
          `${df.length}`, { text: `${dfOpen}`, bold: dfOpen > 0, color: dfOpen > 0 ? CLR.RED : CLR.BODY }, `${dfRate}%`
        ];
      });
      els.push(T(0.36, 0.86, W - 0.72, 0.24, [p("① 서브시스템별 종합 진척률 (WBS 공정 · 요구사항 REQ · VOC · 테스트 결함)", TYPO.SUB, { bold: true, color: CLR.INK })]));
      const t1Label = "① 서브시스템별 종합 진척률 (WBS 공정 · 요구사항 REQ · VOC · 테스트 결함)";
      const RH = 0.28;
      const topEnd = drawTable(els, 0.36, 1.14, [
        ["도메인", 0.88, "l"], ["파트", 0.90, "l"], ["가중치", 0.60],
        ["계획", 0.66], ["실적", 0.66], ["달성률", 0.66],
        ["전체", 0.64], ["완료", 0.64], ["완료율", 0.64],
        ["접수", 0.64], ["처리", 0.64], ["처리율", 0.64],
        ["전체", 0.64], ["미결", 0.63], ["조치율", 0.64]
      ], tr, RH, { groups: [["구분", 3], ["WBS 공정", 3], ["요구사항 (REQ)", 3], ["VOC 처리", 3], ["테스트 결함", 3]], label: t1Label });

      // ② 단계별 매트릭스: 남은 자리에 다 들어가면 이 장에, 아니면 묶음마다 따로 장 (행이 많으면 (계속) 장으로)
      const groups = on("sdlc") ? (c.data.sdlc && c.data.sdlc.length ? c.data.sdlc : WeeklyExport._sdlc()) : [];
      const sdlcCols = (g, fixedW) => {
        const cw = ((W - 0.72) - fixedW) / (g.phases.length + 1);
        return [["도메인", fixedW / 2, "l"], ["파트", fixedW / 2, "l"]].concat(g.phases.map(ph => [`${ph.name} (${ph.weight}%)`, cw])).concat([["합계", cw]]);
      };
      const sdlcRows = g => {
        const parse = s2 => { const mm = String(s2).match(/(\d+)%\s*\/\s*(\d+)%\s*\((\d+)%\)/); if (mm && +mm[1] <= 0 && +mm[2] <= 0) return { text: "-", color: CLR.SUB };   // 계획 전 (화면과 같게)
          return mm ? { text: `${mm[1]}%/${mm[2]}% (${mm[3]}%)`, color: rateColor(+mm[3]) } : { text: String(s2) }; };
        return g.rows.map(r => [r[0], { text: r[1], bold: true }].concat(r.slice(2).map(parse)));
      };
      const SRH = ExecDeck.rowMin(TYPO.CAP) + 0.03, SHEAD = ExecDeck.rowMin(TYPO.TH) + ExecDeck.lineH(TYPO.TH);
      const inlineNeed = 0.24 + 0.28 + groups.reduce((a, g) => a + 0.22 + SHEAD + SRH * g.rows.length + 0.16, 0);
      const sdlcInline = groups.length > 0 && !els.cont && topEnd + inlineNeed <= BOT;
      if (sdlcInline) {
        let sy = topEnd + 0.24;
        els.push(T(0.36, sy, W - 0.72, 0.24, [p("② 단계별 종합 공정 매트릭스 (계획 / 실적 (달성률))", TYPO.SUB, { bold: true, color: CLR.INK })]));
        sy += 0.28;
        groups.forEach(g => {
          els.push(T(0.36, sy, W - 0.72, 0.20, [p(`▪ ${g.name}`, TYPO.TH, { bold: true, color: CLR.SUB })]));
          sy = drawTable(els, 0.36, sy + 0.22, sdlcCols(g, 1.75), sdlcRows(g), SRH, { size: TYPO.CAP }) + 0.16;
        });
      }
      addSlide({ name: "요구사항 · VOC · 결함 현황", els });

      // 유형마다 장을 만들면 한두 줄짜리 장이 많아지므로, 들어가는 만큼 한 장에 이어 그림
      if (!sdlcInline && groups.length) {
        const need = g => 0.26 + SHEAD + 0.32 * g.rows.length, open = () => headA4("단계별 종합 공정 매트릭스 (계획 / 실적 (달성률))");
        let sEls = open(), y = 0.90;
        const flush = () => addSlide({ name: "단계별 매트릭스", els: sEls });
        groups.forEach(g => {
          if (y > 0.90 && (sEls.cont || y + need(g) > BOT)) { flush(); sEls = open(); y = 0.90; }
          sEls.push(T(0.36, y, W - 0.72, 0.22, [p(`▪ ${g.name}`, TYPO.SUB, { bold: true, color: CLR.INK })]));
          y = drawTable(sEls, 0.36, y + 0.26, sdlcCols(g, 1.9), sdlcRows(g), 0.32) + 0.20;
        });
        flush();
      }
    }
  },
  // 요구사항별 진척: 서브시스템 한 줄씩 (작성 시점 자료 reqProg — 이 자료가 없는 예전 보고서에는 장을 만들지 않음)
  reqprog(K) {
    const { c, on, W, TYPO, CLR, T, p, headA4, drawTable, addSlide } = K;
    const list = (c.data.reqProg || []).filter(d => !WBSEngine.isMgmtSystem(d.sys));
    if (!on("reqprog") || !list.length) return;
    const els = headA4("요구사항별 진척 현황"), hold = list.some(d => d.hold), pct = v => v === null ? "-" : `${v}%`;
    const warn = (v, color) => ({ text: `${v}`, bold: v > 0, color: v > 0 ? color : CLR.BODY });
    const row = d => [d.domain, { text: d.sys, bold: true, color: CLR.INK }, { text: `${d.total}`, bold: true }, `${d.done}`, `${d.prog}`, warn(d.late, CLR.RED), `${d.ready}`]
      .concat(hold ? [`${d.hold}`] : [], [pct(d.p), { text: pct(d.a), bold: true }, warn(d.none, CLR.RED), { text: `${d.unlinked}`, color: CLR.SUB }]);
    const cw = hold ? 4 / 6 : 0.80;
    const end = drawTable(els, 0.36, 1.00, [["도메인", 1.25, "l"], ["파트", 1.20, "l"], ["전체", cw], ["완료", cw], ["진행", cw], ["지연", cw], ["진행전", cw]]
      .concat(hold ? [["보류", cw]] : [], [["계획", 0.84], ["실적", 0.84], ["Task 없는 요구사항", 1.0], ["요구사항 없는 Task", 0.98]]), list.map(row), 0.32,
      { groups: [["구분", 2], ["요구사항 상태 (건)", hold ? 6 : 5], ["진척률", 2], ["연결 안 된 것", 2]], label: "요구사항별 진척 현황" });
    els.push(T(0.36, end + 0.08, W - 0.72, 0.36, [p("※ 지연 = 계획 종료일이 지났는데 끝나지 않은 Task 가 있는 요구사항 · 진척률 = 요구사항에 연결된 Task 만 계산", TYPO.CAP, { color: CLR.SUB })]));
    addSlide({ name: "요구사항별 진척", els });
  }
});

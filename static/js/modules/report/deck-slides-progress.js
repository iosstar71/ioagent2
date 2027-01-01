// 주간보고 PPT 장표 부품: 진척 · 일정 장표 — 종합 진척 · S-커브 · 로드맵 · 단계별 매트릭스 (ExecDeck.SLIDES — 도구 K 는 deck-kit.js)
Object.assign(ExecDeck.SLIDES, {
  summary(K) {
    const { c } = K;
    const { W, on, TYPO, CLR, T, R, p, rateLevel, rateColor, statusInfo, refDate, headA4, drawTable, addSlide, mark, rows, worst, delayedCnt, gapOf, brief, milestones, off, tmp } = K;
    // Slide 2: Executive Summary
    if (on("summary")) {
      mark("종합 진척 현황 (Executive Summary)");
      const { plan: totalP, actual: totalA, rate: achv, gap } = WBSEngine.totalProgress(c.m);
      const delCnt = delayedCnt;
      const okSys = rows.filter(r => { const v = WBSEngine.rowProgress(r); return statusInfo(v.rate, v.late).label === Metrics.SYS_ST.OK; }).length;
      const warnSys = Math.max(0, rows.length - okSys);
      const headSt = statusInfo(achv, 0);
      const nextMs = milestones.find(x => x.date && x.date >= refDate);
      const dDay = nextMs && nextMs.date ? DayUtil.diff(refDate, nextMs.date) : null;
      const bl = c.data.baseline;   // 기준선 대비 (주간보고 스냅샷 — 작성 완료 시점 값)

      const els = headA4(`종합 진척 현황 — 달성률 ${Metrics.rateText(achv)} (${headSt.label}), 계획 ${Metrics.f1(totalP)}% · 실적 ${Metrics.f1(totalA)}%${tmp}`);
      const more = (list, n, total = list.length) => list.slice(0, n).join(" · ") + (total > n ? ` 외 ${total - n}` : "");
      const kpis = [
        { title: "종합 공정 진척률", pill: headSt.label, pFg: headSt.fg, pBg: headSt.bg, valCol: CLR.INK, val: `${Metrics.f1(totalA)}%${tmp}`, sub: `계획 ${Metrics.f1(totalP)}% 대비 ${gap >= 0 ? "+" : ""}${Metrics.f1(gap)}%p · 달성률 ${Metrics.rateText(achv)}` + (bl && bl.has && bl.plan !== null && bl.plan !== undefined ? ` · 기준선 계획 ${Metrics.f1(bl.plan)}% (SPI ${bl.spi === null ? "-" : bl.spi.toFixed(2)})` : ""), prog: Math.min(100, totalA), barCol: CLR.DIV_L },
        { title: "서브시스템 상태", pill: warnSys ? `주의 ${warnSys}` : "정상", pFg: warnSys ? CLR.WARN : CLR.INK, pBg: warnSys ? CLR.ORG_BG : CLR.OK_BG, valCol: CLR.INK, val: `${okSys}/${rows.length || c.order.length} 정상`, sub: more(rows.map(r => `${r[1]}(${Metrics.rateText(WBSEngine.rowProgress(r).rate)})`), 4) || "-", prog: rows.length ? Metrics.pct(okSys, rows.length, 0) : 100, barCol: "374151" },
        { title: "지연 Task 현황", pill: delCnt > 0 ? "관리 필요" : "지연 없음", pFg: delCnt > 0 ? CLR.RED : CLR.INK, pBg: delCnt > 0 ? CLR.RED_BG : CLR.OK_BG, valCol: delCnt > 0 ? CLR.RED : CLR.INK, val: `${delCnt}건`, sub: more(worst.map(d => `${d.system}(${Metrics.f1(gapOf(d))}%p)`), 3, delCnt) || "지연 과업 없음", prog: null },
        { title: "다음 주요 마일스톤", pill: dDay !== null ? (dDay <= 14 ? "임박" : "예정") : milestones.length ? "모두 지남" : "미등록", pFg: dDay !== null && dDay <= 14 ? CLR.WARN : CLR.SUB, pBg: CLR.BG_TH, valCol: CLR.INK, val: dDay !== null ? `D-${dDay}` : "-", sub: nextMs ? `${String(nextMs.date || "").slice(2).replace(/-/g, ".")} ${nextMs.name}` : "예정된 마일스톤 없음", prog: null }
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
      const pmText = f => String(pmSrc[f] || "").trim() || String((c.integ && c.integ[f]) || "").trim();
      const pmCur = pmText("currentWeekSummary") || "금주 종합 실적 요약 미작성";
      const pmNxt = pmText("nextWeekSummary") || "차주 종합 계획 미작성";
      const pmIssRaw = pmText("issuesNotes");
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
      let pmCut = false;   // 칸에 다 들어가지 않으면 다음 장에 전체 글
      pmCols.forEach((colObj, ci) => {
        const cx = 0.50 + ci * pmColW;
        if (ci > 0) els.push(R(cx - 0.08, pmBoxY + 0.12, 0.01, pmBoxH - 0.24, CLR.LINE_D));
        els.push(T(cx, pmBoxY + 0.07, pmColW - 0.16, 0.20, [p(colObj.lbl, TYPO.CAP, { bold: true, color: ci === 2 && pmIss !== "특이 현안 없음" ? CLR.RED : CLR.DIV_L })]));
        const b = brief(colObj.val, TYPO.BODY, pmColW - 0.16, 0.50, { color: colObj.col, more: "→ 전체는 다음 장", moreColor: CLR.MUTE });
        pmCut = pmCut || b.cut;
        els.push(T(cx, pmBoxY + 0.28, pmColW - 0.16, 0.50, b.paras, { tight: true }));
      });

      els.push(T(0.36, 3.00, 6.2, 0.24, [p("■ 서브시스템별 진척 및 상태 요약", TYPO.SUB, { bold: true, color: CLR.INK })]));
      // 6개까지 카드, 넘으면 표 (모두 표시 — 넘친 줄은 (계속) 장)
      const showRows = rows.length > 6 ? [] : rows;
      if (rows.length > 6) this.SLIDES.subsysTable(K, els);
      const rowsN = Math.max(2, Math.ceil(showRows.length / 2));
      const cardW = 3.04, cardH = rowsN <= 2 ? 1.76 : 1.14, gapX = 0.16, gapY = 0.12;
      showRows.forEach((r, idx) => {
        const col = idx % 2, rw = Math.floor(idx / 2);
        const x = 0.36 + col * (cardW + gapX), y = 3.28 + rw * (cardH + gapY);
        const { plan: sp, actual: sa, rate: sr, late: sDel } = WBSEngine.rowProgress(r);
        const st = statusInfo(sr, sDel), ink = off(r[1]) ? CLR.MUTE : CLR.INK;
        els.push(R(x, y, cardW, cardH, "FFFFFF", { shape: "round", line: CLR.LINE_D }));
        if (st.label !== "정상") els.push(R(x, y, 0.05, cardH, st.label === "지연" ? CLR.RED : CLR.ORG));
        els.push(T(x + 0.14, y + 0.10, 1.9, 0.26, [p(r[1], TYPO.SUB, { bold: true, color: ink })], { anchor: "ctr" }));
        els.push(R(x + cardW - 0.68, y + 0.11, 0.56, 0.22, st.bg, { shape: "round", pill: true }));
        els.push(T(x + cardW - 0.68, y + 0.11, 0.56, 0.22, [p(st.label, TYPO.CAP, { bold: true, color: st.fg, align: "ctr" })], { anchor: "ctr" }));
        els.push(T(x + 0.14, y + 0.37, cardW - 0.28, 0.20, [p(`${r[0] || "-"}  ·  담당 ${r[3] || "-"}`, TYPO.CAP, { color: CLR.MUTE })]));
        els.push(T(x + 0.14, y + 0.62, 1.2, 0.30, [p(`${Metrics.f1(sa)}%`, TYPO.TITLE - 1, { bold: true, color: ink })], { anchor: "ctr" }));
        els.push(T(x + 1.25, y + 0.65, cardW - 1.38, 0.24, [p(`계획 ${Metrics.f1(sp)}% · 달성률 ${Metrics.rateText(sr)}`, TYPO.BODY, { color: rateLevel(sr) === "ok" ? ink : rateColor(sr), align: "r", bold: rateLevel(sr) !== "ok" })], { anchor: "ctr" }));
        els.push(R(x + 0.14, y + 0.98, cardW - 0.28, 0.07, "E5E7EB", { shape: "round", pill: true }));
        els.push(R(x + 0.14, y + 0.98, Math.max(0.08, (cardW - 0.28) * Math.min(100, sa) / 100), 0.07, st.label === "지연" ? CLR.RED : st.label === "주의" ? CLR.ORG : CLR.DIV_L, { shape: "round", pill: true }));
        if (cardH >= 1.5) {
          const rep = c.sysReps.find(xRep => xRep.scopeValue === r[1]);
          const note = (rep && rep.currentWeekSummary) ? rep.currentWeekSummary : `지연 Task ${sDel}건 · Leaf Task ${r[5] || 0}건`;
          els.push(T(x + 0.14, y + 1.14, cardW - 0.28, 0.54, brief(note, TYPO.BODY, cardW - 0.28, 0.54, { color: CLR.SUB, more: on("sys") ? `→ 전체는 [${r[1]}] 주간보고 장` : "→ 전체는 주간보고 보기", moreColor: CLR.MUTE }).paras, { tight: true }));
        }
      });

      const rx = 6.78, rw = W - rx - 0.36;
      els.push(T(rx, 3.00, rw, 0.24, [p("■ 주요 현안 및 핵심 조치 (Top 3)", TYPO.SUB, { bold: true, color: CLR.INK })]));
      els.push(R(rx, 3.28, rw, 3.64, CLR.BG_SUB, { shape: "round", line: CLR.LINE_D }));
      const actions = worst.slice(0, 3).map(d => ({
        tag: d.system || "WBS", title: `${d.id} ${d.name}`,
        desc: `계획 ${Metrics.f1(d.pProg)}% / 실적 ${Metrics.f1(d.aProg)}% (${Metrics.f1(gapOf(d))}%p) · ${Who.name(d.owner) || "-"}`, urgent: gapOf(d) <= -20
      }));
      if (actions.length < 3 && pmIss !== "특이 현안 없음") {
        actions.push({ tag: "현안", title: "주간보고 핵심 이슈", desc: pmIss, urgent: true, more: pmCut ? "→ 전체는 다음 장" : "" });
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
        els.push(T(rx + 0.24, ay + 0.70, rw - 0.48, 0.30, brief(a.desc, TYPO.CAP, rw - 0.48, 0.30, { color: a.urgent ? CLR.RED : CLR.SUB, more: a.more || "→ 전체는 왼쪽 위 「주요 현안」", moreColor: CLR.MUTE }).paras, { tight: true }));
      });
      addSlide({ name: "종합 진척 현황", els });
      if (pmCut) {
        const full = headA4("PM 총괄 요약 · 현안 (전체)");
        drawTable(full, 0.36, 0.90, [["구분", 1.40], ["내용", W - 0.72 - 1.40, "l"]], [["금주 총괄 요약", pmCur], ["차주 추진 계획", pmNxt], ["주요 현안 · 지원 요청", pmIss]].map(([k, v]) => [{ text: k, bold: true }, v]), 0.40);
        addSlide({ name: "PM 총괄 요약 (전체)", els: full });
      }
    }
  },
  // 종합 진척 장 왼쪽 아래: 서브시스템이 많을 때의 요약 표 (장표가 아니라 summary 의 부품)
  subsysTable(K, els) {
    const { CLR, rateLevel, rateColor, statusInfo, drawTable, rows, gray } = K;
    drawTable(els, 0.36, 3.28, [["서브시스템", 1.75, "l"], ["담당", 1.05], ["계획", 0.65], ["실적", 0.65], ["달성률", 0.75], ["상태", 0.70], ["지연", 0.65]], rows.map(r => {
      const { rate: sr, late: sDel } = WBSEngine.rowProgress(r), st = statusInfo(sr, sDel), g = v => gray(r[1], v);
      return [g({ text: r[1], bold: true }), r[3] || "-", g(`${Metrics.f1(r[6])}%`), g(`${Metrics.f1(r[7])}%`), g({ text: Metrics.rateText(sr), bold: rateLevel(sr) !== "ok", color: rateColor(sr) }),
        { text: st.label, pill: true, pillBg: st.bg, color: st.fg }, { text: String(sDel), bold: sDel > 0, color: sDel ? CLR.RED : CLR.MUTE }];
    }), 0.28, { label: "■ 서브시스템별 진척 및 상태 요약" });
  },
  scurve(K) {
    const { c } = K;
    const { W, on, TYPO, CLR, T, R, p, rateLevel, rateColor, refDate, headA4, addSlide, mark, rows, delayedCnt, off, tmp } = K;
    // Slide 3: 공정 S-커브 (주별 달성률 이중축 포함)
    if (on("scurve")) {
      mark("공정 S-커브 (종합 · 주별 달성률 · 서브시스템별)");
      const sc = this.scurve(c);
      const { plan: totalP, actual: totalA, rate: achv, gap } = WBSEngine.totalProgress(c.m);
      const els = headA4(`공정 S-커브 (종합 · 서브시스템별) — 누적 실적 ${Metrics.f1(sc.actNow)}% (달성률 ${Metrics.rateText(achv)})`);

      els.push(R(0.36, 0.86, 7.36, 3.74, "FFFFFF", { shape: "round", line: CLR.LINE_D }));
      els.push(T(0.50, 0.94, 2.35, 0.24, [p("■ 공정 S-커브", TYPO.SUB, { bold: true, color: CLR.INK })]));
      if (sc.estTo >= 0) els.push(T(2.95, 0.94, 2.25, 0.24, [p("점선 = 주별 기록 전의 추정 실적", TYPO.CAP, { color: CLR.SUB, align: "r" })], { anchor: "ctr" }));
      els.push(R(5.30, 1.05, 0.24, 0.03, "9CA3AF"));
      els.push(T(5.58, 0.94, 0.42, 0.24, [p("계획", TYPO.CAP, { color: CLR.SUB })], { anchor: "ctr" }));
      els.push(R(6.08, 1.04, 0.24, 0.045, CLR.INK));
      els.push(T(6.36, 0.94, 0.42, 0.24, [p("실적", TYPO.CAP, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
      els.push(R(6.86, 0.99, 0.14, 0.14, CLR.ORG_SOFT, { line: CLR.ORG }));
      els.push(T(7.04, 0.94, 0.56, 0.24, [p("달성률", TYPO.CAP, { color: CLR.SUB })], { anchor: "ctr" }));

      // 진척률 · 달성률이 같은 눈금(0 ~ 130%)이라 축은 하나 — 100% 가 한 줄, 무엇인지는 위 범례에만
      const gx = 0.86, gy = 1.40, gw = 6.60, gh = 2.78, top = Metrics.RATE_AXIS;
      [0, 25, 50, 75, 100, top].forEach(v => {
        const yy = gy + gh - gh * v / top;
        els.push(R(gx, yy, gw, v === 100 ? 0.012 : 0.01, v === 100 ? "FDBA74" : CLR.LINE));
        els.push(T(0.42, yy - 0.10, 0.39, 0.20, [p(`${v}%`, TYPO.CAP, { bold: v === 100, color: CLR.MUTE, align: "r" })], { anchor: "ctr" }));
      });

      const n = Math.max(1, sc.labels.length - 1);
      const step = Math.max(1, Math.ceil(sc.labels.length / 10));
      const achvSeries = sc.actual.map((a, i) => {
        if (a === null) return null;
        if (i === sc.repIndex) return achv;   // 기준 주차 = 종합 달성률 그대로
        return WBSEngine.progressOf(sc.plan[i], a).rate;
      });
      const lastActIdx = achvSeries.reduce((acc, v, i) => v !== null ? i : acc, -1);
      const bw = Math.max(0.04, Math.min(0.11, gw / (n + 1) * 0.62)), barH = ar => Math.max(0.03, gh * Math.min(1, ar / top));   // 축을 넘으면 막대는 축 끝까지, 숫자는 실제 값
      achvSeries.forEach((ar, i) => { if (ar !== null) els.push(R(gx + gw * i / n - bw / 2, gy + gh - barH(ar), bw, barH(ar), CLR.ORG_SOFT, { line: CLR.ORG, lineW: 0.5 })); });
      // 숫자는 축을 넘은 주 → 일정 간격 순으로, 이미 적은 숫자와 겹치지 않는 자리에만. 기준 주는 늘 기준일 선 왼쪽에 — 숫자가 덮는 폭에서 가장 높은 막대 위
      const lab = 0.36, wk = gw / n, every = Math.max(1, Math.ceil(lab / wk)), used = [];
      const put = i => {
        const isLast = i === lastActIdx, x = gx + wk * i - (isLast && i ? lab : lab / 2);
        if (achvSeries[i] === null || used.some(u => Math.abs(u - x) < lab)) return;
        used.push(x);
        const high = Math.max(...achvSeries.map((v, k) => v !== null && gx + wk * k + bw / 2 > x + 0.05 && gx + wk * k - bw / 2 < x + lab - 0.05 ? barH(v) : 0));
        els.push(T(x, gy + gh - high - 0.17, lab, 0.16, [p(Metrics.f1(achvSeries[i]), 6.5, { bold: isLast || achvSeries[i] > top, color: CLR.WARN, align: "ctr" })], { anchor: "ctr", tight: true }));
      };
      if (lastActIdx >= 0) put(lastActIdx);
      achvSeries.forEach((ar, i) => { if (ar > top) put(i); });
      achvSeries.forEach((ar, i) => { if (i % every === 0) put(i); });

      sc.labels.forEach((l, i) => { if (i % step === 0 || i === n) els.push(T(gx + gw * i / n - 0.25, gy + gh + 0.04, 0.50, 0.22, [p(l, TYPO.CAP, { color: CLR.MUTE, align: "ctr" })])); });
      if (sc.repIndex >= 0) {
        const rxLine = gx + gw * sc.repIndex / n;
        els.push(R(rxLine, gy - 0.04, 0.02, gh + 0.04, CLR.REF));
        els.push(R(rxLine - 0.34, gy - 0.24, 0.68, 0.19, CLR.REF, { shape: "round", pill: true }));
        els.push(T(rxLine - 0.34, gy - 0.24, 0.68, 0.19, [p("기준일", 6.8, { bold: true, color: "FFFFFF", align: "ctr" })], { anchor: "ctr" }));
      }
      if (sc.plan.length > 1) els.push({ t: "poly", x: gx, y: gy, w: gw, h: gh, color: "9CA3AF", width: 1.8, pts: sc.plan.map((v, i) => [i / n, 1 - v / top]) });
      const actPts = sc.actual.map((v, i) => v === null ? null : [i / n, 1 - v / top]).filter(Boolean);
      els.push(...this.actualLines({ x: gx, y: gy, w: gw, h: gh, color: CLR.INK, width: 2.3 }, actPts, sc.estTo));
      els.push(R(gx + gw * sc.last / n - 0.045, gy + gh - gh * sc.actNow / top - 0.045, 0.09, 0.09, CLR.INK, { shape: "ellipse", line: "FFFFFF" }));

      const sx = 7.86, sw = W - sx - 0.36;
      els.push(R(sx, 0.86, sw, 3.74, CLR.BG_SUB, { shape: "round", line: CLR.LINE_D }));
      els.push(T(sx + 0.14, 0.96, sw - 0.28, 0.26, [p("■ 금주 진척 요약", TYPO.SUB, { bold: true, color: CLR.INK })]));
      [
        [`계획 / 실적${tmp}`, `${Metrics.f1(totalP)}% / ${Metrics.f1(totalA)}%`, CLR.INK],
        ["종합 달성률", Metrics.rateText(achv), rateColor(achv)],
        ["계획 대비 편차", `${gap >= 0 ? "+" : ""}${Metrics.f1(gap)}%p`, gap >= 0 ? CLR.INK : CLR.RED],
        ["지연 Task", `${delayedCnt}건`, delayedCnt > 0 ? CLR.RED : CLR.INK],
        ["주간보고 작성", `${c.done.length} / ${c.order.length} 완료`, CLR.INK]
      ].forEach(([k, v, col], i) => {
        const my = 1.34 + i * 0.62;
        els.push(R(sx + 0.12, my, sw - 0.24, 0.50, "FFFFFF", { shape: "round", line: CLR.LINE }));
        els.push(T(sx + 0.22, my, 0.98, 0.50, [p(k, TYPO.BODY, { color: CLR.SUB })], { anchor: "ctr" }));
        els.push(T(sx + 1.12, my, sw - 1.34, 0.50, [p(v, TYPO.SUB, { bold: true, color: col, align: "r" })], { anchor: "ctr" }));
      });

      // 서브시스템별 작은 S-커브: 한 줄에 2개씩 — 이 쪽에는 처음 2개, 나머지는 다음 쪽부터 (쪽마다 2개 × 3줄)
      const miniTitle = "■ 서브시스템별 누적 공정 및 달성률 추이 (기준일의 계획 · 실적 · 달성률)";
      const MINI_COLS = 2, MINI_GAP = 0.14, mw = (W - 0.72 - MINI_GAP) / MINI_COLS;
      const drawMini = (dst, r, mx, my, mh) => {
        const { plan: sp, actual: sa, rate: sr } = WBSEngine.rowProgress(r), ink = off(r[1]) ? CLR.MUTE : CLR.INK;
        dst.push(R(mx, my, mw, mh, "FFFFFF", { shape: "round", line: CLR.LINE_D }));
        dst.push(T(mx + 0.12, my + 0.10, 2.2, 0.24, [p(r[1], TYPO.SUB, { bold: true, color: ink })], { anchor: "ctr" }));
        const cgx = mx + 0.14, cgy = my + 0.44, cgw = mw - 0.28, cgh = mh - 0.60;
        [0, 50, 100].forEach(v => dst.push(R(cgx, cgy + cgh - cgh * v / top, cgw, 0.01, CLR.LINE)));
        const own = this.sysCurve(sc, r[1], sp, sa, refDate);
        own.actual.forEach((v, i) => {
          if (v === null) return;
          const ar = i === sc.last ? sr : WBSEngine.progressOf(own.plan[i], v).rate;
          if (ar === null) return;   // 계획 전인 주는 막대가 없음
          const bw = Math.max(0.025, cgw / (n + 1) * 0.55), bh = Math.max(0.02, cgh * Math.min(1, ar / top));
          dst.push(R(cgx + cgw * i / n - bw / 2, cgy + cgh - bh, bw, bh, "FFEDD5"));
        });
        const pPts = own.plan.map((v, i) => [i / n, 1 - Math.min(100, v) / top]);
        const aPts = own.actual.map((v, i) => v === null ? null : [i / n, 1 - Math.min(100, v) / top]).filter(Boolean);
        if (pPts.length > 1) dst.push({ t: "poly", x: cgx, y: cgy, w: cgw, h: cgh, color: "9CA3AF", width: 1.3, pts: pPts });
        dst.push(...this.actualLines({ x: cgx, y: cgy, w: cgw, h: cgh, color: rateLevel(sr) !== "ok" ? CLR.WARN : CLR.INK, width: 1.9 }, aPts, own.estTo));
        if (sc.repIndex >= 0) dst.push(R(cgx + cgw * sc.repIndex / n, cgy, 0.015, cgh, CLR.REF));
        // 기준일의 값: 기준일 선 오른쪽의 빈 곳(그 폭에서 곡선 아래 · 위 가운데 넓은 쪽), 오른쪽이 좁으면 왼쪽
        const bx = cgx + cgw * Math.max(0, sc.repIndex) / n, vw = 1.04, vh = 0.50, vx = bx + 0.06 + vw <= cgx + cgw ? bx + 0.06 : bx - 0.06 - vw;
        const under = own.plan.concat(own.actual).filter((v, i) => { const x = cgx + cgw * (i % own.plan.length) / n; return v !== null && x > vx - 0.1 && x < vx + vw + 0.1; });
        const vy = Math.min(...under, 100) >= top - Math.max(...under, 0) ? cgy + cgh - vh - 0.02 : cgy - 0.06, col = rateColor(sr);
        dst.push(R(vx, vy, vw, vh, "FFFFFF", { shape: "round", line: CLR.LINE_D }));
        [["계획", sp, CLR.SUB], ["실적", sa, ink], ["달성률", sr, rateLevel(sr) === "ok" ? ink : col]].forEach(([k, v, c1], i) => {
          dst.push(T(vx + 0.05, vy + 0.03 + i * 0.155, 0.44, 0.15, [p(k, TYPO.CAP, { color: CLR.SUB })], { anchor: "ctr", tight: true }));
          dst.push(T(vx + 0.45, vy + 0.03 + i * 0.155, vw - 0.50, 0.15, [p(Metrics.rateText(v), TYPO.CAP, { bold: true, color: c1, align: "r" })], { anchor: "ctr", tight: true }));
        });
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
    const { c, opt } = K;
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, fitBoxFont, pageTitle, refDate, axis, xOf, headA4, addSlide, drawRoadmapLane, hasCross, msPlace, mark, rows, milestones } = K;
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
    const { c } = K;
    const { W, on, TYPO, CLR, T, p, rateLevel, rateColor, headA4, BOT, drawTable, addSlide, mark, rows, allVocs, allDefs, gray } = K;
    // Slide 5: 단계별 공정 · 요구사항 · VOC · 결함 매트릭스
    if (on("reqvoc")) {
      mark("단계별 공정 · 요구사항 · VOC · 결함 매트릭스");
      const els = headA4("단계별 진척 현황 (WBS · 요구사항 · VOC · 테스트 결함)");
      const reqs = c.data.reqs || [];
      const domainOf = sys => ((rows.find(r => r[1] === sys) || [])[0]) || (WBSEngine.getSubsystemDomain(sys));
      const tr = c.order.map(sys => {
        const row = rows.find(r => r[1] === sys) || [];
        const { plan: wp, actual: wa, rate: wr } = WBSEngine.rowProgress(row);
        const rq = reqs.filter(r => r.system === sys && !Metrics.isDel(r));
        const { done: rd, rateText: rr } = Metrics.reqStats(rq);
        const vc = allVocs.filter(v => v.system === sys && !Metrics.isDel(v));
        const vs = Metrics.vocStats(vc);
        const df = allDefs.filter(d => d.system === sys);
        const { open: dfOpen, rateText: dfRate } = Metrics.countOf(df);
        const g = v => gray(sys, v);
        return [
          domainOf(sys), g({ text: sys, bold: true, color: CLR.INK }), WBSEngine.sysWeightText(sys),
          g(`${Metrics.f1(wp)}%`), g({ text: `${Metrics.f1(wa)}%`, bold: true }), g({ text: Metrics.rateText(wr), bold: rateLevel(wr) !== "ok", color: rateColor(wr) }),
          ...(WBSEngine.isMgmtSystem(sys) ? ["-", "-", "-"] : [`${rq.length}`, `${rd}`, rr]),
          `${vs.total}`, `${vs.done}`, vs.rateText,
          `${df.length}`, { text: `${dfOpen}`, bold: dfOpen > 0, color: dfOpen > 0 ? CLR.RED : CLR.BODY }, dfRate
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
        const parse = s2 => { const mm = String(s2).match(/([\d.]+)%\s*\/\s*([\d.]+)%\s*\((?:([\d.]+)%|-)\)/); if (mm && +mm[1] <= 0 && +mm[2] <= 0) return { text: "-", color: CLR.SUB };   // 계획 전 (화면과 같게)
          const rt = mm ? WBSEngine.progressOf(mm[1], mm[2]).rate : null;
          return mm ? { text: `${Metrics.f1(mm[1])}%/${Metrics.f1(mm[2])}% (${Metrics.rateText(rt)})`, color: rateColor(rt) } : { text: String(s2) }; };
        return g.rows.map(r => [r[0], gray(r[1], { text: r[1], bold: true })].concat(r.slice(2).map(v => gray(r[1], parse(v)))));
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
    const { c, on, W, TYPO, CLR, T, p, headA4, drawTable, addSlide, gray } = K;
    const list = (c.data.reqProg || []).filter(d => !WBSEngine.isMgmtSystem(d.sys));
    if (!on("reqprog") || !list.length) return;
    const els = headA4("요구사항별 진척 현황"), hold = list.some(d => d.hold), pct = v => v === null ? "-" : `${Metrics.f1(v)}%`;
    const warn = (v, color) => ({ text: `${v}`, bold: v > 0, color: v > 0 ? color : CLR.BODY });
    const row = d => [d.domain, gray(d.sys, { text: d.sys, bold: true, color: CLR.INK }), { text: `${d.total}`, bold: true }, `${d.done}`, `${d.prog}`, warn(d.late, CLR.RED), `${d.ready}`]
      .concat(hold ? [`${d.hold}`] : [], [gray(d.sys, pct(d.p)), gray(d.sys, { text: pct(d.a), bold: true }), warn(d.none, CLR.RED), { text: `${d.unlinked}`, color: CLR.SUB }]);
    const cw = hold ? 4 / 6 : 0.80;
    const end = drawTable(els, 0.36, 1.00, [["도메인", 1.25, "l"], ["파트", 1.20, "l"], ["전체", cw], ["완료", cw], ["진행", cw], ["지연", cw], ["진행전", cw]]
      .concat(hold ? [["보류", cw]] : [], [["계획", 0.84], ["실적", 0.84], ["Task 없는 요구사항", 1.0], ["요구사항 없는 Task", 0.98]]), list.map(row), 0.32,
      { groups: [["구분", 2], ["요구사항 상태 (건)", hold ? 6 : 5], ["진척률", 2], ["연결 안 된 것", 2]], label: "요구사항별 진척 현황" });
    els.push(T(0.36, end + 0.08, W - 0.72, 0.36, [p("※ 지연 = 연결된 Task 가 WBS 에서 지연인 요구사항 (종료일 지남 · 계획보다 뒤처짐) · 진척률 = 요구사항에 연결된 Task 만 계산", TYPO.CAP, { color: CLR.SUB })]));
    addSlide({ name: "요구사항별 진척", els });
  }
});

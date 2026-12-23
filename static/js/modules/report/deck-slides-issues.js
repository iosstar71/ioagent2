// 주간보고 PPT 장표 부품: 현안 장표 — 지연 · 리스크 · 외부 의존 · 테스트 결함 · 패치 (ExecDeck.SLIDES — 도구 K 는 deck-kit.js)
Object.assign(ExecDeck.SLIDES, {
  delay(K) {
    const { c, opt, D } = K;
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones } = K;
    // Slide 6+: 지연 Task · 주요 현안 · 마일스톤 (자동 페이지 분할)
    if (on("delay")) {
      mark("지연 Task · 주요 현안 · 마일스톤");
      const baseDelayTitle = `지연 Task · 현안 · 주요 마일스톤 (지연 ${delayedList.length}건)`;
      const makeDelayRows = (list, offset) => list.map((t, idx) => {
        const diff = (parseFloat(t.aProg) || 0) - (parseFloat(t.pProg) || 0);
        return [
          String(offset + idx + 1), { text: t.system || "-", bold: true, color: CLR.INK }, t.id || "-",
          { text: t.name || "-", align: "l", bold: true }, t.owner || "-", `${t.pProg}% / ${t.aProg}%`,
          { text: `${diff}%p`, bold: true, color: CLR.RED },
          { text: diff <= -20 ? "집중관리" : "지연", pill: true, pillW: 0.72, pillBg: diff <= -20 ? CLR.RED_BG : CLR.ORG_BG, color: diff <= -20 ? CLR.RED : CLR.WARN }
        ];
      });
      const delCols = [["No", 0.42], ["파트", 0.78], ["WBS", 0.85], ["지연 Task 명", 3.45, "l"], ["담당자", 1.15], ["계획/실적", 1.15], ["편차", 0.86], ["상태", 1.45]];
      const delPages = [];
      if (delayedList.length <= 6) delPages.push({ tasks: delayedList, offset: 0, showBottom: true });
      else {
        let idx = 0;
        while (delayedList.length - idx > 6) {
          const chunk = delayedList.slice(idx, idx + Math.min(12, delayedList.length - idx - 1));
          delPages.push({ tasks: chunk, offset: idx, showBottom: false });
          idx += chunk.length;
        }
        delPages.push({ tasks: delayedList.slice(idx), offset: idx, showBottom: true });
      }
      delPages.forEach((pg, pIdx) => {
        const els = headA4(pageTitle(baseDelayTitle, pIdx, delPages.length));
        els.push(T(0.36, 0.86, W - 0.72, 0.24, [p(`■ 지연 Task 현황 및 조치 관리 (${delayedList.length}건${delPages.length > 1 ? ` 중 ${pg.offset + 1}~${pg.offset + pg.tasks.length}번` : ""})`, TYPO.SUB, { bold: true, color: CLR.INK })]));
        let tblEnd = 1.76;
        if (!pg.tasks.length) {
          els.push(R(0.36, 1.16, W - 0.72, 0.60, CLR.BG_SUB, { shape: "round", line: CLR.LINE_D }));
          els.push(T(0.36, 1.16, W - 0.72, 0.60, [p("기준일 현재 지연된 Task가 없습니다.", TYPO.BODY, { bold: true, color: CLR.INK, align: "ctr" })], { anchor: "ctr" }));
        } else {
          tblEnd = drawTable(els, 0.36, 1.16, delCols, makeDelayRows(pg.tasks, pg.offset), pg.showBottom ? 0.34 : 0.40, { maxY: pg.showBottom ? 3.86 : BOT, label: "■ 지연 Task 현황 및 조치 관리" });
        }
        if (pg.showBottom) {
          // 아래 묶음(현안 · 마일스톤)은 지연 표 바로 아래부터 — 지연이 적으면 그만큼 위로 올라와 한 장에 더 들어감
          const by = Math.min(3.92, tblEnd + 0.24);
          const issLabel = "■ 파트별 주요 현안 및 미결 결함";
          els.push(T(0.36, by, 5.9, 0.24, [p(issLabel, TYPO.SUB, { bold: true, color: CLR.INK })]));
          const issueRows = [];
          c.sysReps.forEach(rep => {
            if (rep.issuesNotes && rep.issuesNotes.trim() && rep.issuesNotes.trim() !== "특이사항 없음") {
              issueRows.push([{ text: rep.scopeValue, bold: true }, { text: rep.issuesNotes.trim().replace(/\s*\r?\n\s*/g, " "), align: "l" }, { text: "현안", pill: true, pillBg: CLR.BG_TH, color: CLR.INK }]);
            }
          });
          allDefs.filter(d => (typeof DefectList !== "undefined" ? DefectList._getDefectStatus(d) : d.status) !== "완료").slice(0, 4).forEach(d => {
            const j = (Metrics.defectJudgeOf) ? Metrics.defectJudgeOf(d) : (d.judge || "결함");
            const isSev = j === "결함(심각)";
            issueRows.push([{ text: d.system || "-", bold: true }, { text: `[${d.id}] ${d.title}`, align: "l" }, { text: j, pill: true, pillBg: isSev ? CLR.RED_BG : CLR.BG_TH, color: isSev ? CLR.RED : CLR.INK }]);
          });
          if (issueRows.length) drawTable(els, 0.36, by + 0.28, [["파트", 0.80], ["주요 현안 / 미결 결함 내용", 4.15, "l"], ["구분", 1.00]], issueRows, 0.32, { label: issLabel });
          else {
            els.push(R(0.36, by + 0.28, 5.95, 2.50, CLR.BG_SUB, { shape: "round", line: CLR.LINE_D }));
            els.push(T(0.36, by + 0.28, 5.95, 2.50, [p("등록된 주요 현안 및 미결 결함이 없습니다.", TYPO.BODY, { color: CLR.MUTE, align: "ctr" })], { anchor: "ctr" }));
          }
          const mx = 6.52, mw = W - mx - 0.36;
          els.push(T(mx, by, mw, 0.24, [p("■ 주요 마일스톤 일정 (D-Day)", TYPO.SUB, { bold: true, color: CLR.INK })]));
          els.push(R(mx, by + 0.28, mw, 2.56, CLR.BG_SUB, { shape: "round", line: CLR.LINE_D }));
          const msList = milestones.slice(0, 5);
          if (msList.length) {
            els.push(R(mx + 0.34, by + 0.54, 0.018, Math.max(0.3, (msList.length - 1) * 0.46), CLR.LINE_D));
            msList.forEach((ms, i) => {
              const my = by + 0.44 + i * 0.46, dd = ms.date ? Math.ceil((new Date(ms.date) - new Date(refDate)) / 86400000) : 0, done = dd < 0;
              els.push(R(mx + 0.28, my + 0.09, 0.14, 0.14, done ? "6B7280" : (dd <= 14 ? CLR.RED : CLR.DIV_L), { shape: "ellipse", line: "FFFFFF" }));
              els.push(T(mx + 0.50, my + 0.02, 0.90, 0.28, [p(String(ms.date || "").slice(2).replace(/-/g, "."), TYPO.BODY, { color: CLR.SUB })], { anchor: "ctr" }));
              els.push(T(mx + 1.38, my + 0.02, 1.78, 0.28, this.fit([p(ms.name, TYPO.BODY, { bold: true, color: CLR.INK })], 1.78, 0.28), { anchor: "ctr" }));
              els.push(R(mx + mw - 0.74, my + 0.05, 0.62, 0.22, done ? CLR.BG_TH : (dd <= 14 ? CLR.RED_BG : CLR.BG_TH), { shape: "round", pill: true }));
              els.push(T(mx + mw - 0.74, my + 0.05, 0.62, 0.22, [p(done ? "완료" : `D-${dd}`, TYPO.CAP, { bold: !done && dd <= 14, color: done ? CLR.MUTE : (dd <= 14 ? CLR.RED : CLR.INK), align: "ctr" })], { anchor: "ctr" }));
            });
          }
        }
        addSlide({ name: pageTitle("지연·현안·마일스톤", pIdx, delPages.length), els });
      });
    }
  },
  risks(K) {
    const { c, opt, D } = K;
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones } = K;
    // 지연 · 현안 다음: 리스크 · 이슈 (등록한 것)
    const risk = c.data.riskReport;
    if (on("risks") && risk && risk.items.length) {
      mark("리스크 · 이슈");
      const nI = risk.items.filter(r => r.kind === "이슈").length;
      const els = headA4(`리스크 · 이슈 (등록 ${risk.items.length}건 — 이슈 ${nI} · 리스크 ${risk.items.length - nI})`);
      const label = "■ 리스크 · 이슈 및 대응";
      els.push(T(0.36, 0.86, W - 0.72, 0.24, [p(label, TYPO.SUB, { bold: true, color: CLR.INK })]));
      const rows = risk.items.map(r => [
        { text: r.kind, pill: true, pillBg: r.kind === "이슈" ? CLR.RED_BG : CLR.ORG_BG, color: r.kind === "이슈" ? CLR.RED : CLR.WARN }, r.id || "-", { text: r.system || "공통", bold: true },
        { text: r.title || "-", align: "l", bold: true }, r.impact || "-", { text: r.action || "-", align: "l" }, r.owner || "-", r.dueDate || "-"
      ]);
      drawTable(els, 0.36, 1.16, [["구분", 0.7], ["ID", 0.85], ["서브시스템", 0.85], ["제목", 2.6, "l"], ["영향", 0.5], ["대응", 2.4, "l"], ["담당자", 0.8], ["완료 예정일", 0.75]], rows, 0.34, { label });
      addSlide({ name: "리스크·이슈", els });
    }
  },
  deps(K) {
    const { c, opt, D } = K;
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones } = K;
    // 지연 · 현안 다음: 외부 의존 · 선행 현안 (주간보고 작성 화면에서 체크한 줄 + 한 줄 조치, 넘치면 (계속) 장)
    const depRep = Array.isArray(c.data.depReport) ? c.data.depReport : [];
    if (on("deps") && depRep.length) {
      mark("외부 의존 · 선행 현안");
      const nDep = depRep.filter(r => r.kind === "dep").length;
      const title = `외부 의존 · 선행 현안 (외부 의존 ${nDep}건 · 선행 Task ${depRep.length - nDep}건)`;
      const els = headA4(title);
      const label = "■ 외부 의존 · 선행 현안 및 최근 진행 기록";
      els.push(T(0.36, 0.86, W - 0.72, 0.24, [p(label, TYPO.SUB, { bold: true, color: CLR.INK })]));
      const pill = r => r.warnCode === "late" ? { bg: CLR.RED_BG, fg: CLR.RED } : r.warnCode === "ok" ? { bg: CLR.OK_BG, fg: CLR.OK } : { bg: CLR.ORG_BG, fg: CLR.WARN };
      const depRows = depRep.map(r => [
        { text: r.warn, pill: true, pillBg: pill(r).bg, color: pill(r).fg }, DepStatus.kindKo(r.kind), { text: r.system || "-", bold: true }, r.id || "-",
        { text: r.title || "-", align: "l", bold: true, sub: r.cat || "" }, { text: r.party || "-", align: "l" },
        { text: r.date || "-", sub: r.left || "", subColor: r.warnCode === "late" ? CLR.RED : CLR.WARN }, { text: r.action || "-", align: "l" }, r.owner || "-"
      ]);
      const depCols = [["경고", 0.92], ["구분", 0.72], ["서브시스템", 0.78], ["ID", 0.8], ["내용", 2.2, "l"], ["상대 · 선행", 1.3, "l"], ["필요일 · 시작", 0.85], ["최근 진행 기록", 1.82, "l"], ["담당자", 0.7]];
      drawTable(els, 0.36, 1.16, depCols, depRows, 0.34, { label });
      addSlide({ name: "외부 의존·선행 현안", els });
    }
  },
  defect(K) {
    const { c, opt, D } = K;
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones } = K;
    // Slide 7+: 테스트 결함 현황
    if (on("defect") && (allDefs.length > 0 || Metrics.hasTestStage(allVocs, refDate))) {
      mark("테스트 결함 현황 (판정별 · 조치율)");
      const d = allDefs.length
        ? (() => {
            const byJudge = {}, openByJudge = {};
            const judges = Metrics.DEFECT_JUDGES;
            judges.forEach(j => { byJudge[j] = 0; openByJudge[j] = 0; });
            let open = 0, severeOpen = 0;
            allDefs.forEach(item => {
              const st = typeof DefectList !== "undefined" ? DefectList._getDefectStatus(item) : (item.status || "대기");
              const j = Metrics.defectJudgeOf ? Metrics.defectJudgeOf(item) : (item.judge || "미판정");
              byJudge[j] = (byJudge[j] || 0) + 1;
              if (st !== "완료") { open++; openByJudge[j] = (openByJudge[j] || 0) + 1; if (j === "결함(심각)") severeOpen++; }
            });
            return { total: allDefs.length, open, severeOpen, undecided: byJudge["미판정"] || 0, rate: Metrics.pct(allDefs.length - open, allDefs.length), byJudge, openByJudge };
          })()
        : Metrics.defectStats(allVocs, refDate);
      const openDefs = allDefs.filter(x => (typeof DefectList !== "undefined" ? DefectList._getDefectStatus(x) : x.status) !== "완료");
      const baseDefTitle = `테스트 결함 현황 — 전체 ${d.total}건 · 미결 ${d.open}건 · 조치율 ${d.rate}%`;
      // 카드 없이 표만 (전체 · 미결 · 조치율은 제목에) — 첫 장도 다음 장과 같은 14줄
      const DEF_ROWS = 14, defPages = [];
      for (let i = 0; i < Math.max(1, openDefs.length); i += DEF_ROWS) defPages.push(openDefs.slice(i, i + DEF_ROWS));

      defPages.forEach((chunk, pIdx) => {
        const els = headA4(pageTitle(baseDefTitle, pIdx, defPages.length));
        if (pIdx === 0) {
          const judges = Metrics.DEFECT_JUDGES;
          els.push(T(0.36, 0.86, 4.0, 0.24, [p("■ 판정별 결함 집계", TYPO.SUB, { bold: true, color: CLR.INK })]));
          drawTable(els, 0.36, 1.16, [["판정 구분", 1.80, "l"], ["전체", 1.10], ["미결", 1.10]],
            judges.map(j => [{ text: j, bold: true }, `${(d.byJudge && d.byJudge[j]) || 0}`, { text: `${(d.openByJudge && d.openByJudge[j]) || 0}`, bold: !!(d.openByJudge && d.openByJudge[j]), color: (d.openByJudge && d.openByJudge[j]) ? CLR.RED : CLR.MUTE }]), 0.40);
          els.push(T(4.62, 0.86, 5.85, 0.24, [p(`■ 주요 미결 결함 목록 (${openDefs.length}건)`, TYPO.SUB, { bold: true, color: CLR.INK })]));
          if (chunk.length) {
            drawTable(els, 4.62, 1.16, [["ID", 0.90], ["파트", 0.70], ["결함 제목", 2.50, "l"], ["판정", 0.95], ["처리상태", 0.80]],
              chunk.map(x => {
                const j = Metrics.defectJudgeOf ? Metrics.defectJudgeOf(x) : (x.judge || "미판정");
                return [x.id || "-", x.system || "-", { text: x.title || "-", align: "l" },
                  { text: j, color: j === "결함(심각)" ? CLR.RED : CLR.INK, bold: j === "결함(심각)" },
                  typeof DefectList !== "undefined" ? DefectList._getDefectStatus(x) : (x.status || "대기")];
              }), 0.38);
          } else {
            els.push(R(4.62, 1.16, 5.85, 2.8, CLR.BG_SUB, { shape: "round", line: CLR.LINE_D }));
            els.push(T(4.62, 1.16, 5.85, 2.8, [p("미결 테스트 결함이 없습니다.", TYPO.BODY, { bold: true, color: CLR.INK, align: "ctr" })], { anchor: "ctr" }));
          }
        } else {
          els.push(T(0.36, 0.86, W - 0.72, 0.24, [p(`■ 미결 결함 상세 목록 (${pIdx * DEF_ROWS + 1}~${pIdx * DEF_ROWS + chunk.length}번)`, TYPO.SUB, { bold: true, color: CLR.INK })]));
          drawTable(els, 0.36, 1.16, [["ID", 1.10], ["파트", 0.90], ["결함 제목", 5.61, "l"], ["판정", 1.30], ["처리상태", 1.20]],
            chunk.map(x => {
              const j = Metrics.defectJudgeOf ? Metrics.defectJudgeOf(x) : (x.judge || "미판정");
              return [x.id || "-", x.system || "-", { text: x.title || "-", align: "l" },
                { text: j, color: j === "결함(심각)" ? CLR.RED : CLR.INK, bold: j === "결함(심각)" },
                typeof DefectList !== "undefined" ? DefectList._getDefectStatus(x) : (x.status || "대기")];
            }), 0.38);
        }
        addSlide({ name: pageTitle("테스트 결함 현황", pIdx, defPages.length), els });
      });
    }
  },
  patch(K) {
    const { c, opt, D } = K;
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones } = K;
    // Slides 8+: 서브시스템별 주간보고 (미니 로드맵 3종 지원 + 자동 페이지 분할)

    // ── 패치 실적 및 계획 (금주 진행 · 이후 계획) ──────────────────────────
    if (on("patch")) {
      const pWk = PatchList.forWeek(c.wObj && c.wObj.startDate, c.wObj && c.wObj.endDate);
      toc.push(["패치 실적 및 계획", slides.length + 1]);
      const els = headA4(`패치 실적 및 계획 — 금주 ${pWk.current.length}건 · 이후 계획 ${pWk.planned.length}건`);
      // 다른 쪽의 표와 같은 drawTable (머리 색 · 선 · 강조선 · 제목 모양 통일)
      const PCOLS = [["패치일자", 1.15], ["서브시스템", 1.05], ["패치내용", W - 0.72 - 4.80, "l"], ["패치대상", 1.70], ["상태", 0.90]];
      const drawPatchTbl = (titleTxt, rows, startY, maxY) => {
        els.push(T(0.36, startY, W - 0.72, 0.24, [p(titleTxt, TYPO.SUB, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
        const list = rows.length ? rows.map(r => [r.patchDate || "-", { text: r.system || "-", bold: true }, r.title || "-",
          PatchList.formatTargets(r.targets), { text: r.status || "진행전", color: r.status === "완료" ? CLR.OK : CLR.BODY }])
          : [[{ text: "해당 패치 항목 없음", span: PCOLS.length, color: CLR.MUTE }]];
        return drawTable(els, 0.36, startY + 0.28, PCOLS, list, 0.30, { maxY, label: titleTxt.replace(/ \(\d+건\)$/, "") }) + 0.14;
      };
      const nextY = drawPatchTbl(`■ 금주 진행 패치 목록 (${pWk.current.length}건)`, pWk.current, 0.86, 3.75);
      drawPatchTbl(`■ 이후 패치 계획 목록 (${pWk.planned.length}건)`, pWk.planned, Math.max(nextY + 0.08, 3.85), BOT);
      addSlide({ name: "패치 실적 및 계획", els });
    }
  }
});

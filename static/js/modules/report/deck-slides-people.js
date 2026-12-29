// 주간보고 PPT 장표 부품: 투입 인력 · 도메인 요약 · 서브시스템별 주간보고 장표 (ExecDeck.SLIDES — 도구 K 는 deck-kit.js)
Object.assign(ExecDeck.SLIDES, {
  staffing(K) {
    const { W, on, TYPO, CLR, T, R, p, pageTitle, refDate, headA4, BOT, addSlide, mark } = K;
    // ── 투입 인력 현황 (PM 이상이 골랐을 때만 · 자료가 있을 때만) ──────────────
    const stfRows = StaffList.visible();   // 화면과 같이 — 성명을 가려 보는 사람은 PPT 도 가림
    if (on("staffing") && stfRows.length) {
      mark("투입 인력 현황");
      const ref = Metrics.monthKey(refDate), sums = Metrics.staffSums(stfRows, ref), f2 = v => Metrics.mm(v).toFixed(2);
      // 표 하나: 서브시스템(병합) · 이름 · 역할 · 구분(위 계획 / 아래 실적) · 달 열 · 합계 — 맨 위 두 줄은 전체 합계 (소속 · 투입 기간은 넣지 않음)
      //  달 열은 프로젝트 기간 전부 (18개월이 넘으면 기준 월 둘레 18개월), 글자를 줄여 가로로 모두 보임
      const allM = Metrics.months(projectConfig.projectStartDate || ref + "-01", projectConfig.projectEndDate || ref + "-01");
      const MAXM = 18, ri = Math.max(0, allM.filter(k => k < ref).length);
      const m0 = allM.length <= MAXM ? 0 : Math.max(0, Math.min(ri - 8, allM.length - MAXM)), mon = allM.slice(m0, m0 + MAXM);
      const X0 = 0.36, FIX = [["서브시스템", 0.85], ["이름", 1.05], ["역할", 0.75], ["구분", 0.45]], TOTW = 0.62;
      const mw = (W - 0.72 - FIX.reduce((a, c) => a + c[1], 0) - TOTW) / Math.max(1, mon.length);
      const FS = mon.length > 14 ? 5.5 : 6.5, TO = { pad: 0.02, tight: true };
      // 행 높이는 보는 프로그램(PowerPoint · 한컴 · LibreOffice)이 실제로 그리는 높이에 맞춤 — 작게 적으면 프로그램이 늘려 그려 표가 장 아래로 넘침
      const RH = Math.max(0.25, ExecDeck.rowMin(FS, TO) + 0.05), HH = 0.28;
      const widths = FIX.map(col => col[1]).concat(mon.map(() => mw), [TOTW]);
      // PowerPoint 표 한 칸 (rowSpan · gridSpan 으로 합침 — 합쳐진 자리는 V · VH · H)
      const C = (text, o = {}) => ({ fill: o.fill || "FFFFFF", line: o.line || CLR.LINE, rowSpan: o.rowSpan, gridSpan: o.gridSpan,
        paras: [p(text, o.size || FS, { bold: !!o.bold, color: o.color || CLR.BODY, align: o.align || "ctr" })] });
      const V = { vMerge: true }, H = { hMerge: true }, VH = { vMerge: true, hMerge: true };
      // 사람 칸: 1.00 초과 빨강 · 계획보다 적은 실적 주황 (합계 줄은 색 없이)
      const val = (v, k, f, planV, total) => {
        if (f === "actual" && k > ref) return { text: "" };
        if (v === undefined || v === null || v === "") return { text: "" };
        const n = Metrics.mm(v);
        if (total) return { text: n.toFixed(2) };
        return { text: n.toFixed(2), color: n > 1 ? CLR.RED : (f === "actual" && n < Metrics.mm(planV) ? CLR.WARN : undefined) };
      };
      // 한 사람 = 두 줄 (위 계획 · 아래 실적), 맨 왼쪽 서브시스템은 같은 서브시스템끼리 병합 — 순서는 화면과 같음
      const people = StaffList.ordered(stfRows);
      // 지난 달: 머리 칸 회색 글자, 실적 줄은 옅은 파랑 바탕 (계획 줄과 구분) · 기준 월은 옅은 주황
      const PAST_ACT = "EAF1FB";
      const monFill = (k, f) => (k === ref ? CLR.ORG_BG : (k < ref && f === "actual" ? PAST_ACT : undefined));
      const headO = { fill: CLR.BG_TH, line: CLR.LINE_D, bold: true, color: CLR.INK, size: FS + 0.5 };
      const headRow = { h: HH, cells: FIX.map(([h]) => C(h, headO))
        .concat(mon.map(k => C(k.slice(2).replace("-", "."), Object.assign({}, headO, { fill: k === ref ? CLR.ORG_SOFT : CLR.BG_TH, color: k < ref ? CLR.MUTE : CLR.INK }))))
        .concat([C(mon.length < allM.length ? "전체 합계" : "합계", headO)]) };
      // 계획 · 실적 두 행 — lead1 · lead2: 두 행 앞의 칸 (위 행은 합친 칸, 아래 행은 합쳐진 자리)
      const pairRows = (lead1, lead2, plan, actual, o = {}) => ["plan", "actual"].map((f, j) => {
        const src = f === "plan" ? plan : actual;
        const cells = (j ? lead2 : lead1).concat([C(f === "plan" ? "계획" : "실적", { fill: o.fill, bold: !!o.bold, color: CLR.SUB })]);
        mon.forEach(k => {
          const v = val(src[k], k, f, plan[k], !!o.bold);
          cells.push(C(v.text, { fill: o.fill && !(k < ref && f === "actual") ? o.fill : (monFill(k, f) || o.fill), color: v.color, bold: !!o.bold || k === ref }));
        });
        cells.push(C(f2(Object.keys(src).reduce((a, k) => a + Metrics.mm(src[k]), 0)), { fill: o.fill || CLR.BG_SUB, bold: true }));
        return { h: RH, cells };
      });
      const totPlan = {}, totAct = {};
      Object.keys(sums.byMonth).forEach(k => { totPlan[k] = sums.byMonth[k].plan; if (k <= ref) totAct[k] = sums.byMonth[k].actual; });
      // 한 장의 사람 수: 합친 칸(서브시스템 · 이름 · 역할)이 있는 행을 프로그램에 따라 2할쯤 더 높게 그림 (LibreOffice 실측) — 넘치지 않게 그만큼 덜 넣음
      const PER_PAGE = Math.max(4, Math.floor((BOT - 0.05 - 1.16 - HH - RH * 2) / (RH * 2 * 1.2)));
      const pages = [];
      for (let i = 0; i < people.length; i += PER_PAGE) pages.push(people.slice(i, i + PER_PAGE));
      const title = `투입 인력 현황 — ${sums.people}명 · ${ref} 까지 계획 ${f2(sums.planToRef)} · 실적 ${f2(sums.actualToRef)} MM`;
      pages.forEach((chunk, pIdx) => {
        const els = headA4(pageTitle(pIdx ? "투입 인력 현황" : title, pIdx, pages.length));   // 이어지는 장은 짧은 제목 (긴 제목 + (계속)이 두 줄로 넘침)
        els.push(T(X0, 0.86, W - 0.72, 0.24, [p(`■ 월별 투입 현황 (MM · 사람마다 위 = 계획, 아래 = 실적 · 파란 바탕 = 지난 달 실적${m0 || mon.length < allM.length ? ` · ${mon[0]} ~ ${mon[mon.length - 1]}` : ""})`, TYPO.SUB, { bold: true, color: CLR.INK })]));
        // 맨 위: 전체 합계
        const tRows = [headRow].concat(pairRows([C(`합계 (${sums.people}명)`, { fill: CLR.BG_TH, bold: true, color: CLR.INK, rowSpan: 2, gridSpan: 3 }), H, H],
          [Object.assign({ gridSpan: 3 }, V), VH, VH], totPlan, totAct, { fill: CLR.BG_TH, bold: true }));
        // 서브시스템 묶음 (이 장 안에서 병합)
        for (let i = 0; i < chunk.length;) {
          const sname = chunk[i].subsystem || "";
          let j = i; while (j < chunk.length && (chunk[j].subsystem || "") === sname) j++;
          for (let k = i; k < j; k++) {
            const r = chunk[k], tbd = !r.empNo || String(r.empNo).toUpperCase() === "TBD";
            const sysCell = k === i ? C(sname || "-", { bold: true, color: CLR.INK, fill: CLR.BG_SUB, rowSpan: 2 * (j - i) }) : V;
            tRows.push(...pairRows([sysCell, C(r.name || "TBD", { bold: true, align: "l", color: tbd ? CLR.WARN : CLR.INK, rowSpan: 2 }), C(r.role || "-", { rowSpan: 2 })],
              [V, V, V], r.plan || {}, r.actual || {}));
          }
          i = j;
        }
        els.push(ExecDeck.table(X0, 1.16, widths, tRows, TO));
        els.push(R(X0, 1.16, W - 0.72, 0.02, CLR.DIV_L));
        addSlide({ name: pageTitle("투입 인력 현황", pIdx, pages.length), els });
      });
    }
  },
  domains(K) {
    const { c } = K;
    const { W, on, TYPO, CLR, T, p, num, rateLevel, rateColor, statusInfo, headA4, drawTable, addSlide, mark, rows } = K;
    // 도메인별 서브시스템 요약: 서브시스템 한 줄씩 (진척 · 상태 · 지연 · 금주 요약 · 현안) — 도메인마다 묶음 머리 줄, 넘치면 (계속) 장
    //  서브시스템이 25개면 서브시스템별 장 25장 대신 2 ~ 3장
    if (on("domains") && rows.length) {
      mark("도메인별 서브시스템 요약");
      const firstLine = s => String(s || "").split(/\r?\n/).map(v => v.trim()).filter(Boolean)[0] || "";
      const domOrder = [];
      rows.forEach(r => { const d = r[0] || "공통"; if (domOrder.indexOf(d) === -1) domOrder.push(d); });
      const cols = [["서브시스템", 1.30, "l"], ["담당", 0.80], ["계획", 0.55], ["실적", 0.55], ["달성률", 0.65], ["상태", 0.60], ["지연", 0.50], ["금주 요약", 0, "l"], ["주요 현안", 2.60, "l"]];
      cols[7][1] = W - 0.72 - cols.reduce((a, col) => a + col[1], 0);
      const tRows = [];
      let nDel = 0, nWarn = 0;
      domOrder.forEach(d => {
        const list = rows.filter(r => (r[0] || "공통") === d);
        const del = list.reduce((a, r) => a + (parseInt(r[9], 10) || 0), 0);
        tRows.push([{ text: `■ ${d} — 서브시스템 ${list.length} · 지연 Task ${del}건`, bold: true, align: "l", color: CLR.INK, fill: CLR.BG_TH, span: cols.length }]);
        list.forEach(r => {
          const sp = num(r[6]), sa = num(r[7]), sr = Metrics.achv(sp, sa), sDel = parseInt(r[9], 10) || 0, st = statusInfo(sr, sDel);
          if (st.label !== "정상") nWarn++;
          nDel += sDel;
          const rep = c.sysReps.find(x => x.scopeValue === r[1]) || {};
          const iss = firstLine(rep.issuesNotes);
          tRows.push([{ text: r[1], bold: true }, r[3] || "-", `${Math.round(sp)}%`, `${Math.round(sa)}%`, { text: `${sr}%`, bold: rateLevel(sr) !== "ok", color: rateColor(sr) },
            { text: st.label, pill: true, pillBg: st.bg, color: st.fg }, { text: String(sDel), color: sDel ? CLR.RED : CLR.MUTE, bold: sDel > 0 },
            { text: firstLine(rep.currentWeekSummary) || "-", color: rep.currentWeekSummary ? CLR.BODY : CLR.MUTE },
            { text: iss && iss !== "특이사항 없음" ? iss : "-", color: iss && iss !== "특이사항 없음" ? CLR.RED : CLR.MUTE }]);
        });
      });
      const title = `도메인별 요약 — 서브시스템 ${rows.length} · 주의/지연 ${nWarn} · 지연 Task ${nDel}건`;
      const els = headA4(title);
      const label = "■ 서브시스템별 진척 · 상태 · 금주 요약 (주간보고 첫 줄)";
      els.push(T(0.36, 0.86, W - 0.72, 0.24, [p(label, TYPO.SUB, { bold: true, color: CLR.INK })]));
      drawTable(els, 0.36, 1.14, cols, tRows, 0.30, { label });
      addSlide({ name: "도메인별 서브시스템 요약", els });
    }
  },
  // 서브시스템별 주간보고 (한 서브시스템 = 한 장, 넘치면 (계속) 장)
  sys(K) {
    const { c, on, toc, slides, rows, num } = K;
    if (!on("sys")) return;
    if (c.sysReps.length) toc.push(["서브시스템별 주간보고", slides.length + 1]);
    c.sysReps.forEach(rep => {
      const sys = rep.scopeValue, row = rows.find(r => r[1] === sys) || [];
      const sp = num(row[6]), sa = num(row[7]), issues = String(rep.issuesNotes || "").trim();
      const S = { rep, sys, row, sp, sa, sr: Metrics.achv(sp, sa), sDel: parseInt(row[9], 10) || 0, dy: SysPage.extraH(K, sys), hasIssue: issues && issues !== "특이사항 없음" };
      // 현안이 맨 아래 띠에 다 들어가지 않으면 금주 실적 칸의 글로 (넘친 줄은 (계속) 장에)
      S.issue = S.hasIssue ? K.brief(`⚠ 현안 · 지원 요청 : ${issues}`, K.TYPO.BODY, K.W - 0.94, 0.34, { bold: true, color: K.CLR.WARN }) : null;
      if (S.issue && S.issue.cut) S.longIssue = issues;
      S.hasIssue = S.hasIssue && !S.longIssue;
      const L = SysPage.lines(K, S), G = SysPage.boxes(K);
      SysPage.draw(K, S, L, G, SysPage.pages(K, S, L, G));
    });
  }
});

// 서브시스템 장의 부품: 로드맵 · 단계 표(위), 글 줄 모으기, 쪽 나누기, 그리기. S = 그 서브시스템의 값, L = 네 칸의 글, G = 칸 그리기 도구
const SysPage = {
  // L3 가 많거나 단계가 겹치면 로드맵을 높임 — 아래 네 칸은 그만큼 낮아짐
  extraH(K, sys) {
    const { opt, rmStyle, wbsAll, phasesOf, hasCross } = K;
    const many = phasesOf(sys).some(ph => wbsAll.filter(t => t && t.system === sys && t.level === 3 && String(t.id || "").startsWith(ph.id + ".")).length > 4);
    return rmStyle !== "gantt" && opt.roadmapLevel !== 2 && (many || hasCross(sys)) ? 0.56 : 0;
  },

  // 왼쪽 위: 미니 로드맵
  roadmap(K, S, els) {
    const { rmStyle, CLR, T, R, p, refDate, axis, xOf, drawRoadmapLane } = K;
    const { sys, dy } = S;
    const rmx = 0.36, rmy = 0.84, rmw = 6.08, rmh = 1.22 + dy;
    els.push(R(rmx, rmy, rmw, rmh, "FFFFFF", { shape: "round", line: CLR.LINE_D }));
    const mgx = rmx + 0.10, mgw = rmw - 0.20;
    const mTlX = rmStyle === "gantt" ? (mgx + 1.10) : mgx;
    const mTlW = rmStyle === "gantt" ? (mgw - 1.10 - 0.68) : mgw;
    axis.cells.forEach((c2, i) => {
      const mx = mTlX + mTlW * c2.x0;
      if (c2.label) els.push(T(mx, rmy + 0.02, mTlW * (c2.x1 - c2.x0), 0.18, [p(c2.label, 6.6, { color: CLR.MUTE, align: "ctr" })], { anchor: "ctr" }));
      if (i > 0) els.push(R(mx, rmy + 0.21, 0.008, rmh - 0.25, CLR.LINE));
    });
    els.push(R(mTlX, rmy + 0.21, mTlW, 0.01, CLR.LINE));
    drawRoadmapLane(els, mgx, rmy + 0.22, mgw, rmh - 0.36, sys, true, { full: true });
    const mRefX = mTlX + mTlW * xOf(refDate);
    els.push(R(mRefX, rmy + 0.21, 0.018, rmh - 0.23, CLR.REF));
    els.push(R(mRefX - 0.42, rmy + rmh - 0.13, 0.84, 0.18, CLR.REF, { shape: "round", pill: true }));
    els.push(T(mRefX - 0.42, rmy + rmh - 0.13, 0.84, 0.18, [p(`기준일 ${refDate.slice(5)}`, 6.5, { bold: true, color: "FFFFFF", align: "ctr" })], { anchor: "ctr" }));
  },

  // 오른쪽 위: 단계 진척 표
  phaseTable(K, S, els) {
    const rmy = 0.84;
    const { W, TYPO, CLR, T, p, rateLevel, rateColor, wbsAll, drawTable } = K;
    const { rep, sys, row, sp, sa, sr, sDel } = S;
    // 우측 단계별 진척률: 현재 진행 또는 지연(계획상 완료/착수이나 실적 < 100%) 단계만 표시
    const tx = 6.58, tw = W - tx - 0.36;
    const allSysPhases = wbsAll.filter(t => t && t.system === sys && t.level === 2);
    const activeSysPhases = allSysPhases.filter(ph => {
      const pp = Math.round(parseFloat(ph.pProg) || 0), pa = Math.round(parseFloat(ph.aProg) || 0);
      return Metrics.isProg(ph) || ph.status === "지연" || (pp > 0 && pa < 100) || (pa > 0 && pa < 100);
    });
    // 자리가 세 줄뿐이라 넘으면 많이 밀린 단계부터 셋 (순서는 WBS 순서 그대로), 나머지는 건수로
    const lag = ph => (parseFloat(ph.aProg) || 0) - (parseFloat(ph.pProg) || 0);
    const phAll = activeSysPhases.length ? activeSysPhases : allSysPhases.slice(-1), phTop = phAll.slice().sort((a, b) => lag(a) - lag(b)).slice(0, 3);
    const sysPhases = phAll.filter(ph => phTop.indexOf(ph) !== -1), phMore = phAll.length - sysPhases.length;
    const phRows = sysPhases.map(ph => {
      const pp = Math.round(parseFloat(ph.pProg) || 0), pa = Math.round(parseFloat(ph.aProg) || 0);
      const pr = pp > 0 ? Metrics.achv(pp, pa) : null;
      const period = `${String(ph.pStart || "").slice(5).replace(/-/g, ".")}~${String(ph.pEnd || "").slice(5).replace(/-/g, ".")}`;
      return [{ text: ph.name, align: "l", bold: true }, period, `${pp}%`, `${pa}%`, pr === null ? "-" : { text: `${pr}%`, bold: rateLevel(pr) !== "ok", color: rateColor(pr) }];
    });
    // 전체 기간 = 최상위(L1) 행 모두의 가장 이른 시작 ~ 가장 늦은 종료
    const l1 = wbsAll.filter(t => t && t.system === sys && t.level === 1), md = v => String(v || "").slice(5).replace(/-/g, ".");
    const totPeriod = l1.length ? `${md(l1.map(t => t.pStart).filter(Boolean).sort()[0])}~${md(l1.map(t => t.pEnd).filter(Boolean).sort().pop())}` : "-";
    phRows.push([{ text: "합계", bold: true, fill: CLR.BG_TH }, { text: totPeriod, bold: true, fill: CLR.BG_TH }, { text: `${Math.round(sp)}%`, bold: true, fill: CLR.BG_TH }, { text: `${Math.round(sa)}%`, bold: true, fill: CLR.BG_TH }, { text: `${sr}%`, bold: true, color: rateColor(sr), fill: CLR.BG_TH }]);
    // 단계 이름이 길어 줄이 늘면 글자를 한 단계씩 작게 (자르지 않음) — 로드맵 상자 높이 안에 들도록
    const phCols = [["진행·지연 단계", 1.25, "l"], ["기간", 1.00], ["계획", 0.52], ["실적", 0.52], ["달성률", 0.60]];
    const phSize = [7.0, 6.5, 6.0, 5.5].find(sz => drawTable([], tx, rmy, phCols, phRows, 0.19, { headSize: Math.min(TYPO.CAP, sz + 0.5), size: sz, maxY: 99 }) <= rmy + 1.02) || 5.5;
    drawTable(els, tx, rmy, phCols, phRows, 0.19, { headSize: Math.min(TYPO.CAP, phSize + 0.5), size: phSize, maxY: 99 });
    els.push(T(tx, rmy + 1.04, tw, 0.20, [p(`${phMore ? `외 진행 · 지연 단계 ${phMore}개 · ` : ""}가중치 ${WBSEngine.sysWeightText(sys)} · 담당 ${row[3] || rep.author || "-"} · 지연 ${sDel}건`, TYPO.CAP, { color: sDel > 0 ? CLR.RED : CLR.MUTE, align: "r" })], { anchor: "ctr" }));
  },

  // 네 칸의 글 (금주 실적 · 차주 계획 · 회의 금주 · 회의 차주)
  lines(K, S) {
    const { c, TYPO, CLR, p, refDate } = K;
    const { rep, sys } = S, snap = rep.snapshot ? WeeklyExport.data(rep) : c.data;
    const curAll = rep.currentWeekTasks || [], nxtAll = rep.nextWeekTasks || [];
    const cnt = (list, s) => list.filter(t => t.status === s).length;
    const mtgCur = (snap.meetingsCur || []).filter(x => x.system === sys);
    const vocs = (snap.vocs || []).filter(v => v.system === sys);
    const mtgNxt = (snap.meetingsNext || []).filter(x => x.system === sys);
    // VOC (Metrics.vocWeekly): 건수 줄은 늘 적고(VOC 가 하나도 없으면 VOC 줄 자체를 적지 않음), 신규(진행 상태 제외)는 모두,
    //  진행(그 주 접수여도)은 심각도 → 지연 순 3건까지 + 「외 N건 생략」. 차주 계획 = 미결을 같은 순서로 3건까지
    const vw = Metrics.vocWeekly(vocs, rep.startDate, rep.endDate, refDate);
    const vocTag = v => `${Metrics.vocSevere(v) ? "[심각] " : ""}${Metrics.vocLate(v, refDate) ? "[지연] " : ""}`;
    const vocColor = v => (Metrics.vocSevere(v) || Metrics.vocLate(v, refDate) ? CLR.RED : CLR.BODY);
    const more = n => (n > 0 ? [p(`외 ${n}건 생략`, TYPO.BODY, { color: CLR.MUTE })] : []);
    const B = TYPO.BODY, item = (text, o = {}) => p(text, B, Object.assign({ bullet: true }, o)), head = text => p(text, B, { bold: true, color: CLR.INK });
    const gap = () => p(" ", B);   // Task 묶음과 VOC 묶음 사이 빈 줄 (사용자 요청)
    // 담당자가 나눠 쓴 줄은 줄마다 문단으로 (한 문단에 넣으면 PPT 에서 줄바꿈이 사라져 붙어 나옴)
    const own = text => String(text || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean).map((s, i) => p(i ? s : `[담당자 요약] ${s}`, B, { bold: true, color: CLR.DIV_L }));
    const curLines = own(rep.currentWeekSummary)
      .concat([head(`[Task 진행] 금주 대상 ${curAll.length}건 — 완료 ${cnt(curAll, "완료")} · 진행 ${cnt(curAll, "진행")} · 지연 ${cnt(curAll, "지연")}`)])
      .concat(curAll.map(t => { const d = ExecDeck.cleanDetail(t); return item(`${t.name} (${t.status || "-"}${t.manual ? "" : `, ${t.aProg ?? 0}%`})${d ? ` — ${d}` : ""}`); }))
      .concat(vw.total ? [gap(), head(`[VOC 현황] 금주 신규 ${vw.newN}건 · 진행 ${vw.progN}건 · 잔여 ${vw.restN}건 · 완료 ${vw.doneN}건`)]
        .concat(vw.fresh.map(v => item(`[신규] ${vocTag(v)}${v.title} (${v.status}${v.action ? ` · ${v.action}` : ""})`, { color: vocColor(v) })))
        .concat(vw.prog.map(v => item(`${vocTag(v)}${v.title} (${v.status}${v.action ? ` · ${v.action}` : ""})`, { color: vocColor(v) })))
        .concat(more(vw.progMore)) : [])
      .concat(S.longIssue ? [gap(), p("⚠ 현안 · 지원 요청", B, { bold: true, color: CLR.WARN })].concat(S.longIssue.split(/\r?\n/).filter(s => s.trim()).map(s => item(s.trim(), { color: CLR.WARN }))) : []);
    const nxtLines = own(rep.nextWeekSummary)
      .concat([head(`[Task 계획] 차주 계획 ${nxtAll.length}건`)])
      .concat(nxtAll.map(t => item(`${t.name}${t.pEnd ? ` (~${String(t.pEnd).slice(5)})` : ""}`)))
      .concat(vw.openN ? [gap(), head(`[VOC 조치 계획] 미결 ${vw.openN}건`)]
        .concat(vw.next.map(v => item(`${vocTag(v)}${v.title}${v.dueDate ? ` (목표 ${String(v.dueDate).slice(5)})` : ""}${v.action ? ` — ${v.action}` : ""}`, { color: vocColor(v) })))
        .concat(more(vw.nextMore)) : []);
    const mtgLines = [head(`금주 회의 ${mtgCur.length}건`)]
      .concat(mtgCur.length ? mtgCur.map(x => item(`${String(x.date || "").slice(5)} ${x.title}${x.status ? ` (${x.status})` : ""}`)) : [item("금주 진행 회의 없음", { color: CLR.MUTE })]);
    const mtgNLines = [head(`차주 예정 회의 ${mtgNxt.length}건`)]
      .concat(mtgNxt.length ? mtgNxt.map(x => item(`${String(x.date || "").slice(5)} ${x.title}${x.startTime ? ` (${x.startTime})` : ""}`)) : [item("차주 예정 회의 없음", { color: CLR.MUTE })]);
    return { curLines, nxtLines, mtgLines, mtgNLines };
  },

  // 아래: 금주 실적 · 차주 계획 · 회의 일정 칸 — 칸마다 머리 행 + 여러 줄 글 한 칸의 표 (예전 모양 그대로)
  //  칸 높이는 고정, 글이 넘치면 넘친 줄부터 다음 장의 같은 칸으로 (글자는 줄이거나 자르지 않음)
  boxes(K) {
    const { TYPO, CLR, p } = K;
    const B = TYPO.BODY;
    const CT = { pad: 0.06 }, cpd = ExecDeck._cellPad(CT), HEADH = 0.28;
    const room = h => h - HEADH - cpd.y * 2 - 0.01, inner = w => w - cpd.x * 2;
    const split = (lines, w, h) => ExecDeck.splitParas(lines, inner(w), room(h));
    const cardTbl = (els, x, y, w, h, title, lines) => els.push(ExecDeck.table(x, y, [w], [
      { h: HEADH, cells: [{ fill: CLR.BG_TH, line: CLR.LINE_D, paras: [p(title, TYPO.TH, { bold: true, color: CLR.INK })] }] },
      { h: h - HEADH, cells: [{ fill: "FFFFFF", line: CLR.LINE_D, anchor: "t", paras: lines.length ? lines : [p("추가 항목 없음", B, { color: CLR.MUTE })] }] }
    ], CT));
    return { cardTbl, split, inner, cpd, HEADH, colW: 5.00, rxCol: 5.48, CW1: 5.10, CW2: 4.87 };
  },

  // 현안 · 지원 요청 띠 (맨 아래)
  issueBar(K, S, els) {
    const { W, CLR, T, R } = K;
    els.push(R(0.36, 6.66, W - 0.72, 0.38, CLR.ORG_BG, { shape: "round", line: CLR.ORG }));
    els.push(R(0.36, 6.66, 0.06, 0.38, CLR.RED));
    els.push(T(0.50, 6.66, W - 0.94, 0.38, S.issue.paras, { anchor: "ctr", tight: true }));
  },

  // 쪽 나누기: 첫 장 (로드맵 + 네 칸) → 다 들어가면 한 장. 넘친 글은 다음 장의 두 칸(금주 · 차주)으로, 넘친 회의는 그 칸 뒤에 이어서
  pages(K, S, L, G) {
    const { p, TYPO, CLR } = K, head = text => p(text, TYPO.BODY, { bold: true, color: CLR.INK });
    const { dy, hasIssue } = S;
    const { curLines, nxtLines, mtgLines, mtgNLines } = L;
    const { split, inner, cpd, HEADH, colW, CW1, CW2 } = G;
    const first = issue => {
      const midH = (issue ? 4.14 : 4.62) - dy, topH = (issue ? 2.86 : 3.24) - dy * 0.7, botH = midH - topH - 0.10;
      return { topH, botH, c: split(curLines, colW, topH), n: split(nxtLines, colW, topH), mc: split(mtgLines, colW, botH), mn: split(mtgNLines, colW, botH) };
    };
    const done = f => !f.c.rest.length && !f.n.rest.length && !f.mc.rest.length && !f.mn.rest.length;
    let f1 = first(hasIssue);
    const pages = [];
    if (done(f1)) pages.push({ f1, issue: hasIssue });
    else {
      // 한 장에 안 들어가면: 첫 장은 Task · VOC 칸만 (회의 칸 없이 높이를 다 씀), 회의 일정 · 현안은 다음 장(넘친 글 아래)에 (사용자 요청)
      const fullH = 4.62 - dy, gap = 0.10, TOPY = 1.14, BOTY = 7.04, issH = hasIssue ? 0.48 : 0;
      const need = (lines, w) => (lines.length ? HEADH + ExecDeck.parasH(lines, inner(w)) + cpd.y * 2 + 0.02 : 0);
      const fA = { topH: fullH, c: split(curLines, colW, fullH), n: split(nxtLines, colW, fullH) };
      pages.push({ f1: fA, issue: false, noMtg: true });
      let rc = fA.c.rest, rn = fA.n.rest;
      const mH = Math.max(need(mtgLines, CW1), need(mtgNLines, CW2));
      const avail = BOTY - TOPY - issH;
      if (mH > avail) {
        // 회의가 한 장보다 길면 예전처럼 넘친 글 뒤에 이어 씀
        rc = rc.concat([head("회의 일정 (금주 실적)")], mtgLines); rn = rn.concat([head("회의 일정 (차주 계획)")], mtgNLines);
      }
      for (let guard = 0; guard < 30 && (rc.length || rn.length || mH <= avail); guard++) {
        const tH = Math.max(need(rc, CW1), need(rn, CW2));
        if (mH <= avail && tH + (tH ? gap : 0) + mH <= avail) {
          pages.push({ c: rc, n: rn, h: tH, mtg: { y: TOPY + tH + (tH ? gap : 0), h: avail - tH - (tH ? gap : 0) }, issue: hasIssue });
          break;
        }
        if (!rc.length && !rn.length) { pages.push({ c: [], n: [], h: 0, issue: hasIssue }); break; }
        const fullC = BOTY - TOPY - (mH > avail ? issH : 0), a = split(rc, CW1, fullC), b = split(rn, CW2, fullC);
        if (!a.rest.length && !b.rest.length && mH > avail) { pages.push({ c: a.head, n: b.head, h: fullC, issue: hasIssue }); break; }
        pages.push({ c: a.head, n: b.head, h: fullC, issue: false });
        rc = a.rest; rn = b.rest;
      }
    }
    return pages;
  },

  draw(K, S, L, G, pages) {
    const { TYPO, CLR, T, p, pageTitle, headA4, addSlide } = K;
    const { sys, dy } = S;
    const { mtgLines, mtgNLines } = L;
    const { cardTbl, colW, CW1, CW2, rxCol } = G;
    const baseSysTitle = `[${sys}] 서브시스템 주간보고`;
    pages.forEach((pg, pIdx) => {
      const els = headA4(pageTitle(baseSysTitle, pIdx, pages.length)), cont = pages.length > 1 && pIdx < pages.length - 1 ? " (계속)" : "";
      if (pg.f1) {
        this.roadmap(K, S, els);
        this.phaseTable(K, S, els);
        const midTop = 2.42 + dy, f = pg.f1;
        els.push(T(0.36, 2.16 + dy, colW, 0.22, [p("■ 금주 실적 (Task · VOC)", TYPO.SUB, { bold: true, color: CLR.INK })]));
        els.push(T(rxCol, 2.16 + dy, colW, 0.22, [p("■ 차주 계획 (Task · VOC)", TYPO.SUB, { bold: true, color: CLR.INK })]));
        cardTbl(els, 0.36, midTop, colW, f.topH, `Task 진행 및 VOC 현황${cont}`, f.c.head);
        cardTbl(els, rxCol, midTop, colW, f.topH, `Task 계획 및 VOC 조치 계획${cont}`, f.n.head);
        if (!pg.noMtg) {
          cardTbl(els, 0.36, midTop + f.topH + 0.10, colW, f.botH, `회의 일정 (금주 실적)${f.mc.rest.length ? " (계속)" : ""}`, f.mc.head);
          cardTbl(els, rxCol, midTop + f.topH + 0.10, colW, f.botH, `회의 일정 (차주 계획)${f.mn.rest.length ? " (계속)" : ""}`, f.mn.head);
        }
      } else {
        els.push(T(0.36, 0.86, CW1, 0.24, [p("■ 금주 실적 (상세 계속)", TYPO.SUB, { bold: true, color: CLR.INK })]));
        els.push(T(5.60, 0.86, CW2, 0.24, [p("■ 차주 계획 (상세 계속)", TYPO.SUB, { bold: true, color: CLR.INK })]));
        if (pg.h > 0) {
          cardTbl(els, 0.36, 1.14, CW1, pg.h, `Task 진행 및 VOC 현황${cont || " (계속)"}`, pg.c);
          cardTbl(els, 5.60, 1.14, CW2, pg.h, `Task 계획 및 VOC 조치 계획${cont || " (계속)"}`, pg.n);
        }
        if (pg.mtg) {
          cardTbl(els, 0.36, pg.mtg.y, CW1, pg.mtg.h, "회의 일정 (금주 실적)", mtgLines);
          cardTbl(els, 5.60, pg.mtg.y, CW2, pg.mtg.h, "회의 일정 (차주 계획)", mtgNLines);
        }
      }
      if (pg.issue) this.issueBar(K, S, els);
      addSlide({ name: pageTitle(`[${sys}] 주간보고`, pIdx, pages.length), els });
    });
  }
};

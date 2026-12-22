// =============================================================================
// 주간보고(파워포인트) A4 슬라이드 레이아웃 빌더 (exec-deck-slides.js)
// -----------------------------------------------------------------------------
//  - exec-deck.js 에서 분리된 A4 보고서 슬라이드 생성 전용 모듈입니다.
//  - index.html 에서 exec-deck.js 바로 다음에 순차 로드됩니다.
// =============================================================================
Object.assign(ExecDeck, {
  _buildExecA4(c, opt, D) {
    const W = this.AW, Hh = this.AH;
    const on = k => opt.sections.indexOf(k) !== -1;
    const rmStyle = opt.roadmapStyle || "trapezoid";
    const P = D.pal;
    const lv2Pal = D.lv2Pal;

    const TYPO = { COVER: 24, KPI: 20, TITLE: 16, SUB: 10, TH: 8.5, BODY: 8.5, CAP: 7.5 };
    const CLR = {
      INK: "111827", BODY: "1F2937", SUB: "4B5563", MUTE: "6B7280",
      LINE: "E5E7EB", LINE_D: "D1D5DB", BG_SUB: "F9FAFB", BG_TH: "F3F4F6",
      RED: "DC2626", ORG: "F47725", ORG_SOFT: "FED7AA", WARN: "B45309",
      RED_BG: "FEF2F2", ORG_BG: "FFF7ED", OK_BG: "F3F4F6", OK: "15803D",
      DIV_L: P.divL || "EA002C", DIV_R: P.divR || "F47725", REF: P.refCol || "EA002C"
    };

    const T = (x, y, w, h, paras, o = {}) => Object.assign({ t: "text", x, y, w, h, paras }, o);
    const R = (x, y, w, h, fill, o = {}) => Object.assign({ t: "rect", x, y, w, h, fill }, o);
    const p = (text, size, o = {}) => ({
      text: String(text === undefined || text === null ? "" : text),
      size, bold: !!o.bold, color: o.color || CLR.BODY, align: o.align || "l", bullet: !!o.bullet
    });
    const num = v => parseFloat(String(v === undefined || v === null ? 0 : v).replace(/%/g, "")) || 0;

    const fitBoxFont = (text, wIn, hIn, maxPt, minPt) => {
      const str = String(text || "").trim();
      if (!str) return maxPt;
      const charUnits = [...str].reduce((acc, ch) => acc + (ch.charCodeAt(0) > 0x2E80 ? 1.05 : 0.56), 0);
      for (let sz = maxPt; sz >= minPt; sz -= 0.4) {
        const usableW = Math.max(8, wIn * 72 - 4);
        const charsPerLine = Math.max(1, usableW / (sz * 0.94));
        if (Math.ceil(charUnits / charsPerLine) * (sz * 1.22) <= hIn * 72 + 1.5) return Math.round(sz * 10) / 10;
      }
      return minPt;
    };

    const pageTitle = (baseTitle, pageIdx, totalPages) => (totalPages > 1 && pageIdx < totalPages - 1) ? `${baseTitle} (계속)` : baseTitle;
    const rateColor = r => r < 75 ? CLR.RED : r < 90 ? CLR.WARN : CLR.INK;
    const statusInfo = (rate, delCnt) => {
      if (rate < 75 || delCnt >= 3) return { label: "지연", fg: CLR.RED, bg: CLR.RED_BG };
      if (rate < 90 || delCnt >= 1) return { label: "주의", fg: CLR.WARN, bg: CLR.ORG_BG };
      return { label: "정상", fg: CLR.INK, bg: CLR.OK_BG };
    };

    const refDate = c.data.reportDate || (typeof projectConfig !== "undefined" && projectConfig.reportDate) || DayUtil.today();
    const wkShort = `W${String(c.wObj.weekNum).padStart(2, "0")}`;
    const rangeFull = `${c.wObj.startDate || ""} ~ ${c.wObj.endDate || ""}`;
    const weekRight = `${wkShort} (${rangeFull})`;

    const pStart = (typeof projectConfig !== "undefined" && projectConfig.projectStartDate) || `${refDate.slice(0, 4)}-01-01`;
    const pEnd = (typeof projectConfig !== "undefined" && projectConfig.projectEndDate) || `${refDate.slice(0, 4)}-12-31`;
    const t0 = new Date(pStart).getTime(), t1 = Math.max(t0 + 86400000 * 30, new Date(pEnd).getTime());
    const axis = ExecDeck.timeAxis(t0, t1);   // 로드맵 눈금 = 프로젝트 실제 기간
    const xOf = dt => {
      if (!dt) return 0;
      const tt = new Date(dt).getTime();
      return Math.max(0, Math.min(1, (tt - t0) / (t1 - t0)));
    };
    const wbsAll = (typeof wbsData !== "undefined" && Array.isArray(wbsData)) ? wbsData : [];

    // 테마별 헤더 (Classic Navy는 진한 네이비 헤더 바, 나머지는 화이트 헤더 + 듀얼 구분선)
    const headA4 = title => Object.assign(headA4Els(title), { title });
    const headA4Els = (title) => {
      const footer = [
        R(0, Hh - 0.32, W * 0.68, 0.018, CLR.DIV_L),
        R(W * 0.68, Hh - 0.32, W * 0.32, 0.018, CLR.DIV_R),
        T(0.36, Hh - 0.29, 6.8, 0.26, [p(`${c.projName}  ·  주간보고서`, TYPO.CAP, { color: CLR.MUTE })], { anchor: "ctr" })
      ];
      if (D.headerStyle === "dark") {
        return [
          R(0, 0, W, Hh, "FFFFFF"),
          R(0, 0, W, 0.68, P.headerBg || CLR.DIV_L),
          R(0.36, 0.18, 0.055, 0.32, CLR.DIV_R),
          T(0.49, 0.10, 7.65, 0.48, [p(title, TYPO.TITLE, { bold: true, color: "FFFFFF" })], { anchor: "ctr" }),
          T(W - 2.65, 0.12, 2.29, 0.44, [p(weekRight, TYPO.CAP, { color: "DBEAFE", align: "r" })], { anchor: "ctr" }),
          R(0, 0.68, W, 0.036, CLR.DIV_R),
          ...footer
        ];
      }
      return [
        R(0, 0, W, Hh, "FFFFFF"),
        R(0.36, 0.16, 0.055, 0.21, CLR.DIV_L),
        R(0.36, 0.37, 0.055, 0.17, CLR.DIV_R),
        T(0.49, 0.12, 7.65, 0.48, [p(title, TYPO.TITLE, { bold: true, color: CLR.INK })], { anchor: "ctr" }),
        T(W - 2.65, 0.14, 2.29, 0.44, [p(weekRight, TYPO.CAP, { color: CLR.SUB, align: "r" })], { anchor: "ctr" }),
        R(0, 0.68, W * 0.68, 0.032, CLR.DIV_L),
        R(W * 0.68, 0.68, W * 0.32, 0.032, CLR.DIV_R),
        ...footer
      ];
    };

    // 본문 표는 모두 이 함수로 — 머리 칸(연회색 · 진한 글자 · 굵게 · TH 크기) · 선(머리 LINE_D, 칸 LINE, 0.75pt) · 맨 위 강조선이 같음.
    //  행 높이는 rh(한 줄 글자가 들어가는 높이 이상), 글자가 길면 그 행만 글자가 다 들어가는 높이로 — 글자는 줄이거나 자르지 않음
    //  o.maxY(기본: 아래 선 위)를 넘는 행은 다음 장(같은 제목 + (계속))으로 — o.label 은 다음 장의 표 위 소제목
    //  칸 값: 글자 또는 { text, bold, color, fill, align, pill, pillBg, sub(둘째 줄 작은 글자), span(오른쪽 칸과 합침) }, 행 배열의 .h 로 그 행만 높이를 바꿈
    //  o.groups: 머리 위에 묶음 머리 행 [[글자, 칸 수], …], o.headSize 는 쪽 안의 작은 보조 표에만 (서브시스템 쪽의 단계 표)
    const BOT = Hh - 0.42;
    const drawTable = (els, x, y, cols, rows, rh, o = {}) => {
      const size = o.size || TYPO.BODY, hsz = o.headSize || TYPO.TH, widths = cols.map(col => col[1]);
      rh = Math.max(rh, ExecDeck.rowMin(size));
      const totalW = widths.reduce((a, b) => a + b, 0);
      const headCell = (text, w, span) => ({ fill: CLR.BG_TH, line: CLR.LINE_D, gridSpan: span, paras: [p(text, hsz, { bold: true, color: CLR.INK, align: "ctr" })], _w: w });
      const headH = cells => Math.max(rh, ...cells.map(c => ExecDeck.cellNeed(c.paras, c._w, { pad: 0.04 })));
      const spanRow = (cells, n) => cells.reduce((a, c) => a.concat([c], Array.from({ length: (c.gridSpan || 1) - 1 }, () => ({ hMerge: true }))), []).slice(0, n);
      const heads = [];
      if (o.groups) {
        let j = 0;
        const cells = o.groups.map(([t, n]) => { const w = widths.slice(j, j + n).reduce((a, b) => a + b, 0); j += n; return headCell(t, w, n); });
        heads.push({ h: headH(cells), cells: spanRow(cells, cols.length) });
      }
      const hc = cols.map(([h], j) => headCell(h, widths[j]));
      heads.push({ h: headH(hc), cells: hc });
      // PowerPoint 표 칸에는 둥근 상태 표시를 넣을 수 없어 상태 칸은 칸 바탕색 + 굵은 색 글자 (표에 맞는 네모 모양)
      const body = rows.map((r, i) => {
        const cells = [];
        for (let j = 0, k = 0; j < cols.length; k++) {
          const cell = r[k], v = (typeof cell === "object" && cell !== null) ? cell : { text: cell === undefined ? "" : cell };
          const span = Math.max(1, Math.min(v.span || 1, cols.length - j)), al = cols[j][2];
          const paras = v.pill ? [p(v.text, o.size || TYPO.CAP, { bold: true, color: v.color || CLR.INK, align: "ctr" })]
            : [p(v.text, size, { align: v.align || al || "ctr", bold: !!v.bold, color: v.color || CLR.BODY })]
              .concat(v.sub ? [p(v.sub, TYPO.CAP, { align: v.align || al || "ctr", color: v.subColor || CLR.SUB })] : []);
          cells.push({ fill: v.pill ? (v.pillBg || CLR.BG_TH) : (v.fill || (i % 2 ? CLR.BG_SUB : "FFFFFF")), line: CLR.LINE, gridSpan: span, paras, _w: widths.slice(j, j + span).reduce((a, b) => a + b, 0) });
          for (let s2 = 1; s2 < span; s2++) cells.push({ hMerge: true });
          j += span;
        }
        return { h: Math.max(r.h || rh, ...cells.filter(c => c.paras).map(c => ExecDeck.cellNeed(c.paras, c._w, { pad: 0.04 }))), cells };
      });
      const top = heads.reduce((a, r) => a + r.h, 0);
      const n = ExecDeck.fitRows(y, top, body, o.maxY || BOT);
      if (n < body.length) (els.cont || (els.cont = [])).push({ x, cols, rows: rows.slice(n), rh, o, label: o.label });
      if (!n && body.length) return y;
      els.push(ExecDeck.table(x, y, widths, heads.concat(body.slice(0, n)), { pad: 0.04 }));
      if (!o.noRule) els.push(R(x, y, totalW, 0.02, CLR.DIV_L));
      return y + top + body.slice(0, n).reduce((a, r) => a + r.h, 0);
    };
    // 장 하나 더하기 — 그 장의 표가 넘긴 행은 바로 뒤에 (계속) 장을 만들어 이어 그림 (표마다 같은 x 자리, 위에서부터 차례로)
    const addSlide = sl => {
      slides.push(sl);
      let src = sl.els, k = 1;
      while (src.cont && src.cont.length) {
        const list = src.cont;
        src.cont = null;
        const base = String(src.title || sl.name).replace(/ \(계속\)$/, "");
        const els = headA4(`${base} (계속)`), yAt = {};
        list.forEach(t => {
          let y = yAt[t.x] || 0.86;
          if (t.label) {
            els.push(T(t.x, y, t.cols.reduce((a, col) => a + col[1], 0), 0.24, [p(`${t.label} (계속)`, TYPO.SUB, { bold: true, color: CLR.INK })]));
            y += 0.28;
          }
          yAt[t.x] = drawTable(els, t.x, y, t.cols, t.rows, t.rh, Object.assign({}, t.o, { maxY: BOT })) + 0.16;
        });
        slides.push({ name: `${String(sl.name).replace(/ \(계속\)$/, "")} (계속 ${k++})`, els });
        src = els;
      }
    };

    // -------------------------------------------------------------------------
    // 공용 로드맵 레인 렌더러 (4종 방식: trapezoid / round / gantt / bracket)
    // -------------------------------------------------------------------------
    // 세부 작업 상자 배치: 한 줄에 다 넣되 상자가 너무 좁아지면(0.45in 미만) 줄을 늘림 — 빼는 작업은 없음 (글자는 줄이고, 그래도 길면 넘쳐도 둠)
    const subGrid = (n, w, h) => {
      let rowsN = 1;
      while (rowsN < n && (w - 0.03 * (Math.ceil(n / rowsN) - 1)) / Math.ceil(n / rowsN) < 0.45) rowsN++;
      const cols = Math.ceil(n / rowsN);
      return { cols, w: (w - 0.03 * (cols - 1)) / cols, h: Math.max(0.12, (h - 0.03 * (rowsN - 1)) / rowsN) };
    };
    const drawRoadmapLane = (els, gx, ly, gw, laneH, sys, compact) => {
      const phases = wbsAll.filter(t => t && t.system === sys && t.level === 2 && t.pStart && t.pEnd);
      if (!phases.length) return;

      // [방식 3] Gantt 막대 방식 (선명한 상태 색상 + 연한 계획 바탕 + 우측 실적/계획%)
      if (rmStyle === "gantt") {
        const showPh = phases;   // 단계는 모두 (줄 높이를 줄임)
        const rh = Math.min(compact ? 0.25 : 0.21, (laneH - 0.08) / Math.max(1, showPh.length));
        const labelW = compact ? 1.10 : 1.18;
        const pctW = 0.68;
        const barX0 = gx + labelW, barW = Math.max(1.2, gw - labelW - pctW);
        showPh.forEach((ph, i) => {
          const ry = ly + 0.04 + i * rh;
          const pp = Math.round(parseFloat(ph.pProg) || 0), pa = Math.round(parseFloat(ph.aProg) || 0);
          const ach = pp > 0 ? Metrics.achv(pp, pa) : 100;
          const isDone = pa >= 100;
          const isDel = ph.status === "지연" || (ph.pEnd < refDate && !isDone) || (pp > 0 && ach < 75);
          const isWarn = !isDone && !isDel && pp > 0 && ach < 90;
          // 선명한 UI 스타일 막대 색
          const planBg = isDel ? "FEE2E2" : isWarn ? "FFEDD5" : isDone ? "DCFCE7" : "E0E7FF";
          const actFill = isDel ? "DC2626" : isWarn ? "F47725" : isDone ? "15803D" : (P.ganttMain || "2563EB");

          const isDateActive = !!(ph.pStart && ph.pEnd && ph.pStart <= refDate && ph.pEnd >= refDate);
          els.push(T(gx + 0.02, ry, labelW - 0.06, rh, [
            p(ph.name, fitBoxFont(ph.name, labelW - 0.08, rh, 7.2, 5.2), { bold: isDateActive, color: isDateActive ? CLR.INK : CLR.BODY, align: "r" })
          ], { anchor: "ctr", tight: true }));

          const x1 = barX0 + barW * xOf(ph.pStart), x2 = barX0 + barW * xOf(ph.pEnd);
          const bw = Math.max(0.16, x2 - x1);
          const bh = Math.max(0.11, rh - 0.06);
          const by = ry + (rh - bh) / 2;
          els.push(R(x1, by, bw, bh, planBg, { shape: "round", line: isDel ? "F87171" : isWarn ? "FB923C" : null }));
          if (pa > 0) {
            els.push(R(x1, by, Math.max(0.06, bw * Math.min(100, pa) / 100), bh, actFill, { shape: "round" }));
          }
          els.push(T(barX0 + barW + 0.04, ry, pctW - 0.04, rh, [
            p(`${pa}/${pp}%`, 6.8, { bold: isDel || isWarn, color: isDel ? CLR.RED : isWarn ? CLR.WARN : CLR.SUB, align: "r" })
          ], { anchor: "ctr", tight: true }));
        });
        return;
      }

      // [방식 2] 라운드 박스 방식 (Lv2 둥근 외곽 프레임 + Lv3 둥근 작업 블록 · Lv2 5색 균일 명도/채도)
      if (rmStyle === "round") {
        const hasOverlap = phases.some((a, ai) => phases.some((b, bi) => bi > ai && a.pStart < b.pEnd && b.pStart < a.pEnd));
        const subRowsEnd = [0, 0];
        phases.forEach((ph, pIdx) => {
          const x1 = gx + gw * xOf(ph.pStart), x2 = gx + gw * xOf(ph.pEnd);
          const bw = Math.max(0.42, x2 - x1 - 0.03);
          let rIdx = 0;
          if (hasOverlap) { rIdx = x1 >= subRowsEnd[0] - 0.02 ? 0 : 1; subRowsEnd[rIdx] = x1 + bw; }
          const byPh = hasOverlap ? (ly + 0.04 + rIdx * ((laneH - 0.12) / 2 + 0.04)) : (ly + 0.06);
          const bhPh = hasOverlap ? ((laneH - 0.12) / 2) : (laneH - 0.12);
          const isActive = !!(ph.pStart && ph.pEnd && ph.pStart <= refDate && ph.pEnd >= refDate);
          const stBase = lv2Pal[pIdx % lv2Pal.length];
          const st = isActive ? Object.assign({}, stBase, { bg: stBase.actBg || stBase.bg, bd: stBase.actBd || stBase.bd, fg: stBase.actFg || stBase.fg, subBd: stBase.bd }) : stBase;

          els.push(R(x1 + 0.01, byPh, bw, bhPh, st.bg, { shape: "round", line: st.bd, lineW: isActive ? 1.6 : 1.0 }));
          const titleH = bhPh < 0.52 ? 0.16 : (compact ? 0.20 : 0.22);
          els.push(T(x1 + 0.05, byPh + 0.02, Math.max(0.24, bw - 0.10), titleH, [
            p(ph.name, fitBoxFont(ph.name, bw - 0.10, titleH, 7.5, 5.2), { bold: true, color: st.fg, align: "l" })
          ], { anchor: "ctr", tight: true }));

          const subs = wbsAll.filter(t => t && t.system === sys && t.level === 3 && String(t.id || "").startsWith(ph.id + ".") && t.pStart && t.pEnd);
          if (subs.length && bhPh >= 0.36 && bw >= 0.48) {
            const innerY = byPh + titleH + 0.03, innerH = Math.max(0.20, bhPh - titleH - 0.07);
            const innerL = x1 + 0.05, innerW = Math.max(0.26, bw - 0.10);
            const overlapSub = subs.length >= 2 && subs[0].pStart === subs[1].pStart && subs[0].pEnd === subs[1].pEnd;
            if (overlapSub) {
              const sh = (innerH - 0.03 * (subs.length - 1)) / subs.length;
              subs.forEach((sb, si) => {
                els.push(R(innerL, innerY + si * (sh + 0.03), innerW, sh, st.subBg, { shape: "round", line: st.subBd }));
                els.push(T(innerL + 0.03, innerY + si * (sh + 0.03), innerW - 0.06, sh, [
                  p(sb.name, fitBoxFont(sb.name, innerW - 0.06, sh, 7.0, 4.5), { color: st.subFg, align: "ctr" })
                ], { anchor: "ctr", tight: true }));
              });
            } else {
              const lay = subGrid(subs.length, innerW, innerH);
              subs.forEach((sb, si) => {
                const sx = innerL + (si % lay.cols) * (lay.w + 0.03), sy = innerY + Math.floor(si / lay.cols) * (lay.h + 0.03);
                els.push(R(sx, sy, lay.w, lay.h, st.subBg, { shape: "round", line: st.subBd }));
                els.push(T(sx + 0.02, sy, Math.max(0.18, lay.w - 0.04), lay.h, [
                  p(sb.name, fitBoxFont(sb.name, lay.w - 0.04, lay.h, 6.8, 4.5), { color: st.subFg, align: "ctr" })
                ], { anchor: "ctr", tight: true }));
              });
            }
          }
        });
        return;
      }

      // [방식 1 / 4] 사다리꼴 방식 또는 대괄호 아치 방식 (Lv2 5색 균일 명도/채도 + 병행 트랙 축 아래 반전)
      const isBracket = rmStyle === "bracket";
      const hasParallel = phases.some((a, ai) => phases.some((b, bi) => bi > ai && a.pStart < b.pEnd && b.pStart < a.pEnd));
      const axisY = hasParallel ? (ly + laneH * 0.65) : (ly + laneH - 0.12);
      const topH = axisY - (ly + 0.04), botH = Math.max(0.28, (ly + laneH - 0.04) - axisY);
      const minX = gx + gw * Math.min(...phases.map(ph => xOf(ph.pStart)));
      const maxX = gx + gw * Math.max(...phases.map(ph => xOf(ph.pEnd)));
      // 그리는 순서: Task 도형 → 기간선 → 시작 · 종료 동그라미 (도형이 선 · 동그라미를 가리지 않게)
      const dots = [];
      let lastTopEnd = -1;
      phases.forEach((ph, pIdx) => {
        const x1 = gx + gw * xOf(ph.pStart), x2 = gx + gw * xOf(ph.pEnd);
        const bw = Math.max(0.42, x2 - x1 - 0.02);
        const below = hasParallel && (x1 < lastTopEnd - 0.04);
        if (!below) lastTopEnd = x1 + bw;
        const isActive = !!(ph.pStart && ph.pEnd && ph.pStart <= refDate && ph.pEnd >= refDate);
        const stBase = lv2Pal[pIdx % lv2Pal.length];
        const st = isActive ? Object.assign({}, stBase, { bg: stBase.actBg || stBase.bg, bd: stBase.actBd || stBase.bd, fg: stBase.actFg || stBase.fg, subBd: stBase.bd }) : stBase;
        const ty = below ? axisY : (ly + 0.04), th = below ? botH : topH;
        const adjVal = isBracket ? 32000 : (bw < 0.75 ? 11000 : 8500);
        els.push(R(x1 + 0.01, ty, bw, th, st.bg, { shape: isBracket ? "rightBracket" : "trapezoid", adj: adjVal, flipV: below, line: st.bd, lineW: isActive ? 1.6 : 1.0 }));

        const titleH = th < 0.52 ? 0.16 : (compact ? 0.22 : 0.24);
        const titleY = below ? (ty + th - titleH - 0.01) : (ty + 0.01);
        const padX = isBracket ? Math.min(0.26, bw * 0.17) : Math.min(0.14, bw * 0.10), titleW = Math.max(0.26, bw - padX * 2);
        els.push(T(x1 + padX, titleY, titleW, titleH, [
          p(ph.name, fitBoxFont(ph.name, titleW, titleH, TYPO.CAP, 5.2), { bold: true, color: st.fg, align: "ctr" })
        ], { anchor: "ctr", tight: true }));

        const subs = wbsAll.filter(t => t && t.system === sys && t.level === 3 && String(t.id || "").startsWith(ph.id + ".") && t.pStart && t.pEnd);
        if (subs.length && th >= 0.38 && bw >= 0.50) {
          const innerY = below ? (ty + (isBracket ? 0.01 : 0.02)) : (ty + titleH + 0.02);
          const innerH = Math.max(0.18, th - titleH - (isBracket ? 0.03 : 0.04));
          const innerPad = isBracket ? Math.min(0.13, bw * 0.095) : Math.min(0.11, bw * 0.08), innerLeft = x1 + innerPad, innerW = Math.max(0.28, bw - innerPad * 2);
          const subAdj = 26000;
          const overlapSub = subs.length >= 2 && subs[0].pStart === subs[1].pStart && subs[0].pEnd === subs[1].pEnd;
          if (overlapSub) {
            const sh = (innerH - 0.03 * (subs.length - 1)) / subs.length;
            subs.forEach((sb, si) => {
              const sy = innerY + si * (sh + 0.03);
              els.push(R(innerLeft, sy, innerW, sh, st.subBg, { shape: isBracket ? "rightBracket" : "round", adj: subAdj, flipV: below, line: st.subBd }));
              const sPad = isBracket ? Math.min(0.05, innerW * 0.04) : 0.02;
              els.push(T(innerLeft + sPad, sy, Math.max(0.20, innerW - sPad * 2), sh, [
                p(sb.name, fitBoxFont(sb.name, Math.max(0.20, innerW - sPad * 2), sh, 7.0, 4.5), { color: st.subFg, align: "ctr" })
              ], { anchor: "ctr", tight: true }));
            });
          } else {
            const lay = subGrid(subs.length, innerW, innerH);
            subs.forEach((sb, si) => {
              const sx = innerLeft + (si % lay.cols) * (lay.w + 0.03), sy = innerY + Math.floor(si / lay.cols) * (lay.h + 0.03);
              els.push(R(sx, sy, lay.w, lay.h, st.subBg, { shape: isBracket ? "rightBracket" : "trapezoid", adj: isBracket ? subAdj : 7000, flipV: below, line: st.subBd }));
              const sPad = isBracket ? Math.min(0.035, lay.w * 0.045) : 0.02;
              els.push(T(sx + sPad, sy, Math.max(0.18, lay.w - sPad * 2), lay.h, [
                p(sb.name, fitBoxFont(sb.name, Math.max(0.18, lay.w - sPad * 2), lay.h - 0.02, 6.8, 4.5), { color: st.subFg, align: "ctr" })
              ], { anchor: "ctr", tight: true }));
            });
          }
        }
        dots.push(R(x1 - 0.03, axisY - 0.035, 0.07, 0.07, st.dot, { shape: "ellipse", line: "FFFFFF" }));
        dots.push(R(x1 + bw - 0.03, axisY - 0.035, 0.07, 0.07, st.dot, { shape: "ellipse", line: "FFFFFF" }));
      });
      els.push(R(minX, axisY - 0.01, Math.max(0.2, maxX - minX), 0.02, "94A3B8"));
      els.push(...dots);
    };

    const slides = [];

    // -------------------------------------------------------------------------
    // Slide 1: 테마별 표지 (프로젝트명 · 이번 주차 날짜 · 작성일자/기준일자)
    // -------------------------------------------------------------------------
    {
      let els = [];
      if (D.coverStyle === "band") {
        // Classic Navy: 좌측 네이비 세로 밴드 표지
        els = [
          R(0, 0, W, Hh, "FFFFFF"),
          R(0, 0, 0.44, Hh, CLR.DIV_L),
          R(0.44, 0, 0.07, Hh, CLR.DIV_R),
          T(1.10, 1.72, 6.5, 0.30, [p("WEEKLY PROJECT REPORT", TYPO.TH, { bold: true, color: CLR.DIV_L })]),
          T(1.10, 2.10, 8.8, 0.78, [p(c.projName, TYPO.COVER, { bold: true, color: CLR.INK })]),
          T(1.10, 2.92, 8.8, 0.66, [p("주간보고서", TYPO.COVER, { bold: true, color: CLR.DIV_L })]),
          R(1.10, 3.70, 8.60, 0.025, CLR.DIV_L),
          R(1.10, 4.18, 4.55, 0.48, CLR.BG_TH, { shape: "round", line: CLR.LINE_D }),
          T(1.10, 4.18, 4.55, 0.48, [p(`${wkShort}   |   ${rangeFull}`, TYPO.SUB, { bold: true, color: CLR.INK, align: "ctr" })], { anchor: "ctr" }),
          T(1.10, 5.56, 1.85, 0.32, [p("작성일자 (기준일자)", TYPO.BODY, { bold: true, color: CLR.MUTE })], { anchor: "ctr" }),
          T(3.00, 5.56, 3.0, 0.32, [p(refDate, TYPO.SUB, { bold: true, color: CLR.INK })], { anchor: "ctr" })
        ];
      } else if (D.coverStyle === "minimal") {
        // Minimal Mono: 미니멀 여백 타이포 표지
        els = [
          R(0, 0, W, Hh, "FFFFFF"),
          R(0.86, 0.90, W - 1.72, 0.025, CLR.INK),
          T(0.86, 1.72, 6.5, 0.30, [p("WEEKLY PROJECT REPORT", TYPO.TH, { bold: true, color: CLR.MUTE })]),
          T(0.86, 2.10, 9.0, 0.78, [p(c.projName, TYPO.COVER, { bold: true, color: CLR.INK })]),
          T(0.86, 2.92, 9.0, 0.66, [p("주간보고서", TYPO.COVER, { bold: true, color: CLR.INK })]),
          T(0.86, 4.10, 9.0, 0.44, [p(`${wkShort}   |   ${rangeFull}`, TYPO.SUB, { bold: true, color: CLR.SUB })], { anchor: "ctr" }),
          R(0.86, 5.25, W - 1.72, 0.015, CLR.LINE_D),
          T(0.86, 5.50, 1.85, 0.32, [p("작성일자 (기준일자)", TYPO.BODY, { bold: true, color: CLR.MUTE })], { anchor: "ctr" }),
          T(2.76, 5.50, 3.0, 0.32, [p(refDate, TYPO.SUB, { bold: true, color: CLR.INK })], { anchor: "ctr" }),
          R(0.86, Hh - 0.80, W - 1.72, 0.015, CLR.LINE_D)
        ];
      } else if (D.coverStyle === "card") {
        // Modern Teal: 상단 컬러 바 + 카드 프레임 표지
        els = [
          R(0, 0, W, Hh, "F8FAFC"),
          R(0, 0, W * 0.68, 0.08, CLR.DIV_L),
          R(W * 0.68, 0, W * 0.32, 0.08, CLR.DIV_R),
          R(0.76, 0.92, W - 1.52, Hh - 1.84, "FFFFFF", { shape: "round", line: CLR.LINE_D }),
          R(0.76, 0.92, 0.08, Hh - 1.84, CLR.DIV_L),
          T(1.40, 1.75, 6.0, 0.30, [p("WEEKLY PROJECT REPORT", TYPO.TH, { bold: true, color: CLR.DIV_L })]),
          T(1.40, 2.14, 8.0, 0.78, [p(c.projName, TYPO.COVER, { bold: true, color: CLR.INK })]),
          T(1.40, 2.96, 8.0, 0.66, [p("주간보고서", TYPO.COVER, { bold: true, color: CLR.INK })]),
          R(1.40, 3.74, 1.20, 0.045, CLR.DIV_R),
          R(1.40, 4.24, 4.55, 0.48, "F0FDFA", { shape: "round", line: "99F6E4" }),
          T(1.40, 4.24, 4.55, 0.48, [p(`${wkShort}   |   ${rangeFull}`, TYPO.SUB, { bold: true, color: CLR.DIV_L, align: "ctr" })], { anchor: "ctr" }),
          R(1.40, 5.26, 7.80, 0.012, CLR.LINE),
          T(1.40, 5.48, 1.85, 0.32, [p("작성일자 (기준일자)", TYPO.BODY, { bold: true, color: CLR.MUTE })], { anchor: "ctr" }),
          T(3.30, 5.48, 3.0, 0.32, [p(refDate, TYPO.SUB, { bold: true, color: CLR.INK })], { anchor: "ctr" })
        ];
      } else {
        // Executive Red (기본): 심플 화이트 + 우측 미니멀 스트립 표지
        els = [
          R(0, 0, W, Hh, "FFFFFF"),
          R(0, 0, W * 0.68, 0.06, CLR.DIV_L),
          R(W * 0.68, 0, W * 0.32, 0.06, CLR.DIV_R),
          R(W - 0.56, 0.06, 0.56, Hh - 0.06, "F3F4F6"),
          R(W - 0.60, 0.06, 0.04, 4.75, CLR.DIV_L),
          R(W - 0.60, 4.81, 0.04, Hh - 4.81, CLR.DIV_R),
          T(0.86, 1.72, 6.0, 0.30, [p("WEEKLY PROJECT REPORT", TYPO.TH, { bold: true, color: CLR.MUTE })]),
          T(0.86, 2.08, 8.6, 0.78, [p(c.projName, TYPO.COVER, { bold: true, color: CLR.INK })]),
          T(0.86, 2.90, 8.6, 0.66, [p("주간보고서", TYPO.COVER, { bold: true, color: CLR.INK })]),
          R(0.86, 3.68, 0.84, 0.045, CLR.DIV_L),
          R(1.70, 3.68, 0.42, 0.045, CLR.DIV_R),
          R(0.86, 4.22, 4.55, 0.48, CLR.BG_TH, { shape: "round", line: CLR.LINE_D }),
          T(0.86, 4.22, 4.55, 0.48, [p(`${wkShort}   |   ${rangeFull}`, TYPO.SUB, { bold: true, color: CLR.INK, align: "ctr" })], { anchor: "ctr" }),
          R(0.86, 5.36, 8.40, 0.012, CLR.LINE),
          T(0.86, 5.56, 1.85, 0.32, [p("작성일자 (기준일자)", TYPO.BODY, { bold: true, color: CLR.MUTE })], { anchor: "ctr" }),
          T(2.76, 5.56, 3.0, 0.32, [p(refDate, TYPO.SUB, { bold: true, color: CLR.INK })], { anchor: "ctr" })
        ];
      }
      slides.push({ name: "표지", isCover: true, els });
    }

    const agendaSlide = { name: "목차", els: [] };
    if (on("toc")) slides.push(agendaSlide);
    const toc = [];
    const mark = title => toc.push([title, slides.length + 1]);

    const rows = (c.m.subsystemRows || []);
    const allVocs = c.data.vocs || [];
    const allDefs = (typeof defectData !== "undefined" && Array.isArray(defectData))
      ? defectData.filter(d => d && (typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : (d.defectStatus || d.status)) !== "삭제")
      : [];
    const delayedList = (c.data.delayed || []);
    const milestones = (c.data.milestones || []);

    // Slide 2: Executive Summary
    if (on("summary")) {
      mark("종합 진척 현황 (Executive Summary)");
      const totalP = num(c.m.totalPlan), totalA = num(c.m.totalActual);
      const achv = parseFloat(c.m.achieveRate) || (totalP > 0 ? Math.round((totalA / totalP) * 1000) / 10 : 100);
      const gap = Math.round((totalA - totalP) * 10) / 10;
      const delCnt = delayedList.length || 0;
      const okSys = rows.filter(r => Metrics.achv(num(r[6]), num(r[7])) >= 90 && (parseInt(r[9], 10) || 0) === 0).length;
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
        els.push(T(x + 1.25, y + 0.65, cardW - 1.38, 0.24, [p(`계획 ${Math.round(sp)}% · 달성률 ${sr}%`, TYPO.BODY, { color: rateColor(sr), align: "r", bold: sr < 90 })], { anchor: "ctr" }));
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
        desc: `계획 ${d.pProg}% / 실적 ${d.aProg}% (${d.aProg - d.pProg}%p) · ${d.owner || "-"}`, urgent: (d.aProg - d.pProg) <= -20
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
        dst.push(T(mx + 2.3, my + 0.10, mw - 2.42, 0.24, [p(`${Math.round(sa)}%/${Math.round(sp)}% (${sr}%)`, TYPO.CAP, { bold: sr < 90, color: rateColor(sr), align: "r" })], { anchor: "ctr" }));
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

    // Slide 4+: 통합 추진 로드맵 (7개까지 단일 1장, 8개 이상 균등 2장 분할 · 우측 진척/상태 열 제거로 큰 Task 시각화 극대화)
    if (on("roadmap")) {
      mark("통합 추진 로드맵 (마스터 일정)");
      const rmChunks = [];
      const totalRows = rows.length;
      if (totalRows <= 7) {
        rmChunks.push(rows.slice());
      } else {
        const pages = Math.ceil(totalRows / 7);
        const perPage = Math.ceil(totalRows / pages);
        for (let i = 0; i < totalRows; i += perPage) rmChunks.push(rows.slice(i, i + perPage));
      }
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
        const msUsed = [], msPos = milestones.map(ms => {
          const mx = tlX + tlW * xOf(ms.date), past = ms.date && ms.date <= refDate;
          const lbl = `${String(ms.date || "").slice(5)} ${ms.name}`;
          const lblW = Math.min(1.9, Math.max(0.95, lbl.length * 0.088));
          const placeLeft = (mx + 0.08 + lblW) > (tlX + tlW);
          const lxMs = placeLeft ? Math.max(tlX + 0.02, mx - 0.08 - lblW) : (mx + 0.08);
          const a0 = Math.min(mx - 0.05, lxMs), a1 = Math.max(mx + 0.05, lxMs + lblW) + 0.06;
          let row = 0;
          while ((msUsed[row] || []).some(([u0, u1]) => a0 < u1 && a1 > u0)) row++;
          (msUsed[row] = msUsed[row] || []).push([a0, a1]);
          return { mx, past, lbl, lblW, placeLeft, lxMs, row };
        });
        const msRows = Math.max(1, msUsed.length), msBandH = Math.max(0.42, 0.06 + msRows * 0.19);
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
        const laneGap = nLane >= 6 ? 0.045 : 0.065;
        const laneH = Math.min(1.42, (laneArea - laneGap * (nLane - 1)) / nLane);
        const denseLane = nLane >= 6;
        laneList.forEach((r, idx) => {
          const ly = laneTop + idx * (laneH + laneGap);
          const sys = r[1];
          els.push(R(lx, ly, W - 0.72, laneH, "FFFFFF", { line: CLR.LINE }));
          els.push(R(lx, ly, 0.045, laneH, CLR.DIV_R));
          const titleTop = denseLane ? (ly + 0.08) : (ly + Math.max(0.12, laneH * 0.22));
          const domTop = denseLane ? (ly + 0.34) : (titleTop + 0.28);
          els.push(T(lx + 0.10, titleTop, lw - 0.14, 0.26, [p(sys, denseLane ? TYPO.TH : TYPO.SUB, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
          els.push(T(lx + 0.10, domTop, lw - 0.14, 0.24, [p(r[0] || "-", TYPO.CAP, { color: CLR.MUTE })]));
          axis.cells.slice(1).forEach(c2 => els.push(R(tlX + tlW * c2.x0, ly + 0.04, 0.008, laneH - 0.08, "F1F5F9")));
          drawRoadmapLane(els, gx, ly, gw, laneH, sys, denseLane);
        });

        const refX = tlX + tlW * xOf(refDate);
        // 기준일: 월 줄의 빨간 꼬리표 + 아래 끝까지 세로선 (범례를 가리지 않음)
        const lanesEnd = laneTop + nLane * laneH + (nLane - 1) * laneGap;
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

    // Slide 5: 단계별 공정 · 요구사항 · VOC · 결함 매트릭스
    if (on("reqvoc")) {
      mark("단계별 공정 · 요구사항 · VOC · 결함 매트릭스");
      const els = headA4("단계별 진척 현황 (WBS · 요구사항 · VOC · 테스트 결함)");
      const reqs = c.data.reqs || [];
      const domainOf = sys => ((rows.find(r => r[1] === sys) || [])[0]) || (typeof WBSEngine !== "undefined" ? WBSEngine.getSubsystemDomain(sys) : "");
      const tr = c.order.map(sys => {
        const row = rows.find(r => r[1] === sys) || [];
        const wp = num(row[6]), wa = num(row[7]), wr = Metrics.achv(wp, wa);
        const rq = reqs.filter(r => r.system === sys && r.status !== "삭제");
        const rd = rq.filter(r => r.status === "완료").length, rr = Metrics.pct(rd, rq.length);
        const vc = allVocs.filter(v => v.system === sys && v.status !== "삭제" && v.category !== "버그");
        const vs = Metrics.vocStats(vc);
        const df = allDefs.filter(d => d.system === sys);
        const dfDone = df.filter(d => (typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : d.defectStatus) === "완료").length;
        const dfOpen = df.length - dfDone, dfRate = Metrics.pct(dfDone, df.length);
        return [
          domainOf(sys), { text: sys, bold: true, color: CLR.INK }, `${WBSEngine.sysWeight(sys)}%`,
          `${Math.round(wp)}%`, { text: `${Math.round(wa)}%`, bold: true }, { text: `${wr}%`, bold: wr < 90, color: rateColor(wr) },
          `${rq.length}`, `${rd}`, `${rr}%`,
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

      // ② SDLC 매트릭스: 남은 자리에 다 들어가면 이 장에, 아니면 묶음마다 따로 장 (행이 많으면 (계속) 장으로)
      const groups = on("sdlc") ? (c.data.sdlc && c.data.sdlc.length ? c.data.sdlc : WeeklyExport._sdlc()) : [];
      const sdlcCols = (g, fixedW) => {
        const cw = ((W - 0.72) - fixedW) / (g.phases.length + 1);
        return [["도메인", fixedW / 2, "l"], ["파트", fixedW / 2, "l"]].concat(g.phases.map(ph => [`${ph.name} (${ph.weight}%)`, cw])).concat([["합계", cw]]);
      };
      const sdlcRows = g => {
        const parse = s2 => { const mm = String(s2).match(/(\d+)%\s*\/\s*(\d+)%\s*\((\d+)%\)/); return mm ? { text: `${mm[1]}%/${mm[2]}% (${mm[3]}%)`, color: rateColor(+mm[3]) } : { text: String(s2) }; };
        return g.rows.map(r => [r[0], { text: r[1], bold: true }].concat(r.slice(2).map(parse)));
      };
      const SRH = ExecDeck.rowMin(TYPO.CAP) + 0.03, SHEAD = ExecDeck.rowMin(TYPO.TH) + ExecDeck.lineH(TYPO.TH);
      const inlineNeed = 0.24 + 0.28 + groups.reduce((a, g) => a + 0.22 + SHEAD + SRH * g.rows.length + 0.16, 0);
      const sdlcInline = groups.length > 0 && !els.cont && topEnd + inlineNeed <= BOT;
      if (sdlcInline) {
        let sy = topEnd + 0.24;
        els.push(T(0.36, sy, W - 0.72, 0.24, [p("② 단계별 종합 공정 매트릭스 (SDLC — 계획 / 실적 (달성률))", TYPO.SUB, { bold: true, color: CLR.INK })]));
        sy += 0.28;
        groups.forEach(g => {
          els.push(T(0.36, sy, W - 0.72, 0.20, [p(`▪ ${g.name}`, TYPO.TH, { bold: true, color: CLR.SUB })]));
          sy = drawTable(els, 0.36, sy + 0.22, sdlcCols(g, 1.75), sdlcRows(g), SRH, { size: TYPO.CAP }) + 0.16;
        });
      }
      addSlide({ name: "요구사항 · VOC · 결함 현황", els });

      if (!sdlcInline && groups.length) {
        groups.forEach(g => {
          const sEls = headA4(`단계별 종합 공정 매트릭스 — ${g.name}`);
          drawTable(sEls, 0.36, 1.00, sdlcCols(g, 1.9), sdlcRows(g), 0.32);
          addSlide({ name: "SDLC 매트릭스", els: sEls });
        });
      }
    }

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
          allDefs.filter(d => (typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : d.defectStatus) !== "완료").slice(0, 4).forEach(d => {
            const j = (typeof Metrics !== "undefined" && Metrics.defectJudgeOf) ? Metrics.defectJudgeOf(d) : (d.defectJudge || "결함");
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
        { text: r.title || "-", align: "l", bold: true }, r.impact || "-", { text: r.action || "-", align: "l" }, r.owner || "-", r.due || "-"
      ]);
      drawTable(els, 0.36, 1.16, [["구분", 0.7], ["ID", 0.85], ["서브시스템", 0.85], ["제목", 2.6, "l"], ["영향", 0.5], ["대응", 2.4, "l"], ["담당자", 0.8], ["기한", 0.75]], rows, 0.34, { label });
      addSlide({ name: "리스크·이슈", els });
    }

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
              const st = typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(item) : (item.defectStatus || "대기");
              const j = typeof Metrics !== "undefined" && Metrics.defectJudgeOf ? Metrics.defectJudgeOf(item) : (item.defectJudge || "미판정");
              byJudge[j] = (byJudge[j] || 0) + 1;
              if (st !== "완료") { open++; openByJudge[j] = (openByJudge[j] || 0) + 1; if (j === "결함(심각)") severeOpen++; }
            });
            return { total: allDefs.length, open, severeOpen, undecided: byJudge["미판정"] || 0, rate: Metrics.pct(allDefs.length - open, allDefs.length), byJudge, openByJudge };
          })()
        : Metrics.defectStats(allVocs, refDate);
      const openDefs = allDefs.filter(x => (typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(x) : x.defectStatus) !== "완료");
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
                const j = Metrics.defectJudgeOf ? Metrics.defectJudgeOf(x) : (x.defectJudge || "미판정");
                return [x.id || "-", x.system || "-", { text: x.title || "-", align: "l" },
                  { text: j, color: j === "결함(심각)" ? CLR.RED : CLR.INK, bold: j === "결함(심각)" },
                  typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(x) : (x.defectStatus || "대기")];
              }), 0.38);
          } else {
            els.push(R(4.62, 1.16, 5.85, 2.8, CLR.BG_SUB, { shape: "round", line: CLR.LINE_D }));
            els.push(T(4.62, 1.16, 5.85, 2.8, [p("미결 테스트 결함이 없습니다.", TYPO.BODY, { bold: true, color: CLR.INK, align: "ctr" })], { anchor: "ctr" }));
          }
        } else {
          els.push(T(0.36, 0.86, W - 0.72, 0.24, [p(`■ 미결 결함 상세 목록 (${pIdx * DEF_ROWS + 1}~${pIdx * DEF_ROWS + chunk.length}번)`, TYPO.SUB, { bold: true, color: CLR.INK })]));
          drawTable(els, 0.36, 1.16, [["ID", 1.10], ["파트", 0.90], ["결함 제목", 5.61, "l"], ["판정", 1.30], ["처리상태", 1.20]],
            chunk.map(x => {
              const j = Metrics.defectJudgeOf ? Metrics.defectJudgeOf(x) : (x.defectJudge || "미판정");
              return [x.id || "-", x.system || "-", { text: x.title || "-", align: "l" },
                { text: j, color: j === "결함(심각)" ? CLR.RED : CLR.INK, bold: j === "결함(심각)" },
                typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(x) : (x.defectStatus || "대기")];
            }), 0.38);
        }
        addSlide({ name: pageTitle("테스트 결함 현황", pIdx, defPages.length), els });
      });
    }

    // Slides 8+: 서브시스템별 주간보고 (미니 로드맵 3종 지원 + 자동 페이지 분할)

    // ── 패치 실적 및 계획 (금주 진행 · 이후 계획) ──────────────────────────
    if (on("patch") && typeof SimplePatch !== "undefined") {
      const pWk = SimplePatch.forWeek(c.wObj && c.wObj.startDate, c.wObj && c.wObj.endDate);
      toc.push(["패치 실적 및 계획", slides.length + 1]);
      const els = headA4(`패치 실적 및 계획 — 금주 ${pWk.current.length}건 · 이후 계획 ${pWk.planned.length}건`);
      // 다른 쪽의 표와 같은 drawTable (머리 색 · 선 · 강조선 · 제목 모양 통일)
      const PCOLS = [["패치일자", 1.15], ["서브시스템", 1.05], ["패치내용", W - 0.72 - 4.80, "l"], ["패치대상", 1.70], ["상태", 0.90]];
      const drawPatchTbl = (titleTxt, rows, startY, maxY) => {
        els.push(T(0.36, startY, W - 0.72, 0.24, [p(titleTxt, TYPO.SUB, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
        const list = rows.length ? rows.map(r => [r.date || "-", { text: r.system || "-", bold: true }, r.content || "-",
          SimplePatch.formatTargets(r.targets), { text: r.status || "진행전", color: r.status === "완료" ? CLR.OK : CLR.BODY }])
          : [[{ text: "해당 패치 항목 없음", span: PCOLS.length, color: CLR.MUTE }]];
        return drawTable(els, 0.36, startY + 0.28, PCOLS, list, 0.30, { maxY, label: titleTxt.replace(/ \(\d+건\)$/, "") }) + 0.14;
      };
      const nextY = drawPatchTbl(`■ 금주 진행 패치 목록 (${pWk.current.length}건)`, pWk.current, 0.86, 3.75);
      drawPatchTbl(`■ 이후 패치 계획 목록 (${pWk.planned.length}건)`, pWk.planned, Math.max(nextY + 0.08, 3.85), BOT);
      addSlide({ name: "패치 실적 및 계획", els });
    }

    // ── 투입 인력 현황 (PM 이상이 골랐을 때만 · 자료가 있을 때만) ──────────────
    const stfRows = typeof staffingData !== "undefined" && Array.isArray(staffingData) ? staffingData : [];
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
      const people = Staffing.ordered(stfRows);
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
          tRows.push([{ text: r[1], bold: true }, r[3] || "-", `${Math.round(sp)}%`, `${Math.round(sa)}%`, { text: `${sr}%`, bold: sr < 90, color: rateColor(sr) },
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

    const sysStart = slides.length + 1;
    if (on("sys") && c.sysReps.length) toc.push(["서브시스템별 주간보고", sysStart]);
    (on("sys") ? c.sysReps : []).forEach(rep => {
      const sys = rep.scopeValue, snap = rep.snapshot || c.data;
      const row = rows.find(r => r[1] === sys) || [];
      const sp = num(row[6]), sa = num(row[7]), sr = Metrics.achv(sp, sa), sDel = parseInt(row[9], 10) || 0;
      const baseSysTitle = `[${sys}] 서브시스템 주간보고`;
      const curAll = rep.currentWeekTasks || [], nxtAll = rep.nextWeekTasks || [];
      const cnt = (list, s) => list.filter(t => t.status === s).length;
      const mtgCur = (snap.meetingsCur || []).filter(x => x.system === sys);
      const vocs = (snap.vocs || []).filter(v => v.system === sys);
      const mtgNxt = (snap.meetingsNext || []).filter(x => x.system === sys);
      const hasIssue = rep.issuesNotes && rep.issuesNotes.trim() && rep.issuesNotes.trim() !== "특이사항 없음";

      // 첫 장 위: 미니 로드맵 · 단계 진척 표
      const drawTop = els => {
        const rmx = 0.36, rmy = 0.84, rmw = 6.08, rmh = 1.22;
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
        drawRoadmapLane(els, mgx, rmy + 0.22, mgw, rmh - 0.36, sys, true);
        const mRefX = mTlX + mTlW * xOf(refDate);
        els.push(R(mRefX, rmy + 0.21, 0.018, rmh - 0.23, CLR.REF));
        els.push(R(mRefX - 0.42, rmy + rmh - 0.13, 0.84, 0.18, CLR.REF, { shape: "round", pill: true }));
        els.push(T(mRefX - 0.42, rmy + rmh - 0.13, 0.84, 0.18, [p(`기준일 ${refDate.slice(5)}`, 6.5, { bold: true, color: "FFFFFF", align: "ctr" })], { anchor: "ctr" }));

        // 우측 단계별 진척률: 현재 진행중 또는 지연(계획상 완료/착수이나 실적 < 100%) 단계만 표시
        const tx = 6.58, tw = W - tx - 0.36;
        const allSysPhases = wbsAll.filter(t => t && t.system === sys && t.level === 2);
        const activeSysPhases = allSysPhases.filter(ph => {
          const pp = Math.round(parseFloat(ph.pProg) || 0), pa = Math.round(parseFloat(ph.aProg) || 0);
          return ph.status === "진행중" || ph.status === "지연" || (pp > 0 && pa < 100) || (pa > 0 && pa < 100);
        });
        const sysPhases = (activeSysPhases.length ? activeSysPhases : allSysPhases.slice(-1)).slice(0, 3);
        const phRows = sysPhases.map(ph => {
          const pp = Math.round(parseFloat(ph.pProg) || 0), pa = Math.round(parseFloat(ph.aProg) || 0);
          const pr = pp > 0 ? Metrics.achv(pp, pa) : null;
          const period = `${String(ph.pStart || "").slice(5).replace(/-/g, ".")}~${String(ph.pEnd || "").slice(5).replace(/-/g, ".")}`;
          return [{ text: ph.name, align: "l", bold: true }, period, `${pp}%`, `${pa}%`, pr === null ? "-" : { text: `${pr}%`, bold: pr < 90, color: rateColor(pr) }];
        });
        const rootWbs = wbsAll.find(t => t && t.system === sys && t.level === 1);
        const totPeriod = rootWbs ? `${String(rootWbs.pStart || "").slice(5).replace(/-/g, ".")}~${String(rootWbs.pEnd || "").slice(5).replace(/-/g, ".")}` : "-";
        phRows.push([{ text: "합계", bold: true, fill: CLR.BG_TH }, { text: totPeriod, bold: true, fill: CLR.BG_TH }, { text: `${Math.round(sp)}%`, bold: true, fill: CLR.BG_TH }, { text: `${Math.round(sa)}%`, bold: true, fill: CLR.BG_TH }, { text: `${sr}%`, bold: true, color: rateColor(sr), fill: CLR.BG_TH }]);
        // 단계 이름이 길어 줄이 늘면 글자를 한 단계씩 작게 (자르지 않음) — 로드맵 상자 높이 안에 들도록
        const phCols = [["진행·지연 단계", 1.25, "l"], ["기간", 1.00], ["계획", 0.52], ["실적", 0.52], ["달성률", 0.60]];
        const phSize = [7.0, 6.5, 6.0, 5.5].find(sz => drawTable([], tx, rmy, phCols, phRows, 0.19, { headSize: Math.min(TYPO.CAP, sz + 0.5), size: sz, maxY: 99 }) <= rmy + 1.02) || 5.5;
        drawTable(els, tx, rmy, phCols, phRows, 0.19, { headSize: Math.min(TYPO.CAP, phSize + 0.5), size: phSize, maxY: 99 });
        els.push(T(tx, rmy + 1.04, tw, 0.20, [p(`가중치 ${WBSEngine.sysWeight(sys)}% · 담당 ${row[3] || rep.author || "-"} · 지연 ${sDel}건`, TYPO.CAP, { color: sDel > 0 ? CLR.RED : CLR.MUTE, align: "r" })], { anchor: "ctr" }));
      };

      // 아래: 금주 실적 · 차주 계획 · 회의 일정 칸 — 칸마다 머리 행 + 여러 줄 글 한 칸의 표 (예전 모양 그대로)
      //  칸 높이는 고정, 글이 넘치면 넘친 줄부터 다음 장의 같은 칸으로 (글자는 줄이거나 자르지 않음)
      // VOC (Metrics.vocWeekly): 건수 줄은 늘 적고(VOC 가 하나도 없으면 VOC 줄 자체를 적지 않음), 신규(진행 상태 제외)는 모두,
      //  진행중(그 주 접수여도)은 심각도 → 지연 순 3건까지 + 「외 N건 생략」. 차주 계획 = 미결을 같은 순서로 3건까지
      const vw = Metrics.vocWeekly(vocs, rep.startDate, rep.endDate, refDate);
      const vocTag = v => `${Metrics.vocSevere(v) ? "[심각] " : ""}${Metrics.vocLate(v, refDate) ? "[지연] " : ""}`;
      const vocColor = v => (Metrics.vocSevere(v) || Metrics.vocLate(v, refDate) ? CLR.RED : CLR.BODY);
      const more = n => (n > 0 ? [p(`외 ${n}건 생략`, TYPO.BODY, { color: CLR.MUTE })] : []);
      const B = TYPO.BODY, item = (text, o = {}) => p(text, B, Object.assign({ bullet: true }, o)), head = text => p(text, B, { bold: true, color: CLR.INK });
      const gap = () => p(" ", B);   // Task 묶음과 VOC 묶음 사이 빈 줄 (사용자 요청)
      const curLines = (rep.currentWeekSummary && rep.currentWeekSummary.trim() ? [p(`[담당자 요약] ${rep.currentWeekSummary.trim()}`, B, { bold: true, color: CLR.DIV_L })] : [])
        .concat([head(`[Task 진행] 금주 대상 ${curAll.length}건 — 완료 ${cnt(curAll, "완료")} · 진행 ${cnt(curAll, "진행중")} · 지연 ${cnt(curAll, "지연")}`)])
        .concat(curAll.map(t => { const d = this.cleanDetail(t); return item(`${t.name} (${t.status || "-"}${t.manual ? "" : `, ${t.aProg ?? 0}%`})${d ? ` — ${d}` : ""}`); }))
        .concat(vw.total ? [gap(), head(`[VOC 현황] 금주 신규 ${vw.newN}건 · 진행중 ${vw.progN}건 · 잔여 ${vw.restN}건 · 완료 ${vw.doneN}건`)]
          .concat(vw.fresh.map(v => item(`[신규] ${vocTag(v)}${v.title} (${v.status}${v.action ? ` · ${v.action}` : ""})`, { color: vocColor(v) })))
          .concat(vw.prog.map(v => item(`${vocTag(v)}${v.title} (${v.status}${v.action ? ` · ${v.action}` : ""})`, { color: vocColor(v) })))
          .concat(more(vw.progMore)) : []);
      const nxtLines = (rep.nextWeekSummary && rep.nextWeekSummary.trim() ? [p(`[담당자 요약] ${rep.nextWeekSummary.trim()}`, B, { bold: true, color: CLR.DIV_L })] : [])
        .concat([head(`[Task 계획] 차주 계획 ${nxtAll.length}건`)])
        .concat(nxtAll.map(t => item(`${t.name}${t.pEnd ? ` (~${String(t.pEnd).slice(5)})` : ""}`)))
        .concat(vw.openN ? [gap(), head(`[VOC 조치 계획] 미결 ${vw.openN}건`)]
          .concat(vw.next.map(v => item(`${vocTag(v)}${v.title}${v.targetDate ? ` (목표 ${String(v.targetDate).slice(5)})` : ""}${v.action ? ` — ${v.action}` : ""}`, { color: vocColor(v) })))
          .concat(more(vw.nextMore)) : []);
      const mtgLines = [head(`금주 회의 ${mtgCur.length}건`)]
        .concat(mtgCur.length ? mtgCur.map(x => item(`${String(x.date || "").slice(5)} ${x.title}${x.status ? ` (${x.status})` : ""}`)) : [item("금주 진행 회의 없음", { color: CLR.MUTE })]);
      const mtgNLines = [head(`차주 예정 회의 ${mtgNxt.length}건`)]
        .concat(mtgNxt.length ? mtgNxt.map(x => item(`${String(x.date || "").slice(5)} ${x.title}${x.startTime ? ` (${x.startTime})` : ""}`)) : [item("차주 예정 회의 없음", { color: CLR.MUTE })]);

      const CT = { pad: 0.06 }, cpd = ExecDeck._cellPad(CT), HEADH = 0.28;
      const room = h => h - HEADH - cpd.y * 2 - 0.01, inner = w => w - cpd.x * 2;
      const split = (lines, w, h) => ExecDeck.splitParas(lines, inner(w), room(h));
      const cardTbl = (els, x, y, w, h, title, lines) => els.push(ExecDeck.table(x, y, [w], [
        { h: HEADH, cells: [{ fill: CLR.BG_TH, line: CLR.LINE_D, paras: [p(title, TYPO.TH, { bold: true, color: CLR.INK })] }] },
        { h: h - HEADH, cells: [{ fill: "FFFFFF", line: CLR.LINE_D, anchor: "t", paras: lines.length ? lines : [p("추가 항목 없음", B, { color: CLR.MUTE })] }] }
      ], CT));
      const issueBar = els => {
        els.push(R(0.36, 6.66, W - 0.72, 0.38, CLR.ORG_BG, { shape: "round", line: CLR.ORG }));
        els.push(R(0.36, 6.66, 0.06, 0.38, CLR.RED));
        els.push(T(0.50, 6.66, W - 0.94, 0.38, this.fit([p(`⚠ 현안 · 지원 요청 : ${rep.issuesNotes}`, B, { bold: true, color: CLR.WARN })], W - 0.94, 0.34), { anchor: "ctr" }));
      };

      // 쪽 나누기: 첫 장 (로드맵 + 네 칸) → 다 들어가면 한 장. 넘친 글은 다음 장의 두 칸(금주 · 차주)으로, 넘친 회의는 그 칸 뒤에 이어서
      const colW = 5.00, rxCol = 5.48, CW1 = 5.10, CW2 = 4.87;
      const first = issue => {
        const midH = issue ? 4.14 : 4.62, topH = issue ? 2.86 : 3.24, botH = midH - topH - 0.10;
        return { topH, botH, c: split(curLines, colW, topH), n: split(nxtLines, colW, topH), mc: split(mtgLines, colW, botH), mn: split(mtgNLines, colW, botH) };
      };
      const done = f => !f.c.rest.length && !f.n.rest.length && !f.mc.rest.length && !f.mn.rest.length;
      let f1 = first(hasIssue);
      const pages = [];
      if (done(f1)) pages.push({ f1, issue: hasIssue });
      else {
        // 한 장에 안 들어가면: 첫 장은 Task · VOC 칸만 (회의 칸 없이 높이를 다 씀), 회의 일정 · 현안은 다음 장(넘친 글 아래)에 (사용자 요청)
        const fullH = 4.62, gap = 0.10, TOPY = 1.14, BOTY = 7.04, issH = hasIssue ? 0.48 : 0;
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
      pages.forEach((pg, pIdx) => {
        const els = headA4(pageTitle(baseSysTitle, pIdx, pages.length)), cont = pages.length > 1 && pIdx < pages.length - 1 ? " (계속)" : "";
        if (pg.f1) {
          drawTop(els);
          const midTop = 2.42, f = pg.f1;
          els.push(T(0.36, 2.16, colW, 0.22, [p("■ 금주 실적 (Task · VOC)", TYPO.SUB, { bold: true, color: CLR.INK })]));
          els.push(T(rxCol, 2.16, colW, 0.22, [p("■ 차주 계획 (Task · VOC)", TYPO.SUB, { bold: true, color: CLR.INK })]));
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
        if (pg.issue) issueBar(els);
        addSlide({ name: pageTitle(`[${sys}] 주간보고`, pIdx, pages.length), els });
      });
    });

    if (on("toc")) {
      const aEls = headA4("목차");
      const tocStep = Math.min(0.56, 5.75 / Math.max(1, toc.length));
      const tocRh = Math.max(0.32, Math.min(0.45, tocStep - 0.08));
      const tocFont = toc.length > 9 ? Math.max(8.5, TYPO.SUB - 1) : TYPO.SUB;
      toc.forEach(([t, n], i) => {
        const y = 1.05 + i * tocStep;
        if (y + tocRh > Hh - 0.45) return;
        aEls.push(R(0.60, y, W - 1.20, tocRh, CLR.BG_SUB, { shape: "round", line: CLR.LINE }));
        aEls.push(T(0.76, y, 0.46, tocRh, [p(String(i + 1).padStart(2, "0"), tocFont, { bold: true, color: CLR.DIV_L, align: "ctr" })], { anchor: "ctr" }));
        aEls.push(T(1.32, y, 7.3, tocRh, [p(t, tocFont, { bold: true, color: CLR.INK })], { anchor: "ctr" }));
        aEls.push(T(W - 1.80, y, 1.0, tocRh, [p(`p.${n}`, tocFont, { bold: true, color: CLR.INK, align: "r" })], { anchor: "ctr" }));
      });
      agendaSlide.els = aEls;
    }

    const totalSlides = slides.length;
    slides.forEach((sl, idx) => {
      if (sl.isCover) return;
      sl.els.push(T(W - 3.60, Hh - 0.29, 3.24, 0.26, [p(`${c.docNo}   |   ${idx + 1} / ${totalSlides}`, TYPO.CAP, { color: CLR.MUTE, align: "r" })], { anchor: "ctr" }));
    });

    return { c, slides, opt, nativeA4: true };
  },

  // 단건 PPTX 내보내기(simple-enhancements.js) 호환 헤더
});

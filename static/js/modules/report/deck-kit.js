// =============================================================================
// 주간보고 PPT — 그리기 도구 한 벌 (ExecDeck._kit) · 장표 부품 목록 (ExecDeck.SLIDES) · 조립 (_buildExecA4)
// -----------------------------------------------------------------------------
//  장표 하나 = 부품 하나 (deck-slides-*.js 의 ExecDeck.SLIDES.<장표>(K)) — 부품은 자료를 직접 모으지 않고
//  K(이 도구 · 주차 자료 c · 설정 opt · 디자인 D)만 씀. 보고서 = 장표 목록 (SLIDE_ORDER — 고른 목차 opt.sections 만 그림)
//  표 · 글상자 · 글자 맞춤 · 넘치면 「(계속)」 장 · 머리줄/바닥줄은 여기 한 곳 (HANDOFF 「PPT 장표 카탈로그」)
// =============================================================================
Object.assign(ExecDeck, {
  // 그리는 순서 (목차 SECTIONS 의 표시 순서와 다를 수 있음 — sdlc 는 reqvoc 안에서)
  SLIDE_ORDER: ["summary", "scurve", "roadmap", "reqvoc", "reqprog", "delay", "risks", "deps", "defect", "patch", "staffing", "domains", "sys"],
  SLIDES: {},

  // 그리기 도구 (보고서 종류와 무관 — 주간보고 PPT · 종합보고서가 같이 씀): 색 · 글자 · 글상자 · 도형 · 글자 맞춤 · 프로젝트 기간 눈금 · 로드맵 레인
  //  D = { pal, lv2Pal } (디자인), refDate = 기준일, rmStyle = 로드맵 모양 (trapezoid · round · gantt · bracket)
  _paint(D, refDate, rmStyle, rmLevel, rateRule) {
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

    // 여러 장으로 나뉜 장표: 둘째 장부터 「(계속)」 (표가 넘친 장 addSlide 와 같은 규칙)
    const pageTitle = (baseTitle, pageIdx, totalPages) => (totalPages > 1 && pageIdx > 0) ? `${baseTitle} (계속)` : baseTitle;
    const rateLevel = r => Metrics.rateLevel(r, rateRule);   // 그 보고서의 기준
    const rateColor = r => ({ bad: CLR.RED, warn: CLR.WARN, ok: CLR.INK })[rateLevel(r)];
    const statusInfo = (rate, delCnt) => {
      const lv = rateLevel(rate);
      if (lv === "bad" || delCnt >= 3) return { label: "지연", fg: CLR.RED, bg: CLR.RED_BG };
      if (lv === "warn" || delCnt >= 1) return { label: "주의", fg: CLR.WARN, bg: CLR.ORG_BG };
      return { label: "정상", fg: CLR.INK, bg: CLR.OK_BG };
    };

    const pStart = (projectConfig.projectStartDate) || `${refDate.slice(0, 4)}-01-01`;
    const pEnd = (projectConfig.projectEndDate) || `${refDate.slice(0, 4)}-12-31`;
    const t0 = new Date(pStart).getTime(), t1 = Math.max(t0 + 86400000 * 30, new Date(pEnd).getTime());
    const axis = ExecDeck.timeAxis(t0, t1);   // 로드맵 눈금 = 프로젝트 실제 기간
    const xOf = dt => {
      if (!dt) return 0;
      const tt = new Date(dt).getTime();
      return Math.max(0, Math.min(1, (tt - t0) / (t1 - t0)));
    };
    const wbsAll = (Array.isArray(wbsData)) ? wbsData : [];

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
    // 기간이 있는 L2(단계) · 기간이 겹치는 단계가 있나 (있으면 위아래 두 칸 → 줄을 더 높게)
    const phasesOf = sys => wbsAll.filter(t => t && t.system === sys && t.level === 2 && t.pStart && t.pEnd);
    const hasCross = sys => { const l = phasesOf(sys); return l.some((a, i) => l.some((b, j) => j > i && a.pStart < b.pEnd && b.pStart < a.pEnd)); };
    // 낱말 단위로 줄을 바꿨을 때 들어가는 가장 큰 글자 크기 (0 = 가장 작은 글자로도 넘침, whole = 낱말을 쪼개지 않을 때만)
    const wordFit = (text, wIn, hIn, maxPt, minPt, whole) => {
      const units = t => [...t].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2E80 ? 1 : 0.58), 0);
      const words = String(text || "").trim().split(/\s+/).map(units);
      for (let sz = maxPt; sz >= minPt - 0.01; sz -= 0.2) {
        const room = Math.max(1, (wIn * 72 - 6) / sz);
        if (whole && words.some(u => u > room)) continue;
        let lines = 1, cur = 0;
        words.forEach(u => {
          if (cur && cur + 0.35 + u > room) { lines++; cur = 0; }
          cur += (cur ? 0.35 : 0) + u;
          while (cur > room) { lines++; cur -= room; }
        });
        if (lines * sz * 1.24 <= hIn * 72 + 0.5) return Math.round(sz * 10) / 10;
      }
      return 0;
    };
    // L3 칸 배치: 모든 이름이 들어가고 글자가 가장 큰 열 수를 고름 (빼거나 줄임표로 자르지 않음). stack = 같은 기간 → 읽을 만하면 한 열로
    const SUB_MIN = 4.5, SUB_MAX = 6.8, SUB_GAP = 0.02;
    const subLayout = (names, w, h, stack) => {
      let best = null;
      for (let cols = 1; cols <= names.length; cols++) {
        const rowsN = Math.ceil(names.length / cols), cw = (w - SUB_GAP * (cols - 1)) / cols, ch = (h - SUB_GAP * (rowsN - 1)) / rowsN;
        if (ch <= 0.03 || (cw < 0.2 && best)) continue;
        const sizes = names.map(n => wordFit(n, cw, ch, SUB_MAX, SUB_MIN, true));
        const lay = { cols, w: cw, h: ch, sizes: sizes.map((z, i) => z || wordFit(names[i], cw, ch, SUB_MAX, SUB_MIN) || wordFit(names[i], cw, ch, SUB_MIN, 3.4) || 3.4), over: sizes.filter(z => !z).length, min: Math.min(...sizes) };
        if (stack && cols === 1 && lay.min >= 6) return lay;
        if (!best || lay.over < best.over || (lay.over === best.over && lay.min > best.min + 0.1)) best = lay;
      }
      return best;
    };
    const drawSubs = (els, subs, x, y, w, h, st, shape) => {
      const lay = subLayout(subs.map(sb => sb.name), w, h, subs.length >= 2 && subs[0].pStart === subs[1].pStart && subs[0].pEnd === subs[1].pEnd);
      const look = lay.h < 0.22 ? { shape: "round" } : shape;   // 납작한 칸에 아치 · 사다리꼴을 쓰면 옆 선이 글자를 지나감
      subs.forEach((sb, si) => {
        const sx = x + (si % lay.cols) * (lay.w + SUB_GAP), sy = y + Math.floor(si / lay.cols) * (lay.h + SUB_GAP);
        els.push(R(sx, sy, lay.w, lay.h, st.subBg, Object.assign({ line: st.subBd }, look)));
        els.push(T(sx, sy, lay.w, lay.h, [p(sb.name, lay.sizes[si], { color: st.subFg, align: "ctr" })], { anchor: "ctr", tight: true }));
      });
    };
    // 서브시스템 한 줄: L2(단계) 도형 + 그 안의 L3. o.full = 주간보고 규칙 — 겹치는 단계도 같은 높이(위아래 반씩), L3 는 모두 (drawSubs), rmLevel 2 = 단계만 (이름을 도형 가운데에)
    //  종합보고서(멈춤)는 예전 기준 그대로. 두 쪽 모두 도형은 줄 안에서만 (다음 줄 배경에 가려 잘리지 않게)
    const drawRoadmapLane = (els, gx, ly, gw, laneH, sys, compact, o) => {
      const full = !!(o && o.full);
      const phases = phasesOf(sys);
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
          const isDel = ph.status === "지연" || (ph.pEnd < refDate && !isDone) || (pp > 0 && rateLevel(ach) === "bad");
          const isWarn = !isDone && !isDel && pp > 0 && rateLevel(ach) === "warn";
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
          const titleH = rmLevel === 2 ? bhPh - 0.04 : bhPh < 0.52 ? 0.16 : (compact ? 0.20 : 0.22);
          els.push(T(x1 + 0.05, byPh + 0.02, Math.max(0.24, bw - 0.10), titleH, [
            p(ph.name, fitBoxFont(ph.name, bw - 0.10, titleH, 7.5, 5.2), { bold: true, color: st.fg, align: "l" })
          ], { anchor: "ctr", tight: true }));

          const subs = rmLevel === 2 ? [] : wbsAll.filter(t => t && t.system === sys && t.level === 3 && String(t.id || "").startsWith(ph.id + ".") && t.pStart && t.pEnd);
          if (subs.length && (full || (bhPh >= 0.36 && bw >= 0.48))) {
            const innerY = byPh + titleH + 0.03, innerH = Math.max(0.20, bhPh - titleH - 0.07);
            const innerL = x1 + 0.05, innerW = Math.max(0.26, bw - 0.10);
            const overlapSub = subs.length >= 2 && subs[0].pStart === subs[1].pStart && subs[0].pEnd === subs[1].pEnd;
            if (full) {
              drawSubs(els, subs, innerL, innerY, innerW, innerH, st, { shape: "round" });
            } else if (overlapSub) {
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
      const axisY = hasParallel ? (ly + laneH * (full ? 0.5 : 0.65)) : (ly + laneH - 0.12);
      const topH = axisY - (ly + 0.04), botH = Math.max(0.12, (ly + laneH - 0.04) - axisY);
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

        const titleH = rmLevel === 2 ? th - 0.02 : th < 0.52 ? 0.16 : (compact ? 0.22 : 0.24);
        const titleY = below ? (ty + th - titleH - 0.01) : (ty + 0.01);
        const padX = isBracket ? Math.min(0.26, bw * 0.17) : Math.min(0.14, bw * 0.10), titleW = Math.max(0.26, bw - padX * 2);
        els.push(T(x1 + padX, titleY, titleW, titleH, [
          p(ph.name, full ? (wordFit(ph.name, titleW, titleH, TYPO.CAP, SUB_MIN, true) || wordFit(ph.name, titleW, titleH, TYPO.CAP, SUB_MIN) || SUB_MIN) : fitBoxFont(ph.name, titleW, titleH, TYPO.CAP, 5.2), { bold: true, color: st.fg, align: "ctr" })
        ], { anchor: "ctr", tight: true }));

        const subs = rmLevel === 2 ? [] : wbsAll.filter(t => t && t.system === sys && t.level === 3 && String(t.id || "").startsWith(ph.id + ".") && t.pStart && t.pEnd);
        if (subs.length && (full || (th >= 0.38 && bw >= 0.50))) {
          const innerY = below ? (ty + (isBracket ? 0.01 : 0.02)) : (ty + titleH + 0.02);
          const innerH = Math.max(0.18, th - titleH - (isBracket ? 0.03 : 0.04));
          const innerPad = isBracket ? Math.min(0.13, bw * 0.095) : Math.min(0.11, bw * 0.08), innerLeft = x1 + innerPad, innerW = Math.max(0.28, bw - innerPad * 2);
          const subAdj = 26000;
          const overlapSub = subs.length >= 2 && subs[0].pStart === subs[1].pStart && subs[0].pEnd === subs[1].pEnd;
          if (full) {
            drawSubs(els, subs, innerLeft, innerY, innerW, innerH, st, { shape: isBracket ? "rightBracket" : "trapezoid", adj: isBracket ? 16000 : 7000, flipV: below });
          } else if (overlapSub) {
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
    // 주요 마일스톤 글자 자리 (로드맵 띠): 모두 표시, 옆 글자와 겹치면 아랫줄 — 줄 수만큼 띠가 높아짐
    const msPlace = (list, tlX, tlW) => {
      const used = [], pos = (list || []).map(ms => {
        const mx = tlX + tlW * xOf(ms.date), past = ms.date && ms.date <= refDate;
        const lbl = `${String(ms.date || "").slice(5)} ${ms.name}`;
        const lblW = Math.min(1.9, Math.max(0.95, lbl.length * 0.088));
        const placeLeft = (mx + 0.08 + lblW) > (tlX + tlW);
        const lxMs = placeLeft ? Math.max(tlX + 0.02, mx - 0.08 - lblW) : (mx + 0.08);
        const a0 = Math.min(mx - 0.05, lxMs), a1 = Math.max(mx + 0.05, lxMs + lblW) + 0.06;
        let row = 0;
        while ((used[row] || []).some(([u0, u1]) => a0 < u1 && a1 > u0)) row++;
        (used[row] = used[row] || []).push([a0, a1]);
        return { mx, past, lbl, lblW, placeLeft, lxMs, row };
      });
      return { pos, rows: Math.max(1, used.length) };
    };
    return { P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateLevel, rateColor, statusInfo, pStart, pEnd, t0, t1, axis, xOf, wbsAll, subGrid, drawRoadmapLane, phasesOf, hasCross, msPlace };
  },

  // 그리기 도구 · 공통 자료 · 표지 · 목차 자리 (장표 부품이 받는 K)
  _kit(c, opt, D) {
    const W = this.AW, Hh = this.AH;   // 부품은 A4 가로 폭으로 그림 — 16:9 는 다 그린 뒤 _widen 이 가로로 넓힘
    const on = k => opt.sections.indexOf(k) !== -1;
    const rmStyle = opt.roadmapStyle || "bracket";
    const refDate = c.data.reportDate || (projectConfig.reportDate) || DayUtil.today();
    const { P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateLevel, rateColor, statusInfo, pStart, pEnd, t0, t1, axis, xOf, wbsAll, subGrid, drawRoadmapLane, phasesOf, hasCross, msPlace } = this._paint(D, refDate, rmStyle, opt.roadmapLevel, c.data.rateRule);
    const wkShort = `W${String(c.wObj.weekNum).padStart(2, "0")}`;
    const rangeFull = `${c.wObj.startDate || ""} ~ ${c.wObj.endDate || ""}`;
    const weekRight = `${wkShort} (${rangeFull})`;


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
    const allDefs = (Array.isArray(defectData))
      ? defectData.filter(d => d && !Metrics.isDel((DefectList._getDefectStatus(d))))
      : [];
    const delayedList = (c.data.delayed || []);
    const milestones = (c.data.milestones || []);
    return { c, opt, D, W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateLevel, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, phasesOf, hasCross, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones };
  },

  // 16:9 로 고르면: A4 폭으로 그린 장을 가로로 넓힘 — 위치 · 너비 · 표 열 폭만 비율대로(글자 크기 · 높이는 그대로, 글자가 들어갈 자리가 넓어짐).
  //  동그라미 · 마름모 같은 작은 도형은 모양을 지키려 가운데만 옮김
  _widen(slides) {
    const sx = this.W / this.AW;
    const keep = e => e.t === "rect" && (e.shape === "ellipse" || e.shape === "diamond") && Math.abs(e.w - e.h) < 0.02;
    slides.forEach(sl => sl.els.forEach(e => {
      if (typeof e.x !== "number") return;
      if (keep(e)) { e.x = (e.x + e.w / 2) * sx - e.w / 2; return; }
      e.x *= sx;
      if (typeof e.w === "number") e.w *= sx;
      if (Array.isArray(e.cols)) e.cols = e.cols.map(w => w * sx);
    }));
  },

  _buildExecA4(c, opt, D) {
    const K = this._kit(c, opt, D);
    this.SLIDE_ORDER.forEach(k => this.SLIDES[k].call(this, K));   // 부품 안의 this = ExecDeck (표 엔진 · 글자 맞춤)
    const { W, Hh, on, rmStyle, P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateLevel, rateColor, statusInfo, refDate, wkShort, rangeFull, weekRight, pStart, pEnd, t0, t1, axis, xOf, wbsAll, headA4, headA4Els, BOT, drawTable, addSlide, subGrid, drawRoadmapLane, phasesOf, hasCross, msPlace, slides, agendaSlide, toc, mark, rows, allVocs, allDefs, delayedList, milestones } = K;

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

    if (opt.size === "wide") this._widen(slides);
    return { c, slides, opt, nativeA4: opt.size !== "wide", wide16x9: opt.size === "wide" };
  },

  // 단건 PPTX 내보내기(simple-enhancements.js) 호환 헤더
});


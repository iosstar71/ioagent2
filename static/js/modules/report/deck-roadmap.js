// =============================================================================
// PPT 로드맵 그리기 (ExecDeck 에 붙음) — 서브시스템 한 줄의 단계(L2) · 세부 작업(L3) 도형, 마일스톤 글자 자리
// -----------------------------------------------------------------------------
//  모양 네 가지: gantt(막대) · round(둥근 상자) · trapezoid(사다리꼴) · bracket(대괄호 아치). Q = ExecDeck._paint 가 만든 그리기 도구
//  장표 부품은 K.drawRoadmapLane · K.msPlace 로 씀 (deck-kit.js)
// =============================================================================
Object.assign(ExecDeck, {
  // L3 글자 크기(가장 작게 · 가장 크게)와 상자 사이
  SUB_MIN: 4.5, SUB_MAX: 6.8, SUB_GAP: 0.02,

  // 세부 작업 상자 배치: 한 줄에 다 넣되 상자가 너무 좁아지면(0.45in 미만) 줄을 늘림 — 빼는 작업은 없음 (글자는 줄이고, 그래도 길면 넘쳐도 둠)
  _subGrid(n, w, h) {
    let rowsN = 1;
    while (rowsN < n && (w - 0.03 * (Math.ceil(n / rowsN) - 1)) / Math.ceil(n / rowsN) < 0.45) rowsN++;
    const cols = Math.ceil(n / rowsN);
    return { cols, w: (w - 0.03 * (cols - 1)) / cols, h: Math.max(0.12, (h - 0.03 * (rowsN - 1)) / rowsN) };
  },

  // 낱말 단위로 줄을 바꿨을 때 들어가는 가장 큰 글자 크기 (0 = 가장 작은 글자로도 넘침, whole = 낱말을 쪼개지 않을 때만)
  _wordFit(text, wIn, hIn, maxPt, minPt, whole) {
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
  },

  // L3 칸 배치: 모든 이름이 들어가고 글자가 가장 큰 열 수를 고름 (빼거나 줄임표로 자르지 않음). stack = 같은 기간 → 읽을 만하면 한 열로
  _subLayout(names, w, h, stack) {
    const { SUB_MIN, SUB_MAX, SUB_GAP } = this;
    let best = null;
    for (let cols = 1; cols <= names.length; cols++) {
      const rowsN = Math.ceil(names.length / cols), cw = (w - SUB_GAP * (cols - 1)) / cols, ch = (h - SUB_GAP * (rowsN - 1)) / rowsN;
      if (ch <= 0.03 || (cw < 0.2 && best)) continue;
      const sizes = names.map(n => this._wordFit(n, cw, ch, SUB_MAX, SUB_MIN, true));
      const lay = { cols, w: cw, h: ch, sizes: sizes.map((z, i) => z || this._wordFit(names[i], cw, ch, SUB_MAX, SUB_MIN) || this._wordFit(names[i], cw, ch, SUB_MIN, 3.4) || 3.4), over: sizes.filter(z => !z).length, min: Math.min(...sizes) };
      if (stack && cols === 1 && lay.min >= 6) return lay;
      if (!best || lay.over < best.over || (lay.over === best.over && lay.min > best.min + 0.1)) best = lay;
    }
    return best;
  },

  _drawSubs(Q, els, subs, x, y, w, h, st, shape) {
    const { T, R, p } = Q, { SUB_GAP } = this;
    const lay = this._subLayout(subs.map(sb => sb.name), w, h, subs.length >= 2 && subs[0].pStart === subs[1].pStart && subs[0].pEnd === subs[1].pEnd);
    const look = lay.h < 0.22 ? { shape: "round" } : shape;   // 납작한 칸에 아치 · 사다리꼴을 쓰면 옆 선이 글자를 지나감
    subs.forEach((sb, si) => {
      const sx = x + (si % lay.cols) * (lay.w + SUB_GAP), sy = y + Math.floor(si / lay.cols) * (lay.h + SUB_GAP);
      els.push(R(sx, sy, lay.w, lay.h, st.subBg, Object.assign({ line: st.subBd }, look)));
      els.push(T(sx, sy, lay.w, lay.h, [p(sb.name, lay.sizes[si], { color: st.subFg, align: "ctr" })], { anchor: "ctr", tight: true }));
    });
  },

  // 기간이 있는 L2(단계) · 기간이 겹치는 단계가 있나 (있으면 위아래 두 칸 → 줄을 더 높게)
  _phasesOf(Q, sys) { return Q.wbsAll.filter(t => t && t.system === sys && t.level === 2 && t.pStart && t.pEnd); },
  _crossed(phases) { return phases.some((a, i) => phases.some((b, j) => j > i && a.pStart < b.pEnd && b.pStart < a.pEnd)); },
  // 단계 안의 L3 (rmLevel 2 = 단계만 보기)
  _subTasks(Q, sys, ph) {
    return Q.rmLevel === 2 ? [] : Q.wbsAll.filter(t => t && t.system === sys && t.level === 3 && String(t.id || "").startsWith(ph.id + ".") && t.pStart && t.pEnd);
  },
  // 기준일에 걸친 단계는 진한 색
  _phaseActive(Q, ph) { return !!(ph.pStart && ph.pEnd && ph.pStart <= Q.refDate && ph.pEnd >= Q.refDate); },
  _phaseLook(Q, idx, active) {
    const b = Q.lv2Pal[idx % Q.lv2Pal.length];
    return active ? Object.assign({}, b, { bg: b.actBg || b.bg, bd: b.actBd || b.bd, fg: b.actFg || b.fg, subBd: b.bd }) : b;
  },

  // 서브시스템 한 줄: L2(단계) 도형 + 그 안의 L3. o.full = 주간보고 규칙 — 겹치는 단계도 같은 높이(위아래 반씩), L3 는 모두 (_drawSubs), rmLevel 2 = 단계만 (이름을 도형 가운데에)
  //  종합보고서(멈춤)는 예전 기준 그대로. 두 쪽 모두 도형은 줄 안에서만 (다음 줄 배경에 가려 잘리지 않게)
  _roadmapLane(Q, els, gx, ly, gw, laneH, sys, compact, o) {
    const phases = this._phasesOf(Q, sys);
    if (!phases.length) return;
    const box = { gx, ly, gw, laneH, sys, compact, full: !!(o && o.full) };
    if (Q.rmStyle === "gantt") this._laneGantt(Q, els, phases, box);
    else if (Q.rmStyle === "round") this._laneRound(Q, els, phases, box);
    else this._laneBracket(Q, els, phases, box);
  },

  // Gantt 막대 (선명한 상태 색 + 연한 계획 바탕 + 오른쪽 실적/계획%)
  _laneGantt(Q, els, phases, box) {
    const { P, CLR, T, R, p, fitBoxFont, rateLevel, xOf, refDate } = Q;
    const { gx, ly, gw, laneH, compact } = box;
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

      const isDateActive = this._phaseActive(Q, ph);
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
  },

  // 둥근 상자 (L2 외곽 + L3 작업 상자)
  _laneRound(Q, els, phases, box) {
    const { T, R, p, fitBoxFont, xOf, rmLevel } = Q;
    const { gx, ly, gw, laneH, sys, compact, full } = box;
    const hasOverlap = this._crossed(phases);
    const subRowsEnd = [0, 0];
    phases.forEach((ph, pIdx) => {
      const x1 = gx + gw * xOf(ph.pStart), x2 = gx + gw * xOf(ph.pEnd);
      const bw = Math.max(0.42, x2 - x1 - 0.03);
      let rIdx = 0;
      if (hasOverlap) { rIdx = x1 >= subRowsEnd[0] - 0.02 ? 0 : 1; subRowsEnd[rIdx] = x1 + bw; }
      const byPh = hasOverlap ? (ly + 0.04 + rIdx * ((laneH - 0.12) / 2 + 0.04)) : (ly + 0.06);
      const bhPh = hasOverlap ? ((laneH - 0.12) / 2) : (laneH - 0.12);
      const isActive = this._phaseActive(Q, ph), st = this._phaseLook(Q, pIdx, isActive);

      els.push(R(x1 + 0.01, byPh, bw, bhPh, st.bg, { shape: "round", line: st.bd, lineW: isActive ? 1.6 : 1.0 }));
      const titleH = rmLevel === 2 ? bhPh - 0.04 : bhPh < 0.52 ? 0.16 : (compact ? 0.20 : 0.22);
      els.push(T(x1 + 0.05, byPh + 0.02, Math.max(0.24, bw - 0.10), titleH, [
        p(ph.name, fitBoxFont(ph.name, bw - 0.10, titleH, 7.5, 5.2), { bold: true, color: st.fg, align: "l" })
      ], { anchor: "ctr", tight: true }));

      const subs = this._subTasks(Q, sys, ph);
      if (subs.length && (full || (bhPh >= 0.36 && bw >= 0.48))) {
        const innerY = byPh + titleH + 0.03, innerH = Math.max(0.20, bhPh - titleH - 0.07);
        const innerL = x1 + 0.05, innerW = Math.max(0.26, bw - 0.10);
        const overlapSub = subs.length >= 2 && subs[0].pStart === subs[1].pStart && subs[0].pEnd === subs[1].pEnd;
        if (full) {
          this._drawSubs(Q, els, subs, innerL, innerY, innerW, innerH, st, { shape: "round" });
        } else if (overlapSub) {
          const sh = (innerH - 0.03 * (subs.length - 1)) / subs.length;
          subs.forEach((sb, si) => {
            els.push(R(innerL, innerY + si * (sh + 0.03), innerW, sh, st.subBg, { shape: "round", line: st.subBd }));
            els.push(T(innerL + 0.03, innerY + si * (sh + 0.03), innerW - 0.06, sh, [
              p(sb.name, fitBoxFont(sb.name, innerW - 0.06, sh, 7.0, 4.5), { color: st.subFg, align: "ctr" })
            ], { anchor: "ctr", tight: true }));
          });
        } else {
          const lay = this._subGrid(subs.length, innerW, innerH);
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
  },

  // 사다리꼴 · 대괄호 아치 (겹치는 단계는 축 아래로 뒤집음)
  _laneBracket(Q, els, phases, box) {
    const { TYPO, T, R, p, fitBoxFont, xOf, rmStyle, rmLevel } = Q;
    const { gx, ly, gw, laneH, sys, compact, full } = box;
    const isBracket = rmStyle === "bracket";
    const hasParallel = this._crossed(phases);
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
      const isActive = this._phaseActive(Q, ph), st = this._phaseLook(Q, pIdx, isActive);
      const ty = below ? axisY : (ly + 0.04), th = below ? botH : topH;
      const adjVal = isBracket ? 32000 : (bw < 0.75 ? 11000 : 8500);
      els.push(R(x1 + 0.01, ty, bw, th, st.bg, { shape: isBracket ? "rightBracket" : "trapezoid", adj: adjVal, flipV: below, line: st.bd, lineW: isActive ? 1.6 : 1.0 }));

      const titleH = rmLevel === 2 ? th - 0.02 : th < 0.52 ? 0.16 : (compact ? 0.22 : 0.24);
      const titleY = below ? (ty + th - titleH - 0.01) : (ty + 0.01);
      const padX = isBracket ? Math.min(0.26, bw * 0.17) : Math.min(0.14, bw * 0.10), titleW = Math.max(0.26, bw - padX * 2);
      els.push(T(x1 + padX, titleY, titleW, titleH, [
        p(ph.name, full ? (this._wordFit(ph.name, titleW, titleH, TYPO.CAP, this.SUB_MIN, true) || this._wordFit(ph.name, titleW, titleH, TYPO.CAP, this.SUB_MIN) || this.SUB_MIN) : fitBoxFont(ph.name, titleW, titleH, TYPO.CAP, 5.2), { bold: true, color: st.fg, align: "ctr" })
      ], { anchor: "ctr", tight: true }));

      const subs = this._subTasks(Q, sys, ph);
      if (subs.length && (full || (th >= 0.38 && bw >= 0.50))) {
        const innerY = below ? (ty + (isBracket ? 0.01 : 0.02)) : (ty + titleH + 0.02);
        const innerH = Math.max(0.18, th - titleH - (isBracket ? 0.03 : 0.04));
        const innerPad = isBracket ? Math.min(0.13, bw * 0.095) : Math.min(0.11, bw * 0.08), innerLeft = x1 + innerPad, innerW = Math.max(0.28, bw - innerPad * 2);
        const subAdj = 26000;
        const overlapSub = subs.length >= 2 && subs[0].pStart === subs[1].pStart && subs[0].pEnd === subs[1].pEnd;
        if (full) {
          this._drawSubs(Q, els, subs, innerLeft, innerY, innerW, innerH, st, { shape: isBracket ? "rightBracket" : "trapezoid", adj: isBracket ? 16000 : 7000, flipV: below });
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
          const lay = this._subGrid(subs.length, innerW, innerH);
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
  },

  // 주요 마일스톤 글자 자리 (로드맵 띠): 모두 표시, 옆 글자와 겹치면 아랫줄 — 줄 수만큼 띠가 높아짐
  _msPlace(Q, list, tlX, tlW) {
    const { xOf, refDate } = Q;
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
  }
});

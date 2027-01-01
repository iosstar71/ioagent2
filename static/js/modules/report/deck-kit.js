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
      const label = Metrics.sysStatus(rate, delCnt, rateRule), look = { [Metrics.SYS_ST.BAD]: [CLR.RED, CLR.RED_BG], [Metrics.SYS_ST.WARN]: [CLR.WARN, CLR.ORG_BG] }[label] || [CLR.INK, CLR.OK_BG];
      return { label, fg: look[0], bg: look[1] };
    };

    const pStart = (projectConfig.projectStartDate) || `${refDate.slice(0, 4)}-01-01`;
    const pEnd = (projectConfig.projectEndDate) || `${refDate.slice(0, 4)}-12-31`;
    const { t0, t1, axis, xOf } = ExecDeck.timeScale(pStart, pEnd);   // 로드맵 눈금 = 프로젝트 실제 기간
    const wbsAll = (Array.isArray(wbsData)) ? wbsData : [];


    const Q = { P, lv2Pal, TYPO, CLR, T, R, p, num, fitBoxFont, pageTitle, rateLevel, rateColor, statusInfo, pStart, pEnd, t0, t1, axis, xOf, wbsAll, refDate, rmStyle, rmLevel };
    // 로드맵 (deck-roadmap.js)
    return Object.assign(Q, {
      phasesOf: sys => this._phasesOf(Q, sys),
      hasCross: sys => this._crossed(this._phasesOf(Q, sys)),
      drawRoadmapLane: (...a) => this._roadmapLane(Q, ...a),
      msPlace: (...a) => this._msPlace(Q, ...a)
    });
  },

  // 테마별 머리줄 · 바닥줄 (Classic Navy는 진한 네이비 헤더 바, 나머지는 화이트 헤더 + 듀얼 구분선)
  _headEls(K, title) {
    const { c, D, W, Hh, P, TYPO, CLR, T, R, p, weekRight } = K;
    // 앞에서부터 차례: 바닥 왼쪽 글(foot) — 회색 표시가 있는 장은 안내 한 줄로 바꿈 (_finishDeck)
    const footer = [
      R(0, Hh - 0.32, W * 0.68, 0.018, CLR.DIV_L),
      R(W * 0.68, Hh - 0.32, W * 0.32, 0.018, CLR.DIV_R),
      T(0.36, Hh - 0.29, 6.8, 0.26, [p(`${c.projName}  ·  주간보고서`, TYPO.CAP, { color: CLR.MUTE })], { anchor: "ctr", foot: true })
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
  },

  // 칸 글의 줄: 사람이 쓴 줄바꿈은 문단으로 (빈 줄은 뺌)
  _cellLines(text) {
    const lines = String(text === undefined || text === null ? "" : text).split(/\r?\n/).filter(s => s.trim() !== "");
    return lines.length ? lines : [""];
  },
  // 한 장(room)보다 긴 행은 글을 나눠 여러 행으로 — 나누지 않으면 어느 장에도 들어가지 않아 (계속) 장을 끝없이 만듦
  _splitTall(rows, widths, size, room) {
    const val = c => (typeof c === "object" && c !== null ? c : { text: c });
    const paras = v => this._cellLines(v.text).map(text => ({ text, size, bold: !!v.bold }));
    const pd = this._cellPad({ pad: 0.04 }), out = [];
    rows.forEach(r => {
      let cur = r;
      while (!cur.some(c => val(c).span > 1) && cur.some((c, j) => this.cellNeed(paras(val(c)), widths[j], { pad: 0.04 }) > room)) {
        const head = cur.slice(), rest = cur.slice();
        cur.forEach((c, j) => {
          const v = val(c);
          if (this.cellNeed(paras(v), widths[j], { pad: 0.04 }) <= room) return;   // 짧은 칸(파트 · 구분)은 이어지는 행에도 그대로
          const s = this.splitParas(paras(v), widths[j] - pd.x * 2, room - pd.y * 2 - 0.02);
          head[j] = Object.assign({}, v, { text: s.head.map(q => q.text).join("\n") });
          rest[j] = Object.assign({}, v, { text: s.rest.map(q => q.text).join("\n") });
        });
        out.push(head);
        cur = rest;
      }
      out.push(cur);
    });
    return out;
  },
  // 정해진 칸(w × h)에 넣는 요약 글: 줄바꿈은 「 · 」로 잇고, 넘치면 글자를 7.2pt 까지 줄임. 그래도 넘치면 앞부분 + more(전체가 있는 곳) — cut: 잘렸나
  _brief(p, text, size, w, h, o = {}) {
    const all = this._cellLines(text).map(s => s.trim()).join(" · "), iw = w - 0.08;
    for (let sz = size; sz >= 7.2; sz -= 0.4) {
      const q = [p(all, sz, o)];
      if (this.parasH(q, iw) <= h) return { paras: q, cut: false };
    }
    const s = this.splitParas([p(all, 7.2, o)], iw, h - this.lineH(7.2));
    return { paras: s.head.concat([p(o.more || "", 7.2, { color: o.moreColor })]), cut: true };
  },

  // 본문 표는 모두 이 함수로 — 머리 칸(연회색 · 진한 글자 · 굵게 · TH 크기) · 선(머리 LINE_D, 칸 LINE, 0.75pt) · 맨 위 강조선이 같음.
  //  행 높이는 rh(한 줄 글자가 들어가는 높이 이상), 글자가 길면 그 행만 글자가 다 들어가는 높이로 — 글자는 줄이거나 자르지 않음
  //  o.maxY(기본: 아래 선 위)를 넘는 행은 다음 장(같은 제목 + (계속))으로 — o.label 은 다음 장의 표 위 소제목
  //  칸 값: 글자 또는 { text, bold, color, fill, align, pill, pillBg, sub(둘째 줄 작은 글자), span(오른쪽 칸과 합침) }, 행 배열의 .h 로 그 행만 높이를 바꿈
  //  o.groups: 머리 위에 묶음 머리 행 [[글자, 칸 수], …], o.headSize 는 쪽 안의 작은 보조 표에만 (서브시스템 쪽의 단계 표)
  _drawTable(K, els, x, y, cols, rows, rh, o = {}) {
    const { TYPO, CLR, R, p, BOT } = K;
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
    const top = heads.reduce((a, r) => a + r.h, 0);
    rows = this._splitTall(rows, widths, size, BOT - 1.14 - top - 0.02);
    // PowerPoint 표 칸에는 둥근 상태 표시를 넣을 수 없어 상태 칸은 칸 바탕색 + 굵은 색 글자 (표에 맞는 네모 모양)
    const body = rows.map((r, i) => {
      const cells = [];
      for (let j = 0, k = 0; j < cols.length; k++) {
        const cell = r[k], v = (typeof cell === "object" && cell !== null) ? cell : { text: cell === undefined ? "" : cell };
        const span = Math.max(1, Math.min(v.span || 1, cols.length - j)), al = cols[j][2];
        const paras = v.pill ? [p(v.text, o.size || TYPO.CAP, { bold: true, color: v.color || CLR.INK, align: "ctr" })]
          : this._cellLines(v.text).map(s => p(s, size, { align: v.align || al || "ctr", bold: !!v.bold, color: v.color || CLR.BODY }))
            .concat(v.sub ? [p(v.sub, TYPO.CAP, { align: v.align || al || "ctr", color: v.subColor || CLR.SUB })] : []);
        cells.push({ fill: v.pill ? (v.pillBg || CLR.BG_TH) : (v.fill || (i % 2 ? CLR.BG_SUB : "FFFFFF")), line: CLR.LINE, gridSpan: span, paras, _w: widths.slice(j, j + span).reduce((a, b) => a + b, 0) });
        for (let s2 = 1; s2 < span; s2++) cells.push({ hMerge: true });
        j += span;
      }
      return { h: Math.max(r.h || rh, ...cells.filter(c => c.paras).map(c => ExecDeck.cellNeed(c.paras, c._w, { pad: 0.04 }))), cells };
    });
    const n = ExecDeck.fitRows(y, top, body, o.maxY || BOT);
    if (n < body.length) (els.cont || (els.cont = [])).push({ x, cols, rows: rows.slice(n), rh, o, label: o.label });
    if (!n && body.length) return y;
    els.push(ExecDeck.table(x, y, widths, heads.concat(body.slice(0, n)), { pad: 0.04 }));
    els.push(R(x, y, totalW, 0.02, CLR.DIV_L));
    return y + top + body.slice(0, n).reduce((a, r) => a + r.h, 0);
  },

  // 장 하나 더하기 — 그 장의 표가 넘긴 행은 바로 뒤에 (계속) 장을 만들어 이어 그림 (표마다 같은 x 자리, 위에서부터 차례로)
  _addSlide(K, sl) {
    const { TYPO, CLR, T, p, BOT, drawTable, headA4, slides } = K;
    const note = K.grayOn ? K.grayNote : "";   // 이 장에 회색(실적 미확정) 글자를 썼으면 안내 한 줄
    K.grayOn = false;
    slides.push(Object.assign(sl, { note }));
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
      slides.push({ name: `${String(sl.name).replace(/ \(계속\)$/, "")} (계속 ${k++})`, els, note });
      src = els;
    }
  },

  // 표지 — 디자인의 coverStyle 마다 (없으면 strip)
  COVERS: {
    // Classic Navy: 좌측 네이비 세로 밴드 표지
    band(K) {
      const { c, W, Hh, TYPO, CLR, T, R, p, refDate, wkShort, rangeFull } = K;
      return [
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
    },
    // Minimal Mono: 미니멀 여백 타이포 표지
    minimal(K) {
      const { c, W, Hh, TYPO, CLR, T, R, p, refDate, wkShort, rangeFull } = K;
      return [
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
    },
    // Modern Teal: 상단 컬러 바 + 카드 프레임 표지
    card(K) {
      const { c, W, Hh, TYPO, CLR, T, R, p, refDate, wkShort, rangeFull } = K;
      return [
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
    },
    // Executive Red (기본): 심플 화이트 + 우측 미니멀 스트립 표지
    strip(K) {
      const { c, W, Hh, TYPO, CLR, T, R, p, refDate, wkShort, rangeFull } = K;
      return [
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
  },

  // 그리기 도구 · 공통 자료 · 표지 · 목차 자리 (장표 부품이 받는 K)
  _kit(c, opt, D) {
    const refDate = c.data.reportDate || (projectConfig.reportDate) || DayUtil.today();
    const wkShort = `W${String(c.wObj.weekNum).padStart(2, "0")}`;
    const rangeFull = `${c.wObj.startDate || ""} ~ ${c.wObj.endDate || ""}`;
    const slides = [], toc = [], agendaSlide = { name: "목차", els: [] };
    const K = { gapOf: t => WBSEngine.taskProgress(t).gap };   // 실적 − 계획 (%p)
    Object.assign(K, this._paint(D, refDate, opt.roadmapStyle || "bracket", opt.roadmapLevel, c.data.rateRule), {
      c, opt, D, W: this.AW, Hh: this.AH,   // 부품은 A4 가로 폭으로 그림 — 16:9 는 다 그린 뒤 _widen 이 가로로 넓힘
      BOT: this.AH - 0.42,
      on: k => opt.sections.indexOf(k) !== -1 && this.sectionAllowed(k),
      wkShort, rangeFull, weekRight: `${wkShort} (${rangeFull})`,
      slides, toc, agendaSlide,
      mark: title => toc.push([title, slides.length + 1]),
      headA4: title => Object.assign(this._headEls(K, title), { title }),
      drawTable: (...a) => this._drawTable(K, ...a),
      addSlide: sl => this._addSlide(K, sl),
      // 실적을 확정하지 않은 서브시스템: 칸 글자를 회색으로 (주의 · 지연 색은 그대로), 전체 숫자 옆 「(잠정)」
      off: sys => (WeekView.isOff(c.data.unconfirmed, sys) ? (K.grayOn = true) : false),
      gray: (sys, v) => (!K.off(sys) ? v : typeof v === "object" && v !== null ? ([K.CLR.RED, K.CLR.WARN].includes(v.color) ? v : Object.assign({}, v, { color: K.CLR.MUTE })) : { text: v, color: K.CLR.MUTE }),
      tmp: c.data.unconfirmed && c.data.unconfirmed.list.length ? " (잠정)" : "",
      grayOn: false,
      grayNote: WeekView.footText(c.data.unconfirmed),
      rows: c.m.subsystemRows || [],
      allVocs: c.data.vocs || [],
      allDefs: Metrics.defectStats(c.data.defects, refDate).list,   // 그 보고서 시점의 테스트 결함 (화면 · 엑셀과 같은 기준)
      // 지연 Task: worst = 편차가 큰 순, 건수는 서브시스템별 진척의 합 (예전 자료 · 서브시스템 보고서 자료는 목록이 40건까지)
      delayedList: c.data.delayed || [],
      worst: (c.data.delayed || []).slice().sort((a, b) => K.gapOf(a) - K.gapOf(b)),
      delayedCnt: Math.max(WeeklyExport.delayedCount(c.m), (c.data.delayed || []).length),
      brief: (...a) => this._brief(K.p, ...a),
      milestones: c.data.milestones || []
    });
    slides.push({ name: "표지", isCover: true, els: (this.COVERS[D.coverStyle] || this.COVERS.strip)(K) });
    if (K.on("toc")) slides.push(agendaSlide);
    return K;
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
    const { W, Hh, on, TYPO, CLR, T, R, p, headA4, agendaSlide, toc } = K;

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

    return this._finishDeck(K);
  },
  // 쪽 번호 · 장 크기
  _finishDeck(K) {
    const { c, opt, slides, W, Hh, T, p, TYPO, CLR } = K, totalSlides = slides.length;
    slides.forEach((sl, idx) => {
      if (sl.isCover) return;
      const foot = sl.note && sl.els.find(e => e.foot);
      if (foot) foot.paras = [p(sl.note, TYPO.CAP, { color: CLR.SUB })];
      sl.els.push(T(W - 3.60, Hh - 0.29, 3.24, 0.26, [p(`${c.docNo}   |   ${idx + 1} / ${totalSlides}`, TYPO.CAP, { color: CLR.MUTE, align: "r" })], { anchor: "ctr" }));
    });
    if (opt.size === "wide") this._widen(slides);
    return { c, slides, opt, nativeA4: opt.size !== "wide", wide16x9: opt.size === "wide" };
  },
  // 표 하나짜리 보고서 (화면별 [장표 다운로드]): { title, sum, cols: [머리글, 폭 비율, 정렬], rows, empty } — 칸은 글 또는 { text, bold, bad(빨강), rate(달성률 색) }
  buildTable(weekNum, def) {
    const c = this.collect(weekNum);
    if (!c) return null;
    const opt = Object.assign(this.options(), { sections: [] }), K = this._kit(c, opt, this.design(opt.design));
    const { W, CLR, TYPO, T, p, headA4, drawTable, addSlide, rateColor, rateLevel, slides } = K;
    slides.length = 0;
    const els = headA4(def.title), room = W - 0.72, sum = def.cols.reduce((a, x) => a + x[1], 0);
    els.push(T(0.40, 0.86, room, 0.26, [p(def.sum, TYPO.SUB, { bold: true, color: CLR.INK })]));
    const cell = v => (!v || typeof v !== "object" ? v : Object.assign({}, v, v.bad ? { bold: true, color: CLR.RED } : v.rate !== undefined && !(v.mute && rateLevel(v.rate) === "ok") ? { bold: rateLevel(v.rate) !== "ok", color: rateColor(v.rate) } : v.mute ? { color: CLR.MUTE } : {}));
    if (def.rows.length) drawTable(els, 0.36, 1.16, def.cols.map(([h, w, al]) => [h, w / sum * room, al]), def.rows.map(r => r.map(cell)), 0.34);
    else els.push(T(0.40, 1.30, room, 0.30, [p(def.empty || "자료가 없습니다.", TYPO.BODY, { color: CLR.MUTE })]));
    K.grayOn = !!def.note;
    K.grayNote = def.note || "";
    addSlide({ name: def.title, els });
    return this._finishDeck(K);
  },
});


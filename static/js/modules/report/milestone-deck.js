// =============================================================================
// 공식 마일스톤 종합보고서 빌더 (착수 · 중간 · 완료 · 고객사 제출용 16:9 와이드 고밀도 PPTX)
// - 기존 주간보고서(ExecDeck · A4)와 별도로 고객사 제출용 고밀도 16:9 보고서 생성
// - 2종 톤 지원: Executive Red (기본) / Minimal Mono (그레이)
// - 앱 데이터(WBS·마일스톤·요구사항·VOC·결함·회의)는 자동 반영, 수기 항목은 [직접 작성 필요] 표기
// =============================================================================

var MilestoneDeck = {
  TYPES: [
    { id: "kickoff", name: "착수보고서", eng: "Kick-off", tag: "착수보고", sub: "사업 추진 범위 · 거버넌스 · 마스터 일정 및 초기 변화관리 계획 보고" },
    { id: "midterm", name: "중간보고서", eng: "Mid-term", tag: "중간보고", sub: "분석·설계 완료 검증 및 개발·전환·변화관리 중간 점검 보고" },
    { id: "completion", name: "완료보고서", eng: "Completion", tag: "완료보고", sub: "최종 공정·품질 검증 결과 및 운영 이관·안정화 실행 보고" }
  ],
  THEMES: [
    {
      id: "exec_red", name: "Executive Red (기본)", note: "레드/오렌지 듀얼선 · 차분한 그레이 표 · 모란디 5색",
      pal: {
        primary: "EA002C", secondary: "F47725", accent: "F47725", headerBg: "191D24",
        subHeaderBg: "F3F4F6", border: "E2E8F0", divL: "EA002C", divR: "F47725", refCol: "EA002C"
      },
      lv2Pal: [
        { bg: "EEF2F7", bd: "94A3B8", fg: "334155", actBg: "DCEAFE", actBd: "3B82F6", actFg: "1E3A8A" },
        { bg: "EDF6F5", bd: "84B8B3", fg: "285955", actBg: "CCF2EE", actBd: "14B8A6", actFg: "115E59" },
        { bg: "FBF5EC", bd: "D6B07A", fg: "6B4E23", actBg: "FDE6C4", actBd: "EA8C2A", actFg: "7C3D0E" },
        { bg: "F3F1F9", bd: "A79EC9", fg: "473D6E", actBg: "E4DDFC", actBd: "8B5CF6", actFg: "4C1D95" },
        { bg: "FAF1F2", bd: "D49AA3", fg: "6E3B43", actBg: "FCDCE2", actBd: "E11D48", actFg: "881337" }
      ]
    },
    {
      id: "mono_gray", name: "Minimal Mono (그레이)", note: "차콜/그레이 보수적 대기업 톤 · 흑백 출력 최적화",
      pal: {
        primary: "111827", secondary: "6B7280", accent: "9CA3AF", headerBg: "111827",
        subHeaderBg: "F3F4F6", border: "E5E7EB", divL: "111827", divR: "9CA3AF", refCol: "374151"
      },
      lv2Pal: [
        { bg: "F4F6F8", bd: "94A3B8", fg: "334155", actBg: "DCE3EC", actBd: "475569", actFg: "0F172A" },
        { bg: "F3F4F6", bd: "9CA3AF", fg: "374151", actBg: "DFE2E8", actBd: "4B5563", actFg: "111827" },
        { bg: "F5F4F1", bd: "A8A29E", fg: "44403C", actBg: "E6E2DC", actBd: "57534E", actFg: "1C1917" },
        { bg: "F4F2F0", bd: "A19B95", fg: "44403C", actBg: "E4DFD9", actBd: "57534E", actFg: "1C1917" },
        { bg: "F1F3F6", bd: "8E99A8", fg: "334155", actBg: "D8E0EA", actBd: "475569", actFg: "0F172A" }
      ]
    }
  ],

  typeInfo(id) { return this.TYPES.find(t => t.id === id) || this.TYPES[1]; },
  themeInfo(id) { return this.THEMES.find(t => t.id === id) || this.THEMES[0]; },

  // 현재 프로젝트 데이터 수집
  collect() {
    const cfg = (typeof projectConfig !== "undefined" && projectConfig) ? projectConfig : {};
    const subs = (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) ? subsystemsMeta : [];
    const wbs = (typeof wbsData !== "undefined" && Array.isArray(wbsData)) ? wbsData : [];
    const reqs = (typeof reqMasterData !== "undefined" && Array.isArray(reqMasterData)) ? reqMasterData.filter(r => r && r.status !== "삭제") : [];
    const vocs = (typeof vocData !== "undefined" && Array.isArray(vocData)) ? vocData.filter(v => v && v.status !== "삭제") : [];
    const testDefs = (typeof defectData !== "undefined" && Array.isArray(defectData)) ? defectData.filter(v => Metrics.isTestDefect(v)) : [];
    const mtgs = (typeof meetingsData !== "undefined" && Array.isArray(meetingsData)) ? meetingsData : [];
    const refDate = cfg.reportDate || DayUtil.today();
    const startDate = cfg.projectStartDate || `${refDate.slice(0, 4)}-01-01`;
    const endDate = cfg.projectEndDate || `${refDate.slice(0, 4)}-12-31`;
    const projName = cfg.projectName || "프로젝트";
    const fileCode = String(cfg.fileCode || "PRJ").replace(/^SK[-_]?/i, "") || "PRJ";
    const order = subs.length ? subs.map(s => s.name || s.code) : Array.from(new Set(wbs.map(t => t.system).filter(Boolean)));
    const milestones = Array.isArray(cfg.milestones) ? cfg.milestones.slice().sort((a, b) => String(a.date || "").localeCompare(String(b.date || ""))) : [];

    // 서브시스템별 집계
    const subStats = order.map(sys => {
      const meta = subs.find(s => (s.name || s.code) === sys) || {};
      const lv1 = wbs.find(t => t.system === sys && t.level === 1);
      const leaves = wbs.filter(t => t.system === sys && t.isLeaf);
      const pProg = lv1 ? Math.round(parseFloat(lv1.pProg) || 0) : (leaves.length ? Math.round(leaves.reduce((s, t) => s + (parseFloat(t.pProg) || 0), 0) / leaves.length) : 0);
      const aProg = lv1 ? Math.round(parseFloat(lv1.aProg) || 0) : (leaves.length ? Math.round(leaves.reduce((s, t) => s + (parseFloat(t.aProg) || 0), 0) / leaves.length) : 0);
      const rate = pProg > 0 ? Math.round((aProg / pProg) * 100) : (aProg > 0 ? 100 : 100);
      const delayed = leaves.filter(t => t.status === "지연" || (t.pEnd && t.pEnd < refDate && (parseFloat(t.aProg) || 0) < 100));
      const sReqs = reqs.filter(r => r.system === sys);
      const sReqsDone = sReqs.filter(r => r.status === "완료").length;
      const sReqsProg = sReqs.filter(r => r.status === "진행").length;
      const sCR = sReqs.filter(r => r.origin === "추가" || String(r.id || "").startsWith("CR-")).length;
      const sVocs = vocs.filter(v => v.system === sys);
      const sDefs = testDefs.filter(v => v.system === sys);   // 결함 = 테스트 결함 목록만
      const sDefsOpen = sDefs.filter(v => !Metrics.defectDone(v)).length;
      const sVocsDone = sVocs.filter(v => v.status === "완료").length;
      const status = (rate < 90 || delayed.length >= 2) ? "지연" : (delayed.length >= 1 || sDefsOpen >= 1) ? "주의" : "정상";
      return {
        code: sys, domain: meta.domain || "-", weight: parseFloat(meta.weight) || Math.round(100 / Math.max(1, order.length)),
        pm: meta.pm || (lv1 && lv1.owner) || "-", desc: meta.desc || "",
        pProg, aProg, rate, delayed, reqs: sReqs, reqsDone: sReqsDone, reqsProg: sReqsProg, crCnt: sCR,
        vocs: sVocs, vocsDone: sVocsDone, defs: sDefs, defsOpen: sDefsOpen, status
      };
    });

    const wSum = subStats.reduce((s, x) => s + x.weight, 0) || 100;
    const totalPlan = Math.round(subStats.reduce((s, x) => s + x.pProg * x.weight, 0) / wSum);
    const totalAct = Math.round(subStats.reduce((s, x) => s + x.aProg * x.weight, 0) / wSum);
    const totalRate = totalPlan > 0 ? Math.round((totalAct / totalPlan) * 1000) / 10 : 100;
    const allDelayed = subStats.flatMap(s => s.delayed);
    const allDefsOpen = testDefs.filter(v => !Metrics.defectDone(v));

    return {
      projName, fileCode, refDate, startDate, endDate, order, subs, subStats, wbs, reqs, vocs, mtgs, milestones,
      totalPlan, totalAct, totalRate, allDelayed, allDefsOpen,
      totalTasks: wbs.length,
      doneTasks: wbs.filter(t => t.status === "완료").length,
      progTasks: wbs.filter(t => t.status === "진행중").length
    };
  },

  build(typeId = "midterm", themeId = "exec_red", opts) {
    const c = this.collect();
    const T_INFO = this.typeInfo(typeId);
    const O = opts || this.options(typeId);
    const TH = this.themeInfo(themeId);
    const P = TH.pal;
    const lv2Pal = TH.lv2Pal;
    const W = 13.333, Hh = 7.5;
    const docNo = `${c.fileCode}_${T_INFO.name}_${c.refDate.replace(/-/g, "")}`;

    const CLR = {
      WHITE: "FFFFFF", INK: "191D24", BODY: "2D3748", SUB: "52525B", MUTE: "71717A",
      DIV_L: P.divL, DIV_R: P.divR, REF: P.refCol,
      RED: "DC2626", RED_BG: "FEF2F2", ORG: "EA580C", ORG_BG: "FFF7ED",
      OK_FG: "15803D", OK_BG: "F0FDF4", BLUE: "1E40AF",
      BG_TH: "F3F4F6", BG_SUB: "F8FAFC", LINE: "E2E8F0", LINE_D: "CBD5E1",
      MAN_BG: "FFFBEB", MAN_BD: "D97706", MAN_FG: "92400E"
    };

    const R = (x, y, w, h, fill, o = {}) => Object.assign({ t: "rect", x, y, w, h, fill }, o);
    const T = (x, y, w, h, paras, o = {}) => Object.assign({ t: "text", x, y, w, h, paras }, o);
    const p = (text, size, o = {}) => Object.assign({ text: String(text == null ? "" : text), size, color: CLR.BODY, bold: false, align: "l", bullet: false }, o);
    const linesP = (txt, size, o = {}) => String(txt || "").split("\n").map(ln => p(ln, size, o));
    const badge = (els, x, y, w, h, txt, bg, fg, sz = 7.5, line = null) => {
      els.push(R(x, y, w, h, bg, { shape: "round", pill: true, line, lineW: 0.7 }));
      els.push(T(x, y, w, h, [p(txt, sz, { bold: true, color: fg, align: "ctr" })], { anchor: "ctr", tight: true }));
    };
    const manualTag = (els, x, y, w = 1.12) => badge(els, x, y, w, 0.20, "✎ 직접 작성 필요", CLR.MAN_BG, CLR.MAN_FG, 6.8, CLR.MAN_BD);
    const secHead = (els, x, y, w, title, o = {}) => {
      els.push(R(x, y + 0.03, 0.05, 0.19, CLR.DIV_L));
      els.push(T(x + 0.09, y, w - (o.manual || o.badge ? 1.25 : 0.10), 0.25, [p(title, 9.8, { bold: true, color: CLR.INK })], { anchor: "ctr", tight: true }));
      if (o.manual) manualTag(els, x + w - 1.12, y + 0.025);
      else if (o.badge) badge(els, x + w - 1.15, y + 0.025, 1.15, 0.20, o.badge, CLR.BG_TH, CLR.SUB, 6.8, CLR.LINE_D);
    };
    // 장 번호(목차의 장.절)는 고른 구성에 따라 붙임 — 제목 앞의 예전 고정 번호는 지움. 쪽 번호는 다 만든 뒤 채움
    const cur = { prefix: "", multi: false, n: 0 };
    const head16 = (title, keyMsg, cont) => {
      if (!cont) {
        cur.n++;
        const num = cur.prefix ? (cur.multi ? `${cur.prefix}-${cur.n}` : cur.prefix) + " " : "";
        title = num + String(title).replace(/^\d+(-\d+)?\.\s*/, "");
      }
      const els = [
        R(0, 0, W, Hh, CLR.WHITE),
        R(0.35, 0.14, 0.055, 0.20, CLR.DIV_L),
        R(0.35, 0.34, 0.055, 0.15, CLR.DIV_R),
        T(0.48, 0.10, 9.6, 0.42, [p(title, 15.0, { bold: true, color: CLR.INK })], { anchor: "ctr", tight: true }),
        T(W - 1.50, 0.15, 1.15, 0.30, [p(`기준일 ${c.refDate}`, 7.8, { color: CLR.SUB, align: "r" })], { anchor: "ctr", tight: true }),
        R(0, 0.58, W * 0.68, 0.03, CLR.DIV_L),
        R(W * 0.68, 0.58, W * 0.32, 0.03, CLR.DIV_R),
        R(0.35, 0.68, W - 0.70, 0.34, CLR.BG_SUB, { line: CLR.LINE, lineW: 0.6 }),
        R(0.35, 0.68, 0.05, 0.34, CLR.INK),
        T(0.48, 0.68, W - 0.90, 0.34, [p(keyMsg, 8.6, { bold: true, color: CLR.INK })], { anchor: "ctr", tight: true }),
        R(0, Hh - 0.30, W * 0.68, 0.015, CLR.DIV_L),
        R(W * 0.68, Hh - 0.30, W * 0.32, 0.015, CLR.DIV_R),
        T(0.35, Hh - 0.27, 7.5, 0.24, [p(`${O.title}  |  고객사 제출용`, 7.4, { color: CLR.MUTE })], { anchor: "ctr", tight: true }),
        T(W - 3.20, Hh - 0.27, 2.85, 0.24, [p(`${docNo}   |   %%PG%%`, 7.4, { color: CLR.MUTE, align: "r" })], { anchor: "ctr", tight: true })
      ];
      badge(els, W - 2.38, 0.18, 0.82, 0.24, T_INFO.tag, themeId === "exec_red" ? CLR.RED_BG : CLR.BG_TH, CLR.DIV_L, 7.4, CLR.DIV_L);
      return Object.assign(els, { title, keyMsg });
    };

    // 표: 예전처럼 자리(h)를 다 채움 — 행마다 글자가 다 들어가는 높이를 재고, 남는 높이는 낮은 행부터 고르게 나눠 줌 (글자는 줄이거나 자르지 않음)
    //  글자가 많아 자리를 넘으면 넘는 행은 다음 장 (계속) 으로 — PowerPoint 가 행을 키워 아래 소제목 · 아래 선을 넘지 않게
    const TBL = { pad: 0.03, tight: true };
    const drawTable = (els, x, y, w, h, headers, rows, ratios, o = {}) => {
      const fz = o.size || 7.6, hsz = o.headSize || 8.0;
      const totR = ratios.reduce((a, b) => a + b, 0);
      const colW = ratios.map(r => w * r / totR);
      const head = { cells: headers.map(ht => ({ fill: CLR.INK, line: CLR.LINE_D, lineW: 0.4, paras: [p(ht, hsz, { bold: true, color: CLR.WHITE, align: "ctr" })] })) };
      const hh = o.fixHh || Math.max(ExecDeck.rowMin(hsz, TBL), Math.min(0.30, h / Math.max(2, rows.length + 1) * 1.15), ...head.cells.map((cl, ci) => ExecDeck.cellNeed(cl.paras, colW[ci], TBL)));
      head.h = hh;
      const minRh = ExecDeck.rowMin(fz, TBL);
      const all = rows.map((r, ri) => {
        const isTot = (ri === rows.length - 1 && String(r[0] || "").startsWith("합계"));
        const rowBg = isTot ? CLR.BG_TH : (ri % 2 === 1 ? CLR.BG_SUB : CLR.WHITE);
        const cells = r.map((val, ci) => {
          const txt = String(val == null ? "" : val);
          const isMan = txt.includes("[직접 작성");
          const al = (o.aligns && o.aligns[ci]) || "ctr";
          let fg = (isTot || ci === 0) ? CLR.INK : CLR.BODY;
          let bd = isTot || ci === 0 || isMan || (o.highlightCol === ci);
          if (isMan) fg = CLR.MAN_FG;
          else if (txt.length <= 18 && /지연|높음|치명|긴급/.test(txt)) { fg = CLR.RED; bd = true; }
          else if (txt.length <= 18 && /주의|보완/.test(txt)) { fg = CLR.ORG; bd = true; }
          else if (txt.length <= 18 && (txt === "정상" || txt === "완료" || o.highlightCol === ci && /100%|102%/.test(txt))) { fg = CLR.OK_FG; bd = true; }
          return { fill: isMan ? CLR.MAN_BG : rowBg, line: CLR.LINE, lineW: 0.4, paras: linesP(txt, fz, { bold: bd, color: fg, align: al }) };
        });
        return { h: Math.max(o.fixRh || minRh, ...cells.map((cl, ci) => ExecDeck.cellNeed(cl.paras, colW[ci], TBL))), cells };
      });
      // 남는 높이 나누기: 모든 행을 T 이상으로 (T 보다 높은 행은 그대로) — 합이 자리 높이가 되는 T
      const avail = h - hh, need = all.reduce((a, r) => a + r.h, 0);
      if (!o.fixRh && need < avail) {
        const hs = all.map(r => r.h).sort((a, b) => b - a);
        let T = avail / hs.length;
        for (let k = 0, rest = avail; k < hs.length; k++) {
          T = rest / (hs.length - k);
          if (hs[k] <= T) break;
          rest -= hs[k];
        }
        all.forEach(r => { r.h = Math.max(r.h, T); });
      }
      const fit = Math.max(1, ExecDeck.fitRows(y, hh, all, y + h));
      if (fit < rows.length) (els.cont || (els.cont = [])).push({ x, w, headers, rows: rows.slice(fit), ratios, o: Object.assign({}, o, { fixRh: minRh, fixHh: hh }) });
      const body = all.slice(0, fit);
      els.push(ExecDeck.table(x, y, colW, [head].concat(body), TBL));
      return y + hh + body.reduce((a, r) => a + r.h, 0);
    };
    // 넘긴 표 행 → 그 장 바로 뒤에 (계속) 장 (같은 제목 · 같은 x 자리, 위에서부터)
    const expandCont = from => {
      for (let i = from; i < slides.length; i++) {
        const src = slides[i].els;
        if (!src.cont || !src.cont.length) continue;
        const list = src.cont;
        src.cont = null;
        const els = head16(`${String(src.title).replace(/ \(계속\)$/, "")} (계속)`, src.keyMsg, true), yAt = {};
        list.forEach(t => { yAt[t.x] = drawTable(els, t.x, yAt[t.x] || 1.12, t.w, 7.0 - (yAt[t.x] || 1.12), t.headers, t.rows, t.ratios, t.o) + 0.14; });
        slides.splice(i + 1, 0, { name: `${slides[i].name} (계속)`, els });
      }
    };
    const t0 = new Date(c.startDate).getTime(), t1 = Math.max(t0 + 86400000 * 30, new Date(c.endDate).getTime());
    const axis = ExecDeck.timeAxis(t0, t1);
    const xOf = dt => {
      if (!dt) return 0;
      const tt = new Date(dt).getTime();
      return Math.max(0, Math.min(1, (tt - t0) / (t1 - t0)));
    };
    const fitPt = (txt, wIn, hIn, maxPt = 7.6, minPt = 5.4) => {
      const len = [...String(txt || "")].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2E80 ? 1 : 0.55), 0);
      for (let sz = maxPt; sz >= minPt; sz -= 0.4) {
        const cpl = Math.max(1, (wIn * 72 - 4) / (sz * 0.94));
        const rowsN = Math.ceil(len / cpl);
        if (rowsN * (sz * 1.28 / 72) <= hIn) return Math.round(sz * 10) / 10;
      }
      return minPt;
    };

    // 사다리꼴 로드맵 레인 (병행 트랙 자동 감지 시 중심축 아래 반전 사다리꼴 + 날짜 기준 맑은 강조)
    const drawTrapLane = (els, gx, ly, gw, lh, sys) => {
      const phases = c.wbs.filter(t => t && t.system === sys && t.level === 2 && t.pStart && t.pEnd);
      if (!phases.length) {
        els.push(T(gx + 0.2, ly + 0.2, gw - 0.4, lh - 0.4, [p("등록된 Lv2 단계 일정이 없습니다.", 7.8, { color: CLR.MUTE, align: "ctr" })], { anchor: "ctr" }));
        return;
      }
      const hasPar = phases.some((a, i) => phases.some((b, j) => j > i && a.pStart < b.pEnd && b.pStart < a.pEnd));
      const axisY = hasPar ? (ly + lh * 0.54) : (ly + lh - 0.09);
      let lastTopEnd = -1;
      phases.forEach((ph, idx) => {
        const x1 = gx + gw * xOf(ph.pStart), x2 = gx + gw * xOf(ph.pEnd);
        const bw = Math.max(0.46, x2 - x1 - 0.03);
        const below = hasPar && (x1 < lastTopEnd - 0.03);
        if (!below) lastTopEnd = x1 + bw;
        const ty = below ? axisY : (ly + 0.04);
        const th = below ? ((ly + lh - 0.04) - axisY) : (axisY - (ly + 0.04));
        const st = lv2Pal[idx % lv2Pal.length];
        const active = (ph.pStart <= c.refDate && ph.pEnd >= c.refDate);
        const bg = active ? st.actBg : st.bg, bd = active ? st.actBd : st.bd, fg = active ? st.actFg : st.fg;
        els.push(R(x1 + 0.015, ty, bw, th, bg, { shape: "trapezoid", adj: bw < 0.8 ? 10500 : 8000, flipV: below, line: bd, lineW: active ? 1.6 : 0.9 }));
        const pa = Math.round(parseFloat(ph.aProg) || 0), pp = Math.round(parseFloat(ph.pProg) || 0);
        if (hasPar) {
          const txt = `${ph.name} (${pa}%/${pp}%)`;
          els.push(T(x1 + 0.12, ty + 0.02, Math.max(0.24, bw - 0.24), th - 0.04, [p(txt, fitPt(txt, bw - 0.24, th - 0.04, 7.2, 5.2), { bold: true, color: fg, align: "ctr" })], { anchor: "ctr", tight: true }));
        } else {
          const ttlH = 0.22;
          els.push(T(x1 + 0.08, ty + 0.02, Math.max(0.24, bw - 0.16), ttlH, [p(ph.name, fitPt(ph.name, bw - 0.16, ttlH, 7.6, 5.2), { bold: true, color: fg, align: "ctr" })], { anchor: "ctr", tight: true }));
          const subs3 = c.wbs.filter(t => t && t.system === sys && t.level === 3 && String(t.id || "").startsWith(ph.id + "."));
          const subTxt = subs3.length ? `${subs3.slice(0, 2).map(s => s.name).join(" · ")}\n실적 ${pa}% / 계획 ${pp}%` : `실적 ${pa}% / 계획 ${pp}%`;
          if (th - ttlH > 0.26 && bw > 0.56) {
            els.push(R(x1 + 0.10, ty + ttlH + 0.02, bw - 0.20, th - ttlH - 0.06, CLR.WHITE, { line: st.bd, lineW: 0.6 }));
            els.push(T(x1 + 0.11, ty + ttlH + 0.02, bw - 0.22, th - ttlH - 0.06, linesP(subTxt, fitPt(subTxt, bw - 0.22, th - ttlH - 0.06, 6.9, 5.0), { color: CLR.BODY, align: "ctr" }), { anchor: "ctr", tight: true }));
          }
        }
      });
      els.push(R(gx + 0.04, axisY - 0.008, gw - 0.08, 0.016, CLR.LINE_D));   // 기간선은 단계 도형 위에 (도형이 선을 가리지 않게)
    };

    const slides = [];

    // -------------------------------------------------------------------------
    // SLIDE 1: 표지
    // -------------------------------------------------------------------------
    {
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
    }

    // 장 만들기: 아래 B.* (기존 장) + MilestoneDeck.EXTRA (milestone-sections.js) — 고른 구성 · 순서는 OUTLINE
    const B = {};

    // -------------------------------------------------------------------------
    // SLIDE 2: 사업 개요 · 거버넌스 · 추진체계
    // -------------------------------------------------------------------------
    B.overview = () => {
      const km = typeId === "kickoff" ? `${c.projName} 공식 착수 — ${c.order.length}개 서브시스템별 고객-수행 전담 R&R 및 거버넌스 체계 수립`
        : typeId === "completion" ? `${c.projName} 최종 사업 성과 총괄 및 운영 조직 전환·거버넌스 종결 매핑`
        : `${c.projName} 12개월 통합 추진 — ${c.order.length}개 서브시스템별 고객-수행 전담 R&R 및 보고 체계 운영 중`;
      const els = head16("1. 사업 개요 · 거버넌스 및 추진체계", km);
      secHead(els, 0.35, 1.12, 6.15, "사업 개요 및 계약·매출·예산 현황", { manual: true });
      drawTable(els, 0.35, 1.40, 6.15, 2.45, ["구분", "주요 내용"], [
        ["사업명", c.projName],
        ["추진 배경/목적", "[직접 작성 필요: 사업 추진 배경 및 핵심 목표 기재]"],
        ["사업 기간", `${c.startDate} ~ ${c.endDate} (기준일: ${c.refDate})`],
        ["사업 범위", c.subStats.map(s => `${s.code}(${s.weight}%)`).join(" · ") || "-"],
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
        c.subStats.slice(0, 7).map(s => [s.code, `${s.weight}%`, `[직접 작성: ${s.domain} 담당]`, s.pm, s.desc || `${s.domain} 영역 구축`]),
        [0.85, 0.55, 1.45, 1.10, 2.31], { aligns: ["ctr", "ctr", "l", "ctr", "l"], size: 7.4 });

      secHead(els, 6.72, 5.18, 6.26, `${T_INFO.tag} 시점 거버넌스 핵심 안건`, { manual: true });
      els.push(R(6.72, 5.46, 6.26, 1.55, CLR.MAN_BG, { line: CLR.MAN_BD, lineW: 0.8 }));
      els.push(T(6.84, 5.52, 6.02, 1.42, linesP(
        "• [직접 작성 필요] 범위 변경(CR) 및 계약/예산 관련 경영진 승인 안건 기재\n" +
        "• [직접 작성 필요] 투입 인력·조직 변경 사항 및 고객사 현업 전담자(Key-User) 확정 요청\n" +
        "• [직접 작성 필요] 차기 마일스톤 관문 통과 기준 및 의사결정 일정 합의 사항", 7.8, { color: CLR.MAN_FG }), { tight: true }));
      slides.push({ name: "사업개요·거버넌스", els });
    };

    // -------------------------------------------------------------------------
    // SLIDE 3: As-Is vs To-Be 핵심 변화 비교 (착수/중간/완료 전 단계 유지)
    // -------------------------------------------------------------------------
    B.asis = () => {
      const stageCol = typeId === "kickoff" ? "착수 목표 검증 기준" : typeId === "completion" ? "최종 개선 성과 (검증 결과)" : "중간 반영 현황 (설계·구현)";
      const km = typeId === "kickoff" ? "전사 영역별 현행 문제점(As-Is)을 진단하고 목표 모델(To-Be) 및 핵심 개선 KPI 기준을 정의함"
        : typeId === "completion" ? "As-Is 대비 To-Be 목표 모델 최종 구현 및 정량·정성 개선 성과 검증 완료"
        : "전사 영역별 목표 모델(To-Be) 설계·구현 반영 현황 및 현장 협의 Gap을 중간 점검함";
      const els = head16(`2. As-Is vs To-Be 핵심 변화 비교 (${T_INFO.tag})`, km);
      secHead(els, 0.35, 1.12, W - 0.70, "서브시스템별 As-Is(현행) vs To-Be(목표) 비교 매트릭스", { manual: true });
      const rows3 = c.subStats.slice(0, 5).map(s => [
        `${s.code}\n(${s.domain})`,
        `[직접 작성: ${s.code} 현행 업무·시스템 Pain Point 기재]`,
        s.desc ? `${s.desc}\n[직접 작성: 목표 개선 효과 보완]` : `[직접 작성: ${s.code} 목표 모델(To-Be) 기재]`,
        `• 공정 실적 ${s.aProg}% (계획 ${s.pProg}%, 달성 ${s.rate}%)\n• 요건 완료 ${s.reqsDone} / 진행 ${s.reqsProg} / 전체 ${s.reqs.length}건`,
        `[직접 작성: ${s.code} 현장 협의 Gap · 의사결정 사항]`
      ]);
      drawTable(els, 0.35, 1.40, W - 0.70, 3.85, ["영역", "As-Is (현행 문제점)", "To-Be (목표 변화 모습)", stageCol, "협의 Gap / 검증 의견"],
        rows3, [0.95, 2.75, 3.05, 2.85, 3.03], { aligns: ["ctr", "l", "l", "l", "l"], size: 7.4 });

      secHead(els, 0.35, 5.38, W - 0.70, `핵심 정량 개선 목표(KPI) ${T_INFO.tag} 기준`, { manual: true });
      c.subStats.slice(0, 3).forEach((s, i) => {
        const kx = 0.35 + i * 4.25;
        els.push(R(kx, 5.66, 4.12, 1.36, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
        els.push(R(kx, 5.66, 4.12, 0.04, i === 0 ? CLR.DIV_L : (i === 1 ? CLR.DIV_R : CLR.INK)));
        els.push(T(kx + 0.12, 5.74, 3.88, 0.24, [p(`${s.code} 핵심 개선 지표 (${s.domain})`, 8.6, { bold: true, color: CLR.INK })], { tight: true }));
        els.push(T(kx + 0.12, 6.00, 3.88, 0.32, [p("[직접 작성: As-Is 수치 → To-Be 목표 수치]", 8.0, { bold: true, color: CLR.MAN_FG })], { tight: true }));
        els.push(T(kx + 0.12, 6.34, 3.88, 0.62, [p(`현재 진척 ${s.aProg}% / 계획 ${s.pProg}% · 요건 ${s.reqs.length}건 관리 중`, 7.4, { color: CLR.SUB })], { tight: true }));
      });
      slides.push({ name: "As-Is vs To-Be", els });
    };

    // -------------------------------------------------------------------------
    // SLIDE 4: 종합 현황 대시보드 (Executive Summary)
    // -------------------------------------------------------------------------
    B.dashboard = () => {
      const km = `기준일(${c.refDate}) 전체 공정 실적 ${c.totalAct}%(계획 ${c.totalPlan}%, 달성률 ${c.totalRate}%) · 지연 과업 ${c.allDelayed.length}건 · 미결 결함 ${c.allDefsOpen.length}건`;
      const els = head16("3. 종합 현황 대시보드 (Executive Summary)", km);
      const kpis = [
        ["전체 계획 진척률", `${c.totalPlan}%`, `기준일 ${c.refDate}`, CLR.INK],
        ["전체 실적 진척률", `${c.totalAct}%`, `완료 ${c.doneTasks} / 진행 ${c.progTasks} / 총 ${c.totalTasks}`, CLR.BLUE],
        ["계획 대비 달성률", `${c.totalRate}%`, c.totalRate >= 90 ? "정상 기준(90%↑) 충족" : "만회 대책 필요", c.totalRate >= 90 ? CLR.OK_FG : CLR.RED],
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
        els.push(T(0.38, yy - 0.09, 0.30, 0.18, [p(`${v}%`, 6.8, { color: CLR.MUTE, align: "r" })], { anchor: "ctr", tight: true }));
      });
      // 실제 WBS 로 계산한 월말 계획 · 실적 (대시보드 S-커브와 같은 계산), 눈금 = 프로젝트 실제 기간
      const ends = [c.startDate];
      for (let d = new Date(c.startDate.slice(0, 7) + "-01T00:00:00Z"); ; ) {
        d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
        const last = new Date(d.getTime() - 86400000).toISOString().slice(0, 10);
        if (last >= c.endDate) { ends.push(c.endDate); break; }
        ends.push(last);
      }
      const pts = WbsWeight.curve(ends, c.refDate);
      const planPts = pts.map(v => [xOf(v.date), 1 - v.plan / 100]);
      const actPts = pts.filter(v => v.actual !== null).map(v => [xOf(v.date), 1 - Math.min(100, v.actual) / 100]);
      if (c.refDate > c.startDate && c.refDate < c.endDate) actPts.push([xOf(c.refDate), 1 - Math.min(100, c.totalAct) / 100]);
      axis.cells.forEach(c2 => { if (c2.label) els.push(T(gx + gw * c2.x0, gy + gh + 0.04, gw * (c2.x1 - c2.x0), 0.18, [p(c2.label, 6.8, { color: CLR.SUB, align: "ctr" })], { anchor: "ctr", tight: true })); });
      els.push({ t: "poly", x: gx, y: gy, w: gw, h: gh, pts: planPts, color: "94A3B8", width: 1.8 });
      if (actPts.length >= 2) els.push({ t: "poly", x: gx, y: gy, w: gw, h: gh, pts: actPts, color: CLR.DIV_L, width: 2.5 });
      els.push(T(gx, gy + gh + 0.22, gw, 0.18, [p(`─ 계획 공정률    ─ 실적 공정률 (기준일 ${c.totalAct}%)`, 7.0, { color: CLR.SUB, align: "ctr" })], { anchor: "ctr", tight: true }));

      // Right: Subsystem Integrated Matrix
      secHead(els, 6.40, 2.16, 6.58, "서브시스템별 진척 · 요구사항 · VOC · 결함 통합 현황", { badge: "전체 자동 집계" });
      const matRows = c.subStats.slice(0, 6).map(s => [
        `${s.code} (${s.domain})`, `${s.weight}%`, `${s.pProg}%`, `${s.aProg}%`, `${s.rate}%`, `${s.delayed.length}건`,
        `${s.reqsDone}/${s.reqs.length}${s.crCnt ? `+CR${s.crCnt}` : ""}`, `VOC${s.vocs.length}/결${s.defsOpen}`, s.status
      ]);
      matRows.push(["합계 / 전체", "100%", `${c.totalPlan}%`, `${c.totalAct}%`, `${c.totalRate}%`, `${c.allDelayed.length}건`,
        `${c.reqs.filter(r => r.status === "완료").length}/${c.reqs.length}`, `VOC${c.vocs.length}/결${c.allDefsOpen.length}`, c.totalRate >= 90 ? "정상" : "주의"]);
      drawTable(els, 6.40, 2.44, 6.58, 3.32, ["서브시스템", "가중치", "계획", "실적", "달성률", "지연", "요건(완/전)", "VOC/결함", "상태"],
        matRows, [1.20, 0.55, 0.52, 0.52, 0.64, 0.52, 0.90, 1.05, 0.68], { size: 7.4, highlightCol: 8 });

      secHead(els, 0.35, 5.88, W - 0.70, "PMO 종합 평가 및 경영진 핵심 보고 사항", { manual: true });
      els.push(R(0.35, 6.16, W - 0.70, 0.86, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
      els.push(T(0.47, 6.20, W - 0.94, 0.78, linesP(
        `• [자동 요약] 기준일(${c.refDate}) 기준 전체 계획 ${c.totalPlan}% 대비 실적 ${c.totalAct}%(달성률 ${c.totalRate}%), 지연 과업 ${c.allDelayed.length}건 관리 중.\n` +
        `• [집중 관리] 지연/주의 서브시스템: ${c.subStats.filter(s => s.status !== "정상").map(s => `${s.code}(${s.rate}%, 지연 ${s.delayed.length}건)`).join(" · ") || "없음(전 파트 정상)"}.\n` +
        "• [직접 작성 필요] 경영진 핵심 보고 코멘트 및 의사결정 요청 요약 기재", 7.7, { color: CLR.BODY }), { tight: true }));
      slides.push({ name: "종합 대시보드", els });
    };

    // -------------------------------------------------------------------------
    // SLIDE 5: 마스터 로드맵 및 주요 마일스톤
    // -------------------------------------------------------------------------
    B.roadmap = () => {
      const els = head16("4. 마스터 로드맵 및 주요 마일스톤",
        `전체 ${c.subStats.length}개 서브시스템 WBS 마스터 일정 — 기준일(${c.refDate}) 진행 단계 맑은 강조 및 병행 트랙 반전 사다리꼴 적용`);
      const lx = 0.35, lw = 1.30, gx = lx + lw + 0.08, gw = 9.75, rx = gx + gw + 0.10, rw = W - rx - 0.35;
      // 눈금 = 프로젝트 실제 기간 (막대와 같은 비율)
      axis.groups.forEach(g => badge(els, gx + gw * g.x0, 1.12, Math.max(0.01, gw * (g.x1 - g.x0) - 0.04), 0.24, g.label, CLR.BG_TH, CLR.INK, 7.6, CLR.LINE_D));
      axis.cells.forEach(c2 => { if (c2.label) els.push(T(gx + gw * c2.x0, 1.38, gw * (c2.x1 - c2.x0), 0.20, [p(c2.label, 7.1, { color: CLR.SUB, align: "ctr" })], { anchor: "ctr", tight: true })); });
      els.push(R(gx, 1.59, gw, 0.015, CLR.LINE_D));
      els.push(T(rx, 1.34, rw, 0.24, [p("진척 · 상태", 7.6, { bold: true, color: CLR.SUB, align: "ctr" })], { anchor: "ctr", tight: true }));

      // Milestones bar (non-overlapping smart placement)
      els.push(R(lx, 1.65, W - 0.70, 0.44, CLR.BG_SUB, { line: CLR.LINE, lineW: 0.6 }));
      els.push(R(lx, 1.65, 0.05, 0.44, CLR.DIV_L));
      els.push(T(lx + 0.08, 1.65, lw - 0.10, 0.44, [p("주요 마일스톤", 8.0, { bold: true, color: CLR.INK, align: "ctr" })], { anchor: "ctr", tight: true }));
      const rowSpans = [[], []];
      const overlaps = (row, a, b) => rowSpans[row].some(([s, e]) => a < e + 0.05 && b + 0.05 > s);
      c.milestones.slice(0, 6).forEach(ms => {
        const mx = gx + gw * xOf(ms.date), past = ms.date && ms.date <= c.refDate;
        const lbl = `${String(ms.date || "").slice(5)} ${ms.name}`;
        const lblW = Math.min(1.42, Math.max(0.95, lbl.length * 0.082));
        const canRight = (mx + 0.08 + lblW) <= (gx + gw);
        const cands = [
          ...(canRight ? [[0, false], [1, false]] : []),
          [0, true], [1, true]
        ];
        let chosen = [0, !canRight];
        for (const [r, pl] of cands) {
          const txTry = pl ? Math.max(gx + 0.02, mx - 0.08 - lblW) : (mx + 0.08);
          const spS = Math.min(mx - 0.05, txTry), spE = Math.max(mx + 0.05, txTry + lblW);
          if (!overlaps(r, spS, spE)) { chosen = [r, pl]; break; }
        }
        const [rrow, placeLeft] = chosen;
        const tx = placeLeft ? Math.max(gx + 0.02, mx - 0.08 - lblW) : (mx + 0.08);
        rowSpans[rrow].push([Math.min(mx - 0.05, tx), Math.max(mx + 0.05, tx + lblW)]);
        const ry = rrow === 0 ? 1.70 : 1.89;
        els.push(R(mx - 0.045, ry + 0.04, 0.09, 0.09, past ? "94A3B8" : CLR.DIV_L, { shape: "diamond" }));
        els.push(T(tx, ry - 0.01, lblW, 0.19, [p(lbl, fitPt(lbl, lblW, 0.19, 7.0, 5.4), { bold: !past, color: past ? CLR.SUB : CLR.INK, align: placeLeft ? "r" : "l" })], { anchor: "ctr", tight: true }));
      });

      const showSubs = c.subStats.slice(0, 5);
      const laneH = Math.min(1.00, 4.18 / Math.max(1, showSubs.length));
      showSubs.forEach((s, idx) => {
        const ly = 2.16 + idx * (laneH + 0.07);
        els.push(R(lx, ly, lw + 0.08 + gw, laneH, CLR.WHITE, { line: CLR.LINE, lineW: 0.7 }));
        els.push(R(lx, ly, 0.05, laneH, CLR.DIV_R));
        els.push(T(lx + 0.10, ly + 0.08, lw - 0.14, 0.28, [p(s.code, 10.0, { bold: true, color: CLR.INK })], { tight: true }));
        els.push(T(lx + 0.10, ly + 0.38, lw - 0.14, laneH - 0.42, linesP(`${s.domain}\n${s.pm}`, 7.1, { color: CLR.SUB }), { tight: true }));
        axis.cells.slice(1).forEach(c2 => els.push(R(gx + gw * c2.x0, ly + 0.04, 0.008, laneH - 0.08, CLR.BG_TH)));
        drawTrapLane(els, gx, ly, gw, laneH, s.code);
        els.push(R(rx, ly, rw, laneH, CLR.WHITE, { line: CLR.LINE, lineW: 0.7 }));
        const stBg = s.status === "지연" ? CLR.RED_BG : s.status === "주의" ? CLR.ORG_BG : CLR.OK_BG;
        const stFg = s.status === "지연" ? CLR.RED : s.status === "주의" ? CLR.ORG : CLR.OK_FG;
        badge(els, rx + 0.08, ly + 0.16, rw - 0.16, 0.26, `${s.status} · ${s.rate}%`, stBg, stFg, 7.6);
        els.push(T(rx + 0.04, ly + 0.48, rw - 0.08, 0.38, [p(`실적 ${s.aProg}% / 계획 ${s.pProg}%`, 7.1, { color: CLR.SUB, align: "ctr" })], { anchor: "ctr", tight: true }));
      });
      const refX = gx + gw * xOf(c.refDate);
      const totalLaneH = showSubs.length * (laneH + 0.07) + 0.50;
      els.push(R(refX, 1.62, 0.022, totalLaneH, CLR.REF));
      badge(els, refX - 0.52, 1.62 + totalLaneH + 0.02, 1.04, 0.23, `기준일 ${c.refDate.slice(5)}`, CLR.REF, CLR.WHITE, 7.3);
      lv2Pal.forEach((st, i) => {
        const bx = 0.35 + i * 1.08;
        els.push(R(bx, 6.82, 0.15, 0.12, st.bg, { line: st.bd, lineW: 0.8 }));
        els.push(T(bx + 0.19, 6.79, 0.82, 0.18, [p(`Lv2 ${i + 1}단계`, 7.0, { color: CLR.SUB })], { anchor: "ctr", tight: true }));
      });
      els.push(T(5.90, 6.79, 5.2, 0.18, [p("※ 기준일 진행 단계는 맑은 채도 1톤 강조 + 1.6pt 테두리 적용", 7.0, { color: CLR.MUTE })], { anchor: "ctr", tight: true }));
      slides.push({ name: "마스터 로드맵", els });
    };

    // -------------------------------------------------------------------------
    // SLIDE 6: 전사 요구사항 · VOC · 품질(결함) 현황
    // -------------------------------------------------------------------------
    B.reqvoc = () => {
      const km = `요구사항 ${c.reqs.length}건(완료 ${c.reqs.filter(r => r.status === "완료").length}, 진행 ${c.reqs.filter(r => r.status === "진행").length}) · 현업 VOC ${c.vocs.length}건 · 미결 결함 ${c.allDefsOpen.length}건 관리 현황`;
      const els = head16("5. 전사 요구사항 · 현업 VOC · 품질(결함) 현황", km);
      secHead(els, 0.35, 1.12, 6.15, "서브시스템별 요구사항 및 변경(CR) 현황", { badge: "요구사항 자동" });
      const rRows = c.subStats.slice(0, 6).map(s => [
        s.code, String(s.reqs.length), String(s.reqsDone), String(s.reqsProg),
        String(Math.max(0, s.reqs.length - s.reqsDone - s.reqsProg)), String(s.crCnt),
        s.reqs.slice(0, 2).map(r => r.name).join(" / ") || "-"
      ]);
      rRows.push(["합계", String(c.reqs.length), String(c.reqs.filter(r => r.status === "완료").length), String(c.reqs.filter(r => r.status === "진행").length),
        String(c.reqs.filter(r => r.status !== "완료" && r.status !== "진행").length), String(c.subStats.reduce((a, b) => a + b.crCnt, 0)), "삭제·중복 항목 제외 기준"]);
      drawTable(els, 0.35, 1.40, 6.15, 2.35, ["파트", "전체", "완료", "진행", "대기/보류", "CR", "주요 요구사항"],
        rRows, [0.75, 0.45, 0.45, 0.45, 0.68, 0.42, 2.95], { aligns: ["ctr", "ctr", "ctr", "ctr", "ctr", "ctr", "l"], size: 7.4 });

      // Visual horizontal progress bars for Req/VOC
      secHead(els, 0.35, 3.88, 6.15, "서브시스템별 요구사항 착수·완료율 및 VOC 처리 현황", { badge: "자동 시각화" });
      els.push(R(0.35, 4.16, 6.15, 2.86, CLR.WHITE, { line: CLR.LINE, lineW: 0.7 }));
      c.subStats.slice(0, 5).forEach((s, i) => {
        const by = 4.30 + i * 0.52;
        const reqPct = s.reqs.length ? Math.round(((s.reqsDone + s.reqsProg) / s.reqs.length) * 100) : 0;
        const vocPct = s.vocs.length ? Math.round((s.vocsDone / s.vocs.length) * 100) : 100;
        els.push(T(0.48, by, 0.78, 0.38, [p(s.code, 8.2, { bold: true, color: CLR.INK })], { anchor: "ctr", tight: true }));
        els.push(R(1.32, by + 0.04, 3.60, 0.13, CLR.BG_TH, { shape: "round" }));
        if (reqPct > 0) els.push(R(1.32, by + 0.04, Math.max(0.08, 3.60 * reqPct / 100), 0.13, CLR.INK, { shape: "round" }));
        els.push(T(5.00, by, 1.40, 0.18, [p(`요건 착수 ${reqPct}%`, 6.8, { color: CLR.INK })], { anchor: "ctr", tight: true }));
        els.push(R(1.32, by + 0.22, 3.60, 0.13, CLR.BG_TH, { shape: "round" }));
        if (vocPct > 0) els.push(R(1.32, by + 0.22, Math.max(0.08, 3.60 * vocPct / 100), 0.13, CLR.DIV_R, { shape: "round" }));
        els.push(T(5.00, by + 0.19, 1.40, 0.18, [p(`VOC 완료 ${vocPct}%`, 6.8, { color: CLR.SUB })], { anchor: "ctr", tight: true }));
      });

      secHead(els, 6.72, 1.12, 6.26, "주요 현업 VOC · 결함 · 이슈 조치 현황", { badge: "VOC/결함 자동" });
      const topVocs = c.vocs.slice().sort((a, b) => ((a.status === "완료") - (b.status === "완료")) || ((Metrics.judgeOf(b) === "오류") - (Metrics.judgeOf(a) === "오류"))).slice(0, 8);
      const vRows = topVocs.length ? topVocs.map(v => [
        v.id || "-", v.system || "-", Metrics.judgeOf(v) === "오류" ? `오류(${v.severity || "보통"})` : (Metrics.judgeOf(v)),
        String(v.title || ""), v.status || "-", String(v.targetDate || "-").slice(5), String(v.action || "-")
      ]) : [["-", "-", "-", "등록된 VOC/결함 항목 없음", "정상", "-", "-"]];
      drawTable(els, 6.72, 1.40, 6.26, 4.30, ["ID", "파트", "유형", "요청 · 결함 내용", "상태", "목표", "조치 현황"],
        vRows, [0.85, 0.50, 0.78, 1.68, 0.50, 0.55, 1.40], { aligns: ["ctr", "ctr", "ctr", "l", "ctr", "ctr", "l"], size: 7.1, highlightCol: 4 });

      secHead(els, 6.72, 5.82, 6.26, "품질 검증 및 테스트 완료 기준", { manual: true });
      els.push(R(6.72, 6.10, 6.26, 0.92, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
      els.push(T(6.84, 6.14, 6.02, 0.84, linesP(
        "• 통합테스트 및 사용자 인수테스트(UAT) 전 치명/높음 등급 결함 조치율 100% 달성 기준 적용\n" +
        "• [직접 작성 필요] 성능·보안·데이터 정합성 검증 목표치 및 고객사 품질팀 검수 기준 기재", 7.6, { color: CLR.BODY }), { tight: true }));
      slides.push({ name: "요구사항·VOC·결함", els });
    };

    // -------------------------------------------------------------------------
    // SLIDE 7: 지연 · 핵심 이슈 · 리스크 및 만회 대책
    // -------------------------------------------------------------------------
    B.risk = () => {
      const km = c.allDelayed.length ? `핵심 지연 과업 ${c.allDelayed.length}건 식별 — 원인 분석 및 단기 만회 대책 수립 완료, 경영진 의사결정 안건 병행 보고`
        : "현재 기준일 대비 지연 과업 0건 — 하반기 주요 리스크 사전 예방 및 경영진 의사결정 안건 중심 관리";
      const els = head16("6. 지연 과업 · 핵심 리스크 및 만회 대책", km);
      secHead(els, 0.35, 1.12, W - 0.70, "핵심 지연 과업 상세 및 만회 대책 (WBS 자동 집계)", { badge: "지연 과업 자동" });
      const dRows = c.allDelayed.length ? c.allDelayed.slice(0, 6).map(t => [
        t.id || "-", t.system || "-", t.name || "-", `${Math.round(parseFloat(t.pProg) || 0)}% / ${Math.round(parseFloat(t.aProg) || 0)}%`,
        "[직접 작성: 지연 원인 요약]", "[직접 작성: 만회 대책 및 인력/일정 조치]", t.pEnd || "-", t.owner || "-"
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
    };

    // -------------------------------------------------------------------------
    // SLIDE 8: 운영 · 안정화 · 변화관리(CM) 계획 (단계별 맞춤)
    // -------------------------------------------------------------------------
    B.ops = () => {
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
    };

    // -------------------------------------------------------------------------
    // SLIDES 9 .. 9+N-1: 서브시스템별 상세 현황 (담당자별 1장)
    // -------------------------------------------------------------------------
    B.subsys = () => c.subStats.forEach((s, sIdx) => {
      const km = `계획 ${s.pProg}% 대비 실적 ${s.aProg}%(달성률 ${s.rate}%, ${s.status}) · 지연 ${s.delayed.length}건 · 요건 ${s.reqsDone}/${s.reqs.length}건 · 미결 결함 ${s.defsOpen}건`;
      const els = head16(`8-${sIdx + 1}. 서브시스템 상세 현황 — ${s.code} (${s.domain})`, km);

      // Top owner strip + 4 KPIs
      els.push(R(0.35, 1.10, 5.45, 0.62, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
      els.push(T(0.45, 1.13, 5.25, 0.26, [p(`고객사 담당: [직접 작성 필요: ${s.domain} 담당자]`, 7.9, { bold: true, color: CLR.MAN_FG })], { anchor: "ctr", tight: true }));
      els.push(T(0.45, 1.40, 5.25, 0.26, [p(`수행사 담당: ${s.pm}  |  도메인: ${s.domain} (가중치 ${s.weight}%)`, 7.9, { color: CLR.INK })], { anchor: "ctr", tight: true }));
      const sKpis = [
        ["계획 / 실적", `${s.pProg}% / ${s.aProg}%`, CLR.INK],
        ["달성률 / 상태", `${s.rate}% (${s.status})`, s.status === "지연" ? CLR.RED : s.status === "주의" ? CLR.ORG : CLR.OK_FG],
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
        `• 현재 실적: 공정 ${s.aProg}% / 요건 ${s.reqsDone}건 완료 · ${s.reqsProg}건 진행 중`, 7.8, { color: CLR.BODY }), { tight: true }));

      secHead(els, 0.35, 5.42, 6.10, `${s.code} 운영 이관 · 안정화 · 변화관리 체크포인트`, { manual: true });
      els.push(R(0.35, 5.70, 6.10, 1.32, CLR.MAN_BG, { line: CLR.MAN_BD, lineW: 0.8 }));
      els.push(T(0.47, 5.76, 5.86, 1.20, linesP(
        `• [직접 작성 필요] ${s.code} 현업 교육·UAT 대상자 및 운영 담당자 이관 일정 기재\n` +
        `• [직접 작성 필요] 오픈 전 데이터 정제/전환 및 안정화 기간 집중 점검 항목 기재`, 7.7, { color: CLR.MAN_FG }), { tight: true }));

      // Bottom Right: Delays / VOC / Defects & Next Plan
      secHead(els, 6.68, 3.54, 6.30, `${s.code} 주요 지연 · 이슈 · VOC 및 조치 계획`, { badge: "자동 집계" });
      const issRows = [];
      s.delayed.slice(0, 2).forEach(t => issRows.push([`지연 ${t.id}`, t.name, `실적 ${Math.round(parseFloat(t.aProg) || 0)}% · 만회 조치 중`]));
      s.vocs.filter(v => v.status !== "완료").slice(0, 3 - issRows.length).forEach(v => issRows.push([v.id || "VOC", v.title || "-", v.action || v.status || "-"]));
      if (!issRows.length) issRows.push(["정상", "현재 미결 지연·이슈 없음", "계획 일정 정상 추진 중"]);
      drawTable(els, 6.68, 3.82, 6.30, 2.15, ["구분 / ID", "핵심 이슈 · 지연 내용", "조치 계획 / 상태"],
        issRows, [1.35, 2.95, 2.00], { aligns: ["ctr", "l", "l"], size: 7.4, highlightCol: 0 });

      secHead(els, 6.68, 6.08, 6.30, "차기 핵심 추진 계획", { badge: "WBS 자동" });
      const upTasks = c.wbs.filter(t => t.system === s.code && t.isLeaf && t.status !== "완료").slice(0, 3);
      const nextStr = upTasks.length ? upTasks.map(t => `• ${t.name} (${String(t.pEnd || "").slice(5)} 목표, ${Math.round(parseFloat(t.aProg) || 0)}%)`).join("\n") : "• 잔여 과업 완료 및 운영 이관 점검";
      els.push(R(6.68, 6.36, 6.30, 0.66, CLR.BG_SUB, { line: CLR.LINE_D, lineW: 0.7 }));
      els.push(T(6.78, 6.39, 6.10, 0.60, linesP(nextStr, 7.3, { color: CLR.BODY }), { tight: true }));

      slides.push({ name: `상세-${s.code}`, els });
    });

    // -------------------------------------------------------------------------
    // LAST SLIDE: 향후 추진 일정 및 고객사 협조 요청사항
    // -------------------------------------------------------------------------
    B.next = () => {
      const km = typeId === "completion" ? "시스템 오픈 후 집중 안정화(1~3개월) 및 운영팀 완전 이관, 향후 고도화(Phase 2) 과제 제언"
        : `잔여 마일스톤(${c.milestones.filter(m => m.date >= c.refDate).length}건) 준수를 위한 단계별 집중 일정 및 고객사 협조 요청사항`;
      const els = head16("9. 향후 추진 일정 및 고객사 협조 요청사항", km);

      secHead(els, 0.35, 1.12, 6.35, "주요 마일스톤 및 단계별 향후 추진 일정", { badge: "마일스톤 자동" });
      const msRows = c.milestones.length ? c.milestones.slice(0, 7).map(m => [
        m.date || "-", m.scope || "전체", m.name || "-", m.note || (m.date <= c.refDate ? "완료 / 점검" : "추진 예정")
      ]) : [[c.endDate, "전체", "최종 오픈 및 안정화", "목표 일정 준수"]];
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
    };

    const man = (key, example) => {
      const v = String(((typeof projectConfig !== "undefined" && projectConfig.reportInputs) || {})[key] || "").trim();
      return v || `[직접 작성 필요] 예: ${example}`;
    };
    const K = { c, O, CLR, R, T, p, linesP, badge, secHead, drawTable, head16, slides, typeId, T_INFO, TH, W, Hh, man, manualTag, fitPt, docNo };
    const plan = this.outlinePlan(typeId, O.sections);
    plan.chapters.forEach(ch => ch.items.forEach(it => {
      cur.prefix = it.num; cur.multi = it.key === "subsys"; cur.n = 0;
      it.page = slides.length + 1 + (plan.toc ? 1 : 0);
      const from = slides.length;
      if (B[it.key]) B[it.key](); else if (this.EXTRA[it.key]) this.EXTRA[it.key](K);
      expandCont(from);
    }));
    cur.prefix = ""; cur.multi = false;
    if (plan.toc) slides.splice(1, 0, this.EXTRA.toc(K, plan));
    slides.forEach((sl, i) => sl.els.forEach(e => (e.paras || []).forEach(pp => { if (pp.text && pp.text.indexOf("%%PG%%") !== -1) pp.text = pp.text.replace("%%PG%%", `${i + 1} / ${slides.length}`); })));

    return {
      wide16x9: true,
      c: { projName: c.projName, docNo, pal: Object.assign({ fontName: "맑은 고딕" }, P) },
      slides,
      meta: { typeId, themeId, typeName: T_INFO.name, themeName: TH.name, title: O.title, plan, fileName: `${ProjectCode.fileHead()}_${this.safeName(T_INFO.name)}_${DayUtil.today().replace(/-/g, "")}.pptx` }
    };
  },

  download(typeId = "midterm", themeId = "exec_red") {
    try {
      const deck = this.build(typeId, themeId);
      const blob = ExecDeck.toPptxBlob(deck);
      ExcelSync._triggerDownload(blob, deck.meta.fileName);   // 공통 내려받기 (Workgroup: 다운로드 제한 · 감사 로그)
      if (typeof showToast === "function") showToast(`📥 ${deck.meta.typeName} (${deck.meta.themeName}, ${deck.slides.length}장) 다운로드 완료`);
      return deck;
    } catch (e) {
      if (typeof showToast === "function") showToast(`⚠️ 종합보고서 생성 오류: ${e.message}`);
      throw e;
    }
  }
};

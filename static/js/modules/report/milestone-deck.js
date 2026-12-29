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
  // 디자인은 주간보고 PPT 와 같은 목록 한 곳 (ExecDeck.DESIGNS — 커스텀 PPTX 양식 빼고). 예전 값 exec_red · mono_gray 도 읽음
  get THEMES() { return ExecDeck.DESIGNS.filter(d => !d.isCustom).map(d => ({ id: d.id, name: d.name, note: d.note, pal: d.pal, lv2Pal: d.lv2Pal })); },
  THEME_ALIASES: { exec_red: "exec_a4", mono_gray: "minimal" },

  typeInfo(id) { return this.TYPES.find(t => t.id === id) || this.TYPES[1]; },
  themeInfo(id) { const k = this.THEME_ALIASES[id] || id || ExecDeck.options().design; return this.THEMES.find(t => t.id === k) || this.THEMES[0]; },

  // 현재 프로젝트 데이터 수집
  collect() {
    const cfg = (projectConfig) ? projectConfig : {};
    const subs = (Array.isArray(subsystemsMeta)) ? subsystemsMeta : [];
    const wbs = (Array.isArray(wbsData)) ? wbsData : [];
    const reqs = (Array.isArray(reqMasterData)) ? reqMasterData.filter(r => r && !Metrics.isDel(r)) : [];
    const vocs = (Array.isArray(vocData)) ? vocData.filter(v => v && !Metrics.isDel(v)) : [];
    const testDefs = (Array.isArray(defectData)) ? defectData.filter(v => Metrics.isTestDefect(v)) : [];
    const mtgs = (Array.isArray(meetingsData)) ? meetingsData : [];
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
      const { plan: pProg, actual: aProg } = WBSEngine.sysProgress(sys, wbs);
      const rate = pProg > 0 ? Math.round((aProg / pProg) * 100) : (aProg > 0 ? 100 : 100);
      const delayed = leaves.filter(t => t.status === "지연" || (t.pEnd && t.pEnd < refDate && (parseFloat(t.aProg) || 0) < 100));
      const sReqs = reqs.filter(r => r.system === sys);
      const sReqsDone = sReqs.filter(r => Metrics.isDone(r)).length;
      const sReqsProg = sReqs.filter(r => Metrics.isProg(r)).length;
      const sCR = sReqs.filter(r => r.origin === "추가" || String(r.id || "").startsWith("CR-")).length;
      const sVocs = vocs.filter(v => v.system === sys);
      const sDefs = testDefs.filter(v => v.system === sys);   // 결함 = 테스트 결함 목록만
      const sDefsOpen = sDefs.filter(v => !Metrics.defectDone(v)).length;
      const sVocsDone = sVocs.filter(v => Metrics.isDone(v)).length;
      const lv = Metrics.rateLevel(rate, Metrics.rateRule(cfg));
      const status = (lv === "bad" || delayed.length >= 2) ? "지연" : (lv === "warn" || delayed.length >= 1 || sDefsOpen >= 1) ? "주의" : "정상";
      return {
        code: sys, domain: meta.domain || "-", weight: WBSEngine.sysWeightText(sys),
        pm: meta.pm || (lv1 && Who.name(lv1.owner)) || "-", desc: meta.desc || "",
        pProg, aProg, rate, delayed, reqs: sReqs, reqsDone: sReqsDone, reqsProg: sReqsProg, crCnt: sCR,
        vocs: sVocs, vocsDone: sVocsDone, defs: sDefs, defsOpen: sDefsOpen, status
      };
    });

    const shares = WBSEngine.sysShares(order);   // 화면의 종합 진척률과 같은 몫 (PMO 제외 설정 포함)
    const totalPlan = WBSEngine.roundProg(subStats.reduce((s, x, i) => s + x.pProg * shares[i], 0));
    const totalAct = WBSEngine.roundProg(subStats.reduce((s, x, i) => s + x.aProg * shares[i], 0));
    const totalRate = totalPlan > 0 ? Math.round((totalAct / totalPlan) * 1000) / 10 : 100;
    const allDelayed = subStats.flatMap(s => s.delayed);
    const allDefsOpen = testDefs.filter(v => !Metrics.defectDone(v));

    return {
      projName, fileCode, refDate, startDate, endDate, order, subs, subStats, wbs, reqs, vocs, mtgs, milestones,
      totalPlan, totalAct, totalRate, allDelayed, allDefsOpen,
      totalTasks: wbs.length,
      doneTasks: wbs.filter(t => Metrics.isDone(t)).length,
      progTasks: wbs.filter(t => Metrics.isProg(t)).length
    };
  },

  // 표 칸 안쪽 여백
  TBL: { pad: 0.03, tight: true },

  // 장 머리줄 · 핵심 문장 · 바닥줄. 장 번호(목차의 장.절)는 고른 구성에 따라 붙임 — 제목 앞의 예전 고정 번호는 지움. 쪽 번호는 다 만든 뒤 채움
  _head16(K, title, keyMsg, cont) {
    const { c, O, W, Hh, CLR, R, T, p, badge, T_INFO, TH, docNo, cur } = K;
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
    badge(els, W - 2.38, 0.18, 0.82, 0.24, T_INFO.tag, TH.id === "exec_a4" ? CLR.RED_BG : CLR.BG_TH, CLR.DIV_L, 7.4, CLR.DIV_L);
    return Object.assign(els, { title, keyMsg });
  },

  // 목록을 앞에서 n 건만 보일 때 — 뺀 건수를 표의 마지막 줄 「외 N건」으로 남김 (말없이 빠진 자료가 없게)
  //  나머지 줄 = { more: [[이름, 건수], …], unit } — 표에서는 모든 칸을 합친 한 줄, 글에서는 moreText
  _cut(list, n, row, unit = "건") { return list.slice(0, n).map(row).concat(this._moreRow([["", list.length - n]], unit)); },
  _moreRow(more, unit = "건") { return more.some(m => m[1] > 0) ? [{ more, unit }] : []; },
  _moreText(r) { return r ? `외 ${r.more.filter(m => m[1] > 0).map(([name, n]) => `${name ? name + " " : ""}${n}${r.unit}`).join(" · ")}` : ""; },
  // 「외 N건」 줄 하나 때문에 (계속) 장이 생기면 바로 앞 행을 그 건수에 더함
  _foldMore(rows, heights, room) {
    const at = rows.findIndex(r => r.more), sum = heights.reduce((a, b) => a + b, 0);
    if (at < 1 || sum <= room + 1e-6 || sum - heights[at] > room + 1e-6) return null;
    const gone = rows[at - 1], more = rows[at].more.map(m => m.slice()), hit = more.find(m => !m[0] || gone.includes(m[0]));
    if (!hit) return null;
    hit[1] += 1;
    return rows.slice(0, at - 1).concat({ more, unit: rows[at].unit }, rows.slice(at + 1));
  },

  // 표: 예전처럼 자리(h)를 다 채움 — 행마다 글자가 다 들어가는 높이를 재고, 남는 높이는 낮은 행부터 고르게 나눠 줌 (글자는 줄이거나 자르지 않음)
  //  글자가 많아 자리를 넘으면 넘는 행은 다음 장 (계속) 으로 — PowerPoint 가 행을 키워 아래 소제목 · 아래 선을 넘지 않게
  _drawTable(K, els, x, y, w, h, headers, rows, ratios, o = {}) {
    const { CLR, p, linesP } = K;
    const fz = o.size || 7.6, hsz = o.headSize || 8.0;
    const totR = ratios.reduce((a, b) => a + b, 0);
    const colW = ratios.map(r => w * r / totR);
    const head = { cells: headers.map(ht => ({ fill: CLR.INK, line: CLR.LINE_D, lineW: 0.4, paras: [p(ht, hsz, { bold: true, color: CLR.WHITE, align: "ctr" })] })) };
    const hh = o.fixHh || Math.max(ExecDeck.rowMin(hsz, this.TBL), Math.min(0.30, h / Math.max(2, rows.length + 1) * 1.15), ...head.cells.map((cl, ci) => ExecDeck.cellNeed(cl.paras, colW[ci], this.TBL)));
    head.h = hh;
    const minRh = ExecDeck.rowMin(fz, this.TBL);
    const all = rows.map((r, ri) => {
      if (r.more) {
        const cell = { fill: CLR.WHITE, line: CLR.LINE, lineW: 0.4, gridSpan: headers.length, paras: [p(this._moreText(r), fz, { color: CLR.MUTE, align: "r" })] };
        return { h: Math.max(o.fixRh || minRh, ExecDeck.cellNeed(cell.paras, w, this.TBL)), cells: [cell].concat(headers.slice(1).map(() => ({ hMerge: true }))) };
      }
      const isTot = (ri === rows.length - 1 && String(r[0] || "").startsWith("합계"));
      const rowBg = isTot ? CLR.BG_TH : (ri % 2 === 1 ? CLR.BG_SUB : CLR.WHITE);
      const cells = r.map((val, ci) => {
        const txt = String(val == null ? "" : val);
        const isMan = txt.includes("[직접 작성");
        const al = (o.aligns && o.aligns[ci]) || "ctr";
        let fg = (isTot || ci === 0) ? CLR.INK : CLR.BODY;
        let bd = isTot || ci === 0 || isMan || (o.highlightCol === ci);
        if (isMan) fg = CLR.MAN_FG;
        else if (txt.length <= 18 && /지연|높음|치명|긴급/.test(txt) && !/없음/.test(txt)) { fg = CLR.RED; bd = true; }
        else if (txt.length <= 18 && /주의|보완/.test(txt)) { fg = CLR.ORG; bd = true; }
        else if (txt.length <= 18 && (txt === "정상" || Metrics.isDone(txt) || o.highlightCol === ci && /100%|102%/.test(txt))) { fg = CLR.OK_FG; bd = true; }
        return { fill: isMan ? CLR.MAN_BG : rowBg, line: CLR.LINE, lineW: 0.4, paras: linesP(txt, fz, { bold: bd, color: fg, align: al }) };
      });
      return { h: Math.max(o.fixRh || minRh, ...cells.map((cl, ci) => ExecDeck.cellNeed(cl.paras, colW[ci], this.TBL))), cells };
    });
    const room = Math.max(h, o.maxH || 0);   // 줄 수로 잡은 높이보다 글이 길면 그 자리의 남은 곳까지 씀 (자리가 있는데 다음 장으로 넘기지 않게)
    const folded = this._foldMore(rows, all.map(r => r.h), room - hh);
    if (folded) return this._drawTable(K, els, x, y, w, h, headers, folded, ratios, o);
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
    const fit = Math.max(1, ExecDeck.fitRows(y, hh, all, y + room));
    if (fit < rows.length) (els.cont || (els.cont = [])).push({ x, w, headers, rows: rows.slice(fit), ratios, o: Object.assign({}, o, { fixRh: minRh, fixHh: hh, maxH: 0 }) });
    const body = all.slice(0, fit);
    els.push(ExecDeck.table(x, y, colW, [head].concat(body), this.TBL));
    return y + hh + body.reduce((a, r) => a + r.h, 0);
  },

  // 넘긴 표 행 → 그 장 바로 뒤에 (계속) 장 (같은 제목 · 같은 x 자리, 위에서부터)
  _expandCont(K, from) {
    const { head16, drawTable, slides } = K;
    for (let i = from; i < slides.length; i++) {
      const src = slides[i].els;
      if (!src.cont || !src.cont.length) continue;
      const list = src.cont;
      src.cont = null;
      const els = head16(`${String(src.title).replace(/ \(계속\)$/, "")} (계속)`, src.keyMsg, true), yAt = {};
      list.forEach(t => { yAt[t.x] = drawTable(els, t.x, yAt[t.x] || 1.12, t.w, 7.0 - (yAt[t.x] || 1.12), t.headers, t.rows, t.ratios, t.o) + 0.14; });
      slides.splice(i + 1, 0, { name: `${slides[i].name} (계속)`, els });
    }
  },

  // 그리기 도구 한 벌 (장 그리는 함수가 받는 K)
  _tools(typeId, themeId, O) {
    const c = this.collect(), T_INFO = this.typeInfo(typeId), TH = this.themeInfo(themeId), P = TH.pal, lv2Pal = TH.lv2Pal;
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
    // 로드맵 레인은 주간보고 PPT 와 같은 부품 (ExecDeck._paint — 단계 도형 안에 L3 를 같은 모양의 작은 도형으로, 모양은 [보고] 설정의 로드맵 모양)
    let paintK = null;
    const paintKit = () => paintK || (paintK = ExecDeck._paint({ pal: P, lv2Pal: lv2Pal.map(st => Object.assign({ subBg: "FFFFFF", subBd: st.bd, subFg: "334155", dot: st.bd }, st)) }, c.refDate, ExecDeck.options().roadmapStyle, ExecDeck.options().roadmapLevel));
    const drawTrapLane = (els, gx, ly, gw, lh, sys) => paintKit().drawRoadmapLane(els, gx, ly, gw, lh, sys, false);

    const man = (key, example) => {
      const v = String(((projectConfig.reportInputs) || {})[key] || "").trim();
      return v || `[직접 작성 필요] 예: ${example}`;
    };
    const K = { c, O, P, lv2Pal, CLR, R, T, p, linesP, badge, secHead, fitPt, axis, xOf, paintKit, drawTrapLane, typeId, T_INFO, TH, W, Hh, man, manualTag, docNo };
    return Object.assign(K, {
      slides: [], cur: { prefix: "", multi: false, n: 0 },
      head16: (...a) => this._head16(K, ...a),
      drawTable: (...a) => this._drawTable(K, ...a),
      cut: (...a) => this._cut(...a), moreRow: (...a) => this._moreRow(...a),
      restText: (list, n, unit) => this._moreText(this._moreRow([["", list.length - n]], unit)[0]),
      restHead: (list, n) => (list.length > n ? ` (외 ${list.length - n}개 서브시스템)` : "")
    });
  },

  build(typeId = "midterm", themeId = "", opts) {
    const O = opts || this.options(typeId);
    const K = this._tools(typeId, themeId, O), { c, P, T_INFO, TH, docNo, slides, cur } = K;
    this.BASE.cover(K);
    const plan = this.outlinePlan(typeId, O.sections);
    plan.chapters.forEach(ch => ch.items.forEach(it => {
      cur.prefix = it.num; cur.multi = it.key === "subsys"; cur.n = 0;
      it.page = slides.length + 1 + (plan.toc ? 1 : 0);
      const from = slides.length;
      if (this.BASE[it.key]) this.BASE[it.key](K); else if (this.EXTRA[it.key]) this.EXTRA[it.key](K);
      this._expandCont(K, from);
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

  download(typeId = "midterm", themeId = "") {
    try {
      const deck = this.build(typeId, themeId);
      const blob = ExecDeck.toPptxBlob(deck);
      ExcelSync._triggerDownload(blob, deck.meta.fileName);   // 공통 내려받기 (Workgroup: 다운로드 제한 · 감사 로그)
      showToast(`📥 ${deck.meta.typeName} (${deck.meta.themeName}, ${deck.slides.length}장) 다운로드 완료`);
      return deck;
    } catch (e) {
      showToast(`⚠️ 종합보고서 생성 오류: ${e.message}`);
      throw e;
    }
  }
};

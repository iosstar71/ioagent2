// =============================================================================
// 주간 경영 보고 장표 (ExecDeck) — PPTX(.pptx) / PDF(인쇄 → PDF로 저장)
// -----------------------------------------------------------------------------
//  통합 Executive A4 엔진:
//   - 4개 테마 일원화 (Executive Red / Classic Navy / Minimal Mono / Modern Teal)
//     → 모든 테마가 동일한 최신 A4 콘텐츠(5단계 폰트 · 주별 달성률 S-커브 · 4대 영역 매트릭스 · 자동 페이지 분할)를 사용하며
//       색상 팔레트, 표지 디자인, 테마별 전용 Lv2 5색 로드맵 팔레트만 전환
//   - 로드맵 그리기 방식 4종 선택 (사다리꼴 / 라운드 박스 / Gantt 막대 / 대괄호 아치) — 마스터 로드맵 · 서브시스템 미니 로드맵 공통 적용
//   - PPTX는 외부 라이브러리 없이 OpenXML(OOXML)로 직접 생성 (100% 오프라인)
// =============================================================================
var ExecDeck = {
  W: 13.333, H: 7.5,
  AW: 10.833, AH: 7.5, // Executive A4 가로 (9905695 x 6858000 EMU)

  SECTIONS: [
    { k: "toc", l: "목차 (Agenda)" },
    { k: "summary", l: "종합 진척 현황 (Executive Summary)" },
    { k: "scurve", l: "종합 공정 추이 (S-커브 · 주별 달성률)" },
    { k: "roadmap", l: "통합 추진 로드맵 (마스터 일정)" },
    { k: "reqvoc", l: "단계별 공정 · 요구사항 · VOC · 결함 매트릭스" },
    { k: "sdlc", l: "단계별 종합 공정 매트릭스 (모든 유형)" },
    { k: "reqprog", l: "요구사항별 진척 현황 (서브시스템 한 줄씩)" },
    { k: "defect", l: "테스트 결함 현황 (판정별 · 조치율)" },
    { k: "patch", l: "패치 실적 및 계획 (금주 진행 · 이후 계획)" },
    // 투입 인력: 묶음(PRESETS)에 넣지 않음 — PM 이상이 골라서만 넣음
    { k: "staffing", l: "투입 인력 현황 (월별 계획 · 실적 MM)", pm: true },
    { k: "delay", l: "지연 Task · 주요 현안 · 마일스톤" },
    { k: "risks", l: "리스크 · 이슈 (등록한 것)" },
    { k: "deps", l: "외부 의존 · 선행 현안 (주간보고에서 고른 것)" },
    { k: "domains", l: "도메인별 서브시스템 요약 (서브시스템 한 줄씩 — 서브시스템이 많을 때)" },
    { k: "sys", l: "서브시스템별 주간보고 (미니 로드맵 포함)" }
  ],
  PRESETS: [
    { id: "brief", name: "요약형", note: "표지 · 목차 · 종합 진척 · 지연/마일스톤", sections: ["toc", "summary", "delay", "risks", "deps"] },
    { id: "standard", name: "종합형", note: "전체 현황 장표 (서브시스템별 장표 제외)", sections: ["toc", "summary", "scurve", "roadmap", "reqvoc", "sdlc", "reqprog", "defect", "patch", "delay", "risks", "deps"] },
    { id: "detail", name: "상세형", note: "종합형 + 서브시스템별 주간보고", sections: ["toc", "summary", "scurve", "roadmap", "reqvoc", "sdlc", "reqprog", "defect", "patch", "delay", "risks", "deps", "sys"] },
    { id: "domain", name: "도메인 요약형", note: "종합형 + 도메인별 서브시스템 요약 (서브시스템이 많은 대형 프로젝트 — 서브시스템마다 한 장 대신)", sections: ["toc", "summary", "scurve", "roadmap", "reqvoc", "sdlc", "reqprog", "defect", "patch", "delay", "risks", "deps", "domains"] }
  ],
  // 맨 앞 = 기본 (고른 적이 없으면 이것)
  ROADMAP_STYLES: [
    { id: "bracket", name: "대괄호 아치 방식", note: "L2/L3 대괄호 아치 + 병행 트랙 축 아래 반전 (기본)" },
    { id: "trapezoid", name: "사다리꼴 방식", note: "L2/L3 사다리꼴 + 병행 트랙 축 아래 반전" },
    { id: "round", name: "라운드 박스 방식", note: "L2 둥근 외곽 프레임 + L3 둥근 작업 블록" },
    { id: "gantt", name: "Gantt 막대 방식", note: "단계별 일정 바탕 + 선명한 실적 채움 막대" }
  ],
  DESIGNS: [
    {
      id: "exec_a4", name: "Executive Red", note: "화이트 헤더 + 레드/오렌지 듀얼선 · 모란디 5색 (기본)",
      coverStyle: "strip", headerStyle: "white",
      pal: {
        primary: "EA002C", secondary: "F47725", accent: "F47725", headerBg: "191D24",
        subHeaderBg: "F3F4F6", border: "E5E7EB", headerTextColor: "FFFFFF",
        divL: "EA002C", divR: "F47725", refCol: "EA002C", ganttMain: "2563EB"
      },
      // 안 A: 소프트 모란디 5색 + 진행 중 단계 맑은 채도 강조색
      lv2Pal: [
        { bg: "EEF2F7", bd: "94A3B8", fg: "334155", subBg: "FFFFFF", subBd: "CBD5E1", subFg: "334155", dot: "64748B", actBg: "DCEAFE", actBd: "3B82F6", actFg: "1E3A8A" },
        { bg: "EDF6F5", bd: "84B8B3", fg: "285955", subBg: "FFFFFF", subBd: "B8DBD7", subFg: "334155", dot: "5FA09A", actBg: "CCF2EE", actBd: "14B8A6", actFg: "115E59" },
        { bg: "FBF5EC", bd: "D6B07A", fg: "6B4E23", subBg: "FFFFFF", subBd: "E6CFAF", subFg: "334155", dot: "C09558", actBg: "FDE6C4", actBd: "EA8C2A", actFg: "7C3D0E" },
        { bg: "F3F1F9", bd: "A79EC9", fg: "473D6E", subBg: "FFFFFF", subBd: "CEC8E2", subFg: "334155", dot: "867BB0", actBg: "E4DDFC", actBd: "8B5CF6", actFg: "4C1D95" },
        { bg: "FAF1F2", bd: "D49AA3", fg: "6E3B43", subBg: "FFFFFF", subBd: "E6C3C9", subFg: "334155", dot: "BA7A85", actBg: "FCDCE2", actBd: "E11D48", actFg: "881337" }
      ]
    },
    {
      id: "classic", name: "Classic Navy", note: "진한 네이비 헤더 바 · 좌측 밴드 표지 · 쿨 미스트 5색",
      coverStyle: "band", headerStyle: "dark",
      pal: {
        primary: "1E3A8A", secondary: "3B82F6", accent: "3B82F6", headerBg: "1E3A8A",
        subHeaderBg: "F1F5F9", border: "E2E8F0", headerTextColor: "FFFFFF",
        divL: "1E3A8A", divR: "3B82F6", refCol: "DC2626", ganttMain: "1E40AF"
      },
      // 안 C: 쿨 미스트 블루~그린 5색 + 진행 중 단계 맑은 채도 강조색
      lv2Pal: [
        { bg: "EEF6FC", bd: "8CBCE0", fg: "1E4E75", subBg: "FFFFFF", subBd: "C2DDF0", subFg: "334155", dot: "5F9BC8", actBg: "CCE4FB", actBd: "2563EB", actFg: "1E3A8A" },
        { bg: "EDF7F6", bd: "7DBBB5", fg: "1C5651", subBg: "FFFFFF", subBd: "B9DDD9", subFg: "334155", dot: "549D96", actBg: "C4EFEA", actBd: "0D9488", actFg: "115E59" },
        { bg: "F0F3FC", bd: "96A8DE", fg: "2C3E7A", subBg: "FFFFFF", subBd: "C6D1EE", subFg: "334155", dot: "6E84C7", actBg: "D5DDFC", actBd: "4F46E5", actFg: "312E81" },
        { bg: "F0F7F1", bd: "8BC297", fg: "245931", subBg: "FFFFFF", subBd: "C0E0C7", subFg: "334155", dot: "62A371", actBg: "CBEFD4", actBd: "16A34A", actFg: "14532D" },
        { bg: "F3F2FA", bd: "AAA3D4", fg: "3F386B", subBg: "FFFFFF", subBd: "D0CCE8", subFg: "334155", dot: "867DBA", actBg: "DFDCFA", actBd: "7C3AED", actFg: "4C1D95" }
      ]
    },
    {
      id: "minimal", name: "Minimal Mono", note: "차콜/그레이 미니멀 · 흑백 출력용 · 뉴트럴 그레이 5톤",
      coverStyle: "minimal", headerStyle: "white",
      pal: {
        primary: "111827", secondary: "6B7280", accent: "9CA3AF", headerBg: "111827",
        subHeaderBg: "F3F4F6", border: "E5E7EB", headerTextColor: "FFFFFF",
        divL: "111827", divR: "9CA3AF", refCol: "374151", ganttMain: "374151"
      },
      // 신규: 뉴트럴 그레이 5톤 (흑백 출력 최적화) + 산뜻한 슬레이트 강조색
      lv2Pal: [
        { bg: "F4F6F8", bd: "94A3B8", fg: "334155", subBg: "FFFFFF", subBd: "CBD5E1", subFg: "334155", dot: "64748B", actBg: "DCE3EC", actBd: "475569", actFg: "0F172A" },
        { bg: "F3F4F6", bd: "9CA3AF", fg: "374151", subBg: "FFFFFF", subBd: "D1D5DB", subFg: "374151", dot: "6B7280", actBg: "DFE2E8", actBd: "4B5563", actFg: "111827" },
        { bg: "F5F4F1", bd: "A8A29E", fg: "44403C", subBg: "FFFFFF", subBd: "D6D3D1", subFg: "44403C", dot: "78716C", actBg: "E6E2DC", actBd: "57534E", actFg: "1C1917" },
        { bg: "F4F2F0", bd: "A19B95", fg: "44403C", subBg: "FFFFFF", subBd: "D4CFCA", subFg: "44403C", dot: "756F69", actBg: "E4DFD9", actBd: "57534E", actFg: "1C1917" },
        { bg: "F1F3F6", bd: "8E99A8", fg: "334155", subBg: "FFFFFF", subBd: "C8D0DC", subFg: "334155", dot: "606D7E", actBg: "D8E0EA", actBd: "475569", actFg: "0F172A" }
      ]
    },
    {
      id: "teal", name: "Modern Teal", note: "틸/민트 구분선 · 카드 프레임 표지 · 보태니컬 틸 5색",
      coverStyle: "card", headerStyle: "white",
      pal: {
        primary: "0F766E", secondary: "14B8A6", accent: "14B8A6", headerBg: "0F766E",
        subHeaderBg: "F0FDFA", border: "CCFBF1", headerTextColor: "FFFFFF",
        divL: "0F766E", divR: "14B8A6", refCol: "EA002C", ganttMain: "0F766E"
      },
      // 신규: 보태니컬 틸 5색 + 진행 중 단계 맑은 채도 강조색
      lv2Pal: [
        { bg: "EDF7F5", bd: "76B8AE", fg: "1A534B", subBg: "FFFFFF", subBd: "B7DDD7", subFg: "334155", dot: "4A9B8F", actBg: "C5EFE9", actBd: "0D9488", actFg: "115E59" },
        { bg: "EEF6F0", bd: "84BA96", fg: "1F5431", subBg: "FFFFFF", subBd: "BEDEC8", subFg: "334155", dot: "599E70", actBg: "CBEED6", actBd: "16A34A", actFg: "14532D" },
        { bg: "EEF5FA", bd: "7FAED0", fg: "1D4A6B", subBg: "FFFFFF", subBd: "BCD6E9", subFg: "334155", dot: "548DB7", actBg: "CDE6F9", actBd: "0284C7", actFg: "0C4A6E" },
        { bg: "F9F6EE", bd: "CBB98A", fg: "665424", subBg: "FFFFFF", subBd: "E4D8BA", subFg: "334155", dot: "B39C62", actBg: "F7E8C3", actBd: "D97706", actFg: "78350F" },
        { bg: "F1F5F4", bd: "93ABA6", fg: "334B46", subBg: "FFFFFF", subBd: "C8D6D3", subFg: "334155", dot: "6B8B84", actBg: "D2E7E3", actBd: "0F766E", actFg: "134E4A" }
      ]
    },
    {
      id: "custom", name: "커스텀 양식", note: "Executive Red 기반 커스텀 PPTX 양식 (미업로드 시 기본 출력)", isCustom: true,
      coverStyle: "strip", headerStyle: "white",
      pal: {
        primary: "EA002C", secondary: "F47725", accent: "F47725", headerBg: "191D24",
        subHeaderBg: "F3F4F6", border: "E5E7EB", headerTextColor: "FFFFFF",
        divL: "EA002C", divR: "F47725", refCol: "EA002C", ganttMain: "2563EB"
      },
      lv2Pal: [
        { bg: "EEF2F7", bd: "94A3B8", fg: "334155", subBg: "FFFFFF", subBd: "CBD5E1", subFg: "334155", dot: "64748B", actBg: "DCEAFE", actBd: "3B82F6", actFg: "1E3A8A" },
        { bg: "EDF6F5", bd: "84B8B3", fg: "285955", subBg: "FFFFFF", subBd: "B8DBD7", subFg: "334155", dot: "5FA09A", actBg: "CCF2EE", actBd: "14B8A6", actFg: "115E59" },
        { bg: "FBF5EC", bd: "D6B07A", fg: "6B4E23", subBg: "FFFFFF", subBd: "E6CFAF", subFg: "334155", dot: "C09558", actBg: "FDE6C4", actBd: "EA8C2A", actFg: "7C3D0E" },
        { bg: "F3F1F9", bd: "A79EC9", fg: "473D6E", subBg: "FFFFFF", subBd: "CEC8E2", subFg: "334155", dot: "867BB0", actBg: "E4DDFC", actBd: "8B5CF6", actFg: "4C1D95" },
        { bg: "FAF1F2", bd: "D49AA3", fg: "6E3B43", subBg: "FFFFFF", subBd: "E6C3C9", subFg: "334155", dot: "BA7A85", actBg: "FCDCE2", actBd: "E11D48", actFg: "881337" }
      ]
    }
  ],

  design(id) {
    const map = { sk_exec: "exec_a4", sidebar: "teal", soft: "teal", dark: "classic" };
    const norm = map[id] || id;
    return this.DESIGNS.find(d => d.id === norm) || this.DESIGNS[0];
  },
  preset(id) { return this.PRESETS.find(x => x.id === id) || null; },
  roadmapStyle(id) { return this.ROADMAP_STYLES.find(x => x.id === id) || this.ROADMAP_STYLES[0]; },
  // 로드맵에 보이는 WBS 레벨 (맨 앞 = 기본). 2레벨은 줄이 낮아도 되므로 한 장에 더 많이 — per: 한 장의 서브시스템 수
  ROADMAP_LEVELS: [
    { id: 3, name: "3레벨까지", note: "단계 + 세부 작업 · 한 장에 서브시스템 4개 (기본)", per: 4 },
    { id: 2, name: "2레벨까지", note: "단계만 · 한 장에 서브시스템 8개", per: 8 }
  ],
  roadmapLevel(id) { return this.ROADMAP_LEVELS.find(x => x.id === Number(id)) || this.ROADMAP_LEVELS[0]; },
  // 장 크기: 장표는 A4 가로 폭으로 그리고, 16:9 는 위치 · 너비만 넓힘 (deck-kit.js _widen — 글자 크기 그대로)
  SIZES: [
    { id: "a4", name: "A4 가로", note: "인쇄 · 배포용 (기본)" },
    { id: "wide", name: "16:9 와이드", note: "회의실 화면 · 발표용" }
  ],

  options() {
    const exp = (projectConfig.exportSettings) || {};
    const d = exp.deck || {};
    const all = this.SECTIONS.map(x => x.k);
    const pre = this.preset(d.preset);
    let sections = pre ? pre.sections : (Array.isArray(d.sections) ? d.sections.filter(k => all.indexOf(k) !== -1) : null);
    if (!sections) sections = this.preset("detail").sections;
    const effDesign = (!d.design || d.design === "sk_exec") ? "exec_a4" : d.design;
    return {
      design: this.design(effDesign).id,
      roadmapStyle: this.roadmapStyle(d.roadmapStyle).id,
      roadmapLevel: this.roadmapLevel(d.roadmapLevel).id,
      size: d.size === "wide" ? "wide" : "a4",   // 장 크기: A4 가로(기본) · 16:9
      preset: pre ? pre.id : (Array.isArray(d.sections) ? "custom" : "detail"),
      sections: all.filter(k => sections.indexOf(k) !== -1)
    };
  },
  saveOptions(next) {
    HomeScreenManager.ensureConfig();
    projectConfig.exportSettings = projectConfig.exportSettings || {};
    projectConfig.exportSettings.deck = Object.assign({}, projectConfig.exportSettings.deck || {}, next);
    persistChanges();
  },

  // 주차 자료는 ReportData 한 곳 (보기 · HTML · 메일과 같은 자료)
  collect(weekNum) {
    const d = ReportData.week(weekNum, { strict: true });
    if (!d) return null;
    return {
      wObj: d.wObj, integ: d.integ, pmRep: d.saved.ALL, data: d.data, m: d.metrics, order: d.order,
      sysReps: d.sysReps, done: d.done, missing: d.missing, projName: d.projName,
      pal: ExcelSync.getExportThemePalette(), author: d.author, docNo: d.docNo, fileName: d.fileName("pptx")
    };
  },

  // 모든 4개 테마가 통합 A4 엔진을 사용
  build(weekNum) {
    const c = this.collect(weekNum);
    if (!c) return null;
    const opt = this.options(), D = this.design(opt.design);
    c.pal = Object.assign({}, c.pal, D.pal);
    c.design = D.id;
    c.roadmapStyle = opt.roadmapStyle;
    return this._buildExecA4(c, opt, D);
  },

  // ===========================================================================
  // 통합 Executive A4 빌더 (4개 테마 × 4종 로드맵 스타일 공통)
  // ===========================================================================
  // _buildExecA4(c, opt, D) — 그리기 도구 · 조립은 deck-kit.js, 장표는 deck-slides-*.js (ExecDeck.SLIDES)

  _head(id, c, title, sub, T, R, p) {
    const D = this.design(id), P = D.pal, W = this.W, Hh = this.H, subT = sub || c.wObj.fullLabel, foot = `${c.projName} · 종합보고서`;
    return [
      R(0, 0, W, Hh, "FFFFFF"),
      R(0.45, 0.18, 0.06, 0.24, P.divL),
      R(0.45, 0.42, 0.06, 0.20, P.divR),
      T(0.62, 0.14, 9.2, 0.54, [p(title, 20, { bold: true, color: "111827" })], { anchor: "ctr" }),
      T(W - 3.6, 0.14, 3.15, 0.54, [p(subT, 10, { color: "4B5563", align: "r" })], { anchor: "ctr" }),
      R(0, 0.78, W * 0.68, 0.04, P.divL),
      R(W * 0.68, 0.78, W * 0.32, 0.04, P.divR),
      R(0, Hh - 0.34, W * 0.68, 0.02, P.divL),
      R(W * 0.68, Hh - 0.34, W * 0.32, 0.02, P.divR),
      T(0.45, Hh - 0.31, 8, 0.28, [p(foot, 9, { color: "6B7280" })], { anchor: "ctr" }),
      T(W - 3.2, Hh - 0.31, 2.75, 0.28, [p(c.docNo, 9, { color: "6B7280", align: "r" })], { anchor: "ctr" })];
  },

  scurve(c) {
    const plan = (c.data.planCurve && c.data.planCurve.length ? c.data.planCurve : WeeklyExport._planCurve());
    const labels = plan.map(x => x.label);
    const repIndex = plan.findIndex(x => x.w === c.wObj.weekNum);
    const known = {};
    (weeklyReportsData || []).forEach(r => {
      if ((r.status || "DONE") !== "DONE" || !r.snapshot || !r.snapshot.metrics || r.weekNo > c.wObj.weekNum) return;
      const i = plan.findIndex(x => x.w === r.weekNo);
      if (i >= 0 && (known[i] === undefined || r.scope === "ALL")) known[i] = parseFloat(r.snapshot.metrics.totalActual) || 0;
    });
    const last = repIndex >= 0 ? repIndex : plan.length - 1;
    known[last] = parseFloat(c.m.totalActual) || 0;
    const idx = Object.keys(known).map(Number).sort((a, b) => a - b);
    const actual = plan.map((x, i) => {
      if (i > last) return null;
      if (known[i] !== undefined) return known[i];
      const prev = idx.filter(k => k < i).pop(), next = idx.find(k => k > i);
      const pv = prev === undefined ? 0 : known[prev], pi = prev === undefined ? -1 : prev;
      if (next === undefined) return pv;
      return Math.round(pv + (known[next] - pv) * (i - pi) / (next - pi));
    });
    // 기준 주차의 계획은 보고서의 계획 값(기준일까지) — 실적과 같은 날로 견줌 (화면 S-커브와 같은 규칙)
    //  누적 값이라 앞은 그보다 크지 않고 뒤는 작지 않게 (예전에 저장한 주간보고에는 다른 계산의 곡선이 들어 있음)
    const refPlan = parseFloat(c.m.totalPlan), fit = repIndex >= 0 && !isNaN(refPlan), at = Math.round(refPlan);
    const plans = plan.map((x, i) => !fit ? x.p : i < repIndex ? Math.min(x.p, at) : i > repIndex ? Math.max(x.p, at) : at);
    return { labels, plan: plans, actual, known: idx.filter(i => i <= last), repIndex, planNow: plans[last] || 0, actNow: Math.round(known[last]) };
  },

  cleanDetail(t) {
    let d = String(t.detail || "").trim().replace(/\s*\([^()]*\)\s*$/, "").trim();
    const nm = String(t.name || "").trim();
    if (nm && d.indexOf(nm) === 0) d = d.slice(nm.length).trim();
    return /^(완료|진행 중|착수 준비|추진 예정)?$/.test(d) || /^차주 .* 추진 예정$/.test(d) ? "" : d;
  },

  fit(paras, wIn, hIn) {
    const need = scale => paras.reduce((sum, q) => {
      const size = Math.max(7.2, q.size * scale);
      const chars = Math.max(1, (wIn * 72 - (q.bullet ? 12 : 4)) / (size * 0.92));
      const len = [...q.text].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2E80 ? 1 : 0.55), 0);
      return sum + Math.max(1, Math.ceil(len / chars)) * size * 1.26 / 72 + 0.035;
    }, 0);
    let scale = 1;
    while (scale > 0.55 && need(scale) > hIn) scale -= 0.06;
    return paras.map(q => Object.assign({}, q, { size: Math.max(7.2, Math.round(q.size * scale * 2) / 2) }));
  },

  // ---- 표 글자 재기 — PowerPoint(맑은 고딕)가 행을 더 키우지 않도록 넉넉하게 셈 ----
  //  줄 높이 = 글자 크기 × LINE_EM, 줄 바꿈은 낱말 단위로 셈 (글자 단위로 바꾸는 설정이어도 줄 수가 더 적게 나옴)
  LINE_EM: 1.38,
  _chW(ch) {
    if (ch.charCodeAt(0) > 0x2E80) return 1;
    if (/[A-Z]/.test(ch)) return 0.68;
    if (/[0-9%#@&]/.test(ch)) return 0.6;
    if (/[ .,:;'|!il()[\]\-]/.test(ch)) return 0.36;
    return 0.56;
  },
  textW(s, size, bold) { let u = 0; for (const ch of String(s)) u += this._chW(ch); return u * size / 72 * (bold ? 1.06 : 1); },
  textLines(s, size, wIn, bold) {
    const avail = Math.max(0.05, wIn);
    return String(s).split("\n").reduce((n, seg) => {
      let lines = 1, cur = 0;
      seg.split(/(?<= )/).forEach(word => {
        const w = this.textW(word, size, bold);
        if (cur + this.textW(word.trimEnd(), size, bold) <= avail) { cur += w; return; }
        if (cur > 0) { lines++; cur = 0; }
        if (w <= avail) { cur = w; return; }
        for (const ch of word) { const cw = this.textW(ch, size, bold); if (cur + cw > avail) { lines++; cur = 0; } cur += cw; }
      });
      return n + lines;
    }, 0);
  },
  lineH(size) { return size * this.LINE_EM / 72; },
  _cellPad(o = {}) { return { x: (o.pad || 0.04) + (o.tight ? 8000 : 32000) / 914400, y: (o.tight ? 6000 : 20000) / 914400 }; },
  // 한 줄 글자가 들어가는 가장 낮은 행 높이 (in)
  // 일정 눈금 (로드맵 · 마스터 일정): t0 ~ t1(ms) 의 실제 달 · 분기 · 연도 — 막대(xOf)와 같은 비율 0~1
  //  14개월 이하 = 아래 줄 월 · 위 줄 「연도 분기」, 그보다 길면 = 아래 줄 분기 · 위 줄 연도. 양 끝의 잘린 칸이 아주 좁으면 글자 없음
  timeAxis(t0, t1) {
    const span = Math.max(1, t1 - t0), f = t => Math.max(0, Math.min(1, (t - t0) / span));
    const d0 = new Date(t0), d1 = new Date(t1);
    const months = (d1.getUTCFullYear() - d0.getUTCFullYear()) * 12 + d1.getUTCMonth() - d0.getUTCMonth() + 1;
    const unit = months <= 14 ? "M" : "Q";
    const walk = (step, label) => {
      const out = [];
      let y = d0.getUTCFullYear(), m = d0.getUTCMonth() - (d0.getUTCMonth() % step);
      while (Date.UTC(y, m, 1) <= t1) {
        const x0 = f(Date.UTC(y, m, 1)), x1 = f(Date.UTC(y, m + step, 1));
        if (x1 > x0) out.push({ x0, x1, label: label(y, m) });
        m += step;
        if (m >= 12) { y += Math.floor(m / 12); m %= 12; }
      }
      out.forEach(c => { if (c.x1 - c.x0 < 0.035) c.label = ""; });   // 글자가 들어가지 않을 만큼 좁은 끝 칸
      return out;
    };
    const cells = unit === "M" ? walk(1, (y, m) => `${m + 1}월`) : walk(3, (y, m) => `Q${m / 3 + 1}`);
    const groups = unit === "M" ? walk(3, (y, m) => `${y} Q${m / 3 + 1}`) : walk(12, y => `${y}`);
    return { unit, cells, groups };
  },
  rowMin(size, o = {}) { return Math.ceil((this.lineH(size) + 2 * this._cellPad(o).y + 0.008) * 100) / 100; },
  parasH(paras, wIn) { return paras.reduce((a, q) => a + this.textLines(q.text, q.size, wIn - (q.bullet ? 0.16 : 0), q.bold) * this.lineH(q.size), 0); },
  // 칸 글자가 다 들어가는 행 높이 (in) — 글자는 줄이거나 자르지 않으므로 행 높이를 글자에 맞춤
  cellNeed(paras, wIn, o = {}) { const pd = this._cellPad(o); return this.parasH(paras, wIn - pd.x * 2) + pd.y * 2 + 0.008; },
  // 여러 줄 글(문단 목록)을 높이 hIn 에서 나눔: 들어가는 문단은 head, 나머지는 rest (긴 문단은 줄 경계에서 둘로 — 글자는 자르지 않음)
  splitParas(paras, wIn, hIn) {
    const head = [];
    let used = 0;
    for (let i = 0; i < paras.length; i++) {
      const q = paras[i], w = wIn - (q.bullet ? 0.16 : 0), lh = this.lineH(q.size);
      const n = this.textLines(q.text, q.size, w, q.bold);
      if (used + n * lh <= hIn + 1e-6) { head.push(q); used += n * lh; continue; }
      const room = Math.floor((hIn - used + 1e-6) / lh);
      if (room >= 1 && n > 1) {
        const words = q.text.split(/(?<= )/);
        let k = 0;
        while (k < words.length && this.textLines(words.slice(0, k + 1).join("").trimEnd(), q.size, w, q.bold) <= room) k++;
        if (k > 0) {
          head.push(Object.assign({}, q, { text: words.slice(0, k).join("").trimEnd() }));
          return { head, rest: [Object.assign({}, q, { text: words.slice(k).join(""), bullet: false, cont: true })].concat(paras.slice(i + 1)) };
        }
      }
      return { head, rest: paras.slice(i) };
    }
    return { head, rest: [] };
  },

  // 장표의 표 하나 — PPTX 에서는 PowerPoint 표(고쳐 쓸 수 있음), 미리보기(HTML)에서는 같은 모양의 상자
  //   cols: 열 너비(in) 목록, rows: [{ h, cells: [{ paras, fill, line, lineW, rowSpan }] }], pad: 칸 안 좌우 여백(in), tight: 글자 여백 좁게
  //   anchor: "t" 면 칸 글자를 위에 붙임 (여러 줄 글 칸), 기본은 가운데
  //   rowSpan · gridSpan: 아래 행 · 오른쪽 칸과 합친 칸 — 합쳐진 자리에는 { vMerge: true } · { hMerge: true } 를 둠 (둘 다면 둘 다)
  //   행 높이는 부르는 쪽이 글자에 맞춰 정함(cellNeed) — PowerPoint 가 행을 더 키워 표가 아래로 밀려나지 않게. 글자는 줄이거나 자르지 않음
  table(x, y, cols, rows, o = {}) { return Object.assign({ t: "table", x, y, cols, rows }, o); },
  // 들어가는 본문 행 수 (머리 행 + 본문 행이 maxY 를 넘지 않게)
  fitRows(y, headH, bodyRows, maxY) {
    let used = y + headH, n = 0;
    while (n < bodyRows.length && used + bodyRows[n].h <= maxY + 1e-6) { used += bodyRows[n].h; n++; }
    return n;
  },
  tableBoxes(e) {
    const out = [];
    let yy = e.y;
    const pad = e.pad || 0.04;
    e.rows.forEach((r, ri) => {
      let xx = e.x;
      r.cells.forEach((c, j) => {
        if (!c.vMerge && !c.hMerge) {
          const w = e.cols.slice(j, j + (c.gridSpan || 1)).reduce((a, b) => a + b, 0);
          const h = e.rows.slice(ri, ri + (c.rowSpan || 1)).reduce((a, rr) => a + rr.h, 0);
          out.push({ t: "rect", x: xx, y: yy, w, h, fill: c.fill, line: c.line, lineW: c.lineW });
          out.push({ t: "text", x: xx + pad, y: yy, w: w - pad * 2, h, paras: c.paras, anchor: c.anchor || "ctr", tight: e.tight });
        }
        xx += e.cols[j];
      });
      yy += r.h;
    });
    return out;
  },
  // 장표 배치 점검 (시험용): 표 칸 글자가 행 높이를 넘음 · 표가 아래 선을 넘음 · 표가 아래 글자와 겹침
  layoutIssues(deck) {
    const H = deck.wide16x9 ? 7.5 : this.AH, out = [];
    deck.slides.forEach((sl, si) => sl.els.forEach(e => {
      if (e.t !== "table") return;
      const pd = this._cellPad(e), bottom = e.y + e.rows.reduce((a, r) => a + r.h, 0);
      const where = `#${si + 1} ${sl.name}`;
      if (bottom > H - 0.33) out.push(`${where}: table bottom ${bottom.toFixed(2)}`);
      e.rows.forEach((r, ri) => r.cells.forEach((c, ci) => {
        if (c.vMerge || c.hMerge) return;
        const h = e.rows.slice(ri, ri + (c.rowSpan || 1)).reduce((a, rr) => a + rr.h, 0);
        const need = this.parasH(c.paras, e.cols.slice(ci, ci + (c.gridSpan || 1)).reduce((a, b) => a + b, 0) - pd.x * 2) + pd.y * 2;
        if (need > h + 0.005) out.push(`${where}: cell r${ri}c${ci} needs ${need.toFixed(3)} > ${h.toFixed(3)}`);
      }));
      const x1 = e.x + e.cols.reduce((a, b) => a + b, 0);
      sl.els.forEach(o => {
        if (o.t !== "text" || !(o.paras || []).some(q => q.text.trim())) return;
        if (o.y > e.y + 0.02 && o.y < bottom - 0.02 && o.x < x1 - 0.02 && o.x + o.w > e.x + 0.02) out.push(`${where}: text "${(o.paras[0].text || "").slice(0, 20)}" overlaps table`);
      });
    }));
    return out;
  },
  // 장표 요소의 글자 (표 칸 포함) — 시험 · 쪽 번호 채우기용
  elText(e) {
    if (e.t === "table") return e.rows.map(r => r.cells.map(c => (c.paras || []).map(q => q.text).join(" ")).join(" ")).join(" ");
    return (e.paras || []).map(q => q.text).join(" ");
  },

  // PPTX (OOXML)
  toPptxBlob(deck) {
    // 장 크기: wide16x9 = 16:9 (13.33 × 7.5), 아니면 A4 가로 (10.83 × 7.5) — 장표는 그 크기로 그려져 있음 (늘이거나 줄이지 않음)
    const isWide = !!deck.wide16x9;
    const E = v => Math.round(v * 914400);
    const EX = E;
    const esc = s => ExcelSync.escapeXml(String(s));
    const font = (deck.c && deck.c.pal && deck.c.pal.fontName) || "맑은 고딕";
    let id = 2;
    const para = (q, spc) => {
      const algn = q.align === "ctr" ? "ctr" : q.align === "r" ? "r" : "l";
      const bu = q.bullet ? `<a:pPr marL="140000" indent="-140000" algn="${algn}"><a:spcBef><a:spcPts val="${spc}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>` : `<a:pPr algn="${algn}"><a:spcBef><a:spcPts val="${spc}"/></a:spcBef><a:buNone/></a:pPr>`;
      const rpr = `<a:rPr lang="ko-KR" altLang="en-US" sz="${Math.round(q.size * 100)}" b="${q.bold ? 1 : 0}" dirty="0"><a:solidFill><a:srgbClr val="${q.color}"/></a:solidFill><a:latin typeface="${esc(font)}"/><a:ea typeface="${esc(font)}"/></a:rPr>`;
      return `<a:p>${bu}<a:r>${rpr}<a:t>${esc(q.text)}</a:t></a:r></a:p>`;
    };
    // 표 요소 → PowerPoint 표 (a:tbl) — 칸마다 바탕 · 선 · 글자를 정해 두므로 표 스타일은 「스타일 없음」
    const table = el => {
      const nid = id++;
      const tw = el.cols.reduce((a, b) => a + b, 0), th = el.rows.reduce((a, r) => a + r.h, 0);
      const padX = Math.round((el.pad || 0.04) * 914400) + (el.tight ? 8000 : 32000), padY = el.tight ? 6000 : 20000;
      const ln = (tag, color, w) => color ? `<a:${tag} w="${w}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:prstDash val="solid"/></a:${tag}>` : `<a:${tag} w="0"><a:noFill/></a:${tag}>`;
      const cell = c => {
        const w = Math.round((c.lineW || 0.75) * 12700);
        const span = `${c.rowSpan > 1 ? ` rowSpan="${c.rowSpan}"` : ""}${c.gridSpan > 1 ? ` gridSpan="${c.gridSpan}"` : ""}`;
        // 합쳐진 자리의 빈 문단에도 글자 크기를 줌 — 크기가 없으면 PowerPoint 기본 18pt 줄 높이로 그 행이 커져 표가 장 아래로 넘침
        if (c.vMerge || c.hMerge) return `<a:tc${span}${c.hMerge ? ' hMerge="1"' : ""}${c.vMerge ? ' vMerge="1"' : ""}><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ko-KR" sz="100"/></a:p></a:txBody><a:tcPr marT="0" marB="0"/></a:tc>`;
        const fillXml = c.fill ? `<a:solidFill><a:srgbClr val="${c.fill}"/></a:solidFill>` : "<a:noFill/>";
        return `<a:tc${span}><a:txBody><a:bodyPr/><a:lstStyle/>${c.paras.map(q => para(q, 0)).join("")}</a:txBody>` +
          `<a:tcPr marL="${padX}" marR="${padX}" marT="${padY}" marB="${padY}" anchor="${c.anchor === "t" ? "t" : "ctr"}">${ln("lnL", c.line, w)}${ln("lnR", c.line, w)}${ln("lnT", c.line, w)}${ln("lnB", c.line, w)}${fillXml}</a:tcPr></a:tc>`;
      };
      return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${nid}" name="Table ${nid}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
        `<p:xfrm><a:off x="${EX(el.x)}" y="${E(el.y)}"/><a:ext cx="${EX(tw)}" cy="${E(th)}"/></p:xfrm>` +
        `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr><a:tableStyleId>{2D5ABB26-0587-4C30-8999-92F81FD0307C}</a:tableStyleId></a:tblPr>` +
        `<a:tblGrid>${el.cols.map(w => `<a:gridCol w="${EX(w)}"/>`).join("")}</a:tblGrid>` +
        el.rows.map(r => `<a:tr h="${E(r.h)}">${r.cells.map(cell).join("")}</a:tr>`).join("") +
        `</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    };
    const shape = el => {
      if (el.t === "table") return table(el);
      const nid = id++;
      const fill = el.fill ? `<a:solidFill><a:srgbClr val="${el.fill}"/></a:solidFill>` : "<a:noFill/>";
      const lnW = Math.round((el.lineW || 0.75) * 12700);
      const line = el.line ? `<a:ln w="${lnW}"><a:solidFill><a:srgbClr val="${el.line}"/></a:solidFill></a:ln>` : "<a:ln><a:noFill/></a:ln>";
      const prst = el.shape === "ellipse" ? "ellipse" : el.shape === "diamond" ? "diamond" : el.shape === "trapezoid" ? "trapezoid" : el.shape === "rightBracket" ? "rightBracket" : el.shape === "round" ? "roundRect" : "rect";
      let avLst = "<a:avLst/>";
      if (el.shape === "round") avLst = `<a:avLst><a:gd name="adj" fmla="val ${el.pill ? 50000 : 6000}"/></a:avLst>`;
      else if (el.shape === "trapezoid") avLst = `<a:avLst><a:gd name="adj" fmla="val ${el.adj || 10000}"/></a:avLst>`;
      else if (el.shape === "rightBracket") avLst = `<a:avLst><a:gd name="adj" fmla="val ${el.adj || 22382}"/></a:avLst>`;
      let geo;
      if (el.shape === "rightBracket") {
        const vx = EX(el.x), vy = E(el.y);
        const vw = EX(Math.max(0.01, el.w)), vh = E(Math.max(0.01, el.h));
        const rot = el.flipV ? 5400000 : 16200000;
        const offX = Math.round(vx + (vw - vh) / 2);
        const offY = Math.round(vy + (vh - vw) / 2);
        geo = `<a:xfrm rot="${rot}"><a:off x="${offX}" y="${offY}"/><a:ext cx="${vh}" cy="${vw}"/></a:xfrm><a:prstGeom prst="${prst}">${avLst}</a:prstGeom>`;
      } else {
        const xfrmAttr = el.flipV ? ' flipV="1"' : "";
        geo = `<a:xfrm${xfrmAttr}><a:off x="${EX(el.x)}" y="${E(el.y)}"/><a:ext cx="${EX(Math.max(0.01, el.w))}" cy="${E(Math.max(0.01, el.h))}"/></a:xfrm><a:prstGeom prst="${prst}">${avLst}</a:prstGeom>`;
      }
      if (el.t === "poly") {
        const PW = 100000, PH = 100000;
        const pts = el.pts.map(([px, py]) => `<a:pt x="${Math.round(px * PW)}" y="${Math.round(py * PH)}"/>`);
        const path = `<a:path w="${PW}" h="${PH}"><a:moveTo>${pts[0]}</a:moveTo>${pts.slice(1).map(q => `<a:lnTo>${q}</a:lnTo>`).join("")}</a:path>`;
        return `<p:sp><p:nvSpPr><p:cNvPr id="${nid}" name="Line ${nid}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${EX(el.x)}" y="${E(el.y)}"/><a:ext cx="${EX(el.w)}" cy="${E(el.h)}"/></a:xfrm>` +
          `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>${path}</a:pathLst></a:custGeom><a:noFill/>` +
          `<a:ln w="${Math.round((el.width || 2) * 12700)}" cap="rnd"><a:solidFill><a:srgbClr val="${el.color}"/></a:solidFill><a:round/></a:ln></p:spPr></p:sp>`;
      }
      if (el.t === "rect") return `<p:sp><p:nvSpPr><p:cNvPr id="${nid}" name="Shape ${nid}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${geo}${fill}${line}</p:spPr></p:sp>`;
      const insX = el.tight ? 8000 : 32000, insY = el.tight ? 6000 : 20000, spc = el.tight ? 0 : 140;
      const paras = el.paras.map(q => para(q, spc)).join("");
      return `<p:sp><p:nvSpPr><p:cNvPr id="${nid}" name="Text ${nid}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${geo}${fill}${line}</p:spPr>` +
        `<p:txBody><a:bodyPr wrap="square" lIns="${insX}" tIns="${insY}" rIns="${insX}" bIns="${insY}" anchor="${el.anchor === "ctr" ? "ctr" : "t"}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`;
    };
    const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
    const tree = inner => `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${inner}</p:spTree></p:cSld>`;
    const X = s => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`;
    const files = [], n = deck.slides.length;
    const slideRels = X(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>`);
    deck.slides.forEach((s, i) => {
      id = 2;
      files.push({ name: `ppt/slides/slide${i + 1}.xml`, content: X(`<p:sld ${NS}>${tree(s.els.map(shape).join(""))}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`) });
      files.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, content: slideRels });
    });
    const P = deck.c.pal;
    const theme = X(`<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="IOSTAR Report"><a:themeElements>
<a:clrScheme name="IOSTAR"><a:dk1><a:srgbClr val="111827"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="${P.primary}"/></a:dk2><a:lt2><a:srgbClr val="${P.subHeaderBg}"/></a:lt2>
<a:accent1><a:srgbClr val="${P.headerBg}"/></a:accent1><a:accent2><a:srgbClr val="${P.secondary}"/></a:accent2><a:accent3><a:srgbClr val="${P.accent}"/></a:accent3><a:accent4><a:srgbClr val="15803D"/></a:accent4><a:accent5><a:srgbClr val="B45309"/></a:accent5><a:accent6><a:srgbClr val="B91C1C"/></a:accent6>
<a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>
<a:fontScheme name="IOSTAR"><a:majorFont><a:latin typeface="${esc(font)}"/><a:ea typeface="${esc(font)}"/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${esc(font)}"/><a:ea typeface="${esc(font)}"/><a:cs typeface=""/></a:minorFont></a:fontScheme>
<a:fmtScheme name="IOSTAR"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`);
    const lvl = `<a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:defRPr></a:lvl1pPr>`;
    const master = X(`<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>
<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${lvl}</p:titleStyle><p:bodyStyle>${lvl}</p:bodyStyle><p:otherStyle>${lvl}</p:otherStyle></p:txStyles></p:sldMaster>`);
    const layout = X(`<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank">${tree("").replace("<p:cSld>", "").replace("</p:cSld>", "")}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
    files.push({ name: "ppt/theme/theme1.xml", content: theme });
    files.push({ name: "ppt/slideMasters/slideMaster1.xml", content: master });
    files.push({ name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", content: X(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`) });
    files.push({ name: "ppt/slideLayouts/slideLayout1.xml", content: layout });
    files.push({ name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", content: X(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`) });
    files.push({ name: "ppt/presProps.xml", content: X(`<p:presentationPr ${NS}/>`) });
    files.push({ name: "ppt/viewProps.xml", content: X(`<p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`) });
    files.push({ name: "ppt/tableStyles.xml", content: X(`<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`) });
    const sldIds = deck.slides.map((s, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("");
    files.push({ name: "ppt/presentation.xml", content: X(`<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${sldIds}</p:sldIdLst><p:sldSz cx="${isWide ? 12192000 : 9905695}" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle>${lvl}</p:defaultTextStyle></p:presentation>`) });
    const presRels = [`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`]
      .concat(deck.slides.map((s, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`))
      .concat([`<Relationship Id="rId${n + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>`,
        `<Relationship Id="rId${n + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>`,
        `<Relationship Id="rId${n + 4}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>`,
        `<Relationship Id="rId${n + 5}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>`]).join("");
    files.push({ name: "ppt/_rels/presentation.xml.rels", content: X(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${presRels}</Relationships>`) });
    files.push({ name: "_rels/.rels", content: X(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`) });
    const ct = `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>` +
      `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>` +
      `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>` +
      `<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>` +
      `<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>` +
      `<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>` +
      `<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>` +
      deck.slides.map((s, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("");
    files.unshift({ name: "[Content_Types].xml", content: X(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${ct}</Types>`) });
    return ExcelSync._createZipBlob(files, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  },

  toHtml(deck) {
    const esc = escapeHtml;
    const xSc = 1.0, wide = !!deck.wide16x9;
    const px = v => (v * 96).toFixed(1) + "px";
    const pxX = v => (v * xSc * 96).toFixed(1) + "px";
    const font = (deck.c && deck.c.pal && deck.c.pal.fontName) || "맑은 고딕";
    const el = e => {
      if (e.t === "table") return ExecDeck.tableBoxes(e).map(el).join("");
      const bw = e.lineW ? `${e.lineW}pt` : "1px";
      const box = `left:${pxX(e.x)};top:${px(e.y)};width:${pxX(e.w)};height:${px(e.h)};${e.fill ? `background:#${e.fill};` : ""}${e.line ? `border:${bw} solid #${e.line};` : ""}`;
      if (e.t === "poly") return `<svg class="r" style="left:${pxX(e.x)};top:${px(e.y)};width:${pxX(e.w)};height:${px(e.h)};overflow:visible" viewBox="0 0 1000 1000" preserveAspectRatio="none"><polyline points="${e.pts.map(([a, b]) => `${(a * 1000).toFixed(1)},${(b * 1000).toFixed(1)}`).join(" ")}" fill="none" stroke="#${e.color}" stroke-width="${(e.width || 2) * 1.33}" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
      if (e.t === "rect") {
        let extra = "";
        if (e.shape === "ellipse") extra = "border-radius:50%;";
        else if (e.shape === "diamond") extra = "transform:rotate(45deg);";
        else if (e.shape === "trapezoid") extra = e.flipV ? "clip-path:polygon(0% 0%,100% 0%,92% 100%,8% 100%);" : "clip-path:polygon(8% 0%,92% 0%,100% 100%,0% 100%);";
        else if (e.shape === "rightBracket") extra = e.flipV ? "border-radius:0 0 32% 32% / 0 0 68% 68%;border-top:none;" : "border-radius:32% 32% 0 0 / 68% 68% 0 0;border-bottom:none;";
        else if (e.shape === "round") extra = e.pill ? "border-radius:999px;" : "border-radius:5px;";
        return `<div class="r" style="${box}${extra}"></div>`;
      }
      const ps = e.paras.map(q => `<p style="font-size:${q.size}pt;${q.bold ? "font-weight:700;" : ""}color:#${q.color};text-align:${q.align === "ctr" ? "center" : q.align === "r" ? "right" : "left"};${q.bullet ? "padding-left:11pt;text-indent:-8pt;" : ""}">${q.bullet ? "• " : ""}${esc(q.text)}</p>`).join("");
      return `<div class="t" style="${box}justify-content:${e.anchor === "ctr" ? "center" : "flex-start"};">${ps}</div>`;
    };
    const slides = deck.slides.map(s => `<section class="slide">${s.els.map(el).join("")}</section>`).join("");
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(deck.c.docNo)}</title><style>
@page { size: ${wide ? 13.333 : 10.833}in 7.5in; margin: 0; }
/* debt-ok: 내보내는 HTML 파일 (테마 없음) */ html, body { margin: 0; padding: 0; background: #e5e7eb; font-family: "${font}", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; }
/* debt-ok: 내보내는 HTML 파일 (테마 없음) */ .slide { position: relative; width: ${wide ? 1280 : 1040}px; height: 720px; margin: 16px auto; background: #fff; overflow: hidden; page-break-after: always; break-after: page; box-shadow: 0 2px 10px rgba(0,0,0,.15); }
.r, .t { position: absolute; box-sizing: border-box; }
.t { display: flex; flex-direction: column; padding: 2px 4px; overflow: hidden; }
.t p { margin: 0 0 1.5pt; line-height: 1.24; word-break: keep-all; overflow-wrap: anywhere; }
/* debt-ok: 내보내는 HTML 파일 (테마 없음) */ .bar { position: sticky; top: 0; background: #191D24; color: #fff; padding: 10px 16px; font: 13px sans-serif; z-index: 5; }
/* debt-ok: 내보내는 HTML 파일 (테마 없음) */ @media print { html, body { background: #fff; } .slide { margin: 0; box-shadow: none; } .bar { display: none; } }
</style></head><body><div class="bar">종합보고서 미리보기 (Executive A4 · ${esc(ExecDeck.design(deck.opt.design).name)}) — 인쇄 창에서 [PDF로 저장]으로 저장할 수 있습니다.</div>${slides}</body></html>`;
  },

  week() { return ExecReport.week(); },
  downloadPptx(weekNum) {
    try {
      if (DeckTemplate.hasCustom && DeckTemplate.hasCustom()) {
        return DeckTemplate.fillAndDownload(weekNum || this.week());
      }
      const deck = this.build(weekNum || this.week());
      if (!deck) return showToast("⚠️ 보고 주차를 찾을 수 없습니다.");
      const name = deck.c.fileName;
      ExcelSync._triggerDownload(this.toPptxBlob(deck), name);
      showToast(`📽 [주간보고서 PPT] ${name} 다운로드 완료 (${deck.slides.length}장)`);
      return name;
    } catch (err) {
      console.error("[ExecDeck.downloadPptx]", err);
      showToast("⚠️ PPT 생성 오류: " + (err && err.message || err), "error");
    }
  },
  openPreview(weekNum) {
    const deck = this.build(weekNum || this.week());
    if (!deck) return showToast("⚠️ 보고 주차를 찾을 수 없습니다.");
    const w = window.open("", "_blank");
    if (!w) return showToast("⚠️ 팝업이 차단되어 미리보기 창을 열 수 없습니다.");
    w.document.open(); w.document.write(this.toHtml(deck)); w.document.close();
  }
};
window.ExecDeck = ExecDeck;

// =============================================================================
// 보고 > 보고서 설정 & 종합보고서 출력: 4개 테마 · 4종 로드맵 스타일 · 항목 선택
// =============================================================================
var DeckSettings = {
  render() {
    const sb = document.getElementById("deckSectionBox");
    const db = document.getElementById("deckDesignBox");
    const rb = document.getElementById("deckRoadmapStyleBox");
    const o = ExecDeck.options();
    if (sb) {
      sb.innerHTML = `<label class="deck-section is-fixed"><input type="checkbox" checked disabled> 표지</label>`
        + ExecDeck.SECTIONS.filter(x => !x.pm || AuthManager.canAccessTab(AuthManager.getCurrentRole(), "tab-staffing")).map(x => `<label class="deck-section"><input type="checkbox"${o.sections.indexOf(x.k) !== -1 ? " checked" : ""} data-change="DeckSettings.toggleSection" data-change-args="${UiEvents.args(x.k, "$checked")}"> ${escapeHtml(x.l)}</label>`).join("");
      if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(sb);
    }
    if (db) {
      db.innerHTML = ExecDeck.DESIGNS.map(d => `<button type="button" class="deck-design${o.design === d.id ? " active" : ""}" data-design="${d.id}" data-click="DeckSettings.setDesign" data-click-args="${UiEvents.args(d.id)}">
        ${d.isCustom
          ? `<span class="deck-thumb deck-thumb-custom"><span class="dt-custom-plus">＋</span></span>`
          : `<span class="deck-thumb"><i class="dt-a"></i><i class="dt-b"></i><i class="dt-c"></i><i class="dt-d"></i></span>`}
        <b>${escapeHtml(d.name)}</b><small>${escapeHtml(d.note)}</small></button>`).join("");
      if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(document.getElementById("deckSetCard"));
    }
    const cSec = document.getElementById("deckCustomSection");
    if (cSec) cSec.style.display = o.design === "custom" ? "" : "none";
    if (rb) {
      rb.innerHTML = ExecDeck.ROADMAP_STYLES.map(r => `<button type="button" class="deck-preset${o.roadmapStyle === r.id ? " active" : ""}" data-click="DeckSettings.setRoadmapStyle" data-click-args="${UiEvents.args(r.id)}">
        <b>${escapeHtml(r.name)}</b><small>${escapeHtml(r.note)}</small></button>`).join("");
    }
    const lb = document.getElementById("deckRoadmapLevelBox");
    if (lb) {
      const gantt = o.roadmapStyle === "gantt";   // Gantt 막대는 단계만 그리므로 고를 것이 없음
      lb.innerHTML = ExecDeck.ROADMAP_LEVELS.map(r => `<button type="button" class="deck-preset${!gantt && o.roadmapLevel === r.id ? " active" : ""}"${gantt ? " disabled" : ""} data-click="DeckSettings.setRoadmapLevel" data-click-args="${UiEvents.args(r.id)}">
        <b>${escapeHtml(r.name)}</b><small>${escapeHtml(r.note)}</small></button>`).join("");
      I18N.translateTree(lb);
    }
    const zb = document.getElementById("deckSizeBox");
    if (zb) {
      zb.innerHTML = ExecDeck.SIZES.map(z => `<button type="button" class="deck-preset${o.size === z.id ? " active" : ""}" data-click="DeckSettings.setSize" data-click-args="${UiEvents.args(z.id)}">
        <b>${escapeHtml(z.name)}</b><small>${escapeHtml(z.note)}</small></button>`).join("");
      I18N.translateTree(zb);
    }
    if (DeckTemplate.renderSettings) DeckTemplate.renderSettings();
    if (MeetingTemplate.renderSettings) MeetingTemplate.renderSettings();
  },
  _done(msg) { this.render(); if (ReportTabs.cur === "deck") ReportTabs.renderDeck(); showToast(msg); },
  setPreset(id) {
    const x = ExecDeck.preset(id); if (!x) return;
    ExecDeck.saveOptions({ preset: x.id, sections: x.sections.slice() });
    this._done(`📽 종합보고서 구성: ${x.name}`);
  },
  toggleSection(k, checked) {
    const cur = ExecDeck.options().sections.filter(s => s !== k);
    if (checked) cur.push(k);
    const same = ExecDeck.PRESETS.find(x => x.sections.length === cur.length && x.sections.every(s => cur.indexOf(s) !== -1));
    ExecDeck.saveOptions({ preset: same ? same.id : "custom", sections: cur });
    this._done(`📽 종합보고서 구성: ${same ? same.name : "직접 선택"} (장표 종류 ${cur.length + 1}개)`);
  },
  setDesign(id) {
    const d = ExecDeck.design(id);
    ExecDeck.saveOptions({ design: d.id });
    this._done(`🎨 종합보고서 테마: ${d.name}`);
  },
  setRoadmapStyle(id) {
    const r = ExecDeck.roadmapStyle(id);
    ExecDeck.saveOptions({ roadmapStyle: r.id });
    this._done(`🗺️ 로드맵 표시 방식: ${r.name}`);
  },
  setRoadmapLevel(id) {
    const r = ExecDeck.roadmapLevel(id);
    ExecDeck.saveOptions({ roadmapLevel: r.id });
    this._done(I18N.tf("🗺️ 로드맵 표시 레벨: {s}", { s: I18N.t(r.name) }));
  },
  setSize(id) {
    const z = ExecDeck.SIZES.find(x => x.id === id) || ExecDeck.SIZES[0];
    ExecDeck.saveOptions({ size: z.id });
    this._done(I18N.tf("📐 주간보고 PPT 장 크기: {s}", { s: I18N.t(z.name) }));
  },
  preview() { if (DeckTemplate.hasCustom()) return DeckTemplate.previewMapping(ReportTabs.deckWeek()); ExecDeck.openPreview(); }
};
window.DeckSettings = DeckSettings;

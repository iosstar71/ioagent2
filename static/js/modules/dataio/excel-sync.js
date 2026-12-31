const ExcelSync = {
  // =========================================================================
  // Excel & Word DOCX 통합 시각 테마 및 폰트 팔레트
  // =========================================================================
  // 엑셀 · 워드 양식 색상 3가지 (한 곳에서 정의 — 설정 화면 선택 상자도 여기서 그려짐)
  //  예전 값: Official Navy · Office Blue → Navy / Office Gray · Matte Slate → Gray / Office Green → Mint
  EXPORT_THEME_DEFS: [
    { id: "Navy", name: "Navy — 네이비 (보고서 표준, 기본)", pal: { primary: "1E3A8A", secondary: "2563EB", accent: "0284C7", headerBg: "1E3A8A", subHeaderBg: "EEF2F8", border: "B4C2DC", headerTextColor: "FFFFFF" } },
    { id: "Gray", name: "Gray — 그레이 (흑백 인쇄에 무난)", pal: { primary: "3A3A3A", secondary: "595959", accent: "7F7F7F", headerBg: "595959", subHeaderBg: "F2F2F2", border: "BFBFBF", headerTextColor: "FFFFFF" } },
    { id: "Mint", name: "Mint — 민트 (파스텔)", pal: { primary: "2F7D6B", secondary: "4FA08C", accent: "7CC4B0", headerBg: "BFE3D6", subHeaderBg: "EEF8F4", border: "BFDDD3", headerTextColor: "1F4D43" } }
  ],
  get EXPORT_THEMES() { return this.EXPORT_THEME_DEFS.map(t => t.id); },
  fillExportThemeSelect(sel) {
    if (sel) sel.innerHTML = this.EXPORT_THEME_DEFS.map(t => `<option value="${t.id}">${t.name}</option>`).join("");
  },
  // 내려받는 파일 이름 표준: {약칭}_{대상}[_범위…]_{기준일 yyyyMMdd}.{확장자} — 자료 · 백업 파일
  //  (주간보고는 WeeklyExport 의 주차 규칙) — 공백·괄호·특수문자 없이
  //  보고서: [약칭] 프로젝트명_{대상}[_범위…][_그 일의 날짜(회의일)]_{내려받은 날 yyyyMMdd} — 빈칸 · 대괄호는 그대로
  reportName(kind, parts, ext, eventDate) {
    const clean = v => String(v === undefined || v === null ? "" : v).replace(/[\\/:*?"<>|\r\n\t]+/g, "_").replace(/\s+/g, " ").trim();
    const mid = (parts || []).map(clean).filter(Boolean);
    if (eventDate) mid.push(clean(String(eventDate).replace(/-/g, "")));
    return [ProjectCode.fileHead(), clean(kind)].concat(mid, [DayUtil.today().replace(/-/g, "")]).join("_") + "." + (ext || "xlsx");
  },
  stdName(kind, parts, ext, stamp) {
    const safe = v => String(v === undefined || v === null ? "" : v).replace(/[\\/:*?"<>|\[\]()~{}#%&+=,;'`!@$^]+/g, "_").replace(/\s+/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "");
    const pid = ProjectContext.current;
    const code = safe((projectConfig.fileCode) || (pid && pid !== "DEFAULT" ? pid : "") || "PRJ").slice(0, 20) || "PRJ";
    const day = safe(stamp || String((projectConfig.reportDate) || DayUtil.today()).replace(/-/g, ""));
    const mid = (parts || []).map(safe).filter(x => x && x !== "ALL" ? true : x === "ALL").filter(Boolean);
    return [code, safe(kind)].concat(mid).concat(day ? [day] : []).join("_") + "." + (ext || "xlsx");
  },
  normalizeExportTheme(v) {
    const r = String(v || "");
    if (this.EXPORT_THEMES.indexOf(r) !== -1) return r;
    if (/Mint|Emerald|Teal|Green|Pastel/i.test(r)) return "Mint";
    if (/Matte|Brown|Mocha|Sepia|Charcoal|Slate|Gray|Grey/i.test(r)) return "Gray";
    return "Navy";
  },
  getExportThemePalette() {
    const expCfg = (projectConfig.exportSettings) ? projectConfig.exportSettings : {};
    // Unified export theme takes absolute precedence
    const rawTheme = expCfg.exportTheme || expCfg.unifiedTheme || expCfg.xlsxTheme || expCfg.docxTheme || "Official Blue";
    const fontSize = parseInt(expCfg.exportFontSize || expCfg.docxFontSize || expCfg.xlsxFontSize, 10) || 10;
    const fontName = expCfg.exportFont || expCfg.docxFont || expCfg.xlsxFont || "맑은 고딕";

    const themeName = this.normalizeExportTheme(rawTheme);
    const t = this.EXPORT_THEME_DEFS.find(x => x.id === themeName).pal;
    const { primary, secondary, accent, headerBg, subHeaderBg, border, headerTextColor } = t;
    const isPastel = false;
    return { themeName, fontSize, fontName, primary, secondary, accent, headerBg, subHeaderBg, border, headerTextColor, isPastel };
  },

  // 목록(산출물 · 요구사항 · VOC · 결함 · 패치 · 외부 의존)의 열 · 머리글 별칭은 목록 정의 표(core/lists.js cols)에서 — ListKit.installExcel 이 채움 (null 자리)
  TAB_SCHEMAS: {
    // 프로젝트 기준정보 (설정 행 단위)
    config: [
      { key: "category", label: "설정구분", width: 18 },
      { key: "key", label: "설정키/코드", width: 22 },
      { key: "value", label: "설정값/명칭", width: 32 },
      { key: "extra1", label: "세부속성1(가중치/요일)", width: 22 },
      { key: "extra2", label: "세부속성2(산출물/비고)", width: 32 },
      { key: "extra3", label: "세부속성3(매칭키워드)", width: 36 }
    ],
    // 작업자 목록
    users: [
      { key: "empNo", label: "멤버 ID(ID)", width: 16 },
      { key: "name", label: "성명", width: 16 },
      { key: "role", label: "권한 등급(SYS_ADMIN/PM/LEAD/MEMBER)", width: 30 },
      { key: "subsystem", label: "담당서브시스템", width: 18 },
      { key: "dept", label: "소속부서/담당역할", width: 38 },
      { key: "lang", label: "언어(ko/en)", width: 12 }
    ],
    subsystems: [
      { key: "domain", label: "도메인(상위그룹)", width: 18 },
      { key: "code", label: "서브시스템코드", width: 18 },
      { key: "name", label: "서브시스템명", width: 20 },
      { key: "type", label: "프로젝트유형(SDLC/REQ)", width: 22 },
      { key: "sdlcCode", label: "SDLC타입코드", width: 16 },
      { key: "weight", label: "가중치(%)", width: 12, num: true },
      { key: "pm", label: "담당자", width: 14 },
      { key: "desc", label: "Task개요", width: 42 }
    ],
    wbs: null,   // WBS 칸 정의 한 곳: modules/wbs/wbs-cols.js (WbsCols.install)
    deliverables: null,
    req: null,
    voc: null,
    defects: null,
    patch: null,
    dep: null,
  },

  cellOf(kind, c, r) { return c.value ? c.value(r) : c.num ? (isNaN(parseFloat(r[c.key])) ? 0 : parseFloat(r[c.key])) : this.formatExportCell(kind, c.key, ListKit.excelValue(kind, r, c.key)); },
  // 두 행이 엑셀에서 같은 줄인가 — 계산 칸은 빼고 보이는 값으로 (담당자는 이름, 빈칸과 없는 칸은 같음). 올리기 미리 보기의 「수정 N건」
  sameLine(kind, a, was) {
    const skip = kind !== "wbs" ? [] : was.isLeaf ? RowMerge.SKIP : RowMerge.ROLLUP, text = v => String(v === undefined || v === null ? "" : v).trim();
    return (this.TAB_SCHEMAS[kind] || []).filter(c => !skip.includes(c.key)).every(c => text(this.cellOf(kind, c, a)) === text(this.cellOf(kind, c, was)));
  },

  // 전체 엑셀 통합 파일의 묶음 = 자료 종류(datasets.js io) 중 wb 가 있는 것, 시트 이름도 io 한 곳
  get SECTION_META() { return DataSets.ioList().filter(io => io.wb).map(io => ({ key: io.k, sheetName: io.sheet })); },

  // 내보낼 열 — WBS 는 엑셀 편집 창과 같은 순서 (사람마다 정한 순서 포함), 받은 파일을 그대로 복사해 붙일 수 있게
  outCols(kind) { const s = this.TAB_SCHEMAS[kind] || []; return kind === "wbs" ? WbsSheetCols.outCols(s) : s; },
  // 시트 한 장의 행: 머리줄 + 자료 줄 — 숫자 칸(num)은 숫자로, 목록 칸은 목록이 정한 값(ListKit.excelValue) · 날짜 꼴(formatExportCell)
  //  모든 엑셀 내려받기(화면별 · 자료 내려받기 · 통합 파일 · 서브시스템 파일)가 이것 하나로 씀
  sheetRows(kind, records, opts = {}) {
    const schema = this.outCols(kind);
    const head = [{ cells: schema.map(c => c.label), styleId: 1, height: 24 }];
    return head.concat((records || []).map(r => ({
      cells: schema.map(c => this.cellOf(kind, c, r)),
      styleId: opts.rootStyle && opts.rootStyle(r) ? 3 : 2, height: 20
    })));
  },

  // 헤더 별칭 매핑 (화면 테이블 복사본이나 변형된 헤더도 자동 인식)
  HEADER_ALIASES: {
    users: {
      empNo: ["멤버 ID(id)", "멤버 ID", "멤버 ID (멤버 선택 id)", "작업자 ID(id)", "작업자 ID", "작업자 ID (작업자 선택 id)", "사번(id)", "사번", "id", "empno"],
      name: ["성명", "이름", "작업자명", "사용자명", "name"],
      role: ["권한 등급(sys_admin/pm/lead/member)", "권한 등급(sys_admin/pm/member)", "권한 등급", "권한", "시스템 권한 등급", "role"],
      subsystem: ["담당서브시스템", "담당 서브시스템", "서브시스템", "subsystem"],
      dept: ["소속부서/담당역할", "소속 부서 / 담당 역할", "부서", "역할", "dept"],
      lang: ["언어(ko/en)", "언어", "language", "lang"]
    },
    config: {
      category: ["설정구분", "구분", "카테고리", "category"],
      key: ["설정키/코드", "설정키", "코드", "key"],
      value: ["설정값/명칭", "설정값", "명칭", "value"],
      extra1: ["세부속성1(가중치/요일)", "세부속성1", "extra1"],
      extra2: ["세부속성2(산출물/비고)", "세부속성2", "extra2"],
      extra3: ["세부속성3(매칭키워드)", "세부속성3", "extra3"]
    },
    subsystems: {
      domain: ["분야", "분야(상위그룹)", "상위분야", "그룹", "도메인", "domain"],
      code: ["서브시스템코드", "코드", "서브시스템 코드/명", "code"],
      name: ["서브시스템명", "서브시스템", "시스템명", "name"],
      type: ["프로젝트유형(sdlc/req)", "프로젝트유형", "프로젝트 관리 유형", "유형", "type"],
      sdlcCode: ["sdlc타입코드", "sdlc코드", "sdlc타입", "sdlccode"],
      weight: ["가중치(%)", "가중치", "weight"],
      pm: ["담당자", "담당자/pm", "pm", "담당pm"],
      desc: ["과업개요", "서브시스템 개요 및 과업 범위", "개요", "설명", "desc"]
    },
    wbs: null,
    deliverables: null,
    req: null,
    voc: null,
    defects: null,
    patch: null,
    dep: null,
  },

  // 무시할 UI 전용 계산 컬럼 (화면 표 복사 시 자동 스킵)
  IGNORED_HEADERS: new Set([
    "삭제", "하위·동위 추가 / 순서 / 삭제", "연계 Task 수", "실적 진척률", "평균 실적(%)", "Baseline 시작일", "Baseline 종료일"
  ]),


  // 날짜 칸 읽기: 읽을 수 없는 값이면 undefined — 있던 값을 두고(없으면 비움), 어떤 값이었는지 한 번에 모아 알림
  readDate(val) { return this._readable(DayUtil.parse(val), val, "⚠️ 날짜로 읽을 수 없는 값 {n}개는 넣지 않았습니다: {v} — 2026-06-01 꼴로 고쳐 다시 올려 주세요."); },
  // 숫자 칸 읽기: 규칙 · 알림은 날짜와 같음
  readNum(val) { return this._readable(NumUtil.parse(val), val, "⚠️ 숫자로 읽을 수 없는 값 {n}개는 넣지 않았습니다: {v} — 50 또는 50% 꼴로 고쳐 다시 올려 주세요."); },
  readLevel(val) { return this._readable(WbsCols.level(val) || null, val, "⚠️ 레벨로 읽을 수 없는 값 {n}개는 넣지 않았습니다: {v} — 1~5 로 고쳐 다시 올려 주세요."); },
  _bad: {},   // 알림 글 → 읽지 못한 값들
  _readable(got, val, msg) {
    if (got !== null) return got;
    (this._bad[msg] = this._bad[msg] || []).push(String(val).trim().slice(0, 20));
    clearTimeout(this._badTimer);
    this._badTimer = setTimeout(() => {
      const all = this._bad;
      this._bad = {};
      Object.keys(all).forEach(m => showToast(I18N.tf(m, { n: all[m].length, v: [...new Set(all[m])].slice(0, 5).join(", ") }), "warning"));
    }, 800);
    return undefined;
  },
  normalizeDate(val) { return this.readDate(val) || ""; },
  isNumCol(kind, k) { return kind === "wbs" ? ["weight", "weightScore", "pProg", "aProg"].includes(k) : kind === "subsystems" && k === "weight"; },
  isDateCol(k) { return /Date/.test(k) || ["pStart", "pEnd", "aStart", "aEnd"].includes(k); },

  // [보안 강화] 엑셀 수식/DDE 인젝션(=, +, -, @로 시작하는 악성 명령어) 방어
  sanitizeFormulaInjection(val) {
    if (typeof val !== "string" || !val) return val;
    if (/^[=+@]/.test(val) || (/^-[a-zA-Z]/.test(val))) {
      return "'" + val;
    }
    return val;
  },

  // 읽은 칸의 글 — 내보낼 때 앞에 붙인 안전 표시(')는 뗌 (그대로 두면 내려받아 올릴 때 글자가 하나 늘어남)
  cellText(v) { return String(v === undefined || v === null ? "" : v).trim().replace(/^'(?=[=+@]|-[a-zA-Z])/, ""); },
  // 시각 칸 → "HH:MM" (엑셀에서 고치면 하루의 비율 0.4166… 로 바뀜), 읽을 수 없으면 undefined
  readTime(v) {
    const s = this.cellText(v);
    if (!s) return "";
    const p = /^(\d{1,2}):(\d{2})/.exec(s);
    if (!p && !/^0?\.\d+$|^0$/.test(s)) return undefined;
    const min = p ? +p[1] * 60 + +p[2] : Math.round(parseFloat(s) * 1440);
    return min < 1440 ? `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}` : undefined;
  },

  formatExportCell(tabKey, colKey, rawVal) {
    let val = rawVal !== undefined && rawVal !== null ? rawVal : "";
    // 엑셀에서 진짜 날짜 칸이 되도록 YYYY-MM-DD 로 (날짜가 아닌 글자는 그대로 보임)
    if (this.isDateCol(colKey) && val) val = DayUtil.parse(val) || val;
    return this.sanitizeFormulaInjection(val);
  },

  getTabData(tabKey) { const io = DataSets.io(tabKey); return (io && DataRegistry.get(io.data)) || []; },   // 자료 종류 → 자료 묶음 (datasets.js io)

  _crc32(bytes) {
    const table = this._getCrcTable();
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  },

  // opts.logged: 서버가 이미 허가 · 기록한 파일 (Workgroup 다운로드 제한 — download-guard.js 가 봄)
  /** @param {Blob} blob @param {string} filename @param {{ logged?: boolean }} [opts] */
  _triggerDownload(blob, filename, opts) {
    // 윈도우 파일명 금지문자 치환 및 다운로드 안정화
    const safeName = String(filename || "download").replace(/[\\/:*?"<>|\r\n\t]+/g, "_").replace(/\s+/g, " ").trim() || "download";
    // [Local] 자료 파일을 PC 에 받은 때를 기억 (백업 알림용)
    if (/백업|종합본|마스터|자료|내변경|작업|프로젝트|latest/.test(safeName)) { try { AppStore.setItem("PPRJMGMT_LAST_FILE_SAVE", String(Date.now())); } catch (e) {} }
    // 엑셀 · 워드 · PPT 는 압축 없이 만들어지므로 내려 주기 직전에 압축 (ZipPack — 모르는 형식이면 그대로)
    if (/\.(xlsx|docx|pptx)$/i.test(safeName) && ZipPack.supported()) {
      ZipPack.compress(blob).then(b => this._saveBlob(b, safeName));
      return;
    }
    this._saveBlob(blob, safeName);
  },

  _saveBlob(blob, safeName) {
    if (window.navigator && typeof window.navigator.msSaveOrOpenBlob === "function") {
      window.navigator.msSaveOrOpenBlob(blob, safeName);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = safeName;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 4000);
  },

  // ---------------------------------------------------------------------------
  // 5. 엑셀 올리기 핸들러 (통합 마스터 워크북 & 개별 탭 업로드)
  // ---------------------------------------------------------------------------
};

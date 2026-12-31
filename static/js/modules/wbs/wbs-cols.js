// =============================================================================
// WBS 칸 정의 (한 곳) — WbsCols
// -----------------------------------------------------------------------------
//  WBS 표 · Gantt 는 나무 구조 · 막대라 목록 공통 엔진(ListKit)을 쓰지 않지만, 칸 이름 · 별칭은 여기 하나만 둔다
//  (같은 칸을 화면 · 상세 패널 · 엑셀 · 엑셀식 편집에서 다른 이름으로 부르지 않게 — 2026-12 사용자 「같은 기능은 같은 구조」)
//   쓰는 곳: WBS 표 머리글(data-wbs-col) · 상세 패널 · 엑셀 내려받기/올리기(ExcelSync.TAB_SCHEMAS.wbs · HEADER_ALIASES.wbs)
//           · 엑셀식 편집(WbsSheetEditor 의 열 = SHEET 순서)
//  k 자료 칸 · label 이름 · aliases 예전 · 다른 이름(읽기) · num 엑셀에 숫자로 · excel 엑셀 열 너비(없으면 엑셀에 없음)
//  sheet 엑셀식 편집 { w 화면 너비(공통 lw-* 클래스에 있는 값), xw 엑셀 너비, type, label · aliases(그 화면만) } · value 엑셀에 쓸 값(행 → 값)
// =============================================================================
var WbsCols = {
  COLS: [
    { k: "id", label: "ID", aliases: ["wbs id", "wbsid", "번호"], excel: 12, sheet: { w: 96, xw: 12 } },
    { k: "level", label: "레벨", aliases: ["레벨 / 단계이동", "level", "lvl", "단계레벨", "계층", "레벨15"], num: true, excel: 8, sheet: { w: 60, xw: 8, type: "level" } },
    { k: "system", label: "서브시스템", aliases: ["서브시스템 (l1)", "서브시스템(l1)", "서브시스템명", "시스템", "파트", "system", "subsystem"], excel: 16, sheet: { w: 110, xw: 14, type: "system" } },
    { k: "name", label: "Task", aliases: ["작업명", "Task명", "태스크명", "task", "name", "과업명", "작업내용", "내용", "제목", "taskname"], excel: 34, sheet: { w: 260, xw: 36 } },
    // 최하위 Task 의 점수 (자동 보정 모드, 빈 칸 = 1). 상위 Task 는 비움
    { k: "weightScore", label: "가중치 점수", aliases: ["점수", "weightscore"], excel: 12, value: t => (t.isLeaf && (parseInt(t.level, 10) || 1) > 2 ? WBSEngine.scoreOf(t) : ""),
      sheet: { w: 80, xw: 12, type: "weight", aliases: ["가중치", "weight"] } },
    { k: "reqId", label: "요구사항 ID", aliases: ["요구사항id", "req id", "reqid", "req", "요구사항", "REQ ID"], excel: 16, sheet: { w: 110, xw: 15 } },
    { k: "pStart", label: "계획 시작", aliases: ["계획시작일", "계획시작", "계획 시작일", "pstart", "시작일", "planstart"], excel: 16, sheet: { w: 105, xw: 13, type: "date" } },
    { k: "pEnd", label: "계획 종료", aliases: ["계획종료일", "계획종료", "계획 종료일", "pend", "종료일", "planend"], excel: 16, sheet: { w: 105, xw: 13, type: "date" } },
    { k: "aStart", label: "실제 시작", aliases: ["실제 시작일", "실제시작일", "실제시작", "실적시작일", "실적시작", "실적 시작일", "astart", "actualstart"], excel: 16, sheet: { w: 105, xw: 13, type: "date" } },
    { k: "aEnd", label: "실제 종료", aliases: ["실제 종료일", "실제종료일", "실제종료", "실적종료일", "실적종료", "실적 종료일", "aend", "actualend"], excel: 16, sheet: { w: 105, xw: 13, type: "date" } },
    { k: "aProg", label: "실적(%)", aliases: ["실적진척율", "실적진척률", "실적", "진척률", "진도율", "progress", "aprog"], num: true, excel: 11, sheet: { w: 70, xw: 10, type: "prog" } },
    { k: "owner", label: "담당자", aliases: ["담당", "작업자", "owner"], excel: 14, value: t => Who.name(t.owner), sheet: { w: 90, xw: 13 } },
    { k: "output", label: "산출물", aliases: ["산출물 / 조치계획", "산출물/조치계획", "산출물/조치", "조치계획", "비고", "산출물조치", "산출물조치계획", "deliverable", "output"], excel: 24, sheet: { w: 150, xw: 24 } },
    { k: "pred", label: "선행 Task", aliases: ["선행task", "선행", "선행 작업", "선행작업", "predecessor", "pred"], excel: 16, sheet: { w: 105, xw: 14 } },
    // 여기부터는 엑셀 편집(붙여넣기)에 없는 칸 — 내려받은 엑셀에서도 맨 뒤 (앞쪽은 SHEET 와 같은 순서 · 같은 이름)
    { k: "weight", label: "가중치(%)", aliases: ["weight"], num: true, excel: 12, value: t => (WbsCols._auto() && (parseInt(t.level, 10) || 1) > 2 ? "" : t.weight) },
    { k: "pProg", label: "계획(%)", aliases: ["계획진척율", "계획진척률", "계획", "pprog"], num: true, excel: 11 },
    // L2(단계) Task 가 연결된 표준 단계 — 엑셀 왕복에서 빠지지 않게 이름으로 쓰고, 읽을 때 key 로 (WBSEngine.fillPhaseKeys)
    { k: "phaseKey", label: "표준 단계", aliases: ["표준단계", "단계 매핑", "phasekey"], excel: 14, value: t => ((parseInt(t.level, 10) || 1) === 2 ? ((WBSEngine.phaseOfL2(t) || {}).name || "") : "") },
  ],
  // 엑셀식 편집의 기본 열 순서 (사람마다 바꾼 순서는 wbs-sheet-cols.js)
  SHEET: ["id", "level", "system", "name", "weightScore", "reqId", "pStart", "pEnd", "aStart", "aEnd", "aProg", "owner", "output", "pred"],

  col(k) { return this.COLS.find(c => c.k === k) || null; },
  label(k) { const c = this.col(k); return c ? c.label : k; },
  // 엑셀 열 (ExcelSync.sheetRows 모양)
  excelCols() { return this.COLS.filter(c => c.excel).map(c => Object.assign({ key: c.k, label: c.label, width: c.excel }, c.num ? { num: true } : {}, c.value ? { value: c.value } : {})); },
  // 레벨 칸 글자(3 · L3 · 레벨 3) → 1~5, 읽을 수 없으면 0 (붙여넣기 · 엑셀 올리기 공통)
  level(v) { const m = /^(?:L|Lv|Level|레벨)?\s*\.?\s*(\d+)(?:\.0+)?\s*(?:레벨|단계)?$/i.exec(String(v ?? "").trim()); return m ? Math.max(1, Math.min(5, +m[1])) : 0; },
  // 레벨 칸이 비었거나 읽을 수 없을 때: 번호의 깊이(2.1.3 → 3), 번호도 없으면 0
  levelOfId(id) { const m = /(\d+(?:\.\d+)*)\s*$/.exec(String(id || "")); return m ? Math.min(5, m[1].split(".").length) : 0; },
  _auto() { return typeof projectConfig === "undefined" || WBSEngine.weightMode() !== "MANUAL"; },   // debt-ok: 파일을 읽을 때(install)는 프로젝트 자료가 아직 없음
  //  「가중치」만 적힌 열: 자동 보정이면 Task 가중치(점수) — 붙여넣기와 같음, 수동이면 가중치(%)
  excelAliases() { const o = {}; this.COLS.filter(c => c.excel).forEach(c => { o[c.k] = [c.label].concat(c.aliases || []).map(a => a.toLowerCase()); }); o[this._auto() ? "weightScore" : "weight"].push("가중치"); return o; },
  // 엑셀식 편집 열 (WbsSheetEditor 모양)
  /** @returns {any[]} */
  sheetCols() {
    return this.SHEET.map(k => {
      const c = this.col(k), s = /** @type {any} */ (c.sheet || {});
      return Object.assign({ key: k, label: s.label || c.label, width: s.w, excelW: s.xw, aliases: (s.aliases || []).concat(c.aliases || []).concat([c.label]) }, s.type ? { type: s.type } : {});
    });
  },
  // WBS 표 머리글: <th data-wbs-col="pStart"> 자리에 이름
  paintHead(root) { (root || document).querySelectorAll("th[data-wbs-col]").forEach(th => { th.textContent = I18N.t(this.label(th.getAttribute("data-wbs-col"))); }); },
  install() {
    if (ExcelSync.TAB_SCHEMAS.wbs !== null) return;
    ExcelSync.TAB_SCHEMAS.wbs = this.excelCols();
    ExcelSync.HEADER_ALIASES.wbs = this.excelAliases();
  }
};
WbsCols.install();
WbsCols.paintHead();   // 화면 HTML 은 이미 읽힘 (스크립트는 문서 끝)
window.WbsCols = WbsCols;

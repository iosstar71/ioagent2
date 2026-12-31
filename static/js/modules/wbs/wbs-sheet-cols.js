// =============================================================================
// WBS 엑셀 편집 — 열 순서 (WbsSheetCols): 쓰는 엑셀 양식과 같은 순서로 화면 · 붙여넣기 · 복사 · [엑셀 다운로드]
// -----------------------------------------------------------------------------
//  - 사람마다 따로, 이 브라우저에 (AppStore — 프로젝트 자료가 아님). 기본 순서면 저장하지 않음
//  - 목록 한 줄 { k: WBS 칸(WbsCols), as: 내 엑셀의 머리글 이름 }, k 가 비면 「건너뛸 칸」(양식에만 있는 열 — 자리만 차지하고 값은 넣지 않음)
//    WBS 칸은 늘 모두 한 번씩: 양식에 없는 칸은 맨 뒤 (자료가 빠지지 않게)
//  - 머리글 맞추기(match)는 붙여넣기(WbsSheetEditor)와 같은 함수
// =============================================================================
var WbsSheetCols = {
  KEY: "WBS_SHEET_COLS_",
  BODY: "wscBody",
  _list: [],    // 창에서 고치는 중인 목록
  _msg: "",

  _key() { return this.KEY + ((AuthManager.currentUser || {}).empNo || "_"); },
  norm(s) { return String(s || "").replace(/\s+/g, "").replace(/[()·_/\-:%]/g, "").toLowerCase(); },
  base() { return WbsCols.SHEET.map(k => ({ k, as: "" })); },
  isBase(list) { return list.length === WbsCols.SHEET.length && list.every((x, i) => x.k === WbsCols.SHEET[i] && !x.as); },
  // 저장한 목록 → 쓸 수 있는 목록 (모르는 칸 · 두 번 나온 칸은 빼고, 빠진 칸은 맨 뒤에)
  clean(saved) {
    const seen = new Set(), out = [];
    (Array.isArray(saved) ? saved : []).forEach(x => {
      const k = String((x && x.k) || ""), as = String((x && x.as) || "").trim();
      if (k && (!WbsCols.SHEET.includes(k) || seen.has(k))) return;
      if (k) seen.add(k);
      out.push({ k, as });
    });
    return out.concat(this.base().filter(x => !seen.has(x.k)));
  },
  load() {
    let saved = null;
    try { saved = JSON.parse(AppStore.getItem(this._key()) || "null"); } catch (e) { console.warn("[WbsSheetCols] saved order unreadable", e); }
    return this.clean(saved);
  },
  store(list) {
    if (this.isBase(list)) AppStore.removeItem(this._key());
    else AppStore.setItem(this._key(), JSON.stringify(list));
  },
  // 편집 창의 열 (WbsCols.sheetCols 모양 + 건너뛸 칸)
  cols(list) {
    const of = new Map(WbsCols.sheetCols().map(c => [c.key, c]));
    return list.map((x, i) => (x.k ? Object.assign({}, of.get(x.k), { as: x.as }) : { key: "_x" + i, label: x.as, as: x.as, skip: true, width: 80, excelW: 12, aliases: [] }));
  },

  // 내려받는 엑셀의 열: 내 순서 그대로 + 편집 창에 없는 칸은 맨 뒤. 이름은 늘 표준 이름 (올릴 때 머리글로 읽음), 건너뛸 칸은 머리글 없는 빈 열
  outCols(schema) {
    const of = new Map(schema.map(c => [c.key, c]));
    return this.load().map(x => (x.k ? of.get(x.k) : { key: "", label: "", width: 12, value: () => "" })).concat(schema.filter(c => !WbsCols.SHEET.includes(c.key)));
  },

  // 머리글 줄의 칸마다 어느 열인가 (없으면 -1) — 내가 적은 이름 → 칸 이름 → 다른 이름 순서로, 한 열은 한 번만
  match(cells, cols) {
    //  편집 창에 없는 칸(가중치(%) · 계획(%) …)의 이름은 비슷한 다른 칸으로 읽지 않음 — 내 엑셀의 이름으로 적어 둔 것만
    const text = c => String(c || "").replace(/\s+/g, ""), other = new Set(WbsCols.COLS.filter(c => !WbsCols.SHEET.includes(c.k)).map(c => text(c.label)));
    const idx = cells.map(() => -1), used = new Set(), names = cells.map(c => this.norm(c)), foreign = cells.map(c => other.has(text(c)));
    const pass = (hit, mine) => names.forEach((n, i) => {
      if (!n || idx[i] >= 0 || (foreign[i] && !mine)) return;
      const j = cols.findIndex((c, q) => !used.has(q) && hit(c, n));
      if (j >= 0) { idx[i] = j; used.add(j); }
    });
    pass((c, n) => this.norm(c.as) === n, true);
    pass((c, n) => !c.skip && (this.norm(c.label) === n || this.norm(c.key) === n));
    pass((c, n) => (c.aliases || []).some(a => this.norm(a) === n));
    return idx;
  },
  // 엑셀에서 복사한 머리글 → 목록. 위쪽 제목 줄이 섞여 있어도 가장 많이 맞는 줄을 씀. 두 칸도 못 찾으면 null
  fromHeader(matrix, now) {
    const cols = this.cols(now.filter(x => x.k));
    /** @type {any} */
    let best = null;
    matrix.slice(0, 5).forEach(row => {
      const idx = this.match(row, cols), n = idx.filter(i => i >= 0).length;
      if (!best || n > best.n) best = { row, idx, n };
    });
    if (!best || best.n < 2) return null;
    let end = best.row.length;
    while (end > 0 && !String(best.row[end - 1] || "").trim()) end--;
    const list = best.row.slice(0, end).map((c, i) => {
      const col = cols[best.idx[i]], text = String(c || "").replace(/\s+/g, " ").trim();
      return col ? { k: col.key, as: col.as && this.norm(col.as) === this.norm(text) ? col.as : "" } : { k: "", as: text };
    });
    const found = new Set(list.map(x => x.k));
    return { list: this.clean(list), found: best.n, total: end, missing: cols.filter(c => !found.has(c.key)).map(c => c.label) };
  },

  // ---- 창 ----
  open() {
    this._list = this.load();
    this._msg = "";
    let m = document.getElementById("wbsSheetColsModal");
    if (!m) {
      m = document.createElement("div");
      m.id = "wbsSheetColsModal"; m.className = "modal-overlay";
      m.innerHTML = `<div class="modal prompt-modal wsc-modal"><div class="card-title"><span>🔀 WBS 열 순서 (내 설정)</span></div>
        <div class="prompt-hint">쓰는 엑셀의 머리글 줄을 복사해 아래 칸에 붙여넣으면(Ctrl+V) 순서를 한 번에 맞춥니다.</div>
        <input type="text" id="wscPaste" class="prompt-field" placeholder="여기에 엑셀 머리글 줄 붙여넣기 (Ctrl+V)">
        <div class="wsc-msg" id="wscMsg"></div>
        <div class="table-container pmap-table"><table class="matrix-table" id="wscTable"><thead><tr><th class="lw-60">엑셀 열</th><th class="lw-150">WBS 항목</th><th>내 엑셀의 머리글 이름</th><th class="lw-180">옮기기</th></tr></thead><tbody id="wscBody"></tbody></table></div>
        <div class="prompt-hint">내 엑셀에만 있는 열은 「건너뜀」으로 두면 자리만 맞추고 값은 넣지 않습니다. 내 엑셀에 없는 항목은 맨 뒤에 둡니다. 이 순서는 이 창의 표 · 붙여넣기 · 복사 · [엑셀 다운로드]에 함께 쓰이고, 다른 사람의 화면은 바뀌지 않습니다.</div>
        <div class="prompt-actions"><button type="button" class="btn btn-sm" data-click="WbsSheetCols.reset">기본 순서로</button><button type="button" class="btn btn-sm" data-click="WbsSheetCols.close">취소</button><button type="button" class="btn btn-sm btn-primary" data-click="WbsSheetCols.save">적용</button></div></div>`;
      document.body.appendChild(m);
      m.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); this.close(); } });
      document.getElementById("wscPaste").addEventListener("paste", e => { e.preventDefault(); this.paste(e.clipboardData.getData("text/plain")); });
    }
    m.style.display = "flex";
    document.getElementById("wscPaste").value = "";
    this.render();
    document.getElementById("wscPaste").focus();
  },
  close() { document.getElementById("wbsSheetColsModal").style.display = "none"; },
  render() {
    const label = new Map(WbsCols.sheetCols().map(c => [c.key, I18N.t(c.label)])), last = this._list.length - 1;
    const opts = `<option value="">${escapeHtml(I18N.t("건너뜀"))}</option>` + [...label].map(([k, t]) => `<option value="${k}">= ${escapeHtml(t)}</option>`).join("");
    const btn = (id, fn, args, text, tip, off) => `<button type="button" class="btn btn-xs" data-btn="neutral" id="${id}" data-click="WbsSheetCols.${fn}" data-click-args="${UiEvents.args(...args)}" title="${escapeAttr(I18N.t(tip))}"${off ? " disabled" : ""}>${escapeHtml(I18N.t(text))}</button>`;
    VList.render(this.BODY, this._list.map((x, i) => ({ x, i })), {
      key: r => String(r.i), all: true,
      row: ({ x, i }) => `<tr class="${x.k ? "" : "wsc-skip"}"><td class="u-tc">${ExcelSync._colIndexToLetter(i)}</td>
        <td class="u-tl">${x.k ? `<b>${escapeHtml(label.get(x.k))}</b>` : `<select data-change="WbsSheetCols.assign" data-change-args="${UiEvents.args(i, "$value")}" title="${escapeAttr(I18N.t("이 열이 WBS 의 어느 항목인지 고르면 그 항목이 이 자리로 옵니다"))}">${opts}</select>`}</td>
        <td><input type="text" value="${escapeAttr(x.as)}" placeholder="${escapeAttr(x.k ? label.get(x.k) : "")}" data-change="WbsSheetCols.rename" data-change-args="${UiEvents.args(i, "$value")}"></td>
        <td class="u-tc">${btn("wscUp" + i, "move", [i, -1], "▲", "위로", !i)} ${btn("wscDn" + i, "move", [i, 1], "▼", "아래로", i === last)} ${x.k ? btn("wscAdd" + i, "addSkip", [i], "+ 건너뛸 칸", "이 항목 뒤에 건너뛸 칸 넣기") : btn("wscDel" + i, "removeSkip", [i], "✕ 빼기", "건너뛸 칸 빼기")}</td></tr>`
    });
    document.getElementById("wscMsg").textContent = this._msg;
    I18N.translateTree(document.getElementById("wbsSheetColsModal"));
  },
  move(i, d) {
    const j = i + d, l = this._list;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    this.render();
    const b = document.getElementById((d < 0 ? "wscUp" : "wscDn") + j);   // 이어서 누를 수 있게 옮겨 간 줄의 같은 단추로
    if (b && !b.disabled) b.focus();
  },
  addSkip(i) { this._list.splice(i + 1, 0, { k: "", as: "" }); this.render(); },
  removeSkip(i) { this._list.splice(i, 1); this.render(); },
  rename(i, v) { this._list[i].as = String(v || "").trim(); },
  // 건너뛸 칸이 사실은 WBS 의 이 항목: 항목을 그 자리로 옮기고 내 엑셀의 이름을 기억 (머리글까지 붙여넣어도 알아봄)
  assign(i, k) {
    if (!k) return;
    const as = this._list[i].as;
    this._list = this._list.map((x, j) => (j === i ? { k, as } : x)).filter((x, j) => j === i || x.k !== k);
    this.render();
  },
  paste(text) {
    const r = this.fromHeader(WbsSheetEditor.parseTsv(String(text || "")), this._list);
    if (!r) return showToast(I18N.t("⚠️ WBS 항목 이름을 두 개도 찾지 못했습니다. 엑셀에서 머리글 줄(ID · Task · 계획 시작 …)을 복사했는지 확인하세요."), "warning");
    this._list = r.list;
    this._msg = I18N.tf("엑셀 {t}칸 중 {n}칸을 찾았습니다.", { t: r.total, n: r.found })
      + (r.total > r.found ? " " + I18N.tf("건너뜀 {n}칸 — WBS 항목이면 표에서 골라 주세요.", { n: r.total - r.found }) : "")
      + (r.missing.length ? " " + I18N.tf("내 엑셀에 없는 항목(맨 뒤): {list}", { list: r.missing.map(x => I18N.t(x)).join(", ") }) : "");
    this.render();
  },
  reset() { this._list = this.base(); this._msg = ""; this.render(); },
  save() {
    this.store(this._list);
    this.close();
    WbsSheetEditor.useCols();
    showToast(I18N.t("✅ 열 순서를 바꿨습니다. 이제 이 순서대로 붙여넣고 복사합니다."));
  }
};
window.WbsSheetCols = WbsSheetCols;

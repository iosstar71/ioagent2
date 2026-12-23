// =============================================================================
// 목록 공통 기능 (ListKit) — 목록 정의 표(core/lists.js)의 열 정의(cols) 하나로 목록이 하는 일 전부
// -----------------------------------------------------------------------------
//  표 머리글 · 칸, 칸 고치기(한 길: data-change="ListKit.set"), 붙여넣기(GridPaste), 엑셀 열 · 머리글 별칭(ExcelSync),
//  상세 패널 칸(RecordPanel), 추가 · 삭제가 같은 열 정의에서 나옴 — 목록마다 다른 규칙만 그 목록 객체(<이름>List)에:
//   newRow(preset) 새 행 · set(row, 칸, 값) 고칠 때 규칙(있으면 저장 · 다시 그리기까지) · removeConfirm(row) 지울 때 묻는 말
//   afterRemove(row) · afterPaste() · nextId(row) · editable(row) 이 행을 고칠 수 있나(없으면 행 규칙 RowLock 만)
//   rows() 자료가 묶음 그대로가 아닐 때(회의 안의 Action Item · 서버 멤버 목록) · getCell/setCell(row, 칸) 칸 값이 다른 곳에 있을 때(멤버 역할)
//  행 그리기는 공통 목록 엔진 VList (줄이 많으면 보이는 부분만)
// =============================================================================
var ListKit = {
  obj(key) { return window[LISTS[key].obj] || null; },
  // "Metrics.REQ_TYPES" 같은 이름 → 값 (점 없는 전역 함수 이름이면 불러서 — getActiveDeliverableRounds)
  ref(v) {
    if (typeof v !== "string") return v;
    let cur = window;
    for (const p of v.split(".")) { if (cur == null) return undefined; cur = cur[p]; }
    return typeof cur === "function" && v.indexOf(".") === -1 ? cur() : cur;
  },
  arr(key) {
    const o = this.obj(key), a = o && o.rows ? o.rows() : DataRegistry.get(LISTS[key].data);
    return Array.isArray(a) ? a : [];
  },
  // 이 판에 있는 열만 (edition: 그 판의 기능이 있을 때만 — 첨부 칸은 Workgroup)
  _on(c) { return !c.edition || (c.edition === "workgroup" && typeof AttachManager !== "undefined"); },
  cols(key, use) {
    const all = (LISTS[key].cols || []).filter(c => this._on(c));
    if (use === "table") return all.filter(c => c.table !== false);
    if (use === "panel") return all.filter(c => c.only !== "table" && c.panel !== false);
    if (use === "excel") return all.filter(c => c.only !== "table" && c.excel !== false);
    if (use === "paste") return all.filter(c => c.table !== false).concat(all.filter(c => c.table === false && c.only !== "table" && c.excel !== false));
    return all;
  },
  opts(c) {
    const o = this.ref(c.opts);
    if (typeof o === "function") return o();
    return Array.isArray(o) ? o : [];
  },
  // 행 열쇠: 목록 정의의 rowKey 칸(멤버 = 멤버 ID), 없으면 _uid · id
  rk(row, key) { const f = key && LISTS[key].rowKey; return row && (f ? String(row[f]) : (row._uid || String(row.id))); },
  find(key, rk) { return this.arr(key).find(r => this.rk(r, key) === String(rk)) || null; },
  val(key, row, k) { const o = this.obj(key); return o && o.getCell ? o.getCell(row, k) : row[k]; },

  // ---- 표 ----
  head(key) {
    return `<tr>${this.cols(key, "table").map(c => `<th class="${[c.cls, c.hw ? "lw-" + c.hw : ""].filter(Boolean).join(" ")}"${c.tip ? ` title="${escapeAttr(I18N.t(c.tip))}"` : ""}>${escapeHtml(I18N.t(c.label))}</th>`).join("")}</tr>`;
  },
  // 머리글은 열 정의가 바뀔 때만 다시 씀 (열 너비 조절이 지워지지 않게)
  paintHead(key, table) {
    const thead = table && (table.tHead || table.createTHead());
    if (!thead) return;
    const h = this.head(key);
    if (thead.dataset.colsSig !== h) { thead.innerHTML = h; thead.dataset.colsSig = h; ColResize.apply(table); }   // 새 머리글에 열 너비 조절 손잡이
  },
  // 상태 칸 색: tag true = 공통 상태 색(STATUS_TAG), 이름 = 그 목록의 함수(값 → 꾸밈 클래스)
  _tagCls(c, v) {
    if (!c.tag) return "";
    if (c.tag === true) return " status-tag " + (STATUS_TAG[v] || "tag-ready");
    const f = UiEvents.resolve(c.tag);
    return f ? " " + f.fn.call(f.owner, v) : "";
  },
  _change(key, row, c) { return `data-change="ListKit.set" data-change-args="${UiEvents.args(key, this.rk(row, key), c.k, "$value")}"`; },
  cell(key, c, row, idx, ro) {
    const cls = c.cls || "";
    if (c.cell) { const f = UiEvents.resolve(c.cell); return `<td class="${cls}">${f ? f.fn.call(f.owner, row, idx, key) : ""}</td>`; }
    const raw = this.val(key, row, c.k), v = raw == null ? "" : String(raw);
    if (c.ro) { const t = escapeHtml(v || (c.dash ? "-" : "")); return `<td class="${cls}">${c.bold ? `<b>${t}</b>` : t}</td>`; }
    const dis = ro ? " disabled" : "", ch = this._change(key, row, c);
    if (c.type === "select" || c.type === "system") {
      const inner = c.type === "system" ? getSubsystemOptionsHtml(v)
        : (() => { const o = this.opts(c); return (v && o.indexOf(v) === -1 ? [v].concat(o) : o).map(x => `<option value="${escapeAttr(x)}"${x === v ? " selected" : ""}>${escapeHtml(x || "-")}</option>`).join(""); })();
      return `<td class="${cls}"><select class="u-w100${this._tagCls(c, v)}"${dis} ${ch}>${inner}</select></td>`;
    }
    if (c.type === "date") {
      const day = WBSEngine.getDayOfWeekText(v);
      return `<td class="${cls}"><div class="date-input-wrap"><input type="date" value="${escapeAttr(v)}"${dis} ${ch}>`
        + `<span class="day-of-week-tag ${day === "토" ? "day-sat" : (day === "일" ? "day-sun" : "")}">${day ? `(${day})` : ""}</span></div></td>`;
    }
    return `<td class="${cls}"><input class="${c.inCls || "u-w100"}${c.bold ? " u-bold" : ""}" type="text" value="${escapeAttr(v)}"${c.ph ? ` placeholder="${escapeAttr(I18N.t(c.ph))}"` : ""}${c.list ? ` list="${c.list}"` : ""}${dis} ${ch}></td>`;
  },
  // 행 한 줄: 행 규칙(RowLock — 멤버는 허용 칸만)과 목록의 editable(row)
  row(key, row, idx, attrs) {
    const d = LISTS[key], o = this.obj(key);
    const ro = !!(o && o.editable && !o.editable(row));
    const tr = `<tr data-rec-idx="${idx}"${attrs || ""}>${this.cols(key, "table").map(c => this.cell(key, c, row, idx, ro)).join("")}</tr>`;
    const m = RowLock.mode(d.data, row);
    return m === null ? tr : RowLock.html(d.data, tr, m);
  },

  // ---- 고치기 (한 길) ----
  set(key, rk, field, value) {
    const row = this.find(key, rk);
    if (!row) return;
    const o = this.obj(key);
    if (o && typeof o.set === "function") return o.set(row, field, value);   // 목록 규칙 (연결된 값 · 저장 · 다시 그리기까지)
    row[field] = value;
    const c = (LISTS[key].cols || []).find(x => x.k === field);
    if (c && (c.redraw || c.type)) this.redraw(key);   // 고르는 칸(상태 · 날짜 · 서브시스템)은 집계 · 상태 버튼이 바뀜 — 글자 칸은 입력 흐름 유지
    persistChanges();
  },
  redraw(key) {
    (LISTS[key].redraw || []).forEach(n => { const t = UiEvents.resolve(n); if (t) t.fn.call(t.owner); });
  },

  // ---- 추가 · 삭제 ----
  // opts.panel === false: 상세 패널을 열지 않음 (다른 목록에서 복사해 올 때)
  add(key, preset, opts) {
    const o = this.obj(key), arr = this.arr(key);
    if (!o || !o.newRow) return null;
    const row = o.newRow(preset || {});
    if (!row) return null;
    if (!row._uid && typeof GridPaste !== "undefined") row._uid = GridPaste.makeUid();
    arr.push(row);
    this.redraw(key);
    persistChanges();
    if (RecordPanel.SCHEMAS[key] && !(opts && opts.panel === false)) RecordPanel.open(key, arr.length - 1);
    return row;
  },
  remove(key, rk) {
    const d = LISTS[key], o = this.obj(key), row = this.find(key, rk);
    if (!row || !Permission.canDeleteRow(d.data, row)) return;
    const go = () => {
      const arr = this.arr(key), i = arr.indexOf(row);
      if (i === -1) return;
      arr.splice(i, 1);
      if (o && o.afterRemove) o.afterRemove(row);
      if (RecordPanel.isOpen() && RecordPanel._ref === row) RecordPanel.close();
      this.redraw(key);
      persistChanges();
    };
    const msg = (o && o.removeConfirm) ? o.removeConfirm(row) : I18N.tf("{id} 을(를) 삭제할까요?", { id: row.id || row.name || "" });
    if (msg === false) return;
    openConfirmDialog(msg, go);
  },

  // ---- 붙여넣기 (GridPaste) ----
  pasteCols(key) {
    return this.cols(key, "paste").map(c => ({
      key: c.k, label: c.label, aliases: c.aliases || [], skip: c.only === "table" || undefined,
      type: c.type === "select" ? "enum" : (c.type === "date" || c.type === "targets" ? c.type : undefined),
      options: c.type === "select" ? this.opts(c) : undefined, defaultVal: c.default
    }));
  },
  pasteConfig(key, extra) {
    const d = LISTS[key], o = this.obj(key);
    return Object.assign({
      cols: this.pasteCols(key),
      getList: () => this.arr(key),
      restoreList: snap => DataRegistry.set(d.data, snap),
      nextId: o.nextId ? (item => o.nextId(item)) : undefined,
      getCell: o.getCell ? ((r, k) => o.getCell(r, k)) : undefined,
      setCell: o.setCell ? ((r, k, v) => o.setCell(r, k, v)) : undefined,
      newRow: () => { const r = o.newRow({}); this.arr(key).push(r); return r; },
      afterRow: o.afterPasteRow ? (item => o.afterPasteRow(item)) : undefined,
      onDone: () => { if (o.afterPaste) o.afterPaste(); this.redraw(key); }
    }, extra || {});
  },
  registerPaste(key, extra) {
    if (typeof GridPaste !== "undefined") GridPaste.register(LISTS[key].table, this.pasteConfig(key, extra));
  },

  // ---- 상세 패널 (RecordPanel) ----
  panelFields(key) {
    return this.cols(key, "panel").map(c => {
      const f = { k: c.k, l: c.label };
      if (c.type === "system" || c.type === "date") f.type = c.type;
      else if (c.type === "select") f.opts = this.opts(c);
      else if (c.panel === "wide") { f.wide = true; if (!c.ro_panel) f.type = "textarea"; }   // 읽기만 하는 긴 글은 한 줄 보기
      if (c.ro_panel) f.ro = true;
      if (c.more) f.more = true;
      if (c.show) { const [k, v] = String(c.show).split("="); f.show = r => (v === undefined ? !!r[k] : r[k] === v); }
      return f;
    });
  },

  // ---- 엑셀 ----
  excelCols(key) { return this.cols(key, "excel").map(c => ({ key: c.k, label: c.label, width: c.w || 14 })); },
  excelAliases(key) {
    const out = {};
    this.cols(key, "excel").forEach(c => { out[c.k] = [c.label].concat(c.aliases || [], [c.k.toLowerCase()]); });
    return out;
  },
  // 전체 엑셀(ExcelSync) 의 열 · 머리글 별칭을 목록 정의에서 — 여기서 한 번 넣음
  installExcel() {
    if (typeof ExcelSync === "undefined") return;
    Object.keys(LISTS).forEach(k => {
      const kind = LISTS[k].kind;
      if (!kind || !LISTS[k].cols || !(kind in ExcelSync.TAB_SCHEMAS)) return;
      ExcelSync.TAB_SCHEMAS[kind] = this.excelCols(k);
      ExcelSync.HEADER_ALIASES[kind] = this.excelAliases(k);
    });
  },
  // 목록 하나만 엑셀로 (전체 엑셀에 없는 목록 — 패치 · 외부 의존): 열 = 엑셀 열 정의, 내려받은 그대로 고쳐 [올리기]
  _xv(row, c) { const v = row[c.k]; return Array.isArray(v) ? v.join(", ") : (v == null ? "" : v); },
  exportExcel(key, rows) {
    const d = LISTS[key], o = this.obj(key), cols = this.excelCols(key);
    const list = rows || (o && o.exportRows ? o.exportRows() : this.arr(key));
    const san = v => ExcelSync.sanitizeFormulaInjection(v);
    const sheet = [{ cells: cols.map(c => c.label), styleId: 1, height: 24 }]
      .concat(list.map(r => ({ cells: this.cols(key, "excel").map(c => san(o && o.excelValue ? o.excelValue(r, c.k, this._xv(r, c)) : this._xv(r, c))), styleId: 2, height: 20 })));
    const name = ExcelSync.reportName(d.sheet || I18N.t(d.label || key), [], "xlsx");
    ExcelSync._triggerDownload(ExcelSync._buildXlsxBlob([{ name: (d.sheet || key).slice(0, 30), colWidths: cols.map(c => c.width), rows: sheet }]), name);
    showToast(I18N.tf("📥 엑셀 다운로드: {name}", { name }));
  },
  pickExcel(key) {
    let inp = document.getElementById("listKitFileInput");
    if (!inp) {
      inp = document.createElement("input");
      inp.type = "file"; inp.id = "listKitFileInput"; inp.accept = ".xlsx"; inp.hidden = true;
      document.body.appendChild(inp);
      inp.addEventListener("change", async () => {
        const file = inp.files && inp.files[0], k = inp.dataset.key;
        inp.value = "";
        if (!file) return;
        try {
          const sheets = await ExcelSync._readXlsxSheets(new Uint8Array(await file.arrayBuffer()));
          const first = sheets && sheets[0];
          if (!first || !first.rows || !first.rows.length) return showToast(I18N.t("⚠️ 시트에 데이터가 없습니다."), "warning");
          GridPaste.applyPaste(LISTS[k].table, this.arr(k).length, 0, first.rows);
        } catch (err) {
          console.error("[ListKit] excel upload", err);
          showToast(I18N.tf("⚠️ 엑셀 파일을 읽지 못했습니다: {msg}", { msg: err && err.message || err }), "error");
        }
      });
    }
    inp.dataset.key = key;
    inp.click();
  }
};
window.ListKit = ListKit;
ListKit.installExcel();

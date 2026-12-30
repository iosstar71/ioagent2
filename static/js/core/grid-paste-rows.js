// =============================================================================
// 목록 표의 행 · 칸 편집 (GridPaste 에 붙임) — 빈 행 · 복사한 행 넣기 · 삭제 · 아래 채우기 · 날짜 옮기기 · 여러 단계 실행 취소
//  - 고르기 · 메뉴 · 단축키는 공통 모듈 GridSelect, 여기는 「자료를 어떻게 바꾸나」만
//  - 붙여넣기 · 새 행 입력 · 삭제(×)도 같은 실행 취소에 쌓임. 되돌릴 때는 그 일이 바꾼 칸만 — 뒤에 따로 고친 칸은 그대로
// =============================================================================
// 고치기 앞 · 뒤 목록의 차이와 되돌리기 (행 = _uid) — 화면과 상관없는 계산 (시험 run_unit.js)
var RowDiff = {
  _s: v => JSON.stringify(v),
  _map: v => !!v && typeof v === "object" && !Array.isArray(v),
  // before: 고치기 전 행의 사본, after: 지금 행. 다른 것이 없으면 null
  make(before, after) {
    const old = new Map(before.map(r => [r._uid, r])), now = new Set(after.map(r => r._uid)), changed = {}, removed = [];
    const added = after.filter(r => !old.has(r._uid)).map(r => r._uid);
    before.forEach((r, i) => { if (!now.has(r._uid)) removed.push({ row: r, prev: i ? before[i - 1]._uid : null }); });
    after.forEach(r => {
      const b = old.get(r._uid), put = c => (changed[r._uid] = changed[r._uid] || []).push(c);
      if (!b) return;
      new Set(Object.keys(b).concat(Object.keys(r))).forEach(k => {
        if (this._s(b[k]) === this._s(r[k])) return;
        if (!this._map(b[k]) || !this._map(r[k])) return put({ k, has: k in b, v: b[k] });
        // 칸이 묶음(투입 인력의 달마다 MM)이면 바뀐 것만 — 뒤에 따로 고친 달은 되돌리지 않게
        new Set(Object.keys(b[k]).concat(Object.keys(r[k]))).forEach(s => { if (this._s(b[k][s]) !== this._s(r[k][s])) put({ k, s, has: s in b[k], v: b[k][s] }); });
      });
    });
    return added.length || removed.length || Object.keys(changed).length ? { added, removed, changed } : null;
  },
  // 되돌린 새 목록 (행 객체는 그대로 씀)
  revert(list, d) {
    const gone = new Set(d.added), out = list.filter(r => !gone.has(r._uid));
    out.forEach(r => (d.changed[r._uid] || []).forEach(c => {
      const o = c.s === undefined ? r : (r[c.k] = r[c.k] || {}), k = c.s === undefined ? c.k : c.s;
      if (c.has) o[k] = c.v; else delete o[k];
    }));
    d.removed.forEach(x => {
      const at = x.prev === null ? 0 : out.findIndex(r => r._uid === x.prev) + 1;
      out.splice(x.prev !== null && at === 0 ? out.length : at, 0, x.row);
    });
    return out;
  },
  uids(d) { return d.added.concat(d.removed.map(x => x.row._uid), Object.keys(d.changed)); }
};
if (typeof window !== "undefined") window.RowDiff = RowDiff;   // 단위 시험은 window 만 흉내 냄

if (typeof GridPaste !== "undefined") Object.assign(GridPaste, {   // debt-ok: 단위 시험은 RowDiff 만 읽음
  UNDO_MAX: 20,
  _undos: [],   // { tableId, diff, dirty }

  // ---- 한 번의 고치기: _begin → 자료를 바꿈 → _end (실행 취소에 쌓고 NEW · EDIT 표시) ----
  _begin(tableId) {
    const cfg = this._configs[tableId];
    return cfg ? { tableId, rows: JSON.parse(JSON.stringify(this.ensureUids(cfg.getList()))), dirty: this._snapshotDirty(tableId) } : null;
  },
  _end(b) {
    if (!b) return;
    const cfg = this._configs[b.tableId], diff = RowDiff.make(b.rows, this.ensureUids(cfg.getList()));
    if (!diff) return;
    this._undos.push({ tableId: b.tableId, diff, dirty: b.dirty });
    if (this._undos.length > this.UNDO_MAX) this._undos.shift();
  },
  // 붙여넣기 · 채우기가 칸 하나를 바꿈 — 바뀌었으면 true (칸 규칙은 목록의 setCell · afterRow)
  _put(tableId, row, col, val) {
    const cfg = this._configs[tableId], get = () => cfg.getCell ? cfg.getCell(row, col.key) : row[col.key];
    const txt = v => Array.isArray(v) ? v.join(", ") : String(v === undefined || v === null ? "" : v), was = txt(get());
    if (was === txt(val)) return false;
    if (cfg.setCell) cfg.setCell(row, col.key, val); else row[col.key] = val;
    this.markRowEdit(tableId, row, col.key, was, txt(val));
    return true;
  },
  _commit(b, uids) {
    const cfg = this._configs[b.tableId];
    this._end(b);
    persistChanges();
    if (cfg.onDone) cfg.onDone();
    this.checkDuplicates(b.tableId);
    if (uids) GridSelect.selectRows(b.tableId, uids);
  },
  canUndo(tableId) { const u = this._undos[this._undos.length - 1]; return !!u && u.tableId === tableId; },
  undo() {
    const u = this._undos.pop(), cfg = u && this._configs[u.tableId];
    if (!cfg || !cfg.restoreList) return;
    GridSelect.clear();
    cfg.restoreList(RowDiff.revert(cfg.getList(), u.diff));
    // 표시(NEW · EDIT)도 그 행들만 예전으로
    const was = new Map(u.dirty ? u.dirty.entries : []), rows = this._dirtyBucket(u.tableId).rows;
    RowDiff.uids(u.diff).forEach(x => { if (was.has(x)) rows.set(x, was.get(x)); else rows.delete(x); });
    persistChanges();
    if (cfg.onDone) cfg.onDone();
    this.checkDuplicates(u.tableId);
    showToast(I18N.t("↩️ 방금 한 일을 되돌렸습니다."));
  },

  // ---- 권한 (표 · 패널과 같은 행 규칙) ----
  _def(tableId) { const key = Object.keys(LISTS).find(k => LISTS[k].table === tableId); return key ? { key, data: LISTS[key].data, obj: ListKit.obj(key) } : null; },
  // 허용 칸만 고치는 역할(멤버의 요구사항 · 외부 의존)은 여러 칸을 한 번에 바꾸지 않음
  _fieldOnly(tableId) { const d = this._def(tableId); return !!d && Permission.fieldOnly(d.data); },
  _canEdit(tableId, row) {
    const d = this._def(tableId);
    return !d || (Permission.rowEditMode(d.data, row) === null && !(d.obj && d.obj.editable && !d.obj.editable(row)));
  },
  _skipped(n) { if (n) showToast(I18N.tf("⚠️ 고칠 수 없는 {n}행은 건너뛰었습니다 (담당 서브시스템 · 내가 등록한 것만).", { n }), "warning"); },
  // 여러 칸을 한 번에 바꿔도 되는 열 (ID · 계산 칸은 아님)
  _fillable(tableId, keys) { const cfg = this._configs[tableId]; return cfg.cols.filter(c => !c.skip && c.key !== "id" && c.key !== cfg.rowKey && keys.includes(c.key)); },

  // ---- 칸 ----
  _eachCell(tableId, recs, cols, fn) {
    const cfg = this._configs[tableId], b = this._begin(tableId);
    let no = 0;
    recs.forEach((r, i) => {
      if (!this._canEdit(tableId, r)) { no++; return; }
      let n = 0;
      cols.forEach(c => { const v = fn(r, c, i); if (v !== undefined && this._put(tableId, r, c, v)) n++; });
      if (n && cfg.afterRow) cfg.afterRow(r);
    });
    this._commit(b);
    this._skipped(no);
  },
  // value 없음 = 첫 행 값으로 아래 채우기, "" = 비우기 (고르는 칸은 기본값이 있을 때만, 서브시스템은 비우지 않음)
  fill(tableId, s, value) {
    const cfg = this._configs[tableId], val = (r, k) => cfg.getCell ? cfg.getCell(r, k) : r[k], src = s.recs[0], parse = this._h.parseVal;
    this._eachCell(tableId, s.recs, this._fillable(tableId, s.keys), (r, c, i) => {
      if (value === undefined) { const v = val(src, c.key); return i === 0 ? undefined : (Array.isArray(v) ? v.slice() : v === undefined ? "" : v); }
      if (value === "" && (c.key === "system" || (c.type === "enum" && c.defaultVal === undefined && !(c.options || []).includes("")))) return undefined;
      return parse(c, value);
    });
  },
  _dateCols(tableId, s) { return this._fillable(tableId, s.keys).filter(c => c.type === "date"); },
  shiftDays(tableId, s, n) {
    this._eachCell(tableId, s.recs, this._dateCols(tableId, s), (r, c) => {
      const v = this._configs[tableId].getCell ? this._configs[tableId].getCell(r, c.key) : r[c.key];
      return /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? DayUtil.addDays(v, n) : undefined;
    });
  },

  // ---- 행 ----
  // 새 행 n개를 그 행의 위 · 아래에 (list: 채울 값이 있는 행 — 복사한 행)
  _addRows(tableId, uid, below, n, list) {
    const cfg = this._configs[tableId], b = this._begin(tableId), rows = cfg.getList(), base = rows.find(r => r._uid === uid), add = [];
    let no = 0;
    for (let i = 0; i < n; i++) {
      const src = list && list[i], system = (src || base || {}).system;
      const r = cfg.newRow(system ? { system } : {});
      if (!r) continue;
      if (!r._uid) r._uid = this.makeUid();
      // 복사한 행: 표 · 엑셀에 있는 칸만 옮김 (번호는 새로, 등록자 · 연결 고유번호는 옮기지 않음)
      if (src) this._fillable(tableId, cfg.cols.map(c => c.key)).forEach(c => {
        const v = cfg.getCell ? cfg.getCell(src, c.key) : src[c.key];
        if (v === undefined) return;
        const copy = JSON.parse(JSON.stringify(v));
        if (cfg.setCell) cfg.setCell(r, c.key, copy); else r[c.key] = copy;
      });
      if (cfg.afterRow) cfg.afterRow(r);
      rows.splice(rows.indexOf(r), 1);
      if (this._canEdit(tableId, r)) {
        rows.splice(rows.indexOf(add.length ? add[add.length - 1] : base) + (below || add.length ? 1 : 0), 0, r);   // 다음 행의 새 번호가 이 행을 세도록 바로 넣음
        add.push(r);
      } else no++;
    }
    this._commit(b, add.map(r => r._uid));
    this._skipped(no);
    if (add.length) showToast(list ? I18N.tf("📋 {n}행을 새 번호로 넣었습니다. Ctrl+Z 로 되돌릴 수 있습니다.", { n: add.length }) : I18N.tf("➕ 빈 행 {n}개를 넣었습니다. Ctrl+Z 로 되돌릴 수 있습니다.", { n: add.length }));
  },
  removeRows(tableId, recs) {
    const cfg = this._configs[tableId];
    if (cfg.removeRows) return cfg.removeRows(recs);
    openConfirmDialog(I18N.tf("선택한 {n}행을 삭제할까요?", { n: recs.length }), () => {
      const b = this._begin(tableId), gone = new Set(recs), list = cfg.getList();
      for (let i = list.length - 1; i >= 0; i--) if (gone.has(list[i])) list.splice(i, 1);
      this._commit(b);
    }, { ok: "삭제", kind: "danger" });
  },

  // ---- 공통 모듈(GridSelect)에 등록할 것 ----
  //  cfg.rowOps === false: 행 넣기 · 복사해 넣기 · 삭제가 없는 표 (멤버 · 서브시스템 — 딸린 자료가 있어 그 화면의 단추로만)
  _grid(tableId) {
    const cfg = this._configs[tableId], body = () => (document.getElementById(tableId) || { tBodies: [] }).tBodies[0];
    const acts = {
      fill: (s, v) => this.fill(tableId, s, v),
      clear: s => this.fill(tableId, s, ""),
      days: (s, n) => this.shiftDays(tableId, s, n)
    };
    if (cfg.rowOps !== false) Object.assign(acts, {
      above: s => this._addRows(tableId, s.uids[0], false, s.n),
      below: s => this._addRows(tableId, s.uids[s.n - 1], true, s.n),
      paste: s => { const list = GridSelect.clip(tableId).rows; this._addRows(tableId, s.uids[s.n - 1], true, list.length, list); },
      del: s => this.removeRows(tableId, s.recs)
    });
    const own = cfg.grid || {};   // 줄의 모양이 다른 표(투입 인력)가 바꾸는 것
    return Object.assign({
      cols: () => cfg.cols, rows: () => VList.rowsOf(body()) || [], colOf: td => td.cellIndex,
      text: (r, i, c) => this._cellText(tableId, r, i, c),
      can: (act, s) => !this._fieldOnly(tableId) && (!["fill", "clear", "days", "del"].includes(act) || s.recs.some(x => this._canEdit(tableId, x))) && (act !== "days" || (!s.rows && this._dateCols(tableId, s).length > 0)) && (act !== "fill" && act !== "clear" || this._fillable(tableId, s.keys).length > 0),
      canUndo: () => this.canUndo(tableId), undo: () => this.undo()
    }, own, { acts: Object.assign(acts, own.acts) });
  },
  // 복사할 글: 화면에 보이는 그대로 (화면 밖 행도 같은 그리기 함수로). 단추 칸 · 접어 둔 상세 칸은 뺌
  _cellText(tableId, row, i, c) {
    const table = document.getElementById(tableId), st = VList._lists[table.tBodies[0].id], cfg = this._configs[tableId], col = cfg.cols[c];
    if (!this._txt || this._txt.st !== st || this._txt.row !== row) {
      const tpl = document.createElement("template");
      tpl.innerHTML = st.o.row(st.items[i], i);
      this._txt = { st, row, cells: [...tpl.content.querySelectorAll("tr:first-child > td")] };
      setTimeout(() => { this._txt = null; }, 0);
    }
    const td = this._txt.cells[c];
    if (!td || (td.classList.contains("lt-c-detail") && table.classList.contains("detail-collapsed"))) return null;
    const raw = col && !col.skip ? (cfg.getCell ? cfg.getCell(row, col.key) : row[col.key]) : null;
    return typeof raw === "string" && raw.includes("\n") ? raw : this._h.readCellText(td);   // 여러 줄 글은 표에 첫 줄만 보임
  },
  lastCopy: "",   // 이 프로그램의 표에서 마지막으로 복사한 글 (붙일 때 어디서 온 것인지)
  _writeClipboard(text) {
    this.lastCopy = text;
    const fallback = () => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.className = "gp-clip-area";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(fallback); else fallback();
  }
});

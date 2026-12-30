// =============================================================================
// 투입 인력 표 편집 (StaffList 에 붙임) — 고르기 · 복사 · 엑셀 붙여넣기 · 채우기 · 비우기 · 실행 취소
// -----------------------------------------------------------------------------
//  마우스 · 키 · 메뉴 · 실행 취소는 공통 모듈(GridSelect · GridPaste) 그대로, 여기는 「이 표의 줄과 칸이 무엇인가」만
//   줄 하나 = 화면의 한 줄 { _uid, f: "plan" | "actual", r: 자료 행, v: 보이는 행(성명 가림 포함) } — 한 사람이 두 줄
//   사람 정보 칸은 [계획] 줄에만 있음 (두 줄을 합친 칸) — [실적] 줄에 온 사람 정보는 쓰지 않음
//  붙여넣기 두 가지
//   ① 머리글이 있는 표(엑셀 다운로드 · 사람 이름과 달이 적힌 표) → 이름 · 멤버 ID 로 그 사람을 찾아 넣고, 없는 사람은 새로 (엑셀 업로드와 같은 읽기)
//   ② 칸만 복사한 것 → 누른 칸부터. 줄마다 계획인지 실적인지 알 수 없으면 물어봄
// =============================================================================
Object.assign(StaffList, {
  GRID: "staffTable",

  // ---- 줄 · 열 ----
  lines() {
    const real = new Map(this.rows().map(r => [r._uid, r]));
    return (VList.rowsOf(document.getElementById("staffTableBody")) || []).flatMap(v => ["plan", "actual"].map(f => ({ _uid: `${v._uid}|${f}`, f, v, r: real.get(v._uid) || v })));
  },
  // 화면의 열 차례 그대로 (계산하는 열은 skip)
  gridCols() {
    const calc = (key, label) => ({ key, label, skip: true });
    return this.INFO_COLS.map(c => ({ key: c.k, label: c.label, type: c.type === "date" ? "date" : undefined }))
      .concat([calc("kind", "구분"), calc("sum", "합계")])
      .concat(this.columns(this.months(), this.refMonth()).cols.map(c => c.m ? { key: c.m, label: c.m, month: true } : Object.assign(calc("Y" + c.y, c.y), { months: c.months })))
      .concat([calc("del", "")]);
  },
  // [실적] 줄에는 사람 정보 칸이 없음 (위 줄과 합친 칸)
  _colOf(td) { return td.cellIndex + (td.parentNode.classList.contains("stf-act-row") ? this.INFO_COLS.length : 0); },
  // 복사할 글 — 엑셀에서 줄마다 누구인지 알 수 있게 [실적] 줄에도 사람 정보를 적음 (사람 정보만 고르면 한 사람에 한 줄)
  _text(x, c) {
    const col = this.gridCols()[c], k = col.key, s = GridSelect.sel(this.GRID);
    if (k === "del") return null;
    if (k === "kind") return this.KIND[x.f];
    if (k === "sum") return this.fmt(this.sumOf(x.r, x.f));
    if (col.months) return this.fmt(this.sumOf(x.r, x.f, col.months));
    if (col.month) return this.fmt((x.r[x.f] || {})[k]);
    return x.f === "actual" && s && !s.rows && s.c1 < this.INFO_COLS.length ? null : x.v[k] || "";
  },

  // ---- 칸 하나 바꾸기 (입력 · 붙여넣기 · 채우기 · 비우기가 같은 규칙) ----
  _calc(r) { const g = this.range(); return Metrics.staffPlan({ inDate: r.inDate, outDate: r.outDate }, g.s, g.e, this.holidays()); },
  // 달 칸 → 알릴 것: bad 숫자가 아님(그대로 둠) · future 기준 월 뒤의 실적 · over 1.00 초과 · zero 빈칸을 0 으로 · ""
  //  pasted: 엑셀의 빈칸은 「그 달은 투입 없음」 — 계획 칸을 비우면 기간으로 다시 계산되므로 0 으로 적음
  putMm(r, f, k, raw, pasted) {
    r[f] = r[f] || {}; r.manual = r.manual || {};
    const v = String(raw === undefined || raw === null ? "" : raw).trim(), plan = f === "plan", calc = pasted && plan ? this._calc(r)[k] : undefined;
    if (v === "" || v === "-") {
      if (calc) { r.plan[k] = 0; r.manual[k] = true; return "zero"; }
      delete r[f][k];
      if (plan) { delete r.manual[k]; this.recalc(r); }
      return "";
    }
    const n = NumUtil.or(v, -1), mm = Metrics.mm(n);
    if (n < 0) return "bad";
    if (plan && Metrics.mm(r.plan[k]) !== mm) { if (pasted && Metrics.mm(calc) === mm) delete r.manual[k]; else r.manual[k] = true; }
    r[f][k] = mm;
    return !plan && k > this.refMonth() ? "future" : n > 1 ? "over" : "";
  },
  getCell(x, k) {
    if (/^\d/.test(k)) return this.num((x.r[x.f] || {})[k]);
    return x.f === "plan" ? (k === "name" ? this.nameOf(x.r) : x.r[k]) : undefined;
  },
  setCell(x, k, v) {
    const w = this._warn;
    if (/^\d/.test(k)) { const what = this.putMm(x.r, x.f, k, v, this._pasting); if (what) w[what] = (w[what] || 0) + 1; return; }
    if (x.f !== "plan" || v === this.getCell(x, k)) return;
    if (k === "inDate" || k === "outDate") x.dates = x.dates || { inDate: x.r.inDate, outDate: x.r.outDate };
    if (k === "name") x.r.empNo = "";
    if (k === "subsystem" && v && !getAllSubsystemNames().includes(v)) w.sys = (w.sys || 0) + 1;
    x.r[k] = v;
    if (k === "name" && !this._link(x.r) && !this.isTbd(x.r)) w.name = (w.name || 0) + 1;
    if (x.dates) this.recalc(x.r);
  },
  // 한 줄을 다 쓴 뒤: 투입일 · 철수일의 앞뒤 (두 칸을 함께 바꿀 수 있어 여기서 봄)
  _afterLine(x) {
    if (!x.dates) return;
    if (x.r.inDate && x.r.outDate && x.r.inDate > x.r.outDate) { Object.assign(x.r, x.dates); this._warn.dates = (this._warn.dates || 0) + 1; this.recalc(x.r); }
    else if (this._outside(x.r).length) this._warn.outside = (this._warn.outside || 0) + 1;
    x.dates = null;
  },
  _warn: {},
  WARN: {
    bad: "숫자로 읽을 수 없는 MM {n}칸은 지금 값 그대로", dates: "투입일이 철수일보다 늦은 {n}명은 날짜를 넣지 않음", cut: "넣을 사람이 없는 {n}줄은 뺌",
    zero: "빈칸인 계획 {n}칸은 0 으로", over: "한 달 1.00 MM 을 넘는 {n}칸", future: "기준 월 뒤의 실적 {n}칸 (그 달이 될 때까지 합계에 넣지 않음)",
    outside: "투입 기간 밖에 값이 남은 사람 {n}명", name: "멤버 목록에 없어 이름만 적은 사람 {n}명", sys: "목록에 없는 서브시스템 {n}칸"
  },
  _tellWarn() {
    const w = this._warn, list = Object.keys(this.WARN).filter(k => w[k]).map(k => I18N.tf(this.WARN[k], { n: w[k] }));
    this._warn = {};
    if (list.length) showToast("⚠️ " + list.join(" · "), "warning");
  },

  // ---- 붙여넣기 ----
  _pasting: false, _targets: null, _newKinds: [],
  paste(matrix, pos) {
    if (Permission.staffView() !== "full") return showToast(I18N.t("⛔ 투입 인력은 보기만 할 수 있습니다."), "warning");
    const table = this._readTable(matrix), lines = this.lines(), kindAt = this.INFO_COLS.length, kinds = Object.values(this.KIND);
    if (table) return this._pasteTable(table);
    const at = matrix[0].findIndex((_, j) => matrix.every(l => kinds.includes(String(l[j] || "").trim())));   // [구분] 열이 들어 있으면 그 열로 자리를 맞춤
    if (at > kindAt) return this._pasteTable(this._readTable([this._head()].concat(matrix)));   // 엑셀 다운로드의 줄(멤버 ID 열이 하나 더)을 머리글 없이 복사
    const first = Math.floor(pos.r / 2) * 2;
    if (at >= 0) return this._pasteLines(matrix, matrix.map(l => String(l[at]).trim() === this.KIND.actual ? "actual" : "plan"), first, kindAt - at);
    const nameAt = this.INFO_COLS.findIndex(c => c.k === "name"), alone = !lines[pos.r] && matrix.every(l => l.length === 1);   // 맨 아래 새 줄에 이름만 한 열
    if (pos.c < kindAt) return this._pasteLines(matrix, matrix.map(() => "plan"), first, alone ? nameAt : pos.c);
    const here = pos.r % 2 ? "actual" : "plan", each = matrix.map((_, i) => (pos.r + i) % 2 ? "actual" : "plan"), only = matrix.map(() => here);
    if (matrix.length === 1 || JSON.stringify(GridPaste._h.parseTsv(GridPaste.lastCopy)) === JSON.stringify(matrix)) return this._pasteLines(matrix, each, pos.r, pos.c);
    openPromptDialog(I18N.tf("복사한 {n}줄을 어디에 넣을까요?", { n: matrix.length }), "", v => this._pasteLines(matrix, v[0] === "each" ? each : only, pos.r, pos.c), {
      radio: true, ok: "반영", hint: I18N.t("[구분] 열이나 머리글까지 함께 복사하면 묻지 않습니다"),
      checks: [{ v: "only", t: I18N.t(here === "plan" ? "계획 줄에만 — 한 줄이 한 사람" : "실적 줄에만 — 한 줄이 한 사람"), checked: true }, { v: "each", t: I18N.t("보이는 줄 그대로 — 계획 · 실적 번갈아") }]
    });
  },
  // 줄마다 kinds(계획 · 실적)에 맞는 다음 화면 줄에. 이름 칸이 든 줄이 남으면 새 사람으로 더함
  _pasteLines(matrix, kinds, start, col) {
    const lines = this.lines(), to = [];
    let i = start;
    kinds.forEach(f => { while (i < lines.length && lines[i].f !== f) i++; if (i < lines.length) to.push(lines[i++]); });
    const adds = col <= this.INFO_COLS.findIndex(c => c.k === "name");
    if (!adds && to.length < matrix.length) { this._warn.cut = matrix.length - to.length; matrix = matrix.slice(0, to.length); }
    this._targets = to; this._newKinds = kinds.slice(to.length); this._made = null; this._pasting = true;
    try { return GridPaste.applyPaste(this.GRID, 0, col, matrix); } finally { this._targets = null; this._pasting = false; }
  },
  // 표에 없는 줄의 새 사람 — [계획] 줄에서 만들고 이어지는 [실적] 줄은 같은 사람
  _newLine() {
    const f = this._newKinds.shift() || "plan";
    if (f === "plan" || !this._made) { this._made = this.newRow(); this.rows().push(this._made); }
    return { _uid: `${this._made._uid}|${f}`, f, r: this._made, v: this._made };
  },
  _head() { return this.sheet().rows.map(x => x.cells).find(c => c.includes("구분")); },
  // 머리글(이름 또는 멤버 ID + 다른 열)이 든 표인가 → { rows, kind: [구분] 열이 있음, months }
  _readTable(matrix) {
    const names = k => { const c = ListKit.cols("staff", "excel").find(x => x.k === k); return [c.label].concat(c.aliases || []); };
    const who = names("name").concat(names("empNo")), info = ListKit.cols("staff", "excel").flatMap(c => names(c.k));
    for (let i = 0; i < Math.min(3, matrix.length - 1); i++) {
      const h = matrix[i].map(x => String(x || "").trim()), months = h.filter(x => this.monthOf(x)).length, kind = h.includes("구분");
      if (h.some(x => who.includes(x)) && (months || kind || h.filter(x => info.includes(x)).length > 1)) return { rows: matrix.slice(i), kind, months };
    }
    return null;
  },
  _pasteTable(t, f) {
    if (!t.kind && t.months && !f) {
      return openPromptDialog(I18N.t("표의 MM 은 계획인가요, 실적인가요?"), "", v => this._pasteTable(t, v[0]), {
        radio: true, ok: "반영", checks: [{ v: "plan", t: I18N.t("계획"), checked: true }, { v: "actual", t: I18N.t("실적") }]
      });
    }
    const rows = t.kind ? t.rows : t.rows.map((c, i) => [i ? this.KIND[f || "plan"] : "구분"].concat(c));
    const read = this.parse([{ name: this.SHEET, rows }], false, true), b = GridPaste._begin(this.GRID);
    let added = 0;
    read.forEach(x => { const old = this.find(x._uid); if (old) Object.assign(old, x); else { this.rows().push(x); added++; } });
    Object.assign(this._warn, { bad: this._badMm, dates: this._badDates });
    GridPaste._commit(b);
    showToast(I18N.tf("📋 {n}명의 자료를 이름으로 찾아 넣었습니다 (새로 추가 {a}명). Ctrl+Z 로 되돌릴 수 있습니다.", { n: read.length, a: added }));
  },

  // ---- 사람 지우기 ([×] · 고른 줄 삭제) — 실행 취소 가능 ----
  removeRows(rows) {
    if (!rows.length) return;
    const text = rows.length === 1 ? I18N.tf("[{name}] 의 투입 인력 행을 지울까요? (계획 · 실적 모두)", { name: this.nameOf(rows[0]) || this.TBD }) : I18N.tf("고른 {n}명의 투입 인력 행을 지울까요? (계획 · 실적 모두)", { n: rows.length });
    openConfirmDialog(text, () => {
      const b = GridPaste._begin(this.GRID), list = this.rows();
      rows.forEach(r => { const i = list.indexOf(r); if (i >= 0) list.splice(i, 1); });
      GridPaste._commit(b);
    }, { ok: "삭제", kind: "danger" });
  },
  remove(uid) { this.removeRows([this.find(uid)].filter(Boolean)); }
});

GridPaste.register(StaffList.GRID, {
  get cols() { return StaffList.gridCols(); },
  getList: () => StaffList.rows(), restoreList: list => DataRegistry.set("staffingData", list),
  getVisibleItems: () => StaffList._targets || StaffList.lines(),
  getCell: (x, k) => StaffList.getCell(x, k), setCell: (x, k, v) => StaffList.setCell(x, k, v), afterRow: x => StaffList._afterLine(x),
  newRow: () => StaffList._newLine(), keepBlankLines: true, rowOps: false,
  paste: (matrix, pos) => StaffList.paste(matrix, pos),
  onDone: () => { StaffList._tellWarn(); StaffList.render(); },
  grid: {
    per: 2, rows: () => StaffList.lines(), colOf: td => StaffList._colOf(td), text: (x, i, c) => StaffList._text(x, c),
    acts: { del: s => StaffList.removeRows([...new Set(s.recs.map(x => x.r))]) }
  }
});

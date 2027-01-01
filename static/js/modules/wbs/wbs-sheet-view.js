// =============================================================================
// WBS 엑셀 편집 — 화면 (WbsSheetEditor 에 붙임): 표 그리기 · 위 단추 줄 · 새 행 입력 · 붙여넣기 받기
//  - 창 틀은 partials/16 의 #wbsSheetModal, 표는 공통 목록 엔진(VList — 줄이 많으면 보이는 줄만 · 누르면 입력칸)
//  - 고르기 · 복사 · 우클릭 메뉴 · 단축키는 모든 표의 공통 모듈 GridSelect (core/grid-select.js) — 여기는 WBS 에서 할 일만 등록
// =============================================================================
Object.assign(WbsSheetEditor, {
  BODY: "wbsSheetBody",
  GRID: "wbsSheetTable",
  _view: [],          // 지금 보기 · 찾기로 보이는 줄
  _filter: "ALL",     // ALL | DIRTY | ERROR
  _maxLv: 5, _q: "",

  showModal(on) {
    document.getElementById("wbsSheetModal").hidden = !on;
    document.body.classList.toggle("wbs-sheet-open", on);
    GridSelect.closeMenu();
    GridSelect.clear();
    if (on) { this._bind(); WbsOwner.fillList(); }
  },
  resetView() { this._filter = "ALL"; this._maxLv = 5; this._q = ""; this.clearSel(); },
  _guard(go) { if (this.isDirty()) openConfirmDialog(I18N.t("아직 반영하지 않은 내용이 있습니다. 버리고 계속할까요?"), go, { ok: "버리고 계속", kind: "danger" }); else go(); },
  tryClose() { this._guard(() => this.close()); },
  setScope(s) {
    this.render();   // 취소하면 고르기 상자가 원래 서브시스템으로
    this._guard(() => { this._loadFromWbs(s); this.render(); });
  },
  setFilter(f) { this._filter = f; this.clearSel(); this.render(); },
  setLevelView(n) { this._maxLv = parseInt(n, 10) || 5; this.clearSel(); this.render(); },
  search(q) { this._q = String(q || "").trim().toLowerCase(); this.clearSel(); this.render(); },
  _narrowed() { return this._view.length !== this._rows.length; },

  // ---- 그리기 ----
  _cols() { return this.COLS.map((c, i) => Object.assign({ i }, c)).filter(c => c.key !== "system" || this._scope === "ALL"); },   // 서브시스템 하나면 그 칸은 모두 같은 값
  _later() { if (this._timer) return; this._timer = setTimeout(() => { this._timer = 0; if (this._open) this.render(); }, 0); },
  render() {
    if (!this._open) return;
    const v = this._validateAll();
    this._errs = new Map(this._rows.map((r, i) => [r._uid, v.rowErrors[i]]));
    this._view = this._rows.filter(r => r.level <= this._maxLv
      && (this._filter === "ALL" || (this._filter === "DIRTY" ? !!r._dirtyKind : Object.keys(this._errs.get(r._uid)).length > 0))
      && (!this._q || [r.id, r.name, r.owner, r.output, r.reqId].join(" ").toLowerCase().includes(this._q)));
    this._paintBar(v);
    const box = document.getElementById("wbsSheetBox"), top = box.scrollTop, back = GridSelect.focused(this.GRID);
    const head = document.getElementById("wbsSheetHead"), cols = this._cols();
    const h = `<tr><th class="wse-no lw-45" title="${escapeAttr(I18N.t("줄 번호 — 누르거나 끌면 줄 전체를 고름"))}">#</th>${cols.map(c => `<th class="${c.skip ? "wse-skip" : "wse-c-" + c.key} lw-${c.width}"${c.skip ? ` title="${escapeAttr(I18N.t("건너뛸 칸 — 내 엑셀에만 있는 열 (값을 넣지 않음)"))}"` : ""}>${escapeHtml(I18N.t(c.label))}</th>`).join("")}</tr>`;
    if (head.dataset.sig !== h) { head.innerHTML = h; head.dataset.sig = h; }
    VList.render(this.BODY, this._view, {
      key: r => r._uid, row: (r, i) => this._rowHtml(r, i, cols), after: () => this._stick(),
      empty: `<tr><td colspan="${cols.length + 1}" class="u-tc u-c-muted u-p-15">${escapeHtml(I18N.t("보이는 행이 없습니다. 보기 · 찾기를 바꾸거나 아래 칸에 입력 · 붙여넣기 하세요."))}</td></tr>`
    });
    if (box.scrollTop !== top) box.scrollTop = top;
    if (back) GridSelect.focusCell(this.GRID, back.uid, back.key, true);
  },
  _paintBar(v) {
    const set = (id, html) => { document.getElementById(id).innerHTML = html; };
    const systems = this.systems(), one = this._scope !== "ALL";
    set("wseScope", (Permission.canEditAllSubsystems() ? `<option value="ALL"${one ? "" : " selected"}>${escapeHtml(I18N.t("전체 서브시스템"))}</option>` : "")
      + systems.map(s => `<option value="${escapeAttr(s)}"${this._scope === s ? " selected" : ""} data-i18n-skip>${escapeHtml(s)}</option>`).join(""));
    document.getElementById("wseLevelView").value = String(this._maxLv);
    const q = document.getElementById("wseSearch");
    if (document.activeElement !== q) q.value = this._q;
    const chip = (f, txt, cls) => `<button type="button" class="filter-chip${cls || ""}${this._filter === f ? " active" : ""}" data-click="WbsSheetEditor.setFilter" data-click-args='["${f}"]'>${escapeHtml(txt)}</button>`;
    const gone = this.removedCount();
    set("wseChips", chip("ALL", I18N.tf("모든 행 {n}", { n: this._rows.length })) + chip("DIRTY", I18N.tf("고친 행 {n}", { n: v.newCount + v.editCount }))
      + (v.errorCells ? chip("ERROR", I18N.tf("⚠️ 확인할 칸 {n}", { n: v.errorCells }), " wse-err-chip") : ""));
    const t = this._tidy, need = this.needsTidy(), dirty = this.isDirty(), pct = x => (Number(x) || 0).toFixed(1) + "%";
    const sum = I18N.tf("신규 {n} · 수정 {e} · 삭제 {d}", { n: v.newCount, e: v.editCount, d: gone });
    set("wseStatus", t
      ? `<b>${escapeHtml(I18N.t("✅ 정리한 모습 (아직 반영 전)"))}</b> <span>${escapeHtml(sum)}</span> <span>${escapeHtml(I18N.tf("번호 바뀜 {n} · 레벨 맞춤 {l}", { n: t.renum, l: t.levels }))}</span>`
        + (t.before && t.after ? ` <span>${escapeHtml(I18N.tf("계획 {a} → {b} · 실적 {c} → {d}", { a: pct(t.before.p), b: pct(t.after.p), c: pct(t.before.a), d: pct(t.after.a) }))}</span>` : "")
      : dirty ? `<span>${escapeHtml(sum)}</span> <span>${escapeHtml(need ? I18N.t("순서 · 레벨이 바뀌었습니다 — [레벨 · WBS 정리]를 눌러 번호와 상위 값을 맞춘 뒤 반영하세요.") : I18N.t("상위 Task 의 일정 · 실적은 [레벨 · WBS 정리]를 누르면 미리 볼 수 있습니다."))}</span>`
        : `<span>${escapeHtml(I18N.t("칸을 눌러 고치고, 행은 왼쪽 번호를 눌러 고릅니다. 우클릭하면 행 넣기 · 복사 · 삭제 메뉴가 나옵니다."))}</span>`);
    document.getElementById("wseStatus").classList.toggle("is-tidy", !!t);
    document.getElementById("wseUndo").disabled = !this._undoStack.length;
    document.getElementById("wseTidy").dataset.btn = need ? "save" : "neutral";   // 다음에 누를 단추를 강조
    document.getElementById("wseReplace").dataset.btn = this._replaceNext ? "danger" : "neutral";
    document.getElementById("wseApply").textContent = one ? I18N.tf("✅ [{s}]에만 반영", { s: this._scope }) : I18N.t("✅ 전체 WBS 에 반영");
  },
  _rowHtml(r, i, cols) {
    const errs = this._errs.get(r._uid) || {}, orig = this._origMap.get(r._uid);
    const cells = cols.map(c => {
      const k = c.key, ch = r._changedFields[k], cls = [c.skip ? "wse-skip" : "wse-c-" + k];
      let tip = "";
      if (errs[k]) { cls.push("gp-cell-invalid"); tip = "⚠️ " + errs[k]; }
      else if (ch) { cls.push("gp-cell-changed"); tip = I18N.tf("바꾸기 전: {v}", { v: ch.oldVal || "-" }); }
      else if (k === "id" && orig && orig.id !== r.id) { cls.push("gp-cell-changed"); tip = I18N.tf("바꾸기 전: {v}", { v: orig.id }); }
      return `<td class="${cls.join(" ")}" data-wse="${k}"${tip ? ` title="${escapeAttr(tip)}"` : ""}>${this._cellHtml(r, c, orig)}</td>`;
    }).join("");
    return `<tr class="wse-lv-${r.level}${r._isLeaf ? "" : " wse-parent"}"><td class="wse-no">${i + 1}</td>${cells}</tr>`;
  },
  _cellHtml(r, c, orig) {
    if (c.skip) return "";
    const k = c.key, args = UiEvents.args(r._uid, k, "$value"), on = `data-change="WbsSheetEditor.setCell" data-change-args="${args}"`;
    if (k === "id") {
      const tag = r._dirtyKind === "new" ? "new" : r._dirtyKind === "edit" ? "edit" : "";
      return `<span class="wse-id">${escapeHtml(r.id)}</span>${tag ? `<span class="gp-id-tag is-${tag}">${tag.toUpperCase()}</span>` : ""}`;
    }
    if (k === "level") {
      if (r.level === 1 && (orig || r === this._rows[0])) return `<span class="wse-fixed">L1</span>`;
      return `<select ${on}>${[r.level === 1 ? 1 : 0, 2, 3, 4, 5].filter(Boolean).map(n => `<option value="${n}"${r.level === n ? " selected" : ""}>L${n}</option>`).join("")}</select>`;
    }
    if (k === "system") return `<select ${on}>${this.systems().concat(this.systems().includes(r.system) ? [] : [r.system]).map(s => `<option value="${escapeAttr(s)}"${s === r.system ? " selected" : ""} data-i18n-skip>${escapeHtml(s)}</option>`).join("")}</select>`;
    if (!r._isLeaf && this.AUTO.includes(k)) {   // 하위로 계산하는 칸: 정리해 본 뒤에는 계산한 값, 그 전에는 「자동」
      const v = this._tidy && r._calc ? r._calc[k] : "";
      return `<span class="wse-auto-lbl${v || v === 0 ? " is-val" : ""}">${k === "weightScore" ? "-" : (v || v === 0 ? escapeHtml(String(v)) : escapeHtml(I18N.t("자동")))}</span>`;
    }
    if (this.locked(r, k)) return `<span class="wse-fixed" title="${escapeAttr(I18N.t(this.actualLocked(r, k) ? "확정한 실적입니다. 고치려면 [실적 확정] 창에서 확정을 취소하세요." : "상위 레벨 이름은 PM 만 고칩니다"))}">${escapeHtml(r[k])}</span>`;
    const extra = k === "owner" ? ` list="wbsOwnerList"` : "";
    return `<input type="text" value="${escapeAttr(r[k])}"${extra} ${on}>`;
  },
  // 옆으로 넘겨도 남는 칸(줄 번호 · ID · 레벨 · 서브시스템 · Task)의 자리 = 그 앞에 남는 칸들의 실제 너비 (열 순서 · 너비를 바꿔도 맞음)
  STICKY: ["id", "level", "system", "name"],
  _stick() {
    const t = document.getElementById("wbsSheetTable"), ths = [...document.querySelectorAll("#wbsSheetHead th")];
    const keep = this._cols().map((c, i) => ({ k: c.key, th: ths[i + 1] })).filter(x => this.STICKY.includes(x.k)), w = keep.map(x => x.th.offsetWidth);
    let left = ths[0].offsetWidth;
    keep.forEach((x, i) => { t.style.setProperty(`--wse-l-${x.k}`, left + "px"); left += w[i]; });
  },

  // ---- 고르기 · 메뉴 · 단축키 (공통 모듈 GridSelect 에 WBS 에서 할 일을 등록) ----
  clearSel() { GridSelect.clear(); },
  selectRows(uids, focusKey) { GridSelect.selectRows(this.GRID, uids, focusKey); },
  act(what) { GridSelect.act(this.GRID, what); },
  _bind() {
    if (this._bound) return;
    this._bound = true;
    const keep = (s, fn) => { fn(); this.selectRows(s.uids); };
    GridSelect.register(this.GRID, {
      body: this.BODY, modal: "wbsSheetModal", single: true,
      rows: () => this._view, cols: () => this.COLS, rowHead: td => !td.dataset.wse, colOf: td => this.COLS.findIndex(c => c.key === td.dataset.wse),
      locked: (r, k) => this.locked(r, k),
      text: (r, i, c) => { const k = this.COLS[c].key; return !(k in r) || (!r._isLeaf && this.AUTO.includes(k)) || (k === "id" && r.id === r._tmp) ? "" : r[k]; },
      labels: { paste: "복사한 행 넣기 (아래에 새 Task 로)", days: "계획 일정 옮기기 (일)" },
      acts: {
        above: s => this.insertRows(s.uids[0], false, s.n), below: s => this.insertRows(s.uids[s.n - 1], true, s.n),
        paste: s => this.insertCopied(s.uids[s.n - 1], true), del: s => this.removeRows(s.uids),
        left: s => keep(s, () => this.shiftLevel(s.uids, -1)), right: s => keep(s, () => this.shiftLevel(s.uids, 1)),
        up: s => this.moveRows(s.uids, -1), down: s => this.moveRows(s.uids, 1),
        fill: (s, v) => this.fill(s.uids, s.keys, v), clear: s => this.fill(s.uids, s.keys, ""),
        days: (s, n) => keep(s, () => this.shiftDates(s.uids, n))
      },
      keys: { "Alt+ArrowUp": "up", "Alt+ArrowDown": "down", "Alt+ArrowLeft": "left", "Alt+ArrowRight": "right" },
      canUndo: () => this._undoStack.length > 0, undo: () => this.undo(), esc: () => this.tryClose(),
      paint: s => this._paintTools(s),
      keyIn: (e, stop) => this._findKey(e, stop),
      keyOut: (e, stop) => (e.target.id === "wseNewRow" && e.key === "Enter" ? stop(() => this.addTyped(e.target)) : this._findKey(e, stop))
    });
    document.addEventListener("paste", e => { if (this._open && !GridSelect._dialogOpen()) this._paste(e); }, true);
  },
  _findKey(e, stop) {
    if (!(e.ctrlKey || e.metaKey) || String(e.key).toLowerCase() !== "f") return false;
    stop(() => { const q = document.getElementById("wseSearch"); q.focus(); q.select(); });
    return true;
  },
  _paintTools(s) {
    document.querySelectorAll("#wseRowTools button").forEach(b => { b.disabled = !GridSelect.able(this.GRID, JSON.parse(b.dataset.clickArgs)[0]); });
    document.getElementById("wseSelInfo").textContent = s ? I18N.tf("{n}행 선택", { n: s.n }) : I18N.t("행을 고르세요");
  },

  // ---- 새 행 입력 · 붙여넣기 ----
  // 맨 아래 입력칸: 마지막 줄과 같은 레벨로 끝에 더함
  addTyped(inp) {
    const name = String(inp.value || "").trim(), last = this._rows[this._rows.length - 1];
    const level = last ? Math.max(2, last.level) : 1;
    if (!name || wbsUpperBlocked(level)) return;
    this._pushUndo();
    this._rows.push(this._makeRow({ level, system: last ? last.system : (this._scope === "ALL" ? this.systems()[0] : this._scope), name, weightScore: 1, isLeaf: true }, true));
    inp.value = "";
    this._changed();
    GridSelect.show(this.GRID, this._view.length - 1);
    inp.focus();
  },
  _paste(e) {
    const text = e.clipboardData && e.clipboardData.getData("text/plain"), isNew = e.target.id === "wseNewRow";
    if (e.target.id === "wseSearch" || !text) return;
    const matrix = this.parseTsv(text), s = GridSelect.sel(this.GRID), at = GridSelect.focused(this.GRID);
    if (!at && !isNew && GridSelect.pasteOne(this.GRID, matrix)) { e.preventDefault(); e.stopPropagation(); return; }   // 값 하나 → 고른 칸 모두
    if (!matrix.length || (matrix.length === 1 && matrix[0].length === 1 && (at || isNew || !s))) return;   // 한 칸 = 보통 붙여넣기
    e.preventDefault(); e.stopPropagation();
    if (this._replaceNext) {
      this._replaceNext = false;
      this.render();
      return openConfirmDialog(I18N.tf("[{s}] WBS {n}행을 붙인 {m}행으로 통째로 바꿉니다 ([반영]을 눌러야 WBS 가 바뀜). 계속할까요?", { s: this._scope, n: this._rows.length, m: matrix.length }),
        () => this.applyPaste(0, 0, matrix, { replace: true }), { ok: "전체 교체", kind: "danger" });
    }
    if (isNew || (!s && !at)) return this.applyPaste(this._rows.length, 0, matrix);
    if (this._narrowed() && matrix.length > 1) return showToast(I18N.t("⚠️ 일부 줄만 보이는 상태입니다 — 숨은 줄을 덮어쓰지 않게 [전체] · 모든 레벨로 바꾼 뒤 붙여넣으세요."), "warning");
    const uid = at ? at.uid : s.uids[0], col = at ? this.COLS.findIndex(c => c.key === at.key) : s.c0;
    this.applyPaste(this._rows.findIndex(r => r._uid === uid), col, matrix);
  }
});

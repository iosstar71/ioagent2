// =============================================================================
// 표 편집 공통 모듈 (GridSelect) — 엑셀처럼 고르기 · 복사 · 우클릭 메뉴 · 단축키
// -----------------------------------------------------------------------------
//  목록(GridPaste 에 등록한 모든 표)과 WBS 엑셀 편집 창이 같은 것을 씀. 표마다 다른 것은 「무엇을 바꾸나」뿐이라 register 로 받음:
//   body 본문 tbody id · rows() 보이는 순서의 자료 행 · cols() 열 [{ key }] · colOf(td) 열 번호 · rowHead(td) 줄 번호 칸인가
//   text(행, 순서, 열 번호) 복사할 글 (null = 뺌) · acts { 일: fn(sel, 값) } · can(일, sel) 지금 할 수 있나 · labels · keys { "Alt+ArrowUp": "up" }
//   (선택) per 목록의 항목 하나가 몇 줄인가 (투입 인력 = 계획 · 실적 두 줄) · modal 창 id — 열려 있는 동안 이 표만 · single 한 칸도 선택으로 보임 · locked(행, 칸) · paint(sel) · esc() · undo() · canUndo()
//  - 고른 자리는 화면 줄이 아니라 보이는 목록의 순서로 기억 (보이는 줄만 그리는 큰 목록에서도 스크롤해도 유지)
//  - 새 표는 여기에 등록만 하고, 마우스 · 키 · 메뉴 코드를 따로 만들지 않음
// =============================================================================
var GridSelect = {
  _grids: {}, _sel: null, _clips: {}, _drag: false, _moved: false, _suppressClick: false, _editing: false,
  // 메뉴 차례 (null = 구분선) — 이름은 모든 표가 같음, 표에 없는 일은 빠짐
  MENU: [
    ["above", "위에 빈 행 넣기"], ["below", "아래에 빈 행 넣기"], null,
    ["cells", "선택한 영역 복사", "Ctrl+C"], ["copy", "선택한 행 복사"], ["paste", "복사한 행 넣기 (아래에)"], null,
    ["left", "레벨 올리기 (상위로)", "Alt+←"], ["right", "레벨 내리기 (하위로)", "Alt+→"], ["up", "위로 옮기기", "Alt+↑"], ["down", "아래로 옮기기", "Alt+↓"], null,
    ["fill", "첫 행 값으로 아래 채우기", "Ctrl+D"], ["clear", "선택한 칸 비우기", "Delete"], ["days", "날짜 옮기기 (일)"], null,
    ["del", "선택한 행 삭제", "Ctrl+−"], ["undo", "실행 취소", "Ctrl+Z"]
  ],

  register(id, g) {
    this._grids[id] = Object.assign({ id, per: 1, acts: {}, labels: {}, keys: {}, rowHead: () => false }, g);
    this._bind();
  },
  _body(g) { return document.getElementById(g.body) || (document.getElementById(g.id) || { tBodies: [] }).tBodies[0] || null; },
  _shown(g) { const b = this._body(g); return !!b && b.offsetParent !== null; },
  _modal() { return Object.values(this._grids).find(g => g.modal && !document.getElementById(g.modal).hidden) || null; },
  _gridOf(el) {
    const t = el && el.closest ? el.closest("table[id]") : null, g = t && this._grids[t.id], m = this._modal();
    return g && (!m || m === g) ? g : null;
  },

  // ---- 자리: 화면 줄 ↔ 보이는 목록의 순서 ----
  _trs(g) { const b = this._body(g); return b ? [...b.children].filter(x => x.hasAttribute("data-vkey")) : []; },
  _first(g) { const b = this._body(g), st = b && VList._lists[b.id]; return st && st.on ? Math.max(0, st.range[0]) * g.per : 0; },
  _tr(g, i) { return this._trs(g)[i - this._first(g)] || null; },
  _pos(target) {
    const g = this._gridOf(target), td = g && target.closest("td"), tr = td && td.closest("tr"), k = tr ? this._trs(g).indexOf(tr) : -1;
    if (k === -1) return null;
    const i = k + this._first(g), row = g.rows()[i], head = g.rowHead(td);
    return row ? { g, i, uid: row._uid, c: head ? 0 : g.colOf(td), head } : null;
  },
  // 그 줄이 보이게 (화면 밖이라 그려지지 않았으면 그 자리로 스크롤해 그림)
  show(id, i) {
    const g = this._grids[id], b = this._body(g), st = b && VList._lists[b.id];
    if (!this._tr(g, i) && st && st.on && g.rows()[i]) { st.box.scrollTop = Math.max(0, Math.floor(i / g.per) * (st.h || 34) - st.box.clientHeight / 2); VList.draw(st, true); }
    const tr = this._tr(g, i);
    if (tr) tr.scrollIntoView({ block: "nearest" });
    return tr;
  },

  // ---- 고르기 ----
  // 지금 고른 것 { g, r0, r1, c0, c1, rows(줄 전체), n, uids, recs, keys } — 목록에서 한 칸만 누른 것은 고른 것이 아님(보통 입력)
  sel(id) {
    const s = this._sel;
    if (!s || (id && s.g.id !== id)) return null;
    const r0 = Math.min(s.r0, s.r1), r1 = Math.max(s.r0, s.r1), c0 = Math.min(s.c0, s.c1), c1 = Math.max(s.c0, s.c1);
    if (!s.rows && !s.g.single && r0 === r1 && c0 === c1) return null;
    const recs = s.g.rows().slice(r0, r1 + 1);
    if (!recs.length) return null;
    return { g: s.g, r0, r1, c0, c1, rows: s.rows, n: recs.length, recs, uids: recs.map(r => r._uid), keys: s.g.cols().slice(c0, c1 + 1).map(c => c.key), multi: s.rows || r0 !== r1 || c0 !== c1 };
  },
  _set(g, a, b, rows) {
    const list = g.rows();
    this._sel = { g, r0: a.i, r1: b.i, c0: rows ? 0 : a.c, c1: rows ? g.cols().length - 1 : b.c, rows: !!rows, u0: (list[a.i] || {})._uid, u1: (list[b.i] || {})._uid };
    this.paint(g);
  },
  clear() { const s = this._sel; this._sel = null; if (s) this.paint(s.g); },
  selectRows(id, uids, focusKey) {
    const g = this._grids[id], list = g.rows(), at = uids.map(u => list.findIndex(r => r._uid === u)).filter(i => i !== -1);
    if (!at.length) return this.clear();
    const a = Math.min(...at);
    if (Math.max(...at) - a !== at.length - 1) { this.clear(); return this.show(id, a); }   // 정렬한 목록에서 떨어져 놓이면 사이의 다른 행까지 고르지 않게
    this._set(g, { i: a }, { i: Math.max(...at) }, true);
    if (focusKey) this.focusCell(id, uids[0], focusKey); else this.show(id, a);
    this.paint(g);
  },
  paint(g) {
    const table = document.getElementById(g.id), s = this.sel(g.id);
    if (!table) return;
    const CLS = ["gp-sel", "gp-sel-t", "gp-sel-b", "gp-sel-l", "gp-sel-r"];
    table.querySelectorAll(".gp-sel").forEach(x => x.classList.remove(...CLS));
    table.querySelectorAll(".gp-row-sel").forEach(x => x.classList.remove("gp-row-sel"));
    if (s) {
      const first = this._first(g);
      this._trs(g).forEach((tr, k) => {
        const i = first + k;
        if (i < s.r0 || i > s.r1) return;
        tr.classList.toggle("gp-row-sel", s.rows);
        const tds = [...tr.cells].filter(td => { const c = g.rowHead(td) ? -1 : g.colOf(td); return c >= s.c0 && (c <= s.c1 || s.rows); });
        tds.forEach((td, j) => {
          td.classList.add("gp-sel");
          td.classList.toggle("gp-sel-t", i === s.r0); td.classList.toggle("gp-sel-b", i === s.r1);
          td.classList.toggle("gp-sel-l", j === 0); td.classList.toggle("gp-sel-r", j === tds.length - 1);
        });
      });
    }
    if (g.paint) g.paint(s);
  },
  // 표를 다시 그린 뒤 (VList): 같은 행이 그 자리에 있으면 다시 칠하고, 목록이 달라졌으면 선택을 풂
  onDraw(st) {
    const s = this._sel;
    if (!s || this._body(s.g) !== st.tbody) return;
    const list = s.g.rows(), u = i => (list[i] || {})._uid;
    if (u(s.r0) !== s.u0 || u(s.r1) !== s.u1) this._sel = null;
    this.paint(s.g);
  },

  // ---- 할 수 있는 일 · 하기 (메뉴 · 단추 · 단축키가 같은 길) ----
  clip(id) { return this._clips[id] || null; },
  // true 할 수 있음 · false 지금은 안 됨 · null 이 표에 없는 일
  able(id, act) {
    const g = this._grids[id], s = this.sel(id);
    if (act === "cells" || act === "copy") return !!s;
    if (act === "undo") return g.undo ? !!g.canUndo() : null;
    if (!g.acts[act]) return null;
    if (!s || (act === "paste" && !this.clip(id)) || (act === "clear" && s.rows) || (act === "fill" && (s.rows || s.n < 2))) return false;
    return !g.can || g.can(act, s) !== false;
  },
  act(id, act) {
    this.closeMenu();
    const g = this._grids[id], ok = this.able(id, act), s = this.sel(id);
    if (act === "fill" && !ok) return showToast(I18N.t("⚠️ 채울 칸을 위에서 아래로 끌어 두 줄 이상 고르세요."), "warning");
    if (!ok) return;
    if (act === "undo") return g.undo();
    if (act === "cells" || act === "copy") return this.copy(s, act === "copy");
    if (act === "days") return openPromptDialog(I18N.tf("선택한 {n}행의 날짜를 며칠 옮길까요?", { n: s.n }), "7", v => {
      const n = parseInt(v, 10);
      if (!n) return showToast(I18N.t("⚠️ 옮길 날 수를 숫자로 입력하세요 (앞으로 당기면 -7)."), "warning");
      g.acts.days(s, n);
    }, { ok: "옮기기", hint: I18N.t("뒤로 7일이면 7, 앞으로 7일이면 -7 · 주말 · 공휴일은 따로 확인하세요") });
    g.acts[act](s);
  },
  // 엑셀에 붙일 수 있는 글로 + 행 전체면 [복사한 행 넣기]용으로도 기억
  copy(s, rows) {
    const g = s.g, all = rows || s.rows, to = g.cols().length - 1;
    const lines = s.recs.map((r, k) => {
      const out = [];
      for (let c = all ? 0 : s.c0; c <= (all ? to : s.c1); c++) { const v = g.text(r, s.r0 + k, c); if (v !== null && v !== undefined) out.push(GridPaste._h.toTsvCell(v)); }
      return out;
    }).filter(x => x.length);
    GridPaste._writeClipboard(lines.map(x => x.join("\t")).join("\n"));
    if (all) { this._clips[g.id] = { rows: JSON.parse(JSON.stringify(s.recs)) }; this.paint(g); }
    showToast(all && g.acts.paste ? I18N.tf("📋 {n}행을 복사했습니다. 넣을 자리에서 우클릭 → [복사한 행 넣기], 또는 엑셀에 붙여넣기(Ctrl+V).", { n: s.n })
      : I18N.tf("📋 선택한 영역({r}행 × {c}열)을 복사했습니다. 엑셀이나 표에 Ctrl+V 로 붙여넣으세요.", { r: lines.length, c: Math.max(0, ...lines.map(x => x.length)) }));
  },
  // 붙여넣기: 고른 칸이 여럿이고 값이 하나면 모두 그 값으로. 처리했으면 true
  pasteOne(id, matrix) {
    const s = this.sel(id), g = this._grids[id];
    if (!s || s.rows || !s.multi || matrix.length !== 1 || matrix[0].length !== 1 || !g.acts.fill || (g.can && g.can("fill", s) === false)) return false;
    g.acts.fill(s, matrix[0][0]);
    return true;
  },

  // ---- 우클릭 메뉴 ----
  closeMenu() { const m = document.getElementById("gpContextMenu"); if (m) m.remove(); return !!m; },
  menu(id, x, y) {
    this.closeMenu();
    const g = this._grids[id], s = this.sel(id);
    let html = "", line = false;
    this.MENU.forEach(it => {
      if (!it) { line = !!html; return; }
      const ok = this.able(id, it[0]);
      if (ok === null) return;
      html += (line ? "<hr>" : "") + `<button type="button" class="gp-ctx-item" data-click="GridSelect.act" data-click-args="${UiEvents.args(id, it[0])}"${ok ? "" : " disabled"}><span>${escapeHtml(I18N.t(g.labels[it[0]] || it[1]))}</span>${it[2] ? `<kbd>${it[2]}</kbd>` : ""}</button>`;
      line = false;
    });
    const m = document.createElement("div");
    m.id = "gpContextMenu"; m.className = "gp-ctx-menu";
    m.innerHTML = `<div class="gp-ctx-head">${escapeHtml(I18N.tf("{n}행 선택", { n: s.n }))}</div>${html}`;
    document.body.appendChild(m);
    m.style.left = Math.max(4, Math.min(x, window.innerWidth - m.offsetWidth - 8)) + "px";
    m.style.top = Math.max(4, Math.min(y, window.innerHeight - m.offsetHeight - 8)) + "px";
  },

  // ---- 칸 이동 ----
  CELL: ".lz-ed[data-ed], input:not([readonly]):not([disabled]):not([type=checkbox]), select:not([disabled])",
  // 입력 중인 칸 { g, i, uid, c, key }
  focused(id) {
    const p = document.activeElement ? this._pos(document.activeElement) : null;
    return p && !p.head && (!id || p.g.id === id) ? Object.assign(p, { key: (p.g.cols()[p.c] || {}).key }) : null;
  },
  focusCell(id, uid, key, quiet) {
    const g = this._grids[id], i = g.rows().findIndex(r => r._uid === uid), c = g.cols().findIndex(x => x.key === key);
    const tr = i === -1 ? null : (quiet ? this._tr(g, i) : this.show(id, i));
    return this._open(tr && [...tr.cells].find(td => !g.rowHead(td) && g.colOf(td) === c));
  },
  _open(td) {
    const el = td && td.querySelector(this.CELL);
    if (!el) return false;
    const inp = el.classList.contains("lz-ed") ? LazyEdit.open(el, false) : el;
    inp.focus({ preventScroll: true });
    if (inp.select) inp.select();
    return true;
  },
  // 위 · 아래 행의 같은 칸으로 (고칠 수 없는 칸은 건너뜀). 고친 값을 먼저 확정해 표가 다시 그려진 뒤에 옮김
  _goRow(at, dir) {
    const g = at.g, uids = g.rows().map(r => r._uid), id = g.id;
    document.activeElement.blur();
    setTimeout(() => {
      this.clear();
      for (let i = at.i + dir; i >= 0 && i < uids.length; i += dir) {
        const r = g.rows().find(x => x._uid === uids[i]);
        if (!r || (g.locked && g.locked(r, at.key))) continue;
        if (this.focusCell(id, uids[i], at.key)) return;
      }
      const add = dir > 0 && this._body(g).querySelector("tr.gp-new-row input");   // 끝 = 새 행 입력칸
      if (add) add.focus();
    }, 0);
  },
  _goCol(el, dir) {
    let td = el.closest("td");
    while (td) {
      td = dir > 0 ? td.nextElementSibling : td.previousElementSibling;
      if (td && td.offsetParent !== null && this._open(td)) return true;
    }
    return false;
  },

  // ---- 마우스 · 키 ----
  _dialogOpen() { return ["confirmDialogModal", "promptDialogModal", "wbsSheetColsModal"].some(id => { const m = document.getElementById(id); return !!m && m.style.display === "flex"; }); },
  _bind() {
    if (this._ready) return;
    this._ready = true;
    VList.onDraw.push(st => this.onDraw(st));
    document.addEventListener("mousedown", e => this._down(e), true);
    document.addEventListener("mousemove", e => this._move(e));
    document.addEventListener("mouseup", () => this._up());
    document.addEventListener("click", e => { if (this._suppressClick) { this._suppressClick = false; e.preventDefault(); e.stopPropagation(); } }, true);
    document.addEventListener("contextmenu", e => this._context(e));
    // window 에서 먼저 받음 — 창 뒤에 있는 화면의 단축키(Ctrl+F · Alt+화살표)가 함께 움직이지 않게
    window.addEventListener("keydown", e => { if (!this._dialogOpen()) this._key(e); }, true);
  },
  _down(e) {
    const t = e.target;
    if (!t.closest || t.closest("#gpContextMenu")) return;
    this.closeMenu();
    this._editing = document.activeElement === t && /^(INPUT|TEXTAREA)$/.test(t.tagName);   // 이미 글자를 고치던 칸에서는 브라우저의 우클릭 메뉴
    if (e.button !== 0) return;
    const p = t.closest("button") ? null : this._pos(t), s = this._sel;
    if (!p) { if (s && !(s.g.modal && t.closest("#" + s.g.modal)) && !t.closest(".modal-overlay, .modal")) this.clear(); return; }
    if (e.shiftKey && s && s.g === p.g) {
      e.preventDefault();
      if (document.activeElement) document.activeElement.blur();
      return this._set(p.g, { i: s.r0, c: s.c0 }, p, s.rows);
    }
    if (p.head) { e.preventDefault(); if (document.activeElement) document.activeElement.blur(); }   // 고치던 칸을 확정하고 행 고르기
    if (s && s.g !== p.g) this.clear();
    this._set(p.g, p, p, p.head);
    this._drag = true; this._moved = false;
  },
  _move(e) {
    const s = this._sel;
    if (!this._drag || !s) return;
    const p = this._pos(e.target);
    if (!p || p.g !== s.g || (p.i === s.r1 && (s.rows || p.c === s.c1))) return;
    if (!this._moved) {
      this._moved = true;
      document.getElementById(s.g.id).classList.add("gp-selecting");
      if (document.activeElement) document.activeElement.blur();
      window.getSelection().removeAllRanges();
    }
    this._set(s.g, { i: s.r0, c: s.c0 }, p, s.rows);
  },
  _up() {
    if (!this._drag) return;
    this._drag = false;
    if (this._sel) document.getElementById(this._sel.g.id).classList.remove("gp-selecting");
    if (this._moved) { this._suppressClick = true; setTimeout(() => { this._suppressClick = false; }, 60); }   // 끌어서 고른 뒤 상세 패널이 열리지 않게
  },
  _context(e) {
    const p = this._pos(e.target);
    if (!p || this._editing) return;
    e.preventDefault();
    const s = this.sel(p.g.id);
    if (!s || p.i < s.r0 || p.i > s.r1) { if (document.activeElement) document.activeElement.blur(); this._set(p.g, p, p, true); }
    this.menu(p.g.id, e.clientX, e.clientY);
  },
  _key(e) {
    if (e.isComposing || e.keyCode === 229) return;
    const modal = this._modal(), t = e.target, at = this.focused(), typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
    const g = modal || (this._sel && this._shown(this._sel.g) ? this._sel.g : at && at.g), s = g && this.sel(g.id);
    const ctrl = e.ctrlKey || e.metaKey, k = e.key, low = String(k).toLowerCase(), stop = fn => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (k === "Escape") {
      if (this.closeMenu()) return stop(() => {});
      if (s) return stop(() => { if (at) document.activeElement.blur(); this.clear(); });
      if (modal && modal.esc) return stop(() => modal.esc());
      return;
    }
    if (typing && !at) { if (g && g.keyOut) g.keyOut(e, stop); return; }   // 표 밖의 입력칸
    if (ctrl && !e.shiftKey && low === "z") {
      const u = g || Object.values(this._grids).find(x => x.undo && x.canUndo() && this._shown(x));
      if (u && u.undo && u.canUndo() && !(typing && t.value !== t.defaultValue && t.tagName !== "SELECT")) return stop(() => u.undo());   // 글자를 고치는 중이면 브라우저의 되돌리기
      return;
    }
    if (!g) return;
    const act = g.keys[(e.altKey ? "Alt+" : "") + k];
    if (act && !ctrl && s) return stop(() => { if (at) document.activeElement.blur(); this.act(g.id, act); });
    if (g.keyIn && g.keyIn(e, stop, at)) return;
    if (s && s.multi) {
      if (ctrl && !e.shiftKey && (low === "c" || e.code === "KeyC")) return stop(() => this.copy(s, false));
      if (ctrl && low === "d" && g.acts.fill) return stop(() => this.act(g.id, "fill"));
      if (ctrl && (k === "-" || k === "_") && g.acts.del) return stop(() => this.act(g.id, "del"));
      if (k === "Delete" && !at && g.acts.clear) return stop(() => this.act(g.id, "clear"));
    }
    if (!at || ctrl || e.altKey || !typing) return;
    const input = t.tagName === "INPUT";
    if (k === "Enter" || (input && !t.list && (k === "ArrowDown" || k === "ArrowUp"))) return stop(() => this._goRow(at, k === "ArrowUp" || (k === "Enter" && e.shiftKey) ? -1 : 1));
    if (k === "ArrowLeft" || k === "ArrowRight") {   // 글자 끝에서 옆 칸으로 (날짜 칸은 연 · 월 · 일 이동)
      const dir = k === "ArrowRight" ? 1 : -1;
      if (input && (t.type !== "text" || t.selectionStart !== t.selectionEnd || t.selectionStart !== (dir > 0 ? t.value.length : 0))) return;
      if (this._goCol(t, dir)) { e.preventDefault(); e.stopPropagation(); }
    }
  }
};
window.GridSelect = GridSelect;

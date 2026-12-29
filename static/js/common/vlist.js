// =============================================================================
// 공통 목록 엔진 (VList) — 목록 화면은 모두 이것으로 그림
// -----------------------------------------------------------------------------
//  - 화면은 「보일 행 목록(items) + 행 하나를 그리는 함수(row)」만 넘김. 행 HTML 은 화면의 열 정의 그대로
//  - 행이 THRESHOLD 이하면 모두 그림 (지금까지와 같음). 넘으면 표 상자(.table-container · .vl-box)에 보이는 행 + 위아래 여유만 그리고
//    입력칸 · 선택 상자는 누를 때 바뀌는 글자 칸(LazyEdit) — 3천 줄이어도 화면 요소는 늘 수십 줄 분량
//  - 한 항목이 여러 줄이어도 됨 (투입 인력: 사람마다 계획 · 실적 두 줄) — 높이는 그린 항목의 실제 평균으로 맞춤
//  - 찾기: 보이는 행만 그리는 목록에서는 브라우저 찾기(Ctrl+F)가 화면 밖 행을 못 찾으므로 Ctrl+F → 목록 찾기 칸(VFind, 자료 전체 · 모든 칸)
//  - 행 열쇠(key): 찾기 · 이동(reveal)에 씀 — 행 <tr> 에 data-vkey 로 붙음
// =============================================================================
var VList = {
  THRESHOLD: 60,   // 표 상자에 보이는 줄(약 17) + 위아래 여유(20씩) — 이보다 적으면 모두 그려도 차이 없음
  BUFFER: 20,      // 보이는 줄 위아래로 더 그려 두는 항목 수
  MARGIN: 4,       // 보이는 줄이 그린 범위 가장자리에서 이만큼 안쪽이면 다시 그리지 않음
  _lists: {},      // tbody id → 상태
  onDraw: [],      // 그린 뒤 부를 것 (fn(st)) — 고른 칸을 다시 칠함 (GridSelect)
  _ext: {},        // 따로 그리는 목록(WBS · Gantt)의 찾기 연결 — 탭 id → { items, text, key, reveal }

  // tbody(요소 또는 id) 에 items 를 그림
  //  o: { row(item, i) → "<tr …>…</tr>"(여러 줄 가능), key(item) → 행 열쇠, text(item) → 찾기 글(없으면 행 자료의 모든 값),
  //       empty: 항목이 없을 때 행 HTML, after(): 그린 뒤 (열 너비 등), all: 늘 모두 그림, rowOf(item) → 자료 행 (붙여넣기) }
  render(tbody, items, o) {
    if (typeof tbody === "string") tbody = document.getElementById(tbody);
    if (!tbody) return null;
    const id = tbody.id || (tbody.id = "vl" + Math.random().toString(36).slice(2, 8));
    const st = this._lists[id] || (this._lists[id] = { tbody, h: 0 });
    st.tbody = tbody; st.items = items || []; st.o = o || {};
    st.box = tbody.closest(".table-container, .vl-box");
    const table = tbody.closest("table");
    const was = st.on;
    st.on = !o.all && st.items.length > this.THRESHOLD && !!st.box;   // all: 늘 모두 그림 (체크 칸으로 고르는 창 — 고른 칸을 화면에서 모아 읽음)
    if (table) table.classList.toggle("vl-on", st.on);
    if (st.box) st.box.classList.toggle("vl-scroll", st.on);
    this._hint(st);
    st.range = [-1, -1];
    if (!st.on) {
      tbody.innerHTML = st.items.length ? st.items.map((it, i) => this._keyed(st, it, o.row(it, i))).join("") : (o.empty || "");
      if (o.after) o.after(st);
      this.onDraw.forEach(f => f(st));
      return st;
    }
    // 화면을 통째로 다시 그리는 곳(패치 · 외부 의존)은 표 요소가 새로 생김 — 요소마다 한 번 묶음
    if (!tbody._vlBound) { tbody._vlBound = true; LazyEdit.bind(tbody); }
    if (!st.box._vlBound) {
      st.box._vlBound = true;
      const box = st.box;
      box.addEventListener("scroll", () => {
        const cur = Object.values(this._lists).find(x => x.box === box);
        if (!cur || cur.raf || !cur.on) return;
        cur.raf = requestAnimationFrame(() => { cur.raf = 0; this.draw(cur); });
      }, { passive: true });
    }
    if (!was) st.h = 0;
    this.draw(st, true);
    return st;
  },
  // 행 HTML 의 <tr> 마다 열쇠
  _keyed(st, it, html) {
    if (!st.o.key) return html;
    const k = escapeAttr(String(st.o.key(it)));
    return html.replace(/<tr\b/g, `<tr data-vkey="${k}"`);
  },
  // 스크롤 자리(top) · 상자 높이 → 보이는 항목 [처음, 끝) — WBS 표 · Gantt 도 이것을 씀
  //  필터로 목록이 짧아졌으면 앞 목록의 스크롤 자리가 새 목록의 끝을 넘음 → 끝 항목들이 보이게 (그대로 두면 빈 화면)
  view(top, height, h, n) {
    const first = Math.min(Math.floor(top / h), Math.max(0, n - Math.floor(height / h)));
    return [first, Math.min(n, Math.max(first, Math.ceil((top + height) / h)))];
  },
  // 필터를 바꾼 목록은 맨 위부터
  toTop(tableId) {
    const t = document.getElementById(tableId), box = t && t.closest(".table-container, .vl-box");
    if (box) box.scrollTop = 0;
  },
  // 지금 스크롤 위치에서 보일 항목만 그림 (입력 중인 칸은 확정한 뒤 다시 그리고 같은 칸으로 돌아옴)
  draw(st, force) {
    if (!st.on) return;
    const box = st.box, n = st.items.length, head = st.tbody.closest("table").tHead;
    const h = st.h || 34, headH = head ? head.offsetHeight : 0;
    const top = Math.max(0, box.scrollTop - headH);
    const [vFirst, vLast] = this.view(top, box.clientHeight || window.innerHeight, h, n);
    const [f0, l0] = st.range;
    if (!force && f0 >= 0 && vFirst >= Math.min(f0 + this.MARGIN, f0 === 0 ? 0 : n) && vLast <= Math.max(l0 - this.MARGIN, l0 === n ? n : 0)) return;
    const first = Math.max(0, vFirst - this.BUFFER), last = Math.min(n, vLast + this.BUFFER);
    if (!force && first === f0 && last === l0) return;
    let back = null;
    const a = document.activeElement;
    if (a && a !== document.body && st.tbody.contains(a)) {
      const tr = a.closest("tr[data-vkey]");
      back = tr ? { key: tr.getAttribute("data-vkey"), cell: LazyEdit.keyOf(a) } : null;
      if (typeof a.blur === "function") a.blur();
      if (!st.on || st.items.length !== n) return;
    }
    st.range = [first, last];
    const cols = (head && head.rows.length) ? Array.prototype.reduce.call(head.rows[head.rows.length - 1].cells, (s, c) => s + (c.colSpan || 1), 0) : 20;
    const pad = `<tr class="vl-pad" aria-hidden="true"><td colspan="${cols}"></td></tr>`;
    const saved = box.scrollTop;
    st.tbody.innerHTML = pad + st.items.slice(first, last).map((it, k) => LazyEdit.wrap(this._keyed(st, it, st.o.row(it, first + k)))).join("") + pad;
    const pads = st.tbody.querySelectorAll(":scope > .vl-pad > td");
    pads[0].style.height = (first * h) + "px";
    pads[1].style.height = ((n - last) * h) + "px";
    if (box.scrollTop !== saved) box.scrollTop = saved;
    // 항목 높이 = 그린 항목들의 실제 평균 (처음 한 번은 잰 높이로 다시 그림)
    const drawn = last - first;
    if (drawn > 0) {
      const real = (st.tbody.offsetHeight - first * h - (n - last) * h) / drawn;
      if (real > 0 && Math.abs(real - h) > 1) {
        const firstTime = !st.h;
        st.h = real;
        if (firstTime) return this.draw(st, true);
      } else if (!st.h) st.h = h;
    }
    if (st.o.after) st.o.after(st);
    this.onDraw.forEach(f => f(st));
    if (back && back.cell) {
      const tr = st.tbody.querySelector(`tr[data-vkey="${CSS.escape(back.key)}"]`);
      const cell = tr && Array.prototype.find.call(tr.querySelectorAll("input, select, textarea, .lz-ed[data-ed]"), x => LazyEdit.keyOf(x) === back.cell);
      if (cell) { if (cell.classList.contains("lz-ed")) LazyEdit.open(cell, false); else cell.focus({ preventScroll: true }); }
    }
  },
  // 줄이 많아 보이는 부분만 그릴 때 표 위에 한 줄 안내 (찾기 단추)
  _hint(st) {
    if (!st.box) return;
    let el = st.box.previousElementSibling;
    if (!el || !el.classList.contains("vl-hint")) {
      if (!st.on) return;
      el = document.createElement("div");
      el.className = "vl-hint";
      el.innerHTML = `<span></span><button type="button" class="btn btn-sm" data-click="VFind.open">🔍 ${escapeHtml(I18N.t("전체에서 찾기"))} (Ctrl+F)</button>`;
      st.box.parentNode.insertBefore(el, st.box);
    }
    el.hidden = !st.on;
    if (st.on) el.firstElementChild.textContent = I18N.tf("{n}건 — 줄이 많아 보이는 부분만 그립니다", { n: st.items.length });
  },
  // 붙여넣기 · 상세 패널이 쓰는 「보이는 순서의 자료 행」 — 화면에 그려지지 않은 행까지 (rowOf: 항목 → 자료 행)
  rowsOf(tbody) {
    const st = tbody && this._lists[tbody.id];
    if (!st || !st.items) return null;
    const f = st.o.rowOf || (it => (it && it.row) || it);
    return st.items.map(f);
  },
  // 표의 한 줄(tr)이 보이는 순서로 몇 번째 항목인가 (보이는 부분만 그릴 때 화면의 줄 번호와 다름) — 새 행 입력 줄은 끝
  indexOfTr(tbody, tr) {
    const st = tbody && this._lists[tbody.id];
    if (!st || !st.on || !tr) return -1;
    if (tr.classList.contains("gp-new-row")) return st.items.length;
    const k = tr.getAttribute("data-vkey");
    return k === null ? -1 : st.items.findIndex(it => String(st.o.key(it)) === k);
  },
  // 그 탭 안의 목록들 (찾기 · 이동 대상)
  inTab(tabId) {
    const pane = tabId ? document.getElementById(tabId) : document.querySelector(".tab-pane.active");
    const out = Object.values(this._lists).filter(st => st.tbody.isConnected && pane && pane.contains(st.tbody) && st.items && st.items.length && st.tbody.offsetParent !== null);
    if (tabId && this._ext[tabId]) out.unshift(Object.assign({ ext: true }, this._ext[tabId]));
    return out;
  },
  // 이 탭에서 Ctrl+F 를 목록 찾기로 받나 (보이는 부분만 그리는 목록이 있을 때만 — 다른 화면은 브라우저 찾기 그대로)
  wantsFind(tabId) { return this.inTab(tabId).some(st => st.ext ? st.on() : st.on); },
  // 행 하나 찾기 글: 화면이 준 text, 없으면 행 자료의 모든 글 · 숫자 값
  textOf(st, it) {
    if (st.o && st.o.text) return String(st.o.text(it) || "").toLowerCase();
    if (st.text) return String(st.text(it) || "").toLowerCase();
    const r = it && it.row ? it.row : it;
    // 사람 칸은 멤버 ID 로 저장 — 이름으로도 찾게 (Who)
    return Object.keys(r || {}).filter(k => k[0] !== "_").map(k => r[k]).filter(v => typeof v === "string" || typeof v === "number")
      .map(v => (typeof v === "string" && Who.user(v) ? `${v} ${Who.name(v)}` : v)).join(" ").toLowerCase();
  },
  keyOf(st, it) { return String(st.ext ? st.key(it) : (st.o.key ? st.o.key(it) : "")); },
  // 그 항목을 보이게 (그려지지 않았으면 그 자리로 스크롤해 그림) 하고 잠깐 강조
  reveal(st, it) {
    if (st.ext) return st.reveal(it);
    const i = st.items.indexOf(it), key = this.keyOf(st, it);
    if (i === -1) return false;
    if (st.on) {
      const head = st.tbody.closest("table").tHead;
      st.box.scrollTop = Math.max(0, i * (st.h || 34) + (head ? head.offsetHeight : 0) - st.box.clientHeight / 3);
      this.draw(st, true);
    }
    const tr = key ? st.tbody.querySelector(`tr[data-vkey="${CSS.escape(key)}"]`) : null;
    if (!tr) return false;
    if (!st.on) tr.scrollIntoView({ block: "center" });
    this.flash(tr);
    return true;
  },
  flash(tr) { tr.classList.add("g-flash"); setTimeout(() => tr.classList.remove("g-flash"), 2200); },
  // 열쇠로 이동 (Ctrl+K 검색 · 다른 화면에서 이 행으로)
  revealKey(tabId, key) {
    const k = String(key);
    for (const st of this.inTab(tabId)) {
      const items = st.ext ? st.items() : st.items, idOf = x => String(((x && x.row) || x || {}).id);
      const it = items.find(x => this.keyOf(st, x) === k) || items.find(x => idOf(x) === k);   // 행 열쇠, 없으면 ID (산출물은 열쇠가 _uid)
      if (it) return this.reveal(st, it) !== false;
    }
    return false;
  }
};
window.VList = VList;

// -----------------------------------------------------------------------------
// 목록 찾기 칸 (Ctrl+F · 표 위 [전체에서 찾기]) — 지금 화면 목록의 자료 전체에서 모든 칸을 찾아 다음 · 이전으로 이동
// -----------------------------------------------------------------------------
var VFind = {
  _hits: [], _at: -1,
  el() {
    let el = document.getElementById("vFindBar");
    if (el) return el;
    el = document.createElement("div");
    el.id = "vFindBar";
    el.className = "vfind-bar";
    el.hidden = true;
    el.innerHTML = `<span class="vfind-ico">🔍</span><input type="search" id="vFindInput" autocomplete="off" placeholder="${escapeAttr(I18N.t("이 목록 전체에서 찾기 (모든 칸)"))}" data-input="VFind.search" data-keydown="VFind.key" data-keydown-args='["$event"]'>`
      + `<span class="vfind-count" id="vFindCount"></span><button type="button" class="btn btn-sm" data-click="VFind.move" data-click-args="[-1]" title="${escapeAttr(I18N.t("이전"))}">▲</button>`
      + `<button type="button" class="btn btn-sm" data-click="VFind.move" data-click-args="[1]" title="${escapeAttr(I18N.t("다음"))}">▼</button><button type="button" class="btn btn-sm btn-ico" data-btn="close" data-click="VFind.close" title="${escapeAttr(I18N.t("닫기"))}">✕</button>`;
    document.body.appendChild(el);
    return el;
  },
  open() {
    const el = this.el(), inp = document.getElementById("vFindInput");
    el.hidden = false;
    inp.focus(); inp.select();
    if (inp.value) this.search();
  },
  close() { const el = document.getElementById("vFindBar"); if (el) el.hidden = true; },
  search() {
    const q = String(document.getElementById("vFindInput").value || "").trim().toLowerCase();
    this._hits = [];
    if (q) VList.inTab(GShell.current).forEach(st => (st.ext ? st.items() : st.items).forEach(it => { if (VList.textOf(st, it).indexOf(q) !== -1) this._hits.push({ st, it }); }));
    this._at = -1;
    this._count();
    if (this._hits.length) this.move(1);
  },
  move(d) {
    if (!this._hits.length) return;
    this._at = (this._at + d + this._hits.length) % this._hits.length;
    const h = this._hits[this._at];
    VList.reveal(h.st, h.it);
    this._count();
  },
  _count() {
    const c = document.getElementById("vFindCount");
    if (c) c.textContent = this._hits.length ? `${this._at + 1} / ${this._hits.length}` : (document.getElementById("vFindInput").value ? I18N.t("없음") : "");
  },
  key(e) {
    if (e.key === "Enter") { e.preventDefault(); this.move(e.shiftKey ? -1 : 1); }
    else if (e.key === "Escape") { e.preventDefault(); this.close(); }
  }
};
window.VFind = VFind;
// Ctrl+F: 보이는 부분만 그리는 목록이 있는 화면에서만 목록 찾기 (그 밖은 브라우저 찾기)
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === "f" && VList.wantsFind(GShell.current)) {
    e.preventDefault();
    VFind.open();
  }
}, true);

// -----------------------------------------------------------------------------
// 편집할 때만 입력칸 (보이는 줄만 그릴 때 — WBS 와 모든 목록 공통): 평소에는 글자로 보이고, 누르거나 Tab 으로 들어오면 그 자리에 원래 입력칸
//  입력칸(특히 날짜)은 화면 요소가 많아 줄마다 11개씩 두면 표를 열 때마다 계산이 커짐. 입력칸은 data-ed 에 그대로 담아 두고
//  바꿔 끼우므로 값 저장 · 다시 계산은 예전과 같은 처리(data-change → UiEvents)
// -----------------------------------------------------------------------------
var LazyEdit = {
  wrap(html) {
    return html
      .replace(/<select\b[\s\S]*?<\/select>/g, m => this._span(m, true))
      .replace(/<input\b[^>]*>/g, m => /\stype="(password|checkbox|radio|file)"/.test(m) ? m : this._span(m, false));   // 암호 · 체크 칸은 그대로 (id 로 읽거나 눌러서 바로 바뀜)
  },
  _span(tag, isSelect) {
    const open = isSelect ? tag.slice(0, tag.indexOf(">") + 1) : tag;
    const attr = n => { const r = new RegExp("\\s" + n + "=\"([^\"]*)\"").exec(open); return r ? r[1] : ""; };
    const kind = isSelect ? "select" : (attr("type") || "text");
    let shown = attr("value"), own = kind === "text";   // 글자 입력칸의 값은 사람이 적은 것 — 영어 화면에서도 그대로 (설명 title 은 번역)
    if (isSelect) { const o = /<option([^>]*\sselected[^>]*)>([\s\S]*?)<\/option>/.exec(tag); shown = o ? o[2] : ""; own = !!o && o[1].includes("data-i18n-skip"); }
    const ro = /\s(readonly|disabled)(\s|>|=)/.test(open);
    const cls = attr("class"), title = attr("title"), dow = attr("data-dow");
    return `<span class="lz-ed lz-ed-${kind}${cls ? " " + cls : ""}"${own ? ' data-i18n-skip="text"' : ""}${dow ? ` data-dow="${dow}"` : ""}${title ? ` title="${title}"` : ""}${ro ? "" : ` tabindex="0" data-ed="${escapeAttr(tag)}"`}>${shown}</span>`;
  },
  // 글자 칸 → 원래 입력칸 (누르면 날짜는 달력도 바로). noFocus: 입력칸으로만 바꿈
  open(span, byPointer, noFocus) {
    const tpl = document.createElement("template");
    tpl.innerHTML = span.getAttribute("data-ed") || "";
    const el = /** @type {HTMLInputElement} */ (tpl.content.firstElementChild);
    if (!el) return;
    span.replaceWith(el);
    if (noFocus) return el;
    el.focus({ preventScroll: true });   // 글자 칸은 이미 보이는 자리 (누름 · Tab 으로 들어올 때 브라우저가 스크롤해 둠)
    if (byPointer && el.type === "date" && el.showPicker) { try { el.showPicker(); } catch (e) { /* 사용자 동작이 아닐 때 */ } }
    return el;
  },
  // 입력칸 속성 하나 (글자 칸이면 담아 둔 입력칸에서)
  attr(el, name) {
    if (!el || !el.getAttribute) return null;
    if (!el.hasAttribute("data-ed")) return el.getAttribute(name);
    const r = new RegExp("\\s" + name + "=\"([^\"]*)\"").exec(el.getAttribute("data-ed"));
    return r ? r[1] : null;
  },
  // 칸을 가리키는 열쇠 = 입력칸의 data-* 속성 전부 (글자 칸은 담아 둔 입력칸에서) — 화면마다 칸을 가리키는 속성이 다름
  //  (WBS · 목록 data-change-args, 투입 인력 data-u · data-f · data-m …)
  keyOf(el) {
    if (!el || !el.getAttribute) return "";
    let x = el;
    if (el.hasAttribute("data-ed")) {
      const tpl = document.createElement("template"); tpl.innerHTML = el.getAttribute("data-ed");
      x = tpl.content.firstElementChild;
      if (!x) return "";
    }
    return Array.prototype.filter.call(x.attributes, a => a.name.indexOf("data-") === 0 && a.name !== "data-ed").map(a => a.name + "=" + a.value).sort().join("&");
  },
  bind(tbody) {
    tbody.addEventListener("mousedown", e => {
      const sp = e.target && e.target.closest ? e.target.closest(".lz-ed[data-ed]") : null;
      if (sp) { e.preventDefault(); this.open(sp, true); }
    });
    tbody.addEventListener("focusin", e => {
      const sp = e.target && e.target.closest ? e.target.closest(".lz-ed[data-ed]") : null;
      if (sp) this.open(sp, false);
    });
  }
};
window.LazyEdit = LazyEdit;

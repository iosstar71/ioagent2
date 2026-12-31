// -----------------------------------------------------------------------------
// WBS 표: 줄이 많으면 보이는 줄만 그림 (가상 스크롤)
//  - 필터로 고른 줄 목록(items)은 자료에서 만들고, 표 상자(.table-container)에 보이는 줄 + 위아래 여유만 화면 요소로 둠
//  - 위 · 아래 빈 줄(.wbs-vpad)의 높이로 스크롤 막대 길이를 전체 줄 수에 맞춤 — 끝까지 내려도 화면의 줄은 늘 수십 줄
//  - 줄이 THRESHOLD 이하면 예전처럼 모두 그림 (작은 프로젝트 · 시험 자료는 그대로)
// -----------------------------------------------------------------------------
var WbsVirtual = {
  THRESHOLD: 60,   // 표 상자에 보이는 줄(약 17) + 위아래 여유(20씩) — 이보다 적으면 모두 그려도 차이 없음
  BUFFER: 20,   // 보이는 줄 위아래로 더 그려 두는 줄
  MARGIN: 4,    // 보이는 줄이 그린 범위 가장자리에서 이만큼 안쪽에 있으면 다시 그리지 않음
  items: [],
  sig: undefined,   // 마지막으로 그린 조회 조건
  ctx: null,
  on: false,
  rowH: 0,
  _range: [-1, -1],
  setup(tbody, items, ctx, preserve) {
    this.items = items; this.ctx = ctx; this.tbody = tbody;
    this.box = tbody.closest(".table-container");
    const t = /** @type {HTMLTableElement} */ (document.getElementById("wbsTable"));
    this.on = items.length > this.THRESHOLD && !!this.box;
    if (t) { t.classList.toggle("wbs-virtual", this.on); t.classList.toggle("vl-on", this.on); }
    if (this.box) this.box.classList.toggle("wbs-vbox", this.on);
    this._range = [-1, -1];
    if (!this.on) {
      tbody.innerHTML = items.map(it => wbsRowHtml(it.row, it.idx, ctx)).join("");
      if (this.box && preserve) {
        this.box.scrollTop = preserve.scrollTop;
        this.box.scrollLeft = preserve.scrollLeft;
      }
      if (preserve && preserve.focus && preserve.focus.key) {
        const tr = tbody.querySelector(`tr[data-wbs-id="${CSS.escape(preserve.focus.id)}"]`);
        const cell = tr && Array.prototype.find.call(tr.querySelectorAll("[data-change-args]"), x => LazyEdit.keyOf(x) === preserve.focus.key);
        if (cell) cell.focus({ preventScroll: true });
      }
      return;
    }
    if (!this._bound) {
      this._bound = true;
      LazyEdit.bind(tbody);
      this.box.addEventListener("scroll", () => {
        if (this._raf) return;
        this._raf = requestAnimationFrame(() => { this._raf = 0; this.draw(); });
      }, { passive: true });
    }
    this.cols = (t && t.tHead && t.tHead.rows[0]) ? t.tHead.rows[0].cells.length : 20;
    this.draw(true, preserve);
  },
  // 지금 표 상자 스크롤 위치에서 보일 줄만 그림
  //  - 보이는 줄이 이미 그린 범위 안(가장자리 여유 MARGIN 줄 안쪽)이면 다시 그리지 않음 — 휠 한 칸마다 다시 그리면 느린 PC 에서 스크롤이 끊김
  //  - 다시 그릴 때 표 안의 입력칸에서 입력 중이면 먼저 확정(blur → change)해서 입력한 값을 잃지 않음
  draw(force, preserve) {
    if (!this.on) return;
    const box = this.box, n = this.items.length;
    const head = box.querySelector("thead");
    const rowH = this.rowH || 34;
    const savedTop = (preserve && typeof preserve.scrollTop === "number") ? preserve.scrollTop : box.scrollTop;
    const savedLeft = (preserve && typeof preserve.scrollLeft === "number") ? preserve.scrollLeft : box.scrollLeft;
    const top = Math.max(0, savedTop - (head ? head.offsetHeight : 0));
    const [vFirst, vLast] = VList.view(top, box.clientHeight || window.innerHeight, rowH, n);   // 숨은 상태에서 그리면 높이가 0
    const [f0, l0] = this._range;
    if (!force && f0 >= 0 && vFirst >= Math.min(f0 + this.MARGIN, f0 === 0 ? 0 : n) && vLast <= Math.max(l0 - this.MARGIN, l0 === n ? n : 0)) return;
    const first = Math.max(0, vFirst - this.BUFFER), last = Math.min(n, vLast + this.BUFFER);
    if (!force && first === f0 && last === l0) return;
    // 표 안에 포커스가 있으면: 스크롤 재렌더 시 입력 중인 값은 확정(blur → change)하고, 다시 그린 뒤 같은 칸으로 포커스를 돌려줌 (Tab 으로 이동 중에도 이어짐)
    let back = (preserve && preserve.focus) ? preserve.focus : null;
    if (!preserve) {
      const a = /** @type {HTMLElement} */ (document.activeElement);
      if (a && a !== document.body && this.tbody.contains(a)) {
        const tr = a.closest("tr[data-wbs-id]");
        back = tr ? { id: tr.getAttribute("data-wbs-id"), key: LazyEdit.keyOf(a) } : null;
        a.blur();
        if (!this.on || this.items.length !== n) return;
      }
    }
    this._range = [first, last];
    const pad = () => `<tr class="wbs-vpad" aria-hidden="true"><td colspan="${this.cols}"></td></tr>`;
    this.tbody.innerHTML = pad() + this.items.slice(first, last).map(it => LazyEdit.wrap(wbsRowHtml(it.row, it.idx, this.ctx))).join("") + pad();
    const pads = this.tbody.querySelectorAll(":scope > .wbs-vpad > td");
    pads[0].style.height = (first * rowH) + "px";
    pads[1].style.height = ((n - last) * rowH) + "px";
    if (box.scrollTop !== savedTop) box.scrollTop = savedTop;
    if (box.scrollLeft !== savedLeft) box.scrollLeft = savedLeft;
    if (!this.rowH) {
      // 첫 그리기에서 실제 줄 높이를 한 번 재고 다시 맞춤 (줄 높이는 CSS 로 고정 — .wbs-virtual)
      const r = this.tbody.querySelector("tr[data-wbs-id]");
      if (r && r.offsetHeight) {
        this.rowH = r.offsetHeight;
        return this.draw(true, { scrollTop: savedTop, scrollLeft: savedLeft, focus: back });
      }
    }
    WbsDetail.markRow(true);
    if (back && back.key) {
      const tr = this.tbody.querySelector(`tr[data-wbs-id="${CSS.escape(back.id)}"]`);
      const cell = tr && Array.prototype.find.call(tr.querySelectorAll("[data-change-args], .lz-ed[data-ed]"), x => LazyEdit.keyOf(x) === back.key);
      if (cell) { if (cell.classList.contains("lz-ed")) LazyEdit.open(cell, false); else cell.focus({ preventScroll: true }); }
    }
  },
  // 보이는 순서의 Task ID (상세 패널 이전 · 다음)
  ids() { return this.items.map(it => it.row.id); },
  has(id) { return this.items.some(it => it.row.id === id); },
  // 그 줄이 그려지도록 스크롤 (그려져 있으면 그대로)
  reveal(id) {
    if (!this.on) return false;
    const i = this.items.findIndex(it => it.row.id === id);
    if (i === -1) return false;
    if (i >= this._range[0] + 2 && i < this._range[1] - 2 && this.tbody.querySelector(`tr[data-wbs-id="${CSS.escape(id)}"]`)) return true;
    const head = this.box.querySelector("thead");
    this.box.scrollTop = Math.max(0, i * (this.rowH || 34) + (head ? head.offsetHeight : 0) - this.box.clientHeight / 3);
    this.draw();
    return true;
  }
};
window.WbsVirtual = WbsVirtual;
// 목록 찾기(Ctrl+F) 연결 — WBS 는 자기 방식으로 보이는 줄만 그림 (공통 엔진 VList 의 찾기 · 이동만 씀)
VList._ext["tab-wbs"] = {
  on: () => WbsVirtual.on, items: () => WbsVirtual.items, key: it => it.row.id,
  reveal: it => {
    const virt = WbsVirtual.reveal(it.row.id);
    const tr = document.querySelector(`#wbsTableBody tr[data-wbs-id="${CSS.escape(String(it.row.id))}"]`);
    if (!tr) return false;
    if (!virt) tr.scrollIntoView({ block: "center" });
    VList.flash(tr);
    return true;
  }
};

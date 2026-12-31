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
  /** @returns {any} */
  obj(key) { return window[LISTS[key].obj] || null; },
  // "Metrics.REQ_TYPES" 같은 이름 → 값 (점 없는 전역 함수 이름이면 불러서 — getActiveDeliverableRounds)
  ref(v) {
    if (typeof v !== "string") return v;
    let cur = /** @type {any} */ (window);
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
  // 값 목록: 배열 · "객체.이름"(배열 또는 그 객체의 함수 — 객체를 this 로 불러서) · 전역 함수 이름
  opts(c) {
    let o;
    if (typeof c.opts === "string" && c.opts.includes(".")) {
      const parts = c.opts.split("."), name = parts.pop(), owner = this.ref(parts.join("."));
      o = owner ? owner[name] : undefined;
      if (typeof o === "function") o = o.call(owner);
    } else o = this.ref(c.opts);
    if (typeof o === "function") o = o();
    return Array.isArray(o) ? o : [];
  },
  // 행 열쇠: 목록 정의의 rowKey 칸(멤버 = 멤버 ID), 없으면 _uid · id
  rk(row, key) { const f = key && LISTS[key].rowKey; return row && (f ? String(row[f]) : (row._uid || String(row.id))); },
  find(key, rk) { return this.arr(key).find(r => this.rk(r, key) === String(rk)) || null; },
  val(key, row, k) { const o = this.obj(key), v = o && o.getCell ? o.getCell(row, k) : row[k]; return this._who(key, k) ? Who.name(v) : v; },
  // 사람 칸(datasets.js who — 담당자 · 요청자): 저장은 멤버 ID, 보이기 · 엑셀은 이름, 입력은 이름 → ID
  _who(key, k) { const d = LISTS[key] && LISTS[key].data; return !!d && DataSets.whoFields(d).indexOf(k) !== -1; },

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
    if (this.cols(key, "table").some(c => c.k === "_attach")) AttachManager.refreshSummary();   // [Workgroup] 첨부파일 수 (처음 한 번)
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
    if (c.ro) { const t = escapeHtml(v || (c.dash ? "-" : "")); return `<td class="${cls}" data-i18n-skip>${c.bold ? `<b>${t}</b>` : t}</td>`; }
    const dis = ro ? " disabled" : "", ch = this._change(key, row, c);
    if (c.type === "select" || c.type === "system") {
      const inner = c.type === "system" ? getSubsystemOptionsHtml(v, ro ? null : Permission.writableSystems(LISTS[key].data))   // 옮길 곳 = 고칠 수 있는 서브시스템만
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
    const d = LISTS[key], o = this.obj(key), m = Permission.rowEditMode(d.data, row);   // 담당 밖 서브시스템 · 남의 행 = 모두 잠금, 멤버 = 허용 칸만
    const ro = m === false || !!(o && o.editable && !o.editable(row));
    const tr = `<tr data-rec-idx="${idx}"${attrs || ""}>${this.cols(key, "table").map(c => this.cell(key, c, row, idx, ro)).join("")}</tr>`;
    return m === null ? tr : RowLock.html(d.data, tr, m);
  },

  // ---- 고치기 (한 길) ----
  set(key, rk, field, value) {
    const row = this.find(key, rk);
    if (!row) return;
    const o = this.obj(key);
    if (Permission.rowEditMode(LISTS[key].data, row) === false || !this._canMove(key, field, value)) { this.redraw(key); return; }   // 화면이 잠그지만 한 번 더 (지난 그림 · 단축키)
    if (o && typeof o.set === "function") return o.set(row, field, this._who(key, field) ? Who.id(value) : value);   // 목록 규칙 (put + 저장 · 다시 그리기까지)
    this.put(key, row, field, value);
    const c = (LISTS[key].cols || []).find(x => x.k === field);
    if (c && (c.redraw || c.type)) this.redraw(key);   // 고르는 칸(상태 · 날짜 · 서브시스템)은 집계 · 상태 버튼이 바뀜 — 글자 칸은 입력 흐름 유지
    persistChanges();
  },
  // 칸 하나의 값 + 그 칸에 딸린 값(완료 → 완료일, 접수일 → 단계, 관련 Task → 연결 키 …) — 화면 · 붙여넣기 · 엑셀 올리기가 모두 이 규칙 하나를 씀
  //  저장 · 그리기 · 번호 바꾸기는 하지 않음. 목록만의 규칙은 그 목록의 put(row, 칸, 값)
  put(key, row, field, value) {
    if (!this._canMove(key, field, value)) return;
    const o = this.obj(key), v = this._who(key, field) ? Who.id(value) : value;
    if (o && typeof o.put === "function") o.put(row, field, v); else row[field] = v;
  },
  // 엑셀에서 읽은 행: 지금 값과 달라진 칸만 화면에서 고친 것처럼 (row = 읽은 행, raw = 파일에 있던 칸, was = 지금 행)
  putChanges(kind, row, raw, was) {
    const key = this.byKind(kind);
    if (!key) return;
    const text = (k, v) => (Array.isArray(v) ? v.join(",") : String((this._who(key, k) ? Who.id(v) : v) ?? "").trim());
    const late = { stage: 1, status: 2 };   // 접수일 · 완료일을 먼저 넣고 단계 · 상태의 규칙
    const ch = this.cols(key, "excel").map(c => c.k).filter(k => k in raw && k !== "id" && text(k, row[k]) !== text(k, was[k])).sort((a, b) => (late[a] || 0) - (late[b] || 0)), val = ch.map(k => row[k]);
    ch.forEach(k => { row[k] = was[k]; });
    ch.forEach((k, i) => this.put(key, row, k, val[i]));
  },
  redraw(key) {
    (LISTS[key].redraw || []).forEach(n => { const t = UiEvents.resolve(n); if (t) t.fn.call(t.owner); });
  },

  // ---- 추가 · 삭제 ----
  // opts.panel === false: 상세 패널을 열지 않음 (다른 목록에서 복사해 올 때)
  add(key, preset, opts) {
    const o = this.obj(key), arr = this.arr(key);
    if (!o || !o.newRow) return null;
    const p = this._preset(key, preset);
    if (!p) return null;
    const row = o.newRow(p);
    if (!row) return null;
    if (!row._uid) row._uid = GridPaste.makeUid();
    arr.push(row);
    this.redraw(key);
    persistChanges();
    if (RecordPanel.SCHEMAS[key] && !(opts && opts.panel === false)) RecordPanel.open(key, arr.length - 1);
    return row;
  },
  // 행을 다른 서브시스템으로 옮기기: 고칠 수 없는 서브시스템으로는 못 옮김 (옮기면 저장 때 그 행이 사라짐 — 두 서버도 거절)
  _canMove(key, field, value) {
    if (field !== "system" || Permission.canEditAllSubsystems() || Permission.writableSystems(LISTS[key].data).includes(value)) return true;
    showToast(I18N.tf("⛔ [{s}] 는 담당 서브시스템이 아니라 옮길 수 없습니다.", { s: value }), "warning");
    return false;
  },
  // 새 행의 서브시스템: 고칠 수 없는 서브시스템(필터 · 복사한 행)이면 내 담당으로 — 담당이 없으면 만들지 않음(null)
  _preset(key, preset) {
    const p = Object.assign({}, preset || {}), d = LISTS[key];
    if (!(this.cols(key, "table").some(c => c.type === "system")) || Permission.canEditAllSubsystems()) return p;
    const f = this.fv(key, "system"), sys = Permission.newRowSystem(d.data, p.system || (f && f !== "ALL" ? f : Scope.first()));
    if (!sys) { showToast(I18N.t("⛔ 고칠 수 있는 담당 서브시스템이 없어 새 행을 만들 수 없습니다."), "warning"); return null; }
    p.system = sys;
    return p;
  },
  remove(key, rk) { const row = this.find(key, rk); if (row) this.removeRows(key, [row]); },
  // 여러 행 (행마다 지울 권한 · 목록의 삭제 규칙을 확인) — × 단추도 같은 길, 표에서 Ctrl+Z 로 되돌림
  removeRows(key, rows) {
    const d = LISTS[key], o = this.obj(key), ask = r => (o && o.removeConfirm ? o.removeConfirm(r) : I18N.tf("{id} 을(를) 삭제할까요?", { id: r.id || r.name || "" }));
    if (!rows.every(r => Permission.canDeleteRow(d.data, r))) return;
    const msgs = rows.map(ask);
    if (msgs.includes(false)) return;
    openConfirmDialog(rows.length === 1 ? msgs[0] : I18N.tf("선택한 {n}행을 삭제할까요?", { n: rows.length }), () => {
      const arr = this.arr(key), undo = GridPaste._begin(d.table), gone = new Set(rows.map(r => this.rk(r, key)));
      const cut = arr.filter(r => gone.has(this.rk(r, key)));
      cut.forEach(r => { arr.splice(arr.indexOf(r), 1); if (o && o.afterRemove) o.afterRemove(r); });
      if (RecordPanel.isOpen() && cut.includes(RecordPanel._ref)) RecordPanel.close();
      GridPaste._end(undo);
      this.redraw(key);
      persistChanges();
    }, { ok: "삭제", kind: "danger" });
  },

  // ---- 필터 줄 (목록 정의 filters) ----
  //  모든 목록이 같은 꼴 · 같은 동작: 도메인 → 서브시스템 → 목록별 고르기 → 찾기 순서로 거르고, 고르는 값의 건수는 앞 조건까지 거른 행으로
  //  값은 화면 요소(el)가 기준 — 그 목록이 필터 줄을 다시 그려도(패치 · 외부 의존) 지금 값(_f)으로 다시 고름
  _f: {},
  filters(key) { return LISTS[key].filters || []; },
  _fn(name) { const t = UiEvents.resolve(name); return t ? (...a) => t.fn.apply(t.owner, a) : null; },
  fv(key, k) {
    const f = this.filters(key).find(x => x.k === k), el = f && f.el && document.getElementById(f.el);
    if (el) return el.value;
    const st = this._f[key] || {};
    return st[k] !== undefined ? st[k] : (f && f.type === "search" ? "" : (f && f.type === "sort" ? (this._pairs(this.opts(f))[0] || [""])[0] : "ALL"));
  },
  _pairs(list) { return (list || []).map(v => Array.isArray(v) ? v : [v, v]); },
  _systems(key) {
    const d = this.fv(key, "domain"), all = Scope.systems();   // 맨 위 조회 범위 안에서만
    return !d || d === "ALL" || !this.filters(key).some(f => f.type === "domain") ? all : all.filter(x => WBSEngine.getSubsystemDomain(x) === d);
  },
  _options(key, f, rows) {
    const cur = this.fv(key, f.k), own = f.type === "domain" || f.type === "system" || !!f.own;   // 사람이 지은 이름(도메인 · 서브시스템 · 사람)은 영어 화면에서도 그대로
    let pairs;
    if (f.type === "domain") pairs = [["ALL", I18N.t("전체 도메인")]].concat(Scope.domains().map(x => [x, x]));
    else if (f.type === "system") pairs = [["ALL", I18N.t("전체 서브시스템 보기")]].concat(this._systems(key).map(x => [x, x]));
    else {
      const vals = this._pairs(this.opts(f)), cnt = {};
      if (f.count && rows) rows.forEach(r => { const v = this._valOf(key, f, r); cnt[v] = (cnt[v] || 0) + 1; });
      const lab = (v, l) => (own && v !== "ALL" && l ? l : I18N.t(l || "미지정")) + (f.count && rows ? ` (${v === "ALL" ? rows.length : cnt[v] || 0})` : "");
      pairs = (f.type === "sort" ? [] : [["ALL", f.all || "전체"]]).concat(vals).map(([v, l]) => [v, lab(v, l)]);
    }
    if (cur && cur !== "ALL" && !pairs.some(([v]) => v === cur) && f.type !== "system") pairs.push([cur, cur]);
    return pairs.map(([v, l]) => `<option value="${escapeAttr(v)}"${v === cur ? " selected" : ""}${own && v !== "ALL" ? " data-i18n-skip" : ""}>${escapeHtml(l)}</option>`).join("");
  },
  ICON: { domain: "🗂️", system: "🏢", select: "🏷️", month: "📅", sort: "↕️" },
  LABEL: { domain: "도메인별 조회", system: "서브시스템별 조회" },
  // 필터 줄 칸들 (filter-toolbar 안에 그대로 — 상태 버튼 · 접기 · 요약은 그 화면의 것)
  filterBar(key) {
    return this.filters(key).map(f => {
      const ch = `data-change="ListKit.filter" data-change-args="${UiEvents.args(key, f.k, "$value")}"`;
      if (f.type === "search") {
        return `<div class="filter-item"><input type="text" class="lf-search" id="${f.el}" value="${escapeAttr(this.fv(key, f.k))}" placeholder="${escapeAttr(I18N.t(f.ph || "검색"))}"`
          + ` data-input="ListKit.filter" data-input-args="${UiEvents.args(key, f.k, "$value")}"></div>`;
      }
      const label = I18N.t(f.label || this.LABEL[f.type] || f.k);
      return `<div class="filter-item"><label class="u-bold">${this.ICON[f.type] || ""} ${escapeHtml(label)}:</label>`
        + `<select${f.type === "domain" ? ' class="u-bold"' : ""} id="${f.el}" ${ch}${f.tip ? ` title="${escapeAttr(I18N.t(f.tip))}"` : ""}>${this._options(key, f)}</select></div>`;
    }).join("");
  },
  // 화면 마크업의 자리(<span class="lf-slot" data-list-filters="키">)에 필터 줄을 한 번 그림
  mountFilters() {
    document.querySelectorAll("[data-list-filters]").forEach(el => { if (!el.childElementCount) el.innerHTML = this.filterBar(el.dataset.listFilters); });
  },
  // 서브시스템 · 도메인이 바뀌었을 때 (프로젝트 열기 · 설정) — 값은 지키고, 처음엔 내 담당(own)
  refreshFilters() {
    Object.keys(LISTS).forEach(key => this.filters(key).forEach(f => {
      if (f.type !== "domain" && f.type !== "system") return;
      const el = document.getElementById(f.el);
      if (!el) return;
      const keep = el.value || "ALL";   // 처음 범위(내 담당)는 맨 위 조회 범위가 정함
      el.innerHTML = this._options(key, f);
      el.value = [...el.options].some(o => o.value === keep) ? keep : "ALL";
    }));
  },
  // 다른 화면에서 이 행으로 올 때: 필터 · 상태 단추에 가려져 있으면 그 목록의 조건만 풂 (true = 풀었음)
  unhide(tabId, key) {
    const pane = document.getElementById(tabId), k = Object.keys(LISTS).find(x => {
      const t = document.getElementById(LISTS[x].table);
      return t && t.offsetParent && pane && pane.contains(t) && this.arr(x).some(r => [this.rk(r, x), String(r.id)].includes(String(key)));
    });
    if (!k) return false;
    const row = this.arr(k).find(r => [this.rk(r, k), String(r.id)].includes(String(key)));
    if (row && "system" in row) Scope.include(row.system);   // 조회 범위 밖이면 더함 (알림)
    this._clear(k);
    if (StatusChips.def(k)) StatusChips._v[k] = "ALL";
    this.afterFilter(k);
    return true;
  },
  // 프로그램이 필터 값을 고름 (화면 요소의 고르는 값도 다시 채운 뒤) — 목록을 다시 그리는 것은 부른 쪽
  pick(key, k, value) {
    const f = this.filters(key).find(x => x.k === k), el = f && f.el && document.getElementById(f.el);
    (this._f[key] = this._f[key] || {})[k] = value;
    if (!el) return;
    if (el.tagName === "SELECT") el.innerHTML = this._options(key, f);
    el.value = value;
  },
  _clear(key) {
    delete this._f[key];
    this.filters(key).forEach(f => {
      const el = document.getElementById(f.el);
      if (el && f.type !== "sort") el.value = f.type === "search" ? "" : "ALL";
    });
  },
  // 모든 목록의 필터를 「전체」로 (프로젝트를 바꿀 때 · 자료를 통째로 바꿀 때)
  resetFilters() {
    Object.keys(LISTS).forEach(key => this._clear(key));
  },
  _valOf(key, f, r) {
    if (f.of) { const fn = this._fn(f.of); return fn ? fn(r) : ""; }
    if (f.type === "domain") return WBSEngine.getSubsystemDomain(r.system);
    const v = r[f.k];
    return v == null ? "" : String(v);
  },
  _hit(key, f, r, v) {
    if (f.type === "sort" || TextUtil.isBlank(v) || v === "ALL") return true;
    if (f.test) { const fn = this._fn(f.test); return fn ? !!fn(r, v) : true; }
    if (f.type === "search") {
      const q = String(v).trim().toLowerCase();
      return !q || f.fields.map(k => r[k] == null ? "" : (Array.isArray(r[k]) ? r[k].join(" ") : this._who(key, k) ? `${r[k]} ${Who.name(r[k])}` : String(r[k]))).join(" ").toLowerCase().includes(q);
    }
    const x = this._valOf(key, f, r);
    if (f.type === "month") return String(x).startsWith(v);
    if (Array.isArray(x)) return x.includes(v);   // 여러 값 (외부 의존의 관련 서브시스템 · 도메인)
    return x === v;
  },
  // 필터를 모두 적용: { base: 도메인 · 서브시스템까지, all: 필터를 모두 거친 행(상태 버튼 전), rows: 상태 버튼까지 }
  //  고르는 값의 건수(count)는 그 앞 조건까지 거른 행으로 다시 채우고, 상태 버튼 건수는 all 로
  apply(key, rows) {
    let cur = rows || [], base = null;
    if (this.filters(key).some(f => f.type === "system")) cur = cur.filter(r => Scope.has(r.system));   // 맨 위 조회 범위
    this.filters(key).forEach(f => {
      if (f.count || (typeof f.opts === "string" && f.type !== "domain" && f.type !== "system")) {
        const el = document.getElementById(f.el);
        if (el && document.activeElement !== el) el.innerHTML = this._options(key, f, f.count ? cur : null);
      }
      const v = this.fv(key, f.k);
      cur = cur.filter(r => this._hit(key, f, r, v));
      if (f.type === "system") base = cur;
    });
    const all = cur;
    if (LISTS[key].chips) { StatusChips.render(key, all); cur = all.filter(r => StatusChips.match(key, r)); }
    return { base: base || rows || [], all, rows: cur };
  },
  // 필터를 바꿈 (화면 요소의 data-change · data-input) — 도메인이면 서브시스템 목록도
  filter(key, k, value) {
    (this._f[key] = this._f[key] || {})[k] = value;
    const f = this.filters(key).find(x => x.k === k);
    if (f && f.type === "domain") {
      const sf = this.filters(key).find(x => x.type === "system"), sel = sf && document.getElementById(sf.el);
      if (sel) { if (sel.value !== "ALL" && !this._systems(key).includes(sel.value)) { sel.value = "ALL"; this._f[key].system = "ALL"; } sel.innerHTML = this._options(key, sf); }
    }
    this.afterFilter(key);
    // 필터 줄을 다시 그리는 목록: 찾기 칸 입력 위치를 지킴
    if (f && f.type === "search") {
      const el = document.getElementById(f.el);
      if (el && document.activeElement !== el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    }
  },
  afterFilter(key) {
    VList.toTop(LISTS[key].table);
    const t = UiEvents.resolve(LISTS[key].onFilter || LISTS[key].obj + ".render");
    if (t) t.fn.call(t.owner);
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
      setCell: o.setCell ? ((r, k, v) => o.setCell(r, k, v)) : ((r, k, v) => this.put(key, r, k, v)),
      newRow: p => { const q = this._preset(key, p); if (!q) return null; const r = o.newRow(q); this.arr(key).push(r); return r; },
      rowKey: d.rowKey, rowOps: !d.rowKey,   // 멤버(행 열쇠 = 멤버 ID): 행 넣기 · 삭제는 그 화면의 단추로 (계정 · 배정이 딸림)
      removeRows: rows => this.removeRows(key, rows),
      afterRow: o.afterPasteRow ? (item => o.afterPasteRow(item)) : undefined,
      onDone: () => { if (o.afterPaste) o.afterPaste(); this.redraw(key); }
    }, extra || {});
  },
  registerPaste(key, extra) {
    GridPaste.register(LISTS[key].table, this.pasteConfig(key, extra));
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
  // 엑셀 · 병합의 자료 종류 (datasets.js 의 io — 목록의 data 로)
  kind(key) { const d = DATASETS[LISTS[key].data]; return d && d.io ? d.io.k : null; },
  byKind(kind) { return Object.keys(LISTS).find(k => LISTS[k].cols && !LISTS[k].grid && this.kind(k) === kind) || null; },
  // 전체 엑셀(ExcelSync) 의 열 · 머리글 별칭을 목록 정의에서 — 비워 둔 자리(null)에 한 번 넣음
  installExcel() {   // excel-sync.js 가 먼저 읽힘 (partials/16 순서)
    Object.keys(LISTS).forEach(k => {
      const kind = this.kind(k);
      if (!kind || !LISTS[k].cols || LISTS[k].grid || ExcelSync.TAB_SCHEMAS[kind] !== null) return;
      ExcelSync.TAB_SCHEMAS[kind] = this.excelCols(k);
      ExcelSync.HEADER_ALIASES[kind] = this.excelAliases(k);
    });
  },
  // 내려받을 칸 값: 목록이 따로 정하면(excelValue — 외부 의존의 필요일) 그 값, 여러 값은 「, 」로
  excelValue(kind, row, k) {
    const key = this.byKind(kind), o = key && this.obj(key), v = key && this._who(key, k) ? Who.name(row[k]) : row[k];
    const plain = Array.isArray(v) ? v.join(", ") : v;
    return o && o.excelValue ? o.excelValue(row, k, plain) : plain;
  },
  // 엑셀 한 줄(머리글로 찾은 칸 → 값) → 자료 행: 열 정의의 종류대로 (날짜 · 여러 값 · 기본값 · 예전 상태 말), 목록만의 규칙은 fromExcel(row, raw)
  fromExcel(key, raw, index) {
    const d = LISTS[key], o = this.obj(key), row = {};
    const id = String(raw.id || "").trim(), title = String(raw[d.title] || "").trim();
    if (!id && !title) return null;
    this.cols(key, "excel").forEach(c => {
      /** @type {any} */
      let v = raw[c.k] == null ? "" : String(raw[c.k]).trim();
      if (c.type === "date") v = ExcelSync.normalizeDate(v);
      else if (c.type === "targets" || c.type === "systems") v = v ? v.split(/[,;/·]+/).map(x => x.trim()).filter(Boolean) : [];
      else if (c.k === "status") v = ({ "착수전": "진행전", "대기": "진행전", "진행중": "진행" })[v] || v;   // 예전 말 · 다른 양식
      if ((v === "" || (Array.isArray(v) && !v.length)) && c.default !== undefined) v = c.default;
      row[c.k] = v;
    });
    if (!row.id) row.id = d.idPrefix ? `${d.idPrefix}-${String(index + 1).padStart(2, "0")}` : index + 1;
    if (!row[d.title]) row[d.title] = row.id;
    if ("system" in row && !row.system) row.system = getAllSubsystemNames()[0] || "";
    return o && o.fromExcel ? o.fromExcel(row, raw) : row;
  },
  // 통째로 올린 뒤 (파일 병합 · 엑셀 올리기) — 목록의 정리 규칙(afterPaste)
  afterImport(kind) { const key = this.byKind(kind), o = key && this.obj(key); if (o && o.afterPaste) o.afterPaste(); }
};
window.ListKit = ListKit;
ListKit.installExcel();
document.addEventListener("DOMContentLoaded", () => ListKit.mountFilters());   // 화면 코드(서브시스템 · 목록 객체)를 모두 읽은 뒤

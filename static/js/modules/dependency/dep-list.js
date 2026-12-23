// =============================================================================
// 외부 의존 (DepList) — 다른 부서 · 시스템 · 협력사에게 받거나 넘겨줄 것, WBS 에 넣지 않는 일반작업(발주 · 방화벽 · 설비 정지 …)
//  - 자료 dependencyData (DATA_MODEL.md), 대표 서브시스템 system = 저장 · 권한 단위, systems = 관련 서브시스템 전부
//  - 필요일 자동 · 경고(지연 · 주의 · 미확인) 계산은 Metrics.depView · depWarn — 기준값은 프로젝트 설정 depRules
//  - 등록 · 확인 · 완료일은 기준일(DayUtil.rep) — 경고 계산과 같은 날짜 축 (진행 기록의 시각은 실제 시각)
//  - Task 진척률 · 지연 계산은 바꾸지 않음 (경고만). WBS 표 · 상세 패널의 🔗 표시는 taskMarks() · taskSection()
// =============================================================================
var DepList = {
  TABLE: "depTable",
  _filter: { domain: "ALL", system: "ALL", type: "ALL", owner: "ALL", st: "ALL", q: "" },

  list() { if (!Array.isArray(dependencyData)) dependencyData = []; return dependencyData; },
  rules() { return Metrics.depRules(projectConfig); },
  views() { return Metrics.depView(this.list(), (wbsData || []).concat(WbsRef.rows), projectConfig, DayUtil.rep()); },
  viewOf(dep) { return Metrics.depView([dep], (wbsData || []).concat(WbsRef.rows), projectConfig, DayUtil.rep())[0]; },
  systems() { return getAllSubsystemNames(); },
  userName() { const u = AuthManager.getCurrentUser(); return (u && u.name) || ""; },
  members() { return [...new Set((projectUsers || []).map(u => u && u.name).filter(Boolean))]; },
  _find(key) { const l = this.list(); return l.find(x => x && x._uid && x._uid === key) || l.find(x => x && x.id === key); },
  nextId(sys) { return buildNextEntityId("dep", sys || this.systems()[0] || ""); },
  WARN_CLS: { late: "tag-delayed", warn: "tag-hold", stale: "tag-pred", ok: "tag-completed", none: "" },
  STATUS_CLS: { "요청전": "tag-ready", "요청": "tag-hold", "진행": "tag-progress", "완료": "tag-completed", "취소": "tag-del" },
  warnLabel(code) { return I18N.t(Metrics.DEP_WARN_LABEL[code] || "-"); },
  why(w) { return w && w.why ? I18N.t(I18N.tf(w.why, w.args || {})) : ""; },   // 조각마다 번역 (다른 글과 이어 붙여도 영어로)

  blank(prefill) {
    const p = prefill || {}, sys = p.system || (this._filter.system !== "ALL" ? this._filter.system : (this.systems()[0] || ""));
    return Object.assign({
      _uid: GridPaste.makeUid(), id: this.nextId(sys), system: sys, systems: sys ? [sys] : [], dir: "받음", type: "부서 협조", cat: "",
      title: "", detail: "", party: "", partyContact: "", owner: this.userName(), regDate: "", needDate: "", needManual: false,
      promiseDate: "", doneDate: "", status: "요청전", tasks: "", taskUids: [], createdAt: DayUtil.rep(), checkedAt: "",
      log: [{ at: DayUtil.stamp(16), by: this.userName(), text: "등록" }]
    }, p);
  },
  // ---- 목록 규칙 (공통 기능 ListKit 이 부름 — 열 · 칸 · 붙여넣기 · 패널은 목록 정의 표 LISTS.dep) ----
  newRow(p) { return this.blank(p); },
  add(prefill) { return ListKit.add("dep", prefill || {}); },
  statusCls(v) { return "status-tag " + (this.STATUS_CLS[v] || ""); },
  get catOpts() { return [""].concat(this.rules().cats); },
  // 고칠 때 규칙 (표 · 패널 · 붙여넣기 같은 길) — 뜻이 있는 칸은 함께 정리 (상태 기록 · 필요일 직접 · 관련 Task uid)
  set(r, field, value) {
    const before = r[field];
    if (field === "systems") this._setSystems(r, value);
    else if (field === "tasks") this._setTasks(r, value);
    else r[field] = value;
    if (field === "needDate") r.needManual = !!value;
    if (field === "type" && value !== "일반작업") r.cat = "";
    if (field === "status" && before !== value) {
      this._log(r, I18N.tf("상태: {a} → {b}", { a: before || "-", b: value }));
      r.checkedAt = DayUtil.rep();
      if (value === "완료" && !r.doneDate) r.doneDate = DayUtil.rep();
    }
    if (field === "system") IdRules.renumberOnSystemChange("dep", r, value);
    persistChanges();
    this.refresh();
  },
  removeConfirm(r) { return I18N.tf("외부 의존 [{id}]을(를) 삭제하시겠습니까?", { id: r.id }); },
  afterPaste() { this.list().forEach(r => this.normalize(r)); },
  excelValue(r, k, v) {
    if (k === "needDate") return this.viewOf(r).need || "";
    if (k === "tasks") return (r.tasks || "") + (r.cat ? (r.tasks ? ", " : "") + r.cat : "");
    return v;
  },
  _setSystems(r, value) {
    const all = this.systems();
    let arr = Array.isArray(value) ? value : String(value || "").split(/[,;/·]+/).map(s => s.trim()).filter(Boolean);
    if (arr.indexOf("ALL") !== -1) arr = all.slice();
    r.systems = [...new Set(arr)];
    r.system = r.systems[0] || "";
  },
  _setTasks(r, value) {
    const ids = Array.isArray(value) ? value : Metrics.depTaskIds({ tasks: value });
    const byId = new Map((wbsData || []).map(t => [String(t.id), t]));
    r.tasks = ids.join(", ");
    r.taskUids = ids.map(id => byId.get(id)).filter(t => t && t._uid).map(t => t._uid);
  },
  _log(r, text) {
    if (!Array.isArray(r.log)) r.log = [];
    r.log.unshift({ at: DayUtil.stamp(16), by: this.userName(), text });
  },
  // [✓ 확인]: 상태가 그대로여도 오늘 확인했다고 남김 (미확인 경고가 풀림)
  check(key, memo) {
    const r = this._find(key);
    if (!r) return;
    const m = String(memo || "").trim();
    r.checkedAt = DayUtil.rep();
    this._log(r, m ? I18N.tf("확인: {m}", { m }) : I18N.t("확인"));
    persistChanges();
    this.refresh();
    showToast(I18N.tf("✓ {id} 오늘 확인으로 남겼습니다.", { id: r.id }));
  },
  checkFromPanel(key) {
    const inp = document.getElementById("depMemoInput");
    this.check(key, inp ? inp.value : "");
  },
  autoNeed(key) {
    const r = this._find(key);
    if (!r) return;
    r.needManual = false;
    r.needDate = "";
    persistChanges();
    this.refresh();
  },
  pickSystems(key) {
    const r = this._find(key);
    if (!r) return;
    SubsysPicker.open((r.systems || []).join(","), v => ListKit.set("dep", key, "systems", v), this.systems());
  },
  addTask(key, id) {
    const r = this._find(key), v = String(id || "").trim();
    if (!r || !v) return;
    if (!(wbsData || []).some(t => String(t.id) === v)) return showToast(I18N.tf("⚠️ WBS 에 없는 Task ID 입니다: {id}", { id: v }), "warning");
    ListKit.set("dep", key, "tasks", Metrics.depTaskIds(r).concat([v]));
  },
  removeTask(key, id) {
    const r = this._find(key);
    if (r) ListKit.set("dep", key, "tasks", Metrics.depTaskIds(r).filter(x => x !== id));
  },
  // 고친 뒤: 보이는 화면만 다시 그림 (관리대장 · 상세 패널 · WBS 상세)
  refresh() {
    const pane = document.getElementById("tab-dep");
    if (pane && pane.classList.contains("active")) this.render();
    if (RecordPanel._kind === "dep") RecordPanel.render();
    if (typeof WbsDetail !== "undefined" && WbsDetail.isOpen()) WbsDetail.render();
    MenuBadges.refresh();
  },
  setFilter(key, val) { this._filter[key] = val; this.render(); },

  // ---- 화면 ----
  _esc(s) { return escapeHtml(String(s == null ? "" : s)); },
  _filtered(views) {
    const f = this._filter, me = this.userName(), domOf = {};
    (subsystemsMeta || []).forEach(s => { domOf[s.name] = s.domain || ""; });
    const q = String(f.q || "").toLowerCase();
    return views.filter(v => {
      const d = v.dep, syss = d.systems && d.systems.length ? d.systems : [d.system];
      if (f.domain !== "ALL" && !syss.some(s => domOf[s] === f.domain)) return false;
      if (f.system !== "ALL" && syss.indexOf(f.system) === -1) return false;
      if (f.type !== "ALL" && d.type !== f.type) return false;
      if (f.owner === "ME" && !(me && String(d.owner || "").indexOf(me) !== -1)) return false;
      if (f.st === "OPEN" && v.warn.code === "none") return false;
      if (["late", "warn", "stale"].indexOf(f.st) !== -1 && v.warn.code !== f.st) return false;
      if (Metrics.DEP_STATUS.indexOf(f.st) !== -1 && (d.status || "요청전") !== f.st) return false;
      if (q && `${d.id} ${d.title} ${d.detail} ${d.party} ${d.tasks} ${d.cat} ${d.owner}`.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  },
  // 정렬: 지연 → 주의 → 미확인 → 정상 → 완료 · 취소, 같은 경고 안에서는 필요일이 가까운 순
  _sorted(views) {
    const rank = { late: 0, warn: 1, stale: 2, ok: 3, none: 4 };
    return views.slice().sort((a, b) => rank[a.warn.code] - rank[b.warn.code] || String(a.need || "9999").localeCompare(String(b.need || "9999")) || String(a.dep.id).localeCompare(String(b.dep.id), undefined, { numeric: true }));
  },
  _chips(v) {
    const d = v.dep;
    const tasks = v.tasks.map(x => `<span class="dep-chip dep-chip-task${x.task ? "" : " is-missing"}" title="${this._esc(x.task ? x.task.name : I18N.t("찾을 수 없는 Task"))}">${this._esc(x.id)}</span>`).join("");
    const cat = d.type === "일반작업" && d.cat ? `<span class="dep-chip dep-chip-cat">🧾 ${this._esc(d.cat)}</span>` : "";
    return tasks + cat || `<span class="u-c-muted">-</span>`;
  },
  // 표의 직접 그리는 칸 (목록 정의 표 cols 의 cell)
  cellSystems(d) {
    const k = d._uid || d.id, syss = (d.systems && d.systems.length ? d.systems : [d.system]).filter(Boolean);
    return `<button type="button" class="dep-chips dep-sys-btn" data-dep-act="sys" data-dep-key="${this._esc(k)}" title="${this._esc(I18N.t("눌러서 관련 서브시스템 고르기 (여러 개)"))}">${syss.map(s => `<span class="dep-chip">${this._esc(s)}</span>`).join("") || "-"}</button>`;
  },
  // 그리는 동안은 render 가 계산해 둔 보기(경고 · 필요일)를 씀
  _view(d) { return (this._vmap && this._vmap.get(d)) || this.viewOf(d); },
  cellTasks(d) { return `<div class="dep-chips">${this._chips(this._view(d))}</div>`; },
  cellNeed(d) {
    const v = this._view(d), auto = !d.needManual && !!v.auto.date;
    const title = auto ? I18N.tf("자동: 관련 Task {id} 시작({d}) − 여유 {n}일", { id: v.auto.from.id, d: v.auto.from.pStart, n: this.rules().leadDays }) : "";
    return `<div class="dep-need${auto ? " dep-auto" : ""}" title="${this._esc(title)}"><input type="date" value="${this._esc(v.need)}" data-change="ListKit.set" data-change-args="${UiEvents.args("dep", ListKit.rk(d), "needDate", "$value")}"></div>`;
  },
  cellWarn(d) { const v = this._view(d); return v.warn.code === "none" ? '<span class="u-c-muted">-</span>' : `<span class="status-tag ${this.WARN_CLS[v.warn.code]}" title="${this._esc(DepList.why(v.warn))}">${this.warnLabel(v.warn.code)}</span>`; },
  cellCheck(d) {
    const k = d._uid || d.id, stale = this._view(d).warn.code === "stale";
    return `<span class="dep-check${stale ? " is-stale" : ""}">${this._esc(d.checkedAt ? d.checkedAt.slice(5) : "-")}</span><button type="button" class="btn btn-xs" data-dep-act="check" data-dep-key="${this._esc(k)}" title="${this._esc(I18N.t("오늘 확인함 — 상태가 그대로여도 누르면 남김"))}">✓</button>`;
  },
  cellActions(d) { return `<div class="lt-act-pair"><button type="button" class="btn btn-danger btn-sm" data-click="ListKit.remove" data-click-args="${UiEvents.args("dep", ListKit.rk(d))}" title="${this._esc(I18N.t("삭제"))}">×</button></div>`; },
  render() {
    const pane = document.getElementById("tab-dep");
    if (!pane) return;
    const all = this.views(), f = this._filter, esc = s => this._esc(s);
    const rows = this._sorted(this._filtered(all));
    const stat = Metrics.depStats(all);
    const domains = getProjectDomains();
    const cnt = st => all.filter(v => (v.dep.status || "요청전") === st).length;
    const chips = [["ALL", "전체", all.length], ["OPEN", "미완료", stat.open], ["late", "지연", stat.late], ["warn", "주의", stat.warn], ["stale", "미확인", stat.stale]]
      .concat(Metrics.DEP_STATUS.map(s => [s, s, cnt(s)]));
    const soon = all.filter(v => v.warn.code !== "none" && v.need && Metrics._dayDiff(DayUtil.rep(), v.need) <= this.rules().reportDays).length;
    const detailOpen = RecordPanel.isDetailOpen(this.TABLE);
    const opt = (v, t, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(t)}</option>`;
    pane.innerHTML = `
      <div class="sub-header-bar">
        <div class="u-flex u-ai-center u-gap-10 u-wrap">
          <span class="sub-title">🔗 외부 의존</span><span class="neo-ph-desc">다른 부서 · 시스템 · 협력사에게 받거나 넘겨줄 것, WBS 에 넣지 않는 일반작업(발주 · 방화벽 · 설비 정지 …)을 관련 Task 에 묶어 챙깁니다. (진척률은 바꾸지 않고 경고만)</span>
          <div class="current-date-badge">기준일: <b class="lbl-current-date">${esc(DayUtil.rep())}</b></div>
        </div>
        <div class="u-flex u-gap-8 u-ai-center u-wrap">
          <button type="button" class="btn btn-sm" data-btn="excel-down" data-click="DepList.exportExcel" title="외부 의존 목록을 엑셀로 내려받습니다 — 고친 뒤 [엑셀 업로드] 또는 표에 Ctrl+V">📥 엑셀 다운로드 (외부 의존)</button>
          <button type="button" class="btn btn-sm" data-btn="excel-up" data-click="DepList.pickExcel" title="같은 양식의 엑셀을 표에 반영합니다 (반영 전 확인)">📤 엑셀 업로드 (외부 의존)</button>
          <input type="file" id="depExcelFileInput" accept=".xlsx" hidden>
          <button type="button" class="btn btn-primary btn-sm" data-click="DepList.add">+ 외부 의존 등록</button>
          <div class="sync-toolbar neo-ph-sync" data-sync-keys="dependencyData" data-sync-label="외부 의존">
            <span class="sync-state" data-sync-state>✓ 저장됨</span>
            <button type="button" class="btn btn-sm" data-btn="save" data-click="SyncManager.save" data-click-args='[["dependencyData"]]' title="외부 의존 변경사항을 저장합니다">💾 저장</button>
            <button type="button" class="btn btn-sm" data-btn="refresh" data-click="DepList.render" title="다시 그리기">🔄 새로고침</button>
          </div>
        </div>
      </div>
      <div class="filter-toolbar">
        ${domains.length ? `<div class="filter-item"><label class="u-bold">🗂️ 도메인별 조회:</label><select class="u-bold" data-dep-filter="domain">${opt("ALL", I18N.t("전체 도메인"), f.domain)}${domains.map(d => opt(d, d, f.domain)).join("")}</select></div>` : ""}
        <div class="filter-item"><label class="u-bold">🏢 서브시스템별 조회:</label><select data-dep-filter="system">${opt("ALL", I18N.t("전체 서브시스템 보기"), f.system)}${this.systems().map(s => opt(s, s, f.system)).join("")}</select></div>
        <div class="filter-item"><label class="u-bold">🏷️ 유형:</label><select data-dep-filter="type">${opt("ALL", I18N.t("전체 유형"), f.type)}${Metrics.DEP_TYPES.map(t => opt(t, t, f.type)).join("")}</select></div>
        <div class="filter-item"><label class="u-bold">👤 담당자:</label><select data-dep-filter="owner">${opt("ALL", I18N.t("전체"), f.owner)}${opt("ME", I18N.t("나"), f.owner)}</select></div>
        <div class="filter-item"><input type="text" class="dep-search" value="${esc(f.q)}" placeholder="${esc(I18N.t("내용 · ID · 상대 검색..."))}" data-dep-search="1"></div>
        <div class="filter-item"><span class="neo-chips" role="group" aria-label="상태 필터">${chips.map(([v, l, n]) => `<button type="button" class="neo-chip${f.st === v ? " active" : ""}" data-dep-st="${esc(v)}">${esc(I18N.t(l))} <b>${n}</b></button>`).join("")}</span></div>
        <div class="filter-item"><span class="wbs-fold-group lt-fold-group" role="group" aria-label="항목펼치기"><span class="wbs-fold-lbl">항목펼치기 :</span><button type="button" class="neo-chip wbs-fold-chip lt-detail-toggle${detailOpen ? " active" : ""}" data-detail-toggle="${this.TABLE}" aria-pressed="${detailOpen}">${detailOpen ? "✓ 상세 내역" : "상세 내역"}</button></span></div>
        <div class="filter-item u-ml-auto"><span class="list-summary">${I18N.tf("미완료 {a} · 필요일 2주 내 {b} · 지연 {c}", { a: stat.open, b: soon, c: stat.late })}</span></div>
      </div>
      <div class="table-container grid-scroll">
        <table id="${this.TABLE}" class="list-table dep-table${detailOpen ? "" : " detail-collapsed"}">
          <thead></thead>
          <tbody id="depTableBody"></tbody>
        </table>
      </div>
      <datalist id="depOwnerList">${this.members().map(n => `<option value="${esc(n)}">`).join("")}</datalist>`;
    PageHead.normalize(pane); AppShell.wrap(pane);
    I18N.translateTree(pane);
    // 행 그리기는 공통 목록 엔진(VList) — 행이 많으면 보이는 부분만
    ListKit.paintHead("dep", document.getElementById(this.TABLE));
    this._vmap = new Map(all.map(v => [v.dep, v]));
    VList.render("depTableBody", rows, {
      key: v => v.dep.id, rowOf: v => v.dep, row: v => ListKit.row("dep", v.dep, this.list().indexOf(v.dep)), text: v => Object.values(v.dep).filter(x => typeof x === "string").join(" "),
      empty: `<tr><td colspan="${ListKit.cols("dep", "table").length}" class="u-tc u-c-muted u-p-15">${esc(I18N.t("등록된 외부 의존이 없습니다. [+ 외부 의존 등록] 또는 WBS 상세 패널의 [+ 새 외부 의존]으로 추가하세요."))}</td></tr>`,
      after: st => {
        GridPaste.appendNewRow(this.TABLE, ListKit.cols("dep", "table").length, "title", I18N.t("+ 새 외부 의존 입력 (Enter 로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V 로 붙여넣기)"));
        RecordPanel.decorate("dep");
        I18N.translateTree(st.tbody);
      }
    });
    ColResize.apply(pane);
    this._bind(pane);
  },
  _bind(pane) {
    if (pane._depBound) return;
    pane._depBound = true;
    pane.addEventListener("click", e => {
      const b = e.target.closest("[data-dep-act]");
      if (b) {
        const k = b.getAttribute("data-dep-key"), act = b.getAttribute("data-dep-act");
        if (act === "check") this.check(k);
        else if (act === "sys") this.pickSystems(k);
        return;
      }
      const st = e.target.closest("[data-dep-st]");
      if (st) this.setFilter("st", st.getAttribute("data-dep-st"));
    });
    pane.addEventListener("change", e => {
      const t = e.target, fl = t.getAttribute && t.getAttribute("data-dep-filter");
      if (fl) return this.setFilter(fl, t.value);
    });
    pane.addEventListener("input", e => {
      if (!e.target.getAttribute || !e.target.getAttribute("data-dep-search")) return;
      this._filter.q = e.target.value;
      this.render();
      const inp = pane.querySelector("[data-dep-search]");
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
  },

  // ---- 엑셀: 열 = 목록 정의 표의 엑셀 열 (내려받기 → 고치기 → 올리기 = 표에 붙여넣기) ----
  // 붙여넣기 · 엑셀로 들어온 줄을 자료 모양으로 (서브시스템 문자열 → 배열, 관련 Task 안의 작업 분류 분리)
  normalize(r) {
    if (!r) return;
    if (!Array.isArray(r.systems)) this._setSystems(r, r.systems || r.system);
    const ids = Metrics.depTaskIds(r), cats = this.rules().cats;
    const cat = ids.find(x => cats.indexOf(x.replace(/^🧾\s*/, "")) !== -1);
    if (cat && !r.cat) { r.cat = cat.replace(/^🧾\s*/, ""); r.type = "일반작업"; }
    this._setTasks(r, ids.filter(x => x !== cat));
    if (!String(r.id || "").trim()) r.id = this.nextId(r.system);
    if (!r.createdAt) r.createdAt = DayUtil.rep();
    if (!Array.isArray(r.log)) r.log = [{ at: DayUtil.stamp(16), by: this.userName(), text: "등록" }];
    if (r.needDate && r.needManual === undefined) r.needManual = true;
  },
  exportExcel() { ListKit.exportExcel("dep", this._sorted(this.views()).map(v => v.dep)); },
  pickExcel() { ListKit.pickExcel("dep"); },

  // ---- WBS 연결 ----
  // Task ID → { n, worst } (WBS 표를 그릴 때 한 번 만들어 씀)
  taskMarks() {
    const rank = { late: 3, warn: 2, stale: 1, ok: 0, none: -1 }, out = new Map();
    this.views().forEach(v => v.tasks.forEach(x => {
      const m = out.get(x.id) || { n: 0, worst: "none", items: [] };
      m.n++; m.items.push(v);
      if (rank[v.warn.code] > rank[m.worst]) m.worst = v.warn.code;
      out.set(x.id, m);
    }));
    return out;
  },
  // WBS 이름 앞 🔗 · 상태 칸 꼬리표 (위험이 있을 때만)
  markTip(m) {
    return m.items.map(v => `${v.dep.id} ${v.dep.title || ""} — ${v.dep.status || "요청전"}${v.warn.code !== "none" && v.warn.code !== "ok" ? ` · ${this.warnLabel(v.warn.code)}` : ""}`).join("\n");
  },
  isRisk(m) { return m && ["late", "warn", "stale"].indexOf(m.worst) !== -1; },
  // WBS 상세 패널의 「🔗 외부 의존」 칸 — 담당자가 여기서 바로 상태를 바꾸고 확인
  taskSection(task) {
    const id = String(task.id), esc = s => this._esc(s);
    const items = this.views().filter(v => v.tasks.some(x => x.id === id));
    const cards = items.map(v => {
      const d = v.dep, k = d._uid || d.id, st = d.status || "요청전";
      return `<div class="dep-card">
        <div class="dep-card-r1"><code>${esc(d.id)}</code><b>${esc(d.title || "-")}</b>${d.cat ? `<span class="dep-chip dep-chip-cat">🧾 ${esc(d.cat)}</span>` : ""}
          ${v.warn.code !== "none" ? `<span class="status-tag ${this.WARN_CLS[v.warn.code]}" title="${esc(DepList.why(v.warn))}">${this.warnLabel(v.warn.code)}</span>` : ""}</div>
        <div class="dep-card-r2">${esc(d.party || "-")} · ${I18N.tf("필요일 {d}", { d: v.need || "-" })} · ${esc(d.owner || "-")}
          <select class="status-tag ${this.STATUS_CLS[st] || ""}" data-change="ListKit.set" data-change-args="${UiEvents.args("dep", k, "status", "$value")}">${Metrics.DEP_STATUS.map(s => `<option${s === st ? " selected" : ""}>${s}</option>`).join("")}</select>
          <span class="dep-check${v.warn.code === "stale" ? " is-stale" : ""}">${I18N.tf("확인 {d}", { d: d.checkedAt ? d.checkedAt.slice(5) : "-" })}</span>
          <button type="button" class="btn btn-xs" data-click="DepList.check" data-click-args="${UiEvents.args(k)}">✓ ${I18N.t("오늘 확인")}</button>
          <button type="button" class="btn btn-xs" data-click="DepList.openRecord" data-click-args="${UiEvents.args(k)}">${I18N.t("열기")}</button></div>
      </div>`;
    }).join("");
    return `<div class="neo-detail-sec">
      <div class="neo-detail-sec-title">🔗 외부 의존 <span class="neo-muted">${I18N.tf("({n}건 · 이 Task 에 필요한 외부 일)", { n: items.length })}</span></div>
      ${cards || `<div class="neo-muted">${I18N.t("다른 부서 · 시스템 · 협력사에게 받아야 할 것이 있으면 등록합니다. 늦어지면 경고만 표시합니다.")}</div>`}
      <div class="u-flex u-gap-8 u-mt-4"><button type="button" class="btn btn-xs" data-click="DepList.addForTask" data-click-args="${UiEvents.args(id)}">+ ${I18N.t("새 외부 의존")}</button></div>
    </div>`;
  },
  addForTask(taskId) {
    const t = (wbsData || []).find(x => String(x.id) === String(taskId));
    const r = this.blank({ system: t ? t.system : "", owner: (t && t.owner) || this.userName() });
    this._setTasks(r, [String(taskId)]);
    this.list().unshift(r);
    persistChanges();
    GShell.go("tab-dep");
    setTimeout(() => { this.render(); RecordPanel.openAndFocus("dep", this.list().indexOf(r), "title"); }, 60);
  },
  openRecord(key) {
    const r = this._find(key);
    if (!r) return;
    GShell.go("tab-dep");
    setTimeout(() => RecordPanel.open("dep", this.list().indexOf(r)), 60);
  }
};
window.DepList = DepList;

// 프로젝트 설정 > 부가정보 ④ 외부 의존 · 선행 경고 기준 (projectConfig.depRules)
var DepRules = {
  IDS: { leadDays: "cfgDepLead", warnDays: "cfgDepWarn", staleDays: "cfgDepStale", reportDays: "cfgDepReport", predAheadDays: "cfgDepPredAhead" },
  render() {
    const r = Metrics.depRules(projectConfig);
    Object.keys(this.IDS).forEach(k => { const el = document.getElementById(this.IDS[k]); if (el) el.value = r[k]; });
    const c = document.getElementById("cfgDepCats");
    if (c) c.value = r.cats.join(", ");
  },
  apply() {
    const out = {};
    for (const k of Object.keys(this.IDS)) {
      const el = document.getElementById(this.IDS[k]), v = parseInt(el ? el.value : "", 10);
      if (isNaN(v) || v < 0 || v > 90) return showToast(I18N.t("⚠️ 외부 의존 기준은 0 ~ 90 사이 숫자로 입력하세요."), "warning");
      out[k] = v;
    }
    const c = document.getElementById("cfgDepCats");
    out.cats = String(c ? c.value : "").split(/[,\n]+/).map(x => x.trim()).filter(Boolean);
    if (!out.cats.length) out.cats = Metrics.DEP_CATS.slice();
    projectConfig.depRules = out;
    persistChanges();
    this.render();
    DepList.refresh();
    showToast(I18N.tf("🔗 외부 의존 기준을 적용했습니다: 필요일 여유 {a}근무일 · 주의 {b}일 · 미확인 {c}일", { a: out.leadDays, b: out.warnDays, c: out.staleDays }));
  },
  reset() {
    delete projectConfig.depRules;
    persistChanges();
    this.render();
    DepList.refresh();
    showToast(I18N.t("🔗 외부 의존 기준을 기본값으로 되돌렸습니다."));
  }
};
window.DepRules = DepRules;

// 오른쪽 상세 패널 (요구사항 · VOC 와 같은 틀) — 작업 분류 목록은 프로젝트 설정에서 바뀌므로 그때그때 읽음
RecordPanel.SCHEMAS.dep = {
  data: "dependencyData", rows: () => DepList.list(), tab: "tab-dep", tbody: "depTableBody", label: "외부 의존",
  after: ["DepList.render", "persistChanges"],
  title: r => r.title || "(내용 없음)",
  get fields() { return ListKit.panelFields("dep"); },   // 기본 칸 + 「더 보기」(more) — 입력 부담 (2026-12 사용자)
  extra: r => {
    const v = DepList.viewOf(r), k = r._uid || r.id, esc = s => escapeHtml(String(s == null ? "" : s));
    const syss = (r.systems && r.systems.length ? r.systems : [r.system]).filter(Boolean);
    const auto = !r.needManual && v.auto.date;
    const need = `<div class="rec-section"><div class="rec-section-title">📅 ${I18N.t("필요일")} ${v.warn.code !== "none" ? `<span class="status-tag ${DepList.WARN_CLS[v.warn.code]}">${DepList.warnLabel(v.warn.code)}</span> <span class="neo-muted">${esc(DepList.why(v.warn))}</span>` : ""}</div>
      <div class="u-flex u-gap-8 u-ai-center"><input type="date" value="${esc(v.need)}" data-change="ListKit.set" data-change-args="${UiEvents.args("dep", k, "needDate", "$value")}">
      ${auto ? `<span class="neo-muted">${I18N.tf("자동: 관련 Task {id} 시작({d}) − 여유 {n}일", { id: v.auto.from.id, d: v.auto.from.pStart, n: DepList.rules().leadDays })}</span>`
        : (r.needManual && v.auto.date ? `<button type="button" class="btn btn-xs" data-click="DepList.autoNeed" data-click-args="${UiEvents.args(k)}">${I18N.tf("자동으로 ({d})", { d: v.auto.date })}</button>` : `<span class="neo-muted">${I18N.t(r.dir === "제공" ? "제공: 상대가 필요한 날을 직접 입력" : "관련 Task 를 연결하면 자동으로 계산")}</span>`)}</div></div>`;
    const sys = `<div class="rec-section"><div class="rec-section-title">🏢 ${I18N.t("관련 서브시스템")} <span class="neo-muted">${I18N.t("(첫 번째 = 대표 — 저장 · 권한 단위)")}</span></div>
      <div class="dep-chips">${syss.map(s => `<span class="dep-chip">${esc(s)}</span>`).join("")}<button type="button" class="btn btn-xs" data-click="DepList.pickSystems" data-click-args="${UiEvents.args(k)}">${I18N.t("고르기")}</button></div></div>`;
    const tasks = `<div class="rec-section"><div class="rec-section-title">📌 ${I18N.t("관련 Task")} <span class="neo-muted">${I18N.t("(필요일 계산 기준)")}</span></div>
      ${v.tasks.map(x => `<div class="dep-task"><span class="dep-chip dep-chip-task${x.task ? "" : " is-missing"}">${esc(x.id)}</span> ${x.task ? `${esc(x.task.name || "")} <span class="status-tag ${DayUtil.status(x.task).cssClass}">${DayUtil.status(x.task).label}</span> <span class="neo-muted">${I18N.tf("계획 시작 {d}", { d: x.task.pStart || "-" })}</span>` : `<span class="neo-muted">${I18N.t("찾을 수 없는 Task")}</span>`}
        <button type="button" class="btn btn-xs" data-click="DepList.removeTask" data-click-args="${UiEvents.args(k, x.id)}" title="${esc(I18N.t("연결 끊기"))}">✕</button></div>`).join("") || `<div class="rec-empty">${I18N.t("연결된 Task 가 없습니다.")}</div>`}
      <div class="u-flex u-gap-8 u-mt-4"><input type="text" class="dep-task-in" list="depTaskList" placeholder="${esc(I18N.t("WBS ID"))}" data-change="DepList.addTask" data-change-args="${UiEvents.args(k, "$value")}">
      <datalist id="depTaskList">${(wbsData || []).filter(t => t.isLeaf).map(t => `<option value="${esc(t.id)}">${esc(t.name || "")}</option>`).join("")}</datalist></div></div>`;
    const log = `<div class="rec-section"><div class="rec-section-title">🕒 ${I18N.t("진행 기록")} <span class="dep-check${v.warn.code === "stale" ? " is-stale" : ""}">${I18N.tf("최근 확인 {d}", { d: r.checkedAt || "-" })}</span></div>
      <div class="u-flex u-gap-8 u-ai-center"><input type="text" id="depMemoInput" class="u-flex1" placeholder="${esc(I18N.t("오늘 확인한 내용 (예: 보안 심의 6/10 상정 예정)"))}"><button type="button" class="btn btn-primary btn-sm" data-click="DepList.checkFromPanel" data-click-args="${UiEvents.args(k)}">✓ ${I18N.t("오늘 확인")}</button></div>
      <div class="dep-log">${(r.log || []).slice(0, 20).map(x => `<div><b>${esc(String(x.at || "").slice(5, 16))}</b> ${esc(x.by || "")} · ${esc(x.text || "")}</div>`).join("")}</div></div>`;
    return need + sys + tasks + log;
  }
};

// 표(depTable) 엑셀 영역 복사 · 붙여넣기
// 외부 의존 엑셀 영역 붙여넣기 — 열은 목록 정의 표(LISTS.dep.cols)
ListKit.registerPaste("dep", { nextId: item => DepList.nextId(item && (item.system || (String(item.systems || "").split(/[,;]/)[0] || "").trim())) });

// =============================================================================
// 투입 인력 (tab-staffing) — 관리자 · PM · PMO (보는 방식은 Permission.staffView)
// -----------------------------------------------------------------------------
//  한 사람 = 한 행 (staffingData), 표에는 사람마다 [계획] · [실적] 두 줄 × 프로젝트 기간의 달
//  계획: 투입일 · 철수일로 근무일 비율 계산 (Metrics.staffPlan) — 사람이 고친 칸은 manual 로 표시해 다시 계산해도 그대로
//  실적: 사람이 넣음, 또는 [실적 = 계획] 으로 비어 있는 칸만 채움
//  계산 · 합계는 Metrics (mm · months · staffPlan · staffSums) 에만
// =============================================================================
var StaffList = {
  SHEET: "투입인력",
  TBD: "TBD",

  rows() { if (!Array.isArray(staffingData)) staffingData = []; return staffingData; },
  holidays() { return (projectConfig.holidays || []).map(h => h && h.date).filter(Boolean); },
  // 프로젝트 기간 (없으면 등록된 사람들의 투입 기간)
  range() {
    let s = projectConfig.projectStartDate || "", e = projectConfig.projectEndDate || "";
    if (!s || !e) {
      const ins = this.rows().map(r => r.inDate).filter(Boolean).sort(), outs = this.rows().map(r => r.outDate).filter(Boolean).sort();
      s = s || ins[0] || DayUtil.rep(); e = e || outs[outs.length - 1] || s;
    }
    return { s, e };
  },
  // 보이는 달 = 프로젝트 기간 + 그 밖에 값이 남은 달 (기간을 줄여도 합계와 달 칸의 합이 같게)
  months() {
    const g = this.range(), ks = [Metrics.monthKey(g.s), Metrics.monthKey(g.e)];
    this.rows().forEach(r => [r.plan, r.actual].forEach(o => Object.keys(o || {}).forEach(k => { if (Metrics.mm(o[k]) > 0) ks.push(k); })));
    ks.sort();
    return Metrics.months(ks[0], ks[ks.length - 1]);
  },
  // 장표에 넣을 달 — 많으면 기준 월 둘레 max 달
  monthsAround(ref, max) {
    const all = this.months(), at = Math.max(0, all.filter(k => k < ref).length);
    const from = all.length <= max ? 0 : Math.max(0, Math.min(at - Math.floor(max / 2) + 1, all.length - max));
    return { all, mon: all.slice(from, from + max) };
  },
  refMonth() { return Metrics.monthKey(DayUtil.rep()); },
  find(uid) { return this.rows().find(r => r._uid === uid); },
  recalc(r) { const g = this.range(); r.plan = Metrics.staffPlan(r, g.s, g.e, this.holidays()); },
  isTbd(r) { return RowRules.staffOpen(r); },
  // 멤버면 멤버 목록의 이름 (이름을 바꿔도 따라감), 멤버가 아니면 적은 이름
  nameOf(r) { const u = Who.user(r.empNo); return (u && u.name) || r.name || ""; },
  // 적은 이름(또는 멤버 ID) → 그 멤버와 연결 · 멤버가 아니면 이름만 (협력사 등) · 빈칸이면 미정 자리
  _link(r) {
    const u = Who.user(r.empNo) || Who.user(Who.id(r.name));
    if (u) { r.empNo = u.empNo; r.name = u.name || u.empNo; }
    else if (RowRules.staffOpen(r)) { r.empNo = this.TBD; r.name = r.name || this.TBD; }
    else if (String(r.empNo).toUpperCase() === this.TBD) r.empNo = "";
    return !!u;
  },
  num(v) { return v === undefined || v === null || v === "" ? "" : Metrics.mm(v); },
  // 한 사람의 합 — 실적은 기준 월까지 (합계 줄 · 카드와 같은 기준)
  sumOf(r, f, months) { return Metrics.mmSum(r[f], months || Object.keys(r[f] || {}), f === "actual" ? this.refMonth() : ""); },
  fmt(v) { return v === undefined || v === null || v === "" ? "" : Metrics.mm(v).toFixed(2); },

  newRow(o) {
    const g = this.range();
    const r = Object.assign({ _uid: WBSEngine.makeUid(), empNo: this.TBD, name: this.TBD, company: "", role: "", subsystem: "",
      inDate: g.s, outDate: g.e, plan: {}, actual: {}, manual: {} }, o || {});
    this.recalc(r);
    return r;
  },
  changed() { persistChanges(); this.render(); },

  // ---- 그리기 ----
  // 보는 방식(Permission.staffView): full = 전체 · masked = 성명 가림 (Workgroup 은 서버가 이미 거른 자료)
  visible() {
    const rows = this.rows().map(r => { const name = this.nameOf(r); return name === (r.name || "") ? r : Object.assign({}, r, { name }); });
    return Permission.staffView() === "masked" ? rows.map(r => this.isTbd(r) ? r : Object.assign({}, r, { name: RowRules.maskName(r.name), empNo: "***" })) : rows;
  },
  render() {
    if (!document.getElementById("staffTable")) return;
    const view = Permission.staffView(), pane = document.getElementById("tab-staffing"), note = document.getElementById("stfScopeNote");
    if (pane) pane.dataset.view = view;
    if (note) {
      note.hidden = view === "full";
      note.textContent = view === "masked" ? I18N.t("요약 보기 — 성명은 가리고 고칠 수 없습니다.") : "";
    }
    const rows = this.visible(), months = this.months(), ref = this.refMonth();
    const sums = Metrics.staffSums(rows, ref);
    this.renderKpis(sums, ref);
    this.renderChart(sums, months, ref);
    this.renderTable(this.ordered(rows), months, ref, sums);
  },

  renderKpis(s, ref) {
    const cur = s.byMonth[ref] || { plan: 0, actual: 0 };
    const tbd = this.visible().filter(r => this.isTbd(r)).length;
    const card = (label, val, sub, cls) => `<div class="stf-kpi${cls ? " " + cls : ""}"><div class="stf-kpi-label">${escapeHtml(I18N.t(label))}</div>`
      + `<div class="stf-kpi-val">${val}</div><div class="stf-kpi-sub">${sub}</div></div>`;
    const rateCls = !s.planToRef ? "" : s.rate >= 95 ? "is-ok" : s.rate >= 85 ? "is-warn" : "is-bad";
    document.getElementById("stfKpis").innerHTML = [
      card("인원", `${s.people}`, tbd ? escapeHtml(I18N.tf("TBD {n}명", { n: tbd })) : "&nbsp;"),
      card("총 계획 MM", this.fmt(s.plan), escapeHtml(I18N.tf("실적 {v}", { v: this.fmt(s.actual) }))),
      card("기준 월까지 계획 · 실적", `${this.fmt(s.planToRef)} · ${this.fmt(s.actualToRef)}`, escapeHtml(I18N.tf("~ {m}", { m: ref }))),
      card("집행률 (기준 월까지)", s.planToRef ? `${s.rate}%` : "-", escapeHtml(I18N.t("실적 ÷ 계획")), rateCls),
      card("이번 달 계획 · 실적", `${this.fmt(cur.plan)} · ${this.fmt(cur.actual)}`, escapeHtml(ref))
    ].join("");
  },

  // 월별 막대 (계획 = 옅은 막대, 실적 = 진한 막대) — SVG
  renderChart(s, months, ref) {
    const box = document.getElementById("stfChart");
    if (!months.length) { box.innerHTML = ""; return; }
    const W = 26, H = 96, top = 14, bot = 18;
    const max = Math.max(1, ...months.map(k => Math.max((s.byMonth[k] || {}).plan || 0, (s.byMonth[k] || {}).actual || 0)));
    const y = v => top + (H - top - bot) * (1 - v / max), h = v => (H - top - bot) * v / max;
    const bars = months.map((k, i) => {
      const m = s.byMonth[k] || { plan: 0, actual: 0 }, x = i * W + 4;
      const lbl = (i === 0 || k.endsWith("-01") || k === ref) ? `<text class="stf-ch-x${k === ref ? " is-ref" : ""}" x="${x + 9}" y="${H - 4}">${k === ref || i === 0 || k.endsWith("-01") ? escapeHtml(k.slice(2).replace("-", ".")) : ""}</text>` : "";
      return `${k === ref ? `<rect class="stf-ch-ref" x="${x - 3}" y="2" width="${W - 2}" height="${H - bot}"></rect>` : ""}`
        + `<rect class="stf-ch-plan" x="${x}" y="${y(m.plan)}" width="18" height="${h(m.plan)}"><title>${escapeHtml(`${k} ${I18N.t("계획")} ${this.fmt(m.plan)}`)}</title></rect>`
        + (k <= ref ? `<rect class="stf-ch-act" x="${x + 5}" y="${y(m.actual)}" width="8" height="${h(m.actual)}"><title>${escapeHtml(`${k} ${I18N.t("실적")} ${this.fmt(m.actual)}`)}</title></rect>` : "")
        + lbl;
    }).join("");
    const w = months.length * W + 8;
    box.innerHTML = `<div class="stf-ch-legend"><span class="stf-ch-k stf-ch-k-plan">${escapeHtml(I18N.t("계획"))}</span><span class="stf-ch-k stf-ch-k-act">${escapeHtml(I18N.t("실적"))}</span>`
      + `<span class="u-c-muted">${escapeHtml(I18N.tf("월 최대 {v} MM", { v: this.fmt(max) }))}</span></div>`
      + `<svg class="stf-ch-svg" viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" role="img">${bars}</svg>`;
  },

  // 보이는 순서: 서브시스템(프로젝트 설정의 순서, 없으면 끝) → 등록 순서 — 화면 · 엑셀 · PPT 공통
  ordered(rows) {
    const order = getAllSubsystemNames();
    const rank = s => { const i = order.indexOf(s); return i < 0 ? order.length + (s ? 0 : 1) : i; };
    return (rows || this.visible()).map((r, i) => ({ r, i }))
      .sort((a, b) => rank(a.r.subsystem) - rank(b.r.subsystem) || String(a.r.subsystem || "").localeCompare(String(b.r.subsystem || "")) || a.i - b.i)
      .map(x => x.r);
  },
  // 달 칸 꾸밈: 기준 월 · 지난 달(실적이 확정된 달) · 기준일 뒤
  monthCls(k, ref) { return k === ref ? " stf-ref" : k < ref ? " stf-past" : ""; },

  // 사람 정보 칸은 목록 정의 표(LISTS.staff.cols) — 달 · 연도 칸은 아래 columns (격자)
  get INFO_COLS() { return ListKit.cols("staff", "table"); },

  // 열 정의 한 곳 (달 · 연도 합계) — 머리글 두 줄 · 칸 · 합계 줄이 같은 배열에서 나옴
  //  여러 해에 걸치면 연도마다 [그 해 합계] 열, 지난 연도는 처음에 접어 합계 열만 (펼치면 달 칸)
  _open: {},
  yearOpen(y, ref) { return this._open[y] !== undefined ? this._open[y] : y >= ref.slice(0, 4); },
  toggleYear(y) { this._open[y] = !this.yearOpen(y, this.refMonth()); this.render(); },
  columns(months, ref, all) {
    const groups = Metrics.yearGroups(months), multi = groups.length > 1, cols = [];
    groups.forEach(g => {
      const open = all || !multi || this.yearOpen(g.y, ref);
      if (open) g.months.forEach(k => cols.push({ m: k }));
      if (multi) cols.push({ y: g.y, months: g.months, folded: !open });
    });
    return { cols, groups: multi ? groups : [] };
  },

  renderTable(rows, months, ref, sums) {
    const subs = getAllSubsystemNames();
    const { cols, groups } = this.columns(months, ref);
    const two = groups.length > 0, rs = two ? ` rowspan="2"` : "";
    const yLabel = y => I18N.tf("{y}년", { y });
    const g = this.range(), outside = k => k < Metrics.monthKey(g.s) || k > Metrics.monthKey(g.e);
    const colHead = c => c.m ? `<th class="stf-m${this.monthCls(c.m, ref)}"${outside(c.m) ? ` title="${escapeAttr(I18N.t("프로젝트 기간 밖의 달"))}"` : ""}>${escapeHtml(c.m.slice(2).replace("-", "."))}</th>`
      : `<th class="stf-ytotal">${escapeHtml(I18N.tf("{y} 합계", { y: c.y }))}</th>`;
    const yearHead = g => {
      const open = this.yearOpen(g.y, ref);
      return `<th class="stf-year" colspan="${(open ? g.months.length : 0) + 1}"><button type="button" class="stf-ytoggle" data-click="StaffList.toggleYear" data-click-args='${UiEvents.args(g.y)}'`
        + ` title="${escapeAttr(I18N.t(open ? "접기" : "펼치기"))}">${open ? "▾" : "▸"} ${escapeHtml(yLabel(g.y))}</button></th>`;
    };
    const head = `<thead><tr>${this.INFO_COLS.map(c => `<th class="stf-info"${rs}>${escapeHtml(I18N.t(c.label))}</th>`).join("")}`
      + `<th${rs}>${escapeHtml(I18N.t("구분"))}</th>${two ? groups.map(yearHead).join("") : cols.map(colHead).join("")}`
      + `<th class="col-total"${rs}>${escapeHtml(I18N.t("합계"))}</th><th${rs}></th></tr>`
      + (two ? `<tr>${cols.map(colHead).join("")}</tr>` : "") + `</thead>`;
    const info = r => this.INFO_COLS.map(c => {
      const a = `data-u="${escapeAttr(r._uid)}" data-f="${c.k}" data-change="StaffList.onInfo" data-change-args='["$this"]'`;
      if (c.k === "subsystem") {
        const opts = [""].concat(subs.includes(r.subsystem) || !r.subsystem ? [] : [r.subsystem]).concat(subs);
        return `<td rowspan="2" class="stf-info"><select class="stf-sel" ${a}>${opts.map(o => `<option value="${escapeAttr(o)}"${o === (r.subsystem || "") ? " selected" : ""}>${escapeHtml(o || "-")}</option>`).join("")}</select></td>`;
      }
      if (c.k === "inDate" || c.k === "outDate") return `<td rowspan="2" class="stf-info"><input type="date" class="stf-date" value="${escapeAttr(r[c.k] || "")}" ${a}></td>`;
      const extra = c.k === "name" ? `<div class="stf-emp${this.isTbd(r) ? " is-tbd" : ""}">${escapeHtml(this.isTbd(r) ? this.TBD : r.empNo || I18N.t("멤버 아님"))}</div>` : "";
      return `<td rowspan="2" class="stf-info"><input type="text" class="stf-txt" value="${escapeAttr(r[c.k] || "")}" ${a}>${extra}</td>`;
    }).join("");
    const cell = (r, f, k) => {
      const v = (r[f] || {})[k], cls = ["stf-m" + this.monthCls(k, ref)];
      if (f === "plan" && (r.manual || {})[k]) cls.push("stf-manual");
      if (f === "actual" && k > ref) cls.push("stf-future");
      if (f === "actual" && k <= ref && v !== undefined && Metrics.mm(v) < Metrics.mm((r.plan || {})[k])) cls.push("stf-short");
      if (Metrics.mm(v) > 1) cls.push("stf-over");
      return `<td class="${cls.join(" ")}"><input type="text" inputmode="decimal" class="stf-mm" value="${escapeAttr(this.fmt(v))}"`
        + ` data-u="${escapeAttr(r._uid)}" data-f="${f}" data-m="${k}" data-change="StaffList.onCell" data-change-args='["$this"]' data-keydown="StaffList.onKey" data-keydown-args='["$event"]'></td>`;
    };
    const cells = (r, f) => cols.map(c => c.m ? cell(r, f, c.m) : `<td class="stf-ytotal">${this.fmt(this.sumOf(r, f, c.months))}</td>`).join("");
    const total = (r, f) => this.fmt(this.sumOf(r, f));
    const view = Permission.staffView(), lock = h => view === "full" ? h : RowLock.html("staffingData", h, false);   // 요약(경영진): 모두 잠금
    const person = r => lock(`<tr class="stf-plan-row">${info(r)}<td class="stf-kind">${escapeHtml(I18N.t("계획"))}</td>${cells(r, "plan")}`
      + `<td class="col-total">${total(r, "plan")}</td><td rowspan="2" class="stf-del"><button type="button" class="btn btn-sm" data-btn="delete" data-click="StaffList.remove" data-click-args='${UiEvents.args(r._uid)}' title="${escapeAttr(I18N.t("삭제"))}">🗑️</button></td></tr>`
      + `<tr class="stf-act-row"><td class="stf-kind">${escapeHtml(I18N.t("실적"))}</td>${cells(r, "actual")}<td class="col-total">${total(r, "actual")}</td></tr>`);
    const month = f => { const o = {}; months.forEach(k => { o[k] = (sums.byMonth[k] || {})[f] || 0; }); return o; };
    const sumRow = (f, label) => {
      const byM = month(f), upTo = f === "actual" ? ref : "";
      return `<tr class="stf-sum-row${f === "actual" ? " stf-sum-act" : ""}">${f === "plan" ? `<td rowspan="2" colspan="${this.INFO_COLS.length}" class="stf-sum-label">${escapeHtml(I18N.t("월 합계"))}</td>` : ""}<td class="stf-kind">${escapeHtml(I18N.t(label))}</td>`
        + cols.map(c => c.m ? `<td class="stf-m${this.monthCls(c.m, ref)}${f === "actual" && c.m > ref ? " stf-future" : ""}">${f === "actual" && c.m > ref ? "" : this.fmt(byM[c.m])}</td>`
          : `<td class="stf-ytotal">${this.fmt(Metrics.mmSum(byM, c.months, upTo))}</td>`).join("")
        + `<td class="col-total">${this.fmt(sums[f])}</td>${f === "plan" ? `<td rowspan="2"></td>` : ""}</tr>`;
    };
    document.getElementById("staffTable").innerHTML = head + `<tbody id="staffTableBody"></tbody>` + (rows.length ? `<tfoot>${sumRow("plan", "계획")}${sumRow("actual", "실적")}</tfoot>` : "");
    // 사람마다 두 줄(계획 · 실적) = 항목 하나 — 공통 목록 엔진(VList), 사람이 많으면 보이는 부분만
    VList.render("staffTableBody", rows, {
      key: r => r._uid, row: person, text: r => `${r.subsystem || ""} ${r.name || ""} ${r.empNo || ""} ${r.company || ""} ${r.role || ""}`,
      empty: `<tr><td class="stf-empty" colspan="${this.INFO_COLS.length + cols.length + 3}">${escapeHtml(I18N.t("등록된 인력이 없습니다. [멤버에서 일괄 등록] 또는 [+ TBD 한 줄] 로 시작하세요."))}</td></tr>`
    });
  },

  // 칸을 고친 뒤 표를 다시 그려도 다음 칸으로 옮긴 입력 위치를 지킴
  _refresh() {
    setTimeout(() => {
      const a = document.activeElement, key = a && a.dataset && a.dataset.u ? LazyEdit.keyOf(a) : "";
      this.render();
      if (!key) return;
      // 사람이 많으면 칸이 글자 칸(LazyEdit) — 같은 칸을 찾아 입력칸으로 바꿈
      let el = Array.prototype.find.call(document.querySelectorAll("#staffTable [data-u], #staffTable .lz-ed[data-ed]"), x => LazyEdit.keyOf(x) === key);
      if (el && el.classList.contains("lz-ed")) el = LazyEdit.open(el, false, true);
      if (el) { el.focus(); if (el.select) el.select(); }
    }, 0);
  },

  // ---- 고치기 ----
  onCell(el) {
    const r = this.find(el.dataset.u), f = el.dataset.f, k = el.dataset.m;
    if (!r || !k) return;
    const raw = String(el.value || "").trim();
    r[f] = r[f] || {}; r.manual = r.manual || {};
    if (raw === "") {
      delete r[f][k];
      if (f === "plan") { delete r.manual[k]; this.recalc(r); }
    } else {
      const n = parseFloat(raw.replace(",", "."));
      if (isNaN(n) || n < 0) { showToast(I18N.t("⚠️ MM 은 0 이상의 숫자로 넣으세요 (예: 0.50)."), "warning"); el.value = this.fmt(r[f][k]); return; }
      r[f][k] = Metrics.mm(n);
      if (f === "plan") r.manual[k] = true;
      if (f === "actual" && k > this.refMonth()) showToast(I18N.tf("⚠️ {m} 은 기준 월({ref}) 뒤입니다 — 기준일이 그 달이 될 때까지 합계에 넣지 않습니다.", { m: k, ref: this.refMonth() }), "warning");
      if (n > 1) showToast(I18N.tf("⚠️ {name} · {m}: 한 달 1.00 MM 을 넘습니다 ({v}). 저장은 됩니다.", { name: r.name || "", m: k, v: this.fmt(n) }), "warning");
    }
    persistChanges();
    this._refresh();
  },
  onInfo(el) {
    const r = this.find(el.dataset.u), f = el.dataset.f;
    if (!r) return;
    const v = String(el.value || "").trim();
    if ((f === "inDate" || f === "outDate") && v) {
      const inD = f === "inDate" ? v : r.inDate, outD = f === "outDate" ? v : r.outDate;
      if (inD && outD && inD > outD) { showToast(I18N.t("⚠️ 투입일이 철수일보다 늦습니다."), "warning"); el.value = r[f] || ""; return; }
    }
    r[f] = v;
    if (f === "name") {
      r.empNo = "";
      if (!this._link(r) && !this.isTbd(r)) showToast(I18N.tf("[{name}] 은 멤버 목록에 없어 이름만 적었습니다. 같은 이름이 둘이면 이름(멤버 ID) 로 적으세요.", { name: r.name }), "warning");
    }
    if (f === "inDate" || f === "outDate") {
      this.recalc(r);
      const out = this._outside(r);
      if (out.length) {
        persistChanges(); this._refresh();
        return openConfirmDialog(I18N.tf("투입 기간 밖의 달 {n}칸에 실적 · 직접 고친 계획이 있습니다. 지울까요?\n({list})", { n: out.length, list: out.join(", ") }), () => {
          out.forEach(k => { delete r.actual[k]; delete r.manual[k]; });
          this.recalc(r);
          this.changed();
        });
      }
    }
    persistChanges();
    this._refresh();
  },
  // 투입 기간 밖에 남은 실적 · 직접 고친 계획의 달
  _outside(r) {
    const a = Metrics.monthKey(r.inDate), b = Metrics.monthKey(r.outDate);
    const ks = new Set(Object.keys(r.actual || {}).concat(Object.keys(r.manual || {}).filter(k => r.manual[k])));
    return [...ks].filter(k => (a && k < a) || (b && k > b)).sort();
  },
  // Enter = 아래 칸, 화살표 위 · 아래 = 위 · 아래 칸
  onKey(e) {
    const el = e.target;
    if (!["Enter", "ArrowDown", "ArrowUp"].includes(e.key)) return;
    // 같은 달 열의 칸 (사람이 많으면 글자 칸 — LazyEdit)
    const list = [...document.querySelectorAll("#staffTable .stf-mm")].filter(x => LazyEdit.attr(x, "data-m") === el.dataset.m);
    const i = list.indexOf(el);
    let next = list[i + (e.key === "ArrowUp" ? -1 : 1)];
    e.preventDefault();
    el.blur();
    if (next && next.classList.contains("lz-ed")) next = LazyEdit.open(next, false, true);
    if (next) { next.focus(); next.select(); }
  },
  remove(uid) {
    const r = this.find(uid);
    if (!r) return;
    openConfirmDialog(I18N.tf("[{name}] 의 투입 인력 행을 지울까요? (계획 · 실적 모두)", { name: this.nameOf(r) || this.TBD }), () => {
      const i = this.rows().indexOf(r);
      if (i >= 0) this.rows().splice(i, 1);
      this.changed();
    });
  },

  // ---- 편의 기능 ----
  addTbd() { this.rows().push(this.newRow()); this.changed(); },
  openAddMembers() {
    const have = new Set(this.rows().filter(r => !this.isTbd(r)).map(r => String(r.empNo).toLowerCase()));
    // 이 프로젝트에서의 권한 · 담당 · 소속 (ProjectManager.userAssignment)
    const list = (projectUsers || []).filter(u => u && u.empNo && !ProjectManager.userAssignment(u).admin && !have.has(String(u.empNo).toLowerCase()))
      .map(u => Object.assign({}, u, ProjectManager.userAssignment(u)));
    if (!list.length) return showToast(I18N.t("더 등록할 멤버가 없습니다 (모두 등록됨)."), "warning");
    openPromptDialog(I18N.t("멤버에서 일괄 등록"), "", picked => {
      const pick = new Set(picked);
      if (!pick.size) return;
      list.filter(u => pick.has(u.empNo)).forEach(u => this.rows().push(this.newRow({
        empNo: u.empNo, name: u.name || u.empNo, company: u.dept || "", role: AuthManager.roleLabel(u.role) || "", subsystem: SubsysList.isAll(u.subsystem) ? "" : SubsysList.parse(u.subsystem)[0]   // 담당이 여럿이면 첫 서브시스템
      })));
      this.changed();
      showToast(I18N.tf("👥 {n}명을 등록했습니다. 투입일 · 철수일을 고치면 월 계획이 다시 계산됩니다.", { n: pick.size }));
    }, { checks: list.map(u => ({ v: u.empNo, t: `${u.name || ""} (${u.empNo}) · ${u.subsystem || "-"}`, checked: true })), hint: I18N.t("투입 기간은 프로젝트 기간으로 넣습니다 (나중에 고침)") });
  },
  fillPlan() {
    if (!this.rows().length) return showToast(I18N.t("등록된 인력이 없습니다."), "warning");
    this.rows().forEach(r => this.recalc(r));
    this.changed();
    showToast(I18N.t("📅 투입 기간으로 월 계획을 다시 계산했습니다 (직접 고친 칸은 그대로)."));
  },
  actualFromPlan() {
    if (!this.rows().length) return showToast(I18N.t("등록된 인력이 없습니다."), "warning");
    const ref = this.refMonth();
    openPromptDialog(I18N.t("실적 = 계획"), "", v => {
      if (!v.length) return;
      const onlyCur = !v.includes("all");
      let n = 0;
      this.rows().forEach(r => {
        r.actual = r.actual || {};
        Object.keys(r.plan || {}).forEach(k => {
          if (k > ref || (onlyCur && k !== ref) || r.actual[k] !== undefined) return;
          r.actual[k] = Metrics.mm(r.plan[k]); n++;
        });
      });
      this.changed();
      showToast(I18N.tf("✅ 비어 있던 실적 {n}칸을 계획 값으로 채웠습니다.", { n }));
    }, { checks: [{ v: "all", t: I18N.tf("기준일 월({m})까지 모든 달", { m: ref }), checked: true }, { v: "cur", t: I18N.tf("이번 달({m})만", { m: ref }) }],
      hint: I18N.t("이미 넣은 실적은 그대로 둡니다 · 둘 다 고르면 모든 달") });
  },

  // ---- 엑셀 ----
  KIND: { plan: "계획", actual: "실적" },
  //  여러 해면 맨 위에 연도 줄 + 연도마다 [YYYY 합계] 열 (모든 달을 펼침 — 올리기는 YYYY-MM 열만 읽음)
  // 엑셀 시트 한 장 — 엑셀 다운로드 · 프로젝트 엑셀 백업 공통
  sheet() {
    const months = this.months(), { cols, groups } = this.columns(months, this.refMonth(), true);
    const ic = ListKit.cols("staff", "excel"), info = ic.map(c => c.label).concat(["구분"]);   // 사람 정보 열 = 목록 정의 표
    const head = info.concat(cols.map(c => c.m || I18N.tf("{y} 합계", { y: c.y }))).concat(["합계"]);
    const rows = [];
    if (groups.length) rows.push({ cells: info.map(() => "").concat(cols.map(c => c.m ? c.m.slice(0, 4) : c.y)).concat([""]), styleId: 1, height: 20 });
    rows.push({ cells: head, styleId: 1, height: 22 });
    this.ordered().forEach(r => ["plan", "actual"].forEach(f => {
      const vals = cols.map(c => this.num(c.m ? (r[f] || {})[c.m] : this.sumOf(r, f, c.months)));   // 숫자 칸 (엑셀에서 더할 수 있게)
      rows.push({ cells: ic.map(c => c.k === "empNo" ? (this.isTbd(r) ? this.TBD : r.empNo || "") : (r[c.k] || "")).concat([this.KIND[f]])
        .concat(vals).concat([this.sumOf(r, f, months)]), styleId: 2, height: 20 });
    }));
    return { name: this.SHEET, colWidths: [12, 12, 12, 14, 10, 12, 12, 7].concat(cols.map(c => c.m ? 8 : 10)).concat([9]), rows };
  },
  // 프로젝트 엑셀 백업의 투입 인력 시트 읽기 — 시트가 없는 예전 파일이면 null (있던 자료를 그대로 둠)
  fromBackup(sheets) {
    const sh = (sheets || []).find(s => String(s.name || "").trim() === this.SHEET);
    return sh ? this.parse([sh], true) : null;
  },
  download() {
    const name = ExcelSync.reportName("투입인력", [], "xlsx");
    ExcelSync._triggerDownload(ExcelSync._buildXlsxBlob([this.sheet()]), name);
    showToast(I18N.tf("📥 투입 인력 엑셀 다운로드: {name}", { name }));
  },
  // 파일 → 행 목록 (멤버 ID · 이름이 같은 두 줄 = 한 사람)
  //  파일에 없는 열 · 달 · 줄(계획 / 실적), 읽을 수 없는 날짜 · 숫자는 지금 값을 이어 받음. exact(백업 복원) = 파일 그대로, 지금 자료에서는 _uid 만
  parse(sheets, exact) {
    const sh = sheets.find(s => /투입\s*인력|staff/i.test(String(s.name || ""))) || sheets[0];
    const all = (sh && sh.rows) || [], str = v => String(v === undefined || v === null ? "" : v).trim();
    const hi = all.findIndex(c => (c || []).map(str).includes("구분"));
    if (hi < 0) throw new Error(I18N.t("머리줄([구분] 열)을 찾지 못했습니다."));
    const H = all[hi].map(str), kindCol = H.indexOf("구분");
    const mcols = H.map((h, i) => [h, i]).filter(([h]) => /^\d{4}-\d{2}$/.test(h));
    const at = {};   // 칸 이름 → 열 자리 (없으면 없음)
    ListKit.cols("staff", "excel").forEach(d => { const i = [d.label].concat(d.aliases || []).map(n => H.indexOf(n)).find(x => x >= 0); if (i !== undefined) at[d.k] = i; });
    const out = [], byKey = new Map();
    all.slice(hi + 1).forEach(c => {
      c = c || [];
      const kind = str(c[kindCol]), f = kind === "실적" ? "actual" : kind === "계획" ? "plan" : "";
      const get = k => at[k] === undefined ? undefined : str(c[at[k]]);
      const emp = get("empNo") || "", name = get("name") || "";
      if (!f || (!name && RowRules.staffOpen({ empNo: emp }))) return;
      const key = `${emp.toLowerCase()}|${name}`;
      let x = byKey.get(key);
      if (!x || x.cells[f]) {
        const r = { empNo: emp, name, company: get("company"), role: get("role"), subsystem: get("subsystem") };
        ["inDate", "outDate"].forEach(k => { const d = at[k] === undefined ? null : ExcelSync.readDate(c[at[k]]); r[k] = d === null ? undefined : d; });
        x = { r, cells: {} };
        this._link(r);
        byKey.set(key, x); out.push(x);
      }
      x.cells[f] = {};
      mcols.forEach(([k, i]) => { x.cells[f][k] = str(c[i]); });
    });
    this._match(out);
    this._badMm = 0;
    return out.map(x => this._merge(x.r, x.cells, x.old, exact));
  },
  // 같은 사람의 지금 행 (멤버 ID, 멤버가 아니면 이름) — 한 사람이 두 줄이면 서브시스템이 같은 줄 먼저, 한 행은 한 번만
  _match(out) {
    const used = new Set(), key = r => Who.user(r.empNo) || !["", this.TBD].includes(String(r.empNo || "").toUpperCase()) ? String(r.empNo).toLowerCase() : "name:" + (r.name || "");
    [true, false].forEach(sameSys => out.forEach(x => {
      if (x.old) return;
      x.old = this.rows().find(o => !used.has(o) && key(o) === key(x.r) && (!sameSys || (o.subsystem || "") === (x.r.subsystem || "")));
      if (x.old) used.add(x.old);
    }));
  },
  // 파일의 한 사람 + 지금 행 → 새 행. 사람이 고친 계획 = 기간으로 계산한 값과 다르게 새로 적은 칸 (고치지 않은 칸은 지금 표시 그대로)
  _merge(r, cells, old, exact) {
    const base = exact ? null : old, g = this.range();
    Object.keys(base || {}).forEach(k => { if (r[k] === undefined) r[k] = base[k]; });   // 파일에 없는 칸 · 저장할 때 붙은 표시(최종 수정)도 이어 받음
    Object.keys(r).forEach(k => { if (r[k] === undefined) r[k] = ""; });
    const calc = Metrics.staffPlan({ inDate: r.inDate, outDate: r.outDate }, g.s, g.e, this.holidays());
    const had = (base && base.plan) || {};
    r.plan = Object.assign({}, had); r.actual = Object.assign({}, base && base.actual); r.manual = Object.assign({}, base && base.manual);
    ["plan", "actual"].forEach(f => Object.keys(cells[f] || {}).forEach(k => {
      const v = cells[f][k], n = parseFloat(v.replace(",", "."));
      if (v === "") {   // 비운 칸 — 화면과 같이 계획은 기간으로 다시 계산
        delete r[f][k];
        if (f === "plan") { delete r.manual[k]; if (!exact && calc[k] && !(base && had[k] === undefined)) r.plan[k] = calc[k]; }
        return;
      }
      if (isNaN(n) || n < 0) { this._badMm++; return; }
      r[f][k] = Metrics.mm(n);
      if (f !== "plan" || (had[k] !== undefined && Metrics.mm(had[k]) === r.plan[k])) return;
      if (Metrics.mm(calc[k]) === r.plan[k]) delete r.manual[k]; else r.manual[k] = true;
    }));
    if (base && ((base.inDate || "") !== r.inDate || (base.outDate || "") !== r.outDate)) this.recalc(r);
    r._uid = old ? old._uid : WBSEngine.makeUid();
    return r;
  },
  // 지금 자료와 파일의 차이 — 이름은 멤버 목록을 따라 보이므로 보이는 이름으로 비교 (멤버 이름을 바꾼 것은 이 파일의 수정이 아님)
  diff(rows) { return DataCheck.diff(this.rows().map(r => Object.assign({}, r, { name: this.nameOf(r) })), rows); },
  async upload(e) {
    const file = e && e.target && e.target.files && e.target.files[0];
    if (e && e.target) e.target.value = "";
    if (!file) return;
    let rows;
    try { rows = this.parse(await ExcelSync._parseUploadedFile(file)); }
    catch (err) { console.error(err); return showToast(I18N.tf("⚠️ 투입 인력 파일을 읽지 못했습니다: {msg}", { msg: err.message || err }), "error"); }
    if (!rows.length) return showToast(I18N.t("⚠️ 파일에 투입 인력 행이 없습니다."), "warning");
    const d = this.diff(rows);
    openConfirmDialog(I18N.tf("투입 인력을 파일 내용으로 바꿉니다.\n추가 {a} · 수정 {c} · 삭제 {d} (파일에 없는 사람은 지워짐)\n계속할까요?", { a: d.add, c: d.change, d: d.del }), () => {
      staffingData.length = 0;
      rows.forEach(r => staffingData.push(r));
      this.changed();
      showToast(I18N.tf("📤 투입 인력 {n}명을 반영했습니다. [저장] 을 눌러 기록하세요.", { n: rows.length }));
      if (this._badMm) showToast(I18N.tf("⚠️ 숫자로 읽을 수 없는 MM {n}칸은 지금 값을 그대로 두었습니다.", { n: this._badMm }), "warning");
    });
  }
};
window.StaffList = StaffList;

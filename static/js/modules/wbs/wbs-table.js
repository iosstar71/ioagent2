// [Project Mgmt] WBS 표 · 담당자 · 행 편집
// -------------------------------------------------------------
// [요건 5] WBS 테이블 렌더링 (서브시스템 필터, 레벨단위 접기, 리스트 선택, 개별 실적반영, 컴팩트 너비)
// -------------------------------------------------------------
// 화면의 선택 상자 값 (없으면 기본값)
function wbsVal(id, def) {
  const el = /** @type {HTMLSelectElement} */ (document.getElementById(id));
  return el && el.value ? el.value : def;
}

function renderWbsTable() {
  const tbody = document.getElementById("wbsTableBody");
  if (!tbody) return;
  const _box = tbody.closest(".table-container");
  const _act = document.activeElement;
  let _focus = null;
  if (_act && _act !== document.body && tbody.contains(_act)) {
    const _tr = _act.closest("tr[data-wbs-id]");
    if (_tr) _focus = { id: _tr.getAttribute("data-wbs-id"), key: WbsLazyEdit.keyOf(_act) };
  }
  const _preserve = {
    scrollTop: _box ? _box.scrollTop : 0,
    scrollLeft: _box ? _box.scrollLeft : 0,
    focus: _focus
  };
  WbsOwner.fillList();
  WbsFold.apply();
  let outOfRangeCount = 0;

  const dFilter = wbsVal("wbsDomainFilter", "ALL");
  const sysFilter = wbsVal("wbsSubsystemFilter", "ALL");
  const maxLvl = parseInt(wbsVal("wbsMaxLevelFilter", "5"), 10) || 5;
  const stFilter = wbsVal("wbsStatusFilter", "ALL");
  // 상태 조회: 해당 상태의 최하위 Task(선행 지연은 경고가 있는 Task) + 고른 레벨까지의 상위 Task 를 묶음 머리로
  const predWarn = WBSEngine.predWarnings(wbsData, projectConfig.reportDate);
  const depMarks = DepList.taskMarks();
  const view = WbsStatusView.rows(wbsData, stFilter, maxLvl, predWarn, depMarks);
  // 단계별 조회: 조회 범위 서브시스템들의 단계 목록 → 고른 단계에 해당하는 Task 와 그 상위 Task
  const scopeSystems = (subsystemsMeta || []).map(m => m.name).filter(n => (sysFilter === "ALL" || n === sysFilter) && (dFilter === "ALL" || WBSEngine.getSubsystemDomain(n) === dFilter));
  const phase = WbsPhase.fill(scopeSystems);
  const phaseSet = phase !== "ALL" ? WbsPhase.matchSet(wbsData, phase) : null;
  const delayCnt = wbsData.filter(t => t.isLeaf && t.status === "지연" && (sysFilter === "ALL" || t.system === sysFilter)).length;
  const dc = document.getElementById("wbsDelayedCount");
  if (dc) dc.textContent = String(delayCnt);
  // 가중치 경고 (하위 합 ≠ 상위) — 자료에서 매번 계산하므로 고칠 때까지 계속 표시
  const wWarn = WbsWeight.warnMap(wbsData);
  // 오류 건수 (조회 범위): 가중치 · 휴일 · 날짜(역전 · 기간 이탈) — 알림 대신 단추 앞에 건수로
  const inScopeSys = s => (sysFilter === "ALL" || s === sysFilter) && (dFilter === "ALL" || WBSEngine.getSubsystemDomain(s) === dFilter);
  WbsWeight.renderBadge(inScopeSys);
  const errRows = wbsData.filter(t => t.isLeaf && inScopeSys(String(t.system || "").trim()));
  const hol = errRows.filter(t => WBSEngine.isHoliday(t.pStart, projectConfig.holidays) || WBSEngine.isHoliday(t.pEnd, projectConfig.holidays)).length;
  const out = (d) => WBSEngine.isDateOutOfRange(d, projectConfig.projectStartDate, projectConfig.projectEndDate);
  const dte = errRows.filter(t => isDateReversed(t.pStart, t.pEnd) || isDateReversed(t.aStart, t.aEnd) || out(t.pStart) || out(t.pEnd) || out(t.aStart) || out(t.aEnd)).length;
  /** @type {Array<[string, number, string]>} */ ([["wbsHolidayErrChip", hol, "휴일"], ["wbsDateErrChip", dte, "날짜"]]).forEach(([id, n, lbl]) => {
    const el = document.getElementById(id);
    if (el) { el.style.display = n ? "inline-flex" : "none"; el.textContent = `${lbl} ${n}건`; }
  });
  const grp = document.getElementById("wbsErrGroup");
  if (grp) grp.style.display = Array.from(grp.querySelectorAll(".wbs-err-chip")).some(c => /** @type {HTMLElement} */ (c).style.display !== "none") ? "inline-flex" : "none";

  // 보일 줄 목록 (필터는 자료에서 고름) → 줄이 많으면 보이는 줄만 그림 (WbsVirtual)
  // 멤버(허용 칸만): 계획 · 구조 칸은 잠그고, 실적 칸은 자기 담당 Task 만 (담당자가 비면 위 Task 의 담당자)
  const fo = Permission.fieldOnly("wbsData"), me = Permission.user();
  const byId = fo ? RowRules.idMap(wbsData) : null;
  const own = fo ? new Set(wbsData.filter(t => t.isLeaf && Permission.fieldOnly("wbsData", t.system) && RowRules.ownsTask(t, wbsData, me, byId))) : null;
  const ctx = { view, predWarn, depMarks, wWarn, maxLvl, fo, own };
  const items = [];
  wbsData.forEach((row, idx) => {
    if (WBSEngine.isDateOutOfRange(row.pStart, projectConfig.projectStartDate, projectConfig.projectEndDate)
      || WBSEngine.isDateOutOfRange(row.pEnd, projectConfig.projectStartDate, projectConfig.projectEndDate)
      || WBSEngine.isDateOutOfRange(row.aStart, projectConfig.projectStartDate, projectConfig.projectEndDate)
      || WBSEngine.isDateOutOfRange(row.aEnd, projectConfig.projectStartDate, projectConfig.projectEndDate)) outOfRangeCount++;
    // 서브시스템 필터 및 레벨 접기 필터 적용 (해당 레벨 이하는 표시 안 함)
    if (dFilter !== "ALL" && WBSEngine.getSubsystemDomain(row.system) !== dFilter) return;
    if (sysFilter !== "ALL" && row.system !== sysFilter) return;
    if (phaseSet && !phaseSet.has(row)) return;
    // 상태 조회는 최하위 Task(Leaf) 기준 — 레벨 접기와 무관하게 해당 상태의 최하위 과업만 표시
    if (view) {
      if (!view.match.has(row) && !view.heads.has(row)) return;
    } else if ((row.level || 1) > maxLvl) return;
    items.push({ row, idx });
  });
  WbsVirtual.setup(tbody, items, ctx, _preserve);

  // [Neo 2.1] 상태 칩 필터 건수 · 상세 패널 선택 행 표시
  WbsStatusChips.render(); WbsDetail.afterTable();
  if (typeof ColResize !== "undefined") { const wt = document.getElementById("wbsTable"); if (wt) ColResize.apply(wt); }

  const errChip = document.getElementById("stat-chip-error");
  const errCount = document.getElementById("stat-count-error");
  const kpiErr = document.getElementById("kpi-out-of-range-count");
  if (kpiErr) kpiErr.innerText = String(outOfRangeCount);
  if (errChip && errCount) {
    if (outOfRangeCount > 0) {
      errChip.style.display = "inline-flex";
      errCount.innerText = String(outOfRangeCount);
    } else {
      errChip.style.display = "none";
    }
  }
}

// WBS 표 한 줄 (전체를 그릴 때와 보이는 줄만 그릴 때 같은 함수)
function wbsRowHtml(row, idx, ctx) {
    const html = wbsRowHtmlRaw(row, idx, ctx);
    return ctx.fo ? wbsLockRow(html, ctx.own.has(row)) : html;
}
// 허용 칸만 고치는 역할: 행의 입력칸 · 단추를 잠금 — 실적 칸(wbs-act)은 내 담당 Task 만 열어 둠
function wbsLockRow(html, actOpen) {
  return html
    .replace(/<input(?![^>]*\breadonly\b)([^>]*)>/g, (m, a) => (actOpen && /\bwbs-act\b/.test(a)) ? m : `<input readonly${a}>`)
    .replace(/<select\b/g, "<select disabled")
    .replace(/<button(?![^>]*\b(?:wbs-id-link|wbs-open-btn|lock-keep)\b)([^>]*)>/g, (m, a) => (actOpen && /\bwbs-fill-btn\b/.test(a)) || /\bdisabled\b/.test(a) ? m : `<button disabled${a}>`)
    .replace(/<tr class="/, `<tr class="${actOpen ? "wbs-mine " : ""}`);
}
function wbsRowHtmlRaw(row, idx, ctx) {
    const { view, predWarn, depMarks, wWarn, maxLvl } = ctx;
    const pStartOutOfRange = WBSEngine.isDateOutOfRange(row.pStart, projectConfig.projectStartDate, projectConfig.projectEndDate);
    const pEndOutOfRange = WBSEngine.isDateOutOfRange(row.pEnd, projectConfig.projectStartDate, projectConfig.projectEndDate);
    const aStartOutOfRange = WBSEngine.isDateOutOfRange(row.aStart, projectConfig.projectStartDate, projectConfig.projectEndDate);
    const aEndOutOfRange = WBSEngine.isDateOutOfRange(row.aEnd, projectConfig.projectStartDate, projectConfig.projectEndDate);
    const status = WBSEngine.getTaskStatus(row, projectConfig.reportDate);
    const cls = [`wbs-row-lvl-${row.level}`, view && view.heads.has(row) ? "wbs-group-head" : "", `task-state-${status.code}`].filter(Boolean).join(" ");

    const pRev = isDateReversed(row.pStart, row.pEnd), aRev = isDateReversed(row.aStart, row.aEnd);
    const isLeaf = row.isLeaf;

    const isStartHoliday = WBSEngine.isHoliday(row.pStart, projectConfig.holidays);
    const isEndHoliday = WBSEngine.isHoliday(row.pEnd, projectConfig.holidays);

    const pStartDay = WBSEngine.getDayOfWeekText(row.pStart);
    const pEndDay = WBSEngine.getDayOfWeekText(row.pEnd);
    const aStartDay = WBSEngine.getDayOfWeekText(row.aStart);
    const aEndDay = WBSEngine.getDayOfWeekText(row.aEnd);

    // 하위 레벨이 접혀 있는지 표시 뱃지
    const hasHiddenChildren = !view && !isLeaf && row.level === maxLvl;
    const foldBadge = hasHiddenChildren ? `<span class="u-bold u-mr-3 wbs-fold-badge" title="하위 레벨이 접혀 있습니다.">[+하위접힘]</span>` : "";

    return `<tr class="${cls}" data-wbs-id="${escapeAttr(row.id)}">
      <td><button type="button" class="wbs-id-link" title="상세 보기 (오른쪽 패널)" data-click="WbsDetail.open" data-click-args="${UiEvents.args(idx)}">${escapeHtml(row.id)}</button></td>
      <td>
        <div class="wbs-lvl-ctrl">
          <button class="btn-xs" title="상위 레벨로 올리기 (L${row.level} → L${Math.max(2, row.level - 1)})" data-click="changeTaskLevel" data-click-args="${UiEvents.args(idx, -1)}" ${row.level <= 2 ? "disabled" : ""}>◀</button>
          <button class="btn-xs" title="하위 레벨로 내리기 (L${row.level} → L${Math.min(5, row.level + 1)})" data-click="changeTaskLevel" data-click-args="${UiEvents.args(idx, 1)}" ${row.level === 1 || row.level >= 5 ? "disabled" : ""}>▶</button>
        </div>
      </td>
      <td>
        <select class="u-fs-xs wbs-in-sys" data-change="changeTaskSystem" data-change-args="${UiEvents.args(idx, "$value")}">
          ${getSubsystemOptionsHtml(row.system)}
        </select>
      </td>
      <td>
        <div class="wbs-name-cell wbs-ind-${row.level}">
          <span class="lvl-badge lvl-${row.level}">L${row.level}</span>
          ${foldBadge}
          ${view && view.heads.has(row) ? `<span class="wbs-head-cnt">${escapeHtml(I18N.tf("{st} {n}건", { st: view.label, n: view.heads.get(row) }))}</span>` : ""}
          ${WbsStatusView.predIcon(row, predWarn)}${WbsStatusView.depIcon(row, depMarks)}
          <input type="text" class="wbs-in-name" value="${escapeHtml(row.name)}"${Permission.canEditUpper(row.level) ? "" : " readonly"} data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "name", "$value", "persistChanges")}">
        </div>
      </td>
      <td class="u-tc"><span class="status-tag ${status.cssClass}">${status.label}</span>${predWarn.has(row) ? `<span class="status-tag tag-pred" title="${escapeAttr(WbsStatusView.tip(predWarn.get(row)))}">⛓ 선행 지연</span>` : ""}${WbsStatusView.depTag(row, depMarks)}</td>
      <td class="col-w-fold u-tr wbs-num-cell">${typeof row._effDays === "number" ? row._effDays : 1}</td>
      <td class="col-w-fold u-tr wbs-num-cell">${(() => {
        const isAuto = typeof WBSEngine === "undefined" || !WBSEngine.weightMode || WBSEngine.weightMode() !== "MANUAL";
        if (!isAuto) {
          return `<input type="number" min="0" step="0.1"${Permission.canEditUpper(row.level) ? "" : " readonly"} value="${row.weight === undefined || row.weight === null ? "" : row.weight}" ${wWarn.has(row) ? ` class="wbs-in-w weight-warn" title="${escapeAttr(wWarn.get(row))}"` : ` class="wbs-in-w" title="수동 가중치 (%)"`} data-change="WbsWeight.set" data-change-args="${UiEvents.args(idx, "$value")}">`;
        }
        if (isLeaf) {
          const sc = WBSEngine.scoreOf(row);
          return `<input type="number" min="0" step="0.25" value="${sc.toFixed(2)}" class="wbs-in-w wbs-in-score" title="최하위 Task 가중치 (기본 1.00 · 0.25 단위 · 제외 0.00)" data-change="WbsWeight.setScore" data-change-args="${UiEvents.args(idx, "$value")}">`;
        }
        const sumW = typeof row._sumWeight === "number" ? row._sumWeight : 0;
        return `<span class="wbs-sum-w" title="하위 Task 가중치 합계">${sumW.toFixed(2)}</span>`;
      })()}</td>
      <td class="col-w-fold u-tr wbs-num-cell"><span class="wbs-adj-pct${row.level <= 2 ? " is-top" : ""}" title="서브시스템 · 단계 · 소요일수 · 가중치 통합 반영 비율 (전체 합 100.00%)">${(typeof row._adjPct === "number" ? row._adjPct : 0).toFixed(2)}%</span></td>
      <td class="col-fold"><input type="text" class="wbs-in-req" value="${escapeHtml(row.reqId || "")}" data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "reqId", "$value", "renderPhaseMatrix", "renderReqMasterTable", "persistChanges")}"></td>

      <td>
        <div class="date-input-wrap">
          <input type="date" value="${row.pStart || ""}" data-dow="${pStartDay || ""}" ${isLeaf ? "" : "readonly"}
                 class="${pStartOutOfRange ? "date-out-of-range" : ""} ${isStartHoliday ? "holiday-date-highlight" : ""} ${pRev ? "date-reversed" : ""}"
                 title="${pRev ? "⚠️ 계획시작일이 계획종료일보다 늦습니다 (일정 역전)" : (pStartOutOfRange ? "⚠️ 프로젝트 기간 이탈 오류" : (isStartHoliday ? "휴일(주말/공휴일) 경고" : ""))}"
                 data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "pStart", "$value", "rebuildAll")}">
          <span class="wbs-dow ${pStartDay === "토" ? "day-sat" : (pStartDay === "일" ? "day-sun" : "")}">${pStartDay || ""}</span>
        </div>
      </td>

      <td>
        <div class="date-input-wrap">
          <input type="date" value="${row.pEnd || ""}" data-dow="${pEndDay || ""}" ${isLeaf ? "" : "readonly"}
                 class="${pEndOutOfRange ? "date-out-of-range" : ""} ${isEndHoliday ? "holiday-date-highlight" : ""} ${pRev ? "date-reversed" : ""}"
                 title="${pRev ? "⚠️ 계획시작일이 계획종료일보다 늦습니다 (일정 역전)" : (pEndOutOfRange ? "⚠️ 프로젝트 기간 이탈 오류" : (isEndHoliday ? "휴일(주말/공휴일) 경고" : ""))}"
                 data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "pEnd", "$value", "rebuildAll")}">
          <span class="wbs-dow ${pEndDay === "토" ? "day-sat" : (pEndDay === "일" ? "day-sun" : "")}">${pEndDay || ""}</span>
        </div>
      </td>

      <td>
        <div class="date-input-wrap">
          <input type="date" value="${row.aStart || ""}" data-dow="${aStartDay || ""}" ${isLeaf ? "" : "readonly"}
                 class="wbs-act ${aStartOutOfRange ? "date-out-of-range" : ""} ${aRev ? "date-reversed" : ""}"${aRev ? ` title="⚠️ 실제 시작일이 실제 종료일보다 늦습니다 (일정 역전)"` : ""}
                 data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "aStart", "$value", "rebuildAll")}">
          <span class="wbs-dow ${aStartDay === "토" ? "day-sat" : (aStartDay === "일" ? "day-sun" : "")}">${aStartDay || ""}</span>
        </div>
      </td>

      <td>
        <div class="date-input-wrap">
          <input type="date" value="${row.aEnd || ""}" data-dow="${aEndDay || ""}" ${isLeaf ? "" : "readonly"}
                 class="wbs-act ${aEndOutOfRange ? "date-out-of-range" : ""} ${aRev ? "date-reversed" : ""}"${aRev ? ` title="⚠️ 실제 시작일이 실제 종료일보다 늦습니다 (일정 역전)"` : ""}
                 data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "aEnd", "$value", "rebuildAll")}">
          <span class="wbs-dow ${aEndDay === "토" ? "day-sat" : (aEndDay === "일" ? "day-sun" : "")}">${aEndDay || ""}</span>
        </div>
      </td>

      <td><input class="u-tr wbs-in-pct" type="number" value="${row.pProg}" readonly></td>
      <td><input type="number" min="0" max="100" step="1" value="${row.aProg}" ${isLeaf ? "" : "readonly"} class="u-tr wbs-in-pct wbs-act" data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "aProg", "$num", "rebuildAll")}"></td>
      <td class="col-fold"><input type="text" class="wbs-owner" list="wbsOwnerList" maxlength="40" value="${escapeHtml(row.owner || "")}" title="${isLeaf ? "담당자 (목록에서 고르거나 직접 입력, 1명)" : "담당자 — 상위 Task 에 지정하면 하위 Task 에도 자동 지정"}" data-change="WbsOwner.set" data-change-args="${UiEvents.args(idx, "$value")}"></td>
      <td class="col-fold"><input type="text" class="wbs-in-out" value="${escapeHtml(row.output || "")}" data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "output", "$value", "persistChanges")}"></td>
      <td>
        <div class="wbs-action-group">
          <button type="button" class="btn-xs wbs-open-btn" title="상세 열기 (오른쪽 패널) — 행의 빈 곳을 눌러도 열림" data-click="WbsDetail.open" data-click-args="${UiEvents.args(idx)}"><svg class="iostar-ico ico-solo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16"/></svg></button>
          <button class="btn-xs wbs-fill-btn" title="이 Task만 계획일정/진척률(${row.pProg}%)을 실적에 즉시 반영" data-click="fillRowActualFromPlan" data-click-args="${UiEvents.args(idx)}" ${!isLeaf ? "disabled" : ""}>⚡</button>
          <button class="btn-xs btn-xs-child" title="하위 레벨(L${Math.min(5, row.level + 1)}) 자식 Task 추가" data-click="addChildTask" data-click-args="${UiEvents.args(idx)}" ${row.level >= 5 ? "disabled" : ""}>↳</button>
          <button class="btn-xs btn-xs-sibling" title="동일 레벨(L${row.level === 1 ? 2 : row.level}) 동위 Task 추가" data-click="addSiblingTask" data-click-args="${UiEvents.args(idx)}">＋</button>
          <button class="btn-xs" title="위로 이동" data-click="moveTaskOrder" data-click-args="${UiEvents.args(idx, -1)}" ${row.level === 1 ? "disabled" : ""}>▲</button>
          <button class="btn-xs" title="아래로 이동" data-click="moveTaskOrder" data-click-args="${UiEvents.args(idx, 1)}" ${row.level === 1 ? "disabled" : ""}>▼</button>
          <button class="btn btn-danger btn-sm wbs-del-btn" title="Task 삭제" data-click="deleteWbsRow" data-click-args="${UiEvents.args(idx)}">×</button>
        </div>
      </td>
    </tr>`;
}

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
  ctx: null,
  on: false,
  rowH: 0,
  _range: [-1, -1],
  setup(tbody, items, ctx, preserve) {
    this.items = items; this.ctx = ctx; this.tbody = tbody;
    this.box = tbody.closest(".table-container");
    const t = document.getElementById("wbsTable");
    this.on = items.length > this.THRESHOLD && !!this.box;
    if (t) t.classList.toggle("wbs-virtual", this.on);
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
        const cell = tr && Array.prototype.find.call(tr.querySelectorAll("[data-change-args]"), x => WbsLazyEdit.keyOf(x) === preserve.focus.key);
        if (cell) cell.focus({ preventScroll: true });
      }
      return;
    }
    if (!this._bound) {
      this._bound = true;
      WbsLazyEdit.bind(tbody);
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
    const vFirst = Math.floor(top / rowH), vLast = Math.min(n, Math.ceil((top + (box.clientHeight || window.innerHeight)) / rowH));   // 숨은 상태에서 그리면 높이가 0
    const [f0, l0] = this._range;
    if (!force && f0 >= 0 && vFirst >= Math.min(f0 + this.MARGIN, f0 === 0 ? 0 : n) && vLast <= Math.max(l0 - this.MARGIN, l0 === n ? n : 0)) return;
    const first = Math.max(0, vFirst - this.BUFFER), last = Math.min(n, vLast + this.BUFFER);
    if (!force && first === f0 && last === l0) return;
    // 표 안에 포커스가 있으면: 스크롤 재렌더 시 입력 중인 값은 확정(blur → change)하고, 다시 그린 뒤 같은 칸으로 포커스를 돌려줌 (Tab 으로 이동 중에도 이어짐)
    let back = (preserve && preserve.focus) ? preserve.focus : null;
    if (!preserve) {
      const a = document.activeElement;
      if (a && a !== document.body && this.tbody.contains(a)) {
        const tr = a.closest("tr[data-wbs-id]");
        back = tr ? { id: tr.getAttribute("data-wbs-id"), key: WbsLazyEdit.keyOf(a) } : null;
        if (typeof a.blur === "function") a.blur();
        if (!this.on || this.items.length !== n) return;
      }
    }
    this._range = [first, last];
    const pad = () => `<tr class="wbs-vpad" aria-hidden="true"><td colspan="${this.cols}"></td></tr>`;
    this.tbody.innerHTML = pad() + this.items.slice(first, last).map(it => WbsLazyEdit.wrap(wbsRowHtml(it.row, it.idx, this.ctx))).join("") + pad();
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
    if (typeof WbsDetail !== "undefined") WbsDetail.markRow(true);
    if (back && back.key) {
      const tr = this.tbody.querySelector(`tr[data-wbs-id="${CSS.escape(back.id)}"]`);
      const cell = tr && Array.prototype.find.call(tr.querySelectorAll("[data-change-args], .wbs-ed[data-ed]"), x => WbsLazyEdit.keyOf(x) === back.key);
      if (cell) { if (cell.classList.contains("wbs-ed")) WbsLazyEdit.open(cell, false); else cell.focus({ preventScroll: true }); }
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

// -----------------------------------------------------------------------------
// 편집할 때만 입력칸 (보이는 줄만 그릴 때): 평소에는 글자로 보이고, 누르거나 Tab 으로 들어오면 그 자리에 원래 입력칸
//  입력칸(특히 날짜)은 화면 요소가 많아 줄마다 11개씩 두면 표를 열 때마다 계산이 커짐. 입력칸은 data-ed 에 그대로 담아 두고
//  바꿔 끼우므로 값 저장 · 다시 계산은 예전과 같은 처리(data-change → UiEvents)
// -----------------------------------------------------------------------------
var WbsLazyEdit = {
  wrap(html) {
    return html
      .replace(/<select\b[\s\S]*?<\/select>/g, m => this._span(m, true))
      .replace(/<input\b[^>]*>/g, m => this._span(m, false));
  },
  _span(tag, isSelect) {
    const open = isSelect ? tag.slice(0, tag.indexOf(">") + 1) : tag;
    const attr = n => { const r = new RegExp("\\s" + n + "=\"([^\"]*)\"").exec(open); return r ? r[1] : ""; };
    const kind = isSelect ? "select" : (attr("type") || "text");
    let shown = attr("value");
    if (isSelect) { const o = /<option[^>]*\sselected[^>]*>([\s\S]*?)<\/option>/.exec(tag); shown = o ? o[1] : ""; }
    const ro = /\s(readonly|disabled)(\s|>|=)/.test(open);
    const cls = attr("class"), title = attr("title"), dow = attr("data-dow");
    return `<span class="wbs-ed wbs-ed-${kind}${cls ? " " + cls : ""}"${dow ? ` data-dow="${dow}"` : ""}${title ? ` title="${title}"` : ""}${ro ? "" : ` tabindex="0" data-ed="${escapeAttr(tag)}"`}>${shown}</span>`;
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
  // 칸을 가리키는 열쇠 (입력칸의 data-change-args — 글자 칸은 담아 둔 입력칸에서)
  keyOf(el) {
    if (!el || !el.getAttribute) return "";
    if (el.hasAttribute("data-change-args")) return el.getAttribute("data-change-args");
    const ed = el.getAttribute("data-ed");
    if (!ed) return "";
    const tpl = document.createElement("template"); tpl.innerHTML = ed;
    const x = tpl.content.firstElementChild;
    return x ? (x.getAttribute("data-change-args") || "") : "";
  },
  bind(tbody) {
    tbody.addEventListener("mousedown", e => {
      const sp = e.target && e.target.closest ? e.target.closest(".wbs-ed[data-ed]") : null;
      if (sp) { e.preventDefault(); this.open(sp, true); }
    });
    tbody.addEventListener("focusin", e => {
      const sp = e.target && e.target.closest ? e.target.closest(".wbs-ed[data-ed]") : null;
      if (sp) this.open(sp, false);
    });
  }
};
window.WbsLazyEdit = WbsLazyEdit;

// 상태 조회 · 선행 Task 표시
var WbsStatusView = {
  PRED: "선행 지연",
  DEP: "외부 의존 주의",
  // 상태를 고르면 { match: 해당 Task, heads: 그 상위 Task 중 고른 레벨까지 } — 전체면 null
  rows(data, st, maxLvl, predWarn, depMarks) {
    if (!st || st === "ALL") return null;
    const hit = t => st === this.PRED ? predWarn.has(t) : st === this.DEP ? DepList.isRisk(depMarks && depMarks.get(String(t.id))) : (t.isLeaf && t.status === st);
    const match = new Set((data || []).filter(hit));
    const heads = new Map();   // 묶음 머리 → 그 아래 해당 Task 수
    (data || []).forEach((t, i) => {
      if (!match.has(t)) return;
      let lv = t.level || 1;
      for (let j = i - 1; j >= 0 && lv > 1; j--) {
        const u = data[j], ul = u.level || 1;
        if ((u.system || "").trim() !== (t.system || "").trim()) break;
        if (ul < lv) { if (ul <= maxLvl && !match.has(u)) heads.set(u, (heads.get(u) || 0) + 1); lv = ul; }
      }
    });
    return { match, heads, label: st };
  },
  // 작업명 앞 ⛓: 선행 Task 가 있으면 표시, 경고면 주황 + 말풍선
  predIcon(row, predWarn) {
    if (!row.pred) return "";
    const w = predWarn.get(row);
    const tip = w ? this.tip(w) : I18N.tf("선행 Task {ids}", { ids: WBSEngine.predIds(row).join(", ") });
    return `<span class="wbs-pred${w ? " warn" : ""}" title="${escapeAttr(tip)}">⛓</span>`;
  },
  // 작업명 앞 🔗: 외부 의존이 걸려 있으면 표시, 지연 · 주의 · 미확인이면 주황 + 말풍선
  depIcon(row, depMarks) {
    const m = depMarks && depMarks.get(String(row.id));
    return m ? `<span class="wbs-dep-mark${DepList.isRisk(m) ? " warn" : ""}" title="${escapeAttr(I18N.t("외부 의존") + "\n" + DepList.markTip(m))}">🔗</span>` : "";
  },
  // 상태 칸 꼬리표 (위험이 있을 때만 — 선행 지연과 같은 모양)
  depTag(row, depMarks) {
    const m = depMarks && depMarks.get(String(row.id));
    return DepList.isRisk(m) ? `<span class="status-tag tag-dep" title="${escapeAttr(DepList.markTip(m))}">🔗 ${I18N.t("외부 의존")}</span>` : "";
  },
  // "선행 1.2.3 지연 (계획 종료 6/10)" 줄들
  tip(w) {
    return w.list.filter(x => x.reasons.length).map(x => I18N.tf("선행 {id} {why} (계획 종료 {end})",
      { id: x.id, why: x.reasons.map(r => I18N.t(WBSEngine.PRED_REASON[r])).join(" · "), end: x.task.pEnd ? x.task.pEnd.slice(5).replace("-", "/") : "-" })).join("\n");
  }
};

// 단계별 조회 (📶) — 서브시스템의 SDLC 단계(개선 타입은 개선 공정 단계)로 걸러 봄
var WbsPhase = {
  phasesOf(sys) { return WBSEngine.phasesOfSystem(sys); },
  // 단계 이름 목록 (조회 범위 서브시스템 순서대로, 겹치는 이름은 한 번)
  names(systems) {
    const out = [];
    (systems || []).forEach(s => this.phasesOf(s).forEach(p => { if (p && p.name && !out.includes(p.name)) out.push(p.name); }));
    return out;
  },
  fill(systems) {
    const sel = /** @type {HTMLSelectElement} */ (document.getElementById("wbsPhaseFilter"));
    if (!sel) return "ALL";
    const keep = sel.value || "ALL";
    const names = this.names(systems);
    sel.innerHTML = `<option value="ALL">전체 단계</option>` + names.map(n => `<option value="${escapeAttr(n)}">${escapeHtml(n)}</option>`).join("");
    sel.value = names.includes(keep) ? keep : "ALL";
    return sel.value;
  },
  // 그 단계에 해당하는 행(L2 이하) + 상위 행
  matchSet(data, name) {
    const set = new Set();
    data.forEach((t, i) => {
      if ((t.level || 1) < 2) return;
      const ph = this.phasesOf(t.system).find(p => p.name === name);
      if (!ph || !WBSEngine.matchTaskToPhase(t, ph, data)) return;
      set.add(t);
      let j = i;
      while ((j = WbsWeight.parentIdx(data, j)) !== -1) set.add(data[j]);
    });
    return set;
  }
};

// 특정 과업 하위 트리 끝 인덱스 계산 및 계층/순서 조작
function getSubtreeEndIndex(startIdx) {
  const baseRow = wbsData[startIdx];
  if (!baseRow) return startIdx + 1;
  const baseSys = (baseRow.system || "").trim();
  const baseLvl = baseRow.level || 1;
  let i = startIdx + 1;
  while (i < wbsData.length) {
    const curSys = (wbsData[i].system || "").trim();
    const curLvl = wbsData[i].level || 1;
    if (curSys !== baseSys || curLvl <= baseLvl) break;
    i++;
  }
  return i;
}

// =============================================================================
// WBS 담당자 (1명) — 작업자 목록에서 고르거나 직접 입력
//  상위 Task 에 지정하면 하위 Task 에도 자동 지정: 비어 있거나 이전 상위 담당자와 같은 하위만 바꾸고,
//  다른 담당자가 따로 지정된 하위는 그대로 둠
// =============================================================================
var WbsOwner = {
  MAX: 40,
  clean(v) {
    let t = String(v || "").trim();
    const multi = /[,;/|]/.test(t);
    if (multi) t = t.split(/[,;/|]/)[0].trim();
    return { value: t.slice(0, this.MAX), multi };
  },
  // idx 다음부터 같은 하위 묶음(레벨이 더 깊은 행)의 끝
  subtreeEnd(idx) {
    const lv = wbsData[idx].level;
    let i = idx + 1;
    while (i < wbsData.length && wbsData[i].level > lv) i++;
    return i;
  },
  // 새 동위 Task 의 상위 담당자 (idx 행 위쪽에서 레벨이 더 낮은 가장 가까운 행)
  parentOwner(idx, level) {
    for (let i = idx; i >= 0; i--) { if (wbsData[i] && wbsData[i].level < level) return wbsData[i].owner || ""; }
    return "";
  },
  set(idx, value) {
    const row = wbsData[idx];
    if (!row) return;
    const c = this.clean(value);
    if (c.multi) showToast("ℹ️ 담당자는 1명만 지정할 수 있습니다. 첫 번째 이름만 저장했습니다.");
    const prev = row.owner || "";
    row.owner = c.value;
    let changed = 0, kept = 0;
    const end = this.subtreeEnd(idx);
    for (let i = idx + 1; i < end; i++) {
      const t = wbsData[i];
      const cur = t.owner || "";
      if (cur === "" || cur === prev) { if (cur !== c.value) { t.owner = c.value; changed++; } }
      else if (cur !== c.value) kept++;
    }
    renderWbsTable();
    persistChanges();
    if (end > idx + 1) {
      showToast(c.value
        ? `👤 하위 Task ${changed}건에 담당자 [${c.value}]를 자동 지정했습니다.${kept ? ` (다른 담당자가 지정된 ${kept}건은 그대로)` : ""}`
        : `👤 담당자를 지웠습니다. 같은 담당자였던 하위 Task ${changed}건도 지웠습니다.`);
    }
    if (WbsDetail.isOpen && WbsDetail.isOpen()) WbsDetail.render();
  },
  // 담당자 목록: 이 프로젝트 작업자 이름 + WBS 에 이미 입력된 이름
  options() {
    const names = new Map();
    (projectUsers || []).forEach(u => {
      if (!u || !u.name) return;
      if (ProjectContext.member && !ProjectContext.isAdminUser(u) && !ProjectContext.member(u)) return;
      names.set(u.name, `${u.empNo}${u.dept ? " · " + u.dept : ""}`);
    });
    (wbsData || []).forEach(t => { if (t.owner && !names.has(t.owner)) names.set(t.owner, "직접 입력"); });
    return [...names.entries()].sort((a, b) => a[0].localeCompare(b[0], "ko"));
  },
  fillList() {
    let dl = document.getElementById("wbsOwnerList");
    if (!dl) { dl = document.createElement("datalist"); dl.id = "wbsOwnerList"; document.body.appendChild(dl); }
    dl.innerHTML = this.options().map(([n, lbl]) => `<option value="${escapeAttr(n)}" label="${escapeAttr(lbl)}"></option>`).join("");
  }
};

// 상위 레벨(1 ~ N) 행의 추가 · 삭제 · 순서 · 이름 · 가중치는 PM 만 (Permission.canEditUpper — 서버도 같은 검사)
function wbsUpperBlocked(level) {
  if (Permission.canEditUpper(level)) return false;
  showToast(I18N.tf("🔒 레벨 {n} 이하(서브시스템 · 단계)는 PM 만 추가 · 삭제 · 이름 · 가중치를 바꿀 수 있습니다.", { n: Permission.upperLevel() }), "warning");
  return true;
}

function addChildTask(idx) {
  const parent = wbsData[idx];
  if (!parent || wbsUpperBlocked(parent.level + 1)) return;
  if (parent.level >= 5) {
    showToast("최대 하위 레벨(L5) 이하로는 자식 Task를 추가할 수 없습니다.");
    return;
  }
  const childLevel = parent.level + 1;
  const insertPos = getSubtreeEndIndex(idx);
  const childW = WbsWeight.newWeight(wbsData, idx, WbsWeight.childIdx(wbsData, idx));
  const newTask = {
    id: "",
    level: childLevel,
    system: parent.system,
    name: `${parent.name} - 하위 Task`,
    weight: childW,
    reqId: parent.reqId || "",
    owner: parent.owner || "",
    pStart: WBSEngine.getNextWorkingDay(parent.pStart || projectConfig.projectStartDate, projectConfig.holidays, projectConfig.projectEndDate),
    pEnd: WBSEngine.getNextWorkingDay(parent.pEnd || projectConfig.projectEndDate, projectConfig.holidays, projectConfig.projectEndDate),
    aStart: "",
    aEnd: "",
    pProg: 0,
    aProg: 0,
    output: ""
  };
  wbsData.splice(insertPos, 0, newTask);
  rebuildAll();
  showToast(`[${parent.id} ${parent.name}] 하위에 L${childLevel} 자식 Task가 추가되었습니다.`);
}

function addSiblingTask(idx) {
  const target = wbsData[idx];
  if (!target) return;
  const sibLevel = target.level === 1 ? 2 : target.level;
  if (wbsUpperBlocked(sibLevel)) return;
  const insertPos = getSubtreeEndIndex(idx);
  const pIdx = target.level === 1 ? idx : WbsWeight.parentIdx(wbsData, idx);
  const sibW = WbsWeight.newWeight(wbsData, pIdx, pIdx >= 0 ? WbsWeight.childIdx(wbsData, pIdx) : []);
  const newTask = {
    id: "",
    level: sibLevel,
    system: target.system,
    name: `신규 L${sibLevel} Task`,
    weight: sibW,
    reqId: target.reqId || "",
    owner: WbsOwner.parentOwner(idx, sibLevel),
    pStart: WBSEngine.getNextWorkingDay(target.pStart || projectConfig.projectStartDate, projectConfig.holidays, projectConfig.projectEndDate),
    pEnd: WBSEngine.getNextWorkingDay(target.pEnd || projectConfig.projectEndDate, projectConfig.holidays, projectConfig.projectEndDate),
    aStart: "",
    aEnd: "",
    pProg: 0,
    aProg: 0,
    output: ""
  };
  wbsData.splice(insertPos, 0, newTask);
  rebuildAll();
  showToast(`[${target.id}] 다음에 L${sibLevel} 동위 Task가 추가되었습니다.`);
}

// 레벨 변경: 선택 과업과 하위 과업(서브트리)을 함께 이동하고 WBS ID 를 자동 재채번·재정렬
function changeTaskLevel(idx, delta) {
  const row = wbsData[idx];
  if (!row || !delta || wbsUpperBlocked(Math.min(row.level, row.level + delta))) return;
  if (row.level === 1) {
    showToast("서브시스템 루트(L1)의 레벨은 고정되어 있습니다.");
    return;
  }
  const end = getSubtreeEndIndex(idx);
  const subtree = wbsData.slice(idx, end);
  const nextLvl = row.level + delta;
  const maxLvl = Math.max(...subtree.map(t => t.level || 1)) + delta;
  if (nextLvl < 2 || maxLvl > 5) {
    showToast(`단위 Task 레벨은 L2 ~ L5 범위 내에서만 조정 가능합니다. (하위 Task 포함 최대 L${maxLvl})`);
    return;
  }
  if (delta > 0) {
    const prev = wbsData[idx - 1];
    if (!prev || (prev.system || "").trim() !== (row.system || "").trim() || nextLvl > (prev.level || 1) + 1) {
      showToast(`직전 Task(L${prev ? prev.level : "-"}) 아래로만 내릴 수 있습니다. (최대 L${prev ? (prev.level || 1) + 1 : 2})`);
      return;
    }
  }
  const oldId = row.id;
  subtree.forEach(t => { t.level = (t.level || 1) + delta; });
  rebuildAll();
  showToast(`🔢 [${oldId} → ${row.id}] 레벨 L${nextLvl - delta} → L${nextLvl} 변경 (하위 ${subtree.length - 1}건 포함) · WBS ID 자동 다시 매기기 완료`);
}

// 서브시스템 변경: 하위 과업을 함께 대상 서브시스템 마지막으로 이동 후 재채번
function changeTaskSystem(idx, sys) {
  const row = wbsData[idx];
  if (!row || !sys || row.system === sys || wbsUpperBlocked(row.level)) return;
  if (row.level === 1) {
    showToast("서브시스템 루트(L1)는 다른 서브시스템으로 이동할 수 없습니다. 프로젝트 설정에서 서브시스템명을 변경하세요.");
    renderWbsTable();
    return;
  }
  const end = getSubtreeEndIndex(idx);
  const block = wbsData.splice(idx, end - idx);
  const baseLvl = block[0].level;
  block.forEach(t => { t.system = sys; t.level = Math.max(2, t.level - baseLvl + 2); });
  let insertAt = wbsData.length;
  for (let i = wbsData.length - 1; i >= 0; i--) {
    if ((wbsData[i].system || "").trim() === sys) { insertAt = i + 1; break; }
  }
  wbsData.splice(insertAt, 0, ...block);
  rebuildAll();
  showToast(`🔀 Task(하위 ${block.length - 1}건 포함)을 [${sys}] 서브시스템 마지막으로 이동하고 WBS ID 를 다시 매기기했습니다.`);
}

function moveTaskOrder(idx, direction) {
  const row = wbsData[idx];
  if (!row || row.level === 1 || wbsUpperBlocked(row.level)) return;
  const sys = (row.system || "").trim();
  const lvl = row.level;
  const blockStart = idx;
  const blockEnd = getSubtreeEndIndex(idx);

  if (direction === -1) {
    let prevStart = -1;
    for (let i = idx - 1; i >= 0; i--) {
      if ((wbsData[i].system || "").trim() !== sys || wbsData[i].level < lvl) break;
      if (wbsData[i].level === lvl) {
        prevStart = i;
        break;
      }
    }
    if (prevStart < 0) {
      showToast("현재 상위 그룹 내에서 가장 첫 번째 Task입니다.");
      return;
    }
    const movingBlock = wbsData.splice(blockStart, blockEnd - blockStart);
    wbsData.splice(prevStart, 0, ...movingBlock);
    rebuildAll();
  } else if (direction === 1) {
    const nextStart = blockEnd;
    if (
      nextStart >= wbsData.length ||
      (wbsData[nextStart].system || "").trim() !== sys ||
      wbsData[nextStart].level !== lvl
    ) {
      showToast("현재 상위 그룹 내에서 가장 마지막 Task입니다.");
      return;
    }
    const nextEnd = getSubtreeEndIndex(nextStart);
    const nextBlock = wbsData.splice(nextStart, nextEnd - nextStart);
    wbsData.splice(blockStart, 0, ...nextBlock);
    rebuildAll();
  }
}

function deleteWbsRow(idx) {
  const row = wbsData[idx];
  if (!row || wbsUpperBlocked(row.level)) return;
  wbsData.splice(idx, 1);
  // 지운 Task 를 선행으로 둔 Task 에서 뺌 (다시 매긴 번호와 섞이지 않게)
  const gone = String(row.id), goneUid = row._uid || "";
  wbsData.forEach(t => {
    if (t.pred) t.pred = WBSEngine.preds(t).filter(p => p.id !== gone).map(p => WBSEngine.predText(p)).join(", ");
    if (goneUid && Array.isArray(t.predUids)) t.predUids = t.predUids.filter(u => u !== goneUid);
  });
  rebuildAll();
}

function addNewRow() {
  const sf = wbsVal("wbsSubsystemFilter", "ALL");
  const defaultSys = sf !== "ALL" ? sf : (subsystemsMeta[0] ? subsystemsMeta[0].name : "PMO");
  const validStart = WBSEngine.getNextWorkingDay(projectConfig.projectStartDate, projectConfig.holidays, projectConfig.projectEndDate);
  const validEnd = WBSEngine.getNextWorkingDay(projectConfig.projectEndDate, projectConfig.holidays, projectConfig.projectEndDate);

  const rootIdx = wbsData.findIndex(t => (t.system || "").trim() === defaultSys && t.level === 1);
  const newW = rootIdx >= 0 ? WbsWeight.newWeight(wbsData, rootIdx, WbsWeight.childIdx(wbsData, rootIdx)) : 0;
  wbsData.push({
    id: "",
    level: 2,
    system: defaultSys,
    name: "신규 Task",
    weight: newW,
    reqId: "REQ-NEW",
    pStart: validStart,
    pEnd: validEnd,
    aStart: "",
    aEnd: "",
    pProg: 0,
    aProg: 0,
    output: ""
  });
  rebuildAll();
}

// [요건 5 신규] WBS 계획일자 휴일 자동보정 기능
function autoAdjustWbsHolidays() {
  const sysFilter = wbsVal("wbsSubsystemFilter", "ALL");
  let adjustedCount = 0;

  wbsData.forEach(task => {
    if (!task.isLeaf) return;
    if (sysFilter !== "ALL" && task.system !== sysFilter) return;

    let changed = false;
    if (task.pStart && WBSEngine.isHoliday(task.pStart, projectConfig.holidays)) {
      task.pStart = WBSEngine.getNextWorkingDay(task.pStart, projectConfig.holidays, projectConfig.projectEndDate);
      changed = true;
    }
    if (task.pEnd && WBSEngine.isHoliday(task.pEnd, projectConfig.holidays)) {
      task.pEnd = WBSEngine.getNextWorkingDay(task.pEnd, projectConfig.holidays, projectConfig.projectEndDate);
      changed = true;
    }
    if (task.pStart && task.pEnd && task.pStart > task.pEnd) {
      task.pEnd = task.pStart;
      changed = true;
    }
    if (changed) adjustedCount++;
  });

  rebuildAll();
  if (adjustedCount > 0) {
    showToast(`[휴일 날짜 옮기기 완료] 주말·공휴일에 걸쳐 있던 ${adjustedCount}건의 Task 계획일정을 평일(영업일)로 자동 보정했습니다.`);
  } else {
    showToast("현재 조회된 Task 중 휴일(주말·공휴일)에 해당하는 계획일정이 없습니다.");
  }
}

// 계획 → 실적 반영 공통 규칙 (기준일이 속한 주차 = 기준 주차)
//  - 실적 진척률 = 계획 진척률 (이미 실적이 계획보다 앞서 있으면 그대로)
//  - 실적시작일 (비어 있을 때만): 계획시작일이 기준 주차보다 앞이면 기준 주차 시작일, 기준 주차 안이면 계획시작일
//  - 실적종료일 (100% 이고 비어 있을 때만): 계획종료일이 기준 주차 안이면 계획종료일, 기준 주차보다 앞이면 기준일
//  - 이미 입력된 실적시작 · 종료일은 바꾸지 않음 (시작 > 종료로 뒤집히면 표에 색으로 표시)
function applyPlanToActual(task) {
  const p = parseFloat(task.pProg) || 0;
  if (p > (parseFloat(task.aProg) || 0)) task.aProg = p;
  fillActualDates(task);
}
// 실적 입력 규칙: 실적이 0 보다 크면 실제 시작일, 100% 면 실제 종료일 (비어 있을 때만 기준 주차로 채움)
function fillActualDates(task) {
  const rep = projectConfig.reportDate;
  const wk = WBSEngine.getWeekRange(rep, projectConfig.weekStartDay);
  const a = parseFloat(task.aProg) || 0;
  if (a > 0 && !task.aStart) task.aStart = task.pStart && task.pStart >= wk.start && task.pStart <= rep ? task.pStart : (task.pStart && task.pStart < wk.start ? wk.start : rep);
  if (a >= 100 && !task.aEnd) task.aEnd = task.pEnd && task.pEnd >= wk.start && task.pEnd <= wk.end ? task.pEnd : rep;
}
// 시작일이 종료일보다 늦은 (뒤집힌) 일정
function isDateReversed(s, e) { return Boolean(s && e && s > e); }

function fillRowActualFromPlan(idx) {
  const task = wbsData[idx];
  if (!task || !task.isLeaf) return;
  applyPlanToActual(task);
  rebuildAll();
  showToast(`[${task.id} ${task.name}] 계획 진척률(${task.pProg}%)을 실적에 반영했습니다.${Number(task.aProg) >= 100 ? ` (실제 종료일 ${task.aEnd})` : ""}`);
}

// [실적 일괄 반영] 서브시스템(또는 전체)에서 계획 진척률이 0 보다 큰 최하위 Task 를 모두 반영 (규칙은 applyPlanToActual)
function fillActualFromPlan() {
  const repDateStr = projectConfig.reportDate;
  const sysFilter = wbsVal("wbsSubsystemFilter", "ALL");
  let updatedCount = 0;
  wbsData.forEach(task => {
    if (!task.isLeaf) return;
    if (sysFilter !== "ALL" && task.system !== sysFilter) return;
    if (!((parseFloat(String(task.pProg)) || 0) > 0)) return;
    const before = [task.aProg, task.aStart, task.aEnd].join("|");
    applyPlanToActual(task);
    if ([task.aProg, task.aStart, task.aEnd].join("|") !== before) updatedCount++;
  });
  rebuildAll();
  const scopeLabel = sysFilter === "ALL" ? "전체 서브시스템" : `[${sysFilter}]`;
  showToast(`${scopeLabel} Task ${updatedCount}건의 실적을 반영했습니다 (기준일 ${repDateStr} 주차 기준).`);
}

// -----------------------------------------------------------------------------
// WBS 담당자 · 산출물 칸 접기 (가중치 · REQ ID 도 함께) — 접으면 표 전체가 한 화면에 들어오고, 펼치면 가로 스크롤
//  작업자별 기억, 처음에는 화면 폭이 1600px 보다 좁으면 접힌 상태
// -----------------------------------------------------------------------------
var WbsFold = {
  KEY: "IOSTAR_WBS_EXPAND_V2_",
  _key() { const u = (AuthManager.currentUser) || {}; return this.KEY + (u.empNo || "_"); },
  // 기본값: 접힘(false). 클릭하면 펼침(true)
  isExpanded() {
    let v = null;
    try { v = AppStore.getItem(this._key()); } catch (e) {}
    return v === "1";
  },
  isFolded() { return !this.isExpanded(); },
  toggle() {
    const next = !this.isExpanded();
    try { AppStore.setItem(this._key(), next ? "1" : "0"); } catch (e) {}
    this.apply();
  },
  apply() {
    const t = document.getElementById("wbsTable");
    const expanded = this.isExpanded();
    if (t) { t.classList.toggle("wbs-fold", !expanded); if (typeof ColResize !== "undefined") ColResize.syncVisibleWidth(t); }
    const b = document.getElementById("btnWbsFold");
    if (typeof WbsWeightFold !== "undefined") WbsWeightFold.apply();
    if (b) {
      b.textContent = expanded ? "✓ REQ/담당자/산출물" : "REQ/담당자/산출물";
      b.classList.toggle("active", expanded);
      b.title = expanded ? "REQ ID · 담당자 · 산출물 칸을 다시 접습니다" : "REQ ID · 담당자 · 산출물 칸을 펼쳐 봅니다";
      b.setAttribute("aria-pressed", expanded ? "true" : "false");
      I18N.translateTree(b.parentNode);
    }
  }
};

// 가중치 3열(소요일수 · 가중치 · 보정가중치%) 항목펼치기 (기본값: 접힘)
var WbsWeightFold = {
  KEY: "IOSTAR_WBS_WEXPAND_V2_",
  _key() { const u = (typeof AuthManager !== "undefined" && AuthManager.currentUser) || {}; return this.KEY + (u.empNo || "_"); },
  isExpanded() {
    let v = null;
    try { v = AppStore.getItem(this._key()); } catch (e) {}
    return v === "1";
  },
  isFolded() { return !this.isExpanded(); },
  toggle() {
    const next = !this.isExpanded();
    try { AppStore.setItem(this._key(), next ? "1" : "0"); } catch (e) {}
    this.apply();
  },
  apply() {
    const t = document.getElementById("wbsTable");
    const expanded = this.isExpanded();
    if (t) { t.classList.toggle("wbs-w-fold", !expanded); if (typeof ColResize !== "undefined") ColResize.syncVisibleWidth(t); }
    const b = document.getElementById("btnWbsWeightFold");
    if (b) {
      b.textContent = expanded ? "✓ 가중치" : "가중치";
      b.classList.toggle("active", expanded);
      b.title = expanded ? "소요일수 · 가중치 · 보정가중치(%) 3개 열을 다시 접습니다" : "소요일수 · 가중치 · 보정가중치(%) 3개 열을 펼쳐 봅니다";
      b.setAttribute("aria-pressed", expanded ? "true" : "false");
    }
  }
};
window.WbsWeightFold = WbsWeightFold;

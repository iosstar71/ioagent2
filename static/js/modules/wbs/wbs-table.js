// WBS 표 그리기 — 줄이 많을 때 보이는 줄만 그리기는 wbs-virtual.js, 행 추가 · 삭제 · 담당자 · 실적 반영은 wbs-edit.js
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
    if (_tr) _focus = { id: _tr.getAttribute("data-wbs-id"), key: LazyEdit.keyOf(_act) };
  }
  const _preserve = {
    scrollTop: _box ? _box.scrollTop : 0,
    scrollLeft: _box ? _box.scrollLeft : 0,
    focus: _focus
  };
  WbsOwner.fillList();
  WbsFold.apply();

  const dFilter = wbsVal("wbsDomainFilter", "ALL");
  const sysFilter = wbsVal("wbsSubsystemFilter", "ALL");
  const maxLvl = parseInt(wbsVal("wbsMaxLevelFilter", "5"), 10) || 5;
  const stFilter = wbsVal("wbsStatusFilter", "ALL");
  // 조회 조건을 바꾸면 맨 위부터 — 앞 목록의 스크롤 자리를 그대로 쓰면 목록 중간이나 끝이 보임
  const _sig = [dFilter, sysFilter, maxLvl, stFilter, wbsVal("wbsPhaseFilter", "ALL")].join("|");
  if (WbsVirtual.sig !== undefined && WbsVirtual.sig !== _sig) _preserve.scrollTop = 0;
  WbsVirtual.sig = _sig;
  // 상태 조회: 해당 상태의 최하위 Task(선행 지연은 경고가 있는 Task) + 고른 레벨까지의 상위 Task 를 묶음 머리로
  const predWarn = WBSEngine.predWarnings(wbsData, projectConfig.reportDate);
  const depMarks = DepList.taskMarks();
  const view = WbsStatusView.rows(wbsData, stFilter, maxLvl, predWarn, depMarks);
  // 단계별 조회: 조회 범위 서브시스템들의 단계 목록 → 고른 단계에 해당하는 Task 와 그 상위 Task
  const scopeSystems = (subsystemsMeta || []).map(m => m.name).filter(n => Scope.match(n, dFilter, sysFilter));
  const phase = WbsPhase.fill(scopeSystems);
  const phaseSet = phase !== "ALL" ? WbsPhase.matchSet(wbsData, phase) : null;
  // 가중치 경고 (하위 합 ≠ 상위) — 자료에서 매번 계산하므로 고칠 때까지 계속 표시
  const wWarn = WbsWeight.warnMap(wbsData);
  // 오류 건수 (조회 범위): 가중치 · 휴일 · 날짜(역전 · 기간 이탈) — 알림 대신 단추 앞에 건수로
  const inScopeSys = s => Scope.match(s, dFilter, sysFilter);
  WbsWeight.renderBadge(inScopeSys);
  const errRows = wbsData.filter(t => t.isLeaf && inScopeSys(String(t.system || "").trim()));
  const hol = errRows.filter(t => WBSEngine.isHoliday(t.pStart, projectConfig.holidays) || WBSEngine.isHoliday(t.pEnd, projectConfig.holidays)).length;
  const out = (d) => WBSEngine.isDateOutOfRange(d, projectConfig.projectStartDate, projectConfig.projectEndDate);
  const dte = errRows.filter(t => isDateReversed(t.pStart, t.pEnd) || isDateReversed(t.aStart, t.aEnd) || out(t.pStart) || out(t.pEnd) || out(t.aStart) || out(t.aEnd)).length;
  const noPlanSet = new Set(WBSEngine.noPlanRows(wbsData)), noPlan = [...noPlanSet].filter(t => inScopeSys(String(t.system || "").trim())).length, noEnd = errRows.filter(wbsNoEnd).length;
  /** @type {Array<[string, number, string]>} */ ([["wbsHolidayErrChip", hol, "휴일"], ["wbsDateErrChip", dte, "날짜"], ["wbsNoPlanErrChip", noPlan, "일정 없음"], ["wbsNoEndErrChip", noEnd, "종료일 없음"]]).forEach(([id, n, lbl]) => {
    const el = document.getElementById(id);
    if (el) { el.hidden = !n && stFilter !== lbl; el.textContent = `${lbl} ${n}건`; el.setAttribute("aria-pressed", String(stFilter === lbl)); }
  });
  const grp = document.getElementById("wbsErrGroup");
  if (grp) grp.hidden = !grp.querySelector(".wbs-err-chip:not([hidden])");

  // 보일 줄 목록 (필터는 자료에서 고름) → 줄이 많으면 보이는 줄만 그림 (WbsVirtual)
  // 멤버(허용 칸만): 계획 · 구조 칸은 잠그고, 실적 칸은 자기 담당 Task 만 (담당자가 비면 위 Task 의 담당자)
  const fo = Permission.fieldOnly("wbsData"), me = Permission.user();
  const byId = fo ? RowRules.idMap(wbsData) : null;
  const own = fo ? new Set(wbsData.filter(t => t.isLeaf && Permission.fieldOnly("wbsData", t.system) && RowRules.ownsTask(t, wbsData, me, byId))) : null;
  const locked = new Set(scopeSystems.filter(s => WeekView.locked(s)));   // 실적을 확정한 서브시스템
  const ctx = { view, predWarn, depMarks, wWarn, maxLvl, fo, own, locked, noPlanSet };
  const items = [];
  wbsData.forEach((row, idx) => {
    // 서브시스템 필터 및 레벨 접기 필터 적용 (해당 레벨 이하는 표시 안 함)
    if (!Scope.match(row.system, dFilter, sysFilter)) return;   // 맨 위 조회 범위 + 화면 필터
    if (phaseSet && !phaseSet.has(row)) return;
    // 상태 조회는 최하위 Task(Leaf) 기준 — 레벨 접기와 무관하게 해당 상태의 최하위 과업만 표시
    if (view) {
      if (!view.match.has(row) && !view.heads.has(row)) return;
    } else if ((row.level || 1) > maxLvl) return;
    items.push({ row, idx });
  });
  WbsVirtual.setup(tbody, items, ctx, _preserve);

  // 상태 칩 필터 건수 · 상세 패널 선택 행 표시
  WbsStatusChips.render(); WbsDetail.afterTable();
  { const wt = document.getElementById("wbsTable"); if (wt) ColResize.apply(wt); }

}

// WBS 표 한 줄 (전체를 그릴 때와 보이는 줄만 그릴 때 같은 함수)
function wbsRowHtml(row, idx, ctx) {
    const html = wbsRowHtmlRaw(row, idx, ctx);
    if (ctx.fo) return wbsLockRow(html, ctx.own.has(row) && !row._ov && !ctx.locked.has(row.system));
    if (Permission.canEditPlan(row)) return ctx.locked.has(row.system) ? wbsLockActual(html) : html;
    return wbsLockRow(html, false);   // 담당 밖 서브시스템: 고쳐도 저장할 때 되돌아가므로 미리 잠금
}
// 허용 칸만 고치는 역할: 행의 입력칸 · 단추를 잠금 — 실적 칸(wbs-act)은 내 담당 Task 만 열어 둠
function wbsLockRow(html, actOpen) {
  return html
    .replace(/<input(?![^>]*\breadonly\b)([^>]*)>/g, (m, a) => (actOpen && /\bwbs-act\b/.test(a)) ? m : `<input readonly${a}>`)
    .replace(/<input readonly( type="checkbox")/g, "<input disabled$1")   // 체크 칸은 readonly 로 잠기지 않음
    .replace(/<textarea\b/g, "<textarea readonly")
    .replace(/<select\b/g, "<select disabled")
    .replace(/<button(?![^>]*\b(?:wbs-id-link|wbs-open-btn|lock-keep)\b)([^>]*)>/g, (m, a) => (actOpen && /\bwbs-fill-btn\b/.test(a)) || /\bdisabled\b/.test(a) ? m : `<button disabled${a}>`)
    .replace(/<tr class="/, `<tr class="${actOpen ? "wbs-mine " : ""}`);
}
// 실적을 확정한 주: 실적 칸 · ⚡ 만 잠금 (계획 · 구조는 그대로 고침)
function wbsLockActual(html) {
  return html.replace(/<input(?=[^>]*\bwbs-act\b)(?![^>]*\breadonly\b)/g, '<input readonly')
    .replace(/<button(?=[^>]*\bwbs-fill-btn\b)(?![^>]*\bdisabled\b)/g, "<button disabled");
}
// 실적은 100% 인데 실제 종료일이 빈 Task (완료한 주에 나타나지 않으므로 알림)
function wbsNoEnd(t) { return !!t.isLeaf && WBSEngine.planned(t) && Metrics.taskDone(t) && !t.aEnd; }
// 계획일 칸이 비어 있을 때의 안내 (빈칸이 아니거나 알릴 것이 없으면 "")
function wbsNoPlanTip(row) {
  return !WBSEngine.noPlan(row) ? "" : row.level === 2 ? "⚠️ 이 단계에 일정이 없습니다 — 일정을 1개 이상 넣거나, 하지 않는 단계면 가중치를 0으로 두세요" : "⚠️ 계획 일정 없음 — 진척률 · 건수에서 빠집니다";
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
    const isLeaf = row.isLeaf, planTip = ctx.noPlanSet.has(row) || row.level === 2 ? wbsNoPlanTip(row) : "", noEnd = wbsNoEnd(row);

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
        ${WbsMove.levelCell(row, idx)}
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
      <td class="col-w-fold u-tr wbs-num-cell">${typeof row._effDays === "number" ? row._effDays : 0}</td>
      <td class="col-w-fold u-tr wbs-num-cell">${(() => {
        const isAuto = WBSEngine.weightMode() !== "MANUAL";
        if (!isAuto) {
          return `<input type="number" min="0" step="0.1"${Permission.canEditUpper(row.level) ? "" : " readonly"} value="${row.weight === undefined || row.weight === null ? "" : row.weight}" ${wWarn.has(row) ? ` class="wbs-in-w weight-warn" title="${escapeAttr(wWarn.get(row))}"` : ` class="wbs-in-w" title="수동 가중치 (%)"`} data-change="WbsWeight.set" data-change-args="${UiEvents.args(idx, "$value")}">`;
        }
        if (row.level <= 2) {   // 서브시스템 · 단계의 몫 = 이 가중치(같은 묶음끼리 비율) — 하위 Task 점수 합은 툴팁으로
          const sumTip = I18N.tf("단계 가중치 (같은 서브시스템 · 같은 레벨끼리 비율) · 하위 Task 가중치 합 {n}", { n: (row._sumWeight || 0).toFixed(2) }) + (row.level === 2 ? "\n" + WbsWeight.phaseTip() : "");
          return `<input type="number" min="0" step="0.1" placeholder="1"${Permission.canEditUpper(row.level) ? "" : " readonly"} value="${row.weight === undefined || row.weight === null ? "" : row.weight}" class="wbs-in-w wbs-in-phase${wWarn.has(row) ? " weight-warn" : ""}" title="${escapeAttr(wWarn.has(row) ? wWarn.get(row) : sumTip)}" data-change="WbsWeight.setPhase" data-change-args="${UiEvents.args(idx, "$value")}">`;
        }
        if (isLeaf) {
          const sc = WBSEngine.scoreOf(row);
          return `<input type="number" min="0" step="0.25" value="${sc.toFixed(2)}" class="wbs-in-w wbs-in-score${wWarn.has(row) ? " weight-warn" : ""}" title="${wWarn.has(row) ? escapeAttr(wWarn.get(row)) : "최하위 Task 가중치 (기본 1.00 · 0.25 단위 · 제외 0.00)"}" data-change="WbsWeight.setScore" data-change-args="${UiEvents.args(idx, "$value")}">`;
        }
        const sumW = typeof row._sumWeight === "number" ? row._sumWeight : 0;
        return `<span class="wbs-sum-w" title="하위 Task 가중치 합계">${sumW.toFixed(2)}</span>`;
      })()}</td>
      <td class="col-w-fold u-tr wbs-num-cell"><span class="wbs-adj-pct${row.level <= 2 ? " is-top" : ""}" title="서브시스템 · 단계 · 소요일수 · 가중치 통합 반영 비율 (전체 합 100.00%)">${(typeof row._adjPct === "number" ? row._adjPct : 0).toFixed(2)}%</span></td>
      <td class="col-fold"><input type="text" class="wbs-in-req" value="${escapeHtml(row.reqId || "")}" data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "reqId", "$value", "renderPhaseMatrix", "ReqList.render", "persistChanges")}"></td>

      <td>
        <div class="date-input-wrap">
          <input type="date" value="${row.pStart || ""}" data-dow="${pStartDay || ""}" ${isLeaf ? "" : "readonly"}
                 class="${pStartOutOfRange ? "date-out-of-range" : ""} ${isStartHoliday ? "holiday-date-highlight" : ""} ${pRev ? "date-reversed" : ""}${planTip && !row.pStart ? " date-missing" : ""}"
                 title="${planTip && !row.pStart ? planTip : pRev ? "⚠️ 계획시작일이 계획종료일보다 늦습니다 (일정 역전)" : (pStartOutOfRange ? "⚠️ 프로젝트 기간 이탈 오류" : (isStartHoliday ? "휴일(주말/공휴일) 경고" : ""))}"
                 data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "pStart", "$value", "rebuildAll")}">
          <span class="wbs-dow ${pStartDay === "토" ? "day-sat" : (pStartDay === "일" ? "day-sun" : "")}">${pStartDay || ""}</span>
        </div>
      </td>

      <td>
        <div class="date-input-wrap">
          <input type="date" value="${row.pEnd || ""}" data-dow="${pEndDay || ""}" ${isLeaf ? "" : "readonly"}
                 class="${pEndOutOfRange ? "date-out-of-range" : ""} ${isEndHoliday ? "holiday-date-highlight" : ""} ${pRev ? "date-reversed" : ""}${planTip && !row.pEnd ? " date-missing" : ""}"
                 title="${planTip && !row.pEnd ? planTip : pRev ? "⚠️ 계획시작일이 계획종료일보다 늦습니다 (일정 역전)" : (pEndOutOfRange ? "⚠️ 프로젝트 기간 이탈 오류" : (isEndHoliday ? "휴일(주말/공휴일) 경고" : ""))}"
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
                 class="wbs-act ${aEndOutOfRange ? "date-out-of-range" : ""} ${aRev ? "date-reversed" : ""}${noEnd ? " date-missing" : ""}"${noEnd ? ` title="⚠️ 실적 100% 인데 실제 종료일이 없습니다"` : aRev ? ` title="⚠️ 실제 시작일이 실제 종료일보다 늦습니다 (일정 역전)"` : ""}
                 data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "aEnd", "$value", "rebuildAll")}">
          <span class="wbs-dow ${aEndDay === "토" ? "day-sat" : (aEndDay === "일" ? "day-sun" : "")}">${aEndDay || ""}</span>
        </div>
      </td>

      <td><input class="u-tr wbs-in-pct" type="number" value="${row.pProg}" readonly></td>
      <td><input type="number" min="0" max="100" step="any" value="${row.aProg}" ${isLeaf ? "" : "readonly"} class="u-tr wbs-in-pct wbs-act" data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "aProg", "$num", "rebuildAll")}"></td>
      <td class="col-fold"><input type="text" class="wbs-owner" list="wbsOwnerList" maxlength="40" value="${escapeHtml(Who.name(row.owner) || "")}" title="${isLeaf ? "담당자 (목록에서 고르거나 직접 입력, 1명)" : "담당자 — 상위 Task 에 지정하면 하위 Task 에도 자동 지정"}" data-change="WbsOwner.set" data-change-args="${UiEvents.args(idx, "$value")}"></td>
      <td class="col-fold"><input type="text" class="wbs-in-out" value="${escapeHtml(row.output || "")}" data-change="UiH.set" data-change-args="${UiEvents.args("wbsData", idx, "output", "$value", "persistChanges")}"></td>
      <td>
        <div class="wbs-action-group">
          <button type="button" class="btn-xs wbs-open-btn" title="상세 열기 (오른쪽 패널) — 행의 빈 곳을 눌러도 열림" data-click="WbsDetail.open" data-click-args="${UiEvents.args(idx)}"><svg class="iostar-ico ico-solo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16"/></svg></button>
          <button class="btn-xs wbs-fill-btn" title="이 Task만 계획일정/진척률(${row.pProg}%)을 실적에 즉시 반영" data-click="fillRowActualFromPlan" data-click-args="${UiEvents.args(idx)}" ${!isLeaf ? "disabled" : ""}>⚡</button>
          <button class="btn-xs btn-xs-child" title="하위 레벨(L${Math.min(5, row.level + 1)}) 자식 Task 추가" data-click="addChildTask" data-click-args="${UiEvents.args(idx)}" ${row.level >= 5 ? "disabled" : ""}>↳</button>
          <button class="btn-xs btn-xs-sibling" title="동일 레벨(L${row.level === 1 ? 2 : row.level}) 동위 Task 추가" data-click="addSiblingTask" data-click-args="${UiEvents.args(idx)}">＋</button>
          ${WbsMove.button(row, idx)}
          ${ButtonStandard.del("deleteWbsRow", UiEvents.args(idx), { title: "Task 삭제", cls: "wbs-del-btn" })}
        </div>
      </td>
    </tr>`;
}

// 상태 조회 · 선행 Task 표시
var WbsStatusView = {
  PRED: "선행 지연",
  DEP: "외부 의존 주의",
  NOPLAN: "일정 없음",
  NOEND: "종료일 없음",
  // 외부 의존에 걸린 Task 인가 (일정이 없는 Task 는 없는 Task)
  depHit(t, depMarks) { return !!DepList.isRisk(depMarks && depMarks.get(String(t.id))) && !(t.isLeaf && !WBSEngine.planned(t)); },
  // 상태를 고르면 { match: 해당 Task, heads: 그 상위 Task 중 고른 레벨까지 } — 전체면 null
  rows(data, st, maxLvl, predWarn, depMarks) {
    if (!st || st === "ALL") return null;
    const noPlan = new Set(st === this.NOPLAN ? WBSEngine.noPlanRows(data) : []);
    const special = { [this.PRED]: t => predWarn.has(t), [this.DEP]: t => this.depHit(t, depMarks), [this.NOPLAN]: t => noPlan.has(t), [this.NOEND]: wbsNoEnd };
    const hit = special[st] || (t => t.isLeaf && t.status === st);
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
    sel.innerHTML = `<option value="ALL">전체 단계</option>` + names.map(n => `<option value="${escapeAttr(n)}" data-i18n-skip>${escapeHtml(n)}</option>`).join("");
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

// -----------------------------------------------------------------------------
// WBS 칸 접기 두 가지 (REQ ID · 담당자 · 산출물 / 가중치 3열) — 접으면 표 전체가 한 화면에 들어오고, 펼치면 가로 스크롤
//  작업자별 기억, 처음에는 접힌 상태
// -----------------------------------------------------------------------------
function wbsColFold(o) {
  return {
    _key() { return o.key + ((AuthManager.currentUser || {}).empNo || "_"); },
    isExpanded() {
      let v = null;
      try { v = AppStore.getItem(this._key()); } catch (e) {}
      return v === "1";
    },
    toggle() {
      const next = !this.isExpanded();
      try { AppStore.setItem(this._key(), next ? "1" : "0"); } catch (e) {}
      this.apply();
    },
    apply() {
      const t = document.getElementById("wbsTable"), b = document.getElementById(o.btn), on = this.isExpanded();
      if (t) { t.classList.toggle(o.cls, !on); ColResize.syncVisibleWidth(t); }
      if (o.then) o.then();
      if (!b) return;
      b.textContent = (on ? "✓ " : "") + o.label;
      b.classList.toggle("active", on);
      b.title = on ? o.tipOn : o.tipOff;
      b.setAttribute("aria-pressed", on ? "true" : "false");
      I18N.translateTree(b.parentNode);
    }
  };
}
var WbsWeightFold = wbsColFold({ key: "IOSTAR_WBS_WEXPAND_V2_", cls: "wbs-w-fold", btn: "btnWbsWeightFold", label: "가중치",
  tipOn: "소요일수 · 가중치 · 보정가중치(%) 3개 열을 다시 접습니다", tipOff: "소요일수 · 가중치 · 보정가중치(%) 3개 열을 펼쳐 봅니다" });
var WbsFold = wbsColFold({ key: "IOSTAR_WBS_EXPAND_V2_", cls: "wbs-fold", btn: "btnWbsFold", label: "REQ/담당자/산출물", then: () => WbsWeightFold.apply(),
  tipOn: "REQ ID · 담당자 · 산출물 칸을 다시 접습니다", tipOff: "REQ ID · 담당자 · 산출물 칸을 펼쳐 봅니다" });
window.WbsWeightFold = WbsWeightFold;

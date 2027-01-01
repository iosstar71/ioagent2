// WBS 행 편집 — 담당자 · 추가 · 삭제 · 막힌 줄 확인 · 계획 → 실적 반영 (표 그리기는 wbs-table.js)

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
    const prev = row.owner || "", val = Who.id(c.value);   // 저장은 멤버 ID (멤버가 아니면 글자)
    row.owner = val;
    let changed = 0, kept = 0;
    const end = getSubtreeEndIndex(idx);
    for (let i = idx + 1; i < end; i++) {
      const t = wbsData[i];
      const cur = t.owner || "";
      if (cur === "" || cur === prev) { if (cur !== val) { t.owner = val; changed++; } }
      else if (cur !== val) kept++;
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
      names.set(Who.name(u.empNo), `${u.empNo}${u.dept ? " · " + u.dept : ""}`);
    });
    (wbsData || []).forEach(t => { const n = Who.name(t.owner); if (n && !names.has(n)) names.set(n, "직접 입력"); });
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

// 실적을 넣은 최하위 Task 가 상위 Task 로 바뀌는 줄 — 상위의 실적은 하위에서 다시 계산되므로 넣은 실적이 지워짐
//  rows = 바꾼 뒤의 순서 [{ t: 지금 WBS 의 행, level, system }]
function wbsActualLost(rows) {
  return rows.filter((x, i) => {
    const n = rows[i + 1];
    return x.t && x.t.isLeaf && ((parseFloat(x.t.aProg) || 0) > 0 || x.t.aStart) && n && n.system === x.system && n.level > x.level;
  }).map(x => x.t);
}
function wbsLostText(list) {
  return I18N.tf("⚠️ 실적을 넣은 Task {n}건이 상위 Task 가 되어, 넣은 실적이 지워지고 하위 Task 의 실적으로 다시 계산됩니다: {list}", { n: list.length, list: list.slice(0, 5).map(t => `${t.id} ${t.name || ""} (${parseFloat(t.aProg) || 0}%)`).join(", ") + (list.length > 5 ? " …" : "") });
}
// 지워지는 실적이 있으면 묻고, 없으면 바로
function wbsAskActualLost(rows, run) {
  const lost = wbsActualLost(rows);
  if (!lost.length) return run();
  renderWbsTable();   // 취소하면 화면의 칸(레벨 고르기)이 지금 값으로 남게
  openConfirmDialog(wbsLostText(lost) + "\n" + I18N.t("계속할까요?"), run, { ok: "실적 삭제하고 변경", kind: "danger" });
}

// 이 줄의 구조(추가 · 삭제 · 순서 · 레벨 · 자리)를 바꿀 수 없으면 알리고 true — 담당 밖 서브시스템 · 실적만 넣는 멤버 (단축키 · 패널 단추도 여기서 막음)
function wbsRowBlocked(row, sys) {
  if (Permission.canEditPlan(sys ? { system: sys } : row)) return false;
  showToast(I18N.tf("⚠️ [{s}] 서브시스템의 WBS 를 바꿀 권한이 없습니다.", { s: sys || row.system }), "warning");
  return true;
}

function addChildTask(idx) {
  const parent = wbsData[idx];
  if (!parent || wbsRowBlocked(parent) || wbsUpperBlocked(parent.level + 1)) return;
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
  // 실적을 넣은 Task 를 하위로 나누면 첫 하위가 실적 · 점수를 이어 받음 (상위의 실적은 하위에서 계산되므로 안 넘기면 사라짐)
  if (parent.isLeaf) {
    ["aProg", "aStart", "aEnd"].forEach(k => { if (parent[k]) newTask[k] = parent[k]; });
    if (parent.weightScore !== undefined && parent.weightScore !== "") newTask.weightScore = parent.weightScore;
  }
  wbsData.splice(insertPos, 0, newTask);
  rebuildAll();
  GShell.showWbs(newTask.id);   // 레벨 접기 · 조회 조건에 가려 안 더해진 것처럼 보이지 않게
  showToast(`[${parent.id} ${parent.name}] 하위에 L${childLevel} 자식 Task가 추가되었습니다.`);
}

function addSiblingTask(idx) {
  const target = wbsData[idx];
  if (!target || wbsRowBlocked(target)) return;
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
  GShell.showWbs(newTask.id);
  showToast(`[${target.id}] 다음에 L${sibLevel} 동위 Task가 추가되었습니다.`);
}

// 레벨 변경: 선택 과업과 하위 과업(서브트리)을 함께 이동하고 WBS ID 를 자동 재채번·재정렬
// 하위 Task 가 있으면 함께 지움 (묻고) — 하위만 남기면 바로 위 다른 단계의 하위로 붙어 버림
function deleteWbsRow(idx) {
  const row = wbsData[idx];
  if (!row || wbsRowBlocked(row) || wbsUpperBlocked(row.level)) return;
  const end = getSubtreeEndIndex(idx);
  const go = () => {
    forgetWbsTasks(wbsData.splice(idx, end - idx));
    rebuildAll();
  };
  if (end - idx > 1) return openConfirmDialog(I18N.tf("[{id} {name}] 아래 하위 Task {n}개도 함께 지웁니다. 계속할까요?", { id: row.id, name: row.name || "", n: end - idx - 1 }), go, { ok: "함께 삭제", kind: "danger" });
  if ((parseFloat(String(row.aProg)) || 0) > 0) return openConfirmDialog(I18N.tf("[{id} {name}] 에 넣은 실적({p}%)도 함께 지워집니다. 계속할까요?", { id: row.id, name: row.name || "", p: parseFloat(String(row.aProg)) }), go, { ok: "삭제", kind: "danger" });
  go();
}

function addNewRow() {
  if (wbsUpperBlocked(2)) return;   // 단계(L2)를 더함
  const sf = wbsVal("wbsSubsystemFilter", "ALL"), df = wbsVal("wbsDomainFilter", "ALL");
  const first = subsystemsMeta.find(m => Scope.match(m.name, df) && Permission.canWriteSubsystem(m.name));   // 조회한 도메인 안에서
  const defaultSys = sf !== "ALL" ? sf : (first ? first.name : "PMO");
  if (wbsRowBlocked(null, defaultSys)) return;
  const validStart = WBSEngine.getNextWorkingDay(projectConfig.projectStartDate, projectConfig.holidays, projectConfig.projectEndDate);
  const validEnd = WBSEngine.getNextWorkingDay(projectConfig.projectEndDate, projectConfig.holidays, projectConfig.projectEndDate);

  const rootIdx = wbsData.findIndex(t => (t.system || "").trim() === defaultSys && t.level === 1);
  const newW = rootIdx >= 0 ? WbsWeight.newWeight(wbsData, rootIdx, WbsWeight.childIdx(wbsData, rootIdx)) : 0;
  const newTask = {
    id: "",
    level: 2,
    system: defaultSys,
    name: "신규 Task",
    weight: newW,
    reqId: "",
    owner: rootIdx >= 0 ? wbsData[rootIdx].owner || "" : "",
    pStart: validStart,
    pEnd: validEnd,
    aStart: "",
    aEnd: "",
    pProg: 0,
    aProg: 0,
    output: ""
  };
  wbsData.push(newTask);
  rebuildAll();
  GShell.showWbs(newTask.id);
}

// 지금 조회한 최하위 Task (도메인 · 서브시스템 · 단계 · 상태 조회와 같게, 레벨 접기는 보지 않음) — 한꺼번에 고치는 단추가 보이지 않는 Task 를 바꾸지 않게
function wbsShownLeaves() {
  const d = wbsVal("wbsDomainFilter", "ALL"), s = wbsVal("wbsSubsystemFilter", "ALL"), st = wbsVal("wbsStatusFilter", "ALL"), ph = wbsVal("wbsPhaseFilter", "ALL");
  const inPhase = ph === "ALL" ? null : WbsPhase.matchSet(wbsData, ph);
  const view = st === "ALL" ? null : WbsStatusView.rows(wbsData, st, 5, WBSEngine.predWarnings(wbsData, projectConfig.reportDate), DepList.taskMarks());
  return wbsData.filter(t => t.isLeaf && Scope.match(t.system, d, s) && (!inPhase || inPhase.has(t)) && (!view || view.match.has(t)));
}

// [요건 5 신규] WBS 계획일자 휴일 자동보정 기능
function autoAdjustWbsHolidays() {
  let adjustedCount = 0;

  wbsShownLeaves().filter(t => Permission.canEditPlan(t)).forEach(task => {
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
//  - 실제 시작일 · 종료일(100%): 비어 있을 때만 기준일로 채우고 알림 — 실제와 다르면 고치도록
//  - 이미 입력된 실적시작 · 종료일은 바꾸지 않음 (시작 > 종료로 뒤집히면 표에 색으로 표시)
function applyPlanToActual(task, tell = true) {
  const p = parseFloat(task.pProg) || 0;
  if (p > (parseFloat(task.aProg) || 0)) task.aProg = p;
  fillActualDates(task, undefined, tell);
}
// 실적 입력 규칙: 실적이 0 보다 크면 실제 시작일, 100% 면 실제 종료일 (비어 있을 때만 기준일로 채우고 알림)
//  was = 고치기 전 행(실적 · 실제 날짜): 100% 에서 내려가면 실제 종료일을, 0% 가 되면 실제 시작일도 비움 (남겨 두면 끝난 · 시작한 Task 로 봄)
//  tell = 채웠다고 알림 (바뀔 건수만 미리 셀 때는 끔)
//   함께 적어 넣은 날짜(고치기 전과 다른 날짜)는 그대로 둠
function fillActualDates(task, was, tell = true) {
  const rep = projectConfig.reportDate;
  const a = parseFloat(task.aProg) || 0;
  const fill = f => { if (!task[f]) { task[f] = rep; if (tell) ActualFill.add(task, rep); } };
  if (a > 0) fill("aStart");
  const before = was ? parseFloat(was.aProg) || 0 : 0, kept = f => (task[f] || "") === (was[f] || "");
  if (a === 0 && before > 0 && task.aStart && kept("aStart")) {
    showToast(I18N.tf("ℹ️ [{id}] 실적이 0% 가 되어 실제 시작일({d})을 비웠습니다.", { id: task.id, d: task.aStart }));
    task.aStart = "";
  }
  if (a < 100 && before >= 100 && task.aEnd && kept("aEnd")) {
    showToast(I18N.tf("ℹ️ [{id}] 실적이 100% 아래로 내려가 실제 종료일({d})을 비웠습니다.", { id: task.id, d: task.aEnd }));
    task.aEnd = "";
  }
  if (a >= 100) fill("aEnd");
}
// 실제 날짜를 채운 Task 를 모아 알림 한 번으로 (여러 건을 한꺼번에 반영해도)
var ActualFill = {
  _ids: new Set(),
  add(task, day) {
    if (!this._ids.size) setTimeout(() => this._notice(day), 0);
    this._ids.add(task._uid || task.id);
  },
  _notice(day) {
    const n = this._ids.size;
    this._ids.clear();
    showToast(I18N.tf("ℹ️ Task {n}건의 빈 실제 시작 · 종료일을 기준일({d})로 채웠습니다. 실제와 다르면 고쳐 주세요.", { n, d: day }));
  }
};
// 시작일이 종료일보다 늦은 (뒤집힌) 일정
function isDateReversed(s, e) { return Boolean(s && e && s > e); }

function fillRowActualFromPlan(idx) {
  const task = wbsData[idx];
  if (!task || !task.isLeaf) return;
  const key = () => [task.aProg, task.aStart, task.aEnd].join("|"), was = key();
  if (!WBSEngine.planned(task)) return showToast(I18N.tf("⚠️ [{id}] 계획 일정이 없어 반영하지 않았습니다.", { id: task.id }), "warning");
  if (!Permission.canEditActual(task)) return WeekView.locked(task.system) ? WeekView.closedNotice(1) : undefined;
  applyPlanToActual(task);
  if (key() === was) return showToast(I18N.tf("ℹ️ [{id}] 실적이 계획보다 뒤지지 않아 바뀐 것이 없습니다.", { id: task.id }));
  rebuildAll();
  showToast(`[${task.id} ${task.name}] 계획 진척률(${task.pProg}%)을 실적에 반영했습니다.${Metrics.taskDone(task) ? ` (실제 종료일 ${task.aEnd})` : ""}`);
}

// [실적 일괄 반영] 지금 조회한 Task 중 고칠 수 있는 것에서 계획 진척률이 0 보다 큰 최하위 Task 를 모두 반영 (규칙은 applyPlanToActual)
//  바뀔 Task 를 먼저 세어 묻고 (몇 건 · 기준 주차), [반영] 을 누를 때만 고침 — 화면 자료에만, [저장] 을 눌러야 기록
function fillActualFromPlan(ask = true) {
  const repDateStr = projectConfig.reportDate;
  const key = t => [t.aProg, t.aStart, t.aEnd].join("|");
  const todo = wbsShownLeaves().filter(t => Permission.canEditActual(t) && (NumUtil.parse(t.pProg) || 0) > 0).filter(t => {
    const copy = Object.assign({}, t);
    applyPlanToActual(copy, false);
    return key(copy) !== key(t);
  });
  if (!todo.length) return showToast(I18N.tf("조회한 Task 중 계획보다 실적이 뒤진 Task 가 없습니다 (기준일 {d} 주차 기준).", { d: repDateStr }));
  const go = () => {
    todo.forEach(t => applyPlanToActual(t));
    rebuildAll();
    showToast(I18N.tf("조회한 Task 중 {n}건의 실적을 반영했습니다 (기준일 {d} 주차 기준).", { n: todo.length, d: repDateStr }));
  };
  if (!ask) return go();
  openConfirmDialog(I18N.tf("조회한 Task 중 {n}건의 실적을 계획 진척률로 올립니다 (기준일 {d} 주차 기준). 비어 있는 실제 시작 · 종료일도 채웁니다. 화면 자료에만 반영되고 [저장] 을 눌러야 기록됩니다.", { n: todo.length, d: repDateStr }), go, { ok: "반영" });
}

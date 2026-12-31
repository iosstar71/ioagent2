// [Project Mgmt] 프로젝트 기간 · 기준일 · 전체 다시 그리기(rebuildAll)
function renderProjectPeriodLabels() {
  const startDay = WBSEngine.getDayOfWeekText(projectConfig.projectStartDate);
  const endDay = WBSEngine.getDayOfWeekText(projectConfig.projectEndDate);
  const sTag = document.getElementById("cfgProjStartDayTag");
  const eTag = document.getElementById("cfgProjEndDayTag");
  if (sTag) sTag.innerText = `(${startDay})`;
  if (eTag) eTag.innerText = `(${endDay})`;
  const periodStr = `${projectConfig.projectStartDate} (${startDay}) ~ ${projectConfig.projectEndDate} (${endDay})`;
  ["dashProjPeriodText"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerText = periodStr;
  });
  return periodStr;
}

function updateProjectPeriod(triggerAlert = true) {
  projectConfig.projectStartDate = document.getElementById("cfgProjectStartDate").value;
  projectConfig.projectEndDate = document.getElementById("cfgProjectEndDate").value;
  const periodStr = renderProjectPeriodLabels();
  updateKoreanHolidays(false);
  if (triggerAlert) showToast(`프로젝트 기간이 [${periodStr}] 로 설정되었습니다.`);
}

// 지운 Task 를 가리키던 연결을 뺌 (번호를 다시 매기기 전에 부름 — 남겨 두면 그 번호를 이어받은 다른 Task 에 붙음)
//  - 선행 Task · 외부 의존의 관련 Task · 게시판의 연계 Task, 작성 중인 주간보고의 줄은 적은 내용이 남게 「직접입력」 줄로
function forgetWbsTasks(removed) {
  const ids = new Set((removed || []).map(t => String(t.id))), uids = new Set((removed || []).map(t => t._uid).filter(Boolean));
  if (!ids.size) return;
  const live = new Set(wbsData.map(t => String(t.id)));   // 엑셀에서 번호를 다시 매겨 올리면 지운 번호를 다른 Task 가 이미 씀 — 그 선행은 파일의 뜻대로 둠
  wbsData.forEach(t => {
    if (t.pred) t.pred = WBSEngine.preds(t).filter(p => !ids.has(p.id) || live.has(p.id)).map(p => WBSEngine.predText(p)).join(", ");
    if (Array.isArray(t.predUids)) t.predUids = t.predUids.filter(u => !uids.has(u));
  });
  (dependencyData || []).forEach(d => {
    if (!d || !d.tasks) return;
    d.tasks = Metrics.depTaskIds(d).filter(id => !ids.has(id)).join(", ");
    if (Array.isArray(d.taskUids)) d.taskUids = d.taskUids.filter(u => !uids.has(u));
  });
  (communicationsData || []).forEach(c => { if (c.taskId && ids.has(c.taskId)) { c.taskId = ""; c.taskUids = []; } });
  WeeklyReportManager.changeDraft(rep => {
    ["currentWeekTasks", "nextWeekTasks"].forEach(k => (rep[k] || []).forEach(t => { if (t.wbsId && ids.has(String(t.wbsId))) { t.wbsId = ""; t.manual = true; delete t.added; } }));
  });
}

// 화면 곳곳의 기준일 표시 갱신
function renderReportDateLabels() {
  const d = projectConfig.reportDate;
  if (!d) return;
  const dayName = WBSEngine.getDayOfWeekText(d);
  const dayTag = document.getElementById("globalReportDayOfWeek");
  if (dayTag) {
    dayTag.innerText = `(${dayName})`;
    dayTag.className = `day-of-week-tag ${dayName === "토" ? "day-sat" : (dayName === "일" ? "day-sun" : "")}`;
  }
  const rEl = document.getElementById("globalReportDate");
  if (rEl && rEl.value !== d) rEl.value = d;
  // [Workgroup] 주차 (기준정보 > 기본정보 > 주차 표시 방식)
  const wk = WeekFmt.label(d);
  const wEl = document.getElementById("globalReportWeek");
  if (wEl) wEl.textContent = wk;
  document.querySelectorAll(".lbl-current-date").forEach(el => { el.innerText = `${d} (${dayName})${wk ? " · " + wk : ""}`; });
}

function syncGlobalDate(newDate) {
  WeekRegister.leave();   // 지난 주차 실적을 등록하던 중이면 끝냄 (고른 날짜가 새 기준일)
  setReportDate(newDate);
  SyncManager.saveSettingsQuiet();
  WeekRegister.notice();   // 등록하지 않은 주가 있으면 알림
}
// 기준일을 바꿔 다시 계산 (저장은 하지 않음)
function setReportDate(date) {
  projectConfig.reportDate = date;
  renderReportDateLabels();
  rebuildAll();
}

// 전체 재계산 + 전 화면 재렌더링 (변경 알림 포함)
function rebuildAll() {
  Partition.touch();   // 다시 계산하며 행을 고침 → 비교 글을 새로
  SubsysMeta.guard();   // 자료가 있는 서브시스템이 목록에서 빠졌으면 되돌림
  Who.toIds();   // 입력 · 붙여넣기 · 엑셀로 들어온 사람 이름 → 멤버 ID (이미 ID 면 그대로)
  WBSEngine.fillDelivPhases(deliverablesData);   // 산출물 단계 ↔ 표준 단계 (붙여넣기 · 엑셀 · 유형 바꾸기 뒤)
  const migrated = Migrate.project();   // 예전 자료 형식 변환 (core/migrate.js)
  MasterSyncEngine.syncAll(false, "rebuildAll");
  HomeScreenManager.render();
  if (document.getElementById("tab-defects")?.classList.contains("active")) DefectList.render();
  if (document.getElementById("tab-patch")?.classList.contains("active")) PatchList.render();
  if (document.getElementById("tab-meeting")?.classList.contains("active")) SimpleEnhancements.updateActionBadge();
  // 프로그램이 자료 형식을 바꾼 경우(사용자가 고친 것이 아님)는 묻지 않고 바로 기록
  if (migrated) setTimeout(() => SyncManager.saveMigrated(), 0);
}

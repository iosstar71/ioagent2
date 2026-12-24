// [Project Mgmt] 산출물 관리
var DelivList = {};
window.DelivList = DelivList;
DelivList.render = function () {
  const tbody = document.getElementById("delivTableBody");
  if (!tbody) return;

  const activeRounds = getActiveDeliverableRounds(), idx = new Map(deliverablesData.map((r, i) => [r, i]));
  const f = ListKit.apply("deliv", deliverablesData.filter(r => activeRounds.includes(r.round)));   // 필터 줄 · 상태 버튼 (LISTS.deliv)
  const items = f.rows.map(row => ({ row, idx: idx.get(row) }));
  // 행 그리기는 공통 목록 엔진(VList), 칸은 목록 정의 표의 열 정의(ListKit)
  ListKit.paintHead("deliv", document.getElementById("delivTable"));
  VList.render(tbody, items, { key: it => it.row._uid || it.idx, rowOf: it => it.row, row: ({ row, idx }) => ListKit.row("deliv", row, idx), after: () => RecordPanel.decorate("deliv") });
  if (typeof AttachManager !== "undefined") AttachManager.refreshSummary();  // 첨부파일 수 (서버 방식, 처음 한 번)
};

// ---- 목록 규칙 (공통 기능 ListKit 이 부름 — 열 · 칸 · 붙여넣기 · 패널은 목록 정의 표 LISTS.deliv) ----
Object.assign(DelivList, {
  chipOf(r) { return [r.status || "작성전", StatusChips._late(r.dueDate, r.status === "보완완료" || !!r.doneDate) ? "지연" : ""]; },
  get PHASES() { return WBSEngine.delivPhaseOptions(); },   // 표준 산출물과 같은 단계 목록 (한 곳)
  // 단계 · 서브시스템을 고치면 그 유형의 표준 단계로 다시 연결 (고른 이름이 기준)
  afterSet(r, k) { if (k === "phase" || k === "system") { delete r.phaseKey; WBSEngine.fillDelivPhases([r]); } },
  nextId() { return deliverablesData.reduce((m, d) => Math.max(m, parseInt(d.id, 10) || 0), 0) + 1; },
  // 엑셀에서 읽은 행: 차수는 「N차」로, Phase 가 없으면 차수에 맞춰
  fromExcel(r) {
    const n = (String(r.round || "1").match(/[1-9]/) || ["1"])[0];
    r.round = `${n}차`;
    if (!r.phase) r.phase = r.round === "2차" ? "구현단계" : "분석설계단계";
    if (!r.status) r.status = "작성전";
    return r;
  },
  newRow(o) {
    const v = k => ListKit.fv("deliv", k);
    const system = o.system || (v("system") !== "ALL" ? v("system") : (subsystemsMeta[0] ? subsystemsMeta[0].name : "PMO"));
    const round = o.round || (v("round") !== "ALL" ? v("round") : "1차");
    return Object.assign({ id: this.nextId(), round, system, phase: round === "2차" ? "구현단계" : "분석설계단계", name: I18N.t("신규 산출물"),
      dueDate: WBSEngine.getNextWorkingDay(projectConfig.reportDate, projectConfig.holidays, projectConfig.projectEndDate), doneDate: "", status: "작성전", owner: "", note: "" }, o);
  },
  cellAttach(row, idx) { return AttachManager.cellHtml(idx, row); },
  cellActions(row) { return `<button class="btn btn-danger btn-sm" data-click="ListKit.remove" data-click-args="${UiEvents.args("deliv", ListKit.rk(row))}">×</button>`; }
});
ListKit.registerPaste("deliv");

function openBulkDeliverableModal() {
  updateAllSubsystemFilterDropdowns();
  document.getElementById("bulkDeliverableModal").style.display = "flex";
}
function closeBulkDeliverableModal() {
  document.getElementById("bulkDeliverableModal").style.display = "none";
}

// [요건 7] 설정 탭의 표준산출물관리(standardDeliverablesMeta) 정보를 기반으로 서브시스템별·차수별 자동생성
function generateStandardDeliverables() {
  const targetSysVal = document.getElementById("bulkDelivTargetSystem") ? document.getElementById("bulkDelivTargetSystem").value : "ALL";
  const targetRoundVal = document.getElementById("bulkDelivTargetRound") ? document.getElementById("bulkDelivTargetRound").value : "ALL";

  const systems = targetSysVal === "ALL" ? getAllSubsystemNames() : [targetSysVal];
  let createdCount = 0;

  systems.forEach(sys => {
    const meta = subsystemsMeta.find(m => m.name === sys);
    const pmName = meta && meta.pm ? meta.pm : `${sys} 담당`;

    const activeRounds = getActiveDeliverableRounds();
    standardDeliverablesMeta.forEach(std => {
      const roundsToCreate = [];
      activeRounds.forEach((rLabel, rIdx) => {
        const flagKey = `round${rIdx + 1}`;
        if (std[flagKey] && (targetRoundVal === "ALL" || targetRoundVal === rLabel)) {
          roundsToCreate.push(rLabel);
        }
      });

      roundsToCreate.forEach(rnd => {
        const exists = deliverablesData.some(d => d.system === sys && d.name === std.name && d.round === rnd);
        if (!exists) {
          const validPDate = WBSEngine.getNextWorkingDay(
            std.defaultDate || projectConfig.reportDate,
            projectConfig.holidays,
            projectConfig.projectEndDate
          );
          deliverablesData.push({
            _uid: GridPaste.makeUid(), id: deliverablesData.length + 1,
            round: rnd,
            system: sys,
            phase: std.phase || (rnd === "2차" ? "구현단계" : "분석설계단계"),
            name: std.name,
            dueDate: validPDate,
            doneDate: "",
            status: "작성전",
            owner: pmName,
            note: std.note || `${rnd} 표준 산출물`
          });
          createdCount++;
        }
      });
    });
  });

  closeBulkDeliverableModal();
  DelivList.render();
  renderDashboard();
  renderPhaseMatrix();
  persistChanges();
  showToast(`설정 탭의 표준산출물 프로젝트 설정을 바탕으로 총 ${createdCount}건의 산출물이 자동 생성되었습니다.`);
}

// =============================================================================
// 차수별 산출물 제출 계획일 일괄 변경 (프로젝트 설정 > Phase 설정 > 단계별 표준 산출물) — PM · 관리자
// =============================================================================
var DelivBulkDate = {
  can() { return Permission.isManager(); },
  _targets() {
    const round = (document.getElementById("delivBulkRound") || {}).value, sys = (document.getElementById("delivBulkSys") || {}).value || "ALL";
    const skip = !!(document.getElementById("delivBulkSkipDone") || {}).checked;
    return (deliverablesData || []).filter(d => d.round === round && (sys === "ALL" || d.system === sys) && !(skip && (d.doneDate || d.status === "보완완료")));
  },
  render() {
    const box = document.getElementById("delivBulkBox"), r = document.getElementById("delivBulkRound"), sy = document.getElementById("delivBulkSys");
    if (!box || !r || !sy) return;
    box.hidden = !this.can();
    const keepR = r.value, keepS = sy.value;
    r.innerHTML = getActiveDeliverableRounds().map(x => `<option value="${escapeAttr(x)}">${escapeHtml(x)}</option>`).join("");
    sy.innerHTML = `<option value="ALL">전체 서브시스템</option>` + getAllSubsystemNames().map(x => `<option value="${escapeAttr(x)}">${escapeHtml(x)}</option>`).join("");
    if (keepR && r.querySelector(`option[value="${keepR}"]`)) r.value = keepR;
    if (keepS && Array.prototype.some.call(sy.options, o => o.value === keepS)) sy.value = keepS;
    this.info();
  },
  info() { const el = document.getElementById("delivBulkInfo"); if (el) el.textContent = I18N.tf("대상 {n}건", { n: this._targets().length }); },
  apply() {
    if (!this.can()) return showToast("⛔ 제출일 일괄 변경은 PM · 관리자만 할 수 있습니다.", "warning");
    const dEl = document.getElementById("delivBulkDate"), date = dEl ? dEl.value : "";
    if (!date) { if (dEl) UiForm.invalid(dEl, "날짜를 고르세요"); return showToast("⚠️ 새 제출 계획일을 고르세요.", "warning"); }
    const list = this._targets();
    if (!list.length) return showToast("ℹ️ 조건에 맞는 산출물이 없습니다.");
    const round = document.getElementById("delivBulkRound").value, sys = document.getElementById("delivBulkSys").value;
    openConfirmDialog(`${round} 산출물 ${list.length}건(${sys === "ALL" ? "전체 서브시스템" : sys})의 제출 계획일을 ${date} 로 바꿉니다. 계속하시겠습니까?`, () => {
      list.forEach(d => { d.dueDate = date; });
      if (typeof DelivList.render === "function") DelivList.render();
      if (typeof renderDashboard === "function") renderDashboard();
      persistChanges();
      this.info();
      showToast(`📅 ${round} 산출물 ${list.length}건의 제출 계획일을 ${date} 로 바꿨습니다. [저장]을 누르면 기록됩니다.`);
    });
  }
};
window.DelivBulkDate = DelivBulkDate;
document.addEventListener("change", e => { if (e.target && /^delivBulk(Round|Sys|SkipDone)$/.test(e.target.id || "")) DelivBulkDate.info(); });

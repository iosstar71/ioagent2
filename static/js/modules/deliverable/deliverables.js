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
  chipOf(r) { return [r.status || "작성전", StatusChips._late(r.dueDate, !Metrics.delivWaiting(r)) ? "지연" : ""]; },
  PHASES() { return WBSEngine.delivPhaseOptions(); },   // 표준 산출물과 같은 단계 목록 (한 곳)
  // 단계 · 서브시스템을 고치면 그 유형의 표준 단계로 다시 연결 (고른 이름이 기준)
  put(r, k, v) { r[k] = v; if (k === "phase" || k === "system") { delete r.phaseKey; WBSEngine.fillDelivPhases([r]); } },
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
  cellActions(row) { return ButtonStandard.del("ListKit.remove", UiEvents.args("deliv", ListKit.rk(row))); }
});
ListKit.registerPaste("deliv");

function openBulkDeliverableModal() {
  updateAllSubsystemFilterDropdowns(); updateDeliverableRoundDropdowns();
  // 처음 값: 맨 위 조회 범위 안의 고칠 수 있는 서브시스템이 하나면 그것, 아니면 전체 (만들 때 담당만)
  const w = Permission.writableSystems("deliverablesData"), sel = document.getElementById("bulkDelivTargetSystem");
  sel.value = w.length === 1 ? w[0] : Scope.list().length === 1 && w.includes(Scope.first()) ? Scope.first() : "ALL";
  document.getElementById("bulkDeliverableModal").style.display = "flex";
}
function closeBulkDeliverableModal() {
  document.getElementById("bulkDeliverableModal").style.display = "none";
}

// 표준 산출물(프로젝트 설정 > 산출물)을 서브시스템 · 차수별로 만들기 — 이미 있는 것은 건너뜀
function generateStandardDeliverables() {
  const targetSysVal = document.getElementById("bulkDelivTargetSystem").value, targetRoundVal = document.getElementById("bulkDelivTargetRound").value;
  const systems = (targetSysVal === "ALL" ? getAllSubsystemNames() : [targetSysVal]).filter(sys => Permission.canWriteSubsystem(sys));
  if (!systems.length) return showToast("🚫 담당 서브시스템의 산출물만 만들 수 있습니다.", "warning");
  let createdCount = 0;

  systems.forEach(sys => {
    const meta = subsystemsMeta.find(m => m.name === sys);
    const owner = (meta && meta.pm) || "";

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
            _uid: GridPaste.makeUid(), id: DelivList.nextId(),
            round: rnd,
            system: sys,
            phase: std.phase || (rnd === "2차" ? "구현단계" : "분석설계단계"),
            name: std.name,
            dueDate: validPDate,
            doneDate: "",
            status: "작성전",
            owner,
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
  showToast(createdCount ? I18N.tf("⚡ 표준 산출물 {n}건을 만들었습니다. [저장]을 눌러야 기록됩니다.", { n: createdCount }) : "ℹ️ 새로 만들 산출물이 없습니다 (표준 산출물이 비어 있거나 모두 있습니다).");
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
      DelivList.render();
      renderDashboard();
      persistChanges();
      this.info();
      showToast(`📅 ${round} 산출물 ${list.length}건의 제출 계획일을 ${date} 로 바꿨습니다. [저장]을 누르면 기록됩니다.`);
    }, { ok: "적용" });
  }
};
window.DelivBulkDate = DelivBulkDate;
document.addEventListener("change", e => { if (e.target && /^delivBulk(Round|Sys|SkipDone)$/.test(e.target.id || "")) DelivBulkDate.info(); });

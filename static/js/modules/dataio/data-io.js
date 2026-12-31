// =============================================================================
// 엑셀 내려받기 · 올리기 표준 (DataIO)
// -----------------------------------------------------------------------------
//  모든 업무 화면(WBS · 요구사항 · VOC · 결함 · 패치 · 외부 의존 · 산출물)의 머리줄 [⬇ 다운로드] [⬆ 업로드] 메뉴에 같은 방식으로 둠
//   - 내려받기: 그 화면의 [서브시스템 조회] 범위 그대로 (전체이면 전체), 파일 이름은 표준 규칙
//               {파일약칭}_{대상}_{범위}_{기준일}.xlsx  예) PRJ_WBS_W1_20270601.xlsx
//   - 올리기  : 같은 양식의 엑셀(.xlsx · .xls · .csv)을 그 화면의 조회 범위에 반영
//               서브시스템을 고른 상태 → 그 서브시스템 행만 교체 (다른 서브시스템은 그대로)
//               [전체]를 고른 상태 → 전체 교체 (관리자 · PM, 담당이 ALL 인 총괄리더)
//               스마트 병합과 같은 미리 보기 창에서 건수 · 범위를 확인하고, 복원 지점을 만든 뒤 반영
//   - 버튼 문구 · 색: 📥 엑셀 내려받기 / 📤 엑셀 올리기 (data-btn="excel-down" / "excel-up")
// =============================================================================
var DataIO = {
  // 화면마다 내려받기 · 올리기할 수 있는 자료 = 서브시스템 단위로 바꾸는 자료 종류 (datasets.js 의 io, group work)
  kind(kind) { const io = DataSets.io(kind); return io && io.group === "work" ? io : null; },
  ACCEPT: ".xlsx,.csv",

  // 그 화면의 서브시스템 조회 범위: 목록 정의의 필터 줄(ListKit) — 목록 정의가 없는 화면(WBS)은 io.scopeEl
  scope(kind) {
    const io = this.kind(kind), key = io && ListKit.byKind(kind);
    if (key && ListKit.filters(key).some(f => f.type === "system")) { const v = ListKit.fv(key, "system") || "ALL"; return v === "ALL" && Scope.list().length === 1 ? Scope.first() : v; }
    const el = io && io.scopeEl && document.getElementById(io.scopeEl), v = el && el.value ? el.value : "ALL";
    return v === "ALL" && Scope.list().length === 1 ? Scope.first() : v;   // 맨 위 범위가 하나면 그것
  },

  download(kind) {
    if (!this.kind(kind)) return;
    SmartMergeCenter.downloadItem(kind, "EXCEL", this.scope(kind));
  },

  pick(kind) {
    const d = this.kind(kind);
    if (!d || (kind === "wbs" && WeekView.closed())) return;
    const scope = this.scope(kind);
    if (scope === "ALL" && !SmartMergeCenter.canBulkWork()) {
      showToast(`🚫 [${d.label}] 전체 범위 업로드는 관리자 · PM(담당이 ALL 인 PL 포함)만 할 수 있습니다. [서브시스템 조회]에서 담당 서브시스템을 고른 뒤 올리세요.`);
      return;
    }
    if (scope !== "ALL" && Permission.canWriteSubsystem && !Permission.canWriteSubsystem(scope)) {
      showToast(`🚫 [${d.label}] ${scope} 서브시스템은 담당이 아니어서 올릴 수 없습니다.`);
      return;
    }
    let input = document.getElementById("dataIoFileInput");
    if (!input) {
      input = document.createElement("input");
      input.type = "file";
      input.id = "dataIoFileInput";
      input.accept = this.ACCEPT;
      input.style.display = "none";
      document.body.appendChild(input);
      input.addEventListener("change", () => {
        const f = input.files && input.files[0];
        const k = input.dataset.kind;
        input.value = "";
        if (f) this.upload(k, f);
      });
    }
    input.dataset.kind = kind;
    input.click();
  },

  // 스마트 병합과 같은 올리기 미리 보기 창 (파일 행 · 반영 · 제외 · 방법 → [반영] / [취소])
  async upload(kind, file) {
    const d = this.kind(kind);
    await MergeTable.previewFile(file, { keys: [kind], scope: this.scope(kind), title: `📤 ${d.label} 엑셀 업로드` });
  }
};
window.DataIO = DataIO;

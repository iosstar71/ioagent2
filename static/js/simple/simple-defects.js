// =============================================================================
// IOSTAR-PM Simple — 테스트 결함 관리 (DefectList)
//  - 독립 데이터셋 defectData 기반
//  - VOC와 동일한 고정 .filter-toolbar + 처리상태(대기/진행/완료/보류/삭제) + 표준 DataIO 엑셀 다운/업로드
//  - 항목: 결함ID · 서브시스템 · 테스트구분 · 제목 · 요청자 · 접수일자 · 완료 예정일 · 판정(6종) · 처리상태 · 조치내용
// =============================================================================
var DefectList = {
  STAGES: ["단위테스트", "통합테스트", "UAT(현업)", "시운전"],
  get JUDGES() { return Metrics.DEFECT_JUDGES; },
  STATUSES: ["진행전", "진행", "완료", "보류", "삭제"],

  _filter: { chip: "ALL", stage: "ALL", judge: "ALL", sort: "default", q: "" },
  _delegated: false,

  list() {
    if (typeof defectData === "undefined" || !Array.isArray(defectData)) return [];
    return defectData;
  },

  _getDefectStatus(v) {
    const raw = (v && v.status) || "";
    if (this.STATUSES.indexOf(raw) !== -1) return raw;
    if (raw === "완료" || raw === "요구반영" || raw === "요구 반영") return "완료";
    if (raw === "수정중" || raw === "재테스트" || raw === "진행중") return "진행";
    if (raw === "보류") return "보류";
    if (raw === "삭제") return "삭제";
    return "진행전";
  },

  _getJudge(v) {
    if (typeof Metrics !== "undefined" && typeof Metrics.defectJudgeOf === "function") return Metrics.defectJudgeOf(v);
    if (v && v.judge && this.JUDGES.indexOf(v.judge) !== -1) return v.judge;
    if (v && (v.severity === "Critical" || v.severity === "치명" || v.severity === "상" || v.severity === "긴급")) return "결함(심각)";
    if (v && (v.severity === "Major" || v.severity === "Minor" || v.severity === "높음" || v.severity === "보통" || v.severity === "중")) return "결함(일반)";
    return "미판정";
  },

  _canEdit(sys) {
    if (typeof Permission === "undefined" || !Permission.canEditAllSubsystems) return true;
    if (Permission.canEditAllSubsystems()) return true;
    if (typeof Permission.canWriteSubsystem === "function") return Permission.canWriteSubsystem(sys);
    const own = typeof Permission.ownSubsystem === "function" ? Permission.ownSubsystem() : "ALL";
    return !own || own === "ALL" || own === sys;
  },

  _afterChange() {
    if (typeof persistChanges === "function") persistChanges();
    if (typeof renderDashboard === "function") try { renderDashboard(); } catch (e) {}
    if (typeof renderPhaseMatrix === "function") try { renderPhaseMatrix(); } catch (e) {}
    DefectList.render();
  },

  _bindEvents() {
    if (DefectList._delegated) return;
    DefectList._delegated = true;
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-df-act]");
      if (btn) {
        const act = btn.getAttribute("data-df-act");
        const id = btn.getAttribute("data-df-uid") || btn.getAttribute("data-df-id") || "";
        const val = btn.getAttribute("data-df-val") || "";
        if (act === "export") DefectList.exportExcel();
        else if (act === "add") ListKit.add("defect");
        else if (act === "chip") { DefectList._filter.chip = val; DefectList.render(); }
        else if (act === "detail") {
          const idx = DefectList.list().findIndex(x => x && ((x._uid && x._uid === id) || x.id === id));
          if (idx !== -1 && typeof RecordPanel !== "undefined") RecordPanel.open("defect", idx);
        }
        else if (act === "patch" && typeof PatchList !== "undefined") PatchList.copyFromDefect(id);
        return;
      }
    });
    document.addEventListener("change", (e) => {
      const el = e.target;
      if (el.hasAttribute("data-df-filter")) {
        const k = el.getAttribute("data-df-filter");
        if (k !== "system") DefectList._filter[k] = el.value;
        DefectList.render();
      }
    });
    document.addEventListener("input", (e) => {
      const el = e.target;
      if (el.getAttribute("data-df-filter") === "q") {
        DefectList._filter.q = el.value;
        DefectList.render();
      }
    });
  },


  // ---- 목록 규칙 (공통 기능 ListKit 이 부름 — 열 · 칸 · 붙여넣기 · 패널은 목록 정의 표 LISTS.defect) ----
  editable(row) { return DefectList._canEdit(row.system); },
  defaultSystem() {
    const systems = getAllSubsystemNames().length ? getAllSubsystemNames() : ["공통"];
    const sel = (document.getElementById("defectSubsystemFilter") || {}).value;
    const own = !Permission.canEditAllSubsystems() ? Permission.firstOwnSubsystem() : (sel && sel !== "ALL" ? sel : systems[0]);
    return systems.indexOf(own) !== -1 ? own : systems[0];
  },
  nextId(item) { return buildNextEntityId("DEF", (item && item.system) || this.defaultSystem()); },
  newRow(o) {
    if (DefectList._filter.chip !== "ALL" && DefectList._filter.chip !== "진행전") DefectList._filter.chip = "ALL";
    const system = o.system || this.defaultSystem(), today = DayUtil.rep();
    return Object.assign({ id: this.nextId({ system }), system, testStage: "통합테스트", judge: "미판정", status: "진행전",
      title: "", detail: "", requester: "", cause: "", action: "", regDate: today, dueDate: today, doneDate: "" }, o);
  },
  // 고칠 때 규칙: 서브시스템 → ID 접두 다시 매김, 완료 → 완료일 (기준일)
  set(item, field, val) {
    if (!DefectList._canEdit(item.system)) return;
    item[field] = val;
    if (field === "system") IdRules.renumberOnSystemChange("def", item, val);
    if (field === "status") item.doneDate = val === "완료" ? (item.doneDate || DayUtil.rep()) : "";
    DefectList._afterChange();
  },
  cellActions(v) {
    const dis = DefectList._canEdit(v.system) ? "" : " disabled";
    return `<div class="lt-act-pair"><button type="button" class="btn btn-sm patch-copy-btn" data-df-act="patch" data-df-id="${escapeAttr(v.id)}" data-df-uid="${escapeAttr(v._uid || "")}" title="패치 목록으로 복사">🚀</button>`
      + `<button type="button" class="btn btn-danger btn-sm"${dis} data-click="ListKit.remove" data-click-args="${UiEvents.args("defect", ListKit.rk(v))}" title="삭제">×</button></div>`;
  },

  render() {
    DefectList._bindEvents();
    const tbody = document.getElementById("defectTableBody");
    if (!tbody) return;

    const all = (typeof GridPaste !== "undefined" ? GridPaste.ensureUids(DefectList.list()) : DefectList.list());
    const rawSys = (typeof getAllSubsystemNames === "function" ? getAllSubsystemNames() : []);
    const systems = (Array.isArray(rawSys) && rawSys.length) ? rawSys : ["공통"];

    const dEl = document.getElementById("defectDomainFilter");
    const sEl = document.getElementById("defectSubsystemFilter");
    const stEl = document.getElementById("defectStageFilter");
    const jEl = document.getElementById("defectJudgeFilter");
    const soEl = document.getElementById("defectSortFilter");
    const qEl = document.getElementById("defectSearchInput");

    const fDomain = (dEl && dEl.value) || "ALL";
    const fSystem = (sEl && sEl.value) || "ALL";
    const fStage = (stEl && stEl.value) || DefectList._filter.stage || "ALL";
    const fJudge = (jEl && jEl.value) || DefectList._filter.judge || "ALL";
    const fSort = (soEl && soEl.value) || DefectList._filter.sort || "default";
    const fQ = (qEl ? qEl.value : DefectList._filter.q || "").trim().toLowerCase();
    const fChip = DefectList._filter.chip || "ALL";

    const domOf = sys => (typeof WBSEngine !== "undefined" && WBSEngine.getSubsystemDomain) ? WBSEngine.getSubsystemDomain(sys) : "";
    const scoped = all.filter(v => {
      if (!v) return false;
      if (fDomain !== "ALL" && domOf(v.system) !== fDomain) return false;
      if (fSystem !== "ALL" && (v.system || "") !== fSystem) return false;
      if (fStage !== "ALL" && (v.testStage || "통합테스트") !== fStage) return false;
      if (fJudge !== "ALL" && DefectList._getJudge(v) !== fJudge) return false;
      if (fQ) {
        const hay = `${v.id || ""} ${v.title || ""} ${v.detail || ""} ${v.requester || ""} ${v.cause || ""} ${v.action || ""}`.toLowerCase();
        if (hay.indexOf(fQ) === -1) return false;
      }
      return true;
    });

    const activeScoped = scoped.filter(v => DefectList._getDefectStatus(v) !== "삭제");
    const total = activeScoped.length;
    const waitCnt = activeScoped.filter(v => DefectList._getDefectStatus(v) === "진행전").length;
    const ingCnt = activeScoped.filter(v => DefectList._getDefectStatus(v) === "진행").length;
    const doneCnt = activeScoped.filter(v => DefectList._getDefectStatus(v) === "완료").length;
    const holdCnt = activeScoped.filter(v => DefectList._getDefectStatus(v) === "보류").length;
    const rate = total > 0 ? Math.round((doneCnt / total) * 100) : 0;

    const chipCls = (k, extra) => `neo-chip${extra ? " " + extra : ""}${fChip === k ? " active" : ""}`;
    const chipsEl = document.getElementById("defectStatusChips");
    if (chipsEl) {
      chipsEl.innerHTML = `
        <button type="button" class="${chipCls("ALL")}" data-df-act="chip" data-df-val="ALL">전체 <b>${total}</b></button>
        <button type="button" class="${chipCls("대기", waitCnt > 0 ? "bad" : "")}" data-df-act="chip" data-df-val="진행전">진행전 <b>${waitCnt}</b></button>
        <button type="button" class="${chipCls("진행")}" data-df-act="chip" data-df-val="진행">진행 <b>${ingCnt}</b></button>
        <button type="button" class="${chipCls("완료")}" data-df-act="chip" data-df-val="완료">완료 <b>${doneCnt}</b></button>
        <button type="button" class="${chipCls("보류")}" data-df-act="chip" data-df-val="보류">보류 <b>${holdCnt}</b></button>
      `;
    }
    const sumEl = document.getElementById("defectListSummary");
    if (sumEl) {
      sumEl.textContent = `전체 ${total}건 · 미결 ${total - doneCnt}건 · 조치율 ${rate}%`;
    }

    const filtered = scoped.filter(v => {
      const dst = DefectList._getDefectStatus(v);
      if (fChip === "ALL") return dst !== "삭제";
      return dst === fChip;
    });
    if (fSort === "judge") {
      const rank = { "결함(심각)": 0, "결함(일반)": 1, "미판정": 2, "결함 아님": 3 };
      filtered.sort((a, b) => (rank[DefectList._getJudge(a)] ?? 9) - (rank[DefectList._getJudge(b)] ?? 9));
    } else if (fSort === "due") {
      filtered.sort((a, b) => String(a.dueDate || "9999").localeCompare(String(b.dueDate || "9999")));
    }

    ListKit.paintHead("defect", document.getElementById("defectTable"));
    // 행 그리기는 공통 목록 엔진(VList), 칸은 목록 정의 표의 열 정의(ListKit)
    const rowHtml = v => ListKit.row("defect", v, all.indexOf(v), DefectList._getJudge(v) === "미판정" ? ' class="voc-undecided"' : "");
    VList.render(tbody, filtered, {
      key: v => v.id, row: rowHtml,
      empty: `<tr><td colspan="${ListKit.cols("defect", "table").length}" class="u-tc u-c-muted u-p-24">등록된 테스트 결함이 없습니다. 상단의 [+ 결함 등록] 버튼을 눌러 추가하세요.</td></tr>`,
      after: () => {
        RecordPanel.decorate("defect");
        if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("defectTable", ListKit.cols("defect", "table").length, "title", "+ 새 결함 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)");
        ColResize.apply(document.getElementById("defectTable"));
        I18N.translateTree(tbody);
      }
    });
  },

  // 엑셀 내려받기 · 올리기는 표준(DataIO — 조회 범위 · 파일 이름 · 올리기 미리 보기)
  exportExcel() { DataIO.download("defects");
  }
};
window.DefectList = DefectList;
DefectList._bindEvents();

// 테스트 결함 엑셀 영역 붙여넣기 — 열은 목록 정의 표(LISTS.defect.cols)
ListKit.registerPaste("defect");

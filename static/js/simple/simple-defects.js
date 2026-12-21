// =============================================================================
// IOSTAR-PM Simple — 테스트 결함 관리 (SimpleDefects)
//  - 독립 데이터셋 defectData 기반
//  - VOC와 동일한 고정 .filter-toolbar + 처리상태(대기/진행/완료/보류/삭제) + 표준 DataIO 엑셀 다운/업로드
//  - 항목: 결함ID · 서브시스템 · 테스트구분 · 제목 · 요청자 · 접수일자 · 목표완료일 · 판정(6종) · 처리상태 · 조치내용
// =============================================================================
var SimpleDefects = {
  STAGES: ["단위테스트", "통합테스트", "UAT(현업)", "시운전"],
  JUDGES: ["미판정", "결함(심각)", "결함(일반)", "개선요청", "설명종결", "이슈"],
  STATUSES: ["진행전", "진행", "완료", "보류", "삭제"],

  _filter: { chip: "ALL", stage: "ALL", judge: "ALL", sort: "default", q: "" },
  _delegated: false,

  list() {
    if (typeof defectData === "undefined" || !Array.isArray(defectData)) return [];
    return defectData;
  },

  _getDefectStatus(v) {
    const raw = (v && (v.defectStatus || v.status)) || "";
    if (this.STATUSES.indexOf(raw) !== -1) return raw;
    if (raw === "완료" || raw === "요구반영" || raw === "요구 반영") return "완료";
    if (raw === "수정중" || raw === "재테스트" || raw === "진행중") return "진행";
    if (raw === "보류") return "보류";
    if (raw === "삭제") return "삭제";
    return "진행전";
  },

  _getJudge(v) {
    if (typeof Metrics !== "undefined" && typeof Metrics.defectJudgeOf === "function") return Metrics.defectJudgeOf(v);
    if (v && v.defectJudge && this.JUDGES.indexOf(v.defectJudge) !== -1) return v.defectJudge;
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
    SimpleDefects.render();
  },

  _bindEvents() {
    if (SimpleDefects._delegated) return;
    SimpleDefects._delegated = true;
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-df-act]");
      if (btn) {
        const act = btn.getAttribute("data-df-act");
        const id = btn.getAttribute("data-df-uid") || btn.getAttribute("data-df-id") || "";
        const val = btn.getAttribute("data-df-val") || "";
        if (act === "export") SimpleDefects.exportExcel();
        else if (act === "add") SimpleDefects.addRowAndOpenPanel();
        else if (act === "chip") { SimpleDefects._filter.chip = val; SimpleDefects.render(); }
        else if (act === "detail") {
          const idx = SimpleDefects.list().findIndex(x => x && ((x._uid && x._uid === id) || x.id === id));
          if (idx !== -1 && typeof RecordPanel !== "undefined") RecordPanel.open("defect", idx);
        }
        else if (act === "del") SimpleDefects.remove(id);
      else if (act === "patch" && typeof SimplePatch !== "undefined") SimplePatch.copyFromDefect(id);
        return;
      }
    });
    document.addEventListener("change", (e) => {
      const el = e.target;
      if (el.hasAttribute("data-df-filter")) {
        const k = el.getAttribute("data-df-filter");
        if (k !== "system") SimpleDefects._filter[k] = el.value;
        SimpleDefects.render();
      } else if (el.hasAttribute("data-df-inline")) {
        const id = el.getAttribute("data-df-uid") || el.getAttribute("data-df-id");
        const field = el.getAttribute("data-df-inline");
        SimpleDefects.updateField(id, field, el.value);
      }
    });
    document.addEventListener("input", (e) => {
      const el = e.target;
      if (el.getAttribute("data-df-filter") === "q") {
        SimpleDefects._filter.q = el.value;
        SimpleDefects.render();
      }
    });
  },

  _find(key) {
    const list = SimpleDefects.list();
    return list.find(v => v && v._uid && v._uid === key) || list.find(v => v && v.id === key);
  },

  updateField(id, field, val) {
    const item = SimpleDefects._find(id);
    if (!item || !SimpleDefects._canEdit(item.system)) return;
    item[field] = val;
    if (field === "system" && typeof IdRules !== "undefined" && IdRules.renumberOnSystemChange) IdRules.renumberOnSystemChange("def", item, val);
    if (field === "defectStatus") {
      item.status = val;
      if (val === "완료" && !item.closedDate) {
        item.closedDate = (typeof getGlobalReportDate === "function" ? getGlobalReportDate() : DayUtil.today());
      } else if (val !== "완료") {
        item.closedDate = "";
      }
    }
    if (field === "defectJudge") item.vocType = val;
    if (field === "testStage") item.stage = val;
    if (field === "regDate") item.reqDate = val;
    if (field === "dueDate") item.targetDate = val;
    if (field === "reproSteps") item.desc = val;
    SimpleDefects._afterChange();
  },

  addRowAndOpenPanel() {
    if (typeof defectData === "undefined" || !Array.isArray(defectData)) window.defectData = [];
    const rawSys = (typeof getAllSubsystemNames === "function" ? getAllSubsystemNames() : []);
    const systems = (Array.isArray(rawSys) && rawSys.length) ? rawSys : ["공통"];
    const curSysEl = document.getElementById("defectSubsystemFilter");
    const selSys = (curSysEl && curSysEl.value && curSysEl.value !== "ALL") ? curSysEl.value : "";
    const ownSys = (typeof Permission !== "undefined" && Permission.firstOwnSubsystem && !Permission.canEditAllSubsystems()) ? Permission.firstOwnSubsystem() : (selSys || systems[0]);
    const defSys = (systems.indexOf(ownSys) !== -1) ? ownSys : systems[0];
    if (SimpleDefects._filter.chip !== "ALL" && SimpleDefects._filter.chip !== "진행전") SimpleDefects._filter.chip = "ALL";
    const today = (typeof getGlobalReportDate === "function" ? getGlobalReportDate() : DayUtil.today());
    let newId = "";
    if (typeof buildNextEntityId === "function") {
      try { newId = buildNextEntityId("DEF", defSys); } catch (e) {}
    }
    if (!newId) {
      const maxNum = defectData.reduce((mx, d) => { const m = d && String(d.id || "").match(/(\d+)$/); return m ? Math.max(mx, parseInt(m[1], 10)) : mx; }, 0);
      newId = `DEF-${String(maxNum + 1).padStart(2, "0")}`;
    }

    defectData.push({
      id: newId,
      system: defSys,
      category: "버그",
      isDefect: true,
      stage: "통합테스트",
      testStage: "통합테스트",
      defectJudge: "미판정",
      vocType: "미판정",
      defectStatus: "진행전",
      status: "진행전",
      title: "",
      detail: "",
      requester: "",
      reproSteps: "",
      desc: "",
      reqDate: today,
      regDate: today,
      dueDate: today,
      targetDate: today,
      closedDate: ""
    });
    const newIdx = defectData.length - 1;
    SimpleDefects._afterChange();
    if (typeof RecordPanel !== "undefined") RecordPanel.open("defect", newIdx);
    if (typeof showToast === "function") showToast(`신규 결함 [${newId}]이 추가되었습니다. 오른쪽 상세 패널에서 내용을 입력하세요.`);
  },

  remove(id) {
    const idx = SimpleDefects.list().findIndex(v => v && v.id === id);
    if (idx === -1) return;
    if (!SimpleDefects._canEdit(defectData[idx].system) || !Permission.canDeleteRow("defectData", defectData[idx])) return;
    defectData.splice(idx, 1);
    SimpleDefects._afterChange();
    if (typeof showToast === "function") showToast(`결함 [${id}]을(를) 삭제했습니다.`);
  },

  render() {
    SimpleDefects._bindEvents();
    const tbody = document.getElementById("defectTableBody");
    if (!tbody) return;

    const all = (typeof GridPaste !== "undefined" ? GridPaste.ensureUids(SimpleDefects.list()) : SimpleDefects.list());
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
    const fStage = (stEl && stEl.value) || SimpleDefects._filter.stage || "ALL";
    const fJudge = (jEl && jEl.value) || SimpleDefects._filter.judge || "ALL";
    const fSort = (soEl && soEl.value) || SimpleDefects._filter.sort || "default";
    const fQ = (qEl ? qEl.value : SimpleDefects._filter.q || "").trim().toLowerCase();
    const fChip = SimpleDefects._filter.chip || "ALL";

    const domOf = sys => (typeof WBSEngine !== "undefined" && WBSEngine.getSubsystemDomain) ? WBSEngine.getSubsystemDomain(sys) : "";
    const scoped = all.filter(v => {
      if (!v) return false;
      if (fDomain !== "ALL" && domOf(v.system) !== fDomain) return false;
      if (fSystem !== "ALL" && (v.system || "") !== fSystem) return false;
      if (fStage !== "ALL" && (v.testStage || v.stage || "통합테스트") !== fStage) return false;
      if (fJudge !== "ALL" && SimpleDefects._getJudge(v) !== fJudge) return false;
      if (fQ) {
        const hay = `${v.id || ""} ${v.title || ""} ${v.detail || ""} ${v.requester || ""} ${v.reproSteps || ""} ${v.desc || ""}`.toLowerCase();
        if (hay.indexOf(fQ) === -1) return false;
      }
      return true;
    });

    const activeScoped = scoped.filter(v => SimpleDefects._getDefectStatus(v) !== "삭제");
    const total = activeScoped.length;
    const waitCnt = activeScoped.filter(v => SimpleDefects._getDefectStatus(v) === "진행전").length;
    const ingCnt = activeScoped.filter(v => SimpleDefects._getDefectStatus(v) === "진행").length;
    const doneCnt = activeScoped.filter(v => SimpleDefects._getDefectStatus(v) === "완료").length;
    const holdCnt = activeScoped.filter(v => SimpleDefects._getDefectStatus(v) === "보류").length;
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
      const dst = SimpleDefects._getDefectStatus(v);
      if (fChip === "ALL") return dst !== "삭제";
      return dst === fChip;
    });
    if (fSort === "judge") {
      const rank = { "결함(심각)": 0, "결함(일반)": 1, "미판정": 2, "이슈": 3, "개선요청": 4, "설명종결": 5 };
      filtered.sort((a, b) => (rank[SimpleDefects._getJudge(a)] ?? 9) - (rank[SimpleDefects._getJudge(b)] ?? 9));
    } else if (fSort === "due") {
      filtered.sort((a, b) => String(a.dueDate || a.targetDate || "9999").localeCompare(String(b.dueDate || b.targetDate || "9999")));
    }

    const esc = s => typeof escapeHtml === "function" ? escapeHtml(String(s == null ? "" : s)) : String(s == null ? "" : s).replace(/[&<>"']/g, m => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
    const dayTag = (dVal) => {
      const day = (typeof WBSEngine !== "undefined" && WBSEngine.getDayOfWeekText) ? WBSEngine.getDayOfWeekText(dVal) : "";
      return `<span class="day-of-week-tag ${day === "토" ? "day-sat" : (day === "일" ? "day-sun" : "")}">${day ? `(${day})` : ""}</span>`;
    };
    const stTagMap = { "진행전": "tag-ready", "대기": "tag-ready", "진행": "tag-progress", "완료": "tag-completed", "보류": "tag-hold", "삭제": "tag-del" };

    tbody.innerHTML = filtered.length === 0
      ? `<tr><td colspan="12" class="u-tc u-c-muted" style="padding:28px;">등록된 테스트 결함이 없습니다. 상단의 [+ 결함 등록] 버튼을 눌러 추가하세요.</td></tr>`
      : filtered.map((v) => {
          const judge = SimpleDefects._getJudge(v);
          const dst = SimpleDefects._getDefectStatus(v);
          const stage = v.testStage || v.stage || "통합테스트";
          const canE = SimpleDefects._canEdit(v.system);
          const dis = canE ? "" : "disabled";
          const note = v.reproSteps || v.desc || "";
          const realIdx = all.indexOf(v);
          const regVal = v.regDate || v.reqDate || "";
          const dueVal = v.dueDate || v.targetDate || "";
          const stTagCls = stTagMap[dst] || "tag-ready";
          const jColor = judge === "결함(심각)" ? "var(--danger)" : (judge === "결함(일반)" || judge === "미판정" ? "var(--warning)" : "var(--text-sub)");
          return `<tr data-rec-idx="${realIdx}"${judge === "미판정" ? ' class="voc-undecided"' : ""}>
            <td class="lt-c-id"><input type="text" class="u-w100 u-bold" ${dis} data-df-inline="id" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}" value="${esc(v.id || "")}"></td>
            <td class="lt-c-sys">
              <select class="u-w100" ${dis} data-df-inline="system" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}">
                ${systems.map(s => `<option value="${esc(s)}"${(v.system || "") === s ? " selected" : ""}>${esc(s)}</option>`).join("")}
              </select>
            </td>
            <td class="lt-c-stage">
              <select class="u-w100" ${dis} data-df-inline="testStage" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}">
                ${SimpleDefects.STAGES.map(s => `<option value="${esc(s)}"${stage === s ? " selected" : ""}>${esc(s)}</option>`).join("")}
              </select>
            </td>
            <td class="lt-c-title">
              <input type="text" class="u-w100" ${dis} data-df-inline="title" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}" value="${esc(v.title || "")}" placeholder="결함 제목 입력">
            </td>
            <td class="lt-c-detail">
              <input type="text" class="u-w100" ${dis} data-df-inline="detail" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}" value="${esc(v.detail || "")}" placeholder="상세 내역 입력">
            </td>
            <td class="lt-c-who">
              <input type="text" class="u-w100" ${dis} data-df-inline="requester" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}" value="${esc(v.requester || "")}" placeholder="요청자">
            </td>
            <td class="lt-c-date">
              <div class="date-input-wrap">
                <input type="date" ${dis} data-df-inline="regDate" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}" value="${esc(regVal)}">
                ${dayTag(regVal)}
              </div>
            </td>
            <td class="lt-c-date">
              <div class="date-input-wrap">
                <input type="date" ${dis} data-df-inline="dueDate" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}" value="${esc(dueVal)}">
                ${dayTag(dueVal)}
              </div>
            </td>
            <td class="lt-c-judge">
              <select class="u-w100" ${dis} data-df-inline="defectJudge" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}" style="font-weight:700;color:${jColor};">
                ${SimpleDefects.JUDGES.map(j => `<option value="${esc(j)}"${judge === j ? " selected" : ""}>${esc(j)}</option>`).join("")}
              </select>
            </td>
            <td class="lt-c-status">
              <select class="u-w100 status-tag ${stTagCls}" ${dis} data-df-inline="defectStatus" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}">
                ${(v.defectStatus && SimpleDefects.STATUSES.indexOf(v.defectStatus) === -1 && ["대기","착수전","신규","접수","미처리","대기중","미조치","등록","오픈","진행중","수정중","재테스트","요구반영","요구 반영","OPEN","NEW"].indexOf(v.defectStatus) === -1) ? `<option value="${esc(v.defectStatus)}" selected>${esc(v.defectStatus)}</option>` : ""}
                ${SimpleDefects.STATUSES.map(s => `<option value="${s}"${dst === s && !(v.defectStatus && SimpleDefects.STATUSES.indexOf(v.defectStatus) === -1 && ["대기","착수전","신규","접수","미처리","대기중","미조치","등록","오픈","진행중","수정중","재테스트","요구반영","요구 반영","OPEN","NEW"].indexOf(v.defectStatus) === -1) ? " selected" : ""}>${s}</option>`).join("")}
              </select>
            </td>
            <td class="lt-c-action">
              <input type="text" class="u-w100" ${dis} data-df-inline="reproSteps" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}" value="${esc(note)}" placeholder="원인 및 조치 내용">
            </td>
            <td class="lt-c-del u-tc" style="white-space:nowrap;">
              <div class="lt-act-pair"><button type="button" class="btn btn-sm patch-copy-btn" data-df-act="patch" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}" title="패치 목록으로 복사">🚀</button><button type="button" class="btn btn-danger btn-sm" ${dis} data-df-act="del" data-df-id="${esc(v.id)}" data-df-uid="${esc(v._uid || "")}" title="삭제">×</button></div>
            </td>
          </tr>`;
        }).join("");

    if (typeof RecordPanel !== "undefined" && RecordPanel.decorate) RecordPanel.decorate("defect");
    if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("defectTable", 12, "title", "+ 새 결함 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)");
    if (typeof ColResize !== "undefined") { const dt = document.getElementById("defectTable"); if (dt) ColResize.apply(dt); }
    if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(tbody);
  },

  exportExcel() {
    if (typeof DataIO !== "undefined" && typeof DataIO.download === "function" && DataIO.KINDS?.defects) {
      DataIO.download("defects");
      return;
    }
    if (typeof ExcelSync === "undefined" || typeof ExcelSync._buildXlsxBlob !== "function") {
      if (typeof showToast === "function") showToast("엑셀 출력 엔진을 찾을 수 없습니다.", "error");
      return;
    }
    const rows = SimpleDefects.list();
    const today = (typeof getGlobalReportDate === "function" ? getGlobalReportDate() : DayUtil.today()).replace(/-/g, "");
    const san = v => typeof ExcelSync.sanitizeFormulaInjection === "function" ? ExcelSync.sanitizeFormulaInjection(v) : String(v == null ? "" : v);
    const header = ["결함ID", "서브시스템", "테스트구분", "결함제목", "상세 내역", "요청자", "접수일자", "목표완료일", "판정", "처리상태", "원인/조치내용"];
    const sheetRows = [{ cells: header, styleId: 1, height: 24 }];
    rows.forEach(v => {
      sheetRows.push({
        cells: [san(v.id || ""), san(v.system || ""), san(v.testStage || "통합테스트"), san(v.title || ""), san(v.detail || ""), san(v.requester || ""), san(v.regDate || v.reqDate || ""), san(v.dueDate || v.targetDate || ""), san(SimpleDefects._getJudge(v)), san(SimpleDefects._getDefectStatus(v)), san(v.reproSteps || v.desc || "")],
        styleId: 2, height: 20
      });
    });
    const blob = ExcelSync._buildXlsxBlob([{ name: "테스트결함현황", colWidths: [14, 14, 14, 34, 34, 12, 14, 14, 14, 12, 36], rows: sheetRows }]);
    const fname = typeof ExcelSync.reportName === "function" ? ExcelSync.reportName("테스트결함", [], "xlsx") : `테스트결함현황_${today}.xlsx`;
    if (typeof ExcelSync._triggerDownload === "function") ExcelSync._triggerDownload(blob, fname);
    if (typeof showToast === "function") showToast(`테스트 결함 현황 엑셀(${fname})을 다운로드했습니다.`);
  }
};
window.SimpleDefects = SimpleDefects;
SimpleDefects._bindEvents();

// 테스트 결함(defectTable) 엑셀 영역 복사/붙여넣기 연동 (엑셀 다운로드 양식 1:1 일치)
(function registerDefectPaste() {
  if (typeof GridPaste === "undefined") return;
  const sysDef = () => (typeof getManagedSubsystems === "function" && getManagedSubsystems()[0]) || (typeof subsystemsMeta !== "undefined" && subsystemsMeta[0] ? subsystemsMeta[0].name : "공통");
  GridPaste.register("defectTable", {
    cols: [
      { key: "id", label: "ID", aliases: ["결함ID", "ID"] },
      { key: "system", label: "서브시스템", aliases: ["파트", "시스템"] },
      { key: "testStage", label: "테스트 구분", aliases: ["테스트구분", "단계", "구분"], type: "enum", options: SimpleDefects.STAGES, defaultVal: "통합테스트" },
      { key: "title", label: "결함 제목", aliases: ["결함제목", "제목", "내용"] },
      { key: "detail", label: "상세 내역", aliases: ["상세내역", "상세설명", "상세", "detail"] },
      { key: "requester", label: "요청자" },
      { key: "regDate", label: "접수일", aliases: ["접수일"], type: "date" },
      { key: "dueDate", label: "완료목표일", aliases: ["목표일"], type: "date" },
      { key: "defectJudge", label: "판정", type: "enum", options: SimpleDefects.JUDGES, defaultVal: "결함(일반)" },
      { key: "defectStatus", label: "진행 상태", aliases: ["처리상태", "상태"], type: "enum", options: SimpleDefects.STATUSES, defaultVal: "진행전" },
      { key: "reproSteps", label: "원인 및 조치 내용", aliases: ["원인/조치내용", "조치내용", "원인", "재현절차", "비고"] },
      { key: "closedDate", label: "완료일", aliases: ["종료일", "완료일"], type: "date" }
    ],
    getList: () => SimpleDefects.list(),
    getCell: (item, key) => {
      if (!item) return "";
      if (key === "defectStatus") {
        const raw = String(item.defectStatus || "").trim();
        if (!raw || SimpleDefects.STATUSES.includes(raw) || ["착수전","신규","접수","미처리","대기중","미조치","등록","오픈","진행중","수정중","재테스트","요구반영","요구 반영","OPEN","NEW","WAIT","READY"].includes(raw.toUpperCase()) || ["대기","착수전","신규","접수","미처리","대기중","미조치","등록","오픈","진행중","수정중","재테스트","요구반영","요구 반영"].includes(raw)) {
          return SimpleDefects._getDefectStatus(item);
        }
        return raw;
      }
      if (key === "defectJudge") return (item.defectJudge !== undefined && item.defectJudge !== "") ? item.defectJudge : SimpleDefects._getJudge(item);
      if (key === "testStage") return item.testStage || item.stage || "통합테스트";
      return item[key];
    },
    restoreList: snap => { defectData = snap; },
    nextId: item => (typeof buildNextEntityId === "function" ? buildNextEntityId("DEF", (item && item.system) || sysDef()) : ("DEF-" + String(SimpleDefects.list().length + 1).padStart(3, "0"))),
    newRow: () => {
      const sys = sysDef();
      const today = (typeof projectConfig !== "undefined" && projectConfig.reportDate) ? projectConfig.reportDate : DayUtil.today();
      const next = (typeof buildNextEntityId === "function") ? buildNextEntityId("DEF", sys) : ("DEF-" + String(SimpleDefects.list().length + 1).padStart(3, "0"));
      const r = { id: next, system: sys, testStage: "통합테스트", title: "", detail: "", requester: "", regDate: today, dueDate: "", defectJudge: "결함(일반)", defectStatus: "진행전", reproSteps: "", closedDate: "" };
      SimpleDefects.list().push(r);
      return r;
    },
    onDone: () => { if (typeof SimpleDefects !== "undefined") SimpleDefects.render(); if (typeof SimpleDashboardV2 !== "undefined") SimpleDashboardV2.renderOps(); }
  });
})();

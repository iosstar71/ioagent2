// =============================================================================
// Action Item (MeetingManager 의 일부) — 현황표 · 입력 창 · 상태 바꾸기
// modules/meeting/meeting-manager.js 다음에 불러옴
// =============================================================================
Object.assign(MeetingManager, {


  // =========================================================================
  // 3. Action Item 현황 (통합 트래커 & 필터)
  // =========================================================================
  getAllActionItems() {
    const list = [];
    (meetingsData || []).forEach(m => {
      (m.actionItems || []).forEach(act => {
        list.push({
          ...act,
          meetingTitle: m.title,
          meetingDate: m.date,
          meetingSystem: m.system,
          meetingHost: m.host
        });
      });
    });
    return list;
  },


  renderActionItemsTracker() {
    const allActions = this.getAllActionItems();
    const repDate = (typeof projectConfig !== "undefined" && projectConfig.reportDate) || "2027-06-01";

    // 1) Calculate KPIs
    const totalCount = allActions.filter(a => a.status !== "삭제").length;
    const progCount = allActions.filter(a => a.status === "진행중").length;
    const doneCount = allActions.filter(a => a.status === "완료").length;
    const rate = Metrics.pct(doneCount, totalCount);
    const delayedCount = allActions.filter(a => a.status === "진행중" && a.targetDate && a.targetDate < repDate).length;

    // Update KPI UI
    const elTot = document.getElementById("aiKpiTotal");
    const elProg = document.getElementById("aiKpiProg");
    const elDone = document.getElementById("aiKpiDone");
    const elRate = document.getElementById("aiKpiRate");
    const elDelay = document.getElementById("aiKpiDelay");

    if (elTot) elTot.textContent = `${totalCount}건`;
    if (elProg) elProg.textContent = `${progCount}건`;
    if (elDone) elDone.textContent = `${doneCount}건`;
    if (elRate) elRate.textContent = `${rate}%`;
    if (elDelay) elDelay.textContent = `${delayedCount}건`;

    // 2) Populate Assignee filter options dynamically (매 렌더 시 최신 담당자 반영 + 선택값 유지)
    const assFilter = document.getElementById("aiFilterAssignee");
    if (assFilter) {
      const prevAss = assFilter.value || "ALL";
      const assignees = Array.from(new Set(allActions.map(a => a.assignee).filter(Boolean))).sort();
      assFilter.innerHTML = `<option value="ALL">전체 담당자</option>` +
        assignees.map(name => `<option value="${escapeAttr(name)}"${name === prevAss ? " selected" : ""}>${escapeHtml(name)}</option>`).join("");
      if (prevAss !== "ALL" && !assignees.includes(prevAss)) assFilter.value = "ALL";
    }

    // 3) Filter logic
    const selSys = (document.getElementById("aiFilterSubsystem") && document.getElementById("aiFilterSubsystem").value) || "ALL";
    const selStatus = (document.getElementById("aiFilterStatus") && document.getElementById("aiFilterStatus").value) || "ALL";
    const selAss = (document.getElementById("aiFilterAssignee") && document.getElementById("aiFilterAssignee").value) || "ALL";
    const searchWord = ((document.getElementById("aiSearchInput") && document.getElementById("aiSearchInput").value) || "").trim().toLowerCase();

    // 상태 칩: 서브시스템·담당자·검색 조건 범위의 상태별 건수
    if (typeof StatusChips !== "undefined") {
      StatusChips.render("ai", allActions.filter(a => a.status !== "삭제" && (selSys === "ALL" || (a.system || a.meetingSystem) === selSys) && (selAss === "ALL" || a.assignee === selAss) &&
        (!searchWord || `${a.id} ${a.title} ${a.content || ""} ${a.requester || ""} ${a.assignee || ""} ${a.meetingTitle || ""}`.toLowerCase().includes(searchWord))));
    }
    const filtered = allActions.filter(a => {
      if (a.status === "삭제") return false;
      if (selSys !== "ALL" && (a.system || a.meetingSystem) !== selSys) return false;
      if (selStatus !== "ALL") {
        if (selStatus === "지연") {
          if (!(a.status === "진행중" && a.targetDate && a.targetDate < repDate)) return false;
        } else if (a.status !== selStatus) {
          return false;
        }
      }
      if (selAss !== "ALL" && a.assignee !== selAss) return false;
      if (searchWord) {
        const hay = `${a.id} ${a.title} ${a.content || ""} ${a.requester || ""} ${a.assignee || ""} ${a.meetingTitle || ""}`.toLowerCase();
        if (!hay.includes(searchWord)) return false;
      }
      return true;
    });

    // Sort: 진행중 first, then targetDate asc
    filtered.sort((a, b) => {
      if (a.status === "진행중" && b.status === "완료") return -1;
      if (a.status === "완료" && b.status === "진행중") return 1;
      return (a.targetDate || "9999").localeCompare(b.targetDate || "9999");
    });

    const tbody = document.getElementById("aiTrackerTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td class="u-tc u-p-24 u-c-muted" colspan="11">ℹ️ 조회 조건에 부합하는 Action Item이 없습니다.</td></tr>`;
      return;
    }

    const flatAll = [];
    (meetingsData || []).forEach(m => (m.actionItems || []).forEach(a => flatAll.push(a)));
    filtered.forEach((act, idx) => {
      const tr = document.createElement("tr");
      const flatIdx = flatAll.findIndex(a => a && String(a.id) === String(act.id));
      if (flatIdx >= 0) tr.setAttribute("data-rec-idx", String(flatIdx));
      const isDelayed = (act.status === "진행중" && act.targetDate && act.targetDate < repDate);
      const sysTag = act.system || act.meetingSystem || "ALL";
      const ownerMtg = (meetingsData || []).find(m => (m.actionItems || []).some(a => String(a.id) === String(act.id)));
      const canEditRow = (Permission.canEditAllSubsystems() || sysTag === "ALL" || Permission.canWriteSubsystem(sysTag)) && Permission.canEditAction(ownerMtg, act);
      let ddayTag = "";
      if (act.status !== "완료" && act.targetDate) {
        const t0 = new Date(repDate + "T00:00:00"), t1 = new Date(String(act.targetDate).slice(0, 10) + "T00:00:00");
        if (!isNaN(t0.getTime()) && !isNaN(t1.getTime())) {
          const diff = Math.round((t1 - t0) / 86400000);
          ddayTag = diff < 0 ? ` D+${Math.abs(diff)} ⚠️지연` : (diff === 0 ? " D-Day" : ` D-${diff}`);
        }
      }
      tr.setAttribute("data-rec-key", String(act.id));
      tr.className = "ai-row";
      tr.title = "행을 누르면 오른쪽에서 수정합니다";
      const opt = v => `<option value="${v}"${act.status === v ? " selected" : ""}>${v}</option>`;
      tr.innerHTML = `
        <td class="ai-c">${idx + 1}</td>
        <td class="ai-c ai-id">${escapeHtml(act.id)}</td>
        <td class="ai-c"><span class="badge ai-sys" data-sys-color="${escapeAttr(this.getSubsystemColor(sysTag))}">${escapeHtml(sysTag)}</span></td>
        <td><a href="#" class="ai-link" data-click="MeetingManager.openMinutesForMeeting" data-click-args="${UiEvents.args(String(act.meetingId))}">${escapeHtml(act.meetingTitle || "-")}</a></td>
        <td class="ai-c ai-sm">${escapeHtml(act.meetingDate || "-")}</td>
        <td class="ai-title">${escapeHtml(act.title)}</td>
        <td class="ai-sm ai-sub">${escapeHtml(act.content || "-")}</td>
        <td class="ai-c ai-sm">${escapeHtml(act.requester || "-")}</td>
        <td class="ai-c ai-id">${escapeHtml(act.assignee || "-")}</td>
        <td class="ai-c"><span class="ai-due${isDelayed ? " is-late" : ""}">${escapeHtml(act.targetDate || "-")}${escapeHtml(ddayTag)}</span></td>
        <td class="ai-c ai-act">
          <select class="ai-status" ${canEditRow ? "" : "disabled"} data-state="${act.status === "완료" ? "done" : "open"}" data-change="MeetingManager.updateActionItemStatusDirect" data-change-args="${UiEvents.args(String(act.id), "$value")}">${opt("진행중")}${opt("완료")}${opt("삭제")}</select>
        </td>
      `;
      const sys = tr.querySelector(".ai-sys");
      if (sys) sys.style.background = sys.getAttribute("data-sys-color");
      tbody.appendChild(tr);
    });
    if (typeof RecordPanel !== "undefined") RecordPanel.decorate("action");
    if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("aiTrackerTable", 11, "title", "+ 새 Action Item 입력 (작성중인 최근 회의에 자동 연결 · 엑셀 영역 Ctrl+V 붙여넣기)");
  },


  // 오른쪽 패널에서 고친 값 반영 (Action Item 목록 · 회의록 화면 공통)
  updateActionItemField(actionId, field, value) {
    const ok = ["title", "content", "requester", "assignee", "targetDate", "status"];
    if (ok.indexOf(field) === -1) return;
    if (field === "title" && !String(value || "").trim()) { showToast("⚠️ Action Item 명칭은 비울 수 없습니다.", "warning"); return; }
    let hit = null, hitSys = "ALL";
    (meetingsData || []).forEach(m => (m.actionItems || []).forEach(a => { if (String(a.id) === String(actionId)) { hit = a; hitSys = a.system || m.system || "ALL"; } }));
    if (!hit) return;
    if (!Permission.canEditAction((meetingsData || []).find(m => (m.actionItems || []).includes(hit)), hit)) { showToast(I18N.t("⛔ 내가 등록 · 주관한 회의이거나 내가 담당인 Action Item 만 고칠 수 있습니다."), "warning"); return; }
    if (typeof Permission !== "undefined" && Permission.canWriteSubsystem && !Permission.canEditAllSubsystems() && hitSys !== "ALL" && !Permission.canWriteSubsystem(hitSys)) {
      showToast(`🚫 ${hitSys} 서브시스템 Action Item은 수정 권한이 없습니다.`, "warning");
      return;
    }
    hit[field] = field === "targetDate" || field === "status" ? value : String(value || "").trim();
    this._saveNow();
    this.render();
  },

  // 패널의 [회의록 열기]
  openMinutesFromPanel(meetingId) {
    if (typeof RecordPanel !== "undefined") RecordPanel.close();
    this.openMinutesForMeeting(meetingId);
  },


  openAddActionItemModal(meetingId) {
    this.editingActionItemId = null;
    const modal = document.getElementById("actionItemEditModal");
    if (!modal) return;
    document.getElementById("actionItemModalTitle").textContent = "⚡ 신규 Action Item 도출 등록";
    document.getElementById("modalAiMeetingId").value = meetingId || this.currentMeetingId || "";
    document.getElementById("modalAiTitle").value = "";
    document.getElementById("modalAiContent").value = "";
    document.getElementById("modalAiRequester").value = (AuthManager.getCurrentUser() || {}).name || "";
    document.getElementById("modalAiAssignee").value = "";
    document.getElementById("modalAiTargetDate").value = (typeof projectConfig !== "undefined" && projectConfig.reportDate) || "2027-06-15";
    document.getElementById("modalAiStatus").value = "진행중";
    modal.style.display = "flex";
  },


  openEditActionItemModal(actionId) {
    let targetAct = null;
    let targetMtg = null;
    (meetingsData || []).forEach(m => {
      (m.actionItems || []).forEach(a => {
        if (a.id === actionId) {
          targetAct = a;
          targetMtg = m;
        }
      });
    });
    if (!targetAct) return;

    this.editingActionItemId = actionId;
    const modal = document.getElementById("actionItemEditModal");
    if (!modal) return;
    document.getElementById("actionItemModalTitle").textContent = "✏️ Action Item 정보 수정";
    document.getElementById("modalAiMeetingId").value = targetMtg ? targetMtg.id : "";
    document.getElementById("modalAiTitle").value = targetAct.title || "";
    document.getElementById("modalAiContent").value = targetAct.content || "";
    document.getElementById("modalAiRequester").value = targetAct.requester || "";
    document.getElementById("modalAiAssignee").value = targetAct.assignee || "";
    document.getElementById("modalAiTargetDate").value = targetAct.targetDate || "";
    document.getElementById("modalAiStatus").value = targetAct.status || "진행중";
    modal.style.display = "flex";
  },


  closeActionItemModal() {
    const modal = document.getElementById("actionItemEditModal");
    if (modal) modal.style.display = "none";
  },


  // 기준정보 Action Item ID 접두사(prefix) 연동 채번기
  generateActionItemId(meeting) {
    if (typeof getNextEntityId === "function") {
      try {
        return getNextEntityId("ACT", meeting ? meeting.system : "ALL");
      } catch (e) {}
    }
    const c = (typeof projectConfig !== "undefined" && projectConfig.idPrefixConfig) || {};
    const prefix = (c.actPrefix || "ACT").trim().replace(/-+$/, "");
    const sCode = meeting ? (typeof WBSEngine !== "undefined" ? WBSEngine.getSubsystemCode(meeting.system) : meeting.system) : "";
    const allActions = this.getAllActionItems();
    const count = allActions.length + 1;
    if (c.actUseSubCode !== false && sCode && sCode !== "ALL") {
      return `${prefix}-${sCode}-${String(count).padStart(2, "0")}`;
    }
    return `${prefix}-${String(count).padStart(2, "0")}`;
  },


  saveActionItemModal() {
    const title = (document.getElementById("modalAiTitle").value || "").trim();
    const meetingId = document.getElementById("modalAiMeetingId").value;
    if (!title || !meetingId) {
      showToast("⚠️ Action Item 명칭과 연계 회의는 필수입니다.", "warning");
      return;
    }

    const m = (meetingsData || []).find(x => x.id === meetingId);
    if (!m) {
      showToast("⚠️ 연계할 회의를 찾을 수 없습니다.", "error");
      return;
    }
    if (!Array.isArray(m.actionItems)) m.actionItems = [];

    const content = (document.getElementById("modalAiContent").value || "").trim();
    const requester = (document.getElementById("modalAiRequester").value || "").trim();
    const assignee = (document.getElementById("modalAiAssignee").value || "").trim();
    const targetDate = document.getElementById("modalAiTargetDate").value;
    const status = document.getElementById("modalAiStatus").value || "진행중";

    if (this.editingActionItemId) {
      const act = m.actionItems.find(x => x.id === this.editingActionItemId);
      if (act) {
        act.title = title;
        act.content = content;
        act.requester = requester;
        act.assignee = assignee;
        act.targetDate = targetDate;
        act.status = status;
      }
      showToast("✅ Action Item이 수정되었습니다.");
    } else {
      const newId = this.generateActionItemId(m);
      m.actionItems.push({
        id: newId,
        meetingId: m.id,
        title: title,
        content: content,
        requester: requester,
        assignee: assignee,
        system: m.system,
        meetingDate: m.date,
        targetDate: targetDate,
        status: status
      });
      showToast("✅ 신규 Action Item이 성공적으로 등록되었습니다.");
    }

    this.closeActionItemModal();
    this._saveNow();
    this.render();
  },


  updateActionItemStatusDirect(actionId, newStatus) {
    let denied = null;
    (meetingsData || []).forEach(m => {
      (m.actionItems || []).forEach(a => {
        if (a.id === actionId) {
          const sys = a.system || m.system || "ALL";
          if (typeof Permission !== "undefined" && Permission.canWriteSubsystem && !Permission.canEditAllSubsystems() && sys !== "ALL" && !Permission.canWriteSubsystem(sys)) {
            denied = sys; return;
          }
          if (!Permission.canEditAction(m, a)) { denied = sys; return; }
          a.status = newStatus;
          a.done = (newStatus === "완료");
        }
      });
    });
    if (denied) { showToast(`🚫 ${denied} 서브시스템 Action Item은 수정 권한이 없습니다.`, "warning"); this.renderActionItemsTracker(); return; }
    this._saveNow();
    if (typeof SimpleEnhancements !== "undefined" && SimpleEnhancements.updateActionBadge) SimpleEnhancements.updateActionBadge();
    this.render();
    showToast(`Action Item 상태가 [${newStatus}]로 갱신되었습니다.`);
  },


  deleteActionItemDirect(actionId) {
    openConfirmDialog("🗑️ 해당 Action Item을 삭제 처리하시겠습니까?", () => {
      (meetingsData || []).forEach(m => {
        const idx = (m.actionItems || []).findIndex(a => a.id === actionId);
        if (idx !== -1) {
          m.actionItems.splice(idx, 1);
        }
      });
      this._saveNow();
      this.render();
      showToast("🗑️ Action Item이 삭제되었습니다.");
    });
  },
});

// 회의 Action Item(aiTrackerTable) 엑셀 복붙 연동 (완료된 회의록 불변 원칙 준수)
(function registerActionTrackerPaste() {
  if (typeof GridPaste === "undefined") return;
  const flatEditable = () => {
    const out = [];
    (meetingsData || []).forEach(m => {
      (m.actionItems || []).forEach(a => out.push(a));
    });
    return out;
  };
  const findEditableMeeting = () => {
    const list = (meetingsData || []).filter(m => m && m.status !== "완료");
    return list.length ? list[list.length - 1] : null;
  };
  GridPaste.register("aiTrackerTable", {
    cols: [
      { key: "_no", label: "No", skip: true },
      { key: "id", label: "ID", aliases: ["aiid"] },
      { key: "system", label: "서브시스템", aliases: ["파트"] },
      { key: "_mtg", label: "연계 회의명", skip: true },
      { key: "_mdate", label: "회의일자", skip: true },
      { key: "title", label: "Action Item 명칭", aliases: ["명칭", "제목", "actionitem"] },
      { key: "content", label: "세부 Task 내용", aliases: ["내용", "세부내용"] },
      { key: "requester", label: "요청자" },
      { key: "assignee", label: "담당자" },
      { key: "targetDate", label: "완료목표일", aliases: ["목표일", "기한"], type: "date" },
      { key: "status", label: "상태", type: "enum", options: ["진행중", "완료", "삭제"], defaultVal: "진행중" }
    ],
    getList: flatEditable,
    setCell: (item, key, val) => {
      // 완료된 회의록의 Action Item은 변경하지 않음 (보고/완료 데이터 불변 원칙)
      const ownerMtg = (meetingsData || []).find(m => (m.actionItems || []).includes(item));
      if (ownerMtg && ownerMtg.status === "완료") return;
      item[key] = val;
    },
    newRow: () => {
      const mtg = findEditableMeeting();
      if (!mtg) {
        if (typeof showToast === "function") showToast("⚠️ 작성중인 회의가 없어 새 Action Item을 추가할 수 없습니다. (완료된 회의록은 수정 불가)", "warning");
        return { id: "", title: "", status: "진행중" };
      }
      if (!Array.isArray(mtg.actionItems)) mtg.actionItems = [];
      const a = {
        id: `AI-${String(flatEditable().length + 1).padStart(3, "0")}`,
        meetingId: mtg.id,
        system: mtg.system || "ALL",
        title: "",
        content: "",
        requester: "",
        assignee: "",
        targetDate: (typeof projectConfig !== "undefined" && projectConfig.reportDate) || "",
        status: "진행중"
      };
      mtg.actionItems.push(a);
      return a;
    },
    onDone: () => {
      if (typeof MeetingManager !== "undefined") {
        if (MeetingManager._saveNow) MeetingManager._saveNow();
        MeetingManager.renderActionItemsTracker();
      }
    }
  });
})();

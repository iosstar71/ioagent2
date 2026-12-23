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




  // 오른쪽 패널에서 고친 값 반영 (Action Item 목록 · 회의록 화면 공통)
  updateActionItemField(actionId, field, value) {
    const ok = ["title", "content", "requester", "owner", "dueDate", "status"];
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
    hit[field] = field === "dueDate" || field === "status" ? value : String(value || "").trim();
    if (field === "status") hit.done = value === "완료";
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
    document.getElementById("modalAiStatus").value = "진행";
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
    document.getElementById("modalAiAssignee").value = targetAct.owner || "";
    document.getElementById("modalAiTargetDate").value = targetAct.dueDate || "";
    document.getElementById("modalAiStatus").value = targetAct.status || "진행";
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
    const owner = (document.getElementById("modalAiAssignee").value || "").trim();
    const dueDate = document.getElementById("modalAiTargetDate").value;
    const status = document.getElementById("modalAiStatus").value || "진행";

    if (this.editingActionItemId) {
      const act = m.actionItems.find(x => x.id === this.editingActionItemId);
      if (act) {
        act.title = title;
        act.content = content;
        act.requester = requester;
        act.owner = owner;
        act.dueDate = dueDate;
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
        owner: owner,
        system: m.system,
        meetingDate: m.date,
        dueDate: dueDate,
        status: status
      });
      showToast("✅ 신규 Action Item이 성공적으로 등록되었습니다.");
    }

    this.closeActionItemModal();
    this._saveNow();
    this.render();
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

// 목록 공통 이름: ActionList.render() — 행 그리기는 공통 목록 엔진(VList)
var ActionList = {
  render() {
    const allActions = MeetingManager.getAllActionItems();
    const repDate = (typeof projectConfig !== "undefined" && projectConfig.reportDate) || "2027-06-01";

    // 1) Calculate KPIs
    const totalCount = allActions.filter(a => a.status !== "삭제").length;
    const progCount = allActions.filter(a => a.status === "진행").length;
    const doneCount = allActions.filter(a => a.status === "완료").length;
    const rate = Metrics.pct(doneCount, totalCount);
    const delayedCount = allActions.filter(a => a.status === "진행" && a.dueDate && a.dueDate < repDate).length;

    // 한 줄 요약 (KPI 카드 대신)
    const line = document.getElementById("aiSummaryLine");
    if (line) {
      const seg = (label, v, bad) => `<span class="ops-line-seg${bad ? " is-bad" : ""}"><span>${escapeHtml(I18N.t(label))}</span> <b>${v}</b></span>`;
      line.innerHTML = [seg("전체", totalCount), seg("진행", progCount), seg("완료", doneCount), seg("조치 완료율", `${rate}%`), seg("기한 지연", delayedCount, delayedCount > 0)].join('<span class="ops-line-dot">·</span>');
    }

    // 2) Populate Assignee filter options dynamically (매 렌더 시 최신 담당자 반영 + 선택값 유지)
    const assFilter = document.getElementById("aiFilterAssignee");
    if (assFilter) {
      const prevAss = assFilter.value || "ALL";
      const assignees = Array.from(new Set(allActions.map(a => a.owner).filter(Boolean))).sort();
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
      StatusChips.render("ai", allActions.filter(a => a.status !== "삭제" && (selSys === "ALL" || (a.system || a.meetingSystem) === selSys) && (selAss === "ALL" || a.owner === selAss) &&
        (!searchWord || `${a.id} ${a.title} ${a.content || ""} ${a.requester || ""} ${a.owner || ""} ${a.meetingTitle || ""}`.toLowerCase().includes(searchWord))));
    }
    const filtered = allActions.filter(a => {
      if (a.status === "삭제") return false;
      if (selSys !== "ALL" && (a.system || a.meetingSystem) !== selSys) return false;
      if (selStatus !== "ALL") {
        if (selStatus === "지연") {
          if (!(a.status === "진행" && a.dueDate && a.dueDate < repDate)) return false;
        } else if (a.status !== selStatus) {
          return false;
        }
      }
      if (selAss !== "ALL" && a.owner !== selAss) return false;
      if (searchWord) {
        const hay = `${a.id} ${a.title} ${a.content || ""} ${a.requester || ""} ${a.owner || ""} ${a.meetingTitle || ""}`.toLowerCase();
        if (!hay.includes(searchWord)) return false;
      }
      return true;
    });

    // Sort: 진행 first, then dueDate asc
    filtered.sort((a, b) => {
      if (a.status === "진행" && b.status === "완료") return -1;
      if (a.status === "완료" && b.status === "진행") return 1;
      return (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
    });

    const tbody = document.getElementById("actionTableBody");
    if (!tbody) return;

    const flatAll = [];
    (meetingsData || []).forEach(m => (m.actionItems || []).forEach(a => flatAll.push(a)));
    // 행 그리기는 공통 목록 엔진(VList), 칸은 목록 정의 표의 열 정의(ListKit)
    this._no = new Map(filtered.map((a, i) => [String(a.id), i + 1]));
    this._ref = repDate;
    ListKit.paintHead("action", document.getElementById("actionTable"));
    VList.render(tbody, filtered, {
      key: a => a.id,
      row: act => ListKit.row("action", act, flatAll.findIndex(a => a && String(a.id) === String(act.id)),
        ` class="ai-row" data-rec-key="${escapeAttr(String(act.id))}" title="${escapeAttr(I18N.t("행을 누르면 오른쪽에서 봅니다 (수정은 회의록에서)"))}"`),
      empty: `<tr><td class="u-tc u-p-24 u-c-muted" colspan="${ListKit.cols("action", "table").length}">ℹ️ 조회 조건에 부합하는 Action Item이 없습니다.</td></tr>`,
      after: st => {
        st.tbody.querySelectorAll(".ai-sys[data-sys-color]").forEach(x => { x.style.background = x.getAttribute("data-sys-color"); });
        RecordPanel.decorate("action");
      }
    });
  },

  // ---- 목록 규칙 (공통 기능 ListKit — 열 · 칸 · 상세 패널은 목록 정의 표 LISTS.action) ----
  STATUSES: ["진행", "완료", "삭제"],
  rows() { return MeetingManager.getAllActionItems(); },
  // 등록 · 편집은 회의록에서만 — 목록 · 패널에서는 상태 (MeetingManager 가 권한 확인 · 저장)
  set(row, field, value) { MeetingManager.updateActionItemField(row.id, field, value); },
  _mtg(a) { return (meetingsData || []).find(m => (m.actionItems || []).some(x => String(x.id) === String(a.id))); },
  canEdit(a) { const sys = a.system || a.meetingSystem || "ALL"; return (Permission.canEditAllSubsystems() || sys === "ALL" || Permission.canWriteSubsystem(sys)) && Permission.canEditAction(this._mtg(a), a); },
  late(a) { return a.status === "진행" && a.dueDate && a.dueDate < this._ref; },
  cellNo(a) { return this._no ? this._no.get(String(a.id)) || "" : ""; },
  cellSys(a) { const sys = a.system || a.meetingSystem || "ALL"; return `<span class="badge ai-sys" data-sys-color="${escapeAttr(MeetingManager.getSubsystemColor(sys))}">${escapeHtml(sys)}</span>`; },
  cellMeeting(a) { return `<a href="#" class="ai-link" data-click="MeetingManager.openMinutesForMeeting" data-click-args="${UiEvents.args(String(a.meetingId))}">${escapeHtml(a.meetingTitle || "-")}</a>`; },
  cellDue(a) {
    let dday = "";
    if (a.status !== "완료" && a.dueDate) {
      const diff = DayUtil.daysLeft(String(a.dueDate).slice(0, 10));
      if (diff !== null && !isNaN(diff)) dday = diff < 0 ? ` D+${Math.abs(diff)} ⚠️지연` : (diff === 0 ? " D-Day" : ` D-${diff}`);
    }
    return `<span class="ai-due${this.late(a) ? " is-late" : ""}">${escapeHtml(a.dueDate || "-")}${escapeHtml(dday)}</span>`;
  },
  cellStatus(a) {
    return `<select class="ai-status"${this.canEdit(a) ? "" : " disabled"} data-state="${a.status === "완료" ? "done" : "open"}" ${ListKit._change("action", a, { k: "status" })}>`
      + this.STATUSES.map(v => `<option value="${v}"${a.status === v ? " selected" : ""}>${v}</option>`).join("") + `</select>`;
  }
};
window.ActionList = ActionList;

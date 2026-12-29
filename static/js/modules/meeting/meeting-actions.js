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
          _key: this.actionKey(act, m),
          meetingId: m.id,
          meetingTitle: m.title,
          meetingDate: m.date,
          meetingSystem: m.system,
          meetingHost: m.host
        });
      });
    });
    return list;
  },

  // Action Item 의 행 열쇠 — ID 는 서브시스템별 순번이라 두 사람이 따로 만들면 같을 수 있어 _uid, 없으면 회의 ID 와 함께
  actionKey(a, m) {
    if (!a || a._key || a._uid) return String((a && (a._key || a._uid)) || "");
    const own = m || (meetingsData || []).find(x => (x.actionItems || []).includes(a));
    return `${own ? own.id : a.meetingId || ""}|${a.id}`;
  },
  // 다른 화면에서 Action Item 한 건으로 (목록 서브탭을 열고 그 줄로)
  openAction(key) {
    GShell.go("tab-meeting");
    this.switchSubTab("actionitems");
    GShell.reveal("tab-meeting", key);
  },
  _findAction(key) {
    for (const m of meetingsData || []) {
      const a = (m.actionItems || []).find(x => this.actionKey(x, m) === String(key));
      if (a) return { m, a };
    }
    return null;
  },

  // 오른쪽 패널에서 고친 값 반영 (Action Item 목록 · 회의록 화면 공통)
  updateActionItemField(actionId, field, value) {
    const ok = ["title", "content", "requester", "owner", "dueDate", "status"];
    if (ok.indexOf(field) === -1) return;
    if (field === "title" && !String(value || "").trim()) { showToast("⚠️ Action Item 명칭은 비울 수 없습니다.", "warning"); return; }
    const f = this._findAction(actionId);
    if (!f) return;
    const hit = f.a, hitSys = hit.system || f.m.system || "ALL";
    if (!this._mayEditAction(f.m, hit)) return;
    if (Permission.canWriteSubsystem && !Permission.canEditAllSubsystems() && hitSys !== "ALL" && !Permission.canWriteSubsystem(hitSys)) {
      showToast(`🚫 ${hitSys} 서브시스템 Action Item은 수정 권한이 없습니다.`, "warning");
      return;
    }
    hit[field] = field === "dueDate" || field === "status" ? value : String(value || "").trim();
    if (field === "status") hit.done = Metrics.isDone(value);
    this._saveNow();
    this.render();
  },

  // 패널의 [회의록 열기]
  openMinutesFromPanel(meetingId) {
    RecordPanel.close();
    this.openMinutesForMeeting(meetingId);
  },


  openAddActionItemModal(meetingId) {
    if (!this._mayEditMeeting(this._findMeeting(meetingId || this.currentMeetingId))) return;
    this.editingActionItemId = null;
    const modal = document.getElementById("actionItemEditModal");
    if (!modal) return;
    document.getElementById("actionItemModalTitle").textContent = "⚡ 신규 Action Item 등록";
    document.getElementById("modalAiMeetingId").value = meetingId || this.currentMeetingId || "";
    document.getElementById("modalAiTitle").value = "";
    document.getElementById("modalAiContent").value = "";
    document.getElementById("modalAiRequester").value = (AuthManager.getCurrentUser() || {}).name || "";
    document.getElementById("modalAiAssignee").value = "";
    document.getElementById("modalAiTargetDate").value = DayUtil.rep();
    document.getElementById("modalAiStatus").value = "진행";
    modal.style.display = "flex";
  },


  openEditActionItemModal(actionId) {
    const { m: targetMtg, a: targetAct } = this._findAction(actionId) || {};
    if (!targetAct || !this._mayEditAction(targetMtg, targetAct)) return;

    this.editingActionItemId = actionId;
    const modal = document.getElementById("actionItemEditModal");
    if (!modal) return;
    document.getElementById("actionItemModalTitle").textContent = "✏️ Action Item 정보 수정";
    document.getElementById("modalAiMeetingId").value = targetMtg ? targetMtg.id : "";
    document.getElementById("modalAiTitle").value = targetAct.title || "";
    document.getElementById("modalAiContent").value = targetAct.content || "";
    document.getElementById("modalAiRequester").value = Who.name(targetAct.requester);
    document.getElementById("modalAiAssignee").value = Who.name(targetAct.owner);
    document.getElementById("modalAiTargetDate").value = targetAct.dueDate || "";
    document.getElementById("modalAiStatus").value = targetAct.status || "진행";
    modal.style.display = "flex";
  },


  closeActionItemModal() {
    const modal = document.getElementById("actionItemEditModal");
    if (modal) modal.style.display = "none";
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

    let done = "✅ 신규 Action Item이 성공적으로 등록되었습니다.";
    const content = (document.getElementById("modalAiContent").value || "").trim();
    const requester = (document.getElementById("modalAiRequester").value || "").trim();
    const owner = (document.getElementById("modalAiAssignee").value || "").trim();
    const dueDate = document.getElementById("modalAiTargetDate").value;
    const status = document.getElementById("modalAiStatus").value || "진행";

    if (this.editingActionItemId) {
      const act = m.actionItems.find(x => this.actionKey(x, m) === this.editingActionItemId);
      if (!act) {
        showToast(I18N.t("⚠️ 고치던 Action Item 을 찾을 수 없습니다. 다른 멤버가 지웠을 수 있습니다."), "warning");
        return;
      }
      act.title = title;
      act.content = content;
      act.requester = Who.id(requester);
      act.owner = Who.id(owner);
      act.dueDate = dueDate;
      act.status = status;
      if ("done" in act) act.done = Metrics.isDone(status);
      done = "✅ Action Item이 수정되었습니다.";
    } else {
      const newId = buildNextEntityId("act", m.system);
      m.actionItems.push({
        _uid: GridPaste.makeUid(),
        id: newId,
        meetingId: m.id,
        title: title,
        content: content,
        requester: Who.id(requester),
        owner: Who.id(owner),
        system: m.system,
        meetingDate: m.date,
        dueDate: dueDate,
        status: status
      });
    }

    this.closeActionItemModal();
    this._saveNow(done);
    this.render();
  },


  // 고칠 수 있는가 (아니면 알림) — 서버도 같은 기준으로 막음
  _mayEditAction(m, a) {
    if (Permission.canEditAction(m, a)) return true;
    showToast(I18N.t("⛔ 내가 등록 · 주관한 회의이거나 내가 담당인 Action Item 만 고칠 수 있습니다."), "warning");
    return false;
  },
  // 넣기 · 지우기는 회의를 고칠 수 있는 사람만 (담당자는 자기 것의 내용 · 상태만)
  _mayEditMeeting(m) {
    if (Permission.canEditMeeting(m)) return true;
    showToast(I18N.t("⛔ 내가 등록 · 주관한 회의만 Action Item 을 넣거나 지울 수 있습니다."), "warning");
    return false;
  },
  deleteActionItemDirect(actionId) {
    const cur = this._findAction(actionId);
    if (!cur || !this._mayEditMeeting(cur.m)) return;
    openConfirmDialog("🗑️ 해당 Action Item을 삭제 처리하시겠습니까?", () => {
      const f = this._findAction(actionId);
      if (!f) return;
      f.m.actionItems.splice(f.m.actionItems.indexOf(f.a), 1);
      this._saveNow("🗑️ Action Item이 삭제되었습니다.");
      this.render();
    }, { ok: "삭제", kind: "danger" });
  },
});

// 목록 공통 이름: ActionList.render() — 행 그리기는 공통 목록 엔진(VList)
var ActionList = {
  render() {
    const allActions = MeetingManager.getAllActionItems();
    const repDate = DayUtil.rep();

    // 1) Calculate KPIs
    const totalCount = allActions.filter(a => !Metrics.isDel(a)).length;
    const progCount = allActions.filter(a => Metrics.isProg(a)).length, readyCount = allActions.filter(a => Metrics.isReady(a)).length;
    const doneCount = allActions.filter(a => Metrics.isDone(a)).length;
    const rate = Metrics.pctText(doneCount, totalCount);
    const delayedCount = allActions.filter(a => this._open(a) && a.dueDate && a.dueDate < repDate).length;

    // 한 줄 요약 (KPI 카드 대신)
    const line = document.getElementById("aiSummaryLine");
    if (line) {
      const seg = (label, v, bad) => `<span class="ops-line-seg${bad ? " is-bad" : ""}"><span>${escapeHtml(I18N.t(label))}</span> <b>${v}</b></span>`;
      line.innerHTML = [seg("전체", totalCount), seg("진행전", readyCount), seg("진행", progCount), seg("완료", doneCount), seg("조치 완료율", rate), seg("기한 지연", delayedCount, delayedCount > 0)].join('<span class="ops-line-dot">·</span>');
    }

    // 필터 줄 · 상태 버튼 (목록 정의 표 LISTS.action) — 삭제한 Action Item 은 목록에 없음
    const filtered = ListKit.apply("action", allActions.filter(a => !Metrics.isDel(a))).rows;

    // 남은 것 먼저, 그 안에서 완료 예정일 순
    filtered.sort((a, b) => (+Metrics.isDone(a) - +Metrics.isDone(b)) || (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));

    const tbody = document.getElementById("actionTableBody");
    if (!tbody) return;

    const flatAll = [], keyOf = a => MeetingManager.actionKey(a);
    (meetingsData || []).forEach(m => (m.actionItems || []).forEach(a => flatAll.push(a)));
    // 행 그리기는 공통 목록 엔진(VList), 칸은 목록 정의 표의 열 정의(ListKit)
    this._no = new Map(filtered.map((a, i) => [keyOf(a), i + 1]));
    this._ref = repDate;
    ListKit.paintHead("action", document.getElementById("actionTable"));
    VList.render(tbody, filtered, {
      key: keyOf,
      row: act => ListKit.row("action", act, flatAll.findIndex(a => a && keyOf(a) === keyOf(act)),
        ` class="ai-row" data-rec-key="${escapeAttr(keyOf(act))}" title="${escapeAttr(I18N.t("행을 누르면 오른쪽에서 봅니다 (수정은 회의록에서)"))}"`),
      empty: `<tr><td class="u-tc u-p-24 u-c-muted" colspan="${ListKit.cols("action", "table").length}">ℹ️ 조회 조건에 부합하는 Action Item이 없습니다.</td></tr>`,
      after: st => {
        st.tbody.querySelectorAll(".ai-sys[data-sys-color]").forEach(x => { x.style.background = x.getAttribute("data-sys-color"); });
        RecordPanel.decorate("action");
      }
    });
  },

  // ---- 목록 규칙 (공통 기능 ListKit — 열 · 칸 · 상세 패널은 목록 정의 표 LISTS.action) ----
  STATUSES: ["진행전", "진행", "완료", "삭제"],
  statusOptions(a) { return this.STATUSES.map(v => `<option value="${v}"${a.status === v ? " selected" : ""}>${v}</option>`).join(""); },
  _open(a) { return !Metrics.isDone(a) && !Metrics.isDel(a); },   // 아직 남은 것 (진행전 · 진행) — 기한 지연은 둘 다
  rows() { return MeetingManager.getAllActionItems(); },
  sysOf(a) { return a.system || a.meetingSystem || "ALL"; },
  // 담당자 고르기: 값은 멤버 ID(저장 값), 보이는 글자는 이름
  ownerOpts() { return Array.from(new Set(MeetingManager.getAllActionItems().map(a => a.owner).filter(Boolean))).map(v => [v, Who.name(v)]).sort((a, b) => a[1].localeCompare(b[1])); },
  chipOf(a) { return [a.status, this._open(a) && StatusChips._late(a.dueDate, false) ? "지연" : ""]; },
  // 등록 · 편집은 회의록에서만 — 목록 · 패널에서는 상태 (MeetingManager 가 권한 확인 · 저장)
  set(row, field, value) { MeetingManager.updateActionItemField(MeetingManager.actionKey(row), field, value); },
  _mtg(a) { return (MeetingManager._findAction(MeetingManager.actionKey(a)) || {}).m; },
  canEdit(a) { const sys = a.system || a.meetingSystem || "ALL"; return (Permission.canEditAllSubsystems() || sys === "ALL" || Permission.canWriteSubsystem(sys)) && Permission.canEditAction(this._mtg(a), a); },
  late(a) { return this._open(a) && a.dueDate && a.dueDate < this._ref; },
  cellNo(a) { return this._no ? this._no.get(MeetingManager.actionKey(a)) || "" : ""; },
  cellSys(a) { const sys = a.system || a.meetingSystem || "ALL"; return `<span class="badge ai-sys" data-sys-color="${escapeAttr(MeetingManager.getSubsystemColor(sys))}" data-i18n-skip>${escapeHtml(sys)}</span>`; },
  cellMeeting(a) { return `<a href="#" class="ai-link" data-click="MeetingManager.openMinutesForMeeting" data-click-args="${UiEvents.args(String(a.meetingId))}" data-i18n-skip>${escapeHtml(a.meetingTitle || "-")}</a>`; },
  cellDue(a) {
    let dday = "";
    if (!Metrics.isDone(a) && a.dueDate) {
      const diff = DayUtil.daysLeft(String(a.dueDate).slice(0, 10));
      if (diff !== null && !isNaN(diff)) dday = diff < 0 ? ` D+${Math.abs(diff)} ⚠️지연` : (diff === 0 ? " D-Day" : ` D-${diff}`);
    }
    return `<span class="ai-due${this.late(a) ? " is-late" : ""}">${escapeHtml(a.dueDate || "-")}${escapeHtml(dday)}</span>`;
  },
  cellStatus(a) {
    return `<select class="ai-status"${this.canEdit(a) ? "" : " disabled"} data-state="${Metrics.isDone(a) ? "done" : "open"}" ${ListKit._change("action", a, { k: "status" })}>`
      + this.statusOptions(a) + `</select>`;
  }
};
window.ActionList = ActionList;

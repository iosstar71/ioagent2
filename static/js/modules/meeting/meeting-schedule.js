// =============================================================================
// 회의일정 (MeetingManager 의 일부) — 달력 · 일정 목록 · 일정 입력 창
// modules/meeting/meeting-manager.js 다음에 불러옴
// =============================================================================
Object.assign(MeetingManager, {

  // =========================================================================
  // 1. 회의일정 (월별 프로젝트 인터랙티브 캘린더 & 일정 리스트)
  // =========================================================================
  changeMonth(delta) {
    let m = this.calendarMonth + delta;
    let y = this.calendarYear;
    if (m > 12) { m = 1; y++; }
    if (m < 1) { m = 12; y--; }
    this.calendarYear = y;
    this.calendarMonth = m;
    this._monthMoved();
  },


  setMonth(m) {
    this.calendarMonth = parseInt(m, 10);
    this._monthMoved();
  },
  // 달력의 달과 목록의 「회의 월」은 함께 움직임 — 「전체 월」로 보고 있으면 목록은 그대로
  calYm() { return `${this.calendarYear}-${String(this.calendarMonth).padStart(2, "0")}`; },
  _monthMoved() {
    if (ListKit.fv("meeting", "date") !== "ALL") ListKit.pick("meeting", "date", this.calYm());
    this.renderCalendar();
    MeetingList.render();
  },
  _monthPicked() {
    const ym = ListKit.fv("meeting", "date");
    if (/^\d{4}-\d{2}$/.test(ym)) { this.calendarYear = Number(ym.slice(0, 4)); this.calendarMonth = Number(ym.slice(5)); }
  },


  // 달력 머리 (요일)
  _calHeadHtml() {
    return `<div class="cal-header-row">${["일", "월", "화", "수", "목", "금", "토"].map((name, i) =>
      `<div class="cal-header-cell${i === 0 ? " sunday" : i === 6 ? " saturday" : ""}">${name}</div>`).join("")}</div>`;
  },

  // 날짜 → { name, custom } (국가 공휴일 · 직접 넣은 작업자 휴일)
  _holidayMap() {
    const map = new Map();
    (Array.isArray(projectConfig.holidays) ? projectConfig.holidays : []).forEach(h => {
      if (typeof h === "string") map.set(h, { name: "공휴일", custom: false });
      else if (h && h.date) map.set(h.date, { name: h.name || "휴일", custom: h.type === "CUSTOM" });
    });
    return map;
  },

  // 달력의 회의 한 건
  _calPillHtml(mtg) {
    const state = Metrics.isDone(mtg) ? "done" : Metrics.isCancel(mtg) ? "canceled" : "scheduled";
    return `
          <div class="cal-meeting-pill ${state}"
               data-click="MeetingManager.openMinutesForMeeting" data-click-args="${UiEvents.args(String(mtg.id))}" data-click-stop="1"
               title="[${escapeAttr(mtg.system)}] ${escapeAttr(mtg.title)} (${escapeAttr(mtg.startTime || "")}~${escapeAttr(mtg.endTime || "")})">
            <span class="cal-sys-tag" style="--sys-color:${this.getSubsystemColor(mtg.system)}" data-i18n-skip>${escapeHtml(mtg.system)}</span>
            <span class="cal-time u-bold u-noshrink">${escapeHtml(mtg.startTime || "")}</span>
            <span class="cal-title u-fs-xs u-bold u-nowrap u-flex1" data-i18n-skip>${escapeHtml(mtg.title)}</span>
          </div>`;
  },

  // 달력의 하루 칸 — 빈 곳을 누르면 그날 회의 등록
  _calCellHtml(dateStr, meetings, holiday) {
    const wd = new Date(`${dateStr}T00:00:00`).getDay();
    const isToday = dateStr === projectConfig.reportDate, isRed = wd === 0 || !!holiday, isSat = wd === 6;
    const cls = [isRed ? "holiday" : "", isSat ? "saturday" : "", isToday ? "today-cell" : "", holiday ? "is-holiday" : "", holiday && holiday.custom ? "custom" : ""].filter(Boolean);
    return `
      <div class="${["cal-cell"].concat(cls).join(" ")}" data-date="${dateStr}" data-click="MeetingManager.openNewMeetingModal" data-click-args="${UiEvents.args(dateStr)}">
        <div class="cal-date-header">
          <span class="cal-day-num${isToday ? " badge-today" : isRed ? " sun" : isSat ? " sat" : ""}">${Number(dateStr.slice(8))}</span>
          ${holiday ? `<span class="cal-holiday-tag${holiday.custom ? " custom" : ""}" title="${escapeAttr(holiday.name)}" data-i18n-skip>${escapeHtml(holiday.name)}</span>` : ""}
          <button class="cal-quick-add-btn" data-click="MeetingManager.openNewMeetingModal" data-click-args="${UiEvents.args(dateStr)}" data-click-stop="1" title="이 날짜에 회의 등록">＋</button>
        </div>
        <div class="cal-meetings-list">${meetings.map(m => this._calPillHtml(m)).join("")}</div>
      </div>`;
  },

  renderCalendar() {
    const y = this.calendarYear, m = this.calendarMonth;
    const titleEl = document.getElementById("meetingCalTitle");
    if (titleEl) titleEl.textContent = `${y}년 ${m}월 회의 캘린더`;
    const monthSel = document.getElementById("meetingCalMonthSelect");
    if (monthSel) monthSel.value = String(m);
    const gridEl = document.getElementById("meetingCalendarGrid");
    if (!gridEl) return;

    // 서브시스템 · 상태 필터는 캘린더와 목록에 함께 적용
    const sysEl = document.getElementById("meetingFilterSubsystem"), sys = (sysEl && sysEl.value) || "ALL", status = StatusChips.get("meeting");
    const byDate = new Map();
    (meetingsData || []).forEach(x => {
      if ((sys !== "ALL" && x.system !== sys) || (status !== "ALL" && !MeetingList.chipOf(x).includes(status))) return;
      if (!byDate.has(x.date)) byDate.set(x.date, []);
      byDate.get(x.date).push(x);
    });
    byDate.forEach(l => l.sort((a, b) => String(a.startTime || "").localeCompare(String(b.startTime || ""))));
    const holidays = this._holidayMap();
    const firstDay = new Date(y, m - 1, 1).getDay(), totalDays = new Date(y, m, 0).getDate();
    const cells = Array.from({ length: totalDays }, (_, i) => {
      const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
      return this._calCellHtml(dateStr, byDate.get(dateStr) || [], holidays.get(dateStr));
    });
    gridEl.innerHTML = `${this._calHeadHtml()}<div class="cal-days-grid">${`<div class="cal-cell empty"></div>`.repeat(firstDay)}${cells.join("")}</div>`;
  },


  // 같은 날 회의의 가장 큰 번호 다음 (건수로 세면 하나 지운 뒤 번호가 겹침) + 겹치지 않는 꼬리 —
  //  두 사람이 따로 같은 날 회의를 만들면 순번이 같아져, 합칠 때 · 저장할 때 한 건이 사라짐
  nextMeetingId(date) {
    const head = `MTG-${date.replace(/-/g, "")}-`;
    const max = meetingsData.reduce((m, x) => String(x.id).startsWith(head) ? Math.max(m, parseInt(String(x.id).slice(head.length), 10) || 0) : m, 0);
    return RowMerge.newId(head + String(max + 1).padStart(2, "0"));
  },

  getSubsystemColor(sys) {
    // 등록된 순서대로 테마 색을 돌려 씀 (다섯째부터는 더 짙게) — 옅은 바탕 + 보통 글자색 (흰 글자는 세 테마 모두 대비 미달)
    const i = subsystemsMeta.findIndex(m => m.name === sys || m.code === sys);
    if (i < 0) return "var(--chip)";
    return `color-mix(in srgb, var(--${["c1", "c2", "c3", "c5"][i % 4]}) ${i % 8 < 4 ? 28 : 45}%, var(--card))`;
  },

  openNewMeetingModal(prefilledDate = "") {
    // 등록하면 새 회의록으로 넘어가므로, 쓰던 회의록을 먼저 물음
    if (!this.confirmLeave(() => this.openNewMeetingModal(prefilledDate))) return;
    this.editingMeetingId = null;
    const modal = document.getElementById("meetingScheduleModal");
    if (!modal) return;
    document.getElementById("meetingModalTitle").textContent = "📅 신규 회의 일정 등록";
    document.getElementById("modalMtgTitle").value = "";
    document.getElementById("modalMtgDate").value = prefilledDate || DayUtil.rep();
    document.getElementById("modalMtgStartTime").value = "10:00";
    document.getElementById("modalMtgEndTime").value = "11:30";
    document.getElementById("modalMtgLocation").value = "대회의실 (온·오프라인 병행)";
    document.getElementById("modalMtgHost").value = (AuthManager.getCurrentUser() || {}).name || "";
    document.getElementById("modalMtgStatus").value = "예정";
    document.getElementById("modalMtgNotes").value = "";

    // Subsystem select options
    const sysSel = document.getElementById("modalMtgSystem");
    if (sysSel) {
      const subs = getAllSubsystemNames();
      sysSel.innerHTML = `<option value="ALL">ALL (전체 공통)</option>` + subs.map(s => `<option value="${escapeAttr(s)}" data-i18n-skip>${escapeHtml(s)}</option>`).join("");
      // 처음 값: 회의 화면 필터 → 맨 위 조회 범위가 서브시스템 하나면 그것 → 전체 공통
      const f = document.getElementById("meetingFilterSubsystem"), pick = f && f.value && f.value !== "ALL" ? f.value : Scope.list().length === 1 ? Scope.first() : "ALL";
      sysSel.value = subs.includes(pick) ? pick : "ALL";
    }

    modal.style.display = "flex";
  },


  openEditMeetingModal(id) {
    const m = (meetingsData || []).find(x => x.id === id);
    if (!m) return;
    this.editingMeetingId = id;
    const modal = document.getElementById("meetingScheduleModal");
    if (!modal) return;

    document.getElementById("meetingModalTitle").textContent = "✏️ 회의 일정 정보 수정";
    document.getElementById("modalMtgTitle").value = m.title || "";
    document.getElementById("modalMtgDate").value = m.date || "";
    document.getElementById("modalMtgStartTime").value = m.startTime || "10:00";
    document.getElementById("modalMtgEndTime").value = m.endTime || "11:30";
    document.getElementById("modalMtgLocation").value = m.location || "";
    document.getElementById("modalMtgHost").value = Who.name(m.host);
    document.getElementById("modalMtgStatus").value = m.status || "예정";
    document.getElementById("modalMtgNotes").value = m.notes || "";

    const sysSel = document.getElementById("modalMtgSystem");
    if (sysSel) {
      const subs = getAllSubsystemNames();
      sysSel.innerHTML = `<option value="ALL">ALL (전체 공통)</option>` + subs.map(s => `<option value="${escapeAttr(s)}" data-i18n-skip>${escapeHtml(s)}</option>`).join("");
      sysSel.value = m.system || "ALL";
    }

    modal.style.display = "flex";
  },


  closeMeetingModal() {
    const modal = document.getElementById("meetingScheduleModal");
    if (modal) modal.style.display = "none";
  },


  saveMeetingModal() {
    const title = (document.getElementById("modalMtgTitle").value || "").trim();
    const date = document.getElementById("modalMtgDate").value;
    if (!title || !date) {
      showToast("⚠️ 회의 제목과 회의 일자는 필수 입력 항목입니다.", "warning");
      return;
    }

    const sys = document.getElementById("modalMtgSystem").value || "ALL";
    let done = "✅ 회의 일정이 성공적으로 수정되었습니다.";
    const startTime = document.getElementById("modalMtgStartTime").value || "10:00";
    const endTime = document.getElementById("modalMtgEndTime").value || "11:30";
    const location = (document.getElementById("modalMtgLocation").value || "").trim();
    const host = (document.getElementById("modalMtgHost").value || "").trim();
    const status = document.getElementById("modalMtgStatus").value || "예정";
    const notes = (document.getElementById("modalMtgNotes").value || "").trim();
    if (endTime <= startTime) {
      showToast("⚠️ 종료 시간은 시작 시간보다 늦어야 합니다.", "warning");
      return;
    }

    if (this.editingMeetingId) {
      const target = meetingsData.find(x => x.id === this.editingMeetingId);
      if (target) {
        // Action Item 의 서브시스템 · 회의일자는 회의를 따라감
        (target.actionItems || []).forEach(a => {
          if (!a.system || a.system === target.system) a.system = sys;
          a.meetingDate = date;
        });
        target.title = title;
        target.system = sys;
        target.date = date;
        target.startTime = startTime;
        target.endTime = endTime;
        target.location = location;
        target.host = Who.id(host);
        target.status = status;
        target.notes = notes;
        target.updatedAt = DayUtil.stamp();
        this._syncDraftFields(target, ["title", "system", "date", "startTime", "endTime", "location", "host", "status", "notes"]);
      }
    } else {
      const newId = MeetingManager.nextMeetingId(date);
      const newMtg = {
        _uid: GridPaste.makeUid(),
        id: newId,
        system: sys,
        title: title,
        date: date,
        startTime: startTime,
        endTime: endTime,
        location: location,
        host: Who.id(host),
        status: status,
        notes: notes,
        attendees: host ? [{ name: host, dept: (Who.user(Who.id(host)) || {}).dept || "", role: "주관/발표", attendance: "참석" }] : [],
        agendas: [
          {
            id: `AGD-${Date.now().toString().slice(-4)}`,
            order: 1,
            title: `${title} - 주요 안건 협의`,   // i18n-ok: 자료 값
            discussion: "",   // 안내 글을 값으로 넣지 않음 — 회의록 · 주간보고에 그대로 나감 (빈칸이면 입력칸이 안내를 보임)
            decision: ""
          }
        ],
        actionItems: [],
        summary: title,
        updatedAt: DayUtil.stamp()
      };
      meetingsData.push(newMtg);
      this.currentMeetingId = newId;
      done = "✅ 신규 회의 일정이 성공적으로 등록되었습니다.";
    }

    if (SimpleEnhancements.updateActionBadge) SimpleEnhancements.updateActionBadge();
    this.closeMeetingModal();
    this._saveNow(done);
    this.render();
  },


  deleteMeeting(id) {
    if (!Permission.canDeleteRow("meetingsData", meetingsData.find(x => x.id === id))) return;
    openConfirmDialog("🗑️ 해당 회의 일정과 작성된 회의록 및 도출 Action Item을 삭제하시겠습니까?", () => {
      const idx = meetingsData.findIndex(x => x.id === id);
      if (idx !== -1) {
        meetingsData.splice(idx, 1);
        if (this.currentMeetingId === id) {
          this.currentMeetingId = meetingsData[0] ? meetingsData[0].id : null;
        }
        this._saveNow("🗑️ 회의 일정이 삭제되었습니다.");
        this.render();
        if (SimpleEnhancements.updateActionBadge) SimpleEnhancements.updateActionBadge();
      }
    }, { ok: "삭제", kind: "danger" });
  },


  // =========================================================================
  // 4. 주간보고 및 파일 내보내기 연동 (Weekly Report & Export Integration)
  // =========================================================================
  // 그 기간의 회의 (취소한 회의는 뺌), 일시 순서
  getWeeklyMeetings(startDate, endDate) {
    const at = m => `${m.date} ${m.startTime || ""}`;
    return (meetingsData || []).filter(m => !Metrics.isCancel(m) && m.date >= startDate && m.date <= endDate).sort((a, b) => at(a).localeCompare(at(b)));
  },
  // 결정한 안건만 「안건: 결정」 (결정을 적지 않은 안건에 「합의」를 지어내지 않음)
  decisionsOf(m) { return (m.agendas || []).filter(a => String(a.decision || "").trim()).map(a => `${a.title}: ${a.decision}`); },
});

// 목록 공통 이름: MeetingList.render() — 행 그리기는 공통 목록 엔진(VList)
var MeetingList = {
  render() {
    const tbody = document.getElementById("meetingTableBody");
    if (!tbody) return;

    const filtered = ListKit.apply("meeting", meetingsData || []).rows;   // 필터 줄 · 상태 버튼 (목록 정의 표 LISTS.meeting)

    // Sort by date desc, then startTime
    filtered.sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime));

    // Update count badge
    const badge = document.getElementById("meetingTotalCountBadge");
    if (badge) badge.textContent = `${filtered.length}건`;

    // 행 그리기는 공통 목록 엔진(VList), 칸은 목록 정의 표의 열 정의(ListKit)
    this._no = new Map(filtered.map((m, i) => [String(m.id), i + 1]));
    ListKit.paintHead("meeting", document.getElementById("meetingTable"));
    VList.render(tbody, filtered, {
      key: m => m.id, text: m => `${m.title} ${m.date} ${m.location} ${Who.name(m.host)} ${m.system} ${m.status} ${m.notes || ""}`,
      empty: `<tr><td class="u-tc u-p-24 u-c-muted" colspan="${ListKit.cols("meeting", "table").length}">ℹ️ 등록된 회의 일정이 없습니다. 새 회의를 등록해주세요.</td></tr>`,
      row: (m, idx) => ListKit.row("meeting", m, idx),
      after: st => this.paintSys(st)
    });
  },

  // ---- 목록 규칙 · 표의 직접 그리는 칸 (목록 정의 표 LISTS.meeting — 등록 · 수정은 회의 창에서) ----
  monthOpts() { return [...new Set((meetingsData || []).map(m => String(m.date || "").slice(0, 7)).concat(MeetingManager.calYm()).filter(Boolean))].sort().map(ym => [ym, I18N.tf("{y}년 {m}월", { y: ym.slice(0, 4), m: parseInt(ym.slice(5), 10) })]); },
  chipOf(m) { return [m.status || "예정"]; },
  cellNo(m) { return this._no ? this._no.get(String(m.id)) || "" : ""; },
  paintSys(st) { st.tbody.querySelectorAll(".mtg-sys[data-sys-color]").forEach(x => { x.style.background = x.getAttribute("data-sys-color"); }); },
  cellSys(m) { return `<span class="badge mtg-sys" data-sys-color="${escapeAttr(MeetingManager.getSubsystemColor(m.system))}" data-i18n-skip>${escapeHtml(m.system)}</span>`; },
  cellTitle(m) { return `<a class="u-bold u-c-info mtg-link" href="#" data-click="MeetingManager.openMinutesForMeeting" data-click-args="${UiEvents.args(String(m.id))}" data-i18n-skip>${escapeHtml(m.title)}</a>`; },
  cellTime(m) { return `${escapeHtml(m.startTime || "")} ~ ${escapeHtml(m.endTime || "")}`; },
  cellStatus(m) { return `<span class="mtg-st ${Metrics.isDone(m) ? "is-done" : (Metrics.isCancel(m) ? "is-cancel" : "is-plan")}">${escapeHtml(m.status || "")}</span>`; },
  cellActions(m) {
    const id = UiEvents.args(String(m.id));
    return `<button class="btn btn-primary btn-xs" data-click="MeetingManager.openMinutesForMeeting" data-click-args="${id}" title="회의록 작성 및 안건/ActionItem 편집">📝 회의록</button>
          <button class="btn btn-outline btn-xs" data-click="MeetingManager.openEditMeetingModal" data-click-args="${id}" title="회의 일정 기본정보 수정">✏️ 수정</button>
          ${ButtonStandard.del("MeetingManager.deleteMeeting", id, { title: "회의 삭제", text: true, xs: true })}`;
  }
};
window.MeetingList = MeetingList;

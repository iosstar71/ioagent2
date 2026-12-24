// [Project Mgmt] 공지사항 · 업무 소통
// =============================================================================
// 프로젝트 공지사항 등록 및 팀원 간 소통 기능 매니저
// =============================================================================
// =============================================================================
// 프로젝트 공지사항 등록 및 다중 뷰 모드(피드/칸반/스탠드업) 소통 매니저
// =============================================================================
// =============================================================================
// 공지사항, 업무소통 피드 서브 탭 매니저
// =============================================================================
var NoticeCommManager = {

  hasNoticePermission(item) {
    const curUser = (typeof AuthManager.getCurrentUser === "function")
      ? AuthManager.getCurrentUser()
      : (AuthManager?.currentUser || { role: "MEMBER", empNo: "unknown", name: "unknown" });
    if (Permission.isManager()) return true;
    if (item.authorEmpNo && curUser.empNo && String(item.authorEmpNo).trim() === String(curUser.empNo).trim()) return true;
    if (item.author && curUser.name && String(item.author).trim() === String(curUser.name).trim()) return true;
    return false;
  },

  hasCommPermission(item) {
    const curUser = (typeof AuthManager.getCurrentUser === "function")
      ? AuthManager.getCurrentUser()
      : (AuthManager?.currentUser || { role: "MEMBER", empNo: "unknown", name: "unknown" });
    if (Permission.isManager()) return true;
    if (item.authorEmpNo && curUser.empNo && String(item.authorEmpNo).trim() === String(curUser.empNo).trim()) return true;
    if (item.author && curUser.name && String(item.author).trim() === String(curUser.name).trim()) return true;
    return false;
  },


  openEditNoticeModal(id) {
    const target = noticesData.find(n => n.id === id);
    if (!target) return;
    if (!this.hasNoticePermission(target)) {
      showToast("⚠️ 본인이 작성한 공지이거나 관리자/PM 권한만 수정할 수 있습니다.", "warning");
      return;
    }
    const modal = document.getElementById("editNoticeModal");
    if (!modal) return;
    document.getElementById("editNoticeId").value = target.id;
    document.getElementById("editNoticeTitleInput").value = target.title;
    document.getElementById("editNoticePrioritySelect").value = target.priority || "일반";
    document.getElementById("editNoticePinnedCheckbox").checked = !!target.isPinned;
    document.getElementById("editNoticeContentInput").value = target.content;
    modal.style.display = "flex";
  },

  closeEditNoticeModal() {
    const modal = document.getElementById("editNoticeModal");
    if (modal) modal.style.display = "none";
  },

  submitEditNotice() {
    const id = document.getElementById("editNoticeId")?.value;
    const target = noticesData.find(n => n.id === id);
    if (!target) return;
    if (!this.hasNoticePermission(target)) {
      showToast("⚠️ 수정 권한이 없습니다.", "warning");
      return;
    }

    const title = (document.getElementById("editNoticeTitleInput")?.value || "").trim();
    const content = (document.getElementById("editNoticeContentInput")?.value || "").trim();
    const priority = document.getElementById("editNoticePrioritySelect")?.value || "일반";
    const isPinned = document.getElementById("editNoticePinnedCheckbox")?.checked || false;

    if (!title || !content) {
      showToast("공지 제목과 상세 내용을 모두 입력해주세요.", "warning");
      return;
    }

    target.title = title;
    target.content = content;
    target.priority = priority;
    target.isPinned = isPinned;

    this.closeEditNoticeModal();
    this.renderNotices();
    this.updateHeaderBadge();
    persistChanges();
    showToast("✅ 공지이 성공적으로 수정되었습니다.");
  },

  openEditCommPost(id) {
    const post = communicationsData.find(c => c.id === id);
    if (!post) return;
    if (!this.hasCommPermission(post)) {
      showToast("⚠️ 본인이 작성한 게시글이거나 관리자/PM 권한만 수정할 수 있습니다.", "warning");
      return;
    }
    openPromptDialog("✏️ 게시글 수정", post.content, newContent => {
      post.content = newContent;
      persistChanges();
      this.renderCommunications();
      showToast("✅ 소통 게시글이 수정되었습니다.");
    }, { multiline: true });
  },

  deleteCommPost(id) {
    const post = communicationsData.find(c => c.id === id);
    if (!post) return;
    if (!this.hasCommPermission(post)) {
      showToast("⚠️ 본인이 작성한 게시글이거나 관리자/PM 권한만 삭제할 수 있습니다.", "warning");
      return;
    }
    openConfirmDialog("해당 소통 게시글을 삭제하시겠습니까?", () => {
      communicationsData = communicationsData.filter(c => c.id !== id);
      persistChanges();
      this.renderCommunications();
      showToast("소통 게시글이 삭제되었습니다.");
    });
  },



  currentSubTab: "NOTICES", // NOTICES | FEED
  viewMode: "FEED",         // FEED | KANBAN | STANDUP
  activeChannel: "전체",
  noticePriorityFilter: "ALL",
  noticeSearchKeyword: "",

  // 공지사항 바로가기 전용 핸들러
  goToNotice() {
    switchTab("tab-notices");
    this.switchSubTab("NOTICES", true);
    setTimeout(() => {
      const el = document.getElementById("noticesContainer") || document.getElementById("subpane_NOTICES");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  },

  init() {
    const savedSubTab = AppStore.getItem("WBS_COMM_SUB_TAB");
    if (savedSubTab) this.currentSubTab = savedSubTab;
    const savedMode = AppStore.getItem("WBS_COMM_VIEW_MODE");
    if (savedMode) this.viewMode = savedMode;
    this.switchSubTab(this.currentSubTab, false);
    this.updateHeaderBadge();
  },

  switchSubTab(tabName, persist = true) {
    this.currentSubTab = tabName;
    if (persist) AppStore.setItem("WBS_COMM_SUB_TAB", tabName);

    // subtab buttons
    ["NOTICES", "FEED", "CHAT"].forEach(t => {   // CHAT: [Workgroup] 채팅 (화면이 없는 판은 지나감)
      const btn = document.getElementById(`subtabBtn_${t}`);
      const pane = document.getElementById(`subpane_${t}`);
      if (btn) btn.classList.toggle("active", t === tabName);
      if (pane) {
        pane.style.display = t === tabName ? "block" : "none";
      }
    });

    const chat = typeof RealtimeChatManager !== "undefined" ? RealtimeChatManager : null;   // [Workgroup] 채팅
    if (tabName === "NOTICES") {
      this.renderNotices();
      if (chat) chat.stopPolling();
    } else if (tabName === "FEED") {
      this.renderChannelOptions();
      this.renderCommunications();
      if (chat) chat.stopPolling();
    } else if (tabName === "CHAT" && chat) {
      chat.init();
    }
  },

  setViewMode(mode) {
    this.viewMode = mode;
    AppStore.setItem("WBS_COMM_VIEW_MODE", mode);
    this.renderCommunications();
    this.updateModeButtons();
    showToast(`소통 UI 뷰가 [${mode === "FEED" ? "💬 채널 피드형" : (mode === "KANBAN" ? "📋 칸반 보드형" : "⏱️ 데일리 스탠드업형")}]으로 전환되었습니다.`);
  },

          cleanObsoleteChannelData() {
    const validChannels = this.getChannels();
    if (Array.isArray(communicationsData)) {
      communicationsData = communicationsData.filter(c => c && (c.channel === "전체" || validChannels.includes(c.channel)));
    }
    if (Array.isArray(noticesData)) {
      noticesData = noticesData.filter(n => !n.channel || n.channel === "전체" || validChannels.includes(n.channel));
    }
  },

  setChannel(ch) {
    this.activeChannel = ch || "전체";
    this.cleanObsoleteChannelData();
    this.renderChannelOptions();
    this.renderCommunications();
    const postSel = document.getElementById("commPostChannelSelect");
    if (postSel && ch !== "전체") {
      postSel.value = ch;
    }
  },

  filterNoticesByPriority(p) {
    this.noticePriorityFilter = p;
    this.renderNotices();
  },

  filterNoticesByKeyword(kw) {
    this.noticeSearchKeyword = (kw || "").trim().toLowerCase();
    this.renderNotices();
  },

  updateHeaderBadge() {
    const badge = document.getElementById("headerNoticeCountBadge");
    if (badge && Array.isArray(noticesData)) {
      const urgentCount = noticesData.filter(n => n.priority === "긴급").length;
      badge.textContent = urgentCount > 0 ? `🚨 ${urgentCount}` : `📢 ${noticesData.length}`;   // 아이콘 + 숫자만 (이름은 마우스를 올리면)
      badge.title = urgentCount > 0 ? `긴급 공지 ${urgentCount}건` : `공지 ${noticesData.length}건`;
      badge.style.display = noticesData.length > 0 ? "inline-flex" : "none";
    }
  },

  updateModeButtons() {
    ["FEED", "KANBAN", "STANDUP"].forEach(m => {
      const btn = document.getElementById(`btnViewMode_${m}`);
      if (btn) {
        if (this.viewMode === m) {
          btn.className = "btn btn-primary btn-sm";
          btn.style.fontWeight = "800";
        } else {
          btn.className = "btn btn-secondary btn-sm";
          btn.style.fontWeight = "normal";
        }
      }
    });
  },

  
  getChannels() {
    // 채널 기본값은 이 프로젝트의 서브시스템 (다른 프로젝트·샘플 채널을 쓰지 않음)
    const defaultSubs = (subsystemsMeta || []).map(m => m.code || m.name).filter(Boolean);
    if (projectConfig && Array.isArray(projectConfig.channels) && projectConfig.channels.length > 0) {
      // Remove any obsolete channels like 포털UI, 코어서비스, etc.
      const obsolete = ["포털UI", "코어서비스", "데이터연계", "인프라보안"];
      projectConfig.channels = projectConfig.channels.filter(c => !obsolete.includes(c));
      if (!projectConfig.channels.includes("전체")) projectConfig.channels.unshift("전체");
      return projectConfig.channels;
    }
    const cleanList = ["전체", ...defaultSubs];
    if (projectConfig) projectConfig.channels = cleanList;
    return cleanList;
  },

  renderChannelOptions() {
    const channels = this.getChannels();
    
    // 1. Post Channel Select in Feed
    const postSel = document.getElementById("commPostChannelSelect");
    if (postSel) {
      const curVal = postSel.value;
      postSel.innerHTML = channels.map(c => `<option value="${escapeHtml(c)}">${c === "전체" ? "🌐 " : "💬 "}# ${escapeHtml(c)} 채널</option>`).join("");
      if (channels.includes(curVal)) postSel.value = curVal;
    }

    // 2. Feed Channel Filter Buttons (Requirement 2)
    const filterContainer = document.getElementById("feedChannelFilterContainer");
    if (filterContainer) {
      filterContainer.innerHTML = channels.map(c => {
        const count = c === "전체"
          ? (Array.isArray(communicationsData) ? communicationsData.length : 0)
          : (Array.isArray(communicationsData) ? communicationsData.filter(p => p.channel === c).length : 0);
        const isActive = (this.activeChannel === c);
        const btnClass = isActive ? "btn btn-sm btn-primary feed-channel-chip active" : "btn btn-sm btn-secondary feed-channel-chip";
        const activeStyle = isActive
          ? "background:var(--primary) !important; color:#fff !important; border-color:var(--primary) !important; font-weight:bold; box-shadow:0 2px 5px rgba(0,0,0,0.2); transform:scale(1.02);"
          : "background:#f1f5f9; color:#334155; border:1px solid #cbd5e1;";
        const label = isActive ? `✓ #${escapeHtml(c)} (${count})` : `#${escapeHtml(c)} (${count})`;
        return `
          <button class="${btnClass}" style="${activeStyle} font-size:calc(11px * var(--fs-scale, 1)); padding:4px 9px; border-radius:4px; transition:all 0.15s ease;" data-channel="${escapeHtml(c)}" data-click="NoticeCommManager.setChannel" data-click-args="${UiEvents.args(String(c))}">
            ${label}
          </button>
        `;
      }).join("");
    }

    // Active Channel Indicator Update
    const ind = document.getElementById("feedActiveChannelIndicator");
    if (ind) {
      const count = this.activeChannel === "전체"
        ? (Array.isArray(communicationsData) ? communicationsData.length : 0)
        : (Array.isArray(communicationsData) ? communicationsData.filter(p => p.channel === this.activeChannel).length : 0);
      ind.textContent = `📢 선택된 채널: #${this.activeChannel} (총 ${count}건)`;
      ind.style.background = "var(--primary)";
    }


    // 3. [Workgroup] 채팅방 채널
    const chatContainer = document.getElementById("chatChannelListContainer");
    if (chatContainer && typeof RealtimeChatManager !== "undefined") {
      chatContainer.innerHTML = channels.map(c => `
        <button class="chat-channel-btn ${RealtimeChatManager.activeChannel === c ? "active" : ""}" data-channel="${escapeHtml(c)}" data-click="RealtimeChatManager.setChannel" data-click-args="${UiEvents.args(String(c))}">
          <span># ${escapeHtml(c)}</span>
        </button>`).join("");
    }

    // 4. System Settings Channels Table
    this.renderSettingsChannelTable();
  },

  renderSettingsChannelTable() {
    const tbody = document.getElementById("settingsChannelTableBody");
    if (!tbody) return;
    const channels = this.getChannels();
VList.render(tbody, channels.map((c, idx) => ({ c, idx })), { key: x => x.c, row: ({ c, idx }) => {
      return `<tr>
        <td class="u-tc"><b>${idx + 1}</b></td>
        <td><strong class="u-c-main"># ${escapeHtml(c)}</strong></td>
        <td class="u-fs-115 u-c-muted">${c === "전체" ? "전사 공통 기본 채널 (고정)" : "프로젝트 커스텀 소통 채널"}</td>
        <td class="u-tc">
          ${c === "전체" ? '<span class="u-fs-xs u-c-muted u-bold">고정</span>' : `<button class="btn btn-danger btn-sm" data-click="NoticeCommManager.deleteChannel" data-click-args="${UiEvents.args(String(c))}">삭제</button>`}
        </td>
      </tr>`;
    } });
  },

  addChannel() {
    const input = document.getElementById("newChannelNameInput");
    const name = (input?.value || "").trim().replace(/^#\s*/, "");
    if (!name) {
      showToast("추가할 채널명을 입력해주세요.", "warning");
      return;
    }
    if (!projectConfig.channels) projectConfig.channels = this.getChannels();
    if (projectConfig.channels.includes(name)) {
      showToast("이미 등록된 채널명입니다.", "warning");
      return;
    }
    projectConfig.channels.push(name);
    if (input) input.value = "";
    this.renderChannelOptions();
    persistChanges();
    showToast(`✅ [# ${name}] 채널이 등록되었습니다.`);
  },

  deleteChannel(name) {
    if (name === "전체") {
      showToast("기본 '전체' 채널은 삭제할 수 없습니다.", "warning");
      return;
    }
    openConfirmDialog(`[# ${name}] 채널을 삭제하시겠습니까?`, () => {
      if (!projectConfig.channels) projectConfig.channels = this.getChannels();
      projectConfig.channels = projectConfig.channels.filter(c => c !== name);
      if (this.activeChannel === name) this.activeChannel = "전체";
      if (typeof RealtimeChatManager !== "undefined" && RealtimeChatManager.activeChannel === name) RealtimeChatManager.activeChannel = "전체";
      this.renderChannelOptions();
      this.renderCommunications();
      persistChanges();
      showToast(`[# ${name}] 채널이 삭제되었습니다.`);
    });
  },

  clearAllCommunications() {
    openConfirmDialog("⚠️ 작성된 모든 업무 게시판 및 답글을 완전히 초기화하시겠습니까? (삭제된 데이터는 복구할 수 없습니다)", () => {
      communicationsData = [];
      this.renderCommunications();
      persistChanges();
      showToast("🧹 모든 업무 게시판가 초기화(삭제)되었습니다.");
    });
  },

  clearAllNotices() {
    openConfirmDialog("⚠️ 등록된 모든 프로젝트 공지을 완전히 초기화하시겠습니까?", () => {
      noticesData = [];
      this.renderNotices();
      this.updateHeaderBadge();
      persistChanges();
      showToast("🧹 모든 공지이 초기화(삭제)되었습니다.");
    });
  },

  renderAll() {
    if (typeof AttachManager !== "undefined") AttachManager.refreshSummary();   // [Workgroup] 첨부파일 수
    this.renderChannelOptions();
    this.updateHeaderBadge();
    this.renderNotices();
    this.renderCommunications();
    this.updateModeButtons();
    if (this.currentSubTab === "CHAT" && typeof RealtimeChatManager !== "undefined") RealtimeChatManager.checkServerConnection();
  },

  renderNotices() {
    const listEl = document.getElementById("noticesListContainer");
    if (!listEl) return;
    listEl.innerHTML = "";

    if (!Array.isArray(noticesData) || noticesData.length === 0) {
      listEl.innerHTML = '<div class="u-tc u-c-muted u-fs-base" style="padding:40px;">등록된 공지이 없습니다. 상단 [➕ 신규 공지 등록] 버튼을 눌러 등록하세요.</div>';
      return;
    }

    let filtered = noticesData;
    if (this.noticePriorityFilter && this.noticePriorityFilter !== "ALL") {
      filtered = filtered.filter(n => n.priority === this.noticePriorityFilter);
    }
    if (this.noticeSearchKeyword) {
      filtered = filtered.filter(n => (n.title || "").toLowerCase().includes(this.noticeSearchKeyword) || (n.content || "").toLowerCase().includes(this.noticeSearchKeyword));
    }

    const sorted = [...filtered].sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return (b.date || "").localeCompare(a.date || "");
    });

    if (sorted.length === 0) {
      listEl.innerHTML = '<div class="u-tc u-c-muted u-fs-base" style="padding:30px;">검색 조건에 일치하는 공지이 없습니다.</div>';
      return;
    }

    sorted.forEach(item => {
      const card = document.createElement("div");
      card.className = "step-card";
      card.style.border = item.isPinned ? "2px solid #f59e0b" : "1px solid var(--border-color)";
      card.style.background = item.isPinned ? "var(--tint-warn)" : "var(--bg-card)";
      card.style.marginBottom = "12px";
      card.style.padding = "14px 18px";
      card.style.borderRadius = "8px";
      card.style.boxShadow = item.isPinned ? "0 2px 8px rgba(245, 158, 11, 0.15)" : "0 1px 3px rgba(0,0,0,0.04)";

      const priorityBadge = item.priority === "긴급"
        ? '<span class="badge" style="background:var(--chart-bad-text); color:#fff; font-size:calc(11px * var(--fs-scale, 1));">🚨 긴급</span>'
        : (item.priority === "중요" ? '<span class="badge" style="background:var(--chart-warn-text); color:#fff; font-size:calc(11px * var(--fs-scale, 1));">⚠️ 중요</span>' : '<span class="badge" style="background:var(--primary); color:#fff; font-size:calc(11px * var(--fs-scale, 1));">일반</span>');

      const canManage = this.hasNoticePermission(item);
      const actionButtons = canManage ? `
        <button class="btn btn-sm ${item.isPinned ? 'btn-secondary' : 'btn-primary'} u-fs-xs" style="padding:3px 8px;" data-click="NoticeCommManager.togglePinNotice" data-click-args="${UiEvents.args(String(item.id))}">
          ${item.isPinned ? '📌 고정해제' : '📌 상단고정'}
        </button>
        <button class="btn btn-secondary btn-sm u-fs-xs" style="padding:3px 8px;" data-click="NoticeCommManager.openEditNoticeModal" data-click-args="${UiEvents.args(String(item.id))}">✏️ 수정</button>
        <button class="btn btn-danger btn-sm u-fs-xs" style="padding:3px 8px;" data-click="NoticeCommManager.deleteNotice" data-click-args="${UiEvents.args(String(item.id))}">🗑️ 삭제</button>
      ` : '<span class="u-c-muted u-bg-main u-r-4" style="font-size:calc(11px * var(--fs-scale, 1)); padding:2px 6px;">🔒 조회전용</span>';

      card.innerHTML = `
        <div class="u-flex u-jc-between u-ai-start u-mb-8">
          <div class="u-flex u-ai-center u-gap-8 u-wrap">
            ${item.isPinned ? '<span style="font-size:calc(16px * var(--fs-scale, 1));" title="상단 고정 공지">📌</span>' : ''}
            ${priorityBadge}
            <strong class="u-c-main" style="font-size:var(--fs-md, 14px);">${escapeHtml(item.title)}</strong>
          </div>
          <div class="u-flex u-ai-center u-gap-6">
            <span class="u-fs-xs u-c-muted">작성자: <b>${escapeHtml(item.author)}</b> (${escapeHtml(item.date)})</span>
            ${typeof AttachManager !== "undefined" ? AttachManager.btnHtml("notice", String(item.id), item) : ""}
            ${actionButtons}
          </div>
        </div>
        <div class="u-fs-base u-c-sub u-r-6" style="line-height:1.7; white-space:pre-wrap; background:rgba(0,0,0,0.02); padding:10px 14px; border:1px solid rgba(0,0,0,0.05);">${escapeHtml(item.content)}</div>
      `;
      listEl.appendChild(card);
    });
  },

  renderCommunications() {
    this.cleanObsoleteChannelData();
    const container = document.getElementById("commMainDisplayArea");
    if (!container) return;
    container.innerHTML = "";

    if (!Array.isArray(communicationsData) || communicationsData.length === 0) {
      container.innerHTML = '<div class="u-tc u-c-muted" style="padding:40px;">작성된 소통 글이 없습니다. 상단에서 첫 번째 업무 게시판를 게시해보세요.</div>';
      return;
    }

    if (this.viewMode === "KANBAN") {
      this.renderKanbanView(container);
    } else if (this.viewMode === "STANDUP") {
      this.renderStandupView(container);
    } else {
      this.renderFeedView(container);
    }
  },

  openNewNoticeModal() {
    const modal = document.getElementById("newNoticeModal");
    if (modal) {
      modal.style.display = "flex";
      const titleInput = document.getElementById("noticeTitleInput");
      if (titleInput) {
        titleInput.value = "";
        setTimeout(() => titleInput.focus(), 80);
      }
      const contentInput = document.getElementById("noticeContentInput");
      if (contentInput) contentInput.value = "";
    }
  },

  closeNewNoticeModal() {
    const modal = document.getElementById("newNoticeModal");
    if (modal) modal.style.display = "none";
  },

  submitNewNotice() {
    const title = (document.getElementById("noticeTitleInput")?.value || "").trim();
    const content = (document.getElementById("noticeContentInput")?.value || "").trim();
    const priority = document.getElementById("noticePrioritySelect")?.value || "일반";
    const isPinned = document.getElementById("noticePinnedCheckbox")?.checked || false;

    if (!title || !content) {
      showToast("공지 제목과 상세 내용을 모두 입력해주세요.", "warning");
      return;
    }

    const curUser = (AuthManager.getCurrentUser()) || { name: "관리자", empNo: "admin" };
    const today = (projectConfig && projectConfig.reportDate) || DayUtil.today();

    const newNotice = {
      _uid: GridPaste.makeUid(), id: "NOT-" + Date.now().toString().slice(-4),
      title: title,
      content: content,
      author: curUser.name || "관리자",
      authorEmpNo: curUser.empNo || "admin",
      date: today,
      priority: priority,
      isPinned: isPinned,
      viewCount: 1
    };

    if (!Array.isArray(noticesData)) noticesData = [];
    noticesData.unshift(newNotice);

    this.closeNewNoticeModal();
    this.renderNotices();
    this.updateHeaderBadge();
    persistChanges();
    showToast("📢 신규 공지이 등록되었습니다.");
  },

  togglePinNotice(id) {
    const target = noticesData.find(n => n.id === id);
    if (target) {
      target.isPinned = !target.isPinned;
      this.renderNotices();
      this.updateHeaderBadge();
      persistChanges();
      showToast(target.isPinned ? "📌 공지이 상단에 고정되었습니다." : "공지 상단 고정이 해제되었습니다.");
    }
  },

  deleteNotice(id) {
    if (!Permission.canDeleteRow("noticesData", noticesData.find(n => n.id === id))) return;
    openConfirmDialog("해당 공지을 삭제하시겠습니까?", () => {
      noticesData = noticesData.filter(n => n.id !== id);
      this.renderNotices();
      this.updateHeaderBadge();
      persistChanges();
      showToast("공지이 삭제되었습니다.");
    });
  },

  submitNewCommPost() {
    const content = (document.getElementById("commPostContentInput")?.value || "").trim();
    const channel = document.getElementById("commPostChannelSelect")?.value || "전체";
    const taskId = (document.getElementById("commPostTaskIdInput")?.value || "").trim();

    if (!content) {
      showToast("게시판 내용을 입력해주세요.", "warning");
      return;
    }

    const titleInput = document.getElementById("commPostTitleInput");
    const titleVal = (titleInput?.value || "").trim();
    const curUser = (AuthManager.getCurrentUser()) || { name: "팀원", empNo: "user", role: "MEMBER", subsystem: "PORTAL" };
    const nowStr = ((projectConfig && projectConfig.reportDate) || DayUtil.today()) + " " + new Date().toTimeString().slice(0, 5);

    const newPost = {
      _uid: GridPaste.makeUid(), id: "COMM-" + Date.now().toString().slice(-4),
      title: titleVal || (content.length > 25 ? content.slice(0, 25) + "..." : content),
      channel: channel,
      taskId: taskId,
      author: curUser.name || "팀원",
      authorEmpNo: curUser.empNo || "user",
      role: curUser.subsystem || curUser.role || "MEMBER",
      content: content,
      date: nowStr,
      status: "OPEN",
      replies: []
    };

    if (!Array.isArray(communicationsData)) communicationsData = [];
    communicationsData.unshift(newPost);

    const input = document.getElementById("commPostContentInput");
    if (input) input.value = "";
    this.renderCommunications();
    persistChanges();
    showToast("💬 게시판가 게시되었습니다.");
  },

  addReply(postId) {
    const input = document.getElementById(`replyInput_${postId}`);
    const text = (input?.value || "").trim();
    if (!text) {
      showToast("답글 내용을 입력해주세요.", "warning");
      return;
    }

    const target = communicationsData.find(c => c.id === postId);
    if (!target) return;

    const curUser = (AuthManager.getCurrentUser()) || { name: "팀원", empNo: "user", role: "MEMBER", subsystem: "CORE" };
    const nowStr = ((projectConfig && projectConfig.reportDate) || DayUtil.today()) + " " + new Date().toTimeString().slice(0, 5);

    if (!Array.isArray(target.replies)) target.replies = [];
    target.replies.push({
      _uid: GridPaste.makeUid(), id: "REP-" + Date.now().toString().slice(-4),
      author: curUser.name || "팀원",
      authorEmpNo: curUser.empNo || "user",
      role: curUser.subsystem || curUser.role || "MEMBER",
      content: text,
      date: nowStr
    });

    input.value = "";
    this.renderCommunications();
    persistChanges();
    showToast("답글이 등록되었습니다.");
  }
};

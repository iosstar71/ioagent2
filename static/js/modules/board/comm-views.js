// =============================================================================
// [Workgroup] 게시판 글 보기 (피드 · 칸반 · 스탠드업 · 상태 바꾸기) — notice-comm.js 에서 나눔 (같은 객체 NoticeCommManager)
// =============================================================================
Object.assign(NoticeCommManager, {
  // 1. 채널 피드 & 스레드 뷰 (Slack / Teams 스타일)
  renderFeedView(container) {
    const filtered = this.activeChannel === "전체"
      ? communicationsData
      : communicationsData.filter(c => c.channel === this.activeChannel);

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="u-tc u-bg-main u-r-8 u-p-45-20 u-bd-1-dashed-line u-m-10-0">
          <div class="u-mb-6 u-fs-2xl">💬</div>
          <div class="u-bold u-c-primary u-mb-4 u-fs-base">[# ${escapeHtml(this.activeChannel)}] 채널에 등록된 소통 안건이 없습니다.</div>
          <div class="u-fs-115 u-c-muted u-mb-12">상단 작성 영역에서 글을 작성하거나, 전체 채널로 전환하세요.</div>
          <button class="btn btn-primary btn-sm" data-click="NoticeCommManager.setChannel" data-click-args='["전체"]'>🌐 전체 채널 보기</button>
        </div>
      `;
      return;
    }

    const sorted = [...filtered].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    const feedWrap = document.createElement("div");
    feedWrap.style.display = "flex";
    feedWrap.style.flexDirection = "column";
    feedWrap.style.gap = "14px";

    sorted.forEach(post => {
      const card = document.createElement("div");
      card.className = "step-card notice-card";

      let repliesHtml = "";
      if (Array.isArray(post.replies) && post.replies.length > 0) {
        repliesHtml = '<div class="u-mt-12 u-flex u-col u-gap-8 u-pl-14 u-bdl-3-solid-primary">';
        post.replies.forEach(rep => {
          repliesHtml += `
            <div class="u-r-6 u-fs-sm u-bg-tint u-p-10-12 u-bd-1-solid-tint">
              <div class="u-flex u-jc-between u-mb-4">
                <span class="u-bold u-c-info">💬 ${escapeHtml(rep.author)} (${escapeHtml(rep.role || "")})</span>
                <span class="u-c-muted u-fs-xs">${escapeHtml(rep.date || "")}</span>
              </div>
              <div class="u-c-sub u-ws-pre-wrap u-lh-15">${escapeHtml(rep.content)}</div>
            </div>
          `;
        });
        repliesHtml += '</div>';
      }

      const canManagePost = this.hasCommPermission(post);
      const postActionButtons = canManagePost ? `
        <button class="btn btn-secondary btn-sm u-p-2-7 u-fs-xs" data-click="NoticeCommManager.openEditCommPost" data-click-args="${UiEvents.args(String(post.id))}">✏️ 수정</button>
        <button class="btn btn-danger btn-sm u-p-2-7 u-fs-xs" data-click="NoticeCommManager.deleteCommPost" data-click-args="${UiEvents.args(String(post.id))}">🗑️ 삭제</button>
      ` : "";

      const displayTitle = post.title || (post.taskId ? `[Task #${post.taskId}] ${post.content.slice(0, 30)}...` : (post.content.length > 30 ? post.content.slice(0, 30) + "..." : post.content));
      card.innerHTML = `
        <div class="u-flex u-jc-between u-ai-center u-mb-8">
          <div class="u-flex u-ai-center u-gap-8">
            <span class="badge u-bg-primary u-c-on u-fs-2xs">#${escapeHtml(post.channel || "전체")}</span>
            ${post.taskId ? `<span class="badge u-bg-c1 u-c-on u-fs-2xs">Task #WBS-${escapeHtml(post.taskId)}</span>` : ""}
            <strong class="u-c-main u-fs-base">${escapeHtml(post.author)}</strong>
            <span class="u-fs-xs u-c-muted">(${escapeHtml(post.role || "")})</span>
          </div>
          <div class="u-flex u-ai-center u-gap-6">
            <span class="u-fs-xs u-c-muted">${escapeHtml(post.date)}</span>
            ${typeof AttachManager !== "undefined" ? AttachManager.btnHtml("post", String(post.id), post) : ""}
            ${postActionButtons}
          </div>
        </div>
        <div class="u-bold u-mb-6 u-flex u-ai-center u-gap-6 u-fs-base u-c-primary">
          <span>📌</span> <span>${escapeHtml(displayTitle)}</span>
        </div>
        <div class="u-fs-base u-c-main u-mb-8 u-lh-16 u-ws-pre-wrap">${escapeHtml(post.content)}</div>
        ${repliesHtml}
        <div class="u-mt-12 u-flex u-gap-8">
          <input class="u-flex1 u-fs-sm u-bd u-r-4 u-p-6-12" type="text" id="replyInput_${post.id}" placeholder="스레드 답글 입력 후 Enter 또는 클릭..." data-keydown="NoticeCommManager.addReply" data-keydown-args="${UiEvents.args(String(post.id))}" data-keydown-key="Enter">
          <button class="btn btn-secondary btn-sm" data-click="NoticeCommManager.addReply" data-click-args="${UiEvents.args(String(post.id))}">💬 답글</button>
        </div>
      `;
      feedWrap.appendChild(card);
    });

    container.appendChild(feedWrap);
  },

  // 2. 칸반 보드 & 담벼락 뷰 (Notion / Linear 스타일)
  renderKanbanView(container) {
    const kanbanWrap = document.createElement("div");
    kanbanWrap.className = "kb-wrap";

    const cols = [
      { id: "OPEN", title: "💬 논의/질의 중", tone: "open" },
      { id: "PROGRESS", title: "⚙️ 조치/협의 진행", tone: "prog" },
      { id: "RESOLVED", title: "✅ 해결/합의 완료", tone: "done" }
    ];

    cols.forEach(col => {
      const colDiv = document.createElement("div");
      colDiv.className = `kb-col kb-${col.tone}`;

      const targetPosts = this.activeChannel === "전체"
        ? communicationsData
        : communicationsData.filter(c => c.channel === this.activeChannel);

      const colPosts = targetPosts.filter(c => (c.status || "OPEN") === col.id);

      colDiv.innerHTML = `
        <div class="kb-head">
          <strong class="u-c-main u-fs-base">${col.title}</strong>
          <span class="badge kb-badge">${colPosts.length}건</span>
        </div>
        <div class="u-col u-gap-10 u-flex" id="kanbanCol_${col.id}"></div>
      `;

      const listContainer = colDiv.querySelector(`#kanbanCol_${col.id}`);
      colPosts.forEach(post => {
        const itemCard = document.createElement("div");
        itemCard.className = "kb-card";
        const cardTitle = post.title || (post.taskId ? `[Task #${post.taskId}] ${post.content.slice(0, 25)}...` : (post.content.length > 25 ? post.content.slice(0, 25) + "..." : post.content));
        itemCard.innerHTML = `
          <div class="u-mb-8 u-bdb-1-solid-page u-pb-6">
            <div class="u-flex u-jc-between u-ai-center u-mb-4">
              <div class="u-flex u-ai-center u-gap-4 u-wrap">
                <span class="badge u-bg-primary u-c-on u-fs-2xs u-p-2-6">#${escapeHtml(post.channel || "전체")}</span>
                ${post.taskId ? `<span class="badge u-bg-c1 u-c-on u-fs-2xs u-p-2-6">Task #${escapeHtml(post.taskId)}</span>` : ""}
              </div>
              <span class="u-c-muted u-fs-xs">${escapeHtml((post.date || "").split(" ")[0])}</span>
            </div>
            <div class="kanban-card-title u-fs-base u-fw-800 u-c-primary u-lh-145 u-wb-keep-all">
              📌 ${escapeHtml(cardTitle)}
            </div>
          </div>
          <div class="u-fs-115 u-c-sub u-mb-10 u-lh-155 u-mh-60 u-ov-hidden u-to-ellipsis u-d-webkit-box u-webkit-line-clamp-3 u-webkit-box-orient-vertical">${escapeHtml(post.content)}</div>
          <div class="u-flex u-jc-between u-ai-center u-fs-xs u-c-muted u-bdt-1-dashed-line u-pt-6">
            <span class="u-semibold">👤 ${escapeHtml(post.author)}</span>
            <select class="u-fs-xs u-r-4 u-bd u-bold u-bg-card u-c-main u-p-2-6" data-change="NoticeCommManager.updatePostStatus" data-change-args="${UiEvents.args(String(post.id), "$value")}">
              <option value="OPEN" ${col.id==='OPEN'?'selected':''}>논의중</option>
              <option value="PROGRESS" ${col.id==='PROGRESS'?'selected':''}>조치중</option>
              <option value="RESOLVED" ${col.id==='RESOLVED'?'selected':''}>해결완료</option>
            </select>
          </div>
        `;
        listContainer.appendChild(itemCard);
      });

      kanbanWrap.appendChild(colDiv);
    });

    container.appendChild(kanbanWrap);
  },

  // 3. 데일리 스탠드업 & 타임라인 뷰 (Jira / Monday 스타일)
  renderStandupView(container) {
    const standupWrap = document.createElement("div");
    standupWrap.style.display = "flex";
    standupWrap.style.flexDirection = "column";
    standupWrap.style.gap = "14px";

    const summaryBox = document.createElement("div");
    summaryBox.className = "standup-box";
    summaryBox.innerHTML = `
      <div class="u-flex u-jc-between u-ai-center u-mb-6">
        <span class="u-bold u-c-primary u-fs-base">⏱️ 프로젝트 일일 스탠드업 &amp; 블로커 현황판</span>
        <span class="u-fs-xs u-c-muted">기준일자: ${escapeHtml(DayUtil.rep())}</span>
      </div>
      <div class="u-flex u-gap-16 u-fs-sm u-c-sub">
        <span>• 등록된 소통 안건: <b>${communicationsData.length}건</b></span>
        <span>• 긴급 공지: <b>${noticesData.filter(n=>n.priority==='긴급').length}건</b></span>
        <span>• WBS 연계 이슈: <b>${communicationsData.filter(c=>c.taskId).length}건</b></span>
      </div>
    `;
    standupWrap.appendChild(summaryBox);

    const targetPosts = this.activeChannel === "전체"
      ? communicationsData
      : communicationsData.filter(c => c.channel === this.activeChannel);

    targetPosts.forEach((post, pIdx) => {
      const item = document.createElement("div");
      item.style.display = "flex";
      item.style.gap = "12px";
      item.style.alignItems = "flex-start";
      item.innerHTML = `
        <div class="u-flex u-ai-center u-jc-center u-fs-sm u-bold u-noshrink u-w-28 u-h-28 u-r-50p u-bg-primary u-c-on">
          ${pIdx + 1}
        </div>
        <div class="u-flex1 u-bg-card u-bd u-r-6 u-p-12-14 u-sh-0-1-3-a04">
          <div class="u-flex u-jc-between u-mb-4">
            <div>
              <strong class="u-c-primary u-fs-base">${escapeHtml(post.author)}</strong>
              <span class="u-fs-xs u-c-muted u-ml-4">(${escapeHtml(post.role || "")})</span>
              ${post.taskId ? `<span class="badge u-ml-6 u-bg-c1 u-c-on u-fs-2xs">#WBS-${escapeHtml(post.taskId)}</span>` : ""}
            </div>
            <span class="u-fs-xs u-c-muted">${escapeHtml(post.date)}</span>
          </div>
          <div class="u-c-sub u-fs-sm u-lh-16">${escapeHtml(post.content)}</div>
        </div>
      `;
      standupWrap.appendChild(item);
    });

    container.appendChild(standupWrap);
  },

  updatePostStatus(id, newStatus) {
    const post = communicationsData.find(c => c.id === id);
    if (post) {
      post.status = newStatus;
      persistChanges();
      this.renderCommunications();
      showToast(`소통 안건 상태가 [${newStatus}]으로 변경되었습니다.`);
    }
  }
});

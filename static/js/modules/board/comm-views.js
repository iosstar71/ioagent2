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
        <div class="u-tc u-bg-main u-r-8" style="padding:45px 20px; border:1px dashed var(--border-color); margin:10px 0;">
          <div class="u-mb-6" style="font-size:var(--fs-2xl, 24px);">💬</div>
          <div class="u-bold u-c-primary u-mb-4" style="font-size:var(--fs-md, 14px);">[# ${escapeHtml(this.activeChannel)}] 채널에 등록된 소통 안건이 없습니다.</div>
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
      card.className = "step-card";
      card.style.background = "var(--bg-card)";
      card.style.border = "1px solid var(--border-color)";
      card.style.borderRadius = "8px";
      card.style.padding = "14px 18px";
      card.style.boxShadow = "0 1px 3px rgba(0,0,0,0.04)";

      let repliesHtml = "";
      if (Array.isArray(post.replies) && post.replies.length > 0) {
        repliesHtml = '<div class="u-mt-12 u-flex u-col u-gap-8" style="padding-left:14px; border-left:3px solid var(--primary);">';
        post.replies.forEach(rep => {
          repliesHtml += `
            <div class="u-r-6 u-fs-sm" style="background:var(--tint-info); padding:10px 12px; border:1px solid var(--tint-info);">
              <div class="u-flex u-jc-between u-mb-4">
                <span class="u-bold u-c-info">💬 ${escapeHtml(rep.author)} (${escapeHtml(rep.role || "")})</span>
                <span class="u-c-muted" style="font-size:calc(11px * var(--fs-scale, 1));">${escapeHtml(rep.date || "")}</span>
              </div>
              <div class="u-c-sub" style="white-space:pre-wrap; line-height:1.5;">${escapeHtml(rep.content)}</div>
            </div>
          `;
        });
        repliesHtml += '</div>';
      }

      const canManagePost = this.hasCommPermission(post);
      const postActionButtons = canManagePost ? `
        <button class="btn btn-secondary btn-sm" style="padding:2px 7px; font-size:calc(11px * var(--fs-scale, 1));" data-click="NoticeCommManager.openEditCommPost" data-click-args="${UiEvents.args(String(post.id))}">✏️ 수정</button>
        <button class="btn btn-danger btn-sm" style="padding:2px 7px; font-size:calc(11px * var(--fs-scale, 1));" data-click="NoticeCommManager.deleteCommPost" data-click-args="${UiEvents.args(String(post.id))}">🗑️ 삭제</button>
      ` : "";

      const displayTitle = post.title || (post.taskId ? `[Task #${post.taskId}] ${post.content.slice(0, 30)}...` : (post.content.length > 30 ? post.content.slice(0, 30) + "..." : post.content));
      card.innerHTML = `
        <div class="u-flex u-jc-between u-ai-center u-mb-8">
          <div class="u-flex u-ai-center u-gap-8">
            <span class="badge" style="background:var(--primary); color:#fff; font-size:var(--fs-2xs, 10px);">#${escapeHtml(post.channel || "전체")}</span>
            ${post.taskId ? `<span class="badge" style="background:#7c3aed; color:#fff; font-size:var(--fs-2xs, 10px);">Task #WBS-${escapeHtml(post.taskId)}</span>` : ""}
            <strong class="u-c-main" style="font-size:calc(13px * var(--fs-scale, 1));">${escapeHtml(post.author)}</strong>
            <span class="u-fs-xs u-c-muted">(${escapeHtml(post.role || "")})</span>
          </div>
          <div class="u-flex u-ai-center u-gap-6">
            <span class="u-fs-xs u-c-muted">${escapeHtml(post.date)}</span>
            ${typeof AttachManager !== "undefined" ? AttachManager.btnHtml("post", String(post.id), post) : ""}
            ${postActionButtons}
          </div>
        </div>
        <div class="u-bold u-mb-6 u-flex u-ai-center u-gap-6" style="font-size:var(--fs-md, 14px); color:var(--primary, var(--tint-info-text));">
          <span>📌</span> <span>${escapeHtml(displayTitle)}</span>
        </div>
        <div class="u-fs-base u-c-main u-mb-8" style="line-height:1.6; white-space:pre-wrap;">${escapeHtml(post.content)}</div>
        ${repliesHtml}
        <div class="u-mt-12 u-flex u-gap-8">
          <input class="u-flex1 u-fs-sm u-bd u-r-4" type="text" id="replyInput_${post.id}" placeholder="스레드 답글 입력 후 Enter 또는 클릭..." style="padding:6px 12px;" data-keydown="NoticeCommManager.addReply" data-keydown-args="${UiEvents.args(String(post.id))}" data-keydown-key="Enter">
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
    kanbanWrap.style.display = "grid";
    kanbanWrap.style.gridTemplateColumns = "repeat(3, 1fr)";
    kanbanWrap.style.gap = "14px";

    const cols = [
      { id: "OPEN", title: "💬 논의/질의 중", bg: "#f8fafc", border: "#cbd5e1", badge: "#0284c7" },
      { id: "PROGRESS", title: "⚙️ 조치/협의 진행", bg: "#eff6ff", border: "#93c5fd", badge: "#2563eb" },
      { id: "RESOLVED", title: "✅ 해결/합의 완료", bg: "#f0fdf4", border: "#86efac", badge: "#16a34a" }
    ];

    cols.forEach(col => {
      const colDiv = document.createElement("div");
      colDiv.style.background = col.bg;
      colDiv.style.border = `1px solid ${col.border}`;
      colDiv.style.borderRadius = "8px";
      colDiv.style.padding = "12px";
      colDiv.style.minHeight = "440px";

      const targetPosts = this.activeChannel === "전체"
        ? communicationsData
        : communicationsData.filter(c => c.channel === this.activeChannel);

      const colPosts = targetPosts.filter((c, i) => {
        const status = c.status || (i % 3 === 0 ? "OPEN" : (i % 3 === 1 ? "PROGRESS" : "RESOLVED"));
        return status === col.id;
      });

      colDiv.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; padding-bottom:8px; border-bottom:1px solid ${col.border};">
          <strong class="u-c-main" style="font-size:calc(13px * var(--fs-scale, 1));">${col.title}</strong>
          <span class="badge" style="background:${col.badge}; color:#fff; font-size:var(--fs-2xs, 10px);">${colPosts.length}건</span>
        </div>
        <div class="u-col u-gap-10" id="kanbanCol_${col.id}" style="display:flex;"></div>
      `;

      const listContainer = colDiv.querySelector(`#kanbanCol_${col.id}`);
      colPosts.forEach(post => {
        const itemCard = document.createElement("div");
        itemCard.style.background = "#ffffff";
        itemCard.style.border = "1px solid var(--border-color)";
        itemCard.style.borderRadius = "6px";
        itemCard.style.padding = "12px";
        itemCard.style.boxShadow = "0 1px 3px rgba(0,0,0,0.05)";
        const cardTitle = post.title || (post.taskId ? `[Task #${post.taskId}] ${post.content.slice(0, 25)}...` : (post.content.length > 25 ? post.content.slice(0, 25) + "..." : post.content));
        itemCard.innerHTML = `
          <div class="u-mb-8" style="border-bottom:1px solid var(--bg-main); padding-bottom:6px;">
            <div class="u-flex u-jc-between u-ai-center u-mb-4">
              <div class="u-flex u-ai-center u-gap-4 u-wrap">
                <span class="badge" style="background:var(--primary); color:#fff; font-size:calc(10px * var(--fs-scale, 1)); padding:2px 6px;">#${escapeHtml(post.channel || "전체")}</span>
                ${post.taskId ? `<span class="badge" style="background:#7c3aed; color:#fff; font-size:calc(10px * var(--fs-scale, 1)); padding:2px 6px;">Task #${escapeHtml(post.taskId)}</span>` : ""}
              </div>
              <span class="u-c-muted" style="font-size:calc(11px * var(--fs-scale, 1));">${escapeHtml((post.date || "").split(" ")[0])}</span>
            </div>
            <div class="kanban-card-title" style="font-size:calc(13px * var(--fs-scale, 1)); font-weight:800; color:var(--primary, var(--tint-info-text)); line-height:1.45; word-break:keep-all;">
              📌 ${escapeHtml(cardTitle)}
            </div>
          </div>
          <div class="u-fs-115 u-c-sub u-mb-10" style="line-height:1.55; max-height:60px; overflow:hidden; text-overflow:ellipsis; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical;">${escapeHtml(post.content)}</div>
          <div class="u-flex u-jc-between u-ai-center u-fs-xs u-c-muted" style="border-top:1px dashed var(--border-color); padding-top:6px;">
            <span class="u-semibold">👤 ${escapeHtml(post.author)}</span>
            <select class="u-fs-xs u-r-4 u-bd u-bold u-bg-card u-c-main" data-change="NoticeCommManager.updatePostStatus" data-change-args="${UiEvents.args(String(post.id), "$value")}" style="padding:2px 6px;">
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
    summaryBox.style.background = "linear-gradient(135deg, var(--text-main), var(--text-main))";
    summaryBox.style.color = "#fff";
    summaryBox.style.borderRadius = "8px";
    summaryBox.style.padding = "14px 18px";
    summaryBox.innerHTML = `
      <div class="u-flex u-jc-between u-ai-center u-mb-6">
        <span class="u-bold u-c-primary" style="font-size:var(--fs-md, 14px);">⏱️ 프로젝트 일일 스탠드업 &amp; 블로커 현황판</span>
        <span class="u-fs-xs u-c-muted">기준일자: ${escapeHtml(projectConfig.reportDate || "2026-06-30")}</span>
      </div>
      <div class="u-flex u-gap-16 u-fs-sm" style="color:var(--border-color);">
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
        <div class="u-flex u-ai-center u-jc-center u-fs-sm u-bold u-noshrink" style="width:28px; height:28px; border-radius:50%; background:var(--primary); color:#fff;">
          ${pIdx + 1}
        </div>
        <div class="u-flex1 u-bg-card u-bd u-r-6" style="padding:12px 14px; box-shadow:0 1px 3px rgba(0,0,0,0.04);">
          <div class="u-flex u-jc-between u-mb-4">
            <div>
              <strong class="u-c-primary u-fs-base">${escapeHtml(post.author)}</strong>
              <span class="u-fs-xs u-c-muted u-ml-4">(${escapeHtml(post.role || "")})</span>
              ${post.taskId ? `<span class="badge u-ml-6" style="background:#7c3aed; color:#fff; font-size:calc(10px * var(--fs-scale, 1));">#WBS-${escapeHtml(post.taskId)}</span>` : ""}
            </div>
            <span class="u-fs-xs u-c-muted">${escapeHtml(post.date)}</span>
          </div>
          <div class="u-c-sub" style="font-size:calc(12px * var(--fs-scale, 1)); line-height:1.6;">${escapeHtml(post.content)}</div>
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

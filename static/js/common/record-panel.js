// =============================================================================
// 목록 오른쪽 상세 패널 (요구사항 · VOC · 산출물 — WBS 상세 패널과 같은 모양 · 같은 조작)
// -----------------------------------------------------------------------------
//  - 행 끝 [▯] 버튼이나 행의 빈 곳을 누르면 열림, Esc 로 닫힘, Ctrl+Enter = 입력 중인 칸 저장
//  - 고친 값은 표와 같은 길(UiH.set)로 바로 반영 → 표 · 대시보드 · 저장이 함께 갱신
//  - 새 목록을 붙이려면 RecordPanel.SCHEMAS 에 정의 하나만 추가하고,
//    그 목록의 표 그리기 끝에서 RecordPanel.decorate("<종류>") 를 부르면 됨
//  - 한 배열이 아닌 자료(예: 회의 안의 Action Item)는 rows() · keyOf() · save() 를 정의
//    (행에는 data-rec-idx 대신 data-rec-key="<ID>")
// =============================================================================
var RecordPanel = {
  SCHEMAS: {
    req: {
      data: "reqMasterData", tab: "tab-req", tbody: "reqMasterTableBody", label: "요구사항",
      after: ["renderReqMasterTable", "renderDashboard", "renderPhaseMatrix", "persistChanges"],
      title: r => r.name, fields: [
        { k: "id", l: "ID" }, { k: "origin", l: "구분", opts: ["초기", "추가"] }, { k: "system", l: "서브시스템", type: "system" },
        { k: "name", l: "요구사항", type: "textarea", wide: true },
        { k: "detail", l: "상세 내역", type: "textarea", wide: true },
        { k: "type", l: "유형", opts: Metrics.REQ_TYPES },
        { k: "priority", l: "우선순위", opts: ["긴급", "상", "중", "하"] },
        { k: "accept", l: "수용 여부", opts: ["수용", "불가", "검토중"] },
        { k: "status", l: "진행 상태", opts: ["진행전", "진행", "완료", "보류", "삭제"] },
        { k: "srcVoc", l: "출처 VOC", ro: true, show: r => r.origin === "추가" }],
      extra: r => {
        const tasks = (wbsData || []).filter(t => t.reqId && t.reqId === r.id && t.isLeaf);
        const avg = tasks.length ? Math.round(tasks.reduce((a, t) => a + (parseFloat(t.aProg) || 0), 0) / tasks.length) : 0;
        return `<div class="rec-section"><div class="rec-section-title">🔗 연결된 Task <b>${tasks.length}</b> · 평균 실적 <b>${avg}%</b></div>`
          + (tasks.length ? `<ul class="rec-list">${tasks.slice(0, 12).map(t => `<li><code>${escapeHtml(t.id)}</code> ${escapeHtml(t.name || "")} <b>${parseFloat(t.aProg) || 0}%</b></li>`).join("")}</ul>` : `<div class="rec-empty">연결된 Task 가 없습니다.</div>`) + `</div>`;
      }
    },
    defect: {
      data: "defectData", rows: () => (typeof defectData !== "undefined" && Array.isArray(defectData) ? defectData : []), tab: "tab-defects", tbody: "defectTableBody", label: "테스트 결함",
      after: ["SimpleDefects.render", "renderDashboard", "renderPhaseMatrix", "persistChanges"],
      save: (row, field, value) => {
        if (typeof SimpleDefects !== "undefined") SimpleDefects.updateField(row._uid || row.id, field, value);
        else row[field] = value;
      },
      title: r => r.title || "(제목 없음)",
      fields: [
        { k: "id", l: "ID", ro: true },
        { k: "system", l: "서브시스템", type: "system" },
        { k: "testStage", l: "테스트 구분", opts: ["단위테스트", "통합테스트", "UAT(현업)", "시운전"] },
        { k: "requester", l: "요청자" },
        { k: "regDate", l: "접수일", type: "date" },
        { k: "dueDate", l: "완료목표일", type: "date" },
        { k: "defectJudge", l: "판정", opts: ["미판정", "결함(심각)", "결함(일반)", "개선요청", "설명종결", "이슈"] },
        { k: "defectStatus", l: "진행 상태", opts: ["진행전", "진행", "완료", "보류", "삭제"] },
        { k: "title", l: "결함 제목", type: "textarea", wide: true },
        { k: "detail", l: "상세 내역", type: "textarea", wide: true },
        { k: "closedDate", l: "완료일", type: "date" },
        { k: "reproSteps", l: "원인 · 조치 결과", type: "textarea", wide: true }
      ]
    },
    actionItem: {
      tab: "tab-meeting", tbody: "simpleActionBody", label: "Action Item",
      rows: () => (typeof SimpleEnhancements !== "undefined" ? SimpleEnhancements.collectAllActions() : []),
      keyOf: r => `${r.meetingId}__${r.idx}`,
      after: ["MeetingManager.renderActionItemsTracker", "SimpleEnhancements.updateActionBadge", "persistChanges"],
      save: (row, field, value) => {
        const m = (meetingsData || []).find(x => x && x.id === row.meetingId);
        if (!m) return;
        const items = Array.isArray(m.actionItems) ? m.actionItems : (Array.isArray(m.actions) ? m.actions : []);
        const a = items[row.idx];
        if (!a) return;
        if (field === "title") a.title = value;
        else if (field === "owner") { a.owner = value; a.assignee = value; }
        else if (field === "due") { a.dueDate = value; a.targetDate = value; }
        else if (field === "statusText") { a.done = (value === "완료"); a.status = a.done ? "완료" : "진행중"; }
        else if (field === "note") a.note = value;
      },
      title: r => r.title || "(내용 없음)",
      fields: [
        { k: "system", l: "서브시스템", ro: true },
        { k: "meetingTitle", l: "출처 회의", ro: true },
        { k: "meetingDate", l: "회의일자", ro: true },
        { k: "title", l: "Action Item 내용", type: "textarea", wide: true },
        { k: "owner", l: "담당자" },
        { k: "due", l: "완료목표일", type: "date" },
        { k: "statusText", l: "진행 상태", opts: ["진행전", "완료"] },
        { k: "note", l: "비고 / 조치 내용", type: "textarea", wide: true }
      ]
    },
    voc: {
      data: "vocData", tab: "tab-voc", tbody: "vocTableBody", label: "VOC",
      after: ["renderVocTable", "renderDashboard", "renderPhaseMatrix", "persistChanges"],
      save: (row, field, value) => VocRules.set(vocData.indexOf(row), field, value),
      title: r => r.title, fields: [
        { k: "id", l: "ID", ro: true }, { k: "system", l: "서브시스템", type: "system" },
        { k: "priority", l: "우선순위", opts: ["긴급", "상", "중", "하"] },
        { k: "title", l: "제목 · 내용", type: "textarea", wide: true },
        { k: "detail", l: "상세 내역", type: "textarea", wide: true },
        { k: "requester", l: "요청자" },
        { k: "vocType", l: "판정", opts: Metrics.VOC_JUDGE },
        { k: "status", l: "진행 상태", opts: ["진행전", "진행", "완료", "보류", "삭제"] },
        { k: "reqDate", l: "접수일", type: "date" }, { k: "targetDate", l: "완료목표일", type: "date" },
        { k: "action", l: "조치 내용", type: "textarea", wide: true }],
      extra: () => ""
    },
    patch: {
      data: "patchData", rows: () => (typeof SimplePatch !== "undefined" ? SimplePatch._list() : []), tab: "tab-patch", tbody: "patchTableBody", label: "패치",
      after: ["SimplePatch.render", "persistChanges"],
      save: (row, field, value) => {
        if (typeof SimplePatch !== "undefined") SimplePatch.updateField(row._uid || row.id, field, value);
        else row[field] = value;
      },
      title: r => String(r.content || "").split("\n")[0] || "(패치 내용 없음)",
      fields: [
        { k: "id", l: "ID" },
        { k: "date", l: "패치일자", type: "date" },
        { k: "system", l: "서브시스템", type: "system" },
        { k: "status", l: "진행 상태", opts: ["", "완료", "보류", "취소"] },
        { k: "content", l: "패치 내용 (여러 줄 입력 가능)", type: "textarea", wide: true },
        { k: "detail", l: "상세 내역", type: "textarea", wide: true },
        { k: "sourceType", l: "출처 구분", ro: true, show: r => !!r.sourceType },
        { k: "sourceId", l: "출처 ID", ro: true, show: r => !!r.sourceId }
      ],
      extra: r => {
        const targets = Array.isArray(r.targets) ? r.targets : [];
        const allT = (typeof SimplePatch !== "undefined" && SimplePatch.TARGETS) ? SimplePatch.TARGETS : ["BATCH", "UI", "데이터집계"];
        const key = r._uid || r.id || "";
        return `<div class="rec-section"><div class="rec-section-title">🏷️ 패치대상 (복수 선택)</div><div class="patch-tgt-wrap" style="justify-content:flex-start;gap:6px;">`
          + allT.map(t => `<button type="button" class="patch-tgt-chip${targets.includes(t) ? " is-on" : ""}" data-click="SimplePatch.toggleTarget" data-click-args="${UiEvents.args(key, t)}">${escapeHtml(t)}</button>`).join("")
          + `</div></div>`;
      }
    },
    deliv: {
      data: "deliverablesData", tab: "tab-deliverables", tbody: "deliverablesTableBody", label: "산출물",
      after: ["renderDeliverablesTable", "renderDashboard", "renderPhaseMatrix", "persistChanges"],
      title: r => r.name, noId: true, fields: [
        { k: "name", l: "산출물명", type: "textarea", wide: true }, { k: "system", l: "서브시스템", type: "system" },
        { k: "phase", l: "Phase", type: "distinct" }, { k: "round", l: "차수", type: "distinct" },
        { k: "manager", l: "담당자" }, { k: "status", l: "상태", opts: ["작성전", "작성중", "검토요청", "보완완료"] },
        { k: "pDate", l: "계획일", type: "date" }, { k: "aDate", l: "제출일", type: "date" },
        { k: "remarks", l: "비고", type: "textarea", wide: true }]
    },
    // Action Item: 회의 안에 들어 있는 자료 — 추가는 회의록 작성에서만, 여기서는 수정
    action: {
      tab: "tab-meeting", tbody: "aiTrackerTableBody", label: "Action Item",
      rows: () => (meetingsData || []).reduce((a, m) => a.concat(m.actionItems || []), []),
      keyOf: r => String(r.id),
      save: (row, field, value) => MeetingManager.updateActionItemField(row.id, field, value),
      title: r => r.title, fields: [
        { k: "id", l: "ID", ro: true }, { k: "status", l: "진행 상태", opts: ["진행전", "진행중", "완료", "삭제"] },
        { k: "title", l: "Action Item 명칭", type: "textarea", wide: true },
        { k: "content", l: "세부 Task 내용", type: "textarea", wide: true },
        { k: "requester", l: "요청자" }, { k: "assignee", l: "담당자" },
        { k: "targetDate", l: "완료목표일", type: "date" }],
      extra: r => {
        const m = (meetingsData || []).find(x => (x.actionItems || []).indexOf(r) !== -1);
        if (!m) return "";
        return `<div class="rec-section"><div class="rec-section-title">🗓️ 연계 회의</div>
          <div class="rec-meeting"><b>${escapeHtml(m.title || "-")}</b> <span>${escapeHtml(m.date || "")}</span>
          <button type="button" class="btn btn-xs" data-btn="nav" data-click="MeetingManager.openMinutesFromPanel" data-click-args="${UiEvents.args(String(m.id))}">📝 회의록 열기</button></div>
          <div class="rec-empty">새 Action Item 은 회의록 작성 화면에서 추가합니다.</div></div>`;
      }
    }
  },
  _kind: null, _ref: null,
  // 지금 패널에 열린 행 (자료 그 자체)
  row() { return this._ref; },

  arr(kind) { const s = this.SCHEMAS[kind]; return s.rows ? s.rows() : UiH._array(s.data); },
  // 행 표시값(data-rec-key 또는 data-rec-idx) → 자료
  _token(tr) { return tr.getAttribute("data-rec-key") !== null ? tr.getAttribute("data-rec-key") : tr.getAttribute("data-rec-idx"); },
  _find(kind, token) {
    const s = this.SCHEMAS[kind], a = this.arr(kind);
    if (s.keyOf) return a.find(r => s.keyOf(r) === String(token));
    return a[parseInt(token, 10)];
  },
  _isRow(kind, tr) {
    if (this._kind !== kind || !this._ref) return false;
    const s = this.SCHEMAS[kind], t = this._token(tr);
    if (t === null) return false;
    return s.keyOf ? s.keyOf(this._ref) === t : parseInt(t, 10) === this.idx();
  },
  // 열린 행의 위치. 저장 · 다시 읽기로 자료가 새 객체가 되면 같은 ID 의 행을 다시 잡음
  idx() {
    const a = this._kind ? this.arr(this._kind) : null;
    if (!a || !this._ref) return -1;
    let i = a.indexOf(this._ref);
    const s = this.SCHEMAS[this._kind];
    if (i < 0 && s.keyOf) { const k = s.keyOf(this._ref); i = a.findIndex(r => s.keyOf(r) === k); if (i >= 0) this._ref = a[i]; }
    return i;
  },
  isOpen() { const p = document.getElementById("recPanel"); return !!(p && !p.hidden); },
  _panel() {
    let p = document.getElementById("recPanel");
    if (p) return p;
    p = document.createElement("aside");
    p.id = "recPanel"; p.className = "neo-detail rec-panel"; p.hidden = true;
    document.body.appendChild(p);
    return p;
  },

  open(kind, idx) {
    const s = this.SCHEMAS[kind];
    const row = s && this._find(kind, idx);
    if (!row) return;
    if (this.isOpen() && this._ref === row) return this.close();   // 같은 행을 다시 누르면 닫기
    if (typeof WbsDetail !== "undefined" && WbsDetail.isOpen()) WbsDetail.close();
    this._kind = kind; this._ref = row;
    this.render();
  },
  openAndFocus(kind, idx, fieldKey) {
    const s = this.SCHEMAS[kind];
    const row = s && this._find(kind, idx);
    if (!row) return;
    if (typeof WbsDetail !== "undefined" && WbsDetail.isOpen()) WbsDetail.close();
    this._kind = kind; this._ref = row;
    this.render();
    if (fieldKey) {
      const p = document.getElementById("recPanel");
      const el = p && p.querySelector(`[data-rec-field="${fieldKey}"]`);
      if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
  },
  close() {
    const p = document.getElementById("recPanel");
    if (p) p.hidden = true;
    document.body.classList.remove("rec-panel-open");
    const k = this._kind;
    this._kind = null; this._ref = null;
    if (k) this.mark(k);
  },
  // 패널에서 고친 값: 표와 같은 길로 반영 (자료가 새 객체로 바뀌어도 같은 행을 따라감)
  set(field, value) {
    const i = this.idx();
    if (i < 0) return this.close();
    const s = this.SCHEMAS[this._kind];
    const tblMap = { req: "reqMasterTable", defect: "defectTable", voc: "vocTable", patch: "patchTable", dep: "depTable", action: "aiTrackerTable" };
    const gpTable = tblMap[this._kind];
    const rowBefore = this.row();
    const prevVal = rowBefore && rowBefore[field] !== undefined && rowBefore[field] !== null ? String(rowBefore[field]) : "";
    if (gpTable && rowBefore && typeof GridPaste !== "undefined" && typeof GridPaste.markRowEdit === "function") {
      GridPaste.markRowEdit(gpTable, rowBefore, field, prevVal, value);
    }
    if (s.save) {
      s.save(this._ref, field, value);
      if (this._kind === "voc" && typeof renderVocTable === "function") renderVocTable();
      else if (this._kind === "patch" && typeof SimplePatch !== "undefined" && SimplePatch.render) SimplePatch.render();
    } else {
      UiH.set(s.data, i, field, value, ...s.after);
    }
    if (gpTable && typeof GridPaste !== "undefined" && typeof GridPaste.checkDuplicates === "function") {
      setTimeout(() => GridPaste.checkDuplicates(gpTable), 0);
    }
    this.render();
  },
  // Ctrl+Enter: 입력 중인 칸을 바로 반영
  commit() {
    const act = document.activeElement;
    if (act && this._panel().contains(act) && (act.tagName === "INPUT" || act.tagName === "TEXTAREA" || act.tagName === "SELECT")) {
      act.dispatchEvent(new Event("change", { bubbles: true }));
      if (typeof showToast === "function") showToast("💾 반영했습니다.");
    }
  },

  _input(s, f, row) {
    const v = row[f.k] === undefined || row[f.k] === null ? "" : String(row[f.k]);
    const ch = `data-change="RecordPanel.set" data-change-args="${UiEvents.args(f.k, "$value")}"`;
    if (f.type === "textarea") return `<textarea rows="5" data-rec-field="${escapeAttr(f.k)}" ${ch}>${escapeHtml(v)}</textarea>`;
    let opts = f.opts;
    if (f.type === "system") opts = (subsystemsMeta || []).map(m => m.name);
    if (f.type === "distinct") opts = [...new Set(this.arr(this._kind).map(r => r[f.k]).filter(Boolean))];
    if (opts) {
      const list = opts.indexOf(v) === -1 && v ? [v].concat(opts) : opts;
      return `<select ${ch}>${list.map(o => `<option value="${escapeAttr(o)}"${o === v ? " selected" : ""}>${escapeHtml(o)}</option>`).join("")}</select>`;
    }
    return `<input type="${f.type === "date" ? "date" : "text"}" value="${escapeAttr(v)}"${f.ro ? " readonly" : ""} ${ch}>`;
  },
  // 최종 수정한 사람 · 시각 (저장할 때 붙음 — 화면 SyncManager._stampRows · 서버 store.self_stamp)
  updHtml(row) {
    if (!row || !row._updBy) return "";
    return `<div class="rec-upd">${escapeHtml(I18N.tf("최종 수정: {who} · {at}", { who: row._updBy, at: DayUtil.show(row._upd || "") }))}</div>`;
  },
  render() {
    const p = this._panel();
    const s = this.SCHEMAS[this._kind];
    if (!s || !this._ref || this.idx() < 0) return this.close();
    const row = this._ref;
    const act = document.activeElement;
    const focusKey = act && p.contains(act) ? act.getAttribute("data-change-args") : null;
    const lock = s.data ? Permission.rowEditMode(s.data, row) : null;   // 멤버: 상태 칸만 · 못 고치는 행: 모두 잠금
    const html = `
      <div class="neo-detail-head">
        <div class="neo-detail-title"><code>${escapeHtml(s.noId || !row.id ? s.label : row.id)}</code> <b>${escapeHtml(String(s.title(row) || "").slice(0, 40))}</b>
          ${(row.defectStatus || row.status) ? `<span class="status-tag rec-status">${escapeHtml(row.defectStatus || row.status)}</span>` : ""}</div>
        <div class="neo-detail-nav"><button type="button" class="btn btn-xs" data-btn="cancel" data-click="RecordPanel.close" title="닫기 (Esc)">✕</button></div>
      </div>
      <div class="neo-detail-body">
        <div class="neo-grid2">${s.fields.filter(f => !f.show || f.show(row)).map(f => `<label class="neo-field${f.wide ? " neo-field-wide" : ""}"><span>${f.l}</span>${this._input(s, f, row)}</label>`).join("")}</div>
        ${s.extra ? s.extra(row) : ""}
        ${this.updHtml(row)}
        <div class="rec-hint">Esc 닫기 · Ctrl+Enter 입력 중인 칸 반영</div>
      </div>`;
    p.innerHTML = lock === null ? html : RowLock.html(s.data, html, lock);
    p.hidden = false;
    document.body.classList.add("rec-panel-open");
    if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(p);
    if (focusKey) { const el = p.querySelector(`[data-change-args='${focusKey}']`); if (el) el.focus(); }
    this.mark(this._kind);
  },

  // 상세 내역(detail) 인라인 열 접기/펼치기 상태 (기본값: 접힘)
  _detailOpen: {},
  DETAIL_TABLES: ["reqMasterTable", "vocTable", "defectTable", "patchTable", "depTable"],
  isDetailOpen(tableId) { return !!this._detailOpen[tableId]; },
  toggleDetailCol(tableId, forceOpen) {
    if (!tableId) return;
    const next = typeof forceOpen === "boolean" ? forceOpen : !this._detailOpen[tableId];
    this._detailOpen[tableId] = next;
    this.syncDetailCol(tableId);
    if (typeof GridPaste !== "undefined") {
      if (GridPaste.clearSelection) GridPaste.clearSelection();
      if (next && GridPaste.checkDuplicates) GridPaste.checkDuplicates(tableId);
    }
  },
  syncDetailCol(tableId) {
    const tbl = document.getElementById(tableId);
    if (!tbl) return;
    const open = this.isDetailOpen(tableId);
    tbl.classList.toggle("detail-collapsed", !open);
    const trTxt = s => (typeof I18N !== "undefined" && I18N.lang === "en") ? I18N.t(s) : s;
    document.querySelectorAll(`.lt-detail-toggle[data-detail-toggle="${tableId}"]`).forEach(btn => {
      btn.classList.toggle("active", open);
      btn.setAttribute("aria-pressed", open ? "true" : "false");
      btn.textContent = trTxt(open ? "✓ 상세 내역" : "상세 내역");
      btn.title = trTxt(open ? "제목 옆 상세 내역 열을 다시 접습니다" : "제목 옆 상세 내역 열을 펼쳐 봅니다");
    });
    const svgOpen = '<svg class="iostar-ico ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 17l5-5-5-5"/><path d="M6 17l5-5-5-5"/></svg>';
    const svgClose = '<svg class="iostar-ico ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 17l-5-5 5-5"/><path d="M18 17l-5-5 5-5"/></svg>';
    const titleTh = tbl.querySelector("thead th.lt-c-title");
    if (titleTh) {
      let thBtn = titleTh.querySelector(".lt-detail-th-btn");
      if (!thBtn) {
        thBtn = document.createElement("button");
        thBtn.type = "button";
        thBtn.className = "lt-detail-th-btn";
        thBtn.setAttribute("data-detail-toggle", tableId);
        titleTh.appendChild(thBtn);
      }
      thBtn.classList.toggle("is-open", open);
      thBtn.setAttribute("aria-pressed", open ? "true" : "false");
      thBtn.setAttribute("aria-label", trTxt(open ? "상세 내역 접기" : "상세 내역 펼치기"));
      thBtn.title = trTxt(open ? "상세 내역 접기" : "상세 내역 펼치기");
      thBtn.innerHTML = open ? svgClose : svgOpen;
    }
    const detailTh = tbl.querySelector("thead th.lt-c-detail");
    if (detailTh) {
      let dBtn = detailTh.querySelector(".lt-detail-th-btn");
      if (!dBtn) {
        dBtn = document.createElement("button");
        dBtn.type = "button";
        dBtn.className = "lt-detail-th-btn is-open";
        dBtn.setAttribute("data-detail-toggle", tableId);
        detailTh.appendChild(dBtn);
      }
      dBtn.setAttribute("aria-label", trTxt("상세 내역 접기"));
      dBtn.title = trTxt("상세 내역 접기");
      dBtn.innerHTML = svgClose;
    }
    const tbody = tbl.tBodies && tbl.tBodies[0];
    if (tbody) {
      tbody.querySelectorAll("tr > td[colspan]").forEach(td => {
        if (!td.dataset.baseColspan) td.dataset.baseColspan = String(td.colSpan || 1);
        const base = parseInt(td.dataset.baseColspan, 10) || 1;
        if (base > 1) td.colSpan = open ? base : Math.max(1, base - 1);
      });
    }
    if (typeof ColResize !== "undefined") ColResize.syncVisibleWidth(tbl);
  },

  // 표 그리기 끝에서 부름: 행 끝 [▯] 버튼과 열린 행 표시
  decorate(kind) {
    const s = this.SCHEMAS[kind];
    const tb = s && document.getElementById(s.tbody);
    if (!tb) return;
    // 상세 패널 아이콘이 붙는 모든 표의 마지막 헤더에 '상세' 타이틀 자동 표시 및 정렬
    const tbl = tb.closest ? tb.closest("table") : null;
    if (tbl) {
      const ths = tbl.querySelectorAll("thead tr:last-child th");
      const lastTh = ths.length ? ths[ths.length - 1] : null;
      if (lastTh) {
        const curTxt = String(lastTh.textContent || "").trim();
        if (curTxt && curTxt.indexOf("상세") === -1) {
          lastTh.textContent = "상세 · " + curTxt.replace(/·/g, " · ").replace(/\s+/g, " ").trim();
        } else if (!curTxt) {
          lastTh.textContent = "상세";
        }
        lastTh.classList.add("rec-act-th");
      }
    }
    tb.querySelectorAll(":scope > tr").forEach(tr => {
      const i = this._token(tr);
      if (i === null || i === "" || tr.querySelector(".rec-open-btn")) return;
      const td = tr.lastElementChild;
      if (!td) return;
      td.classList.add("rec-act-td");
      const btnHtml = `<button type="button" class="btn-xs rec-open-btn wbs-open-btn" title="상세 열기 (오른쪽 패널) — 행의 빈 곳을 눌러도 열림" data-click="RecordPanel.open" data-click-args="${UiEvents.args(kind, s.keyOf ? i : parseInt(i, 10))}"><svg class="iostar-ico ico-solo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16"/></svg></button>`;
      const pair = td.querySelector(".lt-act-pair");
      if (pair) pair.insertAdjacentHTML("afterbegin", btnHtml);
      else td.insertAdjacentHTML("afterbegin", btnHtml);
    });
    if (tbl && this.DETAIL_TABLES.indexOf(tbl.id) !== -1) this.syncDetailCol(tbl.id);
    this.mark(kind);
  },
  mark(kind) {
    const s = this.SCHEMAS[kind];
    const tb = s && document.getElementById(s.tbody);
    if (!tb) return;
    tb.querySelectorAll(":scope > tr").forEach(tr => tr.classList.toggle("neo-sel", this._isRow(kind, tr)));
  }
};
window.RecordPanel = RecordPanel;

// 상세 내역 열 접기/펼치기 버튼 위임
document.addEventListener("click", e => {
  const dtBtn = e.target && e.target.closest ? e.target.closest("[data-detail-toggle]") : null;
  if (dtBtn) {
    e.preventDefault();
    e.stopPropagation();
    RecordPanel.toggleDetailCol(dtBtn.getAttribute("data-detail-toggle"));
    return;
  }
});
// 행의 빈 곳(입력칸 · 버튼 밖)을 누르면 상세 패널
document.addEventListener("click", e => {
  const td = e.target && e.target.closest ? e.target.closest("td") : null;
  if (!td || e.target.closest("input, select, textarea, button, a, label, [data-click]")) return;
  const tr = td.parentElement, tb = tr && tr.parentElement;
  const kind = tb && Object.keys(RecordPanel.SCHEMAS).find(k => RecordPanel.SCHEMAS[k].tbody === tb.id);
  const i = kind ? RecordPanel._token(tr) : null;
  if (i !== null && i !== "") RecordPanel.open(kind, i);
});
// Esc 닫기 · Ctrl+Enter 반영
document.addEventListener("keydown", e => {
  if (!RecordPanel.isOpen()) return;
  if (e.key === "Escape") { const pal = document.getElementById("gPalette"); if (pal && !pal.hidden) return; RecordPanel.close(); }
  else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); RecordPanel.commit(); }
});
// 그 목록 화면을 떠나면 닫기
(function watchPanes() {
  const start = () => Object.keys(RecordPanel.SCHEMAS).forEach(k => {
    const pane = document.getElementById(RecordPanel.SCHEMAS[k].tab);
    if (pane) new MutationObserver(() => { if (RecordPanel._kind === k && !pane.classList.contains("active")) RecordPanel.close(); })
      .observe(pane, { attributes: true, attributeFilter: ["class"] });
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();

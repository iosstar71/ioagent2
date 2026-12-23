// =============================================================================
// 패치 목록 관리 (PatchList)
// -----------------------------------------------------------------------------
//  - 필드: 패치일자(patchDate), 서브시스템(system), 패치 제목(title),
//          패치대상(targets: ["BATCH", "UI", "데이터집계"] 복수 선택),
//          상태(status: 진행전 · 완료 · 보류 · 취소 — 빈 값도 진행전으로 읽음)
//  - 요구사항(REQ)·VOC·결함 목록에서 🚀 버튼으로 패치내용 자동 복사 지원
//  - 대시보드(SimpleDashboardV2) 및 주간보고(Excel·Word·메일)에 금주/이후 패치 자동 연동
// =============================================================================
var PatchList = {
  TARGETS: ["BATCH", "UI", "데이터집계"],
  STATUSES: ["완료", "보류", "취소"],
  // 진행전 = 빈 값(예전 자료) 또는 "진행전"
  pending(r) { return !r.status || r.status === "진행전"; },
  _filter: { domain: "ALL", system: "ALL", target: "ALL", status: "ALL", q: "" },

  _list() {
    if (typeof patchData === "undefined" || !Array.isArray(patchData)) window.patchData = [];
    return patchData;
  },

  _today() {
    if (typeof projectConfig !== "undefined" && projectConfig.reportDate) return String(projectConfig.reportDate).slice(0, 10);
    return DayUtil.today();
  },

  _nextId(sys) {
    if (typeof buildNextEntityId === "function") {
      try {
        const gen = buildNextEntityId("pat", sys || (this._systems()[0] || ""));
        if (gen) return gen;
      } catch (e) {}
    }
    const list = this._list();
    let mx = 0;
    list.forEach(r => {
      const m = String(r.id || "").match(/(\d+)$/);
      if (m) mx = Math.max(mx, parseInt(m[1], 10));
    });
    return "PAT-" + String(mx + 1).padStart(3, "0");
  },

  _systems() {
    if (typeof getManagedSubsystems === "function") {
      const s = getManagedSubsystems();
      if (s && s.length) return s;
    }
    if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
      return subsystemsMeta.map(s => s.code || s.name).filter(Boolean);
    }
    return [];
  },

  _weekRange(refDate) {
    // 금주 = 주간보고와 같은 보고 주차 (프로젝트 주 시작 요일 기준)
    const base = String(refDate || this._today()).slice(0, 10);
    const w = WeeklyReportManager.findWeekForDate(base);
    return w ? { start: w.startDate, end: w.endDate } : { start: base, end: base };
  },

  // 기준 주차(start~end)에 따른 금주 진행 패치 / 이후 패치 계획 분리
  forWeek(weekStart, weekEnd, allowedSystems) {
    const list = this._list().slice();
    const hasScope = Array.isArray(allowedSystems) && allowedSystems.length > 0;
    const inScope = r => !hasScope || !r.system || allowedSystems.includes(r.system);
    const range = (weekStart && weekEnd) ? { start: String(weekStart).slice(0, 10), end: String(weekEnd).slice(0, 10) } : this._weekRange();
    const scoped = list.filter(inScope);
    const current = scoped
      .filter(r => r.patchDate && r.patchDate >= range.start && r.patchDate <= range.end)
      .sort((a, b) => String(a.patchDate || "").localeCompare(String(b.patchDate || "")));
    const planned = scoped
      .filter(r => r.patchDate && r.patchDate > range.end && r.status !== "취소")
      .sort((a, b) => String(a.patchDate || "").localeCompare(String(b.patchDate || "")));
    return { range, current, planned, all: scoped };
  },

  formatTargets(targets) {
    const arr = Array.isArray(targets) ? targets : (targets ? [targets] : []);
    return arr.length ? arr.join(", ") : "-";
  },

  // ---- 목록 규칙 (공통 기능 ListKit 이 부름 — 열 · 칸 · 붙여넣기 · 패널은 목록 정의 표 LISTS.patch) ----
  get STATUSES_ALL() { return ["진행전"].concat(this.STATUSES); },
  statusCls(v) { return "patch-st-sel " + (v === "완료" ? "patch-st-done" : v === "보류" ? "patch-st-hold" : v === "취소" ? "patch-st-cancel" : ""); },
  nextId() { return this._nextId(); },
  newRow(p) {
    const systems = this._systems();
    return Object.assign({ id: this._nextId(), patchDate: this._today(), system: this._filter.system !== "ALL" ? this._filter.system : (systems[0] || ""),
      title: "", detail: "", targets: ["UI"], status: "진행전", sourceType: "", sourceId: "", sourceUid: "" }, p, { targets: Array.isArray(p.targets) ? p.targets.slice() : ["UI"] });
  },
  add(prefill) { return ListKit.add("patch", prefill || {}); },
  set(r, field, val) {
    r[field] = val;
    if (field === "system") IdRules.renumberOnSystemChange("pat", r, val);
    persistChanges();
    if (field === "status" || field === "patchDate" || field === "system") this.render();
  },
  cellTargets(r) {
    const targets = Array.isArray(r.targets) ? r.targets : [];
    return `<div class="patch-tgt-wrap">${this.TARGETS.map(t => `<button type="button" class="patch-tgt-chip${targets.includes(t) ? " is-on" : ""}" data-patch-act="tgt" data-patch-id="${escapeAttr(r.id)}" data-patch-uid="${escapeAttr(r._uid || "")}" data-patch-val="${escapeAttr(t)}">${escapeHtml(t)}</button>`).join("")}</div>`;
  },
  cellSource(r) {
    this._resolveSourceId(r);
    return r.sourceType ? `<span class="patch-src-badge" title="${escapeAttr(r.sourceType + " " + (r.sourceId || ""))}">${escapeHtml(r.sourceType)}${r.sourceId ? ` · ${escapeHtml(r.sourceId)}` : ""}</span>` : `<span class="u-c-muted">-</span>`;
  },
  cellActions(r) { return `<button type="button" class="btn btn-danger btn-sm" data-click="ListKit.remove" data-click-args="${UiEvents.args("patch", ListKit.rk(r))}" title="삭제">×</button>`; },
  removeConfirm(r) { return I18N.tf("패치 항목 [{id}]을(를) 삭제하시겠습니까?", { id: r.id }); },

  // 요구사항 / VOC / 결함 → 패치 목록 복사 편의 기능
  _resolveSourceId(r) {
    if (!r || !r.sourceUid) return r ? (r.sourceId || "") : "";
    let src = null;
    if (r.sourceType === "요구사항" && typeof reqMasterData !== "undefined") src = reqMasterData.find(x => x && x._uid === r.sourceUid);
    else if (r.sourceType === "VOC" && typeof vocData !== "undefined") src = vocData.find(x => x && x._uid === r.sourceUid);
    else if (r.sourceType === "결함" && typeof defectData !== "undefined") src = defectData.find(x => x && x._uid === r.sourceUid);
    if (src && src.id && src.id !== r.sourceId) {
      const oldId = r.sourceId;
      r.sourceId = src.id;
      if (oldId && typeof r.title === "string" && r.title.startsWith(`[${oldId}] `)) {
        r.title = `[${src.id}] ` + r.title.slice(oldId.length + 3);
      }
    }
    return r.sourceId || "";
  },

  copyFrom(sourceType, system, sourceId, title, detail, sourceUid) {
    const prefix = sourceId ? `[${sourceId}] ` : "";
    const mainTitle = (title || "").trim() || (detail || "").trim();
    const content = (prefix + mainTitle).trim() || `${sourceType} 패치 항목`;
    const detailText = (detail && detail !== title) ? String(detail) : "";
    const item = ListKit.add("patch", {
      patchDate: this._today(),
      system: system || "",
      title: content,
      detail: detailText,
      targets: ["UI"],
      status: "진행전",
      sourceType: sourceType || "",
      sourceId: sourceId || "",
      sourceUid: sourceUid || ""
    }, { panel: false });
    if (typeof showToast === "function") {
      showToast(`🚀 패치 목록(${item.id})에 복사했습니다: ${content.slice(0, 42)}${content.length > 42 ? "…" : ""}`);
    }
    return item;
  },

  copyFromReq(idx) {
    const r = (typeof reqMasterData !== "undefined" && reqMasterData[idx]) || null;
    if (!r) return;
    if (typeof GridPaste !== "undefined" && !r._uid) r._uid = GridPaste.makeUid();
    this.copyFrom("요구사항", r.system, r.id, r.title || r.name || "", r.detail || r.spec || r.desc || "", r._uid || "");
  },

  copyFromVoc(idx) {
    const v = (typeof vocData !== "undefined" && vocData[idx]) || null;
    if (!v) return;
    if (typeof GridPaste !== "undefined" && !v._uid) v._uid = GridPaste.makeUid();
    this.copyFrom("VOC", v.system, v.id, v.title || "", v.detail || v.action || v.content || "", v._uid || "");
  },

  copyFromDefect(id) {
    const list = typeof defectData !== "undefined" && Array.isArray(defectData) ? defectData : [];
    const d = list.find(x => x && x._uid && x._uid === id) || list.find(x => String(x.id) === String(id));
    if (!d) return;
    if (typeof GridPaste !== "undefined" && !d._uid) d._uid = GridPaste.makeUid();
    this.copyFrom("결함", d.system, d.id, d.title || "", d.detail || d.action || d.cause || "", d._uid || "");
  },

  _find(key) {
    const list = this._list();
    return list.find(x => x && x._uid && x._uid === key) || list.find(x => x && x.id === key);
  },

  toggleTarget(id, target) {
    const r = this._find(id);
    if (!r) return;
    if (!Array.isArray(r.targets)) r.targets = [];
    const i = r.targets.indexOf(target);
    if (i >= 0) r.targets.splice(i, 1);
    else r.targets.push(target);
    if (typeof persistChanges === "function") persistChanges();
    this.render();
    if (typeof RecordPanel !== "undefined" && RecordPanel.isOpen && RecordPanel.isOpen() && RecordPanel._kind === "patch") RecordPanel.render();
  },

  setFilter(key, val) {
    this._filter[key] = val;
    this.render();
  },

  render() {
    const pane = document.getElementById("tab-patch");
    if (!pane) return;
    const esc = s => typeof escapeHtml === "function" ? escapeHtml(String(s == null ? "" : s)) : String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const list = this._list();
    const systems = this._systems();
    const f = this._filter;
    const wk = this.forWeek();

    // 도메인별 서브시스템 매핑
    const domMap = {};
    if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
      subsystemsMeta.forEach(s => { if (s.code) domMap[s.code] = s.domain || ""; });
    }
    const domains = [...new Set(Object.values(domMap).filter(Boolean))];

    const filtered = list.filter(r => {
      if (f.domain !== "ALL" && domMap[r.system] !== f.domain) return false;
      if (f.system !== "ALL" && r.system !== f.system) return false;
      if (f.target !== "ALL" && !(Array.isArray(r.targets) && r.targets.includes(f.target))) return false;
      if (f.status === "PENDING" && !PatchList.pending(r)) return false;
      else if (f.status !== "ALL" && f.status !== "PENDING" && r.status !== f.status) return false;
      if (f.q) {
        const q = f.q.toLowerCase();
        const hay = `${r.id || ""} ${r.patchDate || ""} ${r.system || ""} ${r.title || ""} ${r.detail || ""} ${r.sourceId || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      // 저장 전 신규 추가(NEW) 항목은 저장 누르기 전까지 맨 아래(마지막)에 유지
      const dirtyRows = (typeof GridPaste !== "undefined" && GridPaste._dirty && GridPaste._dirty.patchTable) ? GridPaste._dirty.patchTable.rows : null;
      const aNew = !!(dirtyRows && a._uid && dirtyRows.get(a._uid)?.kind === "new");
      const bNew = !!(dirtyRows && b._uid && dirtyRows.get(b._uid)?.kind === "new");
      if (aNew !== bNew) return aNew ? 1 : -1;
      if (aNew && bNew) return list.indexOf(a) - list.indexOf(b);
      // 정규 정렬: 패치일자 과거순(오름차순, 미입력은 뒤) → 서브시스템 → ID
      const da = a.patchDate || "9999-99-99", db = b.patchDate || "9999-99-99";
      return da.localeCompare(db)
        || String(a.system || "").localeCompare(String(b.system || ""), "ko")
        || String(a.id || "").localeCompare(String(b.id || ""), undefined, { numeric: true });
    });

    const cntDone = list.filter(r => r.status === "완료").length;
    const cntHold = list.filter(r => r.status === "보류").length;
    const cntCancel = list.filter(r => r.status === "취소").length;
    const cntPending = list.filter(r => this.pending(r)).length;

    const sysOpts = cur => {
      const opts = systems.slice();
      if (cur && !opts.includes(cur)) opts.unshift(cur);
      return `<option value="">-</option>` + opts.map(s => `<option value="${esc(s)}"${s === cur ? " selected" : ""}>${esc(s)}</option>`).join("");
    };

    // 행 그리기는 공통 목록 엔진(VList), 칸은 목록 정의 표의 열 정의(ListKit)
    const rowHtml = r => ListKit.row("patch", r, list.indexOf(r));

    const refDateStr = (typeof projectConfig !== "undefined" && projectConfig.reportDate) ? projectConfig.reportDate : this._today();
    const detailOpen = (typeof RecordPanel !== "undefined" && RecordPanel.isDetailOpen) ? RecordPanel.isDetailOpen("patchTable") : false;
    pane.innerHTML = `
      <div class="sub-header-bar">
        <div class="u-flex u-ai-center u-gap-10 u-wrap">
          <span class="sub-title">🚀 패치 목록 (Patch)</span><span class="neo-ph-desc">주차별 진행 패치 실적과 향후 패치 계획을 관리합니다. (요구사항·VOC·결함의 🚀 버튼으로 바로 복사 · 주간보고/대시보드 자동 반영)</span>
          <div class="current-date-badge">기준일: <b class="lbl-current-date">${esc(refDateStr)}</b></div>
        </div>
        <div class="u-flex u-gap-8 u-ai-center u-wrap">
          <button type="button" class="btn btn-sm" data-btn="excel-down" data-click="PatchList.exportExcel" title="현재 패치 목록을 엑셀로 다운로드합니다. 다운로드한 양식 그대로 편집 후 표에 Ctrl+V로 붙여넣을 수 있습니다.">📥 엑셀 다운로드 (패치)</button>
          <button type="button" class="btn btn-sm" data-btn="excel-up" data-click="PatchList.pickExcel" title="패치 목록 엑셀 파일을 불러와 반영합니다.">📤 엑셀 업로드 (패치)</button>
          <button type="button" class="btn btn-primary btn-sm" data-click="PatchList.add">+ 패치 추가</button>
          <div class="sync-toolbar neo-ph-sync" data-sync-keys="patchData" data-sync-label="패치">
            <span class="sync-state" data-sync-state>✓ 저장됨</span>
            <button type="button" class="btn btn-sm" data-btn="save" data-click="SyncManager.save" data-click-args='[["patchData"]]' title="패치 목록 변경사항을 저장합니다">💾 저장</button>
            <button type="button" class="btn btn-sm" data-btn="refresh" data-click="PatchList.render" title="패치 목록을 새로고침합니다">🔄 새로고침</button>
          </div>
          <button type="button" class="btn btn-sm" data-se-act="export-slide" data-se-val="patch" data-se-export="patch" title="패치 목록 전체를 페이지 자동 분할(9행/장) 파워포인트 장표로 내려받습니다">📑 장표 내보내기 (파워포인트)</button>
        </div>
      </div>

      <div class="filter-toolbar" id="patchFilterToolbar">
        ${domains.length ? `<div class="filter-item"><label class="u-bold">🗂️ 도메인별 조회:</label><select class="u-bold" id="patchDomainFilter" data-patch-filter="domain"><option value="ALL">전체 도메인</option>${domains.map(d => `<option value="${esc(d)}"${f.domain === d ? " selected" : ""}>${esc(d)}</option>`).join("")}</select></div>` : ""}
        <div class="filter-item"><label class="u-bold">🏢 서브시스템별 조회:</label><select id="patchSysFilter" data-patch-filter="system"><option value="ALL">전체 서브시스템 보기</option>${systems.map(s => `<option value="${esc(s)}"${f.system === s ? " selected" : ""}>${esc(s)}</option>`).join("")}</select></div>
        <div class="filter-item"><label class="u-bold">🏷️ 패치대상:</label><select id="patchTgtFilter" data-patch-filter="target"><option value="ALL">전체 대상</option>${this.TARGETS.map(t => `<option value="${esc(t)}"${f.target === t ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
        <div class="filter-item"><input type="text" id="patchSearchInput" value="${esc(f.q || "")}" placeholder="패치 내용·ID 검색..." style="width:165px;" data-patch-search="1"></div>
        <div class="filter-item">
          <span class="neo-chips" role="group" aria-label="상태 필터">
            <button type="button" class="neo-chip${f.status === "ALL" ? " active" : ""}" data-patch-st="ALL">전체 ${list.length}</button>
            <button type="button" class="neo-chip${f.status === "PENDING" ? " active" : ""}" data-patch-st="PENDING">진행전 ${cntPending}</button>
            <button type="button" class="neo-chip${f.status === "완료" ? " active" : ""}" data-patch-st="완료">완료 ${cntDone}</button>
            <button type="button" class="neo-chip${f.status === "보류" ? " active" : ""}" data-patch-st="보류">보류 ${cntHold}</button>
            <button type="button" class="neo-chip${f.status === "취소" ? " active" : ""}" data-patch-st="취소">취소 ${cntCancel}</button>
          </span>
        </div>
        <div class="filter-item"><span class="wbs-fold-group lt-fold-group" role="group" aria-label="항목펼치기"><span class="wbs-fold-lbl">항목펼치기 :</span><button type="button" class="neo-chip wbs-fold-chip lt-detail-toggle${detailOpen ? " active" : ""}" data-detail-toggle="patchTable" aria-pressed="${detailOpen ? "true" : "false"}" title="${detailOpen ? "제목 옆 상세 내역 열을 다시 접습니다" : "제목 옆 상세 내역 열을 펼쳐 봅니다"}">${detailOpen ? "✓ 상세 내역" : "상세 내역"}</button></span></div>
        <div class="filter-item u-ml-auto">
          <span class="list-summary">금주(${esc(wk.range.start)}~${esc(wk.range.end)}) <b>${wk.current.length}건</b> · 이후 계획 <b>${wk.planned.length}건</b></span>
        </div>
      </div>

      <div class="table-container grid-scroll">
        <table id="patchTable" class="list-table${detailOpen ? "" : " detail-collapsed"}">
          <thead></thead>
          <tbody id="patchTableBody"></tbody>
        </table>
      </div>
    `;
    // 화면 전체를 다시 그리므로 공통 머리줄 모양(PageHead)과 고정 칸 + 스크롤 칸(AppShell)을 다시 입힘
    PageHead.normalize(pane); AppShell.wrap(pane);
    ListKit.paintHead("patch", document.getElementById("patchTable"));
    VList.render("patchTableBody", filtered, {
      key: r => r.id, row: rowHtml,
      empty: `<tr><td colspan="${ListKit.cols("patch", "table").length}" class="u-tc u-c-muted u-p-15">등록된 패치 항목이 없습니다. 상단 <b>[+ 패치 추가]</b> 또는 요구사항·VOC·결함의 <b>🚀</b> 버튼으로 추가해 보세요.</td></tr>`,
      after: () => {
        if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("patchTable", ListKit.cols("patch", "table").length, "title", "+ 패치 내용 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)");
        RecordPanel.decorate("patch");
      }
    });
    ColResize.apply(pane);
    this._bind(pane);
  },

  // 엑셀: 열 = 목록 정의 표의 엑셀 열 (내려받은 양식 그대로 고쳐 [올리기] = 붙여넣기)
  exportExcel() { ListKit.exportExcel("patch"); },
  pickExcel() { ListKit.pickExcel("patch"); },

  _bind(pane) {
    if (pane._patchBound) return;
    pane._patchBound = true;
    pane.addEventListener("click", e => {
      const btn = e.target.closest("[data-patch-act]");
      if (btn) {
        const act = btn.getAttribute("data-patch-act"), id = btn.getAttribute("data-patch-uid") || btn.getAttribute("data-patch-id");
        if (act === "tgt") this.toggleTarget(id, btn.getAttribute("data-patch-val"));
        return;
      }
      const stBtn = e.target.closest("[data-patch-st]");
      if (stBtn) { this.setFilter("status", stBtn.getAttribute("data-patch-st")); return; }
    });
    pane.addEventListener("change", e => {
      const f = e.target.getAttribute && e.target.getAttribute("data-patch-filter");
      if (f) { this.setFilter(f, e.target.value); return; }
    });
    pane.addEventListener("input", e => {
      if (e.target.getAttribute && e.target.getAttribute("data-patch-search")) {
        this._filter.q = e.target.value;
        this.render();
        const inp = document.getElementById("patchSearchInput");
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    });
  }
};
window.PatchList = PatchList;

// 패치 목록 엑셀 영역 붙여넣기 — 열은 목록 정의 표(LISTS.patch.cols)
ListKit.registerPaste("patch");

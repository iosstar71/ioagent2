// =============================================================================
// 패치 목록 관리 (SimplePatch)
// -----------------------------------------------------------------------------
//  - 필드: 패치일자(patchDate), 서브시스템(system), 패치 제목(title),
//          패치대상(targets: ["BATCH", "UI", "데이터집계"] 복수 선택),
//          상태(status: 진행전 · 완료 · 보류 · 취소 — 빈 값도 진행전으로 읽음)
//  - 요구사항(REQ)·VOC·결함 목록에서 🚀 버튼으로 패치내용 자동 복사 지원
//  - 대시보드(SimpleDashboardV2) 및 주간보고(Excel·Word·메일)에 금주/이후 패치 자동 연동
// =============================================================================
var SimplePatch = {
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

  add(prefill) {
    const list = (typeof GridPaste !== "undefined" ? GridPaste.ensureUids(this._list()) : this._list());
    const systems = this._systems();
    const p = prefill || {};
    const sys = p.system || (this._filter.system !== "ALL" ? this._filter.system : (systems[0] || ""));
    const item = {
      id: this._nextId(),
      patchDate: p.patchDate || this._today(),
      system: sys,
      title: p.title || "",
      detail: p.detail || "",
      targets: Array.isArray(p.targets) ? p.targets.slice() : ["UI"],
      status: p.status || "진행전",
      sourceType: p.sourceType || "",
      sourceId: p.sourceId || "",
      sourceUid: p.sourceUid || ""
    };
    list.unshift(item);
    if (typeof persistChanges === "function") persistChanges();
    this.render();
    if (typeof SimpleDashboardV2 !== "undefined" && SimpleDashboardV2.renderOps) {
      try { SimpleDashboardV2.renderOps(); } catch (e) {}
    }
    return item;
  },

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
    const item = this.add({
      patchDate: this._today(),
      system: system || "",
      title: content,
      detail: detailText,
      targets: ["UI"],
      status: "진행전",
      sourceType: sourceType || "",
      sourceId: sourceId || "",
      sourceUid: sourceUid || ""
    });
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

  updateField(id, field, val) {
    const r = this._find(id);
    if (!r) return;
    r[field] = val;
    if (field === "system" && typeof IdRules !== "undefined" && IdRules.renumberOnSystemChange) IdRules.renumberOnSystemChange("pat", r, val);
    if (typeof persistChanges === "function") persistChanges();
    if (field === "status" || field === "patchDate" || field === "system") this.render();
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

  remove(id) {
    const list = this._list();
    const idx = list.findIndex(x => x && ((x._uid && x._uid === id) || x.id === id));
    if (idx < 0 || !Permission.canDeleteRow("patchData", list[idx])) return;
    const label = list[idx].id || id;
    const go = () => {
      list.splice(idx, 1);
      if (typeof persistChanges === "function") persistChanges();
      this.render();
      if (typeof showToast === "function") showToast(`🗑️ 패치 항목(${label})을 삭제했습니다.`);
    };
    if (typeof openConfirmDialog === "function") openConfirmDialog(`패치 항목 [${label}]을(를) 삭제하시겠습니까?`, go);
    else go();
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
      if (f.status === "PENDING" && !SimplePatch.pending(r)) return false;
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

    // 행 그리기는 공통 목록 엔진(VList) — 행이 많으면 보이는 부분만
    const rowHtml = r => {
      this._resolveSourceId(r);
      const targets = Array.isArray(r.targets) ? r.targets : [];
      const targetBtns = this.TARGETS.map(t => {
        const on = targets.includes(t);
        return `<button type="button" class="patch-tgt-chip${on ? " is-on" : ""}" data-patch-act="tgt" data-patch-id="${esc(r.id)}" data-patch-uid="${esc(r._uid || "")}" data-patch-val="${esc(t)}">${esc(t)}</button>`;
      }).join("");
      const stCls = r.status === "완료" ? "patch-st-done" : r.status === "보류" ? "patch-st-hold" : r.status === "취소" ? "patch-st-cancel" : "";
      const srcBadge = r.sourceType
        ? `<span class="patch-src-badge" title="${esc(r.sourceType)} ${esc(r.sourceId || "")}">${esc(r.sourceType)}${r.sourceId ? ` · ${esc(r.sourceId)}` : ""}</span>`
        : `<span class="u-c-muted">-</span>`;
      const allIdx = list.indexOf(r);
      return `<tr data-rec-idx="${allIdx}">
        <td><input type="text" class="u-w100 u-bold" value="${esc(r.id || "")}" data-patch-field="id" data-patch-id="${esc(r.id)}" data-patch-uid="${esc(r._uid || "")}"></td>
        <td><input type="date" class="patch-date-inp" value="${esc(r.patchDate || "")}" data-patch-field="patchDate" data-patch-id="${esc(r.id)}" data-patch-uid="${esc(r._uid || "")}"></td>
        <td><select class="patch-sys-sel" data-patch-field="system" data-patch-id="${esc(r.id)}" data-patch-uid="${esc(r._uid || "")}">${sysOpts(r.system)}</select></td>
        <td><input type="text" class="u-w100 patch-content-inp" value="${esc(r.title || "")}" placeholder="패치 내용을 입력하세요..." data-patch-field="title" data-patch-id="${esc(r.id)}" data-patch-uid="${esc(r._uid || "")}"></td>
        <td class="lt-c-detail"><input type="text" class="u-w100 patch-detail-inp" value="${esc(r.detail || "")}" placeholder="상세 내역 입력..." data-patch-field="detail" data-patch-id="${esc(r.id)}" data-patch-uid="${esc(r._uid || "")}"></td>
        <td class="u-tc"><div class="patch-tgt-wrap">${targetBtns}</div></td>
        <td class="u-tc">
          <select class="patch-st-sel ${stCls}" data-patch-field="status" data-patch-id="${esc(r.id)}" data-patch-uid="${esc(r._uid || "")}">
            <option value="진행전"${this.pending(r) ? " selected" : ""}>진행전</option>
            ${this.STATUSES.map(st => `<option value="${esc(st)}"${r.status === st ? " selected" : ""}>${esc(st)}</option>`).join("")}
          </select>
        </td>
        <td class="u-tc">${srcBadge}</td>
        <td class="u-tc"><button type="button" class="btn btn-danger btn-sm" data-patch-act="del" data-patch-id="${esc(r.id)}" data-patch-uid="${esc(r._uid || "")}" title="삭제">×</button></td>
      </tr>`;
    };

    const refDateStr = (typeof projectConfig !== "undefined" && projectConfig.reportDate) ? projectConfig.reportDate : this._today();
    const detailOpen = (typeof RecordPanel !== "undefined" && RecordPanel.isDetailOpen) ? RecordPanel.isDetailOpen("patchTable") : false;
    pane.innerHTML = `
      <div class="sub-header-bar">
        <div class="u-flex u-ai-center u-gap-10 u-wrap">
          <span class="sub-title">🚀 패치 목록 (Patch)</span><span class="neo-ph-desc">주차별 진행 패치 실적과 향후 패치 계획을 관리합니다. (요구사항·VOC·결함의 🚀 버튼으로 바로 복사 · 주간보고/대시보드 자동 반영)</span>
          <div class="current-date-badge">기준일: <b class="lbl-current-date">${esc(refDateStr)}</b></div>
        </div>
        <div class="u-flex u-gap-8 u-ai-center u-wrap">
          <button type="button" class="btn btn-sm" data-btn="excel-down" data-click="SimplePatch.exportExcel" title="현재 패치 목록을 엑셀로 다운로드합니다. 다운로드한 양식 그대로 편집 후 표에 Ctrl+V로 붙여넣을 수 있습니다.">📥 엑셀 다운로드 (패치)</button>
          <button type="button" class="btn btn-sm" data-btn="excel-up" data-click="SimplePatch.pickExcel" title="패치 목록 엑셀 파일을 불러와 반영합니다.">📤 엑셀 업로드 (패치)</button>
          <input type="file" id="patchExcelFileInput" accept=".xlsx" style="display:none;">
          <button type="button" class="btn btn-primary btn-sm" data-click="SimplePatch.add">+ 패치 추가</button>
          <div class="sync-toolbar neo-ph-sync" data-sync-keys="patchData" data-sync-label="패치">
            <span class="sync-state" data-sync-state>✓ 저장됨</span>
            <button type="button" class="btn btn-sm" data-btn="save" data-click="SyncManager.save" data-click-args='[["patchData"]]' title="패치 목록 변경사항을 저장합니다">💾 저장</button>
            <button type="button" class="btn btn-sm" data-btn="refresh" data-click="SimplePatch.render" title="패치 목록을 새로고침합니다">🔄 새로고침</button>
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
          <thead>
            <tr>
              <th style="width:82px;">ID</th>
              <th style="width:136px;">패치일자</th>
              <th style="width:118px;">서브시스템</th>
              <th class="lt-c-title" style="min-width:280px;">패치내용</th>
              <th class="lt-c-detail">상세 내역</th>
              <th style="width:205px;">패치대상 (복수 선택)</th>
              <th style="width:110px;">진행 상태</th>
              <th style="width:128px;">출처</th>
              <th style="width:54px;">삭제</th>
            </tr>
          </thead>
          <tbody id="patchTableBody"></tbody>
        </table>
      </div>
    `;
    // 화면 전체를 다시 그리므로 공통 머리줄 모양(PageHead)과 고정 칸 + 스크롤 칸(AppShell)을 다시 입힘
    PageHead.normalize(pane); AppShell.wrap(pane);
    VList.render("patchTableBody", filtered, {
      key: r => r.id, row: rowHtml,
      empty: `<tr><td colspan="9" class="u-tc u-c-muted u-p-15">등록된 패치 항목이 없습니다. 상단 <b>[+ 패치 추가]</b> 또는 요구사항·VOC·결함의 <b>🚀</b> 버튼으로 추가해 보세요.</td></tr>`,
      after: () => {
        if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("patchTable", 9, "title", "+ 패치 내용 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)");
        RecordPanel.decorate("patch");
      }
    });
    ColResize.apply(pane);
    this._bind(pane);
  },

  exportExcel() {
    if (typeof ExcelSync === "undefined" || typeof ExcelSync._buildXlsxBlob !== "function") {
      if (typeof showToast === "function") showToast("엑셀 출력 엔진을 찾을 수 없습니다.", "error");
      return;
    }
    const rows = this._list();
    const today = (typeof projectConfig !== "undefined" && projectConfig.reportDate ? projectConfig.reportDate : this._today()).replace(/-/g, "");
    const san = v => typeof ExcelSync.sanitizeFormulaInjection === "function" ? ExcelSync.sanitizeFormulaInjection(v) : String(v == null ? "" : v);
    const header = ["ID", "패치일자", "서브시스템", "패치내용", "상세 내역", "패치대상", "상태"];
    const sheetRows = [{ cells: header, styleId: 1, height: 24 }];
    rows.forEach(r => {
      sheetRows.push({
        cells: [san(r.id || ""), san(r.patchDate || ""), san(r.system || ""), san(r.title || ""), san(r.detail || ""), san(Array.isArray(r.targets) ? r.targets.join(", ") : ""), san(r.status || "")],
        styleId: 2, height: 20
      });
    });
    const blob = ExcelSync._buildXlsxBlob([{ name: "패치목록", colWidths: [14, 14, 16, 44, 34, 22, 12], rows: sheetRows }]);
    const fname = typeof ExcelSync.reportName === "function" ? ExcelSync.reportName("패치목록", [], "xlsx") : `패치목록_${today}.xlsx`;
    if (typeof ExcelSync._triggerDownload === "function") ExcelSync._triggerDownload(blob, fname);
    if (typeof showToast === "function") showToast(`패치 목록 엑셀(${fname})을 다운로드했습니다. 편집 후 표에 Ctrl+V로 바로 붙여넣을 수 있습니다.`);
  },

  pickExcel() {
    const inp = document.getElementById("patchExcelFileInput");
    if (!inp) return;
    inp.value = "";
    inp.onchange = async () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      try {
        if (typeof ExcelSync === "undefined" || typeof ExcelSync._readXlsxSheets !== "function") {
          if (typeof showToast === "function") showToast("⚠️ 엑셀 파서를 찾을 수 없습니다. 엑셀에서 복사 후 표에 Ctrl+V로 붙여넣어 주세요.", "warning");
          return;
        }
        const buf = await file.arrayBuffer();
        const sheets = await ExcelSync._readXlsxSheets(new Uint8Array(buf));
        const first = sheets && sheets[0];
        if (!first || !first.rows || !first.rows.length) {
          if (typeof showToast === "function") showToast("⚠️ 시트에 데이터가 없습니다.", "warning");
          return;
        }
        if (typeof GridPaste !== "undefined") {
          GridPaste.applyPaste("patchTable", this._list().length, 0, first.rows);
        }
      } catch (err) {
        if (typeof showToast === "function") showToast("⚠️ 엑셀 파일을 읽지 못했습니다: " + (err && err.message || err), "error");
      }
    };
    inp.click();
  },

  _bind(pane) {
    if (pane._patchBound) return;
    pane._patchBound = true;
    pane.addEventListener("click", e => {
      const btn = e.target.closest("[data-patch-act]");
      if (btn) {
        const act = btn.getAttribute("data-patch-act"), id = btn.getAttribute("data-patch-uid") || btn.getAttribute("data-patch-id");
        if (act === "tgt") this.toggleTarget(id, btn.getAttribute("data-patch-val"));
        else if (act === "del") this.remove(id);
        return;
      }
      const stBtn = e.target.closest("[data-patch-st]");
      if (stBtn) { this.setFilter("status", stBtn.getAttribute("data-patch-st")); return; }
    });
    pane.addEventListener("change", e => {
      const f = e.target.getAttribute && e.target.getAttribute("data-patch-filter");
      if (f) { this.setFilter(f, e.target.value); return; }
      const fld = e.target.getAttribute && e.target.getAttribute("data-patch-field");
      if (fld) { this.updateField(e.target.getAttribute("data-patch-uid") || e.target.getAttribute("data-patch-id"), fld, e.target.value); }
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
window.SimplePatch = SimplePatch;

// 패치 목록(patchTable) 엑셀 영역 복사/붙여넣기 연동
(function registerPatchPaste() {
  if (typeof GridPaste === "undefined") return;
  GridPaste.register("patchTable", {
    cols: [
      { key: "id", label: "ID", aliases: ["패치ID"] },
      { key: "patchDate", label: "패치일자", aliases: ["일자", "날짜"], type: "date" },
      { key: "system", label: "서브시스템", aliases: ["파트", "시스템"] },
      { key: "title", label: "패치내용", aliases: ["내용", "제목"] },
      { key: "detail", label: "상세 내역", aliases: ["상세내역", "상세설명", "상세", "detail"] },
      { key: "targets", label: "패치대상", aliases: ["대상", "패치대상(복수선택)"], type: "targets" },
      { key: "status", label: "진행 상태", aliases: ["상태", "처리상태"], type: "enum", options: ["진행전", "완료", "보류", "취소"], defaultVal: "진행전" }
    ],
    getList: () => SimplePatch._list(),
    restoreList: snap => { patchData = snap; },
    nextId: item => SimplePatch._nextId(item && item.system),
    newRow: () => {
      const r = { id: SimplePatch._nextId(), patchDate: SimplePatch._today(), system: (SimplePatch._systems()[0] || ""), title: "", detail: "", targets: ["UI"], status: "진행전", sourceType: "", sourceId: "" };
      SimplePatch._list().push(r);
      return r;
    },
    onDone: () => { SimplePatch.render(); if (typeof SimpleDashboardV2 !== "undefined") SimpleDashboardV2.renderOps(); }
  });
})();

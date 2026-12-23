// =============================================================================
// 요구사항 · VOC 목록
//  - 표의 열은 COLS 배열 한 곳에서 머리글과 행을 함께 만든다 (ListTable)
//  - VOC: 단계(자동) · 판정 · 심각도(결함일 때) · 추가 요구사항 등록 — 규칙은 VocRules, 기준(목록 · 집계)은 Metrics
// =============================================================================

// 열 정의로 표 머리글 · 행 그리기
//  col: { h: 머리글, cls: 열 꾸밈 클래스, f: 필드, type: text|select|date|system|html|del, opts(row), td(row, idx), when(row) }
var ListTable = {
  head(cols) { return `<tr>${cols.map(c => `<th class="${c.cls || ""}"${c.tip ? ` title="${escapeAttr(c.tip)}"` : ""}>${c.h}</th>`).join("")}</tr>`; },
  cell(c, row, idx, change) {
    if (c.when && !c.when(row)) return `<td class="${c.cls || ""} u-tc u-c-muted">-</td>`;
    if (c.td) return `<td class="${c.cls || ""}">${c.td(row, idx)}</td>`;
    const v = (c.f === "origin" && !row[c.f]) ? "초기" : (row[c.f] == null ? "" : String(row[c.f]));
    const ch = change(c, idx);
    if (c.type === "select" || c.type === "system") {
      const opts = c.type === "system" ? null : c.opts(row);
      const inner = opts ? (opts.indexOf(v) === -1 && v ? [v].concat(opts) : opts).map(o => `<option value="${escapeAttr(o)}"${o === v ? " selected" : ""}>${escapeHtml(o || "-")}</option>`).join("")
        : getSubsystemOptionsHtml(v);
      return `<td class="${c.cls || ""}"><select class="${c.selCls ? c.selCls(row) : ""}" ${ch}>${inner}</select></td>`;
    }
    if (c.type === "date") {
      const day = WBSEngine.getDayOfWeekText(v);
      return `<td class="${c.cls || ""}"><div class="date-input-wrap"><input type="date" value="${escapeAttr(v)}" ${ch}>
        <span class="day-of-week-tag ${day === "토" ? "day-sat" : (day === "일" ? "day-sun" : "")}">${day ? `(${day})` : ""}</span></div></td>`;
    }
    return `<td class="${c.cls || ""}"><input class="u-w100${c.bold ? " u-bold" : ""}" type="text" value="${escapeAttr(v)}"${c.ph ? ` placeholder="${escapeAttr(c.ph)}"` : ""} ${ch}></td>`;
  },
  // 행 그리기는 공통 목록 엔진(VList) — 행이 많으면 보이는 부분만. after: 그릴 때마다 (상세 패널 단추 · 새 행 입력 줄)
  render(tableId, cols, rows, change, rowAttr, after) {
    const table = document.getElementById(tableId);
    if (!table) return;
    const thead = table.querySelector("thead"), tbody = table.querySelector("tbody");
    const head = this.head(cols);
    if (thead.dataset.colsSig !== head) { thead.innerHTML = head; thead.dataset.colsSig = head; }
    const lockKey = { reqMasterTable: "reqMasterData" }[tableId];
    VList.render(tbody, rows, {
      key: it => it.row.id,
      row: ({ row, idx }) => {
        const tr = `<tr data-rec-idx="${idx}"${rowAttr ? rowAttr(row) : ""}>${cols.map(c => this.cell(c, row, idx, change)).join("")}</tr>`;
        const m = lockKey ? RowLock.mode(lockKey, row) : null;
        return m === null ? tr : RowLock.html(lockKey, tr, m);
      },
      after: () => { if (typeof ColResize !== "undefined") ColResize.apply(table); if (after) after(); }
    });
  },
  // 선택 상자 채우기 (건수 표시, 지금 값 유지)
  fillFilter(id, values, counts, allLabel) {
    const sel = document.getElementById(id);
    if (!sel) return "ALL";
    const cur = sel.value || "ALL";
    const tr = x => (typeof I18N !== "undefined" ? I18N.t(x) : x);
    sel.innerHTML = `<option value="ALL">${escapeHtml(tr(allLabel))} (${counts.ALL || 0})</option>` +
      values.map(v => `<option value="${escapeAttr(v)}">${escapeHtml(tr(v || "미지정"))} (${counts[v] || 0})</option>`).join("");
    sel.value = values.indexOf(cur) !== -1 ? cur : "ALL";
    return sel.value;
  }
};

const STATUS_TAG = { "진행전": "tag-ready", "대기": "tag-ready", "진행": "tag-progress", "완료": "tag-completed", "보류": "tag-hold", "삭제": "tag-del", "요구 반영": "tag-moved" };
const PRIORITY_OPTS = ["긴급", "상", "중", "하"];
const filterVal = id => { const el = document.getElementById(id); return el ? el.value : "ALL"; };

// -----------------------------------------------------------------------------
// 요구사항
// -----------------------------------------------------------------------------
var ReqList = {
  ORIGINS: ["초기", "추가"],
  originOf: r => (r.origin === "추가" ? "추가" : "초기"),
  setSystem(idx, val) {
    const r = reqMasterData[idx];
    if (!r) return;
    r.system = val;
    if (typeof IdRules !== "undefined" && IdRules.renumberOnSystemChange) IdRules.renumberOnSystemChange("req", r, val);
    ["renderReqMasterTable", "renderDashboard", "renderPhaseMatrix"].forEach(n => { const t = UiEvents.resolve(n); if (t) t.fn.call(t.owner); });
    persistChanges();
  },
  change(c, idx) {
    if (c.f === "system") return `data-change="ReqList.setSystem" data-change-args="${UiEvents.args(idx, "$value")}"`;
    const redraw = c.redraw ? ["renderReqMasterTable", "renderDashboard", "renderPhaseMatrix"] : ["renderPhaseMatrix"];
    return `data-change="UiH.set" data-change-args="${UiEvents.args("reqMasterData", idx, c.f, "$value", ...redraw, "persistChanges")}"`;
  },
  COLS: [
    { h: "ID", cls: "lt-c-id", f: "id", bold: true },
    { h: "구분", cls: "lt-c-origin", f: "origin", type: "select", redraw: true, opts: () => ["초기", "추가"], tip: "초기 / 추가 요구사항 구분 선택" },
    { h: "서브시스템", cls: "lt-c-sys", f: "system", type: "system", redraw: true },
    { h: "요구사항 명칭 / 명세", cls: "lt-c-title", f: "name" },
    { h: "상세 내역", cls: "lt-c-detail", f: "detail", ph: "상세 내역 입력" },
    { h: "유형", cls: "lt-c-type", f: "type", type: "select", opts: () => Metrics.REQ_TYPES },
    { h: "우선순위", cls: "lt-c-pri", f: "priority", type: "select", opts: () => PRIORITY_OPTS },
    { h: "수용 여부", cls: "lt-c-accept", f: "accept", type: "select", opts: () => ["수용", "불가", "검토중"] },
    { h: "진행 상태", cls: "lt-c-status", f: "status", type: "select", redraw: true, opts: () => ["진행전", "진행", "완료", "보류", "삭제"], selCls: r => "status-tag " + (STATUS_TAG[r.status] || "tag-ready") },
    { h: "연계 Task", cls: "lt-c-num u-tc", td: r => `<b>${ReqList._tasks(r).length}</b>개` },
    { h: "평균 실적(%)", cls: "lt-c-num u-tr", td: r => { const t = ReqList._tasks(r); return `<b>${t.length ? Math.round(t.reduce((a, x) => a + (parseFloat(x.aProg) || 0), 0) / t.length) : 0}%</b>`; } },
    { h: "패치·삭제", cls: "lt-c-del", td: (r, idx) => `<div class="lt-act-pair"><button type="button" class="btn btn-sm patch-copy-btn" data-click="SimplePatch.copyFromReq" data-click-args="${UiEvents.args(idx)}" title="패치 목록으로 복사">🚀</button><button class="btn btn-danger btn-sm" data-click="ReqList.remove" data-click-args="${UiEvents.args(idx)}" title="삭제">×</button></div>` }
  ],
  _tasks(r) { return wbsData.filter(t => t.reqId === r.id && t.isLeaf); },
  // VOC 에서 등록한 요구사항을 지우면 그 VOC 를 다시 대기로 (확인 후)
  remove(idx) {
    const r = reqMasterData[idx];
    if (!r) return;
    const voc = r.srcVoc && vocData.find(v => v.id === r.srcVoc && v.reqLink === r.id);
    const go = () => {
      reqMasterData.splice(idx, 1);
      if (voc) { voc.reqLink = ""; if (voc.status === "요구 반영") { voc.status = "진행전"; delete voc.closedDate; } }
      ["renderReqMasterTable", "renderVocTable", "renderDashboard", "renderPhaseMatrix"].forEach(n => { const t = UiEvents.resolve(n); if (t) t.fn.call(t.owner); });
      persistChanges();
    };
    if (voc) openConfirmDialog(I18N.tf("{id} 는 {voc} 에서 등록한 추가 요구사항입니다. 지우면 그 VOC 는 다시 '대기' 가 됩니다. 지울까요?", { id: r.id, voc: voc.id }), go);
    else go();
  }
};

function renderReqMasterTable() {
  if (!document.getElementById("reqMasterTableBody")) return;
  const dF = filterVal("reqDomainFilter"), sF = filterVal("reqSubsystemFilter");
  const scope = reqMasterData.map((row, idx) => ({ row, idx }))
    .filter(({ row }) => (dF === "ALL" || WBSEngine.getSubsystemDomain(row.system) === dF) && (sF === "ALL" || row.system === sF));
  const cnt = { ALL: scope.length };
  scope.forEach(({ row }) => { const o = ReqList.originOf(row); cnt[o] = (cnt[o] || 0) + 1; });
  const oF = ListTable.fillFilter("reqOriginFilter", ReqList.ORIGINS, cnt, "전체");
  const byOrigin = scope.filter(({ row }) => oF === "ALL" || ReqList.originOf(row) === oF);
  StatusChips.render("req", byOrigin.map(x => x.row));
  const rows = byOrigin.filter(({ row }) => StatusChips.match("req", row));
  ListTable.render("reqMasterTable", ReqList.COLS, rows, (c, idx) => ReqList.change(c, idx), null, () => {
    RecordPanel.decorate("req");
    if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("reqMasterTable", ReqList.COLS.length, "name", "+ 새 요구사항 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)");
  });
  const st = Metrics.reqStats(scope.map(x => x.row));
  const sum = document.getElementById("reqListSummary");
  if (sum) sum.textContent = I18N.tf("초기 {a} · 추가 {b} · 완료율 {r}%", { a: st.initial, b: st.added, r: st.rate });
}

function addNewReq() {
  const sysFilter = filterVal("reqSubsystemFilter");
  const defaultSys = sysFilter !== "ALL" ? sysFilter : (subsystemsMeta[0] ? subsystemsMeta[0].name : "서브시스템A");
  reqMasterData.push({ id: buildNextEntityId("REQ", defaultSys), system: defaultSys, name: "신규 요구사항 명세", detail: "", type: "기능", priority: "중", accept: "수용", status: "진행전" });
  renderReqMasterTable();
  renderDashboard();
  renderPhaseMatrix();
  persistChanges();
}

// -----------------------------------------------------------------------------
// VOC · 결함
// -----------------------------------------------------------------------------
var VocRules = {
  REDRAW: ["renderVocTable", "renderDashboard", "renderPhaseMatrix"],
  // 표 · 상세 패널이 같은 길로 고침. 연결된 값(단계 · 종료일 · 심각도)도 여기서 맞춤
  set(idx, field, value) {
    const v = vocData[idx];
    if (!v) return;
    if (field === "status" && value === "요구 반영" && !v.reqLink) {
      showToast("⚠️ '요구 반영' 은 [추가 요구사항으로 등록] 으로만 바뀝니다.", "warning");
      return this._after(true);
    }
    v[field] = value;
    if (field === "system" && typeof IdRules !== "undefined" && IdRules.renumberOnSystemChange) IdRules.renumberOnSystemChange("voc", v, value);
    if (field === "reqDate" || field === "system") {
      if (!v.stageManual) v.stage = WBSEngine.vocStageFor(v.system, v.reqDate) || v.stage || "";
    } else if (field === "stage") {
      if (value) v.stageManual = true;
      else { delete v.stageManual; v.stage = WBSEngine.vocStageFor(v.system, v.reqDate); }
    } else if (field === "vocType") {
      if (value !== "오류") delete v.severity;
    } else if (field === "status") {
      if (Metrics.VOC_DONE.indexOf(value) !== -1) { if (!v.closedDate) v.closedDate = projectConfig.reportDate; }
      else delete v.closedDate;
    }
    this._after(["title", "detail", "requester", "action"].indexOf(field) === -1);
  },
  _after(redraw) {
    if (redraw) this.REDRAW.forEach(n => { const t = UiEvents.resolve(n); if (t) t.fn.call(t.owner); });
    persistChanges();
  },
  canRegister(v) { return !!v && Metrics.judgeOf(v) === "개선 요청" && !v.reqLink && v.status !== "삭제"; },
  // [추가 요구사항으로 등록] — 요구사항 목록에 "추가" 로 만들고 VOC 는 "요구 반영"
  register(idx) {
    const v = vocData[idx];
    if (!this.canRegister(v)) return;
    openConfirmDialog(I18N.tf("{id} 를 추가 요구사항으로 등록합니다. 이후 일정 · 산출물은 요구사항에서 관리합니다.", { id: v.id }), () => {
      const id = buildNextEntityId("CR", v.system);
      reqMasterData.push({ id, system: v.system, name: v.title || v.id, detail: v.detail || "", type: "기능", priority: ["긴급", "상", "중", "하"].indexOf(v.priority) !== -1 ? v.priority : "중",
        accept: "수용", status: "진행전", origin: "추가", srcVoc: v.id, addedDate: projectConfig.reportDate });
      v.reqLink = id; v.status = "요구 반영"; v.closedDate = projectConfig.reportDate;
      renderReqMasterTable();
      this._after(true);
      if (RecordPanel.isOpen()) RecordPanel.render();
      showToast(I18N.tf("추가 요구사항 {id} 를 만들었습니다.", { id }));
    });
  }
};

var VocList = {
  change(c, idx) { return `data-change="VocRules.set" data-change-args="${UiEvents.args(idx, c.f, "$value")}"`; },
  COLS: [
    { h: "ID", cls: "lt-c-id", f: "id", bold: true },
    { h: "서브시스템", cls: "lt-c-sys", f: "system", type: "system" },
    { h: "우선순위", cls: "lt-c-pri", f: "priority", type: "select", opts: () => PRIORITY_OPTS },
    { h: "요청 제목 / 이슈 내용", cls: "lt-c-title", f: "title" },
    { h: "상세 내역", cls: "lt-c-detail", f: "detail", ph: "상세 내역 입력" },
    { h: "요청자", cls: "lt-c-who", f: "requester" },
    { h: "접수일", cls: "lt-c-date", f: "reqDate", type: "date" },
    { h: "완료목표일", cls: "lt-c-date", f: "targetDate", type: "date" },
    { h: "판정", cls: "lt-c-judge", f: "vocType", type: "select", opts: () => Metrics.VOC_JUDGE, tip: "오류 · 개선 요청 · 설명 종결 — 분석 뒤 PL 이 정함 (오류여도 VOC 에서 조치 · 완료)" },
    { h: "진행 상태", cls: "lt-c-status", f: "status", type: "select", selCls: r => "status-tag " + (STATUS_TAG[r.status] || "tag-ready"),
      opts: () => ["진행전", "진행", "완료", "보류", "삭제"] },
    { h: "처리결과 및 조치계획", cls: "lt-c-action", f: "action" },
    { h: "패치·삭제", cls: "lt-c-del", td: (r, idx) => `<div class="lt-act-pair"><button type="button" class="btn btn-sm patch-copy-btn" data-click="SimplePatch.copyFromVoc" data-click-args="${UiEvents.args(idx)}" title="패치 목록으로 복사">🚀</button><button class="btn btn-danger btn-sm" data-click="UiH.removeAt" data-click-args="${UiEvents.args("vocData", idx, ...VocRules.REDRAW, "persistChanges")}" title="삭제">×</button></div>` }
  ],
  _counts(rows, of) { const c = { ALL: rows.length }; rows.forEach(({ row }) => { const k = of(row); c[k] = (c[k] || 0) + 1; }); return c; }
};

function renderVocTable() {
  if (!document.getElementById("vocTableBody")) return;
  const dF = filterVal("vocDomainFilter"), sF = filterVal("vocSubsystemFilter");
  const scope = vocData.map((row, idx) => ({ row, idx }))
    .filter(({ row }) => (dF === "ALL" || WBSEngine.getSubsystemDomain(row.system) === dF) && (sF === "ALL" || row.system === sF));
  const stF = ListTable.fillFilter("vocStageFilter", Metrics.VOC_STAGES.concat([""]), VocList._counts(scope, r => r.stage || ""), "전체 단계");
  const byStage = scope.filter(({ row }) => stF === "ALL" || (row.stage || "") === stF);
  const jF = ListTable.fillFilter("vocJudgeFilter", Metrics.VOC_JUDGE, VocList._counts(byStage, r => Metrics.judgeOf(r)), "전체 판정");
  const byJudge = byStage.filter(({ row }) => jF === "ALL" || Metrics.judgeOf(row) === jF);
  StatusChips.render("voc", byJudge.map(x => x.row));
  const rows = byJudge.filter(({ row }) => StatusChips.match("voc", row));
  ListTable.render("vocTable", VocList.COLS, rows, (c, idx) => VocList.change(c, idx),
    r => Metrics.judgeOf(r) === "미판정" && r.status !== "삭제" ? ' class="voc-undecided"' : "", () => {
      RecordPanel.decorate("voc");
      if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("vocTable", VocList.COLS.length, "title", "+ 새 VOC 요청 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)");
    });
  const st = Metrics.vocStats(byStage.map(x => x.row));
  const sum = document.getElementById("vocListSummary");
  if (sum) sum.textContent = I18N.tf("판정 대기 {u} · 처리율 {r}%", { u: st.undecided, r: st.rate });
}

function addNewVoc() {
  const sysFilter = filterVal("vocSubsystemFilter"), jF = filterVal("vocJudgeFilter"), stF = filterVal("vocStageFilter");
  // 단계를 골라 둔 채 추가하면 그 단계로 (직접 지정) — 기준일 단계로 자동 지정하면 걸러진 목록에서 바로 사라짐
  const pickStage = Metrics.VOC_STAGES.indexOf(stF) !== -1 ? stF : "";
  const own = Permission.firstOwnSubsystem();   // 조회 · 멤버는 담당 서브시스템으로 (담당 밖은 저장되지 않음)
  const defaultSys = sysFilter !== "ALL" ? sysFilter : (own && own !== "ALL" && own !== "-" ? own : (subsystemsMeta[0] ? subsystemsMeta[0].name : "서브시스템A"));
  const reqDate = projectConfig.reportDate;
  vocData.push({
    id: buildNextEntityId("VOC", defaultSys),
    system: defaultSys,
    vocType: Metrics.VOC_JUDGE.indexOf(jF) !== -1 ? jF : "미판정",
    stage: pickStage || WBSEngine.vocStageFor(defaultSys, reqDate),
    ...(pickStage ? { stageManual: true } : {}),
    title: "신규 VOC 요청사항",
    detail: "",
    priority: "중",
    requester: "요청부서",
    reqDate,
    targetDate: "",
    status: "진행전",
    action: ""
  });
  if (!["ALL", "진행전", "대기"].includes(StatusChips.get("voc"))) StatusChips._v.voc = "ALL";   // 새 행(대기)이 상태 버튼에 가려지지 않게
  renderVocTable();
  renderDashboard();
  renderPhaseMatrix();
  persistChanges();
}

// 요구사항(REQ) · VOC 엑셀 영역 복사/붙여넣기 연동 (엑셀 다운로드 양식 1:1 일치)
(function registerReqVocPaste() {
  if (typeof GridPaste === "undefined") return;
  const sysDef = () => (typeof getManagedSubsystems === "function" && getManagedSubsystems()[0]) || (typeof subsystemsMeta !== "undefined" && subsystemsMeta[0] ? subsystemsMeta[0].name : "");
  GridPaste.register("reqMasterTable", {
    cols: [
      { key: "id", label: "ID", aliases: ["ID", "REQ ID"] },
      { key: "origin", label: "구분", aliases: ["구분(초기/추가)"], type: "enum", options: ["초기", "추가"], defaultVal: "초기" },
      { key: "system", label: "서브시스템", aliases: ["파트", "시스템"] },
      { key: "name", label: "요구사항 명칭", aliases: ["요구사항 명칭 / 명세", "요구사항명", "명칭", "내용", "제목"] },
      { key: "detail", label: "상세 내역", aliases: ["상세내역", "상세설명", "상세", "detail"] },
      { key: "type", label: "유형", type: "enum", options: Metrics.REQ_TYPES, defaultVal: "기능" },
      { key: "priority", label: "우선순위", aliases: ["중요도"], type: "enum", options: ["긴급", "상", "중", "하"], defaultVal: "중" },
      { key: "accept", label: "수용여부", aliases: ["수용 여부", "수용"], type: "enum", options: ["수용", "불가", "검토중"], defaultVal: "수용" },
      { key: "status", label: "진행 상태", aliases: ["진행상태", "상태"], type: "enum", options: ["진행전", "진행", "완료", "보류", "삭제"], defaultVal: "진행전" },
      { key: "_linked", label: "연계 Task", skip: true },
      { key: "_avg", label: "평균 실적(%)", skip: true }
    ],
    getList: () => reqMasterData,
    restoreList: snap => { reqMasterData = snap; },
    nextId: item => (typeof buildNextEntityId === "function" ? buildNextEntityId("REQ", (item && item.system) || sysDef()) : ("REQ-" + String((reqMasterData || []).length + 1).padStart(2, "0"))),
    newRow: () => {
      const sys = sysDef();
      const next = (typeof buildNextEntityId === "function") ? buildNextEntityId("REQ", sys) : ("REQ-" + String((reqMasterData || []).length + 1).padStart(2, "0"));
      const r = { id: next, origin: "초기", system: sys, name: "", detail: "", type: "기능", priority: "중", accept: "수용", status: "진행전" };
      reqMasterData.push(r);
      return r;
    },
    onDone: () => { if (typeof renderReqMasterTable === "function") renderReqMasterTable(); if (typeof renderDashboard === "function") renderDashboard(); if (typeof renderPhaseMatrix === "function") renderPhaseMatrix(); }
  });
  GridPaste.register("vocTable", {
    cols: [
      { key: "id", label: "ID", aliases: ["ID"] },
      { key: "system", label: "서브시스템", aliases: ["파트", "시스템"] },
      { key: "priority", label: "우선순위", aliases: ["중요도"], type: "enum", options: ["긴급", "상", "중", "하"], defaultVal: "중" },
      { key: "title", label: "요청제목", aliases: ["요청 제목 / 이슈 내용", "요청 제목", "제목", "내용", "이슈"] },
      { key: "detail", label: "상세 내역", aliases: ["상세내역", "상세설명", "상세", "detail"] },
      { key: "requester", label: "요청자" },
      { key: "reqDate", label: "접수일", aliases: ["접수일"], type: "date" },
      { key: "targetDate", label: "완료목표일", aliases: ["목표일"], type: "date" },
      { key: "vocType", label: "판정", aliases: ["VOC판정", "유형"], type: "enum", options: ["오류", "개선 요청", "설명 종결", "미판정"], defaultVal: "미판정" },
      { key: "status", label: "진행 상태", aliases: ["처리상태", "상태"], type: "enum", options: ["진행전", "진행", "완료", "보류", "삭제", "요구 반영"], defaultVal: "진행전" },
      { key: "action", label: "처리결과 및 조치계획", aliases: ["조치계획", "조치내용", "비고"] },
      { key: "closedDate", label: "완료일", aliases: ["완료일"], type: "date" }
    ],
    getList: () => vocData,
    restoreList: snap => { vocData = snap; },
    nextId: item => (typeof buildNextEntityId === "function" ? buildNextEntityId("VOC", (item && item.system) || sysDef()) : ("VOC-" + String((vocData || []).length + 1).padStart(3, "0"))),
    newRow: () => {
      const sys = sysDef();
      const reqDate = (typeof projectConfig !== "undefined" && projectConfig.reportDate) ? projectConfig.reportDate : DayUtil.today();
      const next = (typeof buildNextEntityId === "function") ? buildNextEntityId("VOC", sys) : ("VOC-" + String((vocData || []).length + 1).padStart(3, "0"));
      const r = { id: next, system: sys, priority: "중", title: "", detail: "", requester: "", reqDate, targetDate: "", vocType: "미판정", status: "진행전", action: "" };
      vocData.push(r);
      return r;
    },
    afterRow: item => {
      if (item && !item.stageManual && typeof WBSEngine !== "undefined" && WBSEngine.vocStageFor) {
        item.stage = WBSEngine.vocStageFor(item.system, item.reqDate) || item.stage || "";
      }
    },
    onDone: () => { if (typeof renderVocTable === "function") renderVocTable(); if (typeof renderDashboard === "function") renderDashboard(); if (typeof renderPhaseMatrix === "function") renderPhaseMatrix(); }
  });
})();

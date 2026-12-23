// =============================================================================
// 요구사항 · VOC 목록
//  - 표의 열은 COLS 배열 한 곳에서 머리글과 행을 함께 만든다 (ListTable)
//  - VOC: 단계(자동) · 판정 · 심각도(결함일 때) · 추가 요구사항 등록 — 규칙은 VocRules, 기준(목록 · 집계)은 Metrics
// =============================================================================

var ListTable = {
  // 행 그리기는 공통 목록 엔진(VList), 머리글 · 칸은 목록 정의 표의 열 정의(ListKit) — after: 그릴 때마다 (상세 패널 단추 · 새 행 입력 줄)
  render(key, rows, rowAttr, after) {
    const d = LISTS[key], table = document.getElementById(d.table);
    if (!table) return;
    ListKit.paintHead(key, table);
    VList.render(table.querySelector("tbody"), rows, {
      key: it => it.row.id, rowOf: it => it.row,
      row: ({ row, idx }) => ListKit.row(key, row, idx, rowAttr ? rowAttr(row) : ""),
      after: () => { ColResize.apply(table); if (after) after(); }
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
const filterVal = id => { const el = document.getElementById(id); return el ? el.value : "ALL"; };

// -----------------------------------------------------------------------------
// 요구사항
// -----------------------------------------------------------------------------
var ReqList = {
  ORIGINS: ["초기", "추가"],
  originOf: r => (r.origin === "추가" ? "추가" : "초기"),
  defaultSystem() { const f = filterVal("reqSubsystemFilter"); return f !== "ALL" ? f : (subsystemsMeta[0] ? subsystemsMeta[0].name : "서브시스템A"); },
  nextId(item) { return buildNextEntityId("REQ", (item && item.system) || this.defaultSystem()); },
  newRow(o) {
    const system = o.system || this.defaultSystem();
    return Object.assign({ id: this.nextId({ system }), system, name: I18N.t("신규 요구사항 명세"), detail: "", type: "기능", priority: "중", accept: "수용", status: "진행전", origin: "초기" }, o);
  },
  // 고칠 때 규칙: 서브시스템을 바꾸면 ID 접두 다시 매김
  set(row, field, value) {
    row[field] = value;
    if (field === "system") IdRules.renumberOnSystemChange("req", row, value);
    const c = LISTS.req.cols.find(x => x.k === field);
    if (c && c.redraw) ListKit.redraw("req"); else renderPhaseMatrix();
    persistChanges();
  },
  _tasks(r) { return wbsData.filter(t => t.reqId === r.id && t.isLeaf); },
  cellTasks(r) { return `<b>${ReqList._tasks(r).length}</b>개`; },
  cellAvg(r) { const t = ReqList._tasks(r); return `<b>${t.length ? Math.round(t.reduce((a, x) => a + (parseFloat(x.aProg) || 0), 0) / t.length) : 0}%</b>`; },
  cellActions(r, idx) {
    return `<div class="lt-act-pair"><button type="button" class="btn btn-sm patch-copy-btn" data-click="PatchList.copyFromReq" data-click-args="${UiEvents.args(idx)}" title="패치 목록으로 복사">🚀</button>`
      + `<button class="btn btn-danger btn-sm" data-click="ListKit.remove" data-click-args="${UiEvents.args("req", ListKit.rk(r))}" title="삭제">×</button></div>`;
  },
  // VOC 에서 등록한 요구사항을 지우면 그 VOC 를 다시 대기로
  _srcVoc(r) { return r.srcVoc && vocData.find(v => v.id === r.srcVoc && v.reqLink === r.id); },
  removeConfirm(r) {
    const voc = this._srcVoc(r);
    return voc ? I18N.tf("{id} 는 {voc} 에서 등록한 추가 요구사항입니다. 지우면 그 VOC 는 다시 '대기' 가 됩니다. 지울까요?", { id: r.id, voc: voc.id }) : I18N.tf("{id} 을(를) 삭제할까요?", { id: r.id });
  },
  afterRemove(r) {
    const voc = this._srcVoc(r);
    if (voc) { voc.reqLink = ""; if (voc.status === "요구 반영") { voc.status = "진행전"; delete voc.doneDate; } VocList.render(); }
  }
};

ReqList.render = function () {
  if (!document.getElementById("reqTableBody")) return;
  const dF = filterVal("reqDomainFilter"), sF = filterVal("reqSubsystemFilter");
  const scope = reqMasterData.map((row, idx) => ({ row, idx }))
    .filter(({ row }) => (dF === "ALL" || WBSEngine.getSubsystemDomain(row.system) === dF) && (sF === "ALL" || row.system === sF));
  const cnt = { ALL: scope.length };
  scope.forEach(({ row }) => { const o = ReqList.originOf(row); cnt[o] = (cnt[o] || 0) + 1; });
  const oF = ListTable.fillFilter("reqOriginFilter", ReqList.ORIGINS, cnt, "전체");
  const byOrigin = scope.filter(({ row }) => oF === "ALL" || ReqList.originOf(row) === oF);
  StatusChips.render("req", byOrigin.map(x => x.row));
  const rows = byOrigin.filter(({ row }) => StatusChips.match("req", row));
  ListTable.render("req", rows, null, () => {
    RecordPanel.decorate("req");
    if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("reqTable", ListKit.cols("req", "table").length, "name", "+ 새 요구사항 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)");
  });
  const st = Metrics.reqStats(scope.map(x => x.row));
  const sum = document.getElementById("reqListSummary");
  if (sum) sum.textContent = I18N.tf("초기 {a} · 추가 {b} · 완료율 {r}%", { a: st.initial, b: st.added, r: st.rate });
};

// -----------------------------------------------------------------------------
// VOC · 결함
// -----------------------------------------------------------------------------
var VocRules = {
  REDRAW: ["VocList.render", "renderDashboard", "renderPhaseMatrix"],
  // 표 · 상세 패널이 같은 길로 고침. 연결된 값(단계 · 종료일 · 심각도)도 여기서 맞춤
  set(v, field, value) {
    if (!v) return;
    if (field === "status" && value === "요구 반영" && !v.reqLink) {
      showToast("⚠️ '요구 반영' 은 [추가 요구사항으로 등록] 으로만 바뀝니다.", "warning");
      return this._after(true);
    }
    v[field] = value;
    if (field === "system" && typeof IdRules !== "undefined" && IdRules.renumberOnSystemChange) IdRules.renumberOnSystemChange("voc", v, value);
    if (field === "regDate" || field === "system") {
      if (!v.stageManual) v.stage = WBSEngine.vocStageFor(v.system, v.regDate) || v.stage || "";
    } else if (field === "stage") {
      if (value) v.stageManual = true;
      else { delete v.stageManual; v.stage = WBSEngine.vocStageFor(v.system, v.regDate); }
    } else if (field === "judge") {
      if (value !== "오류") delete v.severity;
    } else if (field === "status") {
      if (Metrics.VOC_DONE.indexOf(value) !== -1) { if (!v.doneDate) v.doneDate = projectConfig.reportDate; }
      else delete v.doneDate;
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
      v.reqLink = id; v.status = "요구 반영"; v.doneDate = projectConfig.reportDate;
      ReqList.render();
      this._after(true);
      if (RecordPanel.isOpen()) RecordPanel.render();
      showToast(I18N.tf("추가 요구사항 {id} 를 만들었습니다.", { id }));
    });
  }
};

var VocList = {
  defaultSystem() {
    const f = filterVal("vocSubsystemFilter"), own = Permission.firstOwnSubsystem();   // 조회 · 멤버는 담당 서브시스템으로 (담당 밖은 저장되지 않음)
    return f !== "ALL" ? f : (own && own !== "ALL" && own !== "-" ? own : (subsystemsMeta[0] ? subsystemsMeta[0].name : "서브시스템A"));
  },
  nextId(item) { return buildNextEntityId("VOC", (item && item.system) || this.defaultSystem()); },
  newRow(o) {
    const jF = filterVal("vocJudgeFilter"), stF = filterVal("vocStageFilter");
    // 단계를 골라 둔 채 추가하면 그 단계로 (직접 지정) — 기준일 단계로 자동 지정하면 걸러진 목록에서 바로 사라짐
    const pickStage = Metrics.VOC_STAGES.indexOf(stF) !== -1 ? stF : "";
    const system = o.system || this.defaultSystem(), regDate = projectConfig.reportDate;
    if (!["ALL", "진행전"].includes(StatusChips.get("voc"))) StatusChips._v.voc = "ALL";   // 새 행(진행전)이 상태 버튼에 가려지지 않게
    return Object.assign({ id: this.nextId({ system }), system, judge: Metrics.VOC_JUDGE.indexOf(jF) !== -1 ? jF : "미판정",
      stage: pickStage || WBSEngine.vocStageFor(system, regDate), title: I18N.t("신규 VOC 요청사항"), detail: "", priority: "중",
      requester: "", regDate, dueDate: "", status: "진행전", action: "" }, pickStage ? { stageManual: true } : {}, o);
  },
  set(row, field, value) { VocRules.set(row, field, value); },
  afterPasteRow(item) { if (item && !item.stageManual) item.stage = WBSEngine.vocStageFor(item.system, item.regDate) || item.stage || ""; },
  cellActions(r, idx) {
    return `<div class="lt-act-pair"><button type="button" class="btn btn-sm patch-copy-btn" data-click="PatchList.copyFromVoc" data-click-args="${UiEvents.args(idx)}" title="패치 목록으로 복사">🚀</button>`
      + `<button class="btn btn-danger btn-sm" data-click="ListKit.remove" data-click-args="${UiEvents.args("voc", ListKit.rk(r))}" title="삭제">×</button></div>`;
  },
  _counts(rows, of) { const c = { ALL: rows.length }; rows.forEach(({ row }) => { const k = of(row); c[k] = (c[k] || 0) + 1; }); return c; }
};

VocList.render = function () {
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
  ListTable.render("voc", rows,
    r => Metrics.judgeOf(r) === "미판정" && r.status !== "삭제" ? ' class="voc-undecided"' : "", () => {
      RecordPanel.decorate("voc");
      if (typeof GridPaste !== "undefined") GridPaste.appendNewRow("vocTable", ListKit.cols("voc", "table").length, "title", "+ 새 VOC 요청 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)");
    });
  const st = Metrics.vocStats(byStage.map(x => x.row));
  const sum = document.getElementById("vocListSummary");
  if (sum) sum.textContent = I18N.tf("판정 대기 {u} · 처리율 {r}%", { u: st.undecided, r: st.rate });
};

// 요구사항 · VOC 엑셀 영역 붙여넣기 — 열은 목록 정의 표(LISTS.req · voc.cols)
ListKit.registerPaste("req");
ListKit.registerPaste("voc");

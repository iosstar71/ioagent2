// =============================================================================
// 요구사항 · VOC 목록
//  - 열 · 필터 줄 · 상태 버튼은 목록 정의 표(core/lists.js — ListKit), 표 그리기는 ListTable
//  - VOC: 단계(자동) · 판정 · 심각도(결함일 때) — 규칙은 VocRules, 기준(목록 · 집계)은 Metrics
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
  }
};

const STATUS_TAG = { "진행전": "tag-ready", "대기": "tag-ready", "진행": "tag-progress", "완료": "tag-completed", "보류": "tag-hold", "삭제": "tag-del" };

// -----------------------------------------------------------------------------
// 요구사항
// -----------------------------------------------------------------------------
var ReqList = {
  ORIGINS: ["초기", "추가"],
  originOf: r => (r.origin === "추가" ? "추가" : "초기"),
  excelValue(r, k, v) { return k === "origin" ? this.originOf(r) : v; },   // 비어 있으면 화면처럼 「초기」
  defaultSystem() { const f = ListKit.fv("req", "system"); return f !== "ALL" ? f : (subsystemsMeta[0] ? subsystemsMeta[0].name : "서브시스템A"); },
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
  // 엑셀에서 읽은 행 (열 정의대로 읽은 뒤) — 구분은 추가 / 초기 두 가지
  fromExcel(r) { r.origin = /추가|added/i.test(String(r.origin || "")) ? "추가" : "초기"; return r; },
  _tasks(r) { return wbsData.filter(t => t.reqId === r.id && t.isLeaf); },
  cellTasks(r) { const n = ReqList._tasks(r).length; return n ? `<b>${n}</b>개` : `<b class="u-c-warning">${I18N.t("Task 없음")}</b>`; },
  cellAvg(r) { const t = ReqList._tasks(r); return t.length ? `<b>${Metrics.f1(WBSEngine.leafProgress(t).a)}%</b>` : "-"; },
  cellAttach(r) { return AttachManager.listCell("req", r); },
  cellActions(r, idx) {
    return `<div class="lt-act-pair"><button type="button" class="btn btn-sm patch-copy-btn" data-click="PatchList.copyFromReq" data-click-args="${UiEvents.args(idx)}" title="패치 목록으로 복사">🚀</button>`
      + ButtonStandard.del("ListKit.remove", UiEvents.args("req", ListKit.rk(r))) + `</div>`;
  }
};

ReqList.render = function () {
  if (!document.getElementById("reqTableBody")) return;
  const idx = new Map(reqMasterData.map((r, i) => [r, i]));
  const f = ListKit.apply("req", reqMasterData);   // 필터 줄 · 상태 버튼 (목록 정의 표 LISTS.req)
  ListTable.render("req", f.rows.map(row => ({ row, idx: idx.get(row) })), null, () => {
    RecordPanel.decorate("req");
    GridPaste.appendNewRow("reqTable", ListKit.cols("req", "table").length, "name", "+ 새 요구사항 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)");
  });
  const st = Metrics.reqStats(f.base);
  const sum = document.getElementById("reqListSummary");
  if (sum) sum.textContent = I18N.tf("초기 {a} · 추가 {b} · 완료율 {r}", { a: st.initial, b: st.added, r: st.rateText });
};
ReqList.chipOf = r => [(Metrics.isReady(r) || r.status === "착수전" || !r.status) ? Metrics.ST.READY : r.status];

// -----------------------------------------------------------------------------
// VOC · 결함
// -----------------------------------------------------------------------------
var VocRules = {
  REDRAW: ["VocList.render", "renderDashboard", "renderPhaseMatrix"],
  // 표 · 상세 패널에서 고침 (엑셀 · 붙여넣기는 put 만 — 번호는 적힌 그대로)
  set(v, field, value) {
    if (!v) return;
    this.put(v, field, value);
    if (field === "system" && IdRules.renumberOnSystemChange) IdRules.renumberOnSystemChange("voc", v, value);
    this._after(["title", "detail", "requester", "action"].indexOf(field) === -1);
  },
  // 연결된 값(단계 · 완료일 · 심각도)도 여기서 맞춤
  put(v, field, value) {
    v[field] = value;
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
  },
  _after(redraw) {
    if (redraw) this.REDRAW.forEach(n => { const t = UiEvents.resolve(n); if (t) t.fn.call(t.owner); });
    persistChanges();
  }
};

var VocList = {
  defaultSystem() {
    const f = ListKit.fv("voc", "system"), own = Permission.firstOwnSubsystem();   // 조회 · 멤버는 담당 서브시스템으로 (담당 밖은 저장되지 않음)
    return f !== "ALL" ? f : (own && own !== "ALL" && own !== "-" ? own : (subsystemsMeta[0] ? subsystemsMeta[0].name : "서브시스템A"));
  },
  nextId(item) { return buildNextEntityId("VOC", (item && item.system) || this.defaultSystem()); },
  newRow(o) {
    const jF = ListKit.fv("voc", "judge");
    const system = o.system || this.defaultSystem(), regDate = projectConfig.reportDate;
    if (!["ALL", "진행전"].includes(StatusChips.get("voc"))) StatusChips._v.voc = "ALL";   // 새 행(진행전)이 상태 버튼에 가려지지 않게
    return Object.assign({ id: this.nextId({ system }), system, judge: Metrics.VOC_JUDGE.indexOf(jF) !== -1 ? jF : "미판정",
      stage: WBSEngine.vocStageFor(system, regDate), title: I18N.t("신규 VOC 요청사항"), detail: "", priority: "중",
      requester: "", regDate, dueDate: "", status: "진행전", action: "" }, o);
  },
  set(row, field, value) { VocRules.set(row, field, value); },
  put(row, field, value) { VocRules.put(row, field, value); },
  // 엑셀에서 읽은 행: 판정 · 단계 · 심각도는 정한 값만, 예전 말도 받음 (접수 → 진행전, 제외 → 완료 + 설명 종결, 높음 · 보통 · 낮음 → 상 · 중 · 하)
  fromExcel(v, raw) {
    if (/^(접수|대기\(접수\)|착수전\(접수\))$/.test(v.status)) v.status = "진행전";
    v.judge = Metrics.judgeOf({ judge: v.judge });
    v.stage = Metrics.VOC_STAGES.indexOf(String(raw.stage || "").trim()) !== -1 ? String(raw.stage).trim() : "";
    v.severity = Metrics.VOC_SEVERITY.indexOf(String(raw.severity || "").trim()) !== -1 ? String(raw.severity).trim() : "";
    if (v.status === "제외") { v.status = "완료"; if (v.judge === "미판정") v.judge = "설명 종결"; }
    v.priority = ({ "높음": "상", "보통": "중", "낮음": "하" })[v.priority] || v.priority;
    return v;
  },
  // 엑셀에만 있는 새 행: 파일에 적힌 단계는 그대로(자동 단계와 다르면 직접 지정), 끝난 건의 완료일이 비면 완료 예정일 — 기준일보다 뒤일 수는 없음
  newFromExcel(v) {
    if (v.stage && v.stage !== WBSEngine.vocStageFor(v.system, v.regDate)) v.stageManual = true;
    const rep = projectConfig.reportDate;
    if (Metrics.VOC_DONE.indexOf(v.status) !== -1 && !v.doneDate) v.doneDate = v.dueDate && v.dueDate < rep ? v.dueDate : rep;
  },
  afterPasteRow(item) { if (item && !item.stageManual) item.stage = WBSEngine.vocStageFor(item.system, item.regDate) || item.stage || ""; },
  cellAttach(r) { return AttachManager.listCell("voc", r); },
  cellActions(r, idx) {
    return `<div class="lt-act-pair"><button type="button" class="btn btn-sm patch-copy-btn" data-click="PatchList.copyFromVoc" data-click-args="${UiEvents.args(idx)}" title="패치 목록으로 복사">🚀</button>`
      + ButtonStandard.del("ListKit.remove", UiEvents.args("voc", ListKit.rk(r))) + `</div>`;
  },
};

VocList.render = function () {
  if (!document.getElementById("vocTableBody")) return;
  const idx = new Map(vocData.map((r, i) => [r, i]));
  const f = ListKit.apply("voc", vocData);   // 필터 줄 · 상태 버튼 (목록 정의 표 LISTS.voc)
  ListTable.render("voc", f.rows.map(row => ({ row, idx: idx.get(row) })),
    r => Metrics.judgeOf(r) === "미판정" && !Metrics.isDel(r) ? ' class="voc-undecided"' : "", () => {
      RecordPanel.decorate("voc");
      GridPaste.appendNewRow("vocTable", ListKit.cols("voc", "table").length, "title", "+ 새 VOC 요청 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)");
    });
  const st = Metrics.vocStats(f.base);
  const sum = document.getElementById("vocListSummary");
  if (sum) sum.textContent = I18N.tf("판정 대기 {u} · 처리율 {r}", { u: st.undecided, r: st.rateText });
};
VocList.chipOf = r => [(Metrics.isReady(r) || r.status === "착수전" || !r.status) ? Metrics.ST.READY : r.status, Metrics.vocLate(r, projectConfig.reportDate) ? "지연" : ""];

// 요구사항 · VOC 엑셀 영역 붙여넣기 — 열은 목록 정의 표(LISTS.req · voc.cols)
ListKit.registerPaste("req");
ListKit.registerPaste("voc");

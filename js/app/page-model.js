// =============================================================================
// IOSTAR-Lens — 자료 설정 › 자료 모델 (여러 표를 관계로 조합, docs/DESIGN.md 9)
//  표 = 파일 · 메타정보(또는 내 자료 [파일 읽기])에서 읽고 [이 PC 에 표로 저장]한 것 (자료 id "ds_<메타정보 id>")
//  조합 적용 → 엔진의 "current" 가 조합한 보기로 바뀜 → 읽기 결과 · OLAP · 분석 · 상태 구간이 그대로 씀
//  조합 결과가 한도를 넘으면 경고만 하고 조합하지 않음 (js/core/model.js LIMITS)
// =============================================================================
/* global LensScreens, LensPage, LensUi, LensNotice, LensDialog, LensEngine, LensStore, LensCols, LensOlapModule, UNREADABLE_MSG */
var LensOlap = LensOlapModule();

Object.assign(LensPage, {
  models: [],
  model: null,
  dsList: [],
  engineLoaded: new Map(),

  async initModel() {
    const on = (n, f) => LensUi.on(n, f.bind(this));
    on("selectModel", el => this.selectModel(el.value));
    on("newModel", () => this.newModel());
    on("demoModel", btn => LensUi.busy(btn, () => this.demoModel()));
    on("saveModel", btn => LensUi.busy(btn, () => this.saveModel()));
    on("exportModel", () => this.exportModel());
    on("importModel", el => { if (el.files[0]) this.importModel(el.files[0]); el.value = ""; });
    on("deleteModel", () => this.deleteModel());
    on("mdAddTable", () => { this.collectModel(); this.model.tables.push({ alias: "", meta: "" }); this.renderModel(); });
    on("mdAddRel", () => { this.collectModel(); this.model.relations.push({ from: { table: this.model.base || "", cols: [""] }, to: { table: "", cols: [] }, match: { ignoreCase: false, zeroPad: false } }); this.renderModel(); });
    on("mdAddHier", () => { this.collectModel(); this.model.hierarchies.push({ name: "새 계층", levels: [""] }); this.renderModel(); });
    on("mdAddMeas", () => { this.collectModel(); this.model.measures.push({ name: "", expr: "", fmt: "num" }); this.renderModel(); });
    on("mdDel", el => { this.collectModel(); this.model[el.getAttribute("data-list")].splice(+el.getAttribute("data-i"), 1); this.renderModel(); });
    on("mdHierAdd", el => { this.collectModel(); this.model.hierarchies[+el.getAttribute("data-i")].levels.push(""); this.renderModel(); });
    on("mdHierDel", el => { this.collectModel(); this.model.hierarchies[+el.getAttribute("data-i")].levels.splice(+el.getAttribute("data-j"), 1); this.renderModel(); });
    on("mdChange", () => { this.collectModel(); this.renderModel(); });
    on("mdIvToggle", el => { document.getElementById("mdIvForm").classList.toggle("hidden", !el.checked); if (el.checked) { this.collectModel(); if (!this.model.intervals || !this.model.intervals.item) this.guessModelIv(); } });
    on("mdIvGuess", () => { this.collectModel(); this.guessModelIv(); });
    on("applyModel", btn => LensUi.busy(btn, () => this.applyModel()));
    await this.refreshModels();
  },

  async refreshModels(selId) {
    try { this.models = await LensStore.listModels(); this.dsList = await LensStore.listDatasets(); } catch (e) { console.warn("model list", e); this.models = []; this.dsList = []; }
    const sel = document.getElementById("selModel");
    const cur = selId !== undefined ? selId : this.model ? this.model.id : "";
    sel.innerHTML = '<option value="">(모델을 고르세요)</option>' + this.models.map(m => '<option value="' + LensUi.esc(m.id) + '">' + LensUi.esc(m.name) + " · 표 " + m.tables.length + "개</option>").join("");
    sel.value = this.models.some(m => m.id === cur) ? cur : "";
    if (this.model) this.renderModel();
  },

  newModel() {
    this.model = { id: "md" + Date.now().toString(36), name: "새 모델", tables: [], base: "", relations: [], hierarchies: [], measures: [], intervals: null, viewPresets: [], olapViews: [] };
    document.getElementById("selModel").value = "";
    this.renderModel();
  },

  selectModel(id) {
    const m = this.models.find(x => x.id === id);
    if (!m) return;
    this.model = JSON.parse(JSON.stringify(m));
    this.renderModel();
  },

  // 별칭 → 저장된 표 정보
  dsOf(alias) {
    const t = this.model.tables.find(x => x.alias === alias);
    return t ? this.dsList.find(d => d.metaId === t.meta) : null;
  },
  colsOfAlias(alias) { const d = this.dsOf(alias); return d ? d.columns : []; },
  keysOfAlias(alias) { const d = this.dsOf(alias); return d ? d.columns.filter(c => c.role === "key").map(c => c.name) : []; },
  kindOfAlias(alias) { const d = this.dsOf(alias); return d && d.meta ? d.meta.kind || "fact" : "fact"; },
  qualifiedCols(filter) {
    const out = [];
    this.model.tables.forEach(t => { if (!t.alias) return; this.colsOfAlias(t.alias).forEach(c => { if (!filter || filter(c)) out.push({ name: t.alias + "." + c.name, c }); }); });
    return out;
  },

  renderModel() {
    const m = this.model, ed = document.getElementById("modelEditor");
    if (!m) { ed.classList.add("hidden"); return; }
    ed.classList.remove("hidden");
    const esc = LensUi.esc;
    const opt = (list, v, none) => (none != null ? '<option value="">' + none + "</option>" : "") + list.map(x => { const val = typeof x === "string" ? x : x.v, lab = typeof x === "string" ? x : x.l; return '<option value="' + esc(val) + '"' + (val === v ? " selected" : "") + ">" + esc(lab) + "</option>"; }).join("");
    document.getElementById("mdName").value = m.name;
    // 표
    const dsOpts = this.dsList.map(d => ({ v: d.metaId, l: d.name + " (" + (d.meta && d.meta.kind === "master" ? "기준" : "실적") + " · " + LensUi.fmtInt(d.rowCount) + "행)" }));
    document.getElementById("mdTables").innerHTML = '<thead><tr><th>별칭</th><th>저장된 표</th><th>종류</th><th>키 열</th><th>행</th><th></th></tr></thead><tbody>' +
      (m.tables.length ? m.tables.map((t, i) => {
        const d = this.dsList.find(x => x.metaId === t.meta);
        return '<tr data-i="' + i + '"><td><input type="text" data-f="alias" value="' + esc(t.alias) + '" data-change="mdChange"></td><td><select data-f="meta" data-change="mdChange">' + opt(dsOpts, t.meta, "(고르세요)") + "</select></td>" +
          "<td>" + (d ? (d.meta && d.meta.kind === "master" ? '<span class="badge info">기준</span>' : '<span class="badge">실적 · 이력</span>') : "") + "</td><td>" + esc(d ? d.columns.filter(c => c.role === "key").map(c => c.name).join(", ") : "") + '</td><td class="num">' + (d ? LensUi.fmtInt(d.rowCount) : "") +
          '</td><td><button type="button" class="btn" data-btn="danger" data-act="mdDel" data-list="tables" data-i="' + i + '">✕</button></td></tr>';
      }).join("") : '<tr><td colspan="6" class="muted">[+ 표 추가]로 저장된 표를 넣으세요. 저장된 표가 없으면 ' + LensUi.esc(LensScreens.ref("home")) + '에서 파일을 읽고 [이 PC 에 저장]을 누르세요.</td></tr>') + "</tbody>";
    const aliases = m.tables.map(t => t.alias).filter(Boolean);
    const facts = aliases.filter(a => this.kindOfAlias(a) !== "master");
    if (!m.base || aliases.indexOf(m.base) < 0) m.base = facts[0] || aliases[0] || "";
    document.getElementById("mdBase").innerHTML = opt(facts.length ? facts : aliases, m.base);
    // 관계
    const masters = aliases.filter(a => this.kindOfAlias(a) === "master");
    const checks = this.modelChecks || [];
    document.getElementById("mdRels").innerHTML = '<thead><tr><th>실적(또는 기준) 표</th><th>열</th><th></th><th>기준 표</th><th>키</th><th>맞춤</th><th>확인</th><th></th></tr></thead><tbody>' +
      (m.relations.length ? m.relations.map((r, i) => {
        const keys = this.keysOfAlias(r.to.table);
        const k = Math.max(1, keys.length);
        const fromCols = this.colsOfAlias(r.from.table).map(c => c.name);
        let sel = "";
        for (let j = 0; j < k; j++) sel += '<select data-f="fromCol" data-j="' + j + '">' + opt(fromCols, (r.from.cols || [])[j] || this.guessFromCol(fromCols, keys[j]), "(열)") + "</select> ";
        const ck = checks.find(c => c.i === i);
        let res = "";
        if (ck) {
          if (!ck.ok) res = '<span class="check-bad">' + esc(ck.errors.join(" ")) + "</span>" + (ck.dupKeys && ck.dupKeys.length ? '<div class="muted small">' + esc(ck.dupKeys.slice(0, 5).map(x => x.key + " ×" + x.count).join(", ")) + "</div>" : "");
          else {
            const rate = ck.total - ck.blank ? ck.matched / (ck.total - ck.blank) : 1;
            res = '<span class="' + (rate >= 0.999 ? "check-ok" : rate >= 0.95 ? "check-warn" : "check-bad") + '">일치 ' + (Math.round(rate * 1000) / 10) + "%</span> " +
              '<span class="muted small">(' + LensUi.fmtInt(ck.matched) + " / " + LensUi.fmtInt(ck.total - ck.blank) + (ck.blank ? " · 빈 키 " + LensUi.fmtInt(ck.blank) : "") + (ck.unusedTarget ? " · 안 쓰인 기준 " + LensUi.fmtInt(ck.unusedTarget) : "") + ")</span>" +
              (ck.missing.length ? '<div class="small">기준에 없는 값 ' + ck.missingKinds + "종: " + esc(ck.missing.slice(0, 5).map(x => x.key + " " + LensUi.fmtInt(x.count) + "건(처음 " + x.firstRow + "행)").join(", ")) + "</div>" : "");
          }
        }
        return '<tr data-i="' + i + '"><td><select data-f="from" data-change="mdChange">' + opt(aliases, r.from.table, "(표)") + "</select></td><td>" + sel + "</td><td>→</td>" +
          '<td><select data-f="to" data-change="mdChange">' + opt(masters, r.to.table, "(기준 표)") + "</select></td><td>" + esc(keys.join(", ") || "-") + "</td>" +
          '<td><label class="chk small"><input type="checkbox" data-f="ignoreCase"' + (r.match && r.match.ignoreCase ? " checked" : "") + '> 대소문자 무시</label><label class="chk small"><input type="checkbox" data-f="zeroPad"' + (r.match && r.match.zeroPad ? " checked" : "") + "> 앞자리 0 무시</label></td>" +
          "<td>" + res + '</td><td><button type="button" class="btn" data-btn="danger" data-act="mdDel" data-list="relations" data-i="' + i + '">✕</button></td></tr>';
      }).join("") : '<tr><td colspan="8" class="muted">예: 이벤트.설비코드 → 설비(키 설비코드), 설비.라인코드 → 라인, 이벤트.이벤트코드 → 상태코드</td></tr>') + "</tbody>";
    // 계층
    const qn = this.qualifiedCols(c => c.kind === "dict").map(x => x.name);
    document.getElementById("mdHier").innerHTML = m.hierarchies.map((h, i) => '<div class="hier-line" data-i="' + i + '"><input type="text" data-f="name" value="' + esc(h.name) + '">' +
      h.levels.map((lv, j) => (j ? "<span>›</span>" : "") + '<select data-f="lv" data-j="' + j + '">' + opt(qn, lv, "(열)") + '</select><button type="button" class="btn" data-act="mdHierDel" data-i="' + i + '" data-j="' + j + '" title="이 단계 빼기">−</button>').join("") +
      '<button type="button" class="btn" data-act="mdHierAdd" data-i="' + i + '">+ 단계</button><button type="button" class="btn" data-btn="danger" data-act="mdDel" data-list="hierarchies" data-i="' + i + '">✕</button></div>').join("") || '<div class="muted small">예: 공장 › 라인 › 설비, 상태 분류 › 상태명</div>';
    document.getElementById("mdMeas").innerHTML = m.measures.map((x, i) => '<div class="meas-line" data-i="' + i + '"><input type="text" data-f="name" placeholder="이름" value="' + esc(x.name) + '"><input type="text" data-f="expr" placeholder="sum([열]) / count()" value="' + esc(x.expr) + '">' +
      '<select data-f="fmt"><option value="num"' + (x.fmt !== "pct" ? " selected" : "") + '>숫자</option><option value="pct"' + (x.fmt === "pct" ? " selected" : "") + '>%</option></select><button type="button" class="btn" data-btn="danger" data-act="mdDel" data-list="measures" data-i="' + i + '">✕</button></div>').join("") || '<div class="muted small">없어도 됩니다 — 다차원 분석에서 건수 · 합계 · 평균 · 최소 · 최대는 바로 고를 수 있음</div>';
    // 상태 구간
    const iv = m.intervals || {};
    document.getElementById("mdIvOn").checked = !!iv.enabled;
    document.getElementById("mdIvForm").classList.toggle("hidden", !iv.enabled);
    const all = this.qualifiedCols().map(x => x.name);
    const dts = this.qualifiedCols(c => c.type === "datetime" || c.type === "date").map(x => x.name);
    document.getElementById("mdIvItem").innerHTML = opt(qn, iv.item, "(열)");
    document.getElementById("mdIvTime").innerHTML = opt(dts, iv.time, "(열)");
    document.getElementById("mdIvState").innerHTML = opt(qn, iv.state, "(열)");
    document.getElementById("mdIvKind").innerHTML = opt(qn, iv.kind, "(없음 — 행마다 '상태 바뀜')");
    document.getElementById("mdIvStart").value = (iv.startValues || []).join(", ");
    document.getElementById("mdIvEnd").value = (iv.endValues || []).join(", ");
    LensUi.$$('input[name="mdIvMode"]').forEach(r => { r.checked = r.value === (iv.mode || "single"); });
    document.getElementById("mdIvInfer").checked = iv.inferEnd !== false;
    document.getElementById("mdIvMax").value = iv.maxMinutes || 0;
    document.getElementById("mdIvDayStart").value = iv.dayStart || "00:00";
    void all;
  },

  // 기준 표 키 이름과 같은(또는 비슷한) 열을 먼저 고름
  guessFromCol(cols, key) {
    if (!key) return "";
    return cols.find(c => c === key) || cols.find(c => c.indexOf(key) >= 0 || key.indexOf(c) >= 0) || "";
  },

  collectModel() {
    const m = this.model;
    if (!m) return null;
    m.name = document.getElementById("mdName").value.trim();
    LensUi.$$("#mdTables tr[data-i]").forEach(tr => {
      const t = m.tables[+tr.getAttribute("data-i")];
      t.alias = tr.querySelector('[data-f="alias"]').value.trim();
      t.meta = tr.querySelector('[data-f="meta"]').value;
      const d = this.dsList.find(x => x.metaId === t.meta);
      if (d && !t.alias) t.alias = (d.name || "").replace(/[.\s]+/g, "_").slice(0, 20);
    });
    m.base = document.getElementById("mdBase").value || m.base;
    LensUi.$$("#mdRels tr[data-i]").forEach(tr => {
      const r = m.relations[+tr.getAttribute("data-i")];
      r.from.table = tr.querySelector('[data-f="from"]').value;
      r.to.table = tr.querySelector('[data-f="to"]').value;
      r.from.cols = LensUi.$$('[data-f="fromCol"]', tr).map(s => s.value);
      r.to.cols = this.keysOfAlias(r.to.table);
      r.match = { ignoreCase: tr.querySelector('[data-f="ignoreCase"]').checked, zeroPad: tr.querySelector('[data-f="zeroPad"]').checked };
    });
    LensUi.$$("#mdHier .hier-line").forEach(div => {
      const h = m.hierarchies[+div.getAttribute("data-i")];
      h.name = div.querySelector('[data-f="name"]').value.trim();
      h.levels = LensUi.$$('[data-f="lv"]', div).map(s => s.value);
    });
    LensUi.$$("#mdMeas .meas-line").forEach(div => {
      const x = m.measures[+div.getAttribute("data-i")];
      x.name = div.querySelector('[data-f="name"]').value.trim();
      x.expr = div.querySelector('[data-f="expr"]').value.trim();
      x.fmt = div.querySelector('[data-f="fmt"]').value;
    });
    const split = id => document.getElementById(id).value.split(",").map(s => s.trim()).filter(Boolean);
    m.intervals = {
      enabled: document.getElementById("mdIvOn").checked,
      item: document.getElementById("mdIvItem").value, time: document.getElementById("mdIvTime").value,
      state: document.getElementById("mdIvState").value, kind: document.getElementById("mdIvKind").value,
      startValues: split("mdIvStart"), endValues: split("mdIvEnd"),
      mode: (LensUi.$('input[name="mdIvMode"]:checked') || {}).value || "single",
      inferEnd: document.getElementById("mdIvInfer").checked,
      maxMinutes: Math.max(0, +document.getElementById("mdIvMax").value || 0),
      dayStart: document.getElementById("mdIvDayStart").value || "00:00"
    };
    return m;
  },

  // 상태 구간 칸 짐작: 기준 실적 표에서 기준 표로 가는 첫 관계의 열 = 항목, 시각 = 날짜시각 열,
  //  기준 표 중 값에 시작/종료가 함께 있는 열 = 구분, 이름이 상태 · 상태명인 열 = 상태
  guessModelIv() {
    const m = this.model;
    const isStart = v => /^(시작|개시|발생|on|start|begin|in)$/i.test(String(v).trim());
    const isEnd = v => /^(종료|끝|해제|복구|off|end|stop|out|finish)$/i.test(String(v).trim());
    const rel = m.relations.find(r => r.from.table === m.base && r.from.cols[0]);
    const iv = Object.assign({ enabled: true, mode: "single", inferEnd: true, maxMinutes: 0 }, m.intervals || {});
    if (rel) iv.item = m.base + "." + rel.from.cols[0];
    const t = this.qualifiedCols(c => c.type === "datetime");
    if (t.length) iv.time = (t.find(x => x.name.indexOf(m.base + ".") === 0) || t[0]).name;
    const dictCols = this.qualifiedCols(c => c.kind === "dict" && c.dict);
    const kindCol = dictCols.find(x => x.c.dict.some(isStart) && x.c.dict.some(isEnd));
    if (kindCol) { iv.kind = kindCol.name; iv.startValues = kindCol.c.dict.filter(isStart); iv.endValues = kindCol.c.dict.filter(isEnd); }
    const stateCol = dictCols.find(x => /상태명|상태$|state|status/i.test(x.c.name) && x !== kindCol && x.name !== iv.item);
    if (stateCol) iv.state = stateCol.name;
    m.intervals = iv;
    this.renderModel();
    if (!rel || !stateCol || !iv.time) LensNotice.show("일부 칸을 찾지 못했습니다. 직접 골라 주세요.", "warning");
  },

  modelErrors(m) {
    const out = [];
    if (!m.name) out.push("모델 이름이 비어 있습니다.");
    if (!m.tables.length) out.push("표가 없습니다.");
    const al = m.tables.map(t => t.alias);
    if (al.some(a => !a)) out.push("별칭이 빈 표가 있습니다.");
    if (al.some(a => /[.]/.test(a))) out.push("별칭에 점(.)은 쓸 수 없습니다.");
    if (new Set(al).size !== al.length) out.push("별칭이 겹칩니다.");
    m.tables.forEach(t => { if (!this.dsList.some(d => d.metaId === t.meta)) out.push("'" + t.alias + "' 의 저장된 표를 고르세요."); });
    if (!m.base) out.push("기준 실적 표를 고르세요.");
    m.relations.forEach((r, i) => {
      if (!r.from.table || !r.to.table) out.push("관계 " + (i + 1) + ": 표를 고르세요.");
      else if (!r.to.cols.length) out.push("관계 " + (i + 1) + ": 기준 표 '" + r.to.table + "' 에 키 열이 없습니다 (" + LensScreens.ref("source") + "에서 의미 = 키).");
      else if (r.from.cols.some(c => !c)) out.push("관계 " + (i + 1) + ": 연결할 열을 고르세요.");
    });
    m.measures.forEach(x => {
      if (!x.name || !x.expr) { out.push("계산 측정값: 이름과 식을 모두 적어 주세요."); return; }
      try { LensOlap.parseExpr(x.expr); } catch (e) { out.push("계산 측정값 '" + x.name + "': " + e.message); }
    });
    const iv = m.intervals;
    if (iv && iv.enabled) {
      if (!iv.item || !iv.time || !iv.state) out.push("상태 구간: 항목 · 시각 · 상태 열을 고르세요.");
      if (iv.kind && (!iv.startValues.length || !iv.endValues.length)) out.push("상태 구간: 시작 값과 종료 값을 모두 적어 주세요.");
    }
    return out;
  },

  async saveModel() {
    const m = this.collectModel();
    if (!m) { LensNotice.show("먼저 모델을 만들거나 고르세요.", "warning"); return; }
    const errs = this.modelErrors(m);
    if (errs.length) { LensDialog.alert("모델을 저장할 수 없습니다.\n\n- " + errs.join("\n- "), "자료 모델"); return; }
    await LensStore.saveModel(JSON.parse(JSON.stringify(m)));
    await this.refreshModels(m.id);
    LensNotice.show("자료 모델 '" + m.name + "' 을(를) 저장했습니다.");
  },

  exportModel() {
    const m = this.collectModel();
    if (!m) return;
    const metas = this.metas.filter(x => m.tables.some(t => t.meta === x.id));
    LensUi.download(new Blob([JSON.stringify({ format: "iostar-lens-model", version: 1, app: LensApp.version, models: [m], metas }, null, 2)], { type: "application/json" }), "Lens_자료모델_" + m.name + ".json");
  },

  async importModel(file) {
    let obj = null;
    try { obj = JSON.parse(await file.text()); } catch (e) { obj = null; }
    if (!obj || obj.format !== "iostar-lens-model" || !obj.models || !obj.models.length) { LensDialog.alert(UNREADABLE_MSG, "자료 모델 가져오기"); return; }
    for (const x of obj.metas || []) await LensStore.saveMeta(x);
    for (const x of obj.models) await LensStore.saveModel(x);
    this.metas = await LensStore.listMetas();
    this.renderMetaSelect();
    await this.refreshModels(obj.models[0].id);
    this.selectModel(obj.models[0].id);
    LensNotice.show("자료 모델 " + obj.models.length + "개(메타정보 " + (obj.metas || []).length + "개)를 가져왔습니다. 표 자료는 각 파일을 " + LensScreens.ref("home") + "에서 읽어 저장하세요.");
  },

  async deleteModel() {
    const id = document.getElementById("selModel").value;
    const m = this.models.find(x => x.id === id);
    if (!m) { LensNotice.show("삭제할 모델을 고르세요.", "warning"); return; }
    if (!(await LensDialog.confirm("자료 모델 '" + m.name + "' 을(를) 삭제할까요? (표 자료는 그대로)", "자료 모델 삭제", "삭제"))) return;
    await LensStore.deleteModel(id);
    if (this.model && this.model.id === id) { this.model = null; this.renderModel(); }
    await this.refreshModels("");
  },

  // 필요한 표를 IndexedDB 에서 엔진으로 (바뀐 것만)
  async ensureTables(metaIds) {
    for (const metaId of metaIds) {
      const id = "ds_" + metaId;
      const info = this.dsList.find(d => d.id === id);
      if (!info) throw new Error("저장된 표를 찾을 수 없습니다: " + metaId);
      if (this.engineLoaded.get(id) === info.saved) continue;
      const { table } = await LensStore.loadDataset(id);
      await LensEngine.call("importTable", { id, table, meta: info.meta }, null, [table.rowNos].concat(table.columns.map(c => c.buffer)));
      this.engineLoaded.set(id, info.saved);
    }
  },

  async applyModel() {
    const m = this.collectModel();
    if (!m) { LensNotice.show("먼저 모델을 만들거나 고르세요.", "warning"); return; }
    const errs = this.modelErrors(m);
    if (errs.length) { LensDialog.alert("조합할 수 없습니다.\n\n- " + errs.join("\n- "), "자료 모델"); return; }
    const t0 = performance.now();
    let r;
    try {
      this.dsList = await LensStore.listDatasets();
      await this.ensureTables(m.tables.map(t => t.meta));
      r = await LensEngine.call("applyModel", { model: JSON.parse(JSON.stringify(m)) });
    } catch (e) { this.fail(e, "조합"); return; }
    this.modelChecks = r.checks;
    this.renderModel();
    const box = document.getElementById("mdChecks");
    if (r.tooBig) {
      box.innerHTML = '<div class="notice is-open notice-warning"><span class="notice-icon">⚠</span><span class="notice-text">조합하지 않았습니다 — ' + LensUi.esc(r.reasons.join(" ")) + "</span></div>";
      LensDialog.alert("자료가 너무 커서 조합하지 않았습니다.\n\n- " + r.reasons.join("\n- ") + "\n\n기준 실적 표를 기간으로 나누어 읽거나, 관계 · 기준 표 수를 줄여 주세요. 지금 자료는 그대로입니다.", "조합 크기 경고");
      this.limitHit(/메모리/.test(r.reasons.join("")) ? "modelExtraMB" : /기준 표/.test(r.reasons.join("")) ? "modelMasterRows" : "modelBaseRows", m.name + ": 조합하지 않음 — " + r.reasons.join(" "));
      this.log({ what: "자료 모델 조합 (한도 초과 — 안 함)", target: m.name, rows: r.estimate.rows, ms: performance.now() - t0, engine: r.estimate.extraBytes });
      return;
    }
    const bad = r.checks.filter(c => !c.ok).length;
    box.innerHTML = '<div class="muted small">조합 ' + LensUi.fmtMs(r.ms) + " · 기준 실적 " + LensUi.fmtInt(r.rowCount) + "행 · 닿는 기준 표 " + r.estimate.tables + "개 · 가상 열 " + r.estimate.virtualColumns + "개 · 추가 메모리 최대 약 " + LensUi.fmtBytes(r.estimate.extraBytes) + (bad ? ' · <span class="check-bad">쓰지 않은 관계 ' + bad + "개</span>" : "") + "</div>";
    const meta = { id: m.id, modelId: m.id, name: "모델: " + m.name, intervals: m.intervals && m.intervals.enabled ? m.intervals : null, viewPresets: m.viewPresets || [], olapViews: m.olapViews || [], hierarchies: m.hierarchies || [], measures: m.measures || [] };
    this.loaded = {
      rowCount: r.rowCount, columns: r.columns, bytes: r.bytes, meta, fileName: meta.name,
      info: { kind: "model" }, extra: [], appended: false, fileSize: null,
      report: { rows: r.rowCount, dropped: 0, empty: 0, errorTotal: 0, errors: [], errorSummary: [] },
      timing: { total: r.ms }
    };
    this.log({ what: "자료 모델 조합", target: m.name, rows: r.rowCount, cols: r.columns.length, ms: performance.now() - t0, detail: "관계 " + r.checks.length + " · 가상 열 " + r.estimate.virtualColumns, engine: r.estimate.extraBytes });
    this.renderResult();
    this.onDataLoaded();
    LensNotice.show("'" + m.name + "' 을(를) 조합했습니다 (" + LensUi.fmtInt(r.rowCount) + "행). 다차원 분석 · 그래프" + (meta.intervals ? " · 상태 구간" : "") + "에서 기준 표 열까지 쓸 수 있습니다." + (bad ? " 쓰지 않은 관계가 있습니다 — 확인 칸을 보세요." : ""), bad ? "warning" : "info");
    if (meta.intervals) await this.runIntervals(true);
  },

  // ---------------- 시험 묶음 ----------------
  DEMO_COLS: {
    설비: [["설비코드", "key"], ["설비명", "dim"], ["라인코드", "dim"], ["설비유형", "dim"], ["도입연도", "dim"]],
    라인: [["라인코드", "key"], ["라인명", "dim"], ["공장", "dim"]],
    상태코드: [["코드", "key"], ["상태명", "dim"], ["분류", "dim"], ["구분", "dim"], ["표시순서", "measure"]],
    이벤트: [["설비코드", "dim"], ["이벤트코드", "dim"], ["발생시각", "date"], ["작업자", "dim"]]
  },

  async demoModel() {
    const t0 = performance.now();
    this.progress("modelProg", { done: 0, total: 5 }, "시험 묶음 만드는 중");
    try {
      const files = await LensEngine.call("modelSample", { rows: 20000 });
      let step = 0;
      for (const f of files) {
        const meta = LensCols.newMeta(f.alias);
        meta.id = "smp_" + f.alias;
        meta.kind = f.kind;
        meta.source.fileHint = f.name.replace(/\.csv$/, "");
        meta.columns = this.DEMO_COLS[f.alias].map(([name, role]) => ({ name, role, type: role === "measure" ? "int" : role === "date" ? "datetime" : "text", rules: { required: role === "key", min: "", max: "", allowed: [], unique: false } }));
        await LensStore.saveMeta(meta);
        const file = new File([f.text], f.name, { type: "text/csv" });
        const r = await LensEngine.call("load", { file, meta, datasetId: "ds_" + meta.id, mode: "replace" });
        if (r.fatal) throw new Error(r.fatal.join(" "));
        const ex = await LensEngine.call("exportTable", { id: "ds_" + meta.id });
        await LensStore.saveDataset({ id: "ds_" + meta.id, name: f.alias, metaId: meta.id, file: f.name }, ex);
        this.progress("modelProg", { done: ++step, total: 5 }, "시험 묶음 만드는 중");
      }
      this.metas = await LensStore.listMetas();
      this.renderMetaSelect();
      this.engineLoaded.clear();
      const m = {
        id: "smp_model", name: "설비 이벤트 (시험 묶음)",
        tables: [{ alias: "이벤트", meta: "smp_이벤트" }, { alias: "설비", meta: "smp_설비" }, { alias: "라인", meta: "smp_라인" }, { alias: "상태코드", meta: "smp_상태코드" }],
        base: "이벤트",
        relations: [
          { from: { table: "이벤트", cols: ["설비코드"] }, to: { table: "설비", cols: ["설비코드"] }, match: { ignoreCase: true, zeroPad: false } },
          { from: { table: "설비", cols: ["라인코드"] }, to: { table: "라인", cols: ["라인코드"] }, match: { ignoreCase: true, zeroPad: false } },
          { from: { table: "이벤트", cols: ["이벤트코드"] }, to: { table: "상태코드", cols: ["코드"] }, match: { ignoreCase: false, zeroPad: true } }
        ],
        hierarchies: [{ name: "설비 계층", levels: ["라인.공장", "라인.라인명", "설비.설비코드"] }, { name: "상태 계층", levels: ["상태코드.분류", "상태코드.상태명"] }],
        measures: [{ name: "이벤트 수", expr: "count()", fmt: "num" }],
        intervals: { enabled: true, item: "이벤트.설비코드", time: "이벤트.발생시각", state: "상태코드.상태명", kind: "상태코드.구분", startValues: ["시작"], endValues: ["종료"], mode: "single", inferEnd: true, maxMinutes: 0, dayStart: "05:00" },
        viewPresets: [],
        olapViews: [
          { name: "공장 › 라인 × 상태 분류 — 시간", src: "ivtable", rows: [{ col: "라인.공장" }, { col: "라인.라인명" }], cols: [{ col: "상태코드.분류" }], filterZone: [], filters: {}, meas: ["expr|시간(시간)"], sort: "label" },
          { name: "설비유형 × 월 › 상태 — 고장 · 정지 시간", src: "ivtable", rows: [{ col: "설비.설비유형" }], cols: [{ col: "구간.시작", bucket: "month" }, { col: "상태코드.분류" }], filterZone: [], filters: { "상태코드.분류": ["고장", "비가동"] }, meas: ["expr|시간(시간)"], sort: "value" },
          { name: "상태 분류 › 상태명 — 이벤트 수", src: "current", rows: [{ col: "상태코드.분류" }, { col: "상태코드.상태명" }], cols: [], filterZone: [], filters: {}, meas: ["count|"], sort: "value" }
        ]
      };
      await LensStore.saveModel(m);
      await this.refreshModels(m.id);
      this.selectModel(m.id);
      this.progress("modelProg", null);
      this.log({ what: "시험 묶음 만들기", target: m.name, rows: 20000, ms: performance.now() - t0 });
      await this.applyModel();
    } catch (e) { this.progress("modelProg", null); this.fail(e, "시험 묶음"); }
  }
});

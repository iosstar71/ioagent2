// =============================================================================
// IOSTAR-Lens — 자료 설정 › 파일 · 메타정보
//  파일 고르기(또는 시험 자료 만들기) → 앞부분 미리 보기 → 메타정보(열 의미 · 자료형 · 규칙) → 이 규칙으로 읽기
// =============================================================================
/* global LensScreens, LensPage, LensUi, LensNotice, LensDialog, LensEngine, LensStore, LensCols, UNREADABLE_MSG */
Object.assign(LensPage, {
  sampleBlob: null,

  async initSource() {
    const on = (n, f) => LensUi.on(n, f.bind(this));
    on("pickFile", el => { if (el.files && el.files[0]) this.useFile(el.files[0]); el.value = ""; });
    on("srcOpt", () => this.reprobe());
    on("sheet", () => this.reprobe());
    on("selectMeta", el => this.selectMeta(el.value));
    on("metaFromFile", () => this.metaFromFile());
    on("saveMeta", btn => LensUi.busy(btn, () => this.saveMeta()));
    on("exportMeta", () => this.exportMeta());
    on("importMeta", el => { if (el.files[0]) this.importMeta(el.files[0]); el.value = ""; });
    on("deleteMeta", () => this.deleteMeta());
    on("readFile", btn => LensUi.busy(btn, () => this.readFile()));
    on("makeSample", btn => LensUi.busy(btn, () => this.makeSample()));
    on("downloadSample", () => { if (this.sampleBlob) LensUi.download(this.sampleBlob, this.file.name); });
    on("ivToggle", el => { document.getElementById("ivForm").classList.toggle("hidden", !el.checked); if (el.checked) this.guessIntervals(false); });
    on("metaRole", el => this.onRole(el));
    try { this.metas = await LensStore.listMetas(); } catch (e) { console.warn("meta list", e); this.metas = []; }
    this.renderMetaSelect();
  },

  // ---------------- 파일 ----------------
  async useFile(file, presetMeta) {
    this.file = file;
    document.getElementById("fileInfo").textContent = file.name + " · " + LensUi.fmtBytes(file.size);
    document.getElementById("btnRead").disabled = false;
    // 파일 이름 힌트가 맞는 메타정보를 먼저
    const hit = presetMeta || this.metas.find(m => m.source && m.source.fileHint && file.name.indexOf(m.source.fileHint) >= 0);
    if (hit) { this.meta = JSON.parse(JSON.stringify(hit)); this.renderMetaSelect(hit.id); this.fillSourceUi(); }
    await this.reprobe(!hit);
  },

  fillSourceUi() {
    const m = this.meta;
    if (!m) return;
    document.getElementById("selEnc").value = m.source.encoding || "auto";
    document.getElementById("selDelim").value = m.source.delimiter || "auto";
    document.getElementById("inHeaderRow").value = m.headerRow || 1;
    document.getElementById("inDataRow").value = m.dataStartRow || 2;
  },

  sourceOpts() {
    const hr = Math.max(1, parseInt(document.getElementById("inHeaderRow").value, 10) || 1);
    let dr = parseInt(document.getElementById("inDataRow").value, 10) || hr + 1;
    if (dr <= hr) { dr = hr + 1; document.getElementById("inDataRow").value = dr; }
    const sel = document.getElementById("selSheet");
    return {
      sheet: sel.disabled ? "" : sel.value,
      encoding: document.getElementById("selEnc").value,
      delimiter: document.getElementById("selDelim").value,
      headerRow: hr, dataStartRow: dr
    };
  },

  async reprobe(makeMeta) {
    if (!this.file) return;
    const o = this.sourceOpts();
    if (!o.sheet && this.meta && this.meta.source.sheet) o.sheet = this.meta.source.sheet;
    try {
      this.probe = await LensEngine.call("probe", { file: this.file, opts: o });
    } catch (e) {
      this.probe = null;
      document.getElementById("headPreview").innerHTML = '<div class="empty">' + LensUi.esc(UNREADABLE_MSG) + "</div>";
      document.getElementById("btnRead").disabled = true;
      this.fail(e, "파일 미리 보기");
      return;
    }
    const info = this.probe.info;
    const sel = document.getElementById("selSheet");
    if (info.kind === "xlsx") {
      sel.disabled = false;
      sel.innerHTML = info.sheets.map(s => '<option value="' + LensUi.esc(s.name) + '">' + LensUi.esc(s.name) + (s.hidden ? " (숨김)" : "") + "</option>").join("");
      sel.value = info.sheet;
    } else { sel.disabled = true; sel.innerHTML = '<option value="">(CSV — 시트 없음)</option>'; }
    const encName = { "utf-8": "UTF-8", "euc-kr": "EUC-KR", "utf-16le": "UTF-16" };
    const delimName = { ",": "쉼표", "\t": "탭", ";": "세미콜론", "|": "세로줄" };
    document.getElementById("readHint").textContent = info.kind === "xlsx"
      ? "엑셀 · 시트 '" + info.sheet + "'" + (info.date1904 ? " · 1904 날짜 체계" : "")
      : "CSV · 글자 코드 " + (encName[info.encoding] || info.encoding) + " · 구분자 " + (delimName[info.delimiter] || info.delimiter);
    this.renderHead();
    if (makeMeta || !this.meta) this.metaFromFile(true);
    else this.renderMetaEditor();
  },

  renderHead() {
    const p = this.probe, box = document.getElementById("headPreview");
    if (!p || !p.head.length) { box.innerHTML = '<div class="empty">내용이 없습니다.</div>'; return; }
    const o = this.sourceOpts();
    const width = Math.min(40, Math.max.apply(null, p.head.map(r => r.cells.length)));
    let h = '<table class="tbl"><thead><tr><th class="rn">행</th>';
    for (let j = 0; j < width; j++) h += "<th>" + LensCols.colLetter(j) + "</th>";
    h += "</tr></thead><tbody>";
    p.head.slice(0, 15).forEach(r => {
      const cls = r.no === o.headerRow ? "is-header" : r.no < o.dataStartRow ? "is-skip" : "";
      h += '<tr class="' + cls + '"><td class="rn">' + r.no + "</td>";
      for (let j = 0; j < width; j++) { const v = r.cells[j]; h += "<td>" + LensUi.esc(v == null ? "" : v) + "</td>"; }
      h += "</tr>";
    });
    box.innerHTML = h + "</tbody></table>";
  },

  // ---------------- 시험 자료 ----------------
  async makeSample() {
    const kind = document.getElementById("smpKind").value, rows = +document.getElementById("smpRows").value;
    const format = document.getElementById("smpFmt").value, withErrors = document.getElementById("smpErr").checked;
    const t0 = performance.now();
    try {
      const r = await LensEngine.call("sample", { kind, rows, format, withErrors }, p => this.progress("smpProg", p, "만드는 중"));
      this.progress("smpProg", null);
      this.sampleBlob = r.blob;
      const name = (kind === "events" ? "시험_설비이벤트_" : "시험_생산실적_") + (rows / 10000) + "만행." + format;
      const file = new File([r.blob], name, { type: r.blob.type });
      document.getElementById("btnSmpDown").disabled = false;
      this.log({ what: "시험 자료 만들기", target: name, size: file.size, rows, ms: performance.now() - t0 });
      this.meta = null;
      this.renderMetaSelect("");
      document.getElementById("inHeaderRow").value = 1; document.getElementById("inDataRow").value = 2;
      document.getElementById("selEnc").value = "auto"; document.getElementById("selDelim").value = "auto";
      await this.useFile(file);
      LensNotice.show(name + " 을(를) 만들었습니다 (" + LensUi.fmtBytes(file.size) + "). 메타정보를 확인하고 [이 규칙으로 읽기]를 누르세요.");
    } catch (e) {
      this.progress("smpProg", null);
      this.fail(e, "시험 자료 만들기");
    }
  },

  // ---------------- 메타정보 ----------------
  renderMetaSelect(selId) {
    const sel = document.getElementById("selMeta");
    const cur = selId !== undefined ? selId : (this.meta && this.meta.id) || "";
    sel.innerHTML = '<option value="">(등록 안 함 — 지금 편집 중인 규칙)</option>' +
      this.metas.map(m => '<option value="' + LensUi.esc(m.id) + '">' + LensUi.esc(m.name) + " · 열 " + m.columns.length + "개</option>").join("");
    sel.value = this.metas.some(m => m.id === cur) ? cur : "";
  },

  selectMeta(id) {
    const m = this.metas.find(x => x.id === id);
    if (!m) return;
    this.meta = JSON.parse(JSON.stringify(m));
    this.fillSourceUi();
    if (this.file) this.reprobe(false); else this.renderMetaEditor();
  },

  metaFromFile(silent) {
    if (!this.probe) { if (!silent) LensNotice.show("먼저 파일을 고르세요.", "warning"); return; }
    const o = this.sourceOpts();
    const m = LensCols.newMeta(this.file.name.replace(/\.[^.]+$/, ""));
    m.source = { kind: this.probe.info.kind, fileHint: "", sheet: o.sheet, encoding: o.encoding, delimiter: o.delimiter };
    m.headerRow = o.headerRow; m.dataStartRow = o.dataStartRow;
    m.columns = this.probe.suggest.map(c => JSON.parse(JSON.stringify(c)));
    this.meta = m;
    this.renderMetaSelect("");
    this.renderMetaEditor();
    this.guessIntervals(true);
    if (!silent) LensNotice.show("파일 머리줄로 메타정보를 새로 만들었습니다. 열 의미 · 자료형을 확인하세요.");
  },

  sampleValues(name) {
    if (!this.probe) return "";
    const i = this.probe.header.indexOf(name);
    if (i < 0) return "";
    const o = this.sourceOpts();
    return this.probe.head.filter(r => r.no >= o.dataStartRow).slice(0, 3).map(r => (r.cells[i] == null ? "" : String(r.cells[i]))).join(" · ");
  },

  renderMetaEditor() {
    const m = this.meta, ed = document.getElementById("metaEditor");
    if (!m) { ed.classList.add("hidden"); return; }
    ed.classList.remove("hidden");
    document.getElementById("mName").value = m.name;
    document.getElementById("mHint").value = m.source.fileHint || "";
    LensUi.$$('input[name="mReload"]').forEach(r => { r.checked = r.value === (m.reload || "replace"); });
    LensUi.$$('input[name="mOnErr"]').forEach(r => { r.checked = r.value === (m.onError || "blank"); });
    LensUi.$$('input[name="mKind"]').forEach(r => { r.checked = r.value === (m.kind || "fact"); });
    const header = this.probe ? this.probe.header : [];
    const opt = (list, labels, v) => list.map(x => '<option value="' + x + '"' + (x === v ? " selected" : "") + ">" + labels[x] + "</option>").join("");
    let h = '<thead><tr><th>열 이름</th><th>예시 값</th><th>의미</th><th>자료형</th><th>필수</th><th>최소</th><th>최대</th><th>허용 값 (쉼표)</th><th>중복 금지</th></tr></thead><tbody>';
    m.columns.forEach((c, i) => {
      const r = c.rules || {};
      const missing = this.probe && header.indexOf(c.name) < 0;
      h += '<tr data-i="' + i + '"><td' + (missing ? ' class="cell-bad" title="파일 머리줄에 없음"' : "") + ">" + LensUi.esc(c.name) + (missing ? " ⚠" : "") + "</td>" +
        '<td class="muted">' + LensUi.esc(this.sampleValues(c.name)) + "</td>" +
        '<td><select data-f="role" data-change="metaRole">' + opt(LensCols.ROLES, LensCols.ROLE_LABEL, c.role) + "</select></td>" +
        '<td><select data-f="type">' + opt(LensCols.TYPES, LensCols.TYPE_LABEL, c.type) + "</select></td>" +
        '<td><input type="checkbox" data-f="required"' + (r.required ? " checked" : "") + "></td>" +
        '<td><input type="text" class="w60" data-f="min" value="' + LensUi.esc(r.min == null ? "" : r.min) + '"></td>' +
        '<td><input type="text" class="w60" data-f="max" value="' + LensUi.esc(r.max == null ? "" : r.max) + '"></td>' +
        '<td><input type="text" data-f="allowed" value="' + LensUi.esc((r.allowed || []).join(", ")) + '"></td>' +
        '<td><input type="checkbox" data-f="unique"' + (r.unique ? " checked" : "") + "></td></tr>";
    });
    const extra = header.filter(n => !m.columns.some(c => c.name === n));
    if (extra.length) h += '<tr><td colspan="9" class="muted">파일에만 있는 열 (읽지 않음): ' + LensUi.esc(extra.join(", ")) + "</td></tr>";
    document.getElementById("metaCols").innerHTML = h + "</tbody>";
    // 구간 변환
    const iv = m.intervals || {};
    document.getElementById("ivOn").checked = !!iv.enabled;
    document.getElementById("ivForm").classList.toggle("hidden", !iv.enabled);
    this.fillIvSelects();
  },

  onRole(el) {
    const tr = el.closest("tr");
    const ty = tr.querySelector('[data-f="type"]');
    const role = el.value;
    if (role === "dim" || role === "key" || role === "event") ty.value = "text";
    else if (role === "measure" && ty.value !== "int" && ty.value !== "number") ty.value = "number";
    else if (role === "date" && ty.value !== "date" && ty.value !== "datetime") ty.value = "datetime";
    this.fillIvSelects();
  },

  fillIvSelects() {
    const m = this.meta;
    if (!m) return;
    const names = LensUi.$$("#metaCols tr[data-i]").map(tr => ({ name: m.columns[+tr.getAttribute("data-i")].name, role: tr.querySelector('[data-f="role"]').value }))
      .filter(c => c.role !== "skip");
    const iv = m.intervals || {};
    const fill = (id, v, none) => {
      const s = document.getElementById(id);
      s.innerHTML = (none ? '<option value="">' + none + "</option>" : "") + names.map(c => '<option value="' + LensUi.esc(c.name) + '">' + LensUi.esc(c.name) + "</option>").join("");
      s.value = v || "";
      if (!none && !s.value && names.length) s.selectedIndex = 0;
    };
    fill("ivItem", iv.item); fill("ivState", iv.state); fill("ivTime", iv.time); fill("ivKind", iv.kind, "(없음 — 행마다 '상태 바뀜')");
    document.getElementById("ivStartVals").value = (iv.startValues || []).join(", ");
    document.getElementById("ivEndVals").value = (iv.endValues || []).join(", ");
    LensUi.$$('input[name="ivMode"]').forEach(r => { r.checked = r.value === (iv.mode || "single"); });
    document.getElementById("ivInfer").checked = iv.inferEnd !== false;
    document.getElementById("ivMax").value = iv.maxMinutes || 0;
    document.getElementById("ivEnd").value = iv.dataEnd || "";
    document.getElementById("ivDayStartMeta").value = iv.dayStart || "00:00";
  },

  // 이벤트 로그처럼 보이면 구간 변환 칸을 미리 채움 (이름 · 값으로 짐작 — 사용자가 고침)
  guessIntervals(autoEnable) {
    const m = this.meta;
    if (!m || !this.probe) return;
    const cols = m.columns.filter(c => c.role !== "skip");
    const ev = cols.filter(c => c.role === "event");
    const time = cols.find(c => c.type === "datetime");
    if (!ev.length || !time) { if (!autoEnable) this.fillIvSelects(); return; }
    const vals = name => {
      const i = this.probe.header.indexOf(name);
      return Array.from(new Set(this.probe.head.map(r => r.cells[i]).filter(v => v != null && v !== "").map(String))).slice(0, 50);
    };
    const isStart = v => /^(시작|개시|발생|on|start|begin|in)$/i.test(v.trim());
    const isEnd = v => /^(종료|끝|해제|복구|off|end|stop|out|finish)$/i.test(v.trim());
    const kindCol = ev.find(c => { const v = vals(c.name); return v.some(isStart) && v.some(isEnd); });
    const stateCol = ev.find(c => c !== kindCol) || cols.find(c => c.role === "dim" && /상태|state|status/i.test(c.name));
    const item = cols.find(c => (c.role === "dim" || c.role === "key") && c !== stateCol && c !== kindCol);
    if (!stateCol || !item) { if (!autoEnable) this.fillIvSelects(); return; }
    const kv = kindCol ? vals(kindCol.name) : [];
    m.intervals = Object.assign({ mode: "single", inferEnd: true, maxMinutes: 0, dataEnd: "" }, m.intervals || {}, {
      enabled: autoEnable ? true : (m.intervals ? m.intervals.enabled : true),
      item: item.name, state: stateCol.name, time: time.name, kind: kindCol ? kindCol.name : "",
      startValues: kv.filter(isStart), endValues: kv.filter(isEnd)
    });
    document.getElementById("ivOn").checked = !!m.intervals.enabled;
    document.getElementById("ivForm").classList.toggle("hidden", !m.intervals.enabled);
    this.fillIvSelects();
  },

  // 화면 → this.meta
  collectMeta() {
    const m = this.meta;
    if (!m) return null;
    m.name = document.getElementById("mName").value.trim();
    m.source = Object.assign({}, m.source, { fileHint: document.getElementById("mHint").value.trim() });
    const o = this.sourceOpts();
    m.source.sheet = o.sheet; m.source.encoding = o.encoding; m.source.delimiter = o.delimiter;
    if (this.probe) m.source.kind = this.probe.info.kind;
    m.headerRow = o.headerRow; m.dataStartRow = o.dataStartRow;
    m.reload = (LensUi.$('input[name="mReload"]:checked') || {}).value || "replace";
    m.onError = (LensUi.$('input[name="mOnErr"]:checked') || {}).value || "blank";
    m.kind = (LensUi.$('input[name="mKind"]:checked') || {}).value || "fact";
    LensUi.$$("#metaCols tr[data-i]").forEach(tr => {
      const c = m.columns[+tr.getAttribute("data-i")];
      const f = k => tr.querySelector('[data-f="' + k + '"]');
      c.role = f("role").value; c.type = f("type").value;
      c.rules = {
        required: f("required").checked, unique: f("unique").checked,
        min: f("min").value.trim(), max: f("max").value.trim(),
        allowed: f("allowed").value.split(",").map(s => s.trim()).filter(Boolean)
      };
    });
    const split = id => document.getElementById(id).value.split(",").map(s => s.trim()).filter(Boolean);
    m.intervals = {
      enabled: document.getElementById("ivOn").checked,
      item: document.getElementById("ivItem").value, state: document.getElementById("ivState").value,
      time: document.getElementById("ivTime").value, kind: document.getElementById("ivKind").value,
      startValues: split("ivStartVals"), endValues: split("ivEndVals"),
      mode: (LensUi.$('input[name="ivMode"]:checked') || {}).value || "single",
      inferEnd: document.getElementById("ivInfer").checked,
      maxMinutes: Math.max(0, +document.getElementById("ivMax").value || 0),
      dataEnd: document.getElementById("ivEnd").value.trim(),
      dayStart: document.getElementById("ivDayStartMeta").value || "00:00"
    };
    m.updated = new Date().toISOString();
    return m;
  },

  metaErrors(m) {
    const errs = LensCols.checkMeta(m);
    const iv = m.intervals;
    if (iv && iv.enabled && iv.kind && (!iv.startValues.length || !iv.endValues.length)) errs.push("구간 변환: 시작/종료 구분 열을 골랐으면 시작 값과 종료 값을 모두 적어 주세요.");
    if (iv && iv.enabled && iv.dataEnd && !isFinite(LensCols.parseDate(iv.dataEnd))) errs.push("구간 변환: 진행 중 끝 시각을 날짜시각으로 읽을 수 없습니다 (예: 2026-12-31 23:59).");
    return errs;
  },

  async saveMeta() {
    const m = this.collectMeta();
    if (!m) { LensNotice.show("먼저 파일을 고르거나 메타정보를 고르세요.", "warning"); return; }
    const errs = this.metaErrors(m);
    if (errs.length) { LensDialog.alert("메타정보를 저장할 수 없습니다.\n\n- " + errs.join("\n- "), "메타정보 확인"); return; }
    try {
      await LensStore.saveMeta(JSON.parse(JSON.stringify(m)));
      this.metas = await LensStore.listMetas();
      this.renderMetaSelect(m.id);
      LensNotice.show("메타정보 '" + m.name + "' 을(를) 저장했습니다.");
    } catch (e) { this.fail(e, "메타정보 저장"); }
  },

  exportMeta() {
    const m = this.collectMeta();
    if (!m) { LensNotice.show("내보낼 메타정보가 없습니다.", "warning"); return; }
    const blob = new Blob([JSON.stringify({ format: "iostar-lens-meta", version: 1, app: LensApp.version, metas: [m] }, null, 2)], { type: "application/json" });
    LensUi.download(blob, "Lens_메타정보_" + m.name + ".json");
  },

  async importMeta(file) {
    let obj = null;
    try { obj = JSON.parse(await file.text()); } catch (e) { obj = null; }
    const list = obj && (obj.format === "iostar-lens-meta" || obj.format === "iostar-lens-backup") ? obj.metas : null;
    if (!list || !list.length) { LensDialog.alert(UNREADABLE_MSG, "메타정보 가져오기"); return; }
    for (const m of list) {
      const errs = this.metaErrors(m);
      if (errs.length) { LensDialog.alert("'" + (m.name || "?") + "' 메타정보에 문제가 있어 가져오지 않았습니다.\n\n- " + errs.join("\n- "), "메타정보 가져오기"); continue; }
      await LensStore.saveMeta(m);
    }
    this.metas = await LensStore.listMetas();
    this.renderMetaSelect(list[0].id);
    this.selectMeta(list[0].id);
    LensNotice.show("메타정보 " + list.length + "개를 가져왔습니다.");
  },

  async deleteMeta() {
    const id = document.getElementById("selMeta").value;
    const m = this.metas.find(x => x.id === id);
    if (!m) { LensNotice.show("삭제할 등록 메타정보를 고르세요.", "warning"); return; }
    if (!(await LensDialog.confirm("메타정보 '" + m.name + "' 을(를) 삭제할까요?", "메타정보 삭제", "삭제"))) return;
    await LensStore.deleteMeta(id);
    this.metas = await LensStore.listMetas();
    this.renderMetaSelect("");
    LensNotice.show("삭제했습니다.");
  },

  // ---------------- 읽기 ----------------
  // 파일 · 메타정보 화면의 [이 규칙으로 읽기]: 편집 중인 메타정보로 읽고 읽기 결과로
  async readFile() {
    if (!this.file) { LensNotice.show("먼저 파일을 고르세요.", "warning"); return; }
    const m = this.collectMeta();
    if (!m) return;
    const errs = this.metaErrors(m);
    if (errs.length) { LensDialog.alert("메타정보를 먼저 고쳐 주세요.\n\n- " + errs.join("\n- "), "메타정보 확인"); return; }
    let mode = m.reload || "replace";
    if (mode === "append" && this.loaded && !(await LensDialog.confirm("지금 자료 " + LensUi.fmtInt(this.loaded.rowCount) + "행 뒤에 이 파일을 더합니다. 계속할까요?", "더하기", "더하기"))) return;
    if (mode === "append" && !this.loaded) mode = "replace";
    const r = await this.readWith(this.file, m, mode, "readProg");
    if (r) this.go("result");
  },

  // 읽기 공통 (파일 · 메타정보 화면 · 내 자료 화면): 엔진에 읽고 → 지금 자료로. 실패하면 null
  async readWith(file, meta, mode, progId) {
    const m = JSON.parse(JSON.stringify(meta));
    const heap0 = this.heap();
    let r;
    try {
      r = await LensEngine.call("load", { file, meta: m, datasetId: this.DS, mode }, p => this.progress(progId, p, "읽는 중"));
    } catch (e) {
      this.fail(e, "파일 읽기");
      return null;
    } finally { this.progress(progId, null); }
    if (r.fatal) {
      LensDialog.alert("이 메타정보로 파일을 읽을 수 없습니다.\n\n- " + r.fatal.join("\n- ") + (r.header && r.header.length ? "\n\n파일 머리줄: " + r.header.join(", ") : ""), "내용 확인");
      return null;
    }
    this.loaded = Object.assign(r, { meta: m, fileName: file.name, mode });
    const t = r.timing;
    this.log({
      what: mode === "append" ? "파일 읽기 (더함)" : "파일 읽기", target: file.name + (r.info.sheet ? " [" + r.info.sheet + "]" : ""), size: r.fileSize,
      rows: r.rowCount, cols: r.columns.length, ms: t.total, rate: r.report.rows / (t.total / 1000),
      detail: "열기 " + LensUi.fmtMs(t.open) + " · 읽기+변환 " + LensUi.fmtMs(t.parse) + " · 열 정리 " + LensUi.fmtMs(t.build) + (t.merge > 5 ? " · 합치기 " + LensUi.fmtMs(t.merge) : ""),
      engine: r.bytes.total, heap: this.heap() != null ? this.heap() : heap0
    });
    if (r.report.rowLimit) this.limitHit("readRows", file.name + ": " + LensUi.fmtInt(r.report.rowLimit.limit) + "행까지만 읽음");
    this.renderResult();
    this.onDataLoaded();
    const errN = r.report.errorTotal;
    LensNotice.show(LensUi.fmtInt(r.rowCount) + "행을 " + LensUi.fmtMs(t.total) + "에 읽었습니다." + (errN ? " 내용 오류 " + LensUi.fmtInt(errN) + "건 — " + LensScreens.ref("result") + "에서 확인하세요." : ""), errN ? "warning" : "info");
    if (m.intervals && m.intervals.enabled) this.runIntervals(true);
    return r;
  }
});

// =============================================================================
// IOSTAR-Lens — 엔진 Web Worker 본체
//  - 파일 읽기 · 열 만들기 · 집계 · 구간 변환을 화면과 다른 스레드에서 함
//  - file:// 에서는 new Worker("파일") 가 막히므로, 화면이 이 함수와 core 모듈의 소스를 Blob 으로 묶어 띄움
//    (js/app/engine.js 의 LensEngine.start)
//  - 메시지: { id, cmd, args } → { id, ok, result | error }, 진행 상황은 { id, progress }
// =============================================================================
function LensWorkerMain() {
  "use strict";
  /* global LensZipModule, LensCsvModule, LensXlsxModule, LensColumnsModule, LensAggregateModule, LensIntervalsModule, LensSamplesModule, LensModelModule, LensLimitsModule */
  const Zip = LensZipModule();
  const Csv = LensCsvModule();
  const Xlsx = LensXlsxModule(Zip);
  const Cols = LensColumnsModule();
  const Agg = LensAggregateModule();
  const IV = LensIntervalsModule();
  const Samples = LensSamplesModule();
  const Model = LensModelModule();
  const Limits = LensLimitsModule();

  const datasets = new Map(); // id → { meta, table, report, iv }
  const now = () => (self.performance ? performance.now() : Date.now());

  function unreadable(e) {
    return e && (e.code === "UNREADABLE" || /decod|inflate|zip|Unexpected end|corrupt/i.test(String(e.message || "")));
  }

  function fileKind(file, sig) {
    if (sig.startsWith("504b0304")) return "xlsx";
    if (sig.startsWith("d0cf11e0")) return "ole";
    if (/\.(xlsx|xlsm)$/i.test(file.name)) return "xlsx";
    return "csv";
  }

  // 행 읽기를 도중에 멈출 때 씀
  const STOP = { stop: true };

  // ---------------------------------------------------------------------------
  // 원천 어댑터 — 어디서 행을 가져오는가 (docs/SERVER_API.md 2)
  //  open(인자) → { type, kind: "csv"|"xlsx"|"ole", blob, name, size }
  //  · file   : 사용자가 고른 파일 (로컬판 — 지금 쓰는 것)
  //  · remote : 서버에 등록된 조회를 실행해 CSV 로 받음 (서버판에서만 — 로컬판 화면에는 나오지 않음)
  //             브라우저는 SQL 도 DB 계정도 보내지 않음: 조회 id 와 조건(params)만
  //  새 원천 = 여기에 항목 하나. 행을 읽은 뒤(메타정보 · 검증 · 열 저장)는 원천과 상관없이 같음
  // ---------------------------------------------------------------------------
  const SOURCES = {
    file: {
      async open(f) {
        const sig = await Zip.signature(f);
        return { type: "file", kind: fileKind(f, sig), blob: f, name: f.name, size: f.size };
      }
    },
    remote: {
      async open(src) {
        // Blob 으로 띄운 Worker 는 상대 주소를 풀 수 없으므로 화면이 절대 주소(src.url)를 넘김
        if (!src.url || !/^https?:/.test(src.url)) throw new Error("서버 원천은 서버판(http/https)에서만 쓸 수 있습니다.");
        const res = await fetch(src.url, {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ queryId: src.queryId, params: src.params || {}, maxRows: Limits.get("readRows") })
        });
        if (!res.ok) throw new Error("원천 조회가 실패했습니다 (" + res.status + ").");
        const blob = await res.blob();
        return { type: "remote", kind: "csv", blob, name: src.name || src.queryId, size: blob.size, truncated: res.headers.get("X-Lens-Truncated") === "1" };
      }
    }
  };
  function sourceTypeOf(arg) {
    if (typeof Blob !== "undefined" && arg instanceof Blob) return "file";
    return arg && arg.type;
  }
  async function openSource(arg) {
    const s = SOURCES[sourceTypeOf(arg)];
    if (!s) throw new Error("알 수 없는 원천입니다.");
    return s.open(arg);
  }

  async function eachRow(file, kind, opts, onRow, onProgress) {
    if (kind === "ole") throw Zip.Unreadable("ole/encrypted or xls");
    if (kind === "xlsx") {
      const book = await Xlsx.openWorkbook(file);
      const sheet = book.sheets.find(s => s.name === opts.sheet) || book.sheets[0];
      if (!sheet) throw Zip.Unreadable("no sheets");
      const r = await Xlsx.readSheet(book, sheet.path, onRow, onProgress);
      return { kind, sheet: sheet.name, sheets: book.sheets.map(s => ({ name: s.name, hidden: s.hidden })), date1904: book.date1904, uncompressed: r.uncompressed };
    }
    const r = await Csv.readBlob(file, { encoding: opts.encoding, delimiter: opts.delimiter }, onRow, onProgress);
    return { kind, encoding: r.encoding, delimiter: r.delimiter };
  }

  // 미리 보기: 앞쪽 행 + (xlsx) 시트 목록 + 열 제안
  async function probe(args) {
    const src = await openSource(args.source || args.file);
    const file = src.blob, kind = src.kind;
    const opts = args.opts || {};
    const head = [];
    const maxRows = opts.maxRows || 300;
    let info;
    try {
      info = await eachRow(file, kind, opts, (cells, no) => {
        head.push({ no, cells: Array.from(cells, v => (v === undefined ? null : v)) });
        if (head.length >= maxRows) throw STOP;
      });
    } catch (e) {
      if (e !== STOP) throw e;
      info = info || {};
    }
    // STOP 으로 끝나면 info 가 없으므로 다시 채움 (시트 목록 · 글자 코드)
    if (kind === "xlsx" && !info.sheets) {
      const book = await Xlsx.openWorkbook(file);
      const sh = book.sheets.find(s => s.name === opts.sheet) || book.sheets[0];
      info = { kind, sheet: sh && sh.name, sheets: book.sheets.map(s => ({ name: s.name, hidden: s.hidden })), date1904: book.date1904 };
    } else if (kind === "csv" && !info.encoding) {
      const b = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
      const enc = opts.encoding && opts.encoding !== "auto" ? opts.encoding : Csv.detectEncoding(b);
      info = { kind, encoding: enc, delimiter: opts.delimiter && opts.delimiter !== "auto" ? opts.delimiter : Csv.detectDelimiter(new TextDecoder(enc).decode(b)) };
    }
    const headerRow = opts.headerRow || 1;
    const hdr = head.find(r => r.no === headerRow);
    const header = hdr ? Cols.headerNames(hdr.cells) : [];
    const dataStart = opts.dataStartRow || headerRow + 1;
    const sample = head.filter(r => r.no >= dataStart).map(r => r.cells);
    return {
      info, header, head: head.slice(0, 30),
      suggest: Cols.suggestColumns(header, sample, info.date1904)
    };
  }

  function tableBytes(table) {
    let b = table.rowNos ? table.rowNos.byteLength : 0, dictChars = 0, dictEntries = 0;
    table.columns.forEach(c => {
      b += c.data.byteLength;
      if (c.dict) { dictEntries += c.dict.length; for (const s of c.dict) dictChars += s.length; }
    });
    // 문자열 하나당 대략 (머리 + 2바이트/글자) + 찾기표(Map) 몫
    const dictBytes = dictChars * 2 + dictEntries * 56;
    return { columns: b, dict: dictBytes, total: b + dictBytes };
  }

  // 덧붙이기: 사전을 합치고 코드를 새 사전 기준으로 바꿈
  function appendTable(base, add) {
    const cols = base.columns.map(bc => {
      const ac = add.columns.find(c => c.name === bc.name);
      const n = base.rowCount + add.rowCount;
      if (bc.kind === "dict") {
        const dict = bc.dict.slice();
        const pos = new Map(dict.map((s, i) => [s, i]));
        const remap = ac ? ac.dict.map(s => { let k = pos.get(s); if (k === undefined) { k = dict.length; dict.push(s); pos.set(s, k); } return k; }) : [];
        const data = new Int32Array(n);
        data.set(bc.data);
        for (let i = 0; i < add.rowCount; i++) { const k = ac ? ac.data[i] : -1; data[base.rowCount + i] = k < 0 ? -1 : remap[k]; }
        return Object.assign({}, bc, { data, dict });
      }
      const data = new Float64Array(n);
      data.set(bc.data);
      if (ac) data.set(ac.data, base.rowCount); else data.fill(NaN, base.rowCount);
      return Object.assign({}, bc, { data });
    });
    const rowNos = new Int32Array(base.rowCount + add.rowCount);
    rowNos.set(base.rowNos); rowNos.set(add.rowNos, base.rowCount);
    return { rowCount: base.rowCount + add.rowCount, rowNos, columns: cols };
  }

  async function load(args, progress) {
    const { meta, datasetId } = args;
    const mode = args.mode || meta.reload || "replace";
    const T = { start: now() };
    const src = await openSource(args.source || args.file);
    const file = src.blob, kind = src.kind;
    const opts = { sheet: meta.source && meta.source.sheet, encoding: meta.source && meta.source.encoding, delimiter: meta.source && meta.source.delimiter };
    let builder = null, header = null, headerInfo = null, date1904 = false;
    let rowsSeen = 0, lastPost = 0, dataRows = 0, stoppedAt = 0;
    const maxRows = Limits.get("readRows");
    const headerRow = meta.headerRow || 1, dataStart = meta.dataStartRow || headerRow + 1;
    const fatal = [];
    // xlsx 는 1904 체계를 먼저 알아야 날짜를 바꿀 수 있음
    if (kind === "xlsx") {
      try { date1904 = (await Xlsx.openWorkbook(file)).date1904; } catch (e) { throw Zip.Unreadable("open"); }
    }
    T.opened = now();
    let info;
    try {
      info = await eachRow(file, kind, opts, (cells, no) => {
        rowsSeen++;
        if (no === headerRow) {
          header = Cols.headerNames(cells);
          headerInfo = Cols.mapHeader(meta, header);
          if (headerInfo.missing.length) {
            headerInfo.missing.forEach(n => fatal.push("등록된 열 '" + n + "' 이(가) 파일의 " + headerRow + "행 머리줄에 없습니다."));
            throw STOP;
          }
          builder = Cols.createBuilder(meta, headerInfo.map, { date1904, maxErrors: Limits.get("errorList") });
          return;
        }
        if (no < dataStart || !builder) return;
        // 한도: 파일 하나 최대 행 — 넘으면 여기까지만 읽음
        if (dataRows >= maxRows) { stoppedAt = no; throw STOP; }
        dataRows++;
        builder.addRow(cells, no);
      }, async (done, total, rows) => {
        const t = now();
        if (t - lastPost > 250) { lastPost = t; progress({ phase: "read", done, total, rows }); }
      });
    } catch (e) {
      if (e !== STOP) throw e;
    }
    if (!fatal.length && !builder) fatal.push("머리줄(" + headerRow + "행)을 찾지 못했습니다. 메타정보의 머리줄 위치와 원본 파일을 확인해 주세요.");
    if (fatal.length) return { fatal, header };
    T.parsed = now();
    const built = builder.finish();
    if (stoppedAt) built.report.rowLimit = { limit: maxRows, stoppedAt };
    else if (src.truncated) built.report.rowLimit = { limit: maxRows, stoppedAt: rowsSeen + 1, server: true };
    T.built = now();
    let table = built.table;
    const prev = datasets.get(datasetId);
    let appended = false;
    if (mode === "append" && prev && prev.table) { table = appendTable(prev.table, table); appended = true; }
    datasets.set(datasetId, { meta, table, report: built.report, iv: null });
    T.end = now();
    const bytes = tableBytes(table);
    return {
      info: Object.assign({}, info || {}, { kind }),
      header, extra: headerInfo ? headerInfo.extra : [],
      report: built.report,
      rowCount: table.rowCount, appended,
      columns: table.columns.map(c => ({ name: c.name, role: c.role, type: c.type, kind: c.kind, distinct: c.dict ? c.dict.length : null })),
      timing: { total: T.end - T.start, open: T.opened - T.start, parse: T.parsed - T.opened, build: T.built - T.parsed, merge: T.end - T.built },
      fileSize: file.size, rowsSeen, bytes, source: { type: src.type, name: src.name }
    };
  }

  function ds(id) {
    const d = datasets.get(id);
    if (!d) throw new Error("자료가 엔진에 없습니다. 파일을 다시 읽어 주세요.");
    return d;
  }

  // 구간 변환 실행
  function buildIntervals(args) {
    const d = ds(args.id);
    const cfg = args.cfg || d.meta.intervals;
    const t0 = now();
    const col = n => d.table.columns.find(c => c.name === n);
    const itemC = col(cfg.item), stateC = col(cfg.state), timeC = col(cfg.time), kindC = cfg.kind ? col(cfg.kind) : null;
    if (!itemC || !stateC || !timeC) throw new Error("구간 변환에 쓸 열(항목 · 상태 · 시각)을 찾을 수 없습니다.");
    const n = d.table.rowCount;
    let kind = null;
    if (kindC) {
      const res = IV.kindResolver(cfg.startValues, cfg.endValues);
      const map = kindC.dict.map(res);
      kind = new Int8Array(n);
      for (let i = 0; i < n; i++) { const k = kindC.data[i]; kind[i] = k < 0 ? -1 : map[k]; }
    }
    let state = stateC.data;
    const r = IV.build({ n, item: itemC.data, state, time: timeC.data, kind, row: d.table.rowNos }, {
      mode: cfg.mode, inferEnd: cfg.inferEnd !== false, maxMs: (+cfg.maxMinutes || 0) * 60000,
      dataEnd: cfg.dataEnd ? Cols.parseDate(cfg.dataEnd) : undefined
    });
    d.iv = { cfg, res: r, items: itemC.dict, states: stateC.dict };
    const label = (dict, k) => (k >= 0 ? dict[k] : "");
    return {
      quality: r.quality, dataEnd: r.dataEnd, ms: now() - t0,
      items: itemC.dict.length, states: stateC.dict,
      issues: r.issues.slice(0, 2000).map(x => ({ type: x.type, label: IV.ISSUE_LABEL[x.type], item: label(itemC.dict, x.item), state: label(stateC.dict, x.state), time: x.time, row: x.row }))
    };
  }

  function ivQuery(args) {
    const d = ds(args.id);
    if (!d.iv) throw new Error("구간 변환을 먼저 실행해 주세요.");
    const iv = d.iv.res.intervals;
    const o = Object.assign({}, args.opts || {});
    // 거르기: 항목에 딸린 열(기준 표의 공장 · 라인 · 설비유형 등)의 값 → 그 값을 가진 항목들
    let attrSet = null;
    if (o.attr && o.attr.col && o.attr.values && o.attr.values.length) {
      const key = o.attr.col + "\u0001" + o.attr.values.join("\u0002");
      if (!d.iv.attrCache || d.iv.attrCache.key !== key) {
        const c = d.table.columns.find(x => x.name === o.attr.col);
        const itemCol = d.table.columns.find(x => x.name === d.iv.cfg.item);
        if (!c || c.kind !== "dict") throw new Error("거르기 열을 찾을 수 없습니다: " + o.attr.col);
        const ok = new Uint8Array(c.dict.length + 1);
        o.attr.values.forEach(v => { if (v === "(빈 값)") ok[0] = 1; else { const i = c.dict.indexOf(v); if (i >= 0) ok[i + 1] = 1; } });
        const set = new Set(), cd = c.data, id = itemCol.data;
        for (let i = 0; i < d.table.rowCount; i++) if (ok[cd[i] + 1] && id[i] >= 0) set.add(id[i]);
        d.iv.attrCache = { key, set };
      }
      attrSet = d.iv.attrCache.set;
    }
    // 화면은 항목 이름으로 고름 → 코드 묶음으로
    if (o.itemNames && o.itemNames.length) {
      const pos = new Map(d.iv.items.map((n, k) => [n, k]));
      o.itemSet = new Set(o.itemNames.map(n => pos.get(n)).filter(k => k !== undefined && (!attrSet || attrSet.has(k))));
    } else if (attrSet) o.itemSet = attrSet;
    o.names = d.iv.items;
    if (args.what === "items") return IV.itemTotals(iv, attrSet).map(x => ({ name: d.iv.items[x[0]], count: x[1], ms: x[2] }));
    if (args.what === "lanes") { const l = IV.lanes(iv, o); return { items: l.items.map(k => d.iv.items[k]), bars: l.bars, skipped: l.skipped, totalItems: l.totalItems, states: d.iv.states }; }
    if (args.what === "concurrency") return IV.concurrency(iv, o);
    if (args.what === "occupancy") {
      const r = IV.occupancy(iv, o);
      if (o.rows === "item") {
        // 점유가 많은 항목 순으로 최대 maxItems 행
        const tot = new Map();
        r.cells.forEach(c => tot.set(c[0], (tot.get(c[0]) || 0) + c[2]));
        // keepOrder: 스윔레인과 같은 줄 순서(화면이 준 이름 순서) 그대로
        const items = o.keepOrder && o.itemSet ? o.itemNames.map(n => d.iv.items.indexOf(n)).filter(k => k >= 0)
          : Array.from(tot.entries()).sort((a, b) => b[1] - a[1]).slice(0, o.maxItems || 40).map(x => x[0]);
        const pos = new Map(items.map((k, j) => [k, j]));
        return { rows: items.map(k => d.iv.items[k]), cells: r.cells.filter(c => pos.has(c[0])).map(c => [pos.get(c[0]), c[1], c[2]]), days: r.days };
      }
      return { rows: Agg.WEEKDAYS, cells: r.cells, days: r.days };
    }
    throw new Error("알 수 없는 요청");
  }

  // 저장 · 공유용으로 자료를 꺼냄 (복사본을 넘김 — 엔진 쪽 자료는 그대로)
  function exportTable(args) {
    const d = ds(args.id);
    const t = d.table;
    const columns = t.columns.map(c => ({ name: c.name, role: c.role, type: c.type, kind: c.kind, dict: c.dict, buffer: c.data.slice().buffer }));
    return { result: { rowCount: t.rowCount, rowNos: t.rowNos.slice().buffer, columns, meta: d.meta }, transfer: columns.map(c => c.buffer) };
  }

  function importTable(args) {
    const t = args.table;
    const table = {
      rowCount: t.rowCount,
      rowNos: new Int32Array(t.rowNos),
      columns: t.columns.map(c => ({ name: c.name, role: c.role, type: c.type, kind: c.kind, dict: c.dict, data: c.kind === "dict" ? new Int32Array(c.buffer) : new Float64Array(c.buffer) }))
    };
    datasets.set(args.id, { meta: args.meta, table, report: null, iv: null });
    return { rowCount: table.rowCount, bytes: tableBytes(table), columns: table.columns.map(c => ({ name: c.name, role: c.role, type: c.type, kind: c.kind, distinct: c.dict ? c.dict.length : null })) };
  }

  // 자료 모델 적용: 표마다 "ds_<메타정보 id>" 로 엔진에 올라와 있어야 함 → 조합한 보기를 "current" 로
  function applyModel(args) {
    const model = args.model;
    const t0 = now();
    const tables = {};
    const missing = [];
    model.tables.forEach(t => { const d = datasets.get("ds_" + t.meta); if (d) tables[t.alias] = d.table; else missing.push(t.alias); });
    if (missing.length) throw new Error("엔진에 올라오지 않은 표: " + missing.join(", "));
    const r = Model.apply(model, tables, { baseRows: Limits.get("modelBaseRows"), masterRows: Limits.get("modelMasterRows"), extraBytes: Limits.get("modelExtraMB") * 1048576 });
    const checks = r.checks.map(c => ({ i: c.i, ok: c.ok, errors: c.errors, matched: c.matched, total: c.total, blank: c.blank, missing: c.missing, missingKinds: c.missingKinds || 0, dupKeys: c.dupKeys, unusedTarget: c.unusedTarget }));
    if (r.tooBig) return { tooBig: true, reasons: r.reasons, estimate: r.estimate, checks, ms: now() - t0 };
    const meta = { id: model.id, modelId: model.id, name: "모델: " + model.name, intervals: model.intervals || null, viewPresets: model.viewPresets || [], olapViews: model.olapViews || [], hierarchies: model.hierarchies || [], measures: model.measures || [] };
    datasets.set("current", { meta, table: r.view, report: null, iv: null });
    return {
      checks, estimate: r.estimate, ms: now() - t0, rowCount: r.view.rowCount,
      bytes: { total: r.estimate.extraBytes, columns: r.estimate.extraBytes, dict: 0 },
      columns: r.view.columns.map(c => ({ name: c.name, role: c.role, type: c.type, kind: c.kind, table: c.table, distinct: c.dict ? c.dict.length : null, virtual: !!c.virtual }))
    };
  }

  // 구간 → 표 (OLAP · 그래프용): 항목 · 상태 · 시작 · 종료 · 길이(분) · 구분(확정/추정) + 시작 이벤트 행의 문자 열들(기준 표 열 포함)
  function intervalTable(args) {
    const d = ds(args.id);
    if (!d.iv) throw new Error("구간 변환을 먼저 실행해 주세요.");
    const iv = d.iv.res.intervals, cfg = d.iv.cfg, n = iv.n;
    const dictCol = (name, dict, data) => ({ name, role: "dim", type: "text", kind: "dict", dict, data });
    const est = new Int32Array(n), len = new Float64Array(n);
    for (let i = 0; i < n; i++) { est[i] = iv.flags[i] & IV.ESTIMATED ? 1 : 0; len[i] = (iv.end[i] - iv.start[i]) / 60000; }
    const columns = [
      dictCol("구간.항목", d.iv.items, iv.item), dictCol("구간.상태", d.iv.states, iv.state),
      { name: "구간.시작", role: "date", type: "datetime", kind: "num", data: iv.start },
      { name: "구간.종료", role: "date", type: "datetime", kind: "num", data: iv.end },
      { name: "구간.길이(분)", role: "measure", type: "number", kind: "num", data: len },
      dictCol("구간.구분", ["확정", "추정"], est)
    ];
    const skip = new Set([cfg.item, cfg.state, cfg.kind, cfg.time]);
    d.table.columns.forEach(c => {
      if (c.kind !== "dict" || skip.has(c.name)) return;
      const src = c.data, out = new Int32Array(n);
      for (let i = 0; i < n; i++) out[i] = src[iv.src[i]];
      columns.push({ name: c.name, role: c.role, type: c.type, kind: "dict", dict: c.dict, data: out });
    });
    const table = { rowCount: n, rowNos: iv.rowStart, columns };
    const meta = { id: (d.meta.id || "x") + "_iv", name: "구간 표: " + (d.meta.name || ""), intervals: null, hierarchies: d.meta.hierarchies || [], measures: [{ name: "시간(시간)", expr: "sum([구간.길이(분)]) / 60", fmt: "num" }].concat(d.meta.measures || []), olapViews: d.meta.olapViews || [], viewPresets: [], fromIntervals: true, modelId: d.meta.modelId };
    datasets.set("ivtable", { meta, table, report: null, iv: null });
    return { rowCount: n, bytes: tableBytes(table), meta, columns: columns.map(c => ({ name: c.name, role: c.role, type: c.type, kind: c.kind, distinct: c.dict ? c.dict.length : null })) };
  }

  const handlers = {
    probe,
    load,
    pivot: a => Agg.pivot(ds(a.id).table, a.query),
    applyModel,
    intervalTable,
    olap: a => Agg.pivot(ds(a.id).table, Object.assign({ maxGroups: Limits.get("olapGroups") }, a.query)),
    setLimits: a => (a.reset ? Limits.reset() : Limits.set(a.limits || {})),
    modelSample: a => Samples.modelSample(a.rows || 20000, a.seed),
    boxplot: a => Agg.boxplot(ds(a.id).table, a.query),
    scatter: a => Agg.scatter(ds(a.id).table, a.query),
    histogram: a => Agg.histogram(ds(a.id).table, a.query),
    profile: a => Agg.profile(ds(a.id).table),
    dictOf: a => { const c = ds(a.id).table.columns.find(x => x.name === a.col); return c && c.dict ? c.dict.slice(0, a.limit || 5000) : []; },
    // 상세 내역(드릴스루): 거르기 + 셀 좌표(차원 · 단위 · 값 이름)에 맞는 원본 행 앞부분
    detail: a => {
      const t = ds(a.id).table;
      const mask = Agg.buildMask(t, a.filters);
      const conds = (a.coords || []).map(c => { const di = Agg.dimIndex(t, { col: c.col, bucket: c.bucket || undefined, keep: c.keep }); return { idx: di.idx, target: di.labels.indexOf(c.label) }; });
      const lim = a.limit || 500, out = [];
      let total = 0;
      const fmt = (c, i) => (c.kind === "dict" ? (c.data[i] < 0 ? "" : c.dict[c.data[i]]) : c.type === "date" ? Cols.fmtDate(c.data[i]) : c.type === "datetime" ? Cols.fmtDate(c.data[i], true) : (c.data[i] === c.data[i] ? c.data[i] : ""));
      for (let i = 0; i < t.rowCount; i++) {
        if (mask && !mask[i]) continue;
        let ok = true;
        for (let j = 0; j < conds.length; j++) if (conds[j].idx[i] !== conds[j].target) { ok = false; break; }
        if (!ok) continue;
        total++;
        if (out.length < lim) out.push([t.rowNos ? t.rowNos[i] : i + 1].concat(t.columns.map(c => fmt(c, i))));
      }
      return { columns: t.columns.map(c => c.name), rows: out, total };
    },
    rows: a => {
      // 원본 행 보기(표 아래 미리보기): 앞에서 limit 행
      const t = ds(a.id).table, out = [], lim = Math.min(t.rowCount, a.limit || 100);
      for (let i = 0; i < lim; i++) out.push([t.rowNos[i]].concat(t.columns.map(c => (c.kind === "dict" ? (c.data[i] < 0 ? "" : c.dict[c.data[i]]) : c.type === "date" ? Cols.fmtDate(c.data[i]) : c.type === "datetime" ? Cols.fmtDate(c.data[i], true) : (c.data[i] === c.data[i] ? c.data[i] : "")))));
      return { columns: t.columns.map(c => c.name), rows: out };
    },
    intervals: buildIntervals,
    ivQuery,
    exportTable,
    importTable,
    drop: a => { datasets.delete(a.id); return true; },
    sample: async (a, progress) => {
      const fn = a.format === "xlsx" ? Samples.makeXlsx : Samples.makeCsv;
      const t0 = now();
      const blob = await fn(a.kind, a.rows, { withErrors: a.withErrors, seed: a.seed }, async (n, total) => progress({ phase: "sample", done: n, total }));
      return { blob, ms: now() - t0 };
    },
    sources: () => Object.keys(SOURCES),
    env: () => ({ nativeInflate: Zip.hasNativeInflate(), xlsxSample: Samples.canMakeXlsx(), memory: !!(self.performance && performance.memory) })
  };

  self.onmessage = async ev => {
    const { id, cmd, args } = ev.data;
    const progress = p => self.postMessage({ id, progress: p });
    try {
      const h = handlers[cmd];
      if (!h) throw new Error("unknown command " + cmd);
      const out = await h(args || {}, progress);
      if (out && out.transfer) self.postMessage({ id, ok: true, result: out.result }, out.transfer);
      else self.postMessage({ id, ok: true, result: out });
    } catch (e) {
      self.postMessage({ id, ok: false, error: { unreadable: unreadable(e), message: String((e && e.message) || e), detail: e && e.detail } });
    }
  };
}
if (typeof module !== "undefined") module.exports = LensWorkerMain;

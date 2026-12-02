// IOSTAR-Lens unit tests — node tools/tests/unit/run_unit.js
// Covers: event -> interval rules, CSV tokenizer, value parsing, column builder, aggregation, ZIP/XLSX reader.
"use strict";
const path = require("path");
const zlib = require("zlib");
const root = path.join(__dirname, "..", "..", "..", "js", "core");
const Zip = require(path.join(root, "zip.js"))();
const Csv = require(path.join(root, "csv.js"))();
const Xlsx = require(path.join(root, "xlsx.js"))(Zip);
const Cols = require(path.join(root, "columns.js"))();
const Agg = require(path.join(root, "aggregate.js"))();
const IV = require(path.join(root, "intervals.js"))();
const Olap = require(path.join(root, "olap.js"))();
const Model = require(path.join(root, "model.js"))();
const Limits = require(path.join(root, "limits.js"))();
const StoreMod = require(path.join(root, "..", "app", "store.js"));
const { makeXlsx } = require(path.join(__dirname, "..", "..", "xlsx_writer.js"));

let pass = 0, fail = 0;
const failures = [];
function t(name, fn) {
  return Promise.resolve().then(fn).then(() => { pass++; }, e => { fail++; failures.push(name + ": " + (e && e.message)); });
}
function eq(a, b, msg) {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa !== sb) throw new Error((msg || "") + " expected " + sb + " got " + sa);
}
function ok(c, msg) { if (!c) throw new Error(msg || "assertion failed"); }

const H = 3600000, M = 60000, DAY = 86400000;
const T0 = Date.UTC(2026, 0, 5, 0, 0); // Monday
const S = IV.KIND.START, E = IV.KIND.END, C = IV.KIND.CHANGE;
function ev(list) { // [item, state, minutesFromT0, kind]
  return {
    n: list.length,
    item: list.map(x => x[0]), state: list.map(x => x[1]),
    time: list.map(x => T0 + x[2] * M), kind: list.map(x => x[3]), row: list.map((x, i) => i + 2)
  };
}
function ivs(r) {
  const out = [];
  for (let i = 0; i < r.intervals.n; i++) out.push([r.intervals.item[i], r.intervals.state[i], (r.intervals.start[i] - T0) / M, (r.intervals.end[i] - T0) / M, r.intervals.flags[i]]);
  return out;
}

const tests = [
  // ---------------- intervals ----------------
  t("interval: start/end pair", () => {
    const r = IV.build(ev([[0, 0, 10, S], [0, 0, 70, E]]));
    eq(ivs(r), [[0, 0, 10, 70, 0]]);
    eq(r.quality.intervals, 1);
  }),
  t("interval: state change without end -> inferred end at next event", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 1, 30, S], [0, 1, 50, E]]));
    eq(ivs(r), [[0, 0, 0, 30, IV.FLAG.INFERRED], [0, 1, 30, 50, 0]]);
    eq(r.quality.inferred, 1);
  }),
  t("interval: inference off -> noEnd issue, interval dropped", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 1, 30, S], [0, 1, 50, E]]), { inferEnd: false });
    eq(ivs(r), [[0, 1, 30, 50, 0]]);
    eq(r.quality.noEnd, 1);
    eq(r.issues[0].type, "noEnd");
  }),
  t("interval: duplicate start keeps first start", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 0, 5, S], [0, 0, 20, E]]));
    eq(ivs(r), [[0, 0, 0, 20, 0]]);
    eq(r.quality.dupStart, 1);
    eq(r.issues.map(x => x.type), ["dupStart"]);
    eq(r.issues[0].row, 3);
  }),
  t("interval: end without start -> check list", () => {
    const r = IV.build(ev([[0, 0, 5, E], [0, 0, 10, S], [0, 0, 20, E]]));
    eq(ivs(r), [[0, 0, 10, 20, 0]]);
    eq(r.quality.orphanEnd, 1);
    eq(r.issues[0].row, 2);
  }),
  t("interval: end of other state while open (single) -> orphan", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 1, 10, E], [0, 0, 20, E]]));
    eq(ivs(r), [[0, 0, 0, 20, 0]]);
    eq(r.quality.orphanEnd, 1);
  }),
  t("interval: open until data end -> ongoing", () => {
    const r = IV.build(ev([[0, 0, 0, S], [1, 0, 0, S], [1, 0, 100, E]]));
    eq(ivs(r), [[0, 0, 0, 100, IV.FLAG.ONGOING], [1, 0, 0, 100, 0]]);
    eq(r.quality.ongoing, 1);
  }),
  t("interval: explicit data end used for ongoing", () => {
    const r = IV.build(ev([[0, 0, 0, S]]), { dataEnd: T0 + 300 * M });
    eq(ivs(r), [[0, 0, 0, 300, IV.FLAG.ONGOING]]);
  }),
  t("interval: crossing midnight counted, split by day", () => {
    const r = IV.build(ev([[0, 0, 23 * 60, S], [0, 0, 25 * 60, E]]));
    eq(r.quality.midnight, 1);
    const parts = [];
    IV.splitByDay(r.intervals.start[0], r.intervals.end[0], (a, b) => parts.push([(a - T0) / M, (b - T0) / M]));
    eq(parts, [[1380, 1440], [1440, 1500]]);
  }),
  t("interval: shuffled order sorted per item", () => {
    const r = IV.build(ev([[0, 0, 60, E], [0, 0, 0, S], [0, 1, 90, S], [0, 1, 120, E]]));
    eq(ivs(r), [[0, 0, 0, 60, 0], [0, 1, 90, 120, 0]]);
    eq(r.quality.unsorted, 1);
    eq(r.quality.orphanEnd, 0);
  }),
  t("interval: same timestamp -> end before start", () => {
    const r = IV.build(ev([[0, 1, 30, S], [0, 0, 0, S], [0, 0, 30, E], [0, 1, 40, E]]));
    eq(ivs(r), [[0, 0, 0, 30, 0], [0, 1, 30, 40, 0]]);
    eq(r.quality.orphanEnd + r.quality.inferred, 0);
  }),
  t("interval: multi mode keeps concurrent states open", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 1, 10, S], [0, 0, 20, E], [0, 1, 40, E]]), { mode: "multi" });
    eq(ivs(r), [[0, 0, 0, 20, 0], [0, 1, 10, 40, 0]]);
    eq(r.quality.inferred, 0);
  }),
  t("interval: multi mode duplicate start + orphan end", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 0, 5, S], [0, 1, 7, E], [0, 0, 20, E]]), { mode: "multi" });
    eq(ivs(r), [[0, 0, 0, 20, 0]]);
    eq([r.quality.dupStart, r.quality.orphanEnd], [1, 1]);
  }),
  t("interval: max length caps and flags", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 0, 600, E]]), { maxMs: 120 * M });
    eq(ivs(r), [[0, 0, 0, 120, IV.FLAG.CAPPED]]);
    eq(r.quality.capped, 1);
  }),
  t("interval: change events (no kind column) chain states", () => {
    const e = ev([[0, 0, 0], [0, 0, 10], [0, 1, 30], [0, 0, 45]]);
    delete e.kind;
    const r = IV.build(e);
    eq(ivs(r), [[0, 0, 0, 30, IV.FLAG.INFERRED], [0, 1, 30, 45, IV.FLAG.INFERRED], [0, 0, 45, 45, IV.FLAG.ONGOING]]);
    eq(r.quality.dupStart, 0);
  }),
  t("interval: invalid events and unknown kind counted", () => {
    const e = ev([[0, 0, 0, S], [-1, 0, 5, S], [0, 0, 10, -1], [0, 0, 20, E]]);
    e.time[1] = NaN;
    const r = IV.build(e);
    eq(ivs(r), [[0, 0, 0, 20, 0]]);
    eq([r.quality.invalid, r.quality.unknownKind], [1, 1]);
  }),
  t("interval: kind resolver", () => {
    const k = IV.kindResolver(["시작", "ON"], ["종료", "OFF"]);
    eq([k("시작"), k(" OFF "), k("기타")], [S, E, -1]);
  }),
  t("interval: estimated share and occupancy include/exclude", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 1, 60, S], [0, 1, 90, E]]));
    eq(r.quality.estimatedMs, 60 * M);
    const all = IV.occupancy(r.intervals, { rows: "item" });
    const sure = IV.occupancy(r.intervals, { rows: "item", includeEstimated: false });
    eq(all.cells, [[0, 0, 60], [0, 1, 30]]);
    eq(sure.cells, [[0, 1, 30]]);
  }),
  t("interval: weekday x hour occupancy across midnight", () => {
    const r = IV.build(ev([[0, 0, 23 * 60 + 30, S], [0, 0, 24 * 60 + 30, E]]));
    const o = IV.occupancy(r.intervals, { rows: "weekday" });
    eq(o.cells, [[0, 23, 30], [1, 0, 30]]); // Mon 23h 30min, Tue 0h 30min
  }),
  t("interval: concurrency peak", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 0, 60, E], [1, 0, 30, S], [1, 0, 90, E], [2, 0, 45, S], [2, 0, 50, E]]));
    const c = IV.concurrency(r.intervals, { bins: 9 });
    eq(c.peak, 3);
    eq((c.peakAt - T0) / M, 45);
    eq(c.max, [1, 1, 1, 2, 3, 2, 1, 1, 1]);
  }),
  t("interval: item filter, name order and totals", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 0, 10, E], [1, 0, 0, S], [1, 0, 50, E], [2, 1, 0, S], [2, 1, 30, E]]));
    const names = ["EQ-10", "EQ-2", "EQ-1"];
    eq(IV.lanes(r.intervals, { order: "name", names }).items, [2, 1, 0]);
    const only = IV.lanes(r.intervals, { itemSet: new Set([0, 2]) });
    eq([only.items, only.bars.length], [[2, 0], 2]);
    eq(IV.concurrency(r.intervals, { itemSet: new Set([1]), bins: 5 }).peak, 1);
    eq(IV.occupancy(r.intervals, { rows: "item", itemSet: new Set([2]) }).cells, [[2, 0, 30]]);
    eq(IV.itemTotals(r.intervals).map(x => [x[0], x[1], x[2] / 60000]), [[1, 1, 50], [2, 1, 30], [0, 1, 10]]);
  }),
  t("interval: lanes ordered by total duration", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 0, 10, E], [1, 0, 0, S], [1, 0, 50, E]]));
    const l = IV.lanes(r.intervals, {});
    eq(l.items, [1, 0]);
    eq(l.bars.length, 2);
  }),

  // ---------------- OLAP ----------------
  t("olap: expression parse + evaluate", () => {
    const { ast, needs } = Olap.parseExpr("sum([불량수량]) / sum([생산수량]) * 100");
    eq(needs, [{ fn: "sum", col: "불량수량" }, { fn: "sum", col: "생산수량" }]);
    const raw = { count: 4, cols: { 불량수량: { sum: 5, n: 4, min: 0, max: 3 }, 생산수량: { sum: 200, n: 4, min: 10, max: 90 } } };
    eq(Olap.evalExpr(ast, raw), 2.5);
    eq(Olap.evalExpr(Olap.parseExpr("avg(생산수량) - min([생산수량]) + count()").ast, raw), 44);
    eq(Olap.evalExpr(Olap.parseExpr("sum(a)/sum(b)").ast, { count: 1, cols: { a: { sum: 1, n: 1 }, b: { sum: 0, n: 1 } } }), null);
    eq(Olap.evalExpr(Olap.parseExpr("-(2 + 3) * 2").ast, raw), -10);
    for (const bad of ["", "sum(", "foo(a)", "sum()", "1 +", "sum([a)", "2 3"]) {
      let code = null; try { Olap.parseExpr(bad); } catch (e) { code = e.code; }
      eq(code, "EXPR", "bad expr " + bad);
    }
  }),
  t("olap: cube subtotals/totals are exact for avg/min/max and expressions", () => {
    // 공장(2) > 라인 x 월(2), 측정 열 q
    const table = {
      rowCount: 6,
      columns: [
        { name: "공장", kind: "dict", type: "text", dict: ["A", "B"], data: Int32Array.from([0, 0, 0, 1, 1, 1]) },
        { name: "라인", kind: "dict", type: "text", dict: ["L1", "L2", "L3"], data: Int32Array.from([0, 1, 1, 2, 2, 2]) },
        { name: "일", kind: "num", type: "date", data: Float64Array.from([0, 0, 40, 0, 40, 40].map(d => Date.UTC(2026, 0, 1) + d * DAY)) },
        { name: "q", kind: "num", type: "number", data: Float64Array.from([10, 20, 30, 1, 2, NaN]) }
      ]
    };
    const comp = Olap.compile([{ label: "건수", fn: "count" }, { label: "평균", fn: "avg", col: "q" }, { label: "최대", fn: "max", col: "q" }, { label: "q당 건수", expr: "count()/sum(q)" }]);
    const res = Agg.pivot(table, { dims: [{ col: "공장" }, { col: "라인" }, { col: "일", bucket: "month" }], measures: Olap.engineMeasures(comp.cols) });
    const cube = Olap.buildCube(res, 2, 1, comp.cols, {});
    eq(cube.columns.map(c => c.kind + ":" + c.node.label), ["leaf:2026-01", "leaf:2026-02", "grand:전체"]);
    const val = (node, ci, mi) => Olap.measureValue(comp.measures[mi], cube.value(node, ci < 0 ? cube.colRoot : cube.columns[ci].node));
    const A = cube.rowRoot.list[0], B = cube.rowRoot.list[1];
    eq([A.label, B.label], ["A", "B"]);
    eq([val(cube.rowRoot, -1, 0), val(cube.rowRoot, -1, 1), val(cube.rowRoot, -1, 2)], [6, 63 / 5, 30]);
    eq([val(A, 0, 1), val(A, 1, 1), val(A, -1, 1)], [15, 30, 20]);
    eq(val(B, -1, 1), 1.5);
    eq(val(B, 1, 0), 2);
    eq(val(A, -1, 3), 0.05);
    eq(A.list.map(n => n.label), ["L2", "L1"]);
    eq(Olap.visibleRows(cube, new Set(), 1).length, 2);
    eq(Olap.visibleRows(cube, new Set([A.key]), null).map(n => n.label), ["A", "L2", "L1", "B"]);
    eq(Olap.visibleRows(cube, null, 9).length, 5);
  }),
  t("model: relation map, match options, missing codes, chained masters, virtual columns", () => {
    const dict = (name, vals) => { const d = []; const pos = new Map(); const data = Int32Array.from(vals.map(v => { if (v === "") return -1; if (!pos.has(v)) { pos.set(v, d.length); d.push(v); } return pos.get(v); })); return { name, kind: "dict", type: "text", role: "dim", dict: d, data }; };
    const ev = { rowCount: 6, rowNos: Int32Array.from([2, 3, 4, 5, 6, 7]), columns: [dict("설비코드", ["eq-1", "EQ-2", "EQ-1", "EQ-9", "", "EQ-2"]), dict("코드", ["001", "2", "1", "2", "1", "3"]), { name: "q", kind: "num", type: "number", data: Float64Array.from([1, 2, 3, 4, 5, 6]) }] };
    const eqm = { rowCount: 2, columns: [dict("설비코드", ["EQ-1", "EQ-2"]), dict("라인", ["L1", "L2"])] };
    const line = { rowCount: 2, columns: [dict("라인", ["L1", "L2"]), dict("공장", ["본사", "제2"])] };
    const st = { rowCount: 2, columns: [dict("코드", ["1", "2"]), dict("상태명", ["가동", "고장"])] };
    const model = { base: "이벤트", relations: [
      { from: { table: "이벤트", cols: ["설비코드"] }, to: { table: "설비", cols: ["설비코드"] }, match: { ignoreCase: true } },
      { from: { table: "설비", cols: ["라인"] }, to: { table: "라인", cols: ["라인"] } },
      { from: { table: "이벤트", cols: ["코드"] }, to: { table: "상태", cols: ["코드"] }, match: { zeroPad: true } }] };
    const r = Model.apply(model, { 이벤트: ev, 설비: eqm, 라인: line, 상태: st });
    eq(r.tooBig, false);
    eq(r.checks.map(c => [c.ok, c.matched, c.blank, c.missing.map(m => m.key + ":" + m.count + "@" + m.firstRow)]), [[true, 4, 1, ["EQ-9:1@5"]], [true, 2, 0, []], [true, 5, 0, ["3:1@7"]]]);
    const col = n => { const c = r.view.columns.find(x => x.name === n); return Array.from(c.data).map(k => (k < 0 ? "" : c.dict[k])); };
    eq(col("설비.라인"), ["L1", "L2", "L1", "(기준 없음)", "(기준 없음)", "L2"]);
    eq(col("라인.공장"), ["본사", "제2", "본사", "(기준 없음)", "(기준 없음)", "제2"]);
    eq(col("상태.상태명"), ["가동", "고장", "가동", "고장", "가동", "(기준 없음)"]);
    const p = Agg.pivot(r.view, { dims: [{ col: "라인.공장" }], measures: [{ col: "이벤트.q", fn: "sum" }] });
    eq(p.groups.map(g => [p.dims[0].labels[g.k[0]], g.v[0]]), [["본사", 4], ["제2", 8], ["(기준 없음)", 9]]);
  }),
  t("model: duplicate master keys block the relation; size limit blocks combining", () => {
    const d = (name, vals) => ({ name, kind: "dict", type: "text", dict: Array.from(new Set(vals)), data: Int32Array.from(vals.map(v => Array.from(new Set(vals)).indexOf(v))) });
    const ev = { rowCount: 3, columns: [d("k", ["a", "b", "a"])] };
    const dup = { rowCount: 3, columns: [d("k", ["a", "a", "b"]), d("v", ["1", "2", "3"])] };
    const r = Model.apply({ base: "e", relations: [{ from: { table: "e", cols: ["k"] }, to: { table: "m", cols: ["k"] } }] }, { e: ev, m: dup });
    eq([r.checks[0].ok, r.checks[0].dupKeys[0].key, r.view.columns.length], [false, "a", 1]);
    const ok = { rowCount: 2, columns: [d("k", ["a", "b"])] };
    const big = Model.apply({ base: "e", relations: [{ from: { table: "e", cols: ["k"] }, to: { table: "m", cols: ["k"] } }] }, { e: ev, m: ok }, { extraBytes: 10 });
    eq([big.tooBig, big.view, /메모리/.test(big.reasons[0])], [true, null, true]);
  }),
  t("interval: day start 05:00 shifts hour columns and weekday", () => {
    // 월요일 04:30~05:30 → 하루 시작 05:00 이면 04시 30분은 '일요일' 하루의 마지막 칸(23), 05시는 월요일 첫 칸(0)
    const r = IV.build(ev([[0, 0, 4 * 60 + 30, S], [0, 0, 5 * 60 + 30, E]]));
    const ds = 5 * H;
    eq(IV.occupancy(r.intervals, { rows: "weekday", dayStart: ds }).cells, [[6, 23, 30], [0, 0, 30]]);
    eq(IV.occupancy(r.intervals, { rows: "item", dayStart: ds }).cells, [[0, 23, 30], [0, 0, 30]]);
    eq(IV.occupancy(r.intervals, { rows: "weekday" }).cells, [[0, 4, 30], [0, 5, 30]]);
  }),
  t("interval: lanes report total items; totals respect item filter", () => {
    const r = IV.build(ev([[0, 0, 0, S], [0, 0, 10, E], [1, 0, 0, S], [1, 0, 50, E], [2, 0, 0, S], [2, 0, 5, E]]));
    const l = IV.lanes(r.intervals, { maxItems: 2 });
    eq([l.items.length, l.totalItems], [2, 3]);
    eq(IV.itemTotals(r.intervals, new Set([0, 2])).map(x => x[0]), [0, 2]);
  }),
  t("store: facade routes to local by default; server needs configuration", () => {
    const { LensStore } = StoreMod;
    eq(LensStore.mode, "local");
    ok(StoreMod.LensStore.METHODS.every(m => typeof LensStore[m] === "function" && typeof StoreMod.LensLocalBackend[m] === "function" && typeof StoreMod.LensServerBackend[m] === "function"), "same methods in every backend");
    let err = null;
    try { LensStore.use("server"); } catch (e) { err = e.message; }
    ok(/쓸 수 없습니다/.test(err), err);
    eq(LensStore.mode, "local");
  }),
  t("store: server backend speaks the /api/lens contract (fake server round trip)", async () => {
    const { LensStore, LensServerBackend } = StoreMod;
    const db = new Map(), calls = [];
    LensServerBackend.fetchFn = async (url, o) => {
      calls.push(o.method + " " + url.replace("http://srv/lens", ""));
      const key = url.replace("http://srv/lens", "");
      if (o.method === "PUT") { db.set(key, JSON.parse(o.body)); return { ok: true, status: 204 }; }
      if (o.method === "GET") return { ok: db.has(key), status: db.has(key) ? 200 : 404, json: async () => db.get(key) };
      return { ok: true, status: 204 };
    };
    LensStore.use("server", { baseUrl: "http://srv/lens/" });
    const ex = { rowCount: 2, rowNos: Int32Array.from([2, 3]).buffer, meta: { id: "m1" },
      columns: [{ name: "a", role: "dim", type: "text", kind: "dict", dict: ["x", "y"], buffer: Int32Array.from([1, 0]).buffer },
                { name: "v", role: "measure", type: "number", kind: "num", buffer: Float64Array.from([1.5, NaN]).buffer }] };
    await LensStore.saveDataset({ id: "ds_m1", name: "t" }, ex);
    const back = await LensStore.loadDataset("ds_m1");
    eq(Array.from(new Int32Array(back.table.columns[0].buffer)), [1, 0]);
    const v = new Float64Array(back.table.columns[1].buffer);
    ok(v[0] === 1.5 && isNaN(v[1]), "numbers incl. NaN survive");
    eq(Array.from(new Int32Array(back.table.rowNos)), [2, 3]);
    await LensStore.saveMeta({ id: "m 1", name: "x" });
    eq(calls, ["PUT /api/lens/datasets/ds_m1", "GET /api/lens/datasets/ds_m1", "PUT /api/lens/metas/m%201"]);
    LensStore.mode = "local"; // node 에는 IndexedDB 가 없어 use("local") 은 거절됨 — 그대로 되돌림
    LensServerBackend.configure({ baseUrl: "" });
    LensServerBackend.fetchFn = null;
  }),
  t("version: conf/app.ini is the single source (config + README + manual + release notes in sync)", () => {
    const fs = require("fs");
    const base = path.join(__dirname, "..", "..", "..");
    const ini = fs.readFileSync(path.join(base, "conf", "app.ini"), "utf-8");
    const ver = /^version=(\d+\.\d+\.\d+)\s*$/m.exec(ini)[1];
    const cfg = fs.readFileSync(path.join(base, "js", "config", "app-config.js"), "utf-8");
    ok(cfg.indexOf('"version": "' + ver + '"') > 0, "app-config.js has " + ver + " (run python tools/app_config.py)");
    ok(fs.readFileSync(path.join(base, "README.txt"), "utf-8").indexOf("로컬판 v" + ver) > 0, "README");
    ok(fs.readFileSync(path.join(base, "manual.html"), "utf-8").indexOf("매뉴얼 v" + ver) > 0, "manual");
    ok(fs.readFileSync(path.join(base, "RELEASE_NOTES.md"), "utf-8").indexOf("지금 버전: v" + ver) > 0, "release notes");
  }),
  t("limits: defaults, clamping, reset", () => {
    eq(Limits.get("laneItems"), 60);
    Limits.set({ laneItems: 5, readRows: 123456.7, unknown: 1 });
    eq([Limits.get("laneItems"), Limits.get("readRows")], [10, 123457]);
    eq(Object.keys(Limits.changed()).sort(), ["laneItems", "readRows"]);
    Limits.reset();
    eq(Limits.changed(), {});
    ok(Limits.DEFS.every(d => d.min <= d.value && d.value <= d.max && d.note && d.label));
  }),
  t("builder: error list size follows the limit", () => {
    const meta = Cols.newMeta("t");
    meta.columns = [{ name: "v", role: "measure", type: "number", rules: {} }];
    const b = Cols.createBuilder(meta, [0], { maxErrors: 2 });
    for (let i = 0; i < 5; i++) b.addRow(["x"], i + 2);
    const r = b.finish().report;
    eq([r.errorTotal, r.errors.length, r.truncated], [5, 2, true]);
  }),
  t("interval: source index of the start event is kept", () => {
    const r = IV.build(ev([[0, 0, 5, S], [0, 0, 9, E], [1, 1, 0, S], [1, 1, 3, E]]));
    eq(Array.from(r.intervals.src), [0, 2]);
  }),
  t("olap: two column levels -> nested columns with group subtotals, exact at every crossing", () => {
    // 공장(행) × [월, 제품군](열)
    const d = (name, dict, vals) => ({ name, kind: "dict", type: "text", dict, data: Int32Array.from(vals) });
    const table = { rowCount: 6, columns: [
      d("공장", ["P1", "P2"], [0, 0, 0, 1, 1, 1]), d("월", ["M1", "M2"], [0, 0, 1, 0, 1, 1]), d("군", ["A", "B"], [0, 1, 0, 0, 0, 1]),
      { name: "q", kind: "num", type: "number", data: Float64Array.from([1, 2, 3, 4, 5, 6]) }] };
    const comp = Olap.compile([{ fn: "sum", col: "q" }]);
    const res = Agg.pivot(table, { dims: [{ col: "공장" }, { col: "월" }, { col: "군" }], measures: Olap.engineMeasures(comp.cols) });
    const cube = Olap.buildCube(res, 1, 2, comp.cols, { sort: "label" });
    eq(cube.columns.map(c => c.kind + ":" + c.node.path.join("/")), ["leaf:M1/A", "leaf:M1/B", "sub:M1", "leaf:M2/A", "leaf:M2/B", "sub:M2", "grand:"]);
    const v = (r, c) => Olap.measureValue(comp.measures[0], cube.value(r, c.node));
    const P1 = cube.rowRoot.list[0], P2 = cube.rowRoot.list[1];
    eq(cube.columns.map(c => v(P1, c)), [1, 2, 3, 3, null, 3, 6]);
    eq(cube.columns.map(c => v(P2, c)), [4, null, 4, 5, 6, 11, 15]);
    eq(cube.columns.map(c => v(cube.rowRoot, c)), [5, 2, 7, 8, 6, 14, 21]);
  }),
  t("aggregate: keep top values, rest folded into 기타", () => {
    const d = { name: "c", kind: "dict", type: "text", dict: ["a", "b", "c", "d"], data: Int32Array.from([0, 1, 2, 3, -1, 0]) };
    const table = { rowCount: 6, columns: [d] };
    const r = Agg.pivot(table, { dims: [{ col: "c", keep: ["a", "c"] }], measures: [{ fn: "count" }] });
    eq(r.dims[0].labels, ["(빈 값)", "a", "c", "기타"]);
    eq(r.groups.map(g => [r.dims[0].labels[g.k[0]], g.v[0]]), [["a", 2], ["c", 1], ["기타", 3]]);
  }),
  t("aggregate: quarter bucket + maxGroups guard", () => {
    const table = { rowCount: 3, columns: [{ name: "d", kind: "num", type: "date", data: Float64Array.from([Date.UTC(2026, 0, 5), Date.UTC(2026, 4, 1), Date.UTC(2026, 11, 31)]) }] };
    const r = Agg.pivot(table, { dims: [{ col: "d", bucket: "quarter" }], measures: [{ fn: "count" }] });
    eq(r.dims[0].labels.slice(1), ["2026 Q1", "2026 Q2", "2026 Q3", "2026 Q4"]);
    const f = Agg.pivot(table, { dims: [{ col: "d", bucket: "quarter" }], measures: [{ fn: "count" }], filters: [{ col: "d", bucket: "month", labels: ["2026-05", "2026-12"] }] });
    eq(f.rowsUsed, 2);
    const g = Agg.pivot(table, { dims: [{ col: "d", bucket: "day" }], measures: [{ fn: "count" }], maxGroups: 2 });
    eq([g.tooMany, g.groupCount], [true, 3]);
  }),

  // ---------------- CSV ----------------
  t("csv: quotes, escaped quotes, newline in field, CRLF", () => {
    const rows = [];
    const p = Csv.createParser(",", r => rows.push(r.slice()));
    p.feed('a,b,c\r\n1,"x, y","he said ""hi"""\r\n2,"multi\nline",');
    p.feed("\r\n3,4,5");
    p.end();
    eq(rows, [["a", "b", "c"], ["1", "x, y", 'he said "hi"'], ["2", "multi\nline", ""], ["3", "4", "5"]]);
  }),
  t("csv: chunk boundary inside quotes and after closing quote", () => {
    const rows = [];
    const p = Csv.createParser(",", r => rows.push(r.slice()));
    const s = 'k,"ab""cd",z\n';
    for (const ch of s) p.feed(ch);
    p.end();
    eq(rows, [["k", 'ab"cd', "z"]]);
  }),
  t("csv out: formula injection is neutralized, numbers stay numbers", () => {
    eq([Csv.safeCell("=1+1"), Csv.safeCell("+SUM(A1)"), Csv.safeCell("@cmd"), Csv.safeCell("-2+3"), Csv.safeCell("=HYPERLINK(\"x\")")],
      ["'=1+1", "'+SUM(A1)", "'@cmd", "'-2+3", "\"'=HYPERLINK(\"\"x\"\")\""]);
    eq([Csv.safeCell(-3), Csv.safeCell("-3"), Csv.safeCell("+1.5e3"), Csv.safeCell("가,나"), Csv.safeCell(null), Csv.safeCell(NaN)], ["-3", "-3", "+1.5e3", "\"가,나\"", "", ""]);
    eq(Csv.toCsv(["a"], [["=x"], [1]]), "\ufeffa\r\n'=x\r\n1");
  }),
  t("csv: delimiter detection", () => {
    eq(Csv.detectDelimiter("a\tb\tc\n1\t2\t3"), "\t");
    eq(Csv.detectDelimiter("a;b;c\n1;2;3"), ";");
    eq(Csv.detectDelimiter('a,"b;c",d\n1,2,3'), ",");
  }),
  t("csv: encoding detection (utf-8 BOM / utf-8 / euc-kr)", () => {
    eq(Csv.detectEncoding(new Uint8Array([0xef, 0xbb, 0xbf, 0x41])), "utf-8");
    eq(Csv.detectEncoding(Buffer.from("설비,상태", "utf-8")), "utf-8");
    eq(Csv.detectEncoding(new Uint8Array([0xbc, 0xb3, 0xba, 0xf1])), "euc-kr"); // "설비" in CP949
  }),
  t("csv: readBlob streams a Blob (euc-kr)", async () => {
    const bytes = new Uint8Array([0xbc, 0xb3, 0xba, 0xf1, 0x2c, 0x41, 0x0a, 0x31, 0x2c, 0x32, 0x0a]);
    const rows = [];
    const info = await Csv.readBlob(new Blob([bytes]), {}, (r, no) => rows.push([no].concat(r)));
    eq(info.encoding, "euc-kr");
    eq(rows, [[1, "설비", "A"], [2, "1", "2"]]);
  }),
  t("csv: binary file rejected as unreadable", async () => {
    const bytes = new Uint8Array(2000); bytes[0] = 1;
    let code = null;
    try { await Csv.readBlob(new Blob([bytes]), {}, () => {}); } catch (e) { code = e.code; }
    eq(code, "UNREADABLE");
  }),

  // ---------------- values ----------------
  t("value: numbers", () => {
    eq([Cols.parseNumber("1,234.5"), Cols.parseNumber(" -3 "), Cols.parseNumber("1e3"), Cols.parseNumber(7)], [1234.5, -3, 1000, 7]);
    ok(isNaN(Cols.parseNumber("12a")) && isNaN(Cols.parseNumber("")) && isNaN(Cols.parseNumber("1,2,3x")));
  }),
  t("value: dates and times", () => {
    eq(Cols.parseDate("2026-03-01"), Date.UTC(2026, 2, 1));
    eq(Cols.parseDate("2026/3/1 08:05"), Date.UTC(2026, 2, 1, 8, 5));
    eq(Cols.parseDate("2026.03.01 오후 1:02:03"), Date.UTC(2026, 2, 1, 13, 2, 3));
    eq(Cols.parseDate("2026-03-01 오전 12:00:00"), Date.UTC(2026, 2, 1, 0, 0));
    eq(Cols.parseDate("20260301"), Date.UTC(2026, 2, 1));
    eq(Cols.parseDate("2026-03-01T08:00:00.250"), Date.UTC(2026, 2, 1, 8, 0, 0, 250));
    ok(isNaN(Cols.parseDate("2026-02-30")) && isNaN(Cols.parseDate("2026-13-01")) && isNaN(Cols.parseDate("어제")));
  }),
  t("value: compact time keys (12/14/17 digits, text and number)", () => {
    eq(Cols.parseDate("202612011120"), Date.UTC(2026, 11, 1, 11, 20));
    eq(Cols.parseDate("20261201112023"), Date.UTC(2026, 11, 1, 11, 20, 23));
    eq(Cols.parseDate("20261201112023412"), Date.UTC(2026, 11, 1, 11, 20, 23, 412));
    eq(Cols.parseDate("20261201112023412567"), Date.UTC(2026, 11, 1, 11, 20, 23, 412));
    eq(Cols.parseDate(20261201112023), Date.UTC(2026, 11, 1, 11, 20, 23));
    eq(Cols.parseDate(20261201112023400), Date.UTC(2026, 11, 1, 11, 20, 23, 400));
    ok(isNaN(Cols.parseDate("20261301112023412")) && isNaN(Cols.parseDate("20261201250000")) && isNaN(Cols.parseDate(123456789)));
  }),
  t("meta: 17-digit time key suggested as datetime, warning for Excel-truncated numbers", () => {
    const s = Cols.suggestColumns(["타임키", "코드"], [["20261201112023412", "1001"], ["20261201112024001", "1002"]]);
    eq(s.map(c => c.role + ":" + c.type), ["date:datetime", "key:text"]);
    const meta = Cols.newMeta("t");
    meta.columns = [{ name: "타임키", role: "date", type: "datetime", rules: {} }];
    const b = Cols.createBuilder(meta, [0]);
    b.addRow(["20261201112023412"], 2); b.addRow([20261201112023400], 3);
    const r = b.finish();
    eq(Array.from(r.table.columns[0].data), [Date.UTC(2026, 11, 1, 11, 20, 23, 412), Date.UTC(2026, 11, 1, 11, 20, 23, 400)]);
    eq(r.report.warnings.map(w => [w.name, w.count]), [["타임키", 1]]);
  }),
  t("value: excel serial dates (1900 / 1904)", () => {
    eq(Cols.parseDate(46082), Date.UTC(2026, 2, 1));
    eq(Cols.parseDate(46082.5), Date.UTC(2026, 2, 1, 12));
    eq(Cols.parseDate(44620, true), Date.UTC(2026, 2, 1));
  }),
  t("value: date display keeps milliseconds when present", () => {
    eq(Cols.fmtDate(Date.UTC(2026, 11, 1, 11, 20, 23, 412), true), "2026-12-01 11:20:23.412");
    eq(Cols.fmtDate(Date.UTC(2026, 11, 1, 11, 20, 23), true), "2026-12-01 11:20:23");
  }),
  t("value: column letters", () => { eq([Cols.colLetter(0), Cols.colLetter(25), Cols.colLetter(26), Cols.colLetter(701)], ["A", "Z", "AA", "ZZ"]); }),

  // ---------------- column builder ----------------
  t("builder: codes, types, row/column errors, unique, allowed", () => {
    const meta = Cols.newMeta("t");
    meta.columns = [
      { name: "설비", role: "dim", type: "text", rules: { required: true, allowed: ["A", "B"] } },
      { name: "수량", role: "measure", type: "int", rules: { min: 0, max: 100 } },
      { name: "일자", role: "date", type: "date", rules: {} },
      { name: "번호", role: "key", type: "text", rules: { unique: true } },
      { name: "비고", role: "skip", type: "text", rules: {} }
    ];
    const header = Cols.headerNames(["번호", "설비", "수량", "일자", "비고"]);
    const hm = Cols.mapHeader(meta, header);
    eq(hm.missing, []);
    const b = Cols.createBuilder(meta, hm.map);
    b.addRow(["k1", "A", "5", "2026-01-02 10:00", "x"], 2);
    b.addRow(["k2", "C", "5.5", "2026-01-03", ""], 3);
    b.addRow(["k1", "", "200", "bad", ""], 4);
    b.addRow([], 5);
    const { table, report } = b.finish();
    eq(table.rowCount, 3);
    eq(Array.from(table.rowNos), [2, 3, 4]);
    const dim = table.columns.find(c => c.name === "설비");
    eq(dim.dict, ["A", "C"]);
    eq(Array.from(dim.data), [0, 1, -1]);
    eq(Array.from(table.columns.find(c => c.name === "일자").data).slice(0, 2), [Date.UTC(2026, 0, 2), Date.UTC(2026, 0, 3)]);
    eq(report.empty, 1);
    const kinds = report.errors.map(e => [e.row, e.col, e.kind]);
    eq(kinds, [[3, "B", "allowed"], [3, "C", "type"], [4, "B", "required"], [4, "C", "max"], [4, "D", "type"], [4, "A", "unique"]]);
    ok(report.errors[5].msg.indexOf("처음 나온 행: 2") > 0);
  }),
  t("builder: drop rows on error", () => {
    const meta = Cols.newMeta("t");
    meta.onError = "drop";
    meta.columns = [{ name: "v", role: "measure", type: "number", rules: {} }];
    const b = Cols.createBuilder(meta, [0]);
    b.addRow(["1"], 2); b.addRow(["x"], 3); b.addRow(["3"], 4);
    const r = b.finish();
    eq(r.table.rowCount, 2);
    eq(r.report.dropped, 1);
  }),
  t("builder: missing header column reported", () => {
    const meta = Cols.newMeta("t");
    meta.columns = [{ name: "가", role: "dim", type: "text", rules: {} }, { name: "나", role: "dim", type: "text", rules: {} }];
    const hm = Cols.mapHeader(meta, ["가", "다"]);
    eq([hm.missing, hm.extra], [["나"], ["다"]]);
  }),
  t("meta: rank metas for a picked file (full match first, then file-name hint, then more columns)", () => {
    const mk = (id, cols, hint, hr) => { const m = Cols.newMeta(id); m.id = id; m.columns = cols.map(n => ({ name: n, role: "dim", type: "text", rules: {} })); m.source.fileHint = hint || ""; m.headerRow = hr || 1; return m; };
    const heads = { 1: ["설비", "시각", "상태", "비고"], 2: ["제목", "", ""] };
    const metas = [mk("a", ["설비", "시각"]), mk("b", ["설비", "시각", "상태"]), mk("c", ["설비", "없는열"]), mk("d", ["설비", "시각"], "이벤트_"), mk("e", ["x"]), mk("f", ["설비"], "", 2)];
    const r = Cols.rankMetas(metas, m => Cols.headerNames(heads[m.headerRow] || []), "이벤트_12월.csv");
    eq(r.map(x => x.meta.id + (x.full ? "+" : "-")), ["d+", "b+", "a+", "c-"]);
    eq(r[3].missing, ["없는열"]);
  }),
  t("meta: suggestions", () => {
    const s = Cols.suggestColumns(["설비", "발생시각", "가동시간", "상태", "ID"], [
      ["A", "2026-01-01 10:00", "1.5", "가동", "1"], ["B", "2026-01-01 11:00", "2", "정지", "2"], ["A", "2026-01-02 09:30", "3", "가동", "3"]
    ]);
    eq(s.map(c => c.role + ":" + c.type), ["dim:text", "date:datetime", "measure:number", "event:text", "key:text"]);
  }),
  t("meta: master table needs a key column", () => {
    const m = Cols.newMeta("x");
    m.kind = "master";
    m.columns = [{ name: "a", role: "dim", type: "text", rules: {} }];
    ok(Cols.checkMeta(m).some(e => /키/.test(e)));
    m.columns[0].role = "key";
    eq(Cols.checkMeta(m), []);
  }),
  t("meta: check rules", () => {
    const m = Cols.newMeta("x");
    m.columns = [{ name: "a", role: "measure", type: "text", rules: {} }, { name: "b", role: "date", type: "date", rules: { min: "2026-02-01", max: "2026-01-01" } }];
    const errs = Cols.checkMeta(m);
    eq(errs.length, 2);
  }),

  // ---------------- aggregation ----------------
  t("aggregate: pivot dims x measures with filter", () => {
    const table = {
      rowCount: 6,
      columns: [
        { name: "line", kind: "dict", type: "text", dict: ["L1", "L2"], data: Int32Array.from([0, 0, 1, 1, 1, -1]) },
        { name: "qty", kind: "num", type: "number", data: Float64Array.from([1, 2, 3, 4, NaN, 6]) },
        { name: "day", kind: "num", type: "date", data: Float64Array.from([0, DAY, 0, 2 * DAY, 2 * DAY, 0].map(x => T0 + x)) }
      ]
    };
    const r = Agg.pivot(table, { dims: [{ col: "line" }], measures: [{ fn: "count" }, { col: "qty", fn: "sum" }, { col: "qty", fn: "avg" }, { col: "qty", fn: "max" }] });
    eq(r.groups.map(g => [r.dims[0].labels[g.k[0]]].concat(g.v)), [["(빈 값)", 1, 6, 6, 6], ["L1", 2, 3, 1.5, 2], ["L2", 3, 7, 3.5, 4]]);
    const f = Agg.pivot(table, { dims: [{ col: "day", bucket: "day" }], measures: [{ fn: "count" }], filters: [{ col: "line", values: ["L2"] }] });
    eq(f.dims[0].labels.slice(1), ["2026-01-05", "2026-01-06", "2026-01-07"]);
    eq(f.groups.map(g => [g.k[0], g.v[0]]), [[1, 1], [3, 2]]);
    eq(f.rowsUsed, 3);
    const w = Agg.pivot(table, { dims: [{ col: "day", bucket: "weekday" }, { col: "line" }], measures: [{ fn: "count" }] });
    eq(w.dims[0].labels.length, 8);
    eq(w.groups.length, 5);
  }),
  t("aggregate: boxplot quartiles and scatter sampling", () => {
    const vals = []; for (let i = 1; i <= 9; i++) vals.push(i); vals.push(100);
    const table = { rowCount: 10, columns: [
      { name: "g", kind: "dict", type: "text", dict: ["a"], data: new Int32Array(10) },
      { name: "v", kind: "num", type: "number", data: Float64Array.from(vals) },
      { name: "w", kind: "num", type: "number", data: Float64Array.from(vals.map(v => v * 2)) }
    ] };
    const b = Agg.boxplot(table, { dim: { col: "g" }, col: "v" });
    eq(b.groups[0].box, [1, 3.25, 5.5, 7.75, 9]);
    eq(b.groups[0].outliers, 1);
    const s = Agg.scatter(table, { x: "v", y: "w", limit: 5 });
    eq([s.total, s.sampled], [10, 5]);
  }),
  t("aggregate: high-cardinality sparse path", () => {
    const n = 3000;
    const dictA = [], dictB = [];
    for (let i = 0; i < n; i++) { dictA.push("a" + i); dictB.push("b" + i); }
    const table = { rowCount: n, columns: [
      { name: "A", kind: "dict", type: "text", dict: dictA, data: Int32Array.from({ length: n }, (_, i) => i) },
      { name: "B", kind: "dict", type: "text", dict: dictB, data: Int32Array.from({ length: n }, (_, i) => i) }
    ] };
    const r = Agg.pivot(table, { dims: [{ col: "A" }, { col: "B" }], measures: [{ fn: "count" }] });
    eq(r.groups.length, n);
  }),

  // ---------------- ZIP / XLSX ----------------
  t("zip: own inflate matches zlib", () => {
    const src = Buffer.from("IOSTAR-Lens ".repeat(5000) + Array.from({ length: 3000 }, (_, i) => i * 7919 % 1000).join(","));
    for (const level of [0, 1, 9]) {
      const out = Zip.inflateRawSync(new Uint8Array(zlib.deflateRawSync(src, { level })));
      ok(Buffer.from(out).equals(src), "level " + level);
    }
  }),
  t("xlsx: sheets, shared/inline strings, numbers, sparse cells, 1904 flag", async () => {
    const buf = makeXlsx([
      { name: "자료", rows: [["설비", "값", "시각"], ["A&B", 1.5, 46082.25], [null, 2, "텍스트"], [], ["C", null, 46083]] },
      { name: "두번째", rows: [["x"]] }
    ], { date1904: true, inlineFirst: true });
    const book = await Xlsx.openWorkbook(new Blob([buf]));
    eq(book.sheets.map(s => s.name), ["자료", "두번째"]);
    eq(book.date1904, true);
    const rows = [];
    await Xlsx.readSheet(book, book.sheets[0].path, (c, no) => rows.push([no, c.length, c[0], c[1], c[2]]));
    eq(rows, [[1, 3, "설비", "값", "시각"], [2, 3, "A&B", 1.5, 46082.25], [3, 3, undefined, 2, "텍스트"], [5, 3, "C", undefined, 46083]]);
  }),
  t("xlsx: stopping inside a row callback is not reported as unreadable", async () => {
    const rows = [["h"]]; for (let i = 0; i < 3000; i++) rows.push(["v" + i, i]);
    const book = await Xlsx.openWorkbook(new Blob([makeXlsx([{ name: "S", rows }])]));
    const STOP = { stop: true };
    let seen = 0, caught = null;
    try { await Xlsx.readSheet(book, book.sheets[0].path, () => { if (++seen >= 10) throw STOP; }); } catch (e) { caught = e; }
    ok(caught === STOP, "stop signal passed through");
  }),
  t("xlsx: non-zip / corrupt files are unreadable", async () => {
    for (const bytes of [new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].concat(new Array(600).fill(0))), Buffer.from("PK\u0003\u0004 broken zip content................")]) {
      let code = null;
      try { await Xlsx.openWorkbook(new Blob([bytes])); } catch (e) { code = e.code; }
      eq(code, "UNREADABLE");
    }
  }),
  t("xlsx: fallback inflate path when DecompressionStream missing", async () => {
    const saved = global.DecompressionStream;
    global.DecompressionStream = undefined;
    try {
      ok(!Zip.hasNativeInflate());
      const buf = makeXlsx([{ name: "S", rows: [["a"], ["b"]] }]);
      const book = await Xlsx.openWorkbook(new Blob([buf]));
      const rows = [];
      await Xlsx.readSheet(book, book.sheets[0].path, c => rows.push(c[0]));
      eq(rows, ["a", "b"]);
    } finally { global.DecompressionStream = saved; }
  })
];

Promise.all(tests).then(() => {
  failures.forEach(f => console.log("FAIL " + f));
  console.log("Unit tests: " + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
});

// 계산 단위 시험 — 브라우저 없이 1~2초
//   node tools/tests/unit/run_unit.js
// 계산(달성률 · 비율 · 가중치 합산 · 계획 진척률 · 예전 자료 변환)을 고칠 때 E2E 대신 먼저 돌린다.
// 화면 코드가 아니라 엔진 파일만 읽어 시험한다 (Metrics · WBSEngine · Migrate).
"use strict";
process.env.TZ = "Asia/Seoul";   // 한국 PC 기준으로 날짜 계산 시험 (세계 표준시와 하루 차이 나는 실수를 잡음)
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..", "..", "..");
const JS = p => fs.readFileSync(path.join(ROOT, "static/js", p), "utf8").replace(/^(const|let) /mg, "var ");

function load(globals) {
  const ctx = Object.assign({ window: {}, console, projectConfig: {}, subsystemsMeta: [] }, globals || {});
  vm.createContext(ctx);
  ["common/util/text-util.js", "common/util/day-util.js", "common/util/num-util.js", "core/permissions.js", "common/calc/metrics.js", "modules/wbs/baseline.js", "modules/wbs/wbs-engine.js", "modules/wbs/wbs-presets.js", "modules/wbs/wbs-pred.js", "modules/wbs/wbs-number.js", "modules/wbs/phase-map.js", "common/calc/progress.js", "core/migrate.js"].forEach(f => vm.runInContext(JS(f), ctx, { filename: f }));
  return ctx;
}

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log(`  [FAIL] ${name}\n         got  ${JSON.stringify(got)}\n         want ${JSON.stringify(want)}`); }
}

// ---- 진척률 반올림은 마지막에 한 번 — 단계마다 반올림하면 막 시작한 긴 일정이 0% 로 깎임 · 시작했으면 1% 부터 ----
{
  const { WBSEngine: E } = load(), row = (id, level, w, a, b, p) => ({ id, level, system: "S", weight: w, pStart: a || "", pEnd: b || "", aProg: p || 0 });
  const tree = (days, p) => { const d = [row("1", 1, 100), row("1.1", 2, 45), row("1.1.1", 3, 0), row("1.1.1.1", 4, 0, "2027-01-01", "2027-12-31", p), row("1.1.2", 3, 0), row("1.1.2.1", 4, 0, "2027-01-01", "2027-12-31"), row("1.2", 2, 55, "2027-11-01", "2027-12-31")];
    E.markLeafNodes(d); E.calculatePlanProgress(d, E.addDays("2027-01-01", days)); E.rollup(d); return d; };
  eq("rounding: started is never 0%, not started is 0%, unfinished is never 100%", [0, 0.02, 0.3, 1.44, 99.97, 100].map(v => E.roundProg(v)), [0, 0.1, 0.3, 1.4, 99.9, 100]);
  eq("rounding: a long schedule that just began shows in phase and subsystem alike", [[0, 2, 5, 12].map(n => { const d = tree(n); return [d[1].pProg, d[0].pProg].join("/"); }).join(" ")], ["0.3/0.1 0.8/0.4 1.6/0.7 3.6/1.6"]);
  const x = tree(12, 3); eq("rounding: upper rows add unrounded values (1.5% x 45% = 0.7%)", [x[1].aProg, x[0].aProg, Math.round(E.rawOf(x[0], "aProg") * 1000) / 1000], [1.5, 0.7, 0.675]);
  x[1].aProg = 40; eq("rounding: a value changed later wins over the remembered one", E.rawOf(x[1], "aProg"), 40);
}

// ---- 담당 서브시스템 목록 (SubsysList — 화면 · 서버 permission.py 와 같은 규칙) ----
{
  const src = fs.readFileSync(path.join(ROOT, "static/js/core/data-registry.js"), "utf8");
  const m = /var SubsysList = \{[\s\S]*?\n\};/.exec(src);
  const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(m[0], ctx);
  const L = ctx.SubsysList;
  eq("subsys: parse list / ALL / empty = none", [L.parse("A, B,A").join(), L.parse("ALL").join(), L.parse("").join(), L.parse("A,ALL").join()], ["A,B", "ALL", "", "ALL"]);
  eq("subsys: has", [L.has("A,B", "B"), L.has("A,B", "C"), L.has("ALL", "C"), L.has("A", "A")], [true, false, true, true]);
  eq("subsys: join / label / isAll (empty is not all)", [L.join(["B", "A", "B"]), L.label("A,B"), L.isAll("A"), L.isAll(" "), L.has("", "A")], ["B,A", "A, B", false, false, false]);
}

// ---- 주 시작 요일: 일요일(0)도 그대로 (WeekFmt.wsd) — `weekStartDay || 1` 로 읽는 곳이 없어야 함 ----
{
  const wsd = v => { const ctx = { window: {}, projectConfig: { weekStartDay: v } }; vm.createContext(ctx); vm.runInContext(JS("core/week-format.js"), ctx); return ctx.WeekFmt.wsd(); };
  eq("week start: Sunday 0, text, none", [wsd(0), wsd("0"), wsd(5), wsd(undefined)], [0, 0, 5, 1]);
  const bad = [], walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(f => { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.js$/.test(f.name) && /weekStartDay\)?\s*\|\|\s*\d|weekStartDay = parseInt\([^)]*\) \|\|/.test(fs.readFileSync(p, "utf8"))) bad.push(f.name); });
  walk(path.join(ROOT, "static/js"));
  eq("week start: no file turns Sunday into another day", bad, []);
}

// ---- 자료 묶음 정의 (core/datasets.js — 서버 settings.py 도 같은 JSON 을 읽음) · 판별 기본값 (권한 표 editions) ----
{
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "static/js/core/datasets.js"), "utf8") + ";" + fs.readFileSync(path.join(ROOT, "static/js/core/permissions.js"), "utf8") + ";this.D = DataSets; this.E = Edition; this.DS = DATASETS;", ctx);
  const src = fs.readFileSync(path.join(ROOT, "static/js/core/datasets.js"), "utf8");
  const json = JSON.parse(/\/\*DATA-JSON\*\/([\s\S]*?)\/\*DATA-JSON\*\//.exec(src)[1]);
  eq("datasets: the JSON block parses as strict JSON (the server reads it) and equals DATASETS", JSON.stringify(json), JSON.stringify(ctx.DS));
  eq("datasets: body · history · lock · global from one definition",
    [ctx.D.keys("body").join(), ctx.D.keys("history").join(), ctx.D.keys("lock").join(), ctx.D.keys("global").join()],
    ["meetingsData,weeklyReportsData", "reqMasterData,vocData,defectData,patchData", "wbsData,deliverablesData,reqMasterData", "projectUsers,theme,processTypes"]);
  ctx.APP_CONFIG = { edition: "STANDALONE" };
  const sa = [ctx.E.get("login")[0], ctx.E.has("projectAdmin", "PM"), ctx.E.get("hideDefaultProject")];
  ctx.APP_CONFIG = { edition: "WORKGROUP" };
  const wg = [ctx.E.get("login").join(), ctx.E.has("projectAdmin", "PM"), ctx.E.get("hideDefaultProject")];
  eq("edition defaults from the permission table: SimpleL ID_ONLY · PM is project admin · default project hidden / Workgroup password only · admin only",
    [sa, wg], [["ID_ONLY", true, true], ["STARTUP_ONLY", false, false]]);
}

// ---- 공통 도움 함수 (common/util) ----
{
  const ctx = { window: {}, console, projectConfig: {}, APP_CONFIG: {} }; vm.createContext(ctx);
  vm.runInContext(JS("common/util/text-util.js") + JS("common/util/day-util.js") + ";this.D = DayUtil; this.T = TextUtil;", ctx);
  const D = ctx.D, T = ctx.T;
  eq("dates: year/month/day numbers, month end (leap year, a day of the month), week start for every first day",
    [D.ymd(2026, 3, 7), D.ym(2026, 12), D.monthEnd("2028-02"), D.monthEnd("2026-02-10"), D.monthEnd("2026-12"), [0, 1, 5, 6].map(w => D.iso(D.weekStart(D.day("2026-12-31"), w))).join()],
    ["2026-03-07", "2026-12", "2028-02-29", "2026-02-28", "2026-12-31", "2026-12-27,2026-12-28,2026-12-25,2026-12-26"]);
  eq("dates: the week start of a first day is that day itself", D.iso(D.weekStart(D.day("2026-12-28"), 1)), "2026-12-28");
  eq("dates: file stamp is 14 digits", /^\d{14}$/.test(D.fileStamp()), true);
  eq("blank: 0 and false are entered values", [undefined, null, "", 0, "0", false, " "].map(v => T.isBlank(v)).join(), "true,true,true,false,false,false,false");
  eq("file size", [500, 2048, 3355443].map(T.fileSize).join(), "500B,2KB,3.2MB");
  eq("cut: an emoji at the end goes out whole, a short text stays, the tail only when cut", [T.cut("가".repeat(24) + "😀 확인", 25, "..."), T.cut("가😀", 3), T.cut("가나다", 2, "…"), T.cut(null, 5), T.cut("가나", 5, "…")],
    ["가".repeat(24) + "...", "가😀", "가…", "", "가나"].map((x, i) => i === 2 ? "가나…" : x));
  eq("escape: quotes and tags; an attribute keeps null as text", [vm.runInContext(`escapeHtml("<a href='x'>&\\"")`, ctx), vm.runInContext("escapeHtml(null)", ctx), vm.runInContext("escapeAttr(null)", ctx)],
    ["&lt;a href=&#039;x&#039;&gt;&amp;&quot;", "", "null"]);
}

// ---- JS · Python 규칙 두 벌의 공통 시험 사례 (workgroup/tools/tests/fixtures/shared_rules_cases.json — Python 쪽 test_shared_rules.py) ----
{
  const ctx = { window: {}, console }; vm.createContext(ctx);
  const reg = fs.readFileSync(path.join(ROOT, "static/js/core/data-registry.js"), "utf8");
  vm.runInContext(/var SubsysList = \{[\s\S]*?\n\};/.exec(reg)[0] + ";" + ["../common/util/text-util.js", "../common/util/day-util.js", "datasets.js", "permissions.js", "server-rules.js", "history.js", "approvals.js", "../common/calc/week-actual.js"].map(f => fs.readFileSync(path.join(ROOT, "static/js/core", f), "utf8")).join(";\n")
    + ";" + /var Permission = \{[\s\S]*?\n\};/.exec(reg)[0] + ";this.P = Permission; this.DataRegistry = { DEFS: DATASETS }; this.AuthManager = { getCurrentUser: () => this.U, normalizeRole: r => r };"
    + "this.S = ServerRules; this.H = ChangeHistory; this.L = SubsysList; this.Partition = { split: (k, rows) => new Map(rows.map(r => [String(r[DATASETS[k].part] == null ? \"\" : r[DATASETS[k].part]), true])) };", ctx);
  const C = JSON.parse(fs.readFileSync(path.join(ROOT, "workgroup/tools/tests/fixtures/shared_rules_cases.json"), "utf8")).cases;
  const run = (fn, a) => {
    switch (fn) {
      case "stamp": return ctx.S.stamp(a.key, a.user, a.incoming, a.stored, a.now);
      case "upperChanged": return ctx.S.upperChanged(a.rowsIn, a.rowsDb, a.level, a.checkWeight);
      case "clampProgress": return ctx.S.clampProgress(a.key, a.value);
      case "scopeView": return ctx.S.scopeView(a.key, a.rows, a.revs, a.user, a.cfg, a.deps);
      case "rowVisible": return !!ctx.S.rowVisible(a.key, a.row, a.user);
      case "ownRows": return ctx.S.ownRows(a.key, a.value, a.revs, a.user);
      case "historyChanges": return ctx.H.changes(a.key, a.old, a.new, a.at, a.by);
      case "owns": return ctx.L.has(a.own, a.sys);
      case "isMe": return !!ctx.RowRules.isMe(a.v, a.user);
      case "weekEnd": return ctx.WeekActual.weekEnd(a.iso, a.wsd);
      case "weekRecord": { const r = ctx.WeekActual.record(Object.assign(a, { now: "N", who: "me" })); return [r.rows, r.parts]; }
      case "weekThrough": { const w = ctx.WeekActual.through(a.rows); return [w, ctx.WeekActual.covers(w, a.week)]; }
      case "weekKeep": { const r = ctx.WeekActual.keep(a.rows, a.prev, a.recs, a.week); return [r.n, r.rows]; }
      case "weekGuard": return ctx.WeekActual.guard(a.rows, a.prev, "N", "me");
      case "movedOut": return ctx.S.movedOut(a.refused, a.kept);
      case "approvalMode": return ctx.Approvals.mode(a.cfg);
      case "approvers": return ctx.Approvals.approvers(a.kind, a.cfg, a.roles);
      case "canDecide": return ctx.Approvals.canDecide(a.kind, a.cfg, a.roles, a.role);
      case "approvalGate": return ctx.Approvals.gate(a.kind, a.cfg, a.roles, a.role, a.incoming, a.stored);
      case "approvalMarks": { const r = ctx.Approvals.keepMarks(a.kind, a.cfg, a.roles, a.role, a.manage, a.incoming, a.storedPart, a.storedAll); return [r.rows, r.n]; }
      case "approvalDecisionOnly": return ctx.Approvals.decisionOnly(a.kind, a.cfg, a.roles, a.role, a.incoming, a.stored);
      case "saveRow": {   // 역할 × 목록 × 동작: 저장 단계 ① 권한 ③ 행 규칙 (LocalBackend.save = store.save) → refused · kept(남의 행은 그대로) · saved
        ctx.U = a.user;
        if (!ctx.P.canWritePart(a.key, a.part, a.row || (Array.isArray(a.incoming) ? a.incoming[0] : a.incoming) || (Array.isArray(a.stored) ? a.stored[0] : a.stored))) return "refused";
        return ctx.RowRules.check(a.key, a.user.role, a.user, a.incoming, a.stored) ? "kept" : "saved";
      }
    }
    throw new Error("unknown " + fn);
  };
  const norm = v => { const sort = x => Array.isArray(x) ? x.map(sort) : (x && typeof x === "object") ? Object.keys(x).sort().reduce((o, k) => (o[k] = sort(x[k]), o), {}) : x; return JSON.stringify(sort(JSON.parse(JSON.stringify(v === undefined ? null : v)))); };
  C.forEach(c => {
    let got = run(c.fn, JSON.parse(JSON.stringify(c.args))), want = c.want;
    if (c.fn === "historyChanges") { got = got.map(norm).sort(); want = want.map(norm).sort(); }
    eq(`shared rule case (JS = Python) ${c.fn}: ${c.name}`, norm(got), norm(want));
  });
  // 주별 실적: 두 사람의 기록 합치기
  const row = (week, v, upd, more) => Object.assign({ id: "WA-" + week + "-A", system: "A", week, v, _upd: upd }, more);
  const u = ctx.WeekActual.union([row("2027-01-07", { a: 10, b: 10 }, "2027-01-07 10:00:00", { base: true })], [row("2027-01-07", { a: 20 }, "2027-01-08 10:00:00", { confirmAt: "2027-01-08 11:00:00", confirmBy: "pl" }), row("2027-01-14", { b: 30 }, "2027-01-14 10:00:00")]);
  eq("weekly actuals of two files: one row a week, each Task from the later save, marks of both kept", u.map(r => [r.week, r.v.a, r.v.b, r.confirmBy, !!r.base]), [["2027-01-07", 20, 10, "pl", true], ["2027-01-14", undefined, 30, undefined, false]]);
  eq("weekly actuals: a week after the last entry keeps the last value, a week before the record is 0", ["2026-12-31", "2027-01-07", "2027-01-28"].map(w => ctx.WeekActual.at(ctx.WeekActual.index(u), ["b"], w)), [0, 10, 30]);
}

// ---- 점검에서 고친 계산 ----
{
  const ctx = load(), E = ctx.WBSEngine, rows = [{ id: "1", level: 1, system: "A" }, { id: "1.1", level: 2, system: "A" }, { id: "1.1.1", level: 3, system: "A", aProg: 100, aStart: "2027-01-01", aEnd: "2027-01-05", pStart: "2027-01-01", pEnd: "2027-01-05", weightScore: 1 },
    { id: "1.1.2", level: 3, system: "A", aProg: 0, pStart: "2027-01-01", pEnd: "2027-01-05", weightScore: 0 }];
  ctx.projectConfig.wbsWeightMode = "AUTO_SCORE"; E.markLeafNodes(rows); E.rollup(rows);
  eq("rollup: a parent gets its finish date only when every Task is finished, whatever the weights (a Task with weight 0 too)", [rows[1].aProg, rows[1].aEnd], [100, ""]);
  Object.assign(rows[3], { aProg: 100, aStart: "2027-01-02", aEnd: "2027-01-08" }); E.rollup(rows);
  eq("rollup: ... and the latest finish counts, weight 0 or not", rows[1].aEnd, "2027-01-08");
  // 계획 일정이 없는 Task 는 없는 Task (진척 · 가중치 · 일자 · 건수), 일정이 하나도 없는 단계는 몫을 가진 채 0%, 가중치 0 이면 빠짐
  const np = w3 => [{ id: "1", level: 1 }, { id: "1.1", level: 2, weight: 50 }, { id: "1.1.1", level: 3, pStart: "2027-01-01", pEnd: "2027-01-05", aProg: 100, aStart: "2027-01-01", aEnd: "2027-01-05" },
    { id: "1.1.2", level: 3, pStart: "2027-01-01", pEnd: "", aProg: 40, aStart: "2026-12-01" }, { id: "1.2", level: 2, weight: w3 }, { id: "1.2.1", level: 3, aProg: 100 }].map(t => Object.assign({ system: "A" }, t));
  const nrun = w3 => { const d = np(w3); E.markLeafNodes(d); E.calculatePlanProgress(d, "2027-02-01"); E.rollup(d); return d; }, n1 = nrun(50), n2 = nrun(0);
  eq("no planned dates: the Task does not count (progress, dates, number of Tasks, days)", [n1[1].pProg, n1[1].aProg, n1[1].aStart, n1[1].aEnd, n1[3]._effDays, ctx.Metrics.taskStats(n1.filter(t => t.isLeaf), "2027-02-01").total, E.getTaskStatus(n1[3], "2027-02-01").code], [100, 100, "2027-01-01", "2027-01-05", 0, 1, "none"]);
  eq("no planned dates in a phase: it keeps its share at 0%; with weight 0 it is left out", [[n1[0].pProg, n1[0].aProg], [n2[0].pProg, n2[0].aProg]], [[50, 50], [100, 100]]);
  eq("noPlan: a Task without dates, and a phase without any schedule unless its weight is 0", [n1, n2].map(d => d.filter(t => E.noPlan(t)).map(t => t.id)), [["1.1.2", "1.2", "1.2.1"], ["1.1.2", "1.2.1"]]);
  const l2 = [{ id: "1", level: 1 }, { id: "1.1", level: 2, weight: 60, pStart: "2027-01-01", pEnd: "2027-01-10", aProg: 50, aStart: "2027-01-01" }, { id: "1.2", level: 2, weight: 40, pStart: "2027-01-11", pEnd: "2027-01-20" }].map(t => Object.assign({ system: "A" }, t));
  E.markLeafNodes(l2); E.calculatePlanProgress(l2, "2027-01-10"); E.rollup(l2);
  eq("a WBS of subsystem and phases only works: progress by phase weight, dates", [l2[0].pProg, l2[0].aProg, l2[0].pStart, l2[0].pEnd], [60, 30, "2027-01-01", "2027-01-20"]);
  eq("taskDoneDay: 100% without a finish date is blank, not the planned end", ctx.Metrics.taskDoneDay({ aProg: 100, pEnd: "2027-01-05" }), "");
  eq("progressOf: the rate always comes from the plan and actual shown", E.progressOf("50.0%", "45.0%").rate, 90);
  eq("staffing: no plan up to the month = no rate, not 0%", [ctx.Metrics.staffSums([{ plan: { "2027-05": 1 }, actual: {} }], "2027-01").rate, ctx.Metrics.rateText(null)], [null, "-"]);
}

// ---- 행 단위 규칙 (RowRules — 서버 permission.row_filter · apply_patch 와 같은 규칙) ----
{
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "static/js/core/permissions.js"), "utf8"), ctx);
  const R = ctx.RowRules;
  const me = { empNo: "m1", name: "김멤버" };
  const wbs = [{ id: "1", level: 1, owner: "" }, { id: "1.1", level: 2, owner: "김멤버" }, { id: "1.1.1", level: 3, owner: "", aProg: 0, pEnd: "2027-01-01" }, { id: "1.2", level: 2, owner: "이리더" }, { id: "1.2.1", level: 3, owner: "", aProg: 0 }];
  eq("owner: empty → nearest parent's owner", [R.ownerOf(wbs[2], wbs), R.ownerOf(wbs[4], wbs), R.ownerOf(wbs[0], wbs)], ["김멤버", "이리더", ""]);
  const cur = JSON.parse(JSON.stringify(wbs));
  cur[2].aProg = 30; cur[2].aStart = "2026-12-01"; cur[2].pEnd = "2027-02-01"; cur[4].aProg = 50;
  const items = R.patch("wbsData", me, cur, wbs);
  eq("patch: only actual fields of my own Task (plan change and others' Task dropped)", items, [{ id: "1.1.1", set: { aStart: "2026-12-01", aProg: 30 }, was: { aStart: null, aProg: 0 } }]);
  const dv = [{ id: 1, system: "A", fileKey: "" }, { id: 2, system: "A", fileKey: "F1" }];
  eq("patch: a member may set the attachment key of a deliverable once, never replace it", R.patch("deliverablesData", me, dv.map(d => Object.assign({}, d, { fileKey: "F9" })), dv).map(x => [x.id, x.set.fileKey]), [["1", "F9"]]);
  eq("applyPatch: sets only patched fields", R.applyPatch(wbs, items).map(r => [r.id, r.aProg || 0, r.pEnd || ""]).slice(2, 3), [["1.1.1", 30, "2027-01-01"]]);
  eq("field-only roles: MEMBER on WBS / req, not LEAD", [R.fieldOnly("wbsData", "MEMBER"), R.fieldOnly("reqMasterData", "MEMBER"), R.fieldOnly("wbsData", "LEAD"), R.fieldOnly("vocData", "MEMBER")], [true, true, false, false]);
  const v = [{ id: "V1", regBy: "m1", title: "a" }, { id: "V2", regBy: "x", title: "b" }];
  eq("deleteOwn: member edits anyone's VOC, deletes only own", [R.check("vocData", "MEMBER", me, [v[1]], v), R.check("vocData", "MEMBER", me, [v[0]], v), R.check("vocData", "MEMBER", me, [v[0], Object.assign({}, v[1], { title: "c" })], v)], ["", "delete", ""]);
  eq("createOwn: viewer adds VOC, edits only own", [R.check("vocData", "VIEWER", me, v.concat([{ id: "V3" }]), v), R.check("vocData", "VIEWER", me, [v[0], Object.assign({}, v[1], { title: "c" })], v)], ["", "edit"]);
  const m = { id: "M1", host: "박주관", title: "t", actionItems: [{ id: "A1", owner: "김멤버", status: "진행" }, { id: "A2", owner: "남", status: "진행" }] };
  const own = JSON.parse(JSON.stringify(m)); own.actionItems[0].status = "완료";
  const other = JSON.parse(JSON.stringify(m)); other.actionItems[1].status = "완료";
  const title = JSON.parse(JSON.stringify(m)); title.title = "x";
  eq("editOwn meetings: others' meeting → only my Action Item; own (host) meeting → anything",
    [R.check("meetingsData", "MEMBER", me, own, m), R.check("meetingsData", "MEMBER", me, other, m), R.check("meetingsData", "MEMBER", me, title, m), R.check("meetingsData", "MEMBER", { empNo: "h", name: "박주관" }, title, m)], ["", "edit", "edit", ""]);
  const post = { id: "P1", authorEmpNo: "x", title: "t", replies: [] };
  eq("editOwn posts: others may reply only", [R.check("communicationsData", "MEMBER", me, Object.assign({}, post, { replies: [{ t: 1 }] }), post), R.check("communicationsData", "MEMBER", me, Object.assign({}, post, { title: "y" }), post), R.check("communicationsData", "MEMBER", me, null, post)], ["", "edit", "delete"]);
}

// ---- 행 단위 자동 합치기 (RowMerge — 다른 사람이 먼저 저장한 서브시스템) ----
{
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "static/js/core/row-merge.js"), "utf8"), ctx);
  const RM = ctx.RowMerge;
  const C = o => JSON.parse(JSON.stringify(o));
  {
    const v = [{ _uid: "a", id: "V1", status: "진행", note: "" }], put = o => [Object.assign({}, v[0], o)];
    eq("merge: another person's status is kept in lists where people set it (only WBS calculates it); both changed it = clash",
      [RM.merge("vocData", v, put({ note: "메모" }), put({ status: "완료" })).rows[0].status, RM.merge("vocData", v, put({ status: "보류" }), put({ status: "완료" })).clashes.length, RM.merge("vocData", v, [], put({ status: "완료" })).clashes.length], ["완료", 1, 1]);
    // 회의 한 건: 칸마다 · Action Item 마다 합치고, 같은 칸을 둘 다 고친 것만 충돌
    const mt = { id: "M1", title: "회의", location: "A", updatedAt: "1", agendas: [{ id: "G1", discussion: "" }, { id: "G2", discussion: "" }], actionItems: [{ _uid: "a", id: "A1", status: "진행", owner: "kim" }] };
    const mk = f => { const x = C(mt); f(x); return x; };
    const mine = mk(x => { x.location = "B"; x.updatedAt = "3"; x.agendas[0].discussion = "내 논의"; x.actionItems.push({ _uid: "n1", id: "A2", status: "진행" }); });
    const their = mk(x => { x.title = "주간회의"; x.updatedAt = "2"; x.agendas[1].discussion = "남의 논의"; x.actionItems[0].status = "완료"; x.actionItems.push({ _uid: "n2", id: "A2", status: "진행" }); });
    const mg = RM.mergeRow("meetingsData", mt, mine, their);
    eq("one meeting edited by two people is merged field by field, agenda by agenda, action item by action item",
      [mg.clashes, mg.row.title, mg.row.location, mg.row.updatedAt, mg.row.agendas.map(g => g.discussion), mg.row.actionItems.map(a => a._uid + ":" + a.status).sort()],
      [[], "주간회의", "B", "3", ["내 논의", "남의 논의"], ["a:완료", "n1:진행", "n2:진행"]]);
    eq("the same field changed by both, or the same action item, still asks",
      [RM.mergeRow("meetingsData", mt, mk(x => { x.title = "가"; }), mk(x => { x.title = "나"; })).clashes, RM.mergeRow("meetingsData", mt, mk(x => { x.actionItems[0].status = "보류"; }), mk(x => { x.actionItems[0].status = "완료"; })).clashes, RM.mergeRow("meetingsData", mt, mk(x => { x.actionItems = []; }), mk(x => { x.actionItems[0].status = "완료"; })).clashes],
      [["M1:title"], ["M1:actionItems"], ["M1:actionItems"]]);
    eq("same value written in another key order is the same", [RM.same({ a: 1, b: { x: 1, y: 2 } }, { b: { y: 2, x: 1 }, a: 1 }), RM.same({ a: 1 }, { a: 2 }), RM.same([1, 2], [2, 1])], [true, false, false]);
  }
  const base = [{ _uid: "a", id: "1", level: 1, isLeaf: false, name: "P", aProg: 10 }, { _uid: "b", id: "1.1", level: 2, isLeaf: true, name: "T1", aProg: 0, pEnd: "2027-01-10" },
    { _uid: "c", id: "1.2", level: 2, isLeaf: true, name: "T2", aProg: 0, pEnd: "2027-01-20" }];
  // PL(나): T2 계획 바꾸고 새 Task 추가, 상위 진척은 다시 계산됨 / 멤버(서버): T1 실적
  const mine = C(base); mine[2].pEnd = "2027-01-25"; mine[0].aProg = 33; mine.push({ _uid: "d", id: "1.3", level: 2, isLeaf: true, name: "T3", aProg: 0 });
  const server = C(base); server[1].aProg = 60; server[1].aBy = "멤버"; server[0].aProg = 20;
  const r = RM.merge("wbsData", base, mine, server);
  eq("merge: PL's plan + new Task kept, member's actual (and who) taken, parent rollup not a clash",
    [r.clashes, r.rows.map(x => [x._uid, x.aProg, x.pEnd || ""]), r.rows[1].aBy], [[], [["a", 33, ""], ["b", 60, "2027-01-10"], ["c", 0, "2027-01-25"], ["d", 0, ""]], "멤버"]);
  const both = C(base); both[1].aProg = 30;
  eq("merge: same cell changed differently on both sides → clash", RM.merge("wbsData", base, both, server).clashes, ["1.1:aProg"]);
  // 번호가 바뀌어도 고유 키로 같은 행 · 남이 더한 행은 서버 순서대로 · 남이 지운 행(내가 안 고침)은 지움
  const s2 = C(base); s2.splice(1, 0, { _uid: "x", id: "1.1", level: 2, isLeaf: true, name: "new" }); s2[2].id = "1.2"; s2[3].id = "1.3"; s2.splice(3, 1);
  const r2 = RM.merge("wbsData", base, C(base), s2);
  eq("merge: others' insert placed by server order, renumbered rows matched by key, others' delete applied", [r2.clashes, r2.rows.map(x => x._uid)], [[], ["a", "x", "b"]]);
  const m3 = C(base); m3[2].name = "T2-edit";
  eq("merge: I edited a row others deleted → clash", RM.merge("wbsData", base, m3, s2).clashes, ["1.2"]);
}

// ---- 변경 이력 (ChangeHistory) — 주간보고 스냅샷은 목록 대신 시각만, 그 시각의 목록을 이력 + 지금 자료로 다시 만듦 ----
{
  const ctx = load({});
  vm.runInContext(JS("common/util/text-util.js") + JS("core/datasets.js") + ";" + JS("core/history.js") + ";this.ChangeHistory = ChangeHistory;", ctx, { filename: "history.js" });
  const H = ctx.ChangeHistory;
  ctx.historyData = [];
  const T1 = "2027-03-01 10:00:00", T2 = "2027-03-08 10:00:00";
  const v1 = { _uid: "a", id: "VOC-1", system: "S", status: "진행", _upd: "x" }, v2 = { _uid: "b", id: "VOC-2", system: "S", status: "진행전" };
  // T1 저장: VOC-1 상태 완료, VOC-2 지움, VOC-3 새로
  const now1 = [Object.assign({}, v1, { status: "완료", _upd: "y" }), { _uid: "c", id: "VOC-3", system: "S", status: "진행전" }];
  const e1 = H.changes("vocData", [v1, v2], now1, T1, "pm");
  eq("ChangeHistory.changes: changed · deleted rows keep the old value, new row marked absent before", e1.map(e => [e.u, e.until, e.row && e.row.status]).sort(), [["a", T1, "진행"], ["b", T1, "진행전"], ["c", T1, null]]);
  eq("ChangeHistory.changes: a row saved without _uid and opened with _uid is the same row (matched by ID, auto fields ignored)",
    H.changes("vocData", [{ id: "VOC-9", system: "S", status: "진행" }], [{ _uid: "z", id: "VOC-9", system: "S", status: "진행" }], T1, "pm").length, 0);
  eq("ChangeHistory.changes: stamp-only change (_upd) is not a change", H.changes("vocData", [v1], [Object.assign({}, v1, { _upd: "z" })], T1, "pm").length, 0);
  ctx.historyData = e1;
  const at = t => H.rowsAt("vocData", t, now1).map(r => r.id + ":" + r.status).sort();
  eq("ChangeHistory.rowsAt: before the change = old rows (deleted one back, new one absent)", at("2027-02-01 00:00:00"), ["VOC-1:진행", "VOC-2:진행전"]);
  eq("ChangeHistory.rowsAt: after the change = current rows", at(T2), ["VOC-1:완료", "VOC-3:진행전"]);
  eq("ChangeHistory.after: next second", [H.after("2027-03-01 23:59:59"), H.after("x")], ["2027-03-02 00:00:00", "x~"]);
}

// ---- Metrics ----
{
  const { Metrics: M } = load();
  eq("achievement level: default 90 / 80", [90, 89.9, 80, 79.9].map(v => M.rateLevel(v, M.rateRule(null))), ["ok", "warn", "warn", "bad"]);
  eq("achievement level: project limits; reversed or empty limits fall back to the default", [M.rateRule({ rateRule: { ok: 95, warn: 85 } }), M.rateRule({ rateRule: { ok: 70, warn: 80 } }), M.rateRule({ rateRule: {} })],
    [{ ok: 95, warn: 85 }, { ok: 90, warn: 80 }, { ok: 90, warn: 80 }]);
  const am = t => M.actualMissing(Object.assign({ isLeaf: true, pStart: "2027-03-01", pEnd: "2027-03-31" }, t), "2027-03-08", "2027-03-10");
  eq("actualMissing: started & open; aAt before week start or (no aAt) actual 0; not future / done / without a schedule",
    [am({ aProg: 0 }), am({ aProg: 30 }), am({ aProg: 30, aAt: "2027-03-05 10:00" }), am({ aProg: 30, aAt: "2027-03-09 10:00" }), am({ pStart: "2027-03-11" }), am({ aProg: 100 }), am({ pEnd: "" })],
    [true, false, true, false, false, false, false]);
  eq("achv: actual / plan", M.achv(40, 30), 75);
  eq("achv: plan 0 -> none, shown as a dash and not judged late", [M.achv(0, 0), M.achv(0, 5), M.rateText(M.achv(0, 5)), M.rateLevel(M.achv(0, 5)), M.rateText(87.9), M.rateText(0)], [null, null, "-", "ok", "87.9%", "0.0%"]);
  eq("achv of a saved report: always from its plan and actual, a dash when its plan was 0", (E => [E.progressOf("0.0%", "0.0%").rate, E.progressOf("49.0%", "45.0%").rate, E.progressOf(50, 45).rate])(load().WBSEngine), [null, 91.8, 90]);
  eq("achv: 1 decimal", M.achv(3, 1, 1), 33.3);
  eq("achv: strings", M.achv("50", "45"), 90);
  eq("pct: total 0 -> 0", M.pct(3, 0), 0);
  eq("pct: one decimal, text always shows it (0.0% · 100.0%), nothing to count is -", [M.pct(1, 3), M.pctText(1, 3), M.pctText(0, 3), M.pctText(3, 3), M.pctText(0, 0), M.f1("45%")], [33.3, "33.3%", "0.0%", "100.0%", "-", "45.0"]);
  // ---- 공통 계산 (한 곳): 건수 · 기한 · 상태 · 날짜 ----
  const cl = [{ status: "완료", dueDate: "2027-01-01" }, { status: "진행", dueDate: "2027-01-31" }, { status: "보류", dueDate: "2027-02-01" }, { status: "대기", dueDate: "" }, { status: "삭제", dueDate: "2027-01-01" }, null], cn = M.countOf(cl), an = M.actionStats(cl, "2027-02-01");
  eq("countOf: deleted rows are not counted; done + in progress + waiting = total", [cn.total, cn.done, cn.prog, cn.wait, cn.hold, cn.ready, cn.open, cn.openList.length, cn.rateText], [4, 1, 1, 2, 1, 1, 3, 3, "25.0%"]);
  eq("isPast: the due day itself is not past; blank is never past", [M.isPast("2027-01-31", "2027-02-01"), M.isPast("2027-02-01", "2027-02-01"), M.isPast("", "2027-02-01")], [true, false, false]);
  eq("actionStats: open and past the due day", [an.total, an.open, an.late], [4, 3, 1]);
  const dl = [["보완완료", "1차", "2027-01-01"], ["작성중", "1차", "2027-01-01"], ["검토요청", "1차", "2027-01-01", "2027-01-05"], ["작성전", "2차", "2027-03-01"], ["작성전", "9차", "2027-01-01"]].map(x => ({ status: x[0], round: x[1], dueDate: x[2], doneDate: x[3] })), dn = M.delivStats(dl, ["1차", "2차"], "2027-02-01");
  eq("delivStats: rounds in use only; late = not handed in and past the due day", [dn.total, dn.done, dn.draft, dn.review, dn.ing, dn.ready, dn.late], [4, 1, 1, 1, 2, 1, 1]);
  eq("taskDueSoon: open and ending within the days, the last day included", [["2027-02-01", 0], ["2027-02-08", 99], ["2027-02-09", 0], ["2027-01-31", 0], ["2027-02-03", 100]].map(x => M.taskDueSoon({ pEnd: x[0], aProg: x[1] }, "2027-02-01", 7)), [true, true, false, false, false]);
  eq("sysStatus: rate level and late Tasks (1 = caution, 3 = late)", [[null, 0], [95, 0], [85, 0], [95, 1], [95, 2], [95, 3], [70, 0]].map(x => M.sysStatus(x[0], x[1], M.RATE_RULE)), ["정상", "정상", "주의", "주의", "주의", "지연", "지연"]);
  eq("weightSum: one decimal, blanks are 0", M.weightSum([{ weight: "33.3" }, { weight: 33.3 }, { weight: 33.4 }, {}]), 100);
  const reqs = [{ status: "완료" }, { status: "진행" }, { status: "삭제" }, { status: "대기" }];
  const r = M.reqStats(reqs);
  eq("reqStats: deleted excluded", [r.total, r.done, r.prog, r.rate], [3, 1, 1, 33.3]);
  const vocs = [{ status: "완료" }, { status: "완료", judge: "개선 요청" }, { status: "보류" }, { status: "" }, { status: "진행", judge: "개선 요청" }, { status: "삭제" }];
  const v = M.vocStats(vocs);
  eq("vocStats: done = 완료, wait = 대기 · 보류 · 빈 값", [v.total, v.done, v.wait, v.prog, v.rate], [5, 2, 2, 1, 40]);
  eq("vocStats: improvement requests and undecided", [v.improve, v.undecided], [2, 3]);
  eq("vocOpen: deleted · done are not open", M.vocOpen(vocs).map(x => x.status), ["보류", "", "진행"]);
  eq("vocLate: past target and not done; 보류 · 완료 never late",
    [M.vocLate({ dueDate: "2026-01-01", status: "진행" }, "2026-02-01"), M.vocLate({ dueDate: "2026-01-01", status: "보류" }, "2026-02-01"), M.vocLate({ dueDate: "2026-01-01", status: "완료" }, "2026-02-01")], [true, false, false]);
  eq("judgeOf: old 구분 values", ["VOC", "버그", "이슈", "결함", "", "Bug"].map(t => M.judgeOf({ judge: t })), ["미판정", "오류", "미판정", "오류", "미판정", "오류"]);
  eq("reqStats: initial / added", [M.reqStats([{ status: "대기" }, { status: "대기", origin: "추가" }, { status: "삭제", origin: "추가" }]).initial, M.reqStats([{ status: "대기", origin: "추가" }]).added], [1, 1]);
}

// ---- VOC 단계 · 결함 ----
{
  const { Metrics: M, WBSEngine: W } = load();
  const P = W.DEFAULT_SDLC_PRESETS;
  eq("stageGuess: waterfall phases", P.SDLC_WATERFALL.phases.map(ph => M.stageGuess(ph)), ["요건분석/설계", "요건분석/설계", "구현/단위테스트", "통합테스트", "안정화"]);
  eq("stageGuess: phase.vocStage wins", M.stageGuess({ name: "개발", vocStage: "통합테스트" }), "통합테스트");
  eq("stageGuess: 단위테스트 is not 통합테스트", M.stageGuess({ name: "구현/단위테스트" }), "구현/단위테스트");
  const ph = [{ name: "분석", pStart: "2026-01-01", pEnd: "2026-02-28" }, { name: "개발", pStart: "2026-03-01", pEnd: "2026-06-30" },
    { name: "통합테스트", pStart: "2026-06-15", pEnd: "2026-08-31" }, { name: "이행", pStart: "2026-09-01", pEnd: "2026-09-30" }];
  eq("vocStageOf: inside / overlap → later phase / outside → nearest / no date",
    [M.vocStageOf("2026-01-10", ph), M.vocStageOf("2026-06-20", ph), M.vocStageOf("2026-12-01", ph), M.vocStageOf("2025-11-01", ph), M.vocStageOf("", ph)],
    ["요건분석/설계", "통합테스트", "안정화", "요건분석/설계", ""]);
  const dv = [
    { stage: "통합테스트", judge: "결함", severity: "치명", status: "진행", regDate: "2026-07-01" },
    { stage: "통합테스트", judge: "결함", severity: "보통", status: "완료", regDate: "2026-07-01", doneDate: "2026-07-03" },
    { stage: "통합테스트", judge: "결함", status: "완료", regDate: "2026-07-02" },
    { stage: "통합테스트", judge: "미판정", status: "대기", regDate: "2026-07-02" },
    { stage: "안정화", judge: "결함", status: "진행", regDate: "2026-07-02" },
    { stage: "통합테스트", judge: "결함", status: "삭제", regDate: "2026-07-02" }];
  const df = M.defectStats(dv, "2026-07-04");
  // VOC 는 판정이 오류여도 결함 현황에 넣지 않음 (결함 = 테스트 결함 목록만)
  eq("defectStats: VOC rows never count as defects (오류 stays in VOC)", [df.total, df.open], [0, 0]);
  // 결함 목록(defectData) 의 행: judge · testStage · regDate 로 집계 (삭제 제외, 미판정 미결 = 판정 대기)
  const rows = [{ judge: "결함(심각)", testStage: "통합테스트", status: "진행", regDate: "2026-07-01" }, { judge: "미판정", testStage: "단위테스트", status: "진행전", regDate: "2026-07-02" },
    { judge: "결함(일반)", testStage: "통합테스트", status: "완료", regDate: "2026-07-01", doneDate: "2026-07-03" }, { judge: "결함(일반)", status: "삭제", regDate: "2026-07-01" },
    { judge: "결함(일반)", status: "진행", regDate: "2026-07-09" }];
  const dr = M.defectStats(rows, "2026-07-04");
  eq("defectStats: defect list rows (judge · regDate), deleted and later ones out", [dr.total, dr.open, dr.closed, dr.severeOpen, dr.undecided, dr.series.length], [3, 2, 1, 1, 1, 4]);
  eq("hasTestStage: defect list rows count (no isDefect flag needed), deleted and later ones out", [M.hasTestStage(rows.slice(0, 1), "2026-07-04"), M.hasTestStage(rows.slice(3), "2026-07-04")], [true, false]);
  eq("defectStats: daily burn-down", dr.series.map(x => [x.opened, x.closed, x.remain]), [[2, 0, 2], [3, 0, 3], [3, 1, 2], [3, 1, 2]]);
  eq("hasTestStage: only defect list rows", [M.hasTestStage(dv), M.hasTestStage(rows)], [false, true]);
  const vs = M.vocStats(dv);
  eq("vocStats.byStage (판정 결함 → 오류)", [vs.byStage["통합테스트"].total, vs.byStage["통합테스트"]["오류"], vs.byStage["안정화"]["오류"]], [4, 3, 1]);
  const ds = [{ round: "1차", status: "보완완료" }, { round: "1차", status: "작성중" }, { round: "3차", status: "보완완료" }];
  const d = M.delivStats(ds, ["1차", "2차"]);
  eq("delivStats: active rounds only", [d.total, d.done, d.ing, d.rate], [2, 1, 1, 50]);
}

// ---- WBSEngine: 가중치 합산 · 서브시스템 가중치 ----
{
  const subs = [{ name: "A", weight: 60 }, { name: "B", weight: 40 }];
  const { WBSEngine: E } = load({ subsystemsMeta: subs });
  const roots = [
    { id: "A-1", system: "A", level: 1, weight: 1, pProg: 100, aProg: 50 },
    { id: "B-1", system: "B", level: 1, weight: 1, pProg: 50, aProg: 50 }
  ];
  eq("sysWeight", [E.sysWeight("A"), E.sysWeight("B"), E.sysWeight("X")], [60, 40, 0]);
  eq("weightedProgress = subsystem progress x subsystem weight", E.weightedProgress(roots), { plan: 80, actual: 50, rate: 62.5, gap: -30, raw: { p: 80, a: 50 } });
  eq("mixProgress: a subsystem that has not started still counts in the group", (v => [v.plan, v.actual])(E.mixProgress([{ sys: "A", raw: { p: 50, a: 40 } }, { sys: "B", raw: { p: 0, a: 0 } }])), [30, 24]);
  subs[0].weight = 0; subs[1].weight = 0;
  eq("weightedProgress: all weights 0 -> equal share", E.weightedProgress(roots), { plan: 75, actual: 50, rate: 66.7, gap: -25, raw: { p: 75, a: 50 } });
}

// ---- WBSEngine: 단계(L1 · L2) 가중치 점검 · 유형 단계 가중치로 다시 정하기 ----
{
  const { WBSEngine: E } = load({});
  const rows = (ws, sys = "A") => [{ system: sys, level: 1, name: "root", weight: 100 }].concat(ws.map((w, i) => ({ system: sys, level: 2, name: "p" + i, weight: w })));
  const kinds = (data, ph) => { const m = E.phaseWeightIssues(data, ph); return data.map(t => (m.get(t) || []).map(x => x.k + (x.n ? x.n : "") + (x.m ? "/" + x.m : "")).join(",")); };
  eq("phaseWeightIssues: a 0 phase is a phase the subsystem does not do — nothing to warn about", kinds(rows([1, 0, 1, 1])), ["", "", "", "", ""]);
  eq("phaseWeightIssues: all 0 -> equal shares", kinds(rows([0, 0])), ["", "allZero", "allZero"]);
  eq("phaseWeightIssues: one phase far bigger than the others", kinds(rows([60, 1, 1, 1])), ["", "big60", "", "", ""]);
  eq("phaseWeightIssues: blank weight = 1, type weights are fine", [kinds(rows(["", "", ""])), kinds(rows([20, 40, 25, 15]))].map(x => x.join("")), ["", ""]);
  eq("phaseWeightIssues: phase count differs from the type", kinds(rows([1, 1]), () => [{}, {}, {}, {}])[0], "count2/4");
  eq("phaseWeightIssues: each subsystem is its own group", kinds(rows([1, 1]).concat(rows([0, 0], "B"))), ["", "", "", "", "allZero", "allZero"]);
  const ph = [{ name: "요구사항정의", weight: 20, keywords: ["요구사항", "정의"] }, { name: "과제요구사항 개발", weight: 40, keywords: ["개발"] }, { name: "이행/안정화", weight: 15, keywords: ["이행"] }];
  eq("phaseTypeWeights: same name first, then keyword; unknown = average of found",
    E.phaseTypeWeights([{ name: "과제요구사항 개발" }, { name: "요구사항정의" }, { name: "이행 준비" }, { name: "기타" }], ph), [40, 20, 15, 25]);
  eq("phaseTypeWeights: nothing found or no weight in the type -> null", [E.phaseTypeWeights([{ name: "x" }, { name: "y" }], ph), E.phaseTypeWeights([{ name: "a" }], [{ name: "a" }])], [null, null]);
  eq("phaseTypeWeights: a phase set to 0 in the type stays 0", E.phaseTypeWeights([{ name: "요구사항정의" }, { name: "보증" }], ph.concat({ name: "보증", weight: 0 })), [20, 0]);
  const gap = (gs, ws) => [...E.phaseWeightGap(gs.map(g => g.map(w => ({ weight: w }))), ws).values()];
  eq("phaseWeightGap: same ratio is no gap (sum 100, 50 or two L1), a changed type is", [gap([[20, 40, 25, 15]], [20, 40, 25, 15]), gap([[10, 20, 12.5, 7.5]], [20, 40, 25, 15]), gap([[20, 40], [25, 15]], [20, 40, 25, 15]), gap([[1, 1]], [30, 70]), gap([[1, 1]], null)], [[], [], [], [30, 70], []]);
  const d = rows([1, 1, 1]); d[1].name = "요구사항정의"; d[2].name = "과제요구사항 개발"; d[3].name = "이행 준비";
  eq("phaseWeightIssues: differs from the type weight", kinds(d, () => ph), ["", "type", "type", "type"]);
  E.phasesOfSystem = () => ph;
  eq("phaseWeightPlan: shows the rows and values that would change without changing them", [E.phaseWeightPlan(d, "A").map(x => [x.now, x.want]), d.map(t => t.weight)], [[[1, 20], [1, 40], [1, 15]], [100, 1, 1, 1]]);
  eq("applyPhaseWeights: takes the type weights, the second time nothing changes", [E.applyPhaseWeights(d, "A"), d.map(t => t.weight), E.applyPhaseWeights(d, "A"), kinds(d, () => ph)], [3, [100, 20, 40, 15], 0, ["", "", "", ""]]);
}

// ---- 상태 판정 한 곳 (Metrics.isDone · isDel · isProg · isHold · isReady — 행이나 값) ----
{
  const { Metrics: M } = load();
  eq("status predicates take a row or a value; 「대기」 is the old name of 진행전", [M.isDone({ status: "완료" }), M.isDone("완료"), M.isDel({ status: "삭제" }), M.isProg("진행"), M.isHold({ status: "보류" }), M.isReady("대기"), M.isReady({ status: "진행전" }), M.isDone(null), M.isDone({ status: "보완완료" })],
    [true, true, true, true, true, true, true, false, false]);
}

// ---- 사람이 쓴 숫자 읽기 (NumUtil · WbsCols.level): 글자를 떼어 다른 숫자로 만들지 않음 ----
{
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(JS("common/util/num-util.js") + ";this.N = NumUtil;" + /  level\(v\) \{[^\n]*/.exec(JS("modules/wbs/wbs-cols.js"))[0].replace(/^ *level/, "this.L = function") .replace(/,$/, ";"), ctx);
  eq("NumUtil.parse: numbers, %, thousands, decimal comma", ["50", "50%", " 50.5 % ", "1,234.5", "0,5", "3점", "-2", ".5", 0, "1e2"].map(v => ctx.N.parse(v)), [50, 50, 50.5, 1234.5, 0.5, 3, -2, 0.5, 0, 100]);
  eq("NumUtil.parse: blank → '', unreadable → null (the current value stays)", ["", null, "-", "30 / 40", "10-20", "1.2.3", "약 50", "미정", "1,23,4"].map(v => ctx.N.parse(v)), ["", "", "", null, null, null, null, null, null]);
  eq("NumUtil.or: fallback for blank and unreadable, 0 stays 0", [ctx.N.or("", 7), ctx.N.or("10-20", 7), ctx.N.or("0", 7)], [7, 7, 0]);
  eq("WbsCols.level: 3 · L3 · 레벨 3 · 3.0; not 1.5 or 10-20", ["3", "L3", "레벨 3", "3.0", 9, "1.5", "10-20", ""].map(v => ctx.L(v)), [3, 3, 3, 3, 5, 0, 0, 0]);
  const EX = { console, window: {} }; vm.createContext(EX);
  const src = JS("modules/dataio/excel-format.js"), at = src.indexOf("  _percentStyles(xml) {");
  vm.runInContext("this.F = {" + src.slice(at, src.indexOf("\n  },", at) + 4) + ", _unescapeXml: s => s.replace(/&quot;/g, '\"') };", EX);
  eq("xlsx percent formats: built-in 9 · 10 and custom ones; a % in quotes is only text",
    [...EX.F._percentStyles('<numFmts><numFmt numFmtId="170" formatCode="0.0%"/><numFmt numFmtId="171" formatCode="0&quot;%&quot;"/></numFmts><cellStyleXfs><xf numFmtId="9"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="9"/><xf numFmtId="170"/><xf numFmtId="171"/></cellXfs>')], ["1", "2"]);
}

// ---- 기록 시각: 한 형식 "YYYY-MM-DD HH:MM:SS"(프로젝트 시간대), 예전 ISO 도 같은 형식으로 읽어 비교 (DayUtil.norm) ----
{
  const ctx = { window: {}, console, APP_CONFIG: { timezone: "+09:00" } }; vm.createContext(ctx);
  vm.runInContext(JS("common/util/day-util.js") + ";this.D = DayUtil;", ctx);
  const D = ctx.D;
  eq("DayUtil.norm: ISO (UTC) → project time, short forms padded, order kept", [D.norm("2026-12-23T01:02:03Z"), D.norm("2026-12-23 10:05"), D.norm(""), D.norm("2026-12-23T01:02:03Z") < D.norm("2026-12-23 10:05"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(D.stamp())],
    ["2026-12-23 10:02:03", "2026-12-23 10:05:00", "", true, true]);
}

// ---- 단계 매핑: L2 이름은 자유, 연결은 phaseKey (추천 · 채우기 · 1:1 · 유형 추천) ----
{
  const ph = [{ key: "p1", name: "분석", keywords: ["분석", "요구"] }, { key: "p2", name: "설계", keywords: ["설계"] }, { key: "p3", name: "구현", keywords: ["구현", "개발"] }];
  const { WBSEngine: E } = load({ subsystemsMeta: [{ name: "A", type: "SDLC", sdlcCode: "T3" }], projectConfig: { customSdlcTypes: [{ code: "T3", name: "3단계", phases: ph }], activeSdlcCodes: ["T3"] } });
  const rows = [{ id: "1", level: 1, system: "A", name: "A" }, { id: "1.1", level: 2, system: "A", name: "A시스템 요구사항 분석" }, { id: "1.2", level: 2, system: "A", name: "화면 · DB 설계" }, { id: "1.3", level: 2, system: "A", name: "단위 작업" }, { id: "1.3.1", level: 3, system: "A", name: "x" }];
  eq("suggestPhaseMap: name/keyword first, by order only when asked", [E.suggestPhaseMap(rows.slice(1, 4), ph, false), E.suggestPhaseMap(rows.slice(1, 4), ph, true)], [["p1", "p2", ""], ["p1", "p2", "p3"]]);
  const n = E.fillPhaseKeys(rows);
  eq("fillPhaseKeys: only confident links, state shows the gap", [n, rows[1].phaseKey, rows[2].phaseKey, rows[3].phaseKey || "", E.phaseMapState("A", rows).ok, E.phaseMapState("A", rows).missing.map(p => p.key)], [2, "p1", "p2", "", false, ["p3"]]);
  rows[3].phaseKey = "구현"; rows[1].name = "아무 이름";   // 엑셀에서 온 단계 이름 · 이름을 바꿔도 연결 유지
  E.fillPhaseKeys(rows);
  eq("phase name from Excel becomes the key; renaming the L2 keeps the link; a L3 Task follows its L2", [rows[3].phaseKey, E.matchTaskToPhase(rows[1], ph[0], rows), E.matchTaskToPhase(rows[4], ph[2], rows), E.matchTaskToPhase(rows[4], ph[0], rows), E.phaseMapState("A", rows).ok], ["p3", true, true, false, true]);
  eq("typesFitting: same phase count only, best name match first", E.typesFitting(rows.slice(1, 4), [{ code: "X", phases: ph.slice(0, 2) }, { code: "Y", phases: [{ name: "가" }, { name: "나" }, { name: "다" }] }, { code: "Z", phases: ph }]).map(t => t.code), ["Z", "Y"]);
  // 산출물 단계: 이름이 단계 하나와 맞으면 연결 → 표준 이름으로, 단계 이름이 바뀌어도 연결로 따라감, 맞지 않으면 글자 그대로
  const dv = [{ system: "A", phase: "설계" }, { system: "A", phase: "상세설계 단계" }, { system: "A", phase: "모르는 단계" }];
  E.fillDelivPhases(dv);
  const linked = [dv[0].phaseKey, dv[1].phaseKey, dv[1].phase, dv[2].phaseKey || "", dv[2].phase];
  ph[1].name = "설계 · 상세설계"; E.fillDelivPhases(dv);
  eq("fillDelivPhases: link by name (one match), standard name shown, follows a renamed phase, unknown stays text", [linked, dv[0].phase], [["p2", "p2", "설계", "", "모르는 단계"], "설계 · 상세설계"]);
}

// ---- WBSEngine: 산출물 단계 목록 (기본 + 쓰는 유형의 단계, 한 곳) ----
{
  const { WBSEngine: E } = load({ projectConfig: { reqSdlcPhases: [{ name: "과제개발" }, { name: "요구사항정의단계" }] } });
  const o = E.delivPhaseOptions();
  eq("delivPhaseOptions: defaults first, type phases added once", [o.slice(0, 9).join() === E.DELIV_PHASES.join(), o.includes("과제개발"), o.filter(x => x === "요구사항정의단계").length], [true, true, 1]);
}

// ---- WBSEngine: Task 가중치 점검 (엑셀에서 비율 · 일수를 복사해 온 경우) ----
{
  const { WBSEngine: E } = load();
  const kinds = (ws, days) => {
    const d = [{ id: "S-1", system: "S", level: 1 }, { id: "S-1.1", system: "S", level: 2 }].concat(ws.map((w, i) => ({ id: `S-1.1.${i + 1}`, system: "S", level: 3, isLeaf: true, pStart: "2027-01-04", pEnd: "2027-01-12", weightScore: w, _effDays: days ? days[i] : 7 })));
    const m = E.scoreIssues(d); return d.slice(2).map(t => (m.get(t) || []).map(x => x.k + (x.n || "")).join(""));
  };
  eq("scoreIssues: ordinary weights are fine", [kinds([1, 1, 1.5, 2, 0]), kinds([1, 3, 5]), kinds(["", "", ""])].map(x => x.join("")), ["", "", ""]);
  eq("scoreIssues: children adding up to 100 look like percentages", kinds([30, 50, 20]), ["share", "share", "share"]);
  eq("scoreIssues: the same as the duration", kinds([3, 4, 5], [3, 4, 5]), ["days", "days", "days"]);
  eq("scoreIssues: far bigger than the others", kinds([1, 1, 1, 30]), ["", "", "", "bigScore30"]);
}

// ---- WBSEngine: 하위 가중치로 상위 진척 합산 ----
{
  const { WBSEngine: E } = load();
  const data = [
    { id: "S-1", system: "S", level: 1, name: "L1" },
    { id: "S-1.1", system: "S", level: 2, weight: 30, pStart: "2027-01-01", pEnd: "2027-01-31", pProg: 100, aProg: 100, aEnd: "2027-01-31" },
    { id: "S-1.2", system: "S", level: 2, weight: 70, pStart: "2027-02-01", pEnd: "2027-02-28", pProg: 50, aProg: 20 }
  ];
  E.rollup(data);
  eq("rollup: weighted by child weight", [data[0].pProg, data[0].aProg], [65, 44]);
  eq("rollup: parent dates from children", [data[0].pStart, data[0].pEnd, data[0].aEnd], ["2027-01-01", "2027-02-28", ""]);
  // 상위 일자 = 날짜가 있는 하위만으로, 하나도 없으면 빈칸 (엑셀에 적혀 온 상위 날짜 · 예전 값을 남기지 않음)
  const dates = kids => { const d = [{ id: "S-1", system: "S", level: 1, name: "L1", pStart: "2020-01-01", pEnd: "2020-12-31", aStart: "2020-01-01", aEnd: "2020-12-31" }].concat(kids.map((k, i) => ({ id: `S-1.${i + 1}`, system: "S", level: 2, pStart: k[0], pEnd: k[1], aStart: k[2] || "" }))); E.rollup(d); return [d[0].pStart, d[0].pEnd, d[0].aStart, d[0].aEnd].join("|"); };
  eq("rollup: only children that have a date count; none = blank parent", [dates([["", ""], ["2027-03-02", "2027-03-05", "2027-03-03"]]), dates([["", ""], ["", ""]]), dates([["2027-03-02", ""], ["", "2027-03-09"]])], ["2027-03-02|2027-03-05|2027-03-03|", "|||", "|||"]);
  // 단계(L2) 가중치가 모두 0 (빈 칸을 0 으로 올린 자료) → 상위가 0% 로 굳지 않고 똑같이 나눔
  data[1].weight = 0; data[2].weight = 0;
  E.rollup(data);
  eq("rollup: all phase weights 0 -> equal shares, not 0%", [data[0].pProg, data[0].aProg, data[1]._adjPct > 0], [75, 60, true]);
  data[1].weight = 0; data[2].weight = 70;
  E.rollup(data);
  eq("rollup: one phase weight 0 still means excluded", [data[0].pProg, data[0].aProg], [50, 20]);
}

// ---- WBSEngine: 하위 행 묶음 (descendants) · Leaf 표시 — 행마다 전체를 훑던 방법과 같은 결과 ----
{
  const { WBSEngine: E } = load();
  const ids = ["1", "1.1", "1.1.1", "1.1.2", "1.2", "1.10", "1.10.1", "2", "2.1", "1..2", "1.", "10", "10.1", "2.1"];
  const data = ids.map((id, i) => ({ id, n: i }));
  const brute = data.map(item => data.filter(d => d !== item && d.id.startsWith(item.id + ".")).map(d => d.n));
  const idx = E.descendants(data);
  eq("descendants: same rows in data order as a full scan (1 vs 10, '1..2', trailing dot, duplicate ID)", data.map(item => (idx.get(item.id) || []).map(d => d.n)), brute);
  E.markLeafNodes(data);
  eq("markLeafNodes: leaf = no row under it", data.map(d => d.isLeaf), brute.map(b => !b.length));
}

// ---- WBSEngine: 계획 진척률 (달력 일수) ----
{
  const { WBSEngine: E } = load();
  const t = [{ isLeaf: true, pStart: "2027-01-01", pEnd: "2027-01-11" }, { isLeaf: true, pStart: "2027-02-01", pEnd: "2027-02-10" }, { isLeaf: true, pStart: "2026-12-01", pEnd: "2026-12-10" }, { isLeaf: true }];
  E.calculatePlanProgress(t, "2027-01-06", { basis: "CALENDAR", holidays: [] });
  eq("calculatePlanProgress: mid / before / after / no dates", t.map(x => x.pProg), [54.5, 0, 100, 0]);   // 6일 ÷ 11일
  const week = (a, b, days, basis, holidays) => days.map(d => { const x = [{ isLeaf: true, pStart: a, pEnd: b }]; E.calculatePlanProgress(x, d, { basis, holidays: holidays || [] }); return x[0].pProg; });
  const mf = ["2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"];
  eq("plan: the start day counts as a day — Monday to Friday is 20 · 40 · 60 · 80 · 100 (calendar and business days), one day is 100 on that day",
    [week("2027-01-04", "2027-01-08", mf, "CALENDAR"), week("2027-01-04", "2027-01-08", mf, "BUSINESS"), week("2027-01-04", "2027-01-04", mf.slice(0, 2), "CALENDAR")], [[0, 20, 40, 60, 80, 100, 100], [0, 20, 40, 60, 80, 100, 100], [0, 100]]);
  eq("plan on business days: weekends and holidays add nothing (Thu ~ Tue with Monday off = 3 days)",
    week("2027-01-07", "2027-01-12", ["2027-01-07", "2027-01-08", "2027-01-09", "2027-01-11", "2027-01-12"], "BUSINESS", [{ date: "2027-01-11" }]), [33.3, 66.7, 66.7, 66.7, 100]);
}

// ---- WBSEngine: 선행 Task 경고 ----
{
  const { WBSEngine: E } = load({ projectConfig: { delayGap: 5 } });
  const rep = "2027-03-10";
  const d = [
    { id: "1.1", isLeaf: true, pStart: "2027-03-01", pEnd: "2027-03-05", pProg: 100, aProg: 60 },                       // 지연 (계획 종료 지남)
    { id: "1.2", isLeaf: true, pStart: "2027-03-01", pEnd: "2027-03-20", pProg: 40, aProg: 40 },                         // 정상 진행
    { id: "1.3", isLeaf: true, pStart: "2027-03-01", pEnd: "2027-03-04", pProg: 100, aProg: 100, aEnd: "2027-03-04" },  // 완료
    { id: "2.1", isLeaf: true, pred: "1.1", pStart: "2027-03-15", pEnd: "2027-03-30", pProg: 0, aProg: 0 },               // delayed
    { id: "2.2", isLeaf: true, pred: "1.2", pStart: "2027-03-15", pEnd: "2027-03-30", pProg: 0, aProg: 0 },               // overlap (1.2 ends 3/20)
    { id: "2.3", isLeaf: true, pred: "1.2", pStart: "2027-03-21", pEnd: "2027-03-30", aStart: "2027-03-09", pProg: 0, aProg: 10 }, // started
    { id: "2.4", isLeaf: true, pred: "1.3", pStart: "2027-03-05", pEnd: "2027-03-30", pProg: 10, aProg: 10 },              // no warning
    { id: "2.5", isLeaf: true, pred: "1.1, 1.1;1.2 1.3 9.9", pStart: "2027-03-15", pEnd: "2027-03-30", pProg: 0, aProg: 100 } // done → none
  ];
  const reasons = id => E.predCheck(d.find(t => t.id === id), d, rep).list.map(x => x.id + ":" + (x.missing ? "missing" : x.reasons.join("+")));
  eq("predIds: split, unique, max 3", E.predIds(d[7]), ["1.1", "1.2", "1.3"]);
  eq("predCheck: delayed / overlap / started / ok", [reasons("2.1"), reasons("2.2"), reasons("2.3"), reasons("2.4")],
    [["1.1:delayed"], ["1.2:overlap"], ["1.2:started"], ["1.3:"]]);
  eq("predCheck: a finished Task has no warning; unknown ID is missing", [reasons("2.5"), E.predCheck({ pred: "9.9" }, d, rep).list[0].missing], [["1.1:", "1.2:", "1.3:"], true]);
  // 보는 범위가 담당 서브시스템뿐인 사용자: 다른 서브시스템 요약(WbsRef)으로 번호가 전체 자료와 같게, 선행도 찾음
  {
    const full = [{ id: "", level: 1, system: "PMO", name: "p" }, { id: "", level: 1, system: "MES", name: "m" }, { id: "", level: 2, system: "MES", name: "m1" }, { id: "", level: 1, system: "QMS", name: "q" }, { id: "", level: 2, system: "QMS", name: "q1", pred: "2.1" }];
    const ctx2 = load({ projectConfig: { progressMgmt: true }, subsystemsMeta: [{ name: "MES" }, { name: "QMS" }] });
    ctx2.WbsRef = { rows: [] };
    const E2 = ctx2.WBSEngine;
    E2.sortAndAutoNumber(full);
    const mine = [{ id: "", level: 1, system: "QMS", name: "q" }, { id: "", level: 2, system: "QMS", name: "q1", pred: "2.1" }];
    ctx2.WbsRef.rows = [{ id: "1", level: 1, system: "PMO", _ref: true }, { id: "2", level: 1, system: "MES", _ref: true }, { id: "2.1", level: 2, system: "MES", aProg: 0, pEnd: "2027-01-01", pStart: "2026-12-01", _ref: true }];
    E2.sortAndAutoNumber(mine);
    eq("numbering with only my subsystem + other subsystems' summary rows = same IDs as full data; predecessor found in refs",
      [full.map(t => t.id).join(), mine.map(t => t.id).join(), E2.predCheck(mine[1], mine, "2027-02-01").list[0].missing === undefined],
      ["1,2,2.1,3,3.1", "3,3.1", true]);
    ctx2.wbsData = mine; E2.rollup(mine);
    eq("adjusted weight (whole project = 100%) counts other subsystems' summary rows", mine[0]._adjPct, 33.33);
    // 다른 서브시스템 숫자(_refLite)가 있으면 「프로젝트 전체」 계획을 기준일로 다시 계산 (저장된 오래된 계획% 대신)
    ctx2.projectConfig = { reportDate: "2027-01-11", progressMgmt: true };
    ctx2.WbsRef.rows = [{ id: "1", level: 1, system: "PMO", pProg: 0, aProg: 0, _ref: true }, { id: "1.1", level: 2, system: "PMO", pStart: "2027-01-01", pEnd: "2027-01-21", aProg: 50, _ref: true, _refLite: true },
      { id: "2", level: 1, system: "MES", pProg: 0, aProg: 0, _ref: true }, { id: "2.1", level: 2, system: "MES", pStart: "2026-12-01", pEnd: "2027-01-01", aProg: 100, _ref: true, _refLite: true }];
    mine.forEach(t => { t.pStart = "2027-01-01"; t.pEnd = "2027-01-21"; t.aProg = 0; });
    E2.calculatePlanProgress(mine, "2027-01-11"); E2.rollup(mine);
    const tot = E2.projectTotals();
    eq("projectTotals: other subsystems' plan recomputed at the report date from _refLite rows", [tot.plan, tot.actual], [68.3, 50]);
  }
  // 관계 종류 · 여유일 (T5): FS 기본 · SS · FF, "1.2SS+3" 표기, 「의도한 겹침」(predOk)은 겹침 경고만 끔
  {
    eq("parsePred / predText", [E.parsePred("1.2SS+3"), E.parsePred("1.2"), E.parsePred("2.1ff-2"), E.predText({ id: "1.2", type: "FS", lag: 0 }), E.predText({ id: "1.2", type: "SS", lag: 3 }), E.predText({ id: "3", type: "FF", lag: -2 })],
      [{ id: "1.2", type: "SS", lag: 3 }, { id: "1.2", type: "FS", lag: 0 }, { id: "2.1", type: "FF", lag: -2 }, "1.2", "1.2SS+3", "3FF-2"]);
    const P = { id: "9", pStart: "2027-01-01", pEnd: "2027-01-10", aProg: 50, isLeaf: true };
    const ov = (pred, t) => E.predCheck(Object.assign({ id: "8", isLeaf: true, aProg: 0, pred }, t), [P], "2026-12-31").list[0].reasons.indexOf("overlap") !== -1;
    eq("overlap by relation: FS (start ≤ end) · FS-3 · SS+2 · FF",
      [ov("9", { pStart: "2027-01-10" }), ov("9FS-3", { pStart: "2027-01-08" }), ov("9FS-3", { pStart: "2027-01-07" }), ov("9SS+2", { pStart: "2027-01-02" }), ov("9SS+2", { pStart: "2027-01-03" }),
        ov("9FF", { pStart: "2027-01-02", pEnd: "2027-01-09" }), ov("9FF", { pStart: "2027-01-02", pEnd: "2027-01-12" })],
      [true, false, true, true, false, true, false]);
    eq("intended overlap (predOk) turns off the overlap warning only", ov("9", { pStart: "2027-01-05", predOk: true }), false);
    // WBS 번호가 바뀌어도 관계 종류 · 여유일은 그대로 따라감
    const rows = [{ id: "", level: 1, system: "A", name: "a" }, { id: "", level: 2, system: "A", name: "x" }, { id: "", level: 2, system: "A", name: "y" }];
    E.sortAndAutoNumber(rows); rows[2].pred = rows[1].id + "SS+2";
    rows.splice(1, 0, { id: "", level: 2, system: "A", name: "new" });
    E.sortAndAutoNumber(rows);
    const x = rows.find(r => r.name === "x"), y = rows.find(r => r.name === "y");
    eq("renumbering keeps the relation suffix", [y.pred, E.preds(y)[0].id === x.id], [x.id + "SS+2", true]);
  }
  eq("predWarnings: only Tasks with a warning", [...E.predWarnings(d, rep).keys()].map(t => t.id), ["2.1", "2.2", "2.3"]);
  const d2 = d.concat([
    { id: "3.1", isLeaf: true, pStart: "2027-03-08", pEnd: "2027-04-30", pProg: 0, aProg: 0 },
    { id: "3.2", isLeaf: true, pred: "3.1", pStart: "2027-05-01", pEnd: "2027-05-30", pProg: 0, aProg: 0 },
    { id: "3.3", isLeaf: true, pStart: "2027-04-01", pEnd: "2027-04-20", pProg: 0, aProg: 0 },
    { id: "3.4", isLeaf: true, pred: "3.3", pStart: "2027-06-01", pEnd: "2027-06-30", pProg: 0, aProg: 0 }
  ]);
  const ps = E.predStatus(d2, rep, { aheadDays: 14, chainIds: new Set(["3.3"]) });
  eq("predStatus: reasons in order delayed > notStarted > chain > started > soon",
    ps.rows.map(x => x.task.id + "<" + x.pred.id + ":" + x.reason + ":" + x.startLeft),
    ["2.1<1.1:delayed:5", "3.2<3.1:notStarted:52", "3.4<3.3:chain:83", "2.3<1.2:started:11", "2.2<1.2:soon:5"]);
  eq("predStatus: no chain set → far-off Task with a waiting predecessor is not listed; window 3 days drops 'soon'",
    [E.predStatus(d2, rep, { aheadDays: 14 }).rows.some(x => x.task.id === "3.4"), E.predStatus(d2, rep, { aheadDays: 3 }).rows.some(x => x.reason === "soon"), ps.stats.tasks],
    [false, false, 5]);
  const cyc = [{ id: "A", pred: "" }, { id: "B", pred: "A" }, { id: "C", pred: "B" }, { id: "D", pred: "" }];
  eq("predCycle: A←B←C, adding C (or B) as A's predecessor loops; D does not", [E.predCycle(cyc, cyc[0], "C"), E.predCycle(cyc, cyc[0], "B"), E.predCycle(cyc, cyc[0], "D"), E.predCycle(cyc, cyc[0], "A")], [true, true, false, true]);
  const r = [{ id: "1", level: 1, system: "A" }, { id: "1.1", level: 2, system: "A" }, { id: "1.2", level: 2, system: "A", pred: "1.1" }, { id: "1.3", level: 2, system: "A", pred: "1.2, 7.7" }];
  r.splice(1, 0, { id: "", level: 2, system: "A" });
  E.sortAndAutoNumber(r);
  eq("sortAndAutoNumber: predecessors follow renumbered IDs (unknown kept)", r.map(t => t.pred || ""), ["", "", "", "1.2", "1.3, 7.7"]);
}

// ---- 유형을 바꾸거나 단계 구성을 고칠 때: 연결은 같은 단계로만 (다른 유형의 같은 번호 p1 은 뜻이 다름) ----
{
  const P = (key, name, weight) => ({ key, name, weight }), T1 = [P("p1", "분석", 20), P("p2", "설계", 30), P("p3", "구현", 50)];
  const ctx = load({ subsystemsMeta: [{ name: "A", type: "SDLC", sdlcCode: "T1" }],
    projectConfig: { customSdlcTypes: [{ code: "T1", name: "하나", phases: T1 }, { code: "T2", name: "둘", phases: [P("p1", "설계", 60), P("p2", "안정화", 40)] }], activeSdlcCodes: ["T1", "T2"] } });
  const E = ctx.WBSEngine, L2 = () => ["p1", "p2", "p3"].map(k => ({ level: 2, system: "A", name: "x", phaseKey: k })), key = l => l.map(r => r.phaseKey || "");
  const pairs = m => [...m].map(([o, p]) => o.key + ">" + p.key);
  eq("matchPhases: name first; the same number counts only inside one type", [pairs(E.matchPhases(T1, [P("p2", "분석"), P("p3", "개발")], true)), pairs(E.matchPhases(T1, [P("p1", "설계"), P("p3", "다름")], false))], [["p1>p2", "p3>p3"], ["p2>p1"]]);
  let rows = L2(), dv = [{ system: "A", phaseKey: "p2" }], was = E.phasesNow();
  eq("movePhaseLinks: nothing changed → nothing moved", [E.movePhaseLinks(was, rows, dv), key(rows)], [[], ["p1", "p2", "p3"]]);
  ctx.subsystemsMeta[0].sdlcCode = "T2";
  eq("movePhaseLinks: other type → by name, the rest is unlinked; deliverables follow", [E.movePhaseLinks(was, rows, dv), key(rows), key(dv)], [["A"], ["", "p1", ""], ["p1"]]);
  ctx.subsystemsMeta[0].sdlcCode = "T1"; rows = L2(); was = E.phasesNow(); T1[0].name = "요건"; T1.splice(1, 1);
  eq("movePhaseLinks: same type → a renamed phase keeps its Tasks, a removed one lets go", [E.movePhaseLinks(was, rows, []), key(rows)], [["A"], ["p1", "", "p3"]]);
  const D = E.DEFAULT_SDLC_PRESETS, all = Object.values(D).concat(Object.values(E.DEFAULT_REQ_PRESETS));
  eq("default types: weights add up to 100, phase keys · names are not repeated", all.filter(t => t.phases.reduce((n, p) => n + p.weight, 0) !== 100 || ["key", "name"].some(k => new Set(t.phases.map(p => p[k])).size !== t.phases.length)).map(t => t.code || t.name), []);
  eq("stabilization type: VOC inside stabilization, then performance · data consistency, then close", [D.SDLC_STAB.phases.map(p => [p.key, p.name, p.weight]), D.SDLC_STAB.phases.slice(0, 2).map(p => ctx.Metrics.stageGuess(p))],
    [[["p1", "안정화", 45], ["p4", "성능·데이터 정합성 개선", 35], ["p3", "운영 확정", 20]], ["안정화", "안정화"]]);
  const W = [{ level: 1, system: "A", isLeaf: false, weight: 1, pProg: 60, aProg: 40 }, { level: 1, system: "A", isLeaf: false, weight: 1, pProg: 20, aProg: 0 }, { level: 3, system: "B", isLeaf: true, weight: 1, pProg: 30, aProg: 10 }];
  eq("sysProgress: every top row of the subsystem counts", ["A", "B", "C"].map(s => { const v = E.sysProgress(s, W); return [v.plan, v.actual, v.raw.p, v.raw.a]; }), [[40, 20, 40, 20], [0, 0, 0, 0], [0, 0, 0, 0]]);
}

// ---- 요구사항별 진척 · 단계별 묶음 (모든 유형) ----
{
  const { Metrics: M, WBSEngine: E } = load({ projectConfig: { weightMode: "MANUAL", customSdlcTypes: [{ code: "T3", name: "3단계", phases: [{ key: "a", name: "분석" }] }], activeSdlcCodes: ["T3"] },
    subsystemsMeta: [{ name: "O", type: "REQ" }, { name: "A", type: "SDLC", sdlcCode: "T3" }, { name: "B", type: "SDLC", sdlcCode: "T3" }],
    ReqPhaseManager: { typeName: () => "개선형", getPhases: () => [{ key: "r", name: "요건" }] } });
  E.weightMode = () => "MANUAL";
  const t = (reqId, weight, pProg, aProg, pEnd, aStart) => ({ level: 4, isLeaf: true, reqId, weight, pProg, aProg, pStart: pEnd && (pEnd < "2027-03-01" ? "2027-01-01" : pProg ? "2027-02-15" : "2027-04-01"), pEnd, aStart });
  const reqs = [["R1", "완료"], ["R2", "진행"], ["R3", "진행"], ["R4", "진행전"], ["R5", "진행"], ["R6", "보류"], ["R7", "삭제"], ["R8", "진행"]].map(x => ({ id: x[0], status: x[1] }));
  const leaves = [t("R1", 1, 100, 100, "2027-01-31"), t("R2", 3, 100, 50, "2027-02-10"), t("R2", 1, 100, 100, "2027-02-01"), t("R3", 1, 50, 50, "2027-03-31"), t("R4", 1, 0, 0, "2027-04-30"),
    t("R7", 1, 0, 0, "2027-01-01"), t("", 1, 0, 0, "2027-01-01"), t("X9", 1, 0, 0, ""), t("R8", 1, 0, 0, "2027-04-30", "2027-02-20")];
  const g = M.reqProgress(reqs, leaves, "2027-03-01");
  eq("reqProgress: one state each, late first and 'no Task' last", g.rows.map(x => x.req.id + ":" + x.state), ["R2:late", "R3:prog", "R4:ready", "R8:ready", "R6:hold", "R1:done", "R5:none"]);
  eq("reqProgress: late = the WBS delay (1%p behind counts before the due day, 0.9%p does not)", M.reqProgress(reqs, [t("R3", 1, 50, 49, "2027-03-31"), t("R5", 1, 50, 49.1, "2027-03-31")], "2027-03-01").rows.filter(x => ["R3", "R5"].includes(x.req.id)).map(x => x.req.id + ":" + x.state).sort(), ["R3:late", "R5:prog"]);
  eq("reqProgress: states add up to the total; Tasks of deleted · unknown · empty requirements are unlinked",
    [g.total, M.REQ_STATES.reduce((a, k) => a + g[k], 0), g.none, g.unlinked], [7, 7, 1, 3]);
  eq("reqProgress: weighted average; no Task → null (not 0%)", [g.rows[0].p, g.rows[0].a, g.rows[6].p, g.p, g.a], [100, 62.5, null, 68.8, 50]);
  eq("reqProgress: nothing to count", [M.reqProgress([], [], "2027-03-01")].map(x => [x.total, x.unlinked, x.p]), [[0, 0, null]]);
  eq("leafProgress: no Tasks → 0", E.leafProgress([]), { plan: 0, actual: 0, rate: null, gap: 0, raw: { p: 0, a: 0 } });
  // 형제가 모두 점수 0 (제외): 그 묶음의 상위도 하위를 따라감 (모두 끝났는데 0% 로 보이던 것), 위 단계에서는 그대로 제외. 일부만 0 이면 0 은 제외
  const z = (id, level, aProg, weightScore, days) => ({ id, level, system: "A", weight: 1, aProg, weightScore, pStart: "2027-01-01", pEnd: `2027-01-${String(days || 10).padStart(2, "0")}` });
  const rz = (rows, cfg) => { const { WBSEngine: Q } = load({ projectConfig: cfg || {} }); Q.markLeafNodes(rows); Q.calculatePlanProgress(rows, "2027-02-01"); Q.rollup(rows); return rows; };
  const zero = () => [z("1", 1), z("1.1", 2), z("1.1.1", 3), z("1.1.1.1", 4, 100, 0), z("1.1.1.2", 4, 100, 0), z("1.1.2", 3, 40, 1)];
  eq("score 0 for all siblings: the parent follows its children (100%), and stays out of the level above", rz(zero()).slice(0, 3).map(x => x.aProg), [40, 40, 100]);
  eq("score 0 for all siblings: equal shares; a single 0 still means left out", [rz([z("1", 1), z("1.1", 2), z("1.1.1", 3, 100, 0, 5), z("1.1.2", 3, 0, 0, 15)])[1].aProg, rz([z("1", 1), z("1.1", 2), z("1.1.1", 3, 100, 0, 5), z("1.1.2", 3, 0, 1, 15)])[1].aProg], [50, 0]);
  eq("score 0 for all siblings: average by Task (requirement · phase table) agrees with the WBS", load().WBSEngine.leafProgress(rz([z("1", 1), z("1.1", 2), z("1.1.1", 3, 100, 0, 5), z("1.1.2", 3, 0, 0, 15)]).slice(2)).actual, 50);
  const { WBSEngine: P } = load({ subsystemsMeta: [{ name: "사업관리", type: "SDLC", sdlcCode: "SDLC_PMO" }, { name: "PMO", code: "PMO", sdlcCode: "X1" }, { name: "MES", code: "MES", sdlcCode: "SDLC_WATERFALL" }] });
  eq("isMgmtSystem: PMO type or PMO code — left out of progress by requirement", ["사업관리", "PMO", "MES"].map(s => P.isMgmtSystem(s)), [true, true, false]);
  const W0 = [{ level: 1, system: "PMO", weight: 0, pProg: 100, aProg: 100 }, { level: 1, system: "MES", weight: 20, pProg: 50, aProg: 40 }];
  const { WBSEngine: Z } = load({ wbsData: W0, subsystemsMeta: [{ name: "PMO", weight: 0 }, { name: "MES", weight: 20 }] });
  eq("weightedProgress: a subsystem with weight 0 does not move the overall rate", [Z.weightedProgress(W0).plan, Z.weightedProgress(W0).actual], [50, 40]);
  const W1 = [{ level: 1, system: "PMO", weight: 100, pProg: 100, aProg: 100 }, { level: 1, system: "MES", weight: 100, pProg: 50, aProg: 30 }, { level: 1, system: "QMS", weight: 100, pProg: 50, aProg: 60 }];
  const S1 = [{ name: "PMO", weight: 40 }, { name: "MES", weight: 40 }, { name: "QMS", weight: 20 }], of = c => load({ projectConfig: c, wbsData: W1, subsystemsMeta: S1 });
  const X = of({}), Y = of({ progressMgmt: true }), wp = (l, r) => { const v = l.WBSEngine.weightedProgress(r); return [v.plan, v.actual]; };
  eq("weightedProgress: PMO left out by default, counted when progressMgmt is on, PMO alone keeps its own rate", [wp(X, W1), wp(Y, W1), wp(X, W1.slice(0, 1))], [[50, 40], [70, 64], [100, 100]]);
  eq("sysShares: left-out PMO gets 0 (also when all weights are 0); weight text", [X.WBSEngine.sysShares(["PMO", "MES", "QMS"], () => 0), X.WBSEngine.sysWeightText("PMO"), Y.WBSEngine.sysWeightText("PMO")], [[0, 0.5, 0.5], "제외", "40%"]);
  eq("Baseline.measure uses the same overall rate as the screen", [X.Baseline.measure(W1, {}).cur, Y.Baseline.measure(W1, {}).cur], [{ plan: 50, actual: 40 }, { plan: 70, actual: 64 }]);
  eq("phaseGroups: subsystems of the same type together, improvement type included and last", E.phaseGroups(["O", "A", "B"]).map(x => [x.kind, x.spec.name, x.systems.join()]), [["SDLC", "3단계", "A,B"], ["REQ", "개선형", "O"]]);
}

// ---- Migrate ----
{
  const { Migrate } = load();
  // 1.0 전 자료는 변환하지 않음 — 자료 변환 단계 없음 (1.0 뒤 자료 모양을 바꿀 때만 더함)
  eq("Migrate.data: no pre-1.0 conversion steps", Migrate.DATA_STEPS.length, 0);
  const ctx = load({ vocData: [{ system: "A", regDate: "2026-07-01" }, { system: "A", regDate: "2026-07-01", stage: "안정화" }, { system: "A", regDate: "2026-07-01", stageManual: true }],
    subsystemsMeta: [{ name: "A", sdlcCode: "X" }],
    projectConfig: { customSdlcTypes: [{ code: "X", phases: [{ name: "테스트", pStart: "2026-06-01", pEnd: "2026-08-01" }] }], activeSdlcCodes: ["X"] } });
  ctx.Migrate.PROJECT_STEPS.find(s => s.id === "voc-stage").run();
  eq("Migrate voc-stage: fills empty stage only", ctx.vocData.map(x => x.stage || ""), ["통합테스트", "안정화", ""]);
}

// ---- 기준선 ----
{
  const { Baseline: B } = load();
  const cfg = {};
  const data = [{ id: "1", level: 1, isLeaf: false, system: "A" }, { id: "1.1", level: 2, isLeaf: true, system: "A", pStart: "2026-03-02", pEnd: "2026-03-10" },
    { id: "1.2", level: 2, isLeaf: true, system: "A", pStart: "2026-03-11", pEnd: "2026-03-20" }, { id: "1.3", level: 2, isLeaf: true, system: "A" }];   // 확정한 뒤 일정을 넣음
  eq("no baseline → summary.has false", B.summary(data, cfg).has, false);
  const no = B.confirm(data, cfg, "pm", "kick-off", "2026-03-01");
  eq("confirm: number 1, leaves with dates copied, parent rolled up", [no, data[1].bEnd, data[3].bHist, data[0].bStart, data[0].bEnd], [1, "2026-03-10", undefined, "2026-03-02", "2026-03-20"]);
  data[2].pEnd = "2026-03-25"; Object.assign(data[3], { pStart: "2026-03-20", pEnd: "2026-03-25" });
  B.annotate(data, cfg);
  const s1 = B.summary(data, cfg);
  eq("summary: end +5 days (calendar), 1 shifted, 1 added after", [s1.endVar, s1.shifted, s1.added], [5, 1, 1]);
  eq("varOf: earlier is negative", B.varOf({ pEnd: "2026-03-08", bEnd: "2026-03-10" }, cfg), -2);
  const no2 = B.confirm(data, cfg, "pm", "re-plan", "2026-03-15");
  eq("re-baseline: compare first by default, last when set", [no2, B.summary(data, cfg).endVar, (cfg.baselineCompare = "last", B.annotate(data, cfg), B.summary(data, cfg).endVar)], [2, 5, 0]);
  // 변경안(승인 대기): 확정 전에는 예전 기준선으로 비교, 반려되면 이력만 남음
  cfg.baselineCompare = "last"; B.annotate(data, cfg);
  data[2].pEnd = "2026-03-30";
  const no3 = B.confirm(data, cfg, "pm", "draft", "2026-03-20", true);
  eq("draft: numbered, not used for comparison until confirmed", [no3, B.draft(cfg).no, B.current(cfg).no, B.list(cfg).length, B.all(cfg).length], [3, 3, 2, 2, 3]);
  const before = JSON.parse(JSON.stringify(cfg));
  B.decide(cfg, 3, "confirmed", "pmo", "2026-03-21");
  eq("decide: confirmed → current last = 3, no draft", [B.current(cfg).no, B.draft(cfg), cfg.baselines[2].decidedBy], [3, null, "pmo"]);
  const ctxR = { window: {} }; vm.createContext(ctxR);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "static/js/core/approvals.js"), "utf8"), ctxR);
  const A = ctxR.Approvals, roles = ["PM", "PMO"], only = (a, b) => A.decisionOnly("baseline", {}, roles, "PMO", a, b);
  const tamper = JSON.parse(JSON.stringify(cfg)); tamper.projectName = "x";
  const rewrite = JSON.parse(JSON.stringify(cfg)); rewrite.baselines[0].reason = "x";
  eq("approval common (baseline): PMO may only decide the waiting change (other settings are ignored — the server keeps its own)", [only(cfg, before), only(tamper, before), only(rewrite, before), only(before, before)], [true, true, false, false]);
  // 기준선 대비 진척 (T1 · T2): 기준선의 일정 · 가중치로 잰 계획, 같은 가중치로 본 실적
  {
    const pc = { reportDate: "2026-03-11" };
    const c2 = load({ projectConfig: pc, subsystemsMeta: [{ name: "A", weight: 1 }] });
    const E3 = c2.WBSEngine, B3 = c2.Baseline;
    const d3 = [{ id: "1", level: 1, system: "A", weight: 100 }, { id: "1.1", level: 2, system: "A", weight: 50 }, { id: "1.1.1", level: 3, system: "A", pStart: "2026-03-01", pEnd: "2026-03-20", aProg: 50 },
      { id: "1.2", level: 2, system: "A", weight: 50 }, { id: "1.2.1", level: 3, system: "A", pStart: "2026-03-01", pEnd: "2026-03-10", aProg: 100 }];
    E3.calculatePlanProgress(d3, pc.reportDate); E3.rollup(d3); E3.calculatePlanProgress(d3, pc.reportDate); E3.rollup(d3);
    B3.confirm(d3, pc, "pm", "kick-off", "2026-03-01");
    const m0 = B3.measure(d3, pc, pc.reportDate);
    eq("measure: right after confirm, baseline plan = current plan; SPI = actual / plan", [m0.has, m0.plan === m0.cur.plan, m0.actual === m0.cur.actual, m0.spi === Math.round(m0.actual / m0.plan * 100) / 100], [true, true, true, true]);
    // 계획을 늦추고(1.1.1 종료 4월) 단계 가중치를 바꿔도 기준선 대비 계획은 그대로, 현재 계획은 내려감
    d3[2].pEnd = "2026-04-30"; d3[1].weight = 90; d3[3].weight = 10;
    d3.push({ id: "1.2.2", level: 3, system: "A", pStart: "2026-03-01", pEnd: "2026-03-05", aProg: 0 });
    E3.calculatePlanProgress(d3, pc.reportDate); E3.rollup(d3);
    const m1 = B3.measure(d3, pc, pc.reportDate);
    eq("measure: plan slip + reweight + Task added later don't move the baseline plan; current plan does", [m1.plan, m1.cur.plan !== m0.cur.plan], [m0.plan, true]);
    // 확정 뒤 하위로 나눔: 기준선은 나누기 전 Task 에 남아 있음 — 기준선 계획 · 실적은 그대로, 하위도 그 기준선과 비교
    d3.splice(3, 0, { id: "1.1.1.1", level: 4, system: "A", pStart: "2026-03-01", pEnd: "2026-03-15", aProg: 50 }, { id: "1.1.1.2", level: 4, system: "A", pStart: "2026-03-16", pEnd: "2026-04-30", aProg: 50 });
    E3.calculatePlanProgress(d3, pc.reportDate); E3.rollup(d3);
    const m2 = B3.measure(d3, pc, pc.reportDate), sm = B3.summary(d3, pc);
    eq("measure: splitting a Task after the baseline keeps the baseline plan and actual; the parts compare with the Task they came from",
      [m2.plan, m2.actual, d3[2].bEnd, d3[3].bEnd, d3[4].bEnd, sm.shifted, sm.added], [m1.plan, m1.actual, "2026-03-20", "2026-03-20", "2026-03-20", 1, 1]);
    d3.splice(3, 2); E3.calculatePlanProgress(d3, pc.reportDate); E3.rollup(d3);
    // 확정 뒤 다른 Task(1.1.1, 자기 기준선 있음)를 1.2.1 아래로 옮김: 상위가 된 1.2.1 의 기준선도 남음 (통째로 빠지던 것)
    const mv = () => { const r = [{ id: "1", level: 1 }, { id: "1.1", level: 2, weight: 100 }, { id: "1.1.1", level: 3, pStart: "2026-03-01", pEnd: "2026-03-10", aProg: 100 }, { id: "1.1.2", level: 3, pStart: "2026-03-01", pEnd: "2026-05-29", aProg: 0 }]; r.forEach(x => { x.system = "A"; }); return r; };
    const cm = { progressBasis: "CALENDAR", reportDate: "2026-03-15" }, run = r => { E3.markLeafNodes(r); E3.calculatePlanProgress(r, cm.reportDate); E3.rollup(r); return r; };
    const d5 = run(mv()); B3.confirm(d5, cm, "pm", "kick-off", "2026-03-01"); const b0 = B3.measure(d5, cm, cm.reportDate);
    const moved = [d5[0], d5[1], Object.assign(d5[3], { id: "1.1.1" }), Object.assign(d5[2], { id: "1.1.1.1", level: 4 })]; run(moved);
    const b1 = B3.measure(moved, cm, cm.reportDate); B3.annotate(moved, cm);
    eq("measure: a Task moved under another keeps both baselines (plan unchanged, the parent's own baseline end kept)", [b1.plan, moved[2].bEnd, moved[1].bEnd, B3.summary(moved, cm).baseEnd], [b0.plan, "2026-05-29", "2026-05-29", "2026-05-29"]);
    // 번호가 밀린 자료(엑셀에 줄을 끼움): 고유 키가 있는 행은 자기 기준선, 새 행은 옆 Task 의 기준선을 받지 않음
    const nw = [{ id: "1.1", system: "A" }, { id: "1.2", system: "A", _uid: "a" }, { id: "1.3", system: "A" }];
    B3.carry([{ id: "1.1", system: "A", _uid: "a", bHist: { 1: ["x"] } }, { id: "1.3", system: "A", _uid: "c", bHist: { 1: ["z"] } }], nw);
    eq("carry: by row key first; the number only when the old row is gone", nw.map(r => r.bHist && r.bHist[1][0]), [undefined, "x", "z"]);
    eq("baseline stores score and upper weights; draft not used", [d3[2].bHist[1].length, d3[1].bW[1], B3.all(pc)[0].sysW.A], [3, 50, 1]);
  }
  B.clear(data, cfg);
  eq("clear: no baseline history or Task baseline dates left", [B.summary(data, cfg).has, data.some(t => t.bHist || t.bStart || t.bEnd), "baselineCompare" in cfg], [false, false, false]);
  eq("diffDays: business basis skips weekend", B.diffDays("2026-03-09", "2026-03-06", { progressBasis: "BUSINESS", holidays: [] }), 1);
}

// ---- 영어 화면: 문구 틀(tf) · 규칙 ----
{
  {
    // 프로젝트 시간대: 같은 순간이 설정에 따라 그 나라 날짜 · 시각으로 (PC 시간대는 Asia/Seoul 로 둠)
    const tctx = { console, APP_CONFIG: { timezone: "" } };
    vm.createContext(tctx); vm.runInContext(JS("common/util/day-util.js") + ";this.DayUtil = DayUtil;", tctx);
    const D = tctx.DayUtil, at = new Date("2026-11-30T20:30:00Z"), cases = {};
    ["", "Asia/Seoul", "+09:00", "Asia/Ho_Chi_Minh", "-05:00", "America/New_York"].forEach(z => { tctx.APP_CONFIG.timezone = z; cases[z || "pc"] = D.stamp(16, at); });
    eq("project time zone: one instant shown as each zone's local date and time", cases,
      { pc: "2026-12-01 05:30", "Asia/Seoul": "2026-12-01 05:30", "+09:00": "2026-12-01 05:30", "Asia/Ho_Chi_Minh": "2026-12-01 03:30", "-05:00": "2026-11-30 15:30", "America/New_York": "2026-11-30 15:30" });
    tctx.APP_CONFIG.timezone = "Asia/Seoul"; tctx.projectConfig = { timezone: "America/New_York" };
    eq("project time zone: the project's own zone (project settings) comes before app.ini", D.stamp(16, at), "2026-11-30 15:30");
    tctx.projectConfig = { timezone: "" };
    tctx.APP_CONFIG.timezone = "Asia/Ho_Chi_Minh";
    eq("project time zone: stored UTC ISO shown in the project zone, plain stamps left as is",
      [D.show("2026-11-30T20:30:00.000Z"), D.show("2026-11-30 20:30:00"), D.stamp(19, at).slice(11)], ["2026-12-01 03:30", "2026-11-30 20:30", "03:30:00"]);
  }
  const ctx = { window: {}, console, document: { documentElement: { setAttribute() {} } }, APP_CONFIG: {} };
  vm.createContext(ctx);
  ["common/i18n-en.js", "common/i18n.js"].forEach(f => vm.runInContext(JS(f), ctx, { filename: f }));
  const I = ctx.I18N; I.lang = "en";
  const O = ctx.OwnText; O._set = new Set(); O._at = Infinity;   // names typed in the project data (collected from DataRegistry in the app)
  eq("tf fills Korean template", I.tf("가중치 {n}%", { n: 30 }), "가중치 30%");
  eq("template translates in English", I.t(I.tf("가중치 {n}%", { n: 30 })), "weight 30%");
  eq("typed names are not half translated", ["실적 수집 API 개발", "완료 보고서 작성", "진행 요원 교육"].map(x => I.t(x)), ["실적 수집 API 개발", "완료 보고서 작성", "진행 요원 교육"]);
  eq("pieces split by an icon, joined with a dot, or on several lines", [I.t("금주 2건 · 차주 3건 ·"), I.t("⛓ 선행 1.2 일정 겹침 (계획 종료 05/30)\n선행 1.3 선행 지연 (계획 종료 06/01)"), I.t("요구사항 17건 ·")],
    ["This week 2 · next week 3 ·", "⛓ Pred. 1.2 Dates overlap (plan end 05/30)\nPred. 1.3 Predecessor late (plan end 06/01)", "17 requirements ·"]);
  O._set = new Set(["통합테스트", "분석", "완료 보고"]);
  eq("typed names inside a sentence stay as typed", [I.t("선행 진행 62% · 종료 06-11"), I.t("분석 · 계획 100% / 실적 70%"), I._phraseTranslate("[완료 보고] 서브시스템")],
    ["Predecessor In progress 62% · ends 06-11", "분석 · plan 100% / actual 70%", "[완료 보고] Subsystem"]);
  O._set = new Set();
  eq("count patterns", [I.t("전체 저장 (2)"), I.t("단계 4개")], ["Save all (2)", "4 phases"]);
}

// ---- Phase 진척: 단계 칸 문제 요약 · 단계별 산출물 ----
{
  const { WBSEngine: E, Metrics: M } = load({ projectConfig: { delayGap: 5 } });
  const leaves = [{ pStart: "2027-01-01", pEnd: "2027-01-10", pProg: 100, aProg: 50, bEnd: "2027-01-03" }, { pStart: "2027-01-01", pEnd: "2027-03-10", pProg: 20, aProg: 20 }];
  eq("phaseIssues: delayed count, largest slip", E.phaseIssues(leaves, "2027-02-01", t => t.bEnd ? 7 : null), { delayed: 1, slip: 7 });
  eq("phaseIssues: no baseline -> slip 0", E.phaseIssues(leaves, "2027-02-01", null).slip, 0);
  const dl = [{ phase: "설계", round: "1차", status: "보완완료" }, { phase: "설계", round: "1차", status: "작성중", dueDate: "2027-01-05" }, { phase: "분석", round: "2차", status: "작성전", dueDate: "2027-03-01" }, { phase: "분석", round: "3차", status: "작성전" }];
  const r = M.delivByPhase(dl, ["1차", "2차"], "2027-02-01", ["분석", "설계"]);
  eq("delivByPhase: order, rounds, late, rate", r.map(x => [x.phase, x.total, x.done, x.late, x.rate, x.byRound["1차"].total]), [["분석", 1, 0, 0, 0, 0], ["설계", 2, 1, 1, 50, 2]]);
}

// ---- 결함 현황: 기준일까지 접수된 것만 ----
{
  const { Metrics: M } = load();
  const l = [{ testStage: "통합테스트", judge: "결함(일반)", regDate: "2027-09-10", status: "진행" }, { testStage: "통합테스트", judge: "결함(일반)", regDate: "2027-09-20", status: "완료", doneDate: "2027-09-21" }];
  eq("hasTestStage / defectStats follow the report date", [M.hasTestStage(l, "2027-09-01"), M.hasTestStage(l, "2027-09-15"), M.defectStats(l, "2027-09-15").total, M.defectStats(l, "2027-09-30").total, M.hasTestStage(l)], [false, true, 1, 2, true]);
}

// ---- 샘플 프로젝트가 담은 경우 (tools/tests/sample_coverage.js) ----
require(path.join(__dirname, "..", "sample_coverage.js")).run(load, eq);

// ---- 회의록 엑셀 양식 (XlsxTemplate · MeetingTemplate): 안건마다 B:H 한 줄(제목 굵게) · 최소 자리 · 날짜 ----
async function meetingTemplateTests() {
  const ctx = { window: {}, console, TextEncoder, TextDecoder, Blob, Response, DecompressionStream, atob, btoa, APP_CONFIG: {}, ProjectData: { currentName: () => "시험 프로젝트" }, projectConfig: {}, Who: { name: v => (v == null ? "" : String(v)) },
    I18N: { t: x => x, tf: (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => o[k]) } };
  vm.createContext(ctx);
  ["common/calc/metrics.js", "common/util/text-util.js", "common/util/day-util.js", "modules/dataio/xlsx-template.js", "modules/meeting/report-templates-default.js", "modules/meeting/meeting-template.js"].forEach(f => vm.runInContext(JS(f), ctx, { filename: f }));
  const MT = ctx.MeetingTemplate, XT = ctx.XlsxTemplate;
  const m = { title: "연계 협의", system: "MES", date: "2027-05-28", startTime: "10:00", endTime: "11:30", attendees: [{ dept: "IT", name: "김", role: "수석" }, { name: "이", attendance: "불참" }],
    agendas: [{ order: 2, title: "B", discussion: "둘째", decision: "" }, { order: 1, title: "A", discussion: "첫째\n둘째 줄", decision: "결정" }],
    actionItems: [{ title: "할 일", content: "상세", owner: "홍", dueDate: "2027-06-04", status: "대기" }, { title: "지움", status: "삭제" }] };
  const v = MT.values(m);
  eq("meeting values: title with subsystem, schedule, attendees per line, agendas sorted and padded to 5, actions padded to 4 (deleted left out), date as Excel serial",
    [v.제목, v.일정, v.참석자목록, v.안건.map(a => a.번호 + ((a.제목 && a.제목.text) || a.제목)).join(), v.액션.length, v.액션[0].내용, v.액션[0].완료예정일],
    ["[MES] 연계 협의", "2027-05-28 10:00~11:30", "IT 김 수석\n이 (불참)", "1A,2B,,,", 4, "할 일 — 상세", 46542]);
  const r = await XT.fill(MT.current().bytes, v);
  const f = await XT.unzip(new Uint8Array(await r.blob.arrayBuffer())), sh = new TextDecoder().decode(f["xl/worksheets/sheet1.xml"]);
  const cell = ref => (new RegExp(`<c r="${ref}"[^>]*?(?:/>|>([\\s\\S]*?)</c>)`).exec(sh) || [])[1] || "";
  const txt = ref => { const c = cell(ref); const ts = c.match(/<t[^>]*>[\s\S]*?<\/t>/g); return ts ? ts.map(x => x.replace(/<[^>]+>/g, "")).join("") : ((/<v>([\s\S]*?)<\/v>/.exec(c) || [])[1] || ""); };
  // 안건 한 줄씩 B8 ~ B12 (B:H 병합, 최소 5줄), 빈 줄 13, Action item 14 · 머리 15, Action 16 ~ 19, 굵은 선 줄 20
  eq("minutes file: one merged B:H row per agenda (bold title, min 5 rows), 4 action rows after",
    [txt("B8").startsWith("1. A"), /첫째[\s\S]*둘째 줄[\s\S]*결정/.test(txt("B8")), /<b\/>/.test(cell("B8")), txt("B9").startsWith("2. B"), txt("B10"), txt("B12"), [8, 9, 10, 11, 12].every(n => sh.includes(`ref="B${n}:H${n}"`)), txt("C16"), txt("G16"), txt("B19"), /ref="C19:E19"/.test(sh), r.unknown.length],
    [true, true, true, true, "", "", true, "할 일 — 상세", "46542", "4", true, 0]);
  eq("minutes file: thick line under the action table (top border of the row after it)", /<row r="20"[^>]*>/.test(sh) && /<c r="H20" s="\d+"/.test(sh), true);
  // 올린 양식에 굵은 선 줄이 없을 때: 붙여서 채움 (기본 양식은 그대로)
  const builtin = MT.current().bytes;
  eq("minutes template: built-in template already has the line, left as is", (await MT.withActionLine(builtin)) === builtin, true);
  const bf = await XT.unzip(MT.current().bytes), enc = new TextEncoder();
  bf["xl/worksheets/sheet1.xml"] = enc.encode(new TextDecoder().decode(bf["xl/worksheets/sheet1.xml"]).replace(/<row r="13"[\s\S]*?<\/row>/, ""));
  const plain = new Uint8Array(await XT.zip(Object.keys(bf).map(n => ({ name: n, data: bf[n] }))).arrayBuffer());
  const r2 = await XT.fill(await MT.withActionLine(plain), v), f2 = await XT.unzip(new Uint8Array(await r2.blob.arrayBuffer()));
  const sh2 = new TextDecoder().decode(f2["xl/worksheets/sheet1.xml"]), st2 = new TextDecoder().decode(f2["xl/styles.xml"]);
  const s31 = +((/<c r="H20" s="(\d+)"/.exec(sh2) || [])[1] || -1), xf31 = (/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st2)[1].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) || [])[s31] || "";
  const bd31 = (/<borders[^>]*>([\s\S]*?)<\/borders>/.exec(st2)[1].match(/<border\b[^>]*?(?:\/>|>[\s\S]*?<\/border>)/g) || [])[+((/borderId="(\d+)"/.exec(xf31) || [])[1])] || "";
  eq("minutes template without the line row: thick top line added under the last action row", [/<c r="B20"/.test(sh2), /<top style="medium"/.test(bd31), r2.unknown.length], [true, true, 0]);
  eq("minutes file: long or multi-line text raises the row height", Number((/<row r="8"[^>]*\bht="([\d.]+)"/.exec(sh) || [])[1]) >= 30, true);
}

// ---- 자료 비교 (DataCheck.diff — 같은 행 = _uid, 없으면 ID) · 행 고유 키 채우기 (Migrate "row-uids") ----
{
  const ctx = { window: {}, console, ProjectData: { LABELS: {} }, I18N: { t: x => x, tf: (x, v) => x.replace(/\{(\w+)\}/g, (m, k) => v[k]) } };
  vm.createContext(ctx); vm.runInContext(JS("core/row-merge.js"), ctx); vm.runInContext(JS("core/data-check.js"), ctx);
  const D = ctx.DataCheck;
  const old = [{ _uid: "a", id: "R-1", t: 1 }, { _uid: "b", id: "R-2", t: 1 }, { id: "R-3", t: 1 }];
  eq("diff: renamed ID with same _uid = change, not add+delete", D.diff(old, [{ _uid: "a", id: "R-9", t: 1 }, { _uid: "b", id: "R-2", t: 1 }, { id: "R-3", t: 1 }]), { add: 0, change: 1, del: 0 });
  eq("diff: no _uid falls back to ID; missing row = delete; new = add", D.diff(old, [{ id: "R-3", t: 2 }, { id: "R-4" }]), { add: 1, change: 1, del: 2 });
  eq("diff: text lists only changed datasets", D.diffText({ vocData: old }, { vocData: old, wbsData: [{ id: 1 }] }, ["vocData", "wbsData"]), "wbsData 추가 1 · 수정 0 · 삭제 0");
  const notices = [{ id: "NOT-1" }, { id: "NOT-2", _uid: "keep" }], comms = [{ id: "C-1", replies: [{ id: "R-1" }] }];
  const m = load({ GridPaste: { makeUid: (() => { let n = 0; return () => "u" + (++n); })() },
    DataRegistry: { get: k => ({ noticesData: notices, communicationsData: comms })[k] } });
  const step = m.Migrate.PROJECT_STEPS.find(s => s.id === "row-uids");
  const sid = (k, sys, id) => m.WBSEngine.stableUid(`${k}|${sys}|${id}`);
  eq("migrate row-uids: fills missing _uid by list · subsystem · ID (same on every PC; also replies), keeps existing, never reports a change (no save on open)",
    [step.run(), notices.map(x => x._uid), comms[0]._uid, comms[0].replies[0]._uid, step.run()],
    [false, [sid("row", "", "NOT-1"), "keep"], sid("row", "", "C-1"), sid("reply|C-1", "", "R-1"), false]);
  const prevRow = { id: "1.1", system: "A", _uid: m.WBSEngine.stableUid("row|A|1.1") }, ins = { id: "1.1", system: "A" };
  m.WBSEngine.ensureUids([ins, prevRow]);
  eq("WBS _uid: a new row inserted with the same ID does not take the existing row's key", [prevRow._uid === m.WBSEngine.stableUid("row|A|1.1"), ins._uid !== prevRow._uid], [true, true]);
  const w1 = [{ id: "1.1", system: "A" }, { id: "1.1", system: "A" }, { system: "A" }];
  m.WBSEngine.ensureUids(w1);
  eq("WBS _uid for old rows: same value from the same subsystem · ID on any PC; duplicates and rows without ID get their own",
    [w1[0]._uid === m.WBSEngine.stableUid("row|A|1.1"), w1[1]._uid !== w1[0]._uid, !!w1[2]._uid && w1[2]._uid !== w1[0]._uid, m.WBSEngine.stableUid("x") === m.WBSEngine.stableUid("x")], [true, true, true, true]);
}

// ---- 투입 인력 (Metrics.months · monthRatio · staffPlan · staffSums) ----
{
  const { Metrics: M } = load();
  eq("staff: months across a year end", M.months("2026-11-20", "2027-02-03"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  eq("staff: full month = 1.00, mid-month start = workday ratio (2027-03-15 → 13/23 = 0.57)", [M.monthRatio("2027-03", "2027-01-01", "2027-12-31", []), M.monthRatio("2027-03", "2027-03-15", "2027-12-31", [])], [1, 0.57]);
  eq("staff: holidays are not workdays (03-01 holiday → 13/22 = 0.59)", M.monthRatio("2027-03", "2027-03-15", "2027-12-31", ["2027-03-01"]), 0.59);
  const row = { inDate: "2027-03-15", outDate: "2027-05-14", plan: { "2027-04": 0.5 }, manual: { "2027-04": true } };
  const p = M.staffPlan(row, "2027-01-01", "2027-06-30", []);
  eq("staff: plan from period keeps a hand-edited month and leaves months outside the period empty", p, { "2027-03": 0.57, "2027-04": 0.5, "2027-05": 0.48 });
  eq("staff: MM keeps two decimals", [M.mm("1.234"), M.mm("0.005"), M.mm(""), M.mm(-1)], [1.23, 0.01, 0, 0]);
  const sums = M.staffSums([{ plan: { "2027-01": 1, "2027-02": 1 }, actual: { "2027-01": 0.8 } }, { plan: { "2027-02": 0.5 }, actual: { "2027-02": 0.5 } }], "2027-01");
  eq("staff: totals, to the reference month and rate", [sums.plan, sums.planToRef, sums.actualToRef, sums.rate, sums.byMonth["2027-02"].plan], [2.5, 1, 0.8, 80, 1.5]);
  eq("staff: actual total stops at the reference month like the rows and the chart", [sums.actual, M.staffSums([{ plan: {}, actual: { "2027-01": 0.8, "2027-02": 1 } }], "2027-02").actual], [0.8, 1.8]);
  eq("staff: one person on two rows counts once, open seats count one by one, outside people by name", M.staffPeople([{ empNo: "e1", name: "A" }, { empNo: "E1", name: "A" }, { empNo: "TBD", name: "TBD" }, { empNo: "TBD", name: "TBD" }, { empNo: "", name: "외주" }, { empNo: "", name: "외주" }]), 4);
  eq("staff: months grouped by year for the year header", M.yearGroups(["2026-11", "2026-12", "2027-01"]), [{ y: "2026", months: ["2026-11", "2026-12"] }, { y: "2027", months: ["2027-01"] }]);
  eq("staff: year total, and actual only up to the reference month", [M.mmSum({ "2027-01": 0.5, "2027-02": 1.25, "2027-03": 1 }, ["2027-01", "2027-02", "2027-03"]), M.mmSum({ "2027-01": 0.5, "2027-02": 1 }, ["2027-01", "2027-02"], "2027-01")], [2.75, 0.5]);
}

// ---- SDLC 단계 맞추기 (WBSEngine.matchTaskToPhase — 상위 L2 이름도 봄, L2 는 목록마다 한 번 찾아 둠) ----
{
  const { WBSEngine: E } = load();
  const list = [{ id: "1", system: "A", level: 1, name: "A" }, { id: "1.1", system: "A", level: 2, name: "분석 단계" }, { id: "1.1.1", system: "A", level: 3, name: "인터뷰" },
    { id: "1.2", system: "A", level: 2, name: "구현" }, { id: "1.2.1", system: "A", level: 3, name: "화면 개발" }, { id: "1.1", system: "B", level: 2, name: "구현" }];
  const ph = { name: "분석", keywords: ["분석"] };
  eq("phase: a level-3 task matches by its own L2 name (same number in another subsystem is not mixed up)", [E.matchTaskToPhase(list[2], ph, list), E.matchTaskToPhase(list[4], ph, list), E.matchTaskToPhase({ id: "1.1.1", system: "B", level: 3, name: "x" }, ph, list)], [true, false, false]);
  list[1].name = "설계"; list.push({ id: "9", system: "Z", level: 1, name: "Z" });
  eq("phase: a renamed L2 is seen after the list changes", E.matchTaskToPhase(list[2], ph, list), false);
}

// ---- 암호 저장 형식 (PwdHash — SimpleL: 1차 해시를 PBKDF2 로 감쌈) ----
async function pwdHashTests() {
  const P = require(path.join(ROOT, "static/js/core/pwd-hash.js")), nodeCrypto = require("crypto");
  const client = "5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8", salt = Buffer.from("00112233445566778899aabbccddeeff", "hex");
  eq("pwd: pure JS PBKDF2 = Node PBKDF2 (1 · 2 · 1000 rounds)", [1, 2, 1000].map(n => P._hex(P.pbkdf2Js(new TextEncoder().encode(client), new Uint8Array(salt), n)) === nodeCrypto.pbkdf2Sync(client, salt, n, 32, "sha256").toString("hex")), [true, true, true]);
  eq("pwd: browser path (crypto.subtle) = pure JS", P._hex(await P.pbkdf2(client, new Uint8Array(salt), 500)), P._hex(P.pbkdf2Js(new TextEncoder().encode(client), new Uint8Array(salt), 500)));
  const stored = await P.make(client, 1000), stored2 = await P.make(client, 1000);
  eq("pwd: stored format, own salt each time, right / wrong password", [P.RX.test(stored), stored !== stored2, await P.match(client, stored), await P.match(client.replace(/^5/, "6"), stored)], [true, true, true, false]);
  eq("pwd: old format (plain first hash) still matches · valid formats", [await P.match(client, client), await P.match("x", client), P.isValid(client), P.isValid(stored), P.isValid("abc")], [true, false, true, true, false]);
}

// ---- 엑셀 · 워드 · PPT 압축 저장 (ZipPack — 내려받기 직전에 Store zip → DEFLATE) ----
async function zipPackTests() {
  const ctx = { window: {}, console, TextEncoder, TextDecoder, Blob, Response, DecompressionStream, CompressionStream };
  vm.createContext(ctx);
  ["modules/dataio/xlsx-template.js", "modules/dataio/zip-pack.js"].forEach(f => vm.runInContext(JS(f), ctx, { filename: f }));
  const XT = ctx.XlsxTemplate, ZP = ctx.ZipPack;
  const big = "<row>" + "<c r=\"A1\" t=\"s\"><v>12</v></c>".repeat(4000) + "</row>", small = "<x/>";
  const img = new Uint8Array(5000); for (let i = 0; i < img.length; i++) img[i] = (i * 2654435761) >>> 24;   // 거의 안 줄어드는 바이트
  const src = XT.zip([{ name: "xl/worksheets/sheet1.xml", data: big }, { name: "a.xml", data: small }, { name: "media/p.bin", data: img }]);
  const out = await ZP.compress(src), files = await XT.unzip(new Uint8Array(await out.arrayBuffer()));
  const dec = n => new TextDecoder().decode(files[n]);
  eq("zip: compressed file is much smaller, same content, small and incompressible parts kept as is, type kept",
    [out.size < src.size / 10, dec("xl/worksheets/sheet1.xml") === big, dec("a.xml") === small, files["media/p.bin"].length === img.length && files["media/p.bin"].every((b, i) => b === img[i]), out.type === src.type],
    [true, true, true, true, true]);
  const again = await ZP.compress(out), notZip = new Blob(["hello"]);
  eq("zip: an already compressed or non-zip file is returned unchanged", [again === out, (await ZP.compress(notZip)) === notZip], [true, true]);
}

// ---- 주간보고 VOC (Metrics.vocWeekly): 신규(진행 제외) 모두 · 진행중은 심각도 → 지연 순 3건 + 생략 수 · 차주 = 미결 3건 ----
{
  const { Metrics: M } = load();
  const V = [
    { id: "p1", regDate: "2027-05-01", status: "진행" },
    { id: "p2late", regDate: "2027-05-02", status: "진행", dueDate: "2027-06-01" },
    { id: "p3sev", regDate: "2027-05-03", status: "진행", priority: "긴급" },
    { id: "p4", regDate: "2027-05-04", status: "진행" },
    { id: "wait", regDate: "2027-05-05", status: "진행전" },
    { id: "new1", regDate: "2027-06-05", status: "진행전" },
    { id: "new2sev", regDate: "2027-06-06", status: "진행", judge: "결함", severity: "치명" },
    { id: "done", regDate: "2027-05-03", status: "완료", doneDate: "2027-06-07" },
    { id: "del", regDate: "2027-06-05", status: "삭제" }
  ];
  const w = M.vocWeekly(V, "2027-06-04", "2027-06-10", "2027-06-08");
  const ids = l => l.map(v => v.id).join(",");
  eq("voc weekly: new = this week and not in progress; in progress (new ones too) top 3 by severity then delay, rest omitted; next = open top 3; done this week",
    [ids(w.fresh), ids(w.prog), w.progMore, ids(w.next), w.nextMore, w.newN, w.progN, w.restN, w.doneN],
    ["new1", "p3sev,new2sev,p2late", 2, "p3sev,new2sev,p2late", 4, 1, 5, 2, 1]);
  eq("voc weekly: nothing to report when there is no VOC", M.vocWeekly([{ status: "완료", regDate: "2027-01-01" }], "2027-06-04", "2027-06-10", "2027-06-08").total, 0);
}

// ---- PPT 표 (ExecDeck): 글자 줄 수 · 칸 맞춤 · 넘김 행 수 ----
{
  const ctx = load({});
  vm.runInContext(JS("modules/report/exec-deck.js") + ";this.ExecDeck = ExecDeck;", ctx, { filename: "exec-deck.js" });
  const X = ctx.ExecDeck, P = (text, size = 8.5) => ({ text, size, bold: false });
  eq("ppt table: line count (short = 1, long Korean wraps, newline adds a line)",
    [X.textLines("계획", 8.5, 1), X.textLines("가나다라마바사 아자차카 타파하 가나다라마바사 아자차카 타파하", 8.5, 1) >= 3, X.textLines("a\nb", 8.5, 1)], [1, true, 2]);
  const long = P("가나다라마바사아자차카타파하 ".repeat(6));
  eq("ppt table: cell height grows with the text (nothing is cut)", [X.cellNeed([long], 2) > X.cellNeed([P("짧음")], 2) * 3, X.cellNeed([P("짧음")], 2) <= X.rowMin(8.5) + 0.01], [true, true]);
  const sp = X.splitParas([P("머리"), long, P("끝")], 2, X.lineH(8.5) * 3 + 0.001);
  eq("ppt table: text box split at a line boundary — all words kept, rest continues",
    [sp.head.length, sp.rest.length, (sp.head[1].text + sp.rest[0].text).replace(/\s+/g, "") === long.text.replace(/\s+/g, ""), sp.rest[1].text], [2, 2, true, "끝"]);
  eq("ppt table: rows that fit under maxY", [X.fitRows(1, 0.3, [{ h: 0.3 }, { h: 0.3 }, { h: 0.3 }], 2.0), X.fitRows(1, 0.3, [{ h: 0.3 }], 1.2)], [2, 0]);
}

// ---- PPT 일정 눈금 (ExecDeck.timeAxis): 실제 기간의 달 · 분기 · 연도 ----
{
  const ctx = load({});
  vm.runInContext(JS("modules/report/exec-deck.js") + ";this.ExecDeck = ExecDeck;", ctx, { filename: "exec-deck.js" });
  const X = ctx.ExecDeck, D = s => Date.parse(s + "T00:00:00Z");
  const a = X.timeAxis(D("2027-01-01"), D("2027-12-31"));
  eq("timeAxis: one year = months + year quarters", [a.unit, a.cells.length, a.cells[0].label, a.cells[11].label, a.groups.map(g => g.label).join()],
    ["M", 12, "1월", "12월", "2027 Q1,2027 Q2,2027 Q3,2027 Q4"]);
  const b = X.timeAxis(D("2027-03-15"), D("2029-02-28"));
  eq("timeAxis: two years from mid-March = quarters + years (not fixed Jan–Dec)", [b.unit, b.groups.map(g => g.label).join(), b.cells[1].label, Math.abs(b.cells[b.cells.length - 1].x1 - 1) < 1e-9],
    ["Q", "2027,2028,2029", "Q2", true]);
}

// ---- 외부 의존 (Metrics.depView · depWarn · depRelink) ----
{
  const ctx = load({});
  vm.runInContext(JS("common/util/text-util.js") + JS("common/util/text-util.js") + JS("common/util/day-util.js") + JS("common/calc/metrics.js") + ";this.Metrics = Metrics;", ctx, { filename: "metrics.js" });
  const M = ctx.Metrics;
  const wbs = [{ id: "2.3.2.2", pStart: "2027-08-02", _uid: "u1" }, { id: "4.3.2.1", pStart: "2027-08-09", _uid: "u2" }];
  const cfg = { holidays: [{ date: "2027-07-30" }] };
  const R = M.depRules(cfg);
  // 기본: 「미확인」 끔(0) · 필요일 여유 0 (필요일은 직접 넣는 것이 기본)
  eq("dep rules: defaults (unchecked off, lead 0) and bad values fall back", [R.leadDays, R.warnDays, R.staleDays, M.depRules({ depRules: { leadDays: "x", warnDays: 3, cats: [] } }).warnDays, M.depRules({ depRules: { cats: ["A"] } }).cats.join()],
    [0, 7, 0, 3, "A"]);
  eq("dep warning: no 「unchecked」 by default", M.depView([{ status: "요청", dir: "받음", tasks: "", checkedAt: "2027-01-01", needManual: true, needDate: "2027-09-01" }], wbs, cfg, "2027-06-04")[0].warn.code, "ok");
  const cfgX = Object.assign({}, cfg, { depRules: { leadDays: 5, staleDays: 14 } });   // 여유 · 미확인을 켠 프로젝트
  const v = d => M.depView([d], wbs, cfgX, "2027-06-04")[0];
  const base = { status: "요청", dir: "받음", tasks: "4.3.2.1, 2.3.2.2", checkedAt: "2027-06-01" };
  // 08-02(월) − 5 근무일, 07-30(금) 공휴일 → 07-29 · 07-28 · 07-27 · 07-26 · 07-23
  eq("dep need date: earliest linked Task start − 5 workdays (weekend · holiday skipped)", [v(base).need, v(base).auto.from.id], ["2027-07-23", "2.3.2.2"]);
  eq("dep need date: manual wins · provide direction has no auto", [v(Object.assign({}, base, { needManual: true, needDate: "2027-07-01" })).need, v(Object.assign({}, base, { dir: "제공", needDate: "2027-06-30" })).need], ["2027-07-01", "2027-06-30"]);
  const w = d => v(Object.assign({}, base, d)).warn.code;
  eq("dep warning: late > caution (promise later · within 7 days) > unchecked (14 days) > ok; done · cancelled none",
    [w({ needManual: true, needDate: "2027-06-03" }), w({ promiseDate: "2027-07-30" }), w({ needManual: true, needDate: "2027-06-11" }), w({ needManual: true, needDate: "2027-06-12" }),
      w({ checkedAt: "2027-05-21" }), w({ checkedAt: "2027-05-22" }), w({ checkedAt: "", createdAt: "2027-05-01" }), w({ status: "완료", needManual: true, needDate: "2027-06-01" }), w({ status: "취소" })],
    ["late", "warn", "warn", "ok", "stale", "ok", "stale", "none", "none"]);
  const st = M.depStats(M.depView([Object.assign({}, base, { needManual: true, needDate: "2027-06-01" }), base, Object.assign({}, base, { status: "완료" })], wbs, cfg, "2027-06-04"));
  eq("dep stats: open = not done/cancelled, counts by warning and status", [st.total, st.open, st.late, st.ok, st.byStatus["요청"], st.byStatus["완료"]], [3, 2, 1, 1, 2, 1]);
  // 기준일 06-04(금), 이번 주 끝 06-10 → 지남 · 이번 주(~06-10) · 다음 주(~06-17) · 2~4주(~07-08) · 그 뒤, 필요일 없음 따로, 완료는 빠짐
  const nd = n => Object.assign({}, base, { needManual: true, needDate: n });
  const bk = M.depBuckets(M.depView([nd("2027-06-03"), nd("2027-06-04"), nd("2027-06-10"), nd("2027-06-11"), nd("2027-06-17"), nd("2027-06-18"), nd("2027-07-08"), nd("2027-07-09"),
    Object.assign({}, base, { tasks: "" }), Object.assign(nd("2027-06-05"), { status: "완료" })], wbs, cfg, "2027-06-04"), "2027-06-04", "2027-06-10");
  eq("dep buckets: need date by week from the reference date", ["past", "thisWeek", "nextWeek", "weeks2to4", "later", "noDate"].map(k => bk[k].length), [1, 2, 2, 2, 1, 1]);
  // WBS 번호가 바뀌면 (2.3.2.2 → 2.3.3.1) uid 로 따라감, uid 없던 예전 자료는 예전 ID 로
  const t1 = { id: "2.3.3.1", _uid: "u1" }, t2 = { id: "4.3.2.1", _uid: "u2" };
  const byOld = new Map([["2.3.2.2", t1], ["4.3.2.1", t2]]), byUid = new Map([["u1", t1], ["u2", t2]]);
  const d1 = { tasks: "2.3.2.2", taskUids: ["u1"] }, d2 = { tasks: "2.3.2.2, 4.3.2.1" }, d3 = { tasks: "9.9", taskUids: ["gone"] };
  M.depRelink([d1, d2, d3], byOld, byUid);
  const d4 = { tasks: "9.9" }, d5 = { tasks: "2.3.3.1, 7.1", taskUids: ["u1", "far"] };
  M.depRelink([d4], byOld, byUid); M.depRelink([d5], byOld, byUid, true);
  eq("dep relink: follows renumbered Tasks by uid, then by old ID; a deleted Task is dropped, an unknown number without key kept, and with a partial view nothing is dropped",
    [d1.tasks, d2.tasks, d2.taskUids.join(), d3.tasks, d4.tasks, d5.tasks, d5.taskUids.join()], ["2.3.3.1", "2.3.3.1, 4.3.2.1", "u1,u2", "", "9.9", "2.3.3.1, 7.1", "u1,far"]);
}

// ---- WBS 엑셀 편집: 줄 묶음 (순서 + 레벨 = 트리) ----
{
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(JS("modules/wbs/wbs-sheet-rows.js"), ctx);
  const R = ctx.WbsSheetRows, mk = lv => lv.map((l, i) => ({ _uid: "u" + i, level: l, system: "S" })), ids = r => r && r.map(x => x._uid.slice(1)).join("");
  const T = [1, 2, 3, 4, 4, 3, 2, 3];   // 0 / 1 > 2 > 3 4, 5 / 6 > 7
  eq("sheet rows: a picked parent brings its children, once", [R.withKids(mk(T), ["u2"]).join(), R.withKids(mk(T), ["u1", "u3"]).join()], ["2,3,4", "1,2,3,4,5"]);
  eq("sheet rows: insert below a parent becomes its first child, below a leaf a sibling; never above L1", [R.slot(mk(T), 2, true), R.slot(mk(T), 4, true), R.slot(mk(T), 5, false), R.slot(mk(T), 0, false)], [{ at: 3, level: 4 }, { at: 5, level: 4 }, { at: 5, level: 3 }, null]);
  eq("sheet rows: copied levels stay when they fit, otherwise shift together within L2-L5", [R.fit([3, 4], 4, 4), R.fit([4, 5], 2, 3), R.fit([1, 2], 3, 3)], [[3, 4], [3, 4], [3, 4]]);
  const a = mk(T), b = mk([1, 2, 3, 4, 5]);
  eq("sheet rows: level change moves the subtree; refused beyond L5 or for L1", [R.shift(a, ["u2"], 1), a.map(x => x.level).join(""), R.shift(b, ["u3"], 1), R.shift(b, ["u0"], 1), b.map(x => x.level).join("")], [true, "12455323", false, false, "12345"]);
  eq("sheet rows: move swaps whole blocks under the same parent only", [ids(R.move(mk(T), ["u2"], 1)), ids(R.move(mk(T), ["u5"], -1)), ids(R.move(mk(T), ["u6"], -1)), R.move(mk(T), ["u2"], -1), R.move(mk(T), ["u5"], 1)], ["01523467", "01523467", "06712345", null, null]);
}

// ---- WBS 엑셀 편집: 사람마다 정한 열 순서 ----
{
  const store = {}, ctx = { window: {}, console, document: { querySelectorAll: () => [] }, ExcelSync: { TAB_SCHEMAS: { wbs: null }, HEADER_ALIASES: {} }, I18N: { t: x => x },
    AuthManager: { currentUser: { empNo: "p1" } }, AppStore: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } } };
  vm.createContext(ctx);
  vm.runInContext(JS("modules/wbs/wbs-cols.js") + ";" + JS("modules/wbs/wbs-sheet-cols.js"), ctx);
  eq("levelOfId: depth of the number", ["2.1.3", "S-1.2", "4", "", "가나"].map(x => ctx.WbsCols.levelOfId(x)), [3, 2, 1, 0, 0]);
  const C = ctx.WbsSheetCols, show = l => l.map(x => x.k || "(" + x.as + ")").join(" "), all = ctx.WbsCols.SHEET;
  const r = C.fromHeader([["2027 사업 WBS", "", ""], ["No", "Level", "작업명", "담당", "시작일", "종료일", "산출물", "비고", "", "진척률", ""]], C.base());
  eq("column order: header row of the user's form (below a title row) sets the order; unknown · second same-meaning columns are skipped, missing fields go last",
    [show(r.list), r.found, r.total], ["(No) level name owner pStart pEnd output (비고) () aProg id system weightScore reqId aStart aEnd pred", 7, 10]);
  eq("column order: fewer than two known names = not a header", C.fromHeader([["a", "Task", "b"]], C.base()), null);
  C._list = [{ k: "", as: "업무명" }].concat(C.base()); C.render = () => {}; C.assign(0, "name");
  const cols = C.cols(C._list);
  eq("column order: a skipped column chosen as a field takes its place, and its own name is recognised later", [show(C._list).startsWith("name id level system weightScore"), C._list.length, C.match(["ID", "업무명"], cols)], [true, 14, [1, 0]]);
  C.store(C._list); const mine = show(C.load()); ctx.AuthManager.currentUser = { empNo: "p2" }; const other = C.isBase(C.load());
  ctx.AuthManager.currentUser = { empNo: "p1" }; C.store(C.base());
  eq("column order: kept per person; the default order leaves nothing stored", [mine.split(" ")[0], other, Object.keys(store)], ["name", true, []]);
  eq("column order: a damaged setting still has every field once", [show(C.clean([{ k: "pred" }, { k: "zz" }, { k: "pred" }, null, { k: "", as: "x" }])), C.clean("bad").length], ["pred () (x) " + all.filter(k => k !== "pred").join(" "), 14]);
}

// ---- 목록 표의 실행 취소: 그 일이 바꾼 칸만 되돌림 ----
{
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(JS("core/grid-paste-rows.js"), ctx);
  const D = ctx.RowDiff, cp = x => JSON.parse(JSON.stringify(x)), before = [{ _uid: "a", t: "1", s: "x" }, { _uid: "b", t: "2" }, { _uid: "c", t: "3" }];
  const now = cp(before); now.splice(1, 1); now[0].t = "9"; now[0].n = 1; now.splice(1, 0, { _uid: "z", t: "new" });
  const d = D.make(before, now);
  now[0].s = "typed later"; now[2].t = "typed later";
  eq("row undo: added, removed and changed cells revert; cells typed afterwards stay", D.revert(now, d), [{ _uid: "a", t: "1", s: "typed later" }, { _uid: "b", t: "2" }, { _uid: "c", t: "typed later" }]);
  eq("row undo: neighbouring removed rows return in order; no difference = nothing to undo", [D.revert([], D.make(before, [])).map(r => r._uid).join(""), D.make(before, cp(before))], ["abc", null]);
}

// ---- 0.9.66 점검에서 찾은 계산 오류 (고친 뒤 다시 생기지 않게) ----
{
  const T = (id, level, o) => Object.assign({ _uid: id + (o && o.system || "A"), id, level, system: "A", name: id, weight: 1, pStart: "2027-01-01", pEnd: "2027-01-10", aProg: 0 }, o);
  const cfg = o => Object.assign({ reportDate: "2027-01-10", projectStartDate: "2027-01-01", projectEndDate: "2027-12-31", holidays: [] }, o);
  const calc = (rows, o) => { const c = load({ projectConfig: cfg(o), subsystemsMeta: [{ name: "A", code: "A" }] }), E = c.WBSEngine; E.markLeafNodes(rows); E.calculatePlanProgress(rows, c.projectConfig.reportDate); E.rollup(rows); return { c, E, rows }; };
  const st = (o, gap, rep) => { const r = calc([T("1", 1, o)], { delayGap: gap, reportDate: rep || "2027-01-10" }); return r.E.getTaskStatus(r.rows[0], r.c.projectConfig.reportDate).code; };
  eq("due day: compared with that day's plan (100) — 99 is late, 99.1 is not until the next day; an entered actual end changes nothing",
    [st({ aProg: 100 }), st({ aProg: 99 }), st({ aProg: 99.1 }), st({ aProg: 99.1 }, 1, "2027-01-11"), st({ aProg: 85, aEnd: "2027-01-10" }), st({ aProg: 99.1, aEnd: "2027-01-10" }, 1, "2027-01-11")], ["completed", "delayed", "progress", "delayed", "delayed", "delayed"]);
  eq("a gap of 5 set in the project: 96 on the due day is in progress, 95 is late", [st({ aProg: 96 }, 5), st({ aProg: 95 }, 5)], ["progress", "delayed"]);
  const long = { pStart: "2027-01-10", pEnd: "2027-12-31" };
  eq("in progress = some actual, or the planned start day has come; an entered actual start with 0% done is not a start",
    [st(long), st(long, 1, "2027-01-09"), st(Object.assign({ aProg: 1 }, long), 1, "2027-01-09"), st(Object.assign({ aStart: "2027-01-08" }, long), 1, "2027-01-09")], ["progress", "ready", "progress", "ready"]);
  eq("due day: the plan itself still shows 100%", calc([T("1", 1)]).rows[0].pProg, 100);
  eq("gap 0: behind by any amount is late, on plan and not started yet are not",
    [st({ aProg: 40 }, 0, "2027-01-05"), st({ aProg: 50 }, 0, "2027-01-05"), st({ pStart: "2027-02-01", pEnd: "2027-02-10" }, 0)], ["delayed", "progress", "ready"]);
  const r300 = calc([T("1", 1)].concat(Array.from({ length: 300 }, (_, i) => T(`1.${i + 1}`, 2, { aProg: i ? 100 : 0 }))), {});
  eq("rounding: 299 of 300 done is 99.7%, not 100%", [r300.rows[0].aProg, r300.E.getTaskStatus(r300.rows[0], "2026-12-01").code], [99.7, "progress"]);
  const E = load({ projectConfig: cfg({ progressBasis: "BUSINESS" }) }).WBSEngine;
  eq("business days: Mon-Fri is 5 days, one Friday is 1, a weekend counts as at least 1",
    [["2027-01-04", "2027-01-08"], ["2027-01-08", "2027-01-08"], ["2027-01-09", "2027-01-10"]].map(([a, b]) => E.taskDays({ pStart: a, pEnd: b })), [5, 1, 1]);
  eq("id prefix: spaces and commas cannot split a predecessor list", ["MES 01", "A,B", " X- "].map(v => E.idCode(v)), ["MES_01", "A_B", "X"]);
  const l2 = [T("V1.2-1", 1), T("V1.2-1.1", 2), T("V1.2-1.1.3", 3)];
  eq("phase of a task whose code contains a dot", (E._l2Of(l2[2], l2) || {}).id, "V1.2-1.1");
  const two = [T("", 1), T("", 2, { _uid: "b" }), T("", 1, { _uid: "c" }), T("", 2, { _uid: "d" }), T("", 3, { _uid: "e" })];
  E.sortAndAutoNumber(two);
  eq("second level-1 row of a subsystem moves down with everything below it", two.map(t => t.level), [1, 2, 2, 3, 4]);
  eq("weeks: a ten-year project is not cut at 280 weeks", E.getProjectWeeks("2027-01-01", "2036-12-31", 1).length > 520, true);
  const nb = calc([T("1", 1, { name: 2027 }), T("1.1", 2, { name: 100 })]);
  eq("numeric names from Excel do not stop the calculation", nb.E.sortAndAutoNumber(nb.rows) !== null && nb.rows.length, 2);
  const M = load({ projectConfig: cfg() }).Metrics;
  eq("defects: only the list that was passed is counted", M.hasTestStage([], "2027-01-10"), false);
  // 시간대: 미국 · 뉴질랜드 PC 에서도 같은 요일 · 같은 진척 (예전에는 하루 밀림)
  const was = process.env.TZ, per = ["Asia/Seoul", "America/New_York", "Pacific/Auckland"].map(z => {
    process.env.TZ = z;
    const x = calc([T("1", 1, { pStart: "2027-03-01", pEnd: "2027-04-30" })], { reportDate: "2027-04-01", progressBasis: "BUSINESS" });
    return JSON.stringify([x.rows[0].pProg, x.rows[0]._effDays, x.E.getProjectWeeks("2027-03-01", "2027-03-31", 1).map(w => [w.start, w.end])]);
  });
  process.env.TZ = was;
  eq("time zone: plan, days and weeks are the same on a PC in Korea, the US and New Zealand", [per[1] === per[0], per[2] === per[0]], [true, true]);
}

// ---- 규칙 시험: 무작위 자료 300벌씩 (tools/tests/unit/invariants.js) ----
require("./invariants.js").run().forEach(x => eq("rule: " + x.name, x.bad, null));

// ---- 영어 사전: 코드의 I18N.t("…") · I18N.tf("…") 한국어 문구는 모두 사전(exact 또는 templates)에 있어야 함 ----
{
  const ctx = load({});
  vm.runInContext(fs.readFileSync(path.join(ROOT, "static/js/common/i18n-en.js"), "utf8").replace(/^(const|let) /mg, "var ") + ";this.E = I18N_EN;", ctx, { filename: "i18n-en.js" });
  const ex = ctx.E.exact, tp = ctx.E.templates, files = [], miss = [];
  const walk = d => fs.readdirSync(d).forEach(f => { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.js$/.test(f) && !/i18n-en|sample-snapshot|initial-data|report-viewer-template/.test(f)) files.push(p); });
  walk(path.join(ROOT, "static/js"));
  if (fs.existsSync(path.join(ROOT, "workgroup/webapp/static/js"))) walk(path.join(ROOT, "workgroup/webapp/static/js"));
  files.forEach(f => {
    const s = fs.readFileSync(f, "utf8"), re = /I18N\.(t|tf)\(\s*"((?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = re.exec(s))) {
      const k = m[2].replace(/\\"/g, '"').replace(/\\n/g, "\n"), kk = k.replace(/\s+/g, " ").trim();
      if (/[가-힣]/.test(k) && !(kk in ex) && !(k in tp) && !(kk in tp)) miss.push(path.relative(ROOT, f) + ": " + kk);
    }
  });
  eq("i18n: every Korean I18N.t / I18N.tf string in code has an English entry (exact or templates)", miss.slice(0, 60), []);
}

// ---- 계산 정답표 (docs/ops — 사용자가 채워 돌려주고 규칙을 확인한 값, 기준일 2027-06-11): [계획, 실적, 상태]
{
  const J = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../docs/ops/계산정답표_확인용프로젝트.json"), "utf8")).data;
  const c = load({ projectConfig: J.projectConfig, subsystemsMeta: J.subsystemsMeta }), E = c.WBSEngine, rows = J.wbsData, D = J.projectConfig.reportDate, M = c.Metrics;
  c.wbsData = rows; E.markLeafNodes(rows); E.calculatePlanProgress(rows, D); E.rollup(rows);
  const WANT = { "1": [56.4, 50, "지연"], "1.1": [100, 100, "완료"], "1.2": [60.7, 50, "지연"], "1.3": [0, 0, "진행전"],
    "2": [57.3, 49.9, "지연"], "2.1": [100, 100, "완료"], "2.2": [74.7, 59.7, "지연"], "2.2.1": [83.6, 69.1, "지연"], "2.2.1.1": [100, 100, "완료"], "2.2.1.2": [78.8, 60, "지연"], "2.2.2": [36.7, 20, "지연"], "2.3": [0, 0, "진행전"],
    "3": [52, 45.2, "지연"], "3.1": [100, 95.8, "지연"], "3.1.1": [100, 100, "완료"], "3.1.2": [100, 90, "지연"], "3.2": [44, 33, "지연"], "3.2.1": [57.6, 45, "지연"], "3.2.2": [15.2, 10, "지연"], "3.2.3": [100, 0, "지연"], "3.2.4": [36.7, 50, "진행"], "3.3": [0, 0, "진행전"] };
  const at = id => rows.find(t => t.id === id);
  eq("answer sheet: plan, actual and status of every row", Object.fromEntries(Object.keys(WANT).map(id => { const t = at(id); return [id, [t.pProg, t.aProg, E.getTaskStatus(t, D).label]]; })), WANT);
  const wp = E.weightedProgress(rows.filter(t => t.level === 1));
  eq("answer sheet: total plan, actual, rate; subsystem rates; delayed Tasks", [wp.plan, wp.actual, wp.rate, ...["MES", "QMS", "PMO"].map(n => E.sysProgress(n, rows).rate),
    rows.filter(t => t.isLeaf && E.getTaskStatus(t, D).code === "delayed").length], [55.2, 48, 87, 87.1, 86.9, 88.7, 7]);
}

pwdHashTests().catch(e => { fail++; console.log("  [FAIL] password hash tests threw", e); }).then(() => meetingTemplateTests()).catch(e => { fail++; console.log("  [FAIL] meeting template tests threw", e); }).then(() => zipPackTests()).catch(e => { fail++; console.log("  [FAIL] zip pack tests threw", e); }).then(() => {
  console.log(`Unit: ${pass} / ${pass + fail} passed`);
  process.exit(fail ? 1 : 0);
});

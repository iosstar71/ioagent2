// 규칙 시험 — 무작위로 만든 자료 수백 벌에서 「늘 지켜져야 하는 것」만 확인 (기능 하나하나가 아니라 규칙이 깨지는 경우를 찾음)
//   node tools/tests/unit/invariants.js [시작 번호]   (run_unit.js 가 함께 돌림. 실패하면 그 번호가 나오고, 같은 번호로 다시 재현됨)
// 오류를 고칠 때마다 그 오류가 어긴 규칙을 여기에 한 줄로 더한다.
"use strict";
process.env.TZ = process.env.TZ || "Asia/Seoul";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..", "..", "..");
const JS = p => fs.readFileSync(path.join(ROOT, "static/js", p), "utf8").replace(/^(const|let) /mg, "var ");
const cp = v => JSON.parse(JSON.stringify(v));

function rnd(seed) { let s = seed >>> 0 || 1; const f = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; f.int = n => Math.floor(f() * n); f.pick = a => a[f.int(a.length)]; return f; }

function engine() {
  const ctx = { window: {}, console, projectConfig: { reportDate: "2027-06-15", projectStartDate: "2027-01-01", projectEndDate: "2027-12-31", holidays: [{ date: "2027-05-05" }] }, subsystemsMeta: [{ name: "A", code: "A" }, { name: "B", code: "B" }], APP_CONFIG: {} };
  vm.createContext(ctx);
  ["common/util/text-util.js", "common/util/day-util.js", "common/util/num-util.js", "common/calc/metrics.js", "modules/wbs/baseline.js", "modules/wbs/wbs-engine.js", "modules/wbs/wbs-presets.js", "modules/wbs/wbs-pred.js", "modules/wbs/wbs-weight.js", "modules/wbs/wbs-number.js", "modules/wbs/phase-map.js", "common/calc/progress.js", "core/server-rules.js", "common/calc/week-actual.js", "core/row-merge.js"].forEach(f => vm.runInContext(JS(f), ctx, { filename: f }));
  return ctx;
}

// 무작위 WBS: 서브시스템 둘 · 레벨 1~5 · 일정 · 실적
function makeWbs(r, ctx) {
  const rows = [];
  ["A", "B"].forEach(sys => {
    let level = 1;
    for (let i = 0, n = 5 + r.int(25); i < n; i++) {
      level = i === 0 ? 1 : Math.min(5, Math.max(1, r.pick([level, level, level + 1, level + 1, level - 1, 2, 3])));
      const s = ctx.DayUtil.addDays("2027-01-01", r.int(300));
      rows.push({ _uid: `${sys}${i}`, id: "", level, system: sys, name: `${sys} ${i}`, weight: r.pick([0, 1, 5, 10, 33.3]), pStart: r.int(12) ? s : "", pEnd: r.int(12) ? ctx.DayUtil.addDays(s, r.int(60)) : "", aProg: r.pick([0, 0, 30, 99, 100, 100]) });
    }
  });
  return rows;
}
function calc(ctx, rows) {
  const E = ctx.WBSEngine;
  E.sortAndAutoNumber(rows); E.markLeafNodes(rows); E.calculatePlanProgress(rows, ctx.projectConfig.reportDate); E.rollup(rows);
  return rows;
}
const childrenOf = (rows, i) => { const out = []; for (let j = i + 1; j < rows.length && rows[j].system === rows[i].system && rows[j].level > rows[i].level; j++) out.push(rows[j]); return out; };

// 확정한 주의 WBS 를 무작위로 고침: 실적 · 날짜를 적고, Task 를 더하고 · 나누고 · 옮기고 · 지움 → { prev 저장본, rows 고친 것, recs 기록, week }
function confirmedEdit(r, ctx) {
  const week = "2027-06-20", day = n => ctx.DayUtil.addDays("2027-06-01", n), blank = t => { if (!r.int(4)) ["aStart", "aEnd"].forEach(f => { if (!t[f]) delete t[f]; }); return t; };
  const pct = () => r.pick([0, 0, 10, 50, 99.5, 100]), task = (u, id, a) => blank({ _uid: u, id, system: "A", aProg: a, aStart: a ? day(r.int(9)) : "", aEnd: a === 100 ? day(10 + r.int(9)) : "" });
  let prev = [task("p", "1", 0)];
  for (let i = 1, n = 2 + r.int(3); i <= n; i++) { prev.push(task("g" + i, "1." + i, pct())); for (let j = 1, m = r.int(4); j <= m; j++) prev.push(task(`t${i}${j}`, `1.${i}.${j}`, pct())); }
  const rec = (rows, recs, w, now) => ctx.WeekActual.record({ wbs: rows, rows: recs, systems: ["A"], week: w, now, who: "x" }).rows;
  let recs = rec(prev, [], ctx.DayUtil.addDays(week, -7), "2027-06-13 09:00:00");
  prev = prev.map(t => (r.int(3) ? t : Object.assign({}, t, { aProg: pct() })));
  recs = rec(prev, recs, week, "2027-06-18 09:00:00");
  let last = recs.find(x => x.week === week);
  if (!last) recs.push(last = { id: "W", system: "A", week, v: {} });
  last.confirmAt = "2027-06-18 10:00:00";
  const rows = cp(prev);
  for (let n = 1 + r.int(5), k = 0; n--; k++) {
    const t = rows[1 + r.int(rows.length - 1)], what = r.int(5);
    if (!t) break;
    if (what === 0) Object.assign(t, { aProg: pct(), aStart: r.pick(["", day(3)]), aEnd: r.pick(["", day(5)]) });
    else if (what === 1) rows.push(task("n" + k, "1." + (20 + k), pct()));
    else if (what === 2) rows.push(task("s" + k, `${t.id}.${30 + k}`, pct()), task("z" + k, `${t.id}.${40 + k}`, 0));
    else if (what === 3) { const to = rows[1 + r.int(rows.length - 1)]; if (to !== t && !to.id.startsWith(t.id + ".")) { const from = t.id, id = `${to.id}.${50 + k}`; rows.forEach(x => { if (x.id === from || x.id.startsWith(from + ".")) x.id = id + x.id.slice(from.length); }); } }
    else if (rows.length > 2) { const id = t.id; for (let i = rows.length; i--;) if (rows[i].id === id || rows[i].id.startsWith(id + ".")) rows.splice(i, 1); }
  }
  return { prev, rows, recs, week };
}

const RULES = {
  "WBS: numbers are unique, recalculating changes nothing, no row is lost"(r, ctx) {
    const src = makeWbs(r, ctx), a = calc(ctx, cp(src)), b = calc(ctx, cp(a)), strip = l => l.map(t => [t._uid, t.id, t.pProg, t.aProg, t.pStart, t.pEnd]);
    if (a.length !== src.length || new Set(a.map(t => t._uid)).size !== src.length) return "rows lost";
    if (new Set(a.map(t => t.system + "|" + t.id)).size !== a.length) return "duplicate number";
    if (JSON.stringify(strip(a)) !== JSON.stringify(strip(b))) return "second calculation differs";
  },
  "WBS: a parent is 100% only when every counted child is, and stays between its children"(r, ctx) {
    const a = calc(ctx, makeWbs(r, ctx));
    for (let i = 0; i < a.length; i++) {
      const kids = childrenOf(a, i).filter(t => t.isLeaf);
      if (!kids.length) continue;
      const val = t => (ctx.WBSEngine.planned(t) ? +t.aProg || 0 : 0), v = kids.map(val), p = +a[i].aProg || 0;
      if (p < Math.min(...v) - 1 || p > Math.max(...v)) return `${a[i].id} ${p} not within ${v}`;
      if (p === 100 && kids.some(t => val(t) < 100 && t._adjPct > 0)) return `${a[i].id} shows 100 with an unfinished counted child`;   // 가중치 0 은 「빠짐」이라 셈하지 않음
      if (!Number.isFinite(p) || !Number.isFinite(+a[i].pProg)) return `${a[i].id} not a number`;
    }
  },
  "WBS: a parent's dates are the earliest and latest of its dated children, blank when none has a date"(r, ctx) {
    const src = makeWbs(r, ctx), blank = r.int(3) === 0;
    src.forEach(t => { if (blank) t.pStart = t.pEnd = ""; });
    const a = calc(ctx, src);
    for (let i = 0; i < a.length; i++) {
      const all = childrenOf(a, i).filter(t => t.isLeaf), kids = ctx.WBSEngine.tasksOf(all), s = kids.map(t => t.pStart).filter(Boolean).sort(), e = kids.map(t => t.pEnd).filter(Boolean).sort();
      if (all.length && (a[i].pStart !== (s[0] || "") || a[i].pEnd !== (e.pop() || ""))) return `${a[i].id} ${a[i].pStart}~${a[i].pEnd}`;
    }
  },
  "status: done is never delayed; past the end date and not done is always delayed; late is judged by the plan shown for that day, whatever the actual start and end dates say; once the plan has begun it is never 'not started'"(r, ctx) {
    const a = calc(ctx, makeWbs(r, ctx)), D = ctx.projectConfig.reportDate;
    if (a.some(x => x.isLeaf && !ctx.WBSEngine.planned(x) && ctx.WBSEngine.getTaskStatus(x, D).code !== "none")) return "a Task without planned dates has a status";
    for (const t of ctx.WBSEngine.tasksOf(a)) {
      const s = ctx.WBSEngine.getTaskStatus(t, D).code, p = +t.aProg || 0;
      if (p >= 100 && s !== "completed") return `${t.id} 100 is ${s}`;
      if (p < 100 && t.pEnd && t.pEnd < D && s !== "delayed") return `${t.id} past end is ${s}`;
      const gap = Math.round((t.pProg - p) * 10) / 10;
      if (p < 100 && gap >= 1 && s !== "delayed") return `${t.id} ${gap} behind is ${s}`;
      if (p < 100 && gap < 1 && !(t.pEnd && t.pEnd < D) && s === "delayed") return `${t.id} ${gap} behind is late`;
      if (s === "ready" && (p > 0 || (t.pStart && t.pStart <= D))) return `${t.id} started but ${s}`;
      if (ctx.WBSEngine.getTaskStatus(Object.assign({}, t, { aStart: t.aStart ? "" : D, aEnd: t.aEnd ? "" : D }), D).code !== s) return `${t.id} an actual date changes the status`;
    }
  },
  "S-curve: the plan on any day is the plan the banner shows on that day, calendar days or business days"(r, ctx) {
    const src = makeWbs(r, ctx), P = ctx.projectConfig, was = [P.reportDate, P.progressBasis];
    try {
      for (const basis of ["CALENDAR", "BUSINESS"]) {
        P.progressBasis = basis; P.reportDate = ctx.DayUtil.addDays("2027-01-01", r.int(364));
        const a = calc(ctx, cp(src)), roots = a.filter(t => t.level === 1), want = ctx.WBSEngine.weightedProgress(roots).raw.p;
        const [got] = ctx.WBSEngine.planSums(ctx.WBSEngine.leafShares(ctx.WBSEngine.rootShares(roots), a), [P.reportDate]);
        if (Math.abs(got - want) > 1e-6) return `${basis} ${P.reportDate}: curve ${got}, banner ${want}`;
      }
    } finally { [P.reportDate, P.progressBasis] = was; }
  },
  "progress: the phase table and the baseline's current figures are the WBS figures, whatever the weight mode or basis"(r, ctx) {
    const src = makeWbs(r, ctx), P = ctx.projectConfig, was = [P.progressBasis, P.wbsWeightMode];
    src.forEach(t => { t.weightScore = r.pick([0, 0.5, 1, 1, 2]); });
    try {
      for (const basis of ["CALENDAR", "BUSINESS"]) for (const mode of ["AUTO_SCORE", "MANUAL"]) {
        P.progressBasis = basis; P.wbsWeightMode = mode;
        const a = calc(ctx, cp(src)), T = ctx.WBSEngine.weightedProgress(a.filter(t => t.level === 1)), cur = ctx.Baseline.measure(a, { baselines: [] }, P.reportDate).cur;
        if (cur.plan !== T.plan || cur.actual !== T.actual) return `${basis} ${mode} baseline ${cur.plan}/${cur.actual}, banner ${T.plan}/${T.actual}`;
        ctx.wbsData = a;
        for (let i = 0; i < a.length; i++) {
          if (a[i].level !== 2 || a[i].isLeaf) continue;
          const v = ctx.WBSEngine.leafProgress(childrenOf(a, i).filter(t => t.isLeaf)), at = `${basis} ${mode} ${a[i].id}`;
          if (a[i].weight > 0 && ["p", "a"].some(k => Math.abs(v.raw[k] - ctx.WBSEngine.rawOf(a[i], k + "Prog")) > 0.02)) return `${at}: phase ${v.raw.p}/${v.raw.a}, WBS ${a[i].pProg}/${a[i].aProg}`;
        }
      }
    } finally { [P.progressBasis, P.wbsWeightMode] = was; }
  },
  "S-curve: a finished Task's past actual moves only on working days when the plan counts working days"(r, ctx) {
    const P = ctx.projectConfig, was = P.progressBasis, s = ctx.DayUtil.addDays("2027-01-04", 7 * r.int(20)), L = new Map([[{ pStart: s, pEnd: s, aStart: s, aEnd: ctx.DayUtil.addDays(s, 18), aProg: 100 }, 1]]);
    const at = d => ctx.WBSEngine.actualSums(L, [ctx.DayUtil.addDays(s, d)], "2027-12-31").sums[0];
    try {
      P.progressBasis = "BUSINESS"; if (at(4) !== at(6) || !(at(7) >= at(6)) || at(18) !== 100) return `${s}: Fri ${at(4)}, Sun ${at(6)}`;
      P.progressBasis = "CALENDAR"; if (!(at(6) > at(4))) return `${s}: calendar Fri ${at(4)}, Sun ${at(6)}`;
    } finally { P.progressBasis = was; }
  },
  "merge: nobody's added row or single-sided edit disappears; one side unchanged = the other side as is"(r, ctx) {
    const M = ctx.RowMerge, base = Array.from({ length: 3 + r.int(8) }, (_, i) => ({ _uid: "u" + i, id: "V" + i, title: "t" + i, owner: "o" + i, note: "", status: "진행" }));
    const edit = (rows, who) => {
      const out = cp(rows);
      for (let n = r.int(4); n--;) out[r.int(out.length)][r.pick(["title", "owner", "note", "status"])] = who + r.int(99);
      if (r.int(2)) out.splice(r.int(out.length + 1), 0, { _uid: who + "new", id: "V" + who, title: "new " + who, owner: "", note: "" });
      if (!r.int(3) && out.length > 2) out.splice(r.int(out.length), 1);
      return out;
    };
    const mine = edit(base, "m"), theirs = edit(base, "s"), by = l => new Map(l.map(x => [x._uid, x]));
    if (JSON.stringify(M.merge("vocData", base, base, theirs).rows) !== JSON.stringify(theirs)) return "mine unchanged, result differs from theirs";
    if (JSON.stringify(M.merge("vocData", base, mine, base).rows) !== JSON.stringify(mine)) return "theirs unchanged, result differs from mine";
    const res = M.merge("vocData", base, mine, theirs);
    if (res.clashes.length) return;   // 같은 칸을 둘이 고침 → 사람이 고름
    const B = by(base), R = by(res.rows), A = by(mine), S = by(theirs);
    for (const [side, l] of [["mine", mine], ["theirs", theirs]]) for (const x of l) {
      const b = B.get(x._uid), got = R.get(x._uid);
      if (!b && !got) return `${side} added ${x._uid} lost`;
      if (b) for (const f of ["title", "owner", "note", "status"]) if (x[f] !== b[f] && (!got || got[f] !== x[f])) return `${side} edit ${x._uid}.${f} lost`;
    }
    for (const b of base) if ((!A.has(b._uid) || !S.has(b._uid)) && R.has(b._uid)) return `deleted ${b._uid} came back`;
  },
  "confirmed week: whatever is typed, added, split, moved or deleted, every Task keeps its confirmed actual (new = 0, split = the Task before) and no report counts as changed"(r, ctx) {
    const A = ctx.WeekActual, c = confirmedEdit(r, ctx), k = A.keep(c.rows, c.prev, c.recs, c.week), again = A.keep(k.rows, c.prev, c.recs, c.week);
    if (again.n || JSON.stringify(again.rows) !== JSON.stringify(k.rows)) return "a second pass changes it again";
    const ix = A.index(c.recs), was = new Map(A.leaves(c.prev).map(({ t }) => [A.key(t), t]));
    for (const { t, chain } of A.leaves(k.rows)) {
      const old = was.get(chain[0]), want = old ? A.num(old.aProg) : A.at(ix, chain, c.week);
      if (A.num(t.aProg) !== want) return `${t.id} ${t._uid}: ${t.aProg}, confirmed ${want}`;
      if (old && ["aStart", "aEnd"].some(x => (t[x] || "") !== (old[x] || ""))) return `${t._uid}: date changed`;
      if (!old && A.num(t.aProg) < 100 && t.aEnd) return `${t._uid}: finish date on an unfinished Task`;
    }
    const rec = A.record({ wbs: k.rows, rows: c.recs, systems: ["A"], week: c.week, now: "9999-01-01 00:00:00", who: "x" }).rows, ix2 = A.index(rec);
    if (rec.some(x => x._upd === "9999-01-01 00:00:00")) return "the confirmed record counts as changed";
    for (const { t, chain } of A.leaves(k.rows)) if (A.at(ix2, chain, c.week) !== A.num(t.aProg)) return `${t._uid}: the record says ${A.at(ix2, chain, c.week)}, the WBS ${t.aProg}`;
  },
  "dates: written in any accepted way they read back as the same day; impossible dates are refused"(r, ctx) {
    const U = ctx.DayUtil, d = U.addDays("2024-01-01", r.int(2500)), [y, m, dd] = d.split("-");
    for (const s of [d, `${y}.${+m}.${+dd}`, `${y}년 ${+m}월 ${+dd}일`, y + m + dd, `${y.slice(2)}-${m}-${dd}`, `${d} (월)`, `${d} 09:00`]) if (U.parse(s) !== d) return `${s} -> ${U.parse(s)}`;
    if (U.addDays(U.addDays(d, 45), -45) !== d) return `${d} +45 -45`;
    for (const s of ["미정", "2026-02-31", "2026-13-01", "06/01/26", "12345678"]) if (U.parse(s) !== null) return `${s} accepted as ${U.parse(s)}`;
  }
};

function run(from = 1, rounds = 300) {
  const ctx = engine(), out = [];
  Object.keys(RULES).forEach(name => {
    let bad = null;
    for (let s = from; s < from + rounds && !bad; s++) { let why; try { why = RULES[name](rnd(s * 7919), ctx); } catch (e) { why = e.stack.split("\n").slice(0, 3).join(" "); } if (why) bad = `seed ${s}: ${why}`; }
    out.push({ name, bad });
  });
  return out;
}
module.exports = { run, engine, rnd, confirmedEdit };
if (require.main === module) {
  const res = run(parseInt(process.argv[2], 10) || 1, parseInt(process.argv[3], 10) || 300);
  res.forEach(x => console.log(x.bad ? `[FAIL] ${x.name}\n       ${x.bad}` : `[OK] ${x.name}`));
  process.exit(res.some(x => x.bad) ? 1 : 0);
}

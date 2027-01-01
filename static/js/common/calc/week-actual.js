// =============================================================================
// 주별 실적 규칙 (WeekActual) — 자료 묶음 actualsData. 화면 · SimpleL 의 서버 역할이 씀, DOM 을 쓰지 않음
//  Workgroup 서버 week_actual.py 와 같은 규칙 · 같은 결과 (공통 시험 사례 shared_rules_cases.json weekActuals)
// -----------------------------------------------------------------------------
//  행 하나 = 서브시스템 × 주: { id, system, week: 그 주의 마지막 날, v: { Task 고유 키: 실적% }, confirmAt, confirmBy, base }
//   v     그 주에 바뀐 Task 만. 어느 주의 값 = 그 주까지의 마지막 기록 (바꾸지 않은 주는 앞 주 값이 이어짐 — 프로그램이 올리지 않음)
//   confirmAt · confirmBy  그 주까지의 실적을 확정한 시각 · 사람 (WBS 의 [실적 확정]). 확정은 앞 주부터 이어지므로 마지막으로 확정한 주까지가 모두 확정 —
//         확정한 주의 실적은 잠기고, 고치려면 [확정 취소]. 사람이 누른 것만 적음 (프로그램이 짐작하지 않음)
//   base  기록을 시작한 주의 표시 = 첫 기록을 남긴 시각 — 그때의 실적을 모두 담음. 그 앞은 기록이 없어 실제 시작 · 종료일로 되짚은 값 (WBSEngine.actualSums)
// =============================================================================
var WeekActual = {
  num(v) { return ServerRules._finite(v); },
  weekEnd(iso, wsd) { return DayUtil.addDays(DayUtil.iso(DayUtil.weekStart(DayUtil.day(iso), wsd)), 6); },
  rowId(sys, week) { return `WA-${week}-${sys}`; },
  // 그 주의 행 (주 시작 요일을 바꾼 뒤에도 — 그 7일 안의 기록)
  rowOf(rows, sys, week) {
    const from = DayUtil.addDays(week, -6);
    return (rows || []).find(r => r && String(r.system || "") === sys && r.week >= from && r.week <= week) || null;
  },
  // 서브시스템 → 기록을 시작한 주
  starts(rows) {
    const out = {};
    (rows || []).forEach(r => { if (r && r.base && r.week && (!out[r.system] || r.week < out[r.system])) out[r.system] = r.week; });
    return out;
  },
  // Task 고유 키 → [[주, 실적%]] (주 순서). 서브시스템을 옮긴 Task 도 따라가게 모든 서브시스템을 함께
  index(rows) {
    const out = new Map();
    (rows || []).filter(r => r && r.v && r.week).slice().sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : 0))
      .forEach(r => Object.keys(r.v).forEach(u => { if (!out.has(u)) out.set(u, []); out.get(u).push([r.week, this.num(r.v[u])]); }));
    return out;
  },
  // 그날까지의 마지막 값 — 자기 기록이 없으면 가장 가까운 위 Task(나누기 전 Task)의 기록, 그것도 없으면 0
  //  chain: [Task 키, 위 Task 키 …]
  at(index, chain, iso) {
    for (const u of chain) {
      const list = index.get(u);
      if (!list || list[0][0] > iso) continue;
      let v = list[0][1];
      for (const [w, x] of list) { if (w > iso) break; v = x; }
      return v;
    }
    return 0;
  },
  key(t) { return String(t._uid || t.id || ""); },
  // 최하위 Task 와 그 위 Task 의 키: [{ t, chain }] (번호로 봄 — 화면이 붙이는 isLeaf 를 쓰지 않음)
  leaves(wbs) {
    const byId = new Map(), parents = new Set();
    (wbs || []).forEach(t => {
      if (!t || typeof t !== "object") return;
      const id = String(t.id == null ? "" : t.id), at = id.lastIndexOf(".");
      byId.set(id, t);
      if (at > 0) parents.add(id.slice(0, at));
    });
    const out = [];
    (wbs || []).forEach(t => {   // 번호가 겹치는 줄도 빠뜨리지 않게 줄마다
      if (!t || typeof t !== "object") return;
      const id = String(t.id == null ? "" : t.id);
      if (parents.has(id)) return;
      const chain = [this.key(t)];
      for (let at = id.lastIndexOf("."); at > 0; at = id.lastIndexOf(".", at - 1)) { const up = byId.get(id.slice(0, at)); if (up) chain.push(this.key(up)); }
      out.push({ t, chain });
    });
    return out;
  },

  // 저장할 때 서버 역할이 이번 주 기록을 남김: 지금 실적이 기록의 마지막 값과 다른 Task 만 적음
  //  wbs 합친 WBS · rows 지금 기록 · systems 이번에 저장한 서브시스템 → { rows, parts: 바뀐 서브시스템 }
  record({ wbs, rows, systems, week, now, who }) {
    const out = (rows || []).slice(), parts = [], begun = this.starts(out), idx = this.index(out);
    systems.forEach(sys => {
      const mine = (wbs || []).filter(t => t && String(t.system || "") === sys);
      if (!mine.length) return;
      const v = {}, first = !begun[sys];
      this.leaves(mine).forEach(({ t, chain }) => {
        const a = this.num(t.aProg);
        if (a !== (first ? 0 : this.at(idx, chain, week))) v[chain[0]] = a;
      });
      if (!Object.keys(v).length && !first) return;
      const old = this.rowOf(out, sys, week);
      const row = Object.assign({ id: this.rowId(sys, week), system: sys, week }, old || {});
      row.v = Object.assign({}, row.v || {}, v);
      if (first) row.base = now; else if (row.base === true) row.base = row._upd || now;   // 0.12.1 전의 기록: 지금까지가 첫 기록
      // 이번 저장 전에 확정한 주: 잠긴 값 그대로이고 옮긴 Task 가 이어 쓰던 값을 적을 뿐이라 「바뀐 실적」이 아님
      if (!old || !old.confirmAt || old.confirmAt === now) Object.assign(row, { _upd: now, _updBy: who });
      if (old) out[out.indexOf(old)] = row; else out.push(row);
      parts.push(sys);
    });
    return { rows: out, parts };
  },

  // 첫 기록을 남긴 시각 (그 기록은 「바뀐 실적」이 아님). 0.12.1 전의 기록은 그 주의 끝으로
  baseAt(r) { return r.base === true ? r.week + " 24:00:00" : DayUtil.norm(r.base); },

  // ---- 실적 확정 ----
  // 마지막으로 확정한 주 (없으면 "") — rows 는 서브시스템 하나의 기록
  through(rows) { return (rows || []).reduce((m, r) => (r && r.confirmAt && String(r.week) > m ? String(r.week) : m), ""); },
  // 그 주(마지막 날)가 확정되었나 (주 시작 요일을 바꾼 뒤에도 — 그 7일 안)
  covers(through, week) { return !!through && through > DayUtil.addDays(week, -7); },
  // 이번 주를 확정한 서브시스템의 저장: 실적 · 실제 일자가 확정한 것과 다른 최하위 Task → [[Task, 되돌릴 값, 사람이 적었나]]. 계획 · 구조는 보지 않음
  //  - 확정할 때 있던 Task = 저장본 그대로 (저장본에 없던 칸은 없앰)
  //  - 그 뒤에 더한 Task = 기록의 값: 확정한 Task 를 나눈 것이면 그 Task 의 실적을 이어받고, 새 Task 면 0 (안 그러면 기록이 바뀜)
  //  prev · recs: 모든 서브시스템의 저장본 · 기록 (다른 서브시스템에서 옮겨 온 Task 도 저장본 그대로)
  ACTUAL: ["aProg", "aStart", "aEnd"],
  changed(rows, prev, recs, week) {
    const index = this.index(recs), leaf = new Map(), was = new Map(), bySys = new Map();
    (prev || []).filter(Boolean).forEach(t => { const s = String(t.system || ""); was.set(this.key(t), t); if (!bySys.has(s)) bySys.set(s, []); bySys.get(s).push(t); });
    bySys.forEach(list => this.leaves(list).forEach(({ t }) => leaf.set(this.key(t), t)));
    const val = (t, f) => (f === "aProg" ? this.num(t[f]) : String(t[f] || "")), out = [];
    this.leaves(rows).forEach(({ t, chain }) => {
      const own = leaf.get(chain[0]), a = own ? 0 : this.at(index, chain, week);
      // 실제 일자: 저장본에는 없고 기록만 있는 Task(지웠다가 되살린 것)는 자기 것, 나눈 Task 는 나누기 전 Task 의 것
      const from = chain.find(k => was.has(k)), back = a && !was.has(chain[0]) && index.has(chain[0]), src = back ? t : from !== undefined && (a || leaf.has(from)) ? was.get(from) : {};
      const want = own ? Object.fromEntries(this.ACTUAL.filter(f => f in own).map(f => [f, own[f]])) : { aProg: a, aStart: src.aStart || "", aEnd: a >= 100 ? src.aEnd || "" : "" };
      if (this.ACTUAL.some(f => val(t, f) !== val(want, f))) out.push([t, want, !!own || this.ACTUAL.some(f => val(t, f))]);
    });
    return out;
  },
  _put(t, want) { this.ACTUAL.forEach(f => { if (f in want) t[f] = want[f]; else delete t[f]; }); return t; },
  keep(rows, prev, recs, week) {
    const back = this.changed(rows, prev, recs, week), to = new Map(back);
    return { n: back.filter(x => x[2]).length, rows: (rows || []).map(t => (to.has(t) ? this._put(Object.assign({}, t), to.get(t)) : t)) };
  },
  // 기록을 저장할 때: 앞뒤로 모두 확정인 주는 저장본 그대로(확정 취소를 먼저), 새로 확정한 행에는 서버 역할이 시각 · 이름을 적음
  guard(rows, prev, now, who) {
    const a = this.through(prev), b = this.through(rows), till = a < b ? a : b, old = new Map((prev || []).filter(Boolean).map(r => [r.id, r]));
    return (prev || []).filter(r => r && String(r.week) <= till).concat((rows || []).filter(r => r && String(r.week) > till).map(r => {
      if (r.base && !old.has(r.id)) r = Object.assign({}, r, { base: now });
      if (!r.confirmAt) return r;
      const was = old.get(r.id), at = was && was.confirmAt ? was : { confirmAt: now, confirmBy: who };
      return Object.assign({}, r, { confirmAt: at.confirmAt, confirmBy: at.confirmBy });
    }));
  },

  // 두 PC 의 기록 합치기 (받은 파일 반영): 같은 주는 Task 마다 — 둘 다 적은 Task 는 나중에 저장한 쪽
  union(mine, theirs) {
    const out = (mine || []).slice();
    (theirs || []).forEach(r => {
      const old = this.rowOf(out, String(r.system || ""), r.week);
      if (!old) { out.push(r); return; }
      const late = String(r._upd || "") > String(old._upd || ""), a = late ? old : r, b = late ? r : old;
      const row = Object.assign({}, a, b, { id: old.id, v: Object.assign({}, a.v || {}, b.v || {}) });
      if (a.base || b.base) row.base = [a.base, b.base].filter(Boolean).sort()[0];
      const ok = String(a.confirmAt || "") > String(b.confirmAt || "") ? a : b;   // 확정은 나중에 확정한 쪽
      if (ok.confirmAt) Object.assign(row, { confirmAt: ok.confirmAt, confirmBy: ok.confirmBy });
      out[out.indexOf(old)] = row;
    });
    return out;
  }
};
window.WeekActual = WeekActual;

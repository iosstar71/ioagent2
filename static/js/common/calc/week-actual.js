// =============================================================================
// 주별 실적 규칙 (WeekActual) — 자료 묶음 actualsData. 화면 · SimpleL 의 서버 역할이 씀, DOM 을 쓰지 않음
//  Workgroup 서버 week_actual.py 와 같은 규칙 · 같은 결과 (공통 시험 사례 shared_rules_cases.json weekActuals)
// -----------------------------------------------------------------------------
//  행 하나 = 서브시스템 × 주: { id, system, week: 그 주의 마지막 날, v: { Task 고유 키: 실적% }, done, base }
//   v     그 주에 바뀐 Task 만. 어느 주의 값 = 그 주까지의 마지막 기록 (바꾸지 않은 주는 앞 주 값이 이어짐 — 프로그램이 올리지 않음)
//   done  그 주에 실적을 등록함 (실적을 하나라도 고쳐 저장 · [변동 없음])
//   base  기록을 시작한 주 — 그때의 실적을 모두 담음. 그 앞은 기록이 없어 실제 시작 · 종료일로 되짚은 값 (WBSEngine.actualSums)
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
    byId.forEach((t, id) => {
      if (parents.has(id)) return;
      const chain = [this.key(t)];
      for (let at = id.lastIndexOf("."); at > 0; at = id.lastIndexOf(".", at - 1)) { const up = byId.get(id.slice(0, at)); if (up) chain.push(this.key(up)); }
      out.push({ t, chain });
    });
    return out;
  },

  // 저장할 때 서버 역할이 이번 주 기록을 남김: 지금 실적이 기록의 마지막 값과 다른 Task 만 적음
  //  wbs 합친 WBS · prev 저장 전 WBS · rows 지금 기록 · systems 이번에 저장한 서브시스템 → { rows, parts: 바뀐 서브시스템 }
  record({ wbs, prev, rows, systems, week, now, who }) {
    const out = (rows || []).slice(), parts = [], begun = this.starts(out), idx = this.index(out);
    const before = new Map((prev || []).filter(t => t && typeof t === "object").map(t => [this.key(t), this.num(t.aProg)]));
    systems.forEach(sys => {
      const mine = (wbs || []).filter(t => t && String(t.system || "") === sys);
      if (!mine.length) return;
      const v = {}, first = !begun[sys];
      let done = false;
      this.leaves(mine).forEach(({ t, chain }) => {
        const a = this.num(t.aProg), was = before.get(chain[0]), known = first ? undefined : this.at(idx, chain, week);
        if (a !== (known || 0)) v[chain[0]] = a;
        if (a !== known && (was === undefined ? a !== 0 : was !== a)) done = true;   // 이미 기록된 값(나눈 Task 가 이어받은 값 · 지난 주 등록이 따라온 값)은 이번 주 등록이 아님
      });
      const old = this.rowOf(out, sys, week), fresh = Object.keys(v).length > 0 || first || (done && !(old && old.done));
      if (!fresh) return;
      const row = Object.assign({ id: this.rowId(sys, week), system: sys, week }, old || {});
      row.v = Object.assign({}, row.v || {}, v);
      if (first) row.base = true;
      if (done) row.done = true;
      row._upd = now;
      row._updBy = who;
      if (old) out[out.indexOf(old)] = row; else out.push(row);
      parts.push(sys);
    });
    return { rows: out, parts };
  },

  // 두 PC 의 기록 합치기 (받은 파일 반영): 같은 주는 Task 마다 — 둘 다 적은 Task 는 나중에 저장한 쪽
  union(mine, theirs) {
    const out = (mine || []).slice();
    (theirs || []).forEach(r => {
      const old = this.rowOf(out, String(r.system || ""), r.week);
      if (!old) { out.push(r); return; }
      const late = String(r._upd || "") > String(old._upd || ""), a = late ? old : r, b = late ? r : old;
      const row = Object.assign({}, a, b, { id: old.id, v: Object.assign({}, a.v || {}, b.v || {}) });
      ["done", "base"].forEach(f => { if (a[f] || b[f]) row[f] = true; });
      out[out.indexOf(old)] = row;
    });
    return out;
  }
};
window.WeekActual = WeekActual;

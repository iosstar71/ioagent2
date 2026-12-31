// =============================================================================
// 행 단위 자동 합치기 (RowMerge) — 저장하려는데 다른 사람이 같은 단위(서브시스템)를 먼저 저장했을 때
//  기준본(내가 받은 것) · 내 것 · 서버 최신본을 행(고유 키 _uid, 없으면 번호)마다 비교해
//  - 나만 바꾼 칸은 내 값, 남만 바꾼 칸은 남의 값, 둘 다 같은 칸을 다르게 바꾸면 충돌(→ 기존 비교 · 선택 창)
//  - 내가 더한 행은 넣고, 남이 더한 행은 서버 순서대로 끼움, 한쪽이 지운 행은 다른 쪽이 고치지 않았을 때만 지움
//  상위 Task 의 일정 · 진척은 하위에서 다시 계산되므로 비교하지 않음. DOM 을 쓰지 않음 (tools/tests/unit 에서 시험)
//  부르는 곳: SyncManager._autoMerge (core/data-store.js)
// =============================================================================
var RowMerge = {
  SKIP: ["pProg", "status"],   // WBS 에서만 계산 값 — 다른 목록의 상태는 사람이 넣는 값이라 비교함
  ROLLUP: ["pStart", "pEnd", "aStart", "aEnd", "pProg", "aProg", "status", "isLeaf", "aBy", "aAt"],   // 가중치는 상위 Task 도 사람이 넣는 값이라 비교함
  // 값이 같은가 — 칸을 넣은 순서만 다른 것(파일에서 읽은 월별 MM 등)은 같은 값
  same(a, b) { return a === b || this._text(a) === this._text(b); },
  _text(v) {
    return JSON.stringify(v === undefined ? null : v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(f => [f, x[f]])) : x));
  },
  // 비교할 칸: 프로그램이 붙이는 값("_" 로 시작) · 계산 값은 빼고, WBS 상위 Task 는 하위에서 계산되는 칸도 뺌
  fields(key, rows) {
    const leaf = rows.every(r => !r || r.isLeaf !== false);
    const skip = key !== "wbsData" ? [] : leaf ? this.SKIP : this.ROLLUP;
    const out = new Set();
    rows.forEach(r => Object.keys(r || {}).forEach(f => { if (f[0] !== "_" && skip.indexOf(f) === -1) out.add(f); }));
    return [...out];
  },
  changed(key, a, b) { return this.fields(key, [a, b]).some(f => !this.same(a[f], b[f])); },
  // 고유 키 → 행, 고유 키가 없는 행(예전 자료)은 번호로
  index(rows) {
    const byU = new Map(), byI = new Map();
    (rows || []).forEach(r => { if (!r) return; if (r._uid) byU.set(String(r._uid), r); if (r.id != null) byI.set(String(r.id), r); });
    return { byU, byI };
  },
  find(ix, r) {
    if (!r) return null;
    const u = r._uid && ix.byU.get(String(r._uid));
    if (u) return u;
    const i = r.id != null ? ix.byI.get(String(r.id)) : null;
    return i && (!i._uid || !r._uid) ? i : null;
  },
  // 겹치지 않는 ID — 여러 사람이 따로 만들어 나중에 합치는 자료(회의 · 공지 · 게시글)는 순번이나 시각 끝자리로 만들면 겹쳐 한 건이 사라짐
  //  같은 순간에 여러 건을 만들어도 겹치지 않게 이 화면에서 준 번호는 다시 주지 않음
  _given: new Set(),
  newId(prefix) {
    let id;
    do { id = `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`; } while (this._given.has(id));
    this._given.add(id);
    return id;
  },
  // 받은 새 행의 ID 를 다른 행이 이미 쓰면 새 ID 로 — 행 하나가 저장 단위인 자료는 같은 ID 두 행 중 하나만 저장됨
  freshId(key, ix, r) {
    if ((DataRegistry.DEFS[key] || {}).part === "id" && r.id != null && ix.byI.has(String(r.id))) {
      r.id = this.newId(r.id);
      (r.actionItems || []).forEach(a => { if (a && a.meetingId) a.meetingId = r.id; });
    }
    return r;
  },
  // 한 덩어리 자료(설정): 내가 바꾼 칸만 최신 것 위에
  overlay(base, mine, server) {
    const out = Object.assign({}, server), b = base || {};
    new Set(Object.keys(b).concat(Object.keys(mine))).forEach(f => { if (this.same(mine[f], b[f])) return; if (mine[f] === undefined) delete out[f]; else out[f] = mine[f]; });
    return out;
  },
  // 항목마다 ID 가 있는 목록 칸 (회의의 Action Item · 안건, 게시글의 댓글) — 통째로 비교하지 않고 항목마다 합침
  _items(v) { return Array.isArray(v) && v.every(x => x && typeof x === "object" && (x._uid || x.id)); },
  _mergeMap(b, m, s, clashes, id) {
    const out = Object.assign({}, s);
    Object.keys(Object.assign({}, b, m)).forEach(k => {
      if (this.same(m[k], b[k])) return;
      if (!this.same(s[k], b[k]) && !this.same(s[k], m[k])) clashes.push(id + ":" + k);
      if (m[k] === undefined) delete out[k]; else out[k] = m[k];
    });
    return out;
  },
  // 한 행 합치기 → { row, clashes: ["행ID:칸"] }
  mergeRow(key, b, m, s) {
    const r = Object.assign({}, m), clashes = [];
    this.fields(key, [b, m, s]).forEach(f => {
      if (this.same(m[f], b[f])) { if (!this.same(s[f], b[f])) { if (s[f] === undefined) delete r[f]; else r[f] = s[f]; } return; }
      if (this.same(s[f], b[f]) || this.same(m[f], s[f])) return;
      if (f === "updatedAt") { r[f] = String(m[f] || "") > String(s[f] || "") ? m[f] : s[f]; return; }   // 고친 시각 = 늦은 쪽
      const lists = [b[f] || [], m[f] || [], s[f] || []];
      const maps = [b[f] || {}, m[f] || {}, s[f] || {}];   // 이름 → 값 묶음 (주별 실적의 Task 마다 값): 이름마다
      if (key === "actualsData" && f === "v") { r[f] = this._mergeMap(...maps, clashes, m.id); return; }
      const sub = lists.every(v => this._items(v)) ? this.merge("", ...lists) : null;
      if (sub && !sub.clashes.length) r[f] = sub.rows; else clashes.push(m.id + ":" + f);
    });
    // 서버가 붙인 값(실적 기록 aBy · aAt 등)은 내가 바꾸지 않았으면 서버 것
    ["aBy", "aAt", "regBy"].forEach(f => { if (this.same(m[f], b[f]) && s[f] !== undefined) r[f] = s[f]; });
    return { row: r, clashes };
  },
  // 자동으로 합칠 수 있는 자료 — 서브시스템 묶음, 그리고 여럿이 함께 고치는 한 건짜리(회의 · 공지 · 게시글 = 최종 수정을 적는 자료).
  //  주간보고는 뺌: 본문과 그 주 스냅샷이 한 벌이라 두 사람 것을 섞으면 숫자와 글이 어긋남
  can(key) { const d = DataRegistry.DEFS[key] || {}; return d.part === "system" || (d.part === "id" && !!d.stamp); },
  merge(key, base, mine, server) {
    base = base || []; mine = mine || []; server = server || [];
    const B = this.index(base), S = this.index(server), M = this.index(mine);
    const out = [], clashes = [], used = new Set();
    mine.forEach(m => {
      const b = this.find(B, m), s = this.find(S, m);
      if (s) used.add(s);
      if (!b) {   // 내가 더한 행
        if (!s || !this.changed(key, m, s)) out.push(m); else clashes.push(m.id);
        return;
      }
      if (!s) { if (this.changed(key, m, b)) clashes.push(m.id); return; }   // 남이 지운 행: 내가 고쳤으면 충돌
      const one = this.mergeRow(key, b, m, s), r = one.row;
      clashes.push(...one.clashes);
      out.push(r);
    });
    server.forEach((s, i) => {
      if (used.has(s) || this.find(M, s)) return;
      const b = this.find(B, s);
      if (b) { if (this.changed(key, s, b)) clashes.push(s.id); return; }   // 내가 지운 행: 남이 고쳤으면 충돌
      // 남이 더한 행: 서버에서 바로 앞 행 뒤에 (앞 행이 없으면 맨 앞)
      let at = 0;
      for (let j = i - 1; j >= 0; j--) { const k = out.indexOf(this.find(this.index(out), server[j]) || null); if (k !== -1) { at = k + 1; break; } }
      out.splice(at, 0, s);
    });
    return { rows: out, clashes };
  }
};
if (typeof window !== "undefined") window.RowMerge = RowMerge;

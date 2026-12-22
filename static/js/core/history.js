// =============================================================================
// 변경 이력 (History) — VOC · 요구사항이 바뀔 때마다 「바뀌기 전 행」을 남김 (historyData)
//  - 주간보고 작성 완료 스냅샷에 목록을 통째로 넣지 않고 작성 완료 시각(takenAt)만 둠 →
//    보고서를 볼 때 그 시각의 목록을 이력 + 지금 자료로 다시 만듦 (rowsAt). 크기는 주 수가 아니라 실제로 바뀐 횟수만큼
//  - 이력 한 줄 { k: 자료 묶음, u: 행 열쇠(_uid), system, until: 이 시각 전까지 이 값, by, row: 그때의 행 | null(아직 없던 행) }
//  - 기록하는 곳은 [저장] 한 곳: SimpleL 은 화면(SyncManager.save → capture), Workgroup 은 서버(server/history.py) — 고치는 경로가 많아도 빠지지 않게
//  - 지금 행만 있고 이력이 없으면 지금 값이 그 시각의 값 (그 뒤로 바뀐 적이 없음)
// =============================================================================
var History = {
  KEYS: ["vocData", "reqMasterData"],
  list() { return typeof historyData !== "undefined" && Array.isArray(historyData) ? historyData : []; },
  keyOf(r) { return String((r && (r._uid || r.id)) || ""); },
  // 비교에서 뺄 칸: 저장할 때 붙는 최종 수정 시각 · 사람
  _canon(r) {
    if (!r || typeof r !== "object") return JSON.stringify(r);
    const o = {};
    Object.keys(r).sort().forEach(k => { if (k !== "_upd" && k !== "_updBy") o[k] = r[k]; });
    return JSON.stringify(o);
  },
  // 이전 저장본(Map 파티션 → 행 목록)과 지금 행을 비교해 바뀐 행 · 지운 행 · 새 행을 이력에 더함. 더한 줄 수
  changes(key, oldRows, newRows, at, by) {
    const out = [], old = new Map(), cur = new Map();
    (oldRows || []).forEach(r => { const u = this.keyOf(r); if (u) old.set(u, r); });
    (newRows || []).forEach(r => { const u = this.keyOf(r); if (u) cur.set(u, r); });
    old.forEach((r, u) => {
      const n = cur.get(u);
      if (!n || this._canon(n) !== this._canon(r)) out.push({ k: key, u, system: String(r.system || ""), until: at, by, row: JSON.parse(JSON.stringify(r)) });
    });
    cur.forEach((r, u) => { if (!old.has(u)) out.push({ k: key, u, system: String(r.system || ""), until: at, by, row: null }); });
    return out;
  },
  // [SimpleL] 저장 직전: 기준본(baselineVal)과 지금 자료를 비교해 이력에 더함 → 더했으면 true (historyData 도 함께 저장)
  capture(keys, baselineVal) {
    const at = DayUtil.stamp(), by = String(Permission.user().name || Permission.user().empNo || "");
    let add = [];
    keys.filter(k => this.KEYS.indexOf(k) !== -1).forEach(k => {
      const old = [];
      (baselineVal[k] || new Map()).forEach(v => (Array.isArray(v) ? v : [v]).forEach(r => { if (r) old.push(r); }));
      add = add.concat(this.changes(k, old, DataRegistry.get(k), at, by));
    });
    if (!add.length) return false;
    DataRegistry.set("historyData", this.list().concat(add));
    return true;
  },
  // 그 시각(at)의 행 목록: 행마다 「until 이 at 보다 뒤인 첫 이력」의 값, 없으면 지금 행
  rowsAt(key, at, live) {
    const by = new Map();
    this.list().forEach(e => { if (e && e.k === key) { const a = by.get(e.u); if (a) a.push(e); else by.set(e.u, [e]); } });
    const out = [], seen = new Set();
    const pick = (u, cur) => {
      const list = by.get(u);
      if (list) {
        list.sort((a, b) => String(a.until).localeCompare(String(b.until)));
        const v = list.find(e => String(e.until) > String(at));
        if (v) { if (v.row) out.push(v.row); return; }
      }
      if (cur) out.push(cur);
    };
    (live || DataRegistry.get(key) || []).forEach(r => { const u = this.keyOf(r); seen.add(u); pick(u, r); });
    by.forEach((_, u) => { if (!seen.has(u)) pick(u, null); });   // 지금은 지워진 행
    return out;
  },
  // "YYYY-MM-DD HH:MM:SS" 다음 1초
  after(stamp) {
    const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(String(stamp || ""));
    if (!m) return String(stamp || "") + "~";
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6] + 1)), p = n => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
  },
  // 예전 작성 완료 스냅샷(목록을 통째로 가진 것) → 이력으로 옮기고 목록을 뺌. 보고서의 숫자 · 제목은 그대로
  //  snaps: [{ at, list }] (시각 순), project: 행 → 스냅샷 모양 (WeeklyExport._vocRow 등), live: 지금 행
  //  스냅샷 사이에서 값이 바뀐 행만 「다음 스냅샷 시각까지 이 값」으로 남김 (실제로 바뀐 때는 몰라 다음 스냅샷 시각으로)
  fromSnaps(key, snaps, project, live) {
    const uidOf = new Map();
    (live || []).forEach(r => { if (r && r.id != null) uidOf.set(String(r.id), this.keyOf(r)); });
    const u = r => uidOf.get(String(r.id)) || ("id:" + r.id);
    const out = [];
    let prev = new Map();
    snaps.forEach((s, i) => {
      const cur = new Map();
      (s.list || []).forEach(r => { if (r && r.id != null) cur.set(u(r), project(r)); });
      if (i > 0) {
        prev.forEach((r, k) => { const n = cur.get(k); if (!n || this._canon(n) !== this._canon(r)) out.push({ k: key, u: k, system: String(r.system || ""), until: s.at, by: "", row: r }); });
        cur.forEach((r, k) => { if (!prev.has(k)) out.push({ k: key, u: k, system: String(r.system || ""), until: s.at, by: "", row: null }); });
      }
      prev = cur;
    });
    // 마지막 스냅샷 뒤로 바뀐(또는 지워진) 행
    if (snaps.length) {
      const last = snaps[snaps.length - 1].at, now = new Map();
      (live || []).forEach(r => { if (r) now.set(this.keyOf(r), project(r)); });
      prev.forEach((r, k) => { const n = now.get(k); if (!n || this._canon(n) !== this._canon(r)) out.push({ k: key, u: k, system: String(r.system || ""), until: this.after(last), by: "", row: r }); });
    }
    return out;
  }
};
window.History = History;

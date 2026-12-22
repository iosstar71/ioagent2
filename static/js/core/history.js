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
  // 비교에서 뺄 칸: 프로그램이 붙이는 칸 (고유 키 · 최종 수정 시각 · 사람 …) — 사람이 고친 것이 아님 (서버 history.py 와 같은 목록)
  AUTO: ["_uid", "reqUid", "predUids", "_upd", "_updBy"],
  _canon(r) {
    if (!r || typeof r !== "object") return JSON.stringify(r);
    const o = {};
    Object.keys(r).sort().forEach(k => { if (this.AUTO.indexOf(k) === -1) o[k] = r[k]; });
    return JSON.stringify(o);
  },
  // 이전 저장본과 지금 행을 비교해 바뀐 행 · 지운 행 · 새 행을 이력 줄로. 같은 행 = 고유 키(_uid), 한쪽에 없으면 ID
  //  (열 때 고유 키를 붙인 행과 저장본의 키 없는 행을 다른 행으로 보면 모든 행이 「지워졌다 새로 생김」이 됨)
  changes(key, oldRows, newRows, at, by) {
    const out = [], byUid = new Map(), byId = new Map(), used = new Set();
    (oldRows || []).forEach(r => { if (!r) return; if (r._uid) byUid.set(String(r._uid), r); if (r.id != null && r.id !== "") byId.set(String(r.id), r); });
    (newRows || []).forEach(n => {
      if (!n) return;
      const o = (n._uid && byUid.get(String(n._uid))) || (n.id != null && n.id !== "" && byId.get(String(n.id)));
      const u = this.keyOf(n);
      if (!o) { out.push({ k: key, u, system: String(n.system || ""), until: at, by, row: null }); return; }
      used.add(o);
      if (this._canon(n) !== this._canon(o)) out.push({ k: key, u, system: String(o.system || ""), until: at, by, row: JSON.parse(JSON.stringify(o)) });
    });
    (oldRows || []).forEach(o => { if (o && !used.has(o)) out.push({ k: key, u: this.keyOf(o), system: String(o.system || ""), until: at, by, row: JSON.parse(JSON.stringify(o)) }); });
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
  }
};
window.History = History;

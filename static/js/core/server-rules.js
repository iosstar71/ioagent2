// =============================================================================
// 서버 역할의 저장 규칙 (ServerRules) — SimpleL 의 JS 서버(LocalBackend.save)가 씀
//  Workgroup Python 서버와 같은 규칙 · 같은 결과 (두 벌 — 시험 run_unit.js 「ServerRules」 · test_server_api.py):
//   stamp         = server/store.py self_stamp     (등록자 · 최종 수정 · WBS 실적 바꾼 사람)
//   upperChanged  = server/permission.py upper_changed (상위 레벨 행의 추가 · 삭제 · 이름 · 수동 가중치)
//   clampProgress = server/permission.py clamp_progress (진척률 0 ~ 100, 가중치 0 이상)
// =============================================================================
var ServerRules = {
  ACTUAL_FIELDS: ["aStart", "aEnd", "aProg"],
  _list(v) { return Array.isArray(v) ? v : (v && typeof v === "object" ? [v] : []); },
  _same(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); },

  // 저장 때 붙이는 값: 새 행의 등록자(regBy, 바꿀 수 없음) · WBS 실적을 바꾼 사람 · 시각(aBy · aAt) · 최종 수정(_upd · _updBy)
  //  바뀜 = "_" 로 시작하지 않는 칸이 하나라도 다름 (새 행 포함). 안 바뀐 행은 저장본의 _upd · _updBy 그대로
  stamp(key, user, incoming, stored, now) {
    if (!incoming || typeof incoming !== "object") return incoming;
    const def = DATASETS[key] || {}, name = String(user.name || ""), emp = String(user.empNo || "");
    const old = new Map(this._list(stored).map(r => [String(r.id), r]));
    this._list(incoming).forEach(r => {
      if (!r || typeof r !== "object") return;
      const prev = old.get(String(r.id));
      if (!prev && !r.regBy && def.reg) r.regBy = emp;
      else if (prev && prev.regBy && r.regBy !== prev.regBy) r.regBy = prev.regBy;
      if (key === "wbsData" && prev && this.ACTUAL_FIELDS.some(f => !this._same(r[f], prev[f]))) { r.aBy = name; r.aAt = now; }
      const changed = !prev || [...new Set(Object.keys(r).concat(Object.keys(prev)))].some(f => f[0] !== "_" && !this._same(r[f], prev[f]));
      if (def.stamp && changed) { r._upd = now; r._updBy = name || emp; }
      else if (prev) ["_upd", "_updBy"].forEach(f => { if (f in prev) r[f] = prev[f]; else delete r[f]; });
    });
    return incoming;
  },

  upperChanged(rowsIn, rowsDb, level, checkWeight) {
    const pick = rows => {
      const out = {};
      this._list(rows).forEach(r => {
        const lv = parseInt(r && r.level, 10) || 0;
        if (r && !r._ref && lv >= 1 && lv <= level) out[String(r.id)] = [String(r.name || ""), checkWeight ? (parseFloat(r.weight) || 0) : 0];
      });
      return out;
    };
    const a = pick(rowsIn), b = pick(rowsDb), ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
    return ka.join("\u0001") !== kb.join("\u0001") || ka.some(k => !this._same(a[k], b[k]));
  },

  clampProgress(key, value) {
    if (key !== "wbsData" || !Array.isArray(value)) return value;
    value.forEach(t => {
      if (!t || typeof t !== "object") return;
      ["aProg", "pProg"].forEach(f => {
        if (!(f in t)) return;
        const v = parseFloat(t[f]) || 0;
        t[f] = Math.min(100, Math.max(0, v));
      });
      if ("weight" in t) t.weight = Math.max(0, parseFloat(t.weight) || 0);
    });
    return value;
  }
};
window.ServerRules = ServerRules;

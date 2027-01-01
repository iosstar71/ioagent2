// =============================================================================
// 서버 역할의 저장 규칙 (ServerRules) — SimpleL 의 JS 서버(LocalBackend.save)가 씀
//  Workgroup Python 서버와 같은 규칙 · 같은 결과 (두 벌 — 시험 run_unit.js 「ServerRules」 · test_server_api.py):
//   stamp         = server/row_stamp.py self_stamp    (등록자 · 최종 수정 · WBS 실적 바꾼 사람)
//   upperChanged  = server/permission.py upper_changed (상위 레벨 행의 추가 · 삭제 · 이름 · 수동 가중치)
//   clampProgress = server/permission.py clamp_progress (진척률 0 ~ 100, 가중치 0 이상)
//   읽기 — 보는 범위: seesAll · rowVisible · scopeView · ownRows = permission.py sees_all · row_visible · scope_view · own_rows
//     (켜고 끔은 권한 표 editions.viewScope — SimpleL 기본 끔 · Workgroup 켬)
// =============================================================================
var ServerRules = {
  get ACTUAL_FIELDS() { return PERMISSIONS.actualFields; },   // 권한 표 한 곳 (서버 row_stamp 와 같음)
  _list(v) { return Array.isArray(v) ? v : (v && typeof v === "object" ? [v] : []); },
  // 숫자가 아니거나 끝없는 값은 0 (끝없는 값은 JSON 에 담기지 않음 — 저장하면 빈 값이 됨) = common.to_float
  _finite(x) { const v = Number(x); return Number.isFinite(v) ? v : 0; },
  _same(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); },

  // 저장 때 붙이는 값: 새 행의 등록자(regBy, 바꿀 수 없음) · WBS 실적을 바꾼 사람 · 시각(aBy · aAt) · 최종 수정(_upd · _updBy)
  //  바뀜 = "_" 로 시작하지 않는 칸이 하나라도 다름 (새 행 포함, 계산 값 volatile · 프로그램이 채우는 연결 키 · 다시 매긴 WBS 번호는 빼고 — 선행 · 관련 Task 는 _linkSig). 안 바뀐 행은 저장본의 _upd · _updBy 그대로
  stamp(key, user, incoming, stored, now) {
    if (!incoming || typeof incoming !== "object") return incoming;
    const def = DATASETS[key] || {}, name = String(user.name || ""), emp = String(user.empNo || "");
    const prevOf = this._prevRow(this._list(incoming), this._list(stored)), link = this.LINKS[key] || [];
    const skip = new Set((def.volatile || []).concat(this.AUTO, key === "wbsData" ? ["id"] : [], link[0] || []));
    this._list(incoming).forEach(r => {
      if (!r || typeof r !== "object") return;
      const prev = prevOf(r);
      if (!prev && !r.regBy && def.reg) r.regBy = emp;
      else if (prev && prev.regBy && r.regBy !== prev.regBy) r.regBy = prev.regBy;
      if (key === "wbsData" && prev && this.ACTUAL_FIELDS.some(f => !this._same(r[f], prev[f]))) { r.aBy = name; r.aAt = now; }
      const changed = !prev || [...new Set(Object.keys(r).concat(Object.keys(prev)))].some(f => f[0] !== "_" && !skip.has(f) && !this._same(r[f], prev[f])) || !this._sameLink(r, prev, link);
      if (def.stamp && changed) { r._upd = now; r._updBy = name || emp; }
      else if (prev) ["_upd", "_updBy"].forEach(f => { if (f in prev) r[f] = prev[f]; else delete r[f]; });
    });
    return incoming;
  },

  AUTO: ["reqUid", "predUids", "taskUids", "sourceUid"],                                   // 프로그램이 채우는 연결 키 (서버 row_stamp.AUTO_LINK_KEYS)
  LINKS: { wbsData: ["pred", "predUids"], dependencyData: ["tasks", "taskUids"], communicationsData: ["taskId", "taskUids"] },   // Task 를 번호로 적는 칸 · 그 고유 키 (서버 row_stamp.LINKS)
  // 번호가 밀려 글자만 바뀐 연결은 같은 것: 두 쪽 모두 고유 키가 있으면 키 + 관계 종류 · 여유일로, 없으면 글자로 견줌
  _sameLink(a, b, link) {
    if (!link.length) return true;
    const parts = r => String(r[link[0]] || "").split(/[,;\s]+/).filter(Boolean), keyed = r => Array.isArray(r[link[1]]) && r[link[1]].length === parts(r).length;
    const byKey = keyed(a) && keyed(b), sig = r => { const ids = this._ids(r[link[0]]); return parts(r).map((p, i) => byKey ? r[link[1]][i] + p.slice(ids[i].length) : p).join(); };
    return sig(a) === sig(b);
  },

  // 저장본의 같은 행: 고유 키(_uid) 먼저, 없으면 번호 — WBS 번호는 줄을 끼우면 밀리므로 번호만 보면 다른 Task 와 비교됨
  //  (번호가 같아도 그 저장본 행이 다른 자리에 살아 있으면 다른 행)
  _prevRow(incoming, stored) {
    const byU = new Map(), byI = new Map(), alive = new Set(incoming.map(r => r && r._uid && String(r._uid)).filter(Boolean));
    stored.forEach(r => { if (!r || typeof r !== "object") return; if (r._uid) byU.set(String(r._uid), r); byI.set(String(r.id), r); });
    return r => {
      const u = r._uid && byU.get(String(r._uid));
      if (u) return u;
      const i = byI.get(String(r.id));
      return i && !(i._uid && alive.has(String(i._uid))) ? i : undefined;
    };
  },

  upperChanged(rowsIn, rowsDb, level, checkWeight) {
    const pick = rows => {
      const out = {};
      this._list(rows).forEach(r => {
        const lv = parseInt(r && r.level, 10) || 0;
        if (r && !r._ref && lv >= 1 && lv <= level) out[String(r.id)] = [String(r.name || ""), checkWeight ? this._finite(r.weight) : 0];
      });
      return out;
    };
    const a = pick(rowsIn), b = pick(rowsDb), ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
    return ka.join("\u0001") !== kb.join("\u0001") || ka.some(k => !this._same(a[k], b[k]));
  },

  // 담당 밖으로 옮긴 행: 거절한 파티션(refused — 들어온 행)에 있는 행이 받아 줄 파티션(kept — 저장본 행)에 있던 행이면
  //  받아 줄 파티션도 저장하지 않음 (옮겨 간 쪽은 거절, 빠진 쪽만 저장되어 행이 사라지던 것) → 그 파티션 이름들 (Python store.moved_out)
  movedOut(refused, kept) {
    const keyOf = r => (r && (r._uid || (!TextUtil.isBlank(r.id) ? "#" + r.id : ""))) || "";
    const gone = new Set();
    Object.keys(refused || {}).forEach(p => this._list(refused[p]).forEach(r => { const k = keyOf(r); if (k) gone.add(k); }));
    return Object.keys(kept || {}).filter(p => this._list(kept[p]).some(r => gone.has(keyOf(r)))).sort();
  },

  // 작성 완료한 주간보고의 숫자만 고치기 (지난 주차 실적을 나중에 등록 → [업데이트]): 그 보고서를 쓸 수 없는 PL 도 담당 서브시스템의 실적이 바뀌었으면
  //  저장본에 숫자 칸만 얹음 → 저장할 보고서, 해당 없으면 null. 사람이 쓴 글 · 목록은 들어온 값과 상관없이 저장본 그대로 (Python permission.report_numbers)
  REPORT_METRICS: ["totalPlan", "totalActual", "achieveRate"],
  REPORT_TASK: ["pProg", "aProg", "aStart", "aEnd", "status"],
  reportNumbers(user, inc, prev) {
    const done = r => !!r && typeof r === "object" && !Array.isArray(r) && (r.status || "DONE") === "DONE" && !!r.snapshot, note = inc && inc.updateNote;
    if (!this._allows(user.role, "weeklyOwn") || !done(inc) || !done(prev) || !note || !Array.isArray(note.sys) || !note.sys.length) return null;
    if (this._same(note, prev.updateNote) && inc.revision === prev.revision) return null;
    if (!note.sys.every(s => SubsysList.has(user.subsystem, s))) return null;
    const put = (to, from, keys) => { keys.forEach(k => { if (from && k in from) to[k] = from[k]; }); return to; };
    const out = Object.assign({}, prev), body = t => String(t.detail || "").replace(/^⚠\uFE0F?\s*/, ""), auto = t => !!t.name && body(t).startsWith(String(t.name));
    const own = s => SubsysList.has(user.subsystem, s);
    out.snapshot = this._ownNumbers(put(Object.assign({}, prev.snapshot), inc.snapshot, ["baseline"]), inc.snapshot, own);
    out.snapshot.metrics = put(out.snapshot.metrics, inc.snapshot.metrics, this.REPORT_METRICS);
    const byId = new Map(this._list(inc.currentWeekTasks).map(t => [t.id, t]));
    out.currentWeekTasks = this._list(prev.currentWeekTasks).map(t => {
      const n = byId.get(t.id);
      if (!n || t.manual || !own(t.system)) return t;
      const row = put(Object.assign({}, t), n, this.REPORT_TASK);
      if (auto(t) && body(n).startsWith(String(t.name))) row.detail = n.detail;
      return row;
    });
    return Object.assign(out, { revision: (parseInt(prev.revision, 10) || 0) + 1, updatedBy: user.empNo || "", updateNote: note,
      numAt: Object.assign({}, prev.numAt, ...note.sys.map(s => ({ [s]: String((inc.numAt || {})[s] || "") }))) });
  },
  // 서브시스템마다 한 줄인 숫자(진척 · 단계별 · 요구사항별 · 지연)는 담당 서브시스템의 줄만 바꿈
  _ownNumbers(snap, inc, own) {
    const list = this._list.bind(this), rowSys = r => r[1], put = (was, rows, sys) => {
      const next = new Map(list(rows).filter(r => r && own(sys(r))).map(r => [sys(r), r]));
      return list(was).map(r => next.get(sys(r)) || r);
    };
    const m = snap.metrics || {}, im = inc.metrics || {}, raw = im.sysRaw || {};
    snap.metrics = Object.assign({}, m, { subsystemRows: put(m.subsystemRows, im.subsystemRows, rowSys),
      sysRaw: Object.assign({}, m.sysRaw, ...Object.keys(raw).filter(own).map(k => ({ [k]: raw[k] }))) });
    snap.sdlc = list(snap.sdlc).map(g => { const n = list(inc.sdlc).find(x => x.name === g.name); return n ? Object.assign({}, g, { rows: put(g.rows, n.rows, rowSys) }) : g; });
    snap.reqProg = put(snap.reqProg, inc.reqProg, r => r.sys);
    snap.delayed = list(snap.delayed).filter(r => !own(r.system)).concat(list(inc.delayed).filter(r => own(r.system)));
    return snap;
  },

  clampProgress(key, value) {
    if (key !== "wbsData" || !Array.isArray(value)) return value;
    value.forEach(t => {
      if (!t || typeof t !== "object") return;
      ["aProg", "pProg"].forEach(f => {
        if (!(f in t)) return;
        t[f] = Math.min(100, Math.max(0, this._finite(t[f])));
      });
      // 빈 가중치는 빈 칸 그대로 (계산은 빈 칸 = 1 — 0 으로 바꾸면 저장한 뒤 그 행이 계산에서 빠짐)
      if ("weight" in t && t.weight !== "" && t.weight !== null && t.weight !== undefined) t.weight = Math.max(0, this._finite(t.weight));
    });
    return value;
  },

  // ---- 읽기: 보는 범위 (담당 서브시스템 + 공통만, 다른 서브시스템 WBS 는 요약 행 _ref) ----
  get COMMON_SYS() { return PERMISSIONS.view.commonSystems; },
  get REF_LITE() { return PERMISSIONS.view.refLite; },
  get REF_FIELDS() { return PERMISSIONS.view.refFields; },
  _allows(role, name) { return (PERMISSIONS.write[name] || PERMISSIONS[name] || []).indexOf(role) !== -1; },
  seesAll(user, cfg) {
    if (!user) return true;
    return this._allows(user.role, "seeAll") || SubsysList.isAll(user.subsystem) || !cfg || cfg.viewAllSubsystems !== false;   // 처음 값 = 허용 (끄면 담당만)
  },
  _mine(user, sys) { return this.COMMON_SYS.indexOf(String(sys == null ? "" : sys).trim()) !== -1 || SubsysList.has(user.subsystem, sys); },
  _ids(text) { return String(text == null ? "" : text).split(/[,;\s]+/).filter(Boolean).map(x => x.replace(/(.)(FS|SS|FF)([+-]\d+)?$/i, "$1")); },   // "1.2SS+3" → 1.2 (관계 종류 · 여유일은 뗌)
  rowVisible(key, r, user) {
    if (!r || typeof r !== "object") return true;
    if (key === "dependencyData") return this._mine(user, r.system) || (r.systems || []).some(s => SubsysList.has(user.subsystem, s));
    if (key === "meetingsData") {
      return this._mine(user, r.system) || RowRules.isMe(r.host, user) || (r.actionItems || []).some(a => a && RowRules.isMe(a.owner, user));
    }
    if (key === "weeklyReportsData") return r.scope === "SYS" && SubsysList.has(user.subsystem, r.scopeValue || "");
    return this._mine(user, r.system);
  },
  // (rows, revs) → 보는 범위로 거른 [rows, revs]
  scopeView(key, rows, revs, user, cfg, deps) {
    if (!(DATASETS[key] || {}).view || !Array.isArray(rows) || this.seesAll(user, cfg)) return [rows, revs];
    let kept = rows.filter(r => this.rowVisible(key, r, user));
    const parts = new Set(Partition.split(key, kept).keys()), outRevs = {};
    Object.keys(revs || {}).forEach(p => { if (parts.has(p)) outRevs[p] = revs[p]; });
    if (key === "wbsData") {
      const mineIds = new Set(kept.filter(r => r && typeof r === "object").map(r => String(r.id))), want = new Set(), wantU = new Set();
      const link = (ids, uids) => { if (Array.isArray(uids) && uids.length) uids.forEach(u => wantU.add(String(u))); else this._ids(ids).forEach(x => want.add(x)); };   // 고유 키로 — 번호는 다른 PL 이 줄을 끼우면 바뀜
      kept.forEach(r => { if (r && typeof r === "object") link(r.pred, r.predUids); });
      (deps || []).forEach(d => { if (d && typeof d === "object" && this.rowVisible("dependencyData", d, user)) link(d.tasks, d.taskUids); });
      const pick = (r, fields) => { const o = {}; fields.forEach(f => { if (f in r) o[f] = r[f]; }); return o; };
      const refs = [];
      rows.forEach(r => {
        if (!r || typeof r !== "object" || mineIds.has(String(r.id))) return;
        if ((parseInt(r.level, 10) || 0) === 1 || want.has(String(r.id)) || (r._uid && wantU.has(String(r._uid)))) refs.push(Object.assign(pick(r, this.REF_FIELDS), { _ref: true }));
        else refs.push(Object.assign(pick(r, this.REF_LITE), { _ref: true, _refLite: true }));   // 전체 공정률을 다시 계산할 숫자만
      });
      kept = kept.concat(refs);
    }
    return [kept, outRevs];
  },
  // 투입 인력(역할별 보기) · 개인 자료(내 할 일 — 본인 것만). 멤버 목록은 SimpleL 에서는 거르지 않음
  //  (브라우저 안 로그인이 모든 프로젝트의 계정을 읽음 — Workgroup 은 서버 로그인이라 project_users_view 로 거름)
  ownRows(key, value, revs, user) {
    if (key === "staffingData" && user) {
      const s = PERMISSIONS.staffing || {}, has = k => (s[k] || []).indexOf(user.role) !== -1;
      const view = has("full") ? "full" : has("maskedIfAll") && SubsysList.isAll(user.subsystem) ? "masked" : "";
      if (view === "full") return [value, revs];
      if (view === "masked") return [(value || []).filter(r => r && typeof r === "object").map(r => RowRules.staffOpen(r) ? r : Object.assign({}, r, { name: RowRules.maskName(r.name), empNo: "***" })), revs];
      return [[], {}];
    }
    if ((DATASETS[key] || {}).scope !== "personal" || !user) return [value, revs];
    const me = String(user.empNo || "").toLowerCase(), rows = (value || []).filter(r => r && String(r.owner || "").toLowerCase() === me);
    const ids = new Set(rows.map(r => String(r.id || ""))), outRevs = {};
    Object.keys(revs || {}).forEach(p => { if (ids.has(p)) outRevs[p] = revs[p]; });
    return [rows, outRevs];
  }
};
window.ServerRules = ServerRules;

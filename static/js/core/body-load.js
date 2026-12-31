// =============================================================================
// 주간보고 · 회의 본문 (BodyLoad) — [Workgroup] 로그인 때는 목록(머리)만, 그 주 · 그 회의를 열 때 본문을 받음
//  - 서버(server/dataset_io.py · settings.BODY_FIELDS)가 본문을 따로 저장하고, 본문이 있는 행은 _lite: true 로 보냄
//    본문 필드: 주간보고 currentWeekTasks · nextWeekTasks · snapshot / 회의 attendees · agendas
//  - _lite 행을 그대로 저장해도 서버는 저장된 본문을 지킴 (머리만 바뀜)
//  - 화면은 본문이 필요한 곳(주간보고 열기 · 보기 · PPT · 메일 · 엑셀 · 회의록 열기 · 내보내기)에서
//    「없으면 받아 온 뒤 다시 그리기」: if (!BodyLoad.weekReady(n)) return BodyLoad.week(n).then(() => 다시 부름)
//  - SimpleL 은 자료가 PC 안에 다 있어 _lite 행이 없음 → 모두 바로 끝남 (화면 코드는 두 판 같음)
//  - 본문 받기는 저장소의 읽기 약속 backend().body(key, ids) — Workgroup /api/db/body · SimpleL 메모리
// =============================================================================
var BodyLoad = {
  KEYS: DataSets.keys("body"),   // 본문 칸은 core/datasets.js 의 body
  _pending: {},
  _saved: {},   // 방금 이 화면이 본문째 저장한 행 (서버 응답은 머리만 → 화면의 본문을 그대로 이어 씀)

  rows(key) { const v = DataRegistry.get(key); return Array.isArray(v) ? v : []; },
  isLite(r) { return !!(r && r._lite); },
  ready(rows) { return !(rows || []).some(r => r && r._lite); },

  // ---- 주간보고: 그 주의 모든 보고서(종합 · 서브시스템) + 그 주 · 다음 주 회의 (작성 화면 · 보기가 회의 결정 사항을 씀) ----
  _weekRows(weekNo) {
    const n = parseInt(weekNo, 10);
    return this.rows("weeklyReportsData").filter(r => r && parseInt(r.weekNo, 10) === n);
  },
  _weekMeetings(weekNo) {
    const w = (WeeklyReportManager.getAllWeeks() || []).find(x => x.weekNum === parseInt(weekNo, 10));
    if (!w) return [];
    const end = WBSEngine.addDays(w.endDate, 7);
    return this.rows("meetingsData").filter(m => m && m.date && m.date >= w.startDate && m.date <= end);
  },
  weekReady(weekNo) { return this.ready(this._weekRows(weekNo)) && this.ready(this._weekMeetings(weekNo)); },
  async week(weekNo) {
    const a = await this.ensure("weeklyReportsData", this._weekRows(weekNo));
    const b = await this.ensure("meetingsData", this._weekMeetings(weekNo));
    return a && b;
  },
  async meetings(ids) {
    const set = new Set((ids || []).map(String));
    return this.ensure("meetingsData", this.rows("meetingsData").filter(m => m && set.has(String(m.id))));
  },
  async all() {
    let ok = true;
    for (const k of this.KEYS) ok = (await this.ensure(k, this.rows(k))) && ok;
    return ok;
  },

  // 본문 받기 (같은 요청이 겹치면 하나만)
  ensure(key, rows) {
    const ids = [...new Set((rows || []).filter(r => r && r._lite && r.id).map(r => String(r.id)))];
    if (!ids.length) return Promise.resolve(true);
    const tag = key + ":" + ids.join(",");
    if (!this._pending[tag]) this._pending[tag] = this._fetch(key, ids).finally(() => { delete this._pending[tag]; });
    return this._pending[tag];
  },
  async _fetch(key, ids) {
    const res = await SyncManager.backend().body(key, ids);   // 읽기 약속 (Workgroup 서버 · SimpleL 메모리)
    if (!res.ok) {
      showToast(I18N.tf("⚠️ 내용을 불러오지 못했습니다: {m}", { m: res.error || "" }), "error");
      return false;
    }
    this.attach(key, res.rows || []);
    return true;
  },
  // 받은 본문을 화면 자료와 기준본에 함께 붙임 (받은 것만으로 「바뀜」이 되지 않게). 머리는 화면 값 그대로
  attach(key, fullRows) {
    Partition.touch();   // 행에 본문을 그 자리에서 붙임 → 「저장 안 한 변경」 비교 글을 새로 (core/data-registry.js canon 기억)
    const byId = new Map(this.rows(key).map(r => [String(r && r.id), r]));
    const baseVals = SyncManager.baselineVal[key], baseCanon = SyncManager.baseline[key];
    (fullRows || []).forEach(full => {
      const id = String(full && full.id), row = byId.get(id);
      if (!row || !row._lite) return;
      this._fill(row, full);
      Migrate.data({ [key]: [row] });
      Partition.touch();   // 예전 모양의 본문 (예: 지난 스냅샷)도 지금 모양으로
      const base = baseVals && baseVals.get(id);
      if (base && !Array.isArray(base) && base._lite) {
        this._fill(base, full);
        Migrate.data({ [key]: [base] });
        if (baseCanon) baseCanon.set(id, Partition.canon(key, base));
      }
    });
  },
  _fill(row, full) {
    Object.keys(full).forEach(f => { if (!(f in row)) row[f] = DataRegistry.clone(full[f]); });
    if (full._bodyV) row._bodyV = full._bodyV;
    delete row._lite;
  },

  // ---- 서버에서 목록을 다시 받을 때 (DataRegistry.apply): 이미 받은 본문이 그대로면 이어 씀 ----
  markSaved(changes) {
    this.KEYS.forEach(k => {
      const parts = changes && changes[k] && changes[k].parts;
      if (!parts) return;
      Object.keys(parts).forEach(p => { const r = parts[p]; if (r && !r._lite) (this._saved[k] = this._saved[k] || new Set()).add(String(p)); });
    });
  },
  //  except: 이어 쓰지 않을 행(화면에서 고친 것 — 화면의 본문은 서버 것이 아님)
  carry(key, incoming, except) {
    if (this.KEYS.indexOf(key) === -1 || !Array.isArray(incoming) || !incoming.some(r => r && r._lite)) { delete this._saved[key]; return incoming; }
    const cur = new Map(this.rows(key).filter(r => r && !r._lite && r.id).map(r => [String(r.id), r]));
    const saved = this._saved[key] || new Set();
    delete this._saved[key];
    return incoming.map(r => {
      if (!r || !r._lite || (except && except.has(String(r.id)))) return r;
      const mine = cur.get(String(r.id));
      if (!mine || !(saved.has(String(r.id)) || (mine._bodyV && mine._bodyV === r._bodyV))) return r;
      const out = Object.assign({}, r);
      Object.keys(mine).forEach(f => { if (!(f in out)) out[f] = mine[f]; });
      delete out._lite;
      return out;
    });
  },
  // 합치기(SyncManager._autoMerge) 준비: 받은 목록에 본문을 붙임 — 화면에서 고친 행은 서버의 지금 본문을 받고, 나머지는 화면에 있는 본문을 이어 씀
  async forMerge(keys, data) {
    for (const k of keys.filter(x => this.KEYS.indexOf(x) !== -1)) {
      const old = SyncManager.baseline[k] || new Map(), edited = new Set();
      Partition.split(k, DataRegistry.get(k)).forEach((v, p) => { if (!this.isLite(v) && old.get(p) !== Partition.canon(k, v)) edited.add(p); });
      data[k] = this.carry(k, data[k], edited);
      const lite = data[k].filter(r => r && r._lite && edited.has(String(r.id)));
      if (!lite.length) continue;
      const res = await SyncManager.backend().body(k, lite.map(r => String(r.id)));
      if (!res.ok) return false;
      const full = new Map((res.rows || []).map(r => [String(r.id), r]));
      lite.forEach(r => { if (full.has(String(r.id))) this._fill(r, full.get(String(r.id))); });
      Migrate.data({ [k]: lite });
      if (!this.ready(lite)) return false;
    }
    return true;
  },
  // 목록 화면의 건수 (본문을 받기 전에는 서버가 알려 준 수)
  count(row, field) {
    if (row && Array.isArray(row[field])) return row[field].length;
    return (row && row._bodyN && row._bodyN[field]) || 0;
  }
};
window.BodyLoad = BodyLoad;

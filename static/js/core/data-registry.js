// =============================================================================
// 자료 묶음 레지스트리 · 파티션 · 쓰기 권한 (DataRegistry · Partition · Permission) — core/data-store.js 에서 나눔. data-backends.js · data-store.js 보다 먼저 불러옴
// =============================================================================


// -----------------------------------------------------------------------------
// 1. 데이터셋 레지스트리
// -----------------------------------------------------------------------------
var DataRegistry = {
  // part: "system" = 서브시스템 단위 / "id"·"empNo" = 행 단위 / null = 데이터셋 전체
  // scope: 저장 권한 그룹
  // 자료 묶음 정의는 core/datasets.js (DATASETS — 화면 · 서버가 같은 파일을 읽음)
  DEFS: DATASETS,

  get KEYS() { return Object.keys(this.DEFS); },

  get(key) {
    switch (key) {
      case "projectConfig": return WeekRegister.config();   // 지난 주차 실적을 등록하는 동안 옮긴 기준일은 저장하지 않음
      case "subsystemsMeta": return subsystemsMeta;
      case "standardDeliverablesMeta": return standardDeliverablesMeta;
      case "projectUsers": return projectUsers;
      case "wbsData": return WeekView.live();   // 지난 주 값을 보는 중이어도 지금 실적 (저장 · 비교 · 내보내기)
      case "deliverablesData": return deliverablesData;
      case "reqMasterData": return reqMasterData;
      case "vocData": return vocData;
      case "defectData": return defectData;
      case "patchData": return typeof patchData !== "undefined" && Array.isArray(patchData) ? patchData : [];
      case "dependencyData": return Array.isArray(dependencyData) ? dependencyData : [];
      case "riskData": return typeof riskData !== "undefined" && Array.isArray(riskData) ? riskData : [];
      case "actualsData": WeekView.capture(); return actualsData;
      case "historyData": return typeof historyData !== "undefined" && Array.isArray(historyData) ? historyData : [];
      case "staffingData": return typeof staffingData !== "undefined" && Array.isArray(staffingData) ? staffingData : [];
      case "noticesData": return typeof noticesData !== "undefined" ? noticesData : [];
      case "communicationsData": return typeof communicationsData !== "undefined" ? communicationsData : [];
      case "meetingsData": return typeof meetingsData !== "undefined" ? meetingsData : [];
      case "weeklyReportsData": return typeof weeklyReportsData !== "undefined" ? weeklyReportsData : [];
      case "todosData": return typeof todosData !== "undefined" && Array.isArray(todosData) ? todosData : [];
      case "processTypes": return typeof ProcessLib !== "undefined" ? ProcessLib.raw : null;
      // 테마는 프로젝트마다(projectConfig.uiTheme), 정하지 않은 프로젝트는 설정(app.ini default_theme)의 기본 테마.
      //  저장소에 남은 예전 전체 테마 값은 쓰지 않음 — 예전에 고른 Pop 이 새 · 가져온 프로젝트에 붙던 원인
      case "theme": return defaultTheme();
    }
    return undefined;
  },

  // 그 자리에서 고칠 때 (이름 바꾸기 …) — 화면이 쓰는 행 그대로
  raw(key) { return key === "wbsData" ? wbsData : key === "projectConfig" ? projectConfig : this.get(key); },

  set(key, val) {
    if (typeof Partition !== "undefined") Partition.touch();   // 자료 묶음을 통째로 바꿈 → 「저장 안 한 변경」 비교 글을 새로
    if (val === undefined || val === null) return;
    switch (key) {
      case "projectConfig":
        if (typeof val === "object") {
          // 처음 기본값 + 받은 값 — 지금 화면 값에 얹으면 저장본에서 지운 칸 · 다른 프로젝트의 칸이 남음
          if (!this._configDefault) this._configDefault = this.clone(projectConfig);
          projectConfig = Object.assign(this.clone(this._configDefault), val);
          WeekRegister.tookConfig(projectConfig);
          if (typeof ThemeScope !== "undefined") ThemeScope.apply();
        }
        break;
      case "subsystemsMeta": if (Array.isArray(val)) subsystemsMeta = val; break;
      case "standardDeliverablesMeta": if (Array.isArray(val)) standardDeliverablesMeta = val; break;
      case "projectUsers":
        // 이 프로젝트의 작업자(관리자 + 참여자)만 화면에 둠 — 전체 목록은 ProjectContext.allUsers
        if (Array.isArray(val) && val.length > 0) {
          ProjectContext.ensureLegacyMembership(val);
          ProjectContext.allUsers = val;
          projectUsers = ProjectContext.visibleUsers(val, ProjectContext.current);
        }
        break;
      case "wbsData": if (Array.isArray(val)) wbsData = val; break;
      case "deliverablesData": if (Array.isArray(val)) deliverablesData = val; break;
      case "reqMasterData": if (Array.isArray(val)) reqMasterData = val; break;
      case "vocData": if (Array.isArray(val)) vocData = val; break;
      case "defectData": if (Array.isArray(val)) defectData = val; break;
      case "patchData": if (Array.isArray(val)) patchData = val; break;
      case "dependencyData": if (Array.isArray(val)) dependencyData = val; break;
      case "riskData": if (Array.isArray(val)) riskData = val; break;
      case "actualsData": if (Array.isArray(val)) WeekView.setRows(val); break;
      case "historyData": if (Array.isArray(val)) historyData = val; break;
      case "staffingData": if (Array.isArray(val)) staffingData = val; break;
      case "noticesData": if (Array.isArray(val)) noticesData = val; break;
      case "communicationsData": if (Array.isArray(val)) communicationsData = val; break;
      case "meetingsData": if (Array.isArray(val)) meetingsData = val; break;
      case "weeklyReportsData": if (Array.isArray(val)) weeklyReportsData = val; break;
      case "todosData": if (Array.isArray(val)) todosData = val; break;
      case "processTypes": if (typeof ProcessLib !== "undefined" && typeof val === "object") ProcessLib.raw = val; break;
      case "theme": ThemeScope.apply(); break;
    }
  },

  // 현재 메모리 데이터 수집 (keys 미지정 시 전체)
  collect(keys) {
    const out = {};
    (keys || this.KEYS).forEach(k => { out[k] = this.get(k); });
    return out;
  },

  // 데이터 일괄 적용 (구버전 백업/JSON 파일 호환: 없는 키는 건너뜀)
  apply(data, keys) {
    if (!data || typeof data !== "object") return false;
    this.normalizeTerms(data);
    // [Workgroup] 보는 범위가 담당 서브시스템뿐이면 서버가 다른 서브시스템 요약 행(_ref)을 함께 보냄 → 따로 들고 저장하지 않음
    if (Array.isArray(data.wbsData)) WbsRef.take(data);
    // [Workgroup] 주간보고 · 회의: 서버는 머리만 보냄 — 이미 받아 둔 본문이 그대로면 이어 씀 (BodyLoad)
    BodyLoad.KEYS.forEach(k => { if (k in data) data[k] = BodyLoad.carry(k, data[k]); });
    (keys || this.KEYS).forEach(k => {
      if (k in data) this.set(k, data[k]);
    });
    if (Array.isArray(data.communicationsData)) Partition.ensureIds("communicationsData", communicationsData);
    return true;
  },

  clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); },

  // 예전 값 이름 바꾸기는 Migrate(core/migrate.js) 한 곳에서
  normalizeTerms(data) { return Migrate.data(data); }
};

// -----------------------------------------------------------------------------
// 2. 파티션 유틸 (서버 wbs_db_server.py 의 동일 로직과 짝을 이룸)
// -----------------------------------------------------------------------------
var Partition = {
  WHOLE: "*",

  ensureIds(key, rows) {
    const def = DataRegistry.DEFS[key];
    if (!def || def.part !== "id" || !Array.isArray(rows)) return;
    rows.forEach((r, i) => {
      if (r && typeof r === "object" && !r.id) r.id = `${key.replace("Data", "").toUpperCase()}-${Date.now().toString(36)}-${i}`;
    });
  },

  partOf(key, row) {
    const def = DataRegistry.DEFS[key];
    if (!def || !def.part) return this.WHOLE;
    const v = row && typeof row === "object" ? row[def.part] : "";
    return String(v === undefined || v === null ? "" : v);
  },

  // value → Map(part → rows[] | row | value)
  split(key, value) {
    const def = DataRegistry.DEFS[key];
    const m = new Map();
    if (!def || !def.part || !Array.isArray(value)) {
      m.set(this.WHOLE, value);
      return m;
    }
    value.forEach(row => {
      const p = this.partOf(key, row);
      if (def.part === "system") {
        if (!m.has(p)) m.set(p, []);
        m.get(p).push(row);
      } else {
        m.set(p, row);
      }
    });
    return m;
  },

  // 비교용 정규화 문자열 (계산 필드 제외)
  // 바뀜 비교용 문자열 — 계산 값(volatile)과 프로그램이 채우는 행 키는 빼고 비교
  //  (_uid · reqUid · predUids: 예전 행은 열 때 서브시스템 · ID 로 정해진 값을 채움 — 사용자가 고친 것이 아님. 저장하면 함께 기록됨)
  AUTO_KEYS: ["_uid", "reqUid", "predUids", "sourceUid", "_upd", "_updBy"],   // _upd · _updBy: 저장할 때 붙이는 최종 수정 시각 · 사람 (SyncManager._stampRows, 서버 row_stamp.self_stamp)
  //  행마다 글을 기억해 둠(행 객체 기준) — 화면을 바꿀 때마다 「저장 안 한 변경」을 비교해도 고친 것이 없으면 다시 글로 바꾸지 않음
  //  (대형: 주간보고 2년치를 화면 전환마다 글로 바꾸느라 1초 가까이 걸림). 자료를 고치면(persistChanges) · 저장 · 기준본을 새로 잡으면 touch() 로 비움
  _canonCache: new WeakMap(),
  touch() { this._canonCache = new WeakMap(); },
  canon(key, partVal) {
    const def = DataRegistry.DEFS[key] || {};
    const vol = new Set((def.volatile || []).concat(this.AUTO_KEYS));
    const rep = (k, v) => (vol.has(k) ? undefined : v);
    const one = r => {
      if (!r || typeof r !== "object") return JSON.stringify(r, rep);
      const c = this._canonCache.get(r);
      if (c && c.k === key) return c.s;
      const s = JSON.stringify(r, rep);
      this._canonCache.set(r, { k: key, s });
      return s;
    };
    return Array.isArray(partVal) ? "[" + partVal.map(r => (r === undefined ? "null" : one(r))).join(",") + "]" : one(partVal);
  },

  // 서버와 동일한 병합: base(전체 값) + changedParts{part: rows|row|null}
  merge(key, base, changedParts) {
    const def = DataRegistry.DEFS[key];
    if (!def || !def.part) {
      return Object.prototype.hasOwnProperty.call(changedParts, this.WHOLE) ? changedParts[this.WHOLE] : base;
    }
    const baseArr = Array.isArray(base) ? base : [];
    if (def.part === "system") {
      const order = [];
      const groups = new Map();
      baseArr.forEach(r => {
        const p = this.partOf(key, r);
        if (!groups.has(p)) { groups.set(p, []); order.push(p); }
        groups.get(p).push(r);
      });
      Object.keys(changedParts).forEach(p => {
        const rows = changedParts[p];
        if (!groups.has(p)) order.push(p);
        groups.set(p, Array.isArray(rows) ? rows : []);
      });
      const out = [];
      order.forEach(p => (groups.get(p) || []).forEach(r => out.push(r)));
      return out;
    }
    const out = [];
    const seen = new Set();
    baseArr.forEach(r => {
      const p = this.partOf(key, r);
      seen.add(p);
      if (Object.prototype.hasOwnProperty.call(changedParts, p)) {
        if (changedParts[p]) out.push(changedParts[p]);
      } else {
        out.push(r);
      }
    });
    Object.keys(changedParts).forEach(p => {
      if (!seen.has(p) && changedParts[p]) out.push(changedParts[p]);
    });
    return out;
  }
};

// -----------------------------------------------------------------------------
// 담당 서브시스템 값: "ALL"(전체) 또는 "A" · "A,B"(여러 개, 쉼표) — 멤버 정보의 subsystem 한 칸에 저장 (서버 permission.py 와 같은 규칙)
// -----------------------------------------------------------------------------
var SubsysList = {
  // 빈 값 = 담당 없음 (전체가 아님 — 전체는 「ALL」 이라고 적은 것만, 서버 permission.owns 와 같음)
  parse(v) {
    const list = String(v == null ? "" : v).split(",").map(x => x.trim()).filter(Boolean);
    return list.includes("ALL") ? ["ALL"] : [...new Set(list)];
  },
  join(list) { const l = this.parse((list || []).join(",")); return l.join(","); },
  isAll(v) { return this.parse(v)[0] === "ALL"; },
  has(v, sys) { const l = this.parse(v); return l[0] === "ALL" || l.includes(String(sys == null ? "" : sys).trim()); },
  // 화면 표시: "A, B" / 전체
  label(v) { return this.isAll(v) ? "ALL" : this.parse(v).join(", "); }
};
window.SubsysList = SubsysList;

// 이름으로 다른 것을 가리키는 칸 (서브시스템 · 멤버) — 어느 칸인지는 자료 묶음 정의(DataSets.sysFields · whoFields) 한 곳 (묶음이 늘어도 빠지지 않게)
//  칸 값: 글자(「A,B」 여러 개 포함) · 배열. 「목록[].칸」 은 행 안의 목록, 「칸@키=값」 은 그 키가 그 값인 행만
class NameRefs {
  constructor(fieldsOf) { this.fieldsOf = fieldsOf; }
  _each(fn) {
    Object.keys(DATASETS).forEach(k => {
      const fields = this.fieldsOf(k), v = DataRegistry.raw(k);
      if (!fields.length || !v || typeof v !== "object") return;
      (Array.isArray(v) ? v : [v]).forEach(row => fields.forEach(spec => {
        if (!row || typeof row !== "object") return;
        const [path, cond] = spec.split("@");
        if (cond) { const [ck, cv] = cond.split("="); if (String(row[ck]) !== cv) return; }
        const m = /^(\w+)\[\]\.(\w+)$/.exec(path);
        if (m) (Array.isArray(row[m[1]]) ? row[m[1]] : []).forEach(it => { if (it && typeof it === "object") fn(k, it, m[2], row); });
        else fn(k, row, path, row);
      }));
    });
  }
  // 칸 값에 그 이름이 있는지 · 바꾼 값
  //  (예전 자료의 이름에는 쉼표 · 앞뒤 공백이 있을 수 있음 — 통째로 같은 값도 그 이름)
  _has(v, name) {
    const n = String(name == null ? "" : name).trim();
    if (!n) return false;
    if (Array.isArray(v)) return v.some(x => String(x == null ? "" : x).trim() === n);
    const s = String(v == null ? "" : v);
    return s.trim() === n || s.split(",").some(x => x.trim() === n);
  }
  _swap(v, a, b) {
    const from = String(a).trim(), at = x => String(x == null ? "" : x).trim() === from;
    if (Array.isArray(v)) return v.map(x => (at(x) ? b : x));
    const s = String(v == null ? "" : v);
    return s.indexOf(",") === -1 || at(s) ? (at(s) ? b : v) : s.split(",").map(x => (at(x) ? b : x.trim())).join(",");
  }
  // 이름 바꾸기: 모든 자료의 그 칸을 새 이름으로 → 바꾼 칸 수
  rename(a, b) {
    let n = 0;
    if (!a || !b || a === b) return 0;
    this._each((k, obj, f) => { if (this._has(obj[f], a)) { obj[f] = this._swap(obj[f], a, b); n++; } });
    return n;
  }
  // 그 이름을 쓰는 자료 건수 (묶음별, 같은 행은 한 번) — 지우기 전 확인
  usage(name, skip) {
    const out = {}, seen = new Set();
    this._each((k, obj, f, row) => {
      const one = Array.isArray(DataRegistry.raw(k)) ? row : obj;   // 목록이 아닌 묶음(프로젝트 설정)은 그 안의 항목 수
      if (!(skip && skip(k, row)) && this._has(obj[f], name) && !seen.has(one)) { seen.add(one); out[k] = (out[k] || 0) + 1; }
    });
    return out;
  }
  // 그 이름을 쓰는 자료를 지움: 행 안의 목록은 그 항목만, 여러 이름이 든 칸은 그 이름만 빼고 남는 이름이 없으면 행을 지움
  //  unlinkOnly(묶음) 이면 행은 두고 이름만 뺌 (사람) · skip(묶음, 행) 은 그대로 둠 → 지운 행 { 묶음: [행] }
  purge(name, { unlinkOnly, skip }) {
    const gone = {}, without = v => (Array.isArray(v) ? v.filter(x => !this._has(x, name)) : this._has(String(v).trim(), name) && String(v).trim() === String(name).trim() ? ""
      : String(v).split(",").map(x => x.trim()).filter(x => x !== String(name).trim()).join(","));
    Object.keys(DATASETS).forEach(k => {
      const fields = this.fieldsOf(k), v = DataRegistry.raw(k);
      if (!fields.length || !v || typeof v !== "object") return;
      const keep = row => {
        if (!row || typeof row !== "object" || skip(k, row)) return true;
        let hit = false;
        const own = [];
        fields.forEach(spec => {
          const [path, cond] = spec.split("@"), m = /^(\w+)\[\]\.(\w+)$/.exec(path);
          if (cond) { const [ck, cv] = cond.split("="); if (String(row[ck]) !== cv) return; }
          if (m) { if (Array.isArray(row[m[1]])) row[m[1]] = row[m[1]].filter(it => !(it && this._has(it[m[2]], name))); return; }
          own.push(path);
          if (this._has(row[path], name)) { hit = true; row[path] = without(row[path]); }
        });
        if (!hit || unlinkOnly(k)) return true;
        const left = own.map(f => row[f]).find(x => (Array.isArray(x) ? x.length : String(x || "").trim()));   // 다른 서브시스템도 함께 맡은 행은 남김
        if (!left) return false;
        own.forEach(f => { if (!Array.isArray(row[f]) && !String(row[f] || "").trim()) row[f] = Array.isArray(left) ? left[0] : left; });
        return true;
      };
      if (!Array.isArray(v)) { keep(v); return; }
      const rest = v.filter(row => { const ok = keep(row); if (!ok) (gone[k] = gone[k] || []).push(row); return ok; });
      if (gone[k]) DataRegistry.set(k, rest);
    });
    return gone;
  }
}
var SubsysData = new NameRefs(k => DataSets.sysFields(k));
window.SubsysData = SubsysData;
// 사람 칸(datasets.js who) — 멤버 ID 로 저장 · 화면은 이름 (Who). 멤버를 빼기 전 그 사람의 자료 건수
var MemberData = new NameRefs(k => DataSets.whoFields(k));
window.MemberData = MemberData;

// 사람 칸 값 ↔ 이름: 저장은 멤버 ID (이름을 바꿔도 · 같은 이름이 둘이어도 같은 사람), 멤버가 아닌 사람(협력사 등)은 글자 그대로
//  화면 · 보고서 · 엑셀은 Who.name(값), 입력 · 엑셀 읽기 · 붙여넣기는 Who.id(글자), 「나인가」는 RowRules.isMe (서버와 같은 규칙)
var Who = {
  _by: null,
  reset() { this._by = null; },
  // 이 프로젝트에서 뺀 멤버의 이름 (프로젝트 설정 pastMembers: 멤버 ID → 이름) — 뺀 뒤에도 그 사람이 한 일의 담당자가 이름으로 보임
  _pastOf() { return (typeof projectConfig !== "undefined" && projectConfig && projectConfig.pastMembers) || null; },   // debt-ok: 단위 시험 · 화면을 읽는 순서에서 아직 없을 수 있음
  left(u) {
    if (!u || !u.empNo || !String(u.name || "").trim()) return;
    projectConfig.pastMembers = Object.assign({}, projectConfig.pastMembers, { [u.empNo]: String(u.name).trim() });
    this.reset();
  },
  _idx() {
    const src = typeof projectUsers !== "undefined" && Array.isArray(projectUsers) ? projectUsers : [];
    const old = this._pastOf();
    if (this._by && this._src === src && this._n === src.length && this._old === old) return this._by;
    this._src = src; this._n = src.length; this._old = old;
    const id = new Map(), nm = new Map(), past = new Map();
    Object.keys(old || {}).forEach(e => past.set(e.toLowerCase(), { empNo: e, name: old[e] }));
    src.forEach(u => {
      if (!u || !u.empNo) return;
      id.set(String(u.empNo).toLowerCase(), u);
      const n = String(u.name || "").trim();
      if (n) { if (!nm.has(n)) nm.set(n, []); nm.get(n).push(u); }
    });
    return (this._by = { id, nm, past });
  },
  user(v) { return this._idx().id.get(String(v == null ? "" : v).trim().toLowerCase()) || null; },
  // 보이는 이름 (같은 이름이 둘이면 「이름(ID)」)
  name(v) {
    const u = this.user(v);
    if (!u) { const p = this._idx().past.get(String(v == null ? "" : v).trim().toLowerCase()); return p ? p.name : String(v == null ? "" : v); }
    const n = String(u.name || "").trim() || u.empNo, dup = (this._idx().nm.get(n) || []).length > 1;
    return dup ? `${n}(${u.empNo})` : n;
  },
  // 입력 글자 → 저장 값: 멤버 ID 그대로 · 한 사람뿐인 이름 → 그 ID · 「이름(ID)」 → ID · 나머지는 글자 그대로
  id(text) {
    const s = String(text == null ? "" : text).trim();
    if (!s) return "";
    const u = this.user(s);
    if (u) return u.empNo;
    const m = /\(([^()]+)\)\s*$/.exec(s), mu = m ? this.user(m[1]) : null;
    if (mu) return mu.empNo;
    const l = this._idx().nm.get(s);
    if (l) return l.length === 1 ? l[0].empNo : s;
    const gone = [...this._idx().past.values()].filter(p => p.name === s && !this.user(p.empNo));   // 뺀 멤버 (엑셀로 받아 다시 올려도 같은 사람)
    return gone.length === 1 ? gone[0].empNo : s;
  },
  // 모든 사람 칸을 멤버 ID 로 (열 때 · 엑셀 올리기 · 붙여넣기 뒤 — 이미 ID 면 그대로) → 바꾼 칸 수
  toIds() {
    let n = 0;
    MemberData._each((k, obj, f) => { const v = obj[f]; if (typeof v === "string" && v) { const w = this.id(v); if (w !== v) { obj[f] = w; n++; } } });
    return n;
  }
};
window.Who = Who;

// [Workgroup] 다른 서브시스템 WBS 요약 행 (서버 permission.scope_view 의 _ref — 레벨 1 요약 · 내 Task 의 선행 · 외부 의존 관련 Task)
//  화면 표 · 저장에는 들어가지 않고, 번호 매기기(전체 서브시스템 순서) · 선행 · 외부 의존 계산에만 (WBSEngine.idMap)
var WbsRef = {
  rows: [],
  take(data) {
    const refs = data.wbsData.filter(r => r && r._ref);
    if (refs.length || data.wbsData.length) this.rows = refs;
    if (refs.length) data.wbsData = data.wbsData.filter(r => !(r && r._ref));
  }
};
window.WbsRef = WbsRef;

// -----------------------------------------------------------------------------
// 3. 저장 권한 (서버에서도 동일 규칙으로 재검증)
// -----------------------------------------------------------------------------
var Permission = {
  user() {
    return (typeof AuthManager !== "undefined" && AuthManager.getCurrentUser) ? AuthManager.getCurrentUser() : { role: "SYS_ADMIN", subsystem: "ALL" };
  },
  role() {
    const u = this.user();
    return (typeof AuthManager !== "undefined" && AuthManager.normalizeRole) ? AuthManager.normalizeRole(u.role) : "SYS_ADMIN";
  },
  // 권한 표(core/permissions.js) 읽기: 그 역할이 목록에 있는가
  allows(list) { return (PERMISSIONS.write[list] || PERMISSIONS[list] || []).indexOf(this.role()) !== -1; },
  isManager() { return this.allows("master"); },
  // 프로젝트 전체를 보는가 (아니면 담당 서브시스템 + 공통 — 서버가 그만큼만 보냄)
  seesAll() { return this.allows("seeAll") || SubsysList.isAll(this.ownSubsystem()) || !projectConfig || projectConfig.viewAllSubsystems !== false; },   // 담당 외 조회: 처음 값 = 허용
  // 전체 서브시스템 데이터 수정 가능 여부 — 관리자 · PM, 담당이 ALL 인 PL · 멤버 (그 밖은 담당 서브시스템)
  canEditAllSubsystems() { return this.allows("subsystemAll") || (this.allows("subsystemOwn") && SubsysList.isAll(this.ownSubsystem())); },
  // WBS 상위 레벨(1 ~ N) 행의 추가 · 삭제 · 이름 · 가중치 변경 (일정은 하위에서 자동 계산)
  upperLevel() { const n = parseInt(typeof projectConfig !== "undefined" && projectConfig && projectConfig.upperLevel, 10); return n >= 1 && n <= 4 ? n : PERMISSIONS.upperLevel; },
  canEditUpper(level) {
    if (!this.allows("upperLock") || (parseInt(level, 10) || 1) > this.upperLevel()) return true;
    return this.role() === "LEAD" && !!(typeof projectConfig !== "undefined" && projectConfig && projectConfig.leadUpperEdit);   // 소형 프로젝트: PL 도 담당의 상위 레벨
  },
  // 담당 서브시스템 원래 값 ("ALL" · "A" · "A,B") — 목록은 ownSubsystems(), 화면 표시는 SubsysList.label
  ownSubsystem() { return String(this.user().subsystem || ""); },
  ownSubsystems() { return SubsysList.parse(this.ownSubsystem()); },
  // 담당 중 첫 서브시스템 (기본 선택값) — 전체 담당이면 "ALL"
  firstOwnSubsystem() { return this.ownSubsystems()[0]; },

  // 허용 칸만 고치는 자료인가 (멤버: WBS 실적 · 요구사항 · 산출물 · 외부 의존 상태) — 담당 서브시스템 안에서
  fieldOnly(key, sys) {
    return RowRules.fieldOnly(key, this.role()) && (sys === undefined || SubsysList.has(this.ownSubsystem(), sys));
  },
  // 투입 인력을 보는 방식: "full"(관리자 · PM · PMO) · "masked"(요약 · 성명 가림) · ""(보지 않음)
  staffView() {
    const s = PERMISSIONS.staffing, r = this.role(), has = k => (s[k] || []).indexOf(r) !== -1;
    if (has("full")) return "full";
    if (has("maskedIfAll") && SubsysList.isAll(this.ownSubsystem())) return "masked";
    return "";
  },
  // WBS 실적 칸을 이 행에서 고칠 수 있는가 (멤버는 자기 담당 Task 만)
  canEditActual(row) {
    if (!row || WeekView.locked(row.system)) return false;   // 확정한 주의 실적은 확정을 취소한 뒤에
    if (row._ov) return WeekView.canRegister(row.system);   // 지난 주 실적은 PM · 담당 PL 만
    if (this.canWriteSubsystem(row.system) && !this.fieldOnly("wbsData")) return true;
    return this.fieldOnly("wbsData", row.system) && RowRules.ownsTask(row, (typeof wbsData !== "undefined" ? wbsData : []).filter(t => t.system === row.system), this.user());
  },
  // 계획 · 구조 칸(이름 · 일정 · 가중치 · 담당자 · 행 추가/삭제)을 고칠 수 있는가
  canEditPlan(row) { return !!row && this.canWriteSubsystem(row.system) && !this.fieldOnly("wbsData"); },

  // 행 하나를 고칠 수 있는 정도 → null(모두) · true(허용 칸만 — 멤버의 상태 · 실적) · false(못 고침)
  //  상세 패널 · 회의 화면을 미리 잠가 「저장할 때 원래대로 돌아가는」 일이 없게 (서버 규칙과 같음)
  rowEditMode(key, row) {
    const def = DataRegistry.DEFS[key] || {}, role = this.role();
    if (RowRules.fieldOnly(key, role)) return this.fieldOnly(key, row && row.system);
    if ((def.scope === "subsystem" || def.scope === "risk") && !this.canWritePart(key, row ? String(row.system || "") : "", row)) return false;
    if (def.scope === "shared" && !this.allows("shared")) return false;
    if (def.scope === "staffing" && !this.allows("staffing")) return false;
    if ((RowRules._has("createOwn", key, role) || RowRules._has("editOwn", key, role)) && row && row.id != null && !RowRules.mine(key, row, this.user()) && !this._isNewRow(key, row)) return false;
    return null;
  },
  // 아직 저장하지 않은 새 행 (등록자 regBy 는 저장할 때 붙으므로 그 전에는 내 것으로 봄)
  _isNewRow(key, row) {
    const base = (typeof SyncManager !== "undefined" && SyncManager.baselineVal[key]) || new Map(), id = String(row.id);
    for (const v of base.values()) if ((Array.isArray(v) ? v : [v]).some(r => r && String(r.id) === id)) return false;
    return true;
  },
  // 회의: 통째로 고치기(등록 · 주관한 회의) / Action Item 하나(남의 회의라도 내가 담당이면 상태 · 결과)
  canEditMeeting(m) { return this.rowEditMode("meetingsData", m) === null; },
  canEditAction(m, a) {
    if (this.canEditMeeting(m)) return true;
    return this.allows("shared") && !!a && RowRules.isMe(a.owner, this.user());
  },
  // 행 지우기: 행 단위 규칙이 있는 역할(멤버의 VOC · 결함 · 패치 · 회의 · 글, 조회의 VOC)은 자기가 등록 · 주관 · 작성한 행만
  //  허용 칸만 고치는 자료(멤버의 WBS · 요구사항 · 산출물 · 외부 의존)는 지우지 못함
  canDeleteRow(key, row, quiet) {
    const role = this.role();
    let ok = true;
    if (RowRules.fieldOnly(key, role)) ok = false;
    else if (["deleteOwn", "createOwn", "editOwn"].some(r => RowRules._has(r, key, role))) ok = RowRules.mine(key, row, this.user());
    if (!ok && !quiet) showToast(I18N.t(RowRules.fieldOnly(key, role) ? "⛔ 이 목록은 상태 · 실적 칸만 고칠 수 있습니다 (추가 · 삭제는 PL · PM)." : "⛔ 내가 등록한 항목만 지울 수 있습니다."), "warning");
    return ok;
  },

  // 그 자료에서 행을 만들 · 옮길 수 있는 서브시스템 (맨 위 조회 범위 순서 먼저)
  writableSystems(key) {
    const all = getAllSubsystemNames(), first = Scope.systems().filter(s => all.includes(s));
    return first.concat(all.filter(s => !first.includes(s))).filter(s => this.canWritePart(key, s, { system: s }));
  },
  // 새 행의 서브시스템: 원하는 곳을 고칠 수 있으면 그대로, 아니면 고칠 수 있는 첫 서브시스템 (없으면 "")
  newRowSystem(key, want) {
    const ok = this.writableSystems(key);
    return ok.includes(want) ? want : (ok[0] || "");
  },
  canWriteSubsystem(sys) {
    if (this.canEditAllSubsystems()) return true;
    return this.allows("subsystemOwn") && SubsysList.has(this.ownSubsystem(), sys);
  },

  // row: 현재 행(또는 삭제 시 기준본 행)
  canWritePart(key, part, row) {
    const def = DataRegistry.DEFS[key];
    if (!def) return false;
    switch (def.scope) {
      case "master": return this.allows("master");
      case "staffing": return this.allows("staffing");
      case "pref": return this.allows("pref");
      case "system": return this.allows("system");
      case "users":
        if (this.allows("users")) return true;
        return String(part).toLowerCase() === String(this.user().empNo || "").toLowerCase();
      case "subsystem":
        if (this.allows("subsystemAll")) return true;
        if (RowRules._has("createOwn", key, this.role())) return SubsysList.has(this.ownSubsystem(), part);   // 조회: VOC 등록 · 자기 VOC
        return this.allows("subsystemOwn") && !RowRules.fieldOnly(key, this.role()) && SubsysList.has(this.ownSubsystem(), part);
      case "weekly": {
        if (this.allows("weeklyAll")) return true;
        if (!this.allows("weeklyOwn")) return false;
        if (SubsysList.isAll(this.ownSubsystem())) return true;
        const r = row || {};
        return r.scope === "SYS" && SubsysList.has(this.ownSubsystem(), r.scopeValue);
      }
      case "shared": return this.allows("shared");
      case "actuals": return this.allows("weeklyAll") || (this.allows("weeklyOwn") && SubsysList.has(this.ownSubsystem(), part));   // 지난 주 실적 등록: PM 전체 · PL 담당
      case "history": return false;   // 화면은 쓰지 않음 — 서버 역할이 저장할 때 기록 (LocalBackend.save · server/history.py)
      case "risk": return this.allows("subsystemAll") || (this.allows("riskOwn") && SubsysList.has(this.ownSubsystem(), part) && String(part || "") !== "");
      case "personal": {
        const r = row || (DataRegistry.get(key) || []).find(x => String(x.id) === String(part)) || {};
        return String(r.owner || "").toLowerCase() === String(this.user().empNo || "").toLowerCase();
      }
    }
    return false;
  }
};

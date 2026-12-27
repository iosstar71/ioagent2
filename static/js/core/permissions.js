// =============================================================================
// 권한 표 (역할 × 자료 · 메뉴) — 한 곳. Workgroup 서버(server/permission.py)도 이 파일의 표시(PERM-JSON) 사이 JSON 을 그대로 읽음
//  관리자가 사람마다 정하는 것은 역할 + 담당 서브시스템뿐 — 할 수 있는 일 · 보는 범위 · 메뉴는 역할이 정함
//  - seeAll: 담당과 상관없이 프로젝트 전체를 봄. 그 밖의 역할은 담당 서브시스템 + 공통만 (담당 = 전체면 전체)
//  - write: 자료 묶음의 저장 범위(scope)별로 저장할 수 있는 역할. *Own = 담당 서브시스템만 (riskOwn: 리스크 · 이슈 — 프로젝트 공통 행은 PM)
//  - upperLock: WBS 상위 레벨(1 ~ upperLevel) 행을 추가 · 삭제 · 이름 · 가중치 변경할 수 없는 역할 (일정은 하위에서 자동 계산)
//  - rows: 행 단위 규칙 (화면 RowRules · 서버 permission.row_filter / apply_patch 가 같은 표를 읽음)
//      fieldOnly: 그 역할은 이 자료의 fields 칸만 고침 — 행 추가 · 삭제 없이 바뀐 칸만 보냄(patch, 체크아웃 없이 행 단위 저장)
//      ownTaskOnly: fieldOnly 중 자기 담당 Task(담당자가 비면 위 Task 의 담당자) 행만
//      deleteOwn: 고치기 · 등록은 되고 지우기는 자기가 등록한 행만 / createOwn: 등록 + 자기가 등록한 행만 고치기 · 지우기
//      editOwn: 등록은 되고, 남의 행(등록 · 주관 · 글쓴이가 아닌)은 fields 칸만 (회의는 자기 Action Item 만)
//      ownSysRow: fieldOnly 중 담당 서브시스템 행만 (투입 인력: PL 은 담당 인원의 실적만)
//  - baselineConfirm: PM 의 기준선 변경안을 확정 · 반려하는 역할 (프로젝트 설정 「PM 단독 기준선 확정」이면 PM 이 바로 확정)
//  - projectDownload: 프로젝트 하나를 백업 파일(엑셀 · JSON)로 내려받는 역할 — 복원(올리기)은 관리자 역할(master)만
//  - actualFields: WBS 실적 칸 (실적만 바뀐 행은 실적 기록 시각 — 서버 역할 stamp)
//  - view: 보는 범위 — commonSystems 「공통」으로 보는 서브시스템 값(누구나 봄) · 다른 서브시스템 WBS 요약 칸(1레벨 · 연결 Task = refFields, 나머지 = refLite)
//  - 관리자 역할(관리자 · PM)은 write.master (화면 Permission.isManager · 서버 common.MANAGER_ROLES)
//  - tabs: 이 역할만 여는 메뉴 (없는 메뉴는 모두)
//  - staffing: 투입 인력을 보는 방식 — full 전체를 보고 고침(관리자 · PM · PMO, 저장은 write.staffing) · own 담당 서브시스템 인원(실명, 실적만 고침)
//      maskedIfAll: 담당이 전체(ALL)일 때만 요약 = 성명 가림(경영진), 아니면 보지 않음
//  - editions: 같은 기능이 판마다 다르게 동작하는 것의 판별 기본값 (화면 코드에 isLocal() 분기를 두지 않고 여기를 읽음 — Edition.get)
//      storage: 저장소 — LOCAL 이 브라우저(JS 서버 LocalBackend) · SQLITE 가 서버(ServerBackend) (DbConnector · ModeGuard 가 읽음)
//      projectAdmin: 프로젝트를 만들고 · 지우고 · 전환하는 역할 (SimpleL 은 PM 이 그 PC 자료의 주인이라 PM 포함)
//      login: 쓸 수 있는 로그인 방식 — 첫째가 기본 (ID_ONLY: PL 이하는 ID 만 · STARTUP_ONLY: 모두 암호)
//      hideDefaultProject: 기본 프로젝트(DEFAULT)를 목록에서 숨김
//      viewScope: 서버 역할이 읽을 때 보는 범위로 거름 (담당 서브시스템 + 공통, 다른 서브시스템 WBS 는 요약) — SimpleL 은 한 PC 의 자료라 기본 끔
//  JSON 부분은 엄격한 JSON (따옴표 · 끝 쉼표 없음) — 서버가 json 으로 읽음
// =============================================================================
var PERMISSIONS = /*PERM-JSON*/{
  "roles": ["SYS_ADMIN", "PM", "PMO", "LEAD", "MEMBER", "VIEWER"],
  "seeAll": ["SYS_ADMIN", "PM", "PMO"],
  "write": {
    "master": ["SYS_ADMIN", "PM"],
    "pref": ["SYS_ADMIN", "PM"],
    "system": ["SYS_ADMIN"],
    "users": ["SYS_ADMIN", "PM"],
    "subsystemAll": ["SYS_ADMIN", "PM"],
    "subsystemOwn": ["LEAD", "MEMBER"],
    "weeklyAll": ["SYS_ADMIN", "PM"],
    "weeklyOwn": ["LEAD"],
    "riskOwn": ["LEAD"],
    "staffing": ["SYS_ADMIN", "PM", "PMO"],
    "shared": ["SYS_ADMIN", "PM", "PMO", "LEAD", "MEMBER"]
  },
  "rows": {
    "fieldOnly": {"wbsData": ["MEMBER"], "reqMasterData": ["MEMBER"], "deliverablesData": ["MEMBER"], "dependencyData": ["MEMBER"], "staffingData": ["LEAD"]},
    "fields": {
      "wbsData": ["aStart", "aEnd", "aProg"],
      "reqMasterData": ["status"],
      "deliverablesData": ["status", "doneDate", "note"],
      "dependencyData": ["status", "promiseDate", "doneDate", "checkedAt", "log"],
      "noticesData": ["viewCount"],
      "communicationsData": ["replies", "status", "viewCount"],
      "staffingData": ["actual"]
    },
    "ownTaskOnly": ["wbsData"],
    "ownSysRow": ["staffingData"],
    "deleteOwn": {"vocData": ["MEMBER"], "defectData": ["MEMBER"], "patchData": ["MEMBER"]},
    "createOwn": {"vocData": ["VIEWER"]},
    "editOwn": {"meetingsData": ["MEMBER"], "noticesData": ["PMO", "LEAD", "MEMBER"], "communicationsData": ["PMO", "LEAD", "MEMBER"]}
  },
  "baselineConfirm": ["PMO"],
  "projectDownload": ["SYS_ADMIN", "PM", "PMO"],
  "upperLock": ["LEAD", "MEMBER"],
  "upperLevel": 2,
  "actualFields": ["aStart", "aEnd", "aProg"],
  "view": {
    "commonSystems": ["", "ALL", "공통", "PMO"],
    "refLite": ["id", "system", "level", "pStart", "pEnd", "aProg", "weight", "weightScore"],
    "refFields": ["id", "_uid", "system", "level", "name", "pStart", "pEnd", "aStart", "aEnd", "pProg", "aProg", "weight", "isLeaf", "status", "pred"]
  },
  "tabs": {
    "tab-config": ["SYS_ADMIN"],
    "tab-master": ["SYS_ADMIN", "PM"],
    "tab-staffing": ["SYS_ADMIN", "PM", "PMO", "LEAD", "VIEWER"]
  },
  "staffing": {"full": ["SYS_ADMIN", "PM", "PMO"], "own": ["LEAD"], "maskedIfAll": ["VIEWER"]},
  "editions": {
    "STANDALONE": {"storage": "LOCAL", "projectAdmin": ["SYS_ADMIN", "PM"], "login": ["ID_ONLY", "STARTUP_ONLY"], "hideDefaultProject": true, "viewScope": false},
    "WORKGROUP": {"storage": "SQLITE", "projectAdmin": ["SYS_ADMIN"], "login": ["STARTUP_ONLY"], "hideDefaultProject": false, "viewScope": true}
  }
}/*PERM-JSON*/;
window.PERMISSIONS = PERMISSIONS;

// 이 판의 기본값 (APP_CONFIG.edition — conf/app.ini 의 edition)
var Edition = {
  name() { return (typeof APP_CONFIG !== "undefined" && APP_CONFIG.edition) || "STANDALONE"; },
  get(key) { const e = PERMISSIONS.editions[this.name()] || PERMISSIONS.editions.STANDALONE; return e[key]; },
  has(key, role) { return (this.get(key) || []).indexOf(role) !== -1; }
};
window.Edition = Edition;

// 행 단위 규칙 — 서버 workgroup/server/permission.py 의 row_filter · apply_patch 와 같은 규칙 (단위 시험 run_unit.js)
var RowRules = {
  _has(rule, key, role) { return ((PERMISSIONS.rows[rule] || {})[key] || []).indexOf(role) !== -1; },
  fieldOnly(key, role) { return this._has("fieldOnly", key, role); },
  fields(key) { return PERMISSIONS.rows.fields[key] || []; },
  rowKey(r) { return r && r.id != null ? String(r.id) : (r && r._uid ? String(r._uid) : ""); },
  // 성명 가림: 첫 낱말의 처음 · 끝 글자만 (김철수 → 김*수, 김수 → 김*) — 서버 permission.mask_name 과 같음
  maskName(n) {
    const s = String(n || ""), i = s.indexOf(" "), w = i < 0 ? s : s.slice(0, i), rest = i < 0 ? "" : s.slice(i);
    const m = w.length <= 1 ? w : w.length === 2 ? w[0] + "*" : w[0] + "*".repeat(w.length - 2) + w[w.length - 1];
    return m + rest;
  },
  // 사람 칸(담당자 · 요청자 · 주관)이 이 사용자인가 — 멤버 ID 로 저장 (예전 자료의 이름 글자도 받음). 서버 permission.is_me 와 같은 규칙
  isMe(v, u) {
    const s = String(v == null ? "" : v).trim();
    if (!s || !u) return false;
    return s.toLowerCase() === String(u.empNo || "").toLowerCase() || (!!String(u.name || "").trim() && s === String(u.name).trim());
  },
  // 행의 주인: 등록한 사람(regBy) · 회의 주관자 · 글쓴이
  mine(key, row, u) {
    if (!row || !u) return false;
    const me = String(u.empNo || "").toLowerCase();
    return (row.regBy && String(row.regBy).toLowerCase() === me) || (row.authorEmpNo && String(row.authorEmpNo).toLowerCase() === me)
      || (key === "meetingsData" && this.isMe(row.host, u));
  },
  // WBS Task 담당자 — 비어 있으면 가장 가까운 위 Task 의 담당자 (WBS 번호로 찾음)
  //  byId: 여러 행을 볼 때 미리 만든 Map(WBS 번호 → 행) — 행마다 다시 만들지 않게
  ownerOf(row, rows, byId) {
    if (!row) return "";
    if (String(row.owner || "").trim()) return String(row.owner).trim();
    byId = byId || new Map((rows || []).map(r => [String(r.id), r]));
    const id = String(row.id || "");
    for (let k = id.lastIndexOf("."); k > 0; k = id.lastIndexOf(".", k - 1)) {
      const up = byId.get(id.slice(0, k));
      if (up && String(up.owner || "").trim()) return String(up.owner).trim();
    }
    return "";
  },
  ownsTask(row, rows, u, byId) { return this.isMe(this.ownerOf(row, rows, byId), u); },
  idMap(rows) { return new Map((rows || []).map(r => [String(r.id), r])); },
  _list(v) { return Array.isArray(v) ? v : (v ? [v] : []); },
  _same(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); },
  _diffKeys(a, b) { return [...new Set(Object.keys(a || {}).concat(Object.keys(b || {})))].filter(f => f[0] !== "_" && !this._same(a[f], b[f])); },
  // 남의 회의: 자기가 담당인 Action Item 만 (추가 · 삭제 · 담당 바꾸기 없이)
  _ownActionsOnly(cur, base, u) {
    if (this._diffKeys(cur, base).some(f => f !== "actionItems" && f !== "updatedAt")) return false;
    const a = cur.actionItems || [], b = base.actionItems || [];
    if (a.length !== b.length) return false;
    return a.every((x, i) => this._same(x, b[i]) || (x.id === b[i].id && this.isMe(b[i].owner, u) && x.owner === b[i].owner));
  },
  // 이 역할이 파티션을 base → cur 로 바꿔도 되는가 → "" = 됨, 아니면 이유
  check(key, role, u, cur, base) {
    const del = this._has("deleteOwn", key, role), cre = this._has("createOwn", key, role), edit = this._has("editOwn", key, role);
    if (!del && !cre && !edit) return "";
    const B = new Map(this._list(base).map(r => [this.rowKey(r), r])), C = new Map(this._list(cur).map(r => [this.rowKey(r), r]));
    for (const [id, b] of B) {
      const c = C.get(id);
      if (!c) { if (!this.mine(key, b, u)) return "delete"; continue; }
      // 프로그램이 붙이는 값("_" — 고유 키 · 수정 시각)만 다르면 바뀐 것이 아님
      if (!this._diffKeys(c, b).length || this.mine(key, b, u) || del) continue;
      if (cre) return "edit";
      const extra = this._diffKeys(c, b).filter(f => this.fields(key).indexOf(f) === -1);
      if (key === "meetingsData" ? !this._ownActionsOnly(c, b, u) : extra.length) return "edit";
    }
    return "";
  },
  // 기준선 확정 역할의 프로젝트 설정 저장: 확정 대기 변경안의 결정(확정 · 반려)만 바뀌었는가 — 서버 permission.baseline_only
  BL_DECIDE: ["status", "decidedBy", "decidedAt", "decideReason"],
  //  그 밖의 칸은 보지 않음 — 화면이 고쳐 둔 값(메뉴 위치 · SDLC 정리 등)이 섞여도 서버는 기준선 이력만 받고 나머지는 서버 값 그대로
  baselineOnly(cur, base) {
    if (!cur || !base) return false;
    const a = cur.baselines || [], b = base.baselines || [];
    if (a.length !== b.length || this._same(a, b)) return false;
    return a.every((x, i) => this._same(x, b[i]) || (b[i].status === "draft" && ["confirmed", "rejected"].indexOf(x.status) !== -1
      && this._diffKeys(x, b[i]).every(f => this.BL_DECIDE.indexOf(f) !== -1)));
  },
  // 허용 칸만 고치는 역할: 바뀐 칸 목록 [{id, set, was}] (행 추가 · 삭제 · 다른 칸은 버림)
  patch(key, u, cur, base) {
    const f = this.fields(key), own = (PERMISSIONS.rows.ownTaskOnly || []).indexOf(key) !== -1;
    const ownSys = (PERMISSIONS.rows.ownSysRow || []).indexOf(key) !== -1;
    // 행은 고유 키(_uid)로 맞춤 — WBS 번호는 PL 이 Task 를 끼워 넣으면 바뀜. 서버는 uid → (없으면) 번호 + 이름(nm)으로 찾음
    const uk = r => (r && r._uid ? "u:" + r._uid : "i:" + this.rowKey(r));
    const C = new Map(this._list(cur).map(r => [uk(r), r])), baseRows = this._list(base), out = [], byId = own ? this.idMap(baseRows) : null;
    baseRows.forEach(b => {
      const c = C.get(uk(b));
      if (!c || (own && !this.ownsTask(b, baseRows, u, byId)) || (ownSys && !(b.subsystem && SubsysList.has(u.subsystem, b.subsystem)))) return;
      const set = {}, was = {};
      f.forEach(k => { if (!this._same(c[k], b[k])) { set[k] = c[k] === undefined ? null : c[k]; was[k] = b[k] === undefined ? null : b[k]; } });
      if (Object.keys(set).length) out.push(Object.assign({ id: this.rowKey(b), set, was }, b._uid ? { uid: String(b._uid) } : {}, b.name !== undefined ? { nm: String(b.name || "") } : {}));
    });
    return out;
  },
  // patch 를 행 목록에 반영한 새 목록 (SimpleL 저장 · 서버 apply_patch 와 같은 결과)
  applyPatch(rows, items) {
    const byUid = new Map((items || []).filter(x => x.uid).map(x => [String(x.uid), x])), byId = new Map((items || []).filter(x => !x.uid).map(x => [String(x.id), x]));
    return this._list(rows).map(r => { const x = (r._uid && byUid.get(String(r._uid))) || byId.get(this.rowKey(r)); return x ? Object.assign({}, r, x.set) : r; });
  }
};
window.RowRules = RowRules;

// 허용 칸만 고치는 역할(멤버): 목록 행 HTML 에서 허용 칸(RowRules.fields)만 열어 두고 나머지 입력칸 · 지우기 단추는 잠금
//  칸 이름은 data-change-args(UiEvents.args 의 JSON) 또는 data-*-field="이름" 에서 찾음. open=false 면 모두 잠금(담당 밖 행)
var RowLock = {
  html(key, html, open) {
    const f = open === false ? [] : RowRules.fields(key);
    const ok = a => f.some(x => a.indexOf(`&quot;${x}&quot;`) !== -1 || a.indexOf(`-field="${x}"`) !== -1 || a.indexOf(` data-f="${x}"`) !== -1);
    return html
      .replace(/<(input|select|textarea)\b([^>]*)>/g, (m, t, a) => /\s(readonly|disabled)(\s|>|=|$)/.test(a) || ok(a) ? m : `<${t} ${t === "select" ? "disabled" : "readonly"}${a}>`)
      .replace(/<button\b([^>]*(?:\bbtn-danger\b|data-btn="delete")[^>]*)>/g, (m, a) => /\bdisabled\b/.test(a) ? m : `<button disabled${a}>`);
  },
  // 화면 조각 전체를 읽기 전용으로 (입력칸 · 선택 · 단추) — lock-keep 표시가 있는 단추(닫기 · 이동)만 남김
  all(html) {
    return html
      .replace(/<(input|textarea)\b(?![^>]*\breadonly\b)([^>]*)>/g, "<$1 readonly$2>")
      .replace(/<select\b(?![^>]*\bdisabled\b)/g, "<select disabled")
      .replace(/<button\b(?![^>]*\b(?:lock-keep|disabled)\b)([^>]*)>/g, "<button disabled$1>");
  },
  // 이 행을 잠가야 하나 → null(잠그지 않음) · true(허용 칸만) · false(모두)
  mode(key, row) {
    if (!Permission.fieldOnly(key)) return null;
    return Permission.fieldOnly(key, row && row.system);
  }
};
window.RowLock = RowLock;

// 프로젝트 설정 ⑤ 권한 · 보는 범위 — 프로젝트마다 다른 세 가지 (projectConfig.upperLevel · leadUpperEdit · viewAllSubsystems)
//  서버(Workgroup)도 같은 값을 읽어 저장 검사 · 보내는 범위에 씀 — 보는 범위는 다시 불러와야 바뀜
var AccessRules = {
  render() {
    const cfg = projectConfig || {}, set = (id, f) => { const el = document.getElementById(id); if (el) f(el); };
    set("cfgUpperLevel", el => { el.value = String(Permission.upperLevel()); });
    set("cfgLeadUpperEdit", el => { el.checked = !!cfg.leadUpperEdit; });
    set("cfgViewAllSubsystems", el => { el.checked = !!cfg.viewAllSubsystems; });
    set("cfgBaselinePmSolo", el => { el.checked = !!cfg.baselinePmSolo; });
  },
  apply() {
    const val = id => document.getElementById(id);
    projectConfig.upperLevel = parseInt(val("cfgUpperLevel").value, 10) || PERMISSIONS.upperLevel;
    projectConfig.leadUpperEdit = !!val("cfgLeadUpperEdit").checked;
    if (val("cfgViewAllSubsystems")) projectConfig.viewAllSubsystems = !!val("cfgViewAllSubsystems").checked;   // Workgroup 만 (SimpleL 은 파일에 전체가 있음)
    projectConfig.baselinePmSolo = !!val("cfgBaselinePmSolo").checked;
    persistChanges();
    showToast(I18N.tf("🔐 권한 설정을 적용했습니다: 상위 레벨 {n} · PL 상위 편집 {a} · 담당 외 조회 {b} — [저장] 뒤 다른 멤버는 다시 열면 반영", {
      n: projectConfig.upperLevel, a: I18N.t(projectConfig.leadUpperEdit ? "허용" : "안 함"), b: I18N.t(projectConfig.viewAllSubsystems ? "허용" : "안 함") }));
  }
};
window.AccessRules = AccessRules;

// =============================================================================
// 자료 묶음 레지스트리 · 파티션 · 쓰기 권한 (DataRegistry · Partition · Permission) — core/data-store.js 에서 나눔. data-backends.js · data-store.js 보다 먼저 불러옴
// =============================================================================


// -----------------------------------------------------------------------------
// 1. 데이터셋 레지스트리
// -----------------------------------------------------------------------------
var DataRegistry = {
  // part: "system" = 서브시스템 단위 / "id"·"empNo" = 행 단위 / null = 데이터셋 전체
  // scope: 저장 권한 그룹
  DEFS: {
    projectConfig:            { part: null,     scope: "master",    label: "프로젝트 설정" },
    subsystemsMeta:           { part: null,     scope: "master",    label: "도메인/서브시스템" },
    standardDeliverablesMeta: { part: null,     scope: "master",    label: "표준 산출물" },
    projectUsers:             { part: "empNo",  scope: "users",     label: "멤버" },
    wbsData:                  { part: "system", scope: "subsystem", label: "WBS", volatile: ["pProg", "status"] },
    deliverablesData:         { part: "system", scope: "subsystem", label: "산출물" },
    reqMasterData:            { part: "system", scope: "subsystem", label: "요구사항" },
    vocData:                  { part: "system", scope: "subsystem", label: "VOC" },
    defectData:               { part: "system", scope: "subsystem", label: "테스트 결함" },
    patchData:                { part: "system", scope: "subsystem", label: "패치 목록" },
    // 외부 의존 (부서 · 시스템 · 협력사 · 일반작업) — system = 대표 서브시스템(저장 · 권한 단위), systems = 관련 서브시스템 전부
    dependencyData:           { part: "system", scope: "subsystem", label: "외부 의존" },
    riskData:                 { part: "system", scope: "risk",      label: "리스크 · 이슈" },
    historyData:              { part: "system", scope: "history",   label: "변경 이력" },
    // 투입 인력 (계획 · 실적 MM) — PM · 관리자만 보고 고침 (DB 서버도 그 밖의 사용자에게는 내려주지 않음)
    staffingData:             { part: null,     scope: "master",    label: "투입 인력" },
    noticesData:              { part: "id",     scope: "shared",    label: "공지" },
    communicationsData:       { part: "id",     scope: "shared",    label: "게시판" },
    meetingsData:             { part: "id",     scope: "shared",    label: "회의" },
    weeklyReportsData:        { part: "id",     scope: "weekly",    label: "주간보고" },
    // 작업자별 할 일 (본인만 보고 고침 — DB 서버는 본인 항목만 내려줌)
    todosData:                { part: "id",     scope: "personal",  label: "내 할 일" },
    theme:                    { part: null,     scope: "pref",      label: "화면 테마" },
    // 공정 유형 라이브러리 (SDLC · 개선과제) — 시스템 설정에서 관리자가 관리, 모든 프로젝트 공통
    processTypes:             { part: null,     scope: "system",    label: "SDLC 유형" }
  },

  get KEYS() { return Object.keys(this.DEFS); },

  get(key) {
    switch (key) {
      case "projectConfig": return projectConfig;
      case "subsystemsMeta": return subsystemsMeta;
      case "standardDeliverablesMeta": return standardDeliverablesMeta;
      case "projectUsers": return projectUsers;
      case "wbsData": return wbsData;
      case "deliverablesData": return deliverablesData;
      case "reqMasterData": return reqMasterData;
      case "vocData": return vocData;
      case "defectData": return defectData;
      case "patchData": return typeof patchData !== "undefined" && Array.isArray(patchData) ? patchData : [];
      case "dependencyData": return Array.isArray(dependencyData) ? dependencyData : [];
      case "riskData": return typeof riskData !== "undefined" && Array.isArray(riskData) ? riskData : [];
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

  set(key, val) {
    if (typeof Partition !== "undefined") Partition.touch();   // 자료 묶음을 통째로 바꿈 → 「저장 안 한 변경」 비교 글을 새로
    if (val === undefined || val === null) return;
    switch (key) {
      case "projectConfig":
        if (typeof val === "object") {
          projectConfig = Object.assign({}, projectConfig, val);
          if (!val.uiTheme) delete projectConfig.uiTheme;  // 다른 프로젝트의 테마가 남지 않게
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
  AUTO_KEYS: ["_uid", "reqUid", "predUids", "_upd", "_updBy"],   // _upd · _updBy: 저장할 때 붙이는 최종 수정 시각 · 사람 (SyncManager._stampRows, 서버 store.self_stamp)
  //  행마다 글을 기억해 둠(행 객체 기준) — 화면을 바꿀 때마다 「저장 안 한 변경」을 비교해도 고친 것이 없으면 다시 글로 바꾸지 않음
  //  (대형: 주간보고 2년치를 화면 전환마다 글로 바꾸느라 1초 가까이 걸림). 자료를 고치면(persistChanges) · 저장 · 기준본을 새로 잡으면 touch() 로 비움
  _canonCache: new WeakMap(),
  touch() { this._canonCache = new WeakMap(); },
  canon(key, partVal) {
    const def = DataRegistry.DEFS[key] || {};
    const vol = (def.volatile || []).concat(this.AUTO_KEYS);
    const rep = (k, v) => (vol.includes(k) ? undefined : v);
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
  parse(v) {
    const list = String(v == null ? "" : v).split(",").map(x => x.trim()).filter(Boolean);
    return !list.length || list.includes("ALL") ? ["ALL"] : [...new Set(list)];
  },
  join(list) { const l = this.parse((list || []).join(",")); return l.join(","); },
  isAll(v) { return this.parse(v)[0] === "ALL"; },
  has(v, sys) { const l = this.parse(v); return l[0] === "ALL" || l.includes(String(sys == null ? "" : sys).trim()); },
  // 화면 표시: "A, B" / 전체
  label(v) { return this.isAll(v) ? "ALL" : this.parse(v).join(", "); }
};
window.SubsysList = SubsysList;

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
  seesAll() { return this.allows("seeAll") || SubsysList.isAll(this.ownSubsystem()) || !!(typeof projectConfig !== "undefined" && projectConfig && projectConfig.viewAllSubsystems); },
  // 전체 서브시스템 데이터 수정 가능 여부 — 관리자 · PM, 담당이 ALL 인 PL · 멤버 (그 밖은 담당 서브시스템)
  canEditAllSubsystems() { return this.allows("subsystemAll") || (this.allows("subsystemOwn") && SubsysList.isAll(this.ownSubsystem())); },
  // WBS 상위 레벨(1 ~ N) 행의 추가 · 삭제 · 이름 · 가중치 변경 (일정은 하위에서 자동 계산)
  upperLevel() { const n = parseInt(typeof projectConfig !== "undefined" && projectConfig && projectConfig.upperLevel, 10); return n >= 1 && n <= 4 ? n : PERMISSIONS.upperLevel; },
  canEditUpper(level) {
    if (!this.allows("upperLock") || (parseInt(level, 10) || 1) > this.upperLevel()) return true;
    return this.role() === "LEAD" && !!(typeof projectConfig !== "undefined" && projectConfig && projectConfig.leadUpperEdit);   // 소형 프로젝트: PL 도 담당의 상위 레벨
  },
  // 담당 서브시스템 원래 값 ("ALL" · "A" · "A,B") — 목록은 ownSubsystems(), 화면 표시는 SubsysList.label
  ownSubsystem() { return String(this.user().subsystem || "ALL"); },
  ownSubsystems() { return SubsysList.parse(this.ownSubsystem()); },
  // 담당 중 첫 서브시스템 (기본 선택값) — 전체 담당이면 "ALL"
  firstOwnSubsystem() { return this.ownSubsystems()[0]; },

  // 허용 칸만 고치는 자료인가 (멤버: WBS 실적 · 요구사항 · 산출물 · 외부 의존 상태) — 담당 서브시스템 안에서
  fieldOnly(key, sys) {
    const whole = !(DataRegistry.DEFS[key] || {}).part;   // 통째 자료(투입 인력): 행마다 담당 확인은 RowRules.patch
    return RowRules.fieldOnly(key, this.role()) && (whole || sys === undefined || SubsysList.has(this.ownSubsystem(), sys));
  },
  // 투입 인력을 보는 방식: "full" · "own"(담당 인원, 실적만) · "masked"(요약 · 성명 가림) · ""(보지 않음)
  staffView() {
    const s = PERMISSIONS.staffing, r = this.role(), has = k => (s[k] || []).indexOf(r) !== -1;
    if (has("full")) return "full";
    if (has("own")) return "own";
    if (has("masked") || (has("maskedIfAll") && SubsysList.isAll(this.ownSubsystem()))) return "masked";
    return "";
  },
  // WBS 실적 칸을 이 행에서 고칠 수 있는가 (멤버는 자기 담당 Task 만)
  canEditActual(row) {
    if (!row) return false;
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
    if ((RowRules._has("createOwn", key, role) || RowRules._has("editOwn", key, role)) && row && row.id != null && !RowRules.mine(key, row, this.user()) && !this._isNewRow(key, row)) return false;
    return null;
  },
  // 아직 저장하지 않은 새 행 (등록자 regBy 는 저장할 때 붙으므로 그 전에는 내 것으로 봄)
  _isNewRow(key, row) {
    const base = (typeof SyncManager !== "undefined" && SyncManager.baselineVal[key]) || new Map(), id = String(row.id);
    for (const v of base.values()) if ((Array.isArray(v) ? v : [v]).some(r => r && String(r.id) === id)) return false;
    return true;
  },
  // 엑셀로 자료 묶음을 올려 바꾸기: PM · 관리자 · PL (멤버는 허용 칸만 · 조회는 못 고치므로 올리기 안 함)
  canImport() { return this.allows("subsystemAll") || (this.allows("subsystemOwn") && !RowRules.fieldOnly("wbsData", this.role())); },
  // 회의: 통째로 고치기(등록 · 주관한 회의) / Action Item 하나(남의 회의라도 내가 담당이면 상태 · 결과)
  canEditMeeting(m) { return this.rowEditMode("meetingsData", m) === null; },
  canEditAction(m, a) {
    if (this.canEditMeeting(m)) return true;
    const name = String(this.user().name || "").trim();
    return this.allows("shared") && !!a && !!name && String(a.assignee || "").trim() === name;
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

  // 기준선 변경안 확정 · 반려 (고객 PMO) — 「PM 단독 기준선 확정」이면 PM 이 바로 확정하므로 변경안이 없음
  canConfirmBaseline() { return this.allows("baselineConfirm"); },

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
      case "history": return SyncManager.isLocal();   // Workgroup 은 서버가 기록 (server/history.py)
      case "risk": return this.allows("subsystemAll") || (this.allows("riskOwn") && SubsysList.has(this.ownSubsystem(), part) && String(part || "") !== "");
      case "personal": {
        const r = row || (DataRegistry.get(key) || []).find(x => String(x.id) === String(part)) || {};
        return String(r.owner || "").toLowerCase() === String(this.user().empNo || "").toLowerCase();
      }
    }
    return false;
  }
};

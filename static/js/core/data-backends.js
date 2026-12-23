// =============================================================================
// 현재 프로젝트 · 저장소 (ProjectContext · LocalBackend · ServerBackend) — data-registry.js 다음, data-store.js 보다 먼저 불러옴
// =============================================================================

// -----------------------------------------------------------------------------
// 4. 저장소 백엔드
// -----------------------------------------------------------------------------
// -----------------------------------------------------------------------------
// 현재 프로젝트 (여러 프로젝트 관리)
//  - 작업자 계정(projectUsers)·화면 테마(theme)는 한 곳에 저장, 그 밖의 데이터는 프로젝트별 저장
//  - 작업자 정보(역할·담당·부서)는 프로젝트별 참여 정보로 관리, 화면에는 그 프로젝트 작업자만
//  - 기본 프로젝트(DEFAULT)는 이하 저장 위치를 그대로 사용 (기존 데이터 이관 불필요)
// -----------------------------------------------------------------------------
var ProjectContext = {
  DEFAULT: "DEFAULT",
  KEY: "AX_PMYS_CURRENT_PROJECT",
  REG_KEY: "AX_PMYS_PROJECTS",
  GLOBAL_KEYS: DataSets.keys("global"),
  current: "DEFAULT",
  projects: [],
  lastProjectId: "",

  init() {
    let pid = "";
    try { pid = sessionStorage.getItem(this.KEY) || AppStore.getItem(this.KEY) || ""; } catch (e) {}
    this.current = /^[A-Za-z0-9_-]{1,32}$/.test(pid) ? pid : this.DEFAULT;
    return this.current;
  },
  set(pid) {
    this.current = pid || this.DEFAULT;
    try { sessionStorage.setItem(this.KEY, this.current); AppStore.setItem(this.KEY, this.current); } catch (e) {}
  },
  syncMeta(meta) {
    if (!meta || typeof meta !== "object") return;
    if (typeof meta.lastProjectId === "string" && meta.lastProjectId) this.lastProjectId = meta.lastProjectId;
  },
  // 기본 프로젝트(DEFAULT)는 관리자 계정 · 공통 설정 보관 자리 — SimpleL 은 사용자에게 보이지 않음
  // (Workgroup 은 서버 자료 · 시험 자료가 아직 DEFAULT 에 있어 예전처럼 보임 — HANDOFF 다음 할 일)
  hidesDefault() { return !!Edition.get("hideDefaultProject"); },
  isGlobal(key) { return this.GLOBAL_KEYS.indexOf(key) !== -1; },
  isDefault() { return this.current === this.DEFAULT; },
  info(pid) { return (this.projects || []).find(p => p.id === (pid || this.current)) || null; },

  // 최근 접근 프로젝트를 최상단, 기본 프로젝트(DEFAULT)를 항상 목록 제일 아래로 배치
  orderList(list, preferredLastId) {
    const arr = Array.isArray(list) ? list.slice() : [];
    const others = arr.filter(p => p && p.id !== this.DEFAULT);
    const defs = arr.filter(p => p && p.id === this.DEFAULT);
    const pref = String(preferredLastId || this.lastProjectId || "").trim();
    if (pref && pref !== this.DEFAULT) {
      const idx = others.findIndex(p => p.id === pref);
      if (idx > 0) {
        const [hit] = others.splice(idx, 1);
        others.unshift(hit);
      }
    }
    return others.concat(defs);
  },

  // 업무용 표시 프로젝트 목록: 실데이터·예외가 없는 DEFAULT 는 숨기고 최근 접근 프로젝트를 1순위로 정렬
  visibleList(list, opts) {
    const arr = Array.isArray(list) ? list.slice() : [];
    const includeDef = !!(opts && opts.includeDefault) || !this.hidesDefault();
    const filtered = includeDef ? arr : arr.filter(p => p && p.id !== this.DEFAULT);
    return this.orderList(filtered, opts && opts.lastId);
  },

  async rememberProject(pid) {
    const id = String(pid || "").trim();
    if (!id) return;
    this.lastProjectId = id;
    try {
      AppStore.setItem(this.KEY, id);
      if (typeof AuthManager !== "undefined" && AuthManager.LOGIN_PROJECT_KEY) {
        AppStore.setItem(AuthManager.LOGIN_PROJECT_KEY, id);
      }
    } catch (e) {}
  },

  // 로컬 저장소 모드의 프로젝트 목록
  localList() {
    let list = [];
    try { list = JSON.parse(AppStore.getItem(this.REG_KEY) || "[]") || []; } catch (e) { list = []; }
    if (!list.some(p => p.id === this.DEFAULT)) {
      list.push({ id: this.DEFAULT, name: (typeof projectConfig !== "undefined" && projectConfig.projectName) || "기본 프로젝트", status: "ACTIVE", restricted: false, members: [], createdAt: "", createdBy: "system" });
    }
    return this.orderList(list);
  },
  saveLocalList(list) {
    try { AppStore.setItem(this.REG_KEY, JSON.stringify(list)); } catch (e) { console.warn("[Storage] project list not saved", e); }
  },

  // ---- 작업자 정보는 프로젝트별 (서버 wbs_db_server.py 와 같은 규칙) ----
  //  계정(작업자 ID·이름·암호)은 하나, 프로젝트마다 참여 정보 projectRoles[프로젝트ID] = { role, subsystem, dept }
  //  관리자는 모든 프로젝트에 보이고, 그 밖의 작업자는 참여한 프로젝트에만 보임
  allUsers: [],
  isAdminUser(u) { return !!u && AuthManager.normalizeRole(u.baseRole || u.role) === "SYS_ADMIN"; },
  member(u, pid) {
    const a = u && u.projectRoles && u.projectRoles[pid || this.current];
    return a && typeof a === "object" ? a : null;
  },
  visibleUsers(list, pid) {
    return (list || []).filter(u => u && (this.isAdminUser(u) || this.member(u, pid)));
  },
  findAny(empNo) {
    const k = String(empNo || "").toLowerCase();
    return (this.allUsers.length ? this.allUsers : (typeof projectUsers !== "undefined" ? projectUsers : [])).find(u => String(u.empNo || "").toLowerCase() === k) || null;
  },
  // 이전 버전(참여 정보 없음) 작업자 행: 기본 프로젝트 참여로 간주 (샘플·백업 복원 데이터)
  ensureLegacyMembership(list) {
    (list || []).forEach(u => {
      if (!u || this.isAdminUser(u) || (u.projectRoles && typeof u.projectRoles === "object")) return;
      const role = AuthManager.normalizeRole(u.role);
      u.projectRoles = { [this.DEFAULT]: { role: role === "SYS_ADMIN" ? "PM" : role, subsystem: u.subsystem || "ALL", dept: u.dept || "" } };
    });
    return list;
  },
  // 로컬 저장소 1회 이관: 지금까지 접근할 수 있던 프로젝트마다 참여 정보를 만들어 둠
  MIGRATE_KEY: "IOSTAR_MEMBERSHIP_V3",
  migrateLocalUsers(list) {
    let done = false;
    try { done = AppStore.getItem(this.MIGRATE_KEY) === "1"; } catch (e) {}
    if (done || !Array.isArray(list)) return false;
    const projects = this.localList();
    let changed = false;
    list.forEach(u => {
      if (!u || this.isAdminUser(u)) return;
      const pr = Object.assign({}, u.projectRoles || {});
      const emp = String(u.empNo || "").toLowerCase();
      projects.forEach(p => {
        const old = !p.restricted || (p.members || []).some(m => String(m).toLowerCase() === emp);
        if (old && !pr[p.id]) {
          const role = AuthManager.normalizeRole(u.role);
          pr[p.id] = { role: role === "SYS_ADMIN" ? "PM" : role, subsystem: u.subsystem || "ALL", dept: u.dept || "" };
          changed = true;
        }
      });
      u.projectRoles = pr;
    });
    try { AppStore.setItem(this.MIGRATE_KEY, "1"); } catch (e) {}
    return changed;
  },

  effective(u, pid) {
    const id = pid || this.current;
    const out = Object.assign({}, u);
    const base = (typeof AuthManager !== "undefined") ? AuthManager.normalizeRole(u.baseRole || u.role) : u.role;
    out.baseRole = base;
    out.projectId = id;
    if (base === "SYS_ADMIN") return out;
    const a = this.member(u, id);
    if (a) {
      const r = AuthManager.normalizeRole(a.role);
      out.role = r === "SYS_ADMIN" ? "PM" : r;
      out.subsystem = a.subsystem || "ALL";
      if (a.dept) out.dept = a.dept;
    } else {
      out.role = "MEMBER";
      out.subsystem = "";
    }
    return out;
  },
  canAccess(u, project) {
    if (!project) return false;
    if (this.isAdminUser(u)) return true;
    const row = this.findAny(u.empNo) || u;
    return !!this.member(row, project.id);
  }
};

var LocalBackend = {
  accountsInBrowser: true,   // 계정 · 프로젝트 목록이 브라우저 저장소에 있음 → 로그인 화면 전에 읽음
  // 저장소가 할 수 있는 일 (화면은 판이 아니라 이 표시로 갈림 — ServerBackend 에도 같은 이름)
  inBrowser: true,     // 자료가 이 브라우저에 있음 (다른 탭의 저장을 바로 반영 · 사용량 표시 · 통째로 바꾸기)
  files: true,         // 작업 폴더 · 내 작업 파일 · 파일 백업 알림 (SimpleL 파일 기능)
  quietSave: true,     // 프로그램이 한 자료 변환 · 화면 설정을 묻지 않고 기록
  shortLabel: "로컬 저장소",
  resetNote: "바꾸기 전 자료는 스냅샷(이 브라우저)에 남깁니다. 오래 보관하려면 먼저 💾 백업 · 복원에서 다운로드하세요.",
  STORAGE_KEY: "WBS_ENTERPRISE_SYSTEM_DATA_V164", // 이하 저장 데이터와 호환 (기본 프로젝트)
  REVS_KEY: "AX_PMYS_LOCAL_PART_REVS",
  name: "LOCAL",

  // 프로젝트별 저장 위치 (기본 프로젝트는 기존 키 그대로)
  _skey(pid) { return pid === ProjectContext.DEFAULT ? this.STORAGE_KEY : `${this.STORAGE_KEY}::${pid}`; },
  _rkey(pid) { return pid === ProjectContext.DEFAULT ? this.REVS_KEY : `${this.REVS_KEY}::${pid}`; },
  _pidFor(key) { return ProjectContext.isGlobal(key) ? ProjectContext.DEFAULT : ProjectContext.current; },

  // ---- 저장 모양: 프로젝트 · 자료 묶음 · 파티션마다 한 항목 (Workgroup 서버 TB_WBS_PART 와 같은 단위) ----
  //  PS::<pid>                 표시 {v:2, keys:[자료 묶음], savedAt}
  //  PS::<pid>::<묶음>          통째 자료 {w: 값} · 나눠 저장하는 자료 {o: [파티션 순서]}
  //  PS::<pid>::<묶음>::<파티션> 그 파티션의 행 목록 (JSON)
  //  저장은 바뀐 파티션 항목만 씀. 예전 모양(프로젝트 한 덩어리 _skey)은 그대로 읽고, 다음에 쓸 때 나눈 모양으로 바꿈
  _mkey(pid) { return `PS::${pid}`; },
  _kkey(pid, k) { return `PS::${pid}::${k}`; },
  _pkey(pid, k, p) { return `PS::${pid}::${k}::${p}`; },
  _parted(k) { return !!(DATASETS[k] || {}).part; },
  _marker(pid) { try { const t = AppStore.getItem(this._mkey(pid)); return t ? JSON.parse(t) : null; } catch (e) { console.error("[LocalBackend] marker", e); return null; } },
  // 파티션별 행 목록 (처음 나온 순서) — 서버 permission.split_groups 와 같음
  _groups(k, rows) {
    const g = new Map();
    (rows || []).forEach(r => { const p = Partition.partOf(k, r); if (!g.has(p)) g.set(p, []); g.get(p).push(r); });
    return g;
  },
  _readKey(pid, k) {
    const t = AppStore.getItem(this._kkey(pid, k));
    if (t == null) return undefined;
    const j = JSON.parse(t);
    if ("w" in j) return j.w;
    const out = [];
    (j.o || []).forEach(p => { const rows = AppStore.getItem(this._pkey(pid, k, p)); if (rows) JSON.parse(rows).forEach(r => out.push(r)); });
    return out;
  },
  // 프로젝트 자료 읽기: 묶음 이름 → 값 (나눈 모양이면 필요한 묶음만 풂, 예전 한 덩어리면 한 번 풂)
  _reader(pid) {
    const m = this._marker(pid);
    if (m) return { has: k => (m.keys || []).indexOf(k) !== -1, get: k => this._readKey(pid, k), savedAt: m.savedAt };
    const old = this._legacyRead(pid) || {};
    return { has: k => k in old, get: k => old[k], savedAt: old.savedAt };
  },
  _legacyRead(pid) {
    try {
      const raw = AppStore.getItem(this._skey(pid));
      return raw ? JSON.parse(raw) : null;
    } catch (e) { console.error("[LocalBackend] read", e); return null; }
  },
  // 프로젝트 전체 (통째로 쓰는 곳 — 백업 · 옮기기 · 작업 폴더). 다른 프로젝트는 먼저 AppStore.loadLazy() 를 기다릴 것
  _read(pid = ProjectContext.current) {
    try {
      const m = this._marker(pid);
      if (!m) return this._legacyRead(pid);
      const out = {};
      (m.keys || []).forEach(k => { out[k] = this._readKey(pid, k); });
      if (m.savedAt) out.savedAt = m.savedAt;
      return out;
    } catch (e) { console.error("[LocalBackend] read", e); return null; }
  },
  // 묶음 하나를 항목들로 (puts 에 더함) — changed 를 주면 그 파티션 항목만
  _putKey(puts, dels, pid, k, value, changed) {
    if (!this._parted(k) || !Array.isArray(value)) { puts[this._kkey(pid, k)] = JSON.stringify({ w: value === undefined ? null : value }); return; }
    const g = this._groups(k, value);
    puts[this._kkey(pid, k)] = JSON.stringify({ o: [...g.keys()] });
    (changed || [...g.keys()]).forEach(p => {
      if (g.has(p)) puts[this._pkey(pid, k, p)] = JSON.stringify(g.get(p));
      else dels.push(this._pkey(pid, k, p));
    });
  },
  _readRevs(pid = ProjectContext.current) {
    try { return JSON.parse(AppStore.getItem(this._rkey(pid)) || "{}") || {}; } catch (e) { return {}; }
  },
  // 프로젝트 전체 쓰기 (처음 자료 · 초기화 · 복원 · 예전 모양 바꾸기) — 평소 저장은 save 가 바뀐 파티션만
  _write(pid, stored, revs) {
    const puts = {}, dels = [], keys = Object.keys(stored || {}).filter(k => k !== "savedAt");
    keys.forEach(k => this._putKey(puts, dels, pid, k, stored[k]));
    const prefix = this._kkey(pid, "");
    AppStore.keys().forEach(k => { if (k.indexOf(prefix) === 0 && !(k in puts)) dels.push(k); });
    if (AppStore.getItem(this._skey(pid)) != null) dels.push(this._skey(pid));   // 예전 한 덩어리
    puts[this._mkey(pid)] = JSON.stringify({ v: 2, keys, savedAt: (stored && stored.savedAt) || new Date().toISOString() });
    puts[this._rkey(pid)] = JSON.stringify(revs || {});
    AppStore.setMany(puts, dels);
    // [SimpleL] 기본 프로젝트(계정 · 공통 설정)는 작업 폴더의 설정 파일이 원본
    if (pid === ProjectContext.DEFAULT && typeof SaveFolder !== "undefined") SaveFolder.settingsChanged();
  },
  // 있는지만 봄 — 글을 자료로 바꾸지(JSON.parse) 않음 (대형 프로젝트는 한 번에 1초 가까이: 열 때 여러 번 불림)
  hasData() {
    const pid = ProjectContext.current;
    if (AppStore.getItem(this._mkey(pid)) != null) return true;
    const raw = AppStore.getItem(this._skey(pid));
    return !!raw && raw !== "null";
  },

  async load(keys) {
    const data = {};
    const revs = {};
    const cache = {};
    // 로컬 저장소 작업자 1회 이관 (프로젝트별 참여 정보)
    try {
      const st = this._read(ProjectContext.DEFAULT);
      if (st && Array.isArray(st.projectUsers)) {
        if (ProjectContext.migrateLocalUsers(st.projectUsers)) this._write(ProjectContext.DEFAULT, st, this._readRevs(ProjectContext.DEFAULT));
        // 관리자 계정을 둘 둠 (admin · admin2, 처음 암호 1234) — 예전 설치에 admin2 가 없으면 한 번만 추가
        if (AppStore.getItem("IOSTAR_SECOND_ADMIN") !== "1") {
          AppStore.setItem("IOSTAR_SECOND_ADMIN", "1");
          if (!st.projectUsers.some(u => String(u.empNo || "").toLowerCase() === "admin2")) {
            const at = st.projectUsers.findIndex(u => String(u.empNo || "").toLowerCase() === "admin") + 1;
            st.projectUsers.splice(at, 0, { empNo: "admin2", name: "관리자2", role: "SYS_ADMIN", subsystem: "ALL", dept: "시스템 총괄관리자", pwdHash: "", lang: "ko", projectRoles: {} });
            const rv = this._readRevs(ProjectContext.DEFAULT);
            if (rv.projectUsers) rv.projectUsers.admin2 = { rev: 1, by: "system", at: DayUtil.stamp() };
            this._write(ProjectContext.DEFAULT, st, rv);
          }
        }
      } else {
        AppStore.setItem(ProjectContext.MIGRATE_KEY, "1"); // 새로 설치: 이관할 이전 데이터 없음
      }
    } catch (e) { console.warn("[LocalBackend] member migration skipped", e); }
    (keys || DataRegistry.KEYS).forEach(k => {
      const pid = this._pidFor(k);
      if (!cache[pid]) cache[pid] = { rd: this._reader(pid), revs: this._readRevs(pid) };
      if (cache[pid].rd.has(k)) data[k] = cache[pid].rd.get(k);
      revs[k] = cache[pid].revs[k] || {};
    });
    this._view(data, revs);
    return { ok: true, data, revs };
  },

  // 읽기 약속 — 본문: Workgroup 은 머리만 보내고 본문은 따로(/api/db/body), SimpleL 은 메모리에 모두 있어 그대로 돌려줌
  async body(key, ids) {
    const want = new Set((ids || []).map(String)), rows = this._reader(this._pidFor(key)).get(key);
    return { ok: true, rows: (Array.isArray(rows) ? rows : []).filter(r => r && want.has(String(r.id))) };
  },

  // 읽기 약속 — 보는 범위 (Python store.load 의 own_rows · scope_view 와 같은 규칙, 권한 표 editions.viewScope 가 켤 때만)
  _viewUser() {
    const u = Permission.user();
    return u && u.empNo ? { empNo: u.empNo, name: u.name || "", role: Permission.role(), subsystem: Permission.ownSubsystem() } : null;
  },
  _view(data, revs) {
    const user = Edition.get("viewScope") ? this._viewUser() : null;
    if (!user) return;
    const cfg = data.projectConfig || (this._read() || {}).projectConfig || {};
    const deps = data.dependencyData || (this._read() || {}).dependencyData || [];
    Object.keys(data).forEach(k => {
      let [v, r] = ServerRules.ownRows(k, data[k], revs[k], user);
      [v, r] = ServerRules.scopeView(k, v, r, user, cfg, deps);
      data[k] = v; revs[k] = r;
    });
  },

  // 저장 — SimpleL 의 「서버 역할」. Workgroup Python 서버(store.save)와 같은 단계 · 같은 순서 (CLAUDE.md 5-1):
  //  파티션마다 ① 권한(+ 기준선 확정 역할은 확정 · 반려만) ② 상위 레벨 잠금 ③ 행 규칙 ④ 충돌 ⑤ 등록자 · 최종 수정 표시,
  //  허용 칸만 고치는 역할은 바뀐 칸(patch)을 저장본에 얹음 → ⑥ 합치기 ⑦ 변경 이력 ⑧ 쓰기
  //  화면(SyncManager.diff)이 같은 규칙으로 미리 막지만, 최종 확인 · 기록은 여기서 (막힌 것은 blocked 로 돌려줌)
  async save(changes, force, who, opts = {}) {
    const user = Permission.user(), role = Permission.role(), now = DayUtil.stamp(), trusted = !!opts._account;
    const cfg = (typeof projectConfig !== "undefined" && projectConfig) || {};
    const groups = {};
    // 프로젝트마다: 읽기(필요한 묶음만 풂) · 버전표 · 이번에 바뀐 묶음 → {합친 값, 바뀐 파티션}
    const group = pid => groups[pid] || (groups[pid] = { rd: this._reader(pid), revs: this._readRevs(pid), keys: [], out: {} });
    Object.keys(changes).forEach(k => group(this._pidFor(k)).keys.push(k));
    const conflicts = [], blocked = [], accepted = {};
    Object.keys(groups).forEach(pid => {
      const g = groups[pid];
      g.keys.forEach(k => {
        const ch = changes[k], kRevs = g.revs[k] || {};
        const sp = Partition.split(k, g.rd.has(k) ? g.rd.get(k) : DataRegistry.get(k));
        const ok = {};
        const conflict = p => {
          const cur = kRevs[p] ? kRevs[p].rev : 0;
          if (cur !== (ch.base[p] || 0)) conflicts.push({ key: k, part: p, by: kRevs[p] ? kRevs[p].by : "", at: kRevs[p] ? kRevs[p].at : "" });
        };
        const refuse = (p, why) => blocked.push(`${DataRegistry.DEFS[k].label}[${p}]${why ? " (" + why + ")" : ""}`);
        const viewUser = Edition.get("viewScope") ? this._viewUser() : null;
        Object.keys(ch.parts || {}).forEach(p => {
          let inc = ch.parts[p];
          const prev = sp.get(p);
          if (Array.isArray(inc)) inc = inc.filter(r => !(r && r._ref));   // 보기용 요약 행은 저장하지 않음
          // 보는 범위 밖의 행(회의 · 주간보고)을 ID 로 덮어쓰지 못하게 (Python store.save 와 같음)
          if (viewUser && (DATASETS[k] || {}).part === "id" && prev && !Array.isArray(prev) && !ServerRules.rowVisible(k, prev, viewUser)
              && !ServerRules.seesAll(viewUser, cfg) && (DATASETS[k] || {}).view) { refuse(p); return; }
          const row = inc && !Array.isArray(inc) ? inc : (prev && !Array.isArray(prev) ? prev : null);
          // ① 권한 — 기준선 확정 역할: 확정 대기 변경안의 결정만 받고 그 밖의 설정은 저장본 그대로
          if (trusted) { conflict(p); ok[p] = inc; return; }   // 계정 약속(setAccount): 암호 확인은 그쪽에서 끝남
          if (!Permission.canWritePart(k, p, row)) {
            if (k === "projectConfig" && Permission.canConfirmBaseline() && RowRules.baselineOnly(inc, prev)) { conflict(p); ok[p] = Object.assign({}, prev, { baselines: inc.baselines }); }
            else refuse(p);
            return;
          }
          // ② WBS 상위 레벨(1 ~ N) 행의 추가 · 삭제 · 이름 · (수동) 가중치
          if (k === "wbsData" && Permission.allows("upperLock") && !(role === "LEAD" && cfg.leadUpperEdit)
              && ServerRules.upperChanged(inc, prev, Permission.upperLevel(), cfg.wbsWeightMode === "MANUAL")) { refuse(p, I18N.t("상위 레벨")); return; }
          // ③ 행 단위 규칙 (자기 등록만 지우기 · 남의 회의는 내 Action Item 만 …)
          if (RowRules.check(k, role, user, inc, prev)) { refuse(p); return; }
          // ④ 충돌 ⑤ 표시
          conflict(p);
          ok[p] = ServerRules.stamp(k, user, inc, prev, now);
        });
        // 허용 칸만 고치는 역할(멤버 실적 · 상태): 바뀐 칸만 저장본 행에 얹음 (파티션 버전 없이 행 단위)
        Object.keys(ch.patch || {}).forEach(p => {
          const prev = sp.get(p);
          ok[p] = ServerRules.stamp(k, user, RowRules.applyPatch(DataRegistry.clone(prev), ch.patch[p]), prev, now);
        });
        accepted[k] = ok;
      });
    });
    if (conflicts.length && !force) return { ok: false, conflict: true, conflicts };

    const out = {}, outRevs = {};
    let hist = [];
    try {
      Object.keys(groups).forEach(pid => {
        const g = groups[pid];
        g.keys.forEach(k => {
          const ok = accepted[k] || {};
          const before = g.rd.has(k) ? g.rd.get(k) : DataRegistry.get(k);
          // ⑥ 합치기 ⑦ 변경 이력 (VOC · 요구사항의 바뀌기 전 행)
          const merged = ServerRules.clampProgress(k, Partition.merge(k, before, ok));
          if (History.KEYS.indexOf(k) !== -1) hist = hist.concat(History.changes(k, Array.isArray(before) ? before : [], Array.isArray(merged) ? merged : [], now, String(user.name || user.empNo || "")));
          g.out[k] = { value: merged, parts: Object.keys(ok) };
          g.revs[k] = g.revs[k] || {};
          Object.keys(ok).forEach(p => {
            const cur = g.revs[k][p] ? g.revs[k][p].rev : 0;
            g.revs[k][p] = { rev: cur + 1, by: who || "", at: now };
          });
          out[k] = merged;
          outRevs[k] = g.revs[k];
        });
      });
      if (hist.length) {
        const g = group(this._pidFor("historyData")), hr = g.revs.historyData = g.revs.historyData || {};
        const hv = (Array.isArray(g.rd.get("historyData")) ? g.rd.get("historyData") : []).concat(hist), touched = [...new Set(hist.map(e => e.system))];
        touched.forEach(p => { hr[p] = { rev: (hr[p] ? hr[p].rev : 0) + 1, by: who || "", at: now }; });
        g.out.historyData = { value: hv, parts: touched };   // 이력이 붙은 서브시스템만
        out.historyData = hv;
        outRevs.historyData = hr;
      }
      // ⑧ 쓰기 — 바뀐 파티션 항목만 (예전 한 덩어리 프로젝트는 이번에 나눈 모양으로 통째 바꿈)
      Object.keys(groups).forEach(pid => {
        const g = groups[pid], m = this._marker(pid), savedAt = new Date().toISOString();
        if (!m) {
          const full = this._read(pid) || {};
          Object.keys(g.out).forEach(k => { full[k] = g.out[k].value; });
          full.savedAt = savedAt;
          this._write(pid, full, g.revs);
          return;
        }
        const puts = {}, dels = [];
        Object.keys(g.out).forEach(k => this._putKey(puts, dels, pid, k, g.out[k].value, g.out[k].parts));
        puts[this._mkey(pid)] = JSON.stringify({ v: 2, keys: [...new Set((m.keys || []).concat(Object.keys(g.out)))], savedAt });
        puts[this._rkey(pid)] = JSON.stringify(g.revs);
        AppStore.setMany(puts, dels);
        if (pid === ProjectContext.DEFAULT && typeof SaveFolder !== "undefined") SaveFolder.settingsChanged();
      });
    } catch (e) {
      return { ok: false, error: "브라우저 저장소 용량 초과 또는 접근 불가: " + e.message };
    }
    if (out.projectConfig && out.projectConfig.projectName && typeof ProjectManager !== "undefined") ProjectManager.syncLocalName(out.projectConfig.projectName);
    this._view(out, outRevs);
    return { ok: true, data: out, revs: outRevs, blocked };
  },

  // ---- 로그인 약속 (Workgroup /api/auth/* 의 JS 서버 쪽) ----
  // 저장할 암호 값: 1차 해시를 PBKDF2 로 감쌈 (Workgroup 은 서버 security.make_pwd_record)
  storedHash(clientHash) { return PwdHash.make(clientHash); },
  // 암호 확인: 1차 해시(clientHash)를 저장 형식(PBKDF2)과 맞춰 봄 — 예전 형식이면 맞은 김에 새 형식으로 (Workgroup security.verify_pwd)
  async verifyPassword(empNo, clientHash) {
    const u = ProjectContext.findAny(empNo) || AuthManager.findUser(empNo);
    if (!u) return { ok: false, message: `등록되지 않은 멤버 ID(${empNo})입니다. 관리자 · PM 에게 등록을 요청하세요.` };
    let target = u.pwdHash, fromLegacyKey = false;
    if (!target && String(u.empNo).toLowerCase() === "admin") {
      try { target = AppStore.getItem(AuthManager.LEGACY_ADMIN_HASH_KEY) || ""; fromLegacyKey = !!target; } catch (e) {}
    }
    if (!target) return clientHash === await AuthManager.hashPassword(AuthManager.initialPassword(u.empNo)) ? { ok: true, user: u } : { ok: false, message: "암호가 일치하지 않습니다." };
    if (!(await PwdHash.match(clientHash, target))) return { ok: false, message: "암호가 일치하지 않습니다." };
    if (PwdHash.isLegacy(target)) await AuthManager._upgradeLocalHash(u, clientHash, fromLegacyKey);
    return { ok: true, user: u };
  },
  // 암호 바꾸기 (현재 암호 확인 → 새 암호, 임시 암호 · 초기화 표시 지움) — Workgroup /api/auth/change-password
  async changePassword(empNo, oldHash, newHash) {
    const chk = await this.verifyPassword(empNo, oldHash);
    if (!chk.ok) return { ok: false, error: chk.message };
    const row = Object.assign({}, chk.user, { pwdHash: await PwdHash.make(newHash), pwdTemp: false, pwdAt: AuthManager.pwdStamp() });
    delete row.pwdReset;
    const res = await this.setAccount(row, `password(${row.empNo})`);
    if (!res.ok) return { ok: false, error: res.error || "변경 실패" };
    if (String(row.empNo).toLowerCase() === "admin") { try { AppStore.removeItem(AuthManager.LEGACY_ADMIN_HASH_KEY); } catch (e) {} }
    return { ok: true, data: res.data, revs: res.revs, accountsHere: true };
  },

  // ---- 설정 약속 ----
  // 시스템 타이틀 (모든 프로젝트 공통): 브라우저 저장소 + 작업 폴더 설정 파일(모든 PC 같은 타이틀)
  systemTitle() { try { return AppStore.getItem(SystemTitle.KEY) || ""; } catch (e) { return ""; } },
  async setSystemTitle(v) {
    try { if (v) AppStore.setItem(SystemTitle.KEY, v); else AppStore.removeItem(SystemTitle.KEY); } catch (e) { return { ok: false, error: e.message }; }
    if (typeof SaveFolder !== "undefined") SaveFolder.settingsChanged();   // [SimpleL] 작업 폴더
    return { ok: true };
  },

  // ---- 프로젝트 약속 (Workgroup /api/projects/*) ----
  async ping() { return { ok: true }; },   // 브라우저 안 JS 서버 — 늘 있음 (ServerBackend.ping 과 같은 약속)
  storageLabel() { return (typeof SaveFolder !== "undefined" && SaveFolder.handle) ? I18N.tf("작업 폴더 {f}", { f: SaveFolder.label() }) : "이 PC 브라우저 저장소"; },
  createNote(folder, base) { return `• 생성 완료 시 ${escapeHtml(folder)}에 <b>${escapeHtml(base)}.json</b> 으로 저장됩니다.`; },
  async listProjects(admin) {
    const u = AuthManager.getCurrentUser(), list = ProjectContext.localList();
    return { ok: true, projects: admin ? list : list.filter(p => p.id === ProjectContext.current && ProjectContext.canAccess(Object.assign({}, u, { role: u.baseRole || u.role }), p)) };
  },
  // 새 프로젝트: 다음 번호 P001… · 처음 자료는 화면이 준 틀(o.template) · 작업 폴더 projects/ 에 바로 · 만든 PM 은 그 프로젝트의 PM
  async createProject(o) {
    const list = ProjectContext.localList(), u = AuthManager.getCurrentUser();
    let seq = 1;
    while (list.some(p => p.id === `P${String(seq).padStart(3, "0")}`)) seq++;
    const project = { id: `P${String(seq).padStart(3, "0")}`, name: o.name, status: "ACTIVE", restricted: !!o.restricted,
      members: o.restricted ? [u.empNo] : [], createdAt: DayUtil.stamp(), createdBy: u.empNo };
    const tpl = o.template();
    delete tpl.projectConfig.customFileName;   // 파일 이름은 약칭 + 프로젝트명 (SaveFolder.fileName)
    if (o.code) { tpl.projectConfig.fileCode = o.code; project.code = o.code; }
    this.createProjectStore(project.id, tpl);
    list.push(project);
    ProjectContext.saveLocalList(list);
    if (o.importing) return { ok: true, project };   // 들여오기: 자료 · 참여자는 다음에 importProject 가 씀
    if (typeof SaveFolder !== "undefined") await SaveFolder.adopt(project.id);   // [SimpleL] 작업 폴더
    if (ProjectManager.baseRole() !== "SYS_ADMIN") {
      const row = AuthManager.findUser(u.empNo);
      if (row) {
        row.projectRoles = Object.assign({}, row.projectRoles, { [project.id]: { role: "PM", subsystem: "ALL" } });
        await SyncManager.save(["projectUsers"], { notify: false });
      }
    }
    return { ok: true, project };
  },
  async updateProject(pid, patch) {
    const list = ProjectContext.localList(), p = list.find(x => x.id === pid);
    if (!p) return { ok: false };
    Object.assign(p, patch);
    ProjectContext.saveLocalList(list);
    if (typeof SaveFolder !== "undefined") await SaveFolder.patchMeta(pid);   // [SimpleL] 보관 · 참여자 제한은 프로젝트 파일에도
    if (patch.name) {
      if (pid === ProjectContext.current) { projectConfig.projectName = patch.name; persistChanges(); }   // 지금 프로젝트는 [저장] 때 기록
      else await this.setStoredName(pid, patch.name);
    }
    return { ok: true };
  },
  async removeProject(pid, isCur) {
    if (typeof SaveFolder !== "undefined" && SaveFolder.moveToDeleted) { try { await SaveFolder.moveToDeleted(pid); } catch (e) { console.warn("[LocalBackend] move to deleted folder failed", e); } }
    this.removeProjectStore(pid);
    ProjectContext.saveLocalList(ProjectContext.localList().filter(x => x.id !== pid));
    let changed = false;
    projectUsers.forEach(u => { if (u.projectRoles && u.projectRoles[pid]) { delete u.projectRoles[pid]; changed = true; } });
    if (changed && !isCur) await SyncManager.save(["projectUsers"], { notify: false });
    return { ok: true };
  },
  async projectMembers(src) {
    return { ok: true, members: (ProjectContext.allUsers || []).filter(u => !ProjectContext.isAdminUser(u) && ProjectContext.member(u, src))
      .map(u => Object.assign({ empNo: u.empNo, name: u.name }, ProjectContext.member(u, src))) };
  },
  async copyMembers(src, pid, emps) {
    const copied = [];
    emps.forEach(e => {
      const full = ProjectContext.findAny(e), a = full && ProjectContext.member(full, src);
      if (!a || ProjectContext.member(full, pid)) return;
      let row = projectUsers.find(u => String(u.empNo).toLowerCase() === String(e).toLowerCase());
      if (!row) { row = full; projectUsers.push(row); }
      row.projectRoles = Object.assign({}, row.projectRoles, { [pid]: { role: a.role, subsystem: a.subsystem || "ALL", dept: a.dept || "" } });
      copied.push(e);
    });
    await SyncManager.save(["projectUsers"], { notify: false });
    return { ok: true, copied };
  },
  // 다른 프로젝트 자료 (본문까지) · 프로젝트 들여오기 쓰기 (ProjectTransfer)
  async loadProject(pid, keys) {
    await AppStore.loadLazy();
    const rd = this._reader(pid), data = {};
    keys.forEach(k => { if (rd.has(k)) data[k] = rd.get(k); });
    return { ok: true, data };
  },
  async importProject(pid, item, data) { await AppStore.loadLazy(); ProjectTransfer.writeLocal(pid, item, data); return { ok: true }; },
  async allAccounts() { return { ok: true, users: ProjectTransfer.allUsers() }; },

  // ---- 멤버 관리 약속 (Admin › 전체 멤버 — Workgroup /api/admin/users/*) ----
  _accounts() { const st = this._read(ProjectContext.DEFAULT) || {}; return { st, list: Array.isArray(st.projectUsers) ? st.projectUsers : [] }; },
  _accountsWrite(st, emp) {
    const revs = this._readRevs(ProjectContext.DEFAULT);
    revs.projectUsers = revs.projectUsers || {};
    const cur = revs.projectUsers[emp];
    revs.projectUsers[emp] = { rev: ((cur && cur.rev) || 0) + 1, by: AuthManager.getCurrentUser().empNo, at: DayUtil.stamp() };
    this._write(ProjectContext.DEFAULT, st, revs);
  },
  async adminUsers() {
    await AppStore.loadLazy();   // 다른 프로젝트의 서브시스템 목록
    const projects = ProjectContext.localList().map(p => {
      let subs = [];
      if (p.id === ProjectContext.current) subs = (subsystemsMeta || []).map(m => m.name || m.code);
      else { const st = this._read(p.id); subs = ((st && st.subsystemsMeta) || []).map(m => m.name || m.code); }
      return { id: p.id, name: p.id === ProjectContext.current ? (projectConfig.projectName || p.name) : p.name, status: p.status || "ACTIVE", subsystems: subs.filter(Boolean) };
    });
    return { ok: true, users: this._accounts().list.map(u => Object.assign({}, u, { sysAdmin: ProjectContext.isAdminUser(u), pwdDefault: !u.pwdHash, projectRoles: u.projectRoles || {} })), projects };
  },
  async saveAdminUser(req) {
    const { st, list } = this._accounts();
    const key = req.empNo.toLowerCase();
    let row = list.find(u => String(u.empNo || "").toLowerCase() === key);
    if (req.isNew && row) return { ok: false, error: `이미 등록된 멤버 ID입니다: ${req.empNo}` };
    const me = String(AuthManager.getCurrentUser().empNo).toLowerCase();
    // 시스템 관리자 권한은 시스템 관리자만 바꿈 — 그 밖의 사람이 저장하면 예전 값 그대로
    const admin = key === "admin" ? true : (ProjectManager.isSysAdmin() ? req.sysAdmin : !!(row && ProjectContext.isAdminUser(row)));
    if (key === me && !admin) return { ok: false, error: "자기 자신의 관리자 권한은 해제할 수 없습니다." };
    if (!row) { row = { empNo: req.empNo, pwdHash: "", lang: "ko" }; list.push(row); }
    const first = Object.values(req.projectRoles)[0];
    Object.assign(row, { name: req.name, dept: req.dept, projectRoles: req.projectRoles,
      role: admin ? "SYS_ADMIN" : (first ? first.role : "MEMBER"), subsystem: admin ? "ALL" : (first ? first.subsystem : "ALL") });
    if (req.pwdReset) { row.pwdHash = ""; row.pwdTemp = false; row.pwdAt = AuthManager.pwdStamp(); }
    st.projectUsers = list;
    this._accountsWrite(st, row.empNo);
    return this.adminUsers();
  },
  async deleteAdminUser(empNo) {
    const { st, list } = this._accounts();
    const key = String(empNo).toLowerCase();
    if (key === "admin") return { ok: false, error: "기본 관리자(admin) 계정은 삭제할 수 없습니다." };
    if (key === String(AuthManager.getCurrentUser().empNo).toLowerCase()) return { ok: false, error: "지금 선택한 계정은 삭제할 수 없습니다." };
    st.projectUsers = list.filter(u => String(u.empNo || "").toLowerCase() !== key);
    this._accountsWrite(st, empNo);
    return this.adminUsers();
  },
  // 다른 프로젝트의 이름 (프로젝트 설정의 projectName 만 고침)
  async setStoredName(pid, name) {
    await AppStore.loadLazy();
    const rd = this._reader(pid);
    if (!rd.has("projectConfig")) return;
    const cfg = Object.assign({}, rd.get("projectConfig") || {}, { projectName: name });
    if (!this._marker(pid)) { const full = this._read(pid) || {}; full.projectConfig = cfg; this._write(pid, full, this._readRevs(pid)); return; }
    AppStore.setItem(this._kkey(pid, "projectConfig"), JSON.stringify({ w: cfg }));
  },
  // Task 정보 초기화: 업무 자료(정의 파일의 task)를 비움 — 지우기 전 자료는 복원 지점 스냅샷으로 (Workgroup /api/projects/clear-tasks)
  async clearTasks(ids, names) {
    await AppStore.loadLazy();
    (ids || []).forEach((pid, i) => {
      const st = this._read(pid);
      if (!st) return;
      BackupHistoryManager.createBackupSnapshot("Task초기화직전백업", "ALL", false, { projectId: pid, projectName: (names || [])[i] || pid, source: st });
      const revs = this._readRevs(pid);
      DataSets.keys("task").forEach(k => { st[k] = []; revs[k] = {}; });
      this._write(pid, st, revs);
    });
    return { ok: true, note: I18N.t("지우기 전 자료는 스냅샷에") };
  },

  // 계정 한 줄 쓰기 — 로그인 약속(암호 바꾸기 · 예전 형식 암호 올리기 · 가입)의 JS 서버 쪽 (Workgroup /api/auth/*)
  //  로그인 전이라 자료 저장 권한으로 보지 않음 — 부르는 곳이 암호를 먼저 확인함
  setAccount(row, who, base) {
    return this.save({ projectUsers: { parts: { [row.empNo]: row }, base: base !== undefined ? { [row.empNo]: base } : {} } }, base === undefined, who, { _account: true });
  },

  // 전체 덮어쓰기 (초기화/샘플 복원/백업 복원 전용) — 공통 데이터는 기본 프로젝트 위치에 저장
  replaceAll(data) {
    const now = DayUtil.stamp();
    // 초기화·샘플·백업으로 새로 쓰는 데이터는 이미 프로젝트별 작업자 규칙을 따름 (1회 이관 불필요)
    try { AppStore.setItem(ProjectContext.MIGRATE_KEY, "1"); } catch (e) {}
    const groups = {};
    DataRegistry.KEYS.forEach(k => {
      const pid = this._pidFor(k);
      if (!groups[pid]) groups[pid] = { stored: this._read(pid) || {}, revs: this._readRevs(pid) };
      const g = groups[pid];
      g.stored[k] = data[k];
      g.revs[k] = g.revs[k] || {};
      Partition.split(k, data[k]).forEach((_, p) => {
        g.revs[k][p] = { rev: (g.revs[k][p] ? g.revs[k][p].rev : 0) + 1, by: "reset", at: now };
      });
    });
    Object.keys(groups).forEach(pid => {
      groups[pid].stored.savedAt = new Date().toISOString();
      this._write(pid, groups[pid].stored, groups[pid].revs);
    });
    // 자료마다 자기가 저장된 곳(공통 = 기본 프로젝트, 나머지 = 지금 프로젝트)의 리비전 — 두 곳을 섞으면 기본 프로젝트의 예전 값이 덮어써 거짓 「저장 충돌」이 남
    const out = {};
    DataRegistry.KEYS.forEach(k => { out[k] = groups[this._pidFor(k)].revs[k] || {}; });
    return out;
  },

  // 새 프로젝트 저장 공간 만들기 / 지우기
  createProjectStore(pid, data) {
    const now = DayUtil.stamp();
    const revs = {};
    Object.keys(data).forEach(k => {
      revs[k] = {};
      Partition.split(k, data[k]).forEach((_, p) => { revs[k][p] = { rev: 1, by: "create", at: now }; });
    });
    this._write(pid, Object.assign({ savedAt: new Date().toISOString() }, data), revs);
  },
  removeProjectStore(pid) {
    if (pid === ProjectContext.DEFAULT) return;
    try {
      const mk = this._mkey(pid), prefix = this._kkey(pid, "");
      AppStore.setMany({}, AppStore.keys().filter(k => k === mk || k.indexOf(prefix) === 0).concat([this._skey(pid), this._rkey(pid)]));
    } catch (e) { console.warn("[Storage] project data not removed", e); }
  },

  usageBytes() {
    try {
      let n = 0;
      for (let i = 0; i < AppStore.length; i++) {
        const k = AppStore.key(i);
        if (k && k.indexOf(this.STORAGE_KEY) === 0) n += new Blob([AppStore.getItem(k) || ""]).size;
      }
      return n;
    } catch (e) { return 0; }
  }
};

var ServerBackend = {
  keepsSnapshots: true,   // PM · 관리자의 복원 지점을 서버에도 남김 (BackupHistoryManager._serverMode)
  inBrowser: false, files: false, quietSave: false, shortLabel: "DB 서버",   // LocalBackend 와 같은 이름의 표시
  // 설정 약속 — 시스템 타이틀은 서버 한 곳 (로그인 화면에도 보이게 화면 설정 APP_CONFIG 로 받음)
  systemTitle() { return (typeof APP_CONFIG !== "undefined" && APP_CONFIG.systemTitle) || ""; },
  async setSystemTitle(v) {
    const res = await this.request("/api/admin/system-title", { title: v });
    if (!res.ok) return { ok: false, error: res.message || "" };
    APP_CONFIG.systemTitle = res.title || "";
    return { ok: true };
  },
  resetNote: "바꾸기 전 자료는 스냅샷에 남기고, Task 정보는 서버 data/backups 에도 남깁니다.",
  name: "SERVER",
  TOKEN_KEY: "AX_PMYS_SERVER_TOKEN",
  token: "",

  baseUrl() { return (typeof DbConnector !== "undefined" && DbConnector.getApiBase) ? DbConnector.getApiBase() : ""; },

  loadToken() {
    try { this.token = sessionStorage.getItem(this.TOKEN_KEY) || ""; } catch (e) { this.token = ""; }
    return this.token;
  },
  setToken(t) {
    this.token = t || "";
    try {
      if (t) sessionStorage.setItem(this.TOKEN_KEY, t);
      else sessionStorage.removeItem(this.TOKEN_KEY);
    } catch (e) {}
  },

  async request(path, body, method = "POST", timeoutMs = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = { "Content-Type": "application/json", "X-Project-Id": ProjectContext.current };
    if (this.token) headers["Authorization"] = "Bearer " + this.token;
    try {
      const res = await fetch(this.baseUrl() + path, {
        method,
        headers,
        body: method === "GET" ? undefined : JSON.stringify(body || {}),
        signal: controller.signal,
        cache: "no-store"
      });
      clearTimeout(timer);
      const json = await res.json().catch(() => ({}));
      json.httpStatus = res.status;
      if (typeof ConnState !== "undefined" && !ConnState.online) ConnState.setOnline(true);
      if (res.status === 401) {
        json.authRequired = true;
        if (typeof AuthManager !== "undefined" && AuthManager.onServerAuthExpired) AuthManager.onServerAuthExpired();
      }
      return json;
    } catch (err) {
      clearTimeout(timer);
      // 작업자 요청이 실패했을 때 연결 끊김 표시 — [Workgroup] 주기 확인(ServerHeartbeat)을 켠 경우는 그쪽이 판단
      const beat = typeof ServerHeartbeat !== "undefined" && ServerHeartbeat.timer;
      if (typeof ConnState !== "undefined" && ConnState.online && !beat) ConnState.setOnline(false);
      return { ok: false, network: true, message: err && err.name === "AbortError" ? "서버 응답 시간 초과" : (err.message || "서버 연결 실패") };
    }
  },

  async load(keys) {
    const res = await this.request("/api/db/load", { keys: keys || null });
    if (!res.ok) return { ok: false, error: res.message || "DB 조회 실패", network: res.network, authRequired: res.authRequired };
    if (res.locks && typeof LockManager !== "undefined" && LockManager.update) LockManager.update(res.locks);   // [Workgroup] 체크아웃 현황을 함께 받음
    return { ok: true, data: res.data || {}, revs: res.revs || {} };
  },
  // 프로젝트 약속
  storageLabel() { return "DB 서버 (모든 멤버 공유)"; },
  // 서버가 살아 있나 (시작 때 · 버전 알림) — 같은 약속 LocalBackend.ping 은 늘 true
  async ping(ms = 2500) { const r = await this.request("/api/db/ping", null, "GET", ms); return r.ok ? r : null; },
  createNote() { return "• 생성 완료 시 현재 연결된 <b>마스터 DB</b>에 바로 저장됩니다."; },
  async listProjects() {
    const res = await this.request("/api/projects/list", {});
    if (!res.ok) return { ok: false, error: res.message || "" };
    ProjectContext.syncMeta({ lastProjectId: res.lastProjectId });
    return { ok: true, projects: res.projects };
  },
  async createProject(o) {
    const res = await this.request("/api/projects/create", { name: o.name, startDate: o.start, endDate: o.end, copyFrom: o.copy ? ProjectContext.current : "", copySubsystems: o.copy, restricted: !!o.restricted });
    return res.ok ? { ok: true, project: res.project } : { ok: false, error: res.message || "" };
  },
  async updateProject(pid, patch) {
    const res = await this.request("/api/projects/update", Object.assign({ id: pid }, patch));
    return res.ok ? { ok: true, reload: !!patch.name } : { ok: false, error: res.message || "" };
  },
  async removeProject(pid) {
    const res = await this.request("/api/projects/delete", { id: pid });
    return res.ok ? { ok: true } : { ok: false, error: res.message || "" };
  },
  async projectMembers(src) {
    const res = await this.request("/api/projects/members", { fromProject: src });
    return res.ok ? { ok: true, members: res.members || [] } : { ok: false, error: res.message || "" };
  },
  async copyMembers(src, pid, emps) {
    const res = await this.request("/api/projects/copy-users", { fromProject: src, empNos: emps });
    return res.ok ? { ok: true, copied: res.copied || [] } : { ok: false, error: res.message || "" };
  },
  async loadProject(pid, keys) {
    const res = await this.request("/api/db/load", { keys, projectId: pid, full: true }, "POST", 60000);
    return res.ok ? { ok: true, data: res.data || {} } : { ok: false, error: res.message || "" };
  },
  // 들여오기: (바꾸기면 먼저 Task 정보를 비우고 파일에 없는 기존 행을 지움) 자료 저장 → 참여자 저장
  async importProject(pid, item, data, replace) {
    if (replace) {
      const r = await this.request("/api/projects/clear-tasks", { ids: [pid] }, "POST", 60000);
      if (!r.ok) throw new Error(r.message || "기존 자료를 비우지 못했습니다.");
    }
    const prev = replace ? (await ProjectTransfer.load(pid)).data : {};
    const changes = {};
    ProjectTransfer.keys().forEach(k => {
      if (data[k] === undefined) return;
      const parts = {};
      if (replace && prev[k] !== undefined) Partition.split(k, prev[k]).forEach((v, p) => { parts[p] = null; });
      Partition.split(k, data[k]).forEach((v, p) => { parts[p] = v; });
      changes[k] = { parts, base: {} };
    });
    const res = await this.request("/api/db/save", { changes, force: true, lockBypass: true, projectId: pid }, "POST", 60000);
    if (!res.ok) throw new Error(res.message || "자료를 저장하지 못했습니다.");
    const urows = {};
    (item.users || []).forEach(u => {
      const cur = ProjectTransfer.allUsers().find(x => String(x.empNo).toLowerCase() === String(u.empNo).toLowerCase());
      if (cur && ProjectContext.isAdminUser(cur)) return;
      const row = cur ? ProjectTransfer._c(cur) : { empNo: u.empNo, name: u.name || u.empNo, role: "MEMBER", subsystem: u.subsystem || "ALL", dept: u.dept || "", lang: u.lang || "ko", pwdHash: "" };
      delete row.pwdHash;
      const role = AuthManager.normalizeRole(u.role);
      row.projectRoles = Object.assign({}, row.projectRoles, { [pid]: { role: role === "SYS_ADMIN" ? "PM" : role, subsystem: u.subsystem || "ALL", dept: u.dept || "" } });
      urows[row.empNo] = row;
    });
    if (Object.keys(urows).length) {
      const ur = await this.request("/api/db/save", { changes: { projectUsers: { parts: urows, base: {} } }, force: true, lockBypass: true, projectId: pid });
      if (!ur.ok) throw new Error(ur.message || "멤버를 저장하지 못했습니다.");
    }
    return { ok: true };
  },
  async allAccounts() {
    const res = await this.request("/api/admin/users/list", {});
    return res.ok ? { ok: true, users: res.users } : { ok: false, error: res.message || "" };
  },
  // 멤버 관리 약속
  async adminUsers() {
    const res = await this.request("/api/admin/users/list", {});
    return res.ok ? Object.assign({}, res, { ok: true }) : { ok: false, error: res.message || "" };
  },
  async saveAdminUser(req) {
    const res = await this.request("/api/admin/users/save", req);
    return res.ok ? Object.assign({}, res, { ok: true }) : { ok: false, error: res.message || "" };
  },
  async deleteAdminUser(empNo) {
    const res = await this.request("/api/admin/users/delete", { empNo });
    return res.ok ? Object.assign({}, res, { ok: true }) : { ok: false, error: res.message || "" };
  },
  // 프로젝트 약속 — Task 정보 초기화 (지우기 전 자료는 서버 data/backups, 첨부파일은 휴지통)
  async clearTasks(ids) {
    const res = await this.request("/api/projects/clear-tasks", { ids }, "POST", 60000);
    if (!res.ok) return { ok: false, error: res.message || "" };
    const files = (res.results || []).reduce((a, r) => a + (r.filesTrashed || 0), 0);
    return { ok: true, note: I18N.tf("서버 백업 {b}", { b: (res.results || []).map(r => r.backup).join(", ") }) + (files ? " · " + I18N.tf("첨부파일 {n}개 휴지통", { n: files }) : "") };
  },
  // 로그인 약속 — 저장할 암호 값: 1차 해시 그대로 보내면 서버가 감싸 저장
  storedHash(clientHash) { return clientHash; },
  // 로그인 약속 — 암호 바꾸기 (현재 암호 확인은 서버)
  async changePassword(empNo, oldHash, newHash) {
    const res = await this.request("/api/auth/change-password", { empNo, oldHash, newHash });
    return res.ok ? { ok: true } : { ok: false, network: !!res.network, error: res.network ? "DB 서버에 연결할 수 없습니다." : (res.message || "변경 실패") };
  },
  // 읽기 약속 — 본문 (주간보고 · 회의: 로그인 때는 머리만)
  async body(key, ids) {
    const res = await this.request("/api/db/body", { key, ids }, "POST", 60000);
    return res.ok ? { ok: true, rows: res.rows || [] } : { ok: false, error: res.message || "" };
  },

  async save(changes, force, who, opts = {}) {
    const res = await this.request("/api/db/save", { changes, force: !!force, lockBypass: !!opts.lockBypass }, "POST", 20000);
    if (res.locks && typeof LockManager !== "undefined" && LockManager.update) LockManager.update(res.locks);
    // [Workgroup] 체크아웃 잠금으로 막힘 — 아무것도 저장되지 않음
    if (res.httpStatus === 423 || res.locked) return { ok: false, locked: res.locked || [] };
    if (res.httpStatus === 409 || res.conflict) return { ok: false, conflict: true, conflicts: res.conflicts || [] };
    if (!res.ok) return { ok: false, error: res.message || "DB 저장 실패", network: res.network, authRequired: res.authRequired };
    return { ok: true, data: res.data || {}, revs: res.revs || {}, blocked: res.blocked || [], rowConflicts: res.rowConflicts || [], rowRefused: res.rowRefused || [] };
  }
};

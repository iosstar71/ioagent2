// =============================================================================
// 현재 프로젝트 (ProjectContext) — data-backends.js 에서 나눔. data-registry.js 다음, data-backends.js 보다 먼저 불러옴
// =============================================================================
// -----------------------------------------------------------------------------
// 현재 프로젝트 (여러 프로젝트 관리)
//  - 작업자 계정(projectUsers)·화면 테마(theme)는 한 곳에 저장, 그 밖의 데이터는 프로젝트별 저장
//  - 작업자 정보(역할·담당·부서)는 프로젝트별 참여 정보로 관리, 화면에는 그 프로젝트 작업자만
//  - 기본 프로젝트(DEFAULT)는 프로젝트 번호가 붙지 않은 저장 이름을 씀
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

  // 지금 프로젝트가 보기 전용인가 (사용 중지 · 보관 — 관리자만 고침, 서버 permission.require_active 와 같은 규칙)
  readOnly() { return (this.info() || {}).status === "ARCHIVED" && !ProjectManager.isSysAdmin(); },

  async rememberProject(pid) {
    const id = String(pid || "").trim();
    if (!id || (this.info(id) || {}).status === "ARCHIVED") return;   // 보관 프로젝트는 멤버 선택 화면에 없음 — 「마지막 프로젝트」로 두지 않음
    this.lastProjectId = id;
    try {
      AppStore.setItem(this.KEY, id);
      if (AuthManager.LOGIN_PROJECT_KEY) {
        AppStore.setItem(AuthManager.LOGIN_PROJECT_KEY, id);
      }
    } catch (e) {}
  },

  // 새 프로젝트의 내부 번호: 지운 번호를 다시 쓰지 않고, 다른 PC 에서 만든 프로젝트와도 겹치지 않음 (서버 ProjectStore.new_project_id 와 같은 꼴)
  //  사람이 보고 업무에 맞게 바꾸는 번호는 약칭(ProjectCode) — 내부 번호는 저장 열쇠라 바꾸지 않음
  newId() {
    const hex = crypto.getRandomValues(new Uint8Array(3)).reduce((s, b) => s + b.toString(16).padStart(2, "0"), "");
    return `PRJ_${Date.now().toString(16)}_${hex}`.toUpperCase();
  },
  // 로컬 저장소 모드의 프로젝트 목록
  localList() {
    let list = [];
    try { list = JSON.parse(AppStore.getItem(this.REG_KEY) || "[]") || []; } catch (e) { console.error("[Storage] project list unreadable", e); }
    if (!list.some(p => p.id === this.DEFAULT)) {
      list.push({ id: this.DEFAULT, name: (projectConfig.projectName) || "기본 프로젝트", status: "ACTIVE", restricted: false, members: [], createdAt: "", createdBy: "system" });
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
    return (this.allUsers.length ? this.allUsers : (projectUsers)).find(u => String(u.empNo || "").toLowerCase() === k) || null;
  },
  // 이전 버전(참여 정보 없음) 작업자 행: 기본 프로젝트 참여로 간주 (샘플·백업 복원 데이터)
  ensureLegacyMembership(list) {
    (list || []).forEach(u => {
      if (!u || this.isAdminUser(u) || (u.projectRoles && typeof u.projectRoles === "object")) return;
      const role = AuthManager.normalizeRole(u.role);
      u.projectRoles = { [this.DEFAULT]: { role: role === "SYS_ADMIN" ? "PM" : role, subsystem: u.subsystem || "", dept: u.dept || "" } };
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
          pr[p.id] = { role: role === "SYS_ADMIN" ? "PM" : role, subsystem: u.subsystem || "", dept: u.dept || "" };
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
    const base = AuthManager.normalizeRole(u.baseRole || u.role);
    out.baseRole = base;
    out.projectId = id;
    if (base === "SYS_ADMIN") return out;
    const a = this.member(u, id);
    if (a) {
      const r = AuthManager.normalizeRole(a.role);
      out.role = r === "SYS_ADMIN" ? "PM" : r;
      out.subsystem = a.subsystem || "";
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

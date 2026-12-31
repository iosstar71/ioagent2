// 저장소 (Workgroup) — DB 서버에 보내고 받음. LocalBackend(data-backends.js)와 같은 이름의 약속

var ServerBackend = {
  keepsSnapshots: true,   // PM · 관리자의 복원 지점을 서버에도 남김 (BackupHistoryManager._serverMode)
  inBrowser: false, files: false, quietSave: false, shortLabel: "DB 서버",   // LocalBackend 와 같은 이름의 표시
  // 설정 약속 — 시스템 타이틀은 서버 한 곳 (로그인 화면에도 보이게 화면 설정 APP_CONFIG 로 받음)
  systemTitle() { return (APP_CONFIG.systemTitle) || ""; },
  signupApproval() { return !!APP_CONFIG.signupApproval; },
  async setSignupApproval(on) {
    const res = await this.request("/api/admin/signup-approval", { on: !!on });
    if (!res.ok) return { ok: false, error: res.message || "" };
    APP_CONFIG.signupApproval = !!res.on;
    return { ok: true };
  },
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

  baseUrl() { return (DbConnector.getApiBase) ? DbConnector.getApiBase() : ""; },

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
      if (!ConnState.online) ConnState.setOnline(true);
      if (res.status === 401) {
        json.authRequired = true;
        if (!/^\/api\/auth\//.test(path)) AuthManager.onServerAuthExpired();   // 로그인 · 암호 요청의 실패는 「만료」가 아님 (그 창이 이유를 보임)
      }
      return json;
    } catch (err) {
      clearTimeout(timer);
      // 작업자 요청이 실패했을 때 연결 끊김 표시 — [Workgroup] 주기 확인(ServerHeartbeat)을 켠 경우는 그쪽이 판단
      const beat = typeof ServerHeartbeat !== "undefined" && ServerHeartbeat.timer;
      if (ConnState.online && !beat) ConnState.setOnline(false);
      return { ok: false, network: true, message: err && err.name === "AbortError" ? "서버 응답 시간 초과" : (err.message || "서버 연결 실패") };
    }
  },

  async load(keys) {
    const res = await this.request("/api/db/load", { keys: keys || null });
    if (!res.ok) return { ok: false, error: res.message || "DB 조회 실패", network: res.network, authRequired: res.authRequired };
    if (res.locks && typeof CheckoutLock === "object" && CheckoutLock.update) CheckoutLock.update(res.locks);   // [Workgroup] 체크아웃 현황을 함께 받음
    return { ok: true, data: res.data || {}, revs: res.revs || {} };
  },
  // 프로젝트 약속
  storageLabel() { return "DB 서버 (모든 멤버 공유)"; },
  // 서버가 살아 있나 (시작 때 · 버전 알림) — 같은 약속 LocalBackend.ping 은 늘 true
  async ping(ms = 2500) { const r = await this.request("/api/db/ping", null, "GET", ms); return r.ok ? r : null; },
  pickProjectFile() { ProjectTransfer.pick(true); },   // SimpleL 프로젝트 파일 · 백업(JSON · 엑셀)을 골라 서버에 새 프로젝트로 더함
  createNote() { return "• 생성 완료 시 현재 연결된 <b>마스터 DB</b>에 바로 저장됩니다."; },
  async listProjects() {
    const res = await this.request("/api/projects/list", {});
    if (!res.ok) return { ok: false, error: res.message || "" };
    ProjectContext.syncMeta({ lastProjectId: res.lastProjectId });
    return { ok: true, projects: res.projects };
  },
  async createProject(o) {
    const res = await this.request("/api/projects/create", { name: o.name, startDate: o.start, endDate: o.end, copyFrom: o.copy ? ProjectContext.current : "", copySubsystems: !!o.subs, code: o.code || "", restricted: !!o.restricted });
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
      const row = cur ? ProjectTransfer._c(cur) : { empNo: u.empNo, name: u.name || u.empNo, role: "MEMBER", subsystem: u.subsystem || "", dept: u.dept || "", lang: u.lang || "ko", pwdHash: "" };
      delete row.pwdHash;
      const role = AuthManager.normalizeRole(u.role);
      row.projectRoles = Object.assign({}, row.projectRoles, { [pid]: { role: role === "SYS_ADMIN" ? "PM" : role, subsystem: u.subsystem || "", dept: u.dept || "" } });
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
  async approveSignup(empNo) {
    const res = await this.request("/api/admin/users/approve", { empNo });
    return res.ok ? { ok: true } : { ok: false, error: res.message || "" };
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
    if (res.locks && typeof CheckoutLock === "object" && CheckoutLock.update) CheckoutLock.update(res.locks);
    // [Workgroup] 체크아웃 잠금으로 막힘 — 아무것도 저장되지 않음
    if (res.httpStatus === 423 || res.locked) return { ok: false, locked: res.locked || [] };
    if (res.httpStatus === 409 || res.conflict) return { ok: false, conflict: true, conflicts: res.conflicts || [] };
    if (!res.ok) return { ok: false, error: res.message || "DB 저장 실패", network: res.network, authRequired: res.authRequired };
    return { ok: true, data: res.data || {}, revs: res.revs || {}, blocked: res.blocked || [], rowConflicts: res.rowConflicts || [], rowRefused: res.rowRefused || [] };
  }
};

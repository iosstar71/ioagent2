// =============================================================================
// [SimpleL] 작업 공간 폴더 (SaveFolder) — 폴더 하나 = 작업 공간 하나 (PM Hub Cost · Prism 과 같은 손놀림)
// -----------------------------------------------------------------------------
//  <고른 폴더>/            ← 프로그램 폴더(index.html · static/)를 고르면 그 안의 data/ 를 씀
//    iostar-pm_설정.json    작업 공간 설정 = 기본 프로젝트(DEFAULT)의 공통 자료: 계정 · 암호 · 역할, 테마, 공정 유형
//    projects/*.json        프로젝트 원본 — 이 폴더의 파일이 곧 프로젝트 목록 (등록 단계 없음)
//    backups/               복원 지점 (직접 만든 것 + 한꺼번에 바꾸기 직전 자동), deleted/ 지운 파일, renamed/ 이름을 바꾸기 전 파일
//  브라우저(IndexedDB)는 사본: 폴더 위치 · 지금 연 프로젝트 하나 · 화면 설정. 초기화해도 폴더만 다시 고르면 그대로
//   - 시작할 때(boot → sync): 설정 파일 → 계정, projects/ → 프로젝트 목록, 지금 프로젝트 → 파일이 원본
//   - [저장]: 원본 파일에 씀 (저장마다 사본은 남기지 않음). 쓰기 전에 밖에서 바뀌었으면 덮어쓸지 · 다시 읽을지 물음
//     약칭 · 프로젝트명이 바뀌어 파일 이름이 바뀌면 예전 파일은 backups/renamed/, 그 복원 지점은 새 이름으로
//   - 폴더 변경(connect): 새 폴더가 비었으면 옮겨 오기 · 지금 프로젝트만 · 빈 상태, 자료가 있으면 그 폴더 열기 · 지금 프로젝트 넣기
//   - 폴더를 쓸 수 없는 브라우저 · 태블릿: 브라우저에만 저장, 원본 파일은 칩 메뉴의 [마스터 파일 다운로드]
//   - 받은 파일 · 보낼 파일(exchange 표시)은 projects/ 에 있어도 목록에 넣지 않음 — [받은 파일 반영]으로 씀
//  화면(머리줄 칩 · 안내 줄)은 WorkFile
// =============================================================================
var SaveFolder = {
  DB: "pprjmgmt-files",
  KEEP: 20,        // 직접 만든 복원 지점 (파일마다)
  KEEP_AUTO: 5,    // 한꺼번에 바꾸기 직전 자동 복원 지점 (파일마다)
  SETTINGS: "iostar-pm_설정.json",
  SETTINGS_KIND: "IOSTAR_PM_WORKSPACE_v1",
  SEEN_KEY: "SF_SEEN::",          // + 프로젝트 ID → { name, mtime } 마지막으로 읽거나 쓴 원본 파일
  SET_SEEN_KEY: "SF_SEEN_SETTINGS", // 설정 파일의 마지막으로 읽거나 쓴 수정 시각
  handle: null,
  _ws: null, _wsOf: null,
  supported() { return !(typeof ReportView !== "undefined" && ReportView.active); },

  // 폴더 핸들은 문자열이 아니라서 AppStore 가 아닌 별도 IndexedDB 에 둠
  _db() {
    return new Promise((ok, no) => {
      const req = indexedDB.open(this.DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("h");
      req.onsuccess = () => ok(req.result);
      req.onerror = () => no(req.error);
    });
  },
  async _get() {
    try {
      const db = await this._db();
      return await new Promise(ok => { const r = db.transaction("h").objectStore("h").get("dir"); r.onsuccess = () => ok(r.result || null); r.onerror = () => ok(null); });
    } catch (e) { console.warn("[SaveFolder] read handle", e); return null; }
  },
  async _put(h) {
    try {
      const db = await this._db();
      await new Promise(ok => { const t = db.transaction("h", "readwrite"); if (h) t.objectStore("h").put(h, "dir"); else t.objectStore("h").delete("dir"); t.oncomplete = ok; t.onerror = ok; });
    } catch (e) { console.warn("[SaveFolder] keep handle", e); }
  },
  _loaded: false,
  async load() { this._loaded = true; if (this.supported()) this.handle = await this._get(); },   // 보고용 HTML 은 폴더를 쓰지 않음 (supported)
  label() { return this.handle ? this.handle.name + (this._ws && this._ws !== this.handle && this._wsOf === this.handle ? "/data" : "") : ""; },

  // "folder" · "reconnect" · "none" · "browser" (WorkFile 칩 색)
  async state() {
    if (!this._loaded) await this.load();
    if (!this.supported() && !this.handle) return "browser";
    if (!this.handle) return "none";
    if (this.lost) return "lost";   // 기억한 폴더를 찾을 수 없음 (지워졌거나 옮겨짐)
    if (this.paused) return "reconnect";   // 시작할 때 폴더 읽기를 취소함 — 노란 칩으로 다시 읽음
    return (await this._permitted(false)) ? "folder" : "reconnect";
  },
  permit() { return this._permitted(true); },
  async _permitted(ask) {
    if (!this.handle) return false;
    const o = { mode: "readwrite" };
    try {
      if ((await this.handle.queryPermission(o)) === "granted") return true;
      return ask ? (await this.handle.requestPermission(o)) === "granted" : false;
    } catch (e) { console.warn("[SaveFolder] permission", e); return false; }
  },

  // ---- 작업 공간 폴더 ----
  async _has(fn) { try { await fn(); return true; } catch (e) { return false; } },   // debt-ok: 있는지 묻는 함수 — 없으면 false
  // 프로그램 폴더를 골랐거나(index.html + static/) data/ 에 자료가 있으면 그 안의 data/, 아니면 고른 폴더 그대로
  async _resolve(h) {
    if (await this._has(() => h.getFileHandle(this.SETTINGS))) return h;
    const isApp = (await this._has(() => h.getFileHandle("index.html"))) && (await this._has(() => h.getDirectoryHandle("static")));
    const dataDir = await this._has(() => h.getDirectoryHandle("data"));
    if (isApp || (dataDir && !(await this._has(() => h.getDirectoryHandle("projects"))))) return h.getDirectoryHandle("data", { create: true });
    return h;
  },
  async ws() {
    if (!this.handle) return null;
    if (this._wsOf !== this.handle) { this._ws = await this._resolve(this.handle); this._wsOf = this.handle; }
    return this._ws;
  },
  async _sub(dir, ...path) { let d = dir; for (const p of path) d = await d.getDirectoryHandle(p, { create: true }); return d; },
  async _fileOf(dir, name) {
    try { return await (await dir.getFileHandle(name)).getFile(); }
    catch (e) { if (e.name !== "NotFoundError") console.error("[SaveFolder] file", name, e); return null; }   // 아직 없는 파일
  },
  async _writeText(dir, name, text) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(text);
    await w.close();
    return (await fh.getFile()).lastModified;
  },
  async _readJson(file) { try { return JSON.parse(await file.text()); } catch (e) { console.warn("[SaveFolder] not JSON", file.name, e); return null; } },
  // 자료가 있는 작업 공간인지 (설정 파일이나 프로젝트 파일)
  async _hasData(ws, t) {
    if (await this._fileOf(ws, this.SETTINGS)) return true;
    return (await this.list(ws, t)).length > 0;
  },
  _safe(v) { return TextUtil.cut(String(v || "").replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_"), 60); },
  _stamp(d) { return DayUtil.fileStamp(d); },

  // ---- 마지막으로 읽거나 쓴 원본 파일 (밖에서 바뀌었는지 보는 기준) ----
  _seenOf(pid = ProjectContext.current) { try { return JSON.parse(AppStore.getItem(this.SEEN_KEY + pid) || "null"); } catch (e) { return null; } },
  _setSeen(name, mtime, pid = ProjectContext.current) { try { AppStore.setItem(this.SEEN_KEY + pid, JSON.stringify({ name, mtime })); } catch (e) { console.warn("[SaveFolder] seen", e); } },
  _clearSeen(pid) { try { AppStore.removeItem(this.SEEN_KEY + pid); } catch (e) { console.warn("[SaveFolder] seen", e); } },
  // ---- 이 브라우저에만 저장되고 원본 파일에는 아직 못 쓴 프로젝트 (권한 없음 · 쓰기 실패 · 「이번에는 쓰지 않음」) ----
  LOCAL_KEY: "SF_LOCAL::",
  _markLocal(pid, on) { try { if (on) AppStore.setItem(this.LOCAL_KEY + pid, DayUtil.stamp()); else AppStore.removeItem(this.LOCAL_KEY + pid); } catch (e) { console.warn("[SaveFolder] local mark", e); } },
  _isLocal(pid) { return !!AppStore.getItem(this.LOCAL_KEY + pid); },
  // 폴더 내용으로 바꾸기 전에: 파일이 그대로면 못 쓴 자료를 이제 쓰고, 밖에서 바뀌었으면 복원 지점(backups/)으로 남김 → 남긴 프로젝트 이름들
  async _flushLocal(ws, files) {
    const kept = [];
    for (const p of ProjectContext.localList()) {
      const pl = this._isLocal(p.id) ? this._storedPayload(p.id) : null, f = files.find(x => x.pid === p.id), s = this._seenOf(p.id);
      if (!pl || !f) continue;
      if (s && s.name === f.name && s.mtime === f.mtime) { await this._writeProject(ws, f.name, pl, p.id); this._markLocal(p.id, false); continue; }
      await this._writeText(await this._sub(ws, "backups"), `${f.name.replace(/\.json$/i, "")}_${this._stamp()}_${this.LOCAL_TAG}.json`, JSON.stringify(pl, null, 2));
      this._markLocal(p.id, false);
      kept.push(pl.projectName);
    }
    return kept;
  },
  _clearAllSeen() {
    const keys = [];
    for (let i = 0; ; i++) { const k = AppStore.key(i); if (k === null) break; if (k.startsWith(this.SEEN_KEY) || k.startsWith(this.LOCAL_KEY) || k === this.SET_SEEN_KEY) keys.push(k); }
    keys.forEach(k => AppStore.removeItem(k));
  },

  // ---- 프로젝트 파일 ----
  // 원본 파일 이름: <약칭>_<프로젝트명>.json (ProjectCode) — 약칭이 없으면 예전 이름(가져온 파일 이름 · <내부 ID>_<프로젝트명>)
  fileNameOf(cfg, pid) {
    const c = cfg || {}, code = String(c.fileCode || "").trim(), name = c.projectName || pid;
    if (code) return `${this._safe(code)}_${this._safe(name)}.json`;
    const custom = c.customFileName ? String(c.customFileName).replace(/\.json$/i, "").trim() : "";
    if (custom) return `${this._safe(custom)}.json`;
    return `${this._safe(pid)}_${this._safe(name)}.json`;
  },
  fileName() { return this.fileNameOf(Object.assign({}, projectConfig, { projectName: ProjectData.currentName() }), ProjectContext.current); },
  // 목록에만 있는 프로젝트 정보 (보관 · 참여자 제한) — 파일에 함께 둬 브라우저를 비워도 그대로
  _meta(pid) {
    const p = ProjectContext.localList().find(x => x.id === pid) || {};
    return { status: p.status || "ACTIVE", restricted: !!p.restricted, members: p.members || [], createdAt: p.createdAt || "", createdBy: p.createdBy || "" };
  },
  // 지금 프로젝트의 원본 파일 내용 (ProjectTransfer 의 프로젝트 백업 형식과 같음) — 암호 해시는 설정 파일에만
  //  저장한 자료(브라우저 사본)로 만듦: 일부만 저장했을 때 저장하지 않은 화면의 변경이 파일에 섞이지 않게
  payload() {
    const pid = ProjectContext.current;
    const pl = this._storedPayload(pid) || this._wrap(pid, null, ProjectData.collect());
    Object.assign(pl, { projectName: ProjectData.currentName(), exportedAt: DayUtil.stamp(), exportedBy: (AuthManager.getCurrentUser() || {}).empNo || "" });
    pl.iostarHead = this._headOf(pl);
    return pl;
  },
  // 브라우저에 있는 다른 프로젝트의 원본 파일 내용
  _storedPayload(pid) {
    const st = LocalBackend._read(pid);
    const data = st ? ProjectData._pick(st) : null;
    return data ? this._wrap(pid, st.savedAt, data) : null;
  },
  // 파일 맨 앞의 머리(iostarHead): 목록을 만들 때 파일 전체가 아니라 앞부분만 읽도록 (큰 프로젝트 · 네트워크 드라이브)
  _wrap(pid, savedAt, data) {
    const name = (data.projectConfig && data.projectConfig.projectName) || (ProjectContext.localList().find(x => x.id === pid) || {}).name || pid;
    const pl = { iostarHead: null, schemaVersion: ProjectData.SCHEMA, appVersion: APP_VERSION.version, projectId: pid, projectName: name,
      exportedAt: savedAt || DayUtil.stamp(), exportedBy: "", project: this._meta(pid), data, users: ProjectTransfer._usersOf(pid) };
    pl.iostarHead = this._headOf(pl);
    return pl;
  },
  _headOf(pl) {
    return { projectId: pl.projectId, projectName: pl.projectName, code: String(((pl.data || {}).projectConfig || {}).fileCode || ""), project: pl.project || {}, exchange: !!pl.exchange };
  },
  // 파일의 머리만 읽음 → { pid, pname, code, meta, exchange } (머리가 없는 예전 파일은 전체를 읽음, 프로젝트 파일이 아니면 null)
  async _peek(f, t) {
    const head = await (t ? t.wait(f.slice(0, 16384).text()) : f.slice(0, 16384).text());
    const at = head.indexOf('"iostarHead"');
    if (at !== -1 && at < 200) {
      const i = head.indexOf("{", at);
      let depth = 0, q = false, esc = false;
      for (let k = i; k < head.length; k++) {
        const c = head[k];
        if (q) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') q = false; continue; }
        if (c === '"') q = true; else if (c === "{") depth++;
        else if (c === "}" && --depth === 0) {
          try {
            const h = JSON.parse(head.slice(i, k + 1)), m = head.slice(k).match(/"projectId"\s*:\s*"([^"]*)"/);
            // 손으로 고친 파일 등 머리와 본문의 ID 가 다르면 머리를 믿지 않고 전체를 읽음
            if (h && h.projectId && m && m[1] === String(h.projectId)) return { pid: String(h.projectId), pname: h.projectName || "", code: String(h.code || ""), meta: h.project || {}, exchange: !!h.exchange };
          } catch (e) { console.warn("[SaveFolder] head", e); }
          break;
        }
      }
    }
    const j = await (t ? t.wait(this._readJson(f)) : this._readJson(f));
    if (!j || !j.projectId || !(j.data || j.wbsData)) return null;
    const cfg = (j.data && j.data.projectConfig) || {};
    return { pid: String(j.projectId), pname: j.projectName || cfg.projectName || "", code: String(cfg.fileCode || ""), meta: j.project || {}, exchange: !!j.exchange };
  },
  // projects/ 의 프로젝트 파일 → [{ name, mtime, pid, pname, code, meta }] (최근 것 먼저). 받은 · 보낼 파일은 skipped 로
  async list(ws, t) {
    ws = ws || await this.ws();
    /** @type {any[] & { skipped?: string[], unread?: string[] }} */
    const out = [];
    out.skipped = [];
    out.unread = [];   // JSON 이 깨졌거나 프로젝트 파일이 아닌 것
    if (!ws) return out;
    let dir;
    try { dir = await ws.getDirectoryHandle("projects"); } catch (e) { if (e.name !== "NotFoundError") throw e; return out; }
    const hs = [];
    for await (const [name, h] of dir.entries()) if (h.kind === "file" && /\.json$/i.test(name) && !name.startsWith(".") && !name.startsWith("~$")) hs.push([name, h]);
    for (let i = 0; i < hs.length; i++) {
      const [name, h] = hs[i];
      if (t) t.step(I18N.t("프로젝트 파일 확인"), i + 1, hs.length);
      const f = await (t ? t.wait(h.getFile()) : h.getFile()), p = await this._peek(f, t);
      if (!p) { out.unread.push(name); continue; }
      if (p.exchange) { out.skipped.push(name); continue; }
      out.push(Object.assign({ name, mtime: f.lastModified }, p));
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  },
  // 프로젝트 파일 쓰기 (projects/) — 같은 이름이 있으면 backups/ 에 먼저 남김
  async _writeProject(ws, name, payloadObj, pid) {
    const pdir = await this._sub(ws, "projects");
    await this._backupOld(ws, pdir, name);
    const mtime = await this._writeText(pdir, name, JSON.stringify(payloadObj, null, 2));
    if (pid) this._setSeen(name, mtime, pid);
    return { name, mtime, pid, pname: payloadObj.projectName, code: String(((payloadObj.data || {}).projectConfig || {}).fileCode || ""), meta: payloadObj.project || {} };
  },
  async _writeStored(ws, pid) {
    const pl = pid === ProjectContext.current ? this.payload() : this._storedPayload(pid);
    if (!pl) return null;
    return this._writeProject(ws, this.fileNameOf(pl.data.projectConfig, pid), pl, pid);
  },
  // 폴더 작업 실패는 콘솔 + 알림 (브라우저 사본은 그대로)
  _warnFile(at, e) {
    console.error("[SaveFolder]", at, e);
    showToast(I18N.tf("⚠️ 작업 폴더의 파일을 처리하지 못했습니다: {m}", { m: e.message }), "error");
  },
  // 새로 만들거나 가져온 프로젝트를 바로 폴더에 (폴더를 쓰지 않으면 아무것도 안 함)
  async adopt(pid) {
    if ((await this.state()) !== "folder") return false;
    try { return !!(await this._writeStored(await this.ws(), pid)); } catch (e) { this._warnFile("adopt", e); return false; }
  },

  // ---- 작업 공간 설정 파일 (= 기본 프로젝트의 공통 자료) ----
  _settingsPayload(users) {
    const st = LocalBackend._read(ProjectContext.DEFAULT) || {}, rv = LocalBackend._readRevs(ProjectContext.DEFAULT), data = {}, revs = {};
    ProjectContext.GLOBAL_KEYS.forEach(k => { if (st[k] !== undefined) data[k] = st[k]; if (rv[k] !== undefined) revs[k] = rv[k]; });
    if (users) data.projectUsers = users;
    return { kind: this.SETTINGS_KIND, appVersion: APP_VERSION.version, savedAt: DayUtil.stamp(), systemTitle: SystemTitle.get(), data, revs };
  },
  // 설정 파일 → 기본 프로젝트 (마지막으로 읽거나 쓴 뒤 바뀌었을 때만)
  async _applySettings(file) {
    const seen = AppStore.getItem(this.SET_SEEN_KEY);
    if (seen && Number(seen) === file.lastModified) return false;
    const j = await this._readJson(file);
    if (!j || j.kind !== this.SETTINGS_KIND || !j.data) { console.warn("[SaveFolder] settings file unreadable"); return false; }
    const st = LocalBackend._read(ProjectContext.DEFAULT) || {}, rv = LocalBackend._readRevs(ProjectContext.DEFAULT);
    ProjectContext.GLOBAL_KEYS.forEach(k => { if (j.data[k] !== undefined) st[k] = j.data[k]; if (j.revs && j.revs[k] !== undefined) rv[k] = j.revs[k]; });
    this._applying = true;
    try { LocalBackend._write(ProjectContext.DEFAULT, st, rv); if (j.systemTitle !== undefined) (j.systemTitle ? AppStore.setItem(SystemTitle.KEY, j.systemTitle) : AppStore.removeItem(SystemTitle.KEY)); } finally { this._applying = false; }
    AppStore.setItem(this.SET_SEEN_KEY, String(file.lastModified));
    return true;
  },
  // 다른 PC 가 먼저 쓴 설정 파일과 합침: 계정은 아이디로, 암호는 바꾼 시각이 새로운 쪽, 프로젝트 역할은 둘을 합침(내 쪽 우선)
  _mergeUsers(theirs, mine) {
    const out = (theirs || []).map(u => Object.assign({}, u));
    (mine || []).forEach(m => {
      const t = out.find(u => String(u.empNo).toLowerCase() === String(m.empNo).toLowerCase());
      if (!t) { out.push(Object.assign({}, m)); return; }
      const roles = Object.assign({}, t.projectRoles, m.projectRoles);
      const newerPwd = DayUtil.norm(t.pwdAt) > DayUtil.norm(m.pwdAt);
      const keep = newerPwd ? { pwdHash: t.pwdHash, pwdAt: t.pwdAt, pwdReset: t.pwdReset } : {};
      Object.assign(t, m, keep, { projectRoles: roles });
    });
    return out;
  },
  settingsChanged() {
    if (this._applying) return;
    clearTimeout(this._setTimer);
    this._setTimer = setTimeout(() => this.writeSettings().catch(e => console.error("[SaveFolder] settings", e)), 500);
  },
  async writeSettings(force) {
    if ((await this.state()) !== "folder") return false;
    const ws = await this.ws(), cur = await this._fileOf(ws, this.SETTINGS);
    let users = null;
    const seen = AppStore.getItem(this.SET_SEEN_KEY);
    if (cur && !force && !(seen && Number(seen) === cur.lastModified)) {
      const j = await this._readJson(cur);
      if (j && j.data && Array.isArray(j.data.projectUsers)) {
        users = this._mergeUsers(j.data.projectUsers, (LocalBackend._read(ProjectContext.DEFAULT) || {}).projectUsers);
        const st = LocalBackend._read(ProjectContext.DEFAULT) || {};
        st.projectUsers = users;
        this._applying = true;
        try { LocalBackend._write(ProjectContext.DEFAULT, st, LocalBackend._readRevs(ProjectContext.DEFAULT)); } finally { this._applying = false; }
        ProjectContext.allUsers = DataRegistry.clone(users);
      }
    }
    const mtime = await this._writeText(ws, this.SETTINGS, JSON.stringify(this._settingsPayload(users), null, 2));
    AppStore.setItem(this.SET_SEEN_KEY, String(mtime));
    return true;
  },

  // ---- 시작할 때: 폴더 → 브라우저 ----
  async boot() {
    await this.load();
    await AppStore.loadLazy();   // 폴더와 맞추는 동안 다른 프로젝트도 읽음 (시작 때는 지금 프로젝트만 읽혀 있음)
    if ((await this.state()) !== "folder") return;
    try {
      const r = await FolderTask.run(I18N.t("📂 작업 폴더에서 읽는 중"), t => this.sync(t).then(() => true),
        { cancelText: I18N.t("⏹ 폴더 읽기를 멈췄습니다 — 이 브라우저의 사본으로 엽니다. 노란 칩을 눌러 다시 읽을 수 있습니다.") });
      if (r === null) this.paused = true;
    } catch (e) {
      console.error("[SaveFolder] sync", e);
      if (e && e.name === "NotFoundError") this.lost = true;   // 멤버 선택 화면에 [다른 폴더 고르기] · [전체 백업에서 복원]
    }
  },
  // 폴더 → 브라우저 (t = FolderTask 작업: 진행 표시 · 취소. 파일과 파일 사이에서 멈출 수 있고, 멈춰도 폴더는 그대로)
  async sync(t) {
    await AppStore.loadLazy();
    const step = (...a) => { if (t) t.step(...a); };
    step(I18N.t("폴더 열기"));
    const ws = await (t ? t.wait(this.ws()) : this.ws());
    if (!ws) return;
    const DEF = ProjectContext.DEFAULT, msgs = [];
    step(I18N.t("계정 · 공통 설정 읽기"));
    // 1) 설정 파일 → 계정 · 공통 설정 (없으면 지금 것으로 만듦)
    const sf = await this._fileOf(ws, this.SETTINGS);
    if (sf) await this._applySettings(sf); else await this.writeSettings(true);
    // 2) 예전 자리(폴더 바로 아래)의 원본 파일 → projects/ (브라우저 목록에 있는 프로젝트 것만)
    const moved = await this._moveLoose(ws);
    if (moved) msgs.push(I18N.tf("예전 자리의 원본 파일 {n}개를 projects/ 로 옮김", { n: moved }));
    // 3) 목록 = projects/ — 같은 프로젝트 파일이 둘 이상이면 마지막으로 읽거나 쓴 것, 없으면 최근 것
    let files = await this.list(ws, t);
    const list = ProjectContext.localList();
    // 파일로 쓴 적 없는 브라우저 프로젝트(폴더를 쓰기 전에 만든 것)는 지금 파일로 씀 — 잃지 않게
    let wrote = 0;
    for (const p of list) {
      if (p.id === DEF || files.some(f => f.pid === p.id) || files.unread.includes(p.file) || this._seenOf(p.id) || !LocalBackend._read(p.id)) continue;
      if (await this._writeStored(ws, p.id)) wrote++;
    }
    if (wrote) msgs.push(I18N.tf("폴더에 파일이 없던 프로젝트 {n}개를 파일로 저장", { n: wrote }));
    const kept = await this._flushLocal(ws, files);
    if (kept.length) msgs.push(I18N.tf("파일에 못 쓰고 이 브라우저에만 있던 자료를 복원 지점으로 남기고 파일 내용으로 열었습니다: {p}", { p: kept.join(", ") }));
    files = await this.list(ws);
    const pick = new Map(), dups = [];
    files.forEach(f => {
      const s = this._seenOf(f.pid), had = pick.get(f.pid);
      if (!had) pick.set(f.pid, f);
      else { dups.push(f.name + (f.pname !== had.pname ? ` (${f.pname} ≠ ${had.pname})` : "")); if (s && s.name === f.name) pick.set(f.pid, f); }
    });
    // 파일이 지워진 것이 아니라 못 읽은 것(손상 · 다른 프로그램이 쓰는 중)이면 목록과 브라우저 사본을 그대로 둠
    const lost = p => files.unread.includes(p.file) || files.unread.includes((this._seenOf(p.id) || {}).name);
    const gone = p => p.id !== DEF && !pick.has(p.id) && !lost(p);
    const next = [list.find(p => p.id === DEF)].filter(Boolean);
    pick.forEach(f => {
      const old = list.find(p => p.id === f.pid) || {};
      next.push(Object.assign({ status: "ACTIVE", restricted: false, members: [], createdAt: "", createdBy: "folder" }, old, f.meta, { id: f.pid, name: f.pname || old.name || f.pid, code: f.code, file: f.name }));
    });
    next.push(...list.filter(p => p.id !== DEF && !pick.has(p.id) && lost(p)));
    // 폴더에 없는 프로젝트는 목록에서 빼고 브라우저 사본도 지움, 브라우저에는 지금 프로젝트 하나만
    list.forEach(p => { if (gone(p)) { LocalBackend.removeProjectStore(p.id); this._clearSeen(p.id); } });
    pick.forEach((f, pid) => { if (pid !== ProjectContext.current && LocalBackend._read(pid)) { LocalBackend.removeProjectStore(pid); this._clearSeen(pid); } });
    ProjectContext.saveLocalList(next);
    ProjectContext.projects = next;
    // 4) 지금 프로젝트: 파일이 원본 (마지막으로 읽거나 쓴 파일과 다르면 파일 내용으로)
    step(I18N.t("지금 프로젝트 읽기"));
    const cur = pick.get(ProjectContext.current);
    if (cur) await this._pull(ws, cur);
    else if (!next.some(p => p.id === ProjectContext.current)) ProjectContext.set(DEF);
    if (dups.length) msgs.push(I18N.tf("같은 프로젝트의 파일이 둘 이상 있습니다 — 하나만 두세요: {f}", { f: dups.join(", ") }));
    if (files.skipped.length) msgs.push(I18N.tf("projects/ 의 받은 파일 · 보낼 파일 {n}개는 목록에 넣지 않음 ([받은 파일 반영]으로 쓰세요)", { n: files.skipped.length }));
    if (files.unread.length) msgs.push(I18N.tf("읽지 못한 파일 (손상 또는 프로젝트 파일이 아님 — 그 프로젝트는 이 브라우저의 사본으로 엽니다): {f}", { f: files.unread.join(", ") }));
    if (msgs.length) setTimeout(() => showToast(I18N.tf("📁 작업 폴더 {f}: {m}", { f: this.label(), m: msgs.join(" · ") }), dups.length || files.unread.length ? "warning" : undefined), 1500);
  },
  // 원본 파일 → 브라우저 사본 (마지막으로 읽거나 쓴 파일과 같으면 그대로)
  async _pull(ws, f, force) {
    const s = this._seenOf(f.pid);
    if (!force && s && s.name === f.name && s.mtime === f.mtime && LocalBackend._read(f.pid)) return false;
    const file = await this._fileOf(await this._sub(ws, "projects"), f.name), j = file && await this._readJson(file);
    const data = j && ProjectData._pick(j);
    if (!data) return false;
    const stored = LocalBackend._read(f.pid) || {};
    LocalBackend._write(f.pid, Object.assign({}, stored, data, { savedAt: j.exportedAt || DayUtil.stamp() }), LocalBackend._readRevs(f.pid));
    if (Array.isArray(j.users) && j.users.length) ProjectTransfer.writeUsersLocal(f.pid, j.users);
    this._setSeen(f.name, file.lastModified, f.pid);
    this._markLocal(f.pid, false);
    return true;
  },
  // 예전(2.5 까지) 폴더 바로 아래에 두던 원본 파일을 projects/ 로 옮김
  async _moveLoose(ws) {
    const known = ProjectContext.localList().map(p => p.id);
    const dirs = [ws];
    if (this.handle !== ws) dirs.push(this.handle);
    const pdir = await this._sub(ws, "projects");
    let n = 0;
    for (const dir of dirs) {
      const found = [];
      for await (const [name, h] of dir.entries()) {
        if (h.kind !== "file" || !/\.json$/i.test(name) || name === this.SETTINGS || name.startsWith(".")) continue;
        const f = await h.getFile(), j = await this._readJson(f);
        if (j && j.projectId && j.data && !j.exchange && known.includes(String(j.projectId))) found.push({ name, f, pid: String(j.projectId) });
      }
      for (const it of found) {
        const s = this._seenOf(it.pid);
        if (found.some(o => o !== it && o.pid === it.pid) && !(s && s.name === it.name)) continue;   // 같은 프로젝트가 여럿이면 마지막으로 쓴 것만
        if (await this._fileOf(pdir, it.name)) continue;
        const mtime = await this._writeText(pdir, it.name, await it.f.text());
        try { await dir.removeEntry(it.name); } catch (e) { console.warn("[SaveFolder] move", e); }
        if (s && s.name === it.name && s.mtime === it.f.lastModified) this._setSeen(it.name, mtime, it.pid);
        n++;
      }
    }
    return n;
  },

  // ---- 폴더 연결 · 바꾸기 ----
  async connect() {
    if (!this.supported()) return showToast(I18N.t("ℹ️ 이 브라우저는 폴더 저장을 지원하지 않습니다. PC 의 Chrome · Edge 를 쓰세요."), "warning");
    if (SyncManager.isDirty()) {
      const c = await SyncUI.ask(I18N.t("📁 작업 폴더 변경"), I18N.tf("저장하지 않은 변경 {n}건이 있습니다.", { n: SyncManager.dirtyCount() }), [
        { id: "save", label: I18N.t("💾 저장하고 계속"), cls: "btn-primary" },
        { id: "discard", label: I18N.t("↩️ 버리고 계속"), cls: "btn-danger" },
        { id: "cancel", label: I18N.t("취소"), cls: "btn-secondary" }
      ]);
      if (c === "cancel" || !c) return;
      if (c === "save") { const r = await SyncManager.save(null, { notify: false }); if (!r.ok && !r.nothing) return; }
    }
    showToast(I18N.t("📁 폴더를 고른 뒤 브라우저가 폴더 보기 · 변경 허락을 물으면 [허용]을 눌러 주세요."));
    let h;
    try { h = await window.showDirectoryPicker({ id: "pprjmgmt-save", mode: "readwrite" }); }
    catch (e) {
      if (e && e.name !== "AbortError") showToast(I18N.tf("⚠️ 폴더를 열지 못했습니다: {m}", { m: e.message }), "warning");
      return;
    }
    return this.switchTo(h);
  },
  // 새 폴더로: 고른 것을 새 폴더에 만들고 → 브라우저를 새 작업 공간에 맞게 비우고 → 다시 시작 (boot 가 읽음)
  async switchTo(h) {
    const pre = await FolderTask.run(I18N.t("📁 작업 폴더를 확인하는 중"), async t => {
      t.step(I18N.t("폴더 열기"));
      const ws = await t.wait(this._resolve(h));
      const oldWs = this.handle && !this.lost && (await t.wait(this._permitted(false))) ? await t.wait(this.ws()) : null;
      const same = !!oldWs && (await t.wait(oldWs.isSameEntry(ws)));
      return { ws, oldWs, same, has: same ? false : await this._hasData(ws, t) };
    });
    if (!pre) return;
    const { ws, oldWs, has } = pre;
    if (pre.same) return showToast(I18N.tf("ℹ️ 지금 쓰는 작업 폴더입니다: {f}", { f: h.name }));
    const where = h.name + (ws !== h ? "/data" : "");
    const curName = ProjectContext.current !== ProjectContext.DEFAULT ? ProjectCode.label(ProjectContext.info() || { name: ProjectData.currentName() }) : "";
    const btn = (id, label, cls) => ({ id, label: I18N.t(label), cls: cls || "btn-secondary" });
    const choice = has
      ? await SyncUI.ask(I18N.t("📁 작업 폴더 변경"), I18N.tf("{f} 에는 이미 프로젝트 · 계정이 있습니다. 어떻게 할까요?", { f: where }), [
        btn("open", "📂 그 폴더 열기 (지금 폴더는 그대로)", "btn-primary"),
        curName ? btn("put", "➕ 지금 프로젝트를 그 폴더에 넣고 열기") : null,
        btn("cancel", "취소")].filter(Boolean))
      : await SyncUI.ask(I18N.t("📁 작업 폴더 변경"), I18N.tf("{f} 는 빈 폴더입니다. 무엇으로 시작할까요?", { f: where }), [
        btn("move", oldWs ? "📦 지금 작업 공간 옮겨 오기 (설정 · 모든 프로젝트 · 사본)" : "📦 이 브라우저의 프로젝트 · 계정 모두 옮겨 오기", "btn-primary"),
        curName ? btn("cur", "📄 지금 프로젝트와 계정만 가져가기") : null,
        btn("empty", "🆕 빈 상태로 시작"),
        btn("cancel", "취소")].filter(Boolean));
    if (!choice || choice === "cancel") return;
    let keep = [];   // 브라우저에 남길 프로젝트 (그 밖은 새 폴더에서 다시 읽음)
    let resetLogin = choice === "open" || choice === "put";
    let admins = null, same = null;
    if (choice === "empty") {
      const a = await SyncUI.ask(I18N.t("🆕 빈 상태로 시작"), I18N.t("관리자(admin) 암호를 어떻게 할까요?"), [
        btn("same", "🔑 지금 관리자 암호 그대로", "btn-primary"), btn("init", "초기 암호 1234 (처음 들어올 때 바꿈)"), btn("cancel", "취소")]);
      if (!a || a === "cancel") return;
      admins = a === "same"
        ? (ProjectContext.allUsers || []).filter(u => ProjectContext.isAdminUser(u)).map(u => Object.assign({}, u, { projectRoles: {} }))
        : DataRegistry.clone(window.AX_INITIAL_DATA.projectUsers);
      resetLogin = true;
    }
    if (choice === "put") {
      same = (await this.list(ws)).find(f => f.pid === ProjectContext.current);
      if (same) {
        const c = await SyncUI.ask(I18N.t("➕ 지금 프로젝트 넣기"), I18N.tf("그 폴더에 같은 내부 ID 의 프로젝트 파일이 있습니다: {n} ({t})\n같은 프로젝트면 덮어씁니다 (있던 파일은 backups/). 다른 프로젝트면 취소하세요.", { n: same.name, t: DayUtil.stamp(16, new Date(same.mtime)) }), [
          btn("write", "덮어쓰기", "btn-danger"), btn("cancel", "취소", "btn-primary")]);
        if (c !== "write") return;
      }
    }
    // 새 폴더에 만들기 — 취소하면 이번에 새로 생긴 것을 지움 (예전 폴더는 처음부터 건드리지 않음)
    const before = new Set();
    for await (const [n] of ws.entries()) before.add(n);
    let done;
    try {
      done = await FolderTask.run(I18N.t("📦 새 작업 폴더를 만드는 중"), async t => {
        if (choice === "move") {
          if (oldWs) {
            t.step(I18N.t("지금 작업 공간 전체 백업"));
            await t.wait(FolderBackup.makeWorkspace(true));   // 옮기기 직전 전체 백업도 함께 옮겨짐
            await this._copyDir(oldWs, ws, t);
          } else {
            const ps = ProjectContext.localList().filter(p => p.id !== ProjectContext.DEFAULT);
            t.step(I18N.t("계정 · 공통 설정"));
            await this._writeText(ws, this.SETTINGS, JSON.stringify(this._settingsPayload(), null, 2));
            for (let i = 0; i < ps.length; i++) { t.step(I18N.t("프로젝트 파일"), i + 1, ps.length); await this._writeStored(ws, ps[i].id); }
          }
        } else if (choice === "cur") {
          t.step(I18N.t("계정 · 공통 설정"));
          await this._writeText(ws, this.SETTINGS, JSON.stringify(this._settingsPayload(), null, 2));
          t.step(I18N.t("프로젝트 파일"));
          await this._writeStored(ws, ProjectContext.current);
          keep = [ProjectContext.current];
        } else if (choice === "empty") {
          t.step(I18N.t("계정 · 공통 설정"));
          await this._writeText(ws, this.SETTINGS, JSON.stringify(this._settingsPayload(admins), null, 2));
        } else if (choice === "put") {
          t.step(I18N.t("프로젝트 파일"));
          t.lock();   // 있던 파일을 바꾸는 단계 — 짧고 되돌릴 수 없으니 취소를 막음
          const pdir = await this._sub(ws, "projects");
          if (same) {
            await this._backupOld(ws, pdir, same.name);
            if (same.name !== this.fileName()) { try { await pdir.removeEntry(same.name); } catch (e) { console.warn("[SaveFolder] put", e); } }
          }
          await this._writeStored(ws, ProjectContext.current);
          keep = [ProjectContext.current];
        }
        return true;
      }, {
        onCancel: async () => { for await (const [n] of ws.entries()) if (!before.has(n)) { try { await ws.removeEntry(n, { recursive: true }); } catch (e) { console.warn("[SaveFolder] undo", e); } } },
        cancelText: I18N.t("⏹ 취소했습니다 — 새 폴더에 만들던 것을 지웠고, 지금 작업 폴더는 그대로입니다.")
      });
    } catch (e) {
      console.error("[SaveFolder] switch", e);
      return showToast(I18N.tf("⚠️ 새 폴더를 준비하지 못했습니다: {m}", { m: e.message }), "error");
    }
    if (!done) return;
    await this.enter(h, I18N.tf("📁 작업 폴더: {f} — 다시 엽니다.", { f: where }), { keep, resetLogin, settingsSeen: choice === "cur" || choice === "move" });
  },
  // 다른 작업 폴더로 들어감: 브라우저를 새 작업 공간에 맞게 비우고 다시 시작 (boot 가 새 폴더를 읽음)
  //  keep = 브라우저에 남길 프로젝트(새 폴더에 이미 쓴 것), 파일로 쓴 적 없는 프로젝트도 남겨 boot 가 새 폴더에 넣음
  async enter(h, msg, o = {}) {
    const keep = o.keep || [];
    const seenNow = keep.map(pid => [pid, this._seenOf(pid)]);
    const list = ProjectContext.localList().filter(p => p.id === ProjectContext.DEFAULT || keep.includes(p.id) || !this._seenOf(p.id));
    ProjectContext.localList().forEach(p => { if (!list.some(x => x.id === p.id)) LocalBackend.removeProjectStore(p.id); });
    ProjectContext.saveLocalList(list);
    this._clearAllSeen();
    seenNow.forEach(([pid, s]) => { if (s) this._setSeen(s.name, s.mtime, pid); });
    if (o.settingsSeen) {
      const ws = await this._resolve(h);
      AppStore.setItem(this.SET_SEEN_KEY, String(((await this._fileOf(ws, this.SETTINGS)) || {}).lastModified || ""));
    }
    this.handle = h; this._wsOf = null; this.lost = false;
    await this._put(h);
    if (o.resetLogin !== false) AuthManager._clearSession();
    showToast(msg);
    setTimeout(() => AppStore.reload(), 600);
  },
  // 폴더 통째 복사 (옮겨 오기) — 예전 폴더는 그대로 둠. 파일 수를 먼저 세어 진행을 보여 줌
  async _copyDir(src, dst, t) {
    const files = [];
    const walk = async (dir, path) => {
      for await (const [name, h] of dir.entries()) {
        if (name.startsWith(".")) continue;
        if (h.kind === "directory") await walk(h, path.concat(name));
        else files.push([path, name, h]);
      }
    };
    await walk(src, []);
    for (let i = 0; i < files.length; i++) {
      const [path, name, h] = files[i];
      if (t) t.step(I18N.t("복사"), i + 1, files.length);
      const buf = await (t ? t.wait(h.getFile().then(f => f.arrayBuffer())) : h.getFile().then(f => f.arrayBuffer()));
      await this._writeText(path.length ? await this._sub(dst, ...path) : dst, name, buf);
    }
  },
  async disconnect() {
    this.handle = null; this._wsOf = null;
    await this._put(null);
    this._clearAllSeen();
    showToast(I18N.t("📁 폴더 연결을 끊었습니다. 이제 이 브라우저에만 저장됩니다."));
  },
  // 멤버 선택 화면 · 노란 칩: 권한을 다시 받고 폴더에서 다시 읽음
  async reconnect() {
    if (!(await this.permit())) return showToast(I18N.t("⚠️ 폴더 사용을 허락하지 않았습니다."), "warning");
    let r = null;
    try { r = await FolderTask.run(I18N.t("📂 작업 폴더에서 다시 읽는 중"), t => this.sync(t).then(() => true)); } catch (e) { return this._warnFile("sync", e); }
    if (r === null) return;   // 취소 — 이 브라우저의 사본 그대로
    this.paused = false;
    showToast(I18N.tf("📁 폴더 다시 연결: {f}", { f: this.label() }));
    setTimeout(() => AppStore.reload(), 400);
  },

  // 폴더를 쓸 수 없을 때 마스터 파일을 내려받음
  download() {
    const text = JSON.stringify(this.payload(), null, 2);
    ExcelSync._triggerDownload(new Blob([text], { type: "application/json;charset=utf-8" }), this.fileName());
  },

  // [저장] 뒤 (SyncManager._afterSaveFile) — 폴더가 연결돼 있으면 원본 파일에 씀
  async afterSave() {
    const st = await this.state();
    if (st === "folder" || st === "reconnect") this._markLocal(ProjectContext.current, true);   // 파일에 쓰면 지움 (write)
    if (st === "reconnect" && !(await this.permit())) {
      showToast(I18N.t("⚠️ 폴더 권한이 없어 이 브라우저에만 저장했습니다. 머리줄의 노란 칩을 눌러 다시 연결하세요."), "warning");
      if (typeof WorkFile !== "undefined") WorkFile.render();
      return;
    }
    if (st === "folder" || st === "reconnect") await this.write();
  },

  // 원본 파일에 씀 — 밖에서 바뀌었으면 먼저 물음
  async write() {
    if (!this.handle || !(await this._permitted(false))) return false;
    const name = this.fileName();
    try {
      const ws = await this.ws(), dir = await this._sub(ws, "projects");
      const cur = await this._fileOf(dir, name);
      const seen = this._seenOf();
      if (cur && !(seen && seen.name === name && seen.mtime === cur.lastModified)) {
        const c = await SyncUI.ask(I18N.t("📁 원본 파일이 밖에서 바뀌었습니다"),
          I18N.tf("{n} 파일이 이 브라우저가 마지막으로 읽거나 쓴 뒤에 바뀌었습니다 ({t}).\n다른 사람이 같은 파일을 고쳤거나 파일을 바꿔 넣었을 수 있습니다.", { n: name, t: DayUtil.stamp(16, new Date(cur.lastModified)) }), [
          { id: "write", label: I18N.t("💾 내 자료로 덮어쓰기 (예전 파일은 backups/)"), cls: "btn-primary" },
          { id: "reload", label: I18N.t("📂 파일 내용으로 바꾸기 (내 자료는 복원 지점에)"), cls: "btn-secondary" },
          { id: "cancel", label: I18N.t("이번에는 파일에 쓰지 않음"), cls: "btn-secondary" }
        ]);
        if (c === "reload") { if (await this.loadOriginal({ force: true })) await SyncManager.refresh(null, { skipConfirm: true, silent: true }); return false; }
        if (c !== "write") return false;
      }
      // 약칭 · 이름을 바꿔 파일 이름이 바뀌었으면 예전 이름 파일은 backups/renamed/ 로 (같은 프로젝트 파일이 둘이 되지 않게)
      if (seen && seen.name && seen.name !== name && (await this._fileOf(dir, seen.name))) await this._retire(ws, dir, seen.name, name);
      const mtime = await this._writeText(dir, name, JSON.stringify(this.payload(), null, 2));
      this._setSeen(name, mtime);
      this._markLocal(ProjectContext.current, false);
      this._listFile(ProjectContext.current, name);
      if (typeof WorkFile !== "undefined") WorkFile.render();
      return true;
    } catch (e) {
      console.error("[SaveFolder] write", e);
      showToast(I18N.tf("⚠️ 폴더의 프로젝트 파일에 쓰지 못했습니다: {m}", { m: e.message }), "error");
      return false;
    }
  },
  _listFile(pid, name) {
    const list = ProjectContext.localList(), p = list.find(x => x.id === pid);
    if (p && p.file !== name) { p.file = name; ProjectContext.saveLocalList(list); }
  },
  // 이름이 바뀐 원본: 예전 파일 → backups/renamed/<예전 이름>_<시각>.json, 그 복원 지점은 새 이름으로 (목록에 계속 보이게)
  async _retire(ws, dir, oldName, newName) {
    const old = await this._fileOf(dir, oldName), ob = oldName.replace(/\.json$/i, ""), nb = newName.replace(/\.json$/i, "");
    await this._writeText(await this._sub(ws, "backups", "renamed"), `${ob}_${this._stamp()}.json`, await old.text());
    try { await dir.removeEntry(oldName); } catch (e) { console.warn("[SaveFolder] old file", e); }
    const bdir = await this._sub(ws, "backups"), pts = [];
    for await (const [n, h] of bdir.entries()) if (h.kind === "file" && n.startsWith(ob + "_") && /^\d{14}(_[^.]*)?\.json$/.test(n.slice(ob.length + 1))) pts.push(n);
    for (const n of pts) {
      await this._writeText(bdir, nb + n.slice(ob.length), await (await this._fileOf(bdir, n)).text());
      try { await bdir.removeEntry(n); } catch (e) { console.warn("[SaveFolder] rename point", e); }
    }
  },
  // 덮어쓰기 전 파일 → backups/<이름>_<시각>.json (폴더 변경 · 전체 백업에서 복원 때 — 자동 복원 지점으로 셈)
  async _backupOld(ws, dir, name) {
    const old = await this._fileOf(dir, name);
    if (!old) return;
    const bdir = await this._sub(ws, "backups");
    const base = name.replace(/\.json$/i, "");
    await this._writeText(bdir, `${base}_${this._stamp(new Date(old.lastModified || Date.now()))}.json`, await old.text());
    await this._prune(bdir, base);
  },
  // 복원 지점(<이름>_<시각>[_<구분>].json): 직접 만든 것(구분 「수동백업」)은 최근 KEEP 개, 자동은 최근 KEEP_AUTO 개
  MANUAL_TAG: "수동백업",
  LOCAL_TAG: "파일에못쓴자료",   // 자동이지만 하나뿐인 자료라 직접 만든 것처럼 오래 둠
  async _prune(bdir, base) {
    const man = [], auto = [];
    for await (const [n] of bdir.entries()) {
      const rest = n.startsWith(base + "_") ? n.slice(base.length + 1) : "", m = rest.match(/^(\d{14})(?:_([^.]*))?\.json$/);
      if (m) ([this.MANUAL_TAG, this.LOCAL_TAG].includes(m[2]) ? man : auto).push(n);
    }
    const drop = (list, keep) => list.sort().slice(0, Math.max(0, list.length - keep));
    for (const n of drop(man, this.KEEP).concat(drop(auto, this.KEEP_AUTO))) { try { await bdir.removeEntry(n); } catch (e) { console.warn("[SaveFolder] prune", e); } }
  },

  // [전체 새로고침] · 밖에서 바뀐 파일 읽기: 원본 파일이 브라우저 사본과 다르면 바꿈 → true (화면은 부른 쪽이 SyncManager.refresh)
  async loadOriginal(opts = {}) {
    if ((await this.state()) !== "folder") return false;
    const ws = await this.ws(), pid = ProjectContext.current, name = this.fileName();
    const file = await this._fileOf(await this._sub(ws, "projects"), name);
    if (!file) return false;
    const j = await this._readJson(file);
    if (!j || (j.projectId && j.projectId !== pid)) return false;   // 다른 프로젝트 파일이 같은 이름으로 있음 — 건드리지 않음
    const seen = this._seenOf(pid);
    if (!opts.force && seen && seen.name === name && seen.mtime === file.lastModified) return false;
    const stored = LocalBackend._read(pid) || {};
    // 내 자료를 버리고 파일 내용으로 바꿀 때만 복원 지점 (그냥 다시 읽기는 원본 파일이 곧 그 자료)
    if ((opts.force || this._isLocal(pid)) && Array.isArray(stored.wbsData) && stored.wbsData.length) BackupHistoryManager.createBackupSnapshot("원본파일로바꾸기직전", "ALL", false);
    if (!(await this._pull(ws, { pid, name, mtime: file.lastModified }, true))) return false;
    showToast(I18N.tf("📂 폴더의 원본 파일({n})이 바뀌어 그 내용으로 열었습니다.", { n: name }));
    return true;
  },

  // 목록의 보관 · 참여자 제한을 바꾸면 그 프로젝트 파일에도 (브라우저를 비워도 그대로)
  async patchMeta(pid) {
    if ((await this.state()) !== "folder") return;
    try {
      const ws = await this.ws(), pdir = await this._sub(ws, "projects");
      if (pid === ProjectContext.current) return void (await this.write());
      const f = (await this.list(ws)).find(x => x.pid === pid);
      const file = f && await this._fileOf(pdir, f.name), j = file && await this._readJson(file);
      if (!j) return;
      j.project = this._meta(pid);
      if (j.iostarHead) j.iostarHead.project = j.project;
      await this._writeProject(ws, f.name, j, pid);
    } catch (e) { this._warnFile("meta", e); }
  },

  // 지운 프로젝트 → backups/deleted/<파일>_deleted_<시각>.json (되살리려면 projects/ 로 다시 옮김)
  async moveToDeleted(pid) {
    if ((await this.state()) !== "folder") return false;
    try {
      const ws = await this.ws(), pdir = await this._sub(ws, "projects"), ddir = await this._sub(ws, "backups", "deleted");
      const files = (await this.list(ws)).filter(f => f.pid === pid);
      for (const f of files) {
        const file = await this._fileOf(pdir, f.name);
        await this._writeText(ddir, `${f.name.replace(/\.json$/i, "")}_deleted_${this._stamp()}.json`, await file.text());
        await pdir.removeEntry(f.name);
      }
      this._clearSeen(pid);
      return files.length > 0;
    } catch (e) {
      this._warnFile("moveToDeleted", e);
      return false;
    }
  }
};
window.SaveFolder = SaveFolder;

// =============================================================================
// [SimpleL] 폴더의 프로젝트 파일이 원본 (SaveFolder)
// -----------------------------------------------------------------------------
//  폴더를 연결하면 <폴더>/<프로젝트ID>_<이름>.json 이 그 프로젝트의 원본 — 브라우저(IndexedDB)는 임시 사본
//   - [저장]: 브라우저에 기록한 뒤 같은 파일에 씀. 덮어쓰기 전 파일은 <폴더>/backups/ (프로젝트마다 최근 KEEP 개)
//     쓰기 전에 파일이 밖에서 바뀌었으면(마지막으로 읽거나 쓴 뒤 수정 시각이 다름) 덮어쓸지 · 다시 읽을지 물음
//   - 열 때 · [전체 새로고침]: 파일이 더 새로우면 브라우저 사본을 파일 내용으로 바꿈 (loadOriginal)
//   - 폴더: Chrome · Edge (File System Access API). 폴더는 브라우저가 기억하고, 다시 열면 권한만 한 번 다시 허용
//   - 폴더를 쓸 수 없는 브라우저 · 태블릿: 브라우저에만 저장, 마스터 파일은 칩 메뉴의 [마스터 파일 내려받기]
//   - 멤버 암호(해시)는 파일에 넣지 않음 (파일이 밖으로 나가도 암호가 함께 나가지 않게)
//  화면(머리줄 칩 · 안내 줄)은 WorkFile
// =============================================================================
var SaveFolder = {
  DB: "pprjmgmt-files",
  KEEP: 20,
  SEEN_KEY: "SF_SEEN::",   // + 프로젝트 ID → { name, mtime } 마지막으로 읽거나 쓴 원본 파일
  handle: null,
  supported() { return typeof window.showDirectoryPicker === "function"; },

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
  async load() { this._loaded = true; if (this.supported()) this.handle = await this._get(); },
  label() { return this.handle ? this.handle.name : ""; },

  // "folder" · "reconnect" · "none" · "browser" (WorkFile 칩 색)
  async state() {
    if (!this._loaded) await this.load();
    if (!this.supported() && !this.handle) return "browser";
    if (!this.handle) return "none";
    return (await this._permitted(false)) ? "folder" : "reconnect";
  },
  permit() { return this._permitted(true); },

  async connect() {
    if (!this.supported()) return showToast(I18N.t("ℹ️ 이 브라우저는 폴더 저장을 지원하지 않습니다. PC 의 Chrome · Edge 를 쓰세요."), "warning");
    let h;
    try { h = await window.showDirectoryPicker({ id: "pprjmgmt-save", mode: "readwrite" }); }
    catch (e) {
      if (e && e.name !== "AbortError") showToast(I18N.tf("⚠️ 폴더를 열지 못했습니다: {m}", { m: e.message }), "warning");
      return;
    }
    this.handle = h;
    await this._put(h);
    this._clearSeen();
    showToast(I18N.tf("📁 폴더 연결: {f} — 이제 [저장]하면 이 폴더의 프로젝트 파일에 씁니다.", { f: h.name }));
    await this.scanFolderProjects(true);
    // 폴더에 이 프로젝트 파일이 더 새 것으로 있으면 그것을 읽고, 아니면 지금 자료로 파일을 만듦
    if (await this.loadOriginal()) await SyncManager.refresh(null, { skipConfirm: true, silent: true });
    else await this.write();
  },
  async disconnect() {
    this.handle = null;
    await this._put(null);
    this._clearSeen();
    showToast(I18N.t("📁 폴더 연결을 끊었습니다. 이제 이 브라우저에만 저장됩니다."));
  },
  async _permitted(ask) {
    if (!this.handle) return false;
    const o = { mode: "readwrite" };
    try {
      if ((await this.handle.queryPermission(o)) === "granted") return true;
      return ask ? (await this.handle.requestPermission(o)) === "granted" : false;
    } catch (e) { console.warn("[SaveFolder] permission", e); return false; }
  },

  // ---- 마지막으로 읽거나 쓴 원본 파일 (밖에서 바뀌었는지 보는 기준) ----
  _seenOf(pid = ProjectContext.current) { try { return JSON.parse(AppStore.getItem(this.SEEN_KEY + pid) || "null"); } catch (e) { return null; } },
  _setSeen(name, mtime, pid = ProjectContext.current) { try { AppStore.setItem(this.SEEN_KEY + pid, JSON.stringify({ name, mtime })); } catch (e) { console.warn("[SaveFolder] seen", e); } },
  _clearSeen() { try { (ProjectContext.projects || []).forEach(p => AppStore.removeItem(this.SEEN_KEY + p.id)); } catch (e) { console.warn("[SaveFolder] seen", e); } },

  // 지금 프로젝트의 백업 JSON (ProjectTransfer 의 프로젝트 백업 형식과 같음)
  payload() {
    const pid = ProjectContext.current;
    const name = ProjectData.currentName();
    return {
      schemaVersion: ProjectData.SCHEMA, appVersion: APP_VERSION.version, projectId: pid, projectName: name,
      exportedAt: new Date().toISOString(), exportedBy: (AuthManager.getCurrentUser() || {}).empNo || "",
      data: ProjectData.collect(), users: ProjectTransfer._usersOf(pid)
    };
  },
  // 원본 파일 이름: <약칭>_<프로젝트명>.json (ProjectCode) — 약칭이 없으면 예전 이름(가져온 파일 이름 · <내부 ID>_<프로젝트명>)
  fileName() {
    const safe = v => String(v || "").replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").slice(0, 60);
    const code = typeof ProjectCode !== "undefined" ? ProjectCode.cur() : "";
    if (code) return `${safe(code)}_${safe(ProjectData.currentName())}.json`;
    const custom = (typeof projectConfig !== "undefined" && projectConfig && projectConfig.customFileName) ? String(projectConfig.customFileName).replace(/\.json$/i, "").trim() : "";
    if (custom) return `${safe(custom)}.json`;
    return `${safe(ProjectContext.current)}_${safe(ProjectData.currentName())}.json`;
  },
  async writeCustomPayload(fileBase, payloadObj) {
    if (!this.handle || !(await this._permitted(false))) return false;
    try {
      const safe = v => String(v || "").replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").slice(0, 60);
      const name = `${safe(String(fileBase || "project").replace(/\.json$/i, ""))}.json`;
      const fh = await this.handle.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(JSON.stringify(payloadObj, null, 2));
      await w.close();
      return name;
    } catch (e) { console.warn("[SaveFolder] writeCustomPayload", e); return false; }
  },

  // 폴더를 쓸 수 없을 때 마스터 파일을 내려받음
  download() {
    const text = JSON.stringify(this.payload(), null, 2);
    ExcelSync._triggerDownload(new Blob([text], { type: "application/json;charset=utf-8" }), this.fileName());
  },

  // [저장] 뒤 (SyncManager._afterSaveFile) — 폴더가 연결돼 있으면 원본 파일에 씀
  async afterSave() {
    const st = await this.state();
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
      const dir = this.handle;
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
      await this._backupOld(dir, name);
      // 약칭 · 이름을 바꿔 파일 이름이 바뀌었으면 예전 이름 파일은 backups/ 로 옮김 (같은 프로젝트 파일이 둘이 되지 않게)
      if (seen && seen.name && seen.name !== name && (await this._fileOf(dir, seen.name))) {
        await this._backupOld(dir, seen.name);
        try { await dir.removeEntry(seen.name); } catch (e) { console.warn("[SaveFolder] old file", e); }
      }
      const fh = await dir.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(JSON.stringify(this.payload(), null, 2));
      await w.close();
      this._setSeen(name, (await fh.getFile()).lastModified);
      if (typeof WorkFile !== "undefined") WorkFile.render();
      return true;
    } catch (e) {
      console.error("[SaveFolder] write", e);
      showToast(I18N.tf("⚠️ 폴더의 프로젝트 파일에 쓰지 못했습니다: {m}", { m: e.message }), "error");
      return false;
    }
  },
  async _fileOf(dir, name) {
    try { return await (await dir.getFileHandle(name)).getFile(); } catch (e) { return null; }   // 아직 없는 파일
  },
  // 덮어쓰기 전 파일 → backups/<이름>_<시각>.json (최근 KEEP 개)
  async _backupOld(dir, name) {
    const old = await this._fileOf(dir, name);
    if (!old) return;
    const bdir = await dir.getDirectoryHandle("backups", { create: true });
    const stamp = DayUtil.stamp(19, new Date(old.lastModified || Date.now())).replace(/[-: ]/g, "");
    const base = name.replace(/\.json$/i, "");
    const w = await (await bdir.getFileHandle(`${base}_${stamp}.json`, { create: true })).createWritable();
    await w.write(await old.text());
    await w.close();
    const mine = [];
    for await (const [n] of bdir.entries()) if (n.startsWith(base + "_") && n.endsWith(".json")) mine.push(n);
    mine.sort();
    for (const n of mine.slice(0, Math.max(0, mine.length - this.KEEP))) { try { await bdir.removeEntry(n); } catch (e) { console.warn("[SaveFolder] prune", e); } }
  },

  // 원본 파일이 브라우저 사본보다 새로우면 브라우저 저장소를 파일 내용으로 바꿈 → true (화면은 부른 쪽이 SyncManager.refresh)
  //  새로운지: 마지막으로 읽거나 쓴 수정 시각과 다르면 · 그 기록이 없으면 파일의 내보낸 시각 > 브라우저 저장 시각
  async loadOriginal(opts = {}) {
    if (!this.handle || !(await this._permitted(false))) return false;
    const pid = ProjectContext.current, name = this.fileName();
    const file = await this._fileOf(this.handle, name);
    if (!file) return false;
    const seen = this._seenOf(pid);
    let json;
    try { json = JSON.parse(await file.text()); } catch (e) { console.warn("[SaveFolder] original unreadable", e); return false; }
    if (json.projectId && json.projectId !== pid) return false;   // 다른 프로젝트 파일이 같은 이름으로 있음 — 건드리지 않음
    const stored = LocalBackend._read(pid) || {};
    const newer = opts.force || (seen && seen.name === name ? seen.mtime !== file.lastModified : String(json.exportedAt || "") > String(stored.savedAt || ""));
    if (!newer) { this._setSeen(name, file.lastModified, pid); return false; }
    const data = ProjectData._pick(json);
    if (!data) return false;
    if (Array.isArray(stored.wbsData) && stored.wbsData.length) BackupHistoryManager.createBackupSnapshot("원본파일읽기직전", "ALL", false);
    LocalBackend._write(pid, Object.assign({}, stored, data, { savedAt: json.exportedAt || new Date().toISOString() }), LocalBackend._readRevs(pid));
    if (Array.isArray(json.users) && json.users.length) ProjectTransfer.writeUsersLocal(pid, json.users);
    this._setSeen(name, file.lastModified, pid);
    showToast(I18N.tf("📂 폴더의 원본 파일({n})이 더 새로워 그 내용으로 열었습니다.", { n: name }));
    return true;
  },

  // 칩 메뉴의 폴더 안 프로젝트 파일 (맨 위 · projects/) → [{ name, mtime, pid, pname }]
  async listFiles() {
    if (!this.handle || !(await this._permitted(false))) return [];
    const out = [];
    const scan = async dir => {
      for await (const [name, h] of dir.entries()) {
        if (h.kind !== "file" || !/\.json$/i.test(name) || name.startsWith(".")) continue;
        try {
          const f = await h.getFile(), j = JSON.parse(await f.text());
          if (j && (j.data || j.wbsData) && j.projectId) out.push({ name, mtime: f.lastModified, pid: String(j.projectId), pname: j.projectName || "" });
        } catch (e) { /* 프로젝트 파일이 아닌 JSON */ }
      }
    };
    try { await scan(this.handle); } catch (e) { console.warn("[SaveFolder] list", e); }
    try { await scan(await this.handle.getDirectoryHandle("projects")); } catch (e) { /* projects/ 없음 */ }
    return out.sort((a, b) => b.mtime - a.mtime);
  },
  // 폴더에만 있는 프로젝트 파일을 브라우저 목록에 넣음 → { pid } 또는 null
  async importFile(name) {
    if (!this.handle || !(await this._permitted(false))) return null;
    let f = await this._fileOf(this.handle, name);
    if (!f) { try { f = await this._fileOf(await this.handle.getDirectoryHandle("projects"), name); } catch (e) { f = null; } }
    if (!f) return null;
    let json;
    try { json = JSON.parse(await f.text()); } catch (e) { return null; }
    if (!json.projectId || !(await SimpleMode._importProjectJson(json, name, true))) return null;
    this._setSeen(name, f.lastModified, String(json.projectId));
    return { pid: String(json.projectId) };
  },

  // 연결된 폴더(및 projects/ 하위 폴더)의 *.json 프로젝트를 자동 스캔하여 상단 목록에 반영
  async scanFolderProjects(silent) {
    if (!this.handle || !(await this._permitted(false))) return 0;
    let added = 0;
    const scanDir = async (dir) => {
      for await (const [name, h] of dir.entries()) {
        if (h.kind !== "file" || !/\.json$/i.test(name) || name.startsWith(".")) continue;
        try {
          const text = await (await h.getFile()).text();
          const obj = JSON.parse(text);
          if (obj && (obj.data || obj.snapshot || obj.wbsData) && (obj.projectId || obj.projectName || (obj.data && obj.data.projectConfig))) {
            if (typeof SimpleMode !== "undefined" && typeof SimpleMode._importProjectJson === "function") {
              const ok = await SimpleMode._importProjectJson(obj, name, true);
              if (ok) added++;
            }
          }
        } catch (e) { /* 비프로젝트 JSON 무시 */ }
      }
    };
    try {
      await scanDir(this.handle);
      try {
        const sub = await this.handle.getDirectoryHandle("projects");
        await scanDir(sub);
      } catch (e) {}
      if (typeof ProjectManager !== "undefined") {
        await ProjectManager.refreshList();
        ProjectManager.renderSelector();
        if (ProjectManager.renderPanels) ProjectManager.renderPanels();
      }
      if (!silent) showToast(added ? `📂 폴더에서 프로젝트 ${added}건을 불러왔습니다.` : "ℹ️ 폴더의 모든 프로젝트가 이미 최신 목록에 반영되어 있습니다.");
    } catch (e) {
      console.warn("[SaveFolder] scanFolderProjects", e);
    }
    return added;
  },

  // 삭제된 프로젝트를 <폴더>/backups/deleted/ 로 안전 보관 (PM-Hub-Cost 패턴)
  async moveToDeleted(pid, name) {
    if (!this.handle || !(await this._permitted(false))) return false;
    try {
      const safe = v => String(v || "").replace(/[\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").slice(0, 60);
      const bdir = await this.handle.getDirectoryHandle("backups", { create: true });
      const ddir = await bdir.getDirectoryHandle("deleted", { create: true });
      const stamp = DayUtil.stamp().replace(/[-: ]/g, "");
      const outName = `${safe(pid)}_${safe(name)}_${stamp}.json`;
      const stored = (typeof LocalBackend !== "undefined" && LocalBackend._read) ? LocalBackend._read(pid) : null;
      const customBase = stored && stored.projectConfig && stored.projectConfig.customFileName
        ? safe(String(stored.projectConfig.customFileName).replace(/\.json$/i, "")) : "";
      const data = ProjectContext.current === pid ? this.payload() : {
        schemaVersion: ProjectData.SCHEMA, projectId: pid, projectName: name,
        deletedAt: new Date().toISOString(),
        data: stored || ((typeof ProjectData.collectFor === "function") ? ProjectData.collectFor(pid) : null)
      };
      const fh = await ddir.getFileHandle(outName, { create: true });
      const w = await fh.createWritable();
      await w.write(JSON.stringify(data, null, 2));
      await w.close();

      // 연결된 폴더(루트 및 projects/ 하위 폴더)에서 원본 프로젝트 .json 파일 실제 삭제
      const candidateNames = new Set();
      if (customBase) candidateNames.add(`${customBase}.json`.toLowerCase());
      candidateNames.add(`${safe(pid)}_${safe(name)}.json`.toLowerCase());
      const dirsToCheck = [this.handle];
      try { dirsToCheck.push(await this.handle.getDirectoryHandle("projects", { create: false })); } catch (e) {}

      for (const dir of dirsToCheck) {
        const toRemove = [];
        try {
          for await (const [fname, handle] of dir.entries()) {
            if (handle.kind !== "file" || !/\.json$/i.test(fname) || fname.startsWith(".")) continue;
            if (candidateNames.has(fname.toLowerCase())) {
              toRemove.push(fname);
              continue;
            }
            try {
              const txt = await (await handle.getFile()).text();
              const obj = JSON.parse(txt);
              if (obj && obj.projectId && String(obj.projectId) === String(pid)) {
                toRemove.push(fname);
              }
            } catch (pe) {}
          }
          for (const fname of toRemove) {
            try { await dir.removeEntry(fname); } catch (re) { console.warn("[SaveFolder] removeEntry", fname, re); }
          }
        } catch (de) {}
      }
      return true;
    } catch (e) {
      console.warn("[SaveFolder] moveToDeleted", e);
      return false;
    }
  }
};
window.SaveFolder = SaveFolder;


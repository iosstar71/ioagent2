// =============================================================================
// [Standalone] 저장할 때 JSON 파일도 남기기 (SaveFolder)
// -----------------------------------------------------------------------------
//  자료는 브라우저(IndexedDB)에만 있으므로 기록 삭제 · PC 교체에 대비해 [저장] 때 고른 폴더에 프로젝트 백업 JSON 도 씀
//   - 폴더: 처음 저장할 때 고름 (Chrome · Edge — File System Access API). 폴더는 브라우저가 기억하고, 다시 열면 권한만 한 번 다시 허용
//   - 파일: <폴더>/<프로젝트ID>_<프로젝트명>.json  (프로젝트 백업 형식 — [Admin > 프로젝트] 올리기 · [받은 프로젝트 파일 적용]으로 되살림)
//            덮어쓰기 전 파일은 <폴더>/backups/ 에 남김 (프로젝트마다 최근 KEEP 개)
//   - 폴더를 고를 수 없는 브라우저 · 폴더를 고르지 않기로 한 세션: 저장할 때마다 같은 JSON 을 내려받음
//   - 멤버 암호(해시)는 넣지 않음 (파일이 밖으로 나가도 암호가 함께 나가지 않게)
// =============================================================================
var SaveFolder = {
  DB: "pprjmgmt-files",
  KEEP: 20,
  handle: null,
  _mode: "",          // 이번 세션: "" 아직 안 물음 · "folder" · "download" · "off"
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
  async load() { this._loaded = true; if (this.supported()) { this.handle = await this._get(); if (this.handle) this._mode = "folder"; } this.renderInfo(); await this.renderHeaderBtn(); },
  label() { return this.handle ? this.handle.name : ""; },

  async _showFallbackGuide(reason) {
    const msg = reason || "현재 실행 환경(모바일·태블릿 브라우저 또는 미리보기 창)에서는 브라우저 보안 정책상 로컬 폴더 자동 연결을 사용할 수 없습니다.\n\nPC의 Chrome · Edge에서 파일을 직접 열어 사용하거나, [⚙️ 관리 > 🔀 자료 관리]에서 JSON 파일로 백업·불러오기를 이용해 주세요.";
    if (typeof SyncUI !== "undefined" && typeof SyncUI.ask === "function") {
      const c = await SyncUI.ask("📁 폴더 자동 연결 안내", msg, [
        { id: "merge", label: "🔀 자료 관리로 이동", cls: "btn-primary" },
        { id: "cancel", label: "닫기", cls: "btn-secondary" }
      ]);
      if (c === "merge") {
        if (typeof GShell !== "undefined") GShell.go("tab-merge");
        else if (typeof switchTab === "function") switchTab("tab-merge");
      }
      return;
    }
    showToast("ℹ️ " + msg.replace(/\n+/g, " "));
  },

  async connect() {
    if (!this.supported()) return this._showFallbackGuide();
    let h;
    try { h = await window.showDirectoryPicker({ id: "pprjmgmt-save", mode: "readwrite" }); }
    catch (e) {
      if (e && e.name === "AbortError") return; // 사용자가 폴더 선택 창을 취소함
      return this._showFallbackGuide();
    }
    this.handle = h;
    this._mode = "folder";
    await this._put(h);
    this.renderInfo();
    await this.renderHeaderBtn();
    showToast(`📁 폴더 연결: ${h.name} — 이제 [💾 저장]할 때 자동 백업(최근 20개)과 프로젝트 스캔을 지원합니다.`);
    await this.scanFolderProjects(true);
    await this.write(true);
  },
  async disconnect() {
    this.handle = null;
    this._mode = "";
    await this._put(null);
    this.renderInfo();
    await this.renderHeaderBtn();
    showToast("📁 저장 폴더 연결을 끊었습니다.");
  },
  async _permitted(ask) {
    if (!this.handle) return false;
    const o = { mode: "readwrite" };
    try {
      if ((await this.handle.queryPermission(o)) === "granted") return true;
      return ask ? (await this.handle.requestPermission(o)) === "granted" : false;
    } catch (e) { console.warn("[SaveFolder] permission", e); return false; }
  },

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
  fileName() {
    const safe = v => String(v || "").replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").slice(0, 60);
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

  // [저장] 뒤 (SyncManager._commit) — 처음이면 어떻게 남길지 물음
  async afterSave() {
    if (!this._loaded) await this.load();
    if (this._mode === "off") return;
    if (!this._mode) {
      if (!this.supported()) this._mode = "download";
      else {
        const c = await SyncUI.ask("저장 파일 (JSON)", "브라우저에 저장한 자료를 JSON 파일로도 남깁니다. 브라우저 기록을 지우거나 PC 를 바꿔도 이 파일로 되살릴 수 있습니다.", [
          { id: "folder", label: "📁 폴더 고르기 (권장 — 저장할 때마다 자동)", cls: "btn-primary" },
          { id: "download", label: "📥 이번에는 내려받기", cls: "btn-secondary" },
          { id: "off", label: "남기지 않음 (이번 세션)", cls: "btn-secondary" }
        ]);
        if (c === "folder") return this.connect();
        this._mode = c === "download" ? "download" : "off";
        if (c !== "download") return;
      }
    }
    await this.write(true);
  },

  async write(ask) {
    const text = JSON.stringify(this.payload(), null, 2);
    const name = this.fileName();
    if (this._mode === "folder" && this.handle) {
      if (await this._permitted(ask)) {
        try {
          const dir = this.handle;
          await this._backupOld(dir, name);
          const fh = await dir.getFileHandle(name, { create: true });
          const w = await fh.createWritable();
          await w.write(text);
          await w.close();
          this.renderInfo(new Date());
          this.renderHeaderBtn();
          return true;
        } catch (e) {
          console.error("[SaveFolder] write", e);
          showToast(`⚠️ 저장 폴더에 JSON 파일을 쓰지 못했습니다: ${e.message} — 내려받기로 남깁니다.`);
        }
      } else {
        showToast("⚠️ 저장 폴더 사용 권한이 없어 JSON 파일을 내려받기로 남깁니다. 상단 [📁 폴더 연결]에서 다시 연결하세요.");
      }
    }
    ExcelSync._triggerDownload(new Blob([text], { type: "application/json;charset=utf-8" }), name);
    return true;
  },
  // 덮어쓰기 전 파일 → backups/<이름>_<시각>.json (최근 KEEP 개)
  async _backupOld(dir, name) {
    let old;
    try { old = await (await dir.getFileHandle(name)).getFile(); } catch (e) { return; }   // 처음 쓰는 파일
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

  // [📦 프로젝트 파일] 메뉴에 보이는 상태 줄
  renderInfo(at) {
    if (at) this._lastAt = at;
    const el = document.getElementById("saveFolderInfo");
    if (!el) return;
    el.textContent = this.handle
      ? I18N.tf("📁 저장 폴더: {n}", { n: this.handle.name }) + (this._lastAt ? ` · ${DayUtil.stamp(19, this._lastAt).slice(11)}` : "")
      : (this.supported() ? I18N.t("📁 저장 폴더 없음 — 저장할 때 고릅니다") : I18N.t("📥 저장할 때 JSON 을 내려받습니다"));
  }
,// 상단 헤더 [📁 폴더 연결] 버튼 상태 갱신 (PM-Hub-Cost 패턴)
  async renderHeaderBtn() {
    const btn = document.getElementById("btnFolderConnect");
    if (!btn) return;
    if (!this.supported()) {
      btn.textContent = "📥 JSON 저장";
      btn.title = "모바일·태블릿 브라우저에서는 [관리 > 자료 관리]의 JSON 백업·불러오기를 사용하세요";
      btn.classList.remove("is-connected", "is-needs-click");
      return;
    }
    if (!this.handle) {
      btn.textContent = "📁 폴더 연결";
      btn.title = "프로젝트 JSON을 자동 저장·스캔할 로컬 폴더를 연결합니다";
      btn.classList.remove("is-connected", "is-needs-click");
      return;
    }
    let granted = false;
    try { granted = (await this.handle.queryPermission({ mode: "readwrite" })) === "granted"; } catch (e) { console.warn("[SaveFolder] folder permission check failed", e); }
    if (granted) {
      btn.textContent = `📁 ${this.handle.name}`;
      btn.title = `연결된 폴더: ${this.handle.name} (클릭하여 폴더 변경 · JSON 재스캔 · 연결 해제)`;
      btn.classList.add("is-connected");
      btn.classList.remove("is-needs-click");
    } else {
      btn.textContent = `📁 다시 연결 (${this.handle.name})`;
      btn.title = "브라우저 보안 규칙상 다시 열 때 한 번 클릭해 폴더 권한을 복구합니다";
      btn.classList.remove("is-connected");
      btn.classList.add("is-needs-click");
    }
  },

  async onHeaderClick() {
    if (!this._loaded) await this.load();
    if (!this.supported()) return this.connect();
    if (!this.handle) return this.connect();
    let granted = false;
    try { granted = (await this.handle.queryPermission({ mode: "readwrite" })) === "granted"; } catch (e) { console.warn("[SaveFolder] folder permission check failed", e); }
    if (!granted) {
      if (await this._permitted(true)) {
        await this.renderHeaderBtn();
        showToast(`📁 폴더 다시 연결 완료: ${this.handle.name}`);
        await this.scanFolderProjects(true);
      }
      return;
    }
    const c = await SyncUI.ask(`📁 연결된 폴더: ${this.handle.name}`, "현재 연결된 프로젝트 저장 폴더에 대한 작업을 선택하세요.", [
      { id: "scan", label: "🔄 폴더 내 프로젝트 JSON 다시 불러오기", cls: "btn-primary" },
      { id: "change", label: "📂 다른 폴더로 변경", cls: "btn-secondary" },
      { id: "off", label: "연결 끊기", cls: "btn-secondary" },
      { id: "cancel", label: "닫기", cls: "btn-secondary" }
    ]);
    if (c === "scan") await this.scanFolderProjects(false);
    else if (c === "change") await this.connect();
    else if (c === "off") await this.disconnect();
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


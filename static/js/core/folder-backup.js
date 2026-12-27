// =============================================================================
// [SimpleL] 작업 폴더의 백업 · 복원 (FolderBackup) — 세 단계, 모두 작업 폴더 안 (브라우저를 비워도 남음)
// -----------------------------------------------------------------------------
//  ① 복원 지점: backups/<파일>_<yyyyMMddHHmmss>_<구분>.json — [+ 지금 복원 지점 만들기](구분 「수동백업」, 최근 SaveFolder.KEEP 개)
//     + 받은 파일 적용 · 복원 · 초기화 · 가져오기처럼 한꺼번에 바꾸기 직전 자동(최근 SaveFolder.KEEP_AUTO 개). [저장]마다 사본은 남기지 않음
//     [⏪ 복원] = 지금 것을 자동 복원 지점으로 남긴 뒤 그 내용을 화면에 넣고 저장 (되돌릴 수 있음)
//  ② 지운 프로젝트: backups/deleted/<파일>_deleted_<시각>.json → [되살리기] = projects/ 로 다시
//  ③ 작업 공간 전체 백업: backups/workspace/<시각>_작업공간.json (설정 · projects/ · 지운 프로젝트를 파일 하나로, 내려받기 가능)
//     → [다시 만들기] 지금 폴더(지금 것은 먼저 전체 백업) 또는 빈 폴더에. 폴더를 잃었을 때 · 다른 PC 로 옮길 때도 같은 길
//  화면: [관리 > 자료 관리 > 🕒 복원 지점] (BackupHistoryManager 가 작업 폴더를 쓰면 여기로 넘김), 멤버 선택 화면의 [전체 백업에서 다시 만들기]
// =============================================================================
var FolderBackup = {
  WS_KIND: "IOSTAR_PM_WORKSPACE_BACKUP_v1",
  WS_KEEP: 10,
  RX: /^(.+)_(\d{14})(?:_([^.]*))?\.json$/,

  on() { return typeof SaveFolder !== "undefined" && !!SaveFolder.handle && !SaveFolder.lost; },
  async _ws() {
    if ((await SaveFolder.state()) !== "folder") throw new Error(I18N.t("작업 폴더에 연결되어 있지 않습니다."));
    return SaveFolder.ws();
  },
  _when(stamp) { return `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)} ${stamp.slice(8, 10)}:${stamp.slice(10, 12)}:${stamp.slice(12, 14)}`; },
  _tag(v) { return String(v || "").replace(/[^0-9A-Za-z가-힣]+/g, "").slice(0, 20); },
  _size(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB"; },
  _fail(e) { console.error("[FolderBackup]", e); showToast(I18N.tf("⚠️ 작업 폴더의 백업을 읽거나 쓰지 못했습니다: {m}", { m: e.message }), "error"); },

  // ---- ① 복원 지점 ----
  // 스냅샷(BackupHistoryManager.createBackupSnapshot 이 넘김) → backups/<프로젝트 파일>_<시각>_<구분>.json
  async snapshot(reason, payload) {
    try {
      const ws = await this._ws(), bdir = await SaveFolder._sub(ws, "backups");
      const pid = payload.projectId || ProjectContext.current;
      const base = (pid === ProjectContext.current ? SaveFolder.fileName() : SaveFolder.fileNameOf(payload.projectConfig, pid)).replace(/\.json$/i, "");
      await SaveFolder._writeText(bdir, `${base}_${SaveFolder._stamp()}_${this._tag(reason) || "스냅샷"}.json`, JSON.stringify(payload, null, 2));
      await SaveFolder._prune(bdir, base);
    } catch (e) { this._fail(e); }
  },
  // 프로젝트 → 그 프로젝트의 원본 파일 이름(들) (약칭 · 이름을 바꾼 예전 이름 포함)
  _bases() {
    const out = [];
    ProjectContext.visibleList(ProjectContext.projects || []).forEach(p => {
      const names = new Set();
      if (p.file) names.add(p.file);
      if (p.id === ProjectContext.current) { names.add(SaveFolder.fileName()); const s = SaveFolder._seenOf(p.id); if (s && s.name) names.add(s.name); }
      names.forEach(n => out.push({ base: n.replace(/\.json$/i, ""), pid: p.id, label: ProjectCode.label(p) }));
    });
    return out;
  },
  async points() {
    const ws = await this._ws(), bdir = await SaveFolder._sub(ws, "backups"), bases = this._bases(), out = [];
    for await (const [name, h] of bdir.entries()) {
      if (h.kind !== "file") continue;
      const m = name.match(this.RX);
      if (!m) continue;
      const b = bases.filter(x => x.base === m[1])[0];
      if (!b) continue;
      const f = await h.getFile();
      out.push({ name, pid: b.pid, label: b.label, when: this._when(m[2]), reason: m[3] === SaveFolder.MANUAL_TAG ? I18N.t("직접 만듦") : (m[3] || I18N.t("덮어쓰기 직전")), manual: m[3] === SaveFolder.MANUAL_TAG, size: f.size });
    }
    return out.sort((a, b) => b.when.localeCompare(a.when));
  },
  // 복원 지점 표 (BackupHistoryManager.renderBackupHistoryTable 이 작업 폴더를 쓰면 부름)
  async renderPoints() {
    const tbody = document.getElementById("backupHistoryTableBody");
    if (!tbody) return;
    const cur = ProjectContext.current, admin = ProjectData.isAdmin();
    const where = document.getElementById("bkSnapWhere");
    if (where) where.textContent = I18N.tf("작업 폴더 {f}/backups — 직접 만든 것 {n}개 · 자동 {a}개까지", { f: SaveFolder.label(), n: SaveFolder.KEEP, a: SaveFolder.KEEP_AUTO });
    let rows;
    try { rows = await this.points(); } catch (e) { tbody.innerHTML = `<tr><td colspan="6" class="u-tc u-c-muted u-p-14">${escapeHtml(e.message)}</td></tr>`; return; }
    if (!admin) rows = rows.filter(r => r.pid === cur);
    const pick = document.getElementById("bkSnapProject");
    if (pick) {
      pick.hidden = !admin;
      if (admin) {
        const ps = ProjectContext.visibleList(ProjectContext.projects || []);
        if (BackupHistoryManager._pickPid === undefined) BackupHistoryManager._pickPid = cur;
        pick.innerHTML = `<option value="__ALL__">${escapeHtml(I18N.t("모든 프로젝트"))}</option>` + ps.map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(ProjectCode.label(p))}</option>`).join("");
        pick.value = ps.some(p => p.id === BackupHistoryManager._pickPid) ? BackupHistoryManager._pickPid : "__ALL__";
        if (pick.value !== "__ALL__") rows = rows.filter(r => r.pid === pick.value);
      }
    }
    VList.render(tbody, rows, { key: r => r.name, row: r => {
      const a = UiEvents.args(r.name), other = r.pid !== cur;
      return `<tr>
        <td class="u-bold u-c-primary">${escapeHtml(r.when)}</td>
        <td><span class="status-badge-chip ${r.manual ? "chip-completed" : "chip-progress"}">${escapeHtml(r.reason)}</span></td>
        <td><b>${escapeHtml(r.label)}</b></td>
        <td class="u-fs-xs fb-file">${escapeHtml(r.name)}</td>
        <td class="u-fs-xs">${escapeHtml(this._size(r.size))}</td>
        <td class="u-tc u-nowrap">
          <button class="btn btn-primary btn-sm" data-click="FolderBackup.download" data-click-args="${UiEvents.args("backups", r.name)}">📥 ${escapeHtml(I18N.t("내려받기"))}</button>
          <button class="btn btn-warning btn-sm" ${other ? `disabled title="${escapeAttr(I18N.t("다른 프로젝트의 복원 지점입니다. 그 프로젝트로 들어가서 복원하세요."))}"` : ""} data-click="FolderBackup.restore" data-click-args="${a}">⏪ ${escapeHtml(I18N.t("이 시점으로 복원"))}</button>
          <button class="btn btn-danger btn-sm" data-click="FolderBackup.remove" data-click-args="${a}">🗑️ ${escapeHtml(I18N.t("삭제"))}</button>
        </td></tr>`;
    }, empty: `<tr><td class="u-tc u-c-muted u-p-14" colspan="6">${escapeHtml(I18N.t("아직 복원 지점이 없습니다. [+ 지금 복원 지점 만들기]로 만들고, 받은 파일 적용 · 복원처럼 한꺼번에 바꾸기 직전에는 자동으로 남습니다."))}</td></tr>`, after: st => I18N.translateTree(st.tbody) });
    if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(tbody);
    await this.renderExtra();
  },
  async _file(dirPath, name) {
    const ws = await this._ws();
    const dir = dirPath ? await SaveFolder._sub(ws, ...dirPath.split("/")) : ws;
    const f = await SaveFolder._fileOf(dir, name);
    if (!f) throw new Error(I18N.tf("파일이 없습니다: {n}", { n: name }));
    return { dir, f };
  },
  async download(dirPath, name) {
    try { const { f } = await this._file(dirPath, name); ExcelSync._triggerDownload(new Blob([await f.arrayBuffer()], { type: "application/json;charset=utf-8" }), name); }
    catch (e) { this._fail(e); }
  },
  // 복원: 그 시점 내용을 화면에 넣고 저장 (저장 직전 파일이 다시 사본으로 남으므로 되돌릴 수 있음)
  async restore(name) {
    let json;
    try { const { f } = await this._file("backups", name); json = JSON.parse(await f.text()); } catch (e) { return this._fail(e); }
    const data = ProjectData._pick(json);
    if (!data) return showToast(I18N.t("⚠️ 프로젝트 자료가 없는 파일입니다."), "warning");
    if (json.projectId && json.projectId !== ProjectContext.current) return showToast(I18N.t("⚠️ 다른 프로젝트의 복원 지점입니다. 그 프로젝트로 들어가서 복원하세요."), "warning");
    openConfirmDialog(I18N.tf("[{p}] 프로젝트를 복원 지점 [{n}] 의 내용으로 바꾸고 저장합니다.", { p: ProjectData.currentName(), n: name }) +
      `\n· ${I18N.t("바뀌는 것")}: ${I18N.t("프로젝트 설정")} +\n${DataCheck.diffText(ProjectData.collect(), data)}\n· ${I18N.t("지금 것은 복원 지점으로 남아 되돌릴 수 있습니다.")}`, () => {
      BackupHistoryManager.createBackupSnapshot("복원직전", "ALL", false);
      const keepName = projectConfig.projectName;
      DataRegistry.apply(data, Object.keys(data));
      projectConfig.projectName = keepName;
      StorageManager._afterBulkReplace(I18N.tf("⏪ [{n}] 시점으로 복원했습니다.", { n: name }));
      setTimeout(() => BackupHistoryManager.renderBackupHistoryTable(), 1500);
    });
  },
  remove(name) {
    openConfirmDialog(I18N.tf("복원 지점 [{w}] 을 지웁니다. 지운 복원 지점으로는 되돌릴 수 없습니다. 계속할까요?", { w: name }), async () => {
      try { const { dir } = await this._file("backups", name); await dir.removeEntry(name); } catch (e) { return this._fail(e); }
      showToast(I18N.t("🗑️ 복원 지점을 지웠습니다."));
      BackupHistoryManager.renderBackupHistoryTable();
    });
  },

  // ---- ② 지운 프로젝트 · ③ 전체 백업 (관리자) ----
  async _entries(path, rx) {
    const ws = await this._ws(), dir = await SaveFolder._sub(ws, ...path.split("/")), out = [];
    for await (const [name, h] of dir.entries()) { if (h.kind !== "file") continue; const m = name.match(rx); if (m) out.push({ name, m, size: (await h.getFile()).size }); }
    return out.sort((a, b) => b.m[2].localeCompare(a.m[2]));
  },
  async renderExtra() {
    const del = document.getElementById("fbDeletedCard"), wsc = document.getElementById("fbWsCard");
    if (!del || !wsc) return;
    const admin = ProjectData.isAdmin() && this.on();
    del.hidden = !admin; wsc.hidden = !admin;
    if (!admin) return;
    try {
      const dl = await this._entries("backups/deleted", /^(.+)_deleted_(\d{14})\.json$/);
      VList.render(document.getElementById("fbDeletedBody"), dl, { key: d => d.name, row: d => `<tr>
        <td class="u-bold">${escapeHtml(this._when(d.m[2]))}</td><td class="u-fs-xs fb-file">${escapeHtml(d.m[1])}.json</td><td class="u-fs-xs">${escapeHtml(this._size(d.size))}</td>
        <td class="u-tc u-nowrap"><button class="btn btn-sm" data-btn="add" data-click="FolderBackup.revive" data-click-args="${UiEvents.args(d.name)}">♻️ ${escapeHtml(I18N.t("되살리기"))}</button>
        <button class="btn btn-primary btn-sm" data-click="FolderBackup.download" data-click-args="${UiEvents.args("backups/deleted", d.name)}">📥 ${escapeHtml(I18N.t("내려받기"))}</button></td></tr>`, empty: `<tr><td class="u-tc u-c-muted u-p-14" colspan="4">${escapeHtml(I18N.t("지운 프로젝트가 없습니다."))}</td></tr>` });
      const wl = await this._entries("backups/workspace", /^((\d{14})_작업공간)\.json$/);
      VList.render(document.getElementById("fbWsBody"), wl, { key: w => w.name, row: w => `<tr>
        <td class="u-bold">${escapeHtml(this._when(w.m[2]))}</td><td class="u-fs-xs fb-file">${escapeHtml(w.name)}</td><td class="u-fs-xs">${escapeHtml(this._size(w.size))}</td>
        <td class="u-tc u-nowrap"><button class="btn btn-primary btn-sm" data-click="FolderBackup.download" data-click-args="${UiEvents.args("backups/workspace", w.name)}">📥 ${escapeHtml(I18N.t("내려받기"))}</button>
        <button class="btn btn-warning btn-sm" data-click="FolderBackup.rebuildFrom" data-click-args="${UiEvents.args(w.name)}">⏪ ${escapeHtml(I18N.t("이 백업으로 다시 만들기"))}</button></td></tr>`, empty: `<tr><td class="u-tc u-c-muted u-p-14" colspan="4">${escapeHtml(I18N.t("아직 전체 백업이 없습니다."))}</td></tr>` });
    } catch (e) { SaveFolder._warnFile("backup list", e); }
    Icons.apply(del); Icons.apply(wsc);
  },
  async revive(name) {
    try {
      const ws = await this._ws(), ddir = await SaveFolder._sub(ws, "backups", "deleted"), pdir = await SaveFolder._sub(ws, "projects");
      const target = name.replace(/_deleted_\d{14}\.json$/, ".json");
      if (await SaveFolder._fileOf(pdir, target)) return showToast(I18N.tf("⚠️ projects/ 에 같은 이름의 파일이 있습니다: {n}", { n: target }), "warning");
      const f = await SaveFolder._fileOf(ddir, name);
      await SaveFolder._writeText(pdir, target, await f.text());
      await ddir.removeEntry(name);
      await SaveFolder.sync();
      await ProjectManager.refreshList(); ProjectManager.renderList(); ProjectManager.renderSelector();
      showToast(I18N.tf("♻️ [{n}] 을 projects/ 로 되살렸습니다.", { n: target }));
      this.renderExtra();
    } catch (e) { this._fail(e); }
  },

  // 전체 백업: 설정 · projects/ · 지운 프로젝트를 파일 하나로 (저장 직전 사본은 크기 때문에 뺌)
  async _bundle(ws) {
    const files = {};
    const add = async (dir, prefix) => {
      for await (const [name, h] of dir.entries()) if (h.kind === "file" && /\.json$/i.test(name)) files[prefix + name] = await (await h.getFile()).text();
    };
    const sf = await SaveFolder._fileOf(ws, SaveFolder.SETTINGS);
    if (sf) files[SaveFolder.SETTINGS] = await sf.text();
    await add(await SaveFolder._sub(ws, "projects"), "projects/");
    await add(await SaveFolder._sub(ws, "backups", "deleted"), "backups/deleted/");
    return { kind: this.WS_KIND, appVersion: APP_VERSION.version, createdAt: DayUtil.stamp(), folder: SaveFolder.label(), files };
  },
  async makeWorkspace(quiet) {
    try {
      const ws = await this._ws(), wdir = await SaveFolder._sub(ws, "backups", "workspace");
      const b = await this._bundle(ws), name = `${SaveFolder._stamp()}_작업공간.json`;
      await SaveFolder._writeText(wdir, name, JSON.stringify(b));
      const all = (await this._entries("backups/workspace", /^((\d{14})_작업공간)\.json$/)).map(w => w.name);
      for (const n of all.slice(this.WS_KEEP)) { try { await wdir.removeEntry(n); } catch (e) { console.warn("[FolderBackup] prune", e); } }
      if (!quiet) showToast(I18N.tf("📦 작업 공간 전체 백업을 만들었습니다: backups/workspace/{n} (프로젝트 {p}개)", { n: name, p: Object.keys(b.files).filter(k => k.startsWith("projects/")).length }));
      this.renderExtra();
      return name;
    } catch (e) { this._fail(e); return null; }
  },
  // 폴더의 전체 백업으로 다시 만들기
  async rebuildFrom(name) {
    let b;
    try { const { f } = await this._file("backups/workspace", name); b = JSON.parse(await f.text()); } catch (e) { return this._fail(e); }
    this.rebuild(b);
  },
  // 내려받아 둔 전체 백업 파일로 (멤버 선택 화면 · 자료 관리)
  pickFile() { const inp = document.getElementById("fbWsInput"); if (inp) { inp.value = ""; inp.click(); } },
  async onFile(e) {
    const file = e && e.target && e.target.files ? e.target.files[0] : null;
    if (!file) return;
    let b;
    try { b = JSON.parse(await file.text()); } catch (err) { b = null; }   // debt-ok: 바로 아래에서 알림
    if (!b || b.kind !== this.WS_KIND || !b.files) return showToast(I18N.t("⚠️ 작업 공간 전체 백업 파일이 아닙니다."), "warning");
    this.rebuild(b);
  },
  async rebuild(b) {
    const n = Object.keys(b.files).filter(k => k.startsWith("projects/")).length;
    const here = this.on() && (await SaveFolder.state()) === "folder";
    const c = await SyncUI.ask(I18N.t("📦 전체 백업으로 다시 만들기"), I18N.tf("{t} 에 만든 전체 백업 (프로젝트 {n}개 · 설정 · 지운 프로젝트)을 어디에 되살릴까요?", { t: b.createdAt || "", n }), [
      here ? { id: "here", label: I18N.t("📁 지금 작업 폴더에 (지금 것은 먼저 전체 백업)"), cls: "btn-warning" } : null,
      { id: "other", label: I18N.t("📂 빈 폴더를 골라 그곳에"), cls: here ? "btn-secondary" : "btn-primary" },
      { id: "cancel", label: I18N.t("취소"), cls: "btn-secondary" }].filter(Boolean));
    if (!c || c === "cancel") return;
    let h, ws, before = null;
    try {
      if (c === "here") { h = SaveFolder.handle; ws = await this._ws(); }
      else {
        try { h = await window.showDirectoryPicker({ id: "pprjmgmt-save", mode: "readwrite" }); } catch (e) { if (e.name !== "AbortError") SaveFolder._warnFile("pick folder", e); return; }
        ws = await SaveFolder._resolve(h);
        if (await SaveFolder._hasData(ws)) return showToast(I18N.t("⚠️ 자료가 있는 폴더입니다. 빈 폴더를 고르세요."), "warning");
        before = new Set(); for await (const [nm] of ws.entries()) before.add(nm);
      }
      const ok = await FolderTask.run(I18N.t("📦 전체 백업으로 다시 만드는 중"), async t => {
        if (c === "here") {
          t.step(I18N.t("지금 작업 공간 전체 백업"));
          if (!(await t.wait(this.makeWorkspace(true)))) return false;
          t.lock();   // 지금 프로젝트 파일을 바꾸는 단계부터는 되돌릴 수 없으니 취소를 막음
          const pdir = await SaveFolder._sub(ws, "projects");
          const now = []; for await (const [nm, fh] of pdir.entries()) if (fh.kind === "file" && /\.json$/i.test(nm)) now.push(nm);
          for (const nm of now) { await SaveFolder._backupOld(ws, pdir, nm); await pdir.removeEntry(nm); }
        }
        await this._writeBundle(ws, b, t);
        return true;
      }, {
        onCancel: async () => { if (before) for await (const [nm] of ws.entries()) if (!before.has(nm)) { try { await ws.removeEntry(nm, { recursive: true }); } catch (e) { console.warn("[FolderBackup] undo", e); } } },
        cancelText: I18N.t("⏹ 취소했습니다 — 새 폴더에 만들던 것을 지웠고, 지금 작업 폴더는 그대로입니다.")
      });
      if (!ok) return;
    } catch (e) { return this._fail(e); }
    await SaveFolder.enter(h, I18N.tf("📦 전체 백업으로 다시 만들었습니다 (프로젝트 {n}개) — 다시 엽니다.", { n }));
  },
  async _writeBundle(ws, b, t) {
    const all = Object.entries(b.files);
    for (let i = 0; i < all.length; i++) {
      const [path, text] = all[i], parts = path.split("/"), name = parts.pop();
      if (t) t.step(I18N.t("파일 되살리기"), i + 1, all.length);
      if (!/\.json$/i.test(name) || parts.some(p => p === ".." || !p)) continue;
      await SaveFolder._writeText(parts.length ? await SaveFolder._sub(ws, ...parts) : ws, name, text);
    }
  }
};
window.FolderBackup = FolderBackup;

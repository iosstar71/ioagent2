// =============================================================================
// [SimpleL] 머리줄 「작업 파일 칩」 (WorkFile) — 폴더 · 원본 파일 · 프로젝트를 한 곳에서
// -----------------------------------------------------------------------------
//  칩 하나가 지금 [저장]이 어디에 남는지 보여 줌 (PM Hub Cost 의 폴더 칩과 같은 생각)
//   - folder    (파랑) 📁 폴더 › 파일   — 폴더의 프로젝트 파일이 원본, [저장]하면 그 파일에 씀 (SaveFolder)
//   - reconnect (노랑) 다시 연결 필요  — 브라우저가 폴더 권한을 다시 물어야 함 (한 번 누르면 됨)
//   - none      (노랑) 폴더 연결       — 폴더를 고르기 전 (브라우저에만 저장)
//   - browser   (회색) 브라우저 저장    — 폴더를 쓸 수 없는 브라우저 · 태블릿 (마스터 파일은 내려받기로)
//  칩을 누르면: 작업 폴더 · 폴더 안 프로젝트(눌러서 전환) · 폴더 바꾸기 · 다른 파일 열기 · 새 프로젝트 · 연결 끊기
//  조치가 필요할 때만(reconnect · none) 머리줄 아래 안내 한 줄 — none 은 [나중에]로 이번 세션 동안 숨김
// =============================================================================
var WorkFile = {
  LATER_KEY: "WF_NOTICE_LATER",

  async init() {
    if (!SaveFolder._loaded) await SaveFolder.load();
    await this.render();
    // 폴더 권한이 남아 있으면 원본 파일이 더 새로운지 보고 화면에 반영
    if ((await SaveFolder.state()) === "folder" && (await SaveFolder.loadOriginal())) {
      await SyncManager.refresh(null, { skipConfirm: true, silent: true });
    }
  },

  _chip() { return document.getElementById("wfChip"); },

  async render() {
    const chip = this._chip();
    if (!chip) return;
    const st = await SaveFolder.state();
    const folder = SaveFolder.label();
    const proj = ProjectData.currentName();
    const parts = {
      folder: ["wf-ok", "📁", `<span class="wf-folder">${escapeHtml(folder)}</span><span class="wf-sep">›</span><span class="wf-file">${escapeHtml(SaveFolder.fileName())}</span>`,
        I18N.tf("[저장]하면 {f} 폴더의 이 파일에 씁니다 (눌러서 폴더 · 프로젝트 바꾸기)", { f: folder })],
      reconnect: ["wf-warn", "📁", `<span class="wf-file">${escapeHtml(I18N.tf("다시 연결 필요 · {f}", { f: folder }))}</span>`,
        I18N.t("브라우저 보안 규칙상 다시 열 때 한 번 눌러 폴더 권한을 다시 허용해야 합니다")],
      none: ["wf-warn", "📁", `<span class="wf-file">${escapeHtml(I18N.t("폴더 연결"))}</span>`,
        I18N.t("프로젝트 파일을 저장할 폴더를 고릅니다 — 고르기 전에는 이 브라우저에만 저장됩니다")],
      browser: ["wf-off", "🌐", `<span class="wf-file">${escapeHtml(I18N.tf("브라우저 저장 · {p}", { p: ProjectCode.label({ id: ProjectContext.current, name: proj }) }))}</span>`,
        I18N.t("이 브라우저는 폴더 저장을 지원하지 않습니다 — 마스터 파일은 칩 메뉴에서 내려받습니다")]
    }[st];
    chip.className = `wf-chip ${parts[0]}`;
    chip.innerHTML = `${parts[1]} ${parts[2]}<span class="wf-car">▾</span>`;
    chip.title = parts[3];
    if (typeof Icons !== "undefined" && Icons.apply) Icons.apply(chip);
    this.renderNotice(st);
  },

  renderNotice(st) {
    const bar = document.getElementById("wfNotice");
    if (!bar) return;
    let later = false;
    try { later = sessionStorage.getItem(this.LATER_KEY) === "1"; } catch (e) {}
    const folder = escapeHtml(SaveFolder.label());
    let html = "";
    if (st === "reconnect") {
      html = `⚠️ <span>${I18N.tf("지난번 폴더 {f} 에 다시 연결해야 [저장] 내용이 파일에 남습니다.", { f: `<b>${folder}</b>` })}</span>`
        + `<button type="button" class="btn btn-primary btn-xs" data-click="WorkFile.reconnect">📁 ${I18N.t("폴더 다시 연결")}</button>`;
    } else if (st === "none" && !later) {
      html = `📁 <span>${I18N.t("프로젝트 파일을 저장할 폴더를 연결하세요. 연결하면 [저장]할 때 그 폴더의 파일이 원본이 됩니다.")}</span>`
        + `<button type="button" class="btn btn-primary btn-xs" data-click="WorkFile.connect">📁 ${I18N.t("폴더 연결")}</button>`
        + `<button type="button" class="btn btn-xs" data-click="WorkFile.later">${I18N.t("나중에")}</button>`;
    }
    bar.innerHTML = html;
    bar.hidden = !html;
    if (html && typeof Icons !== "undefined" && Icons.apply) Icons.apply(bar);
  },

  later() {
    try { sessionStorage.setItem(this.LATER_KEY, "1"); } catch (e) {}
    this.renderNotice("none");
  },

  async connect() {
    this.close();
    await SaveFolder.connect();
    await this.render();
  },

  async reconnect() {
    this.close();
    if (!(await SaveFolder.permit())) return showToast(I18N.t("⚠️ 폴더 사용을 허락하지 않았습니다."), "warning");
    await this.render();
    if (await SaveFolder.loadOriginal()) await SyncManager.refresh(null, { skipConfirm: true, silent: true });
    showToast(I18N.tf("📁 폴더 다시 연결: {f}", { f: SaveFolder.label() }));
  },

  async disconnect() {
    this.close();
    await SaveFolder.disconnect();
    await this.render();
  },

  // ---- 칩 메뉴 ----
  close() { const p = document.getElementById("wfPop"); if (p) p.hidden = true; },

  async toggle() {
    const pop = document.getElementById("wfPop");
    if (!pop) return;
    if (!pop.hidden) return this.close();
    GShell.closeMenus();
    const st = await SaveFolder.state();
    if (st === "reconnect") return this.reconnect();   // 노란 칩은 누르면 바로 권한 복구
    pop.innerHTML = await this._menuHtml(st);
    pop.hidden = false;
    if (typeof Icons !== "undefined" && Icons.apply) Icons.apply(pop);
  },

  async _menuHtml(st) {
    const admin = ProjectManager.isAdmin();
    const item = (cls, attrs, main, sub) => `<button type="button" class="wf-item${cls}" ${attrs}><span class="wf-item-name">${main}</span>${sub ? `<span class="wf-item-sub">${sub}</span>` : ""}</button>`;
    let html = `<div class="g-menu-title">${I18N.t("작업 폴더")}</div>`;
    html += `<div class="wf-path">${st === "folder"
      ? `📁 ${escapeHtml(SaveFolder.label())} — ${I18N.t("[저장]하면 이 폴더의 파일에 씀")}`
      : (st === "browser" ? `🌐 ${I18N.t("이 브라우저에만 저장 — 마스터 파일은 아래에서 내려받기")}` : `📁 ${I18N.t("폴더 없음 — 이 브라우저에만 저장")}`)}</div>`;

    // 프로젝트 목록: 브라우저에 있는 프로젝트 + (폴더) 폴더에만 있는 파일
    const local = ProjectContext.visibleList(ProjectContext.projects || []);
    const files = st === "folder" ? await SaveFolder.listFiles() : [];
    const byPid = {};
    files.forEach(f => { if (f.pid && !byPid[f.pid]) byPid[f.pid] = f; });
    const rows = local.map(p => {
      const f = byPid[p.id];
      const cur = p.id === ProjectContext.current;
      const sub = f ? DayUtil.stamp(16, new Date(f.mtime)).slice(5) : (st === "folder" ? I18N.t("파일 없음 — [저장]하면 만듦") : "");
      return item(cur ? " is-cur" : "", `data-click="WorkFile.openProject" data-click-args='${escapeAttr(JSON.stringify([p.id]))}'${!admin && !cur ? " disabled" : ""}`,
        escapeHtml(f ? f.name : ProjectCode.label(p)), escapeHtml(sub));
    });
    files.filter(f => f.pid && !local.some(p => p.id === f.pid)).forEach(f => {
      rows.push(item("", `data-click="WorkFile.openFile" data-click-args='${escapeAttr(JSON.stringify([f.name]))}'`,
        escapeHtml(f.name), escapeHtml(I18N.t("폴더에만 있음 — 눌러서 열기"))));
    });
    html += `<div class="g-menu-title">${I18N.t(st === "folder" ? "이 폴더의 프로젝트" : "프로젝트")}</div>`;
    html += rows.length ? `<div class="wf-list">${rows.join("")}</div>` : `<div class="wf-empty">${I18N.t("프로젝트가 없습니다 — 새 프로젝트를 만드세요")}</div>`;
    if (!admin) html += `<div class="wf-hint">${I18N.t("다른 프로젝트는 멤버 선택 화면에서 골라 들어갑니다")}</div>`;

    const acts = [];
    if (st === "folder") acts.push(`<button type="button" class="btn btn-xs" data-click="WorkFile.connect">📂 ${I18N.t("폴더 바꾸기")}</button>`);
    if (st === "none") acts.push(`<button type="button" class="btn btn-primary btn-xs" data-click="WorkFile.connect">📁 ${I18N.t("폴더 연결")}</button>`);
    acts.push(`<button type="button" class="btn btn-xs" data-click="WorkFile.pickFile">📄 ${I18N.t("다른 파일 열기")}</button>`);
    if (admin) acts.push(`<button type="button" class="btn btn-xs" data-click="WorkFile.newProject">➕ ${I18N.t("새 프로젝트")}</button>`);
    if (st !== "folder") acts.push(`<button type="button" class="btn btn-xs" data-click="WorkFile.download">💾 ${I18N.t("마스터 파일 내려받기")}</button>`);
    if (st === "folder") acts.push(`<button type="button" class="btn btn-xs" data-click="WorkFile.disconnect">${I18N.t("연결 끊기")}</button>`);
    html += `<div class="wf-acts">${acts.join("")}</div>`;
    return html;
  },

  openProject(pid) {
    this.close();
    if (pid === ProjectContext.current) return;
    ProjectManager.switchTo(pid);
  },

  // 폴더에만 있는 파일: 프로젝트 목록에 넣고 그 프로젝트로 전환
  async openFile(name) {
    this.close();
    const r = await SaveFolder.importFile(name);
    if (!r) return showToast(I18N.t("⚠️ IOSTAR-PM 프로젝트 파일이 아닙니다."), "warning");
    await ProjectManager.refreshList();
    ProjectManager.switchTo(r.pid);
  },

  pickFile() { this.close(); SimpleMode.pickJsonFile(); },
  newProject() { this.close(); ProjectManager.openNew(); },
  download() { this.close(); SaveFolder.download(); }
};
window.WorkFile = WorkFile;

// 칩 메뉴 밖을 누르면 닫음
document.addEventListener("click", e => {
  const pop = document.getElementById("wfPop");
  if (!pop || pop.hidden) return;
  if (pop.contains(e.target) || e.target.closest("#wfChip")) return;
  pop.hidden = true;
});

// =============================================================================
// [SimpleL] 보고용 HTML (ReportView) — 고객에게 실제 화면으로 보여 주는 「그 주 스냅샷」 파일 하나
// -----------------------------------------------------------------------------
//  만들기 (원본 프로그램, PM): [보고 > 📤 보고용 HTML 만들기] → 보고용 편집 암호 → 파일 하나 내려받기
//   - 틀: 배포 때 만들어 둔 static/js/report-viewer-template.js (프로그램 전체를 한 파일로, 영어 사전 · 샘플은 뺌 —
//     tools/make_single_html.py). 폴더에서 연 프로그램은 자기 파일을 읽을 수 없어 틀을 미리 만들어 둠, 누를 때만 불러옴
//   - 자료: 저장한 프로젝트 자료(SaveFolder.payload) — 게시판 · 소통(내부용)과 실제 계정의 암호 정보는 넣지 않음
//  보기 (보고용 파일, window.IOSTAR_REPORT 가 있을 때):
//   - 저장소는 메모리만 (IndexedDB · 작업 폴더를 건드리지 않음 — 같은 PC 의 SimpleL 자료와 섞이지 않게)
//   - 로그인 없이 「보기」 계정으로 열고 보고 화면만 (VIEW_TABS). 저장 · 주고받기 · 폴더 · 새로고침 단추는 숨김
//   - [✏️ 수정 모드] = 보고용 편집 암호 → 「보고용(PM)」 계정으로 PM 권한의 모든 화면 (저장하면 이 화면의 메모리에만)
//   - [📤 고친 내용 내려받기] = 주고받기의 보낼 파일(exchange.report) → PM 이 원본에서 [📥 받은 파일 적용]
//  보안: 정적 파일이라 암호는 「실수로 고치지 않게 하는 잠금」 정도. 실제 반영은 PM 이 원본에서 적용할 때만
// =============================================================================
var ReportView = {
  VIEW_TABS: ["tab-progress-v2", "tab-matrix", "tab-ops-v2", "tab-wbs", "tab-dep", "tab-gantt", "tab-req", "tab-voc", "tab-deliverables", "tab-defects", "tab-patch", "tab-weekly-report"],
  VIEWER: "viewer",
  EDITOR: "report",
  TEMPLATE: "static/js/report-viewer-template.js",
  editing: false,
  get active() { return !!window.IOSTAR_REPORT; },

  // ---- 보고용 파일: 메모리 저장소 채우기 (AppStore.ready 가 부름) ----
  seed(m) {
    const R = window.IOSTAR_REPORT, pid = R.projectId, put = (k, v) => m.set(k, typeof v === "string" ? v : JSON.stringify(v));
    const role = (u, r, sub) => Object.assign({ dept: "", lang: "ko", pwdHash: "" }, u, { role: "MEMBER", projectRoles: { [pid]: { role: r, subsystem: sub } } });
    // 프로젝트 멤버(이름 · 역할만) 다음에 보기 · 보고용 계정 — 화면의 「총괄 PM」 등은 실제 PM 이 먼저 잡히게
    const users = (R.users || []).map(u => role({ empNo: u.empNo, name: u.name, dept: u.dept || "" }, u.role || "MEMBER", u.subsystem || "ALL")).concat([
      role({ empNo: this.VIEWER, name: "보기" }, "MEMBER", "-"),
      role({ empNo: this.EDITOR, name: "보고용(PM)", pwdHash: R.editHash, pwdAt: R.createdAt }, "PM", "ALL")]);
    put(ProjectContext.REG_KEY, [{ id: pid, name: R.projectName, code: R.code || "", status: "ACTIVE", restricted: false, members: [], createdAt: "", createdBy: "report" }]);
    m.set(ProjectContext.KEY, pid);
    put(LocalBackend._skey(pid), Object.assign({}, R.data, { savedAt: R.createdAt }));
    put(LocalBackend._rkey(pid), {});
    put(LocalBackend._skey(ProjectContext.DEFAULT), { projectUsers: users, theme: R.theme || "light", processTypes: R.processTypes || null });
    put(LocalBackend._rkey(ProjectContext.DEFAULT), {});
    m.set(AuthManager.STORAGE_POLICY_KEY, "ID_ONLY");
    try {
      sessionStorage.setItem(ProjectContext.KEY, pid);
      sessionStorage.setItem(AuthManager.SESSION_USER_KEY, JSON.stringify({ empNo: this.VIEWER, authenticated: true, pwdVerified: false, user: users.find(u => u.empNo === this.VIEWER) }));
    } catch (e) { console.warn("[ReportView] session", e); }
  },
  // 보기 화면만 (수정 모드는 PM 이 보는 모든 화면)
  allows(tabId) { return !this.active || this.editing || this.VIEW_TABS.indexOf(tabId) !== -1; },

  // 로그인을 마칠 때마다 (AppBoot.afterLogin) — 보기 · 수정 모드 표시
  ready() {
    if (!this.active) return;
    const R = window.IOSTAR_REPORT;
    this.editing = (AuthManager.getCurrentUser() || {}).empNo === this.EDITOR;
    document.body.classList.add("report-mode");
    document.body.classList.toggle("report-edit", this.editing);
    let bar = document.getElementById("rvBar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "rvBar"; bar.className = "rv-bar"; bar.setAttribute("role", "status");
      const nav = document.getElementById("gNav");
      if (nav && nav.parentNode) nav.parentNode.insertBefore(bar, nav.nextSibling); else document.body.prepend(bar);
    }
    const info = I18N.tf("{p} · 기준일 {d} · 만든 때 {t}", { p: ProjectCode.label({ id: R.projectId, name: R.projectName }), d: R.reportDate || "", t: R.createdAt || "" });
    const btn = (act, label, cls) => `<button type="button" class="btn btn-xs ${cls || ""}" data-click="${act}">${escapeHtml(I18N.t(label))}</button>`;
    bar.innerHTML = this.editing
      ? `<b>✏️ ${escapeHtml(I18N.t("수정 모드 (PM 권한)"))}</b><span>${escapeHtml(info)}</span><span class="rv-note">${escapeHtml(I18N.t("이 파일에는 저장되지 않습니다 — 고친 것은 내려받아 PM 원본에서 [받은 파일 적용]을 해야 남습니다."))}</span>`
        + btn("ReportView.download", "📤 고친 내용 내려받기", "btn-primary") + btn("ReportView.view", "보기로 돌아가기")
      : `<b>📊 ${escapeHtml(I18N.t("보고용 화면 (읽기 전용)"))}</b><span>${escapeHtml(info)}</span>` + btn("ReportView.edit", "✏️ 수정 모드");
    if (typeof Icons !== "undefined" && Icons.apply) Icons.apply(bar);
    if (typeof GShell !== "undefined") {
      GShell.refresh();
      const cur = document.querySelector(".tab-pane.active");
      if (!cur || !this.allows(cur.id)) GShell.go("tab-progress-v2");
    }
    // 고친 내용을 내려받지 않고 닫으면 잃으므로 브라우저가 한 번 묻게 함
    if (!this._unload) {
      this._unload = true;
      window.addEventListener("beforeunload", e => { if (this.editing && this._changed()) { e.preventDefault(); e.returnValue = ""; } });
    }
  },
  _changed() { return SyncManager.isDirty() || (this._savedAt || 0) > (this._downloadedAt || 0); },
  noteSaved() { if (this.active) this._savedAt = Date.now(); },

  edit() {
    openPromptDialog(I18N.t("✏️ 수정 모드 — 보고용 편집 암호"), "", async pw => {
      const r = await AuthManager._verifyLocal(this.EDITOR, pw);
      if (!r.ok) return showToast(I18N.t("⚠️ 보고용 편집 암호가 맞지 않습니다."), "warning");
      await this._switch(r.user, true);
      showToast(I18N.t("✏️ 수정 모드입니다 — PM 권한으로 모든 화면을 고칠 수 있습니다. 끝나면 [📤 고친 내용 내려받기]."));
    }, { password: true });
  },
  async view() {
    if (SyncManager.isDirty()) {
      const c = await SyncUI.ask(I18N.t("보기로 돌아가기"), I18N.tf("저장하지 않은 변경 {n}건이 있습니다.", { n: SyncManager.dirtyCount() }), [
        { id: "save", label: I18N.t("💾 저장하고 계속"), cls: "btn-primary" }, { id: "cancel", label: I18N.t("취소"), cls: "btn-secondary" }]);
      if (c !== "save") return;
      await SyncManager.save(null, { notify: false });
    }
    await this._switch(AuthManager.findUser(this.VIEWER), false);
  },
  // 계정을 바꿀 때 보통은 화면을 다시 불러오지만, 보고용 파일은 메모리에만 있어 다시 불러오면 고친 것을 잃음 → 처음 로그인처럼 바로 적용
  async _switch(user, verified) {
    AuthManager.currentUser = null;
    await AuthManager._completeLogin(user, { silent: true, pwdVerified: verified });
  },
  async download() {
    await Exchange.send();
    this._downloadedAt = Date.now();
    showToast(I18N.t("📤 고친 내용을 내려받았습니다 — PM 원본 프로그램에서 [🤝 주고받기 > 📥 받은 파일 적용]으로 반영하세요."));
  },

  // ---- 원본 프로그램: 보고용 HTML 만들기 ----
  // 틀: gzip + base64 (배포 zip 을 작게) → 브라우저 DecompressionStream 으로 풂
  async _template() {
    if (!window.REPORT_VIEWER_GZ) {
      await new Promise(ok => {
        const s = document.createElement("script");
        s.src = this.TEMPLATE; s.onload = ok; s.onerror = ok;
        document.head.appendChild(s);
      });
    }
    if (!window.REPORT_VIEWER_GZ || typeof DecompressionStream === "undefined") return null;
    const bin = atob(window.REPORT_VIEWER_GZ), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  },
  async exportHtml() {
    if (this.active) return showToast(I18N.t("ℹ️ 보고용 파일에서는 만들 수 없습니다. 원본 프로그램에서 만드세요."), "warning");
    if (!Permission.isManager()) return showToast(I18N.t("⚠️ 보고용 HTML 은 PM · 관리자만 만들 수 있습니다."), "warning");
    if (SyncManager.isDirty()) {
      const c = await SyncUI.ask(I18N.t("📤 보고용 HTML 만들기"), I18N.tf("저장하지 않은 변경 {n}건이 있습니다. 보고용 파일에는 저장한 자료가 들어갑니다.", { n: SyncManager.dirtyCount() }), [
        { id: "save", label: I18N.t("💾 저장하고 만들기"), cls: "btn-primary" }, { id: "cancel", label: I18N.t("취소"), cls: "btn-secondary" }]);
      if (c !== "save") return;
      const r = await SyncManager.save(null, { notify: false });
      if (!r.ok && !r.nothing) return;
    }
    openPromptDialog(I18N.t("📤 보고용 HTML 만들기 — 보고용 편집 암호"), "", async pw => {
      if (String(pw).length < 4) return showToast(I18N.t("⚠️ 보고용 편집 암호는 4자 이상으로 정하세요."), "warning");
      const html = await FolderTask.run(I18N.t("📤 보고용 HTML 만드는 중"), async t => {
        t.step(I18N.t("보고용 틀 읽기"));
        const tpl = await t.wait(this._template());
        if (!tpl) return null;
        t.step(I18N.t("자료 담기"));
        return this._build(tpl, await AuthManager.storedHash(await AuthManager.hashPassword(pw)));
      });
      if (html === null) return;
      if (!html) return showToast(I18N.t("⚠️ 보고용 틀이 없습니다 — 배포본(zip)을 풀어 연 프로그램에서 만드세요."), "error");
      const name = ExcelSync.reportName("보고용", [WeekFmt.label(projectConfig.reportDate)], "html");
      ExcelSync._triggerDownload(new Blob([html], { type: "text/html;charset=utf-8" }), name);
      showToast(I18N.tf("📤 {n} 을 만들었습니다 — 통째로 올리면 됩니다 (index.html 이어야 하는 곳이면 이름만 바꿔서). 편집 암호는 PM 만 아세요.", { n: name }));
    }, { password: true, hint: I18N.t("보고용 파일에서 [수정 모드]에 들어갈 때 쓰는 암호 — 실제 계정 암호와 따로 정하세요") });
  },
  _build(tpl, editHash) {
    const pl = SaveFolder.payload(), data = Object.assign({}, pl.data, { noticesData: [], communicationsData: [] });
    const st = LocalBackend._read(ProjectContext.DEFAULT) || {};
    const R = {
      projectId: ProjectContext.current, projectName: ProjectData.currentName(), code: ProjectCode.cur(), reportDate: projectConfig.reportDate || "",
      createdAt: DayUtil.stamp(16), editHash, data, users: pl.users || [], theme: st.theme || "light", processTypes: typeof ProcessLib !== "undefined" ? ProcessLib.raw : null
    };
    const json = JSON.stringify(R).replace(/</g, "\\u003c");
    const title = escapeHtml(`${ProjectCode.label({ id: R.projectId, name: R.projectName })} — ${I18N.t("보고용")}`);
    return tpl.replace("<!--IOSTAR_REPORT_DATA-->", () => `<script data-src="report-data">window.IOSTAR_REPORT = ${json};</script>`)
      .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`);
  }
};
window.ReportView = ReportView;

// =============================================================================
// 공정 유형 라이브러리 (ProcessLib)
// -----------------------------------------------------------------------------
//  - SDLC 유형 · 개선과제(REQ) 유형의 정의(단계 · 가중치 · 대표 산출물 · 매칭 키워드)는
//    [시스템 설정 > 🔄 공정 유형]에서 관리자가 관리 → 모든 프로젝트 공통 (processTypes)
//  - 프로젝트는 [기준정보 > 공정단계정보]에서 쓸 유형만 활성화하고, 단계별 계획 일정만 정함
//    활성화하면 그 정의를 프로젝트에 복사해 둠 (projectConfig.customSdlcTypes / reqSdlcPhases)
//    → 라이브러리가 바뀌어도 진행 중인 프로젝트는 그대로, [🔄 최신 반영]을 눌러야 바뀜 (계획 일정 · WBS 연결은 같은 단계로 이어 받음 — WbsPhaseMap.change)
// =============================================================================
var ProcessLib = {
  raw: null,
  _c(v) { return JSON.parse(JSON.stringify(v)); },
  _stripDates(t) {
    const c = this._c(t);
    (c.phases || []).forEach(p => { delete p.pStart; delete p.pEnd; });
    delete c.isRecommended;
    return c;
  },
  valid(v) { return !!v && Array.isArray(v.sdlc) && Array.isArray(v.req); },
  // 저장된 라이브러리가 없으면 기본 유형 + 지금 프로젝트의 유형으로 만든 기본 목록 (저장은 관리자가 고칠 때)
  seed() {
    const add = (list, t) => { if (t && t.code && !list.some(x => x.code === t.code)) list.push(this._stripDates(t)); };
    const sdlc = [], req = [];
    WBSEngine.DEFAULT_SDLC_ORDER.forEach(k => add(sdlc, WBSEngine.DEFAULT_SDLC_PRESETS[k]));
    const pc = projectConfig;
    (pc.customSdlcTypes || []).forEach(t => add(sdlc, t));
    WBSEngine.DEFAULT_REQ_ORDER.forEach(k => add(req, WBSEngine.DEFAULT_REQ_PRESETS[k]));
    Object.keys(pc.customReqPresets || {}).forEach(k => add(req, pc.customReqPresets[k]));
    return { sdlc, req };
  },
  // 나중에 기본으로 더한 유형: 이미 저장된 라이브러리(관리자가 고친 것)에도 한 번 보이게 — 관리자가 지우면 다시 나오지 않음(seen)
  NEW_DEFAULTS: { sdlc: ["SDLC_STD6", "SDLC_STAB"], req: [] },
  _withNew(lib) {
    const seen = lib.seen || [], out = { sdlc: lib.sdlc.slice(), req: lib.req.slice(), seen: lib.seen };
    ["sdlc", "req"].forEach(kind => this.NEW_DEFAULTS[kind].forEach(code => {
      const t = kind === "sdlc" ? WBSEngine.DEFAULT_SDLC_PRESETS[code] : WBSEngine.DEFAULT_REQ_PRESETS[code];
      if (t && seen.indexOf(code) === -1 && !out[kind].some(x => x.code === code)) out[kind].push(this._stripDates(t));
    }));
    return out;
  },
  lib() { return this.valid(this.raw) ? this._withNew(this.raw) : this.seed(); },
  sdlcTypes() { return this.lib().sdlc; },
  reqTypes() { return this.lib().req; },
  findSdlc(code) { return this.sdlcTypes().find(t => t.code === code) || null; },
  findReq(code) { return this.reqTypes().find(t => t.code === code) || null; },
  isAdmin() { return ProjectManager.isAdmin(); },
  canManageProject() { return Permission.isManager(); },

  // ---- 프로젝트 복사본 ----
  //  계획 일정 · 사람이 고른 VOC 단계는 같은 단계로 이어 받음. 같은 유형(same)이고 단계 구성이 그대로면 프로젝트가 정한 가중치도
  //  (단계가 늘거나 줄면 합이 맞지 않으므로 Admin 의 가중치로)
  mergeDates(defPhases, oldPhases, same) {
    const now = this._c(defPhases || []), old = (oldPhases || []).filter(Boolean), to = WBSEngine.matchPhases(old, now, same);
    const keepWeight = same && to.size === now.length && to.size === old.length;
    to.forEach((p, o) => {
      ["pStart", "pEnd"].forEach(k => { if (o[k]) p[k] = o[k]; });
      if (same && o.vocStage) p.vocStage = o.vocStage;
      if (keepWeight && o.weight !== undefined) p.weight = o.weight;
    });
    return now;
  },
  // 단계 구성 비교 (가중치는 프로젝트마다 바꿀 수 있으므로 비교에서 뺌 — Admin 의 가중치는 처음 값)
  _shape(phases) { return JSON.stringify((phases || []).map(p => [p.name, p.output || "", (p.keywords || []).join(",")])); },
  projectSdlc(code) { return (projectConfig.customSdlcTypes || []).find(t => t.code === code) || null; },
  sdlcDiffers(code) {
    const lib = this.findSdlc(code), cur = this.projectSdlc(code);
    return !!lib && !!cur && (lib.name !== cur.name || this._shape(lib.phases) !== this._shape(cur.phases));
  },
  reqDiffers() {
    const lib = this.findReq(projectConfig.activeReqPreset);
    return !!lib && this._shape(lib.phases) !== this._shape(ReqPhaseManager.getPhases());
  },
  applySdlcToProject(code) {
    const lib = this.findSdlc(code);
    if (!lib) return false;
    if (!Array.isArray(projectConfig.customSdlcTypes)) projectConfig.customSdlcTypes = [];
    const list = projectConfig.customSdlcTypes;
    const i = list.findIndex(t => t.code === code);
    const copy = this._c(lib);
    copy.phases = this.mergeDates(lib.phases, i !== -1 ? list[i].phases : [], i !== -1);
    if (i !== -1) list[i] = copy; else list.push(copy);
    return true;
  },
  applyReqToProject(code) {
    const lib = this.findReq(code);
    if (!lib) return false;
    // 개선과제 유형마다 이 프로젝트의 가중치 · 계획 일정을 따로 둠 (적용 유형을 바꿔도 잃지 않음)
    if (!projectConfig.reqTypeCopies || typeof projectConfig.reqTypeCopies !== "object") projectConfig.reqTypeCopies = {};
    const cur = projectConfig.activeReqPreset;
    if (cur && Array.isArray(projectConfig.reqSdlcPhases) && projectConfig.reqSdlcPhases.length) projectConfig.reqTypeCopies[cur] = this._c(projectConfig.reqSdlcPhases);
    const saved = projectConfig.reqTypeCopies[code];
    projectConfig.reqSdlcPhases = this.mergeDates(lib.phases, saved || projectConfig.reqSdlcPhases || [], !!saved);
    projectConfig.activeReqPreset = code;
    return true;
  },
  refreshSdlc(code) {
    if (!this.canManageProject()) return showToast("🚫 PM · 관리자만 바꿀 수 있습니다.");
    if (!this.findSdlc(code)) return;
    WbsPhaseMap.change(() => this.applySdlcToProject(code), () => {
      renderCustomSdlcCards();
      rebuildAll();
      showToast(I18N.tf("🔄 [{s}] 의 최신 단계 구성을 이 프로젝트에 반영했습니다. (계획 일정과 WBS 연결은 같은 단계로 이어짐)", { s: this.findSdlc(code).name }));
    });
  },


  // ---- 시스템 설정: 라이브러리 편집 ----
  editable() {
    this.raw = this._c(this.valid(this.raw) ? this._withNew(this.raw) : this.seed());
    this.raw.seen = [...new Set((this.raw.seen || []).concat(this.NEW_DEFAULTS.sdlc, this.NEW_DEFAULTS.req))];
    return this.raw;
  },
  KIND: { sdlc: "SDLC 유형", req: "개선과제 유형" },
  openNew(kind) {
    if (!this.isAdmin()) return;
    _editingSdlcMode = { target: "lib", kind, idx: -1 };
    _editingSdlcPhasesTemp = kind === "req"
      ? [{ key: "r1", name: "요구사항 분석", weight: 20, output: "요구사항정의서", keywords: ["요구사항", "분석"] },
         { key: "r2", name: "개선 설계", weight: 30, output: "개선설계서", keywords: ["설계"] },
         { key: "r3", name: "개선 개발 · 적용", weight: 30, output: "개발소스/적용확인서", keywords: ["개발", "구현", "적용"] },
         { key: "r4", name: "효과 검증 · 완료", weight: 20, output: "효과검증서", keywords: ["검증", "완료"] }]
      : [{ key: "p1", name: "요구분석", weight: 25, output: "요구명세서", keywords: ["분석", "요구"] },
         { key: "p2", name: "설계", weight: 25, output: "설계서", keywords: ["설계"] },
         { key: "p3", name: "구현", weight: 35, output: "프로그램", keywords: ["구현", "개발"] },
         { key: "p4", name: "검증이행", weight: 15, output: "검증보고서", keywords: ["검증", "테스트", "이행"] }];
    const code = `${kind === "req" ? "REQ" : "SDLC"}_CUSTOM_${Date.now().toString().slice(-4)}`;
    this._openModal(`🛠️ 새 ${this.KIND[kind]} 등록`, { code, name: `새 ${this.KIND[kind]}`, desc: "" }, true);
  },
  openEdit(kind, idx) {
    if (!this.isAdmin()) return;
    const t = this.lib()[kind][idx];
    if (!t) return;
    _editingSdlcMode = { target: "lib", kind, idx };
    _editingSdlcPhasesTemp = this._c(t.phases || []);
    this._openModal(`🛠️ [${t.name}] ${this.KIND[kind]} 편집`, t, false);
  },
  _openModal(title, t, codeEditable) {
    const m = document.getElementById("customSdlcModal");
    document.getElementById("customSdlcModalTitle").textContent = title;
    const code = document.getElementById("editSdlcCode");
    code.value = t.code; code.readOnly = !codeEditable;
    document.getElementById("editSdlcName").value = t.name || "";
    document.getElementById("editSdlcDesc").value = t.desc || "";
    renderEditSdlcPhasesTable();
    m.style.display = "flex";
    I18N.translateTree(m);
  },
  // saveCustomSdlcFromModal 에서 부름
  saveModal(mode, code, name, desc) {
    if (!this.isAdmin()) return showToast("🚫 SDLC 유형은 관리자만 바꿀 수 있습니다.");
    if (!/^[A-Za-z0-9_-]{2,40}$/.test(code)) return showToast("⚠️ 유형 코드는 영문 · 숫자 · _ - 로 2~40자여야 합니다.");
    if (!name) return showToast("⚠️ 유형 이름을 입력하세요.");
    const names = _editingSdlcPhasesTemp.map(p => String(p.name || "").trim()), sum = SdlcBoard.sumOf(_editingSdlcPhasesTemp);
    if (!names.length) return showToast("⚠️ 단계를 1개 이상 등록하세요.");
    // 단계 이름은 엑셀에서 어느 단계인지 가리키는 글이라 비거나 겹칠 수 없음
    if (names.some((n, i) => !n || names.findIndex(x => WBSEngine._low(x) === WBSEngine._low(n)) !== i)) return showToast(I18N.t("⚠️ 단계 이름이 비어 있거나 같은 이름이 둘 이상입니다."), "warning");
    if (sum > 100) return showToast(I18N.tf("⚠️ 단계 가중치 합계가 100 을 넘을 수 없습니다 (지금 {n}) — 줄이거나 [100으로 맞춤]을 누르세요.", { n: sum }), "warning");
    const lib = this.editable();
    const list = lib[mode.kind];
    const other = (mode.kind === "sdlc" ? lib.req : lib.sdlc).concat(list.filter((t, i) => i !== mode.idx));
    if (other.some(t => t.code === code)) return showToast(`⚠️ 이미 있는 유형 코드입니다: ${code}`);
    const obj = this._stripDates({ code, name, desc, phases: _editingSdlcPhasesTemp });
    if (mode.idx >= 0) list[mode.idx] = obj; else list.push(obj);
    closeCustomSdlcModal();
    this.renderAdmin();
    persistChanges();
    showToast(`✅ [${name}] ${this.KIND[mode.kind]}을 적용했습니다. [저장]을 눌러야 저장됩니다. 프로젝트에는 [프로젝트 설정 > Phase 설정]에서 활성화하거나 [🔄 최신 반영]으로 적용됩니다.`);
  },
  remove(kind, idx) {
    if (!this.isAdmin()) return;
    const lib = this.lib();
    const t = lib[kind][idx];
    if (!t) return;
    if (lib[kind].length <= 1) return showToast(`⚠️ ${this.KIND[kind]}은 1개 이상 있어야 합니다.`);
    openConfirmDialog(`[${t.name}] ${this.KIND[kind]}을 라이브러리에서 삭제할까요?\n이미 이 유형을 쓰고 있는 프로젝트는 복사해 둔 단계로 계속 동작합니다.`, () => {
      this.editable()[kind].splice(idx, 1);
      this.renderAdmin();
      persistChanges();
      showToast(`🗑 [${t.name}] ${this.KIND[kind]}을 삭제했습니다.`);
    }, { ok: "삭제", kind: "danger" });
  },
  resetDefaults() {
    if (!this.isAdmin()) return;
    openConfirmDialog("SDLC 유형 라이브러리를 기본 유형(표준 6 · 5 · 4단계 · 운영 안정화형 · 애자일 · PMO / 개선과제 3종)으로 되돌릴까요?\n이미 쓰고 있는 프로젝트는 복사해 둔 단계로 계속 동작합니다.", () => {
      const keep = projectConfig.customSdlcTypes;
      projectConfig.customSdlcTypes = [];
      const reqKeep = projectConfig.customReqPresets;
      projectConfig.customReqPresets = {};
      this.raw = this._c(this.seed());
      this.raw.seen = this.NEW_DEFAULTS.sdlc.concat(this.NEW_DEFAULTS.req);
      projectConfig.customSdlcTypes = keep;
      projectConfig.customReqPresets = reqKeep;
      this.renderAdmin();
      persistChanges();
      showToast("🔄 SDLC 유형 라이브러리를 기본 유형으로 되돌렸습니다.");
    }, { ok: "기본값으로", kind: "warn" });
  },
  renderAdmin() {
    const card = (t, kind, idx) => {
      const ph = (t.phases || []).map((p, i) => `${i + 1}.<span data-i18n-skip>${escapeHtml(p.name)}</span>(${p.weight}%)`).join(" ➔ ");
      const sum = (t.phases || []).reduce((a, p) => a + (parseFloat(p.weight) || 0), 0);
      return `<div class="step-card pl-card">
        <div class="pl-card-head">
          <div><strong data-i18n-skip>${escapeHtml(t.name)}</strong> <code>${escapeHtml(t.code)}</code></div>
          <div class="u-flex u-gap-6">
            <button class="btn btn-secondary btn-sm" data-click="ProcessLib.openEdit" data-click-args="${UiEvents.args(kind, idx)}">✏️ 편집</button>
            ${ButtonStandard.del("ProcessLib.remove", UiEvents.args(kind, idx), { text: true })}
          </div>
        </div>
        <p data-i18n-skip>${escapeHtml(t.desc || "")}</p>
        <div class="pl-phases"><b>${I18N.tf("단계 {n}개", { n: (t.phases || []).length })}</b> (<span>가중치 합계</span> <span class="${Math.round(sum) === 100 ? "pl-sum-ok" : "pl-sum-bad"}">${sum}%</span>) — ${ph}</div>
      </div>`;
    };
    const lib = this.lib();
    const s = document.getElementById("plSdlcCards"), r = document.getElementById("plReqCards");
    if (s) s.innerHTML = lib.sdlc.map((t, i) => card(t, "sdlc", i)).join("");
    if (r) r.innerHTML = lib.req.map((t, i) => card(t, "req", i)).join("");
    const st = document.getElementById("plStatus");
    if (st) st.textContent = this.valid(this.raw) ? `SDLC ${lib.sdlc.length}개 · 개선과제 ${lib.req.length}개 (저장된 라이브러리)` : `SDLC ${lib.sdlc.length}개 · 개선과제 ${lib.req.length}개 (기본 유형 — 고치면 저장됩니다)`;
    const pane = document.querySelector('.master-subpane[data-subpane="process"]');
    if (pane) I18N.translateTree(pane);
  },
  goAdmin() {
    GShell.go("tab-config");
    SubTabs.show("config", "process");
  }
};
window.ProcessLib = ProcessLib;
var _editingSdlcMode = null;

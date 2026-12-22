// =============================================================================
// 🔀 스마트 병합 > 📋 자료 내려받기·올리기 — 목록표 + 공통 올리기 미리 보기 (MergeTable)
// -----------------------------------------------------------------------------
//  목록표: 자료마다 한 줄 (범위 · 건수 · 올리기 권한). 체크한 자료를 엑셀 / JSON 한 파일로 내려받음
//    - 서브시스템 단위: WBS · 요구사항 · 산출물 · VOC · 주간보고 · 회의록 (올리기 = 담당 서브시스템, 전체는 관리자 · PM · 담당이 ALL 인 리더)
//    - 프로젝트 단위 : 공지사항 · 소통 피드 · 프로젝트 기준정보 · 서브시스템 기준정보 · 작업자 (올리기 = 관리자 · PM)
//  올리기 미리 보기 (모든 올리기 공통 — 각 화면의 📤 엑셀 올리기 포함):
//    파일을 읽어 자료마다 [파일 행 · 반영할 행 · 제외할 행(범위 밖 · 권한 없음) · 반영 방법]을 보여 주고
//    [반영]을 누르면 복원 지점을 만든 뒤 반영, [취소]면 아무것도 바꾸지 않음
// =============================================================================
var MergeTable = {
  ITEMS: [
    { k: "wbs", unit: "sys", icon: "📋", label: "WBS 공정표", desc: "계층 공정 · 가중치 · 계획/실적 일정 · 진척률" },
    { k: "req", unit: "sys", icon: "📌", label: "요구사항(REQ)", desc: "초기 · 추가 요구사항, 유형 · 중요도 · 상태" },
    { k: "voc", unit: "sys", icon: "📣", label: "VOC", desc: "현업 요청 · 판정 · 목표일 · 처리상태 · 조치" },
    { k: "defects", unit: "sys", icon: "🐞", label: "테스트 결함", desc: "단위 · 통합 · UAT · 시운전 결함 · 6종 판정 · 처리상태" },
    { k: "weekly", unit: "sys", icon: "📝", label: "보고 (주간보고)", desc: "서브시스템 주간보고 (전체 범위면 종합 보고서 포함)" },
    { k: "meetings", unit: "sys", icon: "📅", label: "회의록 · Action Item", desc: "서브시스템 회의 (+ 종합 회의)" },
    { k: "config", unit: "prj", icon: "🗂️", label: "프로젝트 설정", desc: "기본정보 · 도메인 · SDLC · 공휴일 · ID 채번 · 보고서 양식" },
    { k: "subsystems", unit: "prj", icon: "🏢", label: "서브시스템 설정", desc: "도메인 · 코드/명 · SDLC 모델 · 가중치 · 담당" },
    { k: "users", unit: "prj", icon: "👥", label: "멤버(참여자)", desc: "멤버 ID · 이름 · 역할(PM/PL) · 복수 담당 서브시스템" }
  ],
  DATA_KEY: { wbs: "wbsData", req: "reqMasterData", deliverables: "deliverablesData", voc: "vocData", defects: "defectData", weekly: "weeklyReportsData", meetings: "meetingsData",
    notices: "noticesData", comms: "communicationsData", config: "projectConfig", subsystems: "subsystemsMeta", users: "projectUsers" },
  WORK: ["wbs", "req", "voc", "defects"],
  COLLAB: ["weekly", "meetings"],
  // 시트 이름으로 자료 찾기 (먼저 맞는 것)
  SHEET_RX: [
    ["config", /프로젝트\s*기준|기본\s*정보|config/i], ["subsystems", /서브시스템/], ["users", /작업자|사용자|멤버|인력|user/i],
    ["weekly", /주간\s*보고/], ["meetings", /회의/], ["notices", /공지/], ["comms", /소통/],
    ["wbs", /wbs|공정표/i], ["deliverables", /산출물/], ["req", /요구|req/i], ["defects", /결함|defect/i], ["voc", /voc|이슈/i]
  ],
  _plan: null,
  INFO_SHEET: "파일정보",

  item(k) { return this.ITEMS.find(i => i.k === k); },
  // [Workgroup] 체크아웃 중이면 올리기를 막음 (SimpleL 은 체크아웃이 없어 담당 서브시스템 배정으로 대신)
  _lockOn() { return typeof LockManager !== "undefined" && typeof LockManager.active === "function" && LockManager.active(); },
  // [SimpleL] 항목 표 없이 단위만 고름: "sys" = 고른 서브시스템의 작업 자료 전부 · "prj" = 프로젝트 전체 (모든 자료)
  _unit: "sys",
  _simple() { return !document.getElementById("mtBody"); },
  setUnit(u) { this._unit = u === "prj" ? "prj" : "sys"; this.render(); },
  scope() {
    if (this._simple() && this._unit === "prj") return "ALL";
    const el = document.getElementById("workDataSubsysSelect"); return el && el.value ? el.value : "ALL";
  },
  _sysOf(r) { return String((r && r.system) || "").trim(); },
  // scope: "A" 또는 "A,B" (여러 서브시스템 — 멤버 한 명이 여러 개 담당)
  _inSys(r, scope) { const s = this._sysOf(r), code = WBSEngine.getSubsystemCode(s); return SubsysList.parse(scope).some(x => s === x || code === x); },
  _scopeLabel(scope) { return !scope || scope === "ALL" ? "ALL" : SubsysList.label(scope); },
  // 다운로드 파일 이름 앞머리: 멤버ID_기준주차_ (PM 이 여러 파일을 모을 때 누구 · 어느 주 것인지 보이게)
  filePrefix() {
    const u = AuthManager.getCurrentUser() || {};
    const safe = v => String(v || "").replace(/[\\/:*?"<>|\s]+/g, "_");
    const wk = projectConfig.reportDate ? WeekFmt.label(projectConfig.reportDate) : "";
    return [safe(u.empNo), safe(wk)].filter(Boolean).map(x => x + "_").join("");
  },

  // 올리기 권한: { ok, why }
  canUpload(k, scope) {
    const it = this.item(k);
    if (!it) return { ok: false, why: "알 수 없는 자료" };
    if (it.unit === "prj") return SmartMergeCenter.isAdminOrPm() ? { ok: true } : { ok: false, why: "관리자 · PM 만" };
    if (!scope || scope === "ALL") return SmartMergeCenter.canBulkWork() ? { ok: true } : { ok: false, why: "전체 범위는 관리자 · PM · 총괄리더만 — 담당 서브시스템을 고르세요" };
    const list = SubsysList.parse(scope);
    const notMine = list.filter(x => !Permission.canWriteSubsystem(x));
    if (notMine.length) return { ok: false, why: `${notMine.join(", ")} 는 담당 서브시스템이 아님` };
    // [Workgroup] 다른 사람이 체크아웃한 서브시스템은 올릴 수 없음
    const held = this.WORK.includes(k) && this._lockOn() ? list.find(x => LockManager.byOther(x)) : null;
    if (held) return { ok: false, why: `${LockManager.who(LockManager.holder(held))} 님이 체크아웃(편집 중)` };
    return { ok: true };
  },

  // 지금 자료 (범위 적용)
  records(k, scope) {
    const it = this.item(k);
    if (this.COLLAB.includes(k)) return SmartMergeCenter._collabRecords(k, it.unit === "prj" ? "ALL" : scope);
    if (k === "config") return SmartMergeCenter.buildConfigRows();
    if (k === "subsystems") return subsystemsMeta || [];
    if (k === "users") return SmartMergeCenter._projectUserRows(false);
    const all = DataRegistry.get(this.DATA_KEY[k]) || [];
    return !scope || scope === "ALL" ? all : all.filter(r => this._inSys(r, scope));
  },
  count(k, scope) { return k === "config" ? 1 : this.records(k, scope).length; },

  // ---- 목록표 ----
  render() {
    const body = document.getElementById("mtBody");
    if (!body) return this._renderSimple();
    const scope = this.scope();
    const keep = {};
    body.querySelectorAll(".mt-chk").forEach(c => { keep[c.value] = c.checked; });
    const first = !Object.keys(keep).length;
    const scopeLbl = scope === "ALL" ? "전체 서브시스템" : this._scopeLabel(scope);
    const row = it => {
      const p = this.canUpload(it.k, scope);
      const checked = first ? it.unit === "sys" : keep[it.k];
      return `<tr>
        <td class="u-tc"><input type="checkbox" class="mt-chk" value="${it.k}" ${checked ? "checked" : ""}></td>
        <td><b>${it.icon} ${escapeHtml(it.label)}</b><div class="mt-desc">${escapeHtml(it.desc)}</div></td>
        <td>${it.unit === "sys" ? `<span class="status-badge-chip chip-progress">${escapeHtml(scopeLbl)}</span>` : `<span class="status-badge-chip chip-ready">프로젝트 전체</span>`}</td>
        <td class="u-tr"><b id="cntBadge_${it.k}">${it.k === "config" ? "-" : this.count(it.k, scope)}</b></td>
        <td>${p.ok ? `<span class="mt-ok">✅ 가능</span>` : `<span class="mt-lock" title="${escapeAttr(p.why)}">🔒 ${escapeHtml(p.why)}</span>`}</td>
      </tr>`;
    };
    const grp = (t, unit) => `<tr class="mt-group"><td colspan="5">${t}</td></tr>` + this.ITEMS.filter(i => i.unit === unit).map(row).join("");
    body.innerHTML = grp("🏢 서브시스템 단위 — 위에서 고른 범위만 다운로드하고 합칩니다", "sys") + grp("🗂️ 프로젝트 단위 — 범위와 관계없이 프로젝트 전체", "prj");
    const all = document.getElementById("mtAll");
    if (all) all.checked = this.selected().length === this.ITEMS.length;
    if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(body);
  },
  selected() {
    if (this._simple()) return this._unit === "prj" ? this.ITEMS.map(i => i.k) : this.GROUPS.work.slice();
    return [...document.querySelectorAll("#mtBody .mt-chk")].filter(c => c.checked).map(c => c.value);
  },
  // [SimpleL] 담기는 자료 한 줄 요약 (건수 · 올리기 권한)
  _renderSimple() {
    const box = document.getElementById("mtSummary");
    if (!box) return;
    const sel = document.getElementById("workDataSubsysSelect");
    if (sel) sel.disabled = this._unit === "prj";
    const scope = this.scope();
    const parts = this.selected().map(k => { const it = this.item(k); return `${it.label} ${k === "config" ? "" : this.count(k, scope)}`.trim(); });
    const no = this.selected().map(k => this.canUpload(k, scope)).find(x => !x.ok);
    box.innerHTML = `<b>${escapeHtml(this._unit === "prj" ? I18N.t("프로젝트 전체") : I18N.tf("서브시스템 {s}", { s: this._scopeLabel(scope) }))}</b> — ${escapeHtml(parts.join(" · "))}`
      + (no ? `<div class="mt-lock">🔒 ${escapeHtml(I18N.tf("업로드 제한: {w}", { w: no.why }))}</div>` : "");
  },
  toggleAll(checked) { document.querySelectorAll("#mtBody .mt-chk").forEach(c => { c.checked = !!checked; }); },
  selectUnit(unit) { document.querySelectorAll("#mtBody .mt-chk").forEach(c => { c.checked = this.item(c.value).unit === unit; }); },
  // 자료 묶음: 작업데이터 / 기준정보 · 공지 / 프로젝트 파일(전체)
  // 자료 묶음 단추 — ITEMS 에 있는 것만 (산출물 · 공지 · 게시판은 이 표에 없음)
  GROUPS: { work: ["wbs", "req", "voc", "defects", "weekly", "meetings"], base: ["config", "subsystems", "users"] },
  selectGroup(g) {
    const keys = this.GROUPS[g];
    document.querySelectorAll("#mtBody .mt-chk").forEach(c => { if (!c.disabled) c.checked = !keys || keys.indexOf(c.value) !== -1; });
    const all = document.getElementById("mtAll"); if (all) all.checked = !keys;
  },

  // ---- 내려받기 ----
  sheetFor(k, scope) {
    const it = this.item(k);
    if (this.COLLAB.includes(k)) return SmartMergeCenter._collabSheet(k, it.unit === "prj" ? "ALL" : scope);
    const schema = ExcelSync.TAB_SCHEMAS[k];
    if (!schema) return null;
    const nums = { wbs: ["level", "weight", "pProg", "aProg"], subsystems: ["weight"] }[k] || [];
    const recs = k === "users" ? SmartMergeCenter._projectUserRows(true) : this.records(k, scope);
    const rows = [{ cells: schema.map(c => c.label), styleId: 1, height: 25 }].concat(recs.map(r => ({
      cells: schema.map(c => {
        if (nums.includes(c.key)) { const n = parseFloat(r[c.key]); return isNaN(n) ? 0 : n; }
        return ExcelSync.formatExportCell(k, c.key, r[c.key]);
      }), styleId: 2, height: 20
    })));
    return { name: SmartMergeCenter.SHEET_NAMES[k] || k.toUpperCase(), colWidths: schema.map(c => c.width || 16), rows };
  },
  download(format) {
    const keys = this.selected();
    if (!keys.length) return showToast("⚠️ 다운로드할 자료를 1개 이상 체크하세요.");
    const scope = this.scope();
    const tag = keys.length === this.ITEMS.length ? "ALL" : keys.join("_").toUpperCase();
    if (format === "JSON") {
      const payload = { schemaVersion: `AX_PMYS_${APP_VERSION.version}_MERGE`, exportCategory: "MERGE_TABLE", projectId: ProjectContext.current,
        projectName: ProjectData.currentName(), targetScope: scope, selectedItems: keys, exportedAt: new Date().toISOString(),
        basedOn: projectConfig.packageStamp || "", exportedBy: (AuthManager.getCurrentUser() || {}).name || "", exportedByEmpNo: (AuthManager.getCurrentUser() || {}).empNo || "",
        weekLabel: projectConfig.reportDate ? WeekFmt.label(projectConfig.reportDate) : "" };
      const cred = typeof MemberCred !== "undefined" ? MemberCred.mine() : null;   // [Local] 내 PC 에서 바꾼 암호 → PM 쪽에 반영
      if (cred) payload.memberCredential = cred;
      keys.forEach(k => {
        if (k === "config") { payload.projectConfig = projectConfig; payload.standardDeliverablesMeta = standardDeliverablesMeta; }
        else if (k === "users") payload.projectUsers = SmartMergeCenter._projectUserRows(false);
        else payload[this.DATA_KEY[k]] = this.records(k, scope);
      });
      const name = this.filePrefix() + ExcelSync.stdName("자료", [SubsysList.parse(scope).join("+"), tag], "json");
      ExcelSync._triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" }), name);
      return showToast(`📥 [자료 ${keys.length}종 · ${this._scopeLabel(scope)}] JSON 다운로드: ${name}`);
    }
    const sheets = keys.map(k => this.sheetFor(k, scope)).filter(Boolean);
    // 파일 정보 시트: 어느 종합본을 받아 작업했는지 · 보낸 사람 (PM 이 올릴 때 이전 종합본이면 경고)
    sheets.push({ name: this.INFO_SHEET, colWidths: [18, 40], rows: [
      { cells: ["항목", "값"], styleId: 1, height: 22 },
      { cells: ["기준 프로젝트 파일", projectConfig.packageStamp || ""], styleId: 2, height: 20 },
      { cells: ["보낸 사람", (AuthManager.getCurrentUser() || {}).name || ""], styleId: 2, height: 20 },
      { cells: ["범위", scope === "ALL" ? "전체" : scope], styleId: 2, height: 20 },
      { cells: ["보낸 멤버 ID", (AuthManager.getCurrentUser() || {}).empNo || ""], styleId: 2, height: 20 },
      { cells: ["프로젝트", ProjectData.currentName()], styleId: 2, height: 20 },
      { cells: ["다운로드한 시각", DayUtil.stamp()], styleId: 2, height: 20 }] });
    const name = this.filePrefix() + ExcelSync.stdName("자료", [SubsysList.parse(scope).join("+"), tag], "xlsx");
    ExcelSync._triggerDownload(ExcelSync._buildXlsxBlob(sheets), name);
    showToast(`📥 [자료 ${keys.length}종 · ${this._scopeLabel(scope)}] 엑셀 다운로드: ${name}`);
  },

  // ---- 올리기 ----
  pick() { UiH.clickEl("mtUpInput"); },
  // 파일 하나 = 미리 보기, 여러 개 = 멤버 자료 한꺼번에 합치기 (MergeBatch — 파일마다 그 파일의 범위로)
  async upload(e) {
    const files = e && e.target && e.target.files ? [...e.target.files] : [];
    if (e && e.target) e.target.value = "";
    if (!files.length) return;
    if (files.length > 1) return MergeBatch.open(files);
    await this.previewFile(files[0], { scope: this.scope(), checked: this.selected(), title: "📋 자료 업로드" });
  },

  // 파일 읽기 → { json } 또는 { sheets }
  async parseFile(file) {
    if (/\.json$/i.test(file.name)) {
      let d = JSON.parse(await file.text());
      if (d && Array.isArray(d.items) && d.items[0] && d.items[0].data) d = d.items[0].data;     // 프로젝트 백업 (JSON)
      else if (d && d.data && typeof d.data === "object" && !Array.isArray(d.data)) d = Object.assign({}, d.data, d.projectUsers ? { projectUsers: d.projectUsers } : {});
      return { json: d };
    }
    const all = await ExcelSync._parseUploadedFile(file);
    // 파일 정보 시트 (기준 종합본 · 보낸 사람) 는 자료로 읽지 않고 따로
    const info = all.find(sh => String(sh.name || "").replace(/^\d+_/, "") === this.INFO_SHEET);
    const meta = {};
    if (info) (info.rows || []).forEach(r => {
      const k = String((r && r[0]) || "").trim(), v = String((r && r[1]) || "").trim();
      if (k === "기준 종합본" || k === "기준 프로젝트 파일") meta.basedOn = v;
      else if (k === "보낸 사람") meta.exportedBy = v;
      else if (k === "범위") meta.targetScope = v === "전체" ? "ALL" : v;
      else if (k === "보낸 멤버 ID") meta.exportedByEmpNo = v;
    });
    return { sheets: all.filter(sh => sh !== info), meta };
  },

  // 시트마다 어떤 자료인지 (이름 → 머리줄)
  _sheetKey(sh) {
    const name = String(sh.name || "").replace(/^\d+_/, "");
    const hit = this.SHEET_RX.find(([, rx]) => rx.test(name));
    if (hit) return hit[0];
    const rows = (sh.rows || []).slice(0, 12);
    for (const cells of rows) {
      const m = ExcelSync._matchHeaderToSchema(cells || []);
      if (m) return m.tabKey;
      for (const k of ["users", "config"]) if (ExcelSync._matchHeaderToSchema(cells || [], k)) return k;
      for (const k of this.COLLAB) if ((cells || []).map(c => String(c || "").trim()).includes(SmartMergeCenter.COLLAB_DEFS[k].cols[0][1])) return k;
    }
    return null;
  },

  // 파일에서 자료 k 의 행 (없으면 null). onlyKey: 한 가지 자료만 올리는 화면 — 알 수 없는 시트도 그 자료로 봄
  extract(parsed, k, onlyKey) {
    if (parsed.json) {
      const d = parsed.json;
      if (k === "config") return d.projectConfig && typeof d.projectConfig === "object" ? [Object.assign({}, d.projectConfig, Array.isArray(d.standardDeliverablesMeta) ? { __std: d.standardDeliverablesMeta } : {})] : null;
      if (Array.isArray(d)) return onlyKey ? d : null;
      return Array.isArray(d[this.DATA_KEY[k]]) ? d[this.DATA_KEY[k]] : null;
    }
    const mine = parsed.sheets.filter(sh => { const sk = this._sheetKey(sh); return sk === k || (!sk && onlyKey); });
    if (!mine.length) return null;
    if (this.COLLAB.includes(k)) return SmartMergeCenter._collabRecordsFromSheets(k, mine);
    if (["config", "subsystems", "users"].includes(k)) return SmartMergeCenter._extractMasterSheetRows(mine, k);
    return SmartMergeCenter._extractRowsFromSheets(mine, k);
  },

  // 자료 한 가지의 반영 계획
  _planOne(k, rows, scope) {
    const it = this.item(k);
    const sc = it.unit === "prj" ? "ALL" : scope;
    const perm = this.canUpload(k, scope);
    const fileRows = rows.length;
    let apply = rows, why = "", how = "";
    if (it.unit === "sys" && sc !== "ALL") {
      if (this.WORK.includes(k)) apply = rows.filter(r => this._inSys(r, sc));
      else apply = rows.filter(r => SmartMergeCenter.COLLAB_DEFS[k].inScope(r, sc));
      if (apply.length < fileRows) why = `${this._scopeLabel(sc)} 범위 밖 ${fileRows - apply.length}행`;
    }
    // [Workgroup] 전체 범위: 다른 사람이 체크아웃한 서브시스템 행은 빼고, 나머지는 서브시스템별로 바꿈
    let lockedOut = [];
    if (this.WORK.includes(k) && sc === "ALL" && this._lockOn()) {
      lockedOut = [...new Set(apply.map(r => this._sysOf(r)))].filter(x => LockManager.byOther(x));
      if (lockedOut.length) {
        const before = apply.length;
        apply = apply.filter(r => !lockedOut.includes(this._sysOf(r)));
        why = `🔒 ${lockedOut.join(", ")} 체크아웃 중 ${before - apply.length}행`;
      }
    }
    const cur = this.count(k, sc);
    if (this.WORK.includes(k)) how = sc === "ALL" ? (lockedOut.length ? `서브시스템별 바꾸기 (${lockedOut.join(", ")} 제외)` : `전체 바꾸기 (지금 ${cur}건 → ${apply.length}건)`) : `${this._scopeLabel(sc)} 자료 바꾸기 (지금 ${cur}건 → ${apply.length}건, 다른 서브시스템은 그대로)`;
    else if (this.COLLAB.includes(k)) how = "같은 행은 고치고 새 행은 추가";
    // 바뀌는 행 수 (같은 행 = _uid, 없으면 ID) — 전체 바꾸기는 삭제도, 고치고 추가하는 자료는 추가 · 수정만
    if ((this.WORK.includes(k) || this.COLLAB.includes(k)) && apply.length) {
      const d = DataCheck.diff(this.records(k, sc), apply);
      how += " — " + I18N.tf("추가 {a} · 수정 {c}", { a: d.add, c: d.change }) + (this.WORK.includes(k) ? " · " + I18N.tf("삭제 {d}", { d: d.del }) : "");
    }
    else if (k === "config") how = "프로젝트 설정을 파일 내용으로 바꾸기";
    else if (k === "subsystems") how = `서브시스템 목록 바꾸기 (지금 ${cur}개 → ${apply.length}개)`;
    else if (k === "users") how = "이 프로젝트의 역할 · 담당 · 부서를 추가 · 갱신 (목록에 없는 멤버는 그대로)";
    if (!perm.ok) { why = `🔒 ${perm.why}`; apply = []; }
    return { k, label: `${it.icon} ${it.label}`, scope: sc, fileRows, rows: apply, ignored: fileRows - apply.length, why, how, ok: perm.ok && apply.length > 0, lockedOut };
  },

  // 공통 미리 보기: opts = { scope, keys(이 자료만), checked(처음 체크할 자료), title, onDone }
  //  범위(서브시스템)는 창 안에서도 바꿀 수 있음 — 멤버가 보낸 파일이면 그 파일의 범위를 먼저 고름
  async previewFile(file, opts = {}) {
    let parsed;
    try { parsed = await this.parseFile(file); }
    catch (err) { return showToast(`⚠️ 파일을 읽지 못했습니다: ${err.message}`); }
    const keys = opts.keys || this.ITEMS.map(i => i.k);
    const src = parsed.json || parsed.meta || {};
    const subs = getAllSubsystemNames();
    const fileScope = src.targetScope && !SubsysList.isAll(src.targetScope) && SubsysList.parse(src.targetScope).every(x => subs.includes(x)) ? SubsysList.join(SubsysList.parse(src.targetScope)) : "";
    let scope = opts.scope || "ALL";
    if (scope === "ALL" && fileScope) scope = fileScope;
    this._src = { file, parsed, keys, opts, src, fileScope };
    if (!this._renderPlan(scope)) return;
    const m = document.getElementById("mergePreviewModal");
    I18N.translateTree(m);
    m.style.display = "flex";
  },
  // 고른 범위로 반영 계획을 다시 만들어 창을 그림 (처음 열 때 · 범위를 바꿀 때)
  _renderPlan(scope) {
    const { file, parsed, keys, opts, src, fileScope } = this._src;
    const only = keys.length === 1 ? keys[0] : null;
    const plan = [];
    keys.forEach(k => {
      let rows = null;
      try { rows = this.extract(parsed, k, only); } catch (err) { rows = null; }
      if (rows && rows.length) plan.push(this._planOne(k, rows, scope));
    });
    if (!plan.length) { showToast(`⚠️ [${file.name}] 에서 올릴 자료를 찾지 못했습니다. 이 화면에서 다운로드한 양식(엑셀 / JSON)을 쓰세요.`); return false; }
    this._plan = { file: file.name, scope, items: plan, json: !!parsed.json, onDone: opts.onDone, cred: src.memberCredential || null, src };
    // [Local] 오래된 프로젝트 파일을 받아 작업한 파일이면 알림 (그 사이 다른 사람 자료가 바뀌었을 수 있음)
    const based = src.basedOn, cur = projectConfig.packageStamp;
    const stale = based && cur && based < cur ? `⚠️ 이 파일은 이전 프로젝트 파일(${based})을 받아 작업한 것입니다. 지금 프로젝트 파일은 ${cur} 입니다 — 반영할 행을 꼭 확인하세요. ` : "";
    const who = src.exportedBy ? `보낸 사람: ${src.exportedBy} · ` : "";
    const checked = opts.checked && opts.checked.length ? opts.checked : keys;
    const hasSys = plan.some(p => this.item(p.k).unit === "sys");
    document.getElementById("mpTitle").textContent = `${opts.title || "📤 업로드"} — 미리 보기`;
    document.getElementById("mpFile").innerHTML = `<span>${escapeHtml(file.name)}</span>${fileScope ? ` · <span>${escapeHtml(I18N.tf("파일 범위: {s}", { s: this._scopeLabel(fileScope) }))}</span>` : ""}`;
    const sel = /** @type {HTMLSelectElement} */ (document.getElementById("mpScope"));
    const multi = [fileScope, scope].filter(x => x && x.includes(","));
    sel.innerHTML = [`<option value="ALL">${escapeHtml(I18N.t("전체 서브시스템"))}</option>`].concat([...new Set(multi)].map(x => `<option value="${escapeAttr(x)}">${escapeHtml(this._scopeLabel(x))}</option>`), getAllSubsystemNames().map(x => `<option value="${escapeAttr(x)}">${escapeHtml(x)}</option>`)).join("");
    sel.value = scope;
    sel.disabled = !hasSys;
    document.getElementById("mpBody").innerHTML = plan.map((p, i) => `<tr class="${p.ok ? "" : "mp-off"}">
        <td class="u-tc"><input type="checkbox" class="mp-chk" data-i="${i}" data-change="MergeTable.renderImpact" ${p.ok && checked.includes(p.k) ? "checked" : ""} ${p.ok ? "" : "disabled"}></td>
        <td><b>${escapeHtml(p.label)}</b></td>
        <td class="u-tr">${p.fileRows}</td>
        <td class="u-tr"><b class="mp-apply">${p.rows.length}</b></td>
        <td class="u-tr">${p.ignored ? `<span class="mp-ign" title="${escapeAttr(p.why)}">${p.ignored}</span>` : "0"}${p.why ? `<div class="mt-desc">${escapeHtml(p.why)}</div>` : ""}</td>
        <td class="mt-desc">${escapeHtml(p.how)}</td>
      </tr>`).join("");
    const auto = typeof BackupHistoryManager !== "undefined" && BackupHistoryManager.autoDownload && BackupHistoryManager.autoDownload();
    document.getElementById("mpNote").textContent = `${stale}${who}[반영]을 누르면 지금 상태를 스냅샷으로 먼저 남깁니다${auto ? " (백업 JSON 파일도 다운로드음)" : ""}. 체크한 자료만 반영합니다.`;
    this.renderImpact();
    I18N.translateTree(document.getElementById("mergePreviewModal"));
    return true;
  },
  changeScope(v) { if (this._src) this._renderPlan(v || "ALL"); },
  // 바뀌는 자료 강조: 체크한 자료 중 서브시스템 단위 업무 자료가 어느 범위에서 몇 건 → 몇 건으로 바뀌는지
  renderImpact() {
    const box = document.getElementById("mpImpact");
    const plan = this._plan;
    if (!box || !plan) return;
    const picks = [...document.querySelectorAll("#mpBody .mp-chk")].filter(c => c.checked && !c.disabled).map(c => plan.items[+c.dataset.i]);
    const work = picks.filter(p => this.WORK.includes(p.k));
    const others = picks.filter(p => !this.WORK.includes(p.k)).map(p => p.label);
    const all = plan.scope === "ALL";
    box.hidden = !picks.length;
    box.classList.toggle("all", all);
    const partial = work.some(p => p.lockedOut && p.lockedOut.length);   // [Workgroup] 체크아웃된 곳을 빼면 파일에 있는 서브시스템만 바꿈
    const head = all && partial
      ? I18N.t("⚠️ 파일에 있는 서브시스템의 자료가 파일 내용으로 바뀝니다 (체크아웃 중인 서브시스템은 그대로)")
      : all
      ? I18N.t("⚠️ 전체 서브시스템의 자료가 파일 내용으로 바뀝니다 — 파일에 없는 서브시스템 자료는 지워집니다")
      : I18N.tf("⚠️ [{s}] 서브시스템 자료가 파일 내용으로 바뀝니다 (다른 서브시스템은 그대로)", { s: this._scopeLabel(plan.scope) });
    const line = p => `<li><span>${escapeHtml(p.label)}</span> <b>${escapeHtml(I18N.tf("{a}건 → {b}건", { a: this.count(p.k, p.scope), b: p.rows.length }))}</b></li>`;
    box.innerHTML = `<div class="mp-impact-head">${escapeHtml(head)}</div>`
      + (work.length ? `<ul>${work.map(line).join("")}</ul>` : "")
      + (others.length ? `<div class="mp-impact-sub">${escapeHtml(I18N.tf("함께 반영: {list}", { list: others.join(", ") }))}</div>` : "");
  },
  close() {
    const m = document.getElementById("mergePreviewModal");
    if (m) m.style.display = "none";
    this._plan = null;
    this._src = null;
  },

  confirm() {
    const plan = this._plan;
    if (!plan) return;
    const picks = [...document.querySelectorAll("#mpBody .mp-chk")].filter(c => c.checked && !c.disabled).map(c => plan.items[+c.dataset.i]);
    if (!picks.length) return showToast("⚠️ 반영할 자료를 1개 이상 체크하세요.");
    this.close();
    this._applyWithCheckout(plan, picks);
  },
  // [Workgroup] 반영할 서브시스템 중 아직 체크아웃하지 않은 곳은 먼저 체크아웃 (다른 사람이 잡은 곳은 미리 보기에서 이미 제외)
  async _applyWithCheckout(plan, picks) {
    if (this._lockOn()) {
      const touched = new Set();
      picks.filter(p => this.WORK.includes(p.k)).forEach(p => {
        if (p.scope !== "ALL") SubsysList.parse(p.scope).forEach(x => touched.add(x)); else p.rows.forEach(r => touched.add(this._sysOf(r)));
      });
      const need = [...touched].filter(x => x && !LockManager.mine(x) && !LockManager.byOther(x));
      if (need.length && !(await LockManager.checkout(need, { reload: false, quiet: true, snapshot: false }))) {
        return showToast("⛔ 체크아웃하지 못한 서브시스템이 있어 반영하지 않았습니다. [🔐 체크아웃 현황]을 확인하세요.");
      }
      if (need.length) showToast(`📝 ${need.join(", ")} 체크아웃했습니다. 반영 뒤 [💾 저장] 또는 [✅ 체크인]하세요.`);
    }
    try {
      const backup = BackupHistoryManager.createBackupSnapshot(`자료업로드(${picks.map(p => p.k).join("+")}:${plan.scope})`, plan.scope, true);
      const done = this.apply(picks, plan.json);
      const pw = plan.cred && typeof MemberCred !== "undefined" ? MemberCred.apply(plan.cred, plan.src) : "";
      if (pw) done.push(pw);
      if (typeof plan.onDone === "function") plan.onDone(done);
      showToast(`✅ [업로드 반영 완료] ${done.join(", ")} · 스냅샷: ${backup}`);
      if (typeof AuditLogPane !== "undefined") AuditLogPane.event("MERGE", `${plan.scope} · ${done.join(", ")}`, `스냅샷 ${backup}`);
    } catch (err) {
      showToast("⚠️ 업로드 반영 오류: " + err.message);
    }
  },

  // 반영 (기준정보 → 서브시스템 → 작업자 → 업무 → 협업 순서)
  apply(picks, isJson) {
    const done = [];
    const by = k => picks.find(p => p.k === k);
    const cfg = by("config");
    if (cfg) {
      if (isJson) {
        const c = Object.assign({}, cfg.rows[0]);
        if (Array.isArray(c.__std)) standardDeliverablesMeta = c.__std;
        delete c.__std;
        delete c.uiTheme;
        projectConfig = Object.assign({}, projectConfig, Baseline.keepConfig(projectConfig, c));
      } else SmartMergeCenter.applyConfigRows(cfg.rows);
      done.push("프로젝트 설정");
    }
    const subs = by("subsystems");
    if (subs) {
      subsystemsMeta = subs.rows;
      normalizeAndDeduplicateSubsystems();
      if (typeof NoticeCommManager !== "undefined" && NoticeCommManager.cleanObsoleteChannelData) NoticeCommManager.cleanObsoleteChannelData();
      done.push(`서브시스템 ${subsystemsMeta.length}개`);
    }
    const users = by("users");
    if (users) { SmartMergeCenter._mergeUsersList(users.rows); done.push(`멤버 ${users.rows.length}명`); }
    this.WORK.forEach(k => {
      const p = by(k);
      if (!p) return;
      const keys = k === "deliverables" && typeof AttachManager !== "undefined" ? AttachManager.rememberKeys() : null;
      if (p.scope === "ALL" && p.lockedOut && p.lockedOut.length) {
        // 잠긴 서브시스템은 그대로 두고, 파일에 있는 서브시스템만 바꿈
        [...new Set(p.rows.map(r => this._sysOf(r)))].forEach(x => SmartMergeCenter._mergeWorkArrayData(k, p.rows.filter(r => this._sysOf(r) === x), x));
      } else if (p.scope !== "ALL" && p.scope.includes(",")) {
        // 여러 서브시스템 담당 멤버의 파일: 서브시스템마다 바꿈 (파일에 행이 없는 서브시스템은 그대로 둠 — 지우지 않음)
        SubsysList.parse(p.scope).forEach(x => { const rows = p.rows.filter(r => this._inSys(r, x)); if (rows.length) SmartMergeCenter._mergeWorkArrayData(k, rows, x); });
      } else SmartMergeCenter._mergeWorkArrayData(k, p.rows, p.scope);
      if (keys) AttachManager.reapplyKeys(keys);  // 첨부파일 연결 유지
      done.push(`${this.item(k).label} ${p.rows.length}건`);
    });
    this.COLLAB.forEach(k => {
      const p = by(k);
      if (!p) return;
      const r = SmartMergeCenter._upsertCollab(k, p.rows, p.scope);
      if (r) done.push(r);
    });
    ExcelSync._ensureWbsAndSubsystemsIntegrity();
    if (typeof syncSubsystemWeights === "function") syncSubsystemWeights();
    if (cfg) SmartMergeCenter.syncConfigInputs();
    rebuildAll(true);
    if (typeof NoticeCommManager !== "undefined") NoticeCommManager.renderAll();
    if (by("meetings") && typeof MeetingManager !== "undefined") MeetingManager.onDataReloaded();
    if (by("weekly") && typeof WeeklyReportManager !== "undefined") WeeklyReportManager.onDataReloaded();
    if (typeof SmartMergeCenter !== "undefined") SmartMergeCenter.refreshMergeUiPermissions();
    return done;
  }
};
window.MergeTable = MergeTable;
// 산출물 화면이 있는 판(Workgroup)은 산출물도 서브시스템 자료로 주고받음 (SimpleL 에는 산출물이 없음) — 모든 화면 코드를 읽은 뒤 한 번
document.addEventListener("DOMContentLoaded", () => {
  if (!document.getElementById("tab-deliverables") || MergeTable.item("deliverables")) return;
  MergeTable.ITEMS.splice(MergeTable.ITEMS.findIndex(i => i.k === "req") + 1, 0, { k: "deliverables", unit: "sys", icon: "📑", label: "산출물", desc: "차수별 산출물 계획/실적 · 검수 상태" });
  MergeTable.WORK.push("deliverables");
  MergeTable.GROUPS.work.splice(2, 0, "deliverables");
});

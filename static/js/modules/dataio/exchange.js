// =============================================================================
// [SimpleL] 팀과 주고받기 (Exchange) — [📤 보낼 파일 만들기] · [📥 받은 파일 반영] 두 단추
// -----------------------------------------------------------------------------
//  모두(PM · PL · 멤버) 같은 이름의 마스터 파일을 자기 폴더에 둠 (SaveFolder). 주고받는 것은 늘 마스터 사본 (투입 인력만 뺌 — PM · PMO 만 보는 자료라 PL · 멤버에게 가지 않게)
//   - 보낼 파일: <마스터 이름>_<아이디>_<YYYYMMDD>.json — 보낸 사람 · 역할 · 담당 서브시스템을 파일 안(exchange)에 적음
//       암호: 보낸 사람 본인 암호 해시(memberCredential — 위로 갈 때 쓰임) + 초기화 표시(pwdResets — 아래로 갈 때 쓰임, 해시 없음)
//   - 받은 파일 반영: 내 마스터에 현행화 (받은 파일로 바꾸지 않음). 고른 서브시스템만
//       미리 체크: 보낸 사람이 위(PM→PL · PL→멤버)면 「내 담당 빼고 전부 + 프로젝트 설정」, 아래면 「보낸 사람 담당」만
//       행 규칙: 받은 파일에만 있는 행 = 추가 · 다른 행 = 받은 쪽(내 행의 수정 시각 _upd 가 더 새로우면 내 것 유지) ·
//               내 쪽에만 있는 행 = 「삭제 후보」(체크해야 지움). 적용 직전 복원 지점
//  같은 행 = 바뀌지 않는 키 _uid (한쪽에 없으면 ID — RowMerge.find)
// =============================================================================
var Exchange = {
  RANK: { SYS_ADMIN: 3, PM: 3, PMO: 3, LEAD: 2, MEMBER: 1 },
  // 서브시스템마다 나뉘는 자료 (행의 서브시스템 칸)
  SYS_KEYS: { actualsData: "system", historyData: "system", wbsData: "system", reqMasterData: "system", deliverablesData: "system", vocData: "system", defectData: "system", patchData: "system", dependencyData: "system", riskData: "system", meetingsData: "system", weeklyReportsData: "scopeValue" },
  LABELS: { actualsData: "주별 실적", historyData: "변경 이력", wbsData: "WBS", reqMasterData: "요구사항", deliverablesData: "산출물", vocData: "VOC", defectData: "테스트 결함", patchData: "패치", dependencyData: "외부 의존", riskData: "리스크 · 이슈", meetingsData: "회의", weeklyReportsData: "주간보고", noticesData: "공지", communicationsData: "소통", projectUsers: "멤버" },
  _ctx: null,

  _rank(role) { return this.RANK[AuthManager.normalizeRole(role)] || 1; },
  _rowKey(r) { return String((r && (r._uid || r.id)) || ""); },
  // 같은 행인가: 사람이 고친 칸만 봄 — "_" 로 시작하는 칸(고유 키 · 수정 시각 · 계산 값 _sumWeight …)과 계산 값(volatile)은 뺌
  //  (서버 역할의 최종 수정 표시 ServerRules.stamp 와 같은 기준 — 다르면 수정 시각이 같아도 「받을 행」으로 보였음)
  _canon(k, r) {
    if (!r || typeof r !== "object") return JSON.stringify(r);
    const vol = (DataRegistry.DEFS[k] || {}).volatile || [], o = {};
    Object.keys(r).sort().forEach(f => { if (f[0] !== "_" && vol.indexOf(f) === -1) o[f] = r[f]; });
    return JSON.stringify(o);
  },
  // 서브시스템에 속한 행인지 (주간보고는 서브시스템 보고만, 회의는 서브시스템 회의만 — 종합 · ALL 은 프로젝트 설정 묶음)
  _sysOf(k, r) {
    if (!r) return "";
    if (k === "weeklyReportsData") return r.scope === "SYS" ? String(r.scopeValue || "") : "";
    const s = String(r[this.SYS_KEYS[k]] || "");
    return SubsysList.isAll(s) ? "" : s;
  },

  // ---- 보낼 파일 ----
  // 보낼 파일 이름: <약칭>_<아이디>_<날짜>.json (약칭이 없으면 원본 파일 이름 앞부분)
  fileName(empNo) {
    const safe = v => String(v || "").replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_");
    const base = ProjectCode.cur() ? safe(ProjectCode.cur()) : SaveFolder.fileName().replace(/\.json$/i, "");
    const who = typeof ReportView !== "undefined" && ReportView.active ? "보고용수정" : empNo;   // 보고용 HTML 에서 고친 것
    return `${base}_${safe(who)}_${DayUtil.today().replace(/-/g, "")}.json`;
  },
  payload() {
    const u = AuthManager.getCurrentUser() || {};
    const p = SaveFolder.payload();
    if (p.iostarHead) p.iostarHead.exchange = true;   // 받은 파일은 작업 폴더의 프로젝트 목록에 넣지 않음 (머리만 읽어 앎)
    p.exchange = {
      kind: "IOSTAR_EXCHANGE_v1", by: u.empNo || "", byName: u.name || "", role: Permission.role(),
      own: Permission.canEditAllSubsystems() ? "ALL" : Permission.ownSubsystem(), at: DayUtil.stamp()
    };
    // 보고용 HTML 에서 고친 것: 원본에서 PM 이 보낸 것처럼 전체 범위 · 프로젝트 설정까지 미리 체크, 암호 정보는 넣지 않음
    if (typeof ReportView !== "undefined" && ReportView.active) { p.exchange.report = true; return p; }
    delete p.data.staffingData;
    const cred = MemberCred.mine();
    if (cred) p.memberCredential = cred;
    p.pwdResets = (projectUsers || []).filter(x => x && x.pwdReset && x.pwdAt && !ProjectContext.isAdminUser(x)).map(x => ({ empNo: x.empNo, at: x.pwdAt }));
    return p;
  },
  async send() {
    GShell.closeMenus();
    if (SyncManager.isDirty()) {
      const c = await SyncUI.ask(I18N.t("📤 보낼 파일 만들기"), I18N.tf("저장하지 않은 변경 {n}건이 있습니다. 보낼 파일에는 저장한 자료가 들어갑니다.", { n: SyncManager.dirtyCount() }), [
        { id: "save", label: I18N.t("💾 저장하고 만들기"), cls: "btn-primary" },
        { id: "cancel", label: I18N.t("취소"), cls: "btn-secondary" }
      ]);
      if (c !== "save") return;
      const r = await SyncManager.save(null, { notify: true });
      if (!r.ok && !r.nothing) return;
    }
    const u = AuthManager.getCurrentUser() || {};
    const name = this.fileName(u.empNo);
    ExcelSync._triggerDownload(new Blob([JSON.stringify(this.payload(), null, 2)], { type: "application/json;charset=utf-8" }), name);
    showToast(I18N.tf("📤 {n} 을 만들었습니다 — 메일 · 메신저로 보내세요.", { n: name }));
  },

  // ---- 받은 파일 반영 ----
  pick() {
    if (WeekView.closed()) return;
    GShell.closeMenus();
    const inp = document.getElementById("xchInput");
    if (inp) { inp.value = ""; inp.click(); }
  },
  async onFile(e) {
    const file = e && e.target && e.target.files ? e.target.files[0] : null;
    if (e && e.target) e.target.value = "";
    if (file) await this.open(file);
  },
  async open(file) {
    let json;
    try { json = JSON.parse(await file.text()); } catch (err) { return showToast(I18N.tf("⚠️ 파일을 읽지 못했습니다: {m}", { m: err.message }), "error"); }
    const data = ProjectData._pick(json);
    if (!data) return showToast(I18N.t("⚠️ IOSTAR-PM 프로젝트 파일이 아닙니다."), "warning");
    const x = json.exchange || {};
    const sender = (projectUsers || []).find(u => String(u.empNo).toLowerCase() === String(x.by || json.exportedBy || "").toLowerCase());
    const senderRole = x.role || (sender ? (ProjectContext.member(sender, ProjectContext.current) || {}).role || sender.role : "PM");
    const down = !!x.report || this._rank(senderRole) > this._rank(Permission.role());
    const subs = [...new Set((data.subsystemsMeta || []).concat(subsystemsMeta || []).map(s => String(s.name || "")).filter(Boolean))];
    const mineAll = Permission.canEditAllSubsystems(), own = Permission.ownSubsystems();
    const from = String(x.own || "ALL");
    const checked = s => down ? (mineAll ? true : !own.includes(s)) : (SubsysList.isAll(from) || SubsysList.has(from, s));
    this._ctx = { file: file.name, json, data, x, down, subs, picks: new Set(subs.filter(checked)), settings: down, dels: new Set() };
    this.render();
    document.getElementById("xchModal").style.display = "flex";
  },
  close() { const m = document.getElementById("xchModal"); if (m) m.style.display = "none"; this._ctx = null; },

  togglePick(s, on) { if (!this._ctx) return; if (on) this._ctx.picks.add(s); else this._ctx.picks.delete(s); this.render(); },
  toggleSettings(on) { if (!this._ctx) return; this._ctx.settings = !!on; this.render(); },
  toggleDel(id, on) { if (!this._ctx) return; if (on) this._ctx.dels.add(id); else this._ctx.dels.delete(id); },

  // 받을 행인가: 고른 서브시스템의 행 + 「프로젝트 설정」을 골랐으면 서브시스템에 속하지 않는 행(종합 주간보고 · 전체 회의 · 공지 …)
  _inPick(k, row) { const s = this._sysOf(k, row); return s ? this._ctx.picks.has(s) : this._ctx.settings; },
  _when(r) { return DayUtil.norm(r._upd || r.updatedAt || r.savedAt || ""); },
  // 자료마다 { rows(적용 뒤), add, upd, keep, dels:[{ id, k, label }] }
  plan() {
    const c = this._ctx, out = {};
    Object.keys(this.LABELS).filter(k => k !== "projectUsers").forEach(k => {
      const mine = DataRegistry.get(k) || [], inPick = row => this._inPick(k, row), myRows = mine.filter(inPick);
      const r = { add: 0, upd: 0, keep: 0, dels: [] }, block = [], seen = new Map();   // seen: 내 행 → 묶음에 들어간 행
      if (c.data[k] === undefined) { out[k] = Object.assign(r, { rows: mine }); return; }   // 파일에 없는 자료는 건드리지 않음
      if (k === "historyData") {   // 이력은 쌓기만 하는 기록 — 내 것에 없는 줄만 더함 (지울 것을 묻지 않음)
        const more = ChangeHistory.missing(mine, c.data[k].filter(inPick));
        out[k] = Object.assign(r, { add: more.length, rows: mine.concat(DataRegistry.clone(more)) });
        return;
      }
      if (k === "actualsData") {   // 주별 실적: 같은 주는 Task 마다 합침
        const theirs = c.data[k].filter(inPick), rows = WeekActual.union(mine, DataRegistry.clone(theirs));
        out[k] = Object.assign(r, { add: rows.length - mine.length, upd: rows.filter((x, i) => i < mine.length && !RowMerge.same(x, mine[i])).length, rows });
        return;
      }
      const ix = RowMerge.index(myRows);   // 같은 행 = _uid, 한쪽에 없으면 ID (두 PC 자동 합치기와 같은 기준)
      (c.data[k] || []).filter(inPick).forEach(f => {
        const m = RowMerge.find(ix, f);
        if (!m || seen.has(m)) { r.add++; block.push(RowMerge.freshId(k, ix, DataRegistry.clone(f))); return; }
        let row = m;
        if (this._canon(k, f) !== this._canon(k, m)) {
          if (this._when(m) > this._when(f)) r.keep++;
          else { r.upd++; row = DataRegistry.clone(f); }
        }
        seen.set(m, row);
        block.push(row);
      });
      // 내 쪽에만 있는 행: 「삭제 후보」 — 지우기로 고르지 않으면 내 순서의 바로 앞 행 뒤에 남김
      let prev = null;
      myRows.forEach(m => {
        if (seen.has(m)) { prev = seen.get(m); return; }
        const delId = `${k}::${this._rowKey(m)}`;
        r.dels.push({ id: delId, k, label: `${I18N.t(this.LABELS[k])} · ${this._sysOf(k, m) || I18N.t("전체")} · ${m.id || ""} ${m.name || m.title || m.reqName || m.weekLabel || ""}`.trim() });
        if (c.dels.has(delId)) return;
        block.splice(prev ? block.indexOf(prev) + 1 : 0, 0, m);
        prev = m;
      });
      // 고른 서브시스템의 행은 내 배열의 그 자리(처음 나온 곳)에 묶음으로, 나머지는 그대로
      const rows = [];
      let placed = false;
      mine.forEach(m => {
        if (!inPick(m)) { rows.push(m); return; }
        if (!placed) { rows.push(...block); placed = true; }
      });
      if (!placed) rows.push(...block);
      r.rows = rows;
      out[k] = r;
    });
    out.projectUsers = { add: 0, upd: 0, keep: 0, dels: this._goneMembers().map(u => ({ id: `projectUsers::${u.empNo}`, k: "projectUsers", label: `${I18N.t("멤버")} · ${u.name || ""}(${u.empNo})` })) };
    return out;
  },
  // 받은 파일의 멤버 목록에 없는 내 쪽 멤버 (지우기로 고른 사람만 이 프로젝트에서 뺌 — 나 · 관리자 제외)
  _goneMembers() {
    const c = this._ctx, low = v => String(v || "").toLowerCase(), users = Array.isArray(c.json.users) ? c.json.users : [];
    if (!c.settings || !users.length) return [];
    const got = new Set(users.map(u => low(u.empNo))), me = low((AuthManager.getCurrentUser() || {}).empNo);
    return (projectUsers || []).filter(u => u && !ProjectContext.isAdminUser(u) && ProjectContext.member(u) && !got.has(low(u.empNo)) && low(u.empNo) !== me);
  },

  render() {
    const c = this._ctx, box = document.getElementById("xchBody");
    if (!c || !box) return;
    const x = c.x, pl = this.plan();
    const who = x.byName ? `${x.byName}(${x.by})` : (x.by || c.json.exportedBy || I18N.t("알 수 없음"));
    const dir = c.down ? I18N.t("위에서 온 파일 — 내 담당 빼고 최신화") : I18N.t("아래에서 온 파일 — 보낸 사람 담당만 취합");
    const otherName = c.json.projectName && c.json.projectName !== ProjectData.currentName();
    let html = `<div class="xch-info"><b>${escapeHtml(c.file)}</b><br>${escapeHtml(I18N.tf("보낸 사람 {w} · {r} · 담당 {o} · {t}", { w: who, r: AuthManager.normalizeRole(x.role || "PM"), o: SubsysList.label(x.own || "ALL"), t: x.at || c.json.exportedAt || "" }))}<br><span class="xch-dir">${escapeHtml(dir)}</span>`
      + (otherName ? `<div class="xch-warn">⚠️ ${escapeHtml(I18N.tf("다른 이름의 프로젝트 파일입니다 ({p}). 같은 프로젝트인지 확인하세요.", { p: c.json.projectName }))}</div>` : "") + `</div>`;
    html += `<div class="g-menu-title">${I18N.t("반영할 서브시스템")}</div><div class="xch-picks">`
      + c.subs.map(s => `<label class="xch-pick"><input type="checkbox" ${c.picks.has(s) ? "checked" : ""} data-change="Exchange.togglePick" data-change-args='${escapeAttr(JSON.stringify([s, "$checked"]))}'> ${escapeHtml(s)}</label>`).join("")
      + `<label class="xch-pick xch-set"><input type="checkbox" ${c.settings ? "checked" : ""} data-change="Exchange.toggleSettings" data-change-args='["$checked"]'> ${I18N.t("프로젝트 설정 · 멤버 · 공지")}</label></div>`;
    const rows = Object.keys(pl).filter(k => pl[k].add || pl[k].upd || pl[k].keep || pl[k].dels.length);
    html += `<div class="g-menu-title">${I18N.t("바뀌는 것")}</div>` + (rows.length
      ? `<table class="m-table xch-table"><thead><tr><th>${I18N.t("자료")}</th><th class="u-tr">${I18N.t("추가")}</th><th class="u-tr">${I18N.t("수정")}</th><th class="u-tr">${I18N.t("내 것 유지(더 새로움)")}</th><th class="u-tr">${I18N.t("삭제 후보")}</th></tr></thead><tbody>`
        + rows.map(k => `<tr><td>${escapeHtml(this.LABELS[k])}</td><td class="u-tr">${pl[k].add}</td><td class="u-tr">${pl[k].upd}</td><td class="u-tr">${pl[k].keep}</td><td class="u-tr">${pl[k].dels.length}</td></tr>`).join("") + `</tbody></table>`
      : `<div class="xch-empty">${I18N.t("고른 서브시스템에서 바뀌는 행이 없습니다.")}</div>`);
    const dels = [].concat(...Object.keys(pl).map(k => pl[k].dels));
    if (dels.length) html += `<div class="g-menu-title">${I18N.t("삭제 후보 — 받은 파일에 없는 내 행 (체크한 것만 지움)")}</div><div class="xch-dels">`
      + dels.map(d => `<label class="xch-del"><input type="checkbox" ${c.dels.has(d.id) ? "checked" : ""} data-change="Exchange.toggleDel" data-change-args='${escapeAttr(JSON.stringify([d.id, "$checked"]))}'> ${escapeHtml(d.label)}</label>`).join("") + `</div>`;
    box.innerHTML = html;
    if (Icons.apply) Icons.apply(box);
  },

  async apply() {
    const c = this._ctx;
    if (!c) return;
    if (!c.picks.size && !c.settings) return showToast(I18N.t("⚠️ 반영할 서브시스템이나 프로젝트 설정을 고르세요."), "warning");
    const pl = this.plan();
    BackupHistoryManager.createBackupSnapshot("받은파일적용직전", "ALL", false);
    const was = WBSEngine.phasesNow(), kept = r => !c.picks.has(r.system);
    const gone = this._goneMembers().filter(u => c.dels.has(`projectUsers::${u.empNo}`));
    Object.keys(pl).filter(k => pl[k].rows).forEach(k => DataRegistry.set(k, pl[k].rows));
    const notes = [];
    if (c.settings) {
      const keepName = projectConfig.projectName;
      if (c.data.projectConfig) projectConfig = Object.assign({}, projectConfig, c.data.projectConfig, { projectName: keepName });
      // 서브시스템 목록은 받은 것으로 — 내 자료가 아직 쓰는 서브시스템은 남김 (빼면 그 자료가 화면에서 사라짐)
      if (Array.isArray(c.data.subsystemsMeta) && c.data.subsystemsMeta.length) {
        const got = new Set(c.data.subsystemsMeta.map(m => m.name));
        subsystemsMeta = c.data.subsystemsMeta.concat((subsystemsMeta || []).filter(m => !got.has(m.name) && Object.keys(SubsysMeta.usage(m.name)).length));
      }
      WBSEngine.movePhaseLinks(was, wbsData.filter(kept), deliverablesData.filter(kept));   // 받지 않은 서브시스템의 연결 (받은 행은 보낸 쪽 유형과 이미 맞음)
      if (Array.isArray(c.data.standardDeliverablesMeta)) standardDeliverablesMeta = c.data.standardDeliverablesMeta;
      // 투입 인력: 보고용 HTML 에서 PM 이 고친 것만 받음. 그 밖에는 내 것을 그대로 둠
      if (c.x.report && Array.isArray(c.data.staffingData)) DataRegistry.set("staffingData", c.data.staffingData);
      // 멤버 · 역할 · 담당 (암호는 건드리지 않음) — 화면의 목록을 고쳐야 아래의 일괄 저장이 예전 목록으로 덮어쓰지 않음
      if (Array.isArray(c.json.users) && c.json.users.length) SmartMergeCenter._mergeUsersList(c.json.users);
      gone.forEach(dropProjectMember);
    }
    // 암호: 아래에서 온 파일 = 보낸 사람 본인 암호 (더 새 것만), 위에서 온 파일 = 초기화 표시
    if (!c.down && c.json.memberCredential) { const t = MemberCred.apply(c.json.memberCredential, { exportedByEmpNo: c.x.by, targetScope: c.x.own }); if (t) notes.push(t); }
    if (c.down) (c.json.pwdResets || []).forEach(m => { const t = this.applyReset(m); if (t) notes.push(t); });
    const n = Object.keys(pl).reduce((a, k) => a + pl[k].add + pl[k].upd, 0), del = c.dels.size;
    this.close();
    StoreAdmin._afterBulkReplace(I18N.tf("📥 받은 파일을 적용했습니다 — 추가 · 수정 {n}건, 삭제 {d}건", { n, d: del }) + (notes.length ? ` · ${notes.join(" · ")}` : ""));
    SaveFolder.afterSave().catch(e => SaveFolder._warnFile("afterSave", e));
  },

  // 위에서 온 초기화 표시: 내 PC 의 암호를 바꾼 시각보다 새로우면 초기 암호로 (관리자 · PM 은 파일로 바꾸지 않음)
  applyReset(mark) {
    if (!mark || !mark.empNo || !mark.at) return "";
    const u = (projectUsers || []).find(x => String(x.empNo).toLowerCase() === String(mark.empNo).toLowerCase());
    if (!u || ProjectContext.isAdminUser(u)) return "";
    const a = ProjectContext.member(u, ProjectContext.current), role = AuthManager.normalizeRole(a && a.role);
    if (!["MEMBER", "LEAD"].includes(role)) return "";
    if (DayUtil.norm(u.pwdAt) >= DayUtil.norm(mark.at)) return "";
    Object.assign(u, { pwdHash: "", pwdTemp: false, pwdReset: true, pwdAt: mark.at });
    return I18N.tf("{id} 암호 초기화", { id: u.empNo });
  }
};
window.Exchange = Exchange;

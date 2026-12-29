// [Project Mgmt] 기준정보: SDLC 단계 구성
// -------------------------------------------------------------
// 프로젝트가 쓰는 SDLC 유형 = 서브시스템들이 고른 유형 (개수 제한 없음)
// -------------------------------------------------------------
let _editingSdlcPhasesTemp = [];

function getProjectActiveSdlcCodes() {
  if (Array.isArray(projectConfig.activeSdlcCodes) && projectConfig.activeSdlcCodes.length > 0) {
    return projectConfig.activeSdlcCodes;
  }
  return WBSEngine.DEFAULT_SDLC_ORDER.slice();
}

// =============================================================================
// 프로젝트 설정 > Phase · 산출물: SDLC 유형을 한 화면에서 (창 없이)
//  ① 서브시스템마다 관리 유형(SDLC / 개선과제)과 SDLC 유형을 고름 → 고른 유형은 자동으로 이 프로젝트에 추가
//  ② 쓰는 유형마다 단계 가중치 · 계획 일정을 표에서 바로 고침 (Admin 의 가중치는 처음 값) + 일정 막대
// =============================================================================
var SdlcBoard = {
  canEdit() { return ProcessLib.canManageProject(); },
  // 고를 수 있는 유형 = Admin 의 SDLC 유형 + 이 프로젝트에만 남은 유형 (프로젝트 사본이 있으면 그것)
  types() {
    const proj = Array.isArray(projectConfig.customSdlcTypes) ? projectConfig.customSdlcTypes : [];
    const lib = ProcessLib.sdlcTypes();
    return lib.map(t => proj.find(x => x.code === t.code) || t)
      .concat(proj.filter(t => !lib.some(x => x.code === t.code)).map(t => Object.assign({}, t, { _projectOnly: true })));
  },
  // 이 프로젝트의 SDLC 유형 = 서브시스템들이 고른 유형 (미리 고르지 않음, 개수 제한 없음)
  active() { const u = this._usedCodes(); return u.length ? u : getProjectActiveSdlcCodes().slice(0, 1); },
  _proj(code) {   // 이 프로젝트의 사본 (없으면 Admin 정의를 복사해 만듦)
    if (!ProcessLib.projectSdlc(code)) ProcessLib.applySdlcToProject(code);
    return (projectConfig.customSdlcTypes || []).find(t => t.code === code) || null;
  },
  _usedCodes(except) { return [...new Set(subsystemsMeta.filter(m => m !== except && m.type !== "REQ" && m.sdlcCode).map(m => m.sdlcCode))]; },
  // 저장해 두는 사용 유형 목록(WBS 템플릿 · 보고서가 읽음) = 서브시스템들이 쓰는 유형. 바뀌면 조용히 기록
  syncActive(noSave) {
    const used = this._usedCodes();
    if (!used.length) return;
    used.forEach(c => { if (ProcessLib.findSdlc(c)) this._proj(c); });
    if (JSON.stringify(projectConfig.activeSdlcCodes || null) === JSON.stringify(used)) return;
    projectConfig.activeSdlcCodes = used;
    if (!noSave && SyncManager.saveSettingsQuiet) SyncManager.saveSettingsQuiet();
  },
  _changed() { this.syncActive(); rebuildAll(); persistChanges(); this.render(); renderSubsystemsMetaTable(); },
  setType(idx, type) {
    const m = subsystemsMeta[idx]; if (!m || !this.canEdit()) return;
    WbsPhaseMap.change(() => {
      if (type !== "REQ") {
        const code = m.sdlcCode || this.active()[0];
        m.sdlcCode = code; this._proj(code);
      }
      m.type = type === "REQ" ? "REQ" : "SDLC";
    }, () => this._changed());
  },
  assign(idx, code) {
    const m = subsystemsMeta[idx]; if (!m || !this.canEdit()) return;
    WbsPhaseMap.change(() => { this._proj(code); m.sdlcCode = code; }, () => this._changed());
  },
  setPhase(code, i, field, value) {
    if (!this.canEdit()) return;
    const t = this._proj(code); const ph = t && t.phases && t.phases[i];
    if (!ph) return;
    if (field === "weight") { if (!this.putWeight(t.phases, i, value)) return this.render(); }
    else if (value) ph[field] = value; else delete ph[field];
    if (ph.pStart && ph.pEnd && ph.pStart > ph.pEnd) showToast(`⚠️ [${ph.name}] 계획 종료일이 시작일보다 빠릅니다.`, "warning");
    this._changed();
    if (field === "weight") WbsWeight.typeWeightChanged();
  },
  _bar(ph) {   // 프로젝트 기간 안에서 단계 일정의 위치
    const ps = projectConfig.projectStartDate, pe = projectConfig.projectEndDate;
    if (!ph.pStart || !ph.pEnd || !ps || !pe) return "";
    const t = d => new Date(d + "T00:00:00").getTime(), a = t(ps), z = t(pe);
    if (!(z > a)) return "";
    const l = Math.max(0, Math.min(100, (t(ph.pStart) - a) / (z - a) * 100)), r = Math.max(0, Math.min(100, (t(ph.pEnd) - a) / (z - a) * 100));
    return `<span class="sb-bar" style="left:${l.toFixed(1)}%; width:${Math.max(1, r - l).toFixed(1)}%"></span>`;
  },
  // 단계 하나의 가중치 (SDLC · 개선과제 공통) → 바꿨으면 true
  //  합계가 100 을 넘게 올리는 것만 막음 — 이미 넘은 유형은 한 단계씩 낮춰 고칠 수 있어야 함
  putWeight(phases, i, value) {
    const w = Math.max(0, Math.min(100, parseFloat(value) || 0)), was = parseFloat(phases[i].weight) || 0;
    const others = this.sumOf(phases.filter((x, j) => j !== i)), sum = WbsWeight.r1(others + w);
    if (sum > 100 && w > was) {
      showToast(I18N.tf("⚠️ 단계 가중치 합계가 100 을 넘을 수 없습니다 (다른 단계 합 {o} → 이 단계는 {m} 까지).", { o: others, m: Math.max(0, WbsWeight.r1(100 - others)) }), "warning");
      return false;
    }
    phases[i].weight = w;
    if (sum > 100) showToast(I18N.tf("⚠️ 단계 가중치 합계가 아직 {n} 입니다 — {m} 을 더 줄이거나 [100으로 맞춤]을 누르세요.", { n: sum, m: WbsWeight.r1(sum - 100) }), "warning");
    return true;
  },
  // 지금 비율 그대로 합계를 100 으로 (모두 0 이면 똑같이 나눔)
  fitWeights(phases) {
    const v = WbsWeight._split(100, phases.map(p => parseFloat(p.weight) || 0));
    phases.forEach((p, i) => { p.weight = v[i]; });
  },
  // [100으로 맞춤] — 보고 있는 유형
  fit(kind, code) {
    if (!this.canEdit()) return;
    const active = kind === "REQ" && code === this._reqActive();
    if (active && !projectConfig.reqSdlcPhases) projectConfig.reqSdlcPhases = ReqPhaseManager.getPhases();
    const list = kind === "SDLC" ? (this._proj(code) || {}).phases : active ? projectConfig.reqSdlcPhases : this._reqCopy(code);
    if (!list || !list.length) return;
    const next = JSON.parse(JSON.stringify(list));
    this.fitWeights(next);
    openConfirmDialog(I18N.t("단계 가중치를 지금 비율 그대로 합계 100 으로 맞춥니다.") + "\n" + list.map((p, i) => `· ${p.name}: ${p.weight} → ${next[i].weight}`).join("\n"), () => {
      list.forEach((p, i) => { p.weight = next[i].weight; });
      this._changed();
      if (kind === "SDLC" || active) WbsWeight.typeWeightChanged();
    }, { ok: "100으로 맞춤" });
  },
  sumHtml(phases) { const n = this.sumOf(phases); return `<span class="sb-sum ${n === 100 ? "is-ok" : "is-bad"}">${I18N.tf("가중치 합계 {n}%", { n })}</span>`; },
  sumOf(phases) { return Math.round((phases || []).reduce((a, ph) => a + (parseFloat(ph.weight) || 0), 0) * 10) / 10; },
  // 단계 표 (SDLC · 개선과제 같은 모양): 단계 · 가중치 · 계획 시작 · 계획 종료 · 프로젝트 기간 안 위치
  //  compact = 오른쪽 패널용 (위치 막대를 단계 이름 아래에)
  phaseTable(phases, fn, code, compact) {
    const dis = this.canEdit() ? "" : " disabled";
    const a = (i, f, v) => code == null ? UiEvents.args(i, f, v) : UiEvents.args(code, i, f, v);
    const bar = ph => `<span class="sb-track">${this._bar(ph)}</span>`;
    return `<table class="m-table sb-table${compact ? " sb-compact" : ""}"><thead><tr><th class="sb-c-no">No</th><th>단계</th><th class="sb-c-w">가중치(%)</th><th class="sb-c-d">계획 시작</th><th class="sb-c-d">계획 종료</th><th class="sb-c-vs" title="이 Phase 기간에 접수된 VOC 의 단계 (비우면 Phase 이름으로 자동)">VOC 단계</th>${compact ? "" : "<th>프로젝트 기간 안 위치</th>"}</tr></thead><tbody>
      ${(phases || []).map((ph, i) => `<tr><td class="ai-c">${i + 1}</td><td><b data-i18n-skip>${escapeHtml(ph.name)}</b>${compact ? bar(ph) : ""}</td>
        <td><input type="number" class="phase-w" min="0" max="100" step="1"${dis} value="${escapeAttr(String(ph.weight))}" data-change="${fn}" data-change-args="${a(i, "weight", "$value")}"></td>
        <td><input type="date"${dis} value="${escapeAttr(ph.pStart || "")}" data-change="${fn}" data-change-args="${a(i, "pStart", "$value")}"></td>
        <td><input type="date"${dis} value="${escapeAttr(ph.pEnd || "")}" data-change="${fn}" data-change-args="${a(i, "pEnd", "$value")}"></td>
        <td>${this._vocStageSel(ph, dis, fn, a(i, "vocStage", "$value"))}</td>
        ${compact ? "" : `<td>${bar(ph)}</td>`}</tr>`).join("")}
      </tbody></table>`;
  },
  // VOC 단계 매핑 (빈 값 = Phase 이름으로 추정한 값을 씀 — Metrics.stageGuess)
  _vocStageSel(ph, dis, fn, args) {
    const guess = Metrics.stageGuess(Object.assign({}, ph, { vocStage: "" }));
    const cur = Metrics.VOC_STAGES.indexOf(ph.vocStage) !== -1 ? ph.vocStage : "";
    const tr = x => I18N.t(x);
    return `<select class="sb-vs"${dis} data-change="${fn}" data-change-args="${args}">
      <option value="">${escapeHtml(tr("자동") + (guess ? ": " + tr(guess) : ""))}</option>
      ${Metrics.VOC_STAGES.map(v => `<option value="${escapeAttr(v)}"${v === cur ? " selected" : ""}>${escapeHtml(v)}</option>`).join("")}</select>`;
  },
  // ---- [공정 유형]: 서브시스템과 따로, 시스템 설정의 모든 유형(SDLC · 개선과제)의 가중치 · 계획 일정 ----
  //  (서브시스템이 고를 수 있는 SDLC 유형은 이 프로젝트의 사용 유형)
  view: null,   // "SDLC:<code>" | "REQ:<code>"
  _reqLib() { return ProcessLib.reqTypes(); },
  _reqActive() { return projectConfig.activeReqPreset || "REQ_MFG_2027"; },
  phasesOf(kind, code) {
    if (kind === "REQ") {
      if (code === this._reqActive()) return ReqPhaseManager.getPhases();
      const c = (projectConfig.reqTypeCopies || {})[code];
      const t = this._reqLib().find(x => x.code === code);
      return c || (t ? t.phases : []);
    }
    const t = (projectConfig.customSdlcTypes || []).find(x => x.code === code) || this.types().find(x => x.code === code);
    return t ? t.phases || [] : [];
  },
  unplanned(phases) { return !phases || !phases.length || phases.some(ph => !ph.pStart || !ph.pEnd); },
  // 서브시스템 목록의 [⚠ 일정 미지정] 표시 (누르면 아래 [공정 유형]이 그 유형으로)
  warnHtml(kind, code) {
    if (!code || !this.unplanned(this.phasesOf(kind, code))) return "";
    return `<button type="button" class="ss-warn" data-click="SdlcBoard.show" data-click-args="${UiEvents.args(kind + ":" + code)}" title="계획 일정이 비어 있는 단계가 있습니다 — 눌러서 [공정 유형]에서 채우세요">⚠ 일정 미지정</button>`;
  },
  show(v) {
    this.view = v; this.render();
    const card = document.getElementById("ssProcCard");
    if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  },
  // 적용하지 않은 개선과제 유형의 이 프로젝트 사본 (없으면 Admin 정의를 복사해 만듦)
  _reqCopy(code) {
    if (!projectConfig.reqTypeCopies || typeof projectConfig.reqTypeCopies !== "object") projectConfig.reqTypeCopies = {};
    const t = this._reqLib().find(x => x.code === code), all = projectConfig.reqTypeCopies;
    if (!all[code] && t) all[code] = JSON.parse(JSON.stringify(t.phases));
    return all[code] || null;
  },
  // 쓰지 않는 개선과제 유형의 가중치 · 일정 (적용 중인 유형은 ReqPhaseManager.updatePhase)
  setReqPhase(code, i, field, value) {
    if (!this.canEdit()) return;
    if (code === this._reqActive()) return ReqPhaseManager.updatePhase(i, field, value);
    const ph = this._reqCopy(code), row = ph && ph[i];
    if (!row) return;
    if (field === "weight") { if (!this.putWeight(ph, i, value)) return this.render(); }
    else if (value) row[field] = value; else delete row[field];
    if (row.pStart && row.pEnd && row.pStart > row.pEnd) showToast(`⚠️ [${row.name}] 계획 종료일이 시작일보다 빠릅니다.`, "warning");
    this._changed();
  },
  _defaultView() {
    const m = subsystemsMeta[0];
    if (m && m.type === "REQ") return "REQ:" + this._reqActive();
    if (m && m.sdlcCode) return "SDLC:" + m.sdlcCode;
    return "SDLC:" + (this.active()[0] || "");
  },
  render() {
    const box = document.getElementById("customSdlcCardsContainer");
    if (!box) return;
    this.syncActive();
    const types = this.types(), act = this.active(), ed = this.canEdit();
    const reqs = this._reqLib(), reqAct = this._reqActive();
    if (!this.view || !/^(SDLC|REQ):./.test(this.view)) this.view = this._defaultView();
    let [kind, code] = [this.view.slice(0, this.view.indexOf(":")), this.view.slice(this.view.indexOf(":") + 1)];
    if (kind === "SDLC" && !types.some(t => t.code === code)) { kind = "SDLC"; code = (act[0] || (types[0] || {}).code || ""); this.view = "SDLC:" + code; }
    if (kind === "REQ" && !reqs.some(t => t.code === code)) { code = reqAct; this.view = "REQ:" + code; }
    const usersOf = c => subsystemsMeta.filter(m => m.type !== "REQ" && m.sdlcCode === c).map(m => m.name);
    const reqUsers = subsystemsMeta.filter(m => m.type === "REQ").map(m => m.name);
    const label = (k, t) => {
      const ph = this.phasesOf(k, t.code), st = [];
      if (k === "SDLC") { const u = usersOf(t.code); if (u.length) st.push("사용 중", `(${u.join(", ")})`); }
      else if (t.code === reqAct) { st.push("적용 중"); if (reqUsers.length) st.push(`(${reqUsers.join(", ")})`); }
      if (this.unplanned(ph)) st.push("일정 미지정");
      const tr = x => I18N.t(x);   // 선택 상자 글은 한 덩어리라 조각마다 번역
      return escapeHtml(t.name) + (st.length ? " — " + escapeHtml(st.map(x => x[0] === "(" ? x : tr(x)).join(" · ")) : "");
    };
    const sel = `<select class="ss-proc-pick" data-change="SdlcBoard.show" data-change-args="${UiEvents.args("$value")}">
      <optgroup label="SDLC 유형">${types.map(t => `<option data-i18n-skip value="SDLC:${escapeAttr(t.code)}"${kind === "SDLC" && t.code === code ? " selected" : ""}>${label("SDLC", t)}</option>`).join("")}</optgroup>
      <optgroup label="개선과제 유형">${reqs.map(t => `<option data-i18n-skip value="REQ:${escapeAttr(t.code)}"${kind === "REQ" && t.code === code ? " selected" : ""}>${label("REQ", t)}</option>`).join("")}</optgroup></select>`;
    const phases = this.phasesOf(kind, code);
    const fit = ed && phases.length && this.sumOf(phases) !== 100 ? `<button class="btn btn-sm" data-btn="apply" data-click="SdlcBoard.fit" data-click-args="${UiEvents.args(kind, code)}" title="지금 비율 그대로 합계를 100 으로 맞춥니다">⚖️ 100으로 맞춤</button>` : "";
    let note, extra = "";
    if (kind === "SDLC") {
      const u = usersOf(code);
      note = u.length ? `쓰는 서브시스템: <b data-i18n-skip>${escapeHtml(u.join(", "))}</b>` : "아직 쓰는 서브시스템이 없는 유형 — 일정을 미리 정해 둘 수 있습니다";
      if (ed && ProcessLib.sdlcDiffers(code)) extra = `<button class="btn btn-sm" data-btn="warn" data-click="ProcessLib.refreshSdlc" data-click-args="${UiEvents.args(code)}" title="Admin 에서 단계 구성이 바뀌었습니다">🔄 최신 반영</button>`;
    } else if (code === reqAct) {
      note = `이 프로젝트에 적용 중인 개선과제 유형${reqUsers.length ? ` — 쓰는 서브시스템: <b data-i18n-skip>${escapeHtml(reqUsers.join(", "))}</b>` : ""}`;
      if (ed && ProcessLib.reqDiffers()) extra = `<button class="btn btn-sm" data-btn="warn" data-click="ReqPhaseManager.refreshFromLib" title="Admin 에서 단계 구성이 바뀌었습니다">🔄 최신 반영</button>`;
    } else {
      note = "적용하지 않은 개선과제 유형 (개선과제형 서브시스템은 프로젝트에 적용한 유형 하나를 씁니다)";
      if (ed) extra = `<button class="btn btn-sm" data-btn="apply" data-click="ReqPhaseManager.applyPreset" data-click-args="${UiEvents.args(code)}">이 유형을 개선과제에 적용</button>`;
    }
    const used = this._usedCodes();
    const chips = used.map(c => `<span class="sb-chip" data-i18n-skip>${escapeHtml((types.find(x => x.code === c) || { name: c }).name)} <b>${usersOf(c).length}</b></span>`).join("");
    box.className = "ss-proc";
    box.innerHTML = `<div class="ss-proc-head">${sel}
        ${this.sumHtml(phases)}${fit}${extra}</div>
      <div class="lk-hint"><span>${note}</span> · <span>단계 이름 · 산출물 · 키워드는 Admin 에서</span></div>
      ${phases.length ? this.phaseTable(phases, kind === "REQ" ? "SdlcBoard.setReqPhase" : "SdlcBoard.setPhase", code) : `<div class="rec-empty">단계가 없습니다.</div>`}
      <div class="sb-spare"><span class="lk-hint">서브시스템들이 쓰는 SDLC 유형 (숫자 = 쓰는 서브시스템):</span> ${chips || "-"}</div>`;
    ButtonStandard.apply(box);
    if (I18N.translateTree) I18N.translateTree(box);
  }
};
window.SdlcBoard = SdlcBoard;
function renderCustomSdlcCards() { SdlcBoard.render(); }


function closeCustomSdlcModal() {
  const modal = document.getElementById("customSdlcModal");
  if (modal) modal.style.display = "none";
  _editingSdlcMode = null;
}

function renderEditSdlcPhasesTable() {
  const tbody = document.getElementById("editSdlcPhasesBody");
  if (!tbody) return;

VList.render(tbody, _editingSdlcPhasesTemp.map((p, pIdx) => ({ p, pIdx })), { key: x => x.pIdx, row: ({ p, pIdx }) => {
    return `<tr>
      <td class="u-tc"><b>${pIdx + 1}</b></td>
      <td><input class="u-w100 u-bold" type="text" value="${escapeHtml(p.name)}" data-change="UiH.set" data-change-args="${UiEvents.args("_editingSdlcPhasesTemp", pIdx, "name", "$trim")}"></td>
      <td><input class="u-w100" type="number" min="0" max="100" step="1" value="${p.weight}" data-change="UiH.set" data-change-args="${UiEvents.args("_editingSdlcPhasesTemp", pIdx, "weight", "$num", "paintEditSdlcSum")}"></td>
      <td><input class="u-w100" type="text" value="${escapeHtml(p.output || "")}" data-change="UiH.set" data-change-args="${UiEvents.args("_editingSdlcPhasesTemp", pIdx, "output", "$trim")}"></td>
      <td><input class="u-w100 u-fs-xs" type="text" value="${escapeHtml((p.keywords || []).join(", "))}" placeholder="Task명 매칭 키워드" data-change="UiH.set" data-change-args="${UiEvents.args("_editingSdlcPhasesTemp", pIdx, "keywords", "$split")}"></td>
      <td class="col-del">${ButtonStandard.del("UiH.removeAt", UiEvents.args("_editingSdlcPhasesTemp", pIdx, "renderEditSdlcPhasesTable"))}</td>
    </tr>`;
  } });
  paintEditSdlcSum();
}
// 유형 편집 창의 합계 (고치는 동안 바로 보임)
function paintEditSdlcSum() { document.getElementById("editSdlcSum").innerHTML = SdlcBoard.sumHtml(_editingSdlcPhasesTemp); }
function fitEditSdlcWeights() { SdlcBoard.fitWeights(_editingSdlcPhasesTemp); renderEditSdlcPhasesTable(); }

function addPhaseToEditSdlc() {
  const nextNum = _editingSdlcPhasesTemp.length + 1, left = Math.max(0, WbsWeight.r1(100 - SdlcBoard.sumOf(_editingSdlcPhasesTemp)));   // 남은 만큼만 (합계가 100 을 넘지 않게)
  _editingSdlcPhasesTemp.push({
    key: RowMerge.newId("p"),   // 단계의 ID — 순서로 붙이면 지운 단계 · 남은 단계와 겹쳐 Task 가 엉뚱한 단계에 연결됨
    name: `신규단계${nextNum}`,
    weight: left,
    output: "단계보고서",
    keywords: [`단계${nextNum}`]
  });
  renderEditSdlcPhasesTable();
  if (!left) showToast(I18N.t("새 단계의 가중치는 0 입니다 — 다른 단계를 줄여 나눠 주세요."), "warning");
}

function saveCustomSdlcFromModal() {
  const codeVal = document.getElementById("editSdlcCode").value.trim();
  const nameVal = document.getElementById("editSdlcName").value.trim();
  const descVal = document.getElementById("editSdlcDesc").value.trim();
  if (_editingSdlcMode) return ProcessLib.saveModal(_editingSdlcMode, codeVal, nameVal, descVal);
}

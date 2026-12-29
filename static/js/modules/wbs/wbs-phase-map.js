// =============================================================================
// 단계 매핑 창 — 서브시스템의 L2 Task 마다 유형의 표준 단계를 고름 (1:1). 계산은 phase-map.js (WBSEngine)
//  - 여는 곳: 엑셀 올리기 · 붙여넣기 · 유형 바꾸기 뒤(맞지 않을 때만 — check / change), [⚖️ 가중치 맞추기], L2 상세 패널
//  - 단계 수가 다르면 그 유형으로는 맞출 수 없음 → 단계 수가 같은 다른 유형을 추천하고 여기서 바로 바꿈
//  - 단계를 L2 로 만드는 가이드: 「L1 = 서브시스템, L2 = 유형의 단계(하나씩, 순서대로), 그 아래 L3~L5 = 실제 Task」
// =============================================================================
var WbsPhaseMap = {
  _sys: null,
  _keys: [],
  _busy: false,   // 창 안에서 유형을 바꾸는 중 (change 가 창을 다시 열지 않게)

  // 고를 수 있는 유형: SDLC 유형들 + 이 프로젝트의 개선과제 유형
  types() {
    const out = SdlcBoard.types().map(t => ({ kind: "SDLC", code: t.code, name: t.name, phases: t.phases || [] }));
    out.push({ kind: "REQ", code: SdlcBoard._reqActive(), name: I18N.tf("개선과제형: {s}", { s: ReqPhaseManager.typeName() }), phases: ReqPhaseManager.getPhases() || [] });
    return out;
  },
  _meta(sys) { return subsystemsMeta.find(m => m.name === sys) || null; },
  _typeName(sys) {
    const m = this._meta(sys);
    if (m && m.type === "REQ") return I18N.tf("개선과제형: {s}", { s: ReqPhaseManager.typeName() });
    const t = this.types().find(x => x.kind === "SDLC" && x.code === (m && m.sdlcCode));
    return t ? t.name : "-";
  },

  // 맞지 않는 서브시스템이 있으면 첫 번째를 엶 (엑셀 올리기 · 붙여넣기 뒤) — systems 를 안 주면 모든 서브시스템
  check(systems) {
    const list = (systems && systems.length ? systems : [...new Set(wbsData.map(t => t.system))]).filter(Boolean);
    const bad = list.filter(s => wbsData.some(t => t.system === s && t.level === 2) && !WBSEngine.phaseMapState(s, wbsData).ok);
    if (!bad.length) return false;
    if (bad.length > 1) showToast(I18N.tf("단계 매핑 확인이 필요한 서브시스템 {n}곳: {list}", { n: bad.length, list: bad.join(", ") }), "warning");
    this.open(bad[0]);
    return true;
  },
  // 유형 · 단계 구성을 바꾸는 화면은 모두 이것으로: 설정을 바꾸고(edit) → 연결 · 단계 가중치를 새 단계로 → 그린(draw) 뒤 맞지 않는 곳의 창
  change(edit, draw) {
    const was = WBSEngine.phasesNow();
    edit();
    const moved = WBSEngine.movePhaseLinks(was, wbsData, deliverablesData);
    if (moved.length) WbsWeight.linkPhases(moved);
    draw();
    if (moved.length && !this._busy) this.check(moved);
    return moved.length;
  },

  open(sys) {
    if (!sys) return;
    this._sys = sys;
    const st = WBSEngine.phaseMapState(sys, wbsData);
    this._keys = st.rows.map((r, i) => (st.of[i] ? WBSEngine.phaseKey(st.of[i]) : ""));
    // 빈 칸은 추천으로 (단계 수가 같으면 남은 것끼리 순서대로까지)
    const free = st.rows.map((r, i) => (this._keys[i] ? null : r)).filter(Boolean);
    const usedKeys = new Set(this._keys.filter(Boolean));
    const sug = WBSEngine.suggestPhaseMap(free, st.phases.filter(p => !usedKeys.has(WBSEngine.phaseKey(p))), st.fit);
    let j = 0;
    this._keys = this._keys.map(k => k || sug[j++] || "");
    let m = document.getElementById("wbsPhaseMapModal");
    if (!m) {
      m = document.createElement("div");
      m.id = "wbsPhaseMapModal"; m.className = "modal-overlay";
      m.innerHTML = `<div class="modal prompt-modal pmap-modal"><div class="card-title"><span id="pmapTitle"></span></div>
        <div class="prompt-hint" id="pmapType"></div>
        <div class="table-container pmap-table"><table class="matrix-table"><thead><tr><th class="lw-85">WBS ID</th><th>L2 Task (단계) 이름</th><th class="lw-180">표준 단계</th></tr></thead><tbody id="pmapBody"></tbody></table></div>
        <div id="pmapMsg"></div>
        <div class="prompt-hint">${escapeHtml(I18N.t("가이드: L1 = 서브시스템, L2 = 유형의 단계(단계마다 하나씩), 그 아래 L3 ~ L5 = 실제 Task. L2 이름은 자유롭게 써도 되고, 어느 표준 단계인지만 여기서 고릅니다."))}</div>
        <div class="prompt-actions"><button type="button" class="btn btn-sm" data-click="WbsPhaseMap.close">취소</button><button type="button" class="btn btn-sm btn-primary" data-click="WbsPhaseMap.apply">적용</button></div></div>`;
      document.body.appendChild(m);
    }
    m.style.display = "flex";
    this.render();
  },
  close() { const m = document.getElementById("wbsPhaseMapModal"); if (m) m.style.display = "none"; },

  render() {
    const sys = this._sys, st = WBSEngine.phaseMapState(sys, wbsData), phases = st.phases;
    document.getElementById("pmapTitle").textContent = I18N.tf("🧭 단계 매핑 — {s}", { s: sys });
    document.getElementById("pmapType").textContent = I18N.tf("유형: {t} ({n}단계: {list}) · 이 서브시스템의 L2 Task {m}개", { t: this._typeName(sys), n: phases.length, list: phases.map(p => p.name).join(" · "), m: st.rows.length });
    const cnt = new Map();
    this._keys.forEach(k => { if (k) cnt.set(k, (cnt.get(k) || 0) + 1); });
    const opt = k => `<option value="">— 고르세요 —</option>` + phases.map(p => `<option value="${escapeAttr(WBSEngine.phaseKey(p))}" data-i18n-skip${WBSEngine.phaseKey(p) === k ? " selected" : ""}>${escapeHtml(p.name)}</option>`).join("");
    VList.render("pmapBody", st.rows.map((r, i) => ({ r, i })), {
      key: x => x.r.id, all: true,
      row: ({ r, i }) => `<tr><td><b>${escapeHtml(r.id)}</b></td><td class="u-tl" data-i18n-skip>${escapeHtml(r.name || "")}</td>
        <td><select class="${!this._keys[i] || cnt.get(this._keys[i]) > 1 ? "is-invalid" : ""}" data-change="WbsPhaseMap.set" data-change-args="${UiEvents.args(i, "$value")}">${opt(this._keys[i])}</select></td></tr>`,
      empty: `<tr><td colspan="3" class="u-tc u-c-muted">${escapeHtml(I18N.t("이 서브시스템에는 L2 Task 가 없습니다."))}</td></tr>`
    });
    const msgs = [];
    if (!st.fit) {
      const fits = WBSEngine.typesFitting(st.rows, this.types());
      msgs.push(`<div class="pmap-warn">⚠️ ${escapeHtml(I18N.tf("L2 Task 는 {m}개인데 지금 유형은 {n}단계입니다. 이 유형에서는 단계를 더하거나 뺄 수 없습니다 — 단계 수가 같은 다른 유형을 고르세요.", { m: st.rows.length, n: phases.length }))}</div>`);
      msgs.push(fits.length
        ? `<div class="pmap-types">${fits.slice(0, 6).map(t => `<button type="button" class="btn btn-sm" data-click="WbsPhaseMap.useType" data-click-args="${UiEvents.args(t.kind, t.code)}" title="${escapeAttr(t.phases.map(p => p.name).join(" · "))}">${escapeHtml(t.name)}</button>`).join("")}</div>`
        : `<div class="prompt-hint">${escapeHtml(I18N.t("단계 수가 같은 유형이 없습니다. 관리자에게 새 유형 등록을 요청하세요 (Admin › 공정 유형 라이브러리)."))}</div>`);
    }
    const dup = [...cnt.entries()].filter(([, n]) => n > 1).map(([k]) => (phases.find(p => WBSEngine.phaseKey(p) === k) || {}).name);
    if (dup.length) msgs.push(`<div class="pmap-warn">⚠️ ${escapeHtml(I18N.tf("한 단계에 L2 Task 가 둘 이상입니다: {list}", { list: dup.join(", ") }))}</div>`);
    const miss = phases.filter(p => !cnt.has(WBSEngine.phaseKey(p))).map(p => p.name);
    if (st.fit && miss.length) msgs.push(`<div class="prompt-hint">${escapeHtml(I18N.tf("연결 안 된 단계: {list}", { list: miss.join(", ") }))}</div>`);
    document.getElementById("pmapMsg").innerHTML = msgs.join("");
    I18N.translateTree(document.getElementById("wbsPhaseMapModal"));
  },
  set(i, key) { this._keys[i] = key || ""; this.render(); },
  apply() {
    const st = WBSEngine.phaseMapState(this._sys, wbsData);
    if (wbsUpperBlocked(2)) return;
    st.rows.forEach((r, i) => { if (this._keys[i]) r.phaseKey = this._keys[i]; else delete r.phaseKey; });
    WbsWeight.linkPhases([this._sys]);
    rebuildAll();
    persistChanges();
    const after = WBSEngine.phaseMapState(this._sys, wbsData);
    this.close();
    showToast(after.ok ? I18N.tf("✅ [{s}] 단계 매핑을 적용했습니다 (L2 {n}개 = 표준 단계 {n}개). [저장]을 눌러야 저장됩니다.", { s: this._sys, n: after.rows.length })
      : I18N.tf("⚠️ [{s}] 단계 매핑이 아직 맞지 않습니다 — 가중치 · 단계 진척이 어긋날 수 있습니다.", { s: this._sys }), after.ok ? undefined : "warning");
  },
  // 창에서 유형 바꾸기 (그 서브시스템만) → 새 유형으로 다시 추천
  useType(kind, code) {
    const idx = subsystemsMeta.findIndex(m => m.name === this._sys);
    if (idx === -1) return;
    this._busy = true;
    try {
      if (kind === "REQ") SdlcBoard.setType(idx, "REQ");
      else { if (subsystemsMeta[idx].type === "REQ") SdlcBoard.setType(idx, "SDLC"); SdlcBoard.assign(idx, code); }
    } finally { this._busy = false; }
    this.open(this._sys);
  },
  // [⚖️ 가중치 맞추기] 창 안의 한 줄 요약: 서브시스템별 상태 + [매핑]
  summaryHtml(within) {
    const systems = [...new Set(wbsData.filter(t => t.level === 2 && (!within || within.includes(t.system))).map(t => t.system))];
    return systems.map(s => {
      const st = WBSEngine.phaseMapState(s, wbsData);
      return `<button type="button" class="btn btn-sm${st.ok ? "" : " pmap-bad"}" data-click="WbsPhaseMap.open" data-click-args="${UiEvents.args(s)}">${st.ok ? "✅" : "⚠️"} ${escapeHtml(s)}</button>`;
    }).join("");
  }
};
window.WbsPhaseMap = WbsPhaseMap;

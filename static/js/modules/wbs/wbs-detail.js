// =============================================================================
// WBS 오른쪽 상세 패널 — ID 나 행을 누르면 한 Task 의 모든 항목(일정 · 실적 · 선행 Task · 기준선 · 연결)을 한 곳에서 보고 고침
//  - WbsDetail
// =============================================================================

// -----------------------------------------------------------------------------
// 2. WBS 오른쪽 상세 패널
// -----------------------------------------------------------------------------
var WbsDetail = {
  _id: null,
  _uid: null,
  _ref: null,
  idx() {
    if (this._ref) { const i = wbsData.indexOf(this._ref); if (i !== -1) { this._id = String(this._ref.id); this._uid = this._ref._uid || this._uid; return i; } }
    if (this._uid) { const iu = wbsData.findIndex(t => t && t._uid === this._uid); if (iu !== -1) { this._ref = wbsData[iu]; this._id = String(this._ref.id); return iu; } }
    const i = this._id === null ? -1 : wbsData.findIndex(t => String(t.id) === this._id);
    this._ref = i === -1 ? null : wbsData[i];
    if (this._ref && this._ref._uid) this._uid = this._ref._uid;
    return i;
  },
  row() { const i = this.idx(); return i === -1 ? null : wbsData[i]; },
  _panel() {
    let p = document.getElementById("wbsDetailPanel");
    if (p) return p;
    p = document.createElement("aside");
    p.id = "wbsDetailPanel";
    p.className = "detail-panel";
    p.hidden = true;
    p.setAttribute("aria-label", "WBS Task 상세");
    document.body.appendChild(p);
    return p;
  },
  open(idx) {
    const row = wbsData[idx];
    if (!row) return;
    this._id = String(row.id);
    this._uid = row._uid || null;
    this._ref = row;
    this.render();
  },
  // 선택된 줄: 패널을 열지 않아도 줄을 누르면 그 Task (줄 번호가 아니라 Task — 옮기거나 번호가 바뀌어도 따라감). flash = 옮긴 직후 반짝
  select(row, flash) {
    if (!row) return;
    this._ref = row; this._id = String(row.id); this._uid = row._uid || null;
    if (flash) this._flashAt = Date.now();
    this.markRow(!flash);
  },
  clearSel() { this._id = null; this._uid = null; this._ref = null; this.markRow(); },
  // 패널만 닫음 — 선택된 줄은 그대로 (Esc 로 풂)
  close() {
    const p = document.getElementById("wbsDetailPanel");
    if (p) p.hidden = true;
    document.body.classList.remove("wbs-detail-open");
    this.markRow();
  },
  isOpen() { const p = document.getElementById("wbsDetailPanel"); return !!(p && !p.hidden); },

  // 표에서 현재 보이는 과업 순서대로 이전/다음
  step(dir) {
    const ids = WbsVirtual.ids();   // 보이는 줄만 그릴 때도 필터로 고른 전체 순서
    const cur = this._id === null ? -1 : ids.indexOf(this._id);
    const next = ids[cur + dir];
    if (!next) return;
    const idx = wbsData.findIndex(t => t.id === next);
    if (idx !== -1) this.open(idx);
  },

  // 한 칸 수정: 표와 같은 처리(값 저장 → 다시 계산/저장 → 표·패널 다시 그림)
  set(field, value) {
    const idx = this.idx();
    if (idx === -1) return this.close();
    if (field === "owner") return WbsOwner.set(idx, value);
    if (field === "weight") { WbsWeight.set(idx, value); return this.render(); }
    if (field === "weightScore") { WbsWeight.setScore(idx, value); return this.render(); }
    if (field === "phaseWeight") { WbsWeight.setPhase(idx, value); return this.render(); }
    const after = {
      name: ["persistChanges"], output: ["persistChanges"],
      reqId: ["renderPhaseMatrix", "ReqList.render", "persistChanges"],
      weight: ["rebuildAll"], pStart: ["rebuildAll"], pEnd: ["rebuildAll"], aStart: ["rebuildAll"], aEnd: ["rebuildAll"], aProg: ["rebuildAll"]
    }[field] || ["persistChanges"];
    const num = field === "weight" || field === "aProg";
    const v = num ? (value === "" ? "" : parseFloat(value)) : value;
    if (!UiH.set("wbsData", idx, field, v, ...after)) return this.render();
    if (after.indexOf("rebuildAll") === -1) renderWbsTable();
    this.render();
  },
  // 선행 Task 칸 i (0~2): WBS ID 목록에서 고름. 자기 자신 · 자기 상위/하위 Task 는 받지 않음
  setPred(i, value) {
    const idx = this.idx();
    if (idx === -1) return;
    const row = wbsData[idx];
    const list = WBSEngine.preds(row);
    const rel = WBSEngine.parsePred(String(value || "").trim().replace(/\s+/g, ""));   // "1.2SS+3" — 관계 종류 · 여유일 함께
    const v = rel.id;
    if (v) {
      const p = wbsData.find(t => String(t.id) === v);
      const rel = p && (p === row || String(p.id).startsWith(row.id + ".") || String(row.id).startsWith(p.id + "."));
      if (!p || rel) { showToast(p ? "⚠️ 자기 자신이나 상위 · 하위 Task 는 선행으로 지정할 수 없습니다." : I18N.tf("⚠️ WBS ID [{id}] 를 찾을 수 없습니다.", { id: v })); return this.render(); }
      if (WBSEngine.predCycle(wbsData, row, v)) { showToast(I18N.tf("⚠️ [{id}] 는 이미 이 Task 뒤에 오도록 연결되어 있어 선행으로 지정할 수 없습니다 (순환).", { id: v })); return this.render(); }
    }
    list[i] = v ? rel : null;
    const uniq = list.filter(Boolean).filter((x, k, a) => a.findIndex(y => y.id === x.id) === k).slice(0, WBSEngine.PRED_MAX);
    const next = uniq.map(p => WBSEngine.predText(p)).join(", ");
    if (!UiH.set("wbsData", idx, "pred", next, "persistChanges")) return this.render();
    row.predUids = uniq.map(p => { const t = wbsData.find(x => x && String(x.id) === p.id); return t && t._uid ? t._uid : null; }).filter(Boolean);
    renderWbsTable();
    this.render();
  },
  // 선행 Task 칸 3개 + 고른 선행의 이름 · 상태 · 계획 종료 한 줄씩
  // 「의도한 겹침」: 일정 겹침 경고만 끔 (선행 지연 · 미완료 상태에서 시작 경고는 그대로)
  setPredOk(on) {
    const idx = this.idx();
    if (idx === -1) return;
    if (!UiH.set("wbsData", idx, "predOk", !!on, "persistChanges")) return this.render();
    if (!on) delete wbsData[idx].predOk;
    renderWbsTable();
    this.render();
  },
  _predHtml(row) {
    const chk = WBSEngine.predCheck(row, wbsData, DayUtil.rep());
    const rels = WBSEngine.preds(row);
    const inputs = [0, 1, 2].map(i => `<input type="text" class="pred-in" list="wbsPredList" value="${escapeAttr(rels[i] ? WBSEngine.predText(rels[i]) : "")}" placeholder="${i === 0 ? escapeAttr(I18N.t("WBS ID (예: 1.2 · 1.2SS+3)")) : ""}" data-change="WbsDetail.setPred" data-change-args="${UiEvents.args(i, "$value")}">`).join("");
    const relTxt = x => x.type !== "FS" || x.lag ? ` <span class="muted-text">${escapeHtml(I18N.t(WBSEngine.PRED_TYPE_LABEL[x.type]))}${x.lag ? escapeHtml(I18N.tf(" · 여유 {n}일", { n: x.lag > 0 ? "+" + x.lag : x.lag })) : ""}</span>` : "";
    const opts = wbsData.filter(t => t !== row).map(t => `<option value="${escapeAttr(t.id)}" data-i18n-skip>${escapeHtml(t.name || "")}</option>`).join("");
    const lines = chk.list.map(x => {
      if (x.missing) return `<div class="pred-line warn"><code>${escapeHtml(x.id)}</code> <span>${I18N.t("찾을 수 없는 Task")}</span></div>`;
      const st = DayUtil.status(x.task);
      const why = x.reasons.map(r => `<span class="pred-why">${WBSEngine.PRED_REASON[r]}</span>`).join("");
      return `<div class="pred-line${x.reasons.length ? " warn" : ""}"><code>${escapeHtml(x.id)}</code>${relTxt(x)} <span class="pred-name" data-i18n-skip>${escapeHtml(x.task.name || "")}</span>
        <span class="status-tag ${st.cssClass}">${st.label}</span> <span class="muted-text">${I18N.tf("계획 종료 {d}", { d: x.task.pEnd || "-" })}</span>${why}</div>`;
    }).join("");
    return `<div class="detail-panel-sec">
          <div class="detail-panel-sec-title">⛓ 선행 Task <span class="muted-text">(${I18N.tf("최대 {n}개 · 선택", { n: WBSEngine.PRED_MAX })})</span></div>
          <div class="pred-ins">${inputs}</div><datalist id="wbsPredList">${opts}</datalist>
          ${rels.length ? `<label class="pred-ok"><input type="checkbox"${row.predOk ? " checked" : ""} data-change="WbsDetail.setPredOk" data-change-args='["$checked"]'> ${escapeHtml(I18N.t("의도한 겹침 — 일정 단축을 위해 일부러 겹친 것 (일정 겹침 경고를 끔)"))}</label>` : ""}
          ${lines || '<div class="muted-text">먼저 끝나야 하는 Task 가 있으면 지정합니다. 늦어지면 경고만 표시합니다.</div>'}
        </div>`;
  },
  run(fnName) {
    const idx = this.idx();
    if (idx === -1) return;
    const fn = UiEvents.resolve(fnName);
    const before = new Set(wbsData);
    if (fn) fn.fn.call(fn.owner, idx);
    // 하위 · 동위 추가: 새 과업을 상세 패널에 바로 엶 (레벨 이동 · 입력을 이어서 할 수 있게)
    const added = wbsData.find(t => !before.has(t));
    if (added) { this._ref = added; this._id = String(added.id); }
    setTimeout(() => this.render(), 80);
  },
  // 순서 · 레벨 · 다른 부모 — 줄의 [↕] 와 같은 상자
  move() { const idx = this.idx(); if (idx !== -1) WbsMove.open(idx); },

  render(keepScroll) {
    const p = this._panel();
    const row = this.row();
    if (!row) return this.close();
    // 다시 그려도 입력 중이던 칸(Tab 으로 옮겨 간 칸)의 포커스 유지
    const act = document.activeElement;
    const focusKey = act && p.contains(act) ? act.getAttribute("data-change-args") : null;
    const st = DayUtil.status(row);
    const leaf = !!row.isLeaf;
    const ro = leaf ? "" : "readonly";
    const field = (label, key, type, extra = "") => `
      <label class="panel-field"><span>${label}</span>
        <input type="${type}"${RowRules.fields("wbsData").indexOf(key) !== -1 ? ' class="wbs-act"' : ""} value="${escapeAttr(row[key] === undefined || row[key] === null ? "" : String(row[key]))}" ${extra} data-change="WbsDetail.set" data-change-args="${UiEvents.args(key, "$value")}"></label>`;
    const req = (reqMasterData || []).find(r => r.id && r.id === row.reqId);
    const posts = (communicationsData || []).filter(c => c.taskId === row.id);
    const kids = (() => { const i = wbsData.indexOf(row); return leaf ? 0 : getSubtreeEndIndex(i) - i - 1; })();
    const pp = Math.max(0, Math.min(100, parseFloat(String(row.pProg)) || 0)), ap = Math.max(0, Math.min(100, parseFloat(String(row.aProg)) || 0));
    const due = row.pEnd && ap < 100 ? DayUtil.dueText(row.pEnd) : "";
    const html = `
      <div class="detail-panel-head">
        <div class="detail-panel-title">
          <span class="lvl-badge lvl-${row.level}">L${row.level}</span>
          <code>${escapeHtml(row.id)}</code>
          <span class="status-tag ${st.cssClass}">${st.label}</span>
        </div>
        <div class="detail-panel-nav">
          <button type="button" class="btn btn-xs lock-keep" data-click="WbsDetail.step" data-click-args="${UiEvents.args(-1)}" title="이전 Task">▲</button>
          <button type="button" class="btn btn-xs lock-keep" data-click="WbsDetail.step" data-click-args="${UiEvents.args(1)}" title="다음 Task">▼</button>
          <button type="button" class="btn btn-xs btn-ico lock-keep" data-btn="close" data-click="WbsDetail.close" title="닫기 (Esc)">✕</button>
        </div>
      </div>
      <div class="detail-panel-body">
        <label class="panel-field panel-field-wide"><span>Task명</span>
          <textarea rows="2"${Permission.canEditUpper(row.level) ? "" : " readonly"} data-change="WbsDetail.set" data-change-args="${UiEvents.args("name", "$value")}">${escapeHtml(row.name || "")}</textarea></label>
        <div class="detail-panel-meta">
          <span data-i18n-skip>🏢 ${escapeHtml(row.system || "-")}</span>
          <span>${leaf ? "최하위 Task" : `상위 Task · 하위 ${kids}개`}</span>
          ${due ? `<span class="due-tag${DayUtil.daysLeft(row.pEnd) < 0 ? " late" : ""}">계획종료 ${due}</span>` : ""}
        </div>
        <div class="panel-progress">
          <div class="panel-progress-row"><span>계획</span><div class="panel-bar"><i style="width:${pp}%"></i></div><b>${pp}%</b></div>
          <div class="panel-progress-row actual"><span>실적</span><div class="panel-bar"><i style="width:${ap}%"></i></div><b>${ap}%</b></div>
        </div>
        <div class="panel-grid2">
          ${field(WbsCols.label("pStart"), "pStart", "date", ro)}
          ${field(WbsCols.label("pEnd"), "pEnd", "date", ro)}
          ${field(WbsCols.label("aStart"), "aStart", "date", ro)}
          ${field(WbsCols.label("aEnd"), "aEnd", "date", ro)}
          ${field("실적 진척률(%)", "aProg", "number", `min="0" max="100" ${ro}`)}
          ${(() => {
          const isAuto = WBSEngine.weightMode() !== "MANUAL";
          const basisLbl = (projectConfig.progressBasis === "BUSINESS") ? "영업일" : "달력일";
          const daysTxt = `${typeof row._effDays === "number" ? row._effDays : 0}`;
          const adjTxt = `${(typeof row._adjPct === "number" ? row._adjPct : 0).toFixed(2)}%`;
          const scoreBlock = !isAuto
            ? field("수동 가중치(%)", "weight", "number", `min="0" step="0.1"${WbsWeight.warnMap().has(row) ? ` class="weight-warn"` : ""}`)
            : (row.level <= 2
              ? `<div class="dp-field"><label>단계 가중치 (같은 서브시스템 · 같은 레벨끼리 비율)</label><input type="number" min="0" step="0.1" placeholder="1"${Permission.canEditUpper(row.level) ? "" : ` readonly title="${escapeAttr(WbsWeight.phaseTip())}"`} value="${row.weight === undefined || row.weight === null ? "" : escapeAttr(String(row.weight))}" data-change="WbsDetail.set" data-change-args="${UiEvents.args("phaseWeight", "$value")}"></div>`
            : row.isLeaf
              ? `<div class="dp-field"><label>가중치 (기본 1.00 · 0.25 단위 / 제외 0.00)</label><input type="number" min="0" step="0.25" value="${WBSEngine.scoreOf(row).toFixed(2)}" data-change="WbsDetail.set" data-change-args="${UiEvents.args("weightScore", "$value")}"></div>`
              : `<div class="dp-field"><label>가중치 (하위 합계)</label><input type="text" value="${(typeof row._sumWeight === "number" ? row._sumWeight : 0).toFixed(2)}" readonly></div>`);
          // L2 = 단계: 어느 표준 단계와 연결됐는지 (고치기는 단계 매핑 창 — 서브시스템 단위로 1:1 확인)
          const ph = row.level === 2 ? WBSEngine.phaseOfL2(row) : null;
          const phaseBlock = row.level === 2 ? `<div class="dp-field"><label>표준 단계</label><div class="u-flex u-gap-6 u-ai-center"><input type="text" value="${escapeHtml(ph ? ph.name : I18N.t("연결 안 됨"))}" readonly${ph ? "" : ` class="weight-warn"`}><button type="button" class="btn btn-sm" data-click="WbsPhaseMap.open" data-click-args="${UiEvents.args(row.system)}">🧭 단계 매핑</button></div></div>` : "";
          return phaseBlock + `<div class="dp-field"><label>소요일수 (${basisLbl})</label><input type="text" value="${daysTxt}" readonly></div>`
            + scoreBlock
            + `<div class="dp-field"><label>보정가중치(%) · 전체 합 100%</label><input type="text" value="${adjTxt}" readonly title="서브시스템 × 단계 × (소요일수 × 가중치) 통합 반영 비율"></div>`;
        })()}
          ${field(WbsCols.label("reqId"), "reqId", "text")}
          ${field(WbsCols.label("owner"), "owner", "text", `list="wbsOwnerList" maxlength="40" title="목록에서 고르거나 직접 입력 (1명)${leaf ? "" : " — 하위 Task 에도 자동 지정"}"`)}
          ${field(WbsCols.label("output"), "output", "text")}
        </div>
        ${BaselineUI.taskHtml(row)}
        ${RecordPanel.updHtml(row)}
        ${this._predHtml(row)}
        ${DepList.taskSection(row)}
        ${leaf ? "" : '<div class="panel-note">상위 Task 의 일정·진척률은 하위 Task 에서 자동으로 합산됩니다.</div>'}
        <div class="detail-panel-actions">
          <button type="button" class="btn btn-sm wbs-fill-btn" data-btn="warn" data-click="WbsDetail.run" data-click-args="${UiEvents.args("fillRowActualFromPlan")}" ${leaf ? "" : "disabled"}>⚡ 계획을 실적에 반영</button>
          <button type="button" class="btn btn-sm" data-btn="add" data-click="WbsDetail.run" data-click-args="${UiEvents.args("addChildTask")}" ${row.level >= 5 ? "disabled" : ""}>+ 하위</button>
          <button type="button" class="btn btn-sm" data-btn="add" data-click="WbsDetail.run" data-click-args="${UiEvents.args("addSiblingTask")}">+ 동위</button>
          <button type="button" class="btn btn-sm" data-click="WbsDetail.move" title="순서 · 레벨 · 다른 부모 (하위 Task 함께, Alt+↑↓ · Alt+←→)" ${WbsMove.movable(row) ? "" : "disabled"}>↕ 이동</button>
        </div>
        <div class="detail-panel-sec">
          <div class="detail-panel-sec-title">🔗 연결된 요구사항</div>
          ${req ? `<button type="button" class="panel-link" data-click="CheckList.reveal" data-click-args="${UiEvents.args("tab-req", req.id)}"><span><code>${escapeHtml(req.id)}</code> · ${escapeHtml(req.status || "")}</span><span data-i18n-skip>${escapeHtml(req.name || "")}</span></button>`
            : `<div class="muted-text">${row.reqId ? `요구사항 [${escapeHtml(row.reqId)}] 을 찾을 수 없습니다.` : "REQ ID 를 입력하면 연결됩니다."}</div>`}
        </div>
        <div class="detail-panel-sec">
          <div class="detail-panel-sec-title">💬 이 Task 소통 글 (${posts.length})</div>
          ${posts.length ? posts.slice(0, 5).map(c => `<div class="panel-post"><b data-i18n-skip>${escapeHtml(c.author || "")}</b> <span class="muted-text">${escapeHtml(c.date || "")}</span><div data-i18n-skip>${escapeHtml(TextUtil.cut(c.title || c.content || "", 80))}</div></div>`).join("")
            : '<div class="muted-text">등록된 글이 없습니다.</div>'}
        </div>
      </div>`;
    // 멤버(허용 칸만): 계획 · 구조 칸과 단추는 잠그고, 자기 담당 Task 의 실적 칸만 열어 둠 (WBS 표와 같은 규칙 — wbsLockRow)
    const canAct = Permission.canEditActual(row);
    p.innerHTML = !Permission.canEditPlan(row) ? wbsLockRow(html, canAct) : canAct ? html : wbsLockActual(html);
    p.hidden = false;
    document.body.classList.add("wbs-detail-open");
    ButtonStandard.apply(p);
    I18N.translateTree(p);
    if (focusKey) {
      const el = Array.prototype.find.call(p.querySelectorAll("[data-change-args]"), x => x.getAttribute("data-change-args") === focusKey);
      if (el) el.focus();
    }
    this.markRow();
  },
  // fromDraw: 보이는 줄을 다시 그린 직후 표시만 다시 (스크롤은 건드리지 않음)
  markRow(fromDraw) {
    document.querySelectorAll("#wbsTableBody tr.row-selected").forEach(r => r.classList.remove("row-selected"));
    if (this._id === null) return;
    const tr = /** @type {HTMLElement} */ (document.querySelector(`#wbsTableBody tr[data-wbs-id="${CSS.escape(this._id)}"]`));
    if (!tr && !fromDraw) { WbsVirtual.reveal(this._id); return; }   // 화면 밖 줄 — 그 줄로 스크롤하면 다시 그려지며 표시됨
    if (tr && Date.now() - (this._flashAt || 0) < 900) tr.classList.add("row-flash");
    else document.querySelectorAll("#wbsTableBody tr.row-flash").forEach(r => r.classList.remove("row-flash"));
    if (tr && fromDraw) { tr.classList.add("row-selected"); return; }
    if (tr) {
      tr.classList.add("row-selected");
      const box = tr.closest(".table-container");
      if (box) {
        const top = tr.offsetTop, h = box.clientHeight;
        if (top < box.scrollTop || top > box.scrollTop + h - 40) box.scrollTop = Math.max(0, top - h / 3);
      }
    }
  },
  // 표가 다시 그려진 뒤 (renderWbsTable 끝에서 호출)
  afterTable() {
    if (!this.isOpen()) return;
    if (!this.row()) return this.close();
    this.render(true);
  }
};

// [Project Mgmt] 간트 · 공휴일 표 · WBS 템플릿
function renderGantt() {
  {
    GanttRenderer.render(wbsData, projectConfig.holidays);
  }
}

function renderHolidays() {
  const tbody = document.querySelector("#holidayTable tbody");
  if (!tbody) return;

  const filter = document.getElementById("holidayTypeFilter") ? document.getElementById("holidayTypeFilter").value : "ALL";
  const items = projectConfig.holidays.map((h, i) => ({ h, i })).filter(({ h }) => !(filter === "CUSTOM" && h.type !== "CUSTOM") && !(filter === "NATIONAL" && h.type !== "NATIONAL"));
  // 행 그리기는 공통 목록 엔진(VList)
  VList.render(tbody, items, { key: x => x.h.date + ":" + x.h.name, row: ({ h, i }) => {

    const dayName = WBSEngine.getDayOfWeekText(h.date);
    const typeBadge = h.type === "CUSTOM"
      ? `<span class="status-tag tag-progress u-fs-2xs">지정 휴일</span>`
      : `<span class="status-tag tag-completed u-fs-2xs">법정공휴일</span>`;

    return `
      <tr>
        <td>${typeBadge}</td>
        <td><input type="text" value="${escapeHtml(h.name)}" data-change="UiH.set" data-change-args="${UiEvents.args("projectConfig.holidays", i, "name", "$value", "persistChanges")}"></td>
        <td>
          <div class="date-input-wrap">
            <input type="date" value="${h.date}" data-change="UiH.set" data-change-args="${UiEvents.args("projectConfig.holidays", i, "date", "$value", "renderHolidays", "rebuildAll")}">
            <span class="day-of-week-tag ${dayName === "토" ? "day-sat" : (dayName === "일" ? "day-sun" : "")}">(${dayName})</span>
          </div>
        </td>
        <td>${ButtonStandard.del("UiH.removeAt", UiEvents.args("projectConfig.holidays", i, "renderHolidays", "rebuildAll"))}</td>
      </tr>
    `;
  } });
}

function addCustomHolidayRow() {
  projectConfig.holidays.push({ type: "CUSTOM", name: "멤버 특별휴일", date: projectConfig.reportDate });
  renderHolidays();
  rebuildAll();
}

function saveConfig() {
  projectConfig.weekStartDay = parseInt(document.getElementById("cfgWeekStartDay").value, 10);
  rebuildAll();
}

// =============================================================================
// 서브시스템별 WBS 템플릿 추가
//  - 기준정보에 등록된 서브시스템만 선택 (이전: 이름을 직접 입력하면 서브시스템이 자동 등록됨)
//  - 템플릿은 서브시스템 유형에 맞게 자동 선택 (SDLC → 지정한 SDLC 단계 / REQ → 개선과제 단계), 다른 템플릿도 선택 가능
//  - 단계별 계획 기간은 프로젝트 기간을 가중치 비율로 나눠 자동 지정 (이전: 2026년 고정 날짜)
//  - 이미 WBS 가 있으면 추가(Append: 기존 L1 아래에 덧붙임) 또는 교체(Replace: 기존 과업 삭제 후 새로 생성) 선택
// =============================================================================
var WbsTemplate = {
  metas() { return (subsystemsMeta || []).filter(m => m && (m.name || m.code)); },
  sysKey(m) { return String(m.name || m.code).trim(); },
  existing(sys) { return wbsData.filter(t => String(t.system || "").trim() === sys); },
  // 복사 원본: 화면 자료에 있으면 그것, 없으면(담당 서브시스템만 보는 사용자) 서버에서 받은 구조 (_struct)
  _struct: {},
  source(sys) { const ex = this.existing(sys); return ex.length ? ex : (this._struct[sys] || []); },
  hasWbs(sys) { return this.existing(sys).length > 0 || WbsRef.rows.some(r => String(r.system || "").trim() === sys && (parseInt(r.level, 10) || 1) === 1); },
  async fetchStruct(sys) {
    if (this.existing(sys).length || this._struct[sys]) return true;
    const res = await ServerBackend.request("/api/wbs/structure", { system: sys });
    if (!res.ok) { showToast(I18N.tf("⚠️ [{s}] WBS 구조를 받지 못했습니다: {m}", { s: sys, m: res.message || "" }), "error"); return false; }
    this._struct[sys] = res.rows || [];
    return true;
  },
  _val(id) { const el = document.getElementById(id); return el ? el.value : ""; },
  mode() { const r = document.querySelector('input[name="tplMode"]:checked'); return r ? r.value : "append"; },

  open(preset) {
    const sel = document.getElementById("tplSystemSelect");
    const list = this.metas();
    const cur = preset || this._val("wbsSubsystemFilter");
    sel.innerHTML = list.map(m => {
      const k = this.sysKey(m);
      const n = this.existing(k).length;
      return `<option value="${escapeAttr(k)}" ${k === cur ? "selected" : ""}>${escapeHtml(k)}${m.domain ? ` · ${escapeHtml(m.domain)}` : ""} (${m.type === "REQ" ? "개선 REQ" : "SDLC"})${n ? ` — 기존 과업 ${n}개` : " — 과업 없음"}</option>`;
    }).join("");
    document.getElementById("tplNoSystem").hidden = list.length > 0;
    sel.disabled = !list.length;
    const radio = document.querySelector('input[name="tplMode"][value="append"]');
    if (radio) radio.checked = true;
    this.render();
    const m = document.getElementById("templateModal");
    m.style.display = "flex";
    ButtonStandard.apply(m);
    I18N.translateTree(m);
  },
  close() { document.getElementById("templateModal").style.display = "none"; },
  goMaster() { this.close(); GShell.go("tab-master"); },

  // 서브시스템을 바꾸면 템플릿 선택지와 기존 과업 안내를 다시 표시
  render() {
    const sys = this._val("tplSystemSelect");
    const meta = this.metas().find(m => this.sysKey(m) === sys);
    const tsel = document.getElementById("tplTypeSelect");
    const opts = WBSEngine.getActiveSdlcList().map(sp => [`SDLC:${sp.code}`, `SDLC · ${sp.name}`]);
    if (meta && meta.type !== "REQ" && meta.sdlcCode && !opts.some(o => o[0] === `SDLC:${meta.sdlcCode}`)) {
      const sp = WBSEngine.getSdlcSpecByCode(meta.sdlcCode);
      opts.unshift([`SDLC:${sp.code}`, `SDLC · ${sp.name}`]);
    }
    opts.push(["REQ", "개선(REQ) 단계 · 프로젝트 설정의 개선과제 공정 단계"]);
    const def = !meta ? "" : meta.type === "REQ" ? "REQ" : `SDLC:${meta.sdlcCode || (opts[0] && opts[0][0].slice(5))}`;
    // 다른 서브시스템의 WBS 복사 (WBS 가 있는 서브시스템만). 상위 레벨을 못 바꾸는 사람(PL · 멤버)은 「하위 Task 만 복사」만
    const upper = Permission.canEditUpper(1);
    const others = this.metas().map(m => this.sysKey(m)).filter(k => k !== sys && this.hasWbs(k));
    const copies = upper ? others.map(k => [`COPY:${k}`, I18N.tf("{s} 의 WBS 복사", { s: k })]) : [];
    const lows = others.map(k => [`LOW:${k}`, I18N.tf("{s} 의 하위 Task 만 복사 (단계 이름이 같은 곳에)", { s: k })]);
    const optHtml = list => list.map(([v, l]) => `<option value="${escapeAttr(v)}" ${v === def ? "selected" : ""}>${escapeHtml(v === def ? I18N.tf("{a} (서브시스템 설정)", { a: I18N.t(l) }) : I18N.t(l))}</option>`).join("");
    tsel.innerHTML = (upper ? `<optgroup label="표준 단계 템플릿 (프로젝트 설정)">${optHtml(opts)}</optgroup>` : "")
      + (copies.length ? `<optgroup label="다른 서브시스템 WBS 복사">${optHtml(copies)}</optgroup>` : "")
      + (lows.length ? `<optgroup label="다른 서브시스템 하위 Task 복사">${optHtml(lows)}</optgroup>` : "");
    tsel.disabled = !meta;
    const n = sys ? this.existing(sys).length : 0;
    document.getElementById("tplExisting").hidden = !n;
    document.getElementById("tplExistingCount").textContent = n;
    this.onType();
    I18N.translateTree(document.getElementById("templateModal"));
  },

  phases(type) {
    if (type === "REQ") {
      const ph = ReqPhaseManager.getPhases();
      return { label: "개선(REQ)", phases: ph };
    }
    const sp = WBSEngine.getSdlcSpecByCode(String(type || "").replace(/^SDLC:/, ""));
    return { label: sp.name, phases: sp.phases || [] };
  },

  // 프로젝트 기간을 단계 가중치 비율로 나눈 계획 기간
  schedule(phases) {
    const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const s = new Date((projectConfig.projectStartDate || projectConfig.reportDate || iso(new Date())) + "T00:00:00");
    let e = new Date((projectConfig.projectEndDate || "") + "T00:00:00");
    if (isNaN(e) || e < s) { e = new Date(s); e.setMonth(e.getMonth() + 6); }
    const days = Math.max(phases.length, DayUtil.diff(DayUtil.iso(s), DayUtil.iso(e)) + 1);
    const total = phases.reduce((a, p) => a + (parseFloat(p.weight) || 1), 0) || 1;   // debt-ok: 기간을 나누는 비율 (가중치가 없는 단계도 1)
    let cur = new Date(s), acc = 0;
    return phases.map((p, i) => {
      acc += parseFloat(p.weight) || 1;
      // 기준정보(SDLC · 개선 공정)에 단계 계획 시작 · 종료일이 있으면 그 일정 그대로
      if (/^\d{4}-\d{2}-\d{2}$/.test(p.pStart || "") && /^\d{4}-\d{2}-\d{2}$/.test(p.pEnd || "") && p.pStart <= p.pEnd) {
        cur = new Date(new Date(p.pEnd + "T00:00:00").getTime() + 86400000);
        return [p.pStart, p.pEnd];
      }
      const end = i === phases.length - 1 ? new Date(e) : new Date(s.getTime() + (Math.round(days * acc / total) - 1) * 86400000);
      // 시작일은 다음 평일, 종료일은 이전 평일로 (주말·공휴일 제외, 단계 기간을 벗어나지 않게)
      const hol = projectConfig.holidays || [];
      const st = WBSEngine.getNextWorkingDay(iso(cur), hol, iso(end < cur ? cur : end));
      let en = new Date(end < cur ? cur : end);
      for (let g = 0; g < 10 && WBSEngine.isHoliday(iso(en), hol) && iso(en) > st; g++) en.setDate(en.getDate() - 1);
      const r = [st, iso(en)];
      cur = new Date((end < cur ? cur : end).getTime() + 86400000);
      return r;
    });
  },

  // 서브시스템의 기본 담당자: 그 서브시스템 총괄리더(여럿이면 먼저 조회된 사람)
  //   → 없으면 그 서브시스템 담당 작업자 → 전체 담당 총괄리더 순
  leadOf(sys) {
    // 이 프로젝트에서의 역할 · 담당 서브시스템 (작업자 정보는 프로젝트별 — projectRoles)
    const users = (projectUsers).filter(u => u && u.name);
    const eff = u => (ProjectContext.effective ? ProjectContext.effective(u) : u);
    const role = u => (AuthManager.normalizeRole(eff(u).role));
    const of = u => String(eff(u).subsystem || "").trim();
    const mine = u => of(u) && !SubsysList.isAll(of(u)) && SubsysList.has(of(u), sys);
    const hit = users.find(u => role(u) === "LEAD" && mine(u))
      || users.find(u => mine(u) && role(u) !== "SYS_ADMIN")
      || users.find(u => role(u) === "LEAD" && (of(u) === "ALL" || of(u) === ""));
    return hit ? hit.empNo : "";   // 담당자 칸은 멤버 ID (화면은 Who.name)
  },

  build(sys, type, withRoot) {
    if (String(type).startsWith("COPY:")) return this.buildCopy(sys, String(type).slice(5), withRoot);
    if (String(type).startsWith("LOW:")) return this.buildLow(sys, String(type).slice(4)).rows;
    const t = this.phases(type);
    const slots = this.schedule(t.phases);
    const owner = this.leadOf(sys);
    const starts = slots.map(x => x[0]).sort(), ends = slots.map(x => x[1]).sort();
    const base = { id: "", system: sys, reqId: "", aStart: "", aEnd: "", pProg: 0, aProg: 0, output: "", owner };  // 산출물은 비워 둠
    const rows = [];
    if (withRoot) {
      rows.push(Object.assign({}, base, { level: 1, name: `${sys} ${type === "REQ" ? "개선 Task" : "구축"} (${t.label})`, weight: 100,
        pStart: starts[0] || "", pEnd: ends[ends.length - 1] || "" }));
    }
    // 가중치: 서브시스템 100 기준 — 단계(L2)는 단계 가중치 비율로 100 을 나누고, 세부 과업(L3)은 단계 가중치를 반씩
    const l2w = WbsWeight._split(100, t.phases.map(p => isNaN(parseFloat(p.weight)) ? 1 : parseFloat(p.weight)));
    t.phases.forEach((p, i) => {
      const name = p.name || p.taskName || `단계 ${i + 1}`;
      rows.push(Object.assign({}, base, { level: 2, name, phaseKey: WBSEngine.phaseKey(p), weight: l2w[i], pStart: slots[i][0], pEnd: slots[i][1] }));
      // 단계(L2)마다 세부 과업(L3) 2개 — 계획 일정은 단계와 같게
      const l3w = WbsWeight._split(l2w[i], [1, 1]);
      [1, 2].forEach(n => rows.push(Object.assign({}, base, { level: 3, name: `${name} 세부 Task ${n}`, weight: l3w[n - 1], pStart: slots[i][0], pEnd: slots[i][1] })));
    });
    return rows;
  },

  // 다른 서브시스템의 WBS 복사: 구조 · 과업명 · 가중치 · 계획 일정 · 산출물은 그대로, 실적은 비우고 담당자는 대상 서브시스템 총괄리더로
  // 복사할 가중치: 원본 칸 그대로 (자동 모드의 L3 이하에 「기간 × 점수」를 넣지 않음 — 레벨을 올리면 그 값이 단계 몫이 됨)
  copyW(t) { return (parseInt(t.level, 10) || 1) <= 2 ? WBSEngine.manualWOf(t) : t.weight; },
  buildCopy(sys, src, withRoot) {
    const owner = this.leadOf(sys);
    const rename = n => String(n || "").split(src).join(sys);
    return this.source(src).filter(t => withRoot || (parseInt(t.level, 10) || 1) !== 1).map(t => ({
      id: "", level: parseInt(t.level, 10) || 1, system: sys, name: rename(t.name), weight: this.copyW(t), weightScore: t.weightScore, reqId: "",
      pStart: t.pStart || "", pEnd: t.pEnd || "", aStart: "", aEnd: "", pProg: 0, aProg: 0, output: t.output || "", owner
    }));
  },

  // 하위 Task 만 복사: 원본의 상위 레벨(1 ~ N) 이름 경로가 대상과 같은 곳마다, 그 아래 Task 를 대상의 같은 행 밑에 덧붙임
  //  (원본 서브시스템 이름은 대상 이름으로 바꿔 비교). 상위 레벨은 만들지 않음 → PL · 멤버도 씀. 실적은 비우고 담당자는 대상 PL
  buildLow(sys, src) {
    const N = Permission.upperLevel(), owner = this.leadOf(sys), rename = n => String(n || "").split(src).join(sys);
    const lvl = t => parseInt(t.level, 10) || 1;
    const pathKeys = rows => {   // 행마다 상위 레벨 이름 경로 ("L1|L2")
      const stack = [], out = [];
      rows.forEach(t => { const l = lvl(t); stack.length = l - 1; stack[l - 1] = String(t.name || "").trim(); out.push(stack.slice(0, Math.min(l, N)).join("|")); });
      return out;
    };
    const dst = this.existing(sys), dKeys = pathKeys(dst.map(t => Object.assign({}, t))), anchors = new Map();
    dst.forEach((t, i) => { if (lvl(t) === N) anchors.set(dKeys[i], t); });
    const srcRows = this.source(src).map(t => Object.assign({}, t, { name: rename(t.name) })), sKeys = pathKeys(srcRows);
    const groups = new Map();   // 대상 행 → 붙일 행들
    srcRows.forEach((t, i) => {
      if (lvl(t) <= N) return;
      const a = anchors.get(sKeys[i]);
      if (!a) return;
      if (!groups.has(a)) groups.set(a, []);
      groups.get(a).push({ id: "", level: lvl(t), system: sys, name: t.name, weight: this.copyW(t), weightScore: t.weightScore, reqId: "",
        pStart: t.pStart || "", pEnd: t.pEnd || "", aStart: "", aEnd: "", pProg: 0, aProg: 0, output: t.output || "", owner });
    });
    const missed = [...new Set(srcRows.map((t, i) => lvl(t) === N ? sKeys[i] : null).filter(k => k && !anchors.has(k)))];
    return { groups, missed, rows: [].concat(...groups.values()) };
  },

  // 추가(Append) 시 기존 L1 이 있으면 단계 과업만 덧붙임
  _plan() {
    const sys = this._val("tplSystemSelect"), type = this._val("tplTypeSelect");
    if (!sys || !type) return null;
    const ex = this.existing(sys);
    if (String(type).startsWith("LOW:")) {
      const low = this.buildLow(sys, String(type).slice(4));
      return { sys, type, ex, mode: "low", rows: low.rows, low };
    }
    const mode = ex.length ? this.mode() : "new";
    const hasRoot = ex.some(t => (parseInt(t.level, 10) || 1) === 1);
    const all = this.build(sys, type, mode !== "append" || !hasRoot), add = mode === "append" ? this._newPhases(all, ex) : { rows: all, had: [] };
    return { sys, type, ex, mode, rows: add.rows, had: add.had };
  },
  // 덧붙일 때 이미 있는 단계(같은 표준 단계이거나 같은 이름)는 하위까지 뺌 — 단계는 표준 단계와 1:1 이라 두 벌이 되면 안 됨
  _newPhases(rows, ex) {
    const text = v => String(v || "").replace(/\s/g, ""), l2 = ex.filter(t => (parseInt(t.level, 10) || 1) === 2);
    const names = new Set(l2.map(t => text(t.name))), keys = new Set(l2.map(t => t.phaseKey).filter(Boolean)), had = [];
    let skip = false;
    const out = rows.filter(r => {
      if (r.level <= 2) skip = r.level === 2 && (names.has(text(r.name)) || keys.has(r.phaseKey));
      if (skip && r.level === 2) had.push(r.name);
      return !skip;
    });
    return { rows: out, had };
  },

  // 복사 원본이 화면에 없으면(담당 서브시스템만 보는 사용자) 서버에서 구조를 받은 뒤 미리 보기
  async onType() {
    const t = this._val("tplTypeSelect"), m = /^(COPY|LOW):(.+)$/.exec(t || "");
    if (m && !(await this.fetchStruct(m[2]))) return;
    this.renderPreview();
  },
  renderPreview() {
    const body = document.getElementById("tplPreviewBody");
    const note = document.getElementById("tplPreviewNote");
    const btn = document.getElementById("tplApplyBtn");
    const plan = this._plan();
    if (!plan) { body.innerHTML = ""; note.textContent = ""; btn.disabled = true; return; }
    body.innerHTML = plan.rows.map(r => `<tr><td><span class="lvl-badge lvl-${r.level}">L${r.level}</span></td><td style="padding-left:${(r.level - 1) * 14 + 6}px;">${escapeHtml(r.name)}</td><td class="u-tr">${r.weight}</td><td>${r.pStart} ~ ${r.pEnd}</td><td>${escapeHtml(r.output)}</td></tr>`).join("");
    note.textContent = plan.mode === "low" ? I18N.tf("— 단계 {a}곳 아래에 하위 Task {n}개 추가 (이름이 맞지 않는 단계 {m}곳은 건너뜀)", { a: plan.low.groups.size, n: plan.rows.length, m: plan.low.missed.length })
      : plan.mode === "replace" ? `— 기존 ${plan.ex.length}개 삭제 후 ${plan.rows.length}개 생성`
      : plan.mode === "append" ? `— 기존 ${plan.ex.length}개 뒤에 ${plan.rows.length}개 추가` : `— ${plan.rows.length}개 생성`;
    if (plan.had && plan.had.length) note.textContent += " · " + I18N.tf("이미 있는 단계 {n}개는 건너뜀: {v}", { n: plan.had.length, v: plan.had.join(", ") });
    const copy = String(plan.type).startsWith("COPY:");
    const lead = this.leadOf(plan.sys);
    note.textContent += ` · 담당자: ${lead ? Who.name(lead) : "(지정할 PL 없음 — 비워 둠)"}`;
    btn.textContent = plan.mode === "replace" ? "♻️ 교체 실행" : copy ? "➕ WBS 복사" : "➕ 템플릿 추가";
    btn.setAttribute("data-btn", plan.mode === "replace" ? "danger" : "add");
    btn.disabled = !plan.rows.length;
    ButtonStandard.apply(btn.parentNode);
    { I18N.translateTree(body); I18N.translateTree(note.parentNode); I18N.translateTree(btn.parentNode); }
  },

  apply() {
    const plan = this._plan();
    if (!plan) return showToast("대상 서브시스템을 선택하세요.");
    if (plan.mode !== "low" && wbsUpperBlocked(1)) return;   // 템플릿 · 복사는 단계(상위 레벨)를 만듦 — 하위 Task 만 복사는 그대로
    if (!Permission.canWriteSubsystem(plan.sys)) {
      return showToast(`⚠️ [${plan.sys}] 서브시스템의 WBS 를 바꿀 권한이 없습니다.`);
    }
    const run = () => {
      if (plan.mode === "low") {
        // 뒤쪽 단계부터 넣어야 앞쪽 위치가 밀리지 않음
        [...plan.low.groups.entries()].map(([a, rows]) => [wbsData.indexOf(a), rows]).filter(x => x[0] !== -1).sort((x, y) => y[0] - x[0])
          .forEach(([i, rows]) => wbsData.splice(getSubtreeEndIndex(i), 0, ...rows));   // 그 단계의 하위 묶음 끝 (getSubtreeEndIndex = 끝 다음 칸)
        this.close();
        rebuildAll();
        showToast(I18N.tf("✅ [{s}] 단계 {a}곳 아래에 [{src}] 하위 Task {n}개를 복사했습니다.", { s: plan.sys, a: plan.low.groups.size, src: String(plan.type).slice(4), n: plan.rows.length }));
        // 수동 가중치: 형제 합이 상위와 맞지 않게 되면 바로 알림 (자동 모드는 소요일수 × 점수라 맞출 것이 없음)
        const bad = WbsWeight.check(wbsData.filter(t => t.system === plan.sys)).groups.length;
        if (bad) showToast(I18N.tf("⚠️ 복사한 단계 {n}곳의 가중치 합이 상위와 맞지 않습니다 — [가중치 맞추기]로 비율대로 맞추세요.", { n: bad }), "warning");
        return;
      }
      if (plan.mode === "replace") {
        for (let i = wbsData.length - 1; i >= 0; i--) if (String(wbsData[i].system || "").trim() === plan.sys) wbsData.splice(i, 1);
        forgetWbsTasks(plan.ex);
      }
      // 같은 서브시스템 과업 묶음의 끝에 넣음 (정렬·재채번은 rebuildAll 에서 처리)
      let at = -1;
      wbsData.forEach((t, i) => { if (String(t.system || "").trim() === plan.sys) at = i; });
      if (at === -1) wbsData.push(...plan.rows); else wbsData.splice(at + 1, 0, ...plan.rows);
      this.close();
      WbsWeight.linkPhases([plan.sys]);   // 새 단계(L2) ↔ 표준 단계 — 엑셀 올리기와 같게
      rebuildAll();
      WbsPhaseMap.check([plan.sys]);
      const fl = document.getElementById("wbsSubsystemFilter");
      if (fl && [...fl.options].some(o => o.value === plan.sys)) { fl.value = plan.sys; renderWbsTable(); }
      const what = String(plan.type).startsWith("COPY:") ? `[${String(plan.type).slice(5)}] WBS 복사본` : "템플릿";
      showToast(plan.mode === "replace" ? `♻️ [${plan.sys}] WBS 를 ${what}(으)로 교체했습니다. (기존 ${plan.ex.length}개 삭제, ${plan.rows.length}개 생성)`
        : `✅ [${plan.sys}] WBS 에 ${what} Task ${plan.rows.length}개를 추가했습니다.`);
    };
    if (plan.mode === "replace") {
      openConfirmDialog(`⚠️ [${plan.sys}] 서브시스템의 기존 WBS Task ${plan.ex.length}개(입력한 실적·진척률 포함)를 모두 지우고 템플릿 Task ${plan.rows.length}개로 교체합니다.\n계속하시겠습니까?`, run, { ok: "삭제하고 교체", kind: "danger" });
    } else run();
  }
};

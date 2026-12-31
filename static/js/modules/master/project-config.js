// [Project Mgmt] 기준정보: 프로젝트 기본 설정 · ID 규칙
// -------------------------------------------------------------
// 프로젝트 기본 설정 및 대한민국 공휴일 생성기
// -------------------------------------------------------------
// 새 프로젝트 설정의 처음 값은 여기 한 곳 — 처음 실행 · 프로젝트 초기화 · 완전 초기화가 같은 값에서 시작
//  ID 규칙(idPrefixConfig)은 비워 둠: 고르지 않은 칸은 IdRules.KINDS 의 기본값
var ProjectDefaults = {
  config() {
    const year = DayUtil.year(), copy = v => JSON.parse(JSON.stringify(v));
    return {
      systemTitle: APP_VERSION.title,
      projectName: "기본 프로젝트",
      domains: ["기본분야"],
      channels: [],   // 게시판 채널은 프로젝트별 (없으면 전체 + 이 프로젝트의 서브시스템)
      customSdlcTypes: WBSEngine.DEFAULT_SDLC_ORDER.map(k => copy(WBSEngine.DEFAULT_SDLC_PRESETS[k])),
      activeSdlcCodes: ["SDLC_STD6"],
      activeReqPreset: "",
      reqSdlcPhases: copy(WBSEngine.DEFAULT_REQ_PRESETS.REQ_MFG_2027.phases),
      maxDeliverableRounds: 2,
      projectStartDate: `${year}-01-01`,
      projectEndDate: `${year}-12-31`,
      weekStartDay: 1,   // 월요일
      timezone: "",      // 비우면 app.ini · 이 PC (ProjectTimezone)
      reportDate: DayUtil.today(),
      progressBasis: "CALENDAR",
      approvalMode: APPROVALS.start,   // 승인 방식 (core/approvals.js) — 처음 값 승인 안 씀
      exportSettings: { xlsxTheme: "Navy Classic", xlsxFontSize: 10, docxTheme: "Official Navy", docxFontSize: 10, docxFont: "맑은 고딕" },
      idPrefixConfig: {},
      holidays: [],
      milestones: []
    };
  }
};
window.ProjectDefaults = ProjectDefaults;
/** @type {Record<string, any>} */
let projectConfig = ProjectDefaults.config();

// 시스템 타이틀: 화면 왼쪽 위 · 멤버 선택 화면 · 브라우저 탭 이름 — 프로젝트와 무관하게 하나 (Admin > 시스템 설정, 비우면 프로그램 이름)
var SystemTitle = {
  KEY: "IOSTAR_SYSTEM_TITLE",
  // 예전 판 이름(Standalone · PM Hub · AX …)으로 남은 값은 지금 판 이름으로 보임
  OLD: /Standalone|AX[ _]Project|AX_PMYS|^PM Hub$/i,
  // 값은 설정 약속 backend().systemTitle / setSystemTitle (SimpleL 브라우저 · 작업 폴더 설정 파일 / Workgroup 서버 — 모든 멤버 같음)
  get() { const v = String(SyncManager.backend().systemTitle() || "").trim(); return this.OLD.test(v) ? "" : v; },
  text() { return this.get() || APP_VERSION.name; },
  // 입력칸(Admin > 시스템 설정 — 관리자만 여는 화면) · 멤버 선택 화면 제목
  fill() {
    const el = document.getElementById("cfgSystemTitle");
    if (el) { el.placeholder = APP_VERSION.name; if (document.activeElement !== el) el.value = this.get(); }
    document.querySelectorAll(".login-card-brand-name").forEach(n => { n.textContent = this.text(); });
  },
  async save() {
    const el = document.getElementById("cfgSystemTitle");
    const v = el ? TextUtil.cut(el.value.trim(), 40) : "";
    const res = await SyncManager.backend().setSystemTitle(v);
    if (!res.ok) return showToast("❌ 시스템 타이틀 저장 실패: " + (res.error || ""));
    renderProjectTitles();
    showToast(v ? `🏷️ 시스템 타이틀을 [${v}] 로 바꿨습니다.` : "🏷️ 시스템 타이틀을 기본값으로 되돌렸습니다.");
  },
  reset() { const el = document.getElementById("cfgSystemTitle"); if (el) el.value = ""; return this.save(); }
};
window.SystemTitle = SystemTitle;

// 가입 승인 (Admin > 시스템 설정 — 칸은 Workgroup 화면에만): 켜면 스스로 가입한 멤버는 관리자 · PM 이 [가입 승인]을 눌러야 들어옴
var SignupSetting = {
  fill() { const el = document.getElementById("cfgSignupApproval"); if (el) el.value = SyncManager.backend().signupApproval() ? "1" : "0"; },
  async save(v) {
    const res = await SyncManager.backend().setSignupApproval(v === "1");
    if (!res.ok) { this.fill(); return showToast("⚠️ " + (res.error || ""), "error"); }
    showToast(v === "1" ? "✅ 가입 승인을 켰습니다 — 이제 스스로 가입한 멤버는 승인해야 들어옵니다." : "✅ 가입 승인을 껐습니다 — 스스로 가입하면 바로 조회 권한으로 들어옵니다.");
  }
};
window.SignupSetting = SignupSetting;

// 프로젝트 시간대 (프로젝트 설정 > 기본정보) — 해외 멤버도 같은 오늘 · 주차 · 지연 판정을 보도록. 비우면 app.ini timezone · 이 PC 시간
var ProjectTimezone = {
  LIST: [["", "기본 (이 PC · 서버 설정)"], ["Asia/Seoul", "한국 (UTC+9)"], ["Asia/Tokyo", "일본 (UTC+9)"], ["Asia/Shanghai", "중국 (UTC+8)"],
    ["Asia/Taipei", "대만 (UTC+8)"], ["Asia/Singapore", "싱가포르 (UTC+8)"], ["Asia/Ho_Chi_Minh", "베트남 (UTC+7)"], ["Asia/Bangkok", "태국 (UTC+7)"],
    ["Asia/Jakarta", "인도네시아 (UTC+7)"], ["Asia/Kolkata", "인도 (UTC+5:30)"], ["Europe/London", "영국 (UTC+0, 서머타임 +1)"], ["Europe/Berlin", "독일 (UTC+1, 서머타임 +2)"],
    ["America/New_York", "미국 동부 (UTC-5, 서머타임 -4)"], ["America/Los_Angeles", "미국 서부 (UTC-8, 서머타임 -7)"], ["UTC", "UTC"]],
  fill() {
    const el = document.getElementById("cfgTimezone");
    if (!el) return;
    const v = projectConfig.timezone || "";
    const list = this.LIST.some(x => x[0] === v) ? this.LIST : this.LIST.concat([[v, v]]);
    el.innerHTML = list.map(([k, l]) => `<option value="${escapeHtml(k)}">${escapeHtml(l)}</option>`).join("");
    el.value = v;
    I18N.translateTree(el);
  },
  save() {
    const el = document.getElementById("cfgTimezone");
    if (!el) return;
    projectConfig.timezone = el.value;
    rebuildAll();
    showToast(I18N.tf("🕘 프로젝트 시간대: {z} — 오늘 · 주차 · 지연 판정이 이 시간대를 따릅니다. [💾 저장]하면 기록됩니다.", { z: el.options[el.selectedIndex].text }));
  }
};
window.ProjectTimezone = ProjectTimezone;

function renderProjectTitles() {
  // 저장된 시스템 명칭의 버전 표기는 현재 프로그램 버전으로 표시
  // 시스템 명칭 변경(Project Mgmt): 이전 명칭으로 저장된 시스템 타이틀은 새 명칭으로 교체
  if (/AX[ _]Project[ _]Management|AX_PMYS|Standalone|SimpleL|Workgroup/i.test(projectConfig.systemTitle || "")) projectConfig.systemTitle = APP_VERSION.title;
  const sysTitle = APP_VERSION.title;  // 시스템 이름은 고정: Project Mgmt (협업)
  const projName = projectConfig.projectName || "프로젝트";

  const hSys = document.getElementById("headerSystemTitleText");
  const hProj = document.getElementById("headerProjectNameBadge");
  const bTitle = document.getElementById("pageBrowserTitle");
  // 머리글 제목은 제품 이름만 (버전은 옆 배지에 표시)
  if (hSys) hSys.textContent = SystemTitle.text();
  // 좁은 화면에서 제품 이름이 숨으면 로고에 마우스를 올려 봄
  const logo = document.querySelector(".g-brand .brand-logo");
  if (logo) logo.title = SystemTitle.text() + " v" + APP_VERSION.version;
  ScopePick.paint();   // 맨 위 조회 범위 (프로젝트 · 멤버마다)
  const hVer = document.getElementById("headerVersionBadge");
  if (hVer) hVer.textContent = (APP_VERSION.variant ? APP_VERSION.variant + " " : "") + "v" + APP_VERSION.version;
  // 버전은 머리말에서 빼고 사용자 메뉴에 표시
  const uVer = document.getElementById("gUserVer");
  if (uVer) uVer.textContent = `${APP_VERSION.brand || "IOSTAR-PM"} ${APP_VERSION.editionName || APP_VERSION.variant || ""} v${APP_VERSION.version}`;
  document.title = `${APP_VERSION.product || "IOSTAR-PM SimpleL"} v${APP_VERSION.version}`;
  if (hProj) hProj.textContent = projName;
  if (bTitle) bTitle.textContent = `${SystemTitle.get() || sysTitle} (${projName})`;

  SystemTitle.fill();
  const inProj = document.getElementById("cfgProjectName");
  if (inProj) inProj.value = projName;
  ProjectCode.fill();
  ProjectCode.syncList();

  // SDLC는 1-2-B 커스텀 SDLC 카드로 관리됨

  populateDeliverableRoundSelect();
}
function populateDeliverableRoundSelect() {
  const el = document.getElementById("cfgMaxDeliverableRounds");
  if (el) el.value = String(getActiveDeliverableRounds().length);
}

// 산출물 제출 차수: 줄이면 그 뒤 차수의 산출물이 지워지므로 건수를 보이고 물음
function updateMaxDeliverableRounds(newMax) {
  const maxR = Math.min(4, Math.max(1, parseInt(newMax, 10) || 2)), was = getActiveDeliverableRounds().length;
  if (maxR === was) return;
  const over = (deliverablesData || []).filter(d => (parseInt(d.round, 10) || 1) > maxR);
  if (!over.length) return applyMaxDeliverableRounds(maxR);
  populateDeliverableRoundSelect();   // 확인할 때까지 화면은 지금 값
  openConfirmDialog(I18N.tf("산출물 제출을 {n}차까지로 줄이면 {n}차 뒤의 산출물 {c}건이 지워집니다 (첨부 · 링크 포함).\n계속할까요?", { n: maxR, c: over.length }), () => applyMaxDeliverableRounds(maxR), { ok: "삭제", kind: "danger" });
}
function applyMaxDeliverableRounds(maxR) {
  projectConfig.maxDeliverableRounds = maxR;
  deliverablesData = (deliverablesData || []).filter(d => (parseInt(d.round, 10) || 1) <= maxR);
  if (Array.isArray(standardDeliverablesMeta)) {
    standardDeliverablesMeta.forEach(item => {
      for (let r = maxR + 1; r <= 4; r++) {
        item[`round${r}`] = false;
      }
    });
  }
  populateDeliverableRoundSelect();
  updateDeliverableRoundDropdowns();
  renderStandardDeliverablesMetaTable();
  DelivList.render();
  rebuildAll();
  showToast(`[산출물 제출 차수 설정] 1차 ~ ${maxR}차 운영으로 동기화되었습니다. (초과 차수 비선택 초기화 완료)`);
}

function updateProjectTitles() {
  const inProj = document.getElementById("cfgProjectName");
  if (inProj && inProj.value.trim()) projectConfig.projectName = inProj.value.trim();
  if (projectConfig.projectName) {
    ProjectManager.syncLocalName(projectConfig.projectName);
  }
  renderProjectTitles();
  persistChanges();
  ProjectCode.commit();
  showToast(`시스템 타이틀 및 프로젝트명([${projectConfig.projectName}])이 반영되었습니다.`);
}

// =============================================================================
// 프로젝트 약칭 (ProjectCode) — 눈에 보이는 ID. 내부 ID(PRJ_…)는 저장 열쇠라 바꾸지 않고 숨김
//  projectConfig.fileCode 에 둠 (예전 「파일 이름 약칭」과 같은 값). 쓰는 곳:
//   원본 파일 <약칭>_<프로젝트명>.json (SaveFolder) · 보낼 파일 <약칭>_<아이디>_<날짜>.json (Exchange) ·
//   남에게 보내는 보고서 파일(주간보고 · 회의록 · 종합보고서 …) 「[약칭] 프로젝트명_…_<내려받은 날>」 (fileHead → ExcelSync.reportName) ·
//   자료 · 백업 파일 앞머리 <약칭> (ExcelSync.stdName) · 문서 번호 · 목록 표시 「[약칭] 프로젝트명」
//  로컬 프로젝트 목록의 항목에도 code 로 함께 둠 (다른 프로젝트를 열지 않고 목록에 표시)
// =============================================================================
var ProjectCode = {
  RX: /^[A-Za-z0-9가-힣_-]{2,20}$/,
  cur() { return String((projectConfig && projectConfig.fileCode) || "").trim(); },
  of(p) { if (!p) return ""; return p.id === ProjectContext.current ? this.cur() : String(p.code || "").trim(); },
  label(p) { const c = this.of(p), n = (p && (p.name || p.id)) || ""; return c ? `[${c}] ${n}` : n; },
  valid(v) { return this.RX.test(String(v || "")); },
  // 보고서 파일 이름 앞머리: [약칭] 프로젝트명 — 받는 사람이 어느 프로젝트 것인지 바로 알게. 약칭이 없으면 프로젝트명만
  fileHead() {
    const clean = v => String(v || "").replace(/[\\/:*?"<>|\r\n\t]+/g, "_").replace(/\s+/g, " ").trim();
    const name = TextUtil.cut(clean(projectConfig && projectConfig.projectName), 60), code = TextUtil.cut(clean(this.cur()), 20);
    return (code ? `[${code}] ${name}` : name).trim() || "PRJ";
  },
  // 새 프로젝트의 임시 약칭: 만든 날-시각 (예: 271215-143052) — 다른 PC 에서 같은 날 만든 것 · 지운 프로젝트의 것과 겹치지 않음.
  //  업무 절차에서 정식 번호가 정해지면 [프로젝트 기본정보]에서 바꿈
  next() {
    const used = new Set(this._list().map(p => String(p.code || "")).concat([this.cur()]));
    for (let t = Date.now(); ; t += 1000) {
      const s = DayUtil.fileStamp(new Date(t)), code = `${s.slice(2, 8)}-${s.slice(8)}`;
      if (!used.has(code)) return code;
    }
  },
  // 약칭 · 프로젝트명을 바꾸면 바로 저장 — 원본 파일 이름도 곧바로 바뀜 (예전 파일은 backups/renamed/)
  commit() {
    if (SyncManager.backend().files && typeof SaveFolder !== "undefined") SyncManager.save(["projectConfig"], { notify: true });
  },
  // 이 PC(서버)의 프로젝트 목록
  _list() { return SyncManager.backend().inBrowser ? ProjectContext.localList() : (ProjectContext.projects || []); },
  // 다른 프로젝트가 같은 약칭을 쓰는지 (경고만)
  dupOf(code, pid) {
    return this._list().find(p => p.id !== pid && p.id !== ProjectContext.DEFAULT && String(p.code || "").toLowerCase() === String(code).toLowerCase()) || null;
  },
  // 로컬 목록 항목의 code 를 맞춤 (지금 프로젝트)
  syncList() {
    if (!SyncManager.backend().inBrowser) return;
    const list = ProjectContext.localList(), p = list.find(x => x.id === ProjectContext.current);
    if (p && String(p.code || "") !== this.cur()) { p.code = this.cur(); ProjectContext.saveLocalList(list); }
  },
  fill() { const el = document.getElementById("cfgProjectCode"); if (el && document.activeElement !== el) el.value = this.cur(); },
  save(v) {
    const code = String(v || "").trim();
    if (code && !this.valid(code)) { this.fill(); return showToast(I18N.t("⚠️ 프로젝트 약칭은 영문 · 숫자 · 한글 · _ - 로 2~20자입니다."), "warning"); }
    const dup = code ? this.dupOf(code, ProjectContext.current) : null;
    projectConfig.fileCode = code;
    this.syncList();
    renderProjectTitles();
    persistChanges();
    this.commit();
    if (typeof WorkFile !== "undefined") WorkFile.render();
    showToast(dup ? I18N.tf("⚠️ 약칭 [{c}] 을 다른 프로젝트([{p}])도 쓰고 있습니다. 파일 이름이 헷갈릴 수 있어 바꾸기를 권합니다.", { c: code, p: dup.name || dup.id }) : (code ? I18N.tf("🏷️ 프로젝트 약칭을 [{c}] 로 정했습니다. 다음 [저장]부터 파일 이름에 쓰입니다.", { c: code }) : I18N.t("🏷️ 프로젝트 약칭을 지웠습니다 (파일 이름에 내부 ID 를 씀).")), dup ? "warning" : undefined);
  }
};
window.ProjectCode = ProjectCode;

// ID 규칙 (WBS · REQ · 추가 요구사항 · VOC · Action Item) — 종류마다 접두사 + 서브시스템 코드 결합 여부, 한 표로
//  projectConfig.idPrefixConfig 의 <k>Prefix · <k>UseSubCode 에 저장 (WBS ID 는 wbs-engine.js 가 같은 값을 읽음)
var IdRules = {
  KINDS: [
    { k: "wbs", label: "WBS ID 접두사", def: "", sub: false, ph: "접두사 없음" },
    { k: "req", label: "REQ ID 접두사", def: "REQ", sub: true },
    { k: "cr", label: "추가 요구사항 ID 접두사", def: "CR", sub: true, hint: "VOC 에서 등록한 추가 요구사항" },
    { k: "voc", label: "VOC ID 접두사", def: "VOC", sub: true },
    { k: "def", label: "결함관리 ID 접두사", def: "DEF", sub: true },
    { k: "pat", label: "패치 목록 ID 접두사", def: "PAT", sub: false },
    { k: "dep", label: "외부 의존 ID 접두사", def: "DEP", sub: false },
    { k: "risk", label: "리스크 · 이슈 ID 접두사", def: "RSK", sub: false },
    { k: "act", label: "Action Item 접두사", def: "ACT", sub: true }
  ],
  _c() { if (!projectConfig.idPrefixConfig) projectConfig.idPrefixConfig = {}; return projectConfig.idPrefixConfig; },
  conf(k) {
    const c = this._c(), d = this.KINDS.find(x => x.k === k);
    const sub = c[k + "UseSubCode"];
    return { prefix: String(c[k + "Prefix"] || d.def).trim(), sub: sub === undefined ? d.sub : !!sub };
  },
  base(k, sCode) {
    const { prefix, sub } = this.conf(k);
    const parts = [prefix.replace(/-+$/, "")];
    if (sub && sCode && sCode !== "ALL") parts.push(String(sCode).replace(/-+$/, ""));
    return parts.filter(Boolean).join("-");
  },
  // 다음 번호 = 같은 앞부분 ID 중 가장 큰 번호 + 1 (지운 번호를 다시 쓰지 않음)
  next(k, sCode, ids) {
    const b = this.base(k, sCode), pre = b + "-";
    const max = (ids || []).reduce((m, id) => {
      const s = String(id || "");
      if (!s.startsWith(pre)) return m;
      const n = parseInt(s.slice(pre.length), 10);
      return isNaN(n) || String(n) !== s.slice(pre.length).replace(/^0+(?=\d)/, "") ? m : Math.max(m, n);
    }, 0);
    return `${pre}${String(max + 1).padStart(2, "0")}`;
  },
  sample(k) { return k === "wbs" ? (this.base(k, this._sampleCode()) ? this.base(k, this._sampleCode()) + "-" : "") + "1.1.1" : this.base(k, this._sampleCode()) + "-01"; },
  _sampleCode() { return (subsystemsMeta[1] && subsystemsMeta[1].code) || (subsystemsMeta[0] && subsystemsMeta[0].code) || "EQP"; },
  render() {
    const box = document.getElementById("idRuleGrid");
    if (!box) return;
    box.innerHTML = this.KINDS.map((d, i) => {
      const c = this.conf(d.k);
      return `<div class="rule-id-box">
        <strong class="rule-id-name">${i + 1}. <span>${d.label}</span></strong>${d.hint ? `<span class="lk-hint">${d.hint}</span>` : ""}
        <input type="text" id="cfgIdPrefix_${d.k}" value="${escapeAttr(c.prefix)}" placeholder="${escapeAttr(d.ph || d.def)}" data-change="updateIdPrefixConfig">
        <label class="rule-id-check"><input type="checkbox" id="cfgIdSub_${d.k}"${c.sub ? " checked" : ""} data-change="updateIdPrefixConfig"> 서브시스템 코드 결합</label>
        <code class="rule-id-sample">${escapeHtml(this.sample(d.k))}</code>
      </div>`;
    }).join("");
    I18N.translateTree(box);
  },
  read() {
    const c = this._c();
    this.KINDS.forEach(d => {
      const el = document.getElementById("cfgIdPrefix_" + d.k), ck = document.getElementById("cfgIdSub_" + d.k);
      if (el) c[d.k + "Prefix"] = el.value.trim() || d.def;
      if (ck) c[d.k + "UseSubCode"] = ck.checked;
    });
  },
  // 전체 다시 매기기 — 서브시스템별 1번부터. 참조(WBS reqId)도 함께 바꿈
  renumberAll() {
    const code = sys => WBSEngine.getSubsystemCode(sys);
    const run = (k, list, sysOf) => {
      const cnt = {}, map = {};
      list.forEach(r => {
        const b = this.base(k, code(sysOf(r)));
        cnt[b] = (cnt[b] || 0) + 1;
        const id = `${b}-${String(cnt[b]).padStart(2, "0")}`;
        if (r.id) map[r.id] = id;
        r.id = id;
      });
      return map;
    };
    const reqMap = Object.assign(run("req", reqMasterData.filter(r => r.origin !== "추가"), r => r.system),
      run("cr", reqMasterData.filter(r => r.origin === "추가"), r => r.system));
    run("voc", vocData, v => v.system);
    if (Array.isArray(defectData)) run("def", defectData, d => d.system);
    if (Array.isArray(patchData)) {
      run("pat", patchData, r => r.system);
      if (PatchList.render) PatchList.render();
    }
    wbsData.forEach(t => { if (t.reqId && reqMap[t.reqId]) t.reqId = reqMap[t.reqId]; });
    if (Array.isArray(meetingsData)) {
      const cnt = {};
      meetingsData.forEach(m => (m.actionItems || []).forEach(a => {
        const b = this.base("act", WBSEngine.getSubsystemCode(m.system) || "COM");
        cnt[b] = (cnt[b] || 0) + 1;
        a.id = `${b}-${String(cnt[b]).padStart(2, "0")}`;
      }));
      MeetingManager.render();
    }
  }
};

function renderIdPrefixSettings() { IdRules.render(); }

function applyIdPrefixSettings(reNumberAll = false) {
  IdRules.read();
  if (reNumberAll) IdRules.renumberAll();
  IdRules.render();
  rebuildAll();
  showToast(reNumberAll ? "WBS · 요구사항 · 추가 요구사항 · VOC · 결함관리 · 패치 목록 · Action Item 전체 ID에 접두사 및 서브시스템 코드 규칙이 일괄 적용되었습니다."
    : "ID 규칙이 변경되었습니다. (새로 만드는 것부터 적용)");
}

function updateIdPrefixConfig() {
  applyIdPrefixSettings(false);
}

// 새 ID: "REQ" · "CR"(추가 요구사항) · "VOC" · "ACT"

// 서브시스템 변경 시 채번규칙에 서브시스템 코드가 포함돼 있으면 새 서브시스템 규칙으로 자동 재채번
IdRules.renumberOnSystemChange = function(entityType, row, newSys) {
  if (!row || !newSys) return false;
  const k = String(entityType || "").toLowerCase();
  const cfgKey = (k === "req" && row.origin === "추가") ? "cr" : (k === "defect" ? "def" : (k === "patch" ? "pat" : k));
  const c = this._c();
  // 채번규칙에 서브시스템 코드가 포함되지 않은 경우 재채번하지 않음
  const useSub = c[cfgKey + "UseSubCode"] !== undefined
    ? !!c[cfgKey + "UseSubCode"]
    : (cfgKey === "req" || cfgKey === "cr" || cfgKey === "voc" || cfgKey === "act");
  if (!useSub) return false;
  const nextId = buildNextEntityId(cfgKey, newSys);
  if (nextId && nextId !== row.id) {
    row.id = nextId;
    return true;
  }
  return false;
};

function buildNextEntityId(entityType, sysName) {
  const k = String(entityType || "").toLowerCase();
  if (k === "act") {
    const all = MeetingManager.getAllActionItems();
    return IdRules.next("act", WBSEngine.getSubsystemCode(sysName), all.map(a => a.id));
  }
  if (k === "def" || k === "defect") {
    const all = (Array.isArray(defectData)) ? defectData : [];
    return IdRules.next("def", WBSEngine.getSubsystemCode(sysName), all.map(d => d.id));
  }
  if (k === "risk") {
    return IdRules.next("risk", WBSEngine.getSubsystemCode(sysName), (Array.isArray(riskData) ? riskData : []).map(r => r.id));
  }
  if (k === "dep") {
    return IdRules.next("dep", WBSEngine.getSubsystemCode(sysName), DepList.list().map(r => r.id));
  }
  if (k === "pat" || k === "patch") {
    const all = (Array.isArray(patchData)) ? patchData : [];
    return IdRules.next("pat", WBSEngine.getSubsystemCode(sysName), all.map(r => r.id));
  }
  const list = k === "voc" ? vocData : reqMasterData;
  return IdRules.next(k === "cr" || k === "req" ? k : "voc", WBSEngine.getSubsystemCode(sysName), list.map(r => r.id));
}

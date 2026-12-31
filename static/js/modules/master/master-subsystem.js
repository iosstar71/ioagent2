// [Project Mgmt] 기준정보: 분야 · 서브시스템 · 표준 산출물
// -------------------------------------------------------------
// [요건 2 & 5 & 6 & 7] 서브시스템 기준정보 및 선택 리스트(<select>) 공통 공급자
// -------------------------------------------------------------
let subsystemsMeta = [];

// 프로젝트 및 시스템 접근 인력 관리 (기본 관리자: admin / 초기 암호: 1234)
let projectUsers = [
  { empNo: "admin", name: "관리자", role: "SYS_ADMIN", subsystem: "ALL", dept: "시스템 총괄관리자", pwdHash: "", lang: "ko" }
];

// [요건 2 & 7 신규] 단계별 표준산출물관리 마스터 (1차 / 2차 복수 체크 가능)
const DEFAULT_STANDARD_DELIVERABLES = [   // i18n-ok: 프로젝트 자료의 처음 값
  { phase: "요구사항정의단계", name: "사업수행계획서 및 WBS 공정표", round1: true, round2: true, round3: false, round4: true, note: "1차 착수본 / 2차 중간본 / 4차 최종본" },
  { phase: "요구사항정의단계", name: "요구사항 정의서 및 추적표(RTM)", round1: true, round2: true, round3: true, round4: true, note: "전 차수(1~4차) 변경이력 관리 산출물" },
  { phase: "분석설계단계", name: "UI/UX 화면설계서", round1: true, round2: true, round3: false, round4: true, note: "1차 초안 / 2차 확정 / 4차 현행화" },
  { phase: "분석설계단계", name: "데이터베이스 ERD 및 테이블정의서", round1: true, round2: true, round3: false, round4: true, note: "1차 논리·물리설계 / 4차 최종본" },
  { phase: "분석설계단계", name: "인터페이스 API 명세서", round1: true, round2: true, round3: false, round4: false, note: "1·2차 대내외 인터페이스 설계" },
  { phase: "구현단계", name: "단위테스트 시나리오 및 결과보고서", round1: false, round2: true, round3: true, round4: false, note: "2·3차 구현단계 검증 산출물" },
  { phase: "통합테스트단계", name: "통합테스트 결함조치결과서", round1: false, round2: false, round3: true, round4: true, note: "3차 통합테스트 / 4차 최종검증" },
  { phase: "이행안정화단계", name: "시스템 운영자 및 멤버 매뉴얼", round1: false, round2: false, round3: false, round4: true, note: "4차 이행 및 안정화 최종 산출물" }
];

let standardDeliverablesMeta = JSON.parse(JSON.stringify(DEFAULT_STANDARD_DELIVERABLES));

// -------------------------------------------------------------
// 상위 분야(Domain, 최대 DOMAIN_MAX 개) 관리 및 전 화면 연동 필터 — 서브시스템 20~30개 규모도 묶을 수 있게
// -------------------------------------------------------------
var DOMAIN_MAX = 12;
function getProjectDomains() {
  if (!projectConfig.domains || !Array.isArray(projectConfig.domains)) {
    projectConfig.domains = ["제조실행", "품질관리", "설비보전", "기준정보", "공통인프라"];
  }
  return projectConfig.domains.slice(0, DOMAIN_MAX);
}

function renderDomainChips() {
  const container = document.getElementById("domainChipsContainer");
  if (!container) return;
  container.innerHTML = "";
  const domains = getProjectDomains();

  domains.forEach((d, idx) => {
    const chip = document.createElement("span");
    chip.className = "status-badge-chip chip-progress";
    chip.style.display = "inline-flex";
    chip.style.alignItems = "center";
    chip.style.gap = "4px";
    chip.style.padding = "3px 8px";
    chip.style.fontSize = "var(--fs-xs)";
    chip.innerHTML = `
      <b data-i18n-skip>${escapeHtml(d)}</b>
      ${ButtonStandard.takeOff("deleteDomain", UiEvents.args(idx), "도메인 빼기")}
    `;
    container.appendChild(chip);
  });
}

function addNewDomain() {
  const input = document.getElementById("newDomainInput");
  if (!input) return;
  const val = input.value.trim();
  if (!val) {
    showToast("추가할 도메인명을 입력해주세요.");
    return;
  }
  const domains = getProjectDomains();
  if (domains.length >= DOMAIN_MAX) {
    showToast(I18N.tf("⚠️ 상위 도메인은 최대 {n}개까지만 등록 가능합니다.", { n: DOMAIN_MAX }));
    return;
  }
  if (domains.includes(val)) {
    showToast("이미 등록된 도메인명입니다.");
    return;
  }
  projectConfig.domains.push(val);
  input.value = "";
  renderDomainChips();
  updateAllSubsystemFilterDropdowns();
  persistChanges();
  showToast(`신규 도메인 [${val}] 가 등록되었습니다. (총 ${projectConfig.domains.length}/5개)`);
}

function deleteDomain(idx) {
  const domains = getProjectDomains();
  if (domains.length <= 1) {
    showToast("최소 1개 이상의 도메인이 유지되어야 합니다.");
    return;
  }
  const delName = domains[idx];
  const used = subsystemsMeta.filter(s => s.domain === delName).map(s => s.name);
  if (used.length) return showToast(I18N.tf("⚠️ [{d}] 도메인에 서브시스템이 있어 지울 수 없습니다 ({list}). 서브시스템을 다른 도메인으로 옮기거나 먼저 삭제하세요.", { d: delName, list: used.join(", ") }), "warning");
  openConfirmDialog(I18N.tf("[{d}] 도메인을 삭제할까요?", { d: delName }), () => {
    projectConfig.domains.splice(idx, 1);
    renderDomainChips();
    rebuildAll();
    showToast(`[${delName}] 도메인이 삭제되었습니다.`);
  }, { ok: "삭제", kind: "danger" });
}

function onDomainFilterChanged(domainSelectId, subsysSelectId) {
  const dSel = document.getElementById(domainSelectId);
  const sSel = document.getElementById(subsysSelectId);
  if (!dSel || !sSel) return;
  const selDomain = dSel.value || "ALL";

  const allSystems = getAllSubsystemNames();
  const filteredSystems = selDomain === "ALL"
    ? allSystems
    : allSystems.filter(sys => WBSEngine.getSubsystemDomain(sys) === selDomain);

  const prevSubVal = sSel.value;
  const isAllOptNeeded = sSel.id !== "mergeTargetSubsystemSelect" && sSel.id !== "excelSubsysImportSelect";

  sSel.innerHTML = isAllOptNeeded ? `<option value="ALL">전체 서브시스템 (${filteredSystems.length}개)</option>` : "";
  filteredSystems.forEach(sys => {
    const opt = document.createElement("option");
    opt.value = sys;
    opt.dataset.i18nSkip = "";
    opt.textContent = isAllOptNeeded ? sys : `${sys} (${WBSEngine.getSubsystemCode(sys)})`;
    sSel.appendChild(opt);
  });

  // 자료 내려받기 범위: 여러 서브시스템을 맡은 멤버는 "내 담당 (A, B)" 한 줄 (파일 하나에 함께)
  const mine = sSel.id === "workDataSubsysSelect" ? SubsysPicker.mineOption(filteredSystems) : null;
  if (mine) {
    const opt = document.createElement("option");
    opt.value = mine.value;
    opt.textContent = mine.label;
    sSel.insertBefore(opt, sSel.children[1] || null);
  }
  if (filteredSystems.includes(prevSubVal) || (mine && prevSubVal === mine.value)) {
    sSel.value = prevSubVal;
  } else if (!isAllOptNeeded && filteredSystems.length > 0) {
    sSel.value = filteredSystems[0];
  } else if (isAllOptNeeded) {
    sSel.value = "ALL";
  }
}

function getAllSubsystemNames() {
  const names = new Set();
  subsystemsMeta.forEach(s => { if (s.name) names.add(s.name.trim()); });
  wbsData.forEach(d => { if (d.system) names.add(d.system.trim()); });
  deliverablesData.forEach(d => { if (d.system) names.add(d.system.trim()); });
  reqMasterData.forEach(d => { if (d.system) names.add(d.system.trim()); });
  vocData.forEach(d => { if (d.system) names.add(d.system.trim()); });
  return Array.from(names).filter(Boolean);
}

// only: 고를 수 있는 이름만 (담당 서브시스템 — 지금 값은 그대로 보임)
function getSubsystemOptionsHtml(selectedVal, only) {
  const list = only ? only.slice() : getAllSubsystemNames();
  const sel = (selectedVal || "").trim();
  if (sel && !list.includes(sel)) list.push(sel);
  return list
    .map(sys => `<option value="${escapeHtml(sys)}" ${sys === sel ? "selected" : ""} data-i18n-skip>${escapeHtml(sys)}</option>`)
    .join("");
}

// 담당 서브시스템 고르기 (여러 개) — 버튼에 지금 값을 보이고, 누르면 체크 창. onDone(새 값 "ALL" | "A,B" | "" = 담당 없음)
var SubsysPicker = {
  buttonHtml(value, attrs) {
    return `<button type="button" class="btn btn-sm subsys-pick" data-value="${escapeAttr(value || "")}" ${attrs || ""} title="눌러서 담당 서브시스템 고르기 (여러 개 가능)">${escapeHtml(SubsysList.isAll(value) ? "전체 서브시스템" : (SubsysList.label(value) || I18N.t("담당 없음")))}</button>`;
  },
  // 지금 멤버가 서브시스템을 2개 이상 맡았으면 { value: "A,B", label } (관리자 · PM · 전체 담당 리더는 없음)
  mineOption(names) {
    if (Permission.canEditAllSubsystems()) return null;
    const mine = Permission.ownSubsystems().filter(x => x !== "ALL" && (!names || names.includes(x)));
    return mine.length > 1 ? { value: mine.join(","), label: I18N.tf("👤 내 담당 ({s})", { s: mine.join(", ") }) } : null;
  },
  open(value, onDone, names) {
    const list = (names || getAllSubsystemNames()).slice();
    const cur = SubsysList.parse(value);
    cur.filter(x => x !== "ALL" && !list.includes(x)).forEach(x => list.push(x));
    const checks = [{ v: "ALL", t: "전체 서브시스템", checked: cur[0] === "ALL" }].concat(list.map(x => ({ v: x, t: x, checked: cur.includes(x) })));
    openPromptDialog("담당 서브시스템 (여러 개 고를 수 있음)", "", picked => onDone(SubsysList.join(picked)), { ok: "선택", checks, hint: "'전체'를 고르면 모든 서브시스템 · Enter 선택 · Esc 취소" });
  }
};
window.SubsysPicker = SubsysPicker;

function updateAllSubsystemFilterDropdowns() {
  const list = getAllSubsystemNames();
  ListKit.refreshFilters();   // 목록 화면의 필터 줄 (목록 정의 filters)
  // 전 화면 분야(Domain) 드롭다운 채우기 — 맨 위 조회 범위 안의 것만 (작업 대상 고르기 workDataDomainSelect 는 전체)
  const domains = Scope.domains();
  const domainFilterIds = [
    "matrixDomainFilter", "ganttDomainFilter",
    "wbsDomainFilter", "workDataDomainSelect"
  ];
  domainFilterIds.forEach(dId => {
    const dSel = document.getElementById(dId);
    if (!dSel) return;
    const curD = dSel.value || "ALL", ds = dId === "workDataDomainSelect" ? getProjectDomains() : domains;
    dSel.innerHTML = `<option value="ALL">${escapeHtml(I18N.tf("전체 도메인 ({n}개)", { n: ds.length }))}</option>` +
      ds.map(d => `<option value="${escapeHtml(d)}" ${d === curD ? "selected" : ""} data-i18n-skip>🗂️ ${escapeHtml(d)}</option>`).join("");
  });

  const filterConfigs = [
    { id: "matrixSubsystemFilter", allLabel: "전체 서브시스템 보기" },
    { id: "ganttSubsystemFilter", allLabel: "전체 서브시스템" },
    { id: "wbsSubsystemFilter", allLabel: "전체 서브시스템 보기" },
    { id: "bulkDelivTargetSystem", allLabel: "전체 서브시스템 일괄 생성" }
  ];

  filterConfigs.forEach(cfg => {
    const sel = document.getElementById(cfg.id);
    if (!sel) return;
    // 처음 범위(내 담당)는 맨 위 조회 범위가 정함 — 화면 필터는 그 안에서 좁힘 (일괄 생성 대상은 전체)
    const curVal = sel.value || "ALL";
    sel.innerHTML = `<option value="ALL">${cfg.allLabel}</option>`;
    (cfg.id === "bulkDelivTargetSystem" ? list : Scope.systems()).forEach(sys => {
      const opt = document.createElement("option");
      opt.value = sys;
      opt.textContent = sys;
      opt.dataset.i18nSkip = "";
      if (sys === curVal) opt.selected = true;
      sel.appendChild(opt);
    });
  });

  // 단일 서브시스템 선택 전용 드롭다운 (JSON 스마트병합 대상, 서브시스템별 엑셀 다운/업로드)
  const singleSysIds = ["mergeTargetSubsystemSelect", "excelSubsysImportSelect"];
  singleSysIds.forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const curVal = sel.value;
    sel.innerHTML = "";
    list.forEach((sys, i) => {
      const opt = document.createElement("option");
      opt.value = sys;
      opt.textContent = `${sys} (${WBSEngine.getSubsystemCode(sys)})`;
      opt.dataset.i18nSkip = "";
      if (sys === curVal || (!curVal && sys === (Scope.first() || list[0]))) opt.selected = true;   // 처음엔 맨 위 범위의 첫 서브시스템
      sel.appendChild(opt);
    });
  });

  updateDeliverableRoundDropdowns();
  SmartMergeCenter.refreshMergeUiPermissions();
}

function getActiveDeliverableRounds() {
  const maxR = Math.min(4, Math.max(1, parseInt((projectConfig && projectConfig.maxDeliverableRounds) || 2, 10)));
  const rounds = [];
  for (let i = 1; i <= maxR; i++) rounds.push(`${i}차`);
  return rounds;
}

function updateDeliverableRoundDropdowns() {
  const rounds = getActiveDeliverableRounds();
  const roundLabelsStr = rounds.join(" + ");

  const bulkEl = document.getElementById("bulkDelivTargetRound");
  if (bulkEl) {
    const cur = bulkEl.value || "ALL";
    bulkEl.innerHTML = `<option value="ALL">전체 운영 차수 (${roundLabelsStr})</option>` +
      rounds.map(r => `<option value="${r}" ${r === cur ? "selected" : ""}>${r} 제출 대상 산출물만 생성</option>`).join("");
  }
}

// 데이터 변경 알림: 「저장 안 한 변경」 표시만 갱신 (기록은 [저장]을 누를 때 — 자동저장 없음)
function persistChanges() {
  SyncManager.onDataChanged();
}

function renderSubsystemsMetaTable() {
  const tbody = document.getElementById("subsystemsMetaBody");
  if (!tbody) return;

  const domains = getProjectDomains();

  VList.render(tbody, subsystemsMeta.map((sub, idx) => ({ sub, idx })), { key: x => x.sub.code || x.sub.name, rowOf: x => x.sub, row: ({ sub, idx }) => {
    const linkedTasks = wbsData.filter(d => d.system === sub.name && d.isLeaf);
    const taskCount = linkedTasks.length;
    const aProg = WBSEngine.sysProgress(sub.name).actual;

    const domainOptionsHtml = domains
      .map(d => `<option value="${escapeHtml(d)}" ${sub.domain === d ? "selected" : ""} data-i18n-skip>${escapeHtml(d)}</option>`)
      .join("");

    const sdlcOptionsHtml = SdlcBoard.types()
      .map(s => `<option value="${escapeAttr(s.code)}" ${sub.sdlcCode === s.code ? "selected" : ""} data-i18n-skip>${escapeHtml(s.name)}</option>`)
      .join("");

    return `<tr data-rec-idx="${String(idx)}">
      <td>
        <select class="u-bold u-c-primary lw-125" data-change="UiH.set" data-change-args="${UiEvents.args("subsystemsMeta", idx, "domain", "$value", "rebuildAll")}">
          ${domainOptionsHtml}
        </select>
      </td>
      <td><input class="u-bold u-c-primary lw-85" type="text" value="${escapeHtml(sub.code || sub.name)}" title="ID 채번 접두 코드" data-change="UiH.set" data-change-args="${UiEvents.args("subsystemsMeta", idx, "code", "$trim", "rebuildAll")}"></td>
      <td><input class="u-bold lw-120" type="text" value="${escapeHtml(sub.name)}" data-change="updateSubsystemName" data-change-args="${UiEvents.args(idx, "$value")}"></td>
      <td>
        <select class="ss-sel-type" data-change="SdlcBoard.setType" data-change-args="${UiEvents.args(idx, "$value")}">
          <option value="SDLC" ${sub.type !== "REQ" ? "selected" : ""}>SDLC형</option>
          <option value="REQ" ${sub.type === "REQ" ? "selected" : ""}>개선과제(REQ)형</option>
        </select>
      </td>
      <td>
        ${sub.type === "REQ" ? `<span class="lk-hint">개선과제: ${escapeHtml(ReqPhaseManager.typeName())}</span>` : `<select class="ss-sel-sdlc" data-change="SdlcBoard.assign" data-change-args="${UiEvents.args(idx, "$value")}">
          ${sdlcOptionsHtml}
        </select>`}
        ${sub.type === "REQ" ? SdlcBoard.warnHtml("REQ", SdlcBoard._reqActive()) : SdlcBoard.warnHtml("SDLC", sub.sdlcCode)}
      </td>
      <td><input class="lw-65" type="number" value="${sub.weight}" data-change="UiH.set" data-change-args="${UiEvents.args("subsystemsMeta", idx, "weight", "$num", "rebuildAll")}"></td>
      <td><input class="lw-85" type="text" value="${escapeHtml(sub.pm || "")}" data-change="UiH.set" data-change-args="${UiEvents.args("subsystemsMeta", idx, "pm", "$value", "persistChanges")}"></td>
      <td><input class="u-w100 u-fs-xs" type="text" value="${escapeHtml(sub.desc || "")}" data-change="UiH.set" data-change-args="${UiEvents.args("subsystemsMeta", idx, "desc", "$value", "persistChanges")}"></td>
      <td class="u-tc"><b>${taskCount}</b>개</td>
      <td class="u-tr"><b class="u-c-success">${Metrics.f1(aProg)}%</b></td>
      <td>${ButtonStandard.del("SubsysMeta.remove", UiEvents.args(idx))}</td>
    </tr>`;
  }, after: () => { GridPaste.appendNewRow("subsystemsMetaTable", 11, "name", "+ 새 서브시스템명 입력 (Enter로 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 붙여넣기)"); } });
}

function addNewSubsystemMeta() {
  if (subsystemsMeta.length >= 20) {
    showToast("⚠️ 서브시스템은 최대 20개까지만 등록 가능합니다.");
    return;
  }
  const nextIdx = subsystemsMeta.length + 1;
  const domains = getProjectDomains();
  const defaultDomain = domains[(nextIdx - 1) % domains.length] || "공통인프라";
  const sdlcList = WBSEngine.getActiveSdlcList();
  const defaultSdlcCode = sdlcList[0] ? sdlcList[0].code : "SDLC_A";

  const code = `SYS_${String(nextIdx).padStart(2, "0")}`;
  const name = `서브시스템${String.fromCharCode(64 + nextIdx)}`;
  subsystemsMeta.push({
    domain: defaultDomain,
    code: code,
    name: name,
    type: "SDLC",
    sdlcCode: defaultSdlcCode,
    weight: 15,
    pm: `담당PM${nextIdx}`,
    desc: `${name} Task 범위`
  });
  renderSubsystemsMetaTable();
  rebuildAll();
  showToast(I18N.tf("[{s}] 신규 서브시스템이 등록되었습니다. (총 {n}개)", { s: name, n: subsystemsMeta.length }));
}

async function updateSubsystemName(idx, newName) {
  const cleanNew = (newName || "").trim();
  if (cleanNew === subsystemsMeta[idx].name) return;
  const bad = SubsysMeta.nameError(cleanNew, subsystemsMeta[idx]);
  if (bad) { showToast(bad, "warning"); renderSubsystemsMetaTable(); return; }
  // [Workgroup] 주간보고 · 회의 본문은 열 때만 받음 — 받지 않은 본문의 서브시스템 이름이 옛 이름으로 남지 않게 먼저 모두 받음
  if (!(await BodyLoad.all())) { showToast(I18N.t("주간보고 · 회의 본문을 받지 못해 이름을 바꾸지 않았습니다. 서버 연결을 확인한 뒤 다시 하세요."), "error"); renderSubsystemsMetaTable(); return; }
  const oldName = subsystemsMeta[idx].name, oldChannel = subsystemsMeta[idx].code || oldName;
  if (!subsystemsMeta[idx].code || subsystemsMeta[idx].code === oldName) {
    subsystemsMeta[idx].code = cleanNew;
  }
  subsystemsMeta[idx].name = cleanNew;
  // 이 이름을 쓰는 모든 자료(업무 자료 · 멤버 담당 · 투입 인력 · 회의 · 주간보고 · 외부 의존 …)를 함께 — 칸은 자료 묶음 정의(datasets.js sys)
  const n = SubsysData.rename(oldName, cleanNew);
  if (subsystemsMeta[idx].code === cleanNew) NoticeCommManager.renameChannel(oldChannel, cleanNew);
  rebuildAll();
  if (n) showToast(I18N.tf("[{a}] → [{b}] 이름을 바꾸고, 이 이름을 쓰던 자료 {n}곳을 함께 바꿨습니다.", { a: oldName, b: cleanNew, n }));
}


// 서브시스템 지키기 · 지우기 — 자료는 서브시스템 이름으로 연결됨 (DATA_MODEL.md 2장). 이름이 목록에서 사라지면 그 자료가 어디에도 속하지 않게 되므로
//  ① 자료가 있으면 목록에서 빠지지 않음 (어느 길로 빠졌든 — 붙여넣기 · 칸 비우기 · 파일 올리기 · 실행 취소)  ② 지우려면 연결된 자료까지 함께 지움
var SubsysMeta = {
  PEOPLE: ["projectUsers", "staffingData"],   // 사람 자료는 지우지 않고 담당만 뺌
  _last: { pid: null, metas: new Map() },     // 마지막으로 본 목록 (프로젝트마다)

  // 이름으로 쓸 수 없는 까닭 ("" = 쓸 수 있음). self: 지금 이 이름을 쓰는 행
  nameError(name, self) {
    const n = String(name || "").trim();
    if (!n) return I18N.t("⚠️ 서브시스템명을 비울 수 없습니다.");
    if (n.includes(",") || n === "ALL") return I18N.tf("⚠️ [{s}] — 서브시스템명에는 쉼표(,)와 ALL 을 쓸 수 없습니다.", { s: n });
    if (subsystemsMeta.some(m => m !== self && String(m.name || "").trim().toLowerCase() === n.toLowerCase())) return I18N.tf("⚠️ [{s}] 서브시스템이 이미 있습니다.", { s: n });
    return "";
  },
  // 지난 기록 — 세지도 지우지도 않음 (변경 이력 · 작성 완료한 통합 주간보고)
  _record(k, row) { return k === "historyData" || (k === "weeklyReportsData" && row.scope !== "SYS" && row.status === "DONE"); },
  // 이 이름을 쓰는 자료 건수
  usage(name) { return SubsysData.usage(name, this._record); },
  _text(use) { return Object.keys(use).map(k => `${I18N.t(k === "projectConfig" ? "마일스톤" : DATASETS[k].label)} ${use[k]}`).join(" · "); },

  // 자료가 있는데 목록에서 빠진 서브시스템을 원래 설정대로 되돌림 (rebuildAll 마다 · 파일을 읽은 뒤) → 되돌린 이름
  guard() {
    const pid = ProjectContext.current, had = this._last.pid === pid ? this._last.metas : new Map(), now = new Set(subsystemsMeta.map(m => String(m.name || "").trim()));
    const back = [...had.keys()].filter(n => !now.has(n) && Object.keys(this.usage(n)).some(k => !this.PEOPLE.includes(k) && k !== "projectConfig"));   // 담당 · 마일스톤만 남은 것(프로젝트 초기화 뒤 등)은 되살리지 않음
    if (back.length) {
      const order = [...had.keys()];
      subsystemsMeta = subsystemsMeta.filter(m => String(m.name || "").trim());
      back.forEach(n => subsystemsMeta.splice(Math.min(order.indexOf(n), subsystemsMeta.length), 0, Object.assign({}, had.get(n))));   // 원래 자리에
      showToast(I18N.tf("⚠️ [{s}] 를 쓰는 자료가 있어 서브시스템 목록에 그대로 두었습니다. 지우려면 [프로젝트 설정 › 서브시스템]의 삭제 단추를 쓰세요.", { s: back.join(", ") }), "warning");
    }
    this._last = { pid, metas: new Map(subsystemsMeta.filter(m => String(m.name || "").trim()).map(m => [String(m.name).trim(), Object.assign({}, m)])) };
    return back;
  },

  async remove(idx) {
    // [Workgroup] 받지 않은 주간보고 · 회의 본문에서 이 이름을 쓰고 있을 수 있음 — 모두 받은 뒤에 셈
    if (!(await BodyLoad.all())) return showToast(I18N.t("주간보고 · 회의 본문을 받지 못해 삭제하지 않았습니다. 서버 연결을 확인한 뒤 다시 하세요."), "error");
    const meta = subsystemsMeta[idx], name = String(meta.name || "").trim(), use = this.usage(name);
    if (!Object.keys(use).length) return openConfirmDialog(I18N.tf("[{s}] 서브시스템을 삭제할까요?", { s: name }), () => this._drop(meta), { ok: "삭제", kind: "danger" });
    if (!Permission.canEditAllSubsystems()) return showToast(I18N.tf("⚠️ [{s}] 를 쓰는 자료가 있어 지울 수 없습니다 ({list}). 연결된 자료까지 지우는 것은 PM · 관리자가 합니다.", { s: name, list: this._text(use) }), "warning");
    const part = people => this._text(Object.fromEntries(Object.entries(use).filter(([k]) => this.PEOPLE.includes(k) === people)));
    const lines = [I18N.tf("[{s}] 를 쓰는 자료가 있습니다. 함께 지워야 서브시스템을 삭제할 수 있습니다.", { s: name }),
      I18N.tf("· 함께 지우는 것: {list}", { list: part(false) || "-" }), I18N.tf("· 사람은 두고 담당만 빼는 것: {list}", { list: part(true) || "-" }),
      I18N.t("· 그대로 두는 것: 작성 완료한 통합 주간보고 · 변경 이력 (지난 기록)"),
      I18N.t("지우기 직전 상태를 복원 지점으로 남깁니다 (멤버의 담당은 되돌아오지 않음). 확인을 위해 아래에 서브시스템명을 그대로 입력하세요.")];
    DataAdmin.ask(I18N.tf("🗑️ 서브시스템 삭제 — {s}", { s: name }), lines, name, () => this._removeAll(meta, name));
  },
  async _removeAll(meta, name) {
    // [Workgroup] WBS · 요구사항 · 산출물은 체크아웃한 사람만 바꿈 — 다른 사람이 쓰는 중이면 지우지 않음
    if (typeof CheckoutLock === "object" && CheckoutLock.active()) {
      if (CheckoutLock.byOther(name)) return showToast(I18N.tf("🔒 [{s}] 를 {w} 님이 체크아웃 중이라 지울 수 없습니다.", { s: name, w: CheckoutLock.who(CheckoutLock.holder(name)) }), "warning");
      if (!CheckoutLock.mine(name) && !(await CheckoutLock.checkout([name], { reload: false, quiet: true, snapshot: false }))) return showToast(I18N.tf("⛔ [{s}] 를 체크아웃하지 못해 지우지 않았습니다.", { s: name }), "warning");
    }
    BackupHistoryManager.createBackupSnapshot(`서브시스템삭제직전(${name})`, "ALL", false);   // i18n-ok: 복원 지점 이름(자료)
    const gone = SubsysData.purge(name, {
      unlinkOnly: k => this.PEOPLE.includes(k),
      skip: this._record
    });
    forgetWbsTasks(gone.wbsData || []);
    this._drop(meta);
    showToast(I18N.tf("🗑 [{s}] 서브시스템과 연결된 자료 {n}건을 삭제했습니다. [저장]을 눌러야 기록됩니다.", { s: name, n: Object.values(gone).reduce((a, r) => a + r.length, 0) }));
  },
  _drop(meta) {
    this._last.metas.delete(String(meta.name || "").trim());
    subsystemsMeta.splice(subsystemsMeta.indexOf(meta), 1);
    renderSubsystemsMetaTable();
    rebuildAll();
  }
};

// [요건 2 신규] 설정 탭 1-4: 단계별 표준산출물관리 렌더링 및 조작
function renderStandardDeliverablesMetaTable() {
  const tbody = document.getElementById("standardDeliverablesBody");
  if (!tbody) return;

  const maxR = Math.min(4, Math.max(1, parseInt((projectConfig && projectConfig.maxDeliverableRounds) || 2, 10)));
  const table = document.getElementById("standardDeliverablesTable");
  if (table) {
    const thead = table.querySelector("thead");
    if (thead) {
      thead.innerHTML = `
        <tr>
          <th class="u-tc lw-45">No</th>
          <th class="lw-140">표준 Phase</th>
          <th>필수 표준 산출물 명칭</th>
          <th class="u-tc lw-75">1차${maxR < 1 ? '<br><span class="u-c-muted u-fs-2xs">(미운영)</span>' : ''}</th>
          <th class="u-tc lw-75">2차${maxR < 2 ? '<br><span class="u-c-muted u-fs-2xs">(미운영)</span>' : ''}</th>
          <th class="u-tc lw-75">3차${maxR < 3 ? '<br><span class="u-c-muted u-fs-2xs">(미운영)</span>' : ''}</th>
          <th class="u-tc lw-75">4차${maxR < 4 ? '<br><span class="u-c-muted u-fs-2xs">(미운영)</span>' : ''}</th>
          <th class="lw-125">기준일자</th>
          <th class="lw-140">비고</th>
          <th class="u-tc lw-50">삭제</th>
        </tr>
      `;
    }
  }

  const phaseOptions = WBSEngine.delivPhaseOptions();   // 기본 단계 + 쓰는 SDLC · 개선과제 유형의 단계 (한 곳)

  // 표준 공정단계 순으로 표시 (같은 단계 안에서는 등록 순서)
  const phaseRank = p => { const i = phaseOptions.indexOf(p); return i === -1 ? phaseOptions.length : i; };
  const order = standardDeliverablesMeta.map((item, idx) => idx).sort((a, b) => phaseRank(standardDeliverablesMeta[a].phase) - phaseRank(standardDeliverablesMeta[b].phase) || a - b);
VList.render(tbody, order.map((idx, no) => ({ idx, no })), { key: x => x.idx, row: ({ idx, no }) => {
    const item = standardDeliverablesMeta[idx];
    // 자동 초기화: maxR 초과 차수는 무조건 false로 동기화
    for (let r = maxR + 1; r <= 4; r++) {
      item[`round${r}`] = false;
    }
    const phaseSelectHtml = phaseOptions
      .map(p => `<option value="${p}" ${item.phase === p ? "selected" : ""}>${p}</option>`)
      .join("");

    const buildRoundCell = rNum => {   // 차수 색 = 레벨 색 (sd-round-N, 테마마다)
      const key = `round${rNum}`;
      const isEnabled = rNum <= maxR;
      if (!isEnabled) {
        return `
          <td class="u-tc u-bg-main u-dim u-no-drop">
            <label class="u-iflex u-ai-center u-gap-4 u-bold u-fs-xs u-c-muted u-no-drop" title="프로젝트 기본정보에서 ${maxR}차까지만 운영되도록 설정되어 선택이 비활성화되었습니다.">
              <input class="u-no-drop" type="checkbox" disabled>
              <span class="u-fs-2xs">${rNum}차</span>
            </label>
          </td>
        `;
      }
      return `
        <td class="u-tc">
          <label class="sd-round sd-round-${rNum}" title="${rNum}차 필수 제출 대상 여부">
            <input type="checkbox" ${item[key] ? "checked" : ""} data-change="UiH.set" data-change-args="${UiEvents.args("standardDeliverablesMeta", idx, key, "$checked", "persistChanges")}">
            ${rNum}차
          </label>
        </td>
      `;
    };

    return `<tr>
      <td class="u-tc"><b>${no + 1}</b></td>
      <td>
        <select class="lw-130" data-change="UiH.set" data-change-args="${UiEvents.args("standardDeliverablesMeta", idx, "phase", "$value", "renderStandardDeliverablesMetaTable", "persistChanges")}">
          ${phaseSelectHtml}
        </select>
      </td>
      <td>
        <input class="u-w100 u-bold" type="text" value="${escapeHtml(item.name)}" data-change="UiH.set" data-change-args="${UiEvents.args("standardDeliverablesMeta", idx, "name", "$value", "persistChanges")}">
      </td>
      ${buildRoundCell(1)}
      ${buildRoundCell(2)}
      ${buildRoundCell(3)}
      ${buildRoundCell(4)}
      <td>
        <input type="date" value="${item.defaultDate || projectConfig.reportDate}" data-change="UiH.set" data-change-args="${UiEvents.args("standardDeliverablesMeta", idx, "defaultDate", "$value", "persistChanges")}">
      </td>
      <td>
        <input class="u-w100" type="text" value="${escapeHtml(item.note || "")}" data-change="UiH.set" data-change-args="${UiEvents.args("standardDeliverablesMeta", idx, "note", "$value", "persistChanges")}">
      </td>
      <td class="u-tc">
        ${ButtonStandard.del("UiH.removeAt", UiEvents.args("standardDeliverablesMeta", idx, "renderStandardDeliverablesMetaTable", "persistChanges"))}
      </td>
    </tr>`;
  } });
}

function addNewStandardDeliverableMeta() {
  standardDeliverablesMeta.push({
    phase: "분석설계단계",
    name: "신규 표준 산출물",
    round1: true,
    round2: true,
    defaultDate: DayUtil.rep(),
    note: "1차 초안 / 2차 최종본 제출"   // i18n-ok: 자료 값
  });
  renderStandardDeliverablesMetaTable();
  persistChanges();
  showToast("신규 표준 산출물 항목이 추가되었습니다. (1차·2차 제출 여부를 복수로 체크할 수 있습니다.)");
}

function resetStandardDeliverablesMeta() {
  openConfirmDialog("표준 산출물 목록을 기본 목록(8종)으로 되돌릴까요?", () => {
    standardDeliverablesMeta = JSON.parse(JSON.stringify(DEFAULT_STANDARD_DELIVERABLES));
    renderStandardDeliverablesMetaTable();
    persistChanges();
    showToast("표준산출물 관리 목록이 초기 기본값으로 복원되었습니다.");
  }, { ok: "기본값으로", kind: "warn" });
}

// 서브시스템 설정(subsystemsMetaTable) 엑셀 영역 복사/붙여넣기 연동
// 붙여넣기 엔진(grid-paste.js)이 이 파일보다 뒤에 읽히므로 화면을 다 읽은 뒤 등록
document.addEventListener("DOMContentLoaded", function registerSubsystemsPaste() {
  GridPaste.register("subsystemsMetaTable", {
    cols: [
      { key: "domain", label: "도메인", aliases: ["분야", "도메인상위그룹"] },
      { key: "code", label: "코드", aliases: ["서브시스템코드", "접두코드"] },
      { key: "name", label: "서브시스템명", aliases: ["서브시스템", "시스템명"] },
      { key: "type", label: "유형", aliases: ["프로젝트유형"], type: "enum", options: ["SDLC", "REQ"], defaultVal: "SDLC" },
      { key: "sdlcCode", label: "SDLC코드", aliases: ["sdlc타입", "sdlc타입코드"] },
      { key: "weight", label: "가중치", aliases: ["가중치%"], type: "num" },
      { key: "pm", label: "담당자", aliases: ["담당pm", "pm"] },
      { key: "desc", label: "개요", aliases: ["과업개요", "설명", "task개요"] }
    ],
    rowOps: false,   // 서브시스템 넣기 · 삭제는 화면의 단추로 (WBS · 산출물이 딸림)
    rowKey: "name", newKeyError: v => SubsysMeta.nameError(v),   // 자료가 이름으로 연결됨 — 붙여넣기 · 칸 비우기로 이름을 바꾸지 않음
    getList: () => subsystemsMeta,
    restoreList: snap => { subsystemsMeta.length = 0; snap.forEach(x => subsystemsMeta.push(x)); },
    newRow: preset => {
      const domains = getProjectDomains();
      const sdlcList = WBSEngine.getActiveSdlcList ? WBSEngine.getActiveSdlcList() : [];
      const n = subsystemsMeta.length + 1;
      const r = {
        domain: domains[0] || "공통",
        code: `SYS_${String(n).padStart(2, "0")}`,
        name: String((preset && preset.name) || "").trim(),
        type: "SDLC",
        sdlcCode: sdlcList[0] ? sdlcList[0].code : "SDLC_A",
        weight: 10,
        pm: "",
        desc: ""
      };
      subsystemsMeta.push(r);
      return r;
    },
    onDone: () => { renderSubsystemsMetaTable(); rebuildAll(); }
  });
});

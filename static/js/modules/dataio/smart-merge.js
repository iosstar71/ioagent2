// [Project Mgmt] 자료 내려받기 · 올리기 (SmartMergeCenter)
// =========================================================================
// 스마트병합(tab-merge) 통합 입출력 컨트롤러 (SmartMergeCenter)
// - 모든 작업자: 다운로드 및 담당 서브시스템 업로드
// - 기준정보 / 전체(ALL) 업로드: 관리자(SYS_ADMIN) 및 PM
// =========================================================================
const SmartMergeCenter = {
  isAdminOrPm() {
    return Permission.isManager();
  },

  // 업무·협업 데이터 전체(ALL) 업로드: 관리자·PM·총괄리더
  fileLabel(k) { const io = DataSets.io(k); return io ? io.file || io.label : k; },   // 파일 이름의 자료 이름 (datasets.js io)
  canBulkWork() {
    return Permission.canEditAllSubsystems();
  },

  refreshMergeUiPermissions() {
    const isPrivileged = this.isAdminOrPm();
    const list = getAllSubsystemNames();
    const curUser = AuthManager.getCurrentUser();
    const normRole = AuthManager.normalizeRole(curUser.role);

    // 상단 권한 안내 배지 갱신
    const bulk = this.canBulkWork();
    const badge = document.getElementById("mergeRoleNoticeBadge");
    if (badge) {
      const who = `${escapeHtml(curUser.name || curUser.empNo)} (${AuthManager.roleLabel(normRole)})`;
      badge.className = "status-badge-chip " + (isPrivileged ? "chip-completed" : bulk ? "chip-progress" : "chip-ready");
      badge.innerHTML = isPrivileged
        ? `👑 ${who} — 모든 자료 업로드 가능`
        : bulk
          ? `⭐ ${who} — 서브시스템 단위 자료 전체 업로드 (프로젝트 단위 자료는 다운로드만)`
          : `👤 ${who} — 담당 서브시스템(${escapeHtml(SubsysList.label(Permission.ownSubsystem()))}) 자료만 업로드`;
    }

    // 분야 드롭다운 갱신
    const domains = getProjectDomains();
    ["masterPkgDomainSelect", "workDataDomainSelect"].forEach(dId => {
      const dSel = document.getElementById(dId);
      if (!dSel) return;
      const curD = dSel.value || "ALL";
      dSel.innerHTML = `<option value="ALL">전체 도메인 (${domains.length}개)</option>` +
        domains.map(d => `<option value="${escapeHtml(d)}" ${d === curD ? "selected" : ""}>🗂️ ${escapeHtml(d)}</option>`).join("");
    });

    // 대상 서브시스템 드롭다운 갱신 (PM/관리자는 ALL 포함, 일반 작업자는 다운로드를 위해 ALL 선택 가능하되 업로드 시에는 개별 서브시스템 강제)
    ["masterPkgSubsysSelect", "workDataSubsysSelect"].forEach(sId => {
      const sSel = document.getElementById(sId);
      if (!sSel) return;
      const prevVal = sSel.value;
      sSel.innerHTML = "";

      const allOpt = document.createElement("option");
      allOpt.value = "ALL";
      allOpt.textContent = bulk
        ? `🌐 전체 서브시스템 (${list.length}개 · 다운로드/업로드)`
        : `🌐 전체 서브시스템 (다운로드 전용 · 올릴 때는 담당 서브시스템 선택)`;
      sSel.appendChild(allOpt);

      list.forEach(sys => {
        const meta = subsystemsMeta.find(m => m.name === sys || m.code === sys);
        const descShort = meta && meta.desc ? meta.desc.replace(/^\[[^\]]+\]\s*/, "").slice(0, 18) : "";
        const opt = document.createElement("option");
        opt.value = sys;
        opt.textContent = `🏢 ${sys}${descShort ? " (" + descShort + ")" : ""}`;
        sSel.appendChild(opt);
      });

      // 여러 서브시스템 담당: "내 담당 (A, B)" 한 줄 — 내 작업 파일 하나에 함께 담음
      const mo = SubsysPicker.mineOption(list);
      const multi = mo ? mo.value : "";
      if (mo) {
        const opt = document.createElement("option");
        opt.value = mo.value;
        opt.textContent = mo.label;
        sSel.insertBefore(opt, sSel.children[1] || null);
      }
      if (prevVal && (prevVal === "ALL" || list.includes(prevVal) || prevVal === multi)) {
        sSel.value = prevVal;
      } else if (multi) {
        sSel.value = multi;
      } else if (!bulk && !SubsysList.isAll(curUser.subsystem) && list.includes(SubsysList.parse(curUser.subsystem)[0])) {
        sSel.value = SubsysList.parse(curUser.subsystem)[0];
      } else {
        sSel.value = bulk ? "ALL" : (list[0] || "ALL");
      }
    });

    // 기준정보/서브시스템 업로드 버튼 상태 표시
    document.querySelectorAll(".btn-admin-pm-only").forEach(btn => {
      btn.style.opacity = isPrivileged ? "1" : "0.55";
      btn.title = isPrivileged
        ? "클릭하여 업로드"
        : "관리자(SYS_ADMIN) 또는 프로젝트 관리자(PM)만 업로드할 수 있습니다.";
    });
    // Task 데이터 건수 배지 갱신 및 서브시스템 선택 변경 이벤트 연결
    this.updateCountBadges();
    const sSel = document.getElementById("workDataSubsysSelect");
    if (sSel && !sSel.getAttribute("data-bound-cnt")) {
      sSel.setAttribute("data-bound-cnt", "1");
      sSel.addEventListener("change", () => this.updateCountBadges());
    }
  },

  // 프로젝트 기준정보를 2차원 테이블 행으로 직렬화
  buildConfigRows() {
    const rows = [];
    rows.push({ category: "BASIC", key: "systemTitle", value: projectConfig.systemTitle || "", extra1: "", extra2: "시스템 타이틀", extra3: "" });
    rows.push({ category: "BASIC", key: "projectName", value: projectConfig.projectName || "", extra1: "", extra2: "프로젝트명", extra3: "" });
    rows.push({ category: "BASIC", key: "projectStartDate", value: projectConfig.projectStartDate || "", extra1: "", extra2: "시작일", extra3: "" });
    rows.push({ category: "BASIC", key: "projectEndDate", value: projectConfig.projectEndDate || "", extra1: "", extra2: "종료일", extra3: "" });
    rows.push({ category: "BASIC", key: "reportDate", value: projectConfig.reportDate || "", extra1: "", extra2: "보고기준일", extra3: "" });
    rows.push({ category: "BASIC", key: "weekStartDay", value: String(projectConfig.weekStartDay ?? 5), extra1: "금요일=5, 월요일=1", extra2: "주차시작요일", extra3: "" });
    if (projectConfig.packageStamp) rows.push({ category: "BASIC", key: "packageStamp", value: projectConfig.packageStamp, extra1: projectConfig.packageBy || "", extra2: "프로젝트 파일버전", extra3: "" });
    if (projectConfig.weekNumbering) { const w = projectConfig.weekNumbering; rows.push({ category: "BASIC", key: "weekNumbering", value: `${w.basis}|${w.multiYear}|${w.format}`, extra1: "ANNUAL·PROJECT | PREFIX·CONTINUE | 형식", extra2: "주차표시", extra3: "" }); }
    rows.push({ category: "BASIC", key: "maxDeliverableRounds", value: String(projectConfig.maxDeliverableRounds ?? 2), extra1: "최대 4차", extra2: "산출물운영차수", extra3: "" });

    (projectConfig.domains || []).forEach((d, idx) => {
      rows.push({ category: "DOMAIN", key: `DOMAIN_${idx + 1}`, value: d, extra1: String(idx + 1), extra2: "상위 도메인", extra3: "" });
    });

    // 이 프로젝트에서 활성화한 SDLC 유형만 + 개선과제(REQ) 단계
    const activeCodes = WBSEngine.getActiveSdlcList().map(s => s.code);
    (projectConfig.customSdlcTypes || []).filter(s => !activeCodes.length || activeCodes.includes(s.code)).forEach(sdlc => {
      (sdlc.phases || []).forEach(ph => {
        rows.push({
          category: "SDLC_PHASE",
          key: `${sdlc.code}|${sdlc.name}`,
          value: ph.name,
          extra1: String(ph.weight || 0),
          extra2: ph.output || "",
          extra3: (ph.keywords || []).join(",")
        });
      });
    });

    const reqCode = projectConfig.activeReqPreset || "REQ_CUSTOM";
    const reqName = (ProcessLib.findReq(reqCode) || {}).name || reqCode;
    ReqPhaseManager.getPhases().forEach(ph => {
      rows.push({ category: "REQ_PHASE", key: `${reqCode}|${reqName}`, value: ph.name, extra1: String(ph.weight || 0), extra2: ph.output || "", extra3: (ph.keywords || []).join(",") });
    });

    (projectConfig.holidays || []).forEach(h => {
      rows.push({
        category: "HOLIDAY",
        key: h.type || "NATIONAL",
        value: h.name || "",
        extra1: h.date || "",
        extra2: WBSEngine.getDayOfWeekText(h.date),
        extra3: ""
      });
    });

    (standardDeliverablesMeta || []).forEach((std, idx) => {
      const rounds = [std.round1 ? "1" : "", std.round2 ? "2" : "", std.round3 ? "3" : "", std.round4 ? "4" : ""].filter(Boolean).join(",");
      rows.push({
        category: "STD_DELIV",
        key: std.phase || "분석설계단계",
        value: std.name || "",
        extra1: rounds,
        extra2: std.defaultDate || "",
        extra3: std.note || ""
      });
    });

    rows.push({ category: "BASIC", key: "progressBasis", value: projectConfig.progressBasis || "CALENDAR", extra1: "CALENDAR=달력일수, BUSINESS=영업일", extra2: "계획 진척률 산정 기준", extra3: "" });
    rows.push({ category: "BASIC", key: "progressMgmt", value: projectConfig.progressMgmt ? "IN" : "OUT", extra1: "OUT=제외, IN=포함", extra2: "전체 진척률에 PMO(사업관리) 서브시스템을 넣을지", extra3: "" });
    rows.push({ category: "BASIC", key: "delayGap", value: String(WBSEngine.delayGap()), extra1: "%p", extra2: "지연 판정: 계획보다 실적이 이 값 이상 적으면 지연", extra3: "" });
    rows.push({ category: "BASIC", key: "dueDays", value: String(WBSEngine.dueDays()), extra1: "일", extra2: "확인 알림: 이 일수 안에 마감되는 Task · 산출물", extra3: "" });
    const rule = Metrics.rateRule(projectConfig);
    rows.push({ category: "BASIC", key: "rateOk", value: String(rule.ok), extra1: "%", extra2: "달성률 판정: 이 값 이상이면 정상", extra3: "" });
    rows.push({ category: "BASIC", key: "rateWarn", value: String(rule.warn), extra1: "%", extra2: "달성률 판정: 이 값 이상이면 주의, 그 아래는 지연", extra3: "" });

    (projectConfig.milestones || []).forEach(m => {
      rows.push({ category: "MILESTONE", key: m.scope || "ALL", value: m.name || "", extra1: m.date || "", extra2: m.desc || "", extra3: m.id || "" });
    });

    return rows;
  },

  // 지금 적용 중인 값(정하지 않았으면 기본값)과 다를 때만 씀 — 내보낸 파일을 그대로 올리면 바뀌는 것이 없게
  _setIfNew(key, val, now) { if (val !== now) projectConfig[key] = val; },

  _phaseOf(name, weight, output, keywords, defWeight) {
    const w = parseFloat(weight);
    return { key: "", name, weight: isNaN(w) ? defWeight : w, output, keywords: String(keywords || "").split(",").map(x => x.trim()).filter(Boolean) };
  },

  // 같은 이름의 단계는 예전 열쇠를 그대로 (WBS 단계 매핑이 열쇠를 가리킴), 새 단계는 겹치지 않는 열쇠
  _keepPhaseKeys(phases, before, prefix) {
    const old = new Map((before || []).map(p => [p.name, p])), used = new Set((before || []).map(p => p.key));
    let n = 0;
    const nextKey = () => { do n++; while (used.has(prefix + n)); used.add(prefix + n); return prefix + n; };
    return phases.map(p => {
      const was = old.get(p.name) || {};
      return Object.assign({}, was, p, { key: was.key || nextKey(), keywords: p.keywords.length ? p.keywords : was.keywords || [p.name] });
    });
  },

  // 파일의 SDLC 유형(= 사용 중인 것)을 적용 — 파일에 없는 유형은 지우지 않고 「사용 안 함」으로 남김
  _applySdlcTypes(types) {
    const list = projectConfig.customSdlcTypes || (projectConfig.customSdlcTypes = []), codes = types.map(t => t.code);
    types.forEach(t => {
      const was = list.find(x => x.code === t.code), lib = ProcessLib.findSdlc(t.code);
      const phases = this._keepPhaseKeys(t.phases, was && was.phases, "p");
      if (was) Object.assign(was, { name: t.name, phases });
      else list.push({ code: t.code, name: t.name, desc: (lib && lib.desc) || phases.map(p => p.name).join(" ➔ "), phases });
    });
    const now = WBSEngine.getActiveSdlcList().map(x => x.code);
    if (now.length !== codes.length || now.some(c => !codes.includes(c))) projectConfig.activeSdlcCodes = codes;
  },

  applyConfigRows(rows, opts = {}) {
    if (!Array.isArray(rows) || rows.length === 0) return false;
    const domains = [];
    const sdlcMap = new Map();
    const holidays = [];
    const stdDelivs = [];
    const reqPhases = [];
    let reqCode = "";

    rows.forEach(r => {
      const cat = String(r.category || "").trim().toUpperCase();
      const k = String(r.key || "").trim();
      const val = String(r.value || "").trim();
      const ex1 = String(r.extra1 || "").trim();
      const ex2 = String(r.extra2 || "").trim();
      const ex3 = String(r.extra3 || "").trim();

      if (cat === "BASIC") {
        if (k === "systemTitle" && val) projectConfig.systemTitle = val;
        if (k === "projectName" && val) projectConfig.projectName = val;
        if (k === "projectStartDate" && val) projectConfig.projectStartDate = ExcelSync.readDate(val) || projectConfig.projectStartDate;
        if (k === "projectEndDate" && val) projectConfig.projectEndDate = ExcelSync.readDate(val) || projectConfig.projectEndDate;
        if (k === "reportDate" && val) projectConfig.reportDate = ExcelSync.readDate(val) || projectConfig.reportDate;
        if (k === "weekStartDay" && val) { const w = parseInt(val, 10); projectConfig.weekStartDay = isNaN(w) ? 5 : w; }   // 0 = 일요일
        if (k === "packageStamp" && val) { projectConfig.packageStamp = String(val); projectConfig.packageBy = String(r.extra1 || ""); }
        if (k === "weekNumbering" && val) { const [basis, multiYear, ...f] = String(val).split("|"); projectConfig.weekNumbering = { basis: basis === "PROJECT" ? "PROJECT" : "ANNUAL", multiYear: multiYear === "CONTINUE" ? "CONTINUE" : "PREFIX", format: f.join("|") || '"W"w' }; }
        if (k === "maxDeliverableRounds" && val) projectConfig.maxDeliverableRounds = Math.min(4, Math.max(1, parseInt(val, 10) || 2));
      } else if (cat === "DOMAIN" && val) {
        if (!domains.includes(val) && domains.length < DOMAIN_MAX) domains.push(val);
      } else if (cat === "SDLC_PHASE" && k && val) {
        const [sCode, sName] = k.split("|");
        const code = (sCode || "SDLC_CUSTOM").trim();
        if (!sdlcMap.has(code)) {
          sdlcMap.set(code, { code, name: (sName || code).trim(), desc: "", phases: [] });
        }
        const entry = sdlcMap.get(code);
        entry.phases.push(this._phaseOf(val, ex1, ex2, ex3, 20));
      } else if (cat === "REQ_PHASE" && k && val) {
        reqCode = (k.split("|")[0] || "").trim();
        reqPhases.push(this._phaseOf(val, ex1, ex2, ex3, 25));
      } else if (cat === "HOLIDAY" && val && ex1) {
        holidays.push({
          type: k === "CUSTOM" ? "CUSTOM" : "NATIONAL",
          name: val,
          date: ExcelSync.normalizeDate(ex1)
        });
      } else if (cat === "STD_DELIV" && val) {
        const rSet = ex1.split(",").map(s => s.trim());
        stdDelivs.push(Object.assign({
          phase: k || "분석설계단계",
          name: val,
          round1: rSet.includes("1"),
          round2: rSet.includes("2"),
          round3: rSet.includes("3"),
          round4: rSet.includes("4"),
          note: ex3
        }, ex2 ? { defaultDate: ExcelSync.normalizeDate(ex2) } : {}));
      }
    });

    if (domains.length > 0) projectConfig.domains = domains;
    if (sdlcMap.size > 0) this._applySdlcTypes([...sdlcMap.values()]);
    if (reqPhases.length > 0) {
      projectConfig.reqSdlcPhases = this._keepPhaseKeys(reqPhases, ReqPhaseManager.getPhases(), "r");
      if (reqCode && reqCode !== (projectConfig.activeReqPreset || "REQ_CUSTOM")) projectConfig.activeReqPreset = reqCode;
    }
    if (holidays.length > 0) projectConfig.holidays = holidays;
    const milestones = rows.filter(r => r.category === "MILESTONE" && r.value).map((r, i) => Object.assign({},
      (projectConfig.milestones || []).find(m => m.id && m.id === r.extra3),
      { id: r.extra3 || `MS-${Date.now().toString(36)}-${i}`, scope: r.key || "ALL", name: r.value, date: ExcelSync.normalizeDate(r.extra1), desc: r.extra2 || "" }));
    if (milestones.length > 0) projectConfig.milestones = milestones;
    rows.forEach(r => {
      if (r.category === "BASIC" && r.key === "progressBasis" && r.value) {
        projectConfig.progressBasis = r.value.trim() === "BUSINESS" ? "BUSINESS" : "CALENDAR";
      }
      if (r.category === "BASIC" && r.key === "progressMgmt" && r.value) this._setIfNew("progressMgmt", r.value.trim().toUpperCase() === "IN", !!projectConfig.progressMgmt);
      if (r.category === "BASIC" && r.key === "delayGap" && r.value !== "" && !isNaN(parseFloat(r.value))) this._setIfNew("delayGap", Math.max(0, parseFloat(r.value)), WBSEngine.delayGap());
      if (r.category === "BASIC" && r.key === "dueDays" && r.value !== "" && !isNaN(parseInt(r.value, 10))) this._setIfNew("dueDays", Math.max(1, parseInt(r.value, 10)), WBSEngine.dueDays());
    });
    const rateOf = k => parseFloat((rows.find(r => r.category === "BASIC" && r.key === k) || {}).value), rOk = rateOf("rateOk"), rWarn = rateOf("rateWarn");
    const now = Metrics.rateRule(projectConfig);
    if (Metrics.rateRuleOk(rOk, rWarn) && (rOk !== now.ok || rWarn !== now.warn)) projectConfig.rateRule = { ok: rOk, warn: rWarn };
    if (stdDelivs.length > 0) standardDeliverablesMeta = stdDelivs;
    return true;
  },

  // 1) 항목별 다운로드 (모든 작업자 허용)
  // scopeOverride: 화면 머리줄 [⬇ 내려받기]에서 그 화면의 서브시스템 조회 범위로 내려받을 때
  downloadItem(itemType, format, scopeOverride) {
    const scopeSel = document.getElementById("workDataSubsysSelect");
    const scope = (itemType === "config" || itemType === "subsystems")
      ? "ALL"
      : (scopeOverride || (scopeSel ? scopeSel.value : "ALL"));
    const isAll = scope === "ALL";

    if (format === "JSON") {
      let payload = {
        schemaVersion: "2026_v1.3",
        itemType: itemType,
        targetScope: scope,
        exportedAt: DayUtil.stamp()
      };
      if (itemType === "config") {
        payload.projectConfig = projectConfig;
        payload.standardDeliverablesMeta = standardDeliverablesMeta;
      } else if (itemType === "subsystems") {
        payload.subsystemsMeta = subsystemsMeta;
      } else {
        const io = DataSets.io(itemType), all = (io && DataRegistry.get(io.data)) || [];
        if (io) payload[io.data] = isAll ? all : all.filter(d => d.system === scope);
      }

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const filename = ExcelSync.stdName(SmartMergeCenter.fileLabel(itemType), [scope], "json");
      ExcelSync._triggerDownload(blob, filename);
      showToast(`[${itemType.toUpperCase()} JSON 다운로드 완료] ${filename}`);
      return;
    }

    // EXCEL 다운로드
    const schema = ExcelSync.TAB_SCHEMAS[itemType];
    if (!schema) return;
    let records = [];
    if (itemType === "config") records = this.buildConfigRows();
    else if (itemType === "subsystems") records = subsystemsMeta;
    else { const io = DataSets.io(itemType), all = (io && DataRegistry.get(io.data)) || []; records = isAll ? all : all.filter(d => d.system === scope); }

    const rows = ExcelSync.sheetRows(itemType, records);   // 엑셀 시트 한 장 (모든 내려받기가 같은 꼴)

    const blob = ExcelSync._buildXlsxBlob([
      { name: (DataSets.io(itemType) || {}).sheet || itemType.toUpperCase(), colWidths: schema.map(c => c.width || 18), rows }
    ]);
    const filename = ExcelSync.stdName(SmartMergeCenter.fileLabel(itemType), [scope], "xlsx");
    ExcelSync._triggerDownload(blob, filename);
    showToast(`[${itemType.toUpperCase()} 엑셀 다운로드 완료] ${filename}`);
  },

  _extractRowsFromSheets(sheets, targetTabKey) {
    const results = [], read = ExcelSync._rowReader(targetTabKey);
    sheets.forEach(sheet => {
      let colMap = null;
      let matchedSection = false;
      const sName = (sheet.name || "").toLowerCase();
      const io = DataSets.io(targetTabKey);   // 시트 이름으로 자료 찾기 (datasets.js io.rx)
      if ((io && io.rx && new RegExp(io.rx, "i").test(sName)) || (targetTabKey === "subsystems" && sName.includes("기준")) || sheets.length === 1) {
        matchedSection = true;
        colMap = ExcelSync._buildDefaultColMap(targetTabKey);
      }

      sheet.rows.forEach(cells => {
        const secTitle = ExcelSync._detectSectionTitle(cells);
        if (secTitle) {
          matchedSection = (secTitle === targetTabKey);
          if (matchedSection) colMap = ExcelSync._buildDefaultColMap(targetTabKey);
          return;
        }
        const hdr = ExcelSync._matchHeaderToSchema(cells, targetTabKey);
        if (hdr && hdr.tabKey === targetTabKey) {
          matchedSection = true;
          colMap = hdr.colMap;
          return;
        }
        if (matchedSection) {
          const row = read(cells, colMap, results.length);
          if (row) results.push(row);
        }
      });
    });
    read.finish();
    return results;
  },

  _mergeWorkArrayData(itemType, rawSource, targetScope) {
    let arr = [];
    if (Array.isArray(rawSource)) arr = rawSource;
    else if (rawSource && typeof rawSource === "object") {
      const io = DataSets.io(itemType);
      arr = io && Array.isArray(rawSource[io.data]) ? rawSource[io.data] : [];
    }
    if (arr.length === 0) throw new Error("반영할 데이터가 비어 있습니다.");

    const io = DataSets.io(itemType);
    if (!io) return;
    const before = wbsData;
    if (itemType === "wbs") Baseline.carry(wbsData, arr);   // 기준선은 지금 자료 쪽을 이어 받음
    if (targetScope === "ALL") {
      DataRegistry.set(io.data, arr);
    } else {
      // 단일 서브시스템 병합: 여러 서브시스템이 섞여 있어도 targetScope와 일치하는 데이터만 추출
      const filtered = arr.filter(x => {
        const sys = String(x.system || "").trim();
        return sys === targetScope || WBSEngine.getSubsystemCode(sys) === targetScope;
      }).map(x => Object.assign({}, x, { system: targetScope }));
      const finalRows = filtered.length > 0 ? filtered : arr.map(x => Object.assign({}, x, { system: targetScope }));
      DataRegistry.set(io.data, (DataRegistry.get(io.data) || []).filter(d => d.system !== targetScope).concat(finalRows));
    }
    if (itemType === "deliverables") deliverablesData.forEach((d, idx) => { d.id = idx + 1; });
    if (itemType === "wbs") { forgetWbsTasks(ExcelSync._wbsGone(before)); WBSEngine.fillPhaseKeys(wbsData); }   // 파일에 없어 지워진 Task 의 연결 — 표에서 지울 때와 같음
    ListKit.afterImport(itemType);   // 목록의 정리 규칙 (외부 의존: 서브시스템 · 관련 Task)
  },

  // 4) 상단 마스터 통합 패키지 업로드 (JSON / EXCEL)
  async uploadMasterPackage(e, format) {
    const file = e && e.target && e.target.files ? e.target.files[0] : null;
    if (e && e.target) e.target.value = "";
    if (!file) return;

    const sel = document.getElementById("masterPkgSubsysSelect");
    const targetScope = sel ? sel.value : "ALL";
    const isPrivileged = this.isAdminOrPm(); // 프로젝트 설정 반영 권한

    if (targetScope === "ALL" && !isPrivileged) {
      showToast("🚫 [권한 제한] 전체(ALL) 통합 업로드는 관리자(admin) 또는 프로젝트 관리자(PM)만 가능합니다. 개별 서브시스템을 선택해주세요.");
      return;
    }

    try {
      if (format === "JSON") {
        const text = await file.text();
        const data = JSON.parse(text);
        const backupName = BackupHistoryManager.createBackupSnapshot(`통합JSON업로드(${targetScope})`, targetScope, true);

        this._applyCollabPayload(data, targetScope);
        if (targetScope === "ALL" && isPrivileged) {
          const was = WBSEngine.phasesNow();
          if (data.projectConfig) projectConfig = Object.assign({}, projectConfig, Baseline.keepConfig(projectConfig, data.projectConfig));
          if (Array.isArray(data.standardDeliverablesMeta)) standardDeliverablesMeta = data.standardDeliverablesMeta;
          if (Array.isArray(data.subsystemsMeta) && data.subsystemsMeta.length > 0) subsystemsMeta = data.subsystemsMeta;
          WBSEngine.movePhaseLinks(was, wbsData, deliverablesData);
          DataSets.ioList("work").forEach(io => { if (Array.isArray(data[io.data])) this._mergeWorkArrayData(io.k, data[io.data], "ALL"); });
        } else {
          DataSets.ioList("work").forEach(io => { if (Array.isArray(data[io.data])) this._mergeWorkArrayData(io.k, data[io.data], targetScope); });
        }
        normalizeAndDeduplicateSubsystems();
      NoticeCommManager.cleanObsoleteChannelData();
        ExcelSync._ensureWbsAndSubsystemsIntegrity();
        WbsWeight.linkPhases(targetScope === "ALL" ? null : [targetScope]);
        this.syncConfigInputs();
        rebuildAll();
        showToast(`[통합 JSON(${targetScope}) 병합 완료]\n• 백업 생성: ${backupName}`);
      } else {
        const collabApplied = this._applyCollabSheets(await ExcelSync._parseUploadedFile(file), targetScope);
        if (collabApplied.length) showToast(`🤝 협업 데이터 반영: ${collabApplied.join(", ")}`);
        if (targetScope === "ALL" && !isPrivileged) {
          // 총괄리더: 기준정보를 제외한 업무 데이터만 서브시스템 단위로 병합
          const sheets = await ExcelSync._parseUploadedFile(file);
          DataSets.ioKeys("work").forEach(k => {
            const rows = this._extractRowsFromSheets(sheets, k);
            if (rows.length) this._mergeWorkArrayData(k, rows, "ALL");
          });
          WbsWeight.linkPhases();
          rebuildAll();
        } else if (targetScope === "ALL") {
          await ExcelSync.importMasterWorkbook({ target: { files: [file], value: "" } });
          normalizeAndDeduplicateSubsystems();
      NoticeCommManager.cleanObsoleteChannelData();
          rebuildAll();
        } else {
          await ExcelSync.importSubsystemWorkbook({ target: { files: [file], value: "" } }, targetScope);
          normalizeAndDeduplicateSubsystems();
      NoticeCommManager.cleanObsoleteChannelData();
          rebuildAll();
        }
      }
      this.refreshMergeUiPermissions();
    } catch (err) {
      showToast("통합 패키지 업로드 오류: " + err.message);
    }
  },

  syncConfigInputs() {
    const sEl = document.getElementById("cfgProjectStartDate");
    const eEl = document.getElementById("cfgProjectEndDate");
    const rEl = document.getElementById("globalReportDate");
    const wEl = document.getElementById("cfgWeekStartDay");
    const mEl = document.getElementById("cfgMaxDeliverableRounds");
    if (sEl) sEl.value = projectConfig.projectStartDate;
    if (eEl) eEl.value = projectConfig.projectEndDate;
    if (rEl) rEl.value = projectConfig.reportDate;
    if (wEl) wEl.value = projectConfig.weekStartDay;
    if (mEl) mEl.value = projectConfig.maxDeliverableRounds || 2;
    LayoutManager.init();
  },

  // ---- 협업 데이터 (주간보고 · 회의록 · 공지사항 · 소통 피드) 입출력 — 채팅 제외 ----
  COLLAB_DEFS: {
    weekly: {
      dataKey: "weeklyReportsData", sheet: "7_주간보고", label: "주간보고",
      cols: [["id", "보고서ID"], ["weekLabel", "보고주차"], ["scope", "작성단위"], ["scopeValue", "단위값"], ["status", "상태"], ["author", "작성자"], ["updatedAt", "저장일시"], ["currentWeekSummary", "금주요약"], ["nextWeekSummary", "차주요약"], ["issuesNotes", "현안"]],
      inScope: (r, sc) => r.scope === "SYS" ? SubsysList.has(sc, r.scopeValue) : false
    },
    meetings: {
      dataKey: "meetingsData", sheet: "8_회의록", label: "회의록",
      cols: [["id", "회의ID"], ["system", "서브시스템"], ["title", "회의명"], ["date", "회의일자"], ["startTime", "시작"], ["endTime", "종료"], ["location", "장소"], ["host", "주관"], ["status", "상태"], ["summary", "요약"]],
      fresh: { system: "ALL", status: "예정" },
      inScope: (r, sc) => SubsysList.has(sc, r.system) || r.system === "ALL"
    },
    notices: {
      dataKey: "noticesData", sheet: "9_공지", label: "공지",
      cols: [["id", "공지ID"], ["title", "제목"], ["priority", "중요도"], ["author", "작성자"], ["date", "등록일"], ["isPinned", "상단고정"], ["content", "내용"]],
      inScope: () => true
    },
    comms: {
      dataKey: "communicationsData", sheet: "10_소통피드", label: "소통피드",
      cols: [["id", "게시ID"], ["channel", "채널"], ["title", "제목"], ["taskId", "연계 Task"], ["author", "작성자"], ["date", "작성일"], ["content", "내용"]],
      inScope: (r, sc) => SubsysList.has(sc, r.channel) || r.channel === "전체"
    }
  },
  COLLAB_JSON_COL: "원본데이터(JSON)",

  _collabRecords(k, scope) {
    const def = this.COLLAB_DEFS[k];
    const all = DataRegistry.get(def.dataKey) || [];
    return !scope || scope === "ALL" ? all : all.filter(r => def.inScope(r, scope));
  },
  _collabSheet(k, scope) {
    const def = this.COLLAB_DEFS[k];
    const rows = [{ cells: def.cols.map(c => c[1]).concat(this.COLLAB_JSON_COL), styleId: 1, height: 25 }];
    this._collabRecords(k, scope).forEach(r => {
      const json = JSON.stringify(r);
      rows.push({ cells: def.cols.map(c => ExcelSync.sanitizeFormulaInjection(r[c[0]] === undefined ? "" : String(r[c[0]]))).concat(json.length > 32000 ? "" : json), styleId: 2, height: 20 });
    });
    return { name: def.sheet, colWidths: def.cols.map(() => 18).concat(40), rows };
  },

  // 같은 행(_uid · ID)은 갱신, 새 행은 추가 (범위 밖 항목은 제외)
  _upsertCollab(k, records, scope) {
    const def = this.COLLAB_DEFS[k];
    const list = DataRegistry.get(def.dataKey) || [], ix = RowMerge.index(list);
    let added = 0, updated = 0;
    (records || []).forEach(r => {
      if (!r || typeof r !== "object") return;
      if (scope && scope !== "ALL" && !def.inScope(r, scope)) return;
      if (!r.id) r.id = `${k.toUpperCase()}-${Date.now().toString(36)}-${added + updated}`;
      // 같은 행 찾기 = RowMerge.find (바뀌지 않는 _uid, 한쪽에 없으면 ID) — ID 만 같은 남의 행은 새 행으로
      const old = RowMerge.find(ix, r);
      let row = r;
      if (old) { Object.assign(old, r); row = old; updated++; }
      else { list.push(RowMerge.freshId(def.dataKey, ix, r)); added++; }
      if (row._uid) ix.byU.set(String(row._uid), row);
      ix.byI.set(String(row.id), row);
    });
    DataRegistry.set(def.dataKey, list);
    return added + updated ? `${def.label}(추가 ${added} · 갱신 ${updated})` : "";
  },

  _applyCollabPayload(data, scope) {
    const applied = [];
    Object.keys(this.COLLAB_DEFS).forEach(k => {
      const arr = data && data[this.COLLAB_DEFS[k].dataKey];
      if (Array.isArray(arr)) {
        const r = this._upsertCollab(k, arr, scope);
        if (r) applied.push(r);
      }
    });
    return applied;
  },

  // 보이는 칸 → 값 (undefined = 원본데이터의 값 그대로). 날짜 · 시각은 엑셀의 숫자를 되돌리고, 지운 칸은 비움 — 행을 알아보는 칸은 지워도 그대로
  COLLAB_MUST: ["id", "title", "date", "status", "system", "scope", "scopeValue", "weekLabel", "channel", "priority", "updatedAt"],
  _collabCell(key, cell, rec) {
    const s = ExcelSync.cellText(cell);
    if (!s) return this.COLLAB_MUST.includes(key) || rec[key] === undefined ? undefined : key === "isPinned" ? false : "";
    if (key === "isPinned") return s.toLowerCase() === "true";
    if (key === "date") return ExcelSync.readDate(s);
    if (/Time$/.test(key)) return ExcelSync.readTime(s);
    return s;
  },

  // 협업 시트 → 레코드 (반영하지 않음 — 올리기 미리 보기용)
  _collabRecordsFromSheets(k, sheets) {
    const def = this.COLLAB_DEFS[k];
    const hasHdr = sh => (sh.rows || []).some(cells => (cells || []).map(c => String(c || "").trim()).includes(def.cols[0][1]));
    const sheet = (sheets || []).find(sh => String(sh.name || "").replace(/\s/g, "") === def.sheet || String(sh.name || "").includes(def.label)) || (sheets || []).find(hasHdr);
    if (!sheet || !sheet.rows || !sheet.rows.length) return null;
    const hdrIdx = sheet.rows.findIndex(cells => (cells || []).map(c => String(c || "").trim()).includes(def.cols[0][1]));
    if (hdrIdx < 0) return null;
    const hdr = sheet.rows[hdrIdx].map(c => String(c || "").trim());
    const jsonCol = hdr.indexOf(this.COLLAB_JSON_COL);
    return sheet.rows.slice(hdrIdx + 1).map(cells => {
      let rec = Object.assign({}, def.fresh);
      if (jsonCol >= 0 && cells[jsonCol]) {
        try { rec = JSON.parse(cells[jsonCol]); } catch (e) { console.warn("[SmartMerge] row JSON unreadable, using the visible cells", e); }
      }
      def.cols.forEach(([key, label]) => {
        const ci = hdr.indexOf(label);
        const v = ci >= 0 ? this._collabCell(key, cells[ci], rec) : undefined;
        if (v !== undefined) rec[key] = v;
      });
      return rec.id || rec.title || rec.name ? rec : null;
    }).filter(Boolean);
  },

  _applyCollabSheets(sheets, scope, onlyKeys) {
    const applied = [];
    Object.keys(this.COLLAB_DEFS).filter(k => !onlyKeys || onlyKeys.includes(k)).forEach(k => {
      const def = this.COLLAB_DEFS[k];
      const sheet = (sheets || []).find(sh => String(sh.name || "").replace(/\s/g, "") === def.sheet || String(sh.name || "").includes(def.label));
      const records = sheet ? this._collabRecordsFromSheets(k, [sheet]) : null;
      if (!records) return;
      const r = this._upsertCollab(k, records, scope);
      if (r) applied.push(r);
    });
    return applied;
  },

  // ---- 다중선택(Multi-select) 기준정보 & Task데이터 입출력 ----
  MASTER_KEYS: ["config", "subsystems", "users"],
  // 서브시스템별 내려받기 · 올리기에 주간보고 · 회의록 포함 (공지 · 소통 · 기준정보는 프로젝트 전체 단위, 올리기는 PM 이상)
  get WORK_KEYS() { return DataSets.ioKeys("work").concat(DataSets.ioKeys("collab")); },
  WORK_COLLAB: ["weekly", "meetings"],


  updateCountBadges() {
    MergeTable.render();
    const scopeSel = document.getElementById("workDataSubsysSelect");
    const scope = scopeSel ? scopeSel.value : "ALL";
    const isAll = !scope || scope === "ALL";

    const wCnt = isAll ? wbsData.length : wbsData.filter(d => d.system === scope).length;
    const rCnt = isAll ? reqMasterData.length : reqMasterData.filter(r => r.system === scope).length;
    const dCnt = isAll ? deliverablesData.length : deliverablesData.filter(d => d.system === scope).length;
    const vCnt = isAll ? vocData.length : vocData.filter(v => v.system === scope).length;

    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setTxt("cntBadge_wbs", wCnt);
    setTxt("cntBadge_req", rCnt);
    setTxt("cntBadge_deliverables", dCnt);
    setTxt("cntBadge_voc", vCnt);
    setTxt("cntBadge_subsystems", subsystemsMeta.length);
    setTxt("cntBadge_users", projectUsers.length);
    this.WORK_COLLAB.forEach(k => setTxt(`cntBadge_${k}`, this._collabRecords(k, scope).length));
    ["notices", "comms"].forEach(k => setTxt(`cntBadge_${k}`, this._collabRecords(k, "ALL").length));
  },

  // 프로젝트 전체 엑셀(기준정보 · 업무 · 작업자 · 협업 시트) — 스마트병합 ④ 내려받기와 기준정보 > 백업 공용
  buildPackageSheets() {
    const cfgSchema = ExcelSync.TAB_SCHEMAS.config;
    const cfgRows = [
      { cells: cfgSchema.map(c => c.label), styleId: 1, height: 25 },
      ...this.buildConfigRows().map(r => ({
        cells: cfgSchema.map(c => r[c.key] || ""),
        styleId: 2,
        height: 20
      }))
    ];
    const sheets = [
      { name: "0_프로젝트기준정보", colWidths: cfgSchema.map(c => c.width || 20), rows: cfgRows }
    ];
    ExcelSync.SECTION_META.forEach(sec => {
      const schema = ExcelSync.TAB_SCHEMAS[sec.key];
      const data = ExcelSync.getTabData(sec.key);
      const sRows = ExcelSync.sheetRows(sec.key, data);
      sheets.push({ name: sec.sheetName, colWidths: schema.map(c => c.width || 16), rows: sRows });
    });

    // 이 프로젝트 참여자 (관리자 제외) — 올리면 그 프로젝트의 역할 · 담당으로 들어감
    const uSchema = ExcelSync.TAB_SCHEMAS.users;
    sheets.push({ name: DataSets.io("users").sheet, colWidths: uSchema.map(c => c.width || 18),
      rows: ExcelSync.sheetRows("users", this._projectUserRows(false)) });
    // 공유 자료 시트: 주간보고 · 회의록, 게시판이 있는 판(Workgroup)은 공지 · 게시판도 (엑셀 백업으로 되살릴 때 빠지지 않게)
    const board = !!document.getElementById("tab-notices");
    Object.keys(this.COLLAB_DEFS).filter(k => board || ["weekly", "meetings"].includes(k)).forEach(k => sheets.push(this._collabSheet(k, "ALL")));
    sheets.push(StaffList.sheet());
    return sheets;
  },

  // 작업자 목록 = 이 프로젝트에서의 역할 · 담당 서브시스템 · 부서 (작업자 정보는 프로젝트별)
  _projectUserRows(withAdmins) {
    return (projectUsers || []).filter(u => withAdmins || !ProjectContext.isAdminUser(u)).map(u => {
      const e = ProjectContext.effective ? ProjectContext.effective(u) : u;
      return { empNo: u.empNo, name: u.name, role: e.role, subsystem: e.subsystem || "ALL", dept: e.dept || u.dept || "", lang: u.lang || "ko" };
    });
  },

  // 작업자 가져오기: 이 프로젝트의 참여 정보(역할·담당·부서)로 추가·갱신 (목록에 없는 기존 작업자는 그대로 둠)
  _mergeUsersList(incomingUsers) {
    if (!Array.isArray(incomingUsers) || incomingUsers.length === 0) return;
    const pid = ProjectContext.current;
    const list = (projectUsers || []).slice();
    incomingUsers.forEach(inU => {
      if (!inU || !inU.empNo) return;
      const key = String(inU.empNo).toLowerCase();
      let row = list.find(u => String(u.empNo || "").toLowerCase() === key);
      if (!row) {
        const other = ProjectContext.findAny(key);
        if (other && !ProjectContext.isAdminUser(other) && !ProjectManager.isAdmin()) return; // 다른 프로젝트 멤버: 관리자만
        row = other || { empNo: inU.empNo, name: inU.name || inU.empNo, role: "MEMBER", pwdHash: "", lang: "ko" };
        list.push(row);
      }
      if (inU.name) row.name = inU.name;
      if (key === "admin" || ProjectContext.isAdminUser(row)) return;
      const cur = ProjectContext.member(row, pid) || {};
      const role = AuthManager.normalizeRole(inU.role || cur.role || "MEMBER");
      row.projectRoles = Object.assign({}, row.projectRoles, { [pid]: {
        role: role === "SYS_ADMIN" ? "PM" : role,
        subsystem: inU.subsystem || cur.subsystem || MemberList.firstSystem(),
        dept: inU.dept !== undefined ? inU.dept : (cur.dept || row.dept || "")
      } });
    });
    projectUsers = list;
  },

  _extractMasterSheetRows(sheets, targetKey) {
    const results = [], read = ExcelSync._rowReader(targetKey);
    sheets.forEach(sheet => {
      const sName = (sheet.name || "").toLowerCase();
      let matched = false;
      let colMap = null;

      if (
        (targetKey === "config" && (sName.includes("프로젝트기준") || sName.includes("기본정보") || sName.includes("config"))) ||
        (targetKey === "subsystems" && (sName.includes("서브시스템") || sName.includes("subsystem"))) ||
        (targetKey === "users" && (sName.includes("작업자") || sName.includes("사용자") || sName.includes("멤버") || sName.includes("인력") || sName.includes("user"))) ||
        sheets.length === 1
      ) {
        matched = true;
        colMap = ExcelSync._buildDefaultColMap(targetKey);
      }

      sheet.rows.forEach(cells => {
        const hdr = ExcelSync._matchHeaderToSchema(cells, targetKey);
        if (hdr && hdr.tabKey === targetKey) {
          matched = true;
          colMap = hdr.colMap;
          return;
        }
        if (matched) {
          const row = read(cells, colMap, results.length);
          if (row) results.push(row);
        }
      });
    });
    read.finish();
    return results;
  }
};

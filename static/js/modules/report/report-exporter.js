// -------------------------------------------------------------
// 주간/월간보고 Excel(.xlsx) & PPT(.pptx) 생성기
// + 업데이트 날짜·시간 기반 자동 백업 JSON 매니저(BackupHistoryManager)
// + 단일 서브시스템 지정 로컬 JSON 스마트 병합 매니저(JsonCollabManager)
// -------------------------------------------------------------

const BackupHistoryManager = {
  STORAGE_KEY: "WBS_BACKUP_JSON_HISTORY_V124",
  snapshots: [],

  init() {
    try {
      const raw = AppStore.getItem(this.STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) this.snapshots = parsed.slice(0, 15);
      }
    } catch (e) {
      this.snapshots = [];
    }
    this.renderBackupHistoryTable();
  },

  _formatTimestamp(dateObj = new Date()) {
    const t = DayUtil.stamp(19, dateObj);   // 프로젝트 시간대
    return { fileStamp: t.replace(/[-:]/g, "").replace(" ", "_"), displayTime: t };
  },

  // 스냅샷은 프로젝트별 (projectId) — opts.source 를 주면 그 저장 자료로 (다른 프로젝트 Task 초기화 전 등)
  createBackupSnapshot(actionType = "데이터업로드", targetSubsystem = "ALL", triggerFileDownload = true, opts = {}) {
    const now = new Date();
    const { fileStamp, displayTime } = this._formatTimestamp(now);
    const subCode = targetSubsystem === "ALL"
      ? "ALL"
      : ((typeof WBSEngine !== "undefined" && WBSEngine.getSubsystemCode) ? WBSEngine.getSubsystemCode(targetSubsystem) : targetSubsystem);
    const safeCode = String(subCode || "SUB").replace(/[^a-zA-Z0-9가-힣_-]/g, "_");
    const filename = ExcelSync.stdName("백업", [safeCode], "json", String(fileStamp).replace(/[^0-9]/g, ""));

    const pid = opts.projectId || (typeof ProjectContext !== "undefined" ? ProjectContext.current : "DEFAULT");
    const pname = opts.projectName || (typeof ProjectData !== "undefined" && pid === ProjectContext.current ? ProjectData.currentName() : pid);
    const src = opts.source || (typeof DataRegistry !== "undefined" ? DataRegistry.collect() : {});
    const cp = v => JSON.parse(JSON.stringify(v === undefined ? [] : v));
    const payload = {
      schemaVersion: "2026_v1.2.4",
      backupCreatedAt: displayTime,
      backupReason: actionType,
      targetSubsystem: targetSubsystem,
      projectId: pid,
      projectName: pname,
      exportedBy: AuthManager.getCurrentUser().empNo,
      projectConfig: cp(src.projectConfig || {}),
      subsystemsMeta: cp(src.subsystemsMeta),
      standardDeliverablesMeta: cp(src.standardDeliverablesMeta),
      projectUsers: opts.source ? [] : cp(typeof projectUsers !== "undefined" ? projectUsers : []),
      wbsData: cp(src.wbsData),
      deliverablesData: cp(src.deliverablesData),
      reqMasterData: cp(src.reqMasterData),
      vocData: cp(src.vocData),
      weeklyReportsData: cp(src.weeklyReportsData),
      meetingsData: cp(src.meetingsData),
      noticesData: cp(src.noticesData),
      communicationsData: cp(src.communicationsData)
    };

    // [SimpleL] 작업 폴더를 쓰면 복원 지점은 폴더의 backups/ 에 (브라우저를 비워도 남음 — FolderBackup)
    if (typeof FolderBackup !== "undefined" && FolderBackup.on() && !this._serverMode()) {
      FolderBackup.snapshot(actionType, payload).then(() => this.renderBackupHistoryTable());
      if (triggerFileDownload && this.autoDownload()) ExcelSync._triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" }), filename);
      return filename;
    }
    const snapEntry = {
      id: `BKP-${fileStamp}-${Math.random().toString(36).slice(2, 6)}`,
      filename,
      projectId: pid,
      projectName: pname,
      createdAt: displayTime,
      actionType,
      targetSubsystem,
      wbsCount: payload.wbsData.length,
      delivCount: payload.deliverablesData.length,
      reqCount: payload.reqMasterData.length,
      vocCount: payload.vocData.length,
      payload
    };

    this.snapshots.unshift(snapEntry);
    if (this.snapshots.length > 12) this.snapshots = this.snapshots.slice(0, 12);

    try {
      AppStore.setItem(this.STORAGE_KEY, JSON.stringify(this.snapshots));
    } catch (e) {
      // 용량 초과 시 최신 5개만 유지
      try {
        this.snapshots = this.snapshots.slice(0, 5);
        AppStore.setItem(this.STORAGE_KEY, JSON.stringify(this.snapshots));
      } catch (_) {}
    }

    // 업로드 전 자동 백업은 브라우저 스냅샷으로만 남기고, 파일 내려받기는 작업자가 켠 경우에만
    // DB 서버 방식: PM · 관리자의 복원 지점은 서버에도 보관 (다른 PC 에서도 복원)
    if (this._serverMode()) {
      const counts = {}; ["weeklyReportsData", "meetingsData", "noticesData", "communicationsData"].forEach(k => { counts[k] = (payload[k] || []).length; });
      const meta = { id: snapEntry.id, filename, createdAt: displayTime, actionType, targetSubsystem, projectId: pid, projectName: pname,
        wbsCount: snapEntry.wbsCount, delivCount: snapEntry.delivCount, reqCount: snapEntry.reqCount, vocCount: snapEntry.vocCount, counts };
      ServerBackend.request("/api/snapshots/save", { projectId: pid, meta, payload }, "POST", 30000).then(res => {
        if (!res.ok) showToast("⚠️ 스냅샷을 서버에 저장하지 못했습니다 (이 브라우저에는 저장됨): " + (res.message || ""));
        this.renderBackupHistoryTable();
      });
    }
    const shouldDownload = triggerFileDownload && this.autoDownload();
    if (shouldDownload && typeof ExcelSync !== "undefined") {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      ExcelSync._triggerDownload(blob, filename);
    }

    this.renderBackupHistoryTable();
    return filename;
  },

  AUTO_DL_KEY: "IOSTAR_BACKUP_AUTO_DOWNLOAD",
  autoDownload() {
    try { return AppStore.getItem(this.AUTO_DL_KEY) === "1"; } catch (e) { return false; }
  },
  setAutoDownload(on) {
    try { AppStore.setItem(this.AUTO_DL_KEY, on ? "1" : "0"); } catch (e) {}
    showToast(on ? "💾 업로드 전 자동 백업을 JSON 파일로도 다운로드합니다." : "💾 업로드 전 자동 백업은 브라우저 스냅샷으로만 남깁니다. (파일 다운로드 안 함)");
  },
  syncAutoDownloadBox() {
    const el = document.getElementById("chkAutoDownloadBackupJson");
    if (el) el.checked = this.autoDownload();
  },

  downloadSnapshotByIndex(idx) {
    const item = this.snapshots[idx];
    if (item && item.payload) this._download(item);
  },

  // 복원 지점은 이 브라우저에만 보관 (서버에는 남기지 않음 — 용량 10MB 제한)
  // 복원 지점을 서버에도 남기는 저장소(Workgroup)인가 — PM · 관리자의 복원 지점은 다른 PC 에서도 복원
  _serverMode() {
    return !!SyncManager.backend().keepsSnapshots && ProjectData.canManage() && !!ServerBackend.token;
  },
  async _serverItem(pid, id) {
    const res = await ServerBackend.request("/api/snapshots/get", { projectId: pid, id }, "POST", 30000);
    if (!res.ok) { showToast("⚠️ 스냅샷을 읽지 못했습니다: " + (res.message || "")); return null; }
    return Object.assign({}, res.meta, { payload: res.payload });
  },
  async downloadServer(pid, id) {
    const item = await this._serverItem(pid, id);
    if (item) this._download(item);
  },
  async restoreServer(pid, id) {
    const item = await this._serverItem(pid, id);
    if (item) openConfirmDialog(`[${item.projectName || pid}] ${item.createdAt} 시점으로 되돌릴까요? 지금 상태는 스냅샷으로 먼저 남깁니다.`, () => {
      this.createBackupSnapshot("시점복원직전백업", "ALL", false);
      this._restore(item);
    });
  },
  _download(item) {
    const blob = new Blob([JSON.stringify(item.payload, null, 2)], { type: "application/json;charset=utf-8" });
    ExcelSync._triggerDownload(blob, item.filename);
    showToast(`[백업 JSON 다운로드] ${item.filename} (${item.createdAt})`);
  },

  restoreSnapshotByIndex(idx) {
    const item = this.snapshots[idx];
    if (!item || !item.payload) return;
    this._restore(item);
  },
  _restore(item) {
    if (item.projectId && typeof ProjectContext !== "undefined" && item.projectId !== ProjectContext.current) {
      showToast(`⚠️ [${item.projectName || item.projectId}] 프로젝트의 백업입니다. 그 프로젝트로 들어가서 복원하세요.`);
      return;
    }
    const p = item.payload;
    if (p.projectConfig) Object.assign(projectConfig, p.projectConfig);
    ["weeklyReportsData", "meetingsData", "noticesData", "communicationsData"].forEach(k => { if (Array.isArray(p[k])) DataRegistry.set(k, JSON.parse(JSON.stringify(p[k]))); });
    if (Array.isArray(p.subsystemsMeta)) subsystemsMeta = JSON.parse(JSON.stringify(p.subsystemsMeta));
    if (Array.isArray(p.standardDeliverablesMeta)) standardDeliverablesMeta = JSON.parse(JSON.stringify(p.standardDeliverablesMeta));
    if (Array.isArray(p.wbsData)) wbsData = JSON.parse(JSON.stringify(p.wbsData));
    if (Array.isArray(p.deliverablesData)) deliverablesData = JSON.parse(JSON.stringify(p.deliverablesData));
    if (Array.isArray(p.reqMasterData)) reqMasterData = JSON.parse(JSON.stringify(p.reqMasterData));
    if (Array.isArray(p.vocData)) vocData = JSON.parse(JSON.stringify(p.vocData));
    if (typeof rebuildAll === "function") rebuildAll(true);
    if (typeof showToast === "function") {
      showToast(`[백업 시점 복원 완료] ${item.createdAt} (${item.filename}) 백업 상태로 복원되었습니다.`);
    }
  },

  // 복원 지점 목록 — 관리자: 모든 프로젝트 / PM: 지금 프로젝트 (DB 서버 방식은 서버에 보관된 목록)
  async renderBackupHistoryTable() {
    const tbody = document.getElementById("backupHistoryTableBody");
    if (!tbody) return;
    if (typeof FolderBackup !== "undefined" && FolderBackup.on() && !this._serverMode()) return FolderBackup.renderPoints();
    const cur = typeof ProjectContext !== "undefined" ? ProjectContext.current : "DEFAULT";
    const admin = typeof ProjectData !== "undefined" && ProjectData.isAdmin();
    const where = document.getElementById("bkSnapWhere");
    let rows;
    if (this._serverMode()) {
      const res = await ServerBackend.request("/api/snapshots/list", admin ? { all: true } : { projectId: cur });
      rows = (res.ok ? res.snapshots : []).map(m => ({ s: m, server: true }));
      if (where) where.textContent = `서버 보관 (data/snapshots, 프로젝트마다 최근 30개)${admin ? " · 모든 프로젝트" : " · 지금 프로젝트"}`;
    } else {
      rows = (this.snapshots || []).map((s, idx) => ({ s, idx })).filter(({ s }) => admin || (s.projectId || "DEFAULT") === cur);
      if (where) where.textContent = `이 브라우저에 최근 12개${admin ? " · 모든 프로젝트" : " · 지금 프로젝트"}`;
    }
    // 관리자: 프로젝트를 골라 볼 수 있음 (처음에는 지금 프로젝트)
    const pick = document.getElementById("bkSnapProject");
    if (pick) {
      pick.hidden = !admin;
      if (admin) {
        const ids = [...new Set(rows.map(({ s }) => s.projectId || "DEFAULT"))];
        const label = id => { const r = rows.find(({ s }) => (s.projectId || "DEFAULT") === id); return (r && r.s.projectName) || id; };
        if (this._pickPid === undefined) this._pickPid = cur;
        pick.innerHTML = `<option value="__ALL__">${escapeHtml(I18N.t("모든 프로젝트"))}</option>` + ids.map(id => `<option value="${escapeAttr(id)}">${escapeHtml(label(id))}</option>`).join("");
        pick.value = ids.includes(this._pickPid) || this._pickPid === "__ALL__" ? this._pickPid : "__ALL__";
        if (pick.value !== "__ALL__") rows = rows.filter(({ s }) => (s.projectId || "DEFAULT") === pick.value);
      }
    }
    if (!rows.length) {
      tbody.innerHTML = `<tr><td class="u-tc u-c-muted u-p-14" colspan="6">아직 만든 스냅샷이 없습니다. (올리기 · 복원 · 초기화 직전에 자동으로 만들어지고, [+ 지금 스냅샷 만들기]로 직접 만들 수 있습니다)</td></tr>`;
      return;
    }
    VList.render(tbody, rows, { key: x => x.s.id || x.s.filename || x.idx, row: ({ s, idx, server }) => {
      const other = s.projectId && s.projectId !== cur;
      const c = s.counts || {};
      const n = k => server ? c[k] : ((s.payload && Array.isArray(s.payload[k])) ? s.payload[k].length : undefined);
      const extra = [["weeklyReportsData", "주간보고"], ["meetingsData", "회의"], ["noticesData", "공지"], ["communicationsData", "소통"]]
        .filter(([k]) => n(k) !== undefined && n(k) !== null).map(([k, l]) => ` · ${l} ${n(k)}건`).join("");
      const dl = server ? `data-click="BackupHistoryManager.downloadServer" data-click-args="${UiEvents.args(s.projectId, s.id)}"` : `data-click="BackupHistoryManager.downloadSnapshotByIndex" data-click-args="${UiEvents.args(idx)}"`;
      const rs = server ? `data-click="BackupHistoryManager.restoreServer" data-click-args="${UiEvents.args(s.projectId, s.id)}"` : `data-click="BackupHistoryManager.restoreSnapshotByIndex" data-click-args="${UiEvents.args(idx)}"`;
      return `<tr>
        <td class="u-bold u-c-primary">${escapeHtml(s.createdAt || "")}</td>
        <td><span class="status-badge-chip chip-progress">${escapeHtml(s.actionType || "")}</span></td>
        <td><b>${escapeHtml(s.projectName || s.projectId || "(이전 버전)")}</b>${s.targetSubsystem && s.targetSubsystem !== "ALL" ? " · " + escapeHtml(s.targetSubsystem) : ""}</td>
        <td class="u-fs-xs" style="font-family:monospace;">${escapeHtml(s.filename || "")}</td>
        <td class="u-fs-xs">WBS ${s.wbsCount}건 · 산출물 ${s.delivCount}건 · REQ ${s.reqCount}건 · VOC ${s.vocCount}건${extra}</td>
        <td class="u-tc u-nowrap">
          <button class="btn btn-primary btn-sm" ${dl}>📥 JSON 다운로드</button>
          <button class="btn btn-warning btn-sm" ${other ? "disabled title=\"다른 프로젝트의 스냅샷입니다. 그 프로젝트로 들어가서 복원하세요.\"" : ""} ${rs}>⏪ 이 시점으로 복원</button>
          <button class="btn btn-danger btn-sm" data-click="BackupHistoryManager.remove" data-click-args="${server ? UiEvents.args(-1, s.projectId, s.id) : UiEvents.args(idx)}">🗑️ 삭제</button>
        </td>
      </tr>`;
    } });
  }
};

// 복원 지점 지우기 · 프로젝트 고르기 (관리자)
Object.assign(BackupHistoryManager, {
  pickProject(v) { this._pickPid = v; this.renderBackupHistoryTable(); },
  remove(idx, pid, id) {
    const s = idx >= 0 ? this.snapshots[idx] : null;
    const what = s ? `${s.createdAt || ""} · ${s.actionType || ""}` : id;
    openConfirmDialog(I18N.tf("복원 지점 [{w}] 을 지웁니다. 지운 복원 지점으로는 되돌릴 수 없습니다. 계속할까요?", { w: what }), async () => {
      if (idx >= 0) {
        this.snapshots.splice(idx, 1);
        try { AppStore.setItem(this.STORAGE_KEY, JSON.stringify(this.snapshots)); } catch (e) { console.error("[BackupHistory] remove", e); }
      } else {
        const res = await ServerBackend.request("/api/snapshots/delete", { projectId: pid, id });
        if (!res.ok) return showToast(I18N.tf("⚠️ 복원 지점을 지우지 못했습니다: {m}", { m: res.message || "" }), "error");
      }
      showToast(I18N.t("🗑️ 복원 지점을 지웠습니다."));
      this.renderBackupHistoryTable();
    });
  }
});

const ReportExporter = {
  _collectMetrics() {
    const repDate = projectConfig.reportDate || "2026-11-04";
    const repDay = WBSEngine.getDayOfWeekText(repDate);
    const projName = projectConfig.projectName || "차세대 통합 시스템 구축 프로젝트";
    const sysTitle = projectConfig.systemTitle || "Enterprise WBS & 프로젝트 통합 관리 시스템";

    const rootItems = wbsData.filter(d => d.level === 1);
    const wp = WBSEngine.weightedProgress(rootItems);   // 서브시스템별 진척률 × 서브시스템 가중치
    const totalPlan = wp.plan;
    const totalActual = wp.actual;
    const achieveRate = Metrics.achv(totalPlan, totalActual, 1).toFixed(1);

    let cntTotal = wbsData.length, cntComp = 0, cntProg = 0, cntDel = 0, cntReady = 0;
    wbsData.forEach(t => {
      const st = WBSEngine.getTaskStatus(t, repDate).code;
      if (st === "completed") cntComp++;
      else if (st === "delayed") cntDel++;
      else if (st === "progress") cntProg++;
      else cntReady++;
    });

    const allSystems = [...new Set([...subsystemsMeta.map(m => m.name), ...wbsData.map(d => d.system)].filter(Boolean))];
    const sdlcList = (typeof WBSEngine !== "undefined" && WBSEngine.getActiveSdlcList) ? WBSEngine.getActiveSdlcList() : [];
    const activeRounds = (typeof getActiveDeliverableRounds === "function") ? getActiveDeliverableRounds() : ["1차", "2차"];

    const subsystemRows = allSystems.map(sys => {
      const meta = subsystemsMeta.find(m => m.name === sys) || { domain: "공통", type: "SDLC", weight: 10, pm: "-" };
      const domain = meta.domain || WBSEngine.getSubsystemDomain(sys);
      const root = wbsData.find(d => d.system === sys && d.level === 1);
      const leafTasks = wbsData.filter(d => d.system === sys && d.isLeaf);
      const pVal = root ? root.pProg : 0;
      const aVal = root ? root.aProg : 0;
      const rate = Metrics.achv(pVal, aVal);
      const delCnt = leafTasks.filter(t => WBSEngine.getTaskStatus(t, repDate).code === "delayed").length;
      const sdlcSpec = WBSEngine.getSubsystemSdlcSpec(sys);
      const typeLabel = meta.type === "REQ" ? "개선타입(REQ)" : (sdlcSpec ? sdlcSpec.name : "표준SDLC");
      return [domain, sys, typeLabel, meta.pm || "-", WBSEngine.sysWeight(sys), leafTasks.length, `${pVal}%`, `${aVal}%`, `${rate}%`, delCnt];
    });

    // SDLC 타입별로 서브시스템 그룹핑
    const sdlcGroups = sdlcList.map(spec => {
      const groupSystems = allSystems.filter(sys => {
        const m = subsystemsMeta.find(x => x.name === sys);
        if (m && m.type === "REQ") return false;
        const curSpec = WBSEngine.getSubsystemSdlcSpec(sys);
        return curSpec && curSpec.code === spec.code;
      });
      const rows = groupSystems.map(sys => {
        const domain = WBSEngine.getSubsystemDomain(sys);
        const sysTasks = wbsData.filter(d => d.system === sys && d.isLeaf);
        const row = [domain, sys];
        spec.phases.forEach(ph => {
          const phTasks = sysTasks.filter(t => WBSEngine.matchTaskToPhase(t, ph, wbsData));
          let pAvg = 0, aAvg = 0;
          if (phTasks.length > 0) {
            const wSum = phTasks.reduce((acc, t) => acc + (parseFloat(t.weight) || 1), 0) || 1;
            pAvg = Math.round(phTasks.reduce((acc, t) => acc + (t.pProg * (parseFloat(t.weight) || 1)), 0) / wSum);
            aAvg = Math.round(phTasks.reduce((acc, t) => acc + (t.aProg * (parseFloat(t.weight) || 1)), 0) / wSum);
          }
          const r = Metrics.achv(pAvg, aAvg);
          row.push(`${pAvg}% / ${aAvg}% (${r}%)`);
        });
        const root = wbsData.find(d => d.system === sys && d.level === 1);
        const rp = root ? root.pProg : 0;
        const ra = root ? root.aProg : 0;
        const rr = Metrics.achv(rp, ra);
        row.push(`${rp}% / ${ra}% (${rr}%)`);
        return row;
      });
      return { spec, systems: groupSystems, rows };
    });

    const sdlcRows = (sdlcGroups[0] && sdlcGroups[0].rows) ? sdlcGroups[0].rows : [];

    const integratedRows = allSystems.map(sys => {
      const rs = Metrics.reqStats(reqMasterData.filter(r => r.system === sys)), sysReqs = rs.list, reqDone = rs.done, reqRate = rs.rate;

      let totDeliv = 0, totDelivDone = 0;
      const roundCells = activeRounds.map(rnd => {
        const list = deliverablesData.filter(d => d.system === sys && d.round === rnd);
        const done = list.filter(d => d.status === "보완완료").length;
        totDeliv += list.length;
        totDelivDone += done;
        return `${done} / ${list.length}건`;
      });
      const delivRate = Metrics.pct(totDelivDone, totDeliv);

      const vs = Metrics.vocStats(vocData.filter(v => v.system === sys)), sysVocs = vs.list, vocDone = vs.done, vocRate = vs.rate;

      const domain = (typeof WBSEngine !== "undefined") ? WBSEngine.getSubsystemDomain(sys) : "공통";
      return [
        domain,
        sys,
        `${reqDone} / ${sysReqs.length}건 (${reqRate}%)`,
        ...roundCells,
        `${delivRate}%`,
        `${vocDone} / ${sysVocs.length}건 (${vocRate}%)`
      ];
    });

    const delivStats = activeRounds.map(rnd => {
      const items = deliverablesData.filter(d => d.round === rnd);
      const done = items.filter(d => d.status === "보완완료").length;
      const rev = items.filter(d => d.status === "검토요청").length;
      const ing = items.filter(d => d.status === "작성중").length;
      const rdy = items.filter(d => d.status === "작성전").length;
      const rate = Metrics.pct(done, items.length);
      return [rnd, items.length, done, rev, ing, rdy, `${rate}%`];
    });

    return {
      projName,
      sysTitle,
      repDate,
      repDay,
      sdlcList,
      sdlcGroups,
      activeRounds,
      periodStr: `${projectConfig.projectStartDate} ~ ${projectConfig.projectEndDate}`,
      totalPlan,
      totalActual,
      achieveRate,
      cntTotal,
      cntComp,
      cntProg,
      cntDel,
      cntReady,
      subsystemRows,
      sdlcRows,
      integratedRows,
      delivStats
    };
  },

  // 대시보드 [📥 엑셀 보고서] = 주간보고 탭 상단 [엑셀 주간보고]와 동일한 출력물 (보고 기준일 주차 종합 주간보고, v1.0.9)
  exportExcelReport() {
    try {
      const w = WeeklyReportManager.findWeekForDate(projectConfig.reportDate);
      WeeklyReportManager.exportWeek(w ? w.weekNum : null);
    } catch (e) {
      console.error("주간보고 엑셀 생성 실패:", e);
      showToast("⚠️ 엑셀 보고서 생성 중 오류가 발생했습니다: " + e.message, "error");
    }
  }
};

// -------------------------------------------------------------
// 단일 서브시스템 제한 로컬 JSON 협업 매니저
// - 여러 서브시스템이 포함된 JSON이 올라와도 작업자가 지정한 [단 1개의 서브시스템 데이터]만 필터링하여 병합!
// - 병합 실행 시 업데이트 날짜 및 시간(YYYYMMDD_HHMMSS)으로 백업 JSON 자동 생성!
// -------------------------------------------------------------
const JsonCollabManager = {



};

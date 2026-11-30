// =============================================================================
// IOSTAR-PM SimpleL — 경량화 통합 컨트롤러 (SimpleMode, CSP 100% 준수)
// -----------------------------------------------------------------------------
//  1) 로그인 화면(ID_ONLY): PM이 등록한 멤버(PM / PL) 선택 시 암호 없이 즉시 시작,
//     프로젝트 정보·설정(tab-master) 및 Admin(tab-config) 진입 시에만 PW 확인
//  2) 복수 프로젝트 JSON 전환: [📂 폴더 · JSON]으로 로컬 폴더/JSON 열어 프로젝트 목록 자동 등록
//  3) 빠른 협업 버튼: PM은 [📥 파일 취합], PL은 [📤 담당 파트 제출]로 자동 전환
//  4) 6대 핵심 메뉴: 대시보드 · 일정(WBS) · 회의/Action · VOC · 테스트 결함 · 주간보고/취합
// =============================================================================
var SimpleMode = {
  _inited: false,
  _eventsBound: false,

  onAppReady() {
    this._inited = false;
    this.init();
    if (typeof ProjectManager !== "undefined") {
      Promise.resolve(ProjectManager.refreshList && ProjectManager.refreshList()).then(() => {
        if (ProjectManager.renderSelector) ProjectManager.renderSelector();
      });
    }
    // 기본 PPTX 디자인을 Executive A4로 자동 설정 (기존 classic 저장값 자동 업그레이드)
    if (typeof projectConfig !== "undefined" && projectConfig) {
      projectConfig.exportSettings = projectConfig.exportSettings || {};
      projectConfig.exportSettings.deck = projectConfig.exportSettings.deck || {};
      if (!projectConfig.exportSettings.deck.design || projectConfig.exportSettings.deck.design === "sk_exec") {
        projectConfig.exportSettings.deck.design = "exec_a4";
      }
    }
  },

  init() {
    if (this._inited) return;
    this._inited = true;
    if (typeof SyncManager !== "undefined" && !SyncManager.isLocal()) return;   // 로컬(SimpleL) 전용: 폴더 · 파일 기능 (Workgroup 은 서버)

    this._patchHeader();
    this._bindGlobalEvents();

    setTimeout(() => {
      if (typeof GShell !== "undefined") {
        const active = document.querySelector(".tab-pane.active");
        if (!active || active.id === "tab-home" || active.id === "tab-dashboard") GShell.go(HomeScreenManager.landingTab());
      }
      if (typeof SimpleEnhancements !== "undefined") SimpleEnhancements.init();
    }, 200);
  },

  _bindGlobalEvents() {
    if (this._eventsBound) return;
    this._eventsBound = true;
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sm-act]");
      if (btn) {
        const act = btn.getAttribute("data-sm-act");
        if (act === "open-pop") { e.stopPropagation(); this.toggleProjectPopover(); }
        else if (act === "pick-files") {
          document.getElementById("simpleProjPopover")?.remove();
          document.getElementById("simpleProjectJsonInput")?.click();
        }
        else if (act === "pick-folder") this.openProjectFolder();
        else if (act === "save-json") this.saveCurrentProjectJson();
        else if (act === "new-proj") this.createBlankProject();
        else if (act === "remove-proj") this.removeProjectFromList(btn.getAttribute("data-sm-pid"));
        return;
      }
      const pop = document.getElementById("simpleProjPopover");
      if (pop && !pop.contains(e.target) && e.target.id !== "simpleProjOpenBtn") pop.remove();
    });
    document.addEventListener("change", (e) => {
      if (e.target.id === "simpleProjectJsonInput") this.importProjectJsonFiles(e.target.files);
    });
  },

  _patchHeader() {
    const titleEl = document.getElementById("headerSystemTitleText");
    if (titleEl) titleEl.textContent = "IOSTAR-PM SimpleL";
    const verEl = document.getElementById("headerVersionBadge");
    if (verEl) verEl.textContent = "v" + ((typeof APP_CONFIG !== "undefined" && APP_CONFIG.version) || "1.3.0");

    if (!document.getElementById("simpleProjectJsonInput")) {
      const fileIn = document.createElement("input");
      fileIn.type = "file";
      fileIn.id = "simpleProjectJsonInput";
      fileIn.accept = ".json";
      fileIn.multiple = true;
      fileIn.style.display = "none";
      document.body.appendChild(fileIn);
    }
    if (typeof SaveFolder !== "undefined" && SaveFolder.load && !SaveFolder._loaded) SaveFolder.load();

    const oldQuick = document.getElementById("simpleMergeQuickBtn");
    if (oldQuick) oldQuick.remove();
  },

  pickJsonFile() {
    const inp = document.getElementById("simpleProjectJsonInput");
    if (inp) { inp.value = ""; inp.click(); }
  },

  _isPmOrAdmin() {
    if (typeof AuthManager === "undefined") return true;
    const r = AuthManager.getCurrentRole();
    return r === "SYS_ADMIN" || r === "PM";
  },

  _refreshQuickMergeUI() {
    const qBtn = document.getElementById("simpleMergeQuickBtn");
    if (!qBtn) return;
    if (this._isPmOrAdmin()) {
      qBtn.className = "simple-merge-quick";
      qBtn.textContent = "📥 파일 취합";
      qBtn.title = "PL들이 제출한 JSON 파일을 일괄 취합하거나 프로젝트 파일을 배포합니다";
    } else {
      const own = (typeof Permission !== "undefined" && typeof Permission.ownSubsystem === "function") ? Permission.ownSubsystem() : "";
      const label = (own && own !== "ALL") ? own : "담당 파트";
      qBtn.className = "simple-merge-quick pl-mode";
      qBtn.textContent = `📤 ${label} 제출`;
      qBtn.title = `담당 서브시스템(${label}) 자료만 JSON으로 내려받아 PM에게 전달합니다`;
    }
  },

  onQuickMerge() {
    if (!this._isPmOrAdmin() && typeof LocalPkg !== "undefined" && typeof LocalPkg.sendMine === "function") {
      LocalPkg.sendMine("JSON");
      return;
    }
    if (typeof GShell !== "undefined") GShell.go("tab-merge");
  },

  toggleProjectPopover() {
    const old = document.getElementById("simpleProjPopover");
    if (old) { old.remove(); return; }
    const btn = document.getElementById("simpleProjOpenBtn");
    const rect = btn ? btn.getBoundingClientRect() : { left: 160, bottom: 48 };
    const pop = document.createElement("div");
    pop.id = "simpleProjPopover";
    pop.className = "simple-popover";
    pop.style.left = Math.max(12, rect.left) + "px";
    pop.style.top = (rect.bottom + 6) + "px";
    const canDir = typeof window.showDirectoryPicker === "function";
    pop.innerHTML = `
      <h4>📂 프로젝트 JSON 열기 · 폴더 연결</h4>
      <button type="button" class="simple-pop-btn" data-sm-act="pick-files">
        📥 프로젝트 가져오기 (JSON · 복수 선택 가능)
      </button>
      ${canDir ? `<button type="button" class="simple-pop-btn" data-sm-act="pick-folder">
        📁 프로젝트 폴더 연결 &amp; JSON 자동 스캔
      </button>` : ""}
      <button type="button" class="simple-pop-btn" data-sm-act="save-json">
        💾 현재 프로젝트 JSON 파일로 저장
      </button>
      <button type="button" class="simple-pop-btn" data-sm-act="new-proj">
        ➕ 새 빈 프로젝트 만들기
      </button>
      ${(() => {
        const list = (typeof ProjectContext !== "undefined" && ProjectContext.projects) ? ProjectContext.projects.filter(p => p && p.id !== ProjectContext.DEFAULT) : [];
        if (!list.length) return "";
        return `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border-color,#e2e6ec);">
          <div style="font-size:11px;font-weight:700;color:var(--text-sub);margin-bottom:4px;">열린 프로젝트 목록 (${list.length})</div>
          ${list.map(p => `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:3px 0;font-size:12px;">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.name || p.id)}</span>
            <button type="button" class="btn btn-xs" data-sm-act="remove-proj" data-sm-pid="${escapeAttr(p.id)}" title="목록에서 닫기">×</button>
          </div>`).join("")}
        </div>`;
      })()}
      <div class="simple-pop-hint">
        복수 프로젝트를 별도 등록 화면 없이 JSON 파일로 열어 최상단 목록에서 바로 전환할 수 있습니다.
      </div>
    `;
    document.body.appendChild(pop);
  },

  async openProjectFolder() {
    document.getElementById("simpleProjPopover")?.remove();
    if (typeof window.showDirectoryPicker !== "function") return;
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: "readwrite" });
      if (typeof SaveFolder !== "undefined") {
        SaveFolder.handle = dirHandle;
        const pb = document.getElementById("simpleProjOpenBtn");
        if (pb) pb.textContent = `📁 ${dirHandle.name}`;
        SaveFolder._mode = "folder";
        if (typeof SaveFolder._put === "function") await SaveFolder._put(dirHandle);
      }
      const files = [];
      for await (const entry of dirHandle.values()) {
        if (entry.kind === "file" && entry.name.toLowerCase().endsWith(".json")) {
          files.push(await entry.getFile());
        }
      }
      if (files.length === 0) {
        if (typeof showToast === "function") showToast("선택한 폴더에 .json 프로젝트 파일이 없습니다.", "warning");
        return;
      }
      await this.importProjectJsonFiles(files);
    } catch (e) {
      if (e && e.name !== "AbortError") console.error("폴더 열기 오류:", e);
    }
  },


  // 프로젝트 가져오기 시 동일 프로젝트명 충돌 선택 모달 (이름 수정 후 추가 / 기존 덮어쓰기 / 취소)
  _askDuplicateImport(importName, existingName, fileName) {
    return new Promise(resolve => {
      const old = document.getElementById("simpleDupImportModal");
      if (old) old.remove();
      const esc = s => String(s || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const modal = document.createElement("div");
      modal.id = "simpleDupImportModal";
      modal.style.cssText = "position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px;";
      modal.innerHTML = `
        <div style="background:var(--bg-card);color:var(--text-main);border:1px solid var(--border-color);border-radius:12px;max-width:460px;width:100%;padding:20px;box-shadow:0 20px 40px rgba(0,0,0,.22);">
          <div style="font-weight:700;font-size:15px;margin-bottom:8px;">⚠️ 동일한 이름의 프로젝트가 이미 있습니다</div>
          <div style="font-size:13px;color:var(--text-muted,#475569);line-height:1.55;margin-bottom:14px;">
            가져온 파일(<b>${esc(fileName)}</b>)의 프로젝트명 <b>「${esc(importName)}」</b>이(가) 기존 프로젝트 <b>「${esc(existingName)}」</b>와(과) 같습니다.<br>
            새 이름으로 추가하거나 기존 프로젝트를 덮어쓸 수 있습니다.
          </div>
          <div style="margin-bottom:14px;">
            <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">이름 변경 후 새로 추가할 프로젝트명</label>
            <input type="text" id="dupImportNewName" value="${esc(importName)} (가져옴)" style="width:100%;padding:7px 10px;border:1px solid var(--border-color);border-radius:6px;font-size:13px;box-sizing:border-box;">
          </div>
          <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
            <button type="button" id="dupImportCancel" class="btn btn-sm" data-btn="cancel">취소</button>
            <button type="button" id="dupImportOverwrite" class="btn btn-sm" data-btn="danger">기존 프로젝트 덮어쓰기</button>
            <button type="button" id="dupImportRename" class="btn btn-sm" data-btn="add">이름 변경 후 새로 추가</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
      if (typeof ButtonStandard !== "undefined") ButtonStandard.apply(modal);
      const inp = modal.querySelector("#dupImportNewName");
      const done = res => { modal.remove(); resolve(res); };
      modal.querySelector("#dupImportCancel").onclick = () => done({ action: "cancel" });
      modal.querySelector("#dupImportOverwrite").onclick = () => done({ action: "overwrite", name: importName });
      modal.querySelector("#dupImportRename").onclick = () => {
        const nv = (inp.value || "").trim();
        if (!nv) { inp.focus(); return; }
        done({ action: "rename", name: nv });
      };
      inp.focus();
      inp.select();
    });
  },

  // 연결 폴더 스캔(SaveFolder.scanFolderProjects) 전용 단일 프로젝트 JSON 자동 등록
  async _importProjectJson(raw, fileName, silent) {
    try {
      if (!raw || typeof raw !== "object") return false;
      let payload = raw.snapshot || raw.data || raw.datasets || raw;
      if (raw.items && typeof raw.items === "object" && !payload.wbsData) {
        const bkKey = Object.keys(raw.items).find(k => k.indexOf("WBS_ENTERPRISE_SYSTEM_DATA") === 0 && raw.items[k]);
        if (bkKey) { try { payload = JSON.parse(raw.items[bkKey]); } catch (e) {} }
      }
      if (!payload || typeof payload !== "object") return false;
      if (!payload.projectConfig && !Array.isArray(payload.wbsData) && !Array.isArray(payload.subsystemsMeta)) return false;

      if (Array.isArray(payload.vocData) && !Array.isArray(payload.defectData)) {
        const isBug = v => v && (v.category === "버그" || v.vocType === "결함" || v.type === "결함" || v.isDefect);
        payload.defectData = payload.vocData.filter(isBug).map(b => Object.assign({}, b, { category: "버그", isDefect: true, testStage: b.testStage || b.stage || "통합테스트" }));
        payload.vocData = payload.vocData.filter(v => !isBug(v));
      }

      const cfg = payload.projectConfig || {};
      const baseName = String(fileName || "project.json").replace(/\.json$/i, "");
      const name = String(cfg.projectName || raw.projectName || baseName).trim() || baseName;
      const rawPid = String(raw.projectId || cfg.projectCode || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
      const pid = rawPid || ("PRJ_" + Math.abs(Array.from(baseName).reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 0)).toString(36).toUpperCase());

      if (!payload.projectConfig) payload.projectConfig = {};
      if (!payload.projectConfig.customFileName) payload.projectConfig.customFileName = baseName;
      payload.projectConfig.projectName = name;

      const list = (typeof ProjectContext !== "undefined" && typeof ProjectContext.localList === "function") ? ProjectContext.localList() : [];
      const existing = list.find(p => p.id === pid);
      const isDefault = typeof ProjectContext !== "undefined" && pid === ProjectContext.DEFAULT;

      // 이미 목록에 있고 기본 프로젝트이거나 현재 열려있는 프로젝트면 중복 덮어쓰기 방지 (단, 비어있는 경우 제외)
      if (existing && (isDefault || pid === ProjectContext.current)) {
        return false;
      }

      if (typeof LocalBackend !== "undefined" && typeof LocalBackend._write === "function") {
        LocalBackend._write(pid, payload, {});
      }
      const importedUsers = Array.isArray(raw.users) ? raw.users : (Array.isArray(payload.projectUsers) ? payload.projectUsers : null);
      if (importedUsers && importedUsers.length && typeof ProjectTransfer !== "undefined" && typeof ProjectTransfer.writeUsersLocal === "function") {
        try { ProjectTransfer.writeUsersLocal(pid, importedUsers); } catch (ue) {}
      }

      if (!existing && typeof ProjectContext !== "undefined") {
        list.push({
          id: pid, name, status: "ACTIVE", restricted: false, members: [],
          createdAt: new Date().toISOString().slice(0, 19).replace("T", " "),
          createdBy: "folder"
        });
        ProjectContext.projects = list;
        if (typeof ProjectContext.saveLocalList === "function") ProjectContext.saveLocalList(list);
        return true;
      }
      return false;
    } catch (e) {
      console.warn("[SimpleMode._importProjectJson]", fileName, e);
      return false;
    }
  },

  async importProjectJsonFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    let loaded = 0;
    let lastPid = null;

    for (const file of files) {
      try {
        const text = await file.text();
        const raw = JSON.parse(text);
        let payload = raw.snapshot || raw.data || raw.datasets || raw;
        if (raw && raw.items && typeof raw.items === "object" && !payload.wbsData) {
          const bkKey = Object.keys(raw.items).find(k => k.indexOf("WBS_ENTERPRISE_SYSTEM_DATA") === 0 && raw.items[k]);
          if (bkKey) {
            try { payload = JSON.parse(raw.items[bkKey]); } catch (e) {}
          }
        }
        if (!payload || typeof payload !== "object") continue;

        // vocData 내 결함 자동 분리
        if (Array.isArray(payload.vocData) && !Array.isArray(payload.defectData)) {
          const isBug = v => v && (v.category === "버그" || v.vocType === "결함" || v.type === "결함" || v.isDefect);
          payload.defectData = payload.vocData.filter(isBug).map(b => Object.assign({}, b, { category: "버그", isDefect: true, testStage: b.testStage || b.stage || "통합테스트" }));
          payload.vocData = payload.vocData.filter(v => !isBug(v));
        }

        const cfg = payload.projectConfig || {};
        let name = String(cfg.projectName || raw.projectName || file.name.replace(/\.json$/i, "")).trim() || "가져온 프로젝트";
        const rawPid = String(raw.projectId || cfg.projectCode || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
        let pid = rawPid || ("PRJ_" + Math.abs(Array.from(name).reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 0)).toString(36).toUpperCase());

        const existingList = (typeof ProjectContext !== "undefined")
          ? (typeof ProjectContext.localList === "function" ? ProjectContext.localList() : (ProjectContext.projects || []))
          : [];
        const dupByName = existingList.find(p => String(p.name || "").trim() === name);
        const dupById = existingList.find(p => p.id === pid);
        const dup = dupByName || dupById;

        if (dup) {
          const choice = await this._askDuplicateImport(name, dup.name || dup.id, file.name);
          if (!choice || choice.action === "cancel") continue;
          if (choice.action === "overwrite") {
            pid = dup.id;
            name = choice.name || name;
          } else if (choice.action === "rename") {
            name = String(choice.name || (name + " (사본)")).trim();
            pid = "PRJ_" + Date.now().toString(36).toUpperCase() + "_" + Math.random().toString(36).slice(2, 5).toUpperCase();
          }
          if (!payload.projectConfig) payload.projectConfig = {};
          payload.projectConfig.projectName = name;
        }

        if (typeof LocalBackend !== "undefined" && typeof LocalBackend._write === "function") {
          LocalBackend._write(pid, payload, {});
        } else if (typeof AppStore !== "undefined" && AppStore.setItem) {
          AppStore.setItem(`WBS_ENTERPRISE_SYSTEM_DATA_V164::${pid}`, JSON.stringify(payload));
        }
        // 외부 JSON에 포함된 멤버 목록(users / projectUsers)도 함께 로컬 저장소에 반영
        const importedUsers = Array.isArray(raw.users) ? raw.users : (Array.isArray(payload.projectUsers) ? payload.projectUsers : null);
        if (importedUsers && importedUsers.length && typeof ProjectTransfer !== "undefined" && typeof ProjectTransfer.writeUsersLocal === "function") {
          try { ProjectTransfer.writeUsersLocal(pid, importedUsers); } catch (ue) { console.warn("멤버 반영 경고:", ue); }
        }

        if (typeof ProjectContext !== "undefined") {
          const list = typeof ProjectContext.localList === "function" ? ProjectContext.localList() : (ProjectContext.projects || []);
          const ex = list.find(p => p.id === pid);
          if (!ex) {
            list.push({ id: pid, name: name, status: "ACTIVE", restricted: false, members: [], createdAt: DayUtil.today(), createdBy: "simple" });
          } else {
            ex.name = name;
            ex.status = "ACTIVE";
          }
          ProjectContext.projects = list;
          if (typeof ProjectContext.saveLocalList === "function") {
            ProjectContext.saveLocalList(list);
          } else if (typeof AppStore !== "undefined" && AppStore.setItem) {
            AppStore.setItem(ProjectContext.REG_KEY || "AX_PMYS_PROJECTS", JSON.stringify(list));
          }
        }
        // 폴더가 연결되어 있으면 폴더에도 즉시 저장
        if (typeof SaveFolder !== "undefined" && SaveFolder.isConnected && SaveFolder.isConnected() && SaveFolder.saveProject) {
          try { await SaveFolder.saveProject(pid, name, payload); } catch (fe) { console.warn("폴더 저장 경고:", fe); }
        }
        lastPid = pid;
        loaded++;
      } catch (err) {
        console.error("JSON 파일 로드 실패:", file.name, err);
      }
    }

    const inp = document.getElementById("simpleProjectJsonInput");
    if (inp) inp.value = "";

    if (loaded > 0 && lastPid) {
      try {
        const active = document.querySelector(".tab-pane.active");
        sessionStorage.setItem("AX_PMYS_LANDING_TAB", active && active.id !== "tab-home" && active.id !== "tab-dashboard" ? active.id : "tab-progress-v2");
      } catch (e) {}
      if (typeof SyncManager !== "undefined") {
        if (SyncManager._autoTimer) { clearTimeout(SyncManager._autoTimer); SyncManager._autoTimer = null; }
        SyncManager._suspendAuto = true;
      }
      if (typeof ProjectContext !== "undefined") ProjectContext.set(lastPid);
      if (typeof ProjectManager !== "undefined" && typeof ProjectManager.renderSelector === "function") {
        ProjectManager.renderSelector();
      }
      if (typeof showToast === "function") showToast(`프로젝트 JSON ${loaded}건을 불러와 전환합니다...`);
      if (typeof AppStore !== "undefined" && typeof AppStore.reload === "function") {
        await AppStore.reload();
      } else {
        window.location.reload();
      }
    } else {
      if (typeof showToast === "function") showToast("유효한 프로젝트 JSON 파일을 찾지 못했습니다.", "error");
    }
  },

  async removeProjectFromList(pid) {
    if (!pid || (typeof ProjectContext !== "undefined" && pid === ProjectContext.DEFAULT)) return;
    if (typeof ProjectContext !== "undefined") {
      const list = (typeof ProjectContext.localList === "function" ? ProjectContext.localList() : (ProjectContext.projects || [])).filter(p => p.id !== pid);
      ProjectContext.projects = list;
      if (typeof ProjectContext.saveLocalList === "function") ProjectContext.saveLocalList(list);
      if (typeof AppStore !== "undefined" && typeof LocalBackend !== "undefined" && LocalBackend._skey) {
        try { AppStore.removeItem(LocalBackend._skey(pid)); } catch (e) {}
      }
      if (ProjectContext.current === pid) {
        ProjectContext.set(ProjectContext.DEFAULT);
        if (typeof AppStore !== "undefined" && AppStore.reload) await AppStore.reload();
        return;
      }
    }
    if (typeof ProjectManager !== "undefined" && ProjectManager.renderSelector) ProjectManager.renderSelector();
    document.getElementById("simpleProjPopover")?.remove();
    this.toggleProjectPopover();
    if (typeof showToast === "function") showToast("프로젝트를 목록에서 닫았습니다.");
  },

  async createBlankProject() {
    document.getElementById("simpleProjPopover")?.remove();
    const name = (window.prompt("새 프로젝트 이름을 입력하세요:", "신규 프로젝트") || "").trim();
    if (!name) return;
    const pid = "PRJ_" + Date.now().toString(36).toUpperCase().slice(-8);
    const curYear = new Date().getFullYear();
    const blank = {
      projectConfig: {
        systemTitle: (typeof APP_VERSION !== "undefined" && APP_VERSION.title) || "IOSTAR-PM SimpleL",
        projectName: name,
        domains: ["기본분야"],
        customSdlcTypes: (typeof WBSEngine !== "undefined" && WBSEngine.DEFAULT_SDLC_PRESETS && typeof DataRegistry !== "undefined")
          ? [DataRegistry.clone(WBSEngine.DEFAULT_SDLC_PRESETS.COMPACT), DataRegistry.clone(WBSEngine.DEFAULT_SDLC_PRESETS.DETAILED)] : [],
        maxDeliverableRounds: 2,
        projectStartDate: `${curYear}-01-01`,
        projectEndDate: `${curYear}-12-31`,
        weekStartDay: 1,
        reportDate: DayUtil.today(),
        progressBasis: "CALENDAR",
        idPrefixConfig: { wbsPrefix: "WBS", wbsUseSubCode: true, reqPrefix: "REQ", reqUseSubCode: true, vocPrefix: "VOC", vocUseSubCode: true, defPrefix: "DEF", defUseSubCode: true },
        holidays: []
      },
      subsystemsMeta: [], standardDeliverablesMeta: [], wbsData: [], deliverablesData: [],
      reqMasterData: [], vocData: [], defectData: [], noticesData: [], communicationsData: [], meetingsData: [], weeklyReportsData: []
    };
    if (typeof LocalBackend !== "undefined" && typeof LocalBackend._write === "function") LocalBackend._write(pid, blank, {});
    if (typeof ProjectContext !== "undefined") {
      const list = typeof ProjectContext.localList === "function" ? ProjectContext.localList() : (ProjectContext.projects || []);
      list.push({ id: pid, name, status: "ACTIVE", restricted: false, members: [], createdAt: DayUtil.today(), createdBy: (AuthManager.getCurrentUser() || {}).empNo || "admin" });
      ProjectContext.projects = list;
      if (typeof ProjectContext.saveLocalList === "function") ProjectContext.saveLocalList(list);
      if (typeof SyncManager !== "undefined") {
        if (SyncManager._autoTimer) { clearTimeout(SyncManager._autoTimer); SyncManager._autoTimer = null; }
        SyncManager._suspendAuto = true;
      }
      ProjectContext.set(pid);
    }
    if (typeof showToast === "function") showToast(`✅ [${name}] 새 프로젝트를 생성했습니다.`);
    if (typeof AppStore !== "undefined" && typeof AppStore.reload === "function") await AppStore.reload();
    else window.location.reload();
  },

  saveCurrentProjectJson() {
    document.getElementById("simpleProjPopover")?.remove();
    if (typeof SmartMergeCenter !== "undefined" && typeof SmartMergeCenter.downloadMasterPackage === "function") {
      SmartMergeCenter.downloadMasterPackage("JSON");
      return;
    }
    if (typeof SyncManager !== "undefined" && typeof SyncManager.save === "function") {
      SyncManager.save(null, { notify: true, forceFile: true });
    }
  }
};
window.SimpleMode = SimpleMode;

window.addEventListener("DOMContentLoaded", () => {
  setTimeout(() => SimpleMode.init(), 80);
});

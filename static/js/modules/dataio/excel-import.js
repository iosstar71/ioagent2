// =============================================================================
// 엑셀 업로드 (ExcelSync 의 일부) — 머리글을 자료 열에 맞추고, 행을 자료로 바꿔 마스터 · 서브시스템 파일을 불러옴
// modules/dataio/excel-sync.js · excel-format.js 다음에 불러옴
// =============================================================================
Object.assign(ExcelSync, {


  // ---------------------------------------------------------------------------
  // 3. 멀티 포맷 파서 (.xlsx / HTML .xls / XML .xls / .csv / .tsv 모두 지원)
  // ---------------------------------------------------------------------------
  async _parseUploadedFile(file) {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);

    // 1) ZIP 시그니처 확인 (PK\x03\x04 -> 표준 .xlsx 파일)
    if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      const sheets = await this._parseXlsxBuffer(buffer);
      // 0.9.71 까지 받은 WBS 입력양식의 「가중치」는 Task 의 점수 — 단계 가중치(%)로 읽지 않게
      sheets.filter(s => /WBS_입력양식/.test(s.name || "") && s.rows[0]).forEach(s => { s.rows[0] = s.rows[0].map(c => (String(c || "").trim() === "가중치" ? WbsCols.label("weightScore") : c)); });
      return sheets;
    }

    // 2) 텍스트 기반 파일 (HTML .xls, XML .xls, .csv, .tsv) - UTF-8 및 EUC-KR 자동 감지
    let text = "";
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch (_) {   // debt-ok: UTF-8 이 아니면 EUC-KR 로 읽음
      try {
        text = new TextDecoder("euc-kr").decode(buffer);
      } catch (e2) {   // debt-ok: 둘 다 아니면 깨진 글자를 빼고 읽음
        text = new TextDecoder("utf-8").decode(buffer);
      }
    }
    text = text.replace(/^\uFEFF/, "");

    if (/<Workbook[\s>]/i.test(text) && /<Row[\s>]/i.test(text)) {
      return this._parseSpreadsheetMl(text);
    }
    if (/<table[\s>]|<tr[\s>]|<td[\s>]/i.test(text)) {
      return this._parseHtmlTables(text);
    }
    return [{ name: "CSV", rows: this._parseCsv(text) }];
  },


  // ---------------------------------------------------------------------------
  // 4. 섹션/헤더 자동 인식 및 데이터 정규화 엔진
  // ---------------------------------------------------------------------------
  // 통합 파일의 묶음 제목 줄 → 자료 종류 (datasets.js io.wb — 번호 없이 한국어 제목 또는 괄호 안 영어, 예전 파일의 번호가 달라도 알아봄)
  _detectSectionTitle(cells) {
    const joined = cells.join(" ").trim();
    if (!joined) return null;
    const hit = DataSets.ioList().find(io => io.wb && (joined.includes(io.wb.replace(/\s*\(.*\)$/, "")) || joined.includes((io.wb.match(/\(([^)]+)\)/) || [])[1] || "\u0000")));
    return hit ? hit.k : null;
  },


  _matchHeaderToSchema(cells, targetTabKey = null) {
    const norm = c => String(c || "").toLowerCase().replace(/\s+/g, "");   // 띄어쓰기만 다른 머리글은 같은 것
    const normCells = cells.map(norm), ignored = new Set([...this.IGNORED_HEADERS].map(norm));
    // 자동으로 알아볼 자료: WBS · 서브시스템 + 열 정의가 있는 목록 (엑셀 열이 들어간 것 — ListKit.installExcel)
    const candidates = targetTabKey ? [targetTabKey] : ["wbs", "subsystems"].concat(DataSets.ioKeys("work").filter(k => ListKit.byKind(k) && this.TAB_SCHEMAS[k]));

    let bestTab = null;
    let bestMap = null;
    let bestMatchCount = 0;

    candidates.forEach((tabKey) => {
      const aliases = tabKey === "wbs" ? WbsCols.excelAliases() : this.HEADER_ALIASES[tabKey];
      if (!aliases) return;
      const colMap = {}, labels = new Map((this.TAB_SCHEMAS[tabKey] || []).map(c => [c.key, c.label]));   // 내보낼 때 쓰는 이름은 늘 알아봄
      let matchCount = 0;

      // 이름이 정확히 같은 열 먼저, 그다음 다른 이름으로 (「비고」가 앞에 있어도 「산출물」 열을 밀어내지 않게)
      const taken = new Set(), pass = hit => normCells.forEach((cellText, colIdx) => {
        if (!cellText || ignored.has(cellText) || taken.has(colIdx)) return;
        const fieldKey = Object.keys(aliases).find(k => colMap[k] === undefined && hit(k, cellText));
        if (!fieldKey) return;
        colMap[fieldKey] = colIdx;
        taken.add(colIdx);
        matchCount++;
      });
      pass((k, t) => norm(labels.get(k)) === t);
      pass((k, t) => aliases[k].some(a => norm(a) === t));

      if (matchCount >= 3 && matchCount > bestMatchCount) {
        bestMatchCount = matchCount;
        bestTab = tabKey;
        bestMap = colMap;
      }
    });

    if (bestTab) {
      return { tabKey: bestTab, colMap: bestMap };
    }
    return null;
  },


  _buildDefaultColMap(tabKey) {
    const schema = this.TAB_SCHEMAS[tabKey] || [];
    const map = {};
    schema.forEach((col, idx) => {
      map[col.key] = idx;
    });
    return map;
  },


  _extractRowObject(tabKey, cells, colMap) {
    const schema = this.TAB_SCHEMAS[tabKey] || [];
    const activeMap = colMap || this._buildDefaultColMap(tabKey);
    const raw = {};
    let nonEmptyCount = 0;

    schema.forEach(col => {
      const cIdx = activeMap[col.key];
      if (cIdx === undefined) return;   // 파일에 없는 열: 자리를 짐작해 다른 열의 값을 읽지 않음 (지금 값은 _rowReader 가 이어 받음)
      const val = this.cellText(cells[cIdx]);
      raw[col.key] = val;
      if (val !== "") nonEmptyCount++;
    });

    if (nonEmptyCount < 2) return null;
    return raw;
  },


  // 한 줄 → 자료 행 (모든 엑셀 올리기가 같은 규칙). 파일에 없는 칸 — 지운 열, 엑셀에 내보내지 않는 연결 · 표시 — 은 지금 자료의 같은 행에서 이어 받음
  //  같은 행 = 서브시스템 이름 / ID (여러 서브시스템에 같은 ID 가 있으면 서브시스템까지, 번호가 밀릴 수 있는 WBS · 산출물은 이름까지 같아야 함)
  _rowReader(kind) {
    const keys = new Set((this.TAB_SCHEMAS[kind] || []).map(c => c.key)), io = DataSets.io(kind), used = new Set(), byId = new Map(), shifted = new Set();
    const listObj = ListKit.byKind(kind) ? ListKit.obj(ListKit.byKind(kind)) : null;
    const idOf = r => String((kind === "subsystems" ? r.name : r.id) || ""), named = kind === "wbs" || kind === "deliverables";
    const now = ["config", "users"].includes(kind) ? [] : (io && DataRegistry.get(io.data)) || [];
    now.filter(Boolean).forEach(r => { const k = idOf(r); if (k) byId.set(k, (byId.get(k) || []).concat(r)); });
    //  파일에서 줄을 넣거나 지워 번호가 밀린 WBS · 산출물은 서브시스템 + 이름이 하나뿐인 행으로 찾음 — 고유 키 · 연결 · 기준선이 끊기거나 옆 Task 로 옮겨 가지 않게
    const byName = new Map(), nameOf = r => `${r.system || ""}\u0001${String(r.name || "").trim()}`;
    if (named) now.filter(r => r && r.name).forEach(r => byName.set(nameOf(r), byName.has(nameOf(r)) ? null : r));
    const same = (row, raw) => {
      const list = (byId.get(idOf(row)) || []).filter(r => !used.has(r) && (!named || !("name" in raw) || r.name === row.name));
      const hit = list.length > 1 ? list.find(r => r.system === row.system) : list[0];
      if (hit || !named || !("name" in raw)) return hit;
      const moved = byName.get(nameOf(row));
      if (!moved || used.has(moved)) return undefined;
      shifted.add(row.system);
      return moved;
    };
    const unseen = (row, raw) => f => !(f in row) || (keys.has(f) && !(f in raw));
    const take = (row, raw, was) => {
      used.add(was);
      Object.keys(was).filter(unseen(row, raw)).forEach(f => { row[f] = was[f]; });
      // 파일에서 고친 칸은 화면에서 고칠 때와 같은 규칙으로 — 보이는 번호를 고쳤으면 숨은 연결 키도 버림 (남기면 예전 것으로 되돌아감)
      if (kind !== "wbs") return ListKit.putChanges(kind, row, raw, was);
      const txt = t => WBSEngine.preds(t).map(p => WBSEngine.predText(p)).join();
      if ("pred" in raw && txt(row) !== txt(was)) row.predUids = [];
      if ("reqId" in raw && row.reqId !== String(was.reqId || "")) row.reqUid = "";
    };
    const read = (cells, colMap, index) => {
      const raw = this._extractRowObject(kind, cells, colMap);
      Object.keys(raw || {}).filter(f => this.isDateCol(f) && this.readDate(raw[f]) === undefined).forEach(f => delete raw[f]);   // 읽을 수 없는 날짜 = 없는 칸 (지금 값)
      if (kind === "wbs") ["weight", "weightScore", "pProg", "aProg"].forEach(f => { const v = String((raw && raw[f]) ?? "").trim(); if (v && !/\d/.test(v) && v !== "-") delete raw[f]; });   // 읽을 수 없는 숫자도 같게
      if (kind === "wbs") ["weight", "weightScore", "pProg", "aProg"].forEach(f => { if (raw && String(raw[f] ?? "x").trim() === "") delete raw[f]; });   // 비운 숫자 칸 = 적지 않음 → 지금 값 (0 은 0 이라고 적음)
      const row = raw && this._normalizeRowData(kind, raw, index);
      if (!row) return null;
      if (kind === "users") { Object.keys(row).filter(f => keys.has(f) && unseen(row, raw)(f)).forEach(f => delete row[f]); return row; }   // 있는 멤버의 값은 _mergeUsersList 가 이어 받음
      const was = same(row, raw);
      if (named) read.rows.push({ row, raw, was });
      if (was) take(row, raw, was);
      else if (listObj && listObj.newFromExcel) listObj.newFromExcel(row);
      return row;
    };
    read.rows = [];
    // 다 읽은 뒤: 이름만 고친 줄 — 번호가 같고, 그 번호의 예전 이름이 파일 어디에도 없고, 그 서브시스템에 번호가 밀린 줄이 없을 때 같은 행으로 (고유 키 · 연결 · 단계 가중치를 이어 받음)
    //  그래도 새 단계인데 파일에 단계 가중치 열이 없으면 형제 단계의 평균 (WBS 엑셀 편집에서 반영할 때와 같음)
    read.finish = () => {
      const fresh = read.rows.filter(x => !x.was);
      fresh.forEach(x => {
        x.was = shifted.has(x.row.system) ? null : (byId.get(idOf(x.row)) || []).find(r => !used.has(r) && r.system === x.row.system && (kind !== "wbs" || (parseInt(r.level, 10) || 1) === x.row.level));
        if (x.was) take(x.row, x.raw, x.was);
      });
      if (kind !== "wbs") return;
      // 가중치 점수는 최하위 Task 만 — 상위 · 단계 줄에 적힌 값은 쓰지 않음 (붙여넣기와 같음)
      read.rows.forEach((x, i) => { const n = read.rows[i + 1]; if (n && n.row.system === x.row.system && n.row.level > x.row.level && "weightScore" in x.raw) { if (x.was && "weightScore" in x.was) x.row.weightScore = x.was.weightScore; else delete x.row.weightScore; } });
      // 하위를 모두 지워 최하위가 된 줄: 비어 있는 일정은 계산돼 있던 값을 이어 씀 (양식은 상위 줄의 일정을 비워 내려받음)
      read.rows.forEach((x, i) => { const n = read.rows[i + 1], leaf = !(n && n.row.system === x.row.system && n.row.level > x.row.level); if (leaf && x.was && !x.was.isLeaf) ["pStart", "pEnd", "aStart"].forEach(f => { if (!x.row[f]) x.row[f] = x.was[f] || ""; }); });
      const isNew = new Set(fresh.filter(x => !x.was && x.row.level <= 2 && !("weight" in x.raw)).map(x => x.row)), known = read.rows.map(x => x.row).filter(r => !isNew.has(r));
      isNew.forEach(r => { r.weight = WbsWeight.phaseDefault(known, r); });
    };
    return read;
  },

  _normalizeRowData(tabKey, raw, index) {
    if (tabKey === "users") {
      const empNo = String(raw.empNo || "").trim();
      const name = String(raw.name || "").trim();
      if (!empNo && !name) return null;
      const rawRole = String(raw.role || "MEMBER").toUpperCase();
      let role = "MEMBER";
      if (rawRole.includes("SYS_ADMIN") || rawRole.includes("시스템") || empNo.toLowerCase() === "admin") role = "SYS_ADMIN";
      else if (rawRole.includes("LEAD") || rawRole.includes("총괄리더") || /^PL$/i.test(rawRole.trim())) role = "LEAD";
      else if (/^PMO$/i.test(rawRole.trim())) role = "PMO";
      else if (rawRole.includes("VIEWER") || rawRole.includes("EXEC") || rawRole.includes("조회") || rawRole.includes("경영")) role = "VIEWER";
      else if (rawRole.includes("PM") || rawRole.includes("프로젝트")) role = "PM";
      const lang = String(raw.lang || "ko").trim().toLowerCase() === "en" ? "en" : "ko";
      return {
        empNo: empNo || `user${index + 1}`,
        name: name || empNo,
        role,
        subsystem: String(raw.subsystem || "ALL").trim() || "ALL",
        dept: String(raw.dept || "").trim(),
        lang,
        pwdHash: ""
      };
    }
    if (tabKey === "config") {
      const cat = String(raw.category || "").trim();
      const key = String(raw.key || "").trim();
      if (!cat || !key) return null;
      return {
        category: cat,
        key,
        value: String(raw.value || "").trim(),
        extra1: String(raw.extra1 || "").trim(),
        extra2: String(raw.extra2 || "").trim(),
        extra3: String(raw.extra3 || "").trim()
      };
    }
    if (tabKey === "wbs") {
      const name = String(raw.name || "").trim();
      const sys = String(raw.system || "").trim();
      if (!name && !sys) return null;

      const lvlNum = parseInt(String(raw.level || "1").replace(/[^0-9]/g, ""), 10);
      const level = Math.min(5, Math.max(1, isNaN(lvlNum) ? 1 : lvlNum));
      const weightNum = parseFloat(String(raw.weight ?? "1").replace(/[^0-9.-]/g, ""));
      const pProgNum = parseFloat(String(raw.pProg ?? "0").replace(/[^0-9.-]/g, ""));
      const aProgNum = parseFloat(String(raw.aProg ?? "0").replace(/[^0-9.-]/g, ""));

      return {
        id: String(raw.id || "").trim(),
        level: level,
        system: sys || "미분류",
        name: name || "Task",
        weight: isNaN(weightNum) ? 1 : Math.round(Math.max(0, weightNum) * 10) / 10,
        reqId: String(raw.reqId || "").trim(),
        pStart: this.normalizeDate(raw.pStart),
        pEnd: this.normalizeDate(raw.pEnd),
        aStart: this.normalizeDate(raw.aStart),
        aEnd: this.normalizeDate(raw.aEnd),
        // 진척률은 0~100 으로 보정 (엑셀에 범위를 벗어난 값이 있어도 그대로 들어가지 않음)
        pProg: isNaN(pProgNum) ? 0 : Math.min(100, Math.max(0, pProgNum)),
        aProg: isNaN(aProgNum) ? 0 : Math.min(100, Math.max(0, aProgNum)),
        owner: String(raw.owner || "").split(/[,;/|]/)[0].trim().slice(0, 40),
        output: String(raw.output || "").trim(),
        ...(level === 2 && raw.phaseKey ? { phaseKey: raw.phaseKey } : {}),   // 표준 단계 이름 → key 는 WBSEngine.fillPhaseKeys
        pred: WBSEngine.preds({ pred: raw.pred }).map(p => WBSEngine.predText(p)).join(", "),
        ...(String(raw.weightScore ?? "").trim() !== "" && !isNaN(parseFloat(raw.weightScore)) ? { weightScore: Math.max(0, Math.round(parseFloat(raw.weightScore) * 100) / 100) } : {})
      };
    }

    if (tabKey === "subsystems") {
      const name = String(raw.name || raw.code || "").trim();
      if (!name) return null;
      const code = String(raw.code || name).trim();
      const domain = String(raw.domain || "공통/인프라").trim();
      const rawType = String(raw.type || "SDLC").toUpperCase();
      const type = rawType.includes("REQ") || rawType.includes("개선") || rawType.includes("요건") ? "REQ" : "SDLC";
      const sdlcCode = String(raw.sdlcCode || (type === "REQ" ? "" : "SDLC_A")).trim();
      const weightNum = parseFloat(String(raw.weight ?? "10").replace(/[^0-9.-]/g, ""));

      return {
        domain: domain || "공통/인프라",
        code: code,
        name: name,
        type: type,
        sdlcCode: sdlcCode,
        weight: isNaN(weightNum) ? 10 : weightNum,
        pm: String(raw.pm || "").trim(),
        desc: String(raw.desc || "").trim()
      };
    }

    // 목록(요구사항 · VOC · 결함 · 패치 · 외부 의존 · 산출물): 열 정의대로 읽고 목록만의 규칙은 그 목록의 fromExcel (ListKit)
    const listKey = ListKit.byKind(tabKey);
    if (listKey) return ListKit.fromExcel(listKey, raw, index);

    return null;
  },


  _ensureWbsAndSubsystemsIntegrity() {
    // 1. WBS의 각 서브시스템이 최소 1개의 Level 1 루트 행을 갖도록 보장
    const distinctSystems = [...new Set(wbsData.map((d) => (d.system || "").trim()).filter(Boolean))];
    distinctSystems.forEach((sys) => {
      const hasL1 = wbsData.some((d) => (d.system || "").trim() === sys && d.level === 1);
      if (!hasL1) {
        wbsData.unshift({
          id: "",
          level: 1,
          system: sys,
          name: `${sys} 사업 총괄`,
          weight: 100,
          reqId: "",
          pStart: projectConfig.projectStartDate,
          pEnd: projectConfig.projectEndDate,
          aStart: "",
          aEnd: "",
          pProg: 0,
          aProg: 0,
          output: ""
        });
      }
      // 2. subsystemsMeta에 없는 신규 서브시스템이면 자동 등록
      if (!subsystemsMeta.some((m) => m.name === sys)) {
        subsystemsMeta.push({
          code: sys,
          name: sys,
          type: "SDLC",
          weight: 10,
          pm: "담당PM",
          desc: `${sys} Task`
        });
      }
    });
  },


  // 서브시스템별 엑셀(.xlsx) 업로드 병합 (업로드 시 업데이트 날짜·시간 백업 JSON 자동 생성)
  // 통합 · 서브시스템 엑셀 파일 읽기 (두 올리기가 같은 규칙): 자료 종류별 행 묶음
  //  읽을 자료 = 자료 종류(io) 중 서브시스템 단위로 바꾸는 것 + 서브시스템 기준정보 (엑셀 열이 있는 것)
  //  시트 이름(io.rx) → 묶음 제목 줄(io.wb) → 머리줄(열 정의의 머리글 · 별칭) 순으로 어느 자료인지 알아봄, 여러 시트면 먼저 채워진 것
  //  skip(sheet, 이름) 이 true 면 그 시트는 읽지 않음 (통합 파일의 기준정보 · 멤버 · 협업 시트)
  _uploadKinds() { return DataSets.ioList().filter(io => (io.group === "work" || io.k === "subsystems") && this.TAB_SCHEMAS[io.k]).map(io => io.k); },
  _readBuckets(sheets, skip) {
    const kinds = this._uploadKinds(), newBucket = () => { const o = {}; kinds.forEach(k => { o[k] = []; }); return o; };
    const bucket = newBucket(), readers = {};
    sheets.forEach((sheet, sIdx) => {
      const sName = (sheet.name || "").toLowerCase();
      if (skip && skip(sheet, sName)) return;
      const byName = DataSets.ioList().find(io => kinds.includes(io.k) && io.rx && new RegExp(io.rx, "i").test(sName));
      let currentSection = byName ? byName.k : ((sName.includes("기준정보") || sName.includes("subsystem")) ? "subsystems" : null);
      let currentColMap = currentSection ? this._buildDefaultColMap(currentSection) : null;
      const local = newBucket();
      sheet.rows.forEach(cells => {
        const secTitle = this._detectSectionTitle(cells);
        if (secTitle) { currentSection = secTitle; currentColMap = this._buildDefaultColMap(secTitle); return; }
        const headerMatch = this._matchHeaderToSchema(cells);
        if (headerMatch) { currentSection = headerMatch.tabKey; currentColMap = headerMatch.colMap; return; }
        if (!currentSection && sIdx === 0 && sheets.length === 1) { currentSection = "wbs"; currentColMap = this._buildDefaultColMap("wbs"); }
        if (!currentSection || !local[currentSection]) return;
        const norm = (readers[currentSection] = readers[currentSection] || this._rowReader(currentSection))(cells, currentColMap, local[currentSection].length);
        if (norm) local[currentSection].push(norm);
      });
      kinds.forEach(k => { if (!bucket[k].length && local[k].length) bucket[k] = local[k]; });
    });
    Object.values(readers).forEach(r => r.finish());
    return { kinds, bucket };
  },

  async importSubsystemWorkbook(e, targetSysArg) {
    const file = e && e.target && e.target.files ? e.target.files[0] : (e instanceof File ? e : null);
    if (e && e.target) e.target.value = "";
    if (!file) return;
    if (!Permission.canImport()) return showToast(I18N.t("⛔ 엑셀 올리기는 PL · PM 만 할 수 있습니다 (멤버는 화면에서 실적 · 상태 칸만)."), "warning");

    const selEl = document.getElementById("excelSubsysImportSelect");
    const targetSys = targetSysArg || (selEl ? selEl.value : "");
    if (!targetSys) {
      showToast("반영할 대상 서브시스템을 먼저 선택해주세요.");
      return;
    }

    try {
      const sheets = await this._parseUploadedFile(file);
      const { kinds, bucket } = this._readBuckets(sheets);

      // 대상 서브시스템에 해당하는 데이터만 필터링 (만약 단일 서브시스템 시트여서 system이 비어있거나 동일하면 targetSys로 귀속)
      const filterOrBindSys = (arr, isSubMeta = false) => {
        if (!Array.isArray(arr) || arr.length === 0) return [];
        if (isSubMeta) {
          const exact = arr.filter(x => x.name === targetSys || x.code === targetSys);
          return exact;
        }
        const distinctSys = [...new Set(arr.map(x => (x.system || "").trim()).filter(Boolean))];
        if (distinctSys.length === 1 && distinctSys[0] === targetSys) {
          return arr.map(x => Object.assign({}, x, { system: targetSys }));
        }
        const matched = arr.filter(x => (x.system || "").trim() === targetSys);
        if (matched.length > 0) return matched;
        // 만약 업로드된 파일에 다른 서브시스템이 없고 단일 작업표라면 targetSys로 강제 매핑
        if (distinctSys.length <= 1) {
          return arr.map(x => Object.assign({}, x, { system: targetSys }));
        }
        return [];
      };

      const sub = {};
      kinds.forEach(k => { sub[k] = filterOrBindSys(bucket[k], k === "subsystems"); });
      const totalCount = kinds.reduce((n, k) => n + sub[k].length, 0);
      if (totalCount === 0) {
        showToast(`업로드한 엑셀 파일에서 [${targetSys}] 서브시스템에 해당하는 데이터를 찾지 못했습니다.`);
        return;
      }

      // [요건 4] 업로드 반영 직전 업데이트 날짜 및 시간으로 백업 JSON 생성!
      let backupFilename = "";
      backupFilename = BackupHistoryManager.createBackupSnapshot(`엑셀업로드(${targetSys})`, targetSys, true);

      const subMeta = sub.subsystems || [], was = WBSEngine.phasesNow();
      if (subMeta.length > 0) {
        const idx = subsystemsMeta.findIndex(s => s.name === targetSys);
        if (idx >= 0) subsystemsMeta[idx] = Object.assign({}, subsystemsMeta[idx], subMeta[0], { name: targetSys });
        else subsystemsMeta.push(Object.assign({}, subMeta[0], { name: targetSys }));
        WBSEngine.movePhaseLinks(was, wbsData.concat(sub.wbs), deliverablesData.concat(sub.deliverables));
      }
      const wbsBefore = wbsData;
      // 그 서브시스템의 행만 바꿈 — 자료 종류마다 같은 규칙 (SmartMergeCenter._mergeWorkArrayData: 기준선 이어 받기 · 목록 정리 규칙)
      kinds.filter(k => k !== "subsystems" && sub[k].length).forEach(k => SmartMergeCenter._mergeWorkArrayData(k, sub[k], targetSys));
      this._fillActualDates(wbsBefore);

      this._ensureWbsAndSubsystemsIntegrity();
      WbsWeight.linkPhases([targetSys]);
      rebuildAll();
      WbsPhaseMap.check([targetSys]);   // L2 ↔ 표준 단계가 맞지 않으면 매핑 창
      BackupHistoryManager.renderBackupHistoryTable();

      showToast(
        `[${targetSys} 엑셀 업로드 병합 완료]
• 반영 건수: ${kinds.filter(k => sub[k].length).map(k => `${DataSets.io(k).label} ${sub[k].length}건`).join(", ")}
• 백업 JSON 생성: ${backupFilename}`
      );
    } catch (err) {
      console.error("서브시스템 엑셀 업로드 오류:", err);
      showToast("서브시스템 엑셀 업로드 중 오류 발생: " + err.message);
    }
  },


  // 올리기 전에는 있고 지금은 없는 Task (고유 키로)
  _wbsGone(before) {
    const left = new Set(wbsData.map(t => t._uid).filter(Boolean));
    return (before || []).filter(t => t._uid && !left.has(t._uid));
  },

  // 올린 엑셀에서 실적(%)이 바뀐 기존 Task: 실제 시작 · 종료일을 WBS 표에서 고칠 때와 같은 규칙으로 (fillActualDates) — before: 올리기 전 행
  _fillActualDates(before) {
    const old = new Map(before.filter(t => t.isLeaf && t._uid).map(t => [t._uid, t]));
    wbsData.forEach(t => {
      const p = old.get(t._uid);
      if (p && p !== t && (parseFloat(p.aProg) || 0) !== (parseFloat(t.aProg) || 0)) fillActualDates(t, (t.aEnd || "") === (p.aEnd || "") ? p.aProg : 0);
    });
  },

  // opts.sheets: 이미 읽은 시트 (그러면 기다림 없이 바로 처리) · opts.silent: 알림 · 자동 백업 없음 · opts.noRebuild: 화면 다시 그리지 않음
  async importMasterWorkbook(e, opts = {}) {
    const file = e && e.target && e.target.files ? e.target.files[0] : e instanceof File ? e : null;
    if (e && e.target) e.target.value = "";
    if (!file && !opts.sheets) return;
    if (!opts.silent && !Permission.canImport()) return showToast(I18N.t("⛔ 엑셀 올리기는 PL · PM 만 할 수 있습니다 (멤버는 화면에서 실적 · 상태 칸만)."), "warning");

    try {
      const sheets = opts.sheets || await this._parseUploadedFile(file);
      // 묶음 이름은 내보내기 섹션(ExcelSync.SECTION_META)과 같게 — 하나라도 빠지면 그 시트에서 읽기가 멈춤
      // 전체 일괄 파일의 프로젝트 기준정보 · 작업자 시트 (서브시스템 시트로 잘못 읽지 않게 따로 처리)
      const configRows = [], userRows = [];
      const sheetRowsOf = (sheet, tabKey) => {
        const out = [], read = this._rowReader(tabKey);
        let colMap = null;
        sheet.rows.forEach(cells => {
          const head = colMap ? null : this._matchHeaderToSchema(cells, tabKey);
          if (head) colMap = head.colMap;
          if (head || !colMap) return;
          const row = read(cells, colMap, out.length);
          if (row) out.push(row);
        });
        return out;
      };

      // 묶음 · 시트 읽기는 서브시스템 파일과 같은 규칙 (_readBuckets) — 기준정보 · 멤버 시트는 따로, 협업 시트는 SmartMergeCenter._applyCollabSheets 가
      const { kinds, bucket } = this._readBuckets(sheets, (sheet, sName) => {
        if (sName.includes("프로젝트기준정보")) { configRows.push(...sheetRowsOf(sheet, "config")); return true; }
        if (sName.includes("작업자") || sName.includes("사용자") || sName.includes("멤버")) { userRows.push(...sheetRowsOf(sheet, "users")); return true; }
        return /주간보고|회의록|공지|소통/.test(sName);
      });

      const totalLoaded = kinds.reduce((n, k) => n + bucket[k].length, 0);

      if (totalLoaded === 0) {
        showToast("업로드한 파일에서 유효한 데이터를 찾지 못했습니다. 엑셀 양식을 확인해주세요.");
        return;
      }

      if (!opts.silent) {
        BackupHistoryManager.createBackupSnapshot("전체엑셀통합로드", "ALL", true);
      }
      const was = WBSEngine.phasesNow();
      if (configRows.length) SmartMergeCenter.applyConfigRows(configRows, { noUi: !!opts.noRebuild });
      if (userRows.length) {
        SmartMergeCenter._mergeUsersList(userRows);
      }
      if (bucket.subsystems.length) subsystemsMeta = bucket.subsystems;
      // 유형 · 단계가 바뀐 서브시스템의 연결 — 파일에서 읽은 행도 바뀌기 전 단계를 가리킴
      WBSEngine.movePhaseLinks(was, wbsData.concat(bucket.wbs), deliverablesData.concat(bucket.deliverables));
      const wbsBefore = wbsData;
      kinds.forEach(k => {
        if (!bucket[k].length) return;
        if (k === "wbs") Baseline.carry(wbsData, bucket.wbs);   // 엑셀에는 기준선이 없음
        DataRegistry.set(DataSets.io(k).data, bucket[k]);
        ListKit.afterImport(k);
      });
      forgetWbsTasks(this._wbsGone(wbsBefore));
      this._fillActualDates(wbsBefore);

      this._ensureWbsAndSubsystemsIntegrity();
      WbsWeight.linkPhases();
      if (!opts.noRebuild) { rebuildAll(); if (!opts.silent) WbsPhaseMap.check(); }

      if (!opts.silent) showToast(
        I18N.t("엑셀 파일로부터 성공적으로 데이터를 로드했습니다.") + "\n(" + kinds.filter(k => bucket[k].length).map(k => `${DataSets.io(k).label}: ${bucket[k].length}건`).join(", ") + ")"
      );
    } catch (err) {
      console.error("엑셀 통합 파일 로드 오류:", err);
      showToast("엑셀 파일 처리 중 오류가 발생했습니다: " + err.message);
    }
  },
});

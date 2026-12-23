// =============================================================================
// Phase 2: WBS 전용 엑셀 복붙 서브 UI (WbsSheetEditor)
// -----------------------------------------------------------------------------
//  - 14개 표준 열: WBS ID | 레벨 | 서브시스템 | 작업명 | 가중치 점수 | 요구사항 ID |
//                  계획시작일 | 계획종료일 | 실제시작일 | 실제종료일 | 실적(%) | 담당자 | 산출물 | 선행 Task
//  - 가중치 점수 열 원칙: 최하위 작업(Leaf)의 점수만 표시/편집 (L1·L2·중간 요약행은 비움)
//    → L2 단계 비중(%)은 기존 값을 그대로 보존하여 한 열에 두 가지 의미가 섞이지 않도록 방지
//  - 엑셀 범위 복붙(Ctrl+V), 드래그 선택 복사(Ctrl+C / 우클릭), 실시간 계층·값 검증,
//    반영 시 _uid 매칭 + WBSEngine.sortAndAutoNumber + WBSEngine.rollup 자동 재계산
// =============================================================================
var WbsSheetEditor = (function () {
  "use strict";

  const COLS = [
    { key: "id",          label: "ID",      width: 96,  excelW: 12, aliases: ["wbsid", "id", "번호"] },
    { key: "level",       label: "레벨",         width: 62,  excelW: 8,  type: "level", aliases: ["lv", "lvl", "계층", "레벨15"] },
    { key: "system",      label: "서브시스템",   width: 108, excelW: 14, type: "system", aliases: ["시스템", "파트", "subsystem"] },
    { key: "name",        label: "Task",       width: 260, excelW: 36, aliases: ["task명", "taskname", "과업명", "작업내용", "내용", "제목"] },
    { key: "weightScore", label: "가중치",  width: 82,  excelW: 12, type: "weight", aliases: ["가중치", "점수", "weight", "weightscore"] },
    { key: "reqId",       label: "요구사항 ID",  width: 112, excelW: 15, aliases: ["reqid", "req", "요구사항"] },
    { key: "pStart",      label: "계획시작일",   width: 108, excelW: 13, type: "date", aliases: ["계획시작", "시작일", "planstart"] },
    { key: "pEnd",        label: "계획종료일",   width: 108, excelW: 13, type: "date", aliases: ["계획종료", "종료일", "planend"] },
    { key: "aStart",      label: "실제시작일",   width: 108, excelW: 13, type: "date", aliases: ["실제시작", "actualstart"] },
    { key: "aEnd",        label: "실제종료일",   width: 108, excelW: 13, type: "date", aliases: ["실제종료", "actualend"] },
    { key: "aProg",       label: "실적(%)",      width: 72,  excelW: 10, type: "prog", aliases: ["실적", "진척률", "진도율", "progress"] },
    { key: "owner",       label: "담당자",       width: 92,  excelW: 13, aliases: ["담당", "작업자", "owner"] },
    { key: "output",      label: "산출물",       width: 150, excelW: 24, aliases: ["산출물조치", "산출물조치계획", "deliverable"] },
    { key: "pred",        label: "선행 Task",    width: 104, excelW: 14, aliases: ["선행", "선행작업", "선행task", "predecessor"] }
  ];

  const DATE_RE = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/;

  function esc(s) {
    return String(s === undefined || s === null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function normHdr(s) {
    return String(s || "").replace(/\s+/g, "").replace(/[()·_/\-:%]/g, "").toLowerCase();
  }

  function normDate(raw) {
    const v = String(raw === undefined || raw === null ? "" : raw).trim();
    if (!v) return "";
    // 엑셀 날짜 시리얼 숫자 대응 (예: 46510)
    if (/^\d{5}$/.test(v)) {
      const n = parseInt(v, 10);
      if (n >= 20000 && n <= 80000) {
        const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
        return dt.toISOString().slice(0, 10);
      }
    }
    const m = DATE_RE.exec(v);
    return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : v;
  }

  function isValidDate(s) {
    if (!s) return true;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return false;
    const d = new Date(`${s}T00:00:00`);
    return !isNaN(d.getTime()) && d.getFullYear() === +m[1] && (d.getMonth() + 1) === +m[2] && d.getDate() === +m[3];
  }

  function parseTsv(text) {
    if (typeof GridPaste !== "undefined" && GridPaste._test && GridPaste._test.parseTsv) {
      return GridPaste._test.parseTsv(text);
    }
    const rows = [];
    let row = [], cell = "", inQ = false;
    const s = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inQ) {
        if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cell += ch;
      } else {
        if (ch === '"' && !cell) inQ = true;
        else if (ch === "\t") { row.push(cell); cell = ""; }
        else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
        else cell += ch;
      }
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    while (rows.length && rows[rows.length - 1].every(c => !String(c || "").trim())) rows.pop();
    return rows;
  }

  function mapHeader(firstRow) {
    const idx = firstRow.map(h => {
      const n = normHdr(h);
      if (!n) return -1;
      return COLS.findIndex(c => {
        if (normHdr(c.label) === n || normHdr(c.key) === n) return true;
        return (c.aliases || []).some(a => normHdr(a) === n);
      });
    });
    const matched = idx.filter(i => i >= 0).length;
    const nonEmpty = firstRow.filter(x => String(x || "").trim() !== "").length;
    return matched >= Math.max(2, Math.ceil(nonEmpty / 2)) ? idx : null;
  }

  function getSubsystems() {
    if (typeof getManagedSubsystems === "function") {
      const list = getManagedSubsystems();
      if (list && list.length) return list;
    }
    if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
      return subsystemsMeta.map(s => s.code || s.name).filter(Boolean);
    }
    return [];
  }

  function computeLeafFlags(rows) {
    for (let i = 0; i < rows.length; i++) {
      const curLv = parseInt(rows[i].level, 10) || 1;
      const nextLv = i + 1 < rows.length ? (parseInt(rows[i + 1].level, 10) || 1) : 0;
      rows[i]._isLeaf = !(nextLv > curLv);
    }
  }

  const Editor = {
    _open: false,
    _scope: "ALL",
    _rows: [],
    _origMap: new Map(), // _uid -> original snapshot
    _undo: null,
    _filter: "ALL",      // ALL | DIRTY | ERROR
    _sel: null,
    _dragging: false,
    _dragMoved: false,
    _bound: false,

    _makeRow(src, isNew) {
      const lv = parseInt(src && src.level, 10) || 4;
      const isLeaf = src && typeof src.isLeaf === "boolean" ? src.isLeaf : true;
      return {
        _uid: (src && src._uid) || (typeof WBSEngine !== "undefined" && WBSEngine.makeUid ? WBSEngine.makeUid() : ("w_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6))),
        _dirtyKind: isNew ? "new" : "",
        _changedFields: {},
        id: String((src && src.id) || "").trim(),
        level: Math.max(1, Math.min(5, lv)),
        system: String((src && src.system) || "").trim(),
        name: String((src && src.name) || "").trim(),
        // 최하위 작업만 가중치 점수 표시 (L1·L2·중간 요약행은 비움)
        weightScore: isLeaf && src && src.weightScore !== undefined && src.weightScore !== null && src.weightScore !== ""
          ? String(src.weightScore)
          : (isLeaf && !src ? "1" : ""),
        reqId: String((src && src.reqId) || "").trim(),
        pStart: normDate(src && src.pStart),
        pEnd: normDate(src && src.pEnd),
        aStart: normDate(src && src.aStart),
        aEnd: normDate(src && src.aEnd),
        aProg: isLeaf && src && src.aProg !== undefined && src.aProg !== null && src.aProg !== "" ? String(src.aProg) : "",
        owner: String((src && src.owner) || "").trim(),
        output: String((src && src.output) || "").trim(),
        pred: String((src && src.pred) || "").trim()
      };
    },

    _loadFromWbs(scope) {
      this._scope = scope || "ALL";
      this._replaceNext = false;
      this._origMap = new Map();
      this._undo = null;
      this._filter = "ALL";
      const list = (typeof wbsData !== "undefined" && Array.isArray(wbsData)) ? wbsData : [];
      if (typeof WBSEngine !== "undefined" && WBSEngine.ensureUids) WBSEngine.ensureUids(list);
      if (typeof WBSEngine !== "undefined" && WBSEngine.markLeafNodes) WBSEngine.markLeafNodes(list);
      const scoped = this._scope === "ALL" ? list : list.filter(t => t && t.system === this._scope);
      this._rows = scoped.map(t => {
        const r = this._makeRow(t, false);
        this._origMap.set(r._uid, Object.assign({}, r));
        return r;
      });
      computeLeafFlags(this._rows);
    },

    open(scopeArg) {
      // 멤버(허용 칸만)는 엑셀식 편집을 쓰지 않음 — 자기 Task 실적은 WBS 표 · 상세 패널에서
      if (Permission.fieldOnly("wbsData")) return showToast(I18N.t("⛔ 이 목록은 상태 · 실적 칸만 고칠 수 있습니다 (추가 · 삭제는 PL · PM)."), "warning");
      const selEl = document.getElementById("wbsSubsystemFilter");
      const curScope = scopeArg || (selEl && selEl.value) || "ALL";
      this._loadFromWbs(curScope);
      this._open = true;
      this._ensureModal();
      this.render();
      const modal = document.getElementById("wbsSheetModal");
      if (modal) modal.hidden = false;
      document.body.classList.add("wbs-sheet-open");
    },

    close() {
      this._open = false;
      this._sel = null;
      const modal = document.getElementById("wbsSheetModal");
      if (modal) modal.hidden = true;
      document.body.classList.remove("wbs-sheet-open");
      this._closeCtx();
    },

    _ensureModal() {
      let m = document.getElementById("wbsSheetModal");
      if (m) return m;
      m = document.createElement("div");
      m.id = "wbsSheetModal";
      m.className = "wbs-sheet-overlay";
      m.hidden = true;
      document.body.appendChild(m);
      this._bindGlobal();
      return m;
    },

    _validateAll() {
      computeLeafFlags(this._rows);
      const validSys = getSubsystems();
      const idCounts = {};
      const sheetIds = new Set();
      this._rows.forEach(r => {
        const id = String(r.id || "").trim();
        if (id) {
          idCounts[id] = (idCounts[id] || 0) + 1;
          sheetIds.add(id);
        }
      });
      // 다른 서브시스템 WBS ID도 선행 Task 참조 허용
      const otherIds = new Set();
      if (this._scope !== "ALL" && typeof wbsData !== "undefined" && Array.isArray(wbsData)) {
        wbsData.forEach(t => { if (t && t.system !== this._scope && t.id) otherIds.add(String(t.id).trim()); });
      }

      const rowErrors = []; // rowIdx -> { colKey: msg }
      let errorCells = 0, newCount = 0, editCount = 0, dupCount = 0;

      this._rows.forEach((r, idx) => {
        const errs = {};
        if (r._dirtyKind === "new") newCount++;
        else if (r._dirtyKind === "edit") editCount++;

        const id = String(r.id || "").trim();
        if (id && idCounts[id] > 1) {
          errs.id = `중복된 WBS ID입니다 (${idCounts[id]}건).`;
          dupCount++;
        }

        const lv = parseInt(r.level, 10);
        if (isNaN(lv) || lv < 1 || lv > 5) {
          errs.level = "레벨은 1~5 사이의 숫자여야 합니다.";
        } else if (lv !== 1 && (idx === 0 || this._rows[idx - 1].system !== r.system) && this._rows.some(x => x !== r && x.system === r.system && (parseInt(x.level, 10) || 1) === 1)) {
          errs.level = "서브시스템의 첫 행은 L1 이어야 합니다 (그대로 반영하면 이 행이 L1 로 바뀌고 뒤의 L1 은 L2 가 됩니다).";
        } else if (idx > 0) {
          const prevLv = parseInt(this._rows[idx - 1].level, 10) || 1;
          if (lv > prevLv + 1) {
            errs.level = `이전 행(L${prevLv})에서 L${lv}로 단계를 건너뛰었습니다.`;
          }
        }

        if (r.system && validSys.length && !validSys.includes(r.system)) {
          errs.system = `등록되지 않은 서브시스템입니다 ("${r.system}"). 허용: ${validSys.join(", ")}`;
        }

        if (!String(r.name || "").trim()) {
          errs.name = "Task를 입력하세요.";
        }

        if (r._isLeaf && r.weightScore !== "") {
          const w = parseFloat(r.weightScore);
          if (isNaN(w) || w < 0) errs.weightScore = "가중치는 0 이상의 숫자여야 합니다.";
        }

        ["pStart", "pEnd", "aStart", "aEnd"].forEach(dk => {
          if (r[dk] && !isValidDate(r[dk])) errs[dk] = `날짜 형식이 올바르지 않습니다 ("${r[dk]}"). YYYY-MM-DD 형식이어야 합니다.`;
        });
        if (r.pStart && r.pEnd && isValidDate(r.pStart) && isValidDate(r.pEnd) && r.pStart > r.pEnd) {
          errs.pEnd = "계획종료일이 계획시작일보다 빠릅니다.";
        }
        if (r.aStart && r.aEnd && isValidDate(r.aStart) && isValidDate(r.aEnd) && r.aStart > r.aEnd) {
          errs.aEnd = "실제종료일이 실제시작일보다 빠릅니다.";
        }

        if (r._isLeaf && r.aProg !== "") {
          const p = parseFloat(r.aProg);
          if (isNaN(p) || p < 0 || p > 100) errs.aProg = "실적(%)은 0~100 사이의 숫자여야 합니다.";
        }

        if (r.pred) {
          const tokens = WBSEngine.predIds({ pred: r.pred });   // 관계 종류 · 여유일(1.2SS+3)은 떼고 ID 만
          const bad = tokens.filter(tok => !sheetIds.has(tok) && !otherIds.has(tok));
          if (bad.length) errs.pred = `존재하지 않는 선행 Task ID: ${bad.join(", ")}`;
        }

        errorCells += Object.keys(errs).length;
        rowErrors.push(errs);
      });

      return { rowErrors, errorCells, newCount, editCount, dupCount };
    },

    _markDirty(row, field, oldVal, newVal) {
      if (String(oldVal || "") === String(newVal || "")) return;
      if (row._dirtyKind !== "new") {
        row._dirtyKind = "edit";
        const orig = this._origMap.get(row._uid);
        const baseVal = orig ? orig[field] : oldVal;
        if (String(baseVal || "") === String(newVal || "")) {
          delete row._changedFields[field];
          if (!Object.keys(row._changedFields).length) row._dirtyKind = "";
        } else {
          row._changedFields[field] = { oldVal: String(baseVal || ""), newVal: String(newVal || "") };
        }
      }
    },

    _pushUndo() {
      this._undo = JSON.parse(JSON.stringify(this._rows));
    },

    undo() {
      if (!this._undo) return;
      this._rows = this._undo;
      this._undo = null;
      this.render();
      if (typeof showToast === "function") showToast("↶ 직전 편집 상태로 되돌렸습니다.");
    },

    addRow(afterIdx) {
      this._pushUndo();
      const base = (afterIdx >= 0 && this._rows[afterIdx]) ? this._rows[afterIdx] : this._rows[this._rows.length - 1];
      const sys = this._scope !== "ALL" ? this._scope : ((base && base.system) || getSubsystems()[0] || "");
      const lv = base ? base.level : 4;
      const r = this._makeRow({ level: lv, system: sys, name: "", weightScore: "1", isLeaf: true }, true);
      if (afterIdx >= 0 && afterIdx < this._rows.length) this._rows.splice(afterIdx + 1, 0, r);
      else this._rows.push(r);
      this.render();
    },

    removeRow(idx) {
      if (idx < 0 || idx >= this._rows.length) return;
      this._pushUndo();
      this._rows.splice(idx, 1);
      this.render();
    },

    moveRow(idx, delta) {
      const to = idx + delta;
      if (idx < 0 || to < 0 || idx >= this._rows.length || to >= this._rows.length) return;
      this._pushUndo();
      const [item] = this._rows.splice(idx, 1);
      this._rows.splice(to, 0, item);
      this.render();
    },

    updateCell(idx, key, val) {
      const r = this._rows[idx];
      if (!r) return;
      const old = r[key];
      let next = String(val === undefined || val === null ? "" : val).trim();
      if (key === "level") next = Math.max(1, Math.min(5, parseInt(next, 10) || 1));
      else if (["pStart", "pEnd", "aStart", "aEnd"].includes(key)) next = normDate(next);
      r[key] = next;
      this._markDirty(r, key, old, next);
      this.render();
    },

    // 붙여넣기 — 붙인 순서 + 레벨이 곧 트리 (부모 = 바로 위의 한 단계 낮은 행)
    //  A 머리줄 없이 기존 행 위에: 그 칸들을 덮어쓰고, 남는 행은 마지막으로 덮어쓴 행 바로 아래에 차례로 끼워 넣음
    //  B 머리줄 포함: 붙인 행 바로 아래에 묶음째 끼워 넣음 (맨 아래 입력칸이면 끝에)
    //  C 통째로 바꾸기(opts.replace): 편집 중인 서브시스템의 행을 붙인 묶음으로 바꿈
    //  기존 행은 머리줄의 ID 가 같은 서브시스템의 행과 같을 때만 그 행으로 봄 (실적 · 기준선 · 선행 연결을 이어 쓰고, 자리는 붙인 순서로)
    //  — 다른 서브시스템 행과는 맞추지 않음. 레벨: 레벨 열 → ID 깊이(2.1.3 → L3) → 바로 위 행
    applyPaste(startRowIdx, startColIdx, matrix, opts = {}) {
      if (!matrix || !matrix.length) return;
      const hdrMap = mapHeader(matrix[0]);
      const dataRows = (hdrMap ? matrix.slice(1) : matrix).filter(cells => !cells.every(c => !String(c || "").trim()));
      if (!dataRows.length) return;
      this._pushUndo();
      const colOf = cOff => hdrMap ? hdrMap[cOff] : startColIdx + cOff;
      const has = key => dataRows[0].some((c, cOff) => { const ci = colOf(cOff); return ci >= 0 && ci < COLS.length && COLS[ci].key === key; });
      const hasLevel = has("level");
      const replace = !!opts.replace;
      const rows = this._rows;
      const anchor = startRowIdx >= 0 && startRowIdx < rows.length ? rows[startRowIdx] : null;

      // A: 머리줄 없이 기존 행 위 — 덮어쓸 행 수
      const overwrite = !hdrMap && !replace && anchor ? Math.min(dataRows.length, rows.length - startRowIdx) : 0;
      const block = [];
      const moved = new Set();
      let added = 0, updated = 0;
      dataRows.forEach((cells, k) => {
        let target;
        if (k < overwrite) { target = rows[startRowIdx + k]; updated++; }
        else {
          const tmp = {};
          cells.forEach((raw, cOff) => { const ci = colOf(cOff); if (ci >= 0 && ci < COLS.length) tmp[COLS[ci].key] = String(raw === undefined || raw === null ? "" : raw).trim(); });
          const prev = block.length ? block[block.length - 1] : (overwrite ? rows[startRowIdx + overwrite - 1] : anchor);
          const sys = this._scope !== "ALL" ? this._scope : (tmp.system || (prev && prev.system) || getSubsystems()[0] || "");
          const same = hdrMap && tmp.id ? rows.find(r => r.id === tmp.id && r.system === sys && !moved.has(r)) : null;
          if (same) { target = same; moved.add(same); updated++; }
          else { target = this._makeRow({ level: prev ? prev.level : 2, system: sys, isLeaf: true }, true); added++; }
          if (!hasLevel && target._dirtyKind === "new") {
            const m = /(\d+(?:\.\d+)*)\s*$/.exec(tmp.id || "");
            if (m) target.level = Math.max(1, Math.min(5, m[1].split(".").length));
          }
          block.push(target);
        }
        cells.forEach((raw, cOff) => {
          const colIdx = colOf(cOff);
          if (colIdx < 0 || colIdx >= COLS.length) return;
          const col = COLS[colIdx];
          let v = String(raw === undefined || raw === null ? "" : raw).trim();
          if (col.key === "system" && this._scope !== "ALL") return;   // 서브시스템 하나를 편집 중이면 그 서브시스템
          if (col.key === "level") {
            const lvNum = parseInt(v.replace(/[^0-9]/g, ""), 10);
            if (isNaN(lvNum)) return;
            v = Math.max(1, Math.min(5, lvNum));
          } else if (col.type === "date") v = normDate(v);
          else if (col.type === "weight" || col.type === "prog") v = (!v || v === "-" || v === "자동") ? "" : v.replace(/%/g, "").trim();
          const oldVal = target[col.key];
          target[col.key] = v;
          this._markDirty(target, col.key, oldVal, v);
        });
      });

      if (replace) {
        this._rows = block;
      } else if (block.length) {
        const rest = rows.filter(r => !moved.has(r));
        let at;
        if (overwrite) at = rest.indexOf(rows[startRowIdx + overwrite - 1]) + 1;
        else if (anchor && !moved.has(anchor)) at = rest.indexOf(anchor) + 1;
        else if (anchor) at = rows.slice(0, startRowIdx).filter(r => !moved.has(r)).length;
        else at = rest.length;
        rest.splice(at, 0, ...block);
        this._rows = rest;
      }

      computeLeafFlags(this._rows);
      this._rows.forEach(r => { if (!r._isLeaf) r.weightScore = ""; });   // 상위 요약행의 가중치 점수 칸은 비움
      this.render();
      showToast(I18N.tf("📋 엑셀 붙여넣기 완료: 수정 {u}건 · 신규 {a}건 — 붙인 순서 · 레벨대로 트리를 만듭니다 ([WBS에 반영]을 누르면 저장)", { u: updated, a: added }));
    },

    // [♻️ 붙여넣어 통째로 바꾸기]: 다음 붙여넣기 한 번을 C 방식으로
    armReplace() {
      if (this._scope === "ALL") return showToast(I18N.t("⚠️ 통째로 바꾸기는 서브시스템 하나를 골라 편집할 때만 쓸 수 있습니다."), "warning");
      this._replaceNext = !this._replaceNext;
      this.render();
      if (this._replaceNext) showToast(I18N.tf("♻️ 이제 붙여넣으면(Ctrl+V) [{s}] WBS 를 붙인 내용으로 통째로 바꿉니다.", { s: this._scope }));
    },

    // 14개 표준 열 .xlsx 다운로드 (L2 가중치(%) 완전 제외 — 최하위 작업 가중치 점수만 출력!)
    downloadExcel() {
      if (typeof ExcelSync === "undefined" || typeof ExcelSync._buildXlsxBlob !== "function") {
        if (typeof showToast === "function") showToast("엑셀 출력 엔진을 찾을 수 없습니다.", "error");
        return;
      }
      computeLeafFlags(this._rows);
      const san = v => typeof ExcelSync.sanitizeFormulaInjection === "function" ? ExcelSync.sanitizeFormulaInjection(v) : String(v == null ? "" : v);
      const sheetRows = [
        { cells: COLS.map(c => c.label), styleId: 1, height: 25 }
      ];
      this._rows.forEach(r => {
        const isLeaf = !!r._isLeaf;
        const wNum = isLeaf && r.weightScore !== "" && !isNaN(parseFloat(r.weightScore)) ? parseFloat(r.weightScore) : "";
        const pNum = isLeaf && r.aProg !== "" && !isNaN(parseFloat(r.aProg)) ? parseFloat(r.aProg) : "";
        const cells = [
          san(r.id || ""),
          parseInt(r.level, 10) || 1,
          san(r.system || ""),
          san(r.name || ""),
          wNum,
          san(r.reqId || ""),
          isLeaf ? normDate(r.pStart) : "",
          isLeaf ? normDate(r.pEnd) : "",
          isLeaf ? normDate(r.aStart) : "",
          isLeaf ? normDate(r.aEnd) : "",
          pNum,
          san(r.owner || ""),
          san(r.output || ""),
          san(r.pred || "")
        ];
        sheetRows.push({ cells, styleId: 2, height: 21, indentCol: 3, indentLevel: Math.max(0, (parseInt(r.level, 10) || 1) - 1) });
      });

      const guideRows = [
        { cells: ["항목", "작성 규칙 (Phase 2 WBS 엑셀 복붙 표준)"], styleId: 1, height: 24 },
        { cells: ["WBS ID", "예: 2, 2.1, 2.1.1, 2.1.1.1 — 기존 ID와 같으면 덮어쓰기(Baseline·선행 연결 유지), 새 행은 비워도 자동 채번"], styleId: 2, height: 22 },
        { cells: ["레벨", "1(서브시스템) ~ 5(최하위). 이전 행보다 2단계 이상 건너뛰지 않도록 순서대로 작성"], styleId: 2, height: 22 },
        { cells: ["작업명", "들여쓰기는 화면/엑셀 보기용 서식이며, 복사·붙여넣기 시 앞뒤 공백은 자동 정리됩니다."], styleId: 2, height: 22 },
        { cells: ["가중치 점수", "최하위 실행 작업에만 점수 입력(기본 1, 중요 작업 1.25~1.5, 제외 0). L1·L2·중간 요약행은 비워둡니다. (L2 단계 비중(%)는 별도 유지)"], styleId: 2, height: 22 },
        { cells: ["날짜 · 실적(%)", "YYYY-MM-DD 형식. 최하위 작업만 입력하면 상위 요약행의 계획일·실제일·실적(%)은 반영 시 자동 재계산됩니다."], styleId: 2, height: 22 },
        { cells: ["선행 Task", "선행 Task의 WBS ID 입력 (복수 시 쉼표 구분, 예: 2.1.1.1, 2.1.1.2). 반영 시 내부 고유ID(_uid)로 자동 연결됩니다."], styleId: 2, height: 22 }
      ];

      const blob = ExcelSync._buildXlsxBlob([
        { name: "WBS_입력양식", colWidths: COLS.map(c => c.excelW || 14), rows: sheetRows },
        { name: "작성가이드", colWidths: [18, 96], rows: guideRows }
      ]);
      const scopeTag = this._scope && this._scope !== "ALL" ? [this._scope] : [];
      const fname = typeof ExcelSync.stdName === "function"
        ? ExcelSync.stdName("WBS_입력양식", scopeTag, "xlsx")
        : `WBS_입력양식_${DayUtil.today().replace(/-/g, "")}.xlsx`;
      ExcelSync._triggerDownload(blob, fname);
      if (typeof showToast === "function") showToast(`📥 WBS 입력양식(${fname})을 다운로드했습니다. 편집 후 이 화면에 Ctrl+V로 붙여넣으세요.`);
    },

    // WBS 실제 데이터에 반영
    apply() {
      const v = this._validateAll();
      if (v.errorCells > 0) {
        const go = () => this._commitApply();
        openConfirmDialog(`⚠️ 확인이 필요한 오류 칸이 ${v.errorCells}칸 있습니다. 그대로 WBS에 반영하시겠습니까?`, go);
        return;
      }
      this._commitApply();
    },

    _commitApply() {
      if (typeof wbsData === "undefined" || !Array.isArray(wbsData)) window.wbsData = [];
      computeLeafFlags(this._rows);

      // 기존 행 (고유번호) — 실적 · 기준선 · 선행 연결을 이어 씀
      const oldByUid = new Map();
      wbsData.forEach(t => { if (t && t._uid) oldByUid.set(t._uid, t); });

      const rebuilt = this._rows.map(r => {
        const prev = oldByUid.get(r._uid) || {};   // 같은 행 = 고유번호만 (ID 로 맞추면 다른 서브시스템 행의 값을 물려받음)
        const lv = Math.max(1, Math.min(5, parseInt(r.level, 10) || 1));
        const isLeaf = !!r._isLeaf;
        const next = Object.assign({}, prev, {
          _uid: prev._uid || r._uid,
          id: r.id || prev.id || "",
          level: lv,
          system: r.system || (this._scope !== "ALL" ? this._scope : prev.system || ""),
          name: r.name,
          reqId: r.reqId,
          owner: r.owner,
          output: r.output,
          pred: r.pred
        });
        // 최하위 작업만 weightScore / 일정 / 실적 덮어쓰기 (상위행은 rollup이 자동 계산, L2 weight는 기존 값 보존!)
        if (isLeaf) {
          const w = r.weightScore !== "" ? parseFloat(r.weightScore) : (prev.weightScore !== undefined ? prev.weightScore : 1);
          next.weightScore = isNaN(w) ? 1 : Math.max(0, w);
          next.pStart = normDate(r.pStart);
          next.pEnd = normDate(r.pEnd);
          next.aStart = normDate(r.aStart);
          next.aEnd = normDate(r.aEnd);
          const prog = r.aProg !== "" ? parseFloat(r.aProg) : 0;
          next.aProg = isNaN(prog) ? 0 : Math.max(0, Math.min(100, prog));
        } else {
          // 단계(L1 · L2) 가중치는 기존 값 그대로 — 새 단계이거나 L3 이하에서 올라온 행은 아래에서 형제 평균으로
          if (lv <= 2 && (next.weight === undefined || next.weight === "" || !(parseInt(prev.level, 10) <= 2))) next._newPhase = true;
        }
        // 선행 Task가 변경됐으면 predUids를 초기화해 sortAndAutoNumber가 새 pred 텍스트에서 재연결하도록 유도
        if (String(prev.pred || "").trim() !== String(r.pred || "").trim()) {
          next.predUids = [];
        }
        if (String(prev.reqId || "").trim() !== String(r.reqId || "").trim()) {
          next.reqUid = "";
        }
        return next;
      });

      rebuilt.filter(x => x._newPhase).forEach(x => { delete x._newPhase; x.weight = WbsWeight.phaseDefault(rebuilt.filter(y => !y._newPhase), x); });

      if (this._scope === "ALL") {
        wbsData.length = 0;
        rebuilt.forEach(x => wbsData.push(x));
      } else {
        // 해당 서브시스템 행만 교체 (원래 위치 유지)
        const firstIdx = wbsData.findIndex(t => t && t.system === this._scope);
        const kept = wbsData.filter(t => !t || t.system !== this._scope);
        const insertAt = firstIdx >= 0 ? Math.min(firstIdx, kept.length) : kept.length;
        kept.splice(insertAt, 0, ...rebuilt);
        wbsData.length = 0;
        kept.forEach(x => wbsData.push(x));
      }

      if (typeof WBSEngine !== "undefined") {
        if (WBSEngine.ensureUids) WBSEngine.ensureUids(wbsData);
        if (WBSEngine.sortAndAutoNumber) WBSEngine.sortAndAutoNumber(wbsData);
        if (WBSEngine.rollup) WBSEngine.rollup(wbsData);
      }
      if (typeof persistChanges === "function") persistChanges();
      if (typeof renderWbsTable === "function") renderWbsTable();
      if (typeof renderDashboard === "function") renderDashboard();

      this.close();
      if (typeof showToast === "function") {
        showToast(`✅ WBS에 ${rebuilt.length}건을 반영하고 상위 일정·실적·선행 Task를 자동 재계산했습니다.`);
      }
    },

    render() {
      const m = document.getElementById("wbsSheetModal");
      if (!m) return;
      const v = this._validateAll();
      const systems = getSubsystems();

      const sysOpts = (cur) => {
        const list = systems.slice();
        if (cur && !list.includes(cur)) list.unshift(cur);
        return `<option value="">-</option>` + list.map(s => `<option value="${esc(s)}"${s === cur ? " selected" : ""}>${esc(s)}</option>`).join("");
      };

      const rowsHtml = this._rows.map((r, idx) => {
        const errs = v.rowErrors[idx] || {};
        const hasErr = Object.keys(errs).length > 0;
        const isDirty = !!r._dirtyKind;
        if (this._filter === "DIRTY" && !isDirty) return "";
        if (this._filter === "ERROR" && !hasErr) return "";

        const lv = parseInt(r.level, 10) || 1;
        const isLeaf = !!r._isLeaf;
        const indentPx = Math.max(0, lv - 1) * 14;
        const rowCls = `wse-lv-${lv}${isLeaf ? " wse-leaf" : " wse-parent"}`;

        let idTag = "";
        if (errs.id) idTag = `<span class="gp-id-tag is-dup" title="${esc(errs.id)}">DUP</span>`;
        else if (r._dirtyKind === "new") idTag = `<span class="gp-id-tag is-new" title="신규 추가된 행">NEW</span>`;
        else if (r._dirtyKind === "edit") idTag = `<span class="gp-id-tag is-edit" title="수정된 행">EDIT</span>`;

        const tdCls = (k) => {
          const c = [];
          if (errs[k]) c.push("gp-cell-invalid");
          else if (r._changedFields && r._changedFields[k]) c.push("gp-cell-changed");
          return c.join(" ");
        };
        const tdTitle = (k) => {
          if (errs[k]) return `⚠️ ${errs[k]}`;
          if (r._changedFields && r._changedFields[k]) {
            const d = r._changedFields[k];
            return `변경 전: ${d.oldVal || "(비어 있음)"} → 변경 후: ${d.newVal || "(비어 있음)"}`;
          }
          return "";
        };

        return `<tr class="${rowCls}" data-wse-idx="${idx}">
          <td class="${tdCls("id")}${idTag ? " gp-has-tag" : ""}" title="${esc(tdTitle("id"))}"><input type="text" value="${esc(r.id)}" data-wse-field="id">${idTag}</td>
          <td class="${tdCls("level")}" title="${esc(tdTitle("level"))}"><select data-wse-field="level">${[1, 2, 3, 4, 5].map(n => `<option value="${n}"${lv === n ? " selected" : ""}>L${n}</option>`).join("")}</select></td>
          <td class="${tdCls("system")}" title="${esc(tdTitle("system"))}"><select data-wse-field="system">${sysOpts(r.system)}</select></td>
          <td class="${tdCls("name")}" title="${esc(tdTitle("name"))}"><input type="text" value="${esc(r.name)}" style="padding-left:${6 + indentPx}px;" placeholder="Task 입력..." data-wse-field="name"></td>
          <td class="${tdCls("weightScore")} u-tc" title="${esc(tdTitle("weightScore") || (isLeaf ? "최하위 Task 가중치 (기본 1)" : "상위 요약행은 비움 (L2 단계 비중(%)은 별도 유지)"))}">${isLeaf ? `<input type="text" class="u-tc" value="${esc(r.weightScore)}" placeholder="1" data-wse-field="weightScore">` : `<span class="wse-auto-lbl">-</span>`}</td>
          <td class="${tdCls("reqId")}" title="${esc(tdTitle("reqId"))}"><input type="text" value="${esc(r.reqId)}" data-wse-field="reqId"></td>
          <td class="${tdCls("pStart")}" title="${esc(tdTitle("pStart"))}">${isLeaf ? `<input type="text" class="u-tc" value="${esc(r.pStart)}" placeholder="YYYY-MM-DD" data-wse-field="pStart">` : `<span class="wse-auto-lbl">자동</span>`}</td>
          <td class="${tdCls("pEnd")}" title="${esc(tdTitle("pEnd"))}">${isLeaf ? `<input type="text" class="u-tc" value="${esc(r.pEnd)}" placeholder="YYYY-MM-DD" data-wse-field="pEnd">` : `<span class="wse-auto-lbl">자동</span>`}</td>
          <td class="${tdCls("aStart")}" title="${esc(tdTitle("aStart"))}">${isLeaf ? `<input type="text" class="u-tc" value="${esc(r.aStart)}" placeholder="YYYY-MM-DD" data-wse-field="aStart">` : `<span class="wse-auto-lbl">자동</span>`}</td>
          <td class="${tdCls("aEnd")}" title="${esc(tdTitle("aEnd"))}">${isLeaf ? `<input type="text" class="u-tc" value="${esc(r.aEnd)}" placeholder="YYYY-MM-DD" data-wse-field="aEnd">` : `<span class="wse-auto-lbl">자동</span>`}</td>
          <td class="${tdCls("aProg")} u-tc" title="${esc(tdTitle("aProg"))}">${isLeaf ? `<input type="text" class="u-tc" value="${esc(r.aProg)}" placeholder="0" data-wse-field="aProg">` : `<span class="wse-auto-lbl">자동</span>`}</td>
          <td class="${tdCls("owner")}" title="${esc(tdTitle("owner"))}"><input type="text" value="${esc(r.owner)}" data-wse-field="owner"></td>
          <td class="${tdCls("output")}" title="${esc(tdTitle("output"))}"><input type="text" value="${esc(r.output)}" data-wse-field="output"></td>
          <td class="${tdCls("pred")}" title="${esc(tdTitle("pred"))}"><input type="text" value="${esc(r.pred)}" placeholder="예: 2.1.1.1" data-wse-field="pred"></td>
          <td class="u-tc wse-act-td">
            <button type="button" class="wse-act-btn" data-wse-act="up" title="위로 이동">▲</button>
            <button type="button" class="wse-act-btn" data-wse-act="down" title="아래로 이동">▼</button>
            <button type="button" class="wse-act-btn" data-wse-act="add" title="아래에 행 추가">+</button>
            <button type="button" class="wse-act-btn is-del" data-wse-act="del" title="행 삭제">×</button>
          </td>
        </tr>`;
      }).join("");

      m.innerHTML = `
        <div class="wbs-sheet-dialog" role="dialog" aria-modal="true" aria-label="WBS 엑셀 복붙 편집기">
          <div class="wbs-sheet-head">
            <div class="u-flex u-ai-center u-gap-10 u-wrap">
              <span class="sub-title">📋 WBS 엑셀 복붙 편집기</span>
              <select id="wseScopeSelect" class="wse-scope-sel" title="편집 대상 서브시스템 범위">
                <option value="ALL"${this._scope === "ALL" ? " selected" : ""}>전체 서브시스템</option>
                ${systems.map(s => `<option value="${esc(s)}"${this._scope === s ? " selected" : ""}>${esc(s)}</option>`).join("")}
              </select>
            </div>
            <div class="u-flex u-gap-6 u-ai-center u-wrap">
              <button type="button" class="btn btn-sm" data-btn="excel-down" data-wse-cmd="download" title="현재 WBS를 14열 표준 엑셀 양식으로 내려받습니다 (L2 단계 비중(%) 제외, 최하위 점수만 출력)">📥 WBS 양식 다운로드</button>
              <button type="button" class="btn btn-sm${this._replaceNext ? " btn-warning" : ""}" data-wse-cmd="replace" title="다음 붙여넣기 한 번으로 이 서브시스템 WBS 를 통째로 바꿉니다 (다른 서브시스템 WBS 를 가져올 때)">♻️ 붙여넣어 통째로 바꾸기</button>
              <button type="button" class="btn btn-sm" data-wse-cmd="add">+ 행 추가</button>
              <button type="button" class="btn btn-sm" data-wse-cmd="undo"${this._undo ? "" : " disabled"}>↶ 실행 취소</button>
              <button type="button" class="btn btn-primary btn-sm" data-wse-cmd="apply">✅ WBS에 반영</button>
              <button type="button" class="btn btn-sm" data-wse-cmd="close">✕ 닫기</button>
            </div>
          </div>

          <div class="wbs-sheet-bar">
            <div class="u-flex u-ai-center u-gap-8 u-wrap">
              <span class="neo-chips">
                <button type="button" class="neo-chip${this._filter === "ALL" ? " active" : ""}" data-wse-filter="ALL">전체 ${this._rows.length}</button>
                <button type="button" class="neo-chip${this._filter === "DIRTY" ? " active" : ""}" data-wse-filter="DIRTY">변경 ${v.newCount + v.editCount} (NEW ${v.newCount} · EDIT ${v.editCount})</button>
                ${v.errorCells > 0 ? `<button type="button" class="neo-chip wse-err-chip${this._filter === "ERROR" ? " active" : ""}" data-wse-filter="ERROR">⚠️ 오류 ${v.errorCells}칸</button>` : ""}
              </span>
            </div>
            <div class="wbs-sheet-hint">
              엑셀에서 A~N열을 복사(Ctrl+C)해 표에 붙여넣기(Ctrl+V)하세요 · 최하위 작업만 입력하면 상위 요약행(날짜·실적·가중치)은 반영 시 자동 재계산됩니다 (L2 단계 비중(%) 유지)
            </div>
          </div>

          <div class="wbs-sheet-body">
            <table id="wbsSheetTable" class="list-table wbs-sheet-table">
              <thead>
                <tr>
                  ${COLS.map(c => `<th style="min-width:${c.width}px;">${esc(c.label)}</th>`).join("")}
                  <th style="width:92px;">순서·추가·삭제</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml || `<tr><td colspan="15" class="u-tc u-c-muted u-p-15">표시할 행이 없습니다. 상단 <b>[+ 행 추가]</b>를 누르거나 아래 입력칸에 엑셀 영역을 Ctrl+V로 붙여넣으세요.</td></tr>`}
                <tr class="gp-new-row">
                  <td colspan="15" class="gp-new-cell">
                    <input type="text" class="gp-new-input" id="wseNewRowInput" placeholder="+ 새 Task 입력 (Enter로 행 추가) · 또는 엑셀에서 복사한 WBS 범위를 여기에 Ctrl+V로 붙여넣기">
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      `;
      if (typeof ColResize !== "undefined") ColResize.apply(m);
      this._bindModalEvents(m);
    },

    _bindModalEvents(m) {
      if (m._wseBound) return;
      m._wseBound = true;

      m.addEventListener("click", e => {
        const cmd = e.target.closest("[data-wse-cmd]");
        if (cmd) {
          const c = cmd.getAttribute("data-wse-cmd");
          if (c === "download") this.downloadExcel();
          else if (c === "add") this.addRow(this._rows.length - 1);
          else if (c === "replace") this.armReplace();
          else if (c === "undo") this.undo();
          else if (c === "apply") this.apply();
          else if (c === "close") this.close();
          return;
        }
        const flt = e.target.closest("[data-wse-filter]");
        if (flt) {
          this._filter = flt.getAttribute("data-wse-filter");
          this.render();
          return;
        }
        const act = e.target.closest("[data-wse-act]");
        if (act) {
          const tr = act.closest("tr[data-wse-idx]");
          const idx = tr ? parseInt(tr.getAttribute("data-wse-idx"), 10) : -1;
          const a = act.getAttribute("data-wse-act");
          if (a === "up") this.moveRow(idx, -1);
          else if (a === "down") this.moveRow(idx, 1);
          else if (a === "add") this.addRow(idx);
          else if (a === "del") this.removeRow(idx);
        }
      });

      m.addEventListener("change", e => {
        if (e.target && e.target.id === "wseScopeSelect") {
          this._loadFromWbs(e.target.value);
          this.render();
          return;
        }
        const fld = e.target && e.target.getAttribute && e.target.getAttribute("data-wse-field");
        if (fld) {
          const tr = e.target.closest("tr[data-wse-idx]");
          const idx = tr ? parseInt(tr.getAttribute("data-wse-idx"), 10) : -1;
          this.updateCell(idx, fld, e.target.value);
        }
      });

      m.addEventListener("keydown", e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.target && e.target.id === "wseNewRowInput" && e.key === "Enter") {
          const v = String(e.target.value || "").trim();
          if (v) {
            e.preventDefault();
            this._pushUndo();
            const sys = this._scope !== "ALL" ? this._scope : (getSubsystems()[0] || "");
            this._rows.push(this._makeRow({ level: 4, system: sys, name: v, weightScore: "1", isLeaf: true }, true));
            this.render();
            const inp = document.getElementById("wseNewRowInput");
            if (inp) inp.focus();
          }
        }
      });

      m.addEventListener("paste", e => {
        if (!this._open) return;
        const text = e.clipboardData && e.clipboardData.getData("text/plain");
        if (!text) return;
        const matrix = parseTsv(text);
        if (!matrix.length) return;
        const isMulti = matrix.length > 1 || matrix[0].length > 1;
        const isNewRow = e.target && e.target.id === "wseNewRowInput";
        if (!isMulti && !isNewRow) return;
        e.preventDefault();
        e.stopPropagation();
        if (this._replaceNext) {
          this._replaceNext = false;
          this.render();
          return openConfirmDialog(I18N.tf("[{s}] WBS {n}행을 붙인 {m}행으로 통째로 바꿉니다 ([WBS에 반영]을 눌러야 저장). 계속할까요?", { s: this._scope, n: this._rows.length, m: matrix.length }),
            () => this.applyPaste(0, 0, matrix, { replace: true }));
        }
        if (isNewRow) {
          this.applyPaste(this._rows.length, 0, matrix);
        } else {
          const tr = e.target.closest("tr[data-wse-idx]");
          const td = e.target.closest("td");
          const rIdx = tr ? parseInt(tr.getAttribute("data-wse-idx"), 10) : this._rows.length;
          const cIdx = td ? td.cellIndex : 0;
          this.applyPaste(rIdx, cIdx, matrix);
        }
      });
    },

    _closeCtx() {
      const el = document.getElementById("wseCtxMenu");
      if (el) el.remove();
    },

    _extractSelTsv() {
      if (!this._sel) return null;
      const tbl = document.getElementById("wbsSheetTable");
      const tbody = tbl && tbl.tBodies && tbl.tBodies[0];
      if (!tbody) return null;
      const dataTrs = [...tbody.rows].filter(r => r.hasAttribute("data-wse-idx"));
      const rMin = Math.min(this._sel.r0, this._sel.r1), rMax = Math.max(this._sel.r0, this._sel.r1);
      const cMin = Math.min(this._sel.c0, this._sel.c1), cMax = Math.min(COLS.length - 1, Math.max(this._sel.c0, this._sel.c1));
      const lines = [];
      let cols = 0;
      for (let r = rMin; r <= rMax; r++) {
        const tr = dataTrs[r];
        if (!tr) continue;
        const idx = parseInt(tr.getAttribute("data-wse-idx"), 10);
        const row = this._rows[idx];
        if (!row) continue;
        const vals = [];
        for (let c = cMin; c <= cMax; c++) {
          const key = COLS[c].key;
          const raw = (!row._isLeaf && (key === "weightScore" || key === "pStart" || key === "pEnd" || key === "aStart" || key === "aEnd" || key === "aProg")) ? "" : String(row[key] ?? "");
          vals.push(/[\t\r\n"]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw);
        }
        cols = Math.max(cols, vals.length);
        lines.push(vals.join("\t"));
      }
      return lines.length ? { tsv: lines.join("\n"), rows: lines.length, cols } : null;
    },

    _renderSel() {
      const tbl = document.getElementById("wbsSheetTable");
      if (!tbl) return;
      tbl.querySelectorAll("td.gp-sel").forEach(td => td.classList.remove("gp-sel", "gp-sel-t", "gp-sel-b", "gp-sel-l", "gp-sel-r"));
      if (!this._sel) return;
      const tbody = tbl.tBodies && tbl.tBodies[0];
      const dataTrs = tbody ? [...tbody.rows].filter(r => r.hasAttribute("data-wse-idx")) : [];
      const rMin = Math.min(this._sel.r0, this._sel.r1), rMax = Math.max(this._sel.r0, this._sel.r1);
      const cMin = Math.min(this._sel.c0, this._sel.c1), cMax = Math.min(COLS.length - 1, Math.max(this._sel.c0, this._sel.c1));
      for (let r = rMin; r <= rMax; r++) {
        const tr = dataTrs[r];
        if (!tr) continue;
        for (let c = cMin; c <= cMax; c++) {
          const td = tr.cells[c];
          if (!td) continue;
          td.classList.add("gp-sel");
          if (r === rMin) td.classList.add("gp-sel-t");
          if (r === rMax) td.classList.add("gp-sel-b");
          if (c === cMin) td.classList.add("gp-sel-l");
          if (c === cMax) td.classList.add("gp-sel-r");
        }
      }
    },

    _writeClip(text) {
      if (typeof GridPaste !== "undefined" && GridPaste._writeClipboard) {
        GridPaste._writeClipboard(text);
        return;
      }
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (e) {}
      ta.remove();
    },

    _bindGlobal() {
      if (this._bound) return;
      this._bound = true;

      document.addEventListener("mousedown", e => {
        this._closeCtx();
        if (!this._open || e.button !== 0) return;
        const td = e.target && e.target.closest ? e.target.closest("#wbsSheetTable tbody tr[data-wse-idx] td") : null;
        if (!td || td.cellIndex >= COLS.length) {
          this._sel = null;
          this._renderSel();
          return;
        }
        const tbody = td.closest("tbody");
        const dataTrs = [...tbody.rows].filter(r => r.hasAttribute("data-wse-idx"));
        const r = dataTrs.indexOf(td.closest("tr"));
        if (r < 0) return;
        this._sel = { r0: r, c0: td.cellIndex, r1: r, c1: td.cellIndex };
        this._dragging = true;
        this._dragMoved = false;
      }, true);

      document.addEventListener("mousemove", e => {
        if (!this._open || !this._dragging || !this._sel) return;
        const td = e.target && e.target.closest ? e.target.closest("#wbsSheetTable tbody tr[data-wse-idx] td") : null;
        if (!td || td.cellIndex >= COLS.length) return;
        const tbody = td.closest("tbody");
        const dataTrs = [...tbody.rows].filter(r => r.hasAttribute("data-wse-idx"));
        const r = dataTrs.indexOf(td.closest("tr"));
        if (r < 0) return;
        if (r !== this._sel.r1 || td.cellIndex !== this._sel.c1) {
          this._dragMoved = true;
          this._sel.r1 = r;
          this._sel.c1 = td.cellIndex;
          this._renderSel();
          if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        }
      });

      document.addEventListener("mouseup", () => {
        if (!this._dragging) return;
        this._dragging = false;
        if (!this._dragMoved) {
          this._sel = null;
          this._renderSel();
        }
      });

      document.addEventListener("keydown", e => {
        if (!this._open) return;
        if (e.key === "Escape") {
          if (this._sel) { this._sel = null; this._renderSel(); }
          else this.close();
          return;
        }
        const hasMulti = this._sel && (this._sel.r0 !== this._sel.r1 || this._sel.c0 !== this._sel.c1);
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key.toLowerCase() === "c" || e.code === "KeyC") && hasMulti) {
          const out = this._extractSelTsv();
          if (out) {
            e.preventDefault();
            this._writeClip(out.tsv);
            if (typeof showToast === "function") showToast(`📋 선택한 WBS 영역(${out.rows}행 × ${out.cols}열)을 복사했습니다.`);
          }
        }
      }, true);

      document.addEventListener("contextmenu", e => {
        if (!this._open) return;
        const td = e.target && e.target.closest ? e.target.closest("#wbsSheetTable tbody tr[data-wse-idx] td") : null;
        const hasMulti = this._sel && (this._sel.r0 !== this._sel.r1 || this._sel.c0 !== this._sel.c1);
        if (!td || !hasMulti) return;
        e.preventDefault();
        const out = this._extractSelTsv();
        if (!out) return;
        this._closeCtx();
        const menu = document.createElement("div");
        menu.id = "wseCtxMenu";
        menu.className = "gp-ctx-menu";
        menu.style.left = Math.min(e.clientX, window.innerWidth - 220) + "px";
        menu.style.top = Math.min(e.clientY, window.innerHeight - 60) + "px";
        menu.innerHTML = `<button type="button" class="gp-ctx-item">📋 선택한 영역 복사 (${out.rows}행 × ${out.cols}열) <kbd>Ctrl+C</kbd></button>`;
        menu.querySelector("button").addEventListener("click", () => {
          this._writeClip(out.tsv);
          this._closeCtx();
          if (typeof showToast === "function") showToast(`📋 선택한 WBS 영역(${out.rows}행 × ${out.cols}열)을 복사했습니다.`);
        });
        document.body.appendChild(menu);
      });
    },

    _test: { COLS, parseTsv, mapHeader, normDate, isValidDate, computeLeafFlags }
  };

  return Editor;
})();
window.WbsSheetEditor = WbsSheetEditor;

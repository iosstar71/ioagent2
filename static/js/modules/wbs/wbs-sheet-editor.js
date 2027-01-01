// =============================================================================
// WBS 엑셀 편집 (WbsSheetEditor) — 자료: 줄 목록 · 점검 · 붙여넣기 · 레벨 · WBS 정리 · 반영
// -----------------------------------------------------------------------------
//  - 서브시스템 하나(또는 전체)의 WBS 를 사본으로 고친 뒤 [반영]할 때만 WBS 가 바뀜. 서브시스템 하나면 그 서브시스템만 바뀜
//  - ID 는 고치지 않음: 트리는 순서 + 레벨이 정하고, 번호는 [레벨 · WBS 정리] · [반영] 때 WBS 와 같은 계산(WBSEngine)으로 다시 매김
//    새 줄은 정리하기 전까지 임시 번호 N1 · N2 … (선행 Task 칸에 써도 됨 — 정리하면 실제 번호로 바뀜)
//  - 가중치 점수는 최하위 Task 만, 단계(L2) 비중은 기존 값 그대로 (한 열에 두 가지 뜻이 섞이지 않게)
//  - 열은 WbsCols, 순서는 사람마다 정한 것(wbs-sheet-cols.js), 줄 묶음 계산은 wbs-sheet-rows.js, 화면은 wbs-sheet-view.js (같은 객체), 고르기 · 메뉴 · 단축키는 공통 모듈 core/grid-select.js
// =============================================================================
var WbsSheetEditor = (function () {
  "use strict";

  const COLS = WbsCols.sheetCols();   // 열 이름 · 별칭은 WBS 칸 정의 한 곳 (modules/wbs/wbs-cols.js), 순서는 창을 열 때 useCols
  const AUTO = ["weightScore", "pStart", "pEnd", "aStart", "aEnd", "aProg"];   // 상위 Task 에서는 하위로 계산하는 칸
  const UNDO_MAX = 20;

  function normDate(raw) {
    const v = String(raw === undefined || raw === null ? "" : raw).trim();
    const d = DayUtil.parse(v);
    return d === null ? v : d;   // 읽을 수 없는 글자는 그대로 두고 오류 칸으로 보임 (isValidDate)
  }

  function isValidDate(s) { return !s || DayUtil.parse(s) === s; }

  // 첫 줄이 머리글이면 칸마다 열 번호, 아니면 null (이름 맞추기는 열 순서 창과 같은 함수)
  function mapHeader(firstRow) {
    const idx = WbsSheetCols.match(firstRow, COLS);
    const matched = idx.filter(i => i >= 0).length;
    const nonEmpty = firstRow.filter(x => String(x || "").trim() !== "").length;
    return matched >= Math.max(2, Math.ceil(nonEmpty / 2)) ? idx : null;
  }

  function computeLeafFlags(rows) {
    for (let i = 0; i < rows.length; i++) {
      const curLv = parseInt(rows[i].level, 10) || 1;
      const nextLv = i + 1 < rows.length ? (parseInt(rows[i + 1].level, 10) || 1) : 0;
      rows[i]._isLeaf = !(nextLv > curLv);
    }
  }

  const Editor = {
    COLS, AUTO,
    _open: false,
    _scope: "",
    _rows: [],
    _origMap: new Map(),   // _uid → 열 때의 줄 (수정 표시 · 삭제 건수)
    _undoStack: [],
    _tidy: null,           // [레벨 · WBS 정리] 결과 요약 — 그 뒤 무엇이든 고치면 null
    _settled: new Set(),   // 정리가 끝난 순서 · 레벨 모양 (열 때 · [레벨 · WBS 정리] 뒤) — 지금 모양이 여기 없으면 정리가 필요함
    _tmpSeq: 0,

    // 고칠 수 있는 서브시스템 (담당 밖은 고를 수 없음)
    systems() { return subsystemsMeta.map(s => s.name).filter(n => n && Permission.canWriteSubsystem(n)); },

    _makeRow(src, isNew) {
      const t = src || {}, txt = k => String(t[k] === undefined || t[k] === null ? "" : t[k]).trim();
      const isLeaf = typeof t.isLeaf === "boolean" ? t.isLeaf : true;
      const tmp = isNew ? "N" + (++this._tmpSeq) : "";
      return {
        _uid: isNew ? WBSEngine.makeUid() : t._uid, _tmp: tmp, _isLeaf: isLeaf,
        _dirtyKind: isNew ? "new" : "", _changedFields: {},
        id: isNew ? tmp : txt("id"),
        level: Math.max(1, Math.min(5, parseInt(t.level, 10) || 4)),
        system: txt("system"), name: txt("name"),
        weightScore: isLeaf ? txt("weightScore") : "",   // 상위 Task 는 비움
        reqId: txt("reqId"),
        pStart: normDate(t.pStart), pEnd: normDate(t.pEnd), aStart: normDate(t.aStart), aEnd: normDate(t.aEnd),
        aProg: isLeaf ? txt("aProg") : "",
        owner: String(Who.name(t.owner) || "").trim(), output: txt("output"), pred: txt("pred")
      };
    },

    _loadFromWbs(scope) {
      this._scope = scope;
      this._replaceNext = false;
      this._origMap = new Map();
      this._undoStack = [];
      this._tidy = null;
      this._tmpSeq = 0;
      this._closed = new Set(this.systems().filter(s => WeekView.locked(s)));   // 실적을 확정한 서브시스템
      WBSEngine.ensureUids(wbsData);
      WBSEngine.markLeafNodes(wbsData);
      this._rows = wbsData.filter(t => t && (scope === "ALL" || t.system === scope)).map(t => {
        const r = this._makeRow(t, false);
        this._origMap.set(r._uid, Object.assign({}, r));
        return r;
      });
      computeLeafFlags(this._rows);
      this._settled = new Set([this._shape()]);
      this.resetView();
    },

    // 이 사람이 정한 열 순서로 (고친 내용은 그대로 — 줄은 칸 이름으로 들고 있음)
    useCols() {
      COLS.splice(0, COLS.length, ...WbsSheetCols.cols(WbsSheetCols.load()));
      this.clearSel();
      this.render();
    },

    // 처음 여는 범위: WBS 화면에서 고른 서브시스템 → 고른 Task 의 서브시스템 → WBS 가 있는 첫 서브시스템
    open(scopeArg) {
      if (WeekView.closed()) return;
      // 멤버(허용 칸만)는 엑셀식 편집을 쓰지 않음 — 자기 Task 실적은 WBS 표 · 상세 패널에서
      if (Permission.fieldOnly("wbsData")) return showToast(I18N.t("⛔ 이 목록은 상태 · 실적 칸만 고칠 수 있습니다 (추가 · 삭제는 PL · PM)."), "warning");
      const list = this.systems(), sel = document.getElementById("wbsSubsystemFilter"), row = WbsDetail.row();
      if (!list.length) return showToast(I18N.t("⛔ 고칠 수 있는 서브시스템이 없습니다."), "warning");
      const want = [scopeArg, sel && sel.value, row && row.system].find(s => list.includes(s) || (s === "ALL" && s === scopeArg));
      this._loadFromWbs(want || list.find(s => wbsData.some(t => t.system === s)) || list[0]);
      this._open = true;
      this.showModal(true);
      this.useCols();
    },
    close() {
      this._open = false;
      this.showModal(false);
    },

    // ---- 고친 것 ----
    removedCount() { const now = new Set(this._rows.map(r => r._uid)); return [...this._origMap.keys()].filter(u => !now.has(u)).length; },
    isDirty() {
      if (this._rows.length !== this._origMap.size || this._rows.some(r => r._dirtyKind)) return true;
      const old = [...this._origMap.keys()];
      return this._rows.some((r, i) => r._uid !== old[i]);   // 순서만 바뀜
    },
    // 순서 · 레벨을 바꾼 뒤 아직 정리하지 않았나 — 레벨 맞춤 · 번호는 저절로 하지 않고 단추를 눌렀을 때만
    _shape() { return this._rows.map(r => r._uid + ":" + r.level + ":" + r.system).join(); },
    needsTidy() { return !this._settled.has(this._shape()); },
    // 고치기 직전 상태를 쌓음 (정리해 본 결과는 다시 정리하기 전까지 무효)
    _pushUndo() {
      this._undoStack.push(JSON.stringify(this._rows));
      if (this._undoStack.length > UNDO_MAX) this._undoStack.shift();
      this._tidy = null;
    },
    undo() {
      if (!this._undoStack.length) return;
      this._rows = JSON.parse(this._undoStack.pop());
      this._tidy = null;
      this.clearSel();
      this.render();
    },
    _changed() { computeLeafFlags(this._rows); this.render(); },

    _markDirty(row, field, oldVal, newVal) {
      if (row._dirtyKind === "new" || String(oldVal || "") === String(newVal || "")) return;
      const orig = this._origMap.get(row._uid), base = String((orig ? orig[field] : oldVal) || "");
      if (base === String(newVal || "")) delete row._changedFields[field];
      else row._changedFields[field] = { oldVal: base, newVal: String(newVal || "") };
      row._dirtyKind = Object.keys(row._changedFields).length ? "edit" : "";
    },
    // 칸 하나에 값 (ID 는 바꾸지 않음, 상위 Task 의 계산 칸은 넣지 않음). 바뀌었으면 true
    _put(r, key, raw) {
      const col = COLS.find(c => c.key === key);
      if (!col || key === "id" || this.actualLocked(r, key) || (key === "system" && this._scope !== "ALL")) return false;
      /** @type {any} */
      let v = String(raw === undefined || raw === null ? "" : raw).trim();
      if (col.type === "level") {
        const n = WbsCols.level(v);
        if (!n) return false;
        v = n;
      } else if (col.type === "date") v = normDate(v);
      else if (col.type === "weight" || col.type === "prog") { const n = v === "자동" ? "" : NumUtil.parse(v); v = n === null ? v : String(n); }   // 읽을 수 없는 글자는 그대로 두고 오류 칸으로 보임
      const old = r[key];
      if (key === "level" && String(old) === String(v)) delete r._lvGuess;   // 같은 레벨을 다시 고름 = 맞다고 확인
      if (String(old) === String(v)) return false;
      r[key] = v;
      if (key === "level") delete r._lvGuess;
      this._markDirty(r, key, old, v);
      return true;
    },
    setCell(uid, key, val) {
      const r = this._rows.find(x => x._uid === uid);
      if (!r) return;
      // 레벨 고르기 상자는 그 행만 (엑셀처럼) — 하위까지 함께는 [← 레벨] [레벨 →], 어긋난 레벨은 [레벨 · WBS 정리]
      if (key === "level" && wbsUpperBlocked(Math.min(r.level, parseInt(val, 10) || r.level))) return this.render();
      const from = r.system;
      this._pushUndo();
      if (r._paste) delete r._paste[key];   // 직접 고친 칸은 고른 값과 상관없이 그대로 반영
      if (!this._put(r, key, val)) this._undoStack.pop();
      else if (key === "system") this._toSystemEnd(r, from);
      this._later();   // 칸을 옮기는 중일 수 있음 — 초점이 옮겨진 뒤에 그림
    },

    // 서브시스템을 바꾼 줄은 하위와 함께 그 서브시스템의 끝으로 (WBS 표의 changeTaskSystem 과 같은 자리 — 제자리에 두면 그 서브시스템의 첫 줄이 되어 구조가 어긋남)
    _toSystemEnd(r, from) {
      const i = this._rows.indexOf(r);
      let e = i + 1;
      while (e < this._rows.length && this._rows[e].level > r.level && this._rows[e].system === from) e++;
      const block = this._rows.splice(i, e - i), d = 2 - r.level;
      block.forEach(x => { this._put(x, "system", r.system); this._put(x, "level", x.level + d); });
      let at = this._rows.length;
      while (at > 0 && this._rows[at - 1].system !== r.system) at--;
      this._rows.splice(at || this._rows.length, 0, ...block);
    },

    // ---- 줄 넣기 · 지우기 · 레벨 · 순서 (uids = 고른 줄) ----
    _marked(fn) {   // 여러 줄의 레벨을 바꾸고 수정 표시
      const before = new Map(this._rows.map(r => [r._uid, r.level]));
      const ok = fn();
      if (ok) this._rows.forEach(r => { if (before.get(r._uid) !== r.level) delete r._lvGuess; this._markDirty(r, "level", before.get(r._uid), r.level); });
      return ok;
    },
    insertRows(uid, below, n) {
      let i = this._rows.findIndex(r => r._uid === uid);
      if (i === -1) i = this._rows.length - 1;
      const slot = i === -1 ? { at: 0, level: 1 } : WbsSheetRows.slot(this._rows, i, below);
      if (!slot) return showToast(I18N.t("⚠️ 서브시스템(L1) 줄 위에는 넣을 수 없습니다."), "warning");
      if (wbsUpperBlocked(slot.level)) return;
      const base = this._rows[i];
      this._pushUndo();
      const add = Array.from({ length: n || 1 }, () => this._makeRow({ level: slot.level, system: base ? base.system : (this._scope === "ALL" ? this.systems()[0] : this._scope), weightScore: 1, isLeaf: true }, true));
      this._rows.splice(slot.at, 0, ...add);
      this._changed();
      this.selectRows(add.map(r => r._uid), "name");
    },
    removeRows(uids) {
      const idx = WbsSheetRows.withKids(this._rows, uids);
      if (!idx.length) return;
      if (idx.some(i => this._rows[i].level === 1)) return showToast(I18N.t("⚠️ 서브시스템(L1) 줄은 지우지 않습니다."), "warning");
      if (idx.some(i => !Permission.canEditUpper(this._rows[i].level))) return wbsUpperBlocked(Math.min(...idx.map(i => this._rows[i].level)));
      const go = () => {
        this._pushUndo();
        const gone = new Set(idx), ids = new Set(idx.map(i => this._rows[i].id));
        this._rows = this._rows.filter((r, i) => !gone.has(i));
        // 지운 Task 를 선행으로 둔 줄에서 뺌
        this._rows.forEach(r => { if (r.pred && WBSEngine.predIds(r).some(x => ids.has(x))) this._put(r, "pred", WBSEngine.preds(r).filter(p => !ids.has(p.id)).map(p => WBSEngine.predText(p)).join(", ")); });
        this.clearSel();
        this._changed();
      };
      const more = idx.length - uids.length;
      if (more > 0) return openConfirmDialog(I18N.tf("선택한 {n}행의 하위 Task {m}행도 함께 지웁니다. 계속할까요?", { n: uids.length, m: more }), go, { ok: "함께 삭제", kind: "danger" });
      go();
    },
    shiftLevel(uids, d) {
      const lvs = WbsSheetRows.withKids(this._rows, uids).map(i => this._rows[i].level);
      if (!d || !lvs.length) return;
      if (wbsUpperBlocked(Math.min(...lvs, ...lvs.map(l => l + d)))) return this.render();
      this._pushUndo();
      if (!this._marked(() => WbsSheetRows.shift(this._rows, uids, d))) {
        this._undoStack.pop();
        showToast(I18N.t("⚠️ 레벨은 하위 Task 와 함께 L2 ~ L5 안에서만 바꿀 수 있습니다."), "warning");
      }
      this._changed();
    },
    moveRows(uids, dir) {
      const next = WbsSheetRows.move(this._rows, uids, dir);
      if (!next) return showToast(I18N.t("⚠️ 같은 상위 Task 안에서만 순서를 바꿀 수 있습니다. 다른 곳으로는 행을 복사해 넣거나 레벨로 옮기세요."), "warning");
      if (wbsUpperBlocked(this._rows.find(r => r._uid === uids[0]).level)) return;
      this._pushUndo();
      this._rows = next;
      this._changed();
      this.selectRows(uids);
    },

    // ---- 복사한 행 넣기 ----
    // 새 Task 로 넣음: 실적 · 요구사항 연결은 비우고, 선행은 함께 복사한 줄끼리만, 담당자는 같은 서브시스템일 때만
    insertCopied(uid, below) {
      const clip = GridSelect.clip(this.GRID), i = this._rows.findIndex(r => r._uid === uid);
      if (!clip || i === -1) return;
      const slot = WbsSheetRows.slot(this._rows, i, below);
      if (!slot) return showToast(I18N.t("⚠️ 서브시스템(L1) 줄 위에는 넣을 수 없습니다."), "warning");
      const lvs = WbsSheetRows.fit(clip.rows.map(r => r.level), this._rows[slot.at - 1].level, slot.level);
      if (wbsUpperBlocked(Math.min(...lvs))) return;
      this._pushUndo();
      const sys = this._rows[i].system;
      const add = clip.rows.map((r, k) => this._makeRow(Object.assign({}, r, { level: lvs[k], system: sys, isLeaf: r._isLeaf, reqId: "", aStart: "", aEnd: "", aProg: "", owner: sys === r.system ? r.owner : "" }), true));
      this._relinkPreds(add, new Map(clip.rows.map((r, k) => [r.id, add[k].id])), true);
      this._rows.splice(slot.at, 0, ...add);
      this._changed();
      this.selectRows(add.map(r => r._uid));
      showToast(I18N.tf("📋 {n}행을 새 Task 로 넣었습니다 (실적 · 요구사항 연결은 비움).", { n: add.length }));
    },
    // 선행 Task 의 번호를 바꿈 (관계 종류 · 여유일은 그대로). only: 표에 없는 번호는 뺌
    _relinkPreds(rows, map, only) {
      rows.forEach(r => {
        if (!r.pred) return;
        r.pred = WBSEngine.preds(r).filter(p => map.has(p.id) || !only).map(p => WBSEngine.predText(Object.assign({}, p, { id: map.get(p.id) || p.id }))).join(", ");
      });
    },

    // ---- 여러 칸 ----
    // 고른 칸의 첫 줄 값을 아래로 (Ctrl+D), value 를 주면 그 값으로 (Delete = 빈 값). 상위 Task 의 계산 칸 · ID · 레벨 · 이름 잠금은 건너뜀
    fill(uids, keys, value) {
      const rows = uids.map(u => this._rows.find(r => r._uid === u)).filter(Boolean);
      const first = rows[0];
      if (!first) return;
      this._pushUndo();
      let n = 0;
      rows.forEach((r, i) => keys.forEach(k => {
        if (k === "level" || k === "system" || this.locked(r, k) || (value === undefined && (i === 0 || this.locked(first, k)))) return;
        if (!this._put(r, k, value === undefined ? first[k] : value)) return;
        if (r._paste) delete r._paste[k];
        n++;
      }));
      if (!n) this._undoStack.pop();
      this._changed();
    },
    // 고른 줄(하위 포함)의 계획 일정을 n일 옮김
    shiftDates(uids, n) {
      this._pushUndo();
      WbsSheetRows.withKids(this._rows, uids).map(i => this._rows[i]).filter(r => r._isLeaf).forEach(r => ["pStart", "pEnd"].forEach(k => { if (isValidDate(r[k]) && r[k]) this._put(r, k, DayUtil.addDays(r[k], n)); }));
      this._changed();
    },
    // 고칠 수 없는 칸: 건너뛸 칸 · ID · 상위 Task 의 계산 칸 · 확정한 실적 · PM 만 고치는 상위 레벨의 이름
    actualLocked(r, key) { return WeekActual.ACTUAL.includes(key) && this._closed.has(r.system); },
    locked(r, key) { return key === "id" || this.actualLocked(r, key) || !(key in r) || (!r._isLeaf && AUTO.includes(key)) || (key === "name" && r._dirtyKind !== "new" && !Permission.canEditUpper(r.level)); },

    _validateAll() {
      computeLeafFlags(this._rows);
      const validSys = subsystemsMeta.map(x => x.name);
      const sheetIds = new Set();
      this._rows.forEach(r => {
        const id = String(r.id || "").trim();
        if (id) sheetIds.add(id);
      });
      // 다른 서브시스템 WBS ID도 선행 Task 참조 허용
      const otherIds = new Set();
      if (this._scope !== "ALL") wbsData.concat(WbsRef.rows).forEach(t => { if (t.system !== this._scope && t.id) otherIds.add(String(t.id).trim()); });

      const rowErrors = []; // rowIdx -> { colKey: msg }
      let errorCells = 0, newCount = 0, editCount = 0;

      this._rows.forEach((r, idx) => {
        const errs = {};
        if (r._dirtyKind === "new") newCount++;
        else if (r._dirtyKind === "edit") editCount++;

        const lv = parseInt(r.level, 10);
        if (isNaN(lv) || lv < 1 || lv > 5) {
          errs.level = I18N.t("레벨은 1~5 사이의 숫자여야 합니다.");
        } else if (lv !== 1 && (idx === 0 || this._rows[idx - 1].system !== r.system) && this._rows.some(x => x !== r && x.system === r.system && (parseInt(x.level, 10) || 1) === 1)) {
          errs.level = I18N.t("서브시스템의 첫 행은 L1 이어야 합니다 ([레벨 · WBS 정리]를 누르면 이 행이 L1 로 바뀌고 뒤의 L1 은 L2 가 됩니다).");
        } else if (idx > 0) {
          const prevLv = parseInt(this._rows[idx - 1].level, 10) || 1;
          if (lv > prevLv + 1) {
            errs.level = I18N.tf("이전 행(L{a})에서 L{b}로 단계를 건너뛰었습니다 — [레벨 · WBS 정리]를 누르면 L{c} 로 맞춥니다.", { a: prevLv, b: lv, c: prevLv + 1 });
          }
        }

        if (r._lvGuess && !errs.level) errs.level = this._guessText;

        if (r.system && validSys.length && !validSys.includes(r.system)) {
          errs.system = I18N.tf("등록되지 않은 서브시스템입니다: {s}", { s: r.system });
        }

        if (!String(r.name || "").trim()) {
          errs.name = I18N.t("Task를 입력하세요.");
        }

        if (r._isLeaf && r.weightScore !== "") {
          if (NumUtil.or(r.weightScore, -1) < 0) errs.weightScore = I18N.t("가중치는 0 이상의 숫자여야 합니다.");
        }

        ["pStart", "pEnd", "aStart", "aEnd"].forEach(dk => {
          if (r[dk] && !isValidDate(r[dk])) errs[dk] = I18N.tf("날짜 형식이 올바르지 않습니다: {v} (예: 2027-01-04)", { v: r[dk] });
        });
        if (r.pStart && r.pEnd && isValidDate(r.pStart) && isValidDate(r.pEnd) && r.pStart > r.pEnd) {
          errs.pEnd = I18N.t("계획종료일이 계획시작일보다 빠릅니다.");
        }
        if (r.aStart && r.aEnd && isValidDate(r.aStart) && isValidDate(r.aEnd) && r.aStart > r.aEnd) {
          errs.aEnd = I18N.t("실제종료일이 실제시작일보다 빠릅니다.");
        }

        if (r._isLeaf && r.aProg !== "") {
          const p = NumUtil.or(r.aProg, -1);
          if (p < 0 || p > 100) errs.aProg = I18N.t("실적(%)은 0~100 사이의 숫자여야 합니다.");
        }

        if (r.pred) {
          const tokens = WBSEngine.predIds({ pred: r.pred });   // 관계 종류 · 여유일(1.2SS+3)은 떼고 ID 만
          const bad = tokens.filter(tok => !sheetIds.has(tok) && !otherIds.has(tok));
          if (bad.length) errs.pred = I18N.tf("존재하지 않는 선행 Task ID: {ids}", { ids: bad.join(", ") });
        }

        errorCells += Object.keys(errs).length;
        rowErrors.push(errs);
      });

      return { rowErrors, errorCells, newCount, editCount };
    },

    // 붙여넣기 — 붙인 순서 + 레벨이 곧 트리 (부모 = 바로 위의 한 단계 낮은 행)
    //  A 머리줄 없이 기존 행 위에: 그 칸들을 덮어쓰고, 남는 행은 마지막으로 덮어쓴 행 바로 아래에 차례로 끼워 넣음
    //  B 머리줄 포함: 붙인 행 바로 아래에 묶음째 끼워 넣음 (맨 아래 입력칸이면 끝에)
    //  C 전체 교체(opts.replace): 편집 중인 서브시스템의 행을 붙인 묶음으로 바꿈
    //  기존 행은 머리줄의 ID 가 같은 서브시스템의 행과 같을 때만 그 행으로 봄 (실적 · 기준선 · 선행 연결을 이어 쓰고, 자리는 붙인 순서로)
    //  — 다른 서브시스템 행과는 맞추지 않음. 레벨: 레벨 열 → ID 깊이(2.1.3 → L3) → 바로 위 행
    //  ID 칸은 줄을 맞추고 레벨을 짐작하는 데만 씀 — 새 줄은 임시 번호(N1 …), 함께 붙인 줄끼리의 선행 Task 는 그 임시 번호로 이어 줌
    applyPaste(startRowIdx, startColIdx, matrix, opts = {}) {
      if (!matrix || !matrix.length) return;
      const hdrMap = mapHeader(matrix[0]);
      const dataRows = (hdrMap ? matrix.slice(1) : matrix).filter(cells => !cells.every(c => !String(c || "").trim()));
      if (!dataRows.length) return;
      this._pushUndo();
      const colOf = cOff => (hdrMap ? hdrMap[cOff] : startColIdx + cOff);
      const read = cells => { const o = {}; cells.forEach((raw, c) => { const col = COLS[colOf(c)]; if (col && !col.skip) o[col.key] = String(raw === undefined || raw === null ? "" : raw).trim(); }); return o; };
      const rows = this._rows, anchor = rows[startRowIdx] || null;
      const overwrite = !hdrMap && !opts.replace && anchor ? Math.min(dataRows.length, rows.length - startRowIdx) : 0;   // A: 덮어쓸 행 수
      const block = [], moved = new Set(), pasted = [], ids = new Map();
      let added = 0, updated = 0, closed = 0;
      dataRows.forEach((cells, k) => {
        const v = read(cells);
        let target;
        if (k < overwrite) { target = rows[startRowIdx + k]; updated++; }
        else {
          const prev = block.length ? block[block.length - 1] : (overwrite ? rows[startRowIdx + overwrite - 1] : anchor);
          const sys = this._scope !== "ALL" ? this._scope : (v.system || (prev && prev.system) || this.systems()[0]);
          const same = hdrMap && v.id ? rows.find(r => r.id === v.id && r.system === sys && !moved.has(r)) : null;
          if (same) { target = same; moved.add(same); updated++; }
          else {
            const lv = WbsCols.level(v.level) || WbsCols.levelOfId(v.id);
            target = this._makeRow({ level: lv || (prev ? prev.level : 2), system: sys, isLeaf: true }, true);
            if (!lv) target._lvGuess = true;   // 레벨 · ID 가 없어 짐작함 → 상위 줄이 보통 Task 로 들어가 적힌 일자 · 가중치가 그대로 쓰일 수 있음 (확인할 칸)
            added++;
          }
          block.push(target);
        }
        if (Object.keys(v).some(key => this.actualLocked(target, key) && v[key] && String(target[key]) !== v[key])) closed++;
        Object.keys(v).forEach(key => this._put(target, key, v[key]));
        // 줄째 붙인 것(Task 열 포함)은 지금 값과 다르면 [반영] 때 고름 (WbsKeep), 몇 칸만 붙인 것은 그대로 반영
        if (target._dirtyKind !== "new") {
          if ("name" in v) target._paste = Object.assign(target._paste || {}, WbsKeep.pick(v));
          else if (target._paste) Object.keys(v).forEach(key => delete target._paste[key]);
        }
        if ("weightScore" in v) target._w = v.weightScore;   // 엑셀에 적힌 가중치 (반영하기 전에 어떻게 쓰이는지 알림)
        if (v.id) ids.set(v.id, target.id);
        if (v.pred) pasted.push(target);
      });
      this._relinkPreds(pasted, ids);

      if (opts.replace) this._rows = block;
      else if (block.length) {
        const rest = rows.filter(r => !moved.has(r));
        let at;
        if (overwrite) at = rest.indexOf(rows[startRowIdx + overwrite - 1]) + 1;
        else if (anchor && !moved.has(anchor)) at = rest.indexOf(anchor) + 1;
        else if (anchor) at = rows.slice(0, startRowIdx).filter(r => !moved.has(r)).length;
        else at = rest.length;
        rest.splice(at, 0, ...block);
        this._rows = rest;
      }
      this._changed();
      showToast(I18N.tf("📋 엑셀 붙여넣기 완료: 수정 {u}건 · 신규 {a}건 — [레벨 · WBS 정리]로 번호와 상위 값을 확인하세요.", { u: updated, a: added }));
      if (closed) WeekView.closedNotice(closed);
    },

    // [♻️ 붙여넣어 전체 교체]: 다음 붙여넣기 한 번을 C 방식으로
    armReplace() {
      if (this._scope === "ALL") return showToast(I18N.t("⚠️ 전체 교체는 서브시스템 하나를 골라 편집할 때만 쓸 수 있습니다."), "warning");
      this._replaceNext = !this._replaceNext;
      this.render();
      if (this._replaceNext) showToast(I18N.tf("♻️ 이제 붙여넣으면(Ctrl+V) [{s}] WBS 를 붙인 내용으로 통째로 바꿉니다.", { s: this._scope }));
    },

    // 지금 열 순서 그대로 .xlsx 다운로드 (L2 가중치(%) 완전 제외 — 최하위 작업 가중치 점수만 출력!)
    downloadExcel() {
      computeLeafFlags(this._rows);
      const san = v => ExcelSync.sanitizeFormulaInjection(v);
      const sheetRows = [
        { cells: COLS.map(c => (c.skip ? c.label : WbsCols.label(c.key))), styleId: 1, height: 25 }   // WBS 엑셀과 같은 이름 — [엑셀 업로드]로도 바르게 읽히게 (화면의 「가중치」 = 가중치 점수)
      ];
      this._rows.forEach(r => {
        const isLeaf = !!r._isLeaf;
        const wNum = isLeaf ? NumUtil.or(r.weightScore, "") : "";
        const pNum = isLeaf ? NumUtil.or(r.aProg, "") : "";
        const day = k => (isLeaf ? normDate(r[k]) : "");
        const val = {
          id: san(r.id === r._tmp ? "" : r.id),   // 임시 번호는 쓰지 않음
          level: parseInt(r.level, 10) || 1, weightScore: wNum, aProg: pNum,
          pStart: day("pStart"), pEnd: day("pEnd"), aStart: day("aStart"), aEnd: day("aEnd")
        };
        const cells = COLS.map(c => (c.skip ? "" : c.key in val ? val[c.key] : san(r[c.key] || "")));
        sheetRows.push({ cells, styleId: 2, height: 21, indentCol: COLS.findIndex(c => c.key === "name"), indentLevel: Math.max(0, (parseInt(r.level, 10) || 1) - 1) });
      });

      const guideRows = [
        { cells: ["항목", "작성 규칙 (Phase 2 WBS 엑셀 복붙 표준)"], styleId: 1, height: 24 },
        { cells: ["WBS ID", "예: 2, 2.1, 2.1.1, 2.1.1.1 — 머리줄까지 복사하면 ID 가 같은 줄은 그 Task 로 봄(Baseline·선행 연결 유지), 새 행은 비움. 번호는 순서와 레벨로 다시 매김"], styleId: 2, height: 22 },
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
      const fname = ExcelSync.stdName("WBS_입력양식", scopeTag, "xlsx");
      ExcelSync._triggerDownload(blob, fname);
      showToast(I18N.tf("📥 WBS 입력양식({f})을 다운로드했습니다. 편집 후 이 화면에 Ctrl+V로 붙여넣으세요.", { f: fname }));
    },

    // ---- 레벨 · WBS 정리 · 반영 (같은 계산) ----
    // 고친 줄을 끼운 WBS 전체. preview: 사본으로 (지금 WBS 는 그대로), choice: 붙인 값과 다른 줄에서 고른 것 (WbsKeep)
    _build(preview, choice) {
      computeLeafFlags(this._rows);
      const all = preview ? wbsData.map(t => Object.assign({}, t)) : wbsData;
      const oldByUid = new Map(all.map(t => [t._uid, t]));
      const idNow = r => (oldByUid.has(r._uid) ? oldByUid.get(r._uid).id : r._tmp);   // 화면의 번호(정리 뒤 새 번호) → 저장본 번호
      const back = new Map(this._rows.map(r => [r.id, idNow(r)]));
      const rebuilt = this._rows.map(r => {
        const prev = oldByUid.get(r._uid) || {};   // 같은 행 = 고유번호만 (ID 로 맞추면 다른 서브시스템 행의 값을 물려받음)
        const next = Object.assign({}, prev, {
          _uid: r._uid, id: idNow(r), level: r.level, system: r.system,
          name: r.name, reqId: r.reqId, owner: Who.name(prev.owner) === r.owner ? prev.owner : r.owner, output: r.output,
          pred: r.pred ? WBSEngine.preds(r).map(p => WBSEngine.predText(Object.assign({}, p, { id: back.get(p.id) || p.id }))).join(", ") : ""
        });
        if (r._isLeaf) {
          // 최하위 Task 만 가중치 점수 · 일정 · 실적을 씀 (상위는 하위로 계산)
          //  읽을 수 없는 날짜 · 숫자는 지금 값을 그대로 둠 (빈 칸은 비움)
          const num = (v, was, blank) => NumUtil.or(v, v !== "" ? NumUtil.or(was, blank) : blank);
          next.weightScore = Math.max(0, num(r.weightScore !== "" ? r.weightScore : prev.weightScore === undefined ? "" : prev.weightScore, prev.weightScore, 1));
          const keepStart = prev._uid && !prev.isLeaf && r.aProg === "";   // 하위가 없어져 최하위가 된 줄: 실적을 이어 쓰면 실제 시작도 함께. 계획 일정은 적은 그대로 (빈칸 = 나중에 정함)
          ["pStart", "pEnd", "aStart", "aEnd"].forEach(k => { const d = DayUtil.parse(r[k]); next[k] = d === null || (d === "" && k === "aStart" && keepStart) ? prev[k] || "" : d; });
          next.aProg = Math.max(0, Math.min(100, num(r.aProg, prev.aProg, parseFloat(prev.aProg) || 0)));   // 빈 칸 = 적지 않음 → 지금 값
        }
        if (r.level <= 2 && (next.weight === undefined || next.weight === "" || !(parseInt(prev.level, 10) <= 2))) {
          next._newPhase = true;   // 단계(L1 · L2) 가중치는 기존 값 그대로 — 새 단계이거나 L3 이하에서 올라온 행은 아래에서 형제 평균으로
        }
        WbsKeep.settle(next, prev, r._paste, r._isLeaf, choice);
        if (r._isLeaf && (!prev._uid || prev.isLeaf) && (parseFloat(prev.aProg) || 0) !== next.aProg) fillActualDates(next, prev._uid ? prev : null);   // WBS 표에서 고칠 때와 같은 실제 날짜 규칙
        // 선행 Task · 요구사항이 바뀌었으면 고유번호 연결을 지워 새 번호로 다시 잇게 함
        if (String(prev.pred || "").trim() !== String(next.pred || "").trim()) next.predUids = [];
        if (String(prev.reqId || "").trim() !== String(next.reqId || "").trim()) next.reqUid = "";
        if (prev._uid) ["pred", "reqId", "owner", "output"].forEach(k => { if (!(k in prev) && next[k] === "") delete next[k]; });   // 없던 칸을 빈 값으로 만들지 않음 (고친 행으로 보임)
        return next;
      });
      rebuilt.filter(x => x._newPhase).forEach(x => { delete x._newPhase; x.weight = WbsWeight.phaseDefault(rebuilt.filter(y => !y._newPhase), x); });
      if (this._scope === "ALL") return rebuilt;
      // 이 서브시스템의 행만 바꿔 끼움 (원래 자리)
      const at = all.findIndex(t => t.system === this._scope), kept = all.filter(t => t.system !== this._scope);
      kept.splice(at === -1 ? kept.length : at, 0, ...rebuilt);
      return kept;
    },
    // [레벨 · WBS 정리]: 반영했을 때의 번호 · 레벨 · 상위 일정 · 진척률을 이 창에서 미리 봄 (WBS 는 그대로)
    tidy() {
      const mine = t => this._scope === "ALL" || t.system === this._scope;
      const next = this._build(true);
      WBSEngine.sortAndAutoNumber(next, { preview: true });
      WbsWeight.linkPhases(this._scope !== "ALL" ? [this._scope] : null, next);
      WBSEngine.calculatePlanProgress(next, projectConfig.reportDate);
      WBSEngine.rollup(next);
      const keep = this._undoStack, byUid = new Map(this._rows.map(r => [r._uid, r]));
      keep.push(JSON.stringify(this._rows));
      if (keep.length > UNDO_MAX) keep.shift();
      let levels = 0, renum = 0;
      this._rows = next.filter(mine).map(t => {
        const r = byUid.get(t._uid) || Object.assign(this._makeRow(Object.assign({}, t, { isLeaf: false }), true), { _uid: t._uid });   // L1 이 없던 서브시스템은 L1 이 생김
        if (r.level !== t.level) { levels++; this._markDirty(r, "level", r.level, t.level); }
        const orig = this._origMap.get(r._uid);
        if (orig && orig.id !== t.id) renum++;
        r.id = t.id; r.level = t.level; r.pred = t.pred || "";
        if (r._isLeaf && r.aProg === "" && t.aProg) ["aProg", "aStart"].forEach(k => this._put(r, k, t[k]));   // 하위를 모두 지운 줄에 이어 쓴 실적을 보임
        r._calc = { pStart: t.pStart, pEnd: t.pEnd, aStart: t.aStart, aEnd: t.aEnd, aProg: t.aProg };   // 상위 Task 칸에 보일 값
        return r;
      });
      const top = list => { if (this._scope === "ALL" || !list.some(mine)) return null; const v = WBSEngine.sysProgress(this._scope, list); return { p: v.plan, a: v.actual }; };
      this._settled.add(this._shape());
      this._tidy = { levels, renum, before: top(wbsData), after: top(next) };
      this._changed();
    },
    apply() {
      const v = this._validateAll(), gone = this.removedCount();
      if (!this.isDirty()) return showToast(I18N.t("고친 내용이 없습니다."));
      if (this.needsTidy()) return showToast(I18N.t("⚠️ 순서 · 레벨이 바뀌었습니다. 먼저 [레벨 · WBS 정리]를 눌러 정리된 모습을 확인하세요."), "warning");
      const where = this._scope === "ALL" ? I18N.t("모든 서브시스템의 WBS 를 고칩니다.") : I18N.tf("[{s}] WBS 만 바뀌고 다른 서브시스템은 그대로입니다.", { s: this._scope });
      const what = I18N.tf("신규 {n}행 · 수정 {e}행 · 삭제 {d}행을 반영합니다.", { n: v.newCount, e: v.editCount, d: gone });
      const bad = v.errorCells ? "\n\n" + I18N.tf("⚠️ 확인할 칸이 {n}칸 있습니다. 읽을 수 없는 날짜 · 숫자는 지금 값을 그대로 둡니다.", { n: v.errorCells }) : "";
      const now = new Map(wbsData.map(t => [t._uid, t])), lost = wbsActualLost(this._rows.map(r => ({ t: now.get(r._uid), level: r.level, system: r.system })));
      WbsKeep.begin(this._rows.filter(r => r._paste).map(r => ({ prev: now.get(r._uid), paste: r._paste, leaf: r._isLeaf })));
      openConfirmDialog(`${what}\n${where}${bad}${lost.length ? "\n\n" + wbsLostText(lost) : ""}`, () => this._commitApply(WbsKeep.choice), { ok: "반영", extra: this._warnHtml() + WbsKeep.html() });
    },
    get _guessText() { return I18N.t("레벨 · ID 가 없어 바로 위 줄과 같은 레벨로 넣었습니다. 상위 Task 라면 레벨을 고치세요 — 그대로 두면 적힌 일자 · 가중치를 보통 Task 의 값으로 씁니다."); },
    // 반영하기 전에 알릴 것: 짐작한 레벨 · 붙인 가중치가 어떻게 쓰이나 · 이상해 보이는 Task 가중치
    _warnHtml() {
      const out = [], guess = this._rows.filter(r => r._lvGuess).length, w = this._rows.filter(r => r._w), up = w.filter(r => !r._isLeaf || r.level <= 2).length;
      if (guess) out.push(I18N.tf("⚠️ 레벨을 알 수 없는 줄 {n}줄:", { n: guess }) + " " + this._guessText);
      if (w.length) out.push(I18N.tf("붙인 「가중치」는 소요일수에 곱하는 Task 가중치(보통 1)입니다. 최하위 Task {n}줄에만 쓰고, 상위 {m}줄에 적힌 값은 쓰지 않습니다 (단계 가중치는 프로젝트 설정).", { n: w.length - up, m: up }));
      const next = this._build(true, WbsKeep.choice);
      WBSEngine.sortAndAutoNumber(next, { preview: true });
      const mine = new Set(this._rows.map(r => r._uid)), odd = [...WBSEngine.scoreIssues(next)].filter(([t]) => mine.has(t._uid));
      if (odd.length) out.push(I18N.tf("⚠️ 이상해 보이는 Task 가중치 {n}건 — 예: {name} {w} · {why}", { n: odd.length, name: odd[0][0].name, w: WBSEngine.scoreOf(odd[0][0]), why: WbsWeight.issueText(odd[0][1]) }));
      return out.length ? `<div class="keep-box">${out.map(x => `<div class="keep-head" data-i18n-skip>${escapeHtml(x)}</div>`).join("")}</div>` : "";
    },
    _commitApply(choice) {
      // 상위 레벨(서브시스템 · 단계)을 못 바꾸는 역할이면 서버가 저장을 거절하므로 미리 막음 (서버와 같은 규칙)
      if (!Permission.canEditUpper(1)) {
        const next = this._build(true, choice);
        WBSEngine.sortAndAutoNumber(next, { preview: true });
        if (ServerRules.upperChanged(next, wbsData, Permission.upperLevel(), false)) return wbsUpperBlocked(1);
      }
      const next = this._build(false, choice), scope = this._scope, n = this._rows.length, left = new Set(next.map(t => t._uid)), gone = wbsData.filter(t => !left.has(t._uid));
      wbsData.length = 0;
      next.forEach(t => wbsData.push(t));
      forgetWbsTasks(gone);                // 지운 Task 를 가리키던 연결 (번호를 다시 매기기 전에)
      Who.toIds();                         // 담당자 이름 → 멤버 ID
      WbsWeight.linkPhases(scope !== "ALL" ? [scope] : null);    // 붙인 L2 ↔ 표준 단계 (확실한 것만 — 나머지는 아래 매핑 창)
      rebuildAll();                        // 번호 · 계산 · 번호를 쓰는 다른 자료(산출물 · 회의 …) 따라감 · 화면 — WBS 표에서 고칠 때와 같은 길
      this.close();
      showToast((scope === "ALL" ? I18N.tf("✅ WBS {n}행을 반영했습니다. [저장]을 눌러야 저장됩니다.", { n }) : I18N.tf("✅ [{s}] WBS {n}행을 반영했습니다. 다른 서브시스템은 그대로입니다. [저장]을 눌러야 저장됩니다.", { s: scope, n })) + WbsKeep.note());
      WbsWeight.scoreNotice(scope !== "ALL" ? [scope] : null);
      WbsPhaseMap.check(scope !== "ALL" ? [scope] : null);
    },

    parseTsv: text => GridPaste._test.parseTsv(text),
    _test: { COLS, mapHeader, normDate, isValidDate, computeLeafFlags }
  };

  return Editor;
})();
window.WbsSheetEditor = WbsSheetEditor;

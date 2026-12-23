// =============================================================================
// 공통 엑셀 영역 복사·붙여넣기 그리드 엔진 (GridPaste)
// -----------------------------------------------------------------------------
//  - 100% 오프라인 클립보드 그리드 엔진
//  - 기능: 엑셀 범위 붙여넣기(Ctrl+V), 헤더·제목줄 자동 인식, 날짜·복수칩 변환,
//          빈 행 자동 추가, 키보드 화살표/Enter 이동, Ctrl+Z 1단계 실행 취소,
//          드래그 영역 선택 + Ctrl+C 부분 복사, 중복 ID 실시간 감지 및 붉은색 표시
// =============================================================================
var GridPaste = (function () {
  "use strict";

  const DATE_RE = /^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/;

  // RFC-4180 호환 탭/줄바꿈 파서 (셀 내부 줄바꿈 · 따옴표 처리)
  function parseTsv(text) {
    const rows = [[]];
    let cur = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"' && cur === "") {
        q = true;
      } else if (ch === "\t") {
        rows[rows.length - 1].push(cur); cur = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        rows[rows.length - 1].push(cur); cur = ""; rows.push([]);
      } else {
        cur += ch;
      }
    }
    rows[rows.length - 1].push(cur);
    while (rows.length && rows[rows.length - 1].every(c => c === "")) rows.pop();
    return rows;
  }

  // 첫 줄이 헤더인지 판별하고 열 인덱스 매핑 반환
  function headerMap(firstRow, cols) {
    const norm = s => String(s || "").replace(/[\s()[\]·/_\-]/g, "").toLowerCase();
    const idx = firstRow.map(h => {
      const n = norm(h);
      if (!n) return -1;
      return cols.findIndex(c => {
        if (c.skip) return false;
        const labels = [c.label].concat(c.aliases || []);
        return labels.some(lb => {
          const nl = norm(lb);
          return nl === n || (n.length >= 2 && (nl.startsWith(n) || n.startsWith(nl)));
        });
      });
    });
    const matched = idx.filter(i => i >= 0).length;
    const nonEmpty = firstRow.filter(x => String(x || "").trim() !== "").length;
    return matched >= Math.max(2, Math.ceil(nonEmpty / 2)) ? idx : null;
  }

  function parseVal(col, raw) {
    const v = String(raw === undefined || raw === null ? "" : raw).trim();
    if (col.type === "date") {
      if (!v) return "";
      const m = DATE_RE.exec(v);
      return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : v;
    }
    if (col.type === "targets") {
      if (!v || v === "-") return [];
      const allowed = (typeof PatchList !== "undefined" && PatchList.TARGETS) ? PatchList.TARGETS : ["BATCH", "UI", "데이터집계"];
      const tokens = v.split(/[,/·\s]+/).map(s => s.trim()).filter(Boolean);
      const out = [];
      tokens.forEach(tok => {
        const hit = allowed.find(a => a.toLowerCase() === tok.toLowerCase() || (tok === "배치" && a === "BATCH") || (tok === "집계" && a === "데이터집계"));
        if (hit && !out.includes(hit)) out.push(hit);
      });
      return out;
    }
    if (col.type === "num") {
      const n = parseFloat(v.replace(/[^0-9.-]/g, ""));
      return isNaN(n) ? 0 : n;
    }
    if (col.type === "enum" && Array.isArray(col.options) && col.options.length) {
      if (!v) return col.defaultVal !== undefined ? col.defaultVal : "";
      const vNorm = (col.options.includes("진행전") && (v === "대기" || v === "착수전")) ? "진행전" : v;
      const hit = col.options.find(o => o === vNorm || o.toLowerCase() === vNorm.toLowerCase());
      return hit !== undefined ? hit : v;
    }
    return v;
  }

  function toTsvCell(val) {
    const s = Array.isArray(val) ? val.join(", ") : String(val === undefined || val === null ? "" : val);
    return /[\t\r\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }


  let _uidSeq = 0;
  function makeUid() {
    _uidSeq = (_uidSeq + 1) % 100000;
    return "u_" + Date.now().toString(36) + "_" + _uidSeq.toString(36) + "_" + Math.random().toString(36).slice(2, 6);
  }

  function ensureUids(list) {
    if (!Array.isArray(list)) return list;
    // 있는 키를 먼저 지키고(겹치면 뒤의 것만 새 키), 키 없는 행은 서브시스템 · ID 로 정해진 값 (Migrate · WBSEngine 과 같은 규칙) — 이미 쓰였으면 임의 키
    const seen = new Set();
    list.forEach(item => {
      if (!item || typeof item !== "object" || !item._uid) return;
      if (seen.has(item._uid)) item._uid = makeUid();
      seen.add(item._uid);
    });
    list.forEach(item => {
      if (!item || typeof item !== "object" || item._uid) return;
      let u = (item.id !== undefined && item.id !== "" && typeof WBSEngine !== "undefined" && WBSEngine.stableUid) ? WBSEngine.stableUid(`row|${item.system || ""}|${item.id}`) : makeUid();
      if (seen.has(u)) u = makeUid();
      item._uid = u; seen.add(u);
    });
    return list;
  }

  function readCellText(td) {
    if (!td) return "";
    if (td.classList.contains("lt-c-del") || td.classList.contains("rec-act-td")) return null;
    // 패치대상 칩 열
    const chips = td.querySelectorAll(".patch-tgt-chip.is-on");
    if (td.querySelector(".patch-tgt-wrap")) {
      return [...chips].map(b => b.textContent.trim()).join(", ");
    }
    const ctrl = td.querySelector("input, select, textarea");
    if (ctrl) return ctrl.value || "";
    if (td.querySelector("button")) return null;
    return (td.textContent || "").trim();
  }

  const Engine = {
    _configs: {},
    _undo: null,
    _dirty: {},
    _ready: false,
    _sel: null,       // { tableId, r0, c0, r1, c1 }
    _dragging: false,
    _dragMoved: false,
    _suppressClick: false,

    init() {
      if (this._ready) return;
      this._ready = true;
      document.addEventListener("paste", e => this.onPaste(e));
      document.addEventListener("copy", e => this.onCopy(e));
      document.addEventListener("keydown", e => this.onKey(e), true);
      document.addEventListener("focusin", e => {
        const el = e.target;
        if (!el || (el.dataset && el.dataset.gpNew)) return;
        if (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") {
          if (this._findCfg(el)) el.dataset.gpPrevVal = String(el.value ?? "");
        }
      }, true);
      document.addEventListener("change", e => {
        this.onNewRowInput(e);
        const found = this._findCfg(e.target);
        if (found) {
          if (!(e.target && e.target.dataset && e.target.dataset.gpNew) && typeof this.onCellDirectEdit === "function") {
            this.onCellDirectEdit(e, found);
          }
          setTimeout(() => this.checkDuplicates(found.tbl.id), 0);
        }
      }, true);
      // 그리드 셀 내부 텍스트/항목이 드래그로 다른 칸으로 이동되는 브라우저 기본 동작 차단
      document.addEventListener("dragstart", e => {
        if (this._findCfg(e.target)) { e.preventDefault(); e.stopPropagation(); }
      }, true);
      document.addEventListener("drop", e => {
        if (this._findCfg(e.target)) { e.preventDefault(); e.stopPropagation(); }
      }, true);
      // 엑셀 스타일 마우스 드래그 영역 선택 + 우클릭 복사 메뉴
      document.addEventListener("mousedown", e => this.onMouseDown(e), true);
      document.addEventListener("mousemove", e => this.onMouseMove(e));
      document.addEventListener("mouseup", () => this.onMouseUp());
      document.addEventListener("contextmenu", e => this.onContextMenu(e));
      // 여러 줄 입력 가능 항목은 1줄이든 여러 줄이든 더블클릭 시 우측 상세 패널로 바로 열기
      document.addEventListener("dblclick", e => {
        const td = e.target && e.target.closest ? e.target.closest("td") : null;
        const found = td ? this._findCfg(td) : null;
        if (!found) return;
        const mlCols = {
          reqTable: ["name", "detail"],
          vocTable: ["title", "detail", "action"],
          defectTable: ["title", "detail", "action"],
          patchTable: ["title", "detail"],
          depTable: ["title", "detail"]
        };
        const kindMap = { reqTable: "req", vocTable: "voc", defectTable: "defect", patchTable: "patch", depTable: "dep" };
        const allowedKeys = mlCols[found.tbl.id];
        const col = found.cfg && found.cfg.cols ? found.cfg.cols[td.cellIndex] : null;
        if (!allowedKeys || !col || !allowedKeys.includes(col.key)) return;
        const tr = td.closest("tr");
        if (!tr || tr.classList.contains("gp-new-row")) return;
        const recIdxAttr = tr.getAttribute("data-rec-idx");
        const recIdx = recIdxAttr !== null ? parseInt(recIdxAttr, 10) : -1;
        if (recIdx < 0 || typeof RecordPanel === "undefined") return;
        e.preventDefault();
        e.stopPropagation();
        const openFn = RecordPanel.openAndFocus ? RecordPanel.openAndFocus.bind(RecordPanel) : RecordPanel.open.bind(RecordPanel);
        openFn(kindMap[found.tbl.id], recIdx, col.key);
      });
      document.addEventListener("click", e => {
        if (this._suppressClick) {
          this._suppressClick = false;
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);
    },

    _dirtyBucket(tableId) {
      if (!this._dirty[tableId]) this._dirty[tableId] = { rows: new Map(), filterOnly: false };
      return this._dirty[tableId];
    },

    _snapshotDirty(tableId) {
      const b = this._dirty[tableId];
      if (!b) return null;
      return {
        filterOnly: b.filterOnly,
        entries: [...b.rows.entries()].map(([k, v]) => [k, { kind: v.kind, fields: Object.assign({}, v.fields) }])
      };
    },

    _restoreDirty(tableId, snap) {
      if (!snap) { delete this._dirty[tableId]; return; }
      const m = new Map();
      (snap.entries || []).forEach(([k, v]) => m.set(k, v));
      this._dirty[tableId] = { rows: m, filterOnly: !!snap.filterOnly };
    },

    register(tableId, cfg) {
      this._configs[tableId] = cfg;
      this.init();
    },

    _findCfg(el) {
      const tbl = el && el.closest ? el.closest("table[id]") : null;
      if (!tbl) return null;
      const cfg = this._configs[tbl.id];
      return cfg ? { tbl, cfg } : null;
    },

    _rowPos(tbl, el) {
      const tbody = tbl.tBodies && tbl.tBodies[0];
      if (!tbody) return { r: -1, c: -1 };
      const tr = el.closest("tr");
      const td = el.closest("td");
      const vi = VList.indexOfTr(tbody, tr);   // 보이는 부분만 그리는 목록: 줄 번호 = 보이는 순서의 항목 번호
      if (vi !== -1) return { r: vi, c: td ? td.cellIndex : -1 };
      const rows = [...tbody.rows];
      return { r: rows.indexOf(tr), c: td ? td.cellIndex : -1 };
    },

    onPaste(e) {
      const el = e.target;
      const found = this._findCfg(el);
      if (!found) return;
      const text = (e.clipboardData || window.clipboardData || { getData: () => "" }).getData("text/plain") || "";
      const trimmed = text.replace(/[\r\n]+$/, "");
      // 단일 셀 일반 텍스트는 브라우저 기본 붙여넣기 유지
      if (!/[\t\n\r]/.test(trimmed)) return;
      const { tbl, cfg } = found;
      // 허용 칸만 고치는 역할(멤버의 요구사항 · 외부 의존)은 여러 칸 붙여넣기를 쓰지 않음 (상태 칸은 한 칸씩)
      const lockDef = Object.values(LISTS).find(d => d.table === tbl.id), lockKey = lockDef && lockDef.data;   // 목록 정의 표의 자료
      if (lockKey && Permission.fieldOnly(lockKey)) { e.preventDefault(); showToast(I18N.t("⛔ 이 목록은 상태 · 실적 칸만 고칠 수 있습니다 (추가 · 삭제는 PL · PM)."), "warning"); return; }
      const isNewRow = !!(el.dataset && el.dataset.gpNew);
      if (isNewRow) {
        e.preventDefault();
        const tb = tbl.tBodies && tbl.tBodies[0];
        const idxCnt = tb ? tb.querySelectorAll("tr[data-rec-idx]").length : 0;
        const vRows = tb && VList._lists[tb.id] && VList._lists[tb.id].on ? VList.rowsOf(tb) : null;   // 보이는 부분만 그리는 목록: 그려진 줄 수가 아니라 전체
        const startR = cfg.getVisibleItems ? cfg.getVisibleItems().length : (vRows ? vRows.length : (idxCnt || cfg.getList().length));
        this.applyPaste(tbl.id, startR, 0, parseTsv(text));
        return;
      }
      const pos = this._rowPos(tbl, el);
      if (pos.r < 0) return;
      e.preventDefault();
      this.applyPaste(tbl.id, pos.r, pos.c, parseTsv(text));
    },

    _nextUniqueId(cfg, item, usedSet) {
      let cand = "";
      if (cfg.nextId) {
        try { cand = String(cfg.nextId(item, usedSet) || "").trim(); } catch (e) {}
      }
      if (!cand || usedSet.has(cand)) {
        const base = String((item && item.id) || "ITEM").replace(/-\d+$/, "");
        let n = 1;
        do {
          cand = `${base}-${String(n).padStart(2, "0")}`;
          n++;
        } while (usedSet.has(cand) && n < 9999);
      }
      usedSet.add(cand);
      return cand;
    },

    _openDupModal(dupIds, totalRows, onChoice) {
      if (typeof document === "undefined") { onChoice("upsert"); return; }
      const old = document.getElementById("gpDupChoiceModal");
      if (old) old.remove();
      const esc = v => String(v || "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
      const preview = dupIds.slice(0, 6).map(esc).join(", ") + (dupIds.length > 6 ? ` 외 ${dupIds.length - 6}건` : "");
      const modal = document.createElement("div");
      modal.id = "gpDupChoiceModal";
      modal.className = "gp-dup-backdrop";
      modal.innerHTML = `
        <div class="gp-dup-dialog" role="dialog" aria-modal="true" aria-label="중복 ID 처리 방식 선택">
          <div class="gp-dup-head">
            <span>⚠️ 중복 ID ${dupIds.length}건이 감지되었습니다</span>
            <button type="button" class="gp-dup-x" data-gp-choice="cancel" aria-label="닫기">×</button>
          </div>
          <div class="gp-dup-body">
            <p class="gp-dup-lead">붙여넣으려는 ${totalRows}행 중 이미 등록된 ID가 포함되어 있습니다.</p>
            <div class="gp-dup-list">${preview}</div>
            <div class="gp-dup-opts">
              <button type="button" class="gp-dup-opt is-primary" data-gp-choice="upsert">
                <div class="gp-dup-opt-title">1. 기존 ID 덮어쓰기 · 신규만 추가 <span class="gp-dup-rec">추천</span></div>
                <div class="gp-dup-opt-desc">같은 ID가 이미 있으면 기존 항목의 내용을 엑셀 값으로 갱신(내부 고유키·이력 유지)하고, 없는 ID만 새 행으로 추가합니다.</div>
              </button>
              <button type="button" class="gp-dup-opt" data-gp-choice="append-renumber">
                <div class="gp-dup-opt-title">2. 새 행으로 추가 (ID 자동 채번)</div>
                <div class="gp-dup-opt-desc">기존 항목은 그대로 두고, 겹치는 ID는 새 번호로 자동 채번해 새 행으로 추가합니다.</div>
              </button>
              <button type="button" class="gp-dup-opt is-cancel" data-gp-choice="cancel">
                <div class="gp-dup-opt-title">3. 취소</div>
                <div class="gp-dup-opt-desc">붙여넣기를 중단하고 현재 표 상태를 그대로 유지합니다.</div>
              </button>
            </div>
            <p class="gp-dup-foot">※ 어떤 방식을 선택해도 반영 직후 <b>Ctrl+Z</b>로 한 번에 되돌릴 수 있습니다.</p>
          </div>
        </div>
      `;
      const finish = choice => {
        modal.remove();
        document.removeEventListener("keydown", onEsc, true);
        onChoice(choice);
      };
      const onEsc = ev => { if (ev.key === "Escape") { ev.preventDefault(); finish("cancel"); } };
      modal.addEventListener("click", ev => {
        if (ev.target === modal) { finish("cancel"); return; }
        const btn = ev.target.closest("[data-gp-choice]");
        if (btn) finish(btn.getAttribute("data-gp-choice"));
      });
      document.addEventListener("keydown", onEsc, true);
      document.body.appendChild(modal);
    },

    applyPaste(tableId, startDomRow, startColIdx, matrix, mode) {
      const cfg = this._configs[tableId];
      if (!cfg || !matrix || !matrix.length) return { rows: 0, cells: 0, added: 0, updated: 0, renumbered: 0, dupIds: [] };

      const cols = cfg.cols;
      let colMap = null, lines = matrix.slice();
      const hm0 = headerMap(lines[0] || [], cols);
      if (hm0) {
        colMap = hm0;
        lines = lines.slice(1);
      } else if (lines.length >= 2) {
        const nonEmpty0 = (lines[0] || []).filter(x => String(x || "").trim() !== "").length;
        const hm1 = nonEmpty0 <= 1 ? headerMap(lines[1] || [], cols) : null;
        if (hm1) {
          colMap = hm1;
          lines = lines.slice(2);
        }
      }
      lines = lines.filter(r => r.some(c => String(c || "").trim() !== ""));
      if (!lines.length) return { rows: 0, cells: 0, added: 0, updated: 0, renumbered: 0, dupIds: [] };

      const listBefore = ensureUids(cfg.getList());
      let domRows = null;
      if (cfg.getVisibleItems) {
        domRows = cfg.getVisibleItems();
      } else if (typeof document !== "undefined" && VList.rowsOf(document.getElementById(tableId) && document.getElementById(tableId).tBodies[0]) && VList._lists[document.getElementById(tableId).tBodies[0].id].on) {
        domRows = VList.rowsOf(document.getElementById(tableId).tBodies[0]);   // 보이는 부분만 그리는 목록: 화면에 없는 행까지 보이는 순서대로
      } else if (typeof document !== "undefined") {
        const tblEl = document.getElementById(tableId);
        const tb = tblEl && tblEl.tBodies && tblEl.tBodies[0];
        if (tb) {
          const idxTrs = [...tb.querySelectorAll("tr[data-rec-idx]")];
          if (idxTrs.length) domRows = idxTrs.map(tr => listBefore[Number(tr.dataset.recIdx)]).filter(Boolean);
        }
      }
      if (!domRows) domRows = listBefore;

      // 붙여넣는 데이터에 ID 열이 포함되어 기존 목록과 충돌하는지 사전 검사
      const idColIdx = cols.findIndex(c => c.key === "id" && !c.skip);
      const pastedIdPos = idColIdx >= 0 ? (colMap ? colMap.indexOf(idColIdx) : (startColIdx <= idColIdx ? idColIdx - startColIdx : -1)) : -1;
      if (!mode && pastedIdPos >= 0) {
        const existingById = new Map();
        listBefore.forEach(it => {
          const k = String((it && it.id) || "").trim();
          if (k && !existingById.has(k)) existingById.set(k, it);
        });
        const dupIds = [];
        lines.forEach((line, i) => {
          const pid = String(line[pastedIdPos] || "").trim();
          if (!pid) return;
          const hit = existingById.get(pid);
          const samePosItem = domRows[startDomRow + i];
          // 맨 아래 새 줄 붙여넣기거나, 다른 기존 행과 ID가 겹치는 경우 중복으로 감지
          if (hit && hit !== samePosItem && !dupIds.includes(pid)) dupIds.push(pid);
        });
        if (dupIds.length > 0 && typeof document !== "undefined") {
          this._openDupModal(dupIds, lines.length, choice => {
            if (choice === "cancel") return;
            this.applyPaste(tableId, startDomRow, startColIdx, matrix, choice);
          });
          return { pending: true, dupIds };
        }
      }

      // 실행 취소용 스냅샷 저장
      this._undo = {
        tableId,
        snapshot: JSON.parse(JSON.stringify(listBefore)),
        dirty: this._snapshotDirty(tableId)
      };

      const existingById = new Map();
      const usedIds = new Set();
      listBefore.forEach(it => {
        const k = String((it && it.id) || "").trim();
        if (k) {
          usedIds.add(k);
          if (!existingById.has(k)) existingById.set(k, it);
        }
      });

      let cells = 0, added = 0, updated = 0, renumbered = 0;

      const bucket = this._dirtyBucket(tableId);
      const normCmp = v => Array.isArray(v) ? v.join(", ") : String(v === undefined || v === null ? "" : v);

      lines.forEach((line, i) => {
        const rawId = pastedIdPos >= 0 ? String(line[pastedIdPos] || "").trim() : "";
        let targetItem = null;
        let forceNewId = false;
        let isNewRowItem = false;

        if (mode === "upsert") {
          if (rawId && existingById.has(rawId)) {
            targetItem = existingById.get(rawId);
            updated++;
          } else {
            targetItem = cfg.newRow();
            if (!targetItem._uid) targetItem._uid = makeUid();
            added++;
            isNewRowItem = true;
          }
        } else if (mode === "append-renumber") {
          targetItem = cfg.newRow();
          if (!targetItem._uid) targetItem._uid = makeUid();
          added++;
          isNewRowItem = true;
          if (rawId && usedIds.has(rawId)) forceNewId = true;
        } else {
          targetItem = domRows[startDomRow + i];
          if (!targetItem) {
            targetItem = cfg.newRow();
            if (!targetItem._uid) targetItem._uid = makeUid();
            added++;
            isNewRowItem = true;
          }
        }

        const tblEl = typeof document !== "undefined" ? document.getElementById(tableId) : null;
        const hideDetail = !colMap && !!(tblEl && tblEl.classList.contains("detail-collapsed"));
        const visIdx = hideDetail ? cols.map((_, idx) => idx).filter(idx => cols[idx] && cols[idx].key !== "detail") : null;
        const visStart = visIdx ? visIdx.indexOf(startColIdx) : -1;
        const changedFields = {};
        line.forEach((raw, j) => {
          const ci = colMap ? colMap[j] : ((visIdx && visStart >= 0) ? visIdx[visStart + j] : (startColIdx + j));
          const col = cols[ci];
          if (ci === undefined || ci < 0 || !col || col.skip) return;
          if (col.key === "id" && forceNewId) return;
          const prevStr = normCmp(cfg.getCell ? cfg.getCell(targetItem, col.key) : targetItem[col.key]);
          const val = parseVal(col, raw);
          const nextStr = normCmp(val);
          if (cfg.setCell) cfg.setCell(targetItem, col.key, val);
          else targetItem[col.key] = val;
          if (!isNewRowItem && prevStr !== nextStr) {
            changedFields[col.key] = { oldVal: prevStr, newVal: nextStr };
          }
          cells++;
        });

        if (forceNewId) {
          targetItem.id = this._nextUniqueId(cfg, targetItem, usedIds);
          renumbered++;
        } else if (targetItem.id) {
          usedIds.add(String(targetItem.id).trim());
          if (!existingById.has(String(targetItem.id).trim())) existingById.set(String(targetItem.id).trim(), targetItem);
        }
        if (cfg.afterRow) cfg.afterRow(targetItem);

        // 저장 전 NEW / EDIT 변경 추적 기록
        if (targetItem && targetItem._uid) {
          const prevEntry = bucket.rows.get(targetItem._uid);
          if (isNewRowItem || (prevEntry && prevEntry.kind === "new")) {
            bucket.rows.set(targetItem._uid, { kind: "new", fields: {} });
          } else if (Object.keys(changedFields).length > 0) {
            const merged = Object.assign({}, prevEntry ? prevEntry.fields : {}, changedFields);
            bucket.rows.set(targetItem._uid, { kind: "edit", fields: merged });
          }
        }
      });

      ensureUids(cfg.getList());
      if (typeof persistChanges === "function") persistChanges();
      if (cfg.onDone) cfg.onDone();
      const dup = this.checkDuplicates(tableId);
      if (typeof showToast === "function") {
        if (mode === "upsert") {
          showToast(`📋 기존 ${updated}건 덮어쓰기 · 신규 ${added}건 추가 완료. Ctrl+Z로 되돌릴 수 있습니다.`);
        } else if (mode === "append-renumber") {
          showToast(`📋 신규 ${added}건 추가 완료 (중복 ID ${renumbered}건 자동 채번). Ctrl+Z로 되돌릴 수 있습니다.`);
        } else if (dup.dupIds.length > 0) {
          showToast(`⚠️ ${lines.length}행을 붙여넣었지만 중복 ID ${dup.dupIds.length}종이 붉은색으로 표시되었습니다. 정리하거나 Ctrl+Z로 되돌리세요.`, "warning");
        } else {
          showToast(`📋 ${lines.length}행 · ${cells}칸을 붙여 넣었습니다${added ? ` (신규 ${added}행 추가)` : ""}. Ctrl+Z로 되돌릴 수 있습니다.`);
        }
      }
      return { rows: lines.length, cells, added, updated, renumbered, dupIds: dup.dupIds };
    },

    undo() {
      if (!this._undo) return;
      const { tableId, snapshot, dirty } = this._undo;
      const cfg = this._configs[tableId];
      this._undo = null;
      if (!cfg || !cfg.restoreList) return;
      cfg.restoreList(snapshot);
      this._restoreDirty(tableId, dirty);
      if (typeof persistChanges === "function") persistChanges();
      if (cfg.onDone) cfg.onDone();
      this.checkDuplicates(tableId);
      if (typeof showToast === "function") showToast("↩️ 방금 붙여넣은 내용을 되돌렸습니다.");
    },

    makeUid,
    ensureUids,
    _h: { parseTsv, headerMap, parseVal, toTsvCell, makeUid, ensureUids, readCellText },
    _test: { parseTsv, headerMap, parseVal }
  };

  return Engine;
})();
window.GridPaste = GridPaste;

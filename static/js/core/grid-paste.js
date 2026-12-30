// =============================================================================
// 공통 엑셀 영역 복사·붙여넣기 그리드 엔진 (GridPaste)
// -----------------------------------------------------------------------------
//  - 100% 오프라인 클립보드 그리드 엔진
//  - 기능: 엑셀 범위 붙여넣기(Ctrl+V), 헤더·제목줄 자동 인식, 날짜·복수칩 변환,
//          빈 행 자동 추가, 중복 ID 실시간 감지 및 붉은색 표시
//  - 고르기 · 복사 · 메뉴 · 단축키는 공통 모듈 grid-select.js, 행 넣기 · 삭제 · 채우기 · 실행 취소는 grid-paste-rows.js
// =============================================================================
var GridPaste = (function () {
  "use strict";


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
    if (col.type === "date") return ExcelSync.readDate(v);   // 읽을 수 없으면 undefined — 그 칸은 그대로
    if (col.type === "targets") {
      if (!v || v === "-") return [];
      const allowed = (PatchList.TARGETS) ? PatchList.TARGETS : ["BATCH", "UI", "데이터집계"];
      const tokens = v.split(/[,/·\s]+/).map(s => s.trim()).filter(Boolean);
      const out = [];
      tokens.forEach(tok => {
        const hit = allowed.find(a => a.toLowerCase() === tok.toLowerCase() || (tok === "배치" && a === "BATCH") || (tok === "집계" && a === "데이터집계"));
        if (hit && !out.includes(hit)) out.push(hit);
      });
      return out;
    }
    if (col.type === "num") { const n = ExcelSync.readNum(v); return n === "" ? 0 : n; }   // 읽을 수 없으면 undefined — 날짜와 같이 그 칸은 그대로
    if (col.type === "enum" && Array.isArray(col.options) && col.options.length) {
      if (!v) return col.defaultVal !== undefined ? col.defaultVal : "";
      const vNorm = (col.options.includes("진행전") && (Metrics.isReady(v) || v === "착수전")) ? "진행전" : v;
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
      let u = (item.id !== undefined && item.id !== "" && WBSEngine.stableUid) ? WBSEngine.stableUid(`row|${item.system || ""}|${item.id}`) : makeUid();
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
    _dirty: {},
    _ready: false,

    init() {
      if (this._ready) return;
      this._ready = true;
      document.addEventListener("paste", e => this.onPaste(e));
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
        if (recIdx < 0) return;
        e.preventDefault();
        e.stopPropagation();
        const openFn = RecordPanel.openAndFocus ? RecordPanel.openAndFocus.bind(RecordPanel) : RecordPanel.open.bind(RecordPanel);
        openFn(kindMap[found.tbl.id], recIdx, col.key);
      });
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

    register(tableId, cfg) {
      this._configs[tableId] = cfg;
      this.init();
      this._onReady(() => GridSelect.register(tableId, this._grid(tableId)));
    },
    // 목록 화면 파일이 grid-select.js 보다 먼저 읽혀도 되게 화면을 다 읽은 뒤에
    _onReady(fn) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn, { once: true }); else fn(); },

    // Alt+Enter: 지금 칸의 오른쪽 상세 패널 (여러 줄 입력칸) 열기 — 나머지 키는 GridSelect
    onKey(e) {
      const el = e.target;
      if (!e.altKey || e.key !== "Enter" || el.tagName !== "INPUT" || e.isComposing) return;
      const found = this._findCfg(el), tr = found && el.closest("tr[data-rec-idx]"), kind = found && Object.keys(LISTS).find(k => LISTS[k].table === found.tbl.id);
      if (!tr || !RecordPanel.SCHEMAS[kind]) return;
      const col = found.cfg.cols[el.closest("td").cellIndex];
      e.preventDefault();
      e.stopPropagation();
      RecordPanel.openAndFocus(kind, Number(tr.dataset.recIdx), col ? col.key : null);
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
      const el = e.target, picked = GridSelect.sel(), pg = picked && this._configs[picked.g.id] ? picked : null;
      const found = this._findCfg(el) || (pg && !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ? { tbl: document.getElementById(pg.g.id), cfg: this._configs[pg.g.id] } : null);
      if (!found) return;
      const text = (e.clipboardData || window.clipboardData || { getData: () => "" }).getData("text/plain") || "";
      const trimmed = text.replace(/[\r\n]+$/, "");
      const { tbl, cfg } = found, inCell = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
      if (!/[\t\n\r]/.test(trimmed)) {   // 값 하나: 고르고 있는 여러 칸에 모두, 아니면 브라우저의 보통 붙여넣기
        if (!inCell && trimmed && GridSelect.pasteOne(tbl.id, [[trimmed]])) e.preventDefault();
        return;
      }
      // 허용 칸만 고치는 역할(멤버의 요구사항 · 외부 의존)은 여러 칸 붙여넣기를 쓰지 않음 (상태 칸은 한 칸씩)
      if (this._fieldOnly(tbl.id)) { e.preventDefault(); showToast(I18N.t("⛔ 이 목록은 상태 · 실적 칸만 고칠 수 있습니다 (추가 · 삭제는 PL · PM)."), "warning"); return; }
      const isNewRow = !!(el.dataset && el.dataset.gpNew);
      if (isNewRow) {
        e.preventDefault();
        const tb = tbl.tBodies && tbl.tBodies[0];
        const idxCnt = tb ? tb.querySelectorAll("tr[data-rec-idx]").length : 0;
        const vRows = tb && VList._lists[tb.id] && VList._lists[tb.id].on ? VList.rowsOf(tb) : null;   // 보이는 부분만 그리는 목록: 그려진 줄 수가 아니라 전체
        const startR = cfg.getVisibleItems ? cfg.getVisibleItems().length : (vRows ? vRows.length : (idxCnt || cfg.getList().length));
        if (cfg.paste) cfg.paste(parseTsv(text), { r: startR, c: 0 }); else this.applyPaste(tbl.id, startR, 0, parseTsv(text));
        return;
      }
      const at = GridSelect._pos(el), pos = !inCell && pg ? { r: pg.r0, c: pg.rows ? 0 : pg.c0 } : at ? { r: at.i, c: at.c } : this._rowPos(tbl, el);
      if (pos.r < 0) return;
      e.preventDefault();
      if (cfg.paste) return cfg.paste(parseTsv(text), pos);   // 줄 · 칸을 스스로 맞추는 표 (투입 인력)
      this.applyPaste(tbl.id, pos.r, pos.c, parseTsv(text));
    },

    _nextUniqueId(cfg, item, usedSet) {
      let cand = "";
      if (cfg.nextId) {
        try { cand = String(cfg.nextId(item, usedSet) || "").trim(); } catch (e) { console.warn("[grid-paste]", e); }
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
      const old = document.getElementById("gpDupChoiceModal");
      if (old) old.remove();
      const esc = escapeHtml;
      const preview = dupIds.slice(0, 6).map(esc).join(", ") + (dupIds.length > 6 ? ` 외 ${dupIds.length - 6}건` : "");
      const modal = document.createElement("div");
      modal.id = "gpDupChoiceModal";
      modal.className = "gp-dup-backdrop";
      modal.innerHTML = `
        <div class="gp-dup-dialog" role="dialog" aria-modal="true" aria-label="중복 ID 처리 방식 선택">
          <div class="gp-dup-head">
            <span>⚠️ 중복 ID ${dupIds.length}건이 감지되었습니다</span>
            <button type="button" class="btn btn-sm btn-ico" data-btn="close" data-gp-choice="cancel" title="닫기" aria-label="닫기">✕</button>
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

    // 붙여넣은 표에서 머리글 줄을 찾아 열을 맞춤 (첫 줄, 또는 제목 한 칸 뒤의 둘째 줄) → { colMap, lines }
    //  keepBlank: 빈 줄도 한 줄로 셈 (줄마다 뜻이 정해진 표 — 투입 인력의 빈 실적 줄을 빼면 아래 줄이 밀림)
    _readPasted(matrix, cols, keepBlank) {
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
      if (!keepBlank) lines = lines.filter(r => r.some(c => String(c || "").trim() !== ""));
      return { colMap, lines };
    },

    // 화면에 보이는 순서의 행 (필터 · 보이는 부분만 그리는 목록 포함)
    _visibleItems(tableId, cfg, list) {
      if (cfg.getVisibleItems) return cfg.getVisibleItems() || list;
      const tbl = document.getElementById(tableId), tb = tbl && tbl.tBodies && tbl.tBodies[0];
      const items = VList.rowsOf(tb);
      if (items && VList._lists[tb.id].on) return items;   // 보이는 부분만 그리는 목록: 화면에 없는 행까지 보이는 순서대로
      const trs = tb ? [...tb.querySelectorAll("tr[data-rec-idx]")] : [];
      return trs.length ? trs.map(tr => list[Number(tr.dataset.recIdx)]).filter(Boolean) : list;
    },

    // 붙여넣는 ID 가 다른 기존 행의 ID 와 겹치는 것 (맨 아래 새 줄에 붙이거나, 다른 행과 겹칠 때)
    _clashingIds(lines, idPos, byId, itemAt) {
      const dupIds = [];
      lines.forEach((line, i) => {
        const pid = String(line[idPos] || "").trim();
        const hit = pid && byId.get(pid);
        if (hit && hit !== itemAt(i) && !dupIds.includes(pid)) dupIds.push(pid);
      });
      return dupIds;
    },

    // 한 줄의 값을 행에 씀 → { cells: 쓴 칸 수, changed: { 칸: { oldVal, newVal } } }
    _writeCells(cfg, item, line, colAt, keepId) {
      const norm = v => Array.isArray(v) ? v.join(", ") : String(v === undefined || v === null ? "" : v);
      const changed = {};
      let cells = 0;
      line.forEach((raw, j) => {
        const col = cfg.cols[colAt(j)];
        if (!col || col.skip || (col.key === "id" && keepId) || col.key === cfg.rowKey) return;   // 행 열쇠(멤버 ID)는 붙여넣기로 바꾸지 않음
        const oldVal = norm(cfg.getCell ? cfg.getCell(item, col.key) : item[col.key]), val = parseVal(col, raw), newVal = norm(val);
        if (val === undefined) return;
        if (cfg.setCell) cfg.setCell(item, col.key, val);
        else item[col.key] = val;
        if (oldVal !== newVal) changed[col.key] = { oldVal, newVal };
        cells++;
      });
      return { cells, changed };
    },

    // 저장 전 NEW / EDIT 표시 기록
    _markPasted(bucket, item, isNew, changed) {
      if (!item._uid) return;
      const prev = bucket.rows.get(item._uid);
      if (isNew || (prev && prev.kind === "new")) bucket.rows.set(item._uid, { kind: "new", fields: {} });
      else if (Object.keys(changed).length) bucket.rows.set(item._uid, { kind: "edit", fields: Object.assign({}, prev ? prev.fields : {}, changed) });
    },

    //  행 열쇠가 있는 표(멤버 — rowKey): 열쇠 열이 있으면 늘 같은 열쇠끼리 (누른 자리의 다른 사람을 덮지 않음), 새 열쇠는 cfg.newKeyError 로 확인
    // mode: "upsert" 같은 ID 는 덮어쓰기 · "append-renumber" 모두 새 행(겹치는 ID 는 새 번호) · 없음 = 누른 자리부터
    applyPaste(tableId, startDomRow, startColIdx, matrix, mode) {
      const none = { rows: 0, cells: 0, added: 0, updated: 0, renumbered: 0, dupIds: [] };
      const cfg = this._configs[tableId];
      if (!cfg || !matrix || !matrix.length) return none;
      const cols = cfg.cols, { colMap, lines } = this._readPasted(matrix, cols, cfg.keepBlankLines);
      if (!lines.length) return none;

      const listBefore = ensureUids(cfg.getList());
      const domRows = this._visibleItems(tableId, cfg, listBefore);
      const byId = new Map(), usedIds = new Set(), keyName = cfg.rowKey || "id";
      const norm = v => { const s = String(v || "").trim(); return cfg.rowKey ? s.toLowerCase() : s; }, idOf = it => norm(it && it[keyName]);
      const remember = it => { const k = idOf(it); if (!k) return; usedIds.add(k); if (!byId.has(k)) byId.set(k, it); };
      listBefore.forEach(remember);

      // 붙여넣는 자료에 ID 열이 있으면 기존 목록과 겹치는지 먼저 묻기
      const idColIdx = cols.findIndex(c => c.key === keyName && !c.skip);
      const idPos = idColIdx < 0 ? -1 : colMap ? colMap.indexOf(idColIdx) : startColIdx <= idColIdx ? idColIdx - startColIdx : -1;
      if (cfg.rowKey && idPos >= 0) mode = "upsert";
      if (!mode && idPos >= 0) {
        const dupIds = this._clashingIds(lines, idPos, byId, i => domRows[startDomRow + i]);
        if (dupIds.length > 0) {
          this._openDupModal(dupIds, lines.length, choice => {
            if (choice === "cancel") return;
            this.applyPaste(tableId, startDomRow, startColIdx, matrix, choice);
          });
          return { pending: true, dupIds };
        }
      }

      // 붙여넣은 j 번째 칸 → 열 번호 (상세 열을 접어 둔 표는 보이는 열만 셈)
      const tblEl = document.getElementById(tableId);
      const visIdx = !colMap && tblEl && tblEl.classList.contains("detail-collapsed") ? cols.map((_, i) => i).filter(i => cols[i] && cols[i].key !== "detail") : null;
      const visStart = visIdx ? visIdx.indexOf(startColIdx) : -1;
      const colAt = j => colMap ? colMap[j] : visStart >= 0 ? visIdx[visStart + j] : startColIdx + j;

      const undo = this._begin(tableId), bucket = this._dirtyBucket(tableId);
      const refused = [];
      let cells = 0, added = 0, updated = 0, renumbered = 0, no = 0;
      lines.forEach((line, i) => {
        const rawId = idPos >= 0 ? String(line[idPos] || "").trim() : "";
        let item = mode === "upsert" ? (rawId && byId.get(norm(rawId))) : mode === "append-renumber" ? null : domRows[startDomRow + i];
        const isNew = !item;
        if (item && !this._canEdit(tableId, item)) { no++; return; }   // 표 · 채우기와 같은 행 규칙 (담당 밖 · 남이 등록한 행)
        const bad = isNew && cfg.rowKey ? cfg.newKeyError(rawId) : "";
        if (bad) { refused.push(bad); return; }
        if (isNew) {
          item = cfg.newRow(cfg.rowKey ? { [cfg.rowKey]: rawId } : undefined);
          if (!item._uid) item._uid = makeUid();
          added++;
        } else if (mode === "upsert") updated++;

        const renumber = mode === "append-renumber" && !!rawId && usedIds.has(rawId);
        const w = this._writeCells(cfg, item, line, colAt, renumber);
        if (!this._canEdit(tableId, item)) {   // 고칠 수 없는 곳으로 옮기거나 그곳에 새로 넣은 줄은 되돌림
          const list = cfg.getList(), was = undo.rows.find(r => r._uid === item._uid);
          if (isNew) { list.splice(list.indexOf(item), 1); added--; } else Object.keys(item).forEach(k => { if (k in was) item[k] = was[k]; else delete item[k]; });
          no++; return;
        }
        cells += w.cells;
        if (renumber) { item.id = this._nextUniqueId(cfg, item, usedIds); renumbered++; }
        else remember(item);
        if (cfg.afterRow) cfg.afterRow(item);
        this._markPasted(bucket, item, isNew, w.changed);
      });

      ensureUids(cfg.getList());
      this._end(undo);
      persistChanges();
      if (cfg.onDone) cfg.onDone();
      const dup = this.checkDuplicates(tableId);
      if (mode === "upsert") {
        showToast(`📋 기존 ${updated}건 덮어쓰기 · 신규 ${added}건 추가 완료. Ctrl+Z로 되돌릴 수 있습니다.`);
      } else if (mode === "append-renumber") {
        showToast(`📋 신규 ${added}건 추가 완료 (중복 ID ${renumbered}건 자동 채번). Ctrl+Z로 되돌릴 수 있습니다.`);
      } else if (dup.dupIds.length > 0) {
        showToast(`⚠️ ${lines.length}행을 붙여넣었지만 중복 ID ${dup.dupIds.length}종이 붉은색으로 표시되었습니다. 정리하거나 Ctrl+Z로 되돌리세요.`, "warning");
      } else {
        showToast(`📋 ${lines.length}행 · ${cells}칸을 붙여 넣었습니다${added ? ` (신규 ${added}행 추가)` : ""}. Ctrl+Z로 되돌릴 수 있습니다.`);
      }
      this._skipped(no);
      const notes = [...new Set(refused)].concat(cfg.notes ? cfg.notes() : []);
      if (notes.length) showToast(I18N.tf("⚠️ 붙여넣지 못한 것 {n}가지: {list}", { n: notes.length, list: notes.slice(0, 5).map(x => x.replace(/^⚠️ /, "")).join(" · ") }), "warning");
      return { rows: lines.length, cells, added, updated, renumbered, dupIds: dup.dupIds, refused: refused.length };
    },

    makeUid,
    ensureUids,
    _h: { parseTsv, headerMap, parseVal, toTsvCell, makeUid, ensureUids, readCellText },
    _test: { parseTsv, headerMap, parseVal }
  };

  return Engine;
})();
window.GridPaste = GridPaste;

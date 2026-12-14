// =============================================================================
// GridPaste 영역 선택 · 복사 · 키보드 탐색 모듈 (grid-paste-selection.js) — SimpleL v0.9.1
// =============================================================================
(function () {
  if (typeof GridPaste === "undefined" || !GridPaste._h) return;
  const { toTsvCell, readCellText } = GridPaste._h;
  Object.assign(GridPaste, {
    _cellCoords(tbl, td) {
      const tbody = tbl && tbl.tBodies && tbl.tBodies[0];
      if (!tbody || !td) return null;
      const tr = td.closest("tr");
      if (!tr || tr.parentNode !== tbody || tr.classList.contains("gp-new-row")) return null;
      const dataRows = [...tbody.rows].filter(r => !r.classList.contains("gp-new-row"));
      const r = dataRows.indexOf(tr);
      if (r < 0) return null;
      return { r, c: td.cellIndex };
    },

    clearSelection() {
      if (!this._sel) return;
      const tbl = document.getElementById(this._sel.tableId);
      if (tbl) {
        tbl.classList.remove("gp-selecting");
        tbl.querySelectorAll("td.gp-sel").forEach(td => {
          td.classList.remove("gp-sel", "gp-sel-t", "gp-sel-b", "gp-sel-l", "gp-sel-r");
        });
      }
      this._sel = null;
    },

    _renderSelection() {
      if (!this._sel) return;
      const { tableId, r0, c0, r1, c1 } = this._sel;
      const tbl = document.getElementById(tableId);
      const tbody = tbl && tbl.tBodies && tbl.tBodies[0];
      if (!tbody) return;
      tbl.querySelectorAll("td.gp-sel").forEach(td => {
        td.classList.remove("gp-sel", "gp-sel-t", "gp-sel-b", "gp-sel-l", "gp-sel-r");
      });
      const dataRows = [...tbody.rows].filter(r => !r.classList.contains("gp-new-row"));
      const rMin = Math.min(r0, r1), rMax = Math.max(r0, r1);
      const cMin = Math.min(c0, c1), cMax = Math.max(c0, c1);
      for (let r = rMin; r <= rMax; r++) {
        const tr = dataRows[r];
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

    onMouseDown(e) {
      if (e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest("button")) {
        this.clearSelection();
        return;
      }
      const td = e.target && e.target.closest ? e.target.closest("td") : null;
      const found = td ? this._findCfg(td) : null;
      if (!found) {
        this.clearSelection();
        return;
      }
      const pos = this._cellCoords(found.tbl, td);
      if (!pos) {
        this.clearSelection();
        return;
      }
      if (e.shiftKey && this._sel && this._sel.tableId === found.tbl.id) {
        e.preventDefault();
        this._sel.r1 = pos.r;
        this._sel.c1 = pos.c;
        this._renderSelection();
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        return;
      }
      this.clearSelection();
      this._sel = { tableId: found.tbl.id, r0: pos.r, c0: pos.c, r1: pos.r, c1: pos.c };
      this._dragging = true;
      this._dragMoved = false;
    },

    onMouseMove(e) {
      if (!this._dragging || !this._sel) return;
      const td = e.target && e.target.closest ? e.target.closest("td") : null;
      if (!td) return;
      const found = this._findCfg(td);
      if (!found || found.tbl.id !== this._sel.tableId) return;
      const pos = this._cellCoords(found.tbl, td);
      if (!pos) return;
      if (pos.r !== this._sel.r0 || pos.c !== this._sel.c0) {
        if (!this._dragMoved) {
          this._dragMoved = true;
          found.tbl.classList.add("gp-selecting");
          if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
          if (window.getSelection) { try { window.getSelection().removeAllRanges(); } catch (err) {} }
        }
        if (pos.r !== this._sel.r1 || pos.c !== this._sel.c1) {
          this._sel.r1 = pos.r;
          this._sel.c1 = pos.c;
          this._renderSelection();
        }
      }
    },

    onMouseUp() {
      if (!this._dragging) return;
      this._dragging = false;
      if (this._sel) {
        const tbl = document.getElementById(this._sel.tableId);
        if (tbl) tbl.classList.remove("gp-selecting");
      }
      if (this._dragMoved) {
        this._suppressClick = true;
        setTimeout(() => { this._suppressClick = false; }, 60);
      } else {
        // 단순 클릭이면 다중 선택 해제 (일반 편집 유지)
        this._sel = null;
      }
    },

    _hasMultiSelection() {
      return !!(this._sel && (this._sel.r0 !== this._sel.r1 || this._sel.c0 !== this._sel.c1));
    },

    _extractSelectionTsv() {
      if (!this._sel) return null;
      const { tableId, r0, c0, r1, c1 } = this._sel;
      const tbl = document.getElementById(tableId);
      const tbody = tbl && tbl.tBodies && tbl.tBodies[0];
      if (!tbody) return null;
      const dataRows = [...tbody.rows].filter(r => !r.classList.contains("gp-new-row"));
      const rMin = Math.min(r0, r1), rMax = Math.max(r0, r1);
      const cMin = Math.min(c0, c1), cMax = Math.max(c0, c1);
      const lines = [];
      let colCount = 0;
      const cfg = this._configs[tableId];
      const list = cfg ? cfg.getList() : [];
      for (let r = rMin; r <= rMax; r++) {
        const tr = dataRows[r];
        if (!tr) continue;
        const recIdxAttr = tr.getAttribute("data-rec-idx");
        const recIdx = recIdxAttr !== null ? parseInt(recIdxAttr, 10) : -1;
        const item = (recIdx >= 0 && list[recIdx]) ? list[recIdx] : null;
        const rowCells = [];
        for (let c = cMin; c <= cMax; c++) {
          const cellEl = tr.cells[c];
          if (!cellEl || (cellEl.classList.contains("lt-c-detail") && tbl.classList.contains("detail-collapsed"))) continue;
          let val = null;
          const col = cfg && cfg.cols ? cfg.cols[c] : null;
          if (item && col && !col.skip && (!col.type || col.type === "text")) {
            const raw = cfg.getCell ? cfg.getCell(item, col.key) : item[col.key];
            if (typeof raw === "string" && raw.indexOf("\n") !== -1) val = raw;
          }
          if (val === null) val = readCellText(tr.cells[c]);
          if (val !== null) rowCells.push(toTsvCell(val));
        }
        if (rowCells.length) {
          colCount = Math.max(colCount, rowCells.length);
          lines.push(rowCells.join("\t"));
        }
      }
      if (!lines.length) return null;
      return { tsv: lines.join("\n"), rows: lines.length, cols: colCount };
    },

    _writeClipboard(text) {
      const fallback = () => {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        try { document.execCommand("copy"); } catch (err) {}
        ta.remove();
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(fallback);
      } else {
        fallback();
      }
    },

    _closeContextMenu() {
      const m = document.getElementById("gpContextMenu");
      if (m) m.remove();
    },

    onContextMenu(e) {
      this._closeContextMenu();
      const td = e.target && e.target.closest ? e.target.closest("td") : null;
      const found = td ? this._findCfg(td) : null;
      if (!found || !this._hasMultiSelection() || this._sel.tableId !== found.tbl.id) return;
      e.preventDefault();
      const out = this._extractSelectionTsv();
      if (!out) return;
      const menu = document.createElement("div");
      menu.id = "gpContextMenu";
      menu.className = "gp-ctx-menu";
      menu.style.left = Math.min(e.clientX, window.innerWidth - 220) + "px";
      menu.style.top = Math.min(e.clientY, window.innerHeight - 60) + "px";
      menu.innerHTML = `<button type="button" class="gp-ctx-item">📋 선택한 영역 복사 (${out.rows}행 × ${out.cols}열) <kbd>Ctrl+C</kbd></button>`;
      menu.querySelector("button").addEventListener("click", () => {
        this._writeClipboard(out.tsv);
        this._closeContextMenu();
        if (typeof showToast === "function") {
          showToast(`📋 선택한 영역(${out.rows}행 × ${out.cols}열)을 복사했습니다. 엑셀이나 표에 Ctrl+V로 붙여넣으세요.`);
        }
      });
      document.body.appendChild(menu);
      const closeOnce = ev => {
        if (!menu.contains(ev.target)) {
          this._closeContextMenu();
          document.removeEventListener("mousedown", closeOnce, true);
        }
      };
      setTimeout(() => document.addEventListener("mousedown", closeOnce, true), 0);
    },

    onCopy(e) {
      if (!this._hasMultiSelection()) return;
      const out = this._extractSelectionTsv();
      if (!out) return;
      e.preventDefault();
      if (e.clipboardData && e.clipboardData.setData) {
        e.clipboardData.setData("text/plain", out.tsv);
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(out.tsv).catch(() => {});
      }
      if (typeof showToast === "function") {
        showToast(`📋 선택한 영역(${out.rows}행 × ${out.cols}열)을 복사했습니다. 엑셀이나 표에 Ctrl+V로 붙여넣으세요.`);
      }
    },

    onKey(e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && this._sel) {
        this.clearSelection();
        return;
      }
      // 선택 영역 Ctrl+C 지원 (한글 입력 상태 KeyC 및 file:// 환경 포함)
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key.toLowerCase() === "c" || e.code === "KeyC") && this._hasMultiSelection()) {
        const out = this._extractSelectionTsv();
        if (out) {
          e.preventDefault();
          e.stopPropagation();
          this._writeClipboard(out.tsv);
          if (typeof showToast === "function") {
            showToast(`📋 선택한 영역(${out.rows}행 × ${out.cols}열)을 복사했습니다. 엑셀이나 표에 Ctrl+V로 붙여넣으세요.`);
          }
          return;
        }
      }
      // Ctrl+Z: 마지막 붙여넣기 1단계 복구
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && this._undo) {
        const found = this._findCfg(e.target);
        if (found && found.tbl.id === this._undo.tableId) {
          e.preventDefault();
          e.stopPropagation();
          this.undo();
          return;
        }
      }
      const el = e.target;
      if (!el || !el.matches || !el.matches("input, select")) return;
      const found = this._findCfg(el);
      // Alt+Enter: 현재 셀의 우측 상세 패널(여러 줄 textarea) 바로 열기
      if (found && e.altKey && e.key === "Enter" && el.tagName === "INPUT") {
        const kindMap = { reqMasterTable: "req", vocTable: "voc", defectTable: "defect", patchTable: "patch" };
        const recKind = kindMap[found.tbl.id];
        const tr = el.closest("tr");
        const td = el.closest("td");
        const recIdx = tr && tr.getAttribute("data-rec-idx") !== null ? parseInt(tr.getAttribute("data-rec-idx"), 10) : -1;
        const col = td && found.cfg.cols ? found.cfg.cols[td.cellIndex] : null;
        if (recKind && recIdx >= 0 && typeof RecordPanel !== "undefined") {
          e.preventDefault();
          e.stopPropagation();
          const openFn = RecordPanel.openAndFocus ? RecordPanel.openAndFocus.bind(RecordPanel) : RecordPanel.open.bind(RecordPanel);
          openFn(recKind, recIdx, col ? col.key : null);
          return;
        }
      }
      if (!found) return;
      const { tbl } = found;
      const { r, c } = this._rowPos(tbl, el);
      if (r < 0 || c < 0) return;

      const caretAt = end => { try { return el.selectionStart === el.selectionEnd && el.selectionStart === (end ? el.value.length : 0); } catch (err) { return true; } };
      const textLike = el.tagName === "INPUT" && /^(text|number)$/.test(el.type);
      let dr = 0, dc = 0;
      if (e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey)) dr = 1;
      else if (e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey)) dr = -1;
      else if (e.key === "ArrowLeft" && (el.tagName === "SELECT" || (textLike && caretAt(false)))) dc = -1;
      else if (e.key === "ArrowRight" && (el.tagName === "SELECT" || (textLike && caretAt(true)))) dc = 1;
      else return;
      if (el.tagName === "SELECT" && dr !== 0) return;

      const tbody = tbl.tBodies[0];
      const nextTr = tbody && tbody.rows[r + dr];
      if (!nextTr) return;
      let nc = c + dc;
      while (dc !== 0 && nc >= 0 && nc < nextTr.cells.length) {
        const cellEl = nextTr.cells[nc];
        const cand = cellEl && !(cellEl.classList.contains("lt-c-detail") && tbl.classList.contains("detail-collapsed")) && cellEl.querySelector("input:not([readonly]), select:not([disabled])");
        if (cand) { e.preventDefault(); e.stopPropagation(); cand.focus(); return; }
        nc += dc;
      }
      const nextTd = nextTr.cells[c];
      const nextCtrl = nextTd && nextTd.querySelector("input:not([readonly]), select:not([disabled])");
      if (nextCtrl) {
        e.preventDefault();
        e.stopPropagation();
        nextCtrl.focus();
      }
    },

  });
})();

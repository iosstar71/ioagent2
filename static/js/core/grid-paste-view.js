// =============================================================================
// GridPaste 상태 태그 · 값 검증 · 여러 줄(...) 표시 모듈 (grid-paste-view.js) — SimpleL v0.9.1
// =============================================================================
(function () {
  if (!GridPaste._h) return;
  const { makeUid, ensureUids } = GridPaste._h;
  Object.assign(GridPaste, {
    _savedUids: {},

    _snapshotSavedUids(tableId) {
      const cfg = this._configs[tableId];
      if (!cfg) return;
      const list = ensureUids(cfg.getList() || []);
      const s = new Set();
      list.forEach(item => { if (item && item._uid) s.add(item._uid); });
      this._savedUids[tableId] = s;
    },

    markRowEdit(tableId, item, fieldKey, fromVal, toVal) {
      if (!tableId || !item) return;
      if (!item._uid) item._uid = makeUid();
      const bucket = this._dirtyBucket(tableId);
      const prev = bucket.rows.get(item._uid);
      if (prev && prev.kind === "new") return;
      const fields = Object.assign({}, prev && prev.fields ? prev.fields : {});
      if (fieldKey) {
        const prevF = fields[fieldKey];
        const origFrom = prevF ? prevF.oldVal : (fromVal !== undefined ? String(fromVal) : "");
        const nextTo = toVal !== undefined ? String(toVal) : "";
        if (origFrom !== nextTo || prevF) {
          fields[fieldKey] = { oldVal: origFrom, newVal: nextTo };
        }
      }
      bucket.rows.set(item._uid, { kind: "edit", fields });
    },

    onCellDirectEdit(e, found) {
      const el = e.target;
      if (!el || !found) return;
      if (el.tagName !== "INPUT" && el.tagName !== "SELECT" && el.tagName !== "TEXTAREA") return;
      const tr = el.closest("tr");
      const td = el.closest("td");
      if (!tr || !td || tr.classList.contains("gp-new-row")) return;
      const recIdx = tr.dataset && tr.dataset.recIdx !== undefined ? Number(tr.dataset.recIdx) : -1;
      const list = ensureUids(found.cfg.getList() || []);
      const item = recIdx >= 0 ? list[recIdx] : null;
      if (!item) return;
      const col = found.cfg.cols[td.cellIndex];
      const fk = (col && !col.skip) ? col.key : null;
      const fromVal = el.dataset.gpPrevVal !== undefined ? el.dataset.gpPrevVal : "";
      const toVal = String(el.value ?? "");
      el.dataset.gpPrevVal = toVal;
      if (fromVal === toVal && el.dataset.gpPrevVal !== undefined) {
        // 그래도 사용자가 값을 바꿨으면(예: focusin 없이 select 변경) edit 기록
      }
      this.markRowEdit(found.tbl.id, item, fk, fromVal, toVal);
    },

    clearDirty(tableId) {
      const ids = tableId ? [tableId] : Object.keys(this._configs);
      this._undos = this._undos.filter(u => !ids.includes(u.tableId));   // 저장 · 다시 읽은 뒤의 자료에 예전 차이를 되돌리지 않게
      ids.forEach(tid => {
        const had = !!this._dirty[tid];
        delete this._dirty[tid];
        this._snapshotSavedUids(tid);
        if (had && tid === "patchTable" && PatchList.render) {
          PatchList.render();
        } else {
          this.checkDuplicates(tid);
        }
      });
    },

    toggleDirtyFilter(tableId) {
      const b = this._dirtyBucket(tableId);
      b.filterOnly = !b.filterOnly;
      this.checkDuplicates(tableId);
    },

    // 여러 줄 · 긴 글을 첫 줄만 보이고 [...] 로 상세 패널을 여는 열, 요약 배지를 다는 자리
    MULTILINE: {
      reqTable: { kind: "req", cols: ["name", "detail"] }, vocTable: { kind: "voc", cols: ["title", "detail", "action"] },
      defectTable: { kind: "defect", cols: ["title", "detail", "action"] }, patchTable: { kind: "patch", cols: ["title", "detail"] }
    },
    BADGE_ANCHOR: { reqTable: "#reqListSummary", vocTable: "#vocListSummary", defectTable: "#defectListSummary", patchTable: "#patchFilterToolbar .list-summary" },

    // 저장 전 표시 맞춤: 기준(저장된 _uid)과 비교해 어떤 경로로든 새로 생긴 행은 NEW, 지운 행의 표시는 정리
    _syncDirty(tableId, list) {
      const uids = new Set(list.filter(it => it && it._uid).map(it => it._uid));
      const saved = this._savedUids[tableId];
      if (!saved) this._savedUids[tableId] = new Set(uids);
      else uids.forEach(uid => {
        if (saved.has(uid)) return;
        const b = this._dirtyBucket(tableId);
        if (!b.rows.has(uid)) b.rows.set(uid, { kind: "new", fields: {} });
      });
      const bucket = this._dirty[tableId];
      if (bucket) {
        for (const uid of [...bucket.rows.keys()]) if (!uids.has(uid)) bucket.rows.delete(uid);
        if (bucket.rows.size === 0) bucket.filterOnly = false;
      }
      return bucket;
    },

    // ID 칸의 DUP · NEW · EDIT 표시
    _paintIdTag(idCell, dupCount, idVal, dirtyInfo) {
      idCell.classList.toggle("gp-dup-id", dupCount > 0);
      const oldTag = idCell.querySelector(".gp-id-tag");
      if (oldTag) oldTag.remove();
      idCell.classList.remove("gp-has-tag");
      const kind = dupCount ? "dup" : dirtyInfo ? dirtyInfo.kind : "";
      const tag = {
        dup: ["DUP", `중복 ID: "${idVal}" (${dupCount}건 중복) — ID를 수정하거나 중복 행을 삭제하세요.`],
        new: ["NEW", "저장 전 신규 추가된 항목입니다. [저장]을 누르면 표시가 해제됩니다."],
        edit: ["EDIT", "저장 전 수정된 항목입니다. [저장]을 누르면 표시가 해제됩니다."]
      }[kind];
      if (!tag) {
        if (idCell.title && (idCell.title.startsWith("중복 ID") || idCell.title.startsWith("저장 전"))) idCell.title = "";
        return;
      }
      idCell.classList.add("gp-has-tag");
      const pill = document.createElement("span");
      pill.className = `gp-id-tag is-${kind}`;
      pill.textContent = tag[0];
      pill.title = idCell.title = tag[1];
      idCell.appendChild(pill);
    },

    // 예전 칸 표시(바뀐 칸 · 잘못된 값)와 그 도움말을 지움
    _clearCellMarks(tr) {
      [...tr.cells].forEach(td => {
        td.classList.remove("gp-cell-changed", "gp-cell-invalid");
        if (td.dataset.gpOrigTitle !== undefined) {
          td.title = td.dataset.gpOrigTitle;
          delete td.dataset.gpOrigTitle;
        }
      });
    },

    // 수정된 행: 실제로 값이 바뀐 칸만 은은하게 + 이전 값 도움말
    _paintChanged(tr, cols, idColIdx, fields) {
      Object.keys(fields).forEach(key => {
        const ci = cols.findIndex(c => c.key === key && !c.skip), td = ci >= 0 ? tr.cells[ci] : null;
        if (!td || ci === idColIdx) return;
        td.classList.add("gp-cell-changed");
        td.dataset.gpOrigTitle = td.title || "";
        td.title = `변경 전: ${fields[key].oldVal || "(비어 있음)"} → 변경 후: ${fields[key].newVal || "(비어 있음)"}`;
      });
    },

    // 드롭다운(목록 값 · 서브시스템)에 없는 값 → 오류 칸 표시 (true = 잘못된 값)
    _paintInvalid(td, col, val, validSys) {
      const allowed = col.type === "enum" && Array.isArray(col.options) && col.options.length ? col.options
        : col.key === "system" && validSys.length ? validSys : null;
      if (!allowed) return false;
      const sel = td.querySelector("select"), shown = sel && allowed.includes(sel.value) ? sel.value : val;
      if (allowed.includes(shown)) return false;
      td.classList.add("gp-cell-invalid");
      if (td.dataset.gpOrigTitle === undefined) td.dataset.gpOrigTitle = td.title || "";
      td.title = `⚠️ 목록에 없는 값입니다: "${shown}" (허용 값: ${allowed.filter(Boolean).join(", ")})`;
      return true;
    },

    // 여러 줄 글 칸: 첫 줄만 보이고 오른쪽 [...] 를 누르면 상세 패널. 한 줄이어도 칸보다 길어 잘리면 [...]
    _paintMultiline(td, raw, ml, colKey, recIdx) {
      const old = td.querySelector(".gp-ml-badge");
      if (old) old.remove();
      td.classList.remove("gp-has-multiline");
      const inp = td.querySelector("input[type='text'], input:not([type])");
      if (inp && inp.dataset.gpMultiline === "1") {
        inp.readOnly = false;
        delete inp.dataset.gpMultiline;
      }
      if (!ml || !ml.cols.includes(colKey) || typeof raw !== "string") return;
      const lines = raw.split("\n");
      const attach = () => {
        if (td.querySelector(".gp-ml-badge")) return;
        td.classList.add("gp-has-multiline");
        if (!td.classList.contains("gp-cell-changed") && !td.classList.contains("gp-cell-invalid")) td.title = raw;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "gp-ml-badge";
        btn.textContent = "...";
        btn.title = lines.length > 1
          ? `여러 줄(${lines.length}줄) — 클릭하거나 더블클릭하면 우측 상세 패널에서 편집합니다\n\n${raw}`
          : `긴 내용 — 클릭하거나 더블클릭하면 우측 상세 패널에서 전체를 보고 편집합니다\n\n${raw}`;
        btn.addEventListener("click", ev => {
          ev.preventDefault();
          ev.stopPropagation();
          RecordPanel.openAndFocus(ml.kind, recIdx, colKey);
        });
        td.appendChild(btn);
      };
      if (lines.length > 1) {
        if (inp) {
          inp.value = lines[0];
          inp.readOnly = true;
          inp.dataset.gpMultiline = "1";
        }
        attach();
      } else if (inp) {
        OverflowCheck.add(inp, attach);   // 편집은 그대로 가능
      }
    },

    // 표의 행마다 표시 → { dupRows, invalidCells }
    _paintRows(tableId, cfg, list, counts, bucket) {
      const tbl = document.getElementById(tableId), tbody = tbl && tbl.tBodies && tbl.tBodies[0];
      const out = { dupRows: 0, invalidCells: 0 };
      if (!tbody) return out;
      const cols = cfg.cols, idColIdx = Math.max(0, cols.findIndex(c => c.key === "id"));
      const filterOnly = !!(bucket && bucket.filterOnly && bucket.rows.size > 0);
      const validSys = getAllSubsystemNames(), ml = this.MULTILINE[tableId];
      [...tbody.querySelectorAll("tr")].forEach(tr => {
        if (tr.classList.contains("gp-new-row")) return;
        const recIdx = tr.dataset.recIdx !== undefined ? Number(tr.dataset.recIdx) : -1;
        const item = recIdx >= 0 ? list[recIdx] : null;
        const idCell = tr.cells[idColIdx], idInput = idCell && idCell.querySelector("input");
        const idVal = (item ? String(item.id || "") : idCell ? (idInput ? idInput.value : idCell.textContent) : "").trim();
        const dupCount = idVal && counts[idVal] > 1 ? counts[idVal] : 0;
        const dirtyInfo = (bucket && item && item._uid) ? bucket.rows.get(item._uid) : null;

        tr.classList.toggle("gp-dup-row", dupCount > 0);
        tr.classList.toggle("gp-filter-hidden", filterOnly && !dirtyInfo);
        this._clearCellMarks(tr);
        if (idCell) {
          this._paintIdTag(idCell, dupCount, idVal, dirtyInfo);
          if (dupCount) out.dupRows++;
        }
        if (dirtyInfo && dirtyInfo.kind === "edit" && dirtyInfo.fields) this._paintChanged(tr, cols, idColIdx, dirtyInfo.fields);
        if (item) cols.forEach((col, ci) => {
          const td = col && !col.skip ? tr.cells[ci] : null;
          if (!td) return;
          const raw = cfg.getCell ? cfg.getCell(item, col.key) : item[col.key];
          const val = String(raw === undefined || raw === null ? "" : raw).trim();
          if (!val) return;
          if (this._paintInvalid(td, col, val, validSys)) out.invalidCells++;
          this._paintMultiline(td, raw, ml, col.key, recIdx);
        });
      });
      return out;
    },

    // 목록 위 요약 줄의 배지 하나 (b = null 이면 뺌)
    _summaryBadge(anchor, id, b) {
      let el = document.getElementById(id);
      if (!b) { if (el) el.remove(); return; }
      if (!el) {
        el = document.createElement(b.onClick ? "button" : "span");
        if (b.onClick) { el.type = "button"; el.addEventListener("click", b.onClick); }
        el.id = id;
        el.className = b.cls;
        anchor.parentNode.insertBefore(el, anchor);
      }
      el.classList.toggle("is-active", !!b.active);
      el.textContent = b.text;
      el.title = b.title;
    },

    // 중복 ID 실시간 감지 · NEW/EDIT/DUP 태그 · 바뀐 칸 음영 · 요약 배지 갱신
    checkDuplicates(tableId) {
      const cfg = this._configs[tableId];
      if (!cfg) return { dupIds: [], dupRows: 0, newCount: 0, editCount: 0 };
      const list = ensureUids(cfg.getList() || []);
      const counts = {};
      list.forEach(item => {
        const id = String((item && item.id) || "").trim();
        if (id) counts[id] = (counts[id] || 0) + 1;
      });
      const dupIds = Object.keys(counts).filter(k => counts[k] > 1);
      const bucket = this._syncDirty(tableId, list), kinds = bucket ? [...bucket.rows.values()].map(x => x.kind) : [];
      const newCount = kinds.filter(k => k === "new").length, editCount = kinds.filter(k => k === "edit").length;
      const { dupRows, invalidCells } = this._paintRows(tableId, cfg, list, counts, bucket);

      const anchor = this.BADGE_ANCHOR[tableId] ? document.querySelector(this.BADGE_ANCHOR[tableId]) : null;
      if (anchor && anchor.parentNode) {
        this._summaryBadge(anchor, `gpDupBadge_${tableId}`, dupIds.length ? {
          cls: "gp-dup-badge", text: `DUP ${dupIds.length}종`, title: `중복된 ID: ${dupIds.join(", ")} (붉은색 표시된 행을 정리하세요)`
        } : null);
        const parts = [newCount ? `NEW ${newCount}` : "", editCount ? `EDIT ${editCount}` : ""].filter(Boolean).join(" · "), active = !!(bucket && bucket.filterOnly);
        this._summaryBadge(anchor, `gpDirtyBadge_${tableId}`, parts ? {
          cls: "gp-dirty-badge", active, onClick: () => this.toggleDirtyFilter(tableId), text: active ? `${parts} (모아보는 중)` : parts,
          title: active ? "클릭하면 전체 목록으로 돌아갑니다. ([저장] 시 표시 해제)" : "클릭하면 저장 전 변경된 행만 모아봅니다. ([저장] 시 표시 해제)"
        } : null);
        this._summaryBadge(anchor, `gpInvBadge_${tableId}`, invalidCells ? {
          cls: "gp-dup-badge", text: `값 오류 ${invalidCells}칸`, title: "드롭다운 허용 목록에 없는 값이 입력되었습니다. 붉은색 칸을 선택해 올바른 값으로 고쳐주세요."
        } : null);
      }
      return { dupIds, dupRows, newCount, editCount, invalidCells };
    },

    // 맨 아래 새 줄 입력칸에 값을 치고 Enter/포커스 아웃하면 한 줄 자동 추가
    onNewRowInput(e) {
      const el = e.target;
      if (!el || !el.dataset || !el.dataset.gpNew) return;
      const val = String(el.value || "").trim();
      if (!val) return;
      const found = this._findCfg(el);
      if (!found) return;
      e.stopPropagation();
      const { tbl, cfg } = found;
      const key = el.dataset.gpNewKey || "title";
      const isKey = cfg.rowKey === key, bad = isKey ? cfg.newKeyError(val) : "";
      if (bad) return showToast(bad, "warning");
      const undo = this._begin(tbl.id);
      const item = cfg.newRow(isKey ? { [key]: val } : undefined);
      if (!item._uid) item._uid = makeUid();
      this._dirtyBucket(tbl.id).rows.set(item._uid, { kind: "new", fields: {} });
      if (cfg.setCell && !isKey) cfg.setCell(item, key, val);
      else item[key] = val;
      if (cfg.afterRow) cfg.afterRow(item);
      el.value = "";
      this._end(undo);
      persistChanges();
      if (cfg.onDone) cfg.onDone();
      this.checkDuplicates(tbl.id);
      showToast(`➕ 새 항목을 추가했습니다: ${val.slice(0, 36)}`);
    },

    // 테이블 맨 아래에 '+ 새 항목 입력 · 엑셀 붙여넣기(Ctrl+V)' 줄 추가 + 중복 ID 자동 점검
    appendNewRow(tableId, colSpan, newKey, placeholder) {
      const tbl = document.getElementById(tableId);
      const tbody = tbl && tbl.tBodies && tbl.tBodies[0];
      if (tbody && !tbody.querySelector("tr.gp-new-row")) {
        const tr = document.createElement("tr");
        tr.className = "gp-new-row";
        const ph = placeholder || "+ 새 항목 입력 (값을 치면 한 줄 추가 · 엑셀에서 복사한 영역을 여기에 Ctrl+V로 바로 붙여넣기)";
        const effSpan = (tbl && tbl.classList.contains("detail-collapsed") && colSpan > 1) ? (colSpan - 1) : colSpan;
        tr.innerHTML = `<td colspan="${effSpan}" data-base-colspan="${colSpan}" class="gp-new-cell"><input type="text" class="gp-new-input" data-gp-new="1" data-gp-new-key="${newKey || "title"}" placeholder="${ph}"></td>`;
        tbody.appendChild(tr);
      }
      this.checkDuplicates(tableId);
    },

  });
})();

// 칸 글자가 잘렸는지 확인은 모아서 한 번에: 모두 읽은 뒤 모두 씀
//  (칸마다 읽고 쓰면 칸 수만큼 화면 배치를 다시 계산함 — 요구사항 · VOC 화면을 열 때 수백 ms)
var OverflowCheck = {
  _q: [],
  add(inp, onCut) {
    this._q.push([inp, onCut]);
    if (this._q.length === 1) requestAnimationFrame(() => this._run());
  },
  _run() {
    const q = this._q; this._q = [];
    q.filter(([i]) => i.isConnected && i.clientWidth > 0 && i.scrollWidth > i.clientWidth + 2).forEach(([, f]) => f());
  }
};
window.OverflowCheck = OverflowCheck;

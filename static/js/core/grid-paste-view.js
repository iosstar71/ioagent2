// =============================================================================
// GridPaste 상태 태그 · 값 검증 · 여러 줄(...) 표시 모듈 (grid-paste-view.js) — SimpleL v0.9.1
// =============================================================================
(function () {
  if (typeof GridPaste === "undefined" || !GridPaste._h) return;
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
        const origFrom = prevF ? prevF.from : (fromVal !== undefined ? String(fromVal) : "");
        const nextTo = toVal !== undefined ? String(toVal) : "";
        if (origFrom !== nextTo || prevF) {
          fields[fieldKey] = { from: origFrom, to: nextTo };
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
      ids.forEach(tid => {
        const had = !!this._dirty[tid];
        delete this._dirty[tid];
        this._snapshotSavedUids(tid);
        if (had && tid === "patchTable" && typeof SimplePatch !== "undefined" && SimplePatch.render) {
          SimplePatch.render();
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

    // 중복 ID 실시간 감지 · NEW/EDIT/DUP 태그 · 바뀐 칸 음영 · 요약 배지 갱신
    checkDuplicates(tableId) {
      const cfg = this._configs[tableId];
      if (!cfg) return { dupIds: [], dupRows: 0, newCount: 0, editCount: 0 };
      const list = ensureUids(cfg.getList() || []);
      const idCol = cfg.cols.find(c => c.key === "id");
      const idColIdx = idCol ? cfg.cols.indexOf(idCol) : 0;

      const counts = {};
      const uidSet = new Set();
      list.forEach(item => {
        if (!item) return;
        if (item._uid) uidSet.add(item._uid);
        const id = String(item.id || "").trim();
        if (!id) return;
        counts[id] = (counts[id] || 0) + 1;
      });
      const dupIds = Object.keys(counts).filter(k => counts[k] > 1);
      const dupSet = new Set(dupIds);

      // 기준 저장 UID 스냅샷과 비교해 (+추가 버튼 등) 어떤 경로로든 새로 생긴 행에 NEW 자동 부여
      if (!this._savedUids[tableId]) {
        this._savedUids[tableId] = new Set(uidSet);
      } else {
        const savedSet = this._savedUids[tableId];
        list.forEach(item => {
          if (item && item._uid && !savedSet.has(item._uid)) {
            const b = this._dirtyBucket(tableId);
            if (!b.rows.has(item._uid)) b.rows.set(item._uid, { kind: "new", fields: {} });
          }
        });
      }

      // 삭제된 행의 dirty 항목 정리
      const bucket = this._dirty[tableId];
      if (bucket) {
        for (const uid of [...bucket.rows.keys()]) {
          if (!uidSet.has(uid)) bucket.rows.delete(uid);
        }
        if (bucket.rows.size === 0) bucket.filterOnly = false;
      }

      let dupRows = 0, newCount = 0, editCount = 0, invalidCells = 0;
      if (bucket) {
        bucket.rows.forEach(info => {
          if (info.kind === "new") newCount++;
          else if (info.kind === "edit") editCount++;
        });
      }

      if (typeof document !== "undefined") {
        const tbl = document.getElementById(tableId);
        const tbody = tbl && tbl.tBodies && tbl.tBodies[0];
        if (tbody) {
          const filterOnly = !!(bucket && bucket.filterOnly && bucket.rows.size > 0);
          [...tbody.querySelectorAll("tr")].forEach(tr => {
            if (tr.classList.contains("gp-new-row")) return;
            const recIdx = tr.dataset && tr.dataset.recIdx !== undefined ? Number(tr.dataset.recIdx) : -1;
            const item = recIdx >= 0 ? list[recIdx] : null;
            const idCell = tr.cells[idColIdx >= 0 ? idColIdx : 0];
            const idVal = item ? String(item.id || "").trim() : (idCell ? (idCell.querySelector("input") ? idCell.querySelector("input").value : idCell.textContent).trim() : "");
            const isDup = !!(idVal && dupSet.has(idVal));
            const dirtyInfo = (bucket && item && item._uid) ? bucket.rows.get(item._uid) : null;

            tr.classList.toggle("gp-dup-row", isDup);
            tr.classList.toggle("gp-filter-hidden", filterOnly && !dirtyInfo);

            // 기존 태그 및 바뀐 칸 음영 초기화
            [...tr.cells].forEach(td => {
              td.classList.remove("gp-cell-changed", "gp-cell-invalid");
              if (td.dataset && td.dataset.gpOrigTitle !== undefined) {
                td.title = td.dataset.gpOrigTitle;
                delete td.dataset.gpOrigTitle;
              }
            });

            if (idCell) {
              idCell.classList.toggle("gp-dup-id", isDup);
              const oldTag = idCell.querySelector(".gp-id-tag");
              if (oldTag) oldTag.remove();
              idCell.classList.remove("gp-has-tag");

              let tagType = "", tagText = "", tagTitle = "";
              if (isDup) {
                tagType = "is-dup";
                tagText = "DUP";
                tagTitle = `중복 ID: "${idVal}" (${counts[idVal]}건 중복) — ID를 수정하거나 중복 행을 삭제하세요.`;
                dupRows++;
              } else if (dirtyInfo && dirtyInfo.kind === "new") {
                tagType = "is-new";
                tagText = "NEW";
                tagTitle = "저장 전 신규 추가된 항목입니다. [저장]을 누르면 표시가 해제됩니다.";
              } else if (dirtyInfo && dirtyInfo.kind === "edit") {
                tagType = "is-edit";
                tagText = "EDIT";
                tagTitle = "저장 전 수정된 항목입니다. [저장]을 누르면 표시가 해제됩니다.";
              }

              if (tagText) {
                idCell.classList.add("gp-has-tag");
                const pill = document.createElement("span");
                pill.className = `gp-id-tag ${tagType}`;
                pill.textContent = tagText;
                pill.title = tagTitle;
                idCell.appendChild(pill);
                idCell.title = tagTitle;
              } else if (idCell.title && (idCell.title.startsWith("중복 ID") || idCell.title.startsWith("저장 전"))) {
                idCell.title = "";
              }
            }

            // 수정된 행의 실제 값이 바뀐 칸만 은은하게 표시 + 이전 값 툴팁
            if (dirtyInfo && dirtyInfo.kind === "edit" && dirtyInfo.fields) {
              Object.keys(dirtyInfo.fields).forEach(fk => {
                const cIdx = cfg.cols.findIndex(c => c.key === fk && !c.skip);
                const td = cIdx >= 0 ? tr.cells[cIdx] : null;
                if (!td || cIdx === idColIdx) return;
                const diff = dirtyInfo.fields[fk];
                td.classList.add("gp-cell-changed");
                td.dataset.gpOrigTitle = td.title || "";
                td.title = `변경 전: ${diff.oldVal || "(비어 있음)"} → 변경 후: ${diff.newVal || "(비어 있음)"}`;
              });
            }

            // 드롭다운(enum / 서브시스템) 허용 목록 불일치 검사 → 오류 셀 색상 표시
            if (item) {
              const validSys = (typeof getAllSubsystemNames === "function" ? getAllSubsystemNames() : (typeof subsystemsMeta !== "undefined" ? subsystemsMeta.map(m => m.name) : []));
              cfg.cols.forEach((col, cIdx) => {
                if (!col || col.skip) return;
                const td = tr.cells[cIdx];
                if (!td) return;
                const rawCell = cfg.getCell ? cfg.getCell(item, col.key) : item[col.key];
                const val = String(rawCell === undefined || rawCell === null ? "" : rawCell).trim();
                if (!val) return;
                let allowed = null;
                if (col.type === "enum" && Array.isArray(col.options) && col.options.length) {
                  allowed = col.options;
                } else if (col.key === "system" && Array.isArray(validSys) && validSys.length) {
                  allowed = validSys;
                }
                const selEl = td.querySelector("select");
                const effectiveVal = (selEl && allowed && allowed.includes(selEl.value)) ? selEl.value : val;
                if (allowed && !allowed.includes(effectiveVal)) {
                  td.classList.add("gp-cell-invalid");
                  if (td.dataset.gpOrigTitle === undefined) td.dataset.gpOrigTitle = td.title || "";
                  td.title = `⚠️ 목록에 없는 값입니다: "${effectiveVal}" (허용 값: ${allowed.filter(Boolean).join(", ")})`;
                  invalidCells++;
                }
                // 여러 줄 텍스트 셀 표시: 첫 줄만 깔끔하게 표시 + 우측 '[...]' 클릭/더블클릭 시 상세 패널 열기
                const oldMl = td.querySelector(".gp-ml-badge");
                if (oldMl) oldMl.remove();
                td.classList.remove("gp-has-multiline");
                const inpMl = td.querySelector("input[type='text'], input:not([type])");
                if (inpMl && inpMl.dataset.gpMultiline === "1") {
                  inpMl.readOnly = false;
                  delete inpMl.dataset.gpMultiline;
                }
                const mlColsMap = { reqMasterTable: ["name", "detail"], vocTable: ["title", "detail", "action"], defectTable: ["title", "detail", "reproSteps"], patchTable: ["content", "detail"] };
                const kindMap = { reqMasterTable: "req", vocTable: "voc", defectTable: "defect", patchTable: "patch" };
                const isMlCol = !!(mlColsMap[tableId] && mlColsMap[tableId].includes(col.key));
                if (isMlCol && typeof rawCell === "string" && rawCell.length > 0) {
                  const hasNewline = rawCell.indexOf("\n") !== -1;
                  const attachEllipsis = (isMulti) => {
                    if (td.querySelector(".gp-ml-badge")) return;
                    td.classList.add("gp-has-multiline");
                    if (!td.classList.contains("gp-cell-changed") && !td.classList.contains("gp-cell-invalid")) {
                      td.title = rawCell;
                    }
                    const recKind = kindMap[tableId];
                    const btn = document.createElement("button");
                    btn.type = "button";
                    btn.className = "gp-ml-badge";
                    btn.textContent = "...";
                    const lines = rawCell.split("\n");
                    btn.title = isMulti
                      ? `여러 줄(${lines.length}줄) — 클릭하거나 더블클릭하면 우측 상세 패널에서 편집합니다\n\n${rawCell}`
                      : `긴 내용 — 클릭하거나 더블클릭하면 우측 상세 패널에서 전체를 보고 편집합니다\n\n${rawCell}`;
                    btn.addEventListener("click", ev => {
                      ev.preventDefault();
                      ev.stopPropagation();
                      if (recKind && typeof RecordPanel !== "undefined") {
                        const openFn = RecordPanel.openAndFocus ? RecordPanel.openAndFocus.bind(RecordPanel) : RecordPanel.open.bind(RecordPanel);
                        openFn(recKind, recIdx >= 0 ? recIdx : idx, col.key);
                      }
                    });
                    td.appendChild(btn);
                  };
                  if (hasNewline) {
                    const firstLine = rawCell.split("\n")[0] || "";
                    if (inpMl) {
                      inpMl.value = firstLine;
                      inpMl.readOnly = true;
                      inpMl.dataset.gpMultiline = "1";
                    }
                    attachEllipsis(true);
                  } else if (inpMl) {
                    // 한 줄이어도 셀 표시 폭보다 길어 잘리는 경우 '...' 표시 (편집은 그대로 가능)
                    OverflowCheck.add(inpMl, () => attachEllipsis(false));
                  }
                }
              });
            }
          });
        }

        // 상단 요약 영역 배지 갱신 (DUP 경고 배지 + NEW/EDIT 모아보기 배지)
        const summaryMap = {
          reqMasterTable: "reqListSummary",
          vocTable: "vocListSummary",
          defectTable: "defectListSummary"
        };
        const anchor = summaryMap[tableId]
          ? document.getElementById(summaryMap[tableId])
          : (tableId === "patchTable" ? document.querySelector("#patchFilterToolbar .list-summary") : null);

        if (anchor && anchor.parentNode) {
          const dupBadgeId = `gpDupBadge_${tableId}`;
          let dupBadge = document.getElementById(dupBadgeId);
          if (dupIds.length > 0) {
            if (!dupBadge) {
              dupBadge = document.createElement("span");
              dupBadge.id = dupBadgeId;
              dupBadge.className = "gp-dup-badge";
              anchor.parentNode.insertBefore(dupBadge, anchor);
            }
            dupBadge.textContent = `DUP ${dupIds.length}종`;
            dupBadge.title = `중복된 ID: ${dupIds.join(", ")} (붉은색 표시된 행을 정리하세요)`;
          } else if (dupBadge) {
            dupBadge.remove();
          }

          const dirtyBadgeId = `gpDirtyBadge_${tableId}`;
          let dirtyBadge = document.getElementById(dirtyBadgeId);
          const totalDirty = newCount + editCount;
          if (totalDirty > 0) {
            if (!dirtyBadge) {
              dirtyBadge = document.createElement("button");
              dirtyBadge.type = "button";
              dirtyBadge.id = dirtyBadgeId;
              dirtyBadge.className = "gp-dirty-badge";
              dirtyBadge.addEventListener("click", () => this.toggleDirtyFilter(tableId));
              anchor.parentNode.insertBefore(dirtyBadge, anchor);
            }
            const parts = [];
            if (newCount > 0) parts.push(`NEW ${newCount}`);
            if (editCount > 0) parts.push(`EDIT ${editCount}`);
            const isF = !!(bucket && bucket.filterOnly);
            dirtyBadge.classList.toggle("is-active", isF);
            dirtyBadge.textContent = isF ? `${parts.join(" · ")} (모아보는 중)` : `${parts.join(" · ")}`;
            dirtyBadge.title = isF
              ? "클릭하면 전체 목록으로 돌아갑니다. ([저장] 시 표시 해제)"
              : "클릭하면 저장 전 변경된 행만 모아봅니다. ([저장] 시 표시 해제)";
          } else if (dirtyBadge) {
            dirtyBadge.remove();
          }
        }
        if (anchor && anchor.parentNode) {
          const invBadgeId = `gpInvBadge_${tableId}`;
          let invBadge = document.getElementById(invBadgeId);
          if (invalidCells > 0) {
            if (!invBadge) {
              invBadge = document.createElement("span");
              invBadge.id = invBadgeId;
              invBadge.className = "gp-dup-badge";
              anchor.parentNode.insertBefore(invBadge, anchor);
            }
            invBadge.textContent = `값 오류 ${invalidCells}칸`;
            invBadge.title = "드롭다운 허용 목록에 없는 값이 입력되었습니다. 붉은색 칸을 선택해 올바른 값으로 고쳐주세요.";
          } else if (invBadge) {
            invBadge.remove();
          }
        }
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
      this._undo = { tableId: tbl.id, snapshot: JSON.parse(JSON.stringify(cfg.getList())), dirty: this._snapshotDirty(tbl.id) };
      const item = cfg.newRow();
      if (!item._uid) item._uid = makeUid();
      this._dirtyBucket(tbl.id).rows.set(item._uid, { kind: "new", fields: {} });
      if (cfg.setCell) cfg.setCell(item, key, val);
      else item[key] = val;
      if (cfg.afterRow) cfg.afterRow(item);
      el.value = "";
      if (typeof persistChanges === "function") persistChanges();
      if (cfg.onDone) cfg.onDone();
      this.checkDuplicates(tbl.id);
      if (typeof showToast === "function") showToast(`➕ 새 항목을 추가했습니다: ${val.slice(0, 36)}`);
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

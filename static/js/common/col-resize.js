// =============================================================================
// IOSTAR-PM — 그리드 열 너비 마우스 드래그 조절 (ColResize)
// -----------------------------------------------------------------------------
//  - IOSTAR-PM Cost v1.9.0 Grid.resizable 패턴 참조 + SimpleL · Workgroup 전용 보강:
//    1) table-layout: fixed + 보이는 열 너비 합계(tbl.style.width) 동시 갱신으로
//       드래그 시 헤더(<th>)와 데이터 행(<td>, WBS 가상 스크롤 포함)이 1px 오차 없이 동시 이동
//    2) 다중 행 <thead>(colSpan/rowSpan) 표는 논리 열 인덱스 기반 <colgroup>과 동시 연동
//    3) 접기/펼치기(detail-collapsed · wbs-fold · wbs-w-fold) 전환 시 숨김 열과
//       보이는 열 합계 폭을 자동 재계산하여 헤더·본문 어긋남 원천 차단
//    4) 더블클릭: 해당 열 내용 맞춤 / Shift+더블클릭: 표 전체 기본 너비 초기화
//    5) 간트 좌측 트리(.gantt-tree) 헤더 우측 경계 드래그 리사이즈 연동
//    6) 브라우저 localStorage 저장 (프로젝트 파일 오염 없음) · 인쇄 시 원복
//    7) 구형 Chromium/WebView 하위 호환 (PointerEvent 미지원 시 MouseEvent 폴백)
// =============================================================================
(function (global) {
  "use strict";

  const STORAGE_KEY = "IOSTAR_PM_COL_WIDTHS_V1";
  const GANTT_KEY = "IOSTAR_PM_GANTT_TREE_W_V1";
  const MIN_COL_W = 36;
  const MAX_FIT_W = 520;

  let _fitCtx = null;
  let _printSnap = null;
  let _moPending = 0;

  function loadAll() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return (obj && typeof obj === "object") ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function saveAll(all) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch (e) {}
  }

  function isHiddenEl(el) {
    if (!el) return true;
    const cs = getComputedStyle(el);
    return cs.display === "none" || cs.visibility === "collapse";
  }

  function isVisibleTable(tbl) {
    if (!tbl || !tbl.tHead || !tbl.isConnected) return false;
    if (tbl.dataset.noResize === "1") return false;
    const r = tbl.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function tableKey(tbl) {
    if (tbl.id) return "id:" + tbl.id;
    const pane = tbl.closest(".tab-pane");
    const scope = (pane && pane.id) ? pane.id : "global";
    const cls = Array.prototype.slice.call(tbl.classList)
      .filter(c => c !== "rz" && c !== "rz-fixed" && c !== "detail-collapsed" && c !== "wbs-fold" && c !== "wbs-w-fold" && c !== "wbs-virtual" && c !== "gp-selecting")
      .join(".") || "tbl";
    const all = (pane || document).querySelectorAll("table");
    let idx = 0;
    for (let i = 0; i < all.length; i++) {
      if (all[i] === tbl) { idx = i; break; }
    }
    return scope + ":" + cls + ":" + idx;
  }

  // 헤더 텍스트에서 리사이즈 핸들/상세접기 버튼 등을 제외한 순수 열 식별 키 생성
  function cleanHeaderLabel(th) {
    if (!th) return "#";
    const clone = th.cloneNode(true);
    clone.querySelectorAll(".col-rz, .lt-detail-th-btn, button, svg").forEach(n => n.remove());
    const txt = (clone.textContent || "").replace(/\s+/g, " ").trim().slice(0, 48);
    if (txt) return txt;
    return (th.className || "#").trim().slice(0, 32) || "#";
  }

  // 다중 행 thead(colSpan/rowSpan) 포함 모든 리프(colSpan===1) 헤더와 논리 열 인덱스 추출
  function getLeafHeaders(tbl) {
    const thead = tbl && tbl.tHead;
    if (!thead || !thead.rows || !thead.rows.length) return { multi: false, leaves: [], colCount: 0 };
    const rows = Array.prototype.slice.call(thead.rows);
    const multi = rows.length > 1 || rows.some(tr =>
      Array.prototype.slice.call(tr.cells).some(c => (c.colSpan || 1) > 1 || (c.rowSpan || 1) > 1)
    );
    if (!multi) {
      const cells = Array.prototype.slice.call(rows[0].cells);
      const seen = {};
      const leaves = cells.map((th, idx) => {
        const base = cleanHeaderLabel(th);
        seen[base] = (seen[base] || 0) + 1;
        const key = seen[base] > 1 ? (base + "#" + seen[base]) : base;
        return { th, colIdx: idx, key };
      });
      return { multi: false, leaves, colCount: cells.length };
    }
    // 2D 논리 매트릭스로 각 리프 th의 실제 colIdx 산출
    const grid = [];
    let maxCol = 0;
    for (let r = 0; r < rows.length; r++) {
      if (!grid[r]) grid[r] = [];
      let c = 0;
      const cells = Array.prototype.slice.call(rows[r].cells);
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        while (grid[r][c]) c++;
        const cs = cell.colSpan || 1;
        const rs = cell.rowSpan || 1;
        for (let dr = 0; dr < rs; dr++) {
          if (!grid[r + dr]) grid[r + dr] = [];
          for (let dc = 0; dc < cs; dc++) {
            grid[r + dr][c + dc] = cell;
          }
        }
        c += cs;
        if (c > maxCol) maxCol = c;
      }
    }
    const lastRow = grid[rows.length - 1] || [];
    const seen = {};
    const leaves = [];
    for (let c = 0; c < maxCol; c++) {
      const th = lastRow[c];
      if (!th || (th.colSpan || 1) > 1) continue;
      if (leaves.some(x => x.th === th)) continue;
      const base = cleanHeaderLabel(th);
      seen[base] = (seen[base] || 0) + 1;
      const key = seen[base] > 1 ? (base + "#" + seen[base]) : base;
      leaves.push({ th, colIdx: c, key });
    }
    return { multi: true, leaves, colCount: maxCol };
  }

  function ensureMultiColgroup(tbl, colCount, widths) {
    let cg = tbl.querySelector(":scope > colgroup.rz-colgroup");
    if (!cg) {
      cg = document.createElement("colgroup");
      cg.className = "rz-colgroup";
      tbl.insertBefore(cg, tbl.firstChild);
    }
    while (cg.children.length < colCount) cg.appendChild(document.createElement("col"));
    while (cg.children.length > colCount) cg.lastChild.remove();
    const cols = Array.prototype.slice.call(cg.children);
    if (widths) {
      for (let i = 0; i < cols.length; i++) {
        if (widths[i] > 0) cols[i].style.width = widths[i] + "px";
      }
    }
    return cols;
  }

  function setThWidth(th, w) {
    const px = w + "px";
    th.style.width = px;
    th.style.minWidth = px;
    th.style.maxWidth = px;
  }

  function clearThWidth(th) {
    th.style.width = "";
    th.style.minWidth = "";
    th.style.maxWidth = "";
    th.classList.remove("rz-set");
  }

  // 숨김 열이 뒤늦게 펼쳐질 때 사용할 기본 너비 추정
  function defaultColWidth(th) {
    if (th.dataset.rzDefaultW) {
      const n = parseInt(th.dataset.rzDefaultW, 10);
      if (n >= MIN_COL_W) return n;
    }
    if (th.classList.contains("lt-c-detail") || th.classList.contains("lt-c-title")) return 240;
    if (th.classList.contains("lt-c-action")) return 200;
    if (th.classList.contains("col-fold") || th.classList.contains("col-w-fold")) return 104;
    const labelW = measureText(th, cleanHeaderLabel(th)) + 24;
    return Math.max(76, Math.min(260, Math.ceil(labelW)));
  }

  function measureText(el, txt) {
    const cs = getComputedStyle(el);
    _fitCtx = _fitCtx || document.createElement("canvas").getContext("2d");
    _fitCtx.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const bL = parseFloat(cs.borderLeftWidth) || 0;
    const bR = parseFloat(cs.borderRightWidth) || 0;
    return _fitCtx.measureText(txt || "").width + padL + padR + bL + bR;
  }

  function measureCellNeed(cell) {
    const cs = getComputedStyle(cell);
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + 4;
    const ctrls = Array.prototype.slice.call(
      cell.querySelectorAll("input:not([type='checkbox']):not([type='hidden']), select")
    );
    if (!ctrls.length) {
      const txt = (cell.tagName === "TH") ? cleanHeaderLabel(cell) : (cell.textContent || "").replace(/\s+/g, " ").trim();
      const extraBtns = cell.querySelectorAll("button, .lt-detail-th-btn, .status-tag").length;
      return Math.ceil(measureText(cell, txt) + pad + extraBtns * 24);
    }
    let ctrlW = 0;
    for (let i = 0; i < ctrls.length; i++) {
      const el = ctrls[i];
      let str = "";
      if (el.tagName === "SELECT") {
        str = (el.selectedOptions && el.selectedOptions[0]) ? el.selectedOptions[0].text : "";
      } else if (el.type === "date") {
        str = el.value || "2026-12-31";
      } else {
        str = el.value || el.placeholder || "";
      }
      const extra = el.tagName === "SELECT" ? 26 : (el.type === "date" ? 30 : 12);
      ctrlW += Math.max(measureText(el, str) + extra, 36);
    }
    const others = Array.prototype.slice.call(
      cell.querySelectorAll("button, .wbs-dow, .day-of-week-tag, .lvl-badge, .patch-tgt-chip, .patch-src-badge")
    ).filter(x => !ctrls.some(c => c.contains(x)));
    let otherW = 0;
    for (let i = 0; i < others.length; i++) {
      otherW += (others[i].getBoundingClientRect().width || 18) + 4;
    }
    return Math.ceil(ctrlW + otherW + pad + 6 * Math.max(0, ctrls.length - 1));
  }

  // 현재 보이는 모든 열의 실제 렌더 폭을 한 번에 읽은 뒤 table-layout: fixed + 합계 폭으로 잠금
  // (Read-then-Write 배치로 레이아웃 스래싱 0, 헤더·데이터 그리드 1:1 동시 이동 보장)
  function lockTable(tbl, savedMap) {
    if (!isVisibleTable(tbl)) return false;
    const info = getLeafHeaders(tbl);
    if (!info.leaves.length) return false;

    // 1) Read pass: 보이는 모든 리프 열의 현재 폭 측정
    const measured = [];
    for (let i = 0; i < info.leaves.length; i++) {
      const item = info.leaves[i];
      const hidden = isHiddenEl(item.th);
      const rectW = hidden ? 0 : Math.round(item.th.getBoundingClientRect().width);
      measured.push({ item, hidden, rectW });
    }

    // 2) Write pass: 각 열 목표 폭 계산 + 동시 적용
    let totalW = 0;
    const colWidths = info.multi ? new Array(info.colCount).fill(0) : null;

    for (let i = 0; i < measured.length; i++) {
      const m = measured[i];
      const savedW = (savedMap && savedMap[m.item.key]) ? parseInt(savedMap[m.item.key], 10) : 0;
      if (m.hidden) {
        if (savedW >= MIN_COL_W) {
          setThWidth(m.item.th, savedW);
          m.item.th.classList.add("rz-set");
        }
        continue;
      }
      if (!m.item.th.dataset.rzDefaultW && m.rectW >= MIN_COL_W) {
        m.item.th.dataset.rzDefaultW = String(m.rectW);
      }
      const w = (savedW >= MIN_COL_W) ? savedW : Math.max(MIN_COL_W, m.rectW);
      setThWidth(m.item.th, w);
      if (savedW >= MIN_COL_W) m.item.th.classList.add("rz-set");
      if (colWidths) colWidths[m.item.colIdx] = w;
      totalW += w;
    }

    if (totalW <= 0) return false;
    if (info.multi) ensureMultiColgroup(tbl, info.colCount, colWidths);
    tbl.classList.add("rz-fixed");
    tbl.style.width = totalW + "px";
    return true;
  }

  // 접기/펼치기(detail-collapsed · wbs-fold · wbs-w-fold) 직후 보이는 열 합계 폭 재동기화
  function syncVisibleWidth(tbl) {
    if (!tbl || !tbl.classList.contains("rz-fixed") || !isVisibleTable(tbl)) return;
    const info = getLeafHeaders(tbl);
    if (!info.leaves.length) return;
    const saved = loadAll()[tableKey(tbl)] || {};
    let totalW = 0;
    const colWidths = info.multi ? new Array(info.colCount).fill(0) : null;

    for (let i = 0; i < info.leaves.length; i++) {
      const item = info.leaves[i];
      if (isHiddenEl(item.th)) continue;
      let w = parseInt(item.th.style.width, 10) || 0;
      if (w < MIN_COL_W) {
        const savedW = saved[item.key] ? parseInt(saved[item.key], 10) : 0;
        w = savedW >= MIN_COL_W ? savedW : defaultColWidth(item.th);
        setThWidth(item.th, w);
        if (savedW >= MIN_COL_W) item.th.classList.add("rz-set");
      }
      if (colWidths) colWidths[item.colIdx] = w;
      totalW += w;
    }
    if (info.multi && colWidths) ensureMultiColgroup(tbl, info.colCount, colWidths);
    if (totalW > 0) tbl.style.width = totalW + "px";
  }

  function resetTable(tbl) {
    if (!tbl) return;
    const tk = tableKey(tbl);
    const all = loadAll();
    delete all[tk];
    saveAll(all);
    tbl.classList.remove("rz-fixed");
    tbl.style.width = "";
    const cg = tbl.querySelector(":scope > colgroup.rz-colgroup");
    if (cg) cg.remove();
    if (tbl.tHead) {
      tbl.tHead.querySelectorAll("th").forEach(clearThWidth);
    }
  }

  function autoFitColumn(tbl, leaf) {
    if (!tbl || !leaf || !isVisibleTable(tbl)) return;
    const info = getLeafHeaders(tbl);
    const tk = tableKey(tbl);
    const all = loadAll();
    if (!tbl.classList.contains("rz-fixed")) {
      lockTable(tbl, all[tk] || null);
    }
    const oldW = parseInt(leaf.th.style.width, 10) || Math.round(leaf.th.getBoundingClientRect().width);
    const oldTblW = parseInt(tbl.style.width, 10) || Math.round(tbl.getBoundingClientRect().width);
    let needW = measureCellNeed(leaf.th) + 12;

    const bodies = Array.prototype.slice.call(tbl.tBodies || []);
    const MAX_SCAN = 120; // 대용량 WBS 성능 가드
    let scanned = 0;
    for (let b = 0; b < bodies.length && scanned < MAX_SCAN; b++) {
      const rows = bodies[b].rows;
      for (let r = 0; r < rows.length && scanned < MAX_SCAN; r++) {
        const tr = rows[r];
        if (tr.classList.contains("wbs-vpad") || tr.classList.contains("gp-new-row")) continue;
        let cell = null;
        if (tr.cells.length === info.colCount) {
          cell = tr.cells[leaf.colIdx];
        } else {
          let c = 0;
          for (let ci = 0; ci < tr.cells.length; ci++) {
            const td = tr.cells[ci];
            const cs = td.colSpan || 1;
            if (c === leaf.colIdx && cs === 1) { cell = td; break; }
            c += cs;
            if (c > leaf.colIdx) break;
          }
        }
        if (!cell || (cell.colSpan || 1) > 1 || isHiddenEl(cell)) continue;
        needW = Math.max(needW, measureCellNeed(cell));
        scanned++;
      }
    }
    const nextW = Math.min(MAX_FIT_W, Math.max(MIN_COL_W, Math.ceil(needW)));
    const delta = nextW - oldW;
    setThWidth(leaf.th, nextW);
    leaf.th.classList.add("rz-set");
    const cg = tbl.querySelector(":scope > colgroup.rz-colgroup");
    if (cg && cg.children[leaf.colIdx]) cg.children[leaf.colIdx].style.width = nextW + "px";
    tbl.style.width = Math.max(MIN_COL_W, oldTblW + delta) + "px";

    (all[tk] || (all[tk] = {}))[leaf.key] = nextW;
    saveAll(all);
  }

  function bindHandle(tbl, leaf, h) {
    const stop = e => { e.stopPropagation(); };
    h.addEventListener("click", stop);

    h.addEventListener("dblclick", e => {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        resetTable(tbl);
        if (typeof showToast === "function") showToast("↔ 표의 모든 열 너비를 기본 크기로 초기화했습니다.");
        return;
      }
      autoFitColumn(tbl, leaf);
    });

    const startDrag = (e, usePointer) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const tk = tableKey(tbl);
      const curSaved = loadAll()[tk] || null;
      if (!tbl.classList.contains("rz-fixed")) {
        lockTable(tbl, curSaved);
      }

      const x0 = e.clientX;
      const w0 = parseInt(leaf.th.style.width, 10) || Math.round(leaf.th.getBoundingClientRect().width);
      const tblW0 = parseInt(tbl.style.width, 10) || Math.round(tbl.getBoundingClientRect().width);
      const cg = tbl.querySelector(":scope > colgroup.rz-colgroup");
      const colEl = (cg && cg.children[leaf.colIdx]) ? cg.children[leaf.colIdx] : null;
      let lastW = w0;
      let rafId = 0;
      let pendingX = x0;

      if (usePointer && typeof h.setPointerCapture === "function") {
        try { h.setPointerCapture(e.pointerId); } catch (err) {}
      }
      document.body.classList.add("col-resizing");
      h.classList.add("is-dragging");

      const commitFrame = () => {
        rafId = 0;
        const delta = Math.round(pendingX - x0);
        const nextW = Math.max(MIN_COL_W, w0 + delta);
        if (nextW === lastW) return;
        const actualDelta = nextW - w0;
        lastW = nextW;
        // 헤더(<th>) + (다중행 시 <col>) + 테이블 전체 폭(tbl.style.width)을 같은 프레임에 동시 갱신
        setThWidth(leaf.th, nextW);
        if (colEl) colEl.style.width = nextW + "px";
        tbl.style.width = Math.max(MIN_COL_W, tblW0 + actualDelta) + "px";
      };

      const onMove = ev => {
        pendingX = ev.clientX;
        if (!rafId) rafId = requestAnimationFrame(commitFrame);
      };

      let ended = false;
      const onEnd = () => {
        if (ended) return;
        ended = true;
        if (rafId) { cancelAnimationFrame(rafId); commitFrame(); }
        if (usePointer) {
          global.removeEventListener("pointermove", onMove);
          global.removeEventListener("pointerup", onEnd);
          global.removeEventListener("pointercancel", onEnd);
          if (typeof h.releasePointerCapture === "function") {
            try { h.releasePointerCapture(e.pointerId); } catch (err) {}
          }
        } else {
          global.removeEventListener("mousemove", onMove);
          global.removeEventListener("mouseup", onEnd);
        }
        document.body.classList.remove("col-resizing");
        h.classList.remove("is-dragging");

        if (Math.abs(lastW - w0) < 2) return;
        const all = loadAll();
        (all[tk] || (all[tk] = {}))[leaf.key] = lastW;
        saveAll(all);
        leaf.th.classList.add("rz-set");
      };

      if (usePointer) {
        global.addEventListener("pointermove", onMove);
        global.addEventListener("pointerup", onEnd);
        global.addEventListener("pointercancel", onEnd);
      } else {
        global.addEventListener("mousemove", onMove);
        global.addEventListener("mouseup", onEnd);
      }
    };

    if (typeof global.PointerEvent !== "undefined") {
      h.addEventListener("pointerdown", e => startDrag(e, true));
      h.addEventListener("mousedown", stop);
    } else {
      h.addEventListener("mousedown", e => startDrag(e, false));
    }
  }

  function attachTable(tbl, allSaved) {
    if (!tbl || !tbl.tHead || tbl.dataset.noResize === "1") return;
    const info = getLeafHeaders(tbl);
    if (!info.leaves.length) return;
    const tk = tableKey(tbl);
    const saved = (allSaved || loadAll())[tk];
    tbl.classList.add("rz");

    // 1) 핸들 부착 (Read-then-Write 배치로 리플로우 최소화)
    const adds = [];
    for (let i = 0; i < info.leaves.length; i++) {
      const leaf = info.leaves[i];
      if (leaf.th.querySelector(":scope > .col-rz")) continue;
      const h = document.createElement("span");
      h.className = "col-rz";
      h.setAttribute("aria-hidden", "true");
      h.title = "끌어서 열 너비 조절 · 더블클릭: 내용에 맞춤 · Shift+더블클릭: 표 기본 너비로 초기화";
      bindHandle(tbl, leaf, h);
      adds.push([leaf.th, h]);
    }
    if (adds.length) {
      const needRel = adds.map(pair => getComputedStyle(pair[0]).position === "static");
      for (let i = 0; i < adds.length; i++) {
        if (needRel[i]) adds[i][0].classList.add("rz-rel");
        adds[i][0].appendChild(adds[i][1]);
      }
    }

    // 2) 저장된 너비가 있고 표가 현재 보이는 상태이면 1:1 잠금 복원
    if (saved && Object.keys(saved).length > 0 && isVisibleTable(tbl)) {
      if (!tbl.classList.contains("rz-fixed")) {
        lockTable(tbl, saved);
      } else {
        syncVisibleWidth(tbl);
      }
    }
  }

  // 간트 좌측 트리 헤더·본문 동시 너비 조절 (.gantt-tree)
  function attachGantt(root) {
    const scope = root && root.querySelectorAll ? root : document;
    const wrappers = scope.matches && scope.matches(".gantt-wrapper")
      ? [scope]
      : Array.prototype.slice.call(scope.querySelectorAll(".gantt-wrapper"));
    let savedW = 0;
    try { savedW = parseInt(localStorage.getItem(GANTT_KEY) || "0", 10) || 0; } catch (e) {}

    wrappers.forEach(wrap => {
      const tree = wrap.querySelector(".gantt-tree");
      const head = tree && tree.querySelector(".gantt-tree-head");
      if (!tree || !head) return;
      if (savedW >= 180 && savedW <= 680) {
        wrap.style.setProperty("--gantt-tree-w", savedW + "px");
      }
      if (head.querySelector(":scope > .col-rz")) return;
      const h = document.createElement("span");
      h.className = "col-rz gantt-tree-rz";
      h.setAttribute("aria-hidden", "true");
      h.title = "끌어서 간트 작업목록 너비 조절 · 더블클릭: 기본 너비(340px) 복원";
      h.addEventListener("click", e => e.stopPropagation());
      h.addEventListener("dblclick", e => {
        e.preventDefault(); e.stopPropagation();
        wrap.style.removeProperty("--gantt-tree-w");
        try { localStorage.removeItem(GANTT_KEY); } catch (err) {}
      });
      const startGanttDrag = (e, usePointer) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const x0 = e.clientX;
        const w0 = Math.round(tree.getBoundingClientRect().width) || 340;
        let lastW = w0;
        let rafId = 0;
        let pendingX = x0;
        if (usePointer && typeof h.setPointerCapture === "function") {
          try { h.setPointerCapture(e.pointerId); } catch (err) {}
        }
        document.body.classList.add("col-resizing");
        h.classList.add("is-dragging");
        const commit = () => {
          rafId = 0;
          const nextW = Math.max(180, Math.min(680, w0 + Math.round(pendingX - x0)));
          if (nextW === lastW) return;
          lastW = nextW;
          wrap.style.setProperty("--gantt-tree-w", nextW + "px");
        };
        const onMove = ev => { pendingX = ev.clientX; if (!rafId) rafId = requestAnimationFrame(commit); };
        let ended = false;
        const onEnd = () => {
          if (ended) return;
          ended = true;
          if (rafId) { cancelAnimationFrame(rafId); commit(); }
          if (usePointer) {
            global.removeEventListener("pointermove", onMove);
            global.removeEventListener("pointerup", onEnd);
            global.removeEventListener("pointercancel", onEnd);
            if (typeof h.releasePointerCapture === "function") {
              try { h.releasePointerCapture(e.pointerId); } catch (err) {}
            }
          } else {
            global.removeEventListener("mousemove", onMove);
            global.removeEventListener("mouseup", onEnd);
          }
          document.body.classList.remove("col-resizing");
          h.classList.remove("is-dragging");
          if (Math.abs(lastW - w0) >= 2) {
            try { localStorage.setItem(GANTT_KEY, String(lastW)); } catch (err) {}
          }
        };
        if (usePointer) {
          global.addEventListener("pointermove", onMove);
          global.addEventListener("pointerup", onEnd);
          global.addEventListener("pointercancel", onEnd);
        } else {
          global.addEventListener("mousemove", onMove);
          global.addEventListener("mouseup", onEnd);
        }
      };
      if (typeof global.PointerEvent !== "undefined") {
        h.addEventListener("pointerdown", e => startGanttDrag(e, true));
        h.addEventListener("mousedown", e => e.stopPropagation());
      } else {
        h.addEventListener("mousedown", e => startGanttDrag(e, false));
      }
      head.appendChild(h);
    });
  }

  function apply(root) {
    const scope = root && root.querySelectorAll ? root : document;
    const allSaved = loadAll();
    const tables = (scope.tagName === "TABLE")
      ? [scope]
      : Array.prototype.slice.call(scope.querySelectorAll("table"));
    for (let i = 0; i < tables.length; i++) {
      attachTable(tables[i], allSaved);
    }
    attachGantt(scope);
  }

  function scheduleApply(root) {
    if (_moPending) return;
    _moPending = setTimeout(() => {
      _moPending = 0;
      apply(root || document);
    }, 45);
  }

  function init() {
    if (ColResize._inited) return;
    ColResize._inited = true;
    apply(document);

    if (typeof MutationObserver !== "undefined") {
      // 동적 생성 표(패치, WBS 시트 에디터, 모달, 보고서 표 등)에 자동 부착
      new MutationObserver(muts => {
        for (let i = 0; i < muts.length; i++) {
          const m = muts[i];
          if (m.type === "childList") {
            if (m.target && (m.target.tagName === "THEAD" || m.target.tagName === "TABLE") && m.addedNodes.length) {
              scheduleApply(document);
              return;
            }
            for (let j = 0; j < m.addedNodes.length; j++) {
              const n = m.addedNodes[j];
              if (n.nodeType !== 1) continue;
              if (n.tagName === "TABLE" || n.tagName === "THEAD" || (n.querySelector && (n.querySelector("table") || n.querySelector(".gantt-wrapper")))) {
                scheduleApply(document);
                return;
              }
            }
          }
        }
      }).observe(document.body, { childList: true, subtree: true });

      // 탭 전환 시 새로 표시되는 표의 저장된 너비 복원
      const tabMo = new MutationObserver(muts => {
        for (let i = 0; i < muts.length; i++) {
          const t = muts[i].target;
          if (t && t.classList && t.classList.contains("active")) {
            requestAnimationFrame(() => apply(t));
          }
        }
      });
      document.querySelectorAll(".tab-pane").forEach(p => {
        tabMo.observe(p, { attributes: true, attributeFilter: ["class"] });
      });
    }

    // 인쇄 시 드래그 너비 일시 해제 → 인쇄 후 복원 (!important 없이 깔끔하게)
    global.addEventListener("beforeprint", () => {
      _printSnap = [];
      document.querySelectorAll("table.rz-fixed").forEach(tbl => {
        const thSnaps = Array.prototype.slice.call(tbl.querySelectorAll("thead th")).map(th => ({
          th, w: th.style.width, minW: th.style.minWidth, maxW: th.style.maxWidth
        }));
        const colSnaps = Array.prototype.slice.call(tbl.querySelectorAll(":scope > colgroup.rz-colgroup > col")).map(col => ({
          col, w: col.style.width
        }));
        _printSnap.push({ tbl, tblW: tbl.style.width, thSnaps, colSnaps });
        tbl.classList.remove("rz-fixed");
        tbl.style.width = "";
        thSnaps.forEach(s => { s.th.style.width = ""; s.th.style.minWidth = ""; s.th.style.maxWidth = ""; });
        colSnaps.forEach(s => { s.col.style.width = ""; });
      });
    });
    global.addEventListener("afterprint", () => {
      if (!_printSnap) return;
      _printSnap.forEach(item => {
        item.thSnaps.forEach(s => { s.th.style.width = s.w; s.th.style.minWidth = s.minW; s.th.style.maxWidth = s.maxW; });
        (item.colSnaps || []).forEach(s => { s.col.style.width = s.w; });
        item.tbl.classList.add("rz-fixed");
        item.tbl.style.width = item.tblW;
      });
      _printSnap = null;
    });
  }

  const ColResize = {
    STORAGE_KEY,
    GANTT_KEY,
    MIN_COL_W,
    init,
    apply,
    attachTable,
    attachGantt,
    syncVisibleWidth,
    resetTable,
    resetAll() {
      try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(GANTT_KEY); } catch (e) {}
      document.querySelectorAll("table.rz-fixed").forEach(tbl => resetTable(tbl));
      document.querySelectorAll(".gantt-wrapper").forEach(w => w.style.removeProperty("--gantt-tree-w"));
    }
  };

  global.ColResize = ColResize;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => ColResize.init());
  } else {
    ColResize.init();
  }
})(window);

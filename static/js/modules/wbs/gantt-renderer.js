// =============================================================================
// WBS 간트차트 렌더러
//  - 표시 단위: 주차(WEEK) / 일자(DAY) / 월(MONTH) 공통 타임라인 엔진
//  - 기준일(보고 기준일) 세로선 표시
//  - 프로젝트 마일스톤 표시: 종합 마일스톤은 최상단 행, 서브시스템 마일스톤은 해당 L1 행에 ◆ 표시
// =============================================================================
const GanttRenderer = {
  DAY_MS: 24 * 60 * 60 * 1000,

  _iso(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  },
  _date(s) { return new Date(String(s).slice(0, 10) + "T00:00:00"); },

  // 표시 단위별 머리글 열과 픽셀 환산 정보
  buildTimeline(scaleMode, startDate, endDate, holidays) {
    const cols = [];
    let origin, pxPerDay;
    if (scaleMode === "MONTH") {
      origin = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
      const last = new Date(endDate.getFullYear(), endDate.getMonth() + 1, 0);
      const colW = 96;
      const cur = new Date(origin);
      while (cur <= last && cols.length < 600) {   // 안전 한도만 (50년)
        const y = cur.getFullYear(), m = cur.getMonth() + 1;
        const mEnd = new Date(y, m, 0);
        cols.push({
          width: colW, days: mEnd.getDate(),
          html: `<span class="gh-main u-fs-115">${m}월</span><span class="gh-sub">${y}년</span>`,
          title: `${y}년 ${m}월 (${this._iso(cur)} ~ ${this._iso(mEnd)})`
        });
        cur.setMonth(cur.getMonth() + 1);
      }
      const totalDays = Math.round((last - origin) / this.DAY_MS) + 1;
      const totalWidth = cols.length * colW;
      pxPerDay = totalWidth / totalDays;
      return { cols, origin, pxPerDay, totalWidth };
    }
    if (scaleMode === "WEEK") {
      const wsd = parseInt(projectConfig.weekStartDay, 10);
      const target = isNaN(wsd) ? 1 : wsd;
      origin = new Date(startDate);
      while (origin.getDay() !== target) origin.setDate(origin.getDate() - 1);
      const colW = 72;
      const cur = new Date(origin);
      let w = 1;
      while ((cur <= endDate || cols.length < 6) && cols.length < 1100) {   // 안전 한도만 (약 20년)
        const end = new Date(cur);
        end.setDate(end.getDate() + 6);
        const iso = this._iso(cur);
        cols.push({
          width: colW, days: 7,
          html: `<span class="gh-main u-fs-xs">${w}주차</span><span class="gh-sub">${String(cur.getMonth() + 1).padStart(2, "0")}/${String(cur.getDate()).padStart(2, "0")}(${WBSEngine.getDayOfWeekText(iso)})</span>`,
          title: `${w}주차: ${iso} ~ ${this._iso(end)}`
        });
        cur.setDate(cur.getDate() + 7);
        w++;
      }
      pxPerDay = colW / 7;
      return { cols, origin, pxPerDay, totalWidth: cols.length * colW };
    }
    // DAY
    origin = new Date(startDate);
    const dayW = 26;
    const totalDays = Math.max(30, Math.floor((endDate - startDate) / this.DAY_MS) + 1);
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(origin);
      d.setDate(d.getDate() + i);
      const iso = this._iso(d);
      const dow = d.getDay();
      const isHoliday = (holidays || []).some(h => h.date === iso);
      const dn = WBSEngine.getDayOfWeekText(iso);
      cols.push({
        width: dayW, days: 1,
        cls: `${dow === 0 || dow === 6 ? "weekend" : ""} ${isHoliday ? "holiday" : ""}`,
        html: `<span>${d.getDate()}</span><span class="u-block gantt-day-dn">${dn}</span>`,
        title: `${iso} (${dn}) ${isHoliday ? "(휴일)" : ""}`
      });
    }
    return { cols, origin, pxPerDay: dayW, totalWidth: totalDays * dayW };
  },

  _x(tl, dateStr) {
    return Math.round(((this._date(dateStr) - tl.origin) / this.DAY_MS) * tl.pxPerDay);
  },

  _treeRow(html, level, extraStyle) {
    const row = document.createElement("div");
    row.className = "gantt-row";
    row.style.paddingLeft = `${((level || 1) - 1) * 12 + 8}px`;
    if (extraStyle) row.style.cssText += extraStyle;
    row.innerHTML = html;
    return row;
  },

  // 진척 막대 (B안): 바탕 = 계획 기간, 채움 = 실적 %, ▼ = 기준일 계획 위치, 빗금 = 계획보다 모자란 구간
  //  상위 Task 는 양 끝 꺾쇠가 있는 얇은 요약 막대 (하위 합산 실적으로 채움), % 는 막대 오른쪽에 표시
  _progressBar(task, left, width, st) {
    const p = Math.max(0, Math.min(100, Number(task.pProg) || 0));
    const a = Math.max(0, Math.min(100, Number(task.aProg) || 0));
    const late = st.code === "delayed" || a + 0.5 < p;
    const done = a >= 100;
    const wrap = document.createElement("div");
    wrap.className = "gantt-pbar" + (task.isLeaf ? "" : " summary") + (late ? " late" : "") + (done ? " done" : "");
    wrap.style.left = `${left}px`;
    wrap.style.width = `${width}px`;
    wrap.title = `[${task.system}] ${task.name} (${task.pStart} ~ ${task.pEnd || task.pStart})\n계획: ${p}% | 실적: ${a}% | 상태: ${st.label}${late ? ` (계획보다 ${Math.round(p - a)}%p 부족)` : ""}`;
    wrap.innerHTML = `<i class="gp-fill" style="width:${a}%"></i>` +
      (task.isLeaf && late ? `<i class="gp-gap" style="left:${a}%; width:${p - a}%"></i>` : "") +
      (task.isLeaf && p > 0 && p < 100 ? `<i class="gp-mark" style="left:${p}%"></i>` : "") +
      `<span class="gp-label">${a}%${task.isLeaf ? ` / 계획 ${p}%${late ? ` (−${Math.round(p - a)}%p)` : ""}` : ""}</span>`;
    return wrap;
  },

  // 칸 경계선은 줄 배경 무늬 하나로 (.gantt-crow — 칸 폭은 --gantt-col-w). 예전에는 칸마다 선 요소를 줄마다 만들어
  //  주 단위 · 1,000줄이면 선만 6만 개 — 화면을 열 때 몇 초씩 걸림
  _chartRow(tl) {
    const row = document.createElement("div");
    row.className = "gantt-row gantt-crow";
    row.style.width = `${tl.totalWidth}px`;
    row.style.position = "relative";
    return row;
  },

  // 마일스톤 ◆ 표시
  _milestoneMarker(tl, ms, isIntegrated) {
    const el = document.createElement("div");
    const x = this._x(tl, ms.date);
    const done = ms.date <= (projectConfig.reportDate || "");
    el.className = "gantt-pm-milestone" + (isIntegrated ? " integrated" : "");
    el.style.left = `${x - 7}px`;
    el.title = `[${isIntegrated ? "종합" : ms.scope} 마일스톤] ${ms.name} (${ms.date})${ms.desc ? "\n" + ms.desc : ""}`;
    el.innerHTML = `<span class="gantt-pm-diamond${done ? " passed" : ""}">◆</span><span class="gantt-pm-label">${escapeHtml(ms.name)}</span>`;
    return el;
  },

  V_THRESHOLD: 200,
  V_BUFFER: 20,
  // Task 한 줄: [왼쪽 목록 줄, 차트 줄] — 마우스를 올리면 두 줄을 함께 강조
  _taskRows(task, ctx) {
    const { tl, predWarn, blShow, bySystem } = ctx;
      const trow = this._treeRow(`
        <span class="lvl-badge lvl-${task.level}">L${task.level}</span>
        <span class="u-fs-xs u-c-muted u-mr-4">[${escapeHtml(task.id)}]</span>
        <span class="gantt-tree-name${task.level <= 2 ? " strong" : ""}" title="${escapeHtml(task.name)}">${escapeHtml(task.name)}</span>`, task.level);

      const row = this._chartRow(tl);
      if (task.pStart) {
        const pEnd = task.pEnd || task.pStart;
        const left = Math.max(0, this._x(tl, task.pStart));
        const width = Math.max(18, this._x(tl, pEnd) + Math.round(tl.pxPerDay) - left - 2);
        const st = WBSEngine.getTaskStatus(task, projectConfig.reportDate);
        const color = st.code === "completed" ? "var(--success)" : st.code === "delayed" ? "var(--danger)" : st.code === "progress" ? "var(--accent)" : "var(--primary)";
        const isPoint = task.isLeaf && task.pStart === pEnd;
        if (isPoint || (task.name || "").includes("마일스톤")) {
          const ms = document.createElement("div");
          ms.className = "gantt-milestone";
          ms.style.left = `${left + 3}px`;
          ms.title = `[마일스톤 Task] ${task.name} (${task.pStart})`;
          row.appendChild(ms);
        } else {
          row.appendChild(this._progressBar(task, left, width, st));
        }
        if (predWarn.has(task)) {
          const dot = document.createElement("div");
          dot.className = "gantt-pred-dot";
          dot.style.left = `${Math.max(0, left - 5)}px`;
          dot.title = "⛓ " + WbsStatusView.tip(predWarn.get(task));
          row.appendChild(dot);
        }
        // 기준선: 계획 막대 아래 얇은 선 (기준선 확정 뒤에만 — modules/wbs/baseline.js)
        //  기준선 일정은 연한 막대, 기준선 종료 뒤로 밀린 기간은 빨간 막대 + "+N일"
        if (blShow && task.bStart && task.bEnd) {
          const bl = document.createElement("div"), bx = Math.max(0, this._x(tl, task.bStart));
          const v = Baseline.varOf(task, projectConfig);
          const tip = I18N.tf("기준선 {s} ~ {e}", { s: task.bStart, e: task.bEnd }) + (v ? ` (${v > 0 ? "+" : ""}${v}${I18N.t("일")})` : "");
          bl.className = "gantt-bline";
          bl.style.left = `${bx}px`;
          const bEndX = this._x(tl, task.bEnd) + Math.round(tl.pxPerDay);
          bl.style.width = `${Math.max(4, bEndX - bx - 2)}px`;
          bl.title = tip;
          row.appendChild(bl);
          if (v > 0 && task.pEnd) {
            const sl = document.createElement("div");
            sl.className = "gantt-bslip";
            sl.style.left = `${bEndX - 2}px`;
            sl.style.width = `${Math.max(3, this._x(tl, task.pEnd) + Math.round(tl.pxPerDay) - bEndX)}px`;
            sl.title = tip;
            sl.innerHTML = `<span>+${v}${I18N.t("일")}</span>`;
            row.appendChild(sl);
          }
        }
      }
      // 서브시스템 마일스톤은 해당 서브시스템 L1 행에 표시
      if (task.level === 1 && bySystem.has(task.system)) {
        bySystem.get(task.system).forEach(m => row.appendChild(this._milestoneMarker(tl, m, false)));
      }
      const on = () => { trow.classList.add("gantt-row-hover"); row.classList.add("gantt-row-hover"); };
      const off = () => { trow.classList.remove("gantt-row-hover"); row.classList.remove("gantt-row-hover"); };
      [trow, row].forEach(el => { el.addEventListener("mouseenter", on); el.addEventListener("mouseleave", off); });
      return [trow, row];
  },
  // 보이는 줄만 다시 그림 (스크롤 · 처음 그릴 때)
  _vdraw(force) {
    const v = this._v;
    if (!v || !v.on || !v.wrap.isConnected) return;
    const rowH = v.rowH || 30;
    const headH = v.tree.firstElementChild ? v.tree.firstElementChild.offsetHeight : 36;
    const top = Math.max(0, v.wrap.scrollTop - headH);
    const n = v.list.length;
    const vFirst = Math.floor(top / rowH), vLast = Math.min(n, Math.ceil((top + (v.wrap.clientHeight || window.innerHeight)) / rowH));
    const [f0, l0] = v.range;
    // 보이는 줄이 이미 그린 범위 안쪽이면 다시 그리지 않음 (휠 한 칸마다 다시 그리면 스크롤이 끊김)
    if (!force && f0 >= 0 && vFirst >= (f0 === 0 ? 0 : f0 + 4) && vLast <= (l0 === n ? n : l0 - 4)) return;
    const first = Math.max(0, vFirst - this.V_BUFFER), last = Math.min(n, vLast + this.V_BUFFER);
    if (!force && first === f0 && last === l0) return;
    v.range = [first, last];
    [v.tree, v.rows].forEach((box, k) => {
      let el = v.padT[k].nextSibling;
      while (el && el !== v.padB[k]) { const nx = el.nextSibling; el.remove(); el = nx; }
    });
    const ft = document.createDocumentFragment(), fc = document.createDocumentFragment();
    v.list.slice(first, last).forEach(task => { const [t, c] = this._taskRows(task, v.ctx); ft.appendChild(t); fc.appendChild(c); });
    v.tree.insertBefore(ft, v.padB[0]); v.rows.insertBefore(fc, v.padB[1]);
    v.padT.forEach(p => { p.style.height = (first * rowH) + "px"; });
    v.padB.forEach(p => { p.style.height = ((n - last) * rowH) + "px"; });
    if (!v.rowH) {
      const r = v.padT[0].nextElementSibling;
      if (r && r.offsetHeight) { v.rowH = r.offsetHeight; this._vdraw(true); }
    }
  },

  render(wbsData, holidays) {
    const tree = document.getElementById("ganttTreeList");
    const header = document.getElementById("ganttHeaderDays");
    const rows = document.getElementById("ganttRowsContainer");
    if (!tree || !header || !rows) return;
    tree.innerHTML = "";
    header.innerHTML = "";
    rows.innerHTML = "";

    const val = (id, def) => { const el = document.getElementById(id); return el && el.value ? el.value : def; };
    const dFilter = val("ganttDomainFilter", "ALL");
    const sysFilter = val("ganttSubsystemFilter", "ALL");
    const maxLvl = parseInt(val("ganttMaxLevelFilter", "5"), 10) || 5;
    const scaleMode = val("ganttScaleFilter", "WEEK");

    const isIso = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.trim());
    let minIso = isIso(projectConfig.projectStartDate) ? projectConfig.projectStartDate.trim() : "";
    let maxIso = isIso(projectConfig.projectEndDate) ? projectConfig.projectEndDate.trim() : "";
    (wbsData || []).forEach(t => {
      if (!t) return;
      if (isIso(t.pStart) && (!minIso || t.pStart < minIso)) minIso = t.pStart;
      if (isIso(t.pEnd) && (!maxIso || t.pEnd > maxIso)) maxIso = t.pEnd;
      if (isIso(t.aStart) && (!minIso || t.aStart < minIso)) minIso = t.aStart;
      if (isIso(t.aEnd) && (!maxIso || t.aEnd > maxIso)) maxIso = t.aEnd;
    });
    const yr = new Date().getFullYear();
    const startDate = this._date(minIso || `${yr}-01-01`);
    const endDate = this._date(maxIso && (!minIso || maxIso >= minIso) ? maxIso : `${yr}-12-31`);
    const tl = this.buildTimeline(scaleMode, startDate, endDate, holidays);

    header.style.width = `${tl.totalWidth}px`;
    rows.style.setProperty("--gantt-col-w", `${(tl.cols[0] || { width: 72 }).width}px`);
    // 목록 머리글 (차트 머리글과 높이를 맞춰 행 위치 정렬)
    const head = document.createElement("div");
    head.className = "gantt-tree-head";
    head.textContent = "📋 WBS 목록";
    tree.appendChild(head);
    if (typeof ColResize !== "undefined") ColResize.attachGantt(tree.parentElement || document);
    const pane = document.getElementById("ganttPane");
    if (pane) pane.style.width = `${tl.totalWidth}px`;
    tl.cols.forEach(c => {
      const col = document.createElement("div");
      col.className = `gantt-day-col ${c.cls || ""}`;
      col.style.width = `${c.width}px`;
      col.style.minWidth = `${c.width}px`;
      col.style.lineHeight = "16px";
      col.style.paddingTop = "2px";
      col.innerHTML = c.html;
      col.title = c.title;
      header.appendChild(col);
    });

    // 기준선 보기 · 밀린 Task만 (밀린 Task = 계획 종료가 기준선 종료보다 늦은 최하위 Task, 그 상위 Task 도 함께)
    const chk = id => { const el = document.getElementById(id); return !el || el.checked; };
    const hasBl = !!Baseline.current(projectConfig);
    const blShow = hasBl && chk("ganttBlShow");
    const slipOnly = hasBl && (document.getElementById("ganttBlSlip") || {}).checked;
    const slipped = slipOnly ? wbsData.filter(t => t.isLeaf && (Baseline.varOf(t, projectConfig) || 0) > 0) : [];
    const keep = slipOnly ? new Set(wbsData.filter(t => slipped.some(x => x === t || String(x.id).startsWith(t.id + ".")))) : null;
    BaselineUI.ganttBar();
    const filtered = wbsData.filter(t => {
      if (dFilter !== "ALL" && WBSEngine.getSubsystemDomain(t.system) !== dFilter) return false;
      if (sysFilter !== "ALL" && t.system !== sysFilter) return false;
      if (keep && !keep.has(t)) return false;
      return (t.level || 1) <= maxLvl;
    });

    // 마일스톤
    const milestones = (projectConfig.milestones || []).filter(m => m && m.date && m.name);
    const integrated = milestones.filter(m => !m.scope || m.scope === "ALL");
    const bySystem = new Map();
    milestones.filter(m => m.scope && m.scope !== "ALL").forEach(m => {
      if (!bySystem.has(m.scope)) bySystem.set(m.scope, []);
      bySystem.get(m.scope).push(m);
    });

    if (integrated.length && sysFilter === "ALL") {
      tree.appendChild(this._treeRow(
        `<span class="lvl-badge gantt-ms-badge">MS</span>
         <span class="u-bold gantt-ms-title">🏁 프로젝트 종합 마일스톤 (${integrated.length})</span>`, 1, ""));
      tree.lastChild.classList.add("gantt-ms-row"); // 아래로 스크롤해도 마일스톤 행은 머리글 아래에 고정
      const row = this._chartRow(tl);
      row.classList.add("gantt-ms-row");
      row.style.position = "";   // 줄 공통의 position: relative 를 빼야 .gantt-ms-row 의 고정(sticky)이 먹음 — 왼쪽 목록과 같이 머리글 아래 고정
      integrated.forEach(m => row.appendChild(this._milestoneMarker(tl, m, true)));
      rows.appendChild(row);
    }

    // 선행 Task 경고: 막대 왼쪽 끝에 주황 점 (연결선은 그리지 않음)
    const predWarn = WBSEngine.predWarnings(wbsData, projectConfig.reportDate);
    const ctx = { tl, predWarn, blShow, bySystem };
    // 줄이 많으면 보이는 줄만 그림 (WBS 표와 같은 방식) — 위 · 아래 빈 칸 높이로 스크롤 막대를 전체 줄 수에 맞춤
    const v = this._v = { list: filtered, ctx, tree, rows, wrap: tree.parentElement, range: [-1, -1], on: filtered.length > this.V_THRESHOLD && !!tree.parentElement };
    if (!v.on) {
      filtered.forEach(task => { const [t, c] = this._taskRows(task, ctx); tree.appendChild(t); rows.appendChild(c); });
    } else {
      const sp = () => { const d = document.createElement("div"); d.className = "gantt-vpad"; return d; };
      v.padT = [sp(), sp()]; v.padB = [sp(), sp()];
      tree.appendChild(v.padT[0]); tree.appendChild(v.padB[0]);
      rows.appendChild(v.padT[1]); rows.appendChild(v.padB[1]);
      if (!v.wrap.dataset.vBound) {
        v.wrap.dataset.vBound = "1";
        v.wrap.addEventListener("scroll", () => {
          if (this._raf) return;
          this._raf = requestAnimationFrame(() => { this._raf = 0; this._vdraw(); });
        }, { passive: true });
      }
      this._vdraw(true);
    }
    if (tree.parentElement) tree.parentElement.classList.toggle("wbs-vbox", v.on);

    // 기준일 세로선 (머리글 + 전체 행)
    const rep = projectConfig.reportDate;
    if (rep) {
      const x = this._x(tl, rep) + Math.round(tl.pxPerDay / 2);
      if (x >= 0 && x <= tl.totalWidth) {
        rows.style.position = "relative";
        const line = document.createElement("div");
        line.className = "gantt-report-line";
        line.style.left = `${x}px`;
        line.title = `기준일: ${rep}`;
        rows.appendChild(line);
        const tag = document.createElement("div");
        tag.className = "gantt-report-tag";
        tag.style.left = `${x}px`;
        tag.textContent = `기준일 ${rep.slice(5).replace("-", "/")}`;
        header.appendChild(tag);
        // 처음 표시할 때 기준일이 화면 가운데 오도록 자동 스크롤 (목록·차트는 하나의 스크롤 영역)
        const wrap = tree.parentElement;
        if (wrap && !wrap.dataset.userScrolled) {
          wrap.scrollLeft = Math.max(0, x + tree.offsetWidth - wrap.clientWidth / 2);
          if (!wrap.dataset.scrollBound) {
            wrap.dataset.scrollBound = "1";
            wrap.addEventListener("wheel", () => { wrap.dataset.userScrolled = "1"; }, { passive: true });
            wrap.addEventListener("mousedown", () => { wrap.dataset.userScrolled = "1"; });
          }
        }
      }
    }
  }
};

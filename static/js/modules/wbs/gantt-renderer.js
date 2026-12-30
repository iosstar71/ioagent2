// =============================================================================
// WBS 간트차트 렌더러
//  - 표시 단위: 자동(AUTO — 보는 기간에 맞춤) / 분기(QUARTER) / 월(MONTH) / 주차(WEEK) / 일자(DAY) 공통 타임라인 엔진
//  - 머리글 두 줄: 위 = 연도(일자 단위는 연 · 월), 아래 = 칸 / 보기 범위: 전체 · 연도 · 기준일 ±6개월
//  - 기준일(보고 기준일) 세로선 표시
//  - 프로젝트 마일스톤 표시: 종합 마일스톤은 최상단 행, 서브시스템 마일스톤은 해당 L1 행에 ◆ 표시
// =============================================================================
const GanttRenderer = {
  DAY_MS: 24 * 60 * 60 * 1000,

  _iso(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  },

  _date(s) { return new Date(String(s).slice(0, 10) + "T00:00:00"); },

  // 자동 단위: 보는 기간이 1년 남짓이면 주, 3년까지 월, 그보다 길면 분기
  autoScale(startDate, endDate) {
    const days = (endDate - startDate) / this.DAY_MS;
    return days <= 400 ? "WEEK" : days <= 1100 ? "MONTH" : "QUARTER";
  },

  // 보기 범위 → [시작, 끝] (ALL 이면 null). NEAR = 기준일 ±6개월, Y2026 = 그 해
  rangeOf(range, reportDate) {
    if (/^Y\d{4}$/.test(range || "")) return [`${range.slice(1)}-01-01`, `${range.slice(1)}-12-31`];
    if (range === "NEAR") {
      const base = this._date(reportDate || this._iso(new Date()));
      const move = n => {   // 없는 날짜(2월 31일)는 그 달의 마지막 날로
        const y = base.getFullYear(), m = base.getMonth() + n;
        return this._iso(new Date(y, m, Math.min(base.getDate(), new Date(y, m + 1, 0).getDate())));
      };
      return [move(-6), move(6)];
    }
    return null;
  },

  // 위 머리줄(연도 — 일자 단위는 연 · 월): 같은 값이 이어지는 칸을 한 묶음으로
  bands(cols) {
    const out = [];
    cols.forEach(c => {
      const last = out[out.length - 1];
      if (last && last.key === c.band) last.n++;
      else out.push({ key: c.band, n: 1 });
    });
    return out;
  },

  // 표시 단위별 머리글 열과 픽셀 환산 정보 (starts: 월 · 분기 칸이 시작하는 날들 — 칸마다 날 수가 달라 칸 안에서 비례로 놓음)
  buildTimeline(scaleMode, startDate, endDate, holidays) {
    const cols = [];
    let origin, pxPerDay;
    if (scaleMode === "QUARTER") {
      origin = new Date(startDate.getFullYear(), Math.floor(startDate.getMonth() / 3) * 3, 1);
      const last = new Date(endDate.getFullYear(), Math.floor(endDate.getMonth() / 3) * 3 + 3, 0);
      const colW = 120;
      const cur = new Date(origin), starts = [];
      while (cur <= last && cols.length < 200) {   // 안전 한도만 (50년)
        starts.push(new Date(cur));
        const y = cur.getFullYear(), q = Math.floor(cur.getMonth() / 3) + 1;
        const qEnd = new Date(y, q * 3, 0);
        cols.push({
          width: colW, band: I18N.tf("{y}년", { y }),
          html: `<span class="gh-main">Q${q}</span><span class="gh-sub">${q * 3 - 2}~${q * 3}${I18N.t("월")}</span>`,
          title: `${y} Q${q} (${this._iso(cur)} ~ ${this._iso(qEnd)})`
        });
        cur.setMonth(cur.getMonth() + 3);
      }
      const totalDays = Math.round((last - origin) / this.DAY_MS) + 1;
      const totalWidth = cols.length * colW;
      starts.push(cur);
      return { cols, origin, pxPerDay: totalWidth / totalDays, totalWidth, starts, colW };
    }
    if (scaleMode === "MONTH") {
      origin = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
      const last = new Date(endDate.getFullYear(), endDate.getMonth() + 1, 0);
      const colW = 96;
      const cur = new Date(origin), starts = [];
      while (cur <= last && cols.length < 600) {   // 안전 한도만 (50년)
        starts.push(new Date(cur));
        const y = cur.getFullYear(), m = cur.getMonth() + 1;
        const mEnd = new Date(y, m, 0);
        cols.push({
          width: colW, days: mEnd.getDate(), band: I18N.tf("{y}년", { y }),
          html: `<span class="gh-main">${m}월</span>`,
          title: `${y}년 ${m}월 (${this._iso(cur)} ~ ${this._iso(mEnd)})`
        });
        cur.setMonth(cur.getMonth() + 1);
      }
      const totalDays = Math.round((last - origin) / this.DAY_MS) + 1;
      const totalWidth = cols.length * colW;
      pxPerDay = totalWidth / totalDays;
      starts.push(cur);
      return { cols, origin, pxPerDay, totalWidth, starts, colW };
    }
    if (scaleMode === "WEEK") {
      const wsd = parseInt(projectConfig.weekStartDay, 10);
      const target = isNaN(wsd) ? 1 : wsd;
      origin = new Date(startDate);
      while (origin.getDay() !== target) origin.setDate(origin.getDate() - 1);
      const colW = 72;
      const cur = new Date(origin);
      while ((cur <= endDate || cols.length < 6) && cols.length < 1100) {   // 안전 한도만 (약 20년)
        const end = new Date(cur);
        end.setDate(end.getDate() + 6);
        const iso = this._iso(cur), w = WeekFmt.label(iso);   // 주차 표시는 다른 화면 · 보고서와 같은 설정(기본정보 > 주차 표시 방식)
        cols.push({
          width: colW, days: 7, band: I18N.tf("{y}년", { y: cur.getFullYear() }),
          html: `<span class="gh-main u-fs-xs">${escapeHtml(w)}</span><span class="gh-sub">${String(cur.getMonth() + 1).padStart(2, "0")}/${String(cur.getDate()).padStart(2, "0")}(${WBSEngine.getDayOfWeekText(iso)})</span>`,
          title: `${w}: ${iso} ~ ${this._iso(end)}`
        });
        cur.setDate(cur.getDate() + 7);
      }
      pxPerDay = colW / 7;
      return { cols, origin, pxPerDay, totalWidth: cols.length * colW };
    }
    // DAY
    origin = new Date(startDate);
    const dayW = 26;
    const totalDays = Math.max(30, Math.round((endDate - startDate) / this.DAY_MS) + 1);
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(origin);
      d.setDate(d.getDate() + i);
      const iso = this._iso(d);
      const dow = d.getDay();
      const isHoliday = (holidays || []).some(h => h.date === iso);
      const dn = WBSEngine.getDayOfWeekText(iso);
      cols.push({
        width: dayW, days: 1, band: I18N.tf("{y}년 {m}월", { y: d.getFullYear(), m: d.getMonth() + 1 }),
        cls: `${dow === 0 || dow === 6 ? "weekend" : ""} ${isHoliday ? "holiday" : ""}`,
        html: `<span>${d.getDate()}</span><span class="u-block gantt-day-dn">${dn}</span>`,
        title: `${iso} (${dn}) ${isHoliday ? "(휴일)" : ""}`
      });
    }
    return { cols, origin, pxPerDay: dayW, totalWidth: totalDays * dayW };
  },

  // 그날이 시작하는 자리 (px) — 월 · 분기 단위는 그 칸의 날 수로 나눠, 7월 1일이 6월 칸에 걸치지 않게
  _x(tl, dateStr) {
    const d = this._date(dateStr), st = tl.starts;
    if (st && d >= st[0] && d < st[st.length - 1]) {
      let i = Math.min(st.length - 2, Math.floor((d - st[0]) / this.DAY_MS / (tl.colW / tl.pxPerDay)));
      while (d < st[i]) i--;
      while (d >= st[i + 1]) i++;
      return Math.round((i + (d - st[i]) / (st[i + 1] - st[i])) * tl.colW);
    }
    return Math.round(((this._date(dateStr) - tl.origin) / this.DAY_MS) * tl.pxPerDay);
  },

  // 그날이 끝나는 자리 (px) = 다음 날이 시작하는 자리
  _xEnd(tl, dateStr) { return this._x(tl, DayUtil.addDays(dateStr, 1)); },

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
    const late = st.code === "delayed", lack = a + 0.5 < p;   // 빨강은 지연 판정만 (WBS 표 · 현황과 같게), 계획보다 모자란 구간은 빗금으로
    const done = a >= 100;
    const wrap = document.createElement("div");
    wrap.className = "gantt-pbar" + (task.isLeaf ? "" : " summary") + (late ? " late" : "") + (done ? " done" : "");
    wrap.style.left = `${left}px`;
    wrap.style.width = `${width}px`;
    wrap.title = `[${task.system}] ${task.name} (${task.pStart} ~ ${task.pEnd || task.pStart})\n`
      + I18N.tf("계획: {p}% | 실적: {a}% | 상태: {s}", { p: Metrics.f1(p), a: Metrics.f1(a), s: I18N.t(st.label) }) + (lack ? ` (${I18N.tf("계획보다 {n}%p 부족", { n: Metrics.f1(p - a) })})` : "");
    wrap.innerHTML = `<i class="gp-fill" style="width:${a}%"></i>` +
      (task.isLeaf && lack ? `<i class="gp-gap" style="left:${a}%; width:${p - a}%"></i>` : "") +
      (task.isLeaf && p > 0 && p < 100 ? `<i class="gp-mark" style="left:${p}%"></i>` : "") +
      `<span class="gp-label">${Metrics.f1(a)}%${task.isLeaf ? ` / 계획 ${Metrics.f1(p)}%${lack ? ` (−${Metrics.f1(p - a)}%p)` : ""}` : ""}</span>`;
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
    el.title = I18N.tf("[{s} 마일스톤] {n} ({d})", { s: isIntegrated ? I18N.t("종합") : ms.scope, n: ms.name, d: ms.date }) + (ms.desc ? "\n" + ms.desc : "");
    el.innerHTML = `<span class="gantt-pm-diamond${done ? " passed" : ""}">◆</span><span class="gantt-pm-label" data-i18n-skip>${escapeHtml(ms.name)}</span>`;
    return el;
  },

  // 기준선: 계획 막대 아래 얇은 선 (기준선 확정 뒤에만 — modules/wbs/baseline.js)
  //  기준선 일정은 연한 막대, 기준선 종료 뒤로 밀린 기간은 빨간 막대 + "+N일"
  _baseBars(row, task, tl) {
    if (!task.bStart || !task.bEnd) return;
    const bl = document.createElement("div"), bx = this._x(tl, task.bStart), bEndX = this._xEnd(tl, task.bEnd), v = Baseline.varOf(task, projectConfig);
    const tip = I18N.tf("기준선 {s} ~ {e}", { s: task.bStart, e: task.bEnd }) + (v ? ` (${v > 0 ? "+" : ""}${v}${I18N.t("일")})` : "");
    bl.className = "gantt-bline";
    bl.style.left = `${bx}px`;
    bl.style.width = `${Math.max(4, bEndX - bx - 2)}px`;
    bl.title = tip;
    row.appendChild(bl);
    if (!(v > 0 && task.pEnd)) return;
    const sl = document.createElement("div");
    sl.className = "gantt-bslip";
    sl.style.left = `${bEndX - 2}px`;
    sl.style.width = `${Math.max(3, this._xEnd(tl, task.pEnd) - bEndX)}px`;
    sl.title = tip;
    sl.innerHTML = `<span>+${v}${I18N.t("일")}</span>`;
    row.appendChild(sl);
  },
  // 실제 일정 [시작, 끝, 끝났나] — 진행 중이면 기준일까지, 시작하지 않았으면 null (끝난 날은 Metrics.taskDoneDay: 실적 100% 만)
  actualSpan(task, rep) {
    if (!this._isIso(task.aStart) || !Metrics.taskStarted(task)) return null;
    const done = Metrics.taskDoneDay(task), end = done || rep || task.aStart;
    return [task.aStart, end > task.aStart ? end : task.aStart, !!done];
  },
  // 실제 일정 선: 계획 막대와 기준선 사이 (「실제 일정 보기」를 켰을 때만)
  _actualBar(row, task, tl) {
    const span = this.actualSpan(task, projectConfig.reportDate);
    if (!span) return;
    const el = document.createElement("div"), x = this._x(tl, span[0]);
    el.className = "gantt-aline" + (span[2] ? " done" : "");
    el.style.left = `${x}px`;
    el.style.width = `${Math.max(4, this._xEnd(tl, span[1]) - x - 2)}px`;
    el.title = span[2] ? I18N.tf("실제 {s} ~ {e}", { s: span[0], e: span[1] }) + (task.aEnd ? "" : ` (${I18N.t("실제 종료일을 적지 않아 계획 종료일로 표시")})`)
      : I18N.tf("실제 {s} ~ 진행 중 (기준일 {e} 까지)", { s: span[0], e: span[1] });
    row.appendChild(el);
  },

  V_THRESHOLD: 200,
  V_BUFFER: 20,
  // Task 한 줄: [왼쪽 목록 줄, 차트 줄] — 마우스를 올리면 두 줄을 함께 강조
  _taskRows(task, ctx) {
    const { tl, predWarn, blShow, actShow, bySystem } = ctx;
      const trow = this._treeRow(`
        <span class="lvl-badge lvl-${task.level}" data-gid="${escapeAttr(task.id)}">L${task.level}</span>
        <span class="u-fs-xs u-c-muted u-mr-4">[${escapeHtml(task.id)}]</span>
        <span class="gantt-tree-name${task.level <= 2 ? " strong" : ""}" title="${escapeHtml(task.name)}" data-i18n-skip>${escapeHtml(task.name)}</span>`, task.level);

      const row = this._chartRow(tl);
      if (task.pStart) {
        // 보기 범위보다 먼저 시작한 막대도 제자리(왼쪽 바깥)부터 그림 — 줄이 범위 밖을 잘라 보임. 0 에 맞추면 실적 % 위치가 틀어짐
        const pEnd = task.pEnd || task.pStart;
        const left = this._x(tl, task.pStart);
        const width = Math.max(18, this._xEnd(tl, pEnd) - left - 2);
        const st = WBSEngine.getTaskStatus(task, projectConfig.reportDate);
        const isPoint = task.isLeaf && task.pStart === pEnd;
        if (isPoint) {   // 하루짜리 Task 는 ◆
          const ms = document.createElement("div");
          ms.className = "gantt-milestone" + (st.code === "delayed" ? " late" : st.code === "completed" ? " done" : "");
          ms.style.left = `${left + 3}px`;
          ms.title = `[마일스톤 Task] ${task.name} (${task.pStart}) · ${st.label}`;
          row.appendChild(ms);
        } else {
          row.appendChild(this._progressBar(task, left, width, st));
        }
        if (predWarn.has(task)) {
          const dot = document.createElement("div");
          dot.className = "gantt-pred-dot";
          dot.style.left = `${left < 0 ? left - 5 : Math.max(0, left - 5)}px`;
          dot.title = "⛓ " + WbsStatusView.tip(predWarn.get(task));
          row.appendChild(dot);
        }
        if (blShow) this._baseBars(row, task, tl);
      }
      if (actShow) this._actualBar(row, task, tl);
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
    const [vFirst, vLast] = VList.view(top, v.wrap.clientHeight || window.innerHeight, rowH, n);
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

  _isIso(s) { return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.trim()); },

  // 차트가 담을 기간 — 프로젝트 기간 + 그 밖으로 나간 Task · 기준선 · 마일스톤, 끝을 넘긴 기준일 (빼면 차트 밖에 그려져 보이지 않음)
  _projectRange(wbsData) {
    let minIso = this._isIso(projectConfig.projectStartDate) ? projectConfig.projectStartDate.trim() : "";
    let maxIso = this._isIso(projectConfig.projectEndDate) ? projectConfig.projectEndDate.trim() : "";
    (wbsData || []).forEach(t => {
      if (!t) return;
      [t.pStart, t.aStart, t.bStart].forEach(d => { if (this._isIso(d) && (!minIso || d < minIso)) minIso = d; });
      [t.pStart, t.pEnd, t.aEnd, t.bEnd].forEach(d => { if (this._isIso(d) && (!maxIso || d > maxIso)) maxIso = d; });
    });
    (projectConfig.milestones || []).forEach(m => {
      if (!m || !m.name || !this._isIso(m.date)) return;
      if (!minIso || m.date < minIso) minIso = m.date;
      if (!maxIso || m.date > maxIso) maxIso = m.date;
    });
    const rep = projectConfig.reportDate;
    if (maxIso && this._isIso(rep) && rep > maxIso) maxIso = rep;
    const yr = new Date().getFullYear();
    const projStart = this._date(minIso || `${yr}-01-01`);
    const projEnd = this._date(maxIso && (!minIso || maxIso >= minIso) ? maxIso : `${yr}-12-31`);
    return { projStart, projEnd };
  },

  // 왼쪽 목록 머리 · 오른쪽 날짜 머리줄
  _drawHead(tree, tl, header) {
    // 목록 머리글 (차트 머리글과 높이를 맞춰 행 위치 정렬)
    const head = document.createElement("div");
    head.className = "gantt-tree-head";
    head.textContent = "📋 WBS 목록";
    tree.appendChild(head);
    ColResize.attachGantt(tree.parentElement || document);
    const pane = document.getElementById("ganttPane");
    if (pane) pane.style.width = `${tl.totalWidth}px`;
    const bandRow = document.createElement("div"), colRow = document.createElement("div");
    bandRow.className = "gantt-hband";
    colRow.className = "gantt-hcols";
    this.bands(tl.cols).forEach(b => {
      const el = document.createElement("div");
      el.className = "gantt-band";
      el.style.setProperty("--n", b.n);   // 칸 수 × 칸 폭 (CSS)
      el.appendChild(document.createElement("span")).textContent = b.key;
      bandRow.appendChild(el);
    });
    colRow.innerHTML = tl.cols.map(c => `<div class="gantt-day-col ${c.cls || ""}" title="${escapeAttr(c.title)}">${c.html}</div>`).join("");
    header.appendChild(bandRow);
    header.appendChild(colRow);
  },

  // 고른 조건(도메인 · 서브시스템 · 레벨 · 기준선 밀림 · 보기 범위)에 맞는 Task
  _filterTasks(wbsData, win, dFilter, sysFilter, maxLvl) {
    // 기준선 보기 · 밀린 Task만 (밀린 Task = 계획 종료가 기준선 종료보다 늦은 최하위 Task, 그 상위 Task 도 함께)
    const chk = id => { const el = document.getElementById(id); return !el || el.checked; };
    const hasBl = !!Baseline.current(projectConfig);
    const blShow = hasBl && chk("ganttBlShow");
    const slipOnly = hasBl && (document.getElementById("ganttBlSlip") || {}).checked;
    const slipped = slipOnly ? wbsData.filter(t => t.isLeaf && (Baseline.varOf(t, projectConfig) || 0) > 0) : [];
    const keep = slipOnly ? new Set(wbsData.filter(t => slipped.some(x => x === t || String(x.id).startsWith(t.id + ".")))) : null;
    BaselineUI.ganttBar(wbsData);
    const overlaps = t => {   // 보기 범위와 겹치는 Task 만 (날짜가 없는 Task 는 그대로)
      const a = [t.pStart, t.aStart].filter(this._isIso).sort()[0], b = [t.pEnd || t.pStart, t.aEnd].filter(this._isIso).sort().pop();
      return !a || !b || (a <= win[1] && b >= win[0]);
    };
    const filtered = wbsData.filter(t => {
      if (win && !overlaps(t)) return false;
      if (!Scope.match(t.system, dFilter, sysFilter)) return false;   // 맨 위 조회 범위 + 화면 필터
      if (keep && !keep.has(t)) return false;
      return (t.level || 1) <= maxLvl;
    });
    return { blShow, filtered };
  },

  // 보고 기준일 세로선
  _drawRepLine(tl, rows, header, tree) {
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
  },

  render(wbsData, holidays) {
    const tree = document.getElementById("ganttTreeList");
    const header = document.getElementById("ganttHeaderDays");
    const rows = document.getElementById("ganttRowsContainer");
    if (!tree || !header || !rows) return;
    wbsData = BaselineUI.ganttView(wbsData).rows;   // 이 화면에서 고른 비교 기준선(최초 · 직전)으로
    const topWas = tree.parentElement ? tree.parentElement.scrollTop : 0;
    tree.innerHTML = "";
    header.innerHTML = "";
    rows.innerHTML = "";

    const val = (id, def) => { const el = document.getElementById(id); return el && el.value ? el.value : def; };
    const dFilter = val("ganttDomainFilter", "ALL");
    const sysFilter = val("ganttSubsystemFilter", "ALL");
    const maxLvl = parseInt(val("ganttMaxLevelFilter", "5"), 10) || 5;
    const scalePick = val("ganttScaleFilter", "AUTO");

    const { projStart, projEnd } = this._projectRange(wbsData);
    // 보기 범위: 연도 목록은 프로젝트 기간에서 (고른 값은 그대로 둠)
    const rangeSel = document.getElementById("ganttRangeFilter");
    if (rangeSel) {
      const keepR = rangeSel.value || "ALL";
      const years = [];
      for (let y = projStart.getFullYear(); y <= projEnd.getFullYear() && years.length < 30; y++) years.push(y);
      rangeSel.innerHTML = `<option value="ALL">${I18N.t("전체 기간")}</option><option value="NEAR">${I18N.t("기준일 ±6개월")}</option>` +
        years.map(y => `<option value="Y${y}">${I18N.tf("{y}년", { y })}</option>`).join("");
      rangeSel.value = [...rangeSel.options].some(o => o.value === keepR) ? keepR : "ALL";
    }
    const win = this.rangeOf(rangeSel ? rangeSel.value : "ALL", projectConfig.reportDate);
    const startDate = win ? this._date(win[0]) : projStart;
    const endDate = win ? this._date(win[1]) : projEnd;
    const scaleMode = scalePick === "AUTO" ? this.autoScale(startDate, endDate) : scalePick;
    const tl = this.buildTimeline(scaleMode, startDate, endDate, holidays);
    this.lastScale = scaleMode;
    const viewKey = `${scaleMode}|${rangeSel ? rangeSel.value : "ALL"}`;   // 단위 · 범위를 바꾸면 다시 기준일로
    if (this._viewKey !== viewKey && tree.parentElement) delete tree.parentElement.dataset.userScrolled;
    this._viewKey = viewKey;

    const colW = `${(tl.cols[0] || { width: 72 }).width}px`;
    header.style.width = `${tl.totalWidth}px`;
    header.style.setProperty("--gantt-col-w", colW);
    rows.style.setProperty("--gantt-col-w", colW);
    rows.classList.toggle("gantt-clip", !!win);   // 범위 밖으로 나가는 막대는 잘라 보임
    this._drawHead(tree, tl, header);

    const { blShow, filtered } = this._filterTasks(wbsData, win, dFilter, sysFilter, maxLvl);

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
    const actEl = document.getElementById("ganttActShow"), actShow = !!(actEl && actEl.checked);
    rows.classList.toggle("gantt-act", actShow);   // 계획 막대를 조금 얇게 해 실제 일정 선 자리를 냄
    const ctx = { tl, predWarn, blShow, actShow, bySystem };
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
      // 줄을 비우면 스크롤이 맨 위로 가므로, 전체 높이를 먼저 잡고 보던 자리로 되돌린 뒤 그 줄을 그림
      v.padB.forEach(p => { p.style.height = (filtered.length * 30) + "px"; });
      v.wrap.scrollTop = topWas;
      this._vdraw(true);
    }
    if (tree.parentElement) tree.parentElement.classList.toggle("wbs-vbox", v.on);

    this._drawRepLine(tl, rows, header, tree);
  }
};
// 목록 찾기(Ctrl+F) 연결 — Gantt 도 줄이 많으면 보이는 줄만 그림: 그 Task 자리로 스크롤해 그린 뒤 강조
VList._ext["tab-gantt"] = {
  on: () => !!(GanttRenderer._v && GanttRenderer._v.on),
  items: () => (GanttRenderer._v && GanttRenderer._v.list) || [],
  key: t => t.id,
  reveal: t => {
    const v = GanttRenderer._v, i = v ? v.list.indexOf(t) : -1;
    if (i === -1) return false;
    if (v.on) { v.wrap.scrollTop = Math.max(0, i * (v.rowH || 30) - v.wrap.clientHeight / 3); GanttRenderer._vdraw(true); }
    const b = v.tree.querySelector(`[data-gid="${CSS.escape(String(t.id))}"]`), row = b && b.closest(".gantt-row");
    if (!row) return false;
    if (!v.on) row.scrollIntoView({ block: "center" });
    VList.flash(row);
    return true;
  }
};

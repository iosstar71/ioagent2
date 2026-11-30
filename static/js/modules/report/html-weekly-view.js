// =============================================================================
// HTML 주간보고 보기 화면 (HtmlWeeklyView) — 내려받는 HTML 에는 이 함수가 그대로 들어가 파일 하나로 열림 (HtmlWeeklyReport.buildHtml)
//  앱 안 [주간보고 보기] 탭은 이 파일을 <script src> 로 불러 씀: 그 창(blob)은 프로그램의 보안 규칙(script-src self)을 물려받아
//  보고서 안에 직접 쓴 스크립트와 onclick 이 막히기 때문. 그래서 클릭도 onclick 대신 data-on 을 한 곳(runOn)에서 받음
// =============================================================================
function HtmlWeeklyView(REPORT_DATA) {
  let state = { sys: "ALL", detailTab: "delay", detailQuery: "", patchFilter: "ALL", allExpanded: true };
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, m => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[m]));
  const matchSys = (itemSys) => state.sys === "ALL" || itemSys === state.sys || itemSys === "ALL";
  const statusPill = (st) => {
    const s = String(st || "예정");
    if (["완료","종결","보완완료","DONE","요구 반영"].includes(s)) return '<span class="pill pill-ok">' + esc(s) + '</span>';
    if (["지연","긴급","결함(심각)","치명","높음"].includes(s)) return '<span class="pill pill-danger">' + esc(s) + '</span>';
    if (["진행","진행중","검토요청","보류","주의"].includes(s)) return '<span class="pill pill-warn">' + esc(s) + '</span>';
    if (["삭제","취소"].includes(s)) return '<span class="pill pill-muted">' + esc(s) + '</span>';
    return '<span class="pill pill-info">' + esc(s) + '</span>';
  };
  function init() {
    const p = REPORT_DATA.project;
    document.getElementById("hdrProjectName").textContent = p.name;
    document.getElementById("hdrWeekBadge").textContent = p.weekNo + "주차 주간보고";
    document.getElementById("hdrMeta").textContent = "보고 기간 " + p.startDate + " ~ " + p.endDate + " · 기준일 " + p.refDate + " · 작성 " + p.author;
    const bar = document.getElementById("sysFilterBar");
    [{ code: "ALL", label: "전체" }].concat(REPORT_DATA.subsystems.map(s => ({ code: s.code, label: s.code + " (" + s.domain + ")" }))).forEach(item => {
      const b = document.createElement("button");
      b.className = "chip" + (item.code === "ALL" ? " active" : "");
      b.textContent = item.label; b.dataset.sys = item.code;
      b.onclick = () => { state.sys = item.code; bar.querySelectorAll(".chip").forEach(c => c.classList.toggle("active", c.dataset.sys === state.sys)); renderAll(); };
      bar.appendChild(b);
    });
    document.getElementById("btnTheme").onclick = () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      document.documentElement.setAttribute("data-theme", isDark ? "light" : "dark");
      document.getElementById("btnTheme").textContent = isDark ? "🌙 다크 모드" : "☀️ 라이트 모드";
      renderSCurve();
    };
    document.getElementById("btnExpandAll").onclick = () => {
      state.allExpanded = !state.allExpanded;
      document.querySelectorAll(".acc-item").forEach(el => el.classList.toggle("open", state.allExpanded));
      document.getElementById("btnExpandAll").textContent = state.allExpanded ? "📁 서브시스템 모두 접기" : "📂 서브시스템 모두 펼치기";
    };
    document.getElementById("detailSearch").addEventListener("input", e => { state.detailQuery = e.target.value.trim().toLowerCase(); renderDetailTable(); });
    const closeDrawer = () => {
      document.getElementById("detailDrawer").classList.remove("open");
      document.getElementById("drawerBackdrop").classList.remove("open");
      document.getElementById("detailDrawer").setAttribute("aria-hidden", "true");
    };
    document.getElementById("drawerClose").onclick = closeDrawer;
    document.getElementById("drawerBackdrop").onclick = closeDrawer;
    document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });
    renderAll();
  }
  function renderAll() { renderKPIs(); renderNarrative(); renderSCurve(); renderRoadmap(); renderSubsystems(); renderMeetings(); renderPatches(); renderDetailTabs(); renderDetailTable(); }
  function renderKPIs() {
    const rows = (REPORT_DATA.metrics && REPORT_DATA.metrics.subsystemRows) || [];
    let plan = 0, act = 0, achv = 100, subText = "";
    if (state.sys === "ALL") {
      plan = parseFloat(REPORT_DATA.metrics.totalPlan) || 0;
      act = parseFloat(REPORT_DATA.metrics.totalActual) || 0;
      achv = parseFloat(REPORT_DATA.metrics.achieveRate) || (plan > 0 ? Math.round(act / plan * 1000) / 10 : 100);
      subText = "계획 " + plan + "% 대비 실적 " + act + "% (" + (act - plan >= 0 ? "+" : "") + Math.round((act - plan) * 10) / 10 + "%p)";
    } else {
      const r = rows.find(x => x[1] === state.sys);
      plan = r ? parseFloat(r[6]) || 0 : 0; act = r ? parseFloat(r[7]) || 0 : 0; achv = r ? parseFloat(r[8]) || 100 : 100;
      subText = state.sys + " 계획 " + plan + "% 대비 실적 " + act + "% (담당 " + (r ? r[3] : "-") + ")";
    }
    const reqs = REPORT_DATA.reqs.filter(r => r && r.status !== "삭제" && matchSys(r.system));
    const reqDone = reqs.filter(r => r.status === "완료").length;
    const reqProg = reqs.filter(r => r.status === "진행").length;
    const delayed = REPORT_DATA.wbs.filter(t => t && t.isLeaf && t.status === "지연" && matchSys(t.system));
    const openDef = REPORT_DATA.defects.filter(d => d && d.status !== "완료" && matchSys(d.system));
    const openVoc = REPORT_DATA.vocs.filter(v => v && !["완료","삭제","보류","요구 반영"].includes(v.status) && matchSys(v.system));
    const patches = REPORT_DATA.patches.filter(p => p && matchSys(p.system));
    const patDone = patches.filter(p => p.status === "완료").length;
    const patPlan = patches.filter(p => !p.status || p.status === "예정").length;
    const mtgs = REPORT_DATA.meetings.filter(m => m && matchSys(m.system));
    const mtgNext = mtgs.filter(m => m.status === "예정").length;
    document.getElementById("kpiGrid").innerHTML =
      '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">' + (state.sys === "ALL" ? "전사 종합 공정 진척률" : esc(state.sys) + " 공정 진척률") + '</span><span class="pill ' + (achv >= 95 ? "pill-ok" : achv >= 90 ? "pill-warn" : "pill-danger") + '">달성률 ' + achv + '%</span></div><div class="kpi-val">' + act + '%</div><div class="prog-track"><div class="prog-fill" style="width:' + Math.min(100, act) + '%"></div></div><div class="kpi-sub">' + esc(subText) + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">요구사항 (REQ) 이행</span><span class="pill pill-info">총 ' + reqs.length + '건</span></div><div class="kpi-val">' + reqDone + ' <span style="font-size:13px;color:var(--muted);font-weight:600">/ ' + reqs.length + '건 완료</span></div><div class="prog-track"><div class="prog-fill" style="width:' + (reqs.length ? Math.round(reqDone/reqs.length*100) : 0) + '%;background:var(--ok)"></div></div><div class="kpi-sub">진행 ' + reqProg + '건 · 대기/기타 ' + (reqs.length - reqDone - reqProg) + '건</div></div>' +
      '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">핵심 관리 리스크</span><span class="pill ' + (delayed.length + openDef.length > 0 ? "pill-danger" : "pill-ok") + '">' + (delayed.length + openDef.length > 0 ? "집중 관리" : "양호") + '</span></div><div class="kpi-val" style="color:' + (delayed.length ? "var(--danger)" : "var(--ink)") + '">지연 ' + delayed.length + '건</div><div class="kpi-sub">미결 결함 <b>' + openDef.length + '건</b> · 미결 VOC <b>' + openVoc.length + '건</b></div></div>' +
      '<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">회의 · 패치 일정</span><span class="pill pill-purple">예정 패치 ' + patPlan + '건</span></div><div class="kpi-val">' + patDone + ' <span style="font-size:13px;color:var(--muted);font-weight:600">완료 / ' + patPlan + ' 예정</span></div><div class="kpi-sub">예정 회의 <b>' + mtgNext + '건</b> · 전체 회의록 ' + mtgs.length + '건</div></div>';
  }
  function renderNarrative() {
    const rep = state.sys === "ALL" ? REPORT_DATA.pmReport : (REPORT_DATA.sysReports.find(r => r.system === state.sys) || REPORT_DATA.pmReport);
    const isAll = state.sys === "ALL";
    document.getElementById("narrTitle").textContent = isAll ? "📝 PM 총괄 주간보고 요약 (핵심 작성 문구)" : "📝 [" + state.sys + "] 서브시스템 담당자 주간보고 요약";
    document.getElementById("narrSub").textContent = isAll ? ("작성자: " + rep.author + " · 전체 서브시스템 보고를 취합한 PM 총괄 코멘트입니다.") : ("작성자: " + rep.author + " · " + state.sys + " 담당자가 작성한 금주/차주 핵심 문구입니다.");
    document.getElementById("narrStatus").textContent = rep.status === "DONE" ? "보고 확정 (DONE)" : (rep.status === "INTEGRATED" ? "통합 취합" : rep.status);
    document.getElementById("narrGrid").innerHTML =
      '<div class="narr-box"><div class="narr-label">✅ 금주 핵심 실적 요약</div><div class="narr-text">' + esc(rep.currentWeekSummary || "작성된 요약이 없습니다.") + '</div><div class="narr-author">작성: ' + esc(rep.author) + '</div></div>' +
      '<div class="narr-box plan"><div class="narr-label">🎯 차주 중점 추진 계획</div><div class="narr-text">' + esc(rep.nextWeekSummary || "작성된 계획이 없습니다.") + '</div><div class="narr-author">기간: ' + esc(REPORT_DATA.project.nextStartDate) + ' ~ ' + esc(REPORT_DATA.project.nextEndDate) + '</div></div>' +
      '<div class="narr-box issue"><div class="narr-label">⚠️ 주요 현안 · 리스크 및 지원 요청</div><div class="narr-text">' + esc(rep.issuesNotes || "특이사항 없음") + '</div><div class="narr-author">세부 조치 현황은 하단 상세 탭에서 확인</div></div>';
  }
  function renderSCurve() {
    const svg = document.getElementById("scurveSvg"), tip = document.getElementById("scurveTip");
    const curve = REPORT_DATA.planCurve || [];
    if (!curve.length) { svg.innerHTML = '<text x="320" y="120" text-anchor="middle" fill="#64748B" font-size="13">S-커브 데이터가 없습니다.</text>'; return; }
    const curW = Math.min(curve.length, Math.max(1, REPORT_DATA.project.weekNo || 1));
    const rows = (REPORT_DATA.metrics && REPORT_DATA.metrics.subsystemRows) || [];
    const totalPlan = parseFloat(REPORT_DATA.metrics.totalPlan) || 1;
    const totalAct = parseFloat(REPORT_DATA.metrics.totalActual) || 0;
    const rSys = rows.find(x => x[1] === state.sys);
    const scale = state.sys === "ALL" ? 1 : ((rSys ? parseFloat(rSys[6]) : totalPlan) / Math.max(1, totalPlan));
    const actRatio = state.sys === "ALL" ? (totalAct / Math.max(1, totalPlan)) : (rSys ? (parseFloat(rSys[7]) / Math.max(1, parseFloat(rSys[6]))) : 1);
    document.getElementById("scurveBadge").textContent = "기준 주차 W" + curW + " (" + REPORT_DATA.project.refDate + ")";
    const W = 640, H = 245, padL = 42, padR = 18, padT = 18, padB = 34, gw = W - padL - padR, gh = H - padT - padB;
    const xOf = i => padL + (i / Math.max(1, curve.length - 1)) * gw;
    const yOf = v => padT + gh - (Math.min(100, Math.max(0, v)) / 100) * gh;
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const gridCol = isDark ? "#25324D" : "#E2E8F0", txtCol = isDark ? "#94A3B8" : "#64748B", planCol = isDark ? "#60A5FA" : "#1E3A8A", actCol = "#10B981";
    let h = "";
    [0,25,50,75,100].forEach(v => { const y = yOf(v); h += '<line x1="'+padL+'" y1="'+y+'" x2="'+(W-padR)+'" y2="'+y+'" stroke="'+gridCol+'" stroke-dasharray="'+(v?"3 3":"0")+'"/><text x="'+(padL-8)+'" y="'+(y+4)+'" text-anchor="end" fill="'+txtCol+'" font-size="10.5">'+v+'%</text>'; });
    const planPts = curve.map((d, i) => [xOf(i), yOf(Math.min(100, d.p * scale)), Math.min(100, Math.round(d.p * scale))]);
    const actPts = curve.slice(0, curW).map((d, i) => {
      const pv = Math.min(100, d.p * scale);
      const av = Math.min(100, pv * (0.98 + (actRatio - 0.98) * (i / Math.max(1, curW - 1))));
      return [xOf(i), yOf(av), Math.round(av * 10) / 10];
    });
    const pathOf = pts => pts.map((p, i) => (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
    const refX = xOf(curW - 1);
    h += '<line x1="'+refX+'" y1="'+padT+'" x2="'+refX+'" y2="'+(H-padB)+'" stroke="#EF4444" stroke-width="1.5" stroke-dasharray="4 3"/>';
    h += '<path d="'+pathOf(planPts)+'" fill="none" stroke="'+planCol+'" stroke-width="2.2" stroke-dasharray="5 3"/>';
    if (actPts.length) h += '<path d="'+pathOf(actPts)+'" fill="none" stroke="'+actCol+'" stroke-width="3"/><circle cx="'+actPts[actPts.length-1][0]+'" cy="'+actPts[actPts.length-1][1]+'" r="4.5" fill="'+actCol+'" stroke="#fff" stroke-width="1.5"/>';
    curve.forEach((d, i) => { if (i % 5 === 0 || i === curve.length - 1) h += '<text x="'+xOf(i)+'" y="'+(H-12)+'" text-anchor="middle" fill="'+txtCol+'" font-size="10">'+esc(d.label)+'</text>'; });
    h += '<g transform="translate('+(padL+10)+','+(padT+4)+')"><line x1="0" y1="5" x2="18" y2="5" stroke="'+planCol+'" stroke-width="2.2" stroke-dasharray="4 2"/><text x="24" y="9" fill="'+txtCol+'" font-size="11">계획 진척</text><line x1="88" y1="5" x2="106" y2="5" stroke="'+actCol+'" stroke-width="3"/><text x="112" y="9" fill="'+txtCol+'" font-size="11">실적 진척</text><line x1="176" y1="5" x2="194" y2="5" stroke="#EF4444" stroke-width="1.5" stroke-dasharray="3 2"/><text x="200" y="9" fill="#EF4444" font-size="11">기준일 ('+esc(REPORT_DATA.project.refDate)+')</text></g>';
    const bw = gw / Math.max(1, curve.length);
    curve.forEach((d, i) => { h += '<rect class="sc-hit" data-idx="'+i+'" x="'+(xOf(i)-bw/2).toFixed(1)+'" y="'+padT+'" width="'+bw.toFixed(1)+'" height="'+gh+'" fill="transparent" style="cursor:crosshair"/>'; });
    svg.innerHTML = h;
    svg.querySelectorAll(".sc-hit").forEach(rect => {
      rect.addEventListener("mouseenter", () => {
        const i = parseInt(rect.dataset.idx, 10), d = curve[i], pv = planPts[i][2], av = i < actPts.length ? actPts[i][2] : null;
        const ach = av != null && pv > 0 ? Math.round((av / pv) * 1000) / 10 : null;
        tip.innerHTML = '<strong>W' + d.w + ' (' + esc(d.label) + ')</strong><br>계획 진척: <b>' + pv + '%</b><br>' + (av != null ? '실적 진척: <b style="color:#4ADE80">' + av + '%</b><br>달성률: <b>' + (ach ?? 100) + '%</b>' : '<span style="color:#94A3B8">향후 계획 구간</span>');
        tip.style.display = "block";
      });
      rect.addEventListener("mousemove", e => {
        const box = svg.parentElement.getBoundingClientRect();
        let left = e.clientX - box.left + 14; if (left + 165 > box.width) left = e.clientX - box.left - 170;
        tip.style.left = left + "px"; tip.style.top = Math.max(8, e.clientY - box.top - 30) + "px";
      });
      rect.addEventListener("mouseleave", () => { tip.style.display = "none"; });
    });
  }
  function renderRoadmap() {
    const rows = ((REPORT_DATA.metrics && REPORT_DATA.metrics.subsystemRows) || []).filter(r => matchSys(r[1]));
    const pStart = new Date(REPORT_DATA.project.start).getTime(), pEnd = new Date(REPORT_DATA.project.end).getTime(), refT = new Date(REPORT_DATA.project.refDate).getTime();
    const refPct = isFinite(pStart) && isFinite(pEnd) && pEnd > pStart ? Math.max(0, Math.min(100, ((refT - pStart) / (pEnd - pStart)) * 100)) : 50;
    document.getElementById("roadmapList").innerHTML = rows.map(r => {
      const sys = r[1], plan = parseFloat(r[6]) || 0, act = parseFloat(r[7]) || 0, rate = parseFloat(r[8]) || 100;
      const color = rate >= 95 ? "var(--ok)" : rate >= 90 ? "var(--warn)" : "var(--danger)";
      return '<div class="rm-row"><div class="rm-sys">' + esc(sys) + ' <span style="font-weight:500;color:var(--muted);font-size:10.5px">' + esc(r[0]) + '</span></div><div class="rm-track" title="계획 ' + plan + '% / 실적 ' + act + '%"><div class="rm-bar-plan" style="left:0;width:' + plan + '%"></div><div class="rm-bar-act" style="left:0;width:' + act + '%;background:' + color + '"></div><div class="rm-ref-line" style="left:' + refPct.toFixed(1) + '%"></div></div><div class="rm-rate" style="color:' + color + '">' + act + '% <span style="font-size:10px;color:var(--muted)">(' + rate + '%)</span></div></div>';
    }).join("") || '<div class="empty-row">표시할 서브시스템이 없습니다.</div>';
    const ms = (REPORT_DATA.project.milestones || []).filter(m => matchSys(m.scope || "ALL"));
    document.getElementById("milestoneStrip").innerHTML = ms.map(m => {
      const past = m.date && m.date < REPORT_DATA.project.refDate;
      const isNext = !past && ms.find(x => x.date >= REPORT_DATA.project.refDate) === m;
      return '<button class="ms-chip ' + (past ? "past" : "") + ' ' + (isNext ? "next" : "") + '" data-on="openMilestoneDrawer(\'' + esc(m.id) + '\')"><span>' + (past ? "✅" : isNext ? "🎯" : "📌") + '</span><strong>' + esc(m.name) + '</strong><span style="color:var(--muted)">' + esc(m.date) + '</span></button>';
    }).join("");
  }
  function renderSubsystems() {
    const reps = (REPORT_DATA.sysReports || []).filter(r => matchSys(r.system));
    const rows = (REPORT_DATA.metrics && REPORT_DATA.metrics.subsystemRows) || [];
    document.getElementById("subsysList").innerHTML = reps.map(rep => {
      const r = rows.find(x => x[1] === rep.system) || [];
      const plan = r[6] || "-", act = r[7] || "-", rate = r[8] || "-", del = parseInt(r[9], 10) || 0;
      const curTasks = rep.currentWeekTasks || [], nxtTasks = rep.nextWeekTasks || [];
      return '<div class="acc-item ' + (state.allExpanded ? "open" : "") + '">' +
        '<div class="acc-head" data-on="this.parentElement.classList.toggle(\'open\')"><div class="acc-left"><span class="acc-code">' + esc(rep.system) + '</span><span class="pill pill-muted">' + esc(r[0] || "") + '</span><span style="font-size:12px;color:var(--sub);font-weight:600">담당: ' + esc(rep.author) + '</span>' + (del > 0 ? '<span class="pill pill-danger">지연 ' + del + '건</span>' : '<span class="pill pill-ok">정상</span>') + '</div><div class="acc-right"><span>계획 <b>' + esc(plan) + '</b> · 실적 <b>' + esc(act) + '</b> · 달성률 <b>' + esc(rate) + '</b></span><span class="acc-chevron">▼</span></div></div>' +
        '<div class="acc-body"><div class="sys-narr">' +
          '<div class="sys-narr-card"><div class="sys-narr-k">✅ 담당자 금주 실적 요약</div><div class="sys-narr-v">' + esc(rep.currentWeekSummary || "미작성") + '</div></div>' +
          '<div class="sys-narr-card"><div class="sys-narr-k">🎯 담당자 차주 계획 요약</div><div class="sys-narr-v">' + esc(rep.nextWeekSummary || "미작성") + '</div></div>' +
          '<div class="sys-narr-card ' + (rep.issuesNotes && rep.issuesNotes !== "특이사항 없음" ? "warn" : "") + '"><div class="sys-narr-k">⚠️ 현안 · 지원 요청</div><div class="sys-narr-v">' + esc(rep.issuesNotes || "특이사항 없음") + '</div></div>' +
        '</div><div class="task-cols">' +
          '<div class="task-box"><h4><span>📌 금주 실적 Task</span><span class="pill pill-info">' + curTasks.length + '건</span></h4>' +
            (curTasks.length ? curTasks.map(t => '<div class="task-row" data-on="openWbsDrawer(\'' + esc(t.wbsId) + '\')"><div><div class="task-name">[' + esc(t.wbsId || "-") + '] ' + esc(t.name) + '</div><div class="task-meta">' + esc(t.detail || "") + '</div></div><div style="text-align:right;flex-shrink:0;">' + statusPill(t.status) + '<div class="task-meta" style="margin-top:2px;">' + (t.aProg ?? 0) + '% / ' + (t.pProg ?? 0) + '%</div></div></div>').join("") : '<div class="task-meta">해당 Task 없음</div>') +
          '</div>' +
          '<div class="task-box"><h4><span>📅 차주 계획 Task</span><span class="pill pill-purple">' + nxtTasks.length + '건</span></h4>' +
            (nxtTasks.length ? nxtTasks.map(t => '<div class="task-row" data-on="openWbsDrawer(\'' + esc(t.wbsId) + '\')"><div><div class="task-name">[' + esc(t.wbsId || "-") + '] ' + esc(t.name) + '</div><div class="task-meta">기간: ' + esc(t.pStart || "-") + ' ~ ' + esc(t.pEnd || "-") + ' · 담당 ' + esc(t.owner || "-") + '</div></div><div style="text-align:right;flex-shrink:0;">' + statusPill(t.status) + '</div></div>').join("") : '<div class="task-meta">해당 Task 없음</div>') +
          '</div>' +
        '</div></div></div>';
    }).join("");
  }
  function renderMeetings() {
    const all = (REPORT_DATA.meetings || []).filter(m => m && matchSys(m.system || "ALL"));
    const done = all.filter(m => m.status !== "예정").sort((a,b) => String(b.date||"").localeCompare(String(a.date||"")));
    const plan = all.filter(m => m.status === "예정").sort((a,b) => String(a.date||"").localeCompare(String(b.date||"")));
    const card = m => '<div class="mtg-card" data-on="openMeetingDrawer(\'' + esc(m.id) + '\')"><div class="mtg-top"><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><span class="pill pill-info">' + esc(m.system === "ALL" ? "전사" : m.system) + '</span><span class="mtg-title">' + esc(m.title) + '</span></div>' + statusPill(m.status) + '</div><div class="mtg-info">📅 ' + esc(m.date) + ' ' + esc(m.startTime||"") + '~' + esc(m.endTime||"") + ' · 📍 ' + esc(m.location||"-") + ' · 주관 ' + esc(m.host||"-") + '</div><div class="mtg-dec">' + (m.summary ? '<b>요약:</b> ' + esc(m.summary) : '<b>안건:</b> ' + ((m.agendas||[]).map(a => esc(a.title)).join(" / ") || "-")) + ((m.actionItems && m.actionItems.length) ? ' · <span style="color:var(--primary);font-weight:700">후속조치 ' + m.actionItems.length + '건</span>' : '') + '</div></div>';
    document.getElementById("meetingsGrid").innerHTML =
      '<div class="mtg-col"><h4><span>✅ 회의 실적 (완료 · 진행중)</span><span class="pill pill-ok">' + done.length + '건</span></h4>' + (done.length ? done.map(card).join("") : '<div class="empty-row">해당 회의 실적이 없습니다.</div>') + '</div>' +
      '<div class="mtg-col"><h4><span>📅 회의 계획 (예정)</span><span class="pill pill-purple">' + plan.length + '건</span></h4>' + (plan.length ? plan.map(card).join("") : '<div class="empty-row">예정된 회의가 없습니다.</div>') + '</div>';
  }
  function renderPatches() {
    const filters = [{k:"ALL",l:"전체"},{k:"DONE",l:"완료(실적)"},{k:"PLAN",l:"예정"},{k:"HOLD",l:"보류/취소"}];
    document.getElementById("patchFilterBtns").innerHTML = filters.map(f => '<button class="tab-btn ' + (state.patchFilter === f.k ? "active" : "") + '" data-on="state.patchFilter=\'' + f.k + '\';renderPatches();">' + f.l + '</button>').join("");
    let list = (REPORT_DATA.patches || []).filter(p => p && matchSys(p.system));
    if (state.patchFilter === "DONE") list = list.filter(p => p.status === "완료");
    else if (state.patchFilter === "PLAN") list = list.filter(p => !p.status || p.status === "예정");
    else if (state.patchFilter === "HOLD") list = list.filter(p => ["보류","취소"].includes(p.status));
    document.getElementById("patchTbody").innerHTML = list.length ? list.map(p =>
      '<tr class="clickable" data-on="openPatchDrawer(\'' + esc(p.id) + '\')"><td><b>' + esc(p.id) + '</b></td><td style="white-space:nowrap">' + esc(p.date||"-") + '</td><td><span class="pill pill-info">' + esc(p.system||"-") + '</span></td><td>' + esc(p.content||"-") + '</td><td>' + (p.targets||[]).map(t => '<span class="pill pill-muted">' + esc(t) + '</span>').join(" ") + '</td><td><span class="pill pill-purple">' + esc(p.sourceType||"-") + (p.sourceId ? ' · ' + esc(p.sourceId) : '') + '</span></td><td>' + statusPill(p.status || "예정") + '</td></tr>'
    ).join("") : '<tr><td colspan="7" class="empty-row">조건에 맞는 패치 일정이 없습니다.</td></tr>';
  }
  function renderDetailTabs() {
    const delayedCnt = REPORT_DATA.wbs.filter(t => t && t.isLeaf && t.status === "지연" && matchSys(t.system)).length;
    const reqCnt = REPORT_DATA.reqs.filter(r => r && r.status !== "삭제" && matchSys(r.system)).length;
    const defCnt = REPORT_DATA.defects.filter(d => d && matchSys(d.system)).length;
    const vocCnt = REPORT_DATA.vocs.filter(v => v && v.status !== "삭제" && matchSys(v.system)).length;
    const tabs = [{k:"delay",l:"지연 Task ("+delayedCnt+")"},{k:"req",l:"요구사항 REQ ("+reqCnt+")"},{k:"defect",l:"테스트 결함 ("+defCnt+")"},{k:"voc",l:"VOC 현황 ("+vocCnt+")"}];
    document.getElementById("detailTabs").innerHTML = tabs.map(t => '<button class="tab-btn ' + (state.detailTab === t.k ? "active" : "") + '" data-on="state.detailTab=\'' + t.k + '\';renderDetailTabs();renderDetailTable();">' + t.l + '</button>').join("");
  }
  function renderDetailTable() {
    const q = state.detailQuery, thead = document.getElementById("detailThead"), tbody = document.getElementById("detailTbody");
    if (state.detailTab === "delay") {
      thead.innerHTML = '<tr><th>WBS ID</th><th>서브시스템</th><th>작업명 (Task)</th><th>담당자</th><th>계획 종료일</th><th>계획/실적</th><th>산출물</th></tr>';
      const list = REPORT_DATA.wbs.filter(t => t && t.isLeaf && t.status === "지연" && matchSys(t.system) && (!q || (t.id+" "+t.system+" "+t.name+" "+t.owner+" "+t.output).toLowerCase().includes(q)));
      tbody.innerHTML = list.length ? list.map(t => '<tr class="clickable" data-on="openWbsDrawer(\''+esc(t.id)+'\')"><td><b>'+esc(t.id)+'</b></td><td><span class="pill pill-info">'+esc(t.system)+'</span></td><td><b>'+esc(t.name)+'</b></td><td>'+esc(t.owner||"-")+'</td><td style="color:var(--danger);font-weight:700">'+esc(t.pEnd||"-")+'</td><td>'+t.pProg+'% / <b style="color:var(--danger)">'+t.aProg+'%</b> ('+(t.aProg-t.pProg)+'%p)</td><td>'+esc(t.output||"-")+'</td></tr>').join("") : '<tr><td colspan="7" class="empty-row">지연 Task가 없습니다.</td></tr>';
    } else if (state.detailTab === "req") {
      thead.innerHTML = '<tr><th>요구사항 ID</th><th>서브시스템</th><th>요구사항 명칭</th><th>유형</th><th>우선순위</th><th>연계 Task</th><th>상태</th></tr>';
      const list = REPORT_DATA.reqs.filter(r => r && r.status !== "삭제" && matchSys(r.system) && (!q || (r.id+" "+r.system+" "+r.name+" "+r.type+" "+r.status).toLowerCase().includes(q)));
      tbody.innerHTML = list.length ? list.map(r => {
        const linked = REPORT_DATA.wbs.filter(t => t && t.isLeaf && t.reqId === r.id);
        return '<tr class="clickable" data-on="openReqDrawer(\''+esc(r.id)+'\')"><td><b>'+esc(r.id)+'</b> '+(r.origin==="추가"?'<span class="pill pill-purple">추가</span>':'')+'</td><td><span class="pill pill-info">'+esc(r.system)+'</span></td><td>'+esc(r.name)+'</td><td>'+esc(r.type||"-")+'</td><td>'+statusPill(r.priority)+'</td><td>'+linked.length+'건</td><td>'+statusPill(r.status)+'</td></tr>';
      }).join("") : '<tr><td colspan="7" class="empty-row">검색된 요구사항이 없습니다.</td></tr>';
    } else if (state.detailTab === "defect") {
      thead.innerHTML = '<tr><th>결함 ID</th><th>서브시스템</th><th>테스트 단계</th><th>결함 제목</th><th>판정</th><th>목표일</th><th>상태</th></tr>';
      const list = REPORT_DATA.defects.filter(d => d && matchSys(d.system) && (!q || (d.id+" "+d.system+" "+d.title+" "+(d.cause||"")+" "+(d.action||"")+" "+d.status).toLowerCase().includes(q)));
      tbody.innerHTML = list.length ? list.map(d => '<tr class="clickable" data-on="openDefectDrawer(\''+esc(d.id)+'\')"><td><b>'+esc(d.id)+'</b></td><td><span class="pill pill-info">'+esc(d.system)+'</span></td><td>'+esc(d.testStage||d.stage||"-")+'</td><td><b>'+esc(d.title)+'</b></td><td>'+statusPill(d.judge||d.severity||"결함")+'</td><td>'+esc(d.targetDate||"-")+'</td><td>'+statusPill(d.status)+'</td></tr>').join("") : '<tr><td colspan="7" class="empty-row">검색된 테스트 결함이 없습니다.</td></tr>';
    } else {
      thead.innerHTML = '<tr><th>VOC ID</th><th>서브시스템</th><th>유형</th><th>요청 제목</th><th>요청자</th><th>목표일</th><th>상태</th></tr>';
      const list = REPORT_DATA.vocs.filter(v => v && v.status !== "삭제" && matchSys(v.system) && (!q || (v.id+" "+v.system+" "+v.title+" "+(v.requester||"")+" "+(v.action||"")+" "+v.status).toLowerCase().includes(q)));
      tbody.innerHTML = list.length ? list.map(v => '<tr class="clickable" data-on="openVocDrawer(\''+esc(v.id)+'\')"><td><b>'+esc(v.id)+'</b></td><td><span class="pill pill-info">'+esc(v.system)+'</span></td><td><span class="pill pill-muted">'+esc(v.vocType||"-")+'</span></td><td><b>'+esc(v.title)+'</b></td><td>'+esc(v.requester||"-")+'</td><td>'+esc(v.targetDate||"-")+'</td><td>'+statusPill(v.status)+'</td></tr>').join("") : '<tr><td colspan="7" class="empty-row">검색된 VOC가 없습니다.</td></tr>';
    }
  }
  function openDrawer(badgesHtml, title, bodyHtml) {
    document.getElementById("drawerBadges").innerHTML = badgesHtml;
    document.getElementById("drawerTitle").textContent = title;
    document.getElementById("drawerBody").innerHTML = bodyHtml;
    document.getElementById("detailDrawer").classList.add("open");
    document.getElementById("drawerBackdrop").classList.add("open");
    document.getElementById("detailDrawer").setAttribute("aria-hidden", "false");
  }
  function openWbsDrawer(wbsId) {
    const t = REPORT_DATA.wbs.find(x => x && x.id === wbsId); if (!t) return;
    const req = t.reqId ? REPORT_DATA.reqs.find(r => r && r.id === t.reqId) : null;
    openDrawer('<span class="pill pill-info">'+esc(t.system)+'</span> '+statusPill(t.status)+' <span class="pill pill-muted">WBS '+esc(t.id)+'</span>', t.name,
      '<div class="kv-grid"><div class="kv-item"><div class="kv-k">담당자</div><div class="kv-v">'+esc(t.owner||"-")+'</div></div><div class="kv-item"><div class="kv-k">계획 / 실적 진척</div><div class="kv-v">'+t.pProg+'% / '+t.aProg+'% ('+(t.aProg-t.pProg>=0?"+":"")+(t.aProg-t.pProg)+'%p)</div></div><div class="kv-item"><div class="kv-k">계획 기간</div><div class="kv-v">'+esc(t.pStart||"-")+' ~ '+esc(t.pEnd||"-")+'</div></div><div class="kv-item"><div class="kv-k">실적 기간</div><div class="kv-v">'+esc(t.aStart||"-")+' ~ '+esc(t.aEnd||"진행중")+'</div></div><div class="kv-item"><div class="kv-k">산출물</div><div class="kv-v">'+esc(t.output||"-")+'</div></div><div class="kv-item"><div class="kv-k">선행 작업</div><div class="kv-v">'+esc(t.pred||"-")+'</div></div></div>' +
      (req ? '<div class="detail-block"><h5>🔗 연계 요구사항</h5><button class="link-chip" data-on="openReqDrawer(\''+esc(req.id)+'\')">'+esc(req.id)+' · '+esc(req.name)+'</button></div>' : ''));
  }
  function openReqDrawer(reqId) {
    const r = REPORT_DATA.reqs.find(x => x && x.id === reqId); if (!r) return;
    const linked = REPORT_DATA.wbs.filter(t => t && t.isLeaf && t.reqId === r.id);
    const patches = REPORT_DATA.patches.filter(p => p && p.sourceId === r.id);
    const avg = linked.length ? Math.round(linked.reduce((s,t)=>s+(t.aProg||0),0)/linked.length) : 0;
    openDrawer('<span class="pill pill-info">'+esc(r.system)+'</span> '+statusPill(r.status)+' <span class="pill pill-muted">'+esc(r.id)+'</span>', r.name,
      '<div class="kv-grid"><div class="kv-item"><div class="kv-k">유형 / 구분</div><div class="kv-v">'+esc(r.type||"-")+' / '+esc(r.origin||"초기")+'</div></div><div class="kv-item"><div class="kv-k">우선순위 / 수용</div><div class="kv-v">'+esc(r.priority||"-")+' / '+esc(r.accept||"-")+'</div></div><div class="kv-item"><div class="kv-k">연계 WBS Task</div><div class="kv-v">'+linked.length+'건 (평균 실적 '+avg+'%)</div></div><div class="kv-item"><div class="kv-k">원천 VOC</div><div class="kv-v">'+(r.srcVoc?'<button class="link-chip" data-on="openVocDrawer(\''+esc(r.srcVoc)+'\')">'+esc(r.srcVoc)+'</button>':'-')+'</div></div></div>' +
      '<div class="detail-block"><h5>📌 연계 WBS Task</h5>' + (linked.length ? linked.map(t => '<button class="link-chip" data-on="openWbsDrawer(\''+esc(t.id)+'\')">['+esc(t.id)+'] '+esc(t.name)+' ('+t.aProg+'%)</button>').join("") : '<p>연계된 WBS Task가 없습니다.</p>') + '</div>' +
      (patches.length ? '<div class="detail-block"><h5>🚀 연계 패치 일정</h5>' + patches.map(p => '<button class="link-chip" data-on="openPatchDrawer(\''+esc(p.id)+'\')">'+esc(p.id)+' ('+esc(p.date)+')</button>').join("") + '</div>' : ''));
  }
  function openMeetingDrawer(mtgId) {
    const m = REPORT_DATA.meetings.find(x => x && x.id === mtgId); if (!m) return;
    openDrawer('<span class="pill pill-info">'+esc(m.system==="ALL"?"전사":m.system)+'</span> '+statusPill(m.status)+' <span class="pill pill-muted">'+esc(m.id)+'</span>', m.title,
      '<div class="kv-grid"><div class="kv-item"><div class="kv-k">일시</div><div class="kv-v">'+esc(m.date)+' '+esc(m.startTime||"")+' ~ '+esc(m.endTime||"")+'</div></div><div class="kv-item"><div class="kv-k">장소 / 주관</div><div class="kv-v">'+esc(m.location||"-")+' · '+esc(m.host||"-")+'</div></div></div>' +
      (m.summary ? '<div class="detail-block"><h5>📝 회의 핵심 요약</h5><p>'+esc(m.summary)+'</p></div>' : '') +
      '<div class="detail-block"><h5>📋 안건별 논의 및 결정사항 ('+(m.agendas||[]).length+'건)</h5>' + ((m.agendas||[]).map(a => '<div class="agenda-item"><strong>'+a.order+'. '+esc(a.title)+'</strong>'+(a.discussion?'<div><b>논의:</b> '+esc(a.discussion)+'</div>':'')+(a.decision?'<div style="color:var(--primary)"><b>결정:</b> '+esc(a.decision)+'</div>':'<div style="color:var(--muted)">진행 후 결정사항 기록 예정</div>')+'</div>').join("") || '<p>등록된 안건이 없습니다.</p>') + '</div>' +
      '<div class="detail-block"><h5>⚡ 후속조치 (Action Items · '+(m.actionItems||[]).length+'건)</h5>' + ((m.actionItems||[]).length ? m.actionItems.map(act => '<div class="agenda-item"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px;"><strong>'+esc(act.title)+'</strong>'+statusPill(act.status)+'</div><div>'+esc(act.content||"")+' · 담당 <b>'+esc(act.assignee||"-")+'</b> · 기한 '+esc(act.targetDate||"-")+'</div></div>').join("") : '<p>등록된 후속조치가 없습니다.</p>') + '</div>');
  }
  function openPatchDrawer(patId) {
    const p = REPORT_DATA.patches.find(x => x && x.id === patId); if (!p) return;
    let srcBtn = "";
    if (p.sourceType === "결함" && p.sourceId) srcBtn = '<button class="link-chip" data-on="openDefectDrawer(\''+esc(p.sourceId)+'\')">🐞 '+esc(p.sourceId)+' 결함 상세 보기</button>';
    else if (p.sourceType === "VOC" && p.sourceId) srcBtn = '<button class="link-chip" data-on="openVocDrawer(\''+esc(p.sourceId)+'\')">💬 '+esc(p.sourceId)+' VOC 상세 보기</button>';
    else if (p.sourceType === "요구사항" && p.sourceId) srcBtn = '<button class="link-chip" data-on="openReqDrawer(\''+esc(p.sourceId)+'\')">📑 '+esc(p.sourceId)+' 요구사항 상세 보기</button>';
    openDrawer('<span class="pill pill-info">'+esc(p.system)+'</span> '+statusPill(p.status||"예정")+' <span class="pill pill-muted">'+esc(p.id)+'</span>', p.content,
      '<div class="kv-grid"><div class="kv-item"><div class="kv-k">패치 예정/완료일</div><div class="kv-v">'+esc(p.date||"-")+'</div></div><div class="kv-item"><div class="kv-k">영향 대상</div><div class="kv-v">'+((p.targets||[]).join(", ")||"-")+'</div></div><div class="kv-item"><div class="kv-k">연계 구분</div><div class="kv-v">'+esc(p.sourceType||"-")+'</div></div><div class="kv-item"><div class="kv-k">연계 ID</div><div class="kv-v">'+esc(p.sourceId||"-")+'</div></div></div>' +
      (srcBtn ? '<div class="detail-block"><h5>🔗 연계 원천 항목 바로가기</h5>'+srcBtn+'</div>' : ''));
  }
  function openDefectDrawer(defId) {
    const d = REPORT_DATA.defects.find(x => x && x.id === defId); if (!d) return;
    const patches = REPORT_DATA.patches.filter(p => p && p.sourceId === d.id);
    openDrawer('<span class="pill pill-info">'+esc(d.system)+'</span> '+statusPill(d.judge||d.severity||"결함")+' '+statusPill(d.status), '['+d.id+'] '+d.title,
      '<div class="kv-grid"><div class="kv-item"><div class="kv-k">테스트 단계</div><div class="kv-v">'+esc(d.testStage||d.stage||"-")+'</div></div><div class="kv-item"><div class="kv-k">등록자</div><div class="kv-v">'+esc(d.requester||"-")+'</div></div><div class="kv-item"><div class="kv-k">등록일</div><div class="kv-v">'+esc(d.regDate||"-")+'</div></div><div class="kv-item"><div class="kv-k">조치 목표일</div><div class="kv-v">'+esc(d.targetDate||"-")+'</div></div></div>' +
      '<div class="detail-block"><h5>🔎 발생 원인</h5><p>'+esc(d.cause||"-")+'</p></div>' +
      '<div class="detail-block"><h5>🛠️ 조치 내용</h5><p>'+esc(d.action||"-")+'</p></div>' +
      (patches.length ? '<div class="detail-block"><h5>🚀 연계 패치 일정</h5>'+patches.map(p => '<button class="link-chip" data-on="openPatchDrawer(\''+esc(p.id)+'\')">'+esc(p.id)+' · '+esc(p.date)+' ('+esc(p.status||"예정")+')</button>').join("")+'</div>' : ''));
  }
  function openVocDrawer(vocId) {
    const v = REPORT_DATA.vocs.find(x => x && x.id === vocId); if (!v) return;
    const patches = REPORT_DATA.patches.filter(p => p && p.sourceId === v.id);
    openDrawer('<span class="pill pill-info">'+esc(v.system)+'</span> '+statusPill(v.priority)+' '+statusPill(v.status), '['+v.id+'] '+v.title,
      '<div class="kv-grid"><div class="kv-item"><div class="kv-k">유형</div><div class="kv-v">'+esc(v.vocType||"-")+'</div></div><div class="kv-item"><div class="kv-k">요청자</div><div class="kv-v">'+esc(v.requester||"-")+'</div></div><div class="kv-item"><div class="kv-k">접수일</div><div class="kv-v">'+esc(v.reqDate||"-")+'</div></div><div class="kv-item"><div class="kv-k">목표일 / 완료일</div><div class="kv-v">'+esc(v.targetDate||"-")+(v.closedDate?' / 완료 '+esc(v.closedDate):'')+'</div></div></div>' +
      '<div class="detail-block"><h5>🛠️ 처리 및 조치 내용</h5><p>'+esc(v.action||"검토 중")+'</p></div>' +
      (v.reqLink ? '<div class="detail-block"><h5>📑 연계 추가 요구사항</h5><button class="link-chip" data-on="openReqDrawer(\''+esc(v.reqLink)+'\')">'+esc(v.reqLink)+' 상세 보기</button></div>' : '') +
      (patches.length ? '<div class="detail-block"><h5>🚀 연계 패치 일정</h5>'+patches.map(p => '<button class="link-chip" data-on="openPatchDrawer(\''+esc(p.id)+'\')">'+esc(p.id)+' · '+esc(p.date)+'</button>').join("")+'</div>' : ''));
  }
  function openMilestoneDrawer(msId) {
    const m = (REPORT_DATA.project.milestones || []).find(x => x && x.id === msId); if (!m) return;
    const diff = Math.ceil((new Date(m.date) - new Date(REPORT_DATA.project.refDate)) / 86400000);
    openDrawer('<span class="pill pill-info">'+esc(m.scope==="ALL"?"전사":m.scope)+'</span> <span class="pill pill-purple">'+(diff>=0?"D-"+diff:"완료 (D+"+Math.abs(diff)+")")+'</span>', '['+m.id+'] '+m.name,
      '<div class="kv-grid"><div class="kv-item"><div class="kv-k">목표일</div><div class="kv-v">'+esc(m.date)+'</div></div><div class="kv-item"><div class="kv-k">적용 범위</div><div class="kv-v">'+esc(m.scope==="ALL"?"전체 서브시스템":m.scope)+'</div></div></div>' +
      '<div class="detail-block"><h5>📌 주요 내용</h5><p>'+esc(m.note||"-")+'</p></div>');
  }

  // 클릭: data-on="openWbsDrawer('ID')" · "state.detailTab='req';renderDetailTabs();…" · 접기 · 인쇄
  const ACT = { openWbsDrawer, openReqDrawer, openMeetingDrawer, openPatchDrawer, openDefectDrawer, openVocDrawer, openMilestoneDrawer, renderPatches, renderDetailTabs, renderDetailTable };
  const runOn = (el, code) => {
    let m;
    if (code === "window.print()") return window.print();
    if (code === "this.parentElement.classList.toggle('open')") return el.parentElement.classList.toggle("open");
    if ((m = /^(\w+)\('(.*)'\)$/.exec(code)) && ACT[m[1]]) return ACT[m[1]](m[2]);
    if ((m = /^state\.(\w+)='(.*?)';(.*)$/.exec(code))) {
      state[m[1]] = m[2];
      m[3].split(";").forEach(c => { const f = /^(\w+)\(\)$/.exec(c.trim()); if (f && ACT[f[1]]) ACT[f[1]](); });
    }
  };
  document.addEventListener("click", e => { const el = e.target.closest("[data-on]"); if (el) runOn(el, el.getAttribute("data-on")); });
  init();
}
if (typeof document !== "undefined" && document.getElementById("REPORT_DATA_JSON")) HtmlWeeklyView(JSON.parse(document.getElementById("REPORT_DATA_JSON").textContent));

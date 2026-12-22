// =============================================================================
// 내 업무 (MyWork) — 로그인한 사람이 이번 주 할 것을 한 화면에 (표 위주)
// -----------------------------------------------------------------------------
//  맨 위 한 줄 (MyWorkHello: 지연 · 마감 임박 · 미조치 · 미결 결함 · 미완료 Action)
//  ① 이번 주 주간보고  — 한 줄: 내 서브시스템(PM 은 종합 + 전체)의 이번 주 작성 상태, 누르면 주간보고 화면
//  ② 이번 주 내 Task   — 담당(owner)이 나인 최하위 Task 중 금주 · 차주 · 지연 (행을 누르면 WBS 상세 패널)
//     PM · 관리자는 이 표 없음 — 처리할 건은 아래 확인 알림에 이름과 함께 나옴 (건수만 있는 표는 두지 않음)
//  ③ 확인 알림 · 내 할 일 — TodoCenter (자동 확인할 일 + 직접 적는 할 일)
//  집계 기준은 CheckList · WeeklyReportManager · WBSEngine 의 것을 그대로 씀 (여기서 새로 정하지 않음)
// =============================================================================
var MyWork = {
  isPm() { return Permission.isManager(); },
  week() {
    const rep = DayUtil.rep(), W = WeeklyReportManager, weeks = W.getAllWeeks();
    const cur = W.findWeekForDate(rep), i = weeks.indexOf(cur);
    return { cur, next: weeks[i + 1] || null };
  },
  // 내 Task: 담당자 칸에 내 이름이 들어 있는 최하위 Task (금주 · 차주 대상 또는 지연)
  myTasks() {
    const u = AuthManager.getCurrentUser() || {}, name = String(u.name || "").trim();
    if (!name) return [];
    const W = WeeklyReportManager, { cur, next } = this.week(), rep = DayUtil.rep();
    const byId = RowRules.idMap(wbsData);   // 담당자가 빈 Task 는 위 Task 의 담당자 (RowRules.ownerOf)
    return (wbsData || []).filter(t => t.isLeaf && (RowRules.ownerOf(t, wbsData, byId) === name || String(t.owner || "").indexOf(name) !== -1)).map(t => {
      const st = DayUtil.status(t);
      const when = st.code === "delayed" ? "지연" : cur && W.isTaskInWeek(t, cur.startDate, cur.endDate) ? "금주"
        : next && W.isNextWeekTask(t, next.startDate, next.endDate, cur ? cur.endDate : rep) ? "차주" : "";
      return { t, st, when };
    }).filter(x => x.when).sort((a, b) => ["지연", "금주", "차주"].indexOf(a.when) - ["지연", "금주", "차주"].indexOf(b.when) || String(a.t.pEnd).localeCompare(String(b.t.pEnd)));
  },
  systems() {
    const all = getAllSubsystemNames();
    if (this.isPm()) return all;
    return all.filter(s => Permission.ownSubsystems().indexOf(s) !== -1 || SubsysList.isAll(Permission.ownSubsystem()));
  },

  render() {
    if (typeof MyWorkHello !== "undefined") MyWorkHello.render();
    const box = document.getElementById("mwBody");
    if (box) {
      box.innerHTML = this._weeklyLine() + (this.isPm() ? "" : this._missingLine() + this._taskTable());
      ButtonStandard.apply(box);
      I18N.translateTree(box);
    }
    if (typeof TodoCenter !== "undefined") TodoCenter.render();
  },

  _taskTable() {
    const rows = this.myTasks(), pct = v => `${Math.round(parseFloat(v) || 0)}%`;
    const { cur } = this.week(), rep = DayUtil.rep(), wkStart = cur ? cur.startDate : rep;
    const miss = t => Metrics.actualMissing(t, wkStart, rep);
    const nDel = rows.filter(x => x.when === "지연").length;
    const nCur = rows.filter(x => x.when === "금주").length;
    const nNxt = rows.filter(x => x.when === "차주").length;
    const open = (typeof SecFold === "undefined") ? true : SecFold.isOpen("mw:tasks", true);
    const brief = rows.length
      ? `${rows.length}건 · ${nDel ? `<span class="wr-brief-warn">지연 ${nDel}</span>` : "지연 0"} · 금주 ${nCur} · 차주 ${nNxt}`
      : "0건";
    const body = rows.length ? rows.map(({ t, st, when }) => `<tr class="mw-row" data-click="CheckList.openTask" data-click-args='${escapeHtml(JSON.stringify([t.id]))}'>
        <td class="u-tc"><span class="status-tag ${when === "지연" ? "tag-delayed" : when === "금주" ? "tag-progress" : "tag-ready"}">${when}</span></td>
        <td>${escapeHtml(t.id)}</td><td>${escapeHtml(t.name || "")}</td><td class="u-tc">${escapeHtml(t.system || "")}</td>
        <td class="u-tc">${escapeHtml(String(t.pStart || "").slice(5))} ~ ${escapeHtml(String(t.pEnd || "").slice(5))}</td>
        <td class="u-tc">${pct(t.pProg)}</td><td class="u-tc u-bold">${pct(t.aProg)}${miss(t) ? ` <span class="status-tag tag-delayed">${escapeHtml(I18N.t("실적 미입력"))}</span>` : ""}</td>
        <td class="u-tc"><span class="status-tag ${st.cssClass || ""}">${escapeHtml(st.label || "")}</span></td></tr>`).join("")
      : `<tr><td colspan="8" class="u-tc u-c-muted">이번 주 · 다음 주에 할 내 Task 가 없습니다 (담당자 칸에 내 이름이 있는 Task)</td></tr>`;
    return `<div class="card mw-sec wr-sec-card${open ? "" : " is-collapsed"}" data-fold-group="mw" data-fold-key="mw:tasks"><div class="card-title wr-sec-head"><button type="button" class="wr-sec-toggle" data-click="SecFold.toggle" data-click-args='["mw:tasks"]' aria-expanded="${open ? "true" : "false"}"><span class="wr-sec-chev">▾</span><span class="wr-sec-title">이번 주 내 Task</span><span class="wr-sec-brief">${brief}</span></button><span class="u-fs-xs u-c-muted wr-sec-hint">행을 누르면 WBS 상세에서 진척 · 실제 날짜를 입력합니다</span></div>
      <div class="wr-sec-body"><div class="table-container"><table class="m-table mw-table"><thead><tr><th>구분</th><th>WBS ID</th><th>Task</th><th>서브시스템</th><th>계획 기간</th><th>계획</th><th>실적</th><th>상태</th></tr></thead><tbody>${body}</tbody></table></div></div></div>`;
  },

  // PL: 담당 서브시스템의 이번 주 실적 미입력 — 담당자별 건수 (멤버는 아래 표에서 자기 Task 에 표시)
  _missingLine() {
    if (Permission.fieldOnly("wbsData")) return "";
    const { cur } = this.week(), rep = DayUtil.rep(), wkStart = cur ? cur.startDate : rep, sys = new Set(this.systems());
    const byId = RowRules.idMap(wbsData), count = new Map();
    (wbsData || []).forEach(t => {
      if (!sys.has(t.system) || !Metrics.actualMissing(t, wkStart, rep)) return;
      const o = RowRules.ownerOf(t, wbsData, byId) || I18N.t("담당자 없음");
      count.set(o, (count.get(o) || 0) + 1);
    });
    if (!count.size) return "";
    const items = [...count].sort((a, b) => b[1] - a[1]).map(([o, n]) => `<span class="mw-week-item"><b>${escapeHtml(o)}</b><span class="status-tag tag-delayed">${n}</span></span>`).join("");
    return `<div class="card mw-sec mw-week"><span class="mw-week-title">${escapeHtml(I18N.t("이번 주 실적 미입력 (담당자별 Task 수)"))}</span>${items}</div>`;
  },
  // 이번 주 주간보고 작성 상태 — 한 줄 (PM 은 종합 보고서부터)
  _weeklyLine() {
    const { cur } = this.week();
    if (!cur) return "";
    const W = WeeklyReportManager;
    const stOf = r => !r ? ["미작성", "tag-delayed"] : (r.status || "DONE") === "DONE" ? ["작성 완료", "tag-completed"] : ["작성 중", "tag-progress"];
    const units = (this.isPm() ? [["종합", W._findSaved(cur, "ALL", "")]] : []).concat(this.systems().map(sy => [sy, W._findSaved(cur, "SYS", sy)]));
    const items = units.map(([label, r]) => { const [txt, cls] = stOf(r);
      return `<span class="mw-week-item"><b>${escapeHtml(label)}</b><span class="status-tag ${cls}">${txt}</span></span>`; }).join("");
    return `<div class="card mw-sec mw-week"><span class="mw-week-title">이번 주 주간보고 · ${escapeHtml(cur.label || "")}</span>${items}
      <button type="button" class="btn btn-sm mw-week-go" data-btn="nav" data-click="GShell.go" data-click-args='["tab-weekly-report"]'>주간보고 작성 →</button></div>`;
  }
};
window.MyWork = MyWork;

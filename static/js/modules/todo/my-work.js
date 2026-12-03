// =============================================================================
// 내 업무 (MyWork) — 로그인한 사람이 이번 주 할 것을 한 화면에 (표 위주)
// -----------------------------------------------------------------------------
//  맨 위 한 줄 (MyWorkHello: 지연 · 마감 임박 · 미조치 · 미결 결함 · 미완료 Action)
//  ① 이번 주 내 Task   — 담당(owner)이 나인 최하위 Task 중 금주 · 차주 · 지연 (행을 누르면 WBS 상세 패널)
//     PM · 관리자는 대신 서브시스템별 미처리 건수 표
//  ② 주간보고          — 내 서브시스템(PM 은 전체)의 이번 주 작성 상태와 [작성] 바로가기
//  ③ 체크할 일 · 내 할 일 — TodoCenter (자동 확인할 일 + 직접 적는 할 일)
//  집계 기준은 CheckList · WeeklyReportManager · WBSEngine 의 것을 그대로 씀 (여기서 새로 정하지 않음)
// =============================================================================
var MyWork = {
  isPm() { const r = AuthManager.getCurrentRole(); return r === "SYS_ADMIN" || r === "PM"; },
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
    return (wbsData || []).filter(t => t.isLeaf && String(t.owner || "").indexOf(name) !== -1).map(t => {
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
      box.innerHTML = (this.isPm() ? this._sysTable() : this._taskTable()) + this._weeklyTable();
      ButtonStandard.apply(box);
      I18N.translateTree(box);
    }
    if (typeof TodoCenter !== "undefined") TodoCenter.render();
  },

  _taskTable() {
    const rows = this.myTasks(), pct = v => `${Math.round(parseFloat(v) || 0)}%`;
    const body = rows.length ? rows.map(({ t, st, when }) => `<tr class="mw-row" data-click="CheckList.openTask" data-click-args='${escapeHtml(JSON.stringify([t.id]))}'>
        <td class="u-tc"><span class="status-tag ${when === "지연" ? "tag-delayed" : when === "금주" ? "tag-progress" : "tag-ready"}">${when}</span></td>
        <td>${escapeHtml(t.id)}</td><td>${escapeHtml(t.name || "")}</td><td class="u-tc">${escapeHtml(t.system || "")}</td>
        <td class="u-tc">${escapeHtml(String(t.pStart || "").slice(5))} ~ ${escapeHtml(String(t.pEnd || "").slice(5))}</td>
        <td class="u-tc">${pct(t.pProg)}</td><td class="u-tc u-bold">${pct(t.aProg)}</td>
        <td class="u-tc"><span class="status-tag ${st.cssClass || ""}">${escapeHtml(st.label || "")}</span></td></tr>`).join("")
      : `<tr><td colspan="8" class="u-tc u-c-muted">이번 주 · 다음 주에 할 내 Task 가 없습니다 (담당자 칸에 내 이름이 있는 Task)</td></tr>`;
    return `<div class="card mw-sec"><div class="card-title"><span>① 이번 주 내 Task <b>${rows.length}</b></span><span class="u-fs-xs u-c-muted">행을 누르면 WBS 상세에서 진척 · 실제 날짜를 입력합니다</span></div>
      <div class="table-container"><table class="m-table mw-table"><thead><tr><th>구분</th><th>WBS ID</th><th>Task</th><th>서브시스템</th><th>계획 기간</th><th>계획</th><th>실적</th><th>상태</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
  },

  // PM · 관리자: 서브시스템별 미처리 건수 (CheckList 집계 그대로, 숫자를 누르면 그 화면)
  _sysTable() {
    const c = CheckList.collect(null, false);
    const by = (list, sysOf) => sy => list.filter(x => sysOf(x) === sy).length;
    const cols = [["지연 Task", by(c.delayed, x => x.t.system), "tab-wbs"], ["7일 안 마감", by(c.dueSoon, x => x.system), "tab-wbs"],
      ["미조치 VOC", by(c.vocs, x => x.system), "tab-voc"], ["미결 결함", by(c.defects, x => x.system), "tab-defects"], ["미완료 Action", by(c.actions, x => x.system || ((meetingsData || []).find(m => m.id === x._mtg) || {}).system), "tab-meeting"]];
    const body = this.systems().map(sy => `<tr><td class="u-bold">${escapeHtml(sy)}</td>${cols.map(([, f, tab]) => { const n = f(sy);
      return `<td class="u-tc">${n ? `<a href="#" class="u-bold" data-click="GShell.go" data-click-args='["${tab}"]'>${n}</a>` : `<span class="u-c-muted">0</span>`}</td>`; }).join("")}</tr>`).join("");
    return `<div class="card mw-sec"><div class="card-title"><span>① 서브시스템별 미처리</span><span class="u-fs-xs u-c-muted">숫자를 누르면 그 화면으로 갑니다</span></div>
      <div class="table-container"><table class="m-table mw-table"><thead><tr><th>서브시스템</th>${cols.map(c2 => `<th>${c2[0]}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div></div>`;
  },

  // 이번 주 주간보고 작성 상태 (서브시스템마다) + 작성 바로가기
  _weeklyTable() {
    const { cur } = this.week();
    if (!cur) return "";
    const W = WeeklyReportManager;
    const stOf = r => !r ? ["미작성", "tag-delayed"] : (r.status || "DONE") === "DONE" ? ["작성 완료", "tag-completed"] : ["작성 중", "tag-progress"];
    const rows = this.systems().map(sy => { const r = W._findSaved(cur, "SYS", sy), [txt, cls] = stOf(r);
      return `<tr><td class="u-bold">${escapeHtml(sy)}</td><td class="u-tc"><span class="status-tag ${cls}">${txt}</span></td><td>${escapeHtml((r && r.author) || "-")}</td><td>${escapeHtml(String((r && r.updatedAt) || "-").slice(0, 16))}</td></tr>`; }).join("");
    return `<div class="card mw-sec"><div class="card-title"><span>② 이번 주 주간보고 · ${escapeHtml(cur.fullLabel || "")}</span>
      <button type="button" class="btn btn-sm" data-btn="nav" data-click="GShell.go" data-click-args='["tab-weekly-report"]'>주간보고 작성 →</button></div>
      <div class="table-container"><table class="m-table mw-table"><thead><tr><th>서브시스템</th><th>상태</th><th>작성자</th><th>마지막 저장</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }
};
window.MyWork = MyWork;

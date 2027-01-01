// 시험에서만 쓰는 도구 — 화면(페이지) 안에 window.TestKit 으로 넣음 (addInitScript). 프로그램 소스에는 시험용 함수를 두지 않음
//  두 판의 E2E 와 deck_snapshot.js 가 함께 씀 (Workgroup 조립 때 tools/edition.py 가 복사)
window.TestKit = {
  // 샘플 프로젝트를 더하고 지금 프로젝트에 머묾 ([프로젝트 만들기] 창은 만든 프로젝트로 옮겨 갈 수 있음 — 창은 E2E 가 따로 시험)
  async addSample() {
    const snap = SampleProject.data("midterm"), users = (snap.projectUsers || []).filter(u => u && u.empNo && !ProjectContext.isAdminUser(u));
    delete snap.projectUsers;
    snap.projectConfig = Object.assign({}, snap.projectConfig, { projectName: SampleProject.NAME });
    const p = await ProjectTransfer.importAsNew(SampleProject.NAME, snap, users);
    await ProjectManager.refreshList();
    return p.id;
  },
  // 지금 연 주간보고를 작성 완료: 그 주차의 실적을 확정하고 → 완료 → 이어지는 시험이 실적을 고칠 수 있게 확정을 취소
  async completeReport() {
    const WM = WeeklyReportManager, rep = WM.currentWeekReport, { week, list } = WeekView.unconfirmed(rep.endDate, WeekView.systemsOf(rep));
    if (list.length) await WeekView.confirm(list, week);
    const ok = await WM.completeReport(false);
    if (list.length) await WeekView.unconfirm(list, week);
    return ok;
  },
  // 장표 배치 점검: 표 칸 글자가 행 높이를 넘음 · 표가 아래 선을 넘음 · 표가 아래 글자와 겹침
  layoutIssues(deck) {
    const H = deck.wide16x9 ? 7.5 : ExecDeck.AH, out = [];
    deck.slides.forEach((sl, si) => sl.els.forEach(e => {
      if (e.t !== "table") return;
      const pd = ExecDeck._cellPad(e), bottom = e.y + e.rows.reduce((a, r) => a + r.h, 0);
      const where = `#${si + 1} ${sl.name}`;
      if (bottom > H - 0.33) out.push(`${where}: table bottom ${bottom.toFixed(2)}`);
      e.rows.forEach((r, ri) => r.cells.forEach((c, ci) => {
        if (c.vMerge || c.hMerge) return;
        const h = e.rows.slice(ri, ri + (c.rowSpan || 1)).reduce((a, rr) => a + rr.h, 0);
        const need = ExecDeck.parasH(c.paras, e.cols.slice(ci, ci + (c.gridSpan || 1)).reduce((a, b) => a + b, 0) - pd.x * 2) + pd.y * 2;
        if (need > h + 0.005) out.push(`${where}: cell r${ri}c${ci} needs ${need.toFixed(3)} > ${h.toFixed(3)}`);
      }));
      const x1 = e.x + e.cols.reduce((a, b) => a + b, 0);
      sl.els.forEach(o => {
        if (o.t !== "text" || !(o.paras || []).some(q => q.text.trim())) return;
        if (o.y > e.y + 0.02 && o.y < bottom - 0.02 && o.x < x1 - 0.02 && o.x + o.w > e.x + 0.02) out.push(`${where}: text "${(o.paras[0].text || "").slice(0, 20)}" overlaps table`);
      });
    }));
    return out;
  },
  // 장표 요소의 글자 (표 칸 포함)
  elText(e) {
    if (e.t === "table") return e.rows.map(r => r.cells.map(c => (c.paras || []).map(q => q.text).join(" ")).join(" ")).join(" ");
    return (e.paras || []).map(q => q.text).join(" ");
  },
  // 주간보고 PPT 구성을 정해진 묶음으로 (화면에서는 장표를 하나씩 고름)
  deckPreset(id) {
    ExecDeck.saveOptions({ preset: id, sections: ExecDeck.preset(id).sections.slice() });
    DeckSettings.render();
  },
  // 자료 표에서 서브시스템 단위 자료만 체크
  checkSubsysItems() { document.querySelectorAll("#mtBody .mt-chk").forEach(c => { c.checked = MergeTable.item(c.value).unit === "sys"; }); }
};

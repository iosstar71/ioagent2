// =============================================================================
// 샘플 프로젝트의 시점 고르기 — 1년치 샘플(sample-snapshot.js)을 착수 · 중간 · 완료 시점의 모습으로 자름
// -----------------------------------------------------------------------------
//  샘플 자료 = 중간 시점(projectConfig.reportDate, 기준) 그대로의 자료 + 그 뒤의 일(만드는 곳: tools/build_sample.js)
//   - _act  : WBS Task 의 기준 뒤 실제 시작 · 종료 { aStart, aEnd }
//   - _fut  : 기준 뒤 바뀌는 값 [[날짜, { 필드: 값 }], …] — 그 날짜가 지난 시점에만
//   - _from : 기준 뒤 생기는 행 — 그 날짜 전 시점에는 없음
//  기준보다 앞 시점(착수)은 날짜로 되돌림: 그 뒤 생긴 행은 빼고, 실제 종료 · 완료 · 실적은 지움, 진척은 날짜 비율
//  기준 시점은 자료를 그대로 둠 (시험 기준 자료 — tools/tests/sample_coverage.js)
// =============================================================================
var SampleTimeline = {
  POINTS: [
    { id: "kickoff", name: "착수 시점", date: "2027-02-05", note: "착수보고 직후 — 계획 위주, 실적 거의 없음" },
    { id: "midterm", name: "중간 시점", date: null, note: "분석 · 설계 마무리 — 지연 · 결함 · 기준선 등 모든 경우 (기본)" },
    { id: "completion", name: "완료 시점", date: "2027-12-17", note: "오픈 · 안정화 — 테스트 · 이관 · 검수까지" }
  ],
  LISTS: ["wbsData", "reqMasterData", "vocData", "defectData", "patchData", "dependencyData", "deliverablesData", "meetingsData", "noticesData", "communicationsData", "weeklyReportsData", "staffingData"],

  point(id) { return this.POINTS.find(p => p.id === id) || this.POINTS[1]; },
  _days(d, n) { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); },
  _span(a, b) { return (new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000; },
  // a(0%) → b(값) 사이의 날짜 비율
  _lerp(cut, a, b, va, vb) { const all = this._span(a, b); return all <= 0 ? vb : Math.round(va + (vb - va) * Math.max(0, Math.min(1, this._span(a, cut) / all))); },

  // S: 샘플 자료(복사본을 만들어 고침), id: kickoff · midterm · completion
  at(snapshot, id) {
    const S = JSON.parse(JSON.stringify(snapshot)), cfg = S.projectConfig || {}, base = cfg.reportDate;
    const cut = this.point(id).date || base, past = cut < base, after = cut > base;
    cfg.reportDate = cut;
    this.LISTS.forEach(k => {
      if (!Array.isArray(S[k])) return;
      S[k] = S[k].filter(r => !(r._from && r._from > cut)).map(r => {
        (r._fut || []).filter(([d]) => d <= cut).sort((a, b) => a[0].localeCompare(b[0])).forEach(([, p]) => Object.assign(r, p));
        return r;
      });
    });
    // WBS: 실제 시작 · 종료와 진척
    (S.wbsData || []).forEach(t => {
      const act = t._act || {};
      if (after) {
        if (act.aStart && act.aStart <= cut) t.aStart = act.aStart;
        if (act.aEnd && act.aEnd <= cut) { t.aEnd = act.aEnd; if (t.isLeaf) t.aProg = 100; }
        else if (t.isLeaf && t.aStart && act.aEnd) {
          const from = t.aStart <= base ? base : t.aStart, v0 = t.aStart <= base ? (parseFloat(t.aProg) || 0) : 0;
          t.aProg = this._lerp(cut, from, act.aEnd, v0, 100);
        }
      } else if (past) {
        if (t.aStart && t.aStart > cut) { t.aStart = ""; t.aEnd = ""; if (t.isLeaf) t.aProg = 0; }
        else if (t.aEnd && t.aEnd > cut) { if (t.isLeaf) t.aProg = Math.min(99, this._lerp(cut, t.aStart, t.aEnd, 0, 100)); t.aEnd = ""; }
        else if (t.isLeaf && t.aStart && !t.aEnd) t.aProg = this._lerp(cut, t.aStart, base, 0, parseFloat(t.aProg) || 0);
      }
    });
    if (past) this._rewind(S, cut);
    // 투입 인력 실적은 기준 월까지만
    const ym = cut.slice(0, 7);
    (S.staffingData || []).forEach(r => Object.keys(r.actual || {}).forEach(m => { if (m > ym) delete r.actual[m]; }));
    cfg.baselines = (cfg.baselines || []).filter(b => !b.date || b.date <= cut);
    // 시점 표시 필드는 지움
    this.LISTS.forEach(k => (S[k] || []).forEach(r => { delete r._act; delete r._fut; delete r._from; }));
    return S;
  },

  // 기준보다 앞 시점: 그 뒤에 생긴 행 · 완료 · 실적을 되돌림
  _rewind(S, cut) {
    const day = v => String(v || "").slice(0, 10);
    const keep = (k, fn) => { if (Array.isArray(S[k])) S[k] = S[k].filter(fn); };
    keep("vocData", v => day(v.regDate) <= cut);
    keep("defectData", d => day(d.regDate) <= cut);
    keep("patchData", p => this._days(day(p.patchDate), -14) <= cut);
    keep("dependencyData", d => day(d.createdAt) <= cut);
    keep("noticesData", n => day(n.date) <= cut);
    keep("communicationsData", c => day(c.date) <= cut);
    keep("weeklyReportsData", w => day(w.endDate) <= cut);
    keep("meetingsData", m => this._days(day(m.date), -14) <= cut);
    keep("reqMasterData", r => !r.addedDate || day(r.addedDate) <= cut);
    (S.vocData || []).concat(S.defectData || []).forEach(v => {
      if (v.doneDate && day(v.doneDate) > cut) { v.doneDate = ""; v.status = "진행"; }
    });
    (S.patchData || []).forEach(p => { if (day(p.patchDate) > cut) p.status = "진행전"; });
    (S.dependencyData || []).forEach(d => {
      if (d.doneDate && day(d.doneDate) > cut) { d.doneDate = ""; d.status = "진행"; }
      if (day(d.checkedAt) > cut) d.checkedAt = day(d.createdAt);
      if (day(d.regDate) > cut) { d.regDate = ""; d.status = "요청전"; }
    });
    (S.deliverablesData || []).forEach(d => {
      if (d.doneDate && day(d.doneDate) > cut) d.doneDate = "";
      if (!d.doneDate) d.status = this._days(day(d.dueDate), -21) <= cut ? "작성중" : "작성전";
    });
    (S.meetingsData || []).forEach(m => {
      if (day(m.date) > cut) { m.status = "예정"; m.actionItems = []; }
      else m.actionItems = (m.actionItems || []).filter(a => !a.meetingDate || day(a.meetingDate) <= cut);
    });
    // 요구사항 상태: 연결된 Task 의 그 시점 실적으로
    const leaves = (S.wbsData || []).filter(t => t.isLeaf);
    (S.reqMasterData || []).forEach(r => {
      if (["삭제"].includes(r.status)) return;
      const L = leaves.filter(t => String(t.reqId || "") === String(r.id));
      r.status = L.length && L.every(t => t.aEnd) ? "완료" : L.some(t => t.aStart) ? "진행" : "진행전";
    });
  }
};
if (typeof window !== "undefined") window.SampleTimeline = SampleTimeline;
if (typeof module !== "undefined") module.exports = SampleTimeline;

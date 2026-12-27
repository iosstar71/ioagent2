// =============================================================================
// 2년짜리 대형 샘플을 1년 단위 프로젝트 두 개로 나누기 (IOSTAR-PM Bridge 처럼 여러 프로젝트를 견주는 시험 · 시연용)
//   node tools/split_large_sample.js <make_large_sample 결과.json> <2027 출력.json> <2028 출력.json>
//  - 2027 (1차년도): 원래 서브시스템 8개, 모두 끝남, 기준일 = 종료일
//  - 2028 (2차년도): 2차년도 · 2공장 · 3공장 서브시스템 17개, 기준일 2028-10-13 에 진행 중. WBS 번호는 1부터 다시
//  - 주간보고는 각각 make_large_sample_app.js 로 만듦
// =============================================================================
"use strict";
const fs = require("fs");
const [RAW, OUT1, OUT2] = process.argv.slice(2);
if (!OUT2) { console.error("usage: node tools/split_large_sample.js <large_raw.json> <2027.json> <2028.json>"); process.exit(1); }
const text = fs.readFileSync(RAW, "utf8");
const CUT = "2028-01-01";
const LISTS = ["wbsData", "reqMasterData", "vocData", "defectData", "patchData", "deliverablesData"];
const YEAR2 = m => /\d$/.test(m.code);   // MES2 · MES3 · MES4 …

function part(second) {
  const src = JSON.parse(text), S = src.data, P = S.projectConfig;
  S.subsystemsMeta = S.subsystemsMeta.filter(m => YEAR2(m) === second);
  const codes = new Set(S.subsystemsMeta.map(m => m.code));
  LISTS.forEach(k => { S[k] = S[k].filter(r => codes.has(r.system)); });
  S.staffingData = S.staffingData.filter(r => codes.has(r.subsystem));
  const inYear = d => (String(d) >= CUT) === second;
  S.meetingsData = S.meetingsData.filter(m => inYear(m.date));
  ["dependencyData", "riskData"].forEach(k => { S[k] = S[k].filter(r => inYear(r.regDate)); });
  ["noticesData", "communicationsData"].forEach(k => { S[k] = S[k].filter(r => inYear(r.date)); });
  P.milestones = P.milestones.filter(m => inYear(m.date));
  P.holidays = P.holidays.filter(h => inYear(h.date));
  P.channels = ["전체"].concat([...codes]);
  const w = Math.floor(100 / codes.size);
  S.subsystemsMeta.forEach((m, i) => { m.weight = w + (i === 0 ? 100 - w * codes.size : 0); });
  // 멤버: 그 해 담당 + 전체 담당(PM · QA). 뒤에 붙인 QA · PMO 지원은 2차년도
  const support = u => /^qa_\d+$/.test(u.empNo);
  src.users = src.users.filter(u => codes.has(u.subsystem) && !(support(u) && !second) || (support(u) && second) || (u.subsystem === "ALL" && !support(u)));
  if (!second) {
    P.projectName = "2027 스마트팩토리 MES 통합 구축 (1차년도 · 1공장)"; P.fileCode = "SF27";
    P.projectEndDate = "2027-12-31"; P.reportDate = "2027-12-31";
    src.projectName = P.projectName;
    return src;
  }
  P.projectName = "2028 스마트팩토리 MES 확산 구축 (2차년도 · 2 · 3공장)"; P.fileCode = "SF28";
  P.projectStartDate = "2028-01-03";
  P.baselines = (P.baselines || []).map(b => Object.assign(b, { date: "2028-02-25" }));
  P.milestones.forEach((m, i) => { m.id = `MS-${String(i + 1).padStart(2, "0")}`; m.name = m.name.replace(" (2차년도)", ""); });
  S.standardDeliverablesMeta.forEach(d => { if (d.defaultDate) d.defaultDate = new Date(Date.parse(d.defaultDate) + 364 * 864e5).toISOString().slice(0, 10); });
  S.meetingsData.forEach(m => { m.title = m.title.replace(" (2차년도)", ""); });
  // WBS 번호를 1부터 (선행 Task · 외부 의존의 연결도)
  const top = {}; S.wbsData.filter(t => +t.level === 1).forEach((t, i) => { top[t.id] = String(i + 1); });
  const re = ids => String(ids || "").split(/\s*,\s*/).filter(Boolean).map(x => { const [h, ...rest] = x.split("."); if (!top[h]) throw new Error("link outside the year: " + x); return [top[h]].concat(rest).join("."); }).join(", ");
  S.wbsData.forEach(t => { t.id = re(t.id); if (t.pred) t.pred = re(t.pred); });
  S.dependencyData.forEach(d => { d.tasks = re(d.tasks); });
  src.projectName = P.projectName;
  src.users.forEach(u => { if (u.subsystem === "PMO") u.subsystem = "PMO2"; });
  // 사업관리 서브시스템 이름은 PMO 그대로 (전체 진척에서 빼는 기준이 이 코드) · ID 의 -Y2 는 뺌
  return JSON.parse(JSON.stringify(src).replace(/PMO2/g, "PMO").replace(/(DEP|RSK|NOT|COMM)-Y2-/g, "$1-"));
}
[[false, OUT1], [true, OUT2]].forEach(([second, out]) => {
  const p = part(second), S = p.data;
  fs.writeFileSync(out, JSON.stringify(p));
  console.log(`${p.projectName}: subsystems ${S.subsystemsMeta.length} · WBS ${S.wbsData.length} · REQ ${S.reqMasterData.length} · VOC ${S.vocData.length} · defects ${S.defectData.length} · meetings ${S.meetingsData.length} · staffing ${S.staffingData.length} · members ${p.users.length}`);
});

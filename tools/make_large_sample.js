// =============================================================================
// 대형 프로젝트 시험 자료 만들기 (규모 · 속도 측정용 — PLAN_large_project.md P5)
//   node tools/make_large_sample.js <make_mfg_sample 결과.json> <출력.json>
//  - 제조 샘플(서브시스템 8 · WBS 약 1,000줄 · 1년)을 2년 · 서브시스템 25 · WBS 약 3,000줄 · 멤버 150 으로 키움
//    1차년도(2027): 원래 8개 — 모두 끝난 상태 (실적 100%, 요구사항 · VOC · 결함 완료)
//    2차년도(2028): 8개를 1년 뒤로 복사(PMO2 · MES2 …) + 2공장 · 3공장 9개(MES3 · QMS3 …) — 기준일 2028-10-13 에 진행 중
//  - 주간보고는 다음 단계(make_large_sample_app.js)에서 앱이 만듦 (작성 시점 자료 포함)
// =============================================================================
"use strict";
const fs = require("fs");
const [RAW, OUT] = process.argv.slice(2);
if (!RAW || !OUT) { console.error("usage: node tools/make_large_sample.js <mfg_raw.json> <out.json>"); process.exit(1); }
const src = JSON.parse(fs.readFileSync(RAW, "utf8"));
const S = src.data;
const SHIFT = 364;   // 52주 — 요일이 같게
const REF = "2028-10-13";

const clone = x => JSON.parse(JSON.stringify(x));
const D = s => new Date(s.slice(0, 10) + "T00:00:00Z");
const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) + s.slice(10); };
const DATE = /^\d{4}-\d{2}-\d{2}/, MONTH = /^(\d{4})-(\d{2})$/;
// 날짜 글자는 52주 뒤로, "2027-03" 같은 월 열쇠는 한 해 뒤로
function shift(o) {
  if (Array.isArray(o)) return o.map(shift);
  if (o && typeof o === "object") {
    const r = {};
    Object.keys(o).forEach(k => { const m = MONTH.exec(k); r[m ? `${+m[1] + 1}-${m[2]}` : k] = shift(o[k]); });
    return r;
  }
  return typeof o === "string" && DATE.test(o) ? addDays(o, SHIFT) : o;
}

// ---- 1차년도: 모두 끝난 상태 ----
const DONE_V = ["완료", "요구 반영", "삭제", "보류"];
S.wbsData.forEach(t => { if (t.isLeaf || !S.wbsData.some(c => c !== t && String(c.id).startsWith(t.id + "."))) { t.aProg = 100; t.aStart = t.aStart || t.pStart; t.aEnd = t.aEnd || t.pEnd; } });
S.reqMasterData.forEach(r => { if (r.status === "진행" || r.status === "진행전") r.status = "완료"; });
S.vocData.forEach(v => { if (DONE_V.indexOf(v.status) === -1) { v.status = "완료"; v.closedDate = v.closedDate || v.targetDate || v.reqDate; } });
S.defectData.forEach(d => { if (d.status !== "삭제") { d.status = "완료"; d.closedDate = d.closedDate || d.targetDate || d.regDate; } });
S.deliverablesData.forEach(d => { d.aDate = d.aDate || d.pDate; d.status = "보완완료"; });
S.meetingsData.forEach(m => { m.status = "완료"; (m.actionItems || []).forEach(a => { if (a.status !== "삭제") a.status = "완료"; }); });

// ---- 복사할 서브시스템: 2차년도 8 + 2공장 7 + 3공장 2 = 17 ----
const BASE = S.subsystemsMeta.map(m => m.code);
const NON_PMO = BASE.filter(c => c !== "PMO");
const CLONES = BASE.map(c => ({ from: c, code: c + "2", batch: 2, label: "2차년도" }))
  .concat(NON_PMO.map(c => ({ from: c, code: c + "3", batch: 3, label: "2공장" })))
  .concat(NON_PMO.slice(0, 2).map(c => ({ from: c, code: c + "4", batch: 4, label: "3공장" })));

// ---- 멤버 150명: 복사한 서브시스템마다 PL 1 + 멤버 6, 나머지는 PMO · QA ----
const SUR = "김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진나엄채원천방공현함변염여추도소석선설마길연위표명기반라왕금옥육인맹제모탁국어은편용".split("");
const GIV = ["민준", "서연", "도윤", "하은", "시우", "지유", "주원", "서윤", "예준", "지민", "하준", "채원", "준우", "수아", "건우", "지아", "현우", "다은", "유준", "예린", "정우", "소율", "승민", "윤서", "지호", "가은", "태윤", "나연", "은찬", "하린"];
let nameNo = 0;
const newName = title => `${SUR[nameNo % SUR.length]}${GIV[Math.floor(nameNo++ / SUR.length) % GIV.length]} ${title}`;
const users = src.users.slice();
const teamOf = code => src.users.filter(u => u.subsystem === code);
const nameMap = {};   // 복사본 코드 → { 원래 이름: 새 이름 }
CLONES.forEach(c => {
  const old = teamOf(c.from), map = {};
  const need = 7;
  for (let i = 0; i < need; i++) {
    const o = old[i % Math.max(1, old.length)] || { role: "MEMBER", dept: "" };
    const lead = i === 0;
    const u = { empNo: `${c.code.toLowerCase()}_${i + 1}`, name: newName(lead ? "책임" : i < 3 ? "선임" : "사원"), role: lead ? "LEAD" : "MEMBER",
      subsystem: c.code, dept: `${c.label} ${c.from} 팀`, lang: "ko" };
    users.push(u);
    if (old[i]) map[old[i].name] = u.name;
  }
  map.__pl = users.find(u => u.subsystem === c.code && u.role === "LEAD").name;
  nameMap[c.code] = map;
});
while (users.length < 150) users.push({ empNo: `qa_${users.length}`, name: newName("선임"), role: "MEMBER", subsystem: users.length % 2 ? "ALL" : "PMO", dept: "QA · PMO 지원", lang: "ko" });

// ---- WBS 번호: 최상위 번호를 서브시스템마다 새로 ----
const l1 = {}; S.wbsData.filter(t => +t.level === 1).forEach(t => { l1[t.system] = String(t.id); });
const sysOfL1 = {}; Object.keys(l1).forEach(s => { sysOfL1[l1[s]] = s; });
let nextL1 = Math.max(...Object.values(l1).map(Number)) + 1;
CLONES.forEach(c => { c.l1 = String(nextL1++); });
const cloneOf = (batch, sys) => CLONES.find(x => x.batch === batch && x.from === sys);
function mapWbsId(id, c) {
  const [head, ...rest] = String(id).split(".");
  const sys = sysOfL1[head], to = sys && (sys === c.from ? c : cloneOf(c.batch, sys));
  return to ? [to.l1].concat(rest).join(".") : String(id);
}
const mapPred = (pred, c) => String(pred || "").split(/\s*,\s*/).filter(Boolean).map(tok => {
  const m = /^(.*?)((?:FS|SS|FF)(?:[+-]\d+)?)?$/i.exec(tok);
  return mapWbsId(m[1], c) + (m[2] || "");
}).join(", ");
const swapCode = (s, c) => String(s).replace(new RegExp(`(^|[-_])${c.from}([-_]|$)`), `$1${c.code}$2`);

let dlvNo = Math.max(0, ...S.deliverablesData.map(d => +d.id || 0));
let seq = 0;
const out = { wbs: [], req: [], voc: [], def: [], pat: [], dlv: [], mtg: [], staff: [] };
CLONES.forEach(c => {
  const nm = nameMap[c.code], who = n => nm[n] || (n ? nm.__pl : n);
  const idm = {};
  S.wbsData.filter(t => t.system === c.from).forEach(t0 => {
    const t = shift(clone(t0));
    t.id = mapWbsId(t0.id, c); t.system = c.code; t.owner = who(t0.owner);
    if (+t.level === 1) t.name = `${t0.name} (${c.label})`;
    if (t0.pred) t.pred = mapPred(t0.pred, c);
    if (t0.reqId) t.reqId = swapCode(t0.reqId, c);
    ["_uid", "predUids", "reqUid", "status", "_effDays", "_sumWeight", "_effRawW", "_adjPct"].forEach(k => delete t[k]);
    out.wbs.push(t);
  });
  S.reqMasterData.filter(r => r.system === c.from).forEach(r0 => { const r = shift(clone(r0)); r.id = swapCode(r0.id, c); idm[r0.id] = r.id; r.system = c.code; delete r._uid; out.req.push(r); });
  S.vocData.filter(v => v.system === c.from).forEach(v0 => {
    const v = shift(clone(v0)); v.id = swapCode(v0.id, c); idm[v0.id] = v.id; v.system = c.code; delete v._uid;
    if (v.reqLink) v.reqLink = idm[v0.reqLink] || swapCode(v0.reqLink, c);
    out.voc.push(v);
  });
  out.req.filter(r => r.system === c.code && r.srcVoc).forEach(r => { r.srcVoc = swapCode(r.srcVoc, c); });
  S.defectData.filter(d => d.system === c.from).forEach(d0 => { const d = shift(clone(d0)); d.id = `${d0.id}-${c.code}`; idm[d0.id] = d.id; d.system = c.code; delete d._uid; out.def.push(d); });
  S.patchData.filter(p => p.system === c.from).forEach(p0 => {
    const p = shift(clone(p0)); p.id = `${p0.id}-${c.code}`; p.system = c.code; delete p._uid;
    if (p.sourceId) p.sourceId = idm[p0.sourceId] || p0.sourceId;
    out.pat.push(p);
  });
  S.deliverablesData.filter(d => d.system === c.from).forEach(d0 => { const d = shift(clone(d0)); d.id = ++dlvNo; d.system = c.code; d.manager = who(d0.manager); delete d._uid; out.dlv.push(d); });
  S.meetingsData.filter(m => m.system === c.from).forEach(m0 => {
    const m = shift(clone(m0)); m.id = `MTG-${m.date.replace(/-/g, "")}-${c.code}-${++seq}`; m.system = c.code; m.host = who(m0.host);
    (m.attendees || []).forEach(a => { a.name = who(a.name); });
    (m.actionItems || []).forEach((a, i) => { a.id = `${m.id}-A${i + 1}`; a.meetingId = m.id; a.assignee = who(a.assignee); a.requester = who(a.requester); });
    out.mtg.push(m);
  });
  S.staffingData.filter(r => r.subsystem === c.from).forEach((r0, i) => {
    const r = shift(clone(r0)); r._uid = `stf-${c.code}-${i}`; r.subsystem = c.code; r.company = `${c.label} ${r0.company || ""}`.trim();
    if (r0.name) r.name = who(r0.name);
    if (r0.empNo) { const u = users.filter(x => x.subsystem === c.code)[i]; if (u) { r.empNo = u.empNo; r.name = u.name; } }
    out.staff.push(r);
  });
});
// 전체(ALL · PMO 공통) 회의는 2차년도에 한 벌
S.meetingsData.filter(m => !BASE.includes(m.system) || m.system === "ALL").forEach(m0 => {
  const m = shift(clone(m0)); m.id = `MTG-${m.date.replace(/-/g, "")}-Y2-${++seq}`; m.title = `${m0.title} (2차년도)`;
  (m.actionItems || []).forEach((a, i) => { a.id = `${m.id}-A${i + 1}`; a.meetingId = m.id; });
  out.mtg.push(m);
});

S.wbsData = S.wbsData.concat(out.wbs);
S.reqMasterData = S.reqMasterData.concat(out.req);
S.vocData = S.vocData.concat(out.voc);
S.defectData = S.defectData.concat(out.def);
S.patchData = S.patchData.concat(out.pat);
S.deliverablesData = S.deliverablesData.concat(out.dlv);
S.meetingsData = S.meetingsData.concat(out.mtg);
S.staffingData = S.staffingData.concat(out.staff);
S.weeklyReportsData = [];

// ---- 서브시스템 · 프로젝트 설정 ----
const W = Math.floor(100 / (BASE.length + CLONES.length));
S.subsystemsMeta = S.subsystemsMeta.map(m => Object.assign(m, { weight: W, desc: `${m.desc} (1차년도 — 2027 오픈)` }))
  .concat(CLONES.map(c => { const m = clone(S.subsystemsMeta.find(x => x.code === c.from)); return Object.assign(m, { code: c.code, name: c.code, weight: W, pm: nameMap[c.code].__pl, desc: `${m.desc.replace(/ \(1차년도.*\)$/, "")} (${c.label})` }); }));
S.subsystemsMeta[0].weight += 100 - W * S.subsystemsMeta.length;
const P = S.projectConfig;
P.projectName = "대형 시험 — 2년 · 서브시스템 25 · WBS 3,000줄";
P.projectEndDate = addDays(P.projectEndDate, SHIFT);
P.reportDate = REF;
P.holidays = (P.holidays || []).concat((P.holidays || []).map(h => shift(clone(h))));
P.milestones = (P.milestones || []).concat((P.milestones || []).map((m, i) => Object.assign(shift(clone(m)), { id: `MS-Y2-${i + 1}`, name: `${m.name} (2차년도)` })));
if (Array.isArray(P.channels)) P.channels = P.channels.slice();

src.users = users;
src.projectName = P.projectName;
fs.writeFileSync(OUT, JSON.stringify(src));
const L = S.wbsData.filter(t => !S.wbsData.some(c => c !== t && String(c.id).startsWith(t.id + "."))).length;
console.log(`subsystems ${S.subsystemsMeta.length} · WBS ${S.wbsData.length} (leaf ${L}) · REQ ${S.reqMasterData.length} · VOC ${S.vocData.length} · defects ${S.defectData.length} · patches ${S.patchData.length} · deliverables ${S.deliverablesData.length} · meetings ${S.meetingsData.length} · staffing ${S.staffingData.length} · members ${users.length} · ${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB`);

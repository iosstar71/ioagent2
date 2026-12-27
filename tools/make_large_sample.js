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
  if (typeof o !== "string") return o;
  // 글 속의 "10/16" 같은 날짜도 같은 요일이 되게 옮김
  return DATE.test(o) ? addDays(o, SHIFT) : o.replace(/(?<![\d./])(1[0-2]|[1-9])\/(3[01]|[12]\d|[1-9])(?![\d/])/g, (_, m, d) => { const x = addDays(`2027-${m.padStart(2, "0")}-${d.padStart(2, "0")}`, SHIFT); return `${+x.slice(5, 7)}/${+x.slice(8, 10)}`; });
}
const ORG = clone(S);   // 2차년도는 진행 중인 원래 모습을 복사 (1차년도를 끝난 상태로 바꾸기 전)

// ---- 1차년도: 모두 끝난 상태 ----
const DONE_V = ["완료", "삭제", "보류"], Y1_END = S.projectConfig.projectEndDate;
const until = d => (d > Y1_END ? Y1_END : d);
const parents = new Set(S.wbsData.map(t => String(t.id).replace(/\.?[^.]+$/, "")));
S.wbsData.filter(t => !parents.has(String(t.id))).forEach((t, i) => {
  if (+t.aProg === 100 && t.aEnd) return;
  t.aProg = 100; t.status = "완료"; t.aStart = t.aStart || t.pStart;
  t.aEnd = until(i % 9 === 0 ? addDays(t.pEnd, 7) : t.pEnd);   // 일부는 한 주 늦게 끝남
});
S.reqMasterData.forEach(r => { if (r.status === "진행" || r.status === "진행전") r.status = "완료"; });
S.vocData.forEach(v => { if (DONE_V.indexOf(v.status) === -1) { v.status = "완료"; v.doneDate = v.doneDate || v.dueDate || v.regDate; v.action = "기능 반영 완료"; } });
S.defectData.forEach(d => { if (d.status !== "삭제" && d.status !== "완료") { d.status = "완료"; d.doneDate = d.doneDate || d.dueDate || d.regDate; d.action = "수정 · 재시험 완료"; if (d.cause === "원인 분석 중") d.cause = "업무 규칙 해석 차이"; } });
S.patchData.forEach(p => { if (p.status !== "취소") p.status = "완료"; });
S.deliverablesData.forEach(d => { d.doneDate = d.doneDate || d.dueDate; d.status = "보완완료"; });
S.meetingsData.forEach(m => { m.status = "완료"; (m.actionItems || []).forEach(a => { if (a.status !== "삭제") a.status = "완료"; }); });
S.dependencyData.forEach(d => { if (d.status !== "완료") { d.status = "완료"; d.doneDate = d.promiseDate || d.needDate; d.checkedAt = d.doneDate; } });
S.riskData.forEach(k => { if (k.status !== "종료") { k.status = "종료"; k.log = [{ at: `${k.dueDate} 17:00:00`, by: "한도윤 수석PM", text: "상태: 진행 → 종료 (조치 완료)" }].concat(k.log || []); } });
S.communicationsData.forEach(c => { c.status = "RESOLVED"; });
S.staffingData.forEach(r => { r.actual = Object.assign({}, r.plan, r.actual); });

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
    if (old[i]) { map[old[i].name] = u.name; map[old[i].empNo] = u.empNo; }
  }
  const pl = users.find(u => u.subsystem === c.code && u.role === "LEAD");
  map.__pl = pl.name; map.__plId = pl.empNo;
  nameMap[c.code] = map;
});
// 사람(이름이나 멤버 ID) → 복사본 팀의 같은 자리 사람. 전체 담당(PM · QA)은 그대로, 다른 팀 사람은 그 팀 PL
const COMMON = new Set(src.users.filter(u => u.subsystem === "ALL").flatMap(u => [u.empNo, u.name]));
const whoIn = (nm, n) => nm[n] || (!n || COMMON.has(n) ? n : /^[a-z]\w*$/.test(n) ? nm.__plId : nm.__pl);
while (users.length < 150) users.push({ empNo: `qa_${users.length}`, name: newName("선임"), role: "MEMBER", subsystem: users.length % 2 ? "ALL" : "PMO", dept: "QA · PMO 지원", lang: "ko" });

// ---- WBS 번호: 최상위 번호를 서브시스템마다 새로 ----
const l1 = {}; S.wbsData.filter(t => +t.level === 1).forEach(t => { l1[t.system] = String(t.id); });
const sysOfL1 = {}; Object.keys(l1).forEach(s => { sysOfL1[l1[s]] = s; });
let nextL1 = Math.max(...Object.values(l1).map(Number)) + 1;
CLONES.forEach(c => { c.l1 = String(nextL1++); });
const cloneOf = (batch, sys) => CLONES.find(x => x.batch === batch && x.from === sys);
function mapWbsId(id, c) {
  const [head, ...rest] = String(id).split(".");
  const sys = sysOfL1[head], to = sys && (sys === c.from ? c : cloneOf(c.batch, sys) || cloneOf(2, sys));   // 2 · 3공장에 없는 서브시스템은 2차년도 것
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
  const nm = nameMap[c.code], who = n => whoIn(nm, n);
  const idm = {};
  ORG.wbsData.filter(t => t.system === c.from).forEach(t0 => {
    const t = shift(clone(t0));
    t.id = mapWbsId(t0.id, c); t.system = c.code; t.owner = who(t0.owner);
    if (+t.level === 1) t.name = `${t0.name} (${c.label})`;
    if (t0.pred) t.pred = mapPred(t0.pred, c);
    if (t0.reqId) t.reqId = swapCode(t0.reqId, c);
    ["_uid", "predUids", "reqUid", "status", "_effDays", "_sumWeight", "_effRawW", "_adjPct"].forEach(k => delete t[k]);
    out.wbs.push(t);
  });
  ORG.reqMasterData.filter(r => r.system === c.from).forEach(r0 => { const r = shift(clone(r0)); r.id = swapCode(r0.id, c); idm[r0.id] = r.id; r.system = c.code; delete r._uid; out.req.push(r); });
  ORG.vocData.filter(v => v.system === c.from).forEach(v0 => {
    const v = shift(clone(v0)); v.id = swapCode(v0.id, c); idm[v0.id] = v.id; v.system = c.code; delete v._uid;
    out.voc.push(v);
  });
  ORG.defectData.filter(d => d.system === c.from).forEach(d0 => { const d = shift(clone(d0)); d.id = `${d0.id}-${c.code}`; idm[d0.id] = d.id; d.system = c.code; delete d._uid; out.def.push(d); });
  ORG.patchData.filter(p => p.system === c.from).forEach(p0 => {
    const p = shift(clone(p0)); p.id = `${p0.id}-${c.code}`; p.system = c.code; delete p._uid;
    if (p.sourceId) p.sourceId = idm[p0.sourceId] || p0.sourceId;
    out.pat.push(p);
  });
  ORG.deliverablesData.filter(d => d.system === c.from).forEach(d0 => { const d = shift(clone(d0)); d.id = ++dlvNo; d.system = c.code; d.owner = who(d0.owner); delete d._uid; out.dlv.push(d); });
  ORG.meetingsData.filter(m => m.system === c.from).forEach(m0 => {
    const m = shift(clone(m0)); m.id = `MTG-${m.date.replace(/-/g, "")}-${c.code}-${++seq}`; m.system = c.code; m.host = who(m0.host);
    (m.attendees || []).forEach(a => { a.name = who(a.name); });
    (m.actionItems || []).forEach((a, i) => { a.id = `${m.id}-A${i + 1}`; a.meetingId = m.id; a.owner = who(a.owner); a.requester = who(a.requester); });
    out.mtg.push(m);
  });
  ORG.staffingData.filter(r => r.subsystem === c.from).forEach((r0, i) => {
    const r = shift(clone(r0)); r._uid = `stf-${c.code}-${i}`; r.subsystem = c.code; r.company = `${c.label} ${r0.company || ""}`.trim();
    if (r0.name) r.name = who(r0.name);
    if (r0.empNo && r0.empNo !== "TBD") r.empNo = who(r0.empNo);
    out.staff.push(r);
  });
});
const map2 = Object.assign({}, ...CLONES.filter(c => c.batch === 2).map(c => nameMap[c.code]));   // 원래 사람 → 2차년도 사람
const who2 = n => map2[n] || n, pad3 = n => String(n).padStart(3, "0");
// 전체(ALL · PMO 공통) 회의는 2차년도에 한 벌
ORG.meetingsData.filter(m => !BASE.includes(m.system) || m.system === "ALL").forEach(m0 => {
  const m = shift(clone(m0)); m.id = `MTG-${m.date.replace(/-/g, "")}-Y2-${++seq}`; m.title = `${m0.title} (2차년도)`;
  m.host = who2(m0.host);
  (m.attendees || []).forEach(a => { a.name = who2(a.name); });
  (m.actionItems || []).forEach((a, i) => { a.id = `${m.id}-A${i + 1}`; a.meetingId = m.id; a.owner = who2(a.owner); a.requester = who2(a.requester); if (a.system && a.system !== "ALL") a.system += "2"; });
  out.mtg.push(m);
});
// 외부 의존 · 리스크 · 공지 · 게시판은 2차년도에 한 벌
const Y2 = CLONES.filter(c => c.batch === 2), sys2 = x => (BASE.includes(x) ? x + "2" : x);
const y2 = (o0, prefix, i) => Object.assign(shift(clone(o0)), { id: `${prefix}-Y2-${pad3(i + 1)}` });
out.dep = ORG.dependencyData.map((d0, i) => {
  const d = y2(d0, "DEP", i); d._uid = `dep-${d.id}`; d.taskUids = []; d.owner = who2(d0.owner); d.system = sys2(d0.system); d.systems = (d0.systems || []).map(sys2);
  d.tasks = String(d0.tasks || "").split(/\s*,\s*/).filter(Boolean).map(t => mapWbsId(t, Y2[0])).join(", ");
  d.log.forEach(l => { l.by = who2(l.by); });
  return d;
});
out.risk = ORG.riskData.map((k0, i) => { const k = y2(k0, "RSK", i); k._uid = `rsk-${k.id}`; k.owner = who2(k0.owner); k.system = sys2(k0.system); k.log.forEach(l => { l.by = who2(l.by); }); return k; });
out.notice = ORG.noticesData.map((n0, i) => { const n = y2(n0, "NOT", i); n.author = who2(n0.author); n.authorEmpNo = who2(n0.authorEmpNo); return n; });
out.comm = ORG.communicationsData.map((c0, i) => {
  const c = y2(c0, "COMM", i); c.channel = sys2(c0.channel);
  [c].concat(c.replies || []).forEach(x => { x.author = who2(x.author); x.authorEmpNo = who2(x.authorEmpNo); x.role = sys2(x.role); });
  return c;
});


// ---- 공장 · 서브시스템마다 다른 진행 상황 (며칠 늦는가, 음수 = 앞섬) ----
//  이야기: 1공장 확장(2차년도)은 거의 계획대로 · 2공장은 MES · WMS 를 중심으로 지연 · 3공장은 앞 공장 경험으로 조금 앞섬
const LAG = { MES2: 4, QMS2: -5, WMS2: 10, EMS2: 0, OEE2: -8, EAI2: 6, BI2: 0,
  MES3: 38, QMS3: 18, WMS3: 48, EMS3: 8, OEE3: 26, EAI3: 32, BI3: 14, MES4: -14, QMS4: -6 };
const dayNo = d => Math.round(D(d) / 864e5);
const weekday = d => { const w = D(d).getUTCDay(); return w === 6 ? addDays(d, 2) : w === 0 ? addDays(d, 1) : d; };
const Y2_START = "2028-01-03";
const outParents = new Set(out.wbs.map(t => String(t.id).replace(/\.?[^.]+$/, "")));
out.wbs.filter(t => LAG[t.system] && !outParents.has(String(t.id)) && t.pStart && t.pEnd).forEach((t, i) => {
  // 늦음 · 앞섬은 사업 초반에는 작고 갈수록 커짐 (7월쯤부터 그대로)
  const slip = Math.round(LAG[t.system] * Math.min(1, Math.max(0, dayNo(t.pStart) - dayNo(Y2_START)) / 190)) + (LAG[t.system] > 0 ? i % 3 : 0);
  let from = weekday(addDays(t.pStart, slip)), to = weekday(addDays(t.pEnd, slip));
  if (from < Y2_START) from = Y2_START;
  if (to < from) to = from;
  if (to <= REF) Object.assign(t, { aStart: from, aEnd: to, aProg: 100 });
  else if (from <= REF) Object.assign(t, { aStart: from, aEnd: "", aProg: Math.min(90, Math.max(10, Math.round((dayNo(REF) - dayNo(from) + 1) / (dayNo(to) - dayNo(from) + 1) * 10) * 10)) });
  else Object.assign(t, { aStart: "", aEnd: "", aProg: 0 });
});
// 산출물 · 결함 · VOC: 늦는 만큼 완료가 밀림(기준일을 넘으면 아직 진행), 앞서면 남은 것도 끝냄
const lateBy = (r, k, max) => { const lag = LAG[r.system] || 0; return lag > 0 && r[k] ? addDays(r[k], Math.min(max || 99, Math.round(lag / 2))) : r[k]; };
out.dlv.forEach(d => {
  if (d.doneDate) { d.doneDate = lateBy(d, "doneDate"); if (d.doneDate > REF) { d.doneDate = ""; d.status = "작성중"; } }
  else if (LAG[d.system] < 0 && d.dueDate && addDays(d.dueDate, LAG[d.system]) <= REF) { d.doneDate = weekday(addDays(d.dueDate, LAG[d.system])); d.status = "보완완료"; }
});
[[out.def, "수정 중", "수정 · 재시험 완료"], [out.voc, "개발 반영 중", "기능 반영 완료"]].forEach(([rows, doing, done]) => rows.forEach(r => {
  if (r.status === "완료" && r.doneDate) { r.doneDate = lateBy(r, "doneDate", 6); if (r.doneDate > REF) Object.assign(r, { status: "진행", doneDate: "", action: doing }); }
  else if (LAG[r.system] < 0 && r.status === "진행" && r.regDate && addDays(r.regDate, 5) <= REF) Object.assign(r, { status: "완료", doneDate: weekday(addDays(r.regDate, 5)) > REF ? REF : weekday(addDays(r.regDate, 5)), action: done });
}));
// 3공장은 결함이 적음 (패치와 이어진 것은 둠)
const patched = new Set(out.pat.map(p => p.sourceId));
out.def = out.def.filter((d, i) => !(d.system.endsWith("4") && i % 2 && !patched.has(d.id)));
// 결함 · VOC 가 아직 진행이면 그 패치도 배포 전
const open = new Set(out.def.concat(out.voc).filter(r => r.status === "진행").map(r => r.id));
out.pat.forEach(p => { if (open.has(p.sourceId) && p.status === "완료") p.status = "진행전"; });
// 투입 공수: 지연이 큰 곳은 8월부터 초과 투입
out.staff.forEach(r => { const lag = LAG[r.subsystem] || 0; if (lag >= 18) ["2028-08", "2028-09", "2028-10"].forEach(m => { if (r.actual[m]) r.actual[m] = Math.round((r.actual[m] + (lag >= 38 ? 0.3 : 0.2)) * 100) / 100; }); });
[["이슈", "MES3", "상", "2공장 MES 구현 지연 — 통합테스트 착수가 밀림", "개발 인력 초과 투입 · 핵심 공정 화면부터 순서 조정", "2028-08-21", "2028-11-03"],
  ["이슈", "WMS3", "상", "2공장 WMS 재고 이관 기준 미확정으로 구현 지연", "현업 확정 회의 주 2회 · 1공장 기준 먼저 적용", "2028-08-07", "2028-10-27"],
  ["리스크", "EAI3", "중", "2공장 인터페이스 시험이 오픈 일정에 겹칠 가능성", "1공장 전문 재사용 · 연계 시험 자동화", "2028-09-11", "2028-11-10"]].forEach(([kind, system, impact, title, action, regDate, dueDate]) => {
  const id = `RSK-Y2-${pad3(out.risk.length + 1)}`;
  out.risk.push({ _uid: `rsk-${id}`, id, kind, system, impact, title, action, status: "진행", owner: nameMap[system].__plId, regDate, dueDate, log: [{ at: `${regDate} 10:00:00`, by: nameMap[system].__pl, text: "등록" }] });
});

S.wbsData = S.wbsData.concat(out.wbs);
S.reqMasterData = S.reqMasterData.concat(out.req);
S.vocData = S.vocData.concat(out.voc);
S.defectData = S.defectData.concat(out.def);
S.patchData = S.patchData.concat(out.pat);
S.deliverablesData = S.deliverablesData.concat(out.dlv);
S.meetingsData = S.meetingsData.concat(out.mtg);
S.staffingData = S.staffingData.concat(out.staff);
S.dependencyData = S.dependencyData.concat(out.dep);
S.riskData = S.riskData.concat(out.risk);
S.noticesData = S.noticesData.concat(out.notice);
S.communicationsData = S.communicationsData.concat(out.comm);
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
// 2028년 공휴일 (음력 명절이 있어 밀지 않고 적음) + 회사 휴무는 한 해 뒤로
const HOL_2028 = [["신정", "01-01"], ["설날 연휴", "01-26"], ["설날", "01-27"], ["설날 연휴", "01-28"], ["삼일절", "03-01"], ["부처님오신날", "05-02"], ["어린이날", "05-05"], ["현충일", "06-06"], ["광복절", "08-15"],
  ["추석 연휴", "10-02"], ["추석 · 개천절", "10-03"], ["추석 연휴", "10-04"], ["대체공휴일(개천절)", "10-05"], ["한글날", "10-09"], ["성탄절", "12-25"]].map(([name, d]) => ({ type: "NATIONAL", name, date: `2028-${d}` }));
P.holidays = (P.holidays || []).concat(HOL_2028, (P.holidays || []).filter(h => h.type !== "NATIONAL").map(h => shift(clone(h))));
P.milestones = (P.milestones || []).concat((P.milestones || []).map((m, i) => Object.assign(shift(clone(m)), { id: `MS-Y2-${i + 1}`, scope: sys2(m.scope), name: `${m.name} (2차년도)` })));
if (Array.isArray(P.channels)) P.channels = P.channels.slice();

src.users = users;
src.projectName = P.projectName;
fs.writeFileSync(OUT, JSON.stringify(src));
const L = S.wbsData.filter(t => !S.wbsData.some(c => c !== t && String(c.id).startsWith(t.id + "."))).length;
console.log(`subsystems ${S.subsystemsMeta.length} · WBS ${S.wbsData.length} (leaf ${L}) · REQ ${S.reqMasterData.length} · VOC ${S.vocData.length} · defects ${S.defectData.length} · patches ${S.patchData.length} · deliverables ${S.deliverablesData.length} · meetings ${S.meetingsData.length} · staffing ${S.staffingData.length} · members ${users.length} · ${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB`);

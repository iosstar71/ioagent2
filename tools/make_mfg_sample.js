// =============================================================================
// 제조 샘플 프로젝트 JSON 만들기 (교육 · 시연 · 큰 자료 시험용) — 앱 안의 [🧪 샘플 프로젝트]와는 별개
//   node tools/make_mfg_sample.js <출력.json>
//  - 12개월(2027-01 ~ 12), 기준일 2027-10-15 (통합테스트 중), 서브시스템 8개, WBS 약 1,000줄, 요구사항 50개,
//    VOC · 테스트 결함 · 회의 · 주간보고 · 패치 · 산출물 · 투입 인력 · 외부 의존 · 리스크 · 이슈 · 공지 · 게시판
//  - ① 자료를 여기서 만들고(같은 씨앗 → 같은 결과) ② 앱(배포본)에 [프로젝트 가져오기]로 넣어 진척 계산 · 주간보고
//    작성 시점 자료를 앱이 만들게 한 뒤 ③ 앱의 [현재 프로젝트 JSON 파일로 저장] 형식으로 내보냄 → 그대로 불러올 수 있음
//    ② · ③ 은 node tools/make_mfg_sample_app.js <이 결과.json> <내보낼.json>
// =============================================================================
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const OUT = process.argv[2] || path.join(os.tmpdir(), "mfg_sample.json");

// ---- 같은 결과가 나오는 난수 ----
let seed = 20271015;
const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = arr => arr[Math.floor(rnd() * arr.length)];
const pad = (n, w = 2) => String(n).padStart(w, "0");

// ---- 날짜 ----
const D = s => new Date(s + "T00:00:00Z");
const iso = d => d.toISOString().slice(0, 10);
const add = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const span = (a, b) => Math.round((D(b) - D(a)) / 86400000);
const HOLI = ["2027-01-01", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-03-01", "2027-05-05", "2027-05-13", "2027-06-06", "2027-08-15", "2027-08-16", "2027-09-14", "2027-09-15", "2027-09-16", "2027-10-03", "2027-10-04", "2027-10-09", "2027-10-11", "2027-12-25"];
const isOff = s => { const w = D(s).getUTCDay(); return w === 0 || w === 6 || HOLI.includes(s); };
const work = s => { while (isOff(s)) s = add(s, 1); return s; };      // 그날이 쉬는 날이면 다음 평일
const workBack = s => { while (isOff(s)) s = add(s, -1); return s; };
const minD = (a, b) => (a < b ? a : b), maxD = (a, b) => (a > b ? a : b);
// [a, b] 구간을 n 개로 나눔 (겹침 overlap 비율만큼 서로 걸침)
function slots(a, b, n, overlap = 0) {
  const all = Math.max(n, span(a, b) + 1), size = all / n, out = [];
  for (let i = 0; i < n; i++) {
    const s = add(a, Math.floor(i * size - (i ? size * overlap : 0))), e = add(a, Math.floor((i + 1) * size) - 1);
    out.push([work(maxD(s, a)), workBack(minD(maxD(e, s), b))]);
  }
  return out.map(([s, e]) => [s, e < s ? s : e]);
}

const START = "2027-01-04", END = "2027-12-31", REF = "2027-10-15";

// ---- 앱의 기본 SDLC 유형 (엔진에서 읽음 — 같은 정의는 한 곳) ----
const eng = { window: {}, console, projectConfig: {}, subsystemsMeta: [] };
vm.createContext(eng);
["common/util/text-util.js", "common/util/day-util.js", "common/util/num-util.js", "common/calc/metrics.js", "modules/wbs/baseline.js", "modules/wbs/wbs-engine.js", "modules/wbs/wbs-presets.js", "modules/wbs/wbs-pred.js", "modules/wbs/wbs-number.js", "modules/wbs/phase-map.js", "common/calc/progress.js"].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(ROOT, "static/js", f), "utf8").replace(/^(const|let) /mg, "var "), eng));
const E = eng.WBSEngine;
const clone = x => JSON.parse(JSON.stringify(x));
const SDLC = { PMO: clone(E.DEFAULT_SDLC_PRESETS.SDLC_PMO), WF: clone(E.DEFAULT_SDLC_PRESETS.SDLC_WATERFALL), COTS: clone(E.DEFAULT_SDLC_PRESETS.SDLC_COTS) };
const REQP = clone(E.DEFAULT_REQ_PRESETS.REQ_EQUIPMENT);

// ---- 멤버 ----
const USERS = [
  ["pm_han", "한도윤 수석PM", "PM", "ALL", "PMO사업단 / 프로젝트 총괄"],
  ["pmo_seo", "서지민 책임", "LEAD", "PMO", "PMO사업단 / 공정 · 위험 관리"],
  ["pmo_yoo", "유하늘 선임", "MEMBER", "PMO", "PMO사업단 / 품질보증 · 감리 대응"],
  ["mes_kang", "강민호 책임", "LEAD", "MES", "생산IT팀 / MES PL"],
  ["mes_jung", "정수빈 선임", "MEMBER", "MES", "생산IT팀 / 작업지시 · 실적"],
  ["mes_oh", "오세훈 선임", "MEMBER", "MES", "생산IT팀 / LOT · 자재"],
  ["mes_bae", "배유나 사원", "MEMBER", "MES", "생산IT팀 / POP 단말"],
  ["qms_lim", "임재원 책임", "LEAD", "QMS", "품질IT팀 / QMS PL"],
  ["qms_song", "송다은 선임", "MEMBER", "QMS", "품질IT팀 / 검사 · SPC"],
  ["qms_moon", "문태현 사원", "MEMBER", "QMS", "품질IT팀 / 부적합 · 성적서"],
  ["wms_choi", "최서연 책임", "LEAD", "WMS", "물류IT팀 / WMS PL"],
  ["wms_hwang", "황준서 선임", "MEMBER", "WMS", "물류IT팀 / 입출고 · PDA"],
  ["wms_ko", "고은비 사원", "MEMBER", "WMS", "물류IT팀 / 재고 · 실사"],
  ["ems_yoon", "윤성진 책임", "LEAD", "EMS", "설비IT팀 / 설비보전 PL"],
  ["ems_jang", "장하린 선임", "MEMBER", "EMS", "설비IT팀 / 예방보전 · 모바일"],
  ["oee_park", "박지호 책임", "LEAD", "OEE", "설비IT팀 / 가동률 개선과제 PL"],
  ["oee_shin", "신유진 선임", "MEMBER", "OEE", "설비IT팀 / PLC · 센서 수집"],
  ["eai_kwon", "권동현 책임", "LEAD", "EAI", "연계IT팀 / 인터페이스 PL"],
  ["eai_nam", "남궁민 선임", "MEMBER", "EAI", "연계IT팀 / ERP 연계"],
  ["bi_lee", "이채원 책임", "LEAD", "BI", "데이터IT팀 / BI PL"],
  ["bi_cho", "조현우 선임", "MEMBER", "BI", "데이터IT팀 / 데이터마트 · 대시보드"],
  ["qa_kim", "김보람 선임", "MEMBER", "ALL", "QA팀 / 통합테스트 총괄"]
].map(([empNo, name, role, subsystem, dept]) => ({ empNo, name, role, subsystem, dept, lang: "ko" }));
const U = id => USERS.find(u => u.empNo === id).name;
const teamOf = sys => USERS.filter(u => u.subsystem === sys);
const plOf = sys => (teamOf(sys).find(u => u.role === "LEAD") || USERS[0]).name;

// ---- 서브시스템 (8) ----
const SYS = [
  { code: "PMO", name: "PMO", domain: "관리공통", type: "SDLC", sdlc: "SDLC_PMO", weight: 5, desc: "[PMO 사업관리] 공정 · 품질 · 위험 관리, 감리 대응, 경영 보고, 종료 · 인수인계" },
  { code: "MES", name: "MES", domain: "생산운영", type: "SDLC", sdlc: "SDLC_WATERFALL", weight: 20, desc: "[생산실행] 작업지시 · 생산실적 · LOT 추적 · 자재투입 · 현장 POP" },
  { code: "QMS", name: "QMS", domain: "생산운영", type: "SDLC", sdlc: "SDLC_WATERFALL", weight: 15, desc: "[품질관리] 수입 · 공정 · 출하검사, SPC, 부적합 · CAPA, 검사성적서" },
  { code: "WMS", name: "WMS", domain: "물류", type: "SDLC", sdlc: "SDLC_WATERFALL", weight: 12, desc: "[창고 · 물류] 입고 · 출고 · 피킹 · 로케이션 재고 · PDA 바코드" },
  { code: "EMS", name: "EMS", domain: "설비", type: "SDLC", sdlc: "SDLC_WATERFALL", weight: 10, desc: "[설비보전] 설비대장 · 예방보전 · 고장수리 이력 · 예비품 · 모바일 점검" },
  { code: "OEE", name: "OEE", domain: "설비", type: "REQ", sdlc: "", weight: 10, desc: "[설비 가동률 개선과제] 4개 라인 PLC · 센서 수집, 가동률 · 미소정지 분석 (개선과제형)" },
  { code: "EAI", name: "EAI", domain: "연계·데이터", type: "SDLC", sdlc: "SDLC_COTS", weight: 13, desc: "[인터페이스] ERP 생산오더 · 자재 · 원가, 그룹웨어 결재, 설비 게이트웨이 (연계 솔루션 도입형)" },
  { code: "BI", name: "BI", domain: "연계·데이터", type: "SDLC", sdlc: "SDLC_WATERFALL", weight: 15, desc: "[생산 분석] 데이터마트 · 생산 KPI · 품질 · 설비 대시보드, 경영 리포트" }
];

// ---- 기능(모듈) — 요구사항 · 개발 Task 의 뼈대 ----
const MOD = {
  MES: ["기준정보(품목 · BOM · 라우팅)", "생산계획 연동 · 작업지시", "자재 투입 · LOT 관리", "생산실적 수집", "공정 이동 · 재공 관리", "설비 연계 실적", "라벨 · 바코드 발행", "작업표준(SOP) 전자화", "현장 POP 단말", "LOT 이력 추적(Traceability)"],
  QMS: ["수입검사", "공정검사(순회 · 초중종물)", "출하검사", "SPC 관리도", "부적합 · CAPA", "검사성적서 발행", "계측기 · 검교정 관리"],
  WMS: ["입고 · 검수", "출고 · 피킹 지시", "로케이션 재고", "재고실사", "PDA 바코드 작업", "출하 상차 · 배차"],
  EMS: ["설비대장 · 설비 BOM", "예방보전(PM) 계획", "고장 · 수리 이력", "예비품 재고", "모바일 점검 체크시트"],
  BI: ["생산 데이터마트", "생산 KPI 대시보드", "품질 대시보드", "설비 가동 대시보드", "경영 월간 리포트"],
  EAI: ["ERP 생산오더 IF", "ERP 자재 · 재고 IF", "ERP 원가 실적 IF", "그룹웨어 결재 IF", "설비 PLC 게이트웨이", "IF 모니터링 · 재처리"],
  OEE: ["1라인 프레스", "2라인 사출", "3라인 조립", "4라인 도장"]
};
const SCREEN = { MES: ["조회", "등록 · 수정", "현장 단말"], QMS: ["조회", "검사 입력", "출력"], WMS: ["조회", "PDA 작업", "출력"], EMS: ["조회", "등록 · 수정", "모바일"], BI: ["차트", "필터 · 조회", "엑셀 내보내기"] };

// ---- WBS ----
const W = [];
let leafNo = 0;
function row(sys, id, level, name, s, e, extra) {
  const t = Object.assign({ id, level, system: sys, name, weight: 0, reqId: "", pStart: s, pEnd: e, aStart: "", aEnd: "", pProg: 0, aProg: 0, owner: "", output: "", weightScore: 1 }, extra || {});
  W.push(t);
  return t;
}
// 같은 묶음 가중치를 부모 값으로 나눔 (소수점 1자리, 합 = 부모)
function splitW(total, n) { const base = Math.floor((total / n) * 10) / 10, out = Array(n).fill(base); out[n - 1] = Math.round((total - base * (n - 1)) * 10) / 10; return out; }
// 트리 노드 { name, kids?, out?, req?, owner?, score? } → 행
function emit(sys, id, level, node, s, e, w) {
  const t = row(sys, id, level, node.name, s, e, { weight: w, owner: node.owner || "", output: node.out || "", reqId: node.req || "" });
  if (node.score) t.weightScore = node.score;
  if (node.kids && node.kids.length) {
    const sl = slots(s, e, node.kids.length, node.overlap === undefined ? 0.35 : node.overlap), ws = splitW(w, node.kids.length);
    node.kids.forEach((k, i) => emit(sys, `${id}.${i + 1}`, level + 1, k, sl[i][0], sl[i][1], ws[i]));
  } else leafNo++;
}
const own = sys => { const tm = teamOf(sys).filter(u => u.role === "MEMBER"); return () => (tm.length ? pick(tm).name : plOf(sys)); };

// 서브시스템별 요구사항 번호 (모듈 → REQ ID)
const REQ_OF = {};
const reqId = (sys, i) => `REQ-${sys}-${pad(i + 1)}`;

function waterfall(sys, ph) {
  const mods = MOD[sys], who = own(sys), pl = plOf(sys), scr = SCREEN[sys] || ["조회", "등록 · 수정"];
  const R = i => REQ_OF[sys][i % REQ_OF[sys].length];
  return [
    { name: ph[0].name, kids: [
      { name: "현행 업무 분석", kids: mods.map((m, i) => ({ name: `${m} 현행 업무 · 문제점 분석`, owner: who(), out: "현행분석서" })) },
      { name: "요구사항 정의", kids: mods.map((m, i) => ({ name: `${m} 요구사항 정의`, owner: who(), out: "요구사항정의서", req: R(i) })).concat([{ name: "요구사항 추적표 작성 · 고객 확인", owner: pl, out: "요구사항추적표" }]) }
    ] },
    { name: ph[1].name, kids: [
      { name: "화면 설계", kids: mods.map((m, i) => ({ name: `${m} 화면 설계 (스토리보드)`, owner: who(), out: "화면설계서", req: R(i) })) },
      { name: "DB 설계", kids: mods.map(m => ({ name: `${m} 테이블 · 코드 설계`, owner: who(), out: "DB설계서" })) },
      { name: "인터페이스 설계", kids: mods.filter((_, i) => i % 2 === 0).map(m => ({ name: `${m} 연계 항목 · 주기 정의`, owner: who(), out: "인터페이스정의서" })) },
      { name: "아키텍처 · 공통 설계", kids: [{ name: "공통 코드 · 권한 · 메뉴 설계", owner: pl, out: "아키텍처설계서" }, { name: "설계 단계 산출물 검토 · 보완", owner: pl, out: "설계검토결과" }] }
    ] },
    { name: ph[2].name, overlap: 0.45, kids: mods.map((m, i) => ({ name: `${m} 개발`, kids: [
      { name: `${m} 화면 개발`, kids: scr.map(x => ({ name: `${m} ${x} 화면 구현`, owner: who(), out: "소스코드", req: R(i), score: 2 })) },
      { name: `${m} 서버 로직 개발`, kids: [{ name: `${m} 업무 로직 · API 구현`, owner: who(), out: "소스코드", req: R(i), score: 2 }, { name: `${m} 배치 · 집계 구현`, owner: who(), out: "소스코드", req: R(i) }] },
      { name: `${m} 단위테스트`, kids: [{ name: `${m} 단위테스트 케이스 작성`, owner: who(), out: "단위테스트결과서", req: R(i) }, { name: `${m} 단위테스트 수행 · 결함 조치`, owner: who(), out: "단위테스트결과서", req: R(i) }] }
    ] })) },
    { name: ph[3].name, overlap: 0, kids: [
      { name: "통합테스트 시나리오 작성", kids: mods.map(m => ({ name: `${m} 통합테스트 케이스 작성`, owner: who(), out: "통합테스트시나리오" })) },
      { name: "1차 통합테스트", kids: mods.map((m, i) => ({ name: `${m} 1차 통합테스트 수행 · 결함 조치`, owner: who(), out: "통합테스트결과서", req: R(i) })) },
      { name: "2차 통합테스트 (업무 시나리오)", kids: mods.map((m, i) => ({ name: `${m} 2차 통합테스트 수행 · 결함 조치`, owner: who(), out: "통합테스트결과서", req: R(i) })) },
      { name: "성능 · 사용자 인수 테스트", kids: [{ name: "동시 사용자 성능 테스트", owner: pl, out: "성능테스트결과서" }, { name: "현업 사용자 인수 테스트(UAT)", owner: pl, out: "인수테스트결과서" }, { name: "보안 취약점 점검 · 조치", owner: pl, out: "보안점검결과서" }] }
    ] },
    { name: ph[4].name, kids: [
      { name: "데이터 이관", kids: mods.filter((_, i) => i % 2 === 0).map(m => ({ name: `${m} 기초 데이터 이관 · 검증`, owner: who(), out: "데이터이관결과서" })) },
      { name: "사용자 교육", kids: [{ name: "현업 Key-User 교육", owner: pl, out: "교육결과서" }, { name: "현장 작업자 교육 · 매뉴얼 배포", owner: who(), out: "사용자매뉴얼" }] },
      { name: "오픈 · 안정화", kids: [{ name: "운영 전환(컷오버) 리허설", owner: pl, out: "이행계획서" }, { name: "시스템 오픈", owner: pl, out: "오픈보고서" }, { name: "오픈 후 안정화 지원", owner: who(), out: "안정화보고서" }] }
    ] }
  ];
}

function cots(sys, ph) {
  const mods = MOD[sys], who = own(sys), pl = plOf(sys), R = i => REQ_OF[sys][i % REQ_OF[sys].length];
  return [
    { name: ph[0].name, kids: [
      { name: "연계 현황 조사", kids: mods.map(m => ({ name: `${m} 현행 연계 방식 조사`, owner: who(), out: "연계현황서" })) },
      { name: "Fit-Gap 분석", kids: mods.map((m, i) => ({ name: `${m} 솔루션 Fit-Gap 분석`, owner: who(), out: "Fit-Gap분석서", req: R(i) })) }
    ] },
    { name: ph[1].name, overlap: 0.4, kids: mods.map((m, i) => ({ name: `${m} 구성`, kids: [
      { name: `${m} 인터페이스 매핑 정의`, owner: who(), out: "인터페이스정의서", req: R(i) },
      { name: `${m} 어댑터 · 파라미터 설정`, kids: [{ name: `${m} 송신 어댑터 설정`, owner: who(), out: "설정서", req: R(i), score: 2 }, { name: `${m} 수신 · 변환 규칙 설정`, owner: who(), out: "설정서", req: R(i), score: 2 }] },
      { name: `${m} 연계 단위 테스트`, owner: who(), out: "단위테스트결과서", req: R(i) }
    ] })) },
    { name: ph[2].name, overlap: 0, kids: [
      { name: "연계 통합테스트", kids: mods.map(m => ({ name: `${m} 송수신 통합테스트`, owner: who(), out: "통합테스트결과서" })) },
      { name: "장애 · 재처리 시험", kids: [{ name: "대량 건 처리 · 지연 시험", owner: pl, out: "성능테스트결과서" }, { name: "장애 발생 시 재처리 시험", owner: who(), out: "통합테스트결과서" }] },
      { name: "현업 인수 테스트", kids: [{ name: "ERP 담당 부서 인수 확인", owner: pl, out: "인수테스트결과서" }] }
    ] },
    { name: ph[3].name, kids: [
      { name: "운영 환경 이행", kids: mods.map(m => ({ name: `${m} 운영 환경 배포 · 점검`, owner: who(), out: "이행결과서" })) },
      { name: "운영 안정화", kids: [{ name: "연계 모니터링 · 장애 대응", owner: pl, out: "안정화보고서" }, { name: "운영 이관 · 인수인계", owner: pl, out: "인수인계서" }] }
    ] }
  ];
}

function reqType(sys, ph) {
  const lines = MOD.OEE, who = own(sys), pl = plOf(sys), R = i => REQ_OF[sys][i % REQ_OF[sys].length];
  const per = (fn, ov) => ({ overlap: ov, kids: lines.map((l, i) => fn(l, i)) });
  return [
    Object.assign({ name: ph[0].name }, per((l, i) => ({ name: `${l} 설비 통신 설계`, kids: [
      { name: `${l} PLC 태그 목록 · 주소 정의`, owner: who(), out: "통신인터페이스정의서", req: R(i) },
      { name: `${l} 통신 프로토콜 · 수집 주기 설계`, owner: who(), out: "통신인터페이스정의서", req: R(i) }] }), 0.3)),
    Object.assign({ name: ph[1].name }, per((l, i) => ({ name: `${l} 데이터 수집 연계`, kids: [
      { name: `${l} 에지 게이트웨이 설치`, owner: who(), out: "수집게이트웨이모듈", req: R(i) },
      { name: `${l} 가동 · 정지 신호 수집`, kids: [{ name: `${l} 가동 신호 수집 구현`, owner: who(), out: "수집게이트웨이모듈", req: R(i), score: 2 }, { name: `${l} 정지 사유 코드 수집 구현`, owner: who(), out: "수집게이트웨이모듈", req: R(i) }] },
      { name: `${l} 수집 누락 · 버퍼링 처리`, owner: who(), out: "수집게이트웨이모듈", req: R(i) }] }), 0.5)),
    Object.assign({ name: ph[2].name }, per((l, i) => ({ name: `${l} 가동률 로직`, kids: [
      { name: `${l} 시간가동률 · 성능가동률 산출`, owner: who(), out: "가동률산출엔진", req: R(i), score: 2 },
      { name: `${l} 미소정지 판정 로직`, owner: who(), out: "가동률산출엔진", req: R(i) },
      { name: `${l} 가동률 현황판 화면`, owner: who(), out: "가동률산출엔진", req: R(i) }] }), 0.5)),
    Object.assign({ name: ph[3].name }, per((l, i) => ({ name: `${l} 시운전 · 안정화`, kids: [
      { name: `${l} 현장 시운전 · 데이터 검증`, owner: who(), out: "시운전검수보고서" },
      { name: `${l} 운영 안정화 · 검수`, owner: pl, out: "시운전검수보고서" }] }), 0.2))
  ];
}

function pmo(ph) {
  const pm = U("pm_han"), pl = U("pmo_seo"), qa = U("pmo_yoo");
  return [
    { name: ph[0].name, kids: [
      { name: "사업 착수", kids: [{ name: "사업수행계획서 작성 · 승인", owner: pm, out: "사업수행계획서" }, { name: "착수보고회 개최", owner: pm, out: "착수보고서" }, { name: "WBS 수립 · 기준선 확정", owner: pl, out: "WBS" }] },
      { name: "관리 체계 수립", kids: [{ name: "품질관리계획 수립", owner: qa, out: "품질관리계획서" }, { name: "위험 · 이슈 관리 기준 수립", owner: pl, out: "위험관리계획서" }, { name: "형상 · 변경 관리 기준 수립", owner: pl, out: "형상관리계획서" }, { name: "의사소통 · 보고 체계 수립", owner: pm, out: "의사소통계획서" }] }
    ] },
    { name: ph[1].name, overlap: 0.9, kids: [
      { name: "공정 · 진척 관리", kids: Array.from({ length: 11 }, (_, k) => `${k + 1}월`).map(q => ({ name: `${q} 주간 공정회의 운영 · 진척 보고`, owner: pl, out: "주간보고서" })) },
      { name: "품질 보증", kids: [{ name: "분석 단계 산출물 품질 검토", owner: qa, out: "품질검토결과서" }, { name: "설계 단계 산출물 품질 검토", owner: qa, out: "품질검토결과서" }, { name: "개발 단계 코드 점검", owner: qa, out: "품질검토결과서" }, { name: "테스트 단계 결함 관리 점검", owner: qa, out: "품질검토결과서" }] },
      { name: "감리 대응", kids: [{ name: "1단계(분석설계) 감리 수검", owner: pm, out: "감리시정조치결과" }, { name: "2단계(구현 · 테스트) 감리 수검", owner: pm, out: "감리시정조치결과" }] },
      { name: "위험 · 변경 관리", kids: [{ name: "월간 위험 점검 · 대응", owner: pl, out: "위험관리대장" }, { name: "변경 요청(CR) 심의 운영", owner: pm, out: "변경관리대장" }] },
      { name: "경영 보고", kids: [{ name: "중간보고회", owner: pm, out: "중간보고서" }, { name: "월간 경영진 보고", owner: pm, out: "월간보고서" }] }
    ] },
    { name: ph[2].name, kids: [
      { name: "사업 종료", kids: [{ name: "완료보고회", owner: pm, out: "완료보고서" }, { name: "산출물 최종 검수", owner: qa, out: "검수확인서" }, { name: "운영 인수인계", owner: pl, out: "인수인계서" }] }
    ] }
  ];
}

// 단계 기간 (유형별)
const PHASE_DATES = {
  SDLC_PMO: [["2027-01-04", "2027-02-26"], ["2027-03-02", "2027-11-30"], ["2027-12-01", "2027-12-31"]],
  SDLC_WATERFALL: [["2027-01-04", "2027-03-05"], ["2027-03-08", "2027-05-14"], ["2027-05-17", "2027-09-17"], ["2027-09-20", "2027-11-12"], ["2027-11-15", "2027-12-31"]],
  SDLC_COTS: [["2027-01-11", "2027-03-26"], ["2027-03-29", "2027-08-27"], ["2027-08-30", "2027-11-05"], ["2027-11-08", "2027-12-31"]],
  REQ: [["2027-02-01", "2027-04-02"], ["2027-04-05", "2027-07-30"], ["2027-06-01", "2027-10-01"], ["2027-10-04", "2027-12-24"]]
};
// 통합테스트 일정은 고정 (1차 9/27 ~ 10/22, 2차 10/25 ~ 11/5) — 단계 안 L3 기간을 직접 정함
const TEST_L3 = [["2027-09-20", "2027-09-24"], ["2027-09-27", "2027-10-22"], ["2027-10-25", "2027-11-05"], ["2027-11-08", "2027-11-12"]];

// ---- 요구사항 50 ----
const REQ_COUNT = { PMO: 4, MES: 10, QMS: 8, WMS: 6, EMS: 5, OEE: 5, EAI: 6, BI: 6 };
const REQ_TYPES = { PMO: ["관리", "품질", "관리", "보안"], OEE: ["인터페이스", "기능", "기능", "성능", "기능"], EAI: ["인터페이스", "인터페이스", "인터페이스", "인터페이스", "인터페이스", "비기능"] };
const REQ_NAMES = {
  PMO: ["전 서브시스템 일정 · 진척 통합 관리 및 주간 보고", "단계별 산출물 품질 검토 및 감리 대응", "위험 · 이슈 · 변경 요청 관리 체계 운영", "개인정보 · 보안 점검 및 조치"],
  OEE: ["4개 라인 PLC · 센서 실시간 수집 (1초 주기)", "설비 정지 사유 코드 자동 분류", "시간 · 성능 · 양품 가동률(OEE) 자동 산출", "수집 누락 시 버퍼링 · 재전송 (데이터 유실 0)", "라인별 가동률 현황판 · 미소정지 Top 10"],
  BI: ["생산 · 품질 · 설비 데이터마트 일 배치 구축", "생산 KPI(생산량 · 달성률 · 리드타임) 대시보드", "불량률 · 공정능력(Cpk) 품질 대시보드", "설비 가동률 · 고장 MTBF 대시보드", "경영 월간 리포트 자동 생성", "대시보드 조회 3초 이내 응답"]
};
const REQ_PRI = ["상", "상", "중", "중", "중", "하", "긴급"];
const reqs = [];
SYS.forEach(s => {
  const n = REQ_COUNT[s.code], mods = MOD[s.code] || [];
  REQ_OF[s.code] = [];
  for (let i = 0; i < n; i++) {
    const id = reqId(s.code, i);
    REQ_OF[s.code].push(id);
    const name = (REQ_NAMES[s.code] || [])[i] || (mods[i] ? `${mods[i]} 기능 구현` + (i === mods.length - 1 && s.code === "MES" ? " (원자재 → 완제품 정방향 · 역방향 추적)" : "") : `${s.code} 비기능 요건 ${i + 1}`);
    reqs.push({ id, system: s.code, name, type: (REQ_TYPES[s.code] || [])[i] || (i === n - 1 && n > mods.length ? "비기능" : "기능"), priority: i === 0 ? "상" : pick(REQ_PRI), accept: i === 3 && s.code === "WMS" ? "부분수용" : "수용", status: "진행전" });
  }
});
// 개선과제형(OEE) 요구사항은 라인이 아니라 기능별 — 라인 Task 는 라인 번호와 같은 번호의 요구사항
// 비기능 요구사항 몇 개는 상태를 직접 (보류 · 삭제)
const reqHold = "REQ-WMS-06", reqDel = "REQ-EMS-05";

// ---- WBS 만들기 ----
SYS.forEach((s, si) => {
  const id = String(si + 1);
  const code = s.type === "REQ" ? "REQ" : s.sdlc;
  const ph = s.type === "REQ" ? REQP.phases : (s.sdlc === "SDLC_PMO" ? SDLC.PMO.phases : s.sdlc === "SDLC_COTS" ? SDLC.COTS.phases : SDLC.WF.phases);
  const tree = s.code === "PMO" ? pmo(ph) : s.type === "REQ" ? reqType(s.code, ph) : s.sdlc === "SDLC_COTS" ? cots(s.code, ph) : waterfall(s.code, ph);
  const dates = PHASE_DATES[code];
  const label = s.code === "PMO" ? "PMO 사업관리 · 품질보증" : s.type === "REQ" ? "OEE 설비 가동률 개선과제" : `${s.code} ${s.desc.replace(/^\[([^\]]+)\].*$/, "$1")} 구축`;
  row(s.code, id, 1, label, dates[0][0], dates[dates.length - 1][1], { weight: 100, owner: plOf(s.code) === U("pm_han") ? U("pm_han") : plOf(s.code) });
  const pw = ph.map(p => p.weight);
  tree.forEach((node, i) => {
    const [a, b] = dates[i];
    if (code === "SDLC_WATERFALL" && i === 3) {
      // 테스트 단계: L3 기간 고정
      const t2 = row(s.code, `${id}.${i + 1}`, 2, node.name, a, b, { weight: pw[i], owner: plOf(s.code) });
      node.kids.forEach((k, j) => {
        const [ka, kb] = TEST_L3[j], wsj = splitW(pw[i], node.kids.length)[j];
        const t3 = row(s.code, `${t2.id}.${j + 1}`, 3, k.name, ka, kb, { weight: wsj, owner: plOf(s.code) });
        const sl = j === 1 || j === 2 ? k.kids.map((_, n) => (n % 2 ? [work(add(ka, 9)), kb] : [ka, workBack(add(kb, -9))])) : slots(ka, kb, k.kids.length, 0.3), ws = splitW(wsj, k.kids.length);
        k.kids.forEach((x, n) => emit(s.code, `${t3.id}.${n + 1}`, 4, x, sl[n][0], sl[n][1], ws[n]));
      });
    } else emit(s.code, `${id}.${i + 1}`, 2, node, a, b, pw[i]);
  });
});

// ---- 실적 (기준일 2027-10-15) — 지난 Task 는 대부분 완료, 일부 지연 · 진행 중은 계획 근처, 몇몇 모듈은 늦음 ----
const desc = E.descendants(W);
E.markLeafNodes(W, desc);
const lateMods = ["설비 연계 실적", "SPC 관리도", "PDA 바코드 작업", "ERP 원가 실적 IF", "3라인 조립", "품질 대시보드"];
const isLateMod = t => lateMods.some(m => t.name.indexOf(m) === 0);
W.filter(t => t.isLeaf).forEach(t => {
  const p = t.pEnd < REF ? 100 : t.pStart > REF ? 0 : Math.round(100 * (span(t.pStart, REF) + 1) / (span(t.pStart, t.pEnd) + 1));
  if (p === 0) {
    if (t.pStart <= add(REF, 7) && rnd() < 0.25) { t.aStart = t.pStart <= REF ? t.pStart : REF; t.aProg = 5; }   // 조금 앞당겨 시작
    return;
  }
  t.aStart = work(add(t.pStart, rnd() < 0.8 ? 0 : ri(1, 3)));
  if (t.aStart > REF) t.aStart = t.pStart;
  if (p >= 100) {
    // 지연은 최근(9월 이후) 계획 종료분만 — 오래 밀린 Task 는 만회해 끝난 것으로
    const late = t.pEnd >= "2027-09-01" && (isLateMod(t) ? rnd() < 0.8 : rnd() < 0.12);
    if (late) { t.aProg = ri(6, 18) * 5; return; }      // 지연 (계획 종료가 지났는데 미완료)
    const slip = rnd() < 0.7 ? ri(-2, 1) : ri(2, 6);
    t.aEnd = workBack(minD(add(t.pEnd, slip), REF));
    if (t.aEnd < t.aStart) t.aEnd = t.aStart;
    t.aProg = 100;
  } else {
    const gap = isLateMod(t) ? ri(20, 40) : ri(-5, 20);
    t.aProg = Math.max(5, Math.min(95, Math.round((p - gap) / 5) * 5));
  }
});
// 요구사항 상태: 연결된 Task 실적으로 (앱의 샘플 시점 규칙과 같음) + 보류 · 삭제 · 변경 요청(CR)
const leaves = W.filter(t => t.isLeaf);
reqs.forEach(r => {
  const L = leaves.filter(t => t.reqId === r.id);
  r.status = L.length && L.every(t => t.aEnd) ? "완료" : L.some(t => t.aStart) ? "진행" : "진행전";
});
Object.assign(reqs.find(r => r.id === reqHold), { status: "보류", name: "재고 위치 자동 추천 (AI 적치) — 2단계 사업으로 이관 검토" });
Object.assign(reqs.find(r => r.id === reqDel), { status: "삭제", name: "설비 도면 3D 뷰어 — 고객 요청으로 범위 제외" });

// 기준선 (2027-02-26 확정): 그 뒤 밀린 Task · 추가된 Task
W.filter(t => t.isLeaf).forEach(t => { t.bHist = { 1: [t.pStart, t.pEnd] }; });
const shiftBase = W.filter(t => t.isLeaf && isLateMod(t) && t.pEnd > "2027-08-01").slice(0, 8);
shiftBase.forEach(t => { t.bHist = { 1: [add(t.pStart, -7), add(t.pEnd, -7)] }; });
W.filter(t => t.isLeaf && /LOT 이력 추적/.test(t.name)).forEach(t => { delete t.bHist; });   // 기준선 뒤 추가 범위

// 선행 Task (설계 → 개발, 개발 → 통합테스트, 다른 서브시스템 연계)
const find = (sys, re) => W.find(t => t.system === sys && t.isLeaf && re.test(t.name));
const PRED = [
  [find("MES", /^생산실적 수집 업무 로직/), find("MES", /^생산실적 수집 화면 설계/)],
  [find("MES", /^설비 연계 실적 조회 화면/), find("OEE", /^1라인 프레스 가동 신호 수집/)],
  [find("QMS", /^SPC 관리도 1차 통합테스트/), find("QMS", /^SPC 관리도 업무 로직/)],
  [find("BI", /^생산 KPI 대시보드 차트/), find("BI", /^생산 데이터마트 업무 로직/)],
  [find("EAI", /^ERP 원가 실적 IF 송수신 통합테스트/), find("EAI", /^ERP 원가 실적 IF 송신 어댑터/)],
  [find("WMS", /^출고 · 피킹 지시 1차 통합테스트/), find("WMS", /^PDA 바코드 작업 업무 로직/)],
  [find("MES", /^LOT 이력 추적\(Traceability\) 2차 통합테스트/), find("MES", /^자재 투입 · LOT 관리 단위테스트/)]
];
PRED.forEach(([t, p]) => { if (t && p && t !== p) t.pred = p.id; });
const tri = find("MES", /^생산실적 수집 2차 통합테스트/);
if (tri) tri.pred = [find("MES", /^생산실적 수집 단위테스트/), find("EAI", /^ERP 생산오더 IF 송수신 통합테스트/), find("MES", /^생산계획 연동 · 작업지시 1차 통합테스트/)].filter(Boolean).map(t => t.id).join(", ");

// ---- 프로젝트 설정 ----
const projectConfig = Object.assign({}, {
  systemTitle: "IOSTAR-PM SimpleL",
  projectName: "2027 스마트팩토리 MES 통합 구축 (제조 샘플)",
  domains: ["관리공통", "생산운영", "물류", "설비", "연계·데이터"],
  channels: ["전체"].concat(SYS.map(s => s.code)),
  customSdlcTypes: [SDLC.PMO, SDLC.WF, SDLC.COTS],
  activeSdlcCodes: ["SDLC_PMO", "SDLC_WATERFALL", "SDLC_COTS"],
  activeReqPreset: "REQ_EQUIPMENT",
  reqSdlcPhases: REQP.phases,
  maxDeliverableRounds: 2,
  projectStartDate: START, projectEndDate: END, weekStartDay: 5, reportDate: REF,
  idPrefixConfig: { wbsPrefix: "", wbsUseSubCode: false, reqPrefix: "REQ", reqUseSubCode: true, vocPrefix: "VOC", vocUseSubCode: true, actPrefix: "ACT", actUseSubCode: true },
  holidays: [["신정", "2027-01-01"], ["설날 연휴", "2027-02-06"], ["설날", "2027-02-07"], ["설날 연휴", "2027-02-08"], ["대체공휴일(설날)", "2027-02-09"], ["삼일절", "2027-03-01"], ["어린이날", "2027-05-05"], ["부처님오신날", "2027-05-13"], ["현충일", "2027-06-06"], ["광복절", "2027-08-15"], ["대체공휴일(광복절)", "2027-08-16"], ["추석 연휴", "2027-09-14"], ["추석", "2027-09-15"], ["추석 연휴", "2027-09-16"], ["개천절", "2027-10-03"], ["대체공휴일(개천절)", "2027-10-04"], ["한글날", "2027-10-09"], ["대체공휴일(한글날)", "2027-10-11"], ["성탄절", "2027-12-25"]].map(([name, date]) => ({ type: "NATIONAL", name, date })),
  milestones: [
    { id: "MS-01", scope: "ALL", name: "착수보고", date: "2027-01-29", desc: "사업수행계획 승인" },
    { id: "MS-02", scope: "ALL", name: "1단계(분석설계) 감리", date: "2027-05-21", desc: "분석 · 설계 산출물 검수" },
    { id: "MS-03", scope: "ALL", name: "개발 완료", date: "2027-09-17", desc: "단위테스트 완료 · 통합테스트 착수" },
    { id: "MS-04", scope: "OEE", name: "1 · 2라인 시운전", date: "2027-10-22", desc: "가동률 데이터 현장 검증" },
    { id: "MS-05", scope: "ALL", name: "통합테스트 완료", date: "2027-11-05", desc: "2차 통합테스트 결함 조치 완료" },
    { id: "MS-06", scope: "ALL", name: "2단계(구현 · 테스트) 감리", date: "2027-11-19", desc: "구현 · 테스트 산출물 검수" },
    { id: "MS-07", scope: "ALL", name: "시스템 오픈", date: "2027-12-01", desc: "MES · QMS · WMS 운영 전환" }
  ],
  progressBasis: "CALENDAR", wbsWeightMode: "AUTO_SCORE", fileCode: "SF27",
  baselines: [{ no: 1, date: "2027-02-26", by: U("pm_han"), reason: "착수 단계 완료 — 최초 기준선 확정" }], baselineCompare: "first",
  roleHomeSettings: { SYS_ADMIN: "EXECUTIVE", PM: "EXECUTIVE", MEMBER: "TODO" }
});

const subsystemsMeta = SYS.map(s => ({ domain: s.domain, code: s.code, name: s.name, type: s.type, sdlcCode: s.sdlc, weight: s.weight, pm: plOf(s.code) === "" ? U("pm_han") : (s.code === "PMO" ? U("pm_han") : plOf(s.code)), desc: s.desc }));

// ---- 변경 요청(CR) 2건: VOC 에서 등록된 추가 요구사항 ----
// (VOC 를 만든 뒤 연결)

// ---- VOC (3월 ~ 10월, 약 45건) ----
const REQUESTERS = { MES: ["생산1팀 반장", "생산2팀 조장", "생산관리팀", "공정기술팀"], QMS: ["품질보증팀", "수입검사 파트", "출하검사 파트"], WMS: ["자재창고 파트", "완제품 물류팀", "구매팀"], EMS: ["설비보전팀", "공무팀"], OEE: ["설비보전팀", "생산기술팀"], EAI: ["ERP 운영팀", "재무팀 원가 파트"], BI: ["경영기획팀", "생산관리팀"], PMO: ["고객사 PMO", "정보전략팀"] };
const VOC_TXT = {
  MES: [["작업지시 화면에서 설비별 대기 작업 한눈에 보기", "개선 요청"], ["야간 교대 인수인계 시 미완료 작업지시 목록 출력", "개선 요청"], ["바코드 스캔 시 LOT 번호 자동 입력", "개선 요청"], ["실적 등록 후 수정 이력 남기기", "개선 요청"], ["POP 단말 글자 크기 확대 (장갑 착용 작업)", "개선 요청"], ["작업지시 확정 후 BOM 변경 반영 여부 문의", "설명 종결"], ["LOT 분할 시 잔량 음수 표시", "오류"], ["생산실적 집계 시 야간 실적 전일로 집계", "오류"], ["교대별 생산량 리포트 요청", "개선 요청"]],
  QMS: [["수입검사 성적서 첨부 파일 여러 개 등록", "개선 요청"], ["SPC 관리도 상한 · 하한 소수점 자릿수", "오류"], ["불합격 판정 시 담당자 메일 알림", "개선 요청"], ["검사 기준서 개정 이력 조회", "개선 요청"], ["출하검사 성적서 고객사 양식 추가", "미판정"], ["공정검사 샘플 수 기준 문의", "설명 종결"]],
  WMS: [["PDA 화면 응답 지연 (창고 구석 무선 음영)", "미판정"], ["로케이션 이동 시 재고 일시 이중 표시", "오류"], ["입고 검수 시 부분 입고 처리", "개선 요청"], ["피킹 리스트 로케이션 순 정렬", "개선 요청"], ["재고실사 차이 승인 절차 문의", "설명 종결"]],
  EMS: [["예방보전 알림 주기 설비별 설정", "개선 요청"], ["모바일 점검표 사진 첨부", "개선 요청"], ["고장 이력 조회 시 설비 BOM 연결", "개선 요청"], ["예비품 최소 재고 경고", "개선 요청"]],
  OEE: [["2라인 사출기 정지 신호 간헐적 누락", "오류"], ["가동률 현황판 라인 순서 변경", "개선 요청"], ["미소정지 기준 시간(5분) 라인별 설정", "개선 요청"], ["3라인 PLC 펌웨어 교체 일정 협의", "미판정"]],
  EAI: [["ERP 생산오더 수신 지연 (최대 10분)", "오류"], ["원가 실적 IF 마감일 재전송", "개선 요청"], ["그룹웨어 결재 반려 사유 연계", "개선 요청"], ["IF 오류 건 재처리 화면 권한", "설명 종결"]],
  BI: [["생산 KPI 대시보드 주간 · 월간 전환", "개선 요청"], ["품질 대시보드 불량 유형 Top 5", "개선 요청"], ["경영 리포트 PDF 내보내기", "개선 요청"], ["대시보드 숫자와 MES 실적 차이", "오류"]],
  PMO: [["주간보고 양식 고객사 기준으로 변경", "개선 요청"], ["감리 지적 사항 조치 현황 공유", "미판정"], ["오픈 일정 1주 앞당김 가능 여부", "미판정"]]
};
const vocs = [];
const SEV = ["치명", "높음", "보통", "보통", "낮음"];
SYS.forEach(s => {
  (VOC_TXT[s.code] || []).forEach(([title, judge], i) => {
    const regDate = work(add("2027-03-02", Math.floor((i + 1) * (span("2027-03-02", "2027-10-13") / ((VOC_TXT[s.code] || []).length + 1))) + ri(-5, 5)));
    const target = work(add(regDate, ri(10, 30)));
    const v = { id: `VOC-${s.code}-${pad(i + 1)}`, system: s.code, judge: judge, priority: pick(["긴급", "상", "중", "중", "하"]), title, requester: pick(REQUESTERS[s.code]), regDate, dueDate: target, status: "진행전", doneDate: "", action: "" };
    if (judge === "오류") v.severity = pick(SEV);
    // 상태: 오래된 것은 대부분 완료, 최근 것은 진행 · 진행전
    const age = span(regDate, REF);
    if (judge === "설명 종결") { v.status = "완료"; v.doneDate = work(add(regDate, ri(1, 5))); v.action = "업무 기준 설명 후 종결"; }
    else if (age > 45 && rnd() < 0.8) { v.status = "완료"; v.doneDate = minD(workBack(add(target, ri(-5, 4))), REF); v.action = judge === "오류" ? "원인 수정 · 패치 반영" : "기능 반영 완료"; }
    else if (age > 10) { v.status = "진행"; v.action = judge === "오류" ? "원인 분석 · 수정 중" : "개발 반영 중"; }
    else v.action = "검토 예정";
    if (v.doneDate && v.doneDate < regDate) v.doneDate = regDate;
    vocs.push(v);
  });
});
// 상태 · 판정 다양하게: 보류 · 삭제 · 미판정 · 범위 알림(MES 개선 요청 다수)
const vset = (id, p) => Object.assign(vocs.find(v => v.id === id), p);
vset("VOC-MES-09", { status: "완료", judge: "개선 요청", action: "변경 요청(CR) 심의 통과 — 요구사항에 추가 등록 (CR-MES-01)" });
vset("VOC-QMS-05", { status: "완료", action: "고객사 성적서 양식 추가 — 요구사항에 추가 등록 (CR-QMS-01)" });
vset("VOC-PMO-03", { status: "보류", dueDate: "2027-09-30", action: "운영 전환 리허설 결과 보고 후 재검토" });
vset("VOC-BI-04", { status: "진행", judge: "오류", severity: "높음", dueDate: "2027-10-08", action: "야간 실적 집계 기준(전일 귀속) 통일 중 — 지연" });
vset("VOC-EMS-04", { status: "삭제", action: "중복 요청 (VOC-EMS-01 과 같음)" });
vocs.push({ id: "VOC-MES-10", system: "MES", judge: "미판정", priority: "중", title: "통합테스트 중 작업지시 일괄 마감 기능 요청", requester: "생산관리팀", regDate: "2027-10-13", dueDate: "2027-10-27", status: "진행전", doneDate: "", action: "" });
vocs.push({ id: "VOC-WMS-06", system: "WMS", judge: "미판정", priority: "상", title: "출하 상차 시 차량별 중량 합계 표시", requester: "완제품 물류팀", regDate: "2027-10-14", dueDate: "2027-10-28", status: "진행전", doneDate: "", action: "" });
vocs.push({ id: "VOC-QMS-07", system: "QMS", judge: "오류", severity: "치명", priority: "긴급", title: "출하검사 합격 처리 후 ERP 출하 불가 (상태 미전송)", requester: "출하검사 파트", regDate: "2027-10-06", dueDate: "2027-10-12", status: "진행", doneDate: "", action: "EAI 상태값 매핑 누락 — 수정 · 재시험 중", stage: "통합테스트", stageManual: true });
reqs.push({ id: "CR-MES-01", system: "MES", name: "교대별 생산량 리포트 (변경 요청)", type: "기능", priority: "중", accept: "수용", status: "진행", origin: "추가", addedDate: "2027-08-20" });
reqs.push({ id: "CR-QMS-01", system: "QMS", name: "출하검사 성적서 고객사 양식 추가 (변경 요청)", type: "기능", priority: "상", accept: "수용", status: "진행전", origin: "추가", addedDate: "2027-09-10" });
// 요구사항은 50 + CR 2 = 52 — 원래 요구사항 50개 중 가장 낮은 우선순위의 CR 대체 없이 둠

// ---- 테스트 결함 (단위테스트 8월 ~ , 통합테스트 9/27 ~ 기준일) ----
const DEF_TXT = {
  MES: ["작업지시 분할 시 수량 합계 불일치", "LOT 병합 후 이력 조회 누락", "실적 취소 시 자재 재고 미복원", "POP 단말 세션 만료 후 실적 중복 등록", "설비 연계 실적 시간대(UTC) 차이", "라벨 발행 시 한글 깨짐", "공정 이동 시 재공 수량 음수", "작업표준 PDF 미리보기 오류", "생산계획 수신 후 작업지시 자동 생성 누락", "LOT 역추적 결과 정렬 오류", "바코드 중복 스캔 경고 미표시", "교대 마감 배치 실패 시 재처리 불가"],
  QMS: ["SPC 관리도 UCL 반올림 오차", "부적합 등록 시 첨부 파일 미저장", "수입검사 합격 후 입고 연계 누락", "검사성적서 페이지 넘김 오류", "계측기 검교정 만료 알림 미발송", "공정검사 초물 판정 누락", "CAPA 결재 반려 후 상태 미변경"],
  WMS: ["피킹 지시 로케이션 순서 오류", "PDA 오프라인 저장 후 동기화 중복", "재고실사 차이 금액 계산 오류", "출고 취소 시 로케이션 재고 미복원", "입고 라벨 재발행 불가", "상차 확정 후 수정 가능"],
  EMS: ["예방보전 일정 휴일 미반영", "고장 이력 엑셀 다운로드 시 열 누락", "모바일 점검표 사진 회전", "예비품 출고 시 설비 연결 누락"],
  OEE: ["1라인 정지 사유 코드 매핑 오류", "가동률 현황판 자정 넘김 시 0 표시", "2라인 수집 지연 (버퍼 부족)", "미소정지 판정 기준 시간 미적용"],
  EAI: ["ERP 생산오더 한글 품명 깨짐", "자재 IF 단위 환산 오류 (kg ↔ g)", "결재 IF 첨부 파일 크기 제한 초과", "원가 IF 마감 후 재전송 거부", "IF 오류 알림 메일 중복 발송"],
  BI: ["생산 KPI 달성률 0 나누기 오류", "품질 대시보드 필터 초기화 안 됨", "데이터마트 일 배치 시간 초과", "경영 리포트 전월 비교 값 누락", "설비 대시보드 MTBF 계산 단위 오류"]
};
const defects = [];
let dn = 0;
Object.entries(DEF_TXT).forEach(([sys, list]) => {
  list.forEach((title, i) => {
    const stage = i % 4 === 0 ? "단위테스트" : (sys === "OEE" ? "시운전" : sys === "EAI" && i % 3 === 2 ? "인수테스트" : "통합테스트");
    const regDate = stage === "단위테스트" ? work(add("2027-08-09", ri(0, 40))) : sys === "OEE" && stage === "시운전" ? work(add("2027-10-05", ri(0, 9))) : work(add("2027-09-27", ri(0, 17)));
    const judge = i % 5 === 1 ? "결함(심각)" : i % 7 === 6 ? "개선요청" : "결함(일반)";
    const target = work(add(regDate, judge === "결함(심각)" ? ri(2, 5) : ri(5, 12)));
    const d = { id: `DEF-${pad(++dn, 3)}`, system: sys, testStage: stage, title, requester: stage === "통합테스트" ? U("qa_kim") : pick(REQUESTERS[sys]), regDate: minD(regDate, REF), dueDate: target, judge, status: "진행", cause: "", action: "", doneDate: "" };
    const age = span(d.regDate, REF);
    if (age > 12 || (age > 4 && rnd() < 0.5)) { d.status = "완료"; d.doneDate = minD(workBack(add(d.regDate, ri(2, Math.max(3, age)))), REF); d.cause = pick(["입력 값 검증 누락", "조회 조건 오류", "연계 항목 매핑 누락", "동시 처리 잠금 누락", "날짜 · 시간대 처리 오류", "화면 이벤트 처리 순서 오류"]); d.action = "수정 · 재시험 완료"; }
    else if (rnd() < 0.15) { d.status = "보류"; d.action = "고객 확인 후 처리 예정"; }
    else { d.cause = age > 2 ? pick(["원인 분석 중", "연계 항목 매핑 누락", "배치 처리 순서 오류"]) : ""; d.action = age > 2 ? "수정 중" : "접수"; }
    if (d.doneDate && d.doneDate < d.regDate) d.doneDate = d.regDate;
    defects.push(d);
  });
});
// 통합테스트 시나리오 결과 불일치 (모듈마다 1건 — 2차 시작 전 대부분 조치)
["MES", "QMS", "WMS", "EMS", "BI"].forEach(sys => MOD[sys].forEach((m, i) => {
  const regDate = work(add("2027-09-27", ri(0, 16))), age = span(regDate, REF);
  const d = { id: `DEF-${pad(++dn, 3)}`, system: sys, testStage: "통합테스트", title: `${m} 통합 시나리오 ${ri(1, 12)}번 결과 불일치`, requester: U("qa_kim"), regDate: minD(regDate, REF), dueDate: work(add(regDate, ri(4, 9))), judge: i % 6 === 2 ? "결함(심각)" : i % 6 === 4 ? "개선요청" : "결함(일반)", status: "진행", cause: "", action: "", doneDate: "" };
  if (age > 6 && rnd() < 0.75) Object.assign(d, { status: "완료", doneDate: minD(workBack(add(regDate, ri(2, age))), REF), cause: pick(["업무 규칙 해석 차이", "기준정보 누락", "조회 조건 오류", "연계 항목 매핑 누락"]), action: "수정 · 재시험 완료" });
  else if (i % 9 === 8) Object.assign(d, { judge: "설명종결", status: "완료", doneDate: minD(work(add(regDate, 1)), REF), action: "업무 기준 설명 — 결함 아님" });
  else if (age <= 1) d.judge = "미판정";
  else Object.assign(d, { cause: "원인 분석 중", action: "수정 중" });
  if (d.doneDate && d.doneDate < d.regDate) d.doneDate = d.regDate;
  defects.push(d);
}));

// ---- 패치 목록 (8월 ~ 차주) ----
const patches = [];
let pn = 0;
const addPatch = (date, system, content, targets, status, sourceType, sourceId) => patches.push({ id: `PAT-${pad(++pn, 3)}`, patchDate: date, system, title: content, targets, status, sourceType, sourceId });
defects.filter(d => d.status === "완료").forEach((d, i) => { if (i % 2 === 0) addPatch(d.doneDate, d.system, `[${d.id}] ${d.title} 수정`, i % 3 === 0 ? ["UI", "BATCH"] : [pick(["UI", "BATCH", "데이터집계"])], "완료", "결함", d.id); });
vocs.filter(v => v.status === "완료" && v.judge !== "설명 종결").slice(0, 8).forEach(v => addPatch(v.doneDate, v.system, `[${v.id}] ${v.title} 반영`, ["UI"], "완료", "VOC", v.id));
defects.filter(d => d.status === "진행" && d.action === "수정 중").slice(0, 6).forEach((d, i) => addPatch(work(add(REF, 3 + i)), d.system, `[${d.id}] ${d.title} 수정 예정`, i % 2 ? ["UI", "데이터집계"] : ["BATCH"], "진행전", "결함", d.id));
addPatch("2027-10-21", "MES", "[CR-MES-01] 교대별 생산량 리포트 배포", ["UI", "데이터집계"], "", "요구사항", "CR-MES-01");
addPatch("2027-10-08", "WMS", "[VOC-WMS-02] 로케이션 이동 이중 표시 임시 조치", ["BATCH"], "취소", "VOC", "VOC-WMS-02");
addPatch("2027-10-13", "BI", "[VOC-BI-04] 야간 실적 집계 기준 변경", ["데이터집계"], "보류", "VOC", "VOC-BI-04");
patches.sort((a, b) => a.patchDate.localeCompare(b.patchDate)).forEach((p, i) => { p.id = `PAT-${pad(i + 1, 3)}`; });

// ---- 산출물 ----
const DELIV = [
  ["요구사항정의단계", "사업수행계획서 및 WBS", "2027-01-29"], ["요구사항정의단계", "요구사항정의서", "2027-03-05"], ["요구사항정의단계", "현행분석서", "2027-02-26"],
  ["분석설계단계", "화면설계서", "2027-05-14"], ["분석설계단계", "DB설계서", "2027-05-14"], ["분석설계단계", "인터페이스정의서", "2027-05-14"], ["분석설계단계", "아키텍처설계서", "2027-04-30"],
  ["구현단계", "단위테스트결과서", "2027-09-17"], ["구현단계", "소스코드 · 프로그램 목록", "2027-09-17"],
  ["통합테스트단계", "통합테스트시나리오", "2027-09-24"], ["통합테스트단계", "통합테스트결과서", "2027-11-05"], ["통합테스트단계", "성능테스트결과서", "2027-11-12"],
  ["이행안정화단계", "데이터이관결과서", "2027-11-26"], ["이행안정화단계", "사용자매뉴얼", "2027-11-26"], ["이행안정화단계", "운영 인수인계서", "2027-12-24"]
];
const standardDeliverablesMeta = DELIV.map(([phase, name, d]) => ({ phase, name, round1: true, round2: /설계서|결과서/.test(name), round3: false, round4: false, defaultDate: d, note: "" }));
const deliverablesData = [];
let dvn = 0;
SYS.filter(s => s.code !== "PMO").forEach(s => DELIV.slice(1).forEach(([phase, name, dueDate], k) => {
  if (s.code === "OEE" && /화면설계서|DB설계서/.test(name)) return;
  [1, 2].forEach(round => {
    if (round === 2 && !/설계서|결과서/.test(name)) return;
    const pd = round === 1 ? dueDate : work(add(dueDate, 21));
    const d = { id: ++dvn, round: `${round}차`, system: s.code, phase, name, dueDate: pd, doneDate: "", status: "작성전", owner: plOf(s.code), note: "" };
    if (pd < REF) {
      const late = rnd() < 0.12;
      if (late) d.status = pick(["작성중", "검토요청"]);
      else { d.doneDate = workBack(add(pd, ri(-3, 2))); d.status = "보완완료"; }
    } else if (span(REF, pd) < 21) d.status = pick(["작성중", "작성중", "검토요청"]);
    deliverablesData.push(d);
  });
}));
[["사업수행계획서 및 WBS", "2027-01-29", "2027-01-28", "보완완료"], ["품질관리계획서", "2027-02-26", "2027-02-25", "보완완료"], ["중간보고서", "2027-07-16", "2027-07-16", "보완완료"], ["2단계 감리 수검 자료", "2027-11-12", "", "작성중"], ["완료보고서", "2027-12-17", "", "작성전"]]
  .forEach(([name, dueDate, doneDate, status]) => deliverablesData.push({ id: ++dvn, round: "1차", system: "PMO", phase: "요구사항정의단계", name, dueDate, doneDate, status, owner: U("pm_han"), note: "" }));

// ---- 회의 (주간 통합 공정회의 + 서브시스템 회의 + 보고회) ----
const meetings = [];
const att = names => names.map((n, i) => ({ name: n, dept: (USERS.find(u => u.name === n) || {}).dept || "", role: i === 0 ? "주관" : "참석", attendance: i && rnd() < 0.1 ? "불참" : "참석" }));
const PLs = SYS.map(s => (s.code === "PMO" ? U("pmo_seo") : plOf(s.code)));
let actN = 0;
function meeting(date, system, title, host, names, agendas, acts, opts) {
  const id = `MTG-${date.replace(/-/g, "")}-${pad(meetings.filter(m => m.date === date).length + 1)}`;
  const done = date <= REF && !(opts && opts.planned);
  const m = { id, system, title, date, startTime: (opts && opts.time) || "14:00", endTime: (opts && opts.end) || "15:30", location: (opts && opts.loc) || "본관 4층 대회의실", host, status: done ? "완료" : "예정", notes: "", summary: (opts && opts.summary) || "",
    attendees: att([host].concat(names.filter(n => n !== host))), agendas: agendas.map(([t, disc, dec], i) => ({ id: `AGD-${pad(i + 1)}`, order: i + 1, title: t, discussion: done ? disc : "", decision: done ? dec : "" })), actionItems: [], updatedAt: done ? `${date} 18:00:00` : "" };
  if (done) (acts || []).forEach(([title, content, who, due, st]) => m.actionItems.push({ id: `ACT-${system === "ALL" ? "ALL" : system}-${pad(++actN, 3)}`, meetingId: id, title, content, requester: host, owner: who, system, meetingDate: date, dueDate: due, status: st || (due < REF ? (rnd() < 0.85 ? "완료" : "진행") : "진행") }));
  if (done) m.minutesCompleted = true;
  meetings.push(m);
  return m;
}
meeting("2027-01-29", "ALL", "착수보고회", U("pm_han"), [U("pmo_seo"), U("pmo_yoo")].concat(PLs), [["사업 범위 · 일정 보고", "8개 서브시스템 범위와 12개월 일정 보고", "사업수행계획서 승인"], ["추진 체계 · 보고 체계", "주간 공정회의(금) · 월간 경영 보고", "주간보고는 금요일 기준 주차로"]],
  [["WBS 기준선 확정", "서브시스템별 WBS 검토 후 기준선 확정", U("pmo_seo"), "2027-02-26", "완료"]], { loc: "본사 대강당", time: "10:00", end: "12:00", summary: "사업수행계획 승인, 기준선은 2/26 확정" });
meeting("2027-05-21", "ALL", "1단계(분석설계) 감리 수검 결과 공유", U("pm_han"), PLs, [["감리 결과", "조건부 적합 — 지적 4건 (MES 인터페이스정의서, QMS 화면설계서 등)", "지적 사항 6/4까지 시정조치"]],
  [["감리 지적 시정조치 결과 제출", "지적 4건 조치 결과서 작성", U("pmo_yoo"), "2027-06-04", "완료"]], { summary: "감리 조건부 적합" });
meeting("2027-07-16", "ALL", "중간보고회", U("pm_han"), PLs, [["진척 현황", "계획 대비 실적 -2%p, 개발 단계 정상 진행", "QMS SPC · WMS PDA 만회 계획 점검"], ["주요 위험", "ERP 원가 IF 사양 미확정", "ERP 운영팀과 7월 말까지 사양 확정"]],
  [["ERP 원가 IF 사양 확정", "ERP 운영팀 협의", U("eai_kwon"), "2027-07-30", "완료"], ["QMS SPC 만회 계획 제출", "추가 인력 1명 투입안", U("qms_lim"), "2027-07-23", "완료"]], { loc: "본사 대강당", time: "10:00", end: "12:00", summary: "중간보고 — 위험 2건 관리" });
// 주간 통합 공정회의: 8월 ~ 10월 매주 금요일 + 다음 주 예정
for (let d = "2027-08-06"; d <= add(REF, 14); d = add(d, 7)) {
  const wk = work(d);
  const late = W.filter(t => t.isLeaf && t.pEnd < wk && t.pEnd >= add(wk, -28) && !t.aEnd).length;
  const testing = wk >= "2027-09-27";
  meeting(wk, "ALL", `${Number(wk.slice(5, 7))}월 ${Math.ceil(Number(wk.slice(8, 10)) / 7)}주차 통합 공정회의`, U("pmo_seo"), [U("pm_han"), U("pmo_yoo"), U("qa_kim")].concat(PLs.slice(1)),
    [["서브시스템별 주간 진척 점검", testing ? "통합테스트 진행률 · 결함 조치 현황 점검" : "개발 진척 · 단위테스트 현황 점검", testing ? "심각 결함은 3일 안에 조치" : "지연 모듈 만회 계획 다음 회의에 보고"],
     [testing ? "결함 현황" : "위험 · 이슈", testing ? `미결 결함 ${ri(8, 20)}건, 심각 ${ri(1, 4)}건` : `최근 4주 마감 지연 Task ${late}건`, testing ? "결함 담당자 매일 오전 조치 현황 공유" : "담당 PL 이 원인 · 조치 일정 제출"]],
    [[testing ? "심각 결함 조치 · 재시험" : "지연 모듈 만회 계획 제출", testing ? "심각 결함 담당자 조치 후 QA 재시험 요청" : "인력 · 일정 조정안 포함", pick(PLs.slice(1)), work(add(wk, testing ? 3 : 7))]],
    { time: "09:00", end: "10:00", summary: testing ? "통합테스트 결함 관리" : "개발 단계 진척 점검", planned: wk > REF });
}
// 서브시스템 회의
[["2027-09-08", "MES", "MES 통합테스트 시나리오 검토", "mes_kang", ["mes_jung", "mes_oh", "qa_kim"]], ["2027-09-29", "QMS", "QMS SPC 결함 원인 분석", "qms_lim", ["qms_song", "qa_kim"]], ["2027-10-06", "EAI", "ERP 연계 상태값 매핑 점검 (출하 불가 결함)", "eai_kwon", ["eai_nam", "qms_lim", "mes_kang"]],
 ["2027-10-13", "OEE", "1 · 2라인 시운전 준비 점검", "oee_park", ["oee_shin", "ems_yoon"]], ["2027-10-20", "WMS", "PDA 무선 음영 구역 개선 협의", "wms_choi", ["wms_hwang", "pmo_seo"]], ["2027-10-27", "BI", "대시보드 성능 개선 검토", "bi_lee", ["bi_cho", "eai_kwon"]]]
  .forEach(([d, sys, title, host, names]) => meeting(d, sys, title, U(host), names.map(U), [["현황 공유", `${title} — 현황과 원인`, "담당자별 조치 일정 확정"], ["후속 조치", "조치 항목 · 일정 협의", "다음 회의에서 결과 확인"]],
    [[`${sys} 조치 결과 공유`, title, U(names[0]), work(add(d, 5))], [`${sys} 재시험 요청`, "조치 후 QA 재시험", U(names[names.length - 1]), work(add(d, 9))]], { loc: "3층 프로젝트룸", time: "15:00", end: "16:00", summary: title }));
meetings.sort((a, b) => a.date.localeCompare(b.date));

// ---- 공지 · 게시판 ----
const noticesData = [
  { id: "NOT-01", title: "📢 [필독] 2차 통합테스트 일정 및 결함 처리 기준", content: "■ 1차 통합테스트: 9/27(월) ~ 10/22(금)\n■ 2차 통합테스트: 10/25(월) ~ 11/5(금)\n■ 결함 처리: 심각 3일 · 일반 7일 안에 조치\n■ 결함 등록: [테스트 결함] 화면", author: U("pm_han"), authorEmpNo: "pm_han", date: "2027-10-12", priority: "긴급", isPinned: true, viewCount: 31 },
  { id: "NOT-02", title: "운영 전환(컷오버) 리허설 일정 안내", content: "11/20(토) 09:00 ~ 18:00, 전 서브시스템 PL 참석", author: U("pmo_seo"), authorEmpNo: "pmo_seo", date: "2027-10-08", priority: "중요", isPinned: false, viewCount: 17 },
  { id: "NOT-03", title: "개발 서버 정기 점검 (10/16 토)", content: "10/16 08:00 ~ 12:00 개발 · 테스트 서버 사용 불가", author: U("pmo_yoo"), authorEmpNo: "pmo_yoo", date: "2027-10-14", priority: "일반", isPinned: false, viewCount: 9 },
  { id: "NOT-04", title: "1단계 감리 결과 및 시정조치 안내", content: "조건부 적합, 지적 4건 — 6/4까지 조치 완료", author: U("pm_han"), authorEmpNo: "pm_han", date: "2027-05-24", priority: "중요", isPinned: false, viewCount: 26 }
];
const communicationsData = [
  { id: "COMM-01", title: "출하검사 합격 후 ERP 출하 불가 — 원인 공유", channel: "QMS", taskId: "", author: U("qms_lim"), authorEmpNo: "qms_lim", role: "QMS", content: "EAI 출하 상태값 매핑 누락으로 확인했습니다. 10/12 패치 예정이었으나 재시험 결함으로 10/18 로 미룹니다.", date: "2027-10-07 10:20", replies: [{ id: "REP-01", author: U("eai_kwon"), authorEmpNo: "eai_kwon", role: "EAI", content: "매핑 테이블 수정 완료, 재시험 요청드립니다.", date: "2027-10-14 16:40" }], status: "PROGRESS" },
  { id: "COMM-02", title: "2라인 사출기 수집 지연 버퍼 증설 결과", channel: "OEE", taskId: "", author: U("oee_shin"), authorEmpNo: "oee_shin", role: "OEE", content: "버퍼 증설 후 3일간 누락 0건입니다.", date: "2027-10-01 17:10", replies: [], status: "RESOLVED" },
  { id: "COMM-03", title: "PDA 무선 음영 구역 AP 추가 요청", channel: "WMS", taskId: "", author: U("wms_choi"), authorEmpNo: "wms_choi", role: "WMS", content: "자재창고 B동 구석 3곳 응답 지연 — 고객사 인프라팀에 AP 추가 요청 필요합니다.", date: "2027-10-13 11:00", replies: [], status: "OPEN" }
];

// ---- 투입 인력 (월별 계획 · 실적 MM, 실적은 기준 월까지) ----
const months = Array.from({ length: 12 }, (_, i) => `2027-${pad(i + 1)}`);
const staffingData = USERS.map(u => {
  const sys = u.subsystem === "ALL" ? "PMO" : u.subsystem;
  const s = SYS.find(x => x.code === sys);
  const ph = (PHASE_DATES[s.type === "REQ" ? "REQ" : s.sdlc] || PHASE_DATES.SDLC_WATERFALL);
  const inDate = u.empNo === "qa_kim" ? "2027-08-02" : u.role === "MEMBER" && sys !== "PMO" ? ph[0][0] : START;
  const outDate = u.empNo === "qa_kim" ? "2027-11-30" : END;
  const plan = {}, actual = {};
  months.forEach(m => {
    if (m < inDate.slice(0, 7) || m > outDate.slice(0, 7)) return;
    plan[m] = u.role === "MEMBER" && m === inDate.slice(0, 7) && inDate.slice(8) !== "01" && inDate.slice(8) !== "04" ? 0.5 : 1;
    if (m <= REF.slice(0, 7)) actual[m] = Math.round(Math.max(0.3, plan[m] + (rnd() < 0.15 ? pick([-0.2, -0.1, 0.1, 0.2]) : 0)) * 10) / 10;
  });
  return { _uid: `stf-${u.empNo}`, company: u.dept.split(" / ")[0], role: u.role === "PM" ? "PM" : u.role === "LEAD" ? "PL" : "개발", subsystem: sys, inDate, outDate, plan, actual, manual: {}, empNo: u.empNo, name: u.name };
});
staffingData.push({ _uid: "stf-tbd-1", company: "협력사(채용 예정)", role: "개발", subsystem: "MES", inDate: "2027-11-01", outDate: "2027-12-31", plan: { "2027-11": 1, "2027-12": 1 }, actual: {}, manual: { "2027-11": true }, empNo: "TBD", name: "안정화 지원 인력(미정)" });

// ---- 외부 의존 (일정 › 외부 의존 — 부서 협조 · 시스템 연계 · 타 프로젝트 · 일반작업), 기준일 10/15 현재 지연 · 주의 · 정상 · 완료 섞음 ----
const tid = (sys, re) => { const t = find(sys, re); return t ? t.id : ""; };
const dep = (id, o) => Object.assign({ _uid: `dep-${id}`, id, dir: "받음", type: "부서 협조", cat: "", detail: "", partyContact: "", regDate: "", needDate: "", needManual: false,
  promiseDate: "", doneDate: "", status: "요청", tasks: "", taskUids: [], createdAt: "", checkedAt: "", log: [] }, o, { system: o.systems[0] });
const dependencyData = [
  dep("DEP-001", { systems: ["EAI", "MES"], type: "시스템 연계", title: "ERP 생산오더 I/F 운영 반영 일정 확정", detail: "ERP 운영 반영 공문", party: "ERP운영팀", partyContact: "홍ERP 과장", owner: U("eai_kwon"),
    regDate: "2027-09-06", needDate: "2027-10-08", promiseDate: "2027-10-20", tasks: tid("EAI", /통합테스트/), createdAt: "2027-09-06", checkedAt: "2027-10-13",
    log: [{ at: "2027-10-13 10:20", by: U("eai_kwon"), text: "확인: ERP 운영 반영 창이 10/20 로 밀림 — 통합테스트 2차로 연계 시험 이동" }, { at: "2027-09-06 09:00", by: U("eai_kwon"), text: "등록" }] }),
  dep("DEP-002", { systems: ["OEE", "EMS"], type: "일반작업", cat: "방화벽", title: "설비망 ↔ 수집 서버 방화벽 오픈 (502 · 4840)", detail: "방화벽 오픈 확인서", party: "정보보안팀", partyContact: "김보안 대리", owner: U("oee_park"),
    regDate: "2027-07-12", needDate: "2027-08-02", promiseDate: "2027-07-30", doneDate: "2027-07-29", status: "완료", tasks: tid("OEE", /가동 신호 수집/), createdAt: "2027-07-12", checkedAt: "2027-07-29",
    log: [{ at: "2027-07-29 15:00", by: U("oee_park"), text: "상태: 요청 → 완료" }] }),
  dep("DEP-003", { systems: ["WMS"], type: "일반작업", cat: "발주 · 구매", title: "PDA 30대 · 무선 AP 6대 발주 · 입고", detail: "입고 검수서", party: "구매팀 / 단말 협력사", partyContact: "박구매 대리", owner: U("wms_choi"),
    regDate: "2027-08-09", needDate: "2027-10-18", promiseDate: "2027-10-25", tasks: tid("WMS", /PDA/), createdAt: "2027-08-09", checkedAt: "2027-10-12",
    log: [{ at: "2027-10-12 16:10", by: U("wms_choi"), text: "확인: 협력사 납기 10/25 회신 — 시험용 10대 먼저 받기로" }] }),
  dep("DEP-004", { systems: ["QMS"], type: "부서 협조", title: "출하검사 판정 기준서 개정본 승인", detail: "판정 기준서 (승인본)", party: "품질보증팀", partyContact: "정품질 책임", owner: U("qms_lim"),
    regDate: "2027-09-20", needDate: "2027-10-22", tasks: tid("QMS", /출하/), createdAt: "2027-09-20", checkedAt: "2027-10-08" }),
  dep("DEP-005", { systems: ["BI"], dir: "제공", type: "시스템 연계", title: "그룹 경영정보시스템에 생산 KPI 데이터 제공", detail: "제공 I/F 정의서 · 결과서", party: "그룹 경영정보팀", owner: U("bi_lee"),
    regDate: "2027-09-27", needDate: "2027-11-19", tasks: tid("BI", /대시보드/), createdAt: "2027-09-27" }),
  dep("DEP-006", { systems: ["MES"], type: "타 프로젝트", title: "그룹 통합인증(SSO) 연동 키 발급", detail: "연동 가이드 · 키", party: "그룹IT 통합인증 TF", partyContact: "오인증 차장", owner: U("mes_kang"),
    regDate: "2027-09-13", needDate: "2027-10-11", tasks: tid("MES", /통합테스트/), createdAt: "2027-09-13", checkedAt: "2027-10-04",
    log: [{ at: "2027-10-04 11:00", by: U("mes_kang"), text: "확인: TF 내부 승인 대기 — 10/18 예상" }] }),
  dep("DEP-007", { systems: ["PMO"], type: "일반작업", cat: "설비 정지", title: "컷오버 리허설용 1라인 설비 정지 (11/20 · 8시간)", detail: "정지 승인 공문", party: "생산1팀", partyContact: "이반장", owner: U("pmo_seo"),
    regDate: "2027-10-04", needDate: "2027-11-12", status: "요청전", createdAt: "2027-10-04" })
];

// ---- 리스크 · 이슈 (현황 › 지연·이슈 — 사람이 직접 등록한 것만, "" = 프로젝트 공통) ----
const risk = (id, o) => Object.assign({ _uid: `rsk-${id}`, id, kind: "리스크", system: "", impact: "중", action: "", status: "진행", log: [] }, o);
const riskData = [
  risk("RSK-001", { kind: "이슈", system: "OEE", title: "2라인 사출기 PLC 프로토콜 비표준 — 수집 누락", impact: "상", action: "게이트웨이 변환 모듈 추가 · 버퍼 증설 (10/22 적용)", owner: U("oee_park"), regDate: "2027-09-14", dueDate: "2027-10-22",
    log: [{ at: "2027-09-28 14:00", by: U("oee_park"), text: "리스크 → 이슈: 1차 통합테스트에서 누락 12% 확인" }, { at: "2027-09-14 10:00", by: U("oee_park"), text: "등록" }] }),
  risk("RSK-002", { title: "ERP 운영 반영 창 지연 시 2차 통합테스트 연계 시험 축소", impact: "상", action: "ERP 개발계 연계로 먼저 시험 · 운영 반영 후 회귀 시험 1일 확보", owner: U("pm_han"), regDate: "2027-10-13", dueDate: "2027-10-29" }),
  risk("RSK-003", { system: "WMS", title: "PDA 입고 지연 — 현장 교육 일정 영향", impact: "중", action: "시험용 10대 선입고, 교육은 2회차로 나눔", owner: U("wms_choi"), regDate: "2027-10-12", dueDate: "2027-11-05" }),
  risk("RSK-004", { kind: "이슈", system: "QMS", title: "SPC 관리도 성능 — 6개월 조회 20초 초과", impact: "중", action: "집계 테이블 · 인덱스 추가 (10/19 반영 예정)", owner: U("qms_lim"), regDate: "2027-10-06", dueDate: "2027-10-19" }),
  risk("RSK-005", { title: "운영 전환 주간 핵심 인력 휴가 겹침", impact: "하", action: "11월 휴가 계획 사전 조정 완료", owner: U("pmo_seo"), regDate: "2027-09-20", dueDate: "2027-10-08", status: "종료",
    log: [{ at: "2027-10-08 09:00", by: U("pmo_seo"), text: "상태: 진행 → 종료 (휴가 일정 조정 완료)" }] })
];

// ---- 자동 번호 · 진척 계산은 앱 엔진으로 (앱이 열 때와 같은 결과) ----
eng.projectConfig = projectConfig;
eng.subsystemsMeta = subsystemsMeta;
vm.runInContext("projectConfig = this.projectConfig; subsystemsMeta = this.subsystemsMeta;", eng);
E.calculatePlanProgress(W, REF);
E.rollup(W);

// 단계(L1 · L2) 가중치 점검 — 샘플은 점검에 걸리는 것이 없어야 함 (앱의 [⚖️ 가중치 맞추기] 와 같은 규칙)
const phaseIssues = E.phaseWeightIssues(W, sys => { const m = subsystemsMeta.find(x => x.code === sys || x.name === sys); return m && m.type === "REQ" ? REQP.phases : (E.getSdlcSpecByCode(m && m.sdlcCode) || {}).phases || []; });
if (phaseIssues.size) { console.error("phase weight issues:", [...phaseIssues].map(([t, l]) => `${t.system} ${t.id} ${t.name}: ${l.map(x => x.k).join(",")}`).join(" | ")); process.exit(1); }
// 계산 값은 앱이 열 때 다시 만듦 — 파일에는 넣지 않음
W.forEach(t => { delete t._effDays; delete t._sumWeight; delete t._effRawW; delete t._adjPct; });

// 현재 자료 구조로 (앱이 열 때 하는 변환을 미리 — 파일만 봐도 같은 모양)
// 1) L2 ↔ 표준 단계 연결 (phaseKey) — 모든 서브시스템이 1:1 로 맞아야 함
E.fillPhaseKeys(W);
const badMap = [...new Set(W.filter(t => t.level === 2).map(t => t.system))].filter(sys => !E.phaseMapState(sys, W).ok);
if (badMap.length) { console.error("phase mapping does not fit:", badMap.join(", ")); process.exit(1); }
// 1-1) 산출물 단계 = 그 서브시스템 유형의 표준 단계 (phaseKey — 이름이 하나와 맞는 것만)
E.fillDelivPhases(deliverablesData);
// 2) 사람 칸 = 멤버 ID (datasets.js who: owner · requester · host · actionItems[].owner/requester), 진행 기록의 by 는 이름 그대로
const ID_OF = new Map(USERS.map(u => [u.name, u.empNo]));
const toId = v => (typeof v === "string" && ID_OF.has(v) ? ID_OF.get(v) : v);
const PEOPLE = { owner: 1, requester: 1, host: 1 };
const walk = rows => (rows || []).forEach(r => { if (!r || typeof r !== "object") return;
  Object.keys(PEOPLE).forEach(k => { if (k in r) r[k] = toId(r[k]); });
  (r.actionItems || []).forEach(a => { a.owner = toId(a.owner); a.requester = toId(a.requester); }); });
[W, reqs, deliverablesData, vocs, defects, patches, meetings, dependencyData, riskData].forEach(walk);
// 3) 기록 시각 = 「YYYY-MM-DD HH:MM:SS」 한 형식 (DayUtil.stamp 와 같음)
const sec = v => (typeof v === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(v) ? v + ":00" : v);
[riskData, dependencyData].forEach(list => list.forEach(r => (r.log || []).forEach(l => { l.at = sec(l.at); })));

const data = {
  projectConfig, subsystemsMeta, standardDeliverablesMeta,
  wbsData: W, reqMasterData: reqs, deliverablesData, weeklyReportsData: [], vocData: vocs, defectData: defects, patchData: patches,
  meetingsData: meetings, noticesData, communicationsData, staffingData, dependencyData, riskData
};
const payload = { schemaVersion: "IOSTAR_PROJECT_BACKUP_v1", appVersion: "", projectId: "", projectName: projectConfig.projectName, exportedAt: new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 19).replace("T", " "), exportedBy: "generator", data, users: USERS };
fs.writeFileSync(OUT, JSON.stringify(payload, null, 1));

const L = W.filter(t => t.isLeaf), st = {};
L.forEach(t => { st[t.status] = (st[t.status] || 0) + 1; });
console.log(`WBS ${W.length} (leaf ${L.length}) by system: ${SYS.map(s => s.code + " " + W.filter(t => t.system === s.code).length).join(" · ")}`);
console.log(`levels: ${[1, 2, 3, 4, 5].map(l => "L" + l + " " + W.filter(t => t.level === l).length).join(" · ")} · leaf status ${JSON.stringify(st)}`);
console.log(`progress by system: ${W.filter(t => t.level === 1).map(t => `${t.system} ${t.pProg}/${t.aProg}`).join(" · ")} · project ${JSON.stringify(E.weightedProgress(W.filter(t => t.level === 1)))}`);
console.log(`REQ ${reqs.length} ${JSON.stringify(reqs.reduce((a, r) => (a[r.status] = (a[r.status] || 0) + 1, a), {}))} · VOC ${vocs.length} · defects ${defects.length} (open ${defects.filter(d => d.status !== "완료").length}) · patches ${patches.length} · meetings ${meetings.length} · deliverables ${deliverablesData.length} · members ${USERS.length}`);
console.log(`saved ${OUT}`);

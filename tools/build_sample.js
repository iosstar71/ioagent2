// =============================================================================
// 샘플 프로젝트 자료 다듬기 — static/js/core/sample-snapshot.js 를 고쳐 씀 (몇 번 돌려도 결과가 같음)
//   node tools/build_sample.js
// 샘플은 교육 · 시연용이면서 시험의 기준 자료다. [프로젝트 만들기 > 샘플 프로젝트] 로 만든 프로젝트 하나로
// 모든 화면 · 상태 · 경고를 볼 수 있도록 경우를 빠짐없이 넣는다. 넣어야 할 경우의 목록과 검사는
// tools/tests/sample_coverage.js (단위 시험에서 함께 돌고, E2E 는 이 샘플로 화면을 시험한다).
// 새 기능을 만들면: ① 여기에 그 기능의 경우를 넣고 ② sample_coverage.js 에 검사를 더하고 ③ 이 스크립트를 돌린다.
// =============================================================================
"use strict";
const fs = require("fs"), path = require("path");
const FILE = path.join(__dirname, "..", "static/js/core/sample-snapshot.js");
const VAR = "WATERFALL_MANUFACTURING_SAMPLE_SNAPSHOT";
const HEAD = [
  "// 샘플 프로젝트 자료 (2027 스마트공장 제조: PMO 1 · 폭포수 표준형 2 · 개선과제형 1, 레벨 5 WBS, 주간보고 · 회의록 포함)",
  "//  두 판의 [프로젝트 만들기 > 샘플 프로젝트](core/sample-project.js)가 이 자료로 새 프로젝트를 만든다. 샘플 자료는 이 파일 한 곳에만 둔다",
  "//  시험 기준 자료이기도 하다: 고칠 때는 tools/build_sample.js 를 고쳐 돌리고, 담긴 경우는 tools/tests/sample_coverage.js 로 확인한다",
  "//  엑셀로 보려면 샘플 프로젝트를 추가한 뒤 [다운로드 > 전체 자료]로 받는다"
];

function load() {
  const src = fs.readFileSync(FILE, "utf8");
  return new Function(src + ";return " + VAR)();
}
// 앱과 같은 계산 엔진 (Metrics)
function metrics() {
  const ctx = {};
  require("vm").runInNewContext(["common/util/text-util.js", "common/util/day-util.js", "common/calc/metrics.js"].map(f => fs.readFileSync(path.join(__dirname, "..", "static/js", f), "utf8")).join("\n") + ";this.Metrics = Metrics;", ctx);
  return ctx.Metrics;
}
const byId = (list, id) => list.find(x => String(x.id) === String(id));
// 없으면 넣고 있으면 고침 (after: 이 id 뒤에 넣음)
function upsert(list, row, after) {
  const cur = byId(list, row.id);
  if (cur) return Object.assign(cur, row);
  const i = after !== undefined ? list.findIndex(x => String(x.id) === String(after)) : -1;
  if (i === -1) list.push(row); else list.splice(i + 1, 0, row);
  return row;
}
const set = (list, id, patch) => { const r = byId(list, id); if (!r) throw new Error("sample: no row " + id); return Object.assign(r, patch); };

function build(S) {
  const cfg = S.projectConfig;
  (cfg.milestones || []).forEach(m => { if (m.note !== undefined) { m.desc = m.desc || m.note; delete m.note; } });   // 마일스톤 설명 칸 = desc (자료 정의)

  // ---- WBS: L5 Task (생산실적 수집 모듈을 둘로 나눔 — 기준선 후 추가된 Task 도 됨)
  const w = S.wbsData;
  set(w, "2.3.1.2", { isLeaf: false });
  upsert(w, { id: "2.3.1.2.2", level: 5, system: "MES", name: "실적 보정 · 승인 화면 개발", weight: 50, reqId: "REQ-MES-02", pStart: "2027-06-03", pEnd: "2027-06-11", aStart: "2027-06-03", aEnd: "", pProg: 22, aProg: 20, owner: "정개발 선임", output: "실적 보정 화면", isLeaf: true, status: "진행" }, "2.3.1.2");
  upsert(w, { id: "2.3.1.2.1", level: 5, system: "MES", name: "실적 수집 API 개발", weight: 50, reqId: "REQ-MES-02", pStart: "2027-05-24", pEnd: "2027-06-02", aStart: "2027-05-24", aEnd: "2027-06-02", pProg: 100, aProg: 100, owner: "정개발 선임", output: "실적 수집 API", isLeaf: true, status: "완료" }, "2.3.1.2");

  // ---- WBS: 선행 Task (최대 3개) — 경고 세 가지 + 경고 없음 + 여러 개 + 다른 서브시스템
  const preds = {
    "2.3.2.1": "2.2.2.2",                    // 선행 지연 (인터페이스 정의서가 늦음)
    "3.3.2.2": "2.3.2.2",                    // 일정 겹침 (MES 설비 연계가 끝나기 전에 시작 계획) · 다른 서브시스템
    "3.3.1.3": "2.3.1.2",                    // 선행 미완료 상태에서 시작 (실제 시작을 앞당김)
    "4.3.1.1": "4.2.1.2",                    // 선행 지연 + 미완료 상태에서 시작
    "2.3.1.3": "2.3.1.1",                    // 선행 완료 — 경고 없음 (회색 ⛓)
    "2.4.1.1": "2.3.1.3, 2.3.2.1, 2.3.2.2"   // 선행 3개
  };
  Object.keys(preds).forEach(id => set(w, id, { pred: preds[id] }));
  set(w, "3.3.1.3", { aStart: "2027-06-03", aProg: 5, status: "진행" });

  // ---- 기준선 1 (착수 때) — 설계 Task 2건은 그 뒤 1주 밀림, L5 는 기준선 후 추가
  cfg.baselines = [{ no: 1, date: "2027-01-29", by: "김총괄 수석PM", reason: "착수보고 승인 — 최초 기준선" }];
  cfg.baselineCompare = "first";
  const shifted = { "2.2.2.2": ["2027-04-16", "2027-04-23"], "3.2.1.2": ["2027-03-24", "2027-04-02"] };
  w.forEach(t => {
    if (!t.isLeaf || !t.pStart || !t.pEnd || t.level === 5) { delete t.bHist; return; }
    t.bHist = { 1: shifted[t.id] || [t.pStart, t.pEnd] };
  });

  // ---- 요구사항: 보류 · 삭제 · 추가 요구사항(CR)
  const r = S.reqMasterData;
  set(r, "REQ-OEE-05", { status: "보류" });
  upsert(r, { id: "REQ-PMO-04", system: "PMO", name: "(중복 등록) 주간 보고 양식 통합", type: "관리", priority: "하", accept: "수용", status: "삭제" });
  upsert(r, { id: "CR-QMS-01", system: "QMS", name: "검사 성적서 PDF 일괄 출력", type: "기능", priority: "중", accept: "수용", status: "진행전", origin: "추가", addedDate: "2027-05-27" });

  r.forEach(x => { delete x.srcVoc; });   // VOC → 요구사항 넘기기는 없앤 기능
  // ---- VOC: 판정 4종(미판정 · 오류 · 개선 요청 · 설명 종결) · 상태 6종 · 오류(심각도 · 해결일 · 지연) · 보류(지연 아님)
  //  VOC 는 판정이 오류여도 VOC 안에서 끝냄 — 결함 현황은 결함 목록(defectData)만
  const v = S.vocData;
  const base = { requester: "", action: "" };
  upsert(v, Object.assign({}, base, { id: "VOC-MES-04", system: "MES", priority: "상", judge: "미판정", title: "야간 라인 네트워크 끊김 시 실적 유실 우려", requester: "생산2팀 반장", regDate: "2027-05-30", dueDate: "2027-06-20", status: "진행", action: "단말 로컬 저장 후 재전송 방안 검토" }));
  upsert(v, Object.assign({}, base, { id: "VOC-MES-05", system: "MES", priority: "중", judge: "개선 요청", title: "작업지시 화면 글자 크기 확대", requester: "생산1팀 작업자", regDate: "2027-06-01", dueDate: "2027-06-18", status: "진행", action: "VOC 안에서 처리 (작은 개선)" }));
  upsert(v, Object.assign({}, base, { id: "VOC-QMS-03", system: "QMS", priority: "중", judge: "개선 요청", title: "검사 성적서 PDF 일괄 출력 요청", requester: "품질팀 대리", regDate: "2027-05-24", dueDate: "2027-07-30", status: "완료", doneDate: "2027-05-27", action: "범위가 커서 요구사항에 추가 등록 (CR-QMS-01)" }));
  v.forEach(x => { delete x.reqLink; });
  // 통합테스트 결함은 MES · QMS 통합테스트 기간(9~10월) 접수 — 기준일(06-04)에는 결함 현황이 보이지 않고, 기준일을 10월로 바꾸면 나타남
  ["VOC-OEE-03", "VOC-OEE-04", "VOC-OEE-05"].forEach(id => { const i = v.findIndex(x => x.id === id); if (i !== -1) v.splice(i, 1); });
  upsert(v, Object.assign({}, base, { id: "VOC-MES-06", system: "MES", priority: "긴급", judge: "오류", severity: "치명", title: "작업지시 확정 시 LOT 번호 중복 발번", requester: "생산1팀 반장", regDate: "2027-09-17", dueDate: "2027-09-22", status: "완료", doneDate: "2027-09-21", action: "LOT 채번 잠금 처리" }));
  upsert(v, Object.assign({}, base, { id: "VOC-MES-07", system: "MES", priority: "상", judge: "오류", stage: "통합테스트", stageManual: true, severity: "보통", title: "실적 보정 승인 후 화면이 갱신되지 않음", requester: "생산2팀 대리", regDate: "2027-09-20", dueDate: "2027-09-24", status: "진행", action: "승인 후 목록 다시 불러오기 수정 중" }));
  upsert(v, Object.assign({}, base, { id: "VOC-QMS-04", system: "QMS", priority: "중", judge: "미판정", title: "SPC 관리도 한계선이 두 번 그려짐", requester: "품질팀 사원", regDate: "2027-09-28", dueDate: "2027-10-06", status: "진행전" }));
  upsert(v, Object.assign({}, base, { id: "VOC-PMO-02", system: "PMO", priority: "중", judge: "개선 요청", title: "주간보고 자동 메일 발송", requester: "경영지원팀", regDate: "2027-04-20", dueDate: "2027-05-20", status: "보류", action: "2단계에서 검토 (보류는 지연으로 세지 않음)" }));
  upsert(v, Object.assign({}, base, { id: "VOC-PMO-03", system: "PMO", priority: "중", judge: "미판정", title: "(중복 접수) 주간보고 메일", requester: "경영지원팀", regDate: "2027-04-21", dueDate: "2027-05-20", status: "삭제" }));

  set(v, "VOC-OEE-01", { dueDate: "2027-06-02" });   // 목표일이 기준일보다 앞 — 지연 VOC
  // ---- 산출물: 차수별 · 지연(계획 제출일 지남)은 기존 5 · 7번
  // ---- Action Item: 기한 지난 진행
  const m = byId(S.meetingsData, "MTG-20270602-01") || S.meetingsData[2];
  m.actionItems = m.actionItems || [];
  upsert(m.actionItems, { id: "ACT-602-01-2", meetingId: m.id, title: "OEE 결함 재현 데이터 공유", content: "센서 누락 구간 로그 전달", requester: "최설비 책임", owner: "강센서 선임", system: "OEE", meetingDate: m.date, dueDate: "2027-06-01", status: "진행" });

  // ---- 투입 인력: 멤버 8명 + TBD 1 — 월 중간 투입 · 철수(근무일 비율), 직접 고친 계획, 계획보다 적은 실적, 1.00 초과(경고만), 기준 월(6월)까지 실적
  //  계획은 앱과 같은 계산(Metrics.staffPlan) — 직접 고친 칸(manual)만 여기서 정함
  const Mx = metrics(), hol = (cfg.holidays || []).map(h => h.date);
  const M = (from, to, v) => { const o = {}; for (let i = from; i <= to; i++) o[`2027-${String(i).padStart(2, "0")}`] = v; return o; };
  const staff = (o, manualPlan, actual) => {
    const r = Object.assign({ _uid: "stf-" + (o.uid || o.empNo.toLowerCase()), company: "", role: "", subsystem: "", inDate: cfg.projectStartDate, outDate: cfg.projectEndDate,
      plan: Object.assign({}, manualPlan), actual, manual: {} }, o);
    delete r.uid;
    Object.keys(manualPlan).forEach(k => { r.manual[k] = true; });
    r.plan = Mx.staffPlan(r, cfg.projectStartDate, cfg.projectEndDate, hol);
    return r;
  };
  S.staffingData = [
    staff({ empNo: "pmo_kim", name: "김총괄 수석PM", company: "PMO사업단", role: "PM", subsystem: "PMO" }, {}, M(1, 6, 1)),
    staff({ empNo: "pmo_yoon", name: "윤품질 선임", company: "PMO사업단", role: "품질 · 감리", subsystem: "PMO" }, Object.assign(M(1, 5, 0.5), M(7, 11, 0.5)), Object.assign(M(1, 5, 0.5), { "2027-06": 1 })),
    staff({ empNo: "mes_lee", name: "이생산 책임", company: "생산혁신팀", role: "PL", subsystem: "MES" }, {}, Object.assign(M(1, 6, 1), { "2027-05": 1.2 })),
    staff({ empNo: "mes_jung", name: "정개발 선임", company: "생산혁신팀", role: "개발", subsystem: "MES", inDate: "2027-02-15" }, {}, Object.assign(M(3, 6, 1), { "2027-02": 0.55, "2027-06": 0.8 })),
    staff({ empNo: "qms_park", name: "박품질 책임", company: "품질보증팀", role: "PL", subsystem: "QMS" }, {}, M(1, 6, 1)),
    staff({ empNo: "qms_han", name: "한검사 선임", company: "품질보증팀", role: "개발", subsystem: "QMS", inDate: "2027-03-02", outDate: "2027-10-29" }, {}, M(3, 6, 1)),
    staff({ empNo: "oee_choi", name: "최설비 책임", company: "설비기술팀", role: "PL", subsystem: "OEE" }, {}, Object.assign(M(1, 6, 1), { "2027-04": 0.9 })),
    staff({ empNo: "oee_kang", name: "강센서 선임", company: "설비기술팀", role: "PLC · 센서", subsystem: "OEE", inDate: "2027-04-01", outDate: "2027-09-30" }, {}, M(4, 6, 1)),
    staff({ empNo: "TBD", uid: "tbd-test", name: "TBD", company: "협력사 (선정 중)", role: "테스트", subsystem: "MES", inDate: "2027-08-16", outDate: "2027-11-30" }, {}, {})
  ];
  // 실적은 계획이 있는 달만 (철수 뒤 · 투입 전 실적 없음)
  S.staffingData.forEach(r => Object.keys(r.actual).forEach(k => { if (r.plan[k] === undefined) delete r.actual[k]; }));

  // ---- 게시판: 글 상태 3종
  ["OPEN", "PROGRESS", "RESOLVED"].forEach((st, i) => { if (S.communicationsData[i]) S.communicationsData[i].status = st; });

  // ---- 외부 의존: 기준일(6/4) 현재 — 지연 1 · 주의 2 · 정상 5 · 완료 1 (「미확인」 경고는 기본 꺼짐, 필요일을 비우면 관련 Task 시작일) (경고는 Metrics.depView 가 계산)
  const dep = (id, o) => Object.assign({ _uid: `dep-${id}`, id, dir: "받음", type: "부서 협조", cat: "", detail: "", partyContact: "", regDate: "", needDate: "", needManual: false,
    promiseDate: "", doneDate: "", status: "요청", tasks: "", taskUids: [], createdAt: "2027-05-10", checkedAt: "", log: [] }, o, { system: o.systems[0] });
  S.dependencyData = [
    dep("DEP-001", { systems: ["MES"], type: "시스템 연계", title: "ERP 생산계획 I/F 사양 확정", detail: "I/F 정의서 v1.0", party: "ERP팀", partyContact: "홍ERP 과장", owner: "이생산 책임", regDate: "2027-05-10", promiseDate: "2027-06-20", status: "진행", tasks: "2.3.2.1", checkedAt: "2027-06-01",
      log: [{ at: "2027-06-01 10:20", by: "이생산 책임", text: "확인: ERP팀 초안 검토 중" }, { at: "2027-05-10 09:00", by: "이생산 책임", text: "등록" }] }),
    dep("DEP-002", { systems: ["MES", "OEE"], type: "일반작업", cat: "방화벽", title: "설비망 ↔ MES 서버 방화벽 오픈 (1883 · 4840)", detail: "방화벽 오픈 확인서 (정보보안팀 승인)", party: "정보보안팀", partyContact: "김보안 대리 · 내선 1234", owner: "이생산 책임", regDate: "2027-05-18", needDate: "2027-07-26", needManual: true, promiseDate: "2027-08-06", tasks: "2.3.2.2, 4.3.2.1", createdAt: "2027-05-12", checkedAt: "2027-05-18",
      log: [{ at: "2027-05-18 14:00", by: "이생산 책임", text: "상태: 요청전 → 요청" }, { at: "2027-05-12 11:00", by: "김총괄 수석PM", text: "등록" }] }),
    dep("DEP-003", { systems: ["OEE"], type: "일반작업", cat: "발주 · 구매", title: "진동 센서 20식 발주 · 입고", detail: "입고 검수서", party: "구매팀 / 센서텍(협력사)", partyContact: "박구매 대리", owner: "최설비 책임", regDate: "2027-05-02", promiseDate: "2027-07-05", status: "진행", tasks: "4.2.2.2", createdAt: "2027-05-02", checkedAt: "2027-06-02",
      log: [{ at: "2027-06-02 16:10", by: "최설비 책임", text: "확인: 협력사 납기 07-05 회신 — 대체품 검토" }] }),
    dep("DEP-004", { systems: ["OEE"], type: "일반작업", cat: "설비 정지", title: "2호기 CNC 계측기 설치용 설비 정지 (4시간)", detail: "정지 승인 공문", party: "생산2팀", partyContact: "이반장", owner: "강센서 선임", regDate: "2027-05-20", needDate: "2027-06-03", needManual: true, promiseDate: "2027-06-10", tasks: "4.3.1.2", createdAt: "2027-05-20", checkedAt: "2027-05-31",
      log: [{ at: "2027-05-31 09:30", by: "강센서 선임", text: "확인: 생산 일정상 6/10 정지 가능 회신" }] }),
    dep("DEP-005", { systems: ["QMS"], dir: "제공", type: "시스템 연계", title: "LIMS 에 검사 기준 마스터 제공", detail: "기준 마스터 파일 · I/F 결과서", party: "품질보증팀 (LIMS)", partyContact: "정LIMS 책임", owner: "박품질 책임", regDate: "2027-05-15", needDate: "2027-06-30", needManual: true, promiseDate: "2027-06-28", status: "진행", tasks: "3.3.1.2", createdAt: "2027-05-15", checkedAt: "2027-06-03" }),
    dep("DEP-006", { systems: ["QMS"], title: "SPC 관리 한계 기준값 확정 · 승인", detail: "SPC 기준표 (승인본)", party: "공정기술팀", owner: "한검사 선임", status: "요청전", tasks: "3.3.1.3", createdAt: "2027-05-28", checkedAt: "2027-05-28" }),
    dep("DEP-007", { systems: ["MES"], type: "타 프로젝트", title: "그룹 통합인증(SSO) 연동 키 발급", detail: "연동 가이드 · 키", party: "그룹IT 통합인증 TF", partyContact: "오인증 차장", owner: "정개발 선임", regDate: "2027-05-12", promiseDate: "2027-06-08", status: "진행", tasks: "2.3.1.3", createdAt: "2027-05-12", checkedAt: "2027-06-02" }),
    dep("DEP-008", { systems: ["PMO"], type: "일반작업", cat: "계정 · 권한", title: "운영 서버 관리자 계정 발급", detail: "계정 발급 메일", party: "인프라운영팀", partyContact: "서인프라 대리", owner: "윤품질 선임", regDate: "2027-05-20", needDate: "2027-05-30", needManual: true, promiseDate: "2027-05-28", doneDate: "2027-05-28", status: "완료", createdAt: "2027-05-20", checkedAt: "2027-05-28" }),
    dep("DEP-009", { systems: ["MES"], type: "일반작업", cat: "장비 반입 · 설치", title: "현장 키오스크 10대 반입 · 설치", detail: "반입 허가서", party: "총무팀 / 키오스크(협력사)", owner: "이생산 책임", needDate: "2027-08-10", needManual: true, status: "요청전", tasks: "2.3.1.3", createdAt: "2027-06-01", checkedAt: "2027-06-01" })
  ];
  // ---- 주간보고 W23 종합: 외부 의존 · 선행 현안 (자동 수집 · 최근 진행 기록, 작성 완료 스냅샷) — PPT · 보기 · 메일 시험 자료
  const w23 = byId(S.weeklyReportsData, "WR-2027-W23-ALL");
  if (w23) {
    delete w23.depItems;   // 예전 작성 화면의 체크 · 한 줄 조치 — 지금은 자동 수집만
    if (w23.snapshot) { delete w23.snapshot.predHit; w23.snapshot.depReport = W23_DEP_REPORT; }
  }
  // 작성 완료 스냅샷: 단계별 표의 개선과제형 · 요구사항별 진척 (앱의 WeeklyExport._sdlc · ReqProgress.reportRows 로 만든 것을 그대로)
  S.weeklyReportsData.forEach(r => {
    const s = r.snapshot;
    // 요구사항 · VOC 목록은 넣지 않음 (앱의 스냅샷과 같은 모양 — 볼 때 변경 이력으로 되돌림). 밀린 Task 의 상태 · 문구는 앱의 buildReport 와 같게
    if (s) { delete s.reqs; delete s.vocs; s.hist = 1; }
    const asOf = r.endDate < S.projectConfig.reportDate ? r.endDate : S.projectConfig.reportDate;
    (r.currentWeekTasks || []).forEach(t => {
      if (t.status !== "진행" || !(t.pEnd < r.startDate) || t.aProg >= 100) return;
      t.status = "지연";
      t.detail = `⚠️ ${t.name} 지연 — 계획종료 ${t.pEnd} (${Math.round((new Date(asOf) - new Date(t.pEnd)) / 86400000)}일 경과), 현재 진척률 ${t.aProg}%`;
    });
    if (!s || !s.sdlc) return;
    s.sdlc = s.sdlc.filter(g => g.name !== SNAP_REQ_PHASE.name).concat([SNAP_REQ_PHASE]);
    s.reqProg = SNAP_REQ_PROG;
    // 종합 진척률은 PMO 제외가 기본 (앱의 WBSEngine.sysShares 와 같은 식: 가중치 비율)
    const m = s.metrics, on = m.subsystemRows.filter(r => r[1] !== "PMO"), w = on.reduce((a, r) => a + r[4], 0);
    const avg = i => Math.round(on.reduce((a, r) => a + parseFloat(r[i]) * r[4], 0) / w);
    m.totalPlan = avg(6); m.totalActual = avg(7); m.achieveRate = (Math.round(m.totalActual / m.totalPlan * 1000) / 10).toFixed(1);
    m.subsystemRows.forEach(r => { if (r[1] === "PMO") r[4] = "제외"; });
  });
  // 예전 판정 값(결함 · 이슈)이 남은 VOC → 지금 판정 (앱의 Migrate 와 같은 규칙)
  const JUDGE = { "결함": "오류", "버그": "오류", "이슈": "미판정" };
  S.vocData.forEach(x => { if (JUDGE[x.judge]) x.judge = JUDGE[x.judge]; });
  timeline(S);
  return S;
}

const SNAP_REQ_PHASE = {"name": "설비/센서 텔레메트리 연계형 (4단계)", "phases": [{"name": "설비통신 인터페이스설계", "weight": 20}, {"name": "PLC/센서 데이터수집연계", "weight": 35}, {"name": "가동률/미소정지 로직구현", "weight": 30}, {"name": "라인 시운전 및 종합안정화", "weight": 15}], "rows": [["공정개선", "OEE", "100% / 100% (100%)", "57% / 45% (79%)", "3% / 5% (167%)", "0% / 0% (100%)", "40% / 35% (88%)"]]};
const SNAP_REQ_PROG = [
  {"sys": "MES", "total": 6, "unlinked": 9, "late": 1, "prog": 2, "ready": 2, "hold": 0, "done": 1, "none": 0, "p": 52, "a": 51, "domain": "생산운영"},
  {"sys": "QMS", "total": 6, "unlinked": 10, "late": 1, "prog": 4, "ready": 0, "hold": 0, "done": 0, "none": 1, "p": 53, "a": 50, "domain": "생산운영"},
  {"sys": "OEE", "total": 5, "unlinked": 6, "late": 1, "prog": 2, "ready": 0, "hold": 1, "done": 1, "none": 0, "p": 44, "a": 39, "domain": "공정개선"}
];
// 위 W23 종합 보고서 스냅샷의 줄 (앱의 DepStatus.reportData 로 만든 것을 그대로 — 작성 완료 시점 자료라 고정)
const W23_DEP_REPORT = [
    {"kind": "dep", "system": "OEE", "id": "DEP-004", "title": "2호기 CNC 계측기 설치용 설비 정지 (4시간)", "cat": "일반작업 · 설비 정지", "party": "생산2팀", "date": "06-03", "left": "D+1", "warnCode": "late", "warn": "지연", "owner": "강센서 선임", "action": "생산2팀과 6/10 재요청 — 정지 일정 협의 중"},
    {"kind": "dep", "system": "MES", "id": "DEP-007", "title": "그룹 통합인증(SSO) 연동 키 발급", "cat": "타 프로젝트", "party": "그룹IT 통합인증 TF", "date": "06-07", "left": "D-3", "warnCode": "warn", "warn": "주의", "owner": "정개발 선임", "action": "TF 회신: 06-08 발급 예정"},
    {"kind": "dep", "system": "OEE", "id": "DEP-003", "title": "진동 센서 20식 발주 · 입고", "cat": "일반작업 · 발주 · 구매", "party": "구매팀 / 센서텍(협력사)", "date": "06-23", "left": "D-19", "warnCode": "warn", "warn": "주의", "owner": "최설비 책임", "action": "협력사 납기 07-05 — 대체품 검토"},
    {"kind": "dep", "system": "MES, OEE", "id": "DEP-002", "title": "설비망 ↔ MES 서버 방화벽 오픈 (1883 · 4840)", "cat": "일반작업 · 방화벽", "party": "정보보안팀", "date": "07-26", "left": "D-52", "warnCode": "warn", "warn": "주의", "owner": "이생산 책임", "action": "보안 심의 6월 상정 예정"},
    {"kind": "dep", "system": "QMS", "id": "DEP-006", "title": "SPC 관리 한계 기준값 확정 · 승인", "cat": "부서 협조", "party": "공정기술팀", "date": "06-18", "left": "D-14", "warnCode": "ok", "warn": "정상", "owner": "한검사 선임", "action": ""},
    {"kind": "pred", "system": "OEE", "id": "4.3.1.1", "title": "OEE(가용성 · 성능 · 품질) 산출 엔진 구현 ← 4.2.1.2 수집 데이터 버퍼링 · 재전송 처리", "cat": "", "party": "선행 지연 40% · 종료 05-28", "date": "시작 06-01", "left": "", "warnCode": "late", "warn": "선행 지연", "owner": "최설비 책임", "action": "선행 정의서 06-11 완료 목표로 인력 보강"},
    {"kind": "pred", "system": "MES", "id": "2.3.2.1", "title": "ERP 생산계획 연계 개발 ← 2.2.2.2 ERP · 설비 인터페이스 정의서 작성", "cat": "", "party": "선행 지연 85% · 종료 04-30", "date": "시작 07-02", "left": "", "warnCode": "late", "warn": "선행 지연", "owner": "이생산 책임", "action": ""},
    {"kind": "pred", "system": "QMS", "id": "3.3.2.2", "title": "MES 검사 실적 연계 개발 ← 2.3.2.2 설비 데이터 수집 연계 개발", "cat": "", "party": "선행 진행전 · 종료 08-31", "date": "시작 08-13", "left": "", "warnCode": "warn", "warn": "선행이 외부 의존에 걸림", "owner": "박품질 책임", "action": ""},
    {"kind": "pred", "system": "MES", "id": "2.4.1.1", "title": "통합테스트 시나리오 작성 ← 2.3.1.3 LOT 추적(Traceability) 기능 개발", "cat": "", "party": "선행 진행전 · 종료 07-01", "date": "시작 09-01", "left": "", "warnCode": "warn", "warn": "선행이 외부 의존에 걸림", "owner": "이생산 책임", "action": ""},
    {"kind": "pred", "system": "MES", "id": "2.4.1.1", "title": "통합테스트 시나리오 작성 ← 2.3.2.2 설비 데이터 수집 연계 개발", "cat": "", "party": "선행 진행전 · 종료 08-31", "date": "시작 09-01", "left": "", "warnCode": "warn", "warn": "선행이 외부 의존에 걸림", "owner": "이생산 책임", "action": ""},
    {"kind": "pred", "system": "QMS", "id": "3.3.1.3", "title": "SPC 통계 분석 모듈 개발 ← 2.3.1.2 생산실적 수집 모듈 개발", "cat": "", "party": "선행 진행 62% · 종료 06-11", "date": "시작 06-25", "left": "", "warnCode": "warn", "warn": "선행 미완료 상태에서 시작", "owner": "박품질 책임", "action": ""}
];

// ---- 1년 시나리오: 기준(6/4) 뒤의 일 — 완료 시점(12/17)까지 (자르는 규칙: core/sample-timeline.js) ----
//  기준 자료의 값은 바꾸지 않고 _act(WBS 실제 시작 · 종료) · _fut([날짜, 바뀌는 값]) · _from(생기는 날) 만 덧붙임
function timeline(S) {
  const cfg = S.projectConfig, base = cfg.reportDate, END = "2027-12-31";
  const add = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const wd = d => { const w = new Date(d + "T00:00:00Z").getUTCDay(); return w === 6 ? add(d, 2) : w === 0 ? add(d, 1) : d; };   // 주말이면 월요일
  const after = d => (d > base ? d : wd(add(base, 3)));
  const min = (a, b) => (a < b ? a : b);
  // WBS: 끝나지 않은 Task 의 실제 시작 · 종료 (일부는 며칠 늦게, 12월 안정화 Task 는 완료 시점에도 진행 중)
  S.wbsData.filter(t => t.isLeaf && !t.aEnd).forEach((t, i) => {
    const act = {};
    if (!t.aStart) act.aStart = after(wd(add(t.pStart, i % 3)));
    const from = act.aStart || base;
    let end = t.pEnd <= base ? add(base, 7 + (i % 3) * 7) : add(t.pEnd, i % 4 === 0 ? 4 : 0);
    end = wd(min(end, END));
    act.aEnd = end > from ? end : wd(add(from, 5));
    t._act = act;
  });
  // VOC · 결함: 남은 건은 처리 (VOC-MES-07 · DEF-003 은 완료 시점에도 미결 — 잔여 이슈)
  const keepOpen = new Set(["VOC-MES-07", "DEF-003"]);
  // 이 함수가 만든 행(_from)은 빼고 셈 — 몇 번 돌려도 같은 결과
  const open = v => !v._from && !["완료", "보류", "삭제"].includes(v.status) && !v.doneDate;
  S.vocData.filter(open).forEach((v, i) => { if (keepOpen.has(v.id)) return; const d = wd(add(v.regDate > base ? v.regDate : base, 12 + (i % 4) * 9)); v._fut = [[d, { status: "완료", doneDate: d }]]; });
  S.defectData.filter(open).forEach((v, i) => { if (keepOpen.has(v.id)) return; const d = wd(add(base, 8 + i * 6)); v._fut = [[d, { status: "완료", doneDate: d }]]; });
  // 인수 테스트(10월) 결함 · 오픈 뒤 VOC — 새 행
  upsert(S.defectData, { id: "DEF-007", system: "QMS", testStage: "인수테스트", title: "검사 성적서 PDF 일괄 출력 시 페이지 누락", requester: "품질팀 대리", regDate: "2027-10-20", dueDate: "2027-10-27", judge: "결함(일반)", status: "진행", cause: "", action: "", _from: "2027-10-20", _fut: [["2027-10-26", { status: "완료", doneDate: "2027-10-26", cause: "출력 큐 페이지 계산 오류", action: "페이지 분할 로직 수정 · 패치 PAT-012" }]] });
  upsert(S.defectData, { id: "DEF-008", system: "MES", testStage: "인수테스트", title: "교대 마감 시 미완료 작업지시 이월 누락", requester: "생산2팀 반장", regDate: "2027-10-22", dueDate: "2027-10-29", judge: "결함(심각)", status: "진행", cause: "", action: "", _from: "2027-10-22", _fut: [["2027-10-28", { status: "완료", doneDate: "2027-10-28", cause: "마감 배치 조건 누락", action: "이월 배치 수정 · 패치 PAT-011" }]] });
  upsert(S.vocData, { id: "VOC-MES-08", system: "MES", priority: "중", judge: "개선 요청", title: "작업지시 화면 바코드 스캔 후 자동 저장", requester: "생산1팀 작업자", regDate: "2027-12-06", dueDate: "2027-12-24", status: "진행", doneDate: "", requester2: "", action: "고도화 과제로 검토", _from: "2027-12-06" });
  // 패치: 예정 건은 그날 완료, 9~11월 패치 새 행
  // 외부 의존: 기준 뒤 진행 · 완료 (확인일도 함께)
  const depFut = { "DEP-001": [["2027-06-18", "완료"]], "DEP-002": [["2027-06-12", "진행"], ["2027-07-20", "완료"]], "DEP-003": [["2027-07-05", "완료"]], "DEP-004": [["2027-06-10", "완료"]],
    "DEP-005": [["2027-06-28", "완료"]], "DEP-006": [["2027-06-07", "요청"], ["2027-06-21", "완료"]], "DEP-007": [["2027-06-08", "완료"]], "DEP-009": [["2027-07-01", "요청"], ["2027-08-05", "완료"]] };
  (S.dependencyData || []).forEach(d => { const f = depFut[d.id]; if (f) d._fut = f.map(([at, st]) => [at, Object.assign({ status: st, checkedAt: at }, st === "완료" ? { doneDate: at } : {})]); });
  S.patchData.filter(p => (!p.status || p.status === "진행전") && !p._from).forEach(p => { p._fut = [[p.patchDate > base ? p.patchDate : add(base, 1), { status: "완료" }]]; });
  [["PAT-009", "2027-09-24", "MES", "[VOC-MES-06] LOT 번호 중복 발번 방지 시퀀스 적용", ["BATCH"]], ["PAT-010", "2027-10-08", "QMS", "[VOC-QMS-04] SPC 관리도 한계선 중복 표시 수정", ["UI"]],
    ["PAT-011", "2027-10-28", "MES", "[DEF-008] 교대 마감 이월 배치 수정", ["BATCH"]], ["PAT-012", "2027-10-26", "QMS", "[DEF-007] 성적서 PDF 페이지 분할 수정", ["UI"]], ["PAT-013", "2027-12-08", "OEE", "안정화: 설비 가동률 일 집계 성능 개선", ["데이터집계"]]]
    .forEach(([id, date, system, content, targets]) => upsert(S.patchData, { id, patchDate: date, system, title: content, targets, status: "진행전", sourceType: "", sourceId: "", _from: add(date, -10), _fut: [[date, { status: "완료" }]] }));
  // 산출물: 남은 건 제출 (12월 말 2건은 완료 시점에 작성 중)
  S.deliverablesData.filter(d => !d.doneDate && !d._from).forEach(d => {
    if (d.dueDate >= "2027-12-20") { d._fut = [["2027-12-01", { status: "작성중" }]]; return; }
    const at = wd(d.dueDate > base ? d.dueDate : add(base, 10));
    d._fut = [[add(d.dueDate > base ? d.dueDate : base, -14) > base ? add(d.dueDate, -14) : add(base, 1), { status: "작성중" }], [at, { status: "보완완료", doneDate: at }]];
  });
  // 요구사항: 남은 건 완료 (보류 · 삭제는 그대로)
  S.reqMasterData.filter(r => !["완료", "보류", "삭제"].includes(r.status)).forEach((r, i) => { r._fut = [[wd(add("2027-10-15", (i % 6) * 7)), { status: "완료" }]]; });
  // 회의: 착수 회의(기준 앞) + 하반기 회의
  const mtg = (id, date, title, summary, status, agendas, actions) => upsert(S.meetingsData, Object.assign({ id, system: "ALL", title, date, startTime: "14:00", endTime: "15:30", location: "본관 4층 대회의실", host: "김총괄 수석PM", status, notes: "", summary,
    attendees: [{ name: "김총괄 수석PM", dept: "PMO사업단", role: "주관", attendance: "참석" }], agendas: agendas.map((a, i) => ({ id: `AGD-0${i + 1}`, order: i + 1, title: a[0], discussion: a[1], decision: a[2] })),
    actionItems: actions.map((a, i) => ({ id: `ACT-${id.slice(8, 12)}-${i + 1}`, meetingId: id, title: a[0], content: "", requester: "김총괄 수석PM", owner: a[1], system: a[2] || "ALL", meetingDate: date, dueDate: a[3], status: a[4] || "완료" })) }, date > base ? { _from: add(date, -14), _fut: [[date, { status: "완료" }]] } : {}));
  mtg("MTG-20270129-01", "2027-01-29", "착수보고회", "사업수행계획 · 추진 조직 · 마스터 일정 보고 및 승인", "완료",
    [["사업수행계획 보고", "범위 · 일정 · 조직 · 관리 방안 설명", "원안 승인 (기준선 1 확정)"], ["현업 Key-User 지정", "서브시스템별 현업 담당 1명", "2/5 까지 명단 확정"]],
    [["현업 Key-User 명단 확정", "김총괄 수석PM", "ALL", "2027-02-05"]]);
  mtg("MTG-20270203-01", "2027-02-03", "2월 1주차 통합 공정회의", "요구사항 분석 착수 · 인터뷰 일정 확정", "완료",
    [["요구사항 인터뷰 일정", "서브시스템별 2주간 현업 인터뷰", "2/8 부터 진행"]], [["인터뷰 일정표 공유", "이생산 책임", "MES", "2027-02-05"]]);
  mtg("MTG-20270917-01", "2027-09-17", "통합테스트 착수 회의", "통합테스트 시나리오 · 결함 관리 기준 확정", "예정",
    [["통합테스트 범위", "MES · QMS · OEE 연계 시나리오 180건", "9/20 착수"]], [["테스트 환경 데이터 준비", "정개발 선임", "MES", "2027-09-20"]]);
  mtg("MTG-20271029-01", "2027-10-29", "오픈 판정 회의", "인수 테스트 결과 · 이행 리허설 결과로 오픈 여부 판정", "예정",
    [["오픈 판정", "결함 조치율 99% · 리허설 3회 완료", "12/1 오픈 확정"]], [["이행 계획 최종본 배포", "김총괄 수석PM", "ALL", "2027-11-05"]]);
  mtg("MTG-20271210-01", "2027-12-10", "완료보고회", "사업 수행 결과 · KPI 실적 · 하자보수 계획 보고", "예정",
    [["완료 보고", "공정 · 요구사항 · 테스트 결과 보고", "검수 요청 접수"]], [["검수 확인서 요청", "김총괄 수석PM", "ALL", "2027-12-20", "진행"]]);
  // 공지: 착수 · 오픈
  upsert(S.noticesData, { id: "NOT-00", title: "📢 착수보고회 안내 (1/29)", content: "■ 일시: 2027-01-29 14:00\n■ 장소: 본관 4층 대회의실", author: "김총괄 수석PM", authorEmpNo: "pmo_kim", date: "2027-01-22", priority: "중요", isPinned: false, viewCount: 25 });
  upsert(S.noticesData, { id: "NOT-04", title: "📢 MES · QMS 시스템 오픈 (12/1) 및 안정화 상황실 운영", content: "■ 오픈: 2027-12-01\n■ 상황실: 4주간 본관 3층", author: "김총괄 수석PM", authorEmpNo: "pmo_kim", date: "2027-11-26", priority: "긴급", isPinned: true, viewCount: 64, _from: "2027-11-26" });
  // 투입 인력 실적: 남은 달은 계획대로 (12월 TBD 테스트 인력은 11월 철수)
  S.staffingData.forEach((r, i) => Object.keys(r.plan).forEach(m => { if (m > base.slice(0, 7) && r.actual[m] === undefined) r.actual[m] = Math.round(r.plan[m] * (i === 3 && m === "2027-09" ? 0.9 : 1) * 100) / 100; }));
  // 공식 종합보고서 직접 작성 칸의 작성 예 (milestone-sections.js 의 열쇠)
  cfg.reportInputs = REPORT_INPUTS;
}

const REPORT_INPUTS = {
  "scope.out": "공장 네트워크 · 서버 HW 구매는 고객사 별도 발주", "scope.premise": "기준정보(품목 · 공정 · 설비)는 오픈 8주 전까지 고객사가 확정", "scope.if": "ERP(생산오더 · 자재 · 원가) / 그룹웨어 결재 / 설비 PLC 4개 라인",
  "kpi.1.name": "작업지시 발행 · 확인 시간", "kpi.1.asis": "30분 (수기 배포)", "kpi.1.goal": "5분 이내", "kpi.1.how": "작업지시 로그 월 평균", "kpi.1.result": "4분", "kpi.1.rate": "달성",
  "kpi.2.name": "검사 성적서 작성 시간", "kpi.2.asis": "건당 2시간", "kpi.2.goal": "자동 발행", "kpi.2.how": "QMS 발행 기록", "kpi.2.result": "자동 발행 (건당 5분 검토)", "kpi.2.rate": "달성",
  "kpi.3.name": "설비 종합효율 (OEE)", "kpi.3.asis": "68%", "kpi.3.goal": "75%", "kpi.3.how": "OEE 일 집계 월 평균", "kpi.3.result": "73% (11월)", "kpi.3.rate": "97%",
  "kpi.4.name": "생산 실적 집계 주기", "kpi.4.asis": "익일 수작업", "kpi.4.goal": "실시간", "kpi.4.how": "실적 수집 지연 시간", "kpi.4.result": "5분 이내", "kpi.4.rate": "달성",
  "kpi.qual": "생산 · 품질 · 설비 데이터가 한 곳에 모여 현장 의사결정이 빨라짐", "kpi.qual2": "종이 · 엑셀 보고 제거로 데이터 신뢰성 확보", "kpi.qual.result": "공장장 일일 회의 자료를 화면으로 대체 (보고서 작성 1시간 → 0)", "kpi.qual.result2": "품질 이상 발생 시 LOT 추적 시간 2일 → 10분",
  "method.s1": "1공장 2개 라인 시범 적용(10월) 후 전 라인 확산(12월)", "method.s2": "MES · QMS 는 표준 패키지 우선, 커스터마이징은 CR 로 승인", "method.s3": "서브시스템별 현업 Key-User 주 2일 상주 참여",
  "org.owner": "생산본부장 (전무)", "org.dept": "DX추진팀", "org.keyuser": "생산1팀 · 품질보증팀 · 설비보전팀 각 1명", "org.decision": "주간 공정회의 → 월간 운영위원회 (본부장 주관)",
  "mgmt.1": "단계 말 산출물 동료 검토 · 품질 점검표", "mgmt.1.cycle": "단계 종료 시", "mgmt.1.owner": "PMO 품질 담당",
  "mgmt.2": "위험 등록부 관리 · 주간 공정회의에서 추적", "mgmt.2.cycle": "매주", "mgmt.2.owner": "PM",
  "mgmt.3": "Git 형상 관리 · 변경 요청(CR) 승인 후 반영", "mgmt.3.cycle": "수시", "mgmt.3.owner": "각 PL",
  "mgmt.4": "개발 PC 보안 점검 · 운영 데이터 비식별 · 반출 통제", "mgmt.4.cycle": "월 1회", "mgmt.4.owner": "PMO",
  "mgmt.5": "WBS 기준선 대비 진척 · 지연 만회 계획 제출", "mgmt.5.cycle": "매주", "mgmt.5.owner": "PM",
  "comm.w.who": "PM · PL · 고객 DX추진팀", "comm.m.who": "생산본부장 · DX추진팀장 · PM", "comm.s.who": "경영진 · 현업 부서장",
  "change.impact": "CR 1건(검사 성적서 PDF 일괄 출력) 반영 — QMS 개발 1주 추가, 전체 일정 영향 없음",
  "q.1.date": "2027-05-28", "q.1.target": "분석 · 설계 산출물", "q.1.n": "3건", "q.1.done": "3건", "q.1.result": "조건부 적합 → 적합",
  "q.2.date": "2027-08-20", "q.2.target": "소스 코드 · 단위 테스트", "q.2.n": "6건", "q.2.done": "6건", "q.2.result": "적합",
  "q.3.date": "2027-11-26", "q.3.target": "통합 · 인수 테스트 · 이행 계획", "q.3.n": "2건", "q.3.done": "2건", "q.3.result": "적합",
  "q.issue1": "인터페이스 정의서 재처리 기준 누락 — ERP 연계 재전송 규칙 추가", "q.issue2": "QMS 화면 예외 처리 누락 6본 — 공통 오류 처리 적용",
  "t.unit.period": "07.12 ~ 08.27", "t.unit.n": "420건", "t.unit.pass": "418건", "t.unit.r": "통과", "t.int.period": "09.20 ~ 10.08", "t.int.n": "180건", "t.int.pass": "177건", "t.int.r": "통과 (3건 조치 후)",
  "t.uat.period": "10.18 ~ 10.29", "t.uat.n": "64건", "t.uat.pass": "64건", "t.uat.r": "현업 승인",
  "chk.perf": "작업지시 · 실적 화면 응답 (동시 150명)", "chk.perf.std": "3초 이내", "chk.perf.r": "평균 1.2초 · 최대 2.6초", "chk.perf.j": "적합",
  "chk.sec": "웹 취약점 · 권한 · 개인정보", "chk.sec.std": "고위험 0건", "chk.sec.r": "고위험 0 · 중위험 2건 조치", "chk.sec.j": "적합",
  "chk.mig": "품목 · BOM · 공정 · 미결 작업지시 이관", "chk.mig.std": "정합성 100%", "chk.mig.r": "리허설 3회 · 최종 100%", "chk.mig.j": "적합",
  "chk.dr": "DB 백업 · 복구 · 구 시스템 전환", "chk.dr.std": "2시간 내 복구", "chk.dr.r": "모의 훈련 1시간 10분", "chk.dr.j": "적합", "chk.follow": "중위험 2건(세션 만료 · 오류 메시지 노출)은 11/19 패치 완료",
  "edu.1.who": "현업 사용자 (1 · 2공장 생산 · 품질)", "edu.1.when": "11월 2~3주", "edu.1.how": "집합 교육 4회 + 화면 매뉴얼", "edu.1.result": "182명 수료 (계획 180명)",
  "edu.2.who": "현업 Key-User · 관리자", "edu.2.when": "11월 1주", "edu.2.how": "실습 교육 2일", "edu.2.result": "24명 수료",
  "edu.3.who": "고객사 IT 운영팀", "edu.3.when": "11월 4주", "edu.3.how": "운영 인수인계 세션 3회", "edu.3.result": "6명 · 인계 점검표 완료",
  "edu.4.who": "운영 매뉴얼 · 장애 대응 절차", "edu.4.when": "12월 2주", "edu.4.how": "이관 점검표 서명", "edu.4.result": "12/13 이관 완료",
  "edu.5.who": "합동 안정화 상황실", "edu.5.when": "오픈 후 4주", "edu.5.how": "수행사 6명 상주", "edu.5.result": "장애 3건 · 문의 142건 처리",
  "edu.criteria": "운영 매뉴얼 승인 · 운영자 실습 3회 · 장애 대응 모의 훈련 완료 시 이관", "edu.after": "1차: 고객사 IT 운영팀 / 2차: 수행사 하자보수 창구 (평일 09~18시, 장애 시 24시간)",
  "res.period": "검수 승인일부터 12개월 무상 하자보수", "res.sla": "전용 창구 · 장애 1등급 4시간 / 2등급 1일 / 3등급 3일 내 조치",
  "ll.good1": "현업 Key-User 상주로 요건 변경 최소화 (CR 1건)", "ll.good2": "주간 기준선 비교로 설계 지연 2건을 조기 만회",
  "ll.bad1": "설비 PLC 연계 테스트 환경을 개발 단계 초기에 확보할 것", "ll.bad2": "기준정보 정제 일정을 설계 단계 WBS 에 포함할 것",
  "acc.date": "2027-12-20", "acc.how": "최종 산출물 검토 + 인수 테스트 결과 확인", "acc.req1": "최종 산출물 승인 및 검수 확인서 발급", "acc.req2": "하자보수 개시일 확정 (검수 승인일 기준)", "acc.req3": "고도화(2단계: 2공장 확산 · AI 품질 예측) 범위 협의 일정"
};

function write(S) {
  const body = HEAD.join("\n") + "\nvar " + VAR + " = " + JSON.stringify(S) + ";\n";
  fs.writeFileSync(FILE, body);
}

if (require.main === module) {
  const S = build(load());
  write(S);
  console.log(`[OK] sample written: staffing ${S.staffingData.length} · WBS ${S.wbsData.length} · REQ ${S.reqMasterData.length} · VOC ${S.vocData.length} · meetings ${S.meetingsData.length}`);
}
module.exports = { load, build };

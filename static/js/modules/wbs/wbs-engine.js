const WBSEngine = {
  // 기본 제공 유형 (Admin 의 유형 라이브러리 처음 값, 순서대로). 목록에 없는 프리셋(legacy)은 예전 프로젝트가 그 코드를 쓸 때 정의를 읽는 데만
  DEFAULT_SDLC_ORDER: ["SDLC_STD6", "SDLC_WATERFALL", "COMPACT", "SDLC_STAB", "SDLC_AGILE", "SDLC_PMO"],
  DEFAULT_REQ_ORDER: ["REQ_MFG_2027", "REQ_STANDARD", "REQ_VOC_FAST"],
  // SDLC 유형 정의 (프로젝트는 서브시스템이 고른 유형을 개수 제한 없이 씀)
  DEFAULT_SDLC_PRESETS: {
    SDLC_STD6: {
      code: "SDLC_STD6",
      name: "표준 6단계 (분석 · 설계 · 구현 · 테스트 · 이행 · 안정화)",
      desc: "고객 보고 양식과 같은 단계. 신규 구축, 또는 단계(L2) 아래에 요구사항별 Task(L3)를 두는 상 · 하반기 이터레이션",
      phases: [
        { key: "p1", name: "분석", weight: 10, output: "요구사항정의서", keywords: ["분석", "요구사항", "요건", "현황"] },
        { key: "p2", name: "설계", weight: 15, output: "설계서", keywords: ["설계", "화면", "db", "인터페이스", "아키텍처"] },
        { key: "p3", name: "구현", weight: 35, output: "프로그램/단위테스트", keywords: ["구현", "개발", "단위", "코딩"] },
        { key: "p4", name: "테스트", weight: 20, output: "통합테스트결과서", keywords: ["테스트", "통합테스트", "검증", "시험"] },
        { key: "p5", name: "이행", weight: 10, output: "이행결과서", keywords: ["이행", "전환", "오픈", "배포", "컷오버"] },
        { key: "p6", name: "안정화", weight: 10, output: "안정화결과서", keywords: ["안정화", "모니터링", "운영이관"] }
      ]
    },
    SDLC_STAB: {
      code: "SDLC_STAB",
      name: "운영 안정화형 (안정화 · VOC 처리 · 운영 확정)",
      desc: "구축 완료 다음 해: 안정화 → VOC 처리(배포 차수별) → 운영 확정(의사결정). 진척은 완료 기준을 얼마나 채웠는지로",
      phases: [
        { key: "p1", name: "안정화", weight: 40, output: "안정화결과보고서", keywords: ["안정화", "점검", "모니터링", "성능", "정합성"] },
        { key: "p2", name: "VOC 처리", weight: 30, output: "VOC처리결과", keywords: ["voc", "배포", "패치", "차수"] },
        { key: "p3", name: "운영 확정", weight: 30, output: "운영이관계획서/완료보고서", keywords: ["운영", "이관", "의사결정", "평가", "종료"] }
      ]
    },
    SDLC_PMO: {
      code: "SDLC_PMO",
      name: "PMO 사업관리/거버넌스형 (3단계)",
      desc: "착수단계 ➔ 실행통제단계 ➔ 종료단계 (사업관리·품질보증·감리·이관 표준 거버넌스 공정)",
      isRecommended: true,
      phases: [
        { key: "p1", name: "착수단계", weight: 20, output: "사업수행계획서/착수보고서", keywords: ["착수", "기반", "계획", "거버넌스", "조직", "기준선", "baseline", "wbs수립"] },
        { key: "p2", name: "실행통제단계", weight: 60, output: "품질감리보고서/진척보고서", keywords: ["통제", "감리", "품질", "공정", "모니터링", "실행", "진척", "검수", "산출물"] },
        { key: "p3", name: "종료단계", weight: 20, output: "사업완료보고서/인수인계서", keywords: ["종료", "보고", "인수인계", "평가", "완료", "보안점검", "이행", "이관"] }
      ]
    },
    SDLC_SMART_MFG: {
      code: "SDLC_SMART_MFG",
      legacy: true,
      name: "스마트제조/설비가동률 개선형 (4단계)",
      desc: "요구사항정의 ➔ 과제개발 ➔ 추가요구개발 ➔ 이행안정화",
      phases: [
        { key: "p1", name: "요구사항정의단계 (1~3월)", weight: 20, output: "요구사항목록/과제정의서", keywords: ["요구사항", "요건", "접수", "정의", "확정", "상세정의"] },
        { key: "p2", name: "과제요구사항 개발단계 (3~10월)", weight: 40, output: "과제분석설계서/개발결과서", keywords: ["과제", "과제개발", "분석설계", "개발", "단위테스트", "구현"] },
        { key: "p3", name: "추가 요구사항 개발단계 (5~10월)", weight: 25, output: "추가요건개발서/현장검수원", keywords: ["추가", "추가요구", "개선", "비가동", "터치", "센서", "연계", "알고리즘"] },
        { key: "p4", name: "이행/안정화 단계 (11~12월)", weight: 15, output: "보안점검조치서/인수인계서", keywords: ["이행", "안정화", "보안", "보안점검", "인수인계", "종료", "운영이관"] }
      ]
    },

    SDLC_WATERFALL: {
      code: "SDLC_WATERFALL",
      name: "표준 5단계 (분석 · 설계 · 구현 · 테스트 · 이행)",
      desc: "분석 ➔ 설계 ➔ 구현 ➔ 테스트 ➔ 이행 순차형 (예전 이름: 폭포수 표준형)",
      isRecommended: true,
      phases: [
        { key: "p1", name: "분석", weight: 15, output: "요구사항명세서", keywords: ["분석", "요구사항", "요건", "현황", "착수", "기획"] },
        { key: "p2", name: "설계", weight: 25, output: "화면/DB설계서", keywords: ["설계", "화면", "db", "인터페이스", "아키텍처", "스토리보드", "erd"] },
        { key: "p3", name: "구현", weight: 35, output: "소스코드/단위테스트", keywords: ["개발", "구현", "단위", "코딩", "제작", "엔진", "모듈"] },
        { key: "p4", name: "테스트", weight: 15, output: "통합테스트결과서", keywords: ["테스트", "통합테스트", "검증", "시험", "점검", "부하"] },
        { key: "p5", name: "이행", weight: 10, output: "이행보고서", keywords: ["이행", "전환", "오픈", "배포", "안정화", "컷오버"] }
      ]
    },
    SDLC_AGILE: {
      code: "SDLC_AGILE",
      name: "애자일/스프린트 반복형 (Agile & Sprint / 4단계)",
      desc: "스프린트계획 ➔ 개발이터레이션 ➔ 스프린트리뷰 ➔ 릴리즈 반복형 공정",
      isRecommended: true,
      phases: [
        { key: "p1", name: "스프린트계획", weight: 20, output: "스프린트백로그", keywords: ["스프린트", "백로그", "계획", "요구분석", "유저스토리"] },
        { key: "p2", name: "개발이터레이션", weight: 40, output: "증분소프트웨어", keywords: ["개발", "이터레이션", "구현", "컴포넌트", "코딩", "작업"] },
        { key: "p3", name: "스프린트리뷰", weight: 25, output: "리뷰/QA테스트결과", keywords: ["리뷰", "qa", "검증", "인수", "피드백", "테스트"] },
        { key: "p4", name: "릴리즈", weight: 15, output: "릴리즈노트", keywords: ["릴리즈", "배포", "오픈", "회고", "런칭"] }
      ]
    },
    SDLC_COTS: {
      code: "SDLC_COTS",
      legacy: true,
      name: "패키지/솔루션 도입형 (COTS Package / 4단계)",
      desc: "Fit-Gap분석 ➔ 파라미터설정 ➔ 인수테스트 ➔ 이행오픈 솔루션 최적화 공정",
      isRecommended: true,
      phases: [
        { key: "p1", name: "Fit-Gap분석", weight: 25, output: "갭분석서", keywords: ["갭", "fit", "gap", "분석", "패키지", "커스터마이징", "비교"] },
        { key: "p2", name: "파라미터설정", weight: 40, output: "환경설정정의서", keywords: ["설정", "파라미터", "구축", "커스텀", "모듈", "매핑"] },
        { key: "p3", name: "인수테스트", weight: 20, output: "인수시험결과서", keywords: ["인수", "테스트", "검증", "시험", "작업자", "시운전"] },
        { key: "p4", name: "이행오픈", weight: 15, output: "가동승인원", keywords: ["이행", "오픈", "가동", "전환", "마이그레이션", "데이터"] }
      ]
    },
    SDLC_INFRA: {
      code: "SDLC_INFRA",
      legacy: true,
      name: "클라우드/인프라 전환형 (Cloud & Infra / 4단계)",
      desc: "아키텍처진단 ➔ 클라우드구축 ➔ 모의전환검증 ➔ 본전환 인프라 특화 공정",
      isRecommended: true,
      phases: [
        { key: "p1", name: "아키텍처진단", weight: 20, output: "진단보고서", keywords: ["진단", "아키텍처", "네트워크", "망분리", "설계", "분석"] },
        { key: "p2", name: "클라우드구축", weight: 35, output: "인프라구성도", keywords: ["구축", "k8s", "컨테이너", "클러스터", "프로비저닝", "설정"] },
        { key: "p3", name: "모의전환검증", weight: 25, output: "모의훈련결과서", keywords: ["모의", "훈련", "리허설", "취약점", "모의해킹", "테스트"] },
        { key: "p4", name: "본전환", weight: 20, output: "오픈확인서", keywords: ["본전환", "컷오버", "오픈", "스위칭", "안정화", "가동"] }
      ]
    },
    COMPACT: {
      code: "COMPACT",
      name: "표준 4단계 (분석설계 · 구현 · 테스트 · 이행 및 안정화)",
      desc: "분석설계 ➔ 구현 ➔ 테스트 ➔ 이행 및 안정화 (예전 이름: SDLC 축약형)",
      phases: [
        { key: "p1", name: "분석설계", weight: 25, output: "분석설계서", keywords: ["분석", "설계", "요구사항", "요건", "현황"] },
        { key: "p2", name: "구현", weight: 40, output: "소스코드/단위테스트", keywords: ["구현", "개발", "단위", "코딩", "제작"] },
        { key: "p3", name: "테스트", weight: 20, output: "통합테스트결과서", keywords: ["통합테스트", "시험", "테스트", "검증", "점검", "시운전"] },
        { key: "p4", name: "이행 및 안정화", weight: 15, output: "이행보고서", keywords: ["이행", "안정화", "운영", "전환", "오픈", "배포"] }
      ]
    },
    DETAILED: {
      code: "DETAILED",
      legacy: true,
      name: "SDLC 상세형 (6단계)",
      desc: "요구사항정의 ➔ 분석설계 ➔ 구현 ➔ 통합테스트 ➔ 이행 ➔ 안정화",
      phases: [
        { key: "p1", name: "요구사항정의", weight: 15, output: "요구사항정의서", keywords: ["요구사항", "요건정의", "요구정의", "현황분석", "착수"] },
        { key: "p2", name: "분석설계", weight: 20, output: "분석설계서", keywords: ["분석설계", "분석", "설계", "화면설계", "db설계", "인터페이스"] },
        { key: "p3", name: "구현", weight: 35, output: "소스코드/단위테스트", keywords: ["구현", "개발", "단위", "코딩", "모듈"] },
        { key: "p4", name: "통합테스트", weight: 15, output: "통합테스트결과서", keywords: ["통합테스트", "시험", "테스트", "검증", "점검"] },
        { key: "p5", name: "이행", weight: 10, output: "이행결과보고서", keywords: ["이행", "전환", "오픈", "배포", "컷오버"] },
        { key: "p6", name: "안정화", weight: 5, output: "안정화완료보고서", keywords: ["안정화", "운영이관", "모니터링", "교육"] }
      ]
    }
  },

  // 개선과제형(REQ) 공정 단계 기준정보 프리셋 마스터
  DEFAULT_REQ_PRESETS: {
    REQ_MFG_2027: {
      code: "REQ_MFG_2027",
      name: "개선과제 표준형 (4단계)",
      desc: "요구사항정의 ➔ 과제요구사항 개발 ➔ 추가 요구사항 개발 ➔ 이행/안정화 — 요구사항 묶음을 한 바퀴씩 (상 · 하반기 이터레이션)",
      isRecommended: true,
      phases: [
        { key: "r1", name: "요구사항정의", weight: 20, output: "요구사항목록/정의서", keywords: ["요구사항", "요건", "접수", "분석", "정의", "확정"] },
        { key: "r2", name: "과제요구사항 개발", weight: 40, output: "과제개발결과서/분석설계서", keywords: ["과제", "개발", "분석설계", "구현", "단위테스트"] },
        { key: "r3", name: "추가 요구사항 개발", weight: 25, output: "추가요건소스/검수원", keywords: ["추가", "개선", "비가동", "터치", "알고리즘", "연계"] },
        { key: "r4", name: "이행/안정화", weight: 15, output: "보안조치서/인수인계서", keywords: ["이행", "보안", "점검", "인수인계", "종료", "안정화"] }
      ]
    },
    REQ_STANDARD: {
      code: "REQ_STANDARD",
      name: "일반 요구사항 개선형 (4단계)",
      desc: "과제접수/요구분석 ➔ 개선방안 상세설계 ➔ 개선개발 및 현장적용 ➔ 효과검증 및 과제완료",
      phases: [
        { key: "r1", name: "과제접수/요구분석", weight: 20, output: "요구명세서/접수증", keywords: ["접수", "타당성", "분석", "요건", "검토", "요구사항", "현황"] },
        { key: "r2", name: "개선방안 상세설계", weight: 25, output: "개선설계서/방안서", keywords: ["설계", "방안", "개선안", "상세", "화면", "db", "인터페이스", "기획"] },
        { key: "r3", name: "개선개발 및 현장적용", weight: 35, output: "개발소스/적용확인서", keywords: ["개발", "구현", "적용", "제작", "개선", "코딩", "모듈", "단위"] },
        { key: "r4", name: "효과검증 및 과제완료", weight: 20, output: "완료보고서/검증서", keywords: ["검증", "효과", "완료", "측정", "시험", "안정화", "이행", "종료"] }
      ]
    },
    REQ_VOC_FAST: {
      code: "REQ_VOC_FAST",
      name: "현장 VOC 긴급대응형 (3단계)",
      desc: "현장VOC 접수 및 원인분석 ➔ 신속 개선개발 및 현장검증 ➔ 효과측정 및 현장 표준화",
      phases: [
        { key: "r1", name: "현장VOC 접수 및 원인분석", weight: 25, output: "VOC원인분석서", keywords: ["voc", "접수", "현장", "원인", "불편", "긴급"] },
        { key: "r2", name: "신속 개선개발 및 현장검증", weight: 50, output: "개선패치/현장확인서", keywords: ["개선", "개발", "패치", "조치", "터치", "ui", "센서"] },
        { key: "r3", name: "효과측정 및 현장 표준화", weight: 25, output: "효과검증서/표준작업서", keywords: ["효과", "측정", "표준화", "안정화", "완료"] }
      ]
    },
    REQ_EQUIPMENT: {
      code: "REQ_EQUIPMENT",
      legacy: true,
      name: "설비/센서 텔레메트리 연계형 (4단계)",
      desc: "설비통신 인터페이스설계 ➔ PLC/센서 데이터수집연계 ➔ 가동률 로직구현 ➔ 라인 시운전/안정화",
      phases: [
        { key: "r1", name: "설비통신 인터페이스설계", weight: 20, output: "통신인터페이스정의서", keywords: ["설비", "통신", "인터페이스", "설계", "프로토콜"] },
        { key: "r2", name: "PLC/센서 데이터수집연계", weight: 35, output: "수집게이트웨이모듈", keywords: ["plc", "cnc", "센서", "수집", "연계", "버퍼링"] },
        { key: "r3", name: "가동률/미소정지 로직구현", weight: 30, output: "가동률산출엔진", keywords: ["가동률", "oee", "미소정지", "택트타임", "로직", "지표"] },
        { key: "r4", name: "라인 시운전 및 종합안정화", weight: 15, output: "시운전검수보고서", keywords: ["시운전", "현장", "라인", "안정화", "이관"] }
      ]
    }
  },

  // 이 프로젝트가 쓰는 SDLC 유형 (서브시스템들이 고른 유형 — 개수 제한 없음)
  getActiveSdlcList() {
    if (typeof projectConfig !== "undefined" && Array.isArray(projectConfig.customSdlcTypes) && projectConfig.customSdlcTypes.length > 0) {
      const activeCodes = Array.isArray(projectConfig.activeSdlcCodes) && projectConfig.activeSdlcCodes.length > 0
        ? projectConfig.activeSdlcCodes
        : projectConfig.customSdlcTypes.map(s => s.code);
      const filtered = projectConfig.customSdlcTypes.filter(s => activeCodes.includes(s.code));
      return filtered.length > 0 ? filtered : projectConfig.customSdlcTypes;
    }
    return this.DEFAULT_SDLC_ORDER.map(c => JSON.parse(JSON.stringify(this.DEFAULT_SDLC_PRESETS[c])));
  },

  // 특정 SDLC 코드 조회 (프로젝트 사본 → 기본 정의 → 쓰는 유형 첫째)
  getSdlcSpecByCode(sdlcCode) {
    if (!sdlcCode) return this.getActiveSdlcList()[0] || this.DEFAULT_SDLC_PRESETS.SDLC_WATERFALL;
    if (typeof projectConfig !== "undefined" && Array.isArray(projectConfig.customSdlcTypes)) {
      const target = projectConfig.customSdlcTypes.find(s => s.code === sdlcCode);
      if (target) return target;
    }
    if (this.DEFAULT_SDLC_PRESETS && this.DEFAULT_SDLC_PRESETS[sdlcCode]) {
      return this.DEFAULT_SDLC_PRESETS[sdlcCode];
    }
    const list = this.getActiveSdlcList();
    const found = list.find(s => s.code === sdlcCode);
    if (found) return found;
    return list[0] || this.DEFAULT_SDLC_PRESETS.SDLC_WATERFALL;
  },

  // 표준 산출물 · 산출물 목록의 단계(Phase) 고르기: 기본 단계 + 이 프로젝트가 쓰는 SDLC 유형 · 개선과제 유형의 단계 (한 곳)
  DELIV_PHASES: ["요구사항정의단계", "분석설계단계", "구현단계", "통합테스트단계", "시험검증단계", "이행단계", "안정화단계", "이행안정화단계", "구축단계"],
  delivPhaseOptions() {
    const out = this.DELIV_PHASES.slice(), add = n => { n = String(n || "").trim(); if (n && out.indexOf(n) === -1) out.push(n); };
    this.getActiveSdlcList().forEach(t => (t.phases || []).forEach(ph => add(ph.name)));
    ((typeof projectConfig !== "undefined" && projectConfig && projectConfig.reqSdlcPhases) || []).forEach(ph => add(ph.name));
    return out;
  },

  // 서브시스템에 매핑된 SDLC 스펙 조회
  getSubsystemSdlcSpec(sysName) {
    if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
      const meta = subsystemsMeta.find(m => m.name === sysName || m.code === sysName);
      if (meta && meta.type === "REQ") return null; // 개선타입
      if (meta && meta.sdlcCode) {
        return this.getSdlcSpecByCode(meta.sdlcCode);
      }
    }
    const list = this.getActiveSdlcList();
    return list[0] || this.DEFAULT_SDLC_PRESETS.COMPACT;
  },

  // 서브시스템의 Phase 목록 (SDLC 유형, 개선과제형은 적용한 개선과제 유형의 단계) — 계획 일정 · VOC 단계 매핑 포함
  phasesOfSystem(sysName) {
    const spec = this.getSubsystemSdlcSpec(sysName);
    if (spec) return spec.phases || [];
    return (typeof projectConfig !== "undefined" && projectConfig && projectConfig.reqSdlcPhases) || [];
  },
  // Phase 일정 — 계획 일정을 정하지 않은 Phase 는 WBS 의 그 Phase 행(2레벨) 계획 기간으로 채움
  phaseDatesOf(sysName) {
    const data = typeof wbsData !== "undefined" && Array.isArray(wbsData) ? wbsData : [];
    return this.phasesOfSystem(sysName).map(ph => {
      if (ph.pStart && ph.pEnd) return ph;
      const ts = data.filter(t => t.system === sysName && t.level === 2 && t.pStart && t.pEnd && this.matchTaskToPhase(t, ph, data));
      if (!ts.length) return ph;
      return Object.assign({}, ph, { pStart: ts.map(t => t.pStart).sort()[0], pEnd: ts.map(t => t.pEnd).sort().pop() });
    });
  },
  // VOC 접수일 → 단계 (Metrics.vocStageOf)
  vocStageFor(sysName, date) { return Metrics.vocStageOf(date, this.phaseDatesOf(sysName)); },
  // 단계가 빈 VOC 채우기 (접수 때 정한 · 사람이 고친 단계는 그대로). 채운 건수
  //  자료를 불러온 뒤 계산 단계(SyncManager.afterDataApplied)에서 불러 기준본에 포함 — 저장 안 된 변경으로 보이지 않게
  //  서브시스템마다 단계 일정은 한 번만 구함 (VOC 마다 WBS 전체를 훑지 않게 — 대형 0.3초)
  fillVocStages(list) {
    let n = 0;
    const dates = new Map();
    (list || []).forEach(v => {
      if (!v || v.stage || v.stageManual || !v.regDate) return;
      if (!dates.has(v.system)) dates.set(v.system, this.phaseDatesOf(v.system));
      const st = Metrics.vocStageOf(v.regDate, dates.get(v.system));
      if (st) { v.stage = st; n++; }
    });
    return n;
  },

  // 상위 L2 Task (번호 앞 두 자리 = L2 번호) — 단계 표 · 보고서가 Task × 단계마다 부르므로 목록 하나에 한 번 찾아 두고
  //  다음 이벤트에서 버림 (같은 계산 안에서만 재사용 — 고친 뒤에는 늘 새로)
  _l2Of(task, list) {
    let c = this._l2Cache;
    if (!c || c.list !== list || c.n !== list.length) {
      c = this._l2Cache = { list, n: list.length, map: new Map() };
      list.forEach(d => { if (d && d.level === 2) c.map.set(d.system + "|" + d.id, d); });
      if (typeof setTimeout === "function") setTimeout(() => { if (this._l2Cache === c) this._l2Cache = null; }, 0);
    }
    return c.map.get(task.system + "|" + String(task.id).split(".").slice(0, 2).join("."));
  },

  // 과업이 특정 SDLC 단계에 매칭되는지 판별
  matchTaskToPhase(task, phase, allData) {
    if (!task || !phase) return false;
    const list = allData || (typeof wbsData !== "undefined" ? wbsData : []);
    let searchText = (task.name || "").toLowerCase();
    // 단계 매핑(L2 의 phaseKey)이 있으면 그것으로만 — 이름은 자유 (phase-map.js). 없을 때만 이름 · 키워드로 추측
    const l2 = task.level === 2 ? task : (task.id && task.level > 2 ? this._l2Of(task, list) : null);
    if (l2 && l2.phaseKey) return l2.phaseKey === String(phase.key || phase.name || "") || l2.phaseKey === phase.name;

    // 부모 L2 과업명도 함께 참조하여 계층 과업 판별
    if (l2 && l2 !== task && l2.name) searchText = (l2.name + " " + searchText).toLowerCase();

    const keywords = Array.isArray(phase.keywords) && phase.keywords.length > 0
      ? phase.keywords
      : [phase.name || ""];

    return keywords.some(k => k && searchText.includes(String(k).toLowerCase().trim()));
  },

  // 단계 칸의 문제 요약 (Phase 진척 매트릭스): 지연 최하위 Task 수 · 기준선보다 가장 많이 밀린 일수
  //  varOf: 기준선 차이 계산 함수 (Baseline.varOf) — 기준선이 없으면 null
  phaseIssues(leaves, reportDateStr, varOf) {
    let delayed = 0, slip = 0;
    (leaves || []).forEach(t => {
      if (this.getTaskStatus(t, reportDateStr).code === "delayed") delayed++;
      const v = varOf ? varOf(t) : null;
      if (v && v > slip) slip = v;
    });
    return { delayed, slip };
  },

  // 서브시스템의 분야(Domain) 조회 헬퍼
  getSubsystemDomain(sysName) {
    const s = (sysName || "").trim();
    if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
      const found = subsystemsMeta.find(m => m.name === s || m.code === s);
      if (found && found.domain) return found.domain.trim();
    }
    return "미지정분야";
  },

  getDayOfWeekText(dateStr) {
    if (!dateStr) return "";
    const days = ["일", "월", "화", "수", "목", "금", "토"];
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "";
    return days[d.getDay()];
  },

  isDateOutOfRange(dateStr, startDateStr, endDateStr) {
    if (!dateStr || !startDateStr || !endDateStr) return false;
    const d = new Date(dateStr);
    const start = new Date(startDateStr);
    const end = new Date(endDateStr);
    return d < start || d > end;
  },

  isHoliday(dateStr, holidays) {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return false;
    const day = d.getDay();
    if (day === 0 || day === 6) return true;
    return (holidays || []).some(h => h.date === dateStr);
  },

  getNextWorkingDay(dateStr, holidays, maxDateStr = null) {
    if (!dateStr) return "";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;

    let guard = 0;
    while (guard < 60) {
      const iso = d.toISOString().split("T")[0];
      if (!this.isHoliday(iso, holidays)) {
        if (maxDateStr && iso > maxDateStr) break;
        return iso;
      }
      d.setDate(d.getDate() + 1);
      guard++;
    }

    const dBack = new Date(dateStr);
    guard = 0;
    while (guard < 60) {
      const iso = dBack.toISOString().split("T")[0];
      if (!this.isHoliday(iso, holidays)) return iso;
      dBack.setDate(dBack.getDate() - 1);
      guard++;
    }
    return dateStr;
  },

  // 서브시스템 코드 조회 헬퍼
  getSubsystemCode(sysName) {
    const s = (sysName || "").trim();
    if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
      const found = subsystemsMeta.find(m => m.name === s || m.code === s);
      if (found && found.code) return found.code.trim();
    }
    return s;
  },

  // WBS ID Prefix 조합 생성기 (기본 Prefix + 서브시스템 코드 연동 옵션)
  buildWbsIdPrefix(sysName) {
    if (typeof projectConfig === "undefined" || !projectConfig.idPrefixConfig) return "";
    const cfg = projectConfig.idPrefixConfig;
    const parts = [];
    const basePref = (cfg.wbsPrefix || "").trim().replace(/-+$/, "");
    if (basePref) parts.push(basePref);
    if (cfg.wbsUseSubCode) {
      const subCode = this.getSubsystemCode(sysName).replace(/-+$/, "");
      if (subCode) parts.push(subCode);
    }
    return parts.length > 0 ? parts.join("-") + "-" : "";
  },

  lastIdMap: null, // 직전 재채번에서 바뀐 ID (이전 → 신규)
  _uidSeq: 0,
  makeUid() {
    if (typeof GridPaste !== "undefined" && GridPaste.makeUid) return GridPaste.makeUid();
    this._uidSeq = (this._uidSeq + 1) % 100000;
    return "w_" + Date.now().toString(36) + "_" + this._uidSeq.toString(36) + "_" + Math.random().toString(36).slice(2, 6);
  },
  // 예전 행(아직 _uid 없음)의 키: 자료 · 서브시스템 · ID 로 정해진 값 — 여러 PC 가 따로 채워도 같은 값
  //  (Workgroup 체크아웃 3자 비교에서 서로 다른 임의 키 때문에 "둘 다 바뀜"이 생기지 않게). ID 없는 행 · 겹치면 임의 키
  stableUid(seed) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    const str = String(seed);
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
    }
    return "s_" + h1.toString(36) + h2.toString(36);
  },
  ensureUids(data) {
    if (!Array.isArray(data)) return data;
    // 이미 있는 키를 먼저 지킴 (겹치는 두 번째부터 새 키) → 그다음 키 없는 행: 비어 있으면 정해진 값, 이미 쓰였으면 임의 키
    //  (끼워 넣은 새 행이 잠깐 기존 행과 같은 ID 여도 기존 행의 키를 빼앗지 않음 — 선행 Task 연결 유지)
    const seen = new Set();
    data.forEach(it => {
      if (!it || typeof it !== "object" || !it._uid) return;
      if (seen.has(it._uid)) it._uid = this.makeUid();
      seen.add(it._uid);
    });
    data.forEach(it => {
      if (!it || typeof it !== "object" || it._uid) return;
      let u = (it.id !== undefined && it.id !== "") ? this.stableUid(`row|${it.system || ""}|${it.id}`) : this.makeUid();
      if (seen.has(u)) u = this.makeUid();
      it._uid = u; seen.add(u);
    });
    return data;
  },

  sortAndAutoNumber(data) {
    const prevIds = new Map(data.map(it => [it, it.id]));
    const getSystemPriority = (sys) => {
      const s = (sys || "").trim();
      if (s.toUpperCase() === "PMO") return "0000_PMO";
      if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
        const idx = subsystemsMeta.findIndex(m => m.name === s || m.code === s);
        if (idx >= 0) return String(idx + 1).padStart(4, "0") + "_" + s;
      }
      return "0999_" + s;
    };

    const systemOrder = [...new Set(data.map(d => (d.system || "").trim()))].sort((a, b) => {
      return getSystemPriority(a).localeCompare(getSystemPriority(b), "ko");
    });
    // 번호(맨 앞 자리)는 프로젝트 전체 서브시스템 순서로 — 담당 서브시스템만 받은 사용자도 전체 자료와 같은 번호 (WbsRef = 다른 서브시스템 요약)
    const refRows = typeof WbsRef !== "undefined" ? WbsRef.rows : [];   // 엔진만 시험할 때는 없음
    const allOrder = [...new Set(systemOrder.concat(refRows.filter(r => (parseInt(r.level, 10) || 1) === 1).map(r => (r.system || "").trim())))]
      .sort((a, b) => getSystemPriority(a).localeCompare(getSystemPriority(b), "ko"));
    const l1Index = new Map(allOrder.map((sy, i) => [sy, i + 1]));

    const sortedData = [];
    systemOrder.forEach(sys => {
      const items = data.filter(d => (d.system || "").trim() === sys);
      if (items.length > 0 && !items.some(it => (parseInt(it.level, 10) || 1) === 1)) {
        sortedData.push({
          id: "",
          level: 1,
          system: sys,
          name: `${sys} 총괄`,
          weight: 20,
          reqId: "",
          pStart: items[0].pStart || "",
          pEnd: items[items.length - 1].pEnd || "",
          aStart: "",
          aEnd: "",
          pProg: 0,
          aProg: 0,
          output: ""
        });
      }
      sortedData.push(...items);
    });

    data.length = 0;
    sortedData.forEach(item => data.push(item));

    let currentL1Index = 0;
    let currentSystem = null;
    let hasL1InSystem = false;
    let prevLvl = 1;
    const counters = [0, 0, 0, 0, 0];

    for (let i = 0; i < data.length; i++) {
      const item = data[i];
      const sys = (item.system || "").trim();

      if (sys !== currentSystem) {
        currentSystem = sys;
        currentL1Index = l1Index.get(sys) || currentL1Index + 1;
        hasL1InSystem = false;
        counters[0] = currentL1Index;
        for (let j = 1; j < 5; j++) counters[j] = 0;
      }

      let lvl = Math.min(5, Math.max(1, parseInt(item.level, 10) || 1));
      if (!hasL1InSystem) {
        lvl = 1;
        hasL1InSystem = true;
        prevLvl = 1;
      } else if (lvl === 1) {
        lvl = 2;
      }
      // 레벨 건너뜀 보정 (예: L2 바로 아래 L4 → L3) — ID 에 존재하지 않는 중간 번호가 생기지 않도록
      if (lvl > prevLvl + 1) lvl = prevLvl + 1;
      prevLvl = lvl;
      item.level = lvl;

      const prefixStr = this.buildWbsIdPrefix(sys);

      if (lvl === 1) {
        item.id = `${prefixStr}${currentL1Index}`;
      } else {
        for (let j = 1; j < lvl - 1; j++) {
          if (counters[j] === 0) counters[j] = 1;
        }
        counters[lvl - 1]++;
        for (let j = lvl; j < 5; j++) counters[j] = 0;
        const parts = [currentL1Index];
        for (let j = 1; j < lvl; j++) {
          parts.push(counters[j]);
        }
        item.id = `${prefixStr}${parts.join(".")}`;
      }
    }

    this.markLeafNodes(data);
    const idMap = new Map();
    data.forEach(it => {
      const old = prevIds.get(it);
      if (old && old !== it.id) idMap.set(old, it.id);
    });
    this.lastIdMap = idMap.size ? idMap : null;
    // 모든 WBS 행에 불변 _uid 부여 + 선행 Task(_uid 기반 predUids) 및 요구사항(reqUid) 자동 현행화
    this.ensureUids(data);
    const byOld = new Map();
    const byUid = new Map();
    prevIds.forEach((old, it) => { if (old) byOld.set(String(old), it); });
    data.forEach(it => { if (it && it._uid) byUid.set(it._uid, it); });

    // 요구사항 _uid 연동 현행화 (REQ ID 변경 시 WBS reqId 자동 추적)
    const reqByUid = new Map();
    const reqById = new Map();
    if (typeof reqMasterData !== "undefined" && Array.isArray(reqMasterData)) {
      reqMasterData.forEach(r => {
        if (!r) return;
        if (r._uid) reqByUid.set(r._uid, r);
        if (r.id) reqById.set(String(r.id), r);
      });
    }

    data.forEach(it => {
      if (!it) return;
      // 1) 요구사항 ID 현행화
      if (it.reqUid && reqByUid.has(it.reqUid)) {
        it.reqId = reqByUid.get(it.reqUid).id;
      } else if (it.reqId && reqById.has(String(it.reqId))) {
        const hit = reqById.get(String(it.reqId));
        if (hit && hit._uid) it.reqUid = hit._uid;
      }
      // 2) 선행 Task: predUids 우선 해석 → 없으면 기존 pred(이전 ID)로 보완 후 predUids 저장
      //  관계 종류 · 여유일(SS+3 등)은 번호가 바뀌어도 그대로 붙여 둠
      const rel = new Map();
      this.preds(it).forEach(p => { const t = byOld.get(p.id) || byUid.get(p.id); rel.set(t && t._uid ? t._uid : p.id, p); });
      const withRel = (target, key) => { const p = rel.get(key); return this.predText(Object.assign({}, p || { type: "FS", lag: 0 }, { id: String(target.id) })); };
      if (Array.isArray(it.predUids) && it.predUids.length) {
        const aliveUids = [];
        const resolvedIds = [];
        it.predUids.forEach(uid => {
          const target = byUid.get(uid);
          if (target && target !== it && target.id && !aliveUids.includes(uid)) {
            aliveUids.push(uid);
            resolvedIds.push(withRel(target, uid));
          }
        });
        it.predUids = aliveUids;
        it.pred = resolvedIds.join(", ");
      } else if (it.pred) {
        const nextUids = [];
        const ids = this.preds(it).map(p => {
          const target = byOld.get(p.id);
          if (target && target !== it) {
            if (target._uid && !nextUids.includes(target._uid)) nextUids.push(target._uid);
            return withRel(target, target._uid || p.id);
          }
          return this.predText(p);
        }).filter(p => p && this.parsePred(p).id !== String(it.id));
        if (nextUids.length) it.predUids = nextUids;
        it.pred = ids.join(", ");
      }
    });
    // 외부 의존의 관련 Task 도 같은 규칙으로 따라감
    if (typeof dependencyData !== "undefined" && Array.isArray(dependencyData)) Metrics.depRelink(dependencyData, byOld, byUid);
  },

  // ---- 선행 Task (경고만 — 일정을 밀거나 크리티컬 패스를 계산하지 않음) ----
  PRED_MAX: 3,
  // 관계 종류 (MS Project 와 같은 표기): FS 앞이 끝난 뒤 시작(기본) · SS 앞이 시작한 뒤 시작 · FF 앞이 끝난 뒤 끝남
  //  여유일(lag): "1.2SS+3" = 1.2 가 시작하고 3일 뒤부터, "1.2FS-2" = 1.2 끝나기 2일 전부터 (계획 겹침)
  PRED_TYPES: ["FS", "SS", "FF"],
  PRED_TYPE_LABEL: { FS: "끝-시작", SS: "시작-시작", FF: "끝-끝" },
  // "1.2SS+3" → { id: "1.2", type: "SS", lag: 3 } — 종류를 쓰지 않으면 FS · 여유 0
  parsePred(x) {
    const s = String(x || "").trim(), m = /^(.*?)(FS|SS|FF)([+-]\d+)?$/i.exec(s);
    return m && m[1] ? { id: m[1], type: m[2].toUpperCase(), lag: parseInt(m[3] || "0", 10) } : { id: s, type: "FS", lag: 0 };
  },
  predText(p) { return p.id + (p.type !== "FS" || p.lag ? p.type + (p.lag ? (p.lag > 0 ? "+" : "") + p.lag : "") : ""); },
  // "1.2.3, 2.1SS+2" → [{id, type, lag}] (같은 ID 는 하나, 최대 3개)
  preds(task) {
    const out = [];
    String((task && task.pred) || "").split(/[,;\s]+/).map(x => x.trim()).filter(Boolean).forEach(x => { const p = this.parsePred(x); if (!out.some(o => o.id === p.id)) out.push(p); });
    return out.slice(0, this.PRED_MAX);
  },
  predIds(task) { return this.preds(task).map(p => p.id); },
  // ID → Task (보는 범위가 담당 서브시스템뿐인 사용자는 서버가 보낸 다른 서브시스템 요약 행 WbsRef 도 — 선행 · 외부 의존 계산용)
  idMap(data) {
    const m = new Map((data || []).map(t => [String(t.id), t]));
    (typeof WbsRef !== "undefined" ? WbsRef.rows : []).forEach(r => { if (!m.has(String(r.id))) m.set(String(r.id), r); });
    return m;
  },
  // 선행 Task 마다 경고 이유 (관계 종류 · 여유일에 맞춰): delayed = 선행이 지연,
  //   overlap = 계획이 관계를 어김 (FS: 이 Task 시작 ≤ 선행 종료 + 여유, SS: 시작 < 선행 시작 + 여유, FF: 종료 < 선행 종료 + 여유)
  //     — Task 에 「의도한 겹침」(predOk)을 켜면 보지 않음 (일정 단축을 위해 일부러 겹친 것)
  //   started = 이 Task 를 실제 시작했는데 선행이 아직 (FS: 미완료, SS: 미착수, FF: 보지 않음). 이 Task 가 끝났으면(실적 100) 경고 없음
  //   byId: ID → Task (없으면 data 로 만듦), missing = 자료에 없는 ID
  predCheck(task, data, reportDateStr, byId) {
    const map = byId || this.idMap(data);
    const done = (parseFloat(task && task.aProg) || 0) >= 100;
    const list = this.preds(task).map(rel => {
      const id = rel.id, p = map.get(id);
      if (!p || p === task) return { id, type: rel.type, lag: rel.lag, missing: true, reasons: [] };
      const reasons = [];
      if (!done) {
        const pDone = (parseFloat(p.aProg) || 0) >= 100;
        const pStarted = (parseFloat(p.aProg) || 0) > 0 || !!(p.aStart && (!reportDateStr || p.aStart <= reportDateStr));
        if (!pDone && this.getTaskStatus(p, reportDateStr).code === "delayed") reasons.push("delayed");
        if (!task.predOk) {
          const lagged = d => (d ? this.addDays(d, rel.lag) : "");
          const over = rel.type === "SS" ? p.pStart && task.pStart && task.pStart < lagged(p.pStart)
            : rel.type === "FF" ? p.pEnd && task.pEnd && task.pEnd < lagged(p.pEnd)
            : p.pEnd && task.pStart && task.pStart <= lagged(p.pEnd);
          if (over) reasons.push("overlap");
        }
        const tStarted = task.aStart && (!reportDateStr || task.aStart <= reportDateStr);
        if (tStarted && (rel.type === "FS" ? !pDone : rel.type === "SS" ? !pStarted : false)) reasons.push("started");
      }
      return { id, type: rel.type, lag: rel.lag, task: p, reasons };
    });
    return { list, warn: list.some(x => x.reasons.length > 0) };
  },
  // task 의 선행으로 candId 를 넣으면 돌고 도는 연결(A→B→A, A→B→C→A)이 생기는지 — candId 에서 선행을 따라가다 task 를 만나면 순환
  predCycle(data, task, candId) {
    const map = new Map((data || []).map(t => [String(t.id), t]));
    const seen = new Set(), stack = [String(candId)];
    while (stack.length) {
      const id = stack.pop();
      if (id === String(task.id)) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      const t = map.get(id);
      if (t) this.predIds(t).forEach(p => stack.push(p));
    }
    return false;
  },
  // 경고가 있는 Task → predCheck 결과
  predWarnings(data, reportDateStr) {
    const byId = this.idMap(data);
    const out = new Map();
    (data || []).forEach(t => {
      if (!t || !t.pred) return;
      const r = this.predCheck(t, data, reportDateStr, byId);
      if (r.warn) out.set(t, r);
    });
    return out;
  },
  PRED_REASON: { delayed: "선행 지연", overlap: "일정 겹침", started: "선행 미완료 상태에서 시작" },

  // 선행 Task 현황 (현황 · 주간보고): 끝나지 않은 Task 마다 끝나지 않은 선행 하나씩 한 줄.
  //  사유(앞이 먼저) delayed = 선행 지연 · notStarted = 선행 계획 시작이 지났는데 미착수 · chain = 선행이 외부 의존(경고)에 걸림
  //  · started = 이 Task 는 시작했는데 선행 미완료 · soon = aheadDays 안에 시작하는데 선행 미완료. 어느 것도 아니면 싣지 않음
  //  opts.chainIds = 경고 중인 외부 의존에 걸린 Task ID (Set), startLeft = 기준일 → 이 Task 계획 시작 (음수 = 지남)
  PRED_STATUS_REASON: { delayed: "선행 지연", notStarted: "선행 미착수", chain: "선행이 외부 의존에 걸림", started: "선행 미완료 상태에서 시작", soon: "곧 시작 · 선행 미완료" },
  predStatus(data, ref, opts) {
    const o = opts || {}, ahead = Number.isFinite(o.aheadDays) ? o.aheadDays : 14, chain = o.chainIds || new Set();
    const byId = this.idMap(data);
    const diff = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
    const done = t => (parseFloat(t.aProg) || 0) >= 100;
    const started = t => (parseFloat(t.aProg) || 0) > 0 || !!(t.aStart && (!ref || t.aStart <= ref));
    const rank = { delayed: 0, notStarted: 1, chain: 2, started: 3, soon: 4 };
    const rows = [];
    (data || []).forEach(t => {
      if (!t || !t.pred || done(t)) return;
      const left = t.pStart && ref ? diff(ref, t.pStart) : null, tStarted = started(t);
      this.preds(t).forEach(rel => {
        const p = byId.get(rel.id);
        if (!p || p === t || done(p)) return;
        // SS: 선행이 시작했으면 걸릴 것 없음 / FF: 끝나는 때만 묶이므로 선행 지연 · 외부 의존만
        if (rel.type === "SS" && started(p) && this.getTaskStatus(p, ref).code !== "delayed") return;
        let reason = "";
        if (this.getTaskStatus(p, ref).code === "delayed") reason = "delayed";
        else if (rel.type !== "FF" && p.pStart && ref && p.pStart <= ref && !started(p)) reason = "notStarted";
        else if (chain.has(String(p.id))) reason = "chain";
        else if (rel.type !== "FF" && tStarted) reason = "started";
        else if (rel.type !== "FF" && left !== null && left <= ahead) reason = "soon";
        if (reason) rows.push({ task: t, pred: p, reason, startLeft: left, taskStarted: tStarted });
      });
    });
    rows.sort((a, b) => rank[a.reason] - rank[b.reason] || (a.startLeft === null ? 1e6 : a.startLeft) - (b.startLeft === null ? 1e6 : b.startLeft) || String(a.task.id).localeCompare(String(b.task.id), undefined, { numeric: true }));
    const s = { rows: rows.length, tasks: new Set(rows.map(r => r.task)).size, delayed: 0, notStarted: 0, chain: 0, started: 0, soon: 0 };
    rows.forEach(r => { s[r.reason]++; });
    return { rows, stats: s };
  },

  // 하위 행 묶음: WBS ID "1.2" 의 하위 = ID 가 "1.2." 로 시작하는 행 (자료 순서 그대로).
  //  행마다 전체를 훑으면 1,000줄에서 계산 한 번에 백만 번 비교 — 한 번 훑어 묶어 두고 꺼내 씀
  descendants(data) {
    const map = new Map();
    data.forEach(d => {
      const id = String(d.id);
      for (let k = id.indexOf("."); k !== -1; k = id.indexOf(".", k + 1)) {
        const pre = id.slice(0, k);
        let a = map.get(pre);
        if (!a) map.set(pre, a = []);
        a.push(d);
      }
    });
    return map;
  },

  markLeafNodes(data, desc) {
    const idx = desc || this.descendants(data);
    data.forEach(item => { item.isLeaf = !idx.has(String(item.id)); });
  },

  // 영업일 수 계산: [startStr, endStr) 구간의 평일(주말·공휴일 제외) 일수
  countBusinessDays(startStr, endStr, holidaySet) {
    const start = new Date(startStr + "T00:00:00");
    const end = new Date(endStr + "T00:00:00");
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return 0;
    let n = 0;
    const d = new Date(start);
    while (d < end) {
      const day = d.getDay();
      if (day !== 0 && day !== 6) {
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        if (!holidaySet.has(iso)) n++;
      }
      d.setDate(d.getDate() + 1);
    }
    return n;
  },

  // 계획 진척률 계산
  //  - basis "CALENDAR": 주말·공휴일 포함 달력 일수 기준 (기본)
  //  - basis "BUSINESS": 주말·공휴일 제외 영업일 기준 ([기준정보 > 휴일정보]에서 선택 후 [적용])
  calculatePlanProgress(data, reportDateStr, opts) {
    const cfg = typeof projectConfig !== "undefined" ? projectConfig : {};
    const basis = (opts && opts.basis) || cfg.progressBasis || "CALENDAR";
    const holidaySet = new Set(((opts && opts.holidays) || cfg.holidays || []).map(h => h.date));
    const repDate = new Date(reportDateStr);
    data.forEach(task => {
      if (!task.isLeaf) return;
      if (!task.pStart || !task.pEnd) {
        task.pProg = 0;
        return;
      }
      const start = new Date(task.pStart);
      const end = new Date(task.pEnd);
      if (repDate < start) {
        task.pProg = 0;
      } else if (repDate >= end) {
        task.pProg = 100;
      } else if (basis === "BUSINESS") {
        const total = this.countBusinessDays(task.pStart, task.pEnd, holidaySet);
        const elapsed = this.countBusinessDays(task.pStart, reportDateStr, holidaySet);
        task.pProg = total <= 0 ? 0 : Math.min(100, Math.round((elapsed / total) * 100));
      } else {
        const total = Math.max(1, (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        const elapsed = Math.max(0, (repDate.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        task.pProg = Math.min(100, Math.round((elapsed / total) * 100));
      }
    });
  },

  // ---- 가중치 산정 방식 (소요일수 × 가중치 점수 + 서브시스템/단계 비중 → 보정가중치 0.00%) ----
  weightMode() {
    const cfg = typeof projectConfig !== "undefined" && projectConfig ? projectConfig : {};
    return cfg.wbsWeightMode === "MANUAL" ? "MANUAL" : "AUTO_SCORE";
  },
  taskDays(task, basis, holidaySet) {
    if (!task || !task.pStart || !task.pEnd) return 1;
    const cfg = typeof projectConfig !== "undefined" && projectConfig ? projectConfig : {};
    const b = basis || cfg.progressBasis || "CALENDAR";
    if (b === "BUSINESS") {
      const hSet = holidaySet || new Set((cfg.holidays || []).map(h => h.date));
      return Math.max(1, this.countBusinessDays(task.pStart, task.pEnd, hSet));
    }
    const s = new Date(task.pStart), e = new Date(task.pEnd);
    if (isNaN(s.getTime()) || isNaN(e.getTime())) return 1;
    return Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000) + 1);
  },
  // 최하위 Task 숫자 가중치 점수 (미입력 시 기본 1, 0은 제외)
  scoreOf(t) {
    if (!t) return 1;
    if (t.weightScore !== undefined && t.weightScore !== null && t.weightScore !== "") {
      const v = parseFloat(t.weightScore);
      return isNaN(v) ? 1 : Math.max(0, v);
    }
    return 1;
  },
  manualWOf(t) {
    const v = parseFloat(t && t.weight);
    return isNaN(v) ? 1 : Math.max(0, v);
  },
  // 과업 실효 가중치:
  //  - MANUAL 모드 또는 L1·L2(서브시스템/단계): manualWOf(t)
  //  - AUTO_SCORE 모드의 L3~L5: rollup에서 산출된 _effRawW (= 소요일수 × 가중치 점수, 상위 요약행은 하위 합)
  wOf(t) {
    if (!t) return 1;
    if (this.weightMode() === "MANUAL" || (parseInt(t.level, 10) || 1) <= 2) {
      return this.manualWOf(t);
    }
    if (typeof t._effRawW === "number" && !isNaN(t._effRawW)) return Math.max(0, t._effRawW);
    return Math.max(0, this.taskDays(t) * this.scoreOf(t));
  },

  // 형제 묶음의 가중치. 자동 모드에서 L1 · L2 는 입력한 가중치인데, 묶음이 모두 0(빈 칸을 0 으로 올린 엑셀 ·
  // 템플릿)이면 상위 진척이 늘 0 이 되므로 그 묶음만 계획 기간(일수) 비율로 셈 — 일부만 0 이면 0 은 "제외" 그대로
  childWeights(children) {
    const ws = children.map(c => this.wOf(c));
    if (this.weightMode() !== "MANUAL" && ws.length && ws.every(w => w === 0) && children.every(c => (parseInt(c.level, 10) || 1) <= 2)) {
      return children.map(c => Math.max(1, c._effDays || this.taskDays(c)));
    }
    return ws;
  },

  // 단계(L1 · L2) 가중치 점검 — 자동 모드에서도 서브시스템 · 단계 몫은 L1 · L2 행의 가중치 칸(형제끼리 비율)으로 정해짐
  //  돌려줌: Map(행 → [{ k, n, m }]) — zero: 0 이라 빠짐(다른 단계가 몫을 가져감) · allZero: 모두 0(기간 비율)
  //  · big: 다른 단계 가운데값의 n 배 넘음 · count: 단계 n 개인데 유형 단계는 m 개 (L1 행에)
  //  phasesOf(서브시스템) 를 주면 단계 수도 봄
  phaseWeightIssues(data, phasesOf) {
    const lv = t => parseInt(t && t.level, 10) || 1;
    const num = t => { const v = parseFloat(t.weight); return isNaN(v) ? 1 : Math.max(0, v); };
    const groups = [];
    let sysG = null, l2G = null, sys = null;
    (data || []).forEach(t => {
      if (!t) return;
      const s = String(t.system || "").trim();
      if (s !== sys) { sys = s; sysG = { sys: s, rows: [] }; groups.push(sysG); l2G = null; }
      if (lv(t) === 1) { sysG.rows.push(t); l2G = { sys: s, rows: [], parent: t }; groups.push(l2G); }
      else if (lv(t) === 2 && l2G) l2G.rows.push(t);
    });
    const out = new Map(), add = (t, x) => { if (!out.has(t)) out.set(t, []); out.get(t).push(x); };
    groups.forEach(g => {
      const ws = g.rows.map(num), pos = ws.filter(w => w > 0);
      if (g.rows.length >= 2) {
        if (!pos.length) g.rows.forEach(t => add(t, { k: "allZero" }));
        else g.rows.forEach((t, i) => { if (ws[i] === 0) add(t, { k: "zero" }); });
        if (pos.length >= 3) {
          const sorted = pos.slice().sort((a, b) => a - b), med = sorted[Math.floor((sorted.length - 1) / 2)];
          g.rows.forEach((t, i) => { if (med > 0 && ws[i] > med * 3) add(t, { k: "big", n: Math.round(ws[i] / med) }); });
        }
      }
      if (g.parent && phasesOf) {
        const m = (phasesOf(g.sys) || []).length;
        if (m && g.rows.length && g.rows.length !== m) add(g.parent, { k: "count", n: g.rows.length, m });
      }
    });
    return out;
  },
  // 단계 행들의 가중치를 유형(SDLC · 개선과제)의 단계 가중치로: 이름이 같은 단계 먼저, 다음 키워드가 맞는 단계 (한 단계는 한 번만)
  //  못 찾은 단계 · 0 인 단계는 찾은 단계의 평균 (하나도 못 찾으면 1)
  phaseWeightsFromType(rows, phases) {
    const used = new Set(), found = rows.map(() => null), nm = x => String((x && x.name) || "").trim();
    // 단계 매핑이 먼저, 없는 줄만 이름 · 키워드
    rows.forEach((t, i) => { const p = t && t.phaseKey ? (phases || []).find(ph => !used.has(ph) && (String(ph.key || ph.name) === t.phaseKey || ph.name === t.phaseKey)) : null; if (p) { used.add(p); found[i] = p; } });
    rows.forEach((t, i) => { if (found[i] || (t && t.phaseKey)) return; const p = (phases || []).find(ph => !used.has(ph) && nm(ph) === nm(t)); if (p) { used.add(p); found[i] = p; } });
    rows.forEach((t, i) => {
      if (found[i] || (t && t.phaseKey)) return;
      const p = (phases || []).find(ph => !used.has(ph) && this.matchTaskToPhase({ name: t.name, level: 2 }, ph, []));
      if (p) { used.add(p); found[i] = p; }
    });
    const ws = found.map(p => p ? Math.max(0, parseFloat(p.weight) || 0) : 0), known = ws.filter(w => w > 0);
    const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
    return ws.map(w => w > 0 ? w : avg);
  },

  rollup(data) {
    const desc = this.descendants(data);
    const under = item => desc.get(String(item.id)) || [];
    this.markLeafNodes(data, desc);
    const cfg = typeof projectConfig !== "undefined" && projectConfig ? projectConfig : {};
    const basis = cfg.progressBasis || "CALENDAR";
    const holidaySet = new Set((cfg.holidays || []).map(h => h.date));
    const isAuto = this.weightMode() !== "MANUAL";

    // 1) 최하위(Leaf) 소요일수 · 점수 · 원점수(소요일수 × 점수) 선계산
    data.forEach(item => {
      const lvl = parseInt(item.level, 10) || 1;
      item._effDays = this.taskDays(item, basis, holidaySet);
      if (item.isLeaf) {
        const sc = isAuto ? this.scoreOf(item) : this.manualWOf(item);
        item._sumWeight = Math.round(sc * 100) / 100;
        item._effRawW = isAuto ? (lvl <= 2 ? this.manualWOf(item) : Math.round(item._effDays * sc * 100) / 100) : this.manualWOf(item);
      } else {
        item._sumWeight = 0;
        item._effRawW = isAuto && lvl <= 2 ? this.manualWOf(item) : 0;
      }
    });

    // 2) 하위 → 상위 롤업 (일정 · 소요일수 · 가중치 점수 합계 · 실효 원점수 · 계획/실적 진척률)
    for (let lvl = 5; lvl >= 1; lvl--) {
      for (let i = 0; i < data.length; i++) {
        const item = data[i];
        if (item.level === lvl && !item.isLeaf) {
          let children = under(item).filter(d => d.level === lvl + 1);
          if (children.length === 0) {
            children = under(item).filter(d => d.isLeaf);
          }
          if (children.length > 0) {
            const pStarts = children.map(c => c.pStart).filter(Boolean).sort();
            const pEnds = children.map(c => c.pEnd).filter(Boolean).sort();
            const aStarts = children.map(c => c.aStart).filter(Boolean).sort();
            const aEnds = children.map(c => c.aEnd).filter(Boolean).sort();

            if (pStarts.length > 0) item.pStart = pStarts[0];
            if (pEnds.length > 0) item.pEnd = pEnds[pEnds.length - 1];
            if (aStarts.length > 0) item.aStart = aStarts[0];
            const allCompleted = children.every(c => c.aProg >= 100 && c.aEnd);
            if (allCompleted && aEnds.length > 0) item.aEnd = aEnds[aEnds.length - 1];
            else item.aEnd = "";

            item._effDays = this.taskDays(item, basis, holidaySet);
            item._sumWeight = Math.round(children.reduce((a, c) => a + (parseFloat(c._sumWeight) || 0), 0) * 100) / 100;

            const ws = this.childWeights(children);
            const totalW = ws.reduce((a, b) => a + b, 0);
            if (isAuto && lvl >= 3) {
              item._effRawW = Math.round(totalW * 100) / 100;
            }
            const wf = (idx) => totalW > 0 ? ws[idx] / totalW : (isAuto ? 0 : 1 / children.length);
            item.pProg = Math.round(children.reduce((acc, c, idx) => acc + (parseFloat(c.pProg) || 0) * wf(idx), 0));
            item.aProg = Math.round(children.reduce((acc, c, idx) => acc + (parseFloat(c.aProg) || 0) * wf(idx), 0));
          }
        }
      }
    }

    // 3) 상위 → 하위 프로젝트 전체 기준 보정가중치(_adjPct, 소수점 2자리, 전체 프로젝트 합 = 100.00%)
    const roots = data.filter(d => (parseInt(d.level, 10) || 1) === 1);
    // 담당 서브시스템만 받은 사용자: 다른 서브시스템 요약(WbsRef)도 넣어 전체 합 100% 기준을 전체 자료와 같게
    const refRoots = typeof WbsRef !== "undefined" && typeof wbsData !== "undefined" && data === wbsData ? WbsRef.rows.filter(t => (parseInt(t.level, 10) || 1) === 1) : [];
    const rShares = this.rootShares(roots.concat(refRoots));
    data.forEach(item => { item._adjPct = 0; });
    roots.forEach(r => { r._adjPct = (rShares.get(r) || 0) * 100; });

    for (let lvl = 1; lvl <= 4; lvl++) {
      data.forEach(parent => {
        if ((parseInt(parent.level, 10) || 1) !== lvl || parent.isLeaf) return;
        let kids = under(parent).filter(d => (parseInt(d.level, 10) || 1) === lvl + 1);
        if (!kids.length) kids = under(parent).filter(d => d.isLeaf);
        if (!kids.length) return;
        const kws = this.childWeights(kids);
        const kTot = kws.reduce((a, b) => a + b, 0);
        const pPct = parent._adjPct || 0;
        kids.forEach((c, idx) => {
          c._adjPct = kTot > 0 ? pPct * (kws[idx] / kTot) : (isAuto ? 0 : pPct / kids.length);
        });
      });
    }
    data.forEach(item => {
      item._adjPct = Math.round((item._adjPct || 0) * 100) / 100;
    });

    if (typeof projectConfig !== "undefined" && projectConfig.reportDate) this.applyStatus(data, projectConfig.reportDate);
    if (typeof projectConfig !== "undefined" && projectConfig) Baseline.annotate(data, projectConfig, desc);
    return data;
  },

  // 기준정보의 서브시스템 가중치 (없으면 0)
  sysWeight(sys) {
    const m = (typeof subsystemsMeta !== "undefined" ? subsystemsMeta : []).find(s => s.name === sys || s.code === sys);
    const v = parseFloat(m && m.weight);
    return isNaN(v) ? 0 : Math.max(0, v);
  },
  // L1 행마다 전체 안의 비중 (합 1) = 서브시스템 가중치 비율 × 그 서브시스템 안의 L1 가중치 비율
  // 프로젝트 전체 공정률 (서브시스템 최상위 행 + 서버가 보낸 다른 서브시스템 요약 WbsRef) — 담당 서브시스템만 보는 사용자의 「전체」 한 줄
  //  서버가 다른 서브시스템의 숫자(_refLite — 일정 · 실적 · 가중치, 이름 없음)를 보냈으면 기준일로 다시 계산 (저장된 계획%는 그 서브시스템을 마지막 저장한 때 값)
  projectTotals() {
    const mine = typeof wbsData !== "undefined" ? wbsData : [], refAll = typeof WbsRef !== "undefined" ? WbsRef.rows : [];
    if (refAll.some(t => t && t._refLite)) {
      const shadow = mine.concat(refAll).filter(Boolean).map(t => ({ id: t.id, level: t.level, system: t.system, pStart: t.pStart, pEnd: t.pEnd, aProg: t.aProg, weight: t.weight, weightScore: t.weightScore }));
      this.markLeafNodes(shadow);
      this.calculatePlanProgress(shadow, (typeof projectConfig !== "undefined" && projectConfig.reportDate) || "");
      this.rollup(shadow);
      let p = 0, a = 0;
      this.rootShares(shadow.filter(t => (parseInt(t.level, 10) || 1) === 1)).forEach((s, t) => { p += (parseFloat(t.pProg) || 0) * s; a += (parseFloat(t.aProg) || 0) * s; });
      return { plan: Math.round(p * 10) / 10, actual: Math.round(a * 10) / 10 };
    }
    const own = mine.filter(t => t && (parseInt(t.level, 10) || 1) === 1);
    const refs = refAll.filter(t => (parseInt(t.level, 10) || 1) === 1);
    const shares = this.rootShares(own.concat(refs));
    let p = 0, a = 0;
    shares.forEach((s, t) => { p += (parseFloat(t.pProg) || 0) * s; a += (parseFloat(t.aProg) || 0) * s; });
    return { plan: Math.round(p * 10) / 10, actual: Math.round(a * 10) / 10 };
  },
  rootShares(roots) {
    const bySys = new Map();
    (roots || []).forEach(r => { const k = String(r.system || "").trim(); if (!bySys.has(k)) bySys.set(k, []); bySys.get(k).push(r); });
    const keys = [...bySys.keys()];
    let sw = keys.map(k => this.sysWeight(k));
    let st = sw.reduce((a, b) => a + b, 0);
    if (st <= 0) { sw = keys.map(() => 1); st = keys.length || 1; }
    const out = new Map();
    keys.forEach((k, i) => {
      const rs = bySys.get(k), rw = rs.map(r => this.wOf(r)), rt = rw.reduce((a, b) => a + b, 0);
      rs.forEach((r, j) => out.set(r, (sw[i] / st) * (rt > 0 ? rw[j] / rt : 1 / rs.length)));
    });
    return out;
  },
  weightedProgress(roots) {
    let p = 0, a = 0;
    this.rootShares(roots).forEach((f, r) => { p += (parseFloat(r.pProg) || 0) * f; a += (parseFloat(r.aProg) || 0) * f; });
    return { plan: Math.round(p), actual: Math.round(a) };
  },

  // 판정 기준값 ([기준정보 > 휴일 · 진척 기준 > 판정 기준])
  DELAY_GAP_DEFAULT: 5,
  DUE_DAYS_DEFAULT: 7,
  delayGap() { const v = parseFloat(typeof projectConfig !== "undefined" && projectConfig ? projectConfig.delayGap : NaN); return isNaN(v) || v < 0 ? this.DELAY_GAP_DEFAULT : v; },
  dueDays() { const v = parseInt(typeof projectConfig !== "undefined" && projectConfig ? projectConfig.dueDays : NaN, 10); return isNaN(v) || v < 1 ? this.DUE_DAYS_DEFAULT : v; },

  // 과업 상태 판정
  //  - 완료  : 실적 100%
  //  - 지연  : 계획 진척률보다 실적이 지연 기준(기본 5%p) 이상 적거나, 계획종료일이 기준일보다 앞인데 미완료
  //  - 진행: 실적이 있거나 실적시작일이 기준일 이전
  //  - 대기: 그 외
  getTaskStatus(task, reportDateStr) {
    const aProg = parseFloat(task.aProg) || 0;
    const pProg = parseFloat(task.pProg) || 0;
    if (aProg >= 100) return { code: "completed", label: "완료", cssClass: "tag-completed" };
    if (pProg - aProg >= this.delayGap() || (task.pEnd && reportDateStr && task.pEnd < reportDateStr)) return { code: "delayed", label: "지연", cssClass: "tag-delayed" };
    if (aProg > 0 || (task.aStart && task.aStart <= reportDateStr)) return { code: "progress", label: "진행", cssClass: "tag-progress" };
    return { code: "ready", label: "진행전", cssClass: "tag-ready" };
  },

  // 판정한 상태를 데이터(task.status)에 저장 — 엑셀/DB/주간보고에서 동일 상태 사용
  applyStatus(data, reportDateStr) {
    (data || []).forEach(t => { t.status = this.getTaskStatus(t, reportDateStr).label; });
  },

  // 기준일이 속한 주차(주 시작 요일 기준)의 시작·종료일
  getWeekRange(dateStr, weekStartDayArg) {
    const d = new Date(dateStr + "T00:00:00");
    const wsd = parseInt(weekStartDayArg, 10);
    const target = isNaN(wsd) ? 1 : wsd;
    const start = new Date(d);
    while (start.getDay() !== target) start.setDate(start.getDate() - 1);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    return { start: iso(start), end: iso(end) };
  },

  // 프로젝트 주차(Weeks) 목록 생성 헬퍼
  getProjectWeeks(projectStartDate, projectEndDate, weekStartDayArg) {
    const sDate = new Date(projectStartDate || "2027-01-01");
    const eDate = new Date(projectEndDate || "2027-12-31");
    const weekStartDay = parseInt(weekStartDayArg !== undefined ? weekStartDayArg : 5, 10);
    const targetStartDay = isNaN(weekStartDay) ? 5 : weekStartDay;

    const firstWeekStart = new Date(sDate);
    while (firstWeekStart.getDay() !== targetStartDay) {
      firstWeekStart.setDate(firstWeekStart.getDate() - 1);
    }

    const weeks = [];
    const cur = new Date(firstWeekStart);
    let wIdx = 1;
    while ((cur <= eDate || weeks.length < 4) && wIdx <= 280) {
      const curEnd = new Date(cur);
      curEnd.setDate(curEnd.getDate() + 6);
      const isoStart = cur.toISOString().split("T")[0];
      const isoEnd = curEnd.toISOString().split("T")[0];
      weeks.push({
        weekNum: wIdx,
        // [Workgroup] 주차 표시는 기준정보의 주차 표시 방식(WeekFmt)을 따름 — weekNum 은 프로젝트 순번 그대로 (주간보고 ID)
        label: typeof WeekFmt !== "undefined" ? WeekFmt.label(isoStart) : `${wIdx}주차`,
        fullLabel: `${typeof WeekFmt !== "undefined" ? WeekFmt.label(isoStart) : cur.getFullYear() + "년 " + wIdx + "주차"} (${isoStart} ~ ${isoEnd})`,
        startDate: isoStart,
        endDate: isoEnd,
        year: cur.getFullYear()
      });
      cur.setDate(cur.getDate() + 7);
      wIdx++;
    }
    return weeks;
  },

  addDays(dateStr, days) {
    const d = new Date(dateStr);
    d.setDate(d.getDate() + days);
    return d.toISOString().split("T")[0];
  },
};

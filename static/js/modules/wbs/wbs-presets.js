// =============================================================================
// 기본 SDLC · 개선과제 유형 (한 곳 — Admin 유형 라이브러리의 처음 값). wbs-engine.js 에서 나눔 (같은 객체 WBSEngine)
//  단계의 key(p1 · r1 …)는 WBS L2 단계 매핑의 ID (phase-map.js) — 바꾸지 않음
// =============================================================================
Object.assign(WBSEngine, {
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
      name: "운영 안정화형 (안정화 · 성능 및 정합성 개선 · 운영 확정)",
      desc: "구축 완료 다음 해: 안정화(모니터링 · 장애 조치 · 배포 차수별 VOC 대응) → 성능 · 데이터 정합성 개선(측정 → 튜닝 · 보정 → 재측정) → 운영 확정(의사결정). 진척은 완료 기준을 얼마나 채웠는지로",
      // p2 는 예전 「VOC 처리」 단계의 key — 뜻이 다른 단계에 다시 쓰지 않음 (연결된 Task 가 잘못 붙음)
      phases: [
        { key: "p1", name: "안정화", weight: 45, output: "안정화결과보고서/VOC처리결과", keywords: ["안정화", "모니터링", "장애", "voc", "배포", "패치", "차수"] },
        { key: "p4", name: "성능·데이터 정합성 개선", weight: 35, output: "성능개선결과서/데이터정합성점검결과서", keywords: ["성능", "정합성", "튜닝", "최적화", "대사", "보정"] },
        { key: "p3", name: "운영 확정", weight: 20, output: "운영이관계획서/완료보고서", keywords: ["운영", "이관", "의사결정", "평가", "종료"] }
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
});

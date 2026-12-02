// =============================================================================
// IOSTAR-Lens — 한도 (한 곳에서 정하고 · 보고 · 바꿈)
//  - 기본값 = 정상 동작이 예상되는 크기 (개발 PC 측정값에 폐쇄망 PC 가 2~3배 느리다고 보고 여유를 둠)
//  - 화면 환경설정 › 한도 · 측정 · PC 정보에서 바꿀 수 있고(이 PC 에 기억), 엔진(Worker)에도 같은 값을 보냄
//  - 한도에 걸리면 그 작업은 잘라서(또는 하지 않고) 진행하고, 어디서 걸렸는지 같은 화면 [제한된 작업]에 남김
// =============================================================================
function LensLimitsModule() {
  "use strict";
  // key · 이름 · 기본값 · 최소 · 최대 · 단위 · 묶음 · 근거
  const DEFS = [
    { key: "readRows", group: "파일 읽기", label: "파일 하나 최대 행", value: 2000000, min: 10000, max: 5000000, unit: "행",
      note: "20열 기준 엔진 자료 약 400MB. 넘으면 앞에서부터 이 행까지만 읽고 알림 (50만 행 측정: CSV 3초 · 엑셀 5초 · 약 100MB)" },
    { key: "errorList", group: "파일 읽기", label: "내용 오류 목록에 남길 건수", value: 5000, min: 100, max: 50000, unit: "건",
      note: "건수 집계는 모두 하고 목록(행 · 열 · 값)만 이 건수까지" },
    { key: "modelBaseRows", group: "자료 모델", label: "조합할 기준 실적 표 최대 행", value: 3000000, min: 10000, max: 10000000, unit: "행",
      note: "넘으면 경고하고 조합하지 않음 (50만 행 조합 29ms · 4차원 집계 70ms 측정)" },
    { key: "modelMasterRows", group: "자료 모델", label: "기준 표 최대 행", value: 1000000, min: 1000, max: 5000000, unit: "행",
      note: "이보다 큰 표는 실적 표로 봄 — 실적 표끼리는 조합하지 않음" },
    { key: "modelExtraMB", group: "자료 모델", label: "조합에 쓸 추가 메모리", value: 400, min: 1, max: 2000, unit: "MB",
      note: "기준 실적 표 행 × (관계 + 기준 표 열) × 4바이트. 넘으면 조합하지 않음" },
    { key: "olapGroups", group: "다차원 분석", label: "가장 아래 묶음 수", value: 100000, min: 1000, max: 1000000, unit: "개",
      note: "넘으면 표를 만들지 않고 차원을 줄이라고 알림" },
    { key: "olapScreenRows", group: "다차원 분석", label: "화면에 펼칠 줄", value: 3000, min: 100, max: 20000, unit: "줄",
      note: "넘는 줄은 CSV 로 (브라우저 표 그리기 한계)" },
    { key: "olapCols", group: "다차원 분석", label: "열 칸 수 (열 값 · 소계 × 측정값)", value: 600, min: 50, max: 5000, unit: "칸",
      note: "넘으면 표를 그리지 않고 열 차원을 줄이거나 행으로 옮기라고 알림 (파일럿과 같은 기준)" },
    { key: "olapAutoRows", group: "다차원 분석", label: "자동 집계 최대 행", value: 200000, min: 1000, max: 5000000, unit: "행",
      note: "이보다 큰 자료는 배치를 바꿔도 바로 집계하지 않고 [집계]를 누를 때 집계 (끌어 놓는 동안 화면이 멈추지 않게, 50만 행 집계 0.1~0.5초 측정)" },
    { key: "olapDetail", group: "다차원 분석", label: "상세 내역(셀 더블클릭) 행", value: 500, min: 50, max: 10000, unit: "행",
      note: "그 셀에 해당하는 원본 행 앞부분" },
    { key: "laneItems", group: "상태 구간", label: "스윔레인 항목(줄) 수", value: 60, min: 10, max: 300, unit: "개",
      note: "줄당 14~26px. 장비가 이보다 많으면 거르기 · 항목 고르기로 좁힘 (그 밖은 그래프에서 생략)" },
    { key: "laneBars", group: "상태 구간", label: "스윔레인 막대 수", value: 30000, min: 1000, max: 200000, unit: "개",
      note: "막대 3만 개 그리기 약 0.2초 측정. 넘는 막대는 생략하고 알림" },
    { key: "heatItems", group: "상태 구간", label: "항목 × 시간대 히트맵 줄 수", value: 60, min: 10, max: 500, unit: "개",
      note: "스윔레인과 같은 줄 순서" },
    { key: "pickList", group: "상태 구간", label: "항목 고르기 창 목록 수", value: 3000, min: 100, max: 20000, unit: "개",
      note: "그 이상은 찾기 · 거르기로 좁혀서" },
    { key: "pickMax", group: "상태 구간", label: "한 번에 고를 수 있는 항목", value: 300, min: 10, max: 2000, unit: "개",
      note: "스윔레인 줄 수와 별도 — 동시 발생 · 요일 히트맵 집계에 쓰임" },
    { key: "chartCats", group: "그래프", label: "그래프 가로축 항목", value: 40, min: 5, max: 200, unit: "개",
      note: "많은 순으로 이만큼 + '기타'" },
    { key: "tableRows", group: "그래프", label: "표 보기 줄", value: 500, min: 50, max: 10000, unit: "줄",
      note: "넘는 줄은 CSV 로" }
  ];
  const cur = {};
  DEFS.forEach(d => { cur[d.key] = d.value; });

  function get(key) { return cur[key]; }
  function set(obj) {
    Object.keys(obj || {}).forEach(k => {
      const d = DEFS.find(x => x.key === k);
      if (!d) return;
      let v = Math.round(+obj[k]);
      if (!isFinite(v)) return;
      cur[k] = Math.max(d.min, Math.min(d.max, v));
    });
    return all();
  }
  function reset() { DEFS.forEach(d => { cur[d.key] = d.value; }); return all(); }
  function all() { return Object.assign({}, cur); }
  function changed() { const o = {}; DEFS.forEach(d => { if (cur[d.key] !== d.value) o[d.key] = cur[d.key]; }); return o; }

  return { DEFS, get, set, reset, all, changed };
}
if (typeof module !== "undefined") module.exports = LensLimitsModule;

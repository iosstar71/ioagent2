// =============================================================================
// 🧪 샘플 프로젝트 — 연습 · 시연용, 두 판 같음 (Workgroup 은 서버에 새 프로젝트로)
//  - 만드는 곳은 [프로젝트 만들기] 창 하나 (ProjectManager.openCreateWizard) — 여기는 이름과 시점별 자료만
//  - 샘플 자료는 core/sample-snapshot.js 한 곳에만 둔다. 처음 상태에는 넣지 않음
//  - 샘플 멤버는 그 프로젝트 참여자로 추가 (처음 암호: 1234, 처음 들어올 때 변경). 같은 멤버 ID 가 이미 있으면 참여 정보만 붙임
// =============================================================================
var SampleProject = {
  NAME: "🧪 샘플 프로젝트 (스마트공장)",
  // 그 시점의 샘플 자료 (SampleTimeline 이 1년치 샘플을 자름)
  data(id) { return SampleTimeline.at(WATERFALL_MANUFACTURING_SAMPLE_SNAPSHOT, id || "midterm"); }
};
window.SampleProject = SampleProject;

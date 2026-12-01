// =============================================================================
// 🧪 샘플 프로젝트 추가 — 교육 · 시연용 (관리자 · PM), 두 판 같음 (Workgroup 은 서버에 새 프로젝트로)
//  - 샘플 자료는 core/sample-snapshot.js 한 곳에만 둔다
//  - 처음 상태에는 넣지 않고, 버튼을 누를 때만 새 프로젝트로 추가 (지금 프로젝트는 그대로)
//  - 샘플 멤버는 그 프로젝트 참여자로 추가 (처음 암호: 1234, 처음 들어올 때 변경). 같은 멤버 ID 가 이미 있으면 참여 정보만 붙임
//  - 예전 용어 · 가중치 값은 불러올 때 자동으로 바뀜 (대기 · N차 · 서브시스템 100 기준)
// =============================================================================
var SampleProject = {
  NAME: "🧪 샘플 프로젝트 (스마트공장)",
  // 시점(착수 · 중간 · 완료)마다 다른 프로젝트 — 중간 시점이 예전과 같은 이름
  nameOf(id) { return id === "midterm" ? this.NAME : `${this.NAME} · ${SampleTimeline.point(id).name}`; },
  // 그 시점의 샘플 자료 (SampleTimeline 이 1년치 샘플을 자름)
  data(id) { return SampleTimeline.at(WATERFALL_MANUFACTURING_SAMPLE_SNAPSHOT, id || "midterm"); },
  // ids 없이 부르면 시점 고르기 창 (여러 개 고르면 시점마다 프로젝트 하나씩)
  async add(ids) {
    if (typeof WATERFALL_MANUFACTURING_SAMPLE_SNAPSHOT === "undefined") return showToast("⚠️ 샘플 자료가 없습니다.");
    if (!ProjectManager.canCreate()) return showToast("⛔ 프로젝트 추가는 관리자 · PM 만 할 수 있습니다.");
    if (!ids) {
      return openPromptDialog(I18N.t("🧪 샘플 프로젝트 추가 — 시점 고르기"), "", picked => this.add(picked), {
        checks: SampleTimeline.POINTS.map(p => ({ v: p.id, t: `${I18N.t(p.name)} (${p.date || WATERFALL_MANUFACTURING_SAMPLE_SNAPSHOT.projectConfig.reportDate}) — ${I18N.t(p.note)}`, checked: p.id === "midterm" })),
        hint: I18N.t("같은 사업(2027 스마트공장)을 고른 시점의 모습으로 만듭니다 · 지금 프로젝트는 그대로")
      });
    }
    const norm = s => String(s || "").replace(/\s+/g, " ").trim();
    const made = [];
    for (const id of ids) {
      const name = this.nameOf(id);
      if (ProjectData.projects().some(p => norm(p.name) === norm(name))) { showToast(I18N.tf("ℹ️ [{name}] 은(는) 이미 있습니다. 머리말의 프로젝트 목록에서 고르세요.", { name })); continue; }
      try {
        const snap = this.data(id);
        const users = (snap.projectUsers || []).filter(u => u && u.empNo && !ProjectContext.isAdminUser(u))
          .map(u => ({ empNo: u.empNo, name: u.name, role: u.role, subsystem: u.subsystem, dept: u.dept, lang: u.lang || "ko" }));
        delete snap.projectUsers;
        snap.projectConfig = Object.assign({}, snap.projectConfig || {}, { projectName: name });
        delete snap.projectConfig.weightModel;   // 처음 열 때 서브시스템 100 기준으로 바뀜
        const pid = await ProjectTransfer.create(name, snap.projectConfig);
        await ProjectTransfer.write(pid, { name, data: snap, users }, false);
        made.push(name);
      } catch (e) {
        console.error(e);
        showToast("⚠️ 샘플 프로젝트를 추가하지 못했습니다: " + e.message, "error");
      }
    }
    if (!made.length) return;
    if (typeof ProjectManager.refreshList === "function") await ProjectManager.refreshList();
    showToast(I18N.tf("✅ 샘플 프로젝트 {n}개를 추가했습니다 (처음 암호: 1234). 머리말 프로젝트 목록에서 고르세요.", { n: made.length }));
    if (typeof ProjectManager.renderSummary === "function") ProjectManager.renderSummary();
  }
};
window.SampleProject = SampleProject;

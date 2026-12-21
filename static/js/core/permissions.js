// =============================================================================
// 권한 표 (역할 × 자료 · 메뉴) — 한 곳. Workgroup 서버(server/permission.py)도 이 파일의 표시(PERM-JSON) 사이 JSON 을 그대로 읽음
//  관리자가 사람마다 정하는 것은 역할 + 담당 서브시스템뿐 — 할 수 있는 일 · 보는 범위 · 메뉴는 역할이 정함
//  - seeAll: 담당과 상관없이 프로젝트 전체를 봄. 그 밖의 역할은 담당 서브시스템 + 공통만 (담당 = 전체면 전체)
//  - write: 자료 묶음의 저장 범위(scope)별로 저장할 수 있는 역할. *Own = 담당 서브시스템만
//  - upperLock: WBS 상위 레벨(1 ~ upperLevel) 행을 추가 · 삭제 · 이름 · 가중치 변경할 수 없는 역할 (일정은 하위에서 자동 계산)
//  - tabs: 이 역할만 여는 메뉴 (없는 메뉴는 모두)
//  JSON 부분은 엄격한 JSON (따옴표 · 끝 쉼표 없음) — 서버가 json 으로 읽음
// =============================================================================
var PERMISSIONS = /*PERM-JSON*/{
  "roles": ["SYS_ADMIN", "PM", "PMO", "LEAD", "MEMBER", "VIEWER"],
  "seeAll": ["SYS_ADMIN", "PM", "PMO"],
  "write": {
    "master": ["SYS_ADMIN", "PM"],
    "pref": ["SYS_ADMIN", "PM"],
    "system": ["SYS_ADMIN"],
    "users": ["SYS_ADMIN", "PM"],
    "subsystemAll": ["SYS_ADMIN", "PM"],
    "subsystemOwn": ["LEAD", "MEMBER"],
    "weeklyAll": ["SYS_ADMIN", "PM"],
    "weeklyOwn": ["LEAD"],
    "shared": ["SYS_ADMIN", "PM", "PMO", "LEAD", "MEMBER"]
  },
  "upperLock": ["LEAD", "MEMBER"],
  "upperLevel": 2,
  "tabs": {
    "tab-config": ["SYS_ADMIN"],
    "tab-master": ["SYS_ADMIN", "PM"],
    "tab-staffing": ["SYS_ADMIN", "PM"]
  }
}/*PERM-JSON*/;
window.PERMISSIONS = PERMISSIONS;

// 프로젝트 설정 ⑤ 권한 · 보는 범위 — 프로젝트마다 다른 세 가지 (projectConfig.upperLevel · leadUpperEdit · viewAllSubsystems)
//  서버(Workgroup)도 같은 값을 읽어 저장 검사 · 보내는 범위에 씀 — 보는 범위는 다시 불러와야 바뀜
var AccessRules = {
  render() {
    const cfg = projectConfig || {}, set = (id, f) => { const el = document.getElementById(id); if (el) f(el); };
    set("cfgUpperLevel", el => { el.value = String(Permission.upperLevel()); });
    set("cfgLeadUpperEdit", el => { el.checked = !!cfg.leadUpperEdit; });
    set("cfgViewAllSubsystems", el => { el.checked = !!cfg.viewAllSubsystems; });
  },
  apply() {
    const val = id => document.getElementById(id);
    projectConfig.upperLevel = parseInt(val("cfgUpperLevel").value, 10) || PERMISSIONS.upperLevel;
    projectConfig.leadUpperEdit = !!val("cfgLeadUpperEdit").checked;
    if (val("cfgViewAllSubsystems")) projectConfig.viewAllSubsystems = !!val("cfgViewAllSubsystems").checked;   // Workgroup 만 (SimpleL 은 파일에 전체가 있음)
    persistChanges();
    showToast(I18N.tf("🔐 권한 설정을 적용했습니다: 상위 레벨 {n} · PL 상위 편집 {a} · 담당 외 조회 {b} — [저장] 뒤 다른 멤버는 다시 열면 반영", {
      n: projectConfig.upperLevel, a: I18N.t(projectConfig.leadUpperEdit ? "허용" : "안 함"), b: I18N.t(projectConfig.viewAllSubsystems ? "허용" : "안 함") }));
  }
};
window.AccessRules = AccessRules;

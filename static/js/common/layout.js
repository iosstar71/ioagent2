// [Project Mgmt] 화면 배치 · 표 밀도
// =============================================================================
// LayoutManager: 화면 레이아웃 타입 & 테이블 밀도(Density) 제어
// =============================================================================
var LayoutManager = {
  // 메뉴 위치 2가지 (이전 버전의 다른 레이아웃 값은 위쪽 메뉴로)
  LAYOUT_LABELS: {
    "top-nav": "⬆️ 위쪽 메뉴 (기본)",
    "sidebar-left": "⬅️ 왼쪽 메뉴"
  },
  DENSITIES: ["standard", "compact"],

  // 메뉴 위치 · 화면 밀도는 사람마다 다른 화면 설정 — 이 브라우저에만 기억 (프로젝트 파일에 넣지 않음, 처음은 위쪽 메뉴)
  //  사람이 고른 것만 기억 (notify): 프로그램이 처음 그릴 때의 값까지 적으면 다음 설치본의 기본값이 바뀌어도 예전 값이 남음
  KEYS: { layout: "IOSTAR_MENU_POSITION", density: "IOSTAR_ROW_DENSITY" },
  _remember(key, value) { try { AppStore.setItem(key, value); } catch (e) { console.warn("[LayoutManager] not remembered", e); } },
  init() {
    const savedLayout = AppStore.getItem(this.KEYS.layout) || "top-nav";
    const savedDensity = AppStore.getItem(this.KEYS.density) || "standard";
    this.setLayout(savedLayout, false);
    this.setDensity(savedDensity, false);
    this.syncThemeSelect();
  },

  setLayout(layoutType, notify = false) {
    const valid = this.LAYOUT_LABELS[layoutType] ? layoutType : "top-nav";
    document.body.setAttribute("data-layout", valid);
    if (GShell.renderNav) GShell.renderNav();
    if (notify) this._remember(this.KEYS.layout, valid);

    // 상단 헤더 드롭다운 및 설정 탭 드롭다운 동기화
    const hdrSel = document.getElementById("headerLayoutSelector");
    if (hdrSel) hdrSel.value = valid;
    const cfgSel = document.getElementById("cfgLayoutTypeSelect");
    if (cfgSel) cfgSel.value = valid;

    // 설정 탭 레이아웃 카드 active 클래스 업데이트
    Object.keys(this.LAYOUT_LABELS).forEach(k => {
      const card = document.getElementById(`layoutCard_${k}`);
      if (card) {
        if (k === valid) card.classList.add("active");
        else card.classList.remove("active");
      }
    });

    const badge = document.getElementById("currentLayoutStatusBadge");
    if (badge) badge.textContent = `현재 메뉴 위치: ${this.LAYOUT_LABELS[valid]}`;

    // 레이아웃 변경 시 대시보드 및 간트차트 폭 재계산
    setTimeout(() => {
      renderDashboard();
      renderGantt();
    }, 60);

    if (notify) {
      showToast(`메뉴 위치를 [${this.LAYOUT_LABELS[valid]}](으)로 바꿨습니다.`);
    }
  },

  setDensity(densityMode, notify = false) {
    const valid = this.DENSITIES.includes(densityMode) ? densityMode : "standard";
    document.body.setAttribute("data-density", valid);
    if (notify) this._remember(this.KEYS.density, valid);

    const cfgDen = document.getElementById("cfgDensitySelect");
    if (cfgDen) cfgDen.value = valid;
    const hdrDen = document.getElementById("gDensitySelect");
    if (hdrDen) hdrDen.value = valid;

    if (notify) {
      const labelMap = { standard: "기본", compact: "촘촘" };
      showToast(`화면 밀도를 [${labelMap[valid]}](으)로 바꿨습니다.`);
    }
  },

  syncThemeSelect() {
    const curTheme = document.body.getAttribute("data-theme") || defaultTheme();
    const hdrTheme = document.getElementById("themeSelector");
    if (hdrTheme) hdrTheme.value = curTheme;
    const cfgTheme = document.getElementById("cfgThemeSelect");
    if (cfgTheme) cfgTheme.value = curTheme;
  }
};

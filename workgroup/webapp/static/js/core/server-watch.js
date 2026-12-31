// =============================================================================
// [Workgroup] 서버 판만의 기능 — 새 버전 알림 · 서버 연결 주기 확인 (공통 코드를 덮어쓰지 않고 더하기만)
//  공통 시작(AppBoot)이 있으면 부름: VersionWatch.init · ServerHeartbeat.start
// =============================================================================
var VersionWatch = {
  KEY: "IOSTAR_WG_APP_VERSION",
  _last: 0, _shown: false,
  init() {
    let prev = null;
    try { prev = localStorage.getItem(this.KEY); localStorage.setItem(this.KEY, APP_VERSION.version); } catch (e) {}
    if (prev && prev !== APP_VERSION.version) setTimeout(() => showToast(`🆕 ${APP_VERSION.product} v${APP_VERSION.version} 로 바뀌었습니다 (이전 v${prev}). 자료는 서버 DB 에 그대로 있습니다.`), 1500);
    window.addEventListener("focus", () => this.check());
  },
  async check() {
    if (this._shown || Date.now() - this._last < 600000) return;
    this._last = Date.now();
    try {
      const j = await ServerBackend.ping(4000);
      const now = String((j && j.version) || "").replace(/^ver/, "");   // 서버의 답은 "ver0.10.3", 화면은 "0.10.3"
      if (now && now !== APP_VERSION.version) {
        this._shown = true;
        showToast(`🆕 서버가 새 버전(v${now})으로 바뀌었습니다. 저장한 뒤 화면을 새로고침(F5)하세요.`);
      }
    } catch (e) {}   // debt-ok: 버전 확인 실패 — 서버 끊김은 따로 표시
  }
};
window.VersionWatch = VersionWatch;

// [Workgroup] 서버 연결 주기 확인 (app.ini [features] server_heartbeat) — 끊김 표시는 공통 ConnState 한 곳
var ServerHeartbeat = {
  INTERVAL_MS: 20000,
  timer: null,
  get online() { return ConnState.online; },
  start() {
    if (typeof Features !== "undefined" && !Features.on("server_heartbeat")) return;
    if (SyncManager.backend().accountsInBrowser || this.timer) return;
    this.timer = setInterval(() => this.check(), this.INTERVAL_MS);
  },
  async check() {
    const res = await ServerBackend.request("/api/db/ping", null, "GET", 4000);
    this.setOnline(!!res.ok);
  },
  setOnline(ok) { ConnState.setOnline(ok); }
};
window.ServerHeartbeat = ServerHeartbeat;

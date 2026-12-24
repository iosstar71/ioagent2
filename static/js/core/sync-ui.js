// =============================================================================
// 저장 화면 요소 (SyncUI — 공통 툴바 · 확인 창 · 충돌 창) — data-store.js 에서 나눔, data-store.js 다음에 불러옴
// =============================================================================
// -----------------------------------------------------------------------------
// 6. 화면 요소: 공통 툴바(저장/새로고침), 확인 모달, 충돌 모달
// -----------------------------------------------------------------------------
var SyncUI = {
  init() {
    this.injectTabToolbars();
    this.injectHeaderButtons();
    this.refreshIndicators();
    window.addEventListener("beforeunload", e => {
      if (!SyncManager.isAutoSave() && SyncManager.isDirty()) {
        e.preventDefault();
        e.returnValue = "저장하지 않은 변경 내용이 있습니다.";
        return e.returnValue;
      }
    });
  },

  injectHeaderButtons() {
    const zone = document.querySelector(".header-zone-action");
    if (!zone || document.getElementById("btnHeaderSaveAll")) return;
    const old = document.getElementById("btnHeaderManualSave");
    const wrap = document.createElement("span");
    wrap.style.display = "inline-flex";
    wrap.style.gap = "6px";
    wrap.innerHTML = `
      <button id="btnHeaderSaveAll" class="btn btn-primary btn-sm" data-click="SyncManager.save" data-click-args='[null, {"notify": true, "forceFile": true}]' title="모든 화면의 변경 내용을 한 번에 저장합니다.">💾 전체 저장</button>
      <button id="btnHeaderRefreshAll" class="btn btn-secondary btn-sm" data-click="SyncManager.refresh" data-click-args='[null]' title="저장소(DB 서버/로컬)에서 최신 데이터를 다시 불러와 모든 화면을 새로고침합니다.">🔄 전체 새로고침</button>`;
    if (old) old.replaceWith(wrap);
    else zone.prepend(wrap);
  },

  injectTabToolbars() {
    Object.keys(SyncManager.TAB_KEYS).forEach(tabId => {
      const pane = document.getElementById(tabId);
      if (!pane || pane.querySelector(":scope > .sync-toolbar")) return;
      const keys = SyncManager.TAB_KEYS[tabId];
      const bar = document.createElement("div");
      bar.className = "sync-toolbar";
      bar.setAttribute("data-tab", tabId);
      bar.innerHTML = `
        <span class="sync-toolbar-scope">🗂️ ${keys ? keys.map(k => DataRegistry.DEFS[k].label).join(" · ") : "전체 데이터"}</span>
        <span class="sync-toolbar-state" data-keys="${keys ? keys.join(",") : ""}">-</span>
        <button class="btn btn-primary btn-xs" data-click="SyncManager.save" data-click-args="${UiEvents.args(keys || null, { notify: true })}" title="이 화면의 변경 내용을 저장합니다.">💾 저장</button>
        <button class="btn btn-secondary btn-xs" data-click="SyncManager.refresh" data-click-args="${UiEvents.args(SyncManager.refreshKeys(tabId))}" title="이 화면의 데이터를 저장소의 최신 데이터로 다시 불러옵니다.">🔄 새로고침</button>`;
      pane.insertBefore(bar, pane.firstChild);
    });
  },

  // 화면을 옮길 때마다 불림 — 빨라야 함:
  //  ① 미저장 건수는 비교(diff) 한 번으로 모든 화면 툴바의 건수를 셈 (툴바마다 비교하면 화면 수만큼 전체 자료를 다시 봄)
  //  ② 화면 글자는 읽을 때 innerText 를 쓰지 않음 — innerText 는 읽는 순간 전체 화면 배치를 다시 계산함(큰 WBS 에서 1초 가까이)
  //  ③ 바뀐 것이 없으면 쓰지 않음 (쓰면 스타일을 다시 계산함)
  refreshIndicators() {
    if (SyncManager._pendingBase || SyncManager._baseJob) return;   // 기준본을 다 만들면 다시 불림
    const local = SyncManager.isAutoSave();
    const d = SyncManager.diff();
    const count = keys => (keys || Object.keys(d)).reduce((n, k) => n + (d[k] ? Object.keys(d[k].parts).length : 0), 0);
    const put = (el, cls, text) => { if (el.className !== cls) el.className = cls; if (el.textContent !== text) el.textContent = text; };
    document.querySelectorAll(".sync-toolbar-state").forEach(el => {
      const ks = el.getAttribute("data-keys");
      const n = count(ks ? ks.split(",") : null);
      put(el, "sync-toolbar-state " + (n > 0 ? "dirty" : "clean"), n > 0
        ? `● 미저장 변경 ${n}건${local ? " (자동저장 대기)" : ""}`
        : (local ? "✓ 실시간 자동저장" : "✓ 저장됨"));
    });
    const all = count(null);
    const btn = document.getElementById("btnHeaderSaveAll");
    if (btn) put(btn, all > 0 ? "btn btn-warning btn-sm manual-save-dirty" : "btn btn-primary btn-sm", all > 0 ? `💾 전체 저장 (${all})` : "💾 전체 저장");
    const mode = document.getElementById("storageStatusText");
    if (mode && all > 0 && !SyncManager._busy) { const t = local ? "자동저장 대기" : `미저장 ${all}건`; if (mode.textContent !== t) mode.textContent = t; }
    // 머리말 저장 상태는 점 하나 (변경 대기 = 주의 색), 글자는 마우스를 올리면 보임
    const sbox = document.getElementById("storageStatusBox");
    if (sbox) {
      if (sbox.hasAttribute("data-dirty") !== (all > 0)) sbox.toggleAttribute("data-dirty", all > 0);
      if (mode && sbox.title !== mode.textContent) sbox.title = mode.textContent;
    }
    // [Workgroup] 메뉴 배지는 자료가 바뀔 때만 갱신 (예전 2초 주기 갱신 없앰)
    if (document.getElementById("gNav")) MenuBadges.refresh();
    if (typeof LockManager === "object") LockManager.renderBadge();   // Workgroup 체크아웃 (브라우저에도 LockManager 함수가 있어 object 로 확인)
  },

  // 범용 선택 모달 → Promise<choiceId>
  ask(title, message, buttons) {
    return new Promise(resolve => {
      let modal = document.getElementById("syncAskModal");
      if (!modal) {
        modal = document.createElement("div");
        modal.id = "syncAskModal";
        modal.className = "modal-overlay";
        modal.style.cssText = "display:none; position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:10050; align-items:center; justify-content:center;";
        modal.innerHTML = `
          <div class="modal-content u-r-10 u-p-20 sync-ask-box">
            <h3 class="u-mb-10 u-fs-lg" id="syncAskTitle"></h3>
            <div class="u-fs-base u-mb-16 u-c-main sync-ask-msg" id="syncAskMsg"></div>
            <div class="u-flex u-gap-8 u-jc-end u-wrap" id="syncAskBtns"></div>
          </div>`;
        document.body.appendChild(modal);
      }
      const tr = v => (typeof I18N !== "undefined" ? I18N.t(v, true) : v);
      modal.querySelector("#syncAskTitle").textContent = tr(title);
      modal.querySelector("#syncAskMsg").textContent = message.split("\n").map(line => tr(line)).join("\n");
      const box = modal.querySelector("#syncAskBtns");
      box.innerHTML = "";
      buttons.forEach(b => {
        const el = document.createElement("button");
        el.className = "btn btn-sm " + (b.cls || "btn-secondary");
        el.textContent = tr(b.label);
        el.onclick = () => { modal.style.display = "none"; resolve(b.id); };
        box.appendChild(el);
      });
      modal.style.display = "flex";
      if (typeof I18N !== "undefined") I18N.translateTree(modal);
    });
  },

  openConflictModal(lines, cb) {
    this.ask(
      "⚠️ 저장 충돌 — 다른 멤버가 이미 저장한 데이터가 있습니다",
      "내가 화면을 불러온 이후 아래 데이터를 다른 멤버가 먼저 저장했습니다.\n\n" + lines.join("\n") +
      "\n\n• 덮어쓰기: 내 데이터로 저장합니다. (다른 멤버의 해당 변경은 사라집니다)\n• 무시하기: 충돌된 항목은 다른 멤버의 저장본을 불러오고, 충돌이 없는 내 변경만 저장합니다.",
      [
        { id: "overwrite", label: "⚠️ 덮어쓰기", cls: "btn-danger" },
        { id: "ignore", label: "↩️ 무시하기 (최신본 적용)", cls: "btn-primary" },
        { id: "cancel", label: "취소", cls: "btn-secondary" }
      ]
    ).then(cb);
  }
};

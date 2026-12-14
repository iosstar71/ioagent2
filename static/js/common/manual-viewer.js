// =============================================================================
// 사용자 매뉴얼을 화면 안 창에서 보기 (폴더판 manual.html & Standalone 내장 매뉴얼 공용)
// =============================================================================
var ManualViewer = {
  _blobUrl: null,
  _manualUrl() {
    if (typeof window.INLINE_MANUAL_HTML === "string" && window.INLINE_MANUAL_HTML.length > 0) {
      if (!this._blobUrl) {
        this._blobUrl = URL.createObjectURL(new Blob([window.INLINE_MANUAL_HTML], { type: "text/html;charset=utf-8" }));
      }
      return this._blobUrl;
    }
    return "manual.html";
  },
  open() {
    const url = this._manualUrl();
    let m = document.getElementById("manualViewerModal");
    if (!m) {
      m = document.createElement("div");
      m.id = "manualViewerModal";
      m.className = "modal-overlay";
      m.innerHTML = `<div class="manual-viewer-box">
        <div class="manual-viewer-head"><b>❔ 사용자 매뉴얼 (v${escapeHtml((typeof APP_CONFIG !== "undefined" && APP_CONFIG.version) || "2.1.7")})</b>
          <span class="u-flex u-gap-6">
            <a class="btn btn-sm" data-btn="neutral" href="${url}" target="_blank" rel="noopener">↗ 새 창</a>
            <button type="button" class="btn btn-sm" data-btn="cancel" data-click="ManualViewer.close">닫기</button>
          </span></div>
        <iframe class="manual-viewer-frame" src="${url}" title="사용자 매뉴얼"></iframe>
      </div>`;
      m.addEventListener("click", e => { if (e.target === m) this.close(); });
      document.body.appendChild(m);
      if (typeof I18N !== "undefined" && I18N.translateTree) I18N.translateTree(m);
    }
    m.style.display = "flex";
  },
  close() { const m = document.getElementById("manualViewerModal"); if (m) m.style.display = "none"; }
};
window.ManualViewer = ManualViewer;

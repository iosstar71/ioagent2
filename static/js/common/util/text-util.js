// =============================================================================
// 글자 · 빈 값 도움 함수 — 여러 화면이 함께 씀 (날짜는 day-util.js, 숫자는 num-util.js)
//  한 줄로 끝나는 언어 기능(v || "-" · padStart)은 감싸지 않음 — 규칙이 있는 것만 여기에
// =============================================================================

// 화면에 넣을 글자 (사람이 쓴 값이 HTML 로 읽히지 않게)
function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
// data-…-args 처럼 다시 읽을 값 — null · undefined 도 글자로 남김
function escapeAttr(str) { return escapeHtml(String(str)); }

var TextUtil = {
  // 아직 넣지 않은 값인가 — 0 과 false 는 넣은 값 (진척률 0% 와 미입력을 섞지 않게)
  isBlank(v) { return v === undefined || v === null || v === ""; },
  // 앞에서 n 자까지 (넘으면 tail 을 붙임) — 끝에 걸린 이모지는 통째로 뺌. 반쪽만 남으면 글자가 깨지고 파일 · 서버에 저장할 수 없음
  cut(v, n, tail = "") { const s = String(v ?? ""); return s.length <= n ? s : s.slice(0, n).replace(/[\uD800-\uDBFF]$/, "") + tail; },
  // 파일 크기 "3.2MB" · "120KB" · "500B"
  fileSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + "MB" : n >= 1024 ? Math.round(n / 1024) + "KB" : n + "B"; }
};

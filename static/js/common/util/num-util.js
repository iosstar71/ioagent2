// =============================================================================
// 숫자 도움 함수 — 사람이 쓴 숫자 글자(엑셀 · 붙여넣기 · 입력 칸)를 읽는 곳은 모두 여기 (날짜는 DayUtil.parse)
// =============================================================================
var NumUtil = {
  // 빈 값 · "-" → "", 숫자로 읽을 수 없으면 null (지금 값을 둠 — 글자를 떼어 다른 숫자로 만들지 않음: "30 / 40" · "10-20" · "1.2.3")
  //  50 · 50.5 · 50% · 3점 · 1,234.5(천 단위) · 0,5(소수 쉼표)
  parse(v) {
    const s = String(v === null || v === undefined ? "" : v).trim().replace(/\s*(%|점)$/, "").trim();
    if (!s || s === "-") return "";
    if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return parseFloat(s);
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return parseFloat(s.replace(/,/g, ""));
    if (/^[+-]?\d+,\d{1,2}$/.test(s)) return parseFloat(s.replace(",", "."));
    return null;
  },
  // 읽은 값, 비었거나 읽을 수 없으면 other
  or(v, other) { const n = this.parse(v); return typeof n === "number" ? n : other; }
};
if (typeof window !== "undefined") window.NumUtil = NumUtil;

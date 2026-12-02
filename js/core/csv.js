// =============================================================================
// IOSTAR-Lens — CSV 읽기 (조각 단위 · 파일 전체를 문자열로 만들지 않음)
//  - 글자 코드: BOM → UTF-8 / UTF-16, 없으면 UTF-8 로 시험해 보고 깨지면 EUC-KR(CP949)
//  - 구분자: 쉼표 · 탭 · 세미콜론 · 세로줄 자동 (메타정보에서 고정 가능)
//  - 따옴표 안의 쉼표 · 줄바꿈 · "" 처리
// =============================================================================
function LensCsvModule() {
  "use strict";

  function detectEncoding(bytes) {
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8";
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
      return "utf-8";
    } catch (e) {
      return "euc-kr";
    }
  }

  // 0 바이트가 많으면 글자 파일이 아님 (UTF-16 은 BOM 으로 먼저 걸러짐)
  function looksBinary(bytes) {
    const n = Math.min(bytes.length, 4096);
    let zeros = 0;
    for (let i = 0; i < n; i++) if (bytes[i] === 0) zeros++;
    return n > 0 && zeros / n > 0.05;
  }

  function detectDelimiter(text) {
    const lines = text.split(/\r?\n/).slice(0, 20).filter(l => l.length);
    const cands = [",", "\t", ";", "|"];
    let best = ",", bestScore = -1;
    for (const d of cands) {
      const counts = lines.map(l => {
        let c = 0, q = false;
        for (let i = 0; i < l.length; i++) {
          const ch = l[i];
          if (ch === '"') q = !q;
          else if (ch === d && !q) c++;
        }
        return c;
      });
      if (!counts.length || counts[0] === 0) continue;
      const same = counts.filter(c => c === counts[0]).length;
      const score = same * 1000 + counts[0];
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return best;
  }

  // 조각을 받아 행(record)을 돌려주는 상태 기계
  function createParser(delimiter, onRow) {
    const D = delimiter.charCodeAt(0);
    let field = "", row = [], inQuotes = false, quotePending = false, lastCR = false;
    let rowNo = 0;
    function endField() { row.push(field); field = ""; }
    function endRow() { endField(); rowNo++; onRow(row, rowNo); row = []; }
    function feed(text) {
      let start = 0;
      const n = text.length;
      for (let i = 0; i < n; i++) {
        const c = text.charCodeAt(i);
        if (inQuotes) {
          if (c === 34) {
            field += text.slice(start, i);
            start = i + 1;
            inQuotes = false;
            quotePending = true;
          }
          continue;
        }
        if (quotePending) {
          quotePending = false;
          if (c === 34) { field += '"'; inQuotes = true; start = i + 1; continue; }
        }
        if (c === D) { field += text.slice(start, i); endField(); start = i + 1; lastCR = false; }
        else if (c === 10) {
          if (lastCR) { lastCR = false; start = i + 1; continue; }
          field += text.slice(start, i); endRow(); start = i + 1;
        } else if (c === 13) { field += text.slice(start, i); endRow(); start = i + 1; lastCR = true; }
        else if (c === 34 && start === i && field === "") { inQuotes = true; start = i + 1; lastCR = false; }
        else lastCR = false;
      }
      if (start < n) field += text.slice(start);
    }
    function end() {
      if (field !== "" || row.length) endRow();
    }
    return { feed, end };
  }

  // Blob(File) 을 읽어 행마다 onRow(cells, rowNo) — 1 부터 세는 행 번호(머리줄 포함)
  async function readBlob(blob, opts, onRow, onProgress) {
    opts = opts || {};
    const head = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
    if (!head.length) return { encoding: "utf-8", delimiter: ",", rows: 0 };
    let encoding = opts.encoding && opts.encoding !== "auto" ? opts.encoding : detectEncoding(head);
    if (encoding === "utf-8" && looksBinary(head)) {
      const e = new Error("UNREADABLE"); e.code = "UNREADABLE"; e.detail = "binary"; throw e;
    }
    let decoder;
    try { decoder = new TextDecoder(encoding); } catch (e) { decoder = new TextDecoder("utf-8"); encoding = "utf-8"; }
    const headText = new TextDecoder(encoding).decode(head);
    const delimiter = opts.delimiter && opts.delimiter !== "auto" ? opts.delimiter : detectDelimiter(headText.replace(/^﻿/, ""));
    let rows = 0, first = true;
    const parser = createParser(delimiter, (cells, no) => { rows = no; onRow(cells, no); });
    const reader = blob.stream().getReader();
    let read = 0;
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      read += r.value.length;
      let text = decoder.decode(r.value, { stream: true });
      if (first) { text = text.replace(/^﻿/, ""); first = false; }
      parser.feed(text);
      if (onProgress) await onProgress(read, blob.size, rows);
    }
    parser.feed(decoder.decode());
    parser.end();
    return { encoding, delimiter, rows };
  }

  // 내려받는 CSV 만들기 — 엑셀에서 열 때 수식으로 실행되지 않게 (CSV 수식 주입 막기)
  //  글자 값이 = + - @ 탭 · 줄바꿈 문자로 시작하면 앞에 ' 를 붙임. 숫자(number)와 "-3" 같은 숫자 글자는 그대로
  function safeCell(v) {
    if (v == null) return "";
    if (typeof v === "number") return isFinite(v) ? String(v) : "";
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(head, rows) {
    return "\ufeff" + [head].concat(rows).map(r => r.map(safeCell).join(",")).join("\r\n");
  }

  return { detectEncoding, detectDelimiter, createParser, readBlob, looksBinary, safeCell, toCsv };
}
if (typeof module !== "undefined") module.exports = LensCsvModule;

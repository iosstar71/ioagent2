// =============================================================================
// IOSTAR-Lens — 시험 자료 만들기 (폐쇄망 PC 에서 읽기 속도 · 메모리를 재기 위함)
//  - 생산 실적표(20열, 여러 분석용) · 설비 상태 이벤트(구간 변환용, 일부러 넣은 이상 사례 포함)
//  - CSV(UTF-8 BOM) 또는 xlsx(공유 문자열 · 날짜 일련번호) 파일로 만듦 — 같은 값이 나오도록 씨앗(seed) 고정
// =============================================================================
function LensSamplesModule() {
  "use strict";
  const DAY = 86400000, MIN = 60000;

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pad = n => (n < 10 ? "0" : "") + n;
  function ymd(ms) { const d = new Date(ms); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
  function ymdhms(ms) { const d = new Date(ms); return ymd(ms) + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + ":" + pad(d.getUTCSeconds()); }
  function list(prefix, n, width) { const out = []; for (let i = 1; i <= n; i++) out.push(prefix + String(i).padStart(width || 2, "0")); return out; }

  const START = Date.UTC(2026, 0, 1);

  // 생산 실적: 행 → 값 배열 (날짜 열은 ms — 파일로 쓸 때 형식을 맞춤)
  const PROD_COLS = [
    ["일자", "date"], ["작업시각", "datetime"], ["공장", "s"], ["라인", "s"], ["설비", "s"], ["품목군", "s"], ["품목", "s"],
    ["교대", "s"], ["작업자", "s"], ["주문번호", "s"], ["계획수량", "n"], ["생산수량", "n"], ["불량수량", "n"],
    ["가동시간(분)", "n"], ["정지시간(분)", "n"], ["단가", "n"], ["금액", "n"], ["온도", "n"], ["압력", "n"], ["비고", "s"]
  ];
  function prodRows(count, seed, withErrors) {
    const r = rng(seed || 7);
    const plants = ["본사공장", "제2공장", "해외공장"];
    const lines = list("L", 12);
    const eqs = list("EQ-", 60, 3);
    const groups = ["가공", "조립", "도장", "포장", "검사", "사출", "프레스", "열처리"];
    const items = list("P-", 200, 4);
    const shifts = ["주간", "야간", "심야"];
    const workers = list("W", 300, 3);
    const notes = ["", "", "", "", "재작업", "자재 지연", "설비 점검", "긴급 주문"];
    const span = 365 * DAY;
    let i = 0;
    return function next() {
      if (i >= count) return null;
      i++;
      const t = START + Math.floor(r() * span / MIN) * MIN;
      const li = Math.floor(r() * lines.length);
      const plan = 50 + Math.floor(r() * 450);
      const prod = Math.max(0, Math.round(plan * (0.7 + r() * 0.35)));
      const bad = Math.round(prod * r() * r() * 0.08);
      const run = Math.round((300 + r() * 180) * 10) / 10;
      const stop = Math.round(r() * r() * 120 * 10) / 10;
      const price = 1000 + Math.floor(r() * 50) * 250;
      const row = [
        Math.floor(t / DAY) * DAY, t, plants[li % 3], lines[li], eqs[li * 5 + Math.floor(r() * 5)], groups[Math.floor(r() * groups.length)],
        items[Math.floor(Math.pow(r(), 2) * items.length)], shifts[Math.floor(((t % DAY) / DAY) * 3)], workers[Math.floor(r() * workers.length)],
        "OD" + String(i).padStart(7, "0"), plan, prod, bad, run, stop, price, prod * price,
        Math.round((60 + r() * 25 + (li % 4) * 3) * 10) / 10, Math.round((1.2 + r() * 0.8) * 100) / 100, notes[Math.floor(r() * notes.length)]
      ];
      if (withErrors && r() < 0.0004) row[11] = "확인필요";
      if (withErrors && r() < 0.0002) row[0] = "2026-02-30";
      return row;
    };
  }

  // 설비 상태 이벤트: 설비 · 상태 · 구분(시작/종료) · 발생시각 · 비고
  const EVENT_COLS = [["설비", "s"], ["상태", "s"], ["구분", "s"], ["발생시각", "datetime"], ["작업자", "s"]];
  function eventRows(count, seed) {
    const r = rng(seed || 11);
    const eqs = list("EQ-", 80, 3);
    const states = ["가동", "정지", "고장", "점검"];
    const weights = [0.62, 0.22, 0.06, 0.10];
    const workers = list("W", 40, 3);
    const clock = eqs.map(() => START + Math.floor(r() * 120) * MIN);
    const queue = [];
    let produced = 0;
    function pickState() { let x = r(), k = 0; while (k < 3 && x > weights[k]) { x -= weights[k]; k++; } return states[k]; }
    function fill() {
      const e = Math.floor(r() * eqs.length);
      const st = pickState();
      const dur = st === "가동" ? 30 + r() * 600 : st === "고장" ? 20 + r() * 300 : 5 + r() * 90;
      const s = clock[e], end = s + Math.round(dur) * MIN;
      const w = workers[Math.floor(r() * workers.length)];
      const x = r();
      if (x < 0.015) { queue.push([eqs[e], st, "시작", s, w]); }                                   // 종료 없음 → 다음 시작에서 추정
      else if (x < 0.020) { queue.push([eqs[e], st, "시작", s, w], [eqs[e], st, "시작", s + MIN, w], [eqs[e], st, "종료", end, w]); } // 중복 시작
      else if (x < 0.024) { queue.push([eqs[e], st, "종료", end, w]); }                             // 시작 없는 종료
      else queue.push([eqs[e], st, "시작", s, w], [eqs[e], st, "종료", end, w]);
      clock[e] = end + Math.round(r() * 30) * MIN;
    }
    const out = [];
    return function next() {
      if (produced >= count) return null;
      while (!out.length) {
        while (queue.length < 64) fill();
        // 일부 행 순서를 섞음(뒤섞임 정렬 시험)
        if (r() < 0.02 && queue.length > 2) { const a = queue[0]; queue[0] = queue[1]; queue[1] = a; }
        out.push(queue.shift());
      }
      produced++;
      return out.shift();
    };
  }

  function csvCell(v, type) {
    if (v === null || v === undefined) return "";
    if (type === "date" && typeof v === "number") return ymd(v);
    if (type === "datetime" && typeof v === "number") return ymdhms(v);
    const s = String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function spec(kind) { return kind === "events" ? EVENT_COLS : PROD_COLS; }
  function source(kind, count, opts) { return kind === "events" ? eventRows(count, opts && opts.seed) : prodRows(count, opts && opts.seed, opts && opts.withErrors); }

  // CSV Blob
  async function makeCsv(kind, count, opts, onProgress) {
    const cols = spec(kind);
    const next = source(kind, count, opts);
    const parts = ["﻿" + cols.map(c => c[0]).join(",") + "\r\n"];
    let buf = [], row, n = 0;
    while ((row = next())) {
      buf.push(row.map((v, j) => csvCell(v, cols[j][1])).join(","));
      if (buf.length === 5000) { parts.push(buf.join("\r\n") + "\r\n"); buf = []; n += 5000; if (onProgress) await onProgress(n, count); }
    }
    if (buf.length) parts.push(buf.join("\r\n") + "\r\n");
    return new Blob(parts, { type: "text/csv" });
  }

  // ---- xlsx (브라우저 CompressionStream 필요) ----
  const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
  function crcUpdate(c, buf) { for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return c; }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function colName(i) { let s = ""; i++; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }

  async function deflateParts(parts) {
    const enc = new TextEncoder();
    let crc = -1, size = 0;
    const cs = new CompressionStream("deflate-raw");
    const writer = cs.writable.getWriter();
    const outP = new Response(cs.readable).arrayBuffer();
    for (const p of parts) {
      const b = typeof p === "string" ? enc.encode(p) : p;
      crc = crcUpdate(crc, b); size += b.length;
      await writer.write(b);
    }
    await writer.close();
    const comp = new Uint8Array(await outP);
    return { comp, crc: (crc ^ -1) >>> 0, size };
  }

  function zipBlob(files) {
    const enc = new TextEncoder();
    const out = [], central = [];
    let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 8, true);
      lh.setUint32(14, f.crc, true); lh.setUint32(18, f.comp.length, true); lh.setUint32(22, f.size, true); lh.setUint16(26, name.length, true);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 8, true);
      ch.setUint32(16, f.crc, true); ch.setUint32(20, f.comp.length, true); ch.setUint32(24, f.size, true); ch.setUint16(28, name.length, true);
      ch.setUint32(42, off, true);
      out.push(lh.buffer, name, f.comp);
      central.push(ch.buffer, name);
      off += 30 + name.length + f.comp.length;
    }
    const cdSize = central.reduce((a, b) => a + b.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
    return new Blob(out.concat(central, [end.buffer]), { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  async function makeXlsx(kind, count, opts, onProgress) {
    const cols = spec(kind);
    const next = source(kind, count, opts);
    const ss = [], ssIdx = new Map();
    const si = s => { let k = ssIdx.get(s); if (k === undefined) { k = ss.length; ss.push(s); ssIdx.set(s, k); } return k; };
    // 행 수는 만들기 전에 정해져 있으므로 범위(dimension)를 앞에 적음 — 엑셀이 열 때 범위를 바로 앎
    const parts = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:' + colName(cols.length - 1) + (count + 1) + '"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>'];
    const head = cols.map((c, j) => '<c r="' + colName(j) + '1" t="s"><v>' + si(c[0]) + "</v></c>").join("");
    parts.push('<row r="1">' + head + "</row>");
    let rn = 1, row, buf = [];
    while ((row = next())) {
      rn++;
      let x = '<row r="' + rn + '">';
      for (let j = 0; j < cols.length; j++) {
        const v = row[j], ty = cols[j][1];
        if (v === "" || v === null || v === undefined) continue;
        const ref = colName(j) + rn;
        if ((ty === "date" || ty === "datetime") && typeof v === "number") x += '<c r="' + ref + '" s="' + (ty === "date" ? 1 : 2) + '"><v>' + (v / DAY + 25569) + "</v></c>";
        else if (typeof v === "number") x += '<c r="' + ref + '"><v>' + v + "</v></c>";
        else x += '<c r="' + ref + '" t="s"><v>' + si(String(v)) + "</v></c>";
      }
      buf.push(x + "</row>");
      if (buf.length === 5000) { parts.push(buf.join("")); buf = []; if (onProgress) await onProgress(rn - 1, count); }
    }
    if (buf.length) parts.push(buf.join(""));
    parts.push("</sheetData></worksheet>");
    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm:ss"/></numFmts><fonts count="1"><font><sz val="11"/><name val="맑은 고딕"/><family val="3"/><charset val="129"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    const files = [
      ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ["xl/workbook.xml", '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + (kind === "events" ? "이벤트" : "생산실적") + '" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ["xl/styles.xml", styles]
    ];
    const zfiles = [];
    for (const [name, text] of files) zfiles.push(Object.assign({ name }, await deflateParts([text])));
    zfiles.push(Object.assign({ name: "xl/worksheets/sheet1.xml" }, await deflateParts(parts)));
    const ssParts = ['<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' + ss.length + '" uniqueCount="' + ss.length + '">'];
    for (let k = 0; k < ss.length; k += 5000) ssParts.push(ss.slice(k, k + 5000).map(s => "<si><t>" + esc(s) + "</t></si>").join(""));
    ssParts.push("</sst>");
    zfiles.push(Object.assign({ name: "xl/sharedStrings.xml" }, await deflateParts(ssParts)));
    return zipBlob(zfiles);
  }

  // 자료 모델 시험 묶음: 기준 표 3개 + 코드로 기록된 이벤트 이력 (일부러 기준에 없는 설비 · 코드를 섞음)
  function modelSample(rows, seed) {
    const r = rng(seed || 31);
    const pad3 = n => String(n).padStart(3, "0");
    const types = ["가공기", "조립기", "검사기", "포장기"];
    const plants = ["본사공장", "제2공장", "해외공장"];
    const eq = [["설비코드", "설비명", "라인코드", "설비유형", "도입연도"]];
    for (let i = 1; i <= 80; i++) eq.push(["EQ-" + pad3(i), "설비 " + pad3(i), "L" + String((i - 1) % 12 + 1).padStart(2, "0"), types[i % 4], String(2015 + (i % 10))]);
    const line = [["라인코드", "라인명", "공장"]];
    for (let i = 1; i <= 12; i++) line.push(["L" + String(i).padStart(2, "0"), i + "라인", plants[(i - 1) % 3]]);
    const codes = [["코드", "상태명", "분류", "구분", "표시순서"],
      ["1100", "가동", "가동", "시작", "1"], ["1101", "가동", "가동", "종료", "1"],
      ["1200", "정지", "비가동", "시작", "2"], ["1201", "정지", "비가동", "종료", "2"],
      ["1300", "고장", "고장", "시작", "3"], ["1301", "고장", "고장", "종료", "3"],
      ["1400", "점검", "계획정지", "시작", "4"], ["1401", "점검", "계획정지", "종료", "4"]];
    const base = { 가동: 1100, 정지: 1200, 고장: 1300, 점검: 1400 };
    const next = eventRows(rows, seed || 11);
    const ev = [["설비코드", "이벤트코드", "발생시각", "작업자"]];
    const p2 = n => (n < 10 ? "0" : "") + n;
    const key = ms => { const d = new Date(ms + Math.floor(r() * 1000)); return d.getUTCFullYear() + p2(d.getUTCMonth() + 1) + p2(d.getUTCDate()) + p2(d.getUTCHours()) + p2(d.getUTCMinutes()) + p2(d.getUTCSeconds()) + String(d.getUTCMilliseconds()).padStart(3, "0"); };
    let x;
    while ((x = next())) {
      let eqc = x[0], code = String(base[x[1]] + (x[2] === "종료" ? 1 : 0));
      const y = r();
      if (y < 0.004) eqc = "EQ-099";          // 설비 마스터에 없는 설비
      else if (y < 0.006) code = "9999";      // 상태코드에 없는 코드
      ev.push([eqc, code, key(x[3]), x[4]]);
    }
    const csv = t => "\ufeff" + t.map(rw => rw.join(",")).join("\r\n") + "\r\n";
    return [
      { name: "설비마스터.csv", alias: "설비", kind: "master", keys: ["설비코드"], text: csv(eq) },
      { name: "라인.csv", alias: "라인", kind: "master", keys: ["라인코드"], text: csv(line) },
      { name: "상태코드.csv", alias: "상태코드", kind: "master", keys: ["코드"], text: csv(codes) },
      { name: "설비이벤트이력.csv", alias: "이벤트", kind: "fact", keys: [], text: csv(ev) }
    ];
  }

  function canMakeXlsx() { try { new CompressionStream("deflate-raw"); return true; } catch (e) { return false; } }

  return { makeCsv, makeXlsx, canMakeXlsx, modelSample, PROD_COLS, EVENT_COLS, prodRows, eventRows };
}
if (typeof module !== "undefined") module.exports = LensSamplesModule;

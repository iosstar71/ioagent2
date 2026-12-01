// =============================================================================
// IOSTAR-Lens — 엑셀(xlsx) 읽기
//  - 시트 XML 을 DOM 으로 만들지 않고 조각 단위로 훑음 (50만 행에서도 메모리 일정)
//  - 공유 문자열(sharedStrings) · 인라인 문자열 · 수식 결과 문자열 · 참/거짓 · 숫자
//  - 날짜는 엑셀 일련번호(숫자)로 나오고, 메타정보의 자료형(날짜)에서 바꿈 (1904 날짜 체계 표시 포함)
// =============================================================================
function LensXlsxModule(Zip) {
  "use strict";

  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  function unescapeXml(s) {
    if (s.indexOf("&") < 0) return s;
    return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, g) => {
      if (g[0] === "#") {
        const cp = g[1] === "x" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
        return isFinite(cp) ? String.fromCodePoint(cp) : m;
      }
      return ENT[g] != null ? ENT[g] : m;
    });
  }
  // _x000D_ 같은 엑셀 이스케이프
  function unescapeOoxml(s) {
    return s.indexOf("_x") < 0 ? s : s.replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  }
  function textOf(xml) {
    // 발음 표시(rPh)는 빼고 <t> 내용만 이음
    const clean = xml.indexOf("<rPh") >= 0 ? xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "") : xml;
    let out = "";
    const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g;
    let m;
    while ((m = re.exec(clean))) if (m[1]) out += m[1];
    return unescapeOoxml(unescapeXml(out));
  }

  function attr(tag, name) {
    const re = new RegExp("\\s" + name + "\\s*=\\s*\"([^\"]*)\"");
    const m = re.exec(tag);
    return m ? m[1] : null;
  }

  function colIndex(ref) {
    let n = 0;
    for (let i = 0; i < ref.length; i++) {
      const c = ref.charCodeAt(i);
      if (c >= 65 && c <= 90) n = n * 26 + (c - 64);
      else if (c >= 97 && c <= 122) n = n * 26 + (c - 96);
      else break;
    }
    return n - 1;
  }

  function resolvePath(base, target) {
    if (target[0] === "/") return target.slice(1);
    const parts = base.split("/"); parts.pop();
    for (const seg of target.split("/")) {
      if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg);
    }
    return parts.join("/");
  }

  // 통합 문서 열기: 시트 목록 · 1904 체계
  async function openWorkbook(blob) {
    const zip = await Zip.openZip(blob);
    if (!zip.entries["xl/workbook.xml"]) throw Zip.Unreadable("no workbook");
    const wb = await Zip.readText(zip, "xl/workbook.xml");
    const rels = zip.entries["xl/_rels/workbook.xml.rels"] ? await Zip.readText(zip, "xl/_rels/workbook.xml.rels") : "";
    const relMap = {};
    (rels.match(/<Relationship\b[^>]*>/g) || []).forEach(t => { relMap[attr(t, "Id")] = attr(t, "Target"); });
    const sheets = [];
    (wb.match(/<sheet\b[^>]*>/g) || []).forEach((t, i) => {
      const rid = attr(t, "r:id") || attr(t, "id");
      const target = relMap[rid] || ("worksheets/sheet" + (i + 1) + ".xml");
      const state = attr(t, "state");
      sheets.push({ name: unescapeXml(attr(t, "name") || ("Sheet" + (i + 1))), path: resolvePath("xl/workbook.xml", target), hidden: !!state && state !== "visible" });
    });
    const date1904 = /<workbookPr\b[^>]*date1904\s*=\s*"(1|true)"/.test(wb);
    let ssPath = null;
    for (const k in relMap) if (/sharedStrings\.xml$/i.test(relMap[k])) ssPath = resolvePath("xl/workbook.xml", relMap[k]);
    if (!ssPath && zip.entries["xl/sharedStrings.xml"]) ssPath = "xl/sharedStrings.xml";
    return { zip, sheets: sheets.filter(s => zip.entries[s.path]), date1904, ssPath, _ss: null };
  }

  async function sharedStrings(book) {
    if (book._ss) return book._ss;
    const out = [];
    if (book.ssPath && book.zip.entries[book.ssPath]) {
      // 조각 단위로 <si> … </si> 를 잘라 냄
      let buf = "";
      const dec = new TextDecoder("utf-8");
      const take = final => {
        let from = 0;
        for (;;) {
          const s = buf.indexOf("<si", from);
          if (s < 0) { from = buf.length; break; }
          const selfEnd = buf.indexOf("/>", s);
          const gt = buf.indexOf(">", s);
          if (gt < 0) { from = s; break; }
          if (selfEnd >= 0 && selfEnd + 1 === gt) { out.push(""); from = gt + 1; continue; }
          const e = buf.indexOf("</si>", gt);
          if (e < 0) { from = s; break; }
          out.push(textOf(buf.slice(gt + 1, e)));
          from = e + 5;
        }
        buf = final ? "" : buf.slice(from);
      };
      await Zip.streamEntry(book.zip, book.ssPath, chunk => { buf += dec.decode(chunk, { stream: true }); take(false); });
      buf += dec.decode();
      take(true);
    }
    book._ss = out;
    return out;
  }

  // 시트를 행 단위로: onRow(cells, rowNo) — cells 는 열 위치 배열(값: 문자열 · 숫자 · 참거짓 · undefined)
  async function readSheet(book, sheetPath, onRow, onProgress) {
    const ss = await sharedStrings(book);
    const entry = book.zip.entries[sheetPath];
    if (!entry) throw Zip.Unreadable("no sheet");
    const dec = new TextDecoder("utf-8");
    let buf = "", lastRow = 0, read = 0, rows = 0;
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    function parseRow(rowTag, inner) {
      const rAttr = attr(rowTag, "r");
      const rowNo = rAttr ? parseInt(rAttr, 10) : lastRow + 1;
      lastRow = rowNo;
      const cells = [];
      let m, seq = 0;
      cellRe.lastIndex = 0;
      while ((m = cellRe.exec(inner))) {
        const a = m[1], body = m[2];
        const ref = attr(a, "r");
        const ci = ref ? colIndex(ref) : seq;
        seq = ci + 1;
        if (body == null) continue;
        const t = attr(a, "t");
        let val;
        if (t === "inlineStr") val = textOf(body);
        else {
          const vm = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body);
          if (!vm) continue;
          const v = vm[1];
          if (t === "s") val = ss[+v];
          else if (t === "str") val = unescapeOoxml(unescapeXml(v));
          else if (t === "b") val = v === "1";
          else if (t === "e") val = unescapeXml(v);
          else { const n = +v; val = isFinite(n) ? n : unescapeXml(v); }
        }
        cells[ci] = val;
      }
      rows++;
      onRow(cells, rowNo);
    }
    function take(final) {
      let from = 0;
      for (;;) {
        const s = buf.indexOf("<row", from);
        if (s < 0) { from = final ? buf.length : Math.max(from, buf.length - 4); break; }
        const nc = buf[s + 4];
        if (nc === undefined && !final) { from = s; break; }
        if (nc !== " " && nc !== ">" && nc !== "/" && nc !== "\t" && nc !== "\n" && nc !== "\r") { from = s + 4; continue; }
        const gt = buf.indexOf(">", s);
        if (gt < 0) { from = s; break; }
        const tag = buf.slice(s, gt + 1);
        if (buf[gt - 1] === "/") { parseRow(tag, ""); from = gt + 1; continue; }
        const e = buf.indexOf("</row>", gt);
        if (e < 0) { from = s; break; }
        parseRow(tag, buf.slice(gt + 1, e));
        from = e + 6;
      }
      buf = buf.slice(from);
    }
    await Zip.streamEntry(book.zip, sheetPath, async chunk => {
      read += chunk.length;
      buf += dec.decode(chunk, { stream: true });
      take(false);
      if (onProgress) await onProgress(read, entry.size, rows);
    });
    buf += dec.decode();
    take(true);
    return { rows, uncompressed: entry.size };
  }

  return { openWorkbook, readSheet, sharedStrings, colIndex, textOf, unescapeXml };
}
if (typeof module !== "undefined") module.exports = LensXlsxModule;

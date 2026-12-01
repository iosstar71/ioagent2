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
    // 빠른 길: <t>글자</t> 하나뿐인 경우 (대부분)
    if (xml.charCodeAt(0) === 60 && xml.charCodeAt(1) === 116) {
      const gt = xml.indexOf(">");
      const end = xml.length - 4;
      if (gt > 0 && xml.charCodeAt(gt - 1) !== 47 && xml.lastIndexOf("</t>") === end && xml.indexOf("<", gt) === end) {
        const raw = xml.slice(gt + 1, end);
        return raw.indexOf("&") < 0 && raw.indexOf("_x") < 0 ? raw : unescapeOoxml(unescapeXml(raw));
      }
    }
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

  // 따옴표 속성 빠르게 찾기 (key 는 ' r="' 처럼 앞 공백 포함) — 못 찾으면 정규식으로 한 번 더
  function attrQ(tag, key, name) {
    const i = tag.indexOf(key);
    if (i >= 0) { const st = i + key.length; return tag.slice(st, tag.indexOf('"', st)); }
    return tag.indexOf(name + "=") >= 0 ? attr(tag, name) : null;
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
          const gt = buf.indexOf(">", s);
          if (gt < 0) { from = s; break; }
          if (buf.charCodeAt(gt - 1) === 47) { out.push(""); from = gt + 1; continue; }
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
    function parseRow(rowTag, inner) {
      const rAttr = attrQ(rowTag, ' r="', "r");
      const rowNo = rAttr ? parseInt(rAttr, 10) : lastRow + 1;
      lastRow = rowNo;
      const cells = [];
      let p = 0, seq = 0;
      const n = inner.length;
      while (p < n) {
        const s = inner.indexOf("<c", p);
        if (s < 0) break;
        const ch = inner.charCodeAt(s + 2);
        if (ch !== 32 && ch !== 62 && ch !== 47 && ch !== 9 && ch !== 10 && ch !== 13) { p = s + 2; continue; }
        const gt = inner.indexOf(">", s);
        if (gt < 0) break;
        const selfClose = inner.charCodeAt(gt - 1) === 47;
        const a = inner.slice(s + 2, selfClose ? gt - 1 : gt);
        const ref = attrQ(a, ' r="', "r");
        const ci = ref ? colIndex(ref) : seq;
        seq = ci + 1;
        if (selfClose) { p = gt + 1; continue; }
        const e = inner.indexOf("</c>", gt);
        if (e < 0) break;
        p = e + 4;
        const t = attrQ(a, ' t="', "t");
        let val;
        if (t === "inlineStr") val = textOf(inner.slice(gt + 1, e).replace(/^\s*<is>|<\/is>\s*$/g, ""));
        else {
          const vs = inner.indexOf("<v", gt);
          if (vs < 0 || vs > e) continue;
          const vgt = inner.indexOf(">", vs);
          if (inner.charCodeAt(vgt - 1) === 47) continue;
          const v = inner.slice(vgt + 1, inner.indexOf("</v>", vgt));
          if (t === null || t === "n") { const num = +v; val = v !== "" && num === num ? num : unescapeXml(v); }
          else if (t === "s") val = ss[+v];
          else if (t === "str") val = unescapeOoxml(unescapeXml(v));
          else if (t === "b") val = v === "1";
          else val = unescapeXml(v);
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

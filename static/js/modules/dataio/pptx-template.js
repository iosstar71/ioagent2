// =============================================================================
// 파워포인트 양식(템플릿) 채우기 (PptxTemplate) — 회사 양식 PPTX의 {{자리표시}}에 값을 채워 새 .pptx 생성
// -----------------------------------------------------------------------------
//  - 외부 라이브러리 없음 (순수 JS ZIP/Unzip + OOXML 처리, xlsx-template.js와 동일한 폐쇄망 호환 구조)
//  - PowerPoint 특유의 <a:r> 텍스트 런 쪼개짐을 문단(<a:p>) 단위로 병합해 {{키}} 정확 치환
//  - 표 행(<a:tr>) 안에 {{목록.필드}}가 있으면 항목 수만큼 행을 복제(슬라이드당 최대 MAX_TABLE_ROWS행)
// =============================================================================
var PptxTemplate = (function () {
  "use strict";
  const enc = new TextEncoder(), dec = new TextDecoder();
  const MAX_TABLE_ROWS = 12;

  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = b => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  function zip(files) {
    const parts = [], central = [];
    let offset = 0;
    files.forEach(f => {
      const name = enc.encode(f.name);
      const data = typeof f.data === "string" ? enc.encode(f.data) : f.data;
      const crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    });
    const size = central.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, size, true); e.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    });
  }

  async function inflateRaw(data) {
    const ds = new DecompressionStream("deflate-raw");
    const out = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(out);
  }

  async function unzip(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65558); i--) {
      if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd === -1) throw new Error("유효한 PPTX(ZIP) 파일이 아닙니다.");
    const cdSize = v.getUint32(eocd + 12, true);
    const cdOff = v.getUint32(eocd + 16, true);
    const entries = [];
    let p = cdOff;
    const end = cdOff + cdSize;
    while (p < end) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const method = v.getUint16(p + 10, true);
      const compSize = v.getUint32(p + 20, true);
      const nameLen = v.getUint16(p + 28, true);
      const extraLen = v.getUint16(p + 30, true);
      const commLen = v.getUint16(p + 32, true);
      const locOff = v.getUint32(p + 42, true);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
      const locNameLen = v.getUint16(locOff + 26, true);
      const locExtraLen = v.getUint16(locOff + 28, true);
      const dataStart = locOff + 30 + locNameLen + locExtraLen;
      const raw = b.subarray(dataStart, dataStart + compSize);
      let data;
      if (method === 0) data = raw.slice();
      else if (method === 8) data = await inflateRaw(raw);
      else throw new Error("지원하지 않는 압축 방식입니다: " + method);
      entries.push({ name, data });
      p += 46 + nameLen + extraLen + commLen;
    }
    return entries;
  }

  const xmlEsc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  const xmlUnesc = s => String(s == null ? "" : s)
    .replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<").replace(/&amp;/g, "&");

  // 문단(<a:p>) 내부의 쪼개진 <a:r> 텍스트 런을 병합해 {{...}} 치환 수행
  function replaceParagraphRuns(paraXml, resolver) {
    const tMatches = [...paraXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)];
    if (!tMatches.length) return paraXml;
    const joined = tMatches.map(m => xmlUnesc(m[1])).join("");
    if (joined.indexOf("{{") === -1) return paraXml;
    const replaced = joined.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, key) => {
      const val = resolver(key.trim());
      return val === undefined ? "" : String(val);
    });
    if (replaced === joined) return paraXml;
    // 첫 번째 <a:t>에 치환된 전체 텍스트를 넣고, 나머지 <a:t>는 비워 첫 런의 <a:rPr> 서식을 100% 유지
    let idx = 0;
    return paraXml.replace(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g, (full) => {
      const i = idx++;
      if (i === 0) return `<a:t xml:space="preserve">${xmlEsc(replaced)}</a:t>`;
      return `<a:t></a:t>`;
    });
  }

  function replaceXmlText(xml, resolver) {
    return xml.replace(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g, pXml => replaceParagraphRuns(pXml, resolver));
  }

  // 표 행(<a:tr>) 안에 {{목록.필드}}가 있으면 해당 목록 크기만큼 행을 복제
  function expandTableRows(slideXml, values) {
    return slideXml.replace(/<a:tr\b[^>]*>[\s\S]*?<\/a:tr>/g, trXml => {
      // 문단 단위로 텍스트를 모아 {{list.field}} 패턴 탐지
      const allText = [...trXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map(m => xmlUnesc(m[1])).join("");
      const m = allText.match(/\{\{\s*([^.{}\s]+)\.([^{}\s]+)\s*\}\}/);
      if (!m) return trXml;
      const listKey = m[1];
      const arr = Array.isArray(values[listKey]) ? values[listKey] : [];
      const rows = arr.slice(0, MAX_TABLE_ROWS);
      if (!rows.length) {
        // 항목이 0건이면 1줄을 빈 값("-" 또는 "")으로 남겨 표 구조 유지
        return replaceXmlText(trXml, k => {
          if (k.startsWith(listKey + ".")) return "-";
          return values[k] !== undefined ? values[k] : "";
        });
      }
      return rows.map(item => replaceXmlText(trXml, k => {
        if (k.startsWith(listKey + ".")) {
          const fld = k.slice(listKey.length + 1);
          return item && item[fld] !== undefined ? item[fld] : "";
        }
        return values[k] !== undefined ? values[k] : "";
      })).join("");
    });
  }

  async function inspectKeys(buf) {
    const entries = await unzip(buf);
    const keys = new Set();
    entries.forEach(e => {
      if (!/^ppt\/slides\/slide\d+\.xml$/i.test(e.name)) return;
      const xml = dec.decode(e.data);
      const paras = xml.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) || [];
      paras.forEach(pXml => {
        const txt = [...pXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map(m => xmlUnesc(m[1])).join("");
        let m;
        const rx = /\{\{\s*([^{}]+?)\s*\}\}/g;
        while ((m = rx.exec(txt)) !== null) keys.add(m[1].trim());
      });
    });
    return Array.from(keys);
  }

  async function fill(buf, values) {
    const entries = await unzip(buf);
    const outFiles = entries.map(e => {
      if (/^ppt\/slides\/slide\d+\.xml$/i.test(e.name)) {
        let xml = dec.decode(e.data);
        xml = expandTableRows(xml, values || {});
        xml = replaceXmlText(xml, k => (values && values[k] !== undefined ? values[k] : ""));
        return { name: e.name, data: enc.encode(xml) };
      }
      return e;
    });
    return { blob: zip(outFiles), slideCount: entries.filter(e => /^ppt\/slides\/slide\d+\.xml$/i.test(e.name)).length };
  }

  return { fill, inspectKeys, unzip, zip, xmlEsc, MAX_TABLE_ROWS };
})();
window.PptxTemplate = PptxTemplate;

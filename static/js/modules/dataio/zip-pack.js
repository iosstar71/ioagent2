// =============================================================================
// ZipPack — 내려받기 직전에 엑셀 · 워드 · PPT(zip) 파일을 압축
//  - 프로그램이 만드는 zip(ExcelSync._createZipBlob · XlsxTemplate · PptxTemplate)은 압축 없이(Store) 만든다.
//    만드는 코드는 동기라 그대로 두고, 파일을 PC 에 내려 줄 때(ExcelSync._triggerDownload) 한 번에 압축한다.
//  - 브라우저 내장 CompressionStream("deflate-raw") 사용 — 외부 라이브러리 없음, CSP 그대로
//  - 1KB 미만 · 줄지 않는 부분(그림 등)은 압축하지 않음. 모르는 형식이면 원래 파일을 그대로 돌려줌
// =============================================================================
var ZipPack = {
  MIN: 1024,

  supported() { return typeof CompressionStream !== "undefined"; },

  async _deflate(bytes) {
    const cs = new CompressionStream("deflate-raw");
    const out = new Response(new Blob([bytes]).stream().pipeThrough(cs));
    return new Uint8Array(await out.arrayBuffer());
  },

  // 압축 없이 만든 zip 의 항목 목록 (모두 Store 이고 형식이 단순할 때만, 아니면 null)
  _entries(buf) {
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const n = buf.length;
    if (n < 22 || v.getUint32(0, true) !== 0x04034b50) return null;
    const e = n - 22;   // 주석 없는 끝 레코드만 (프로그램이 만든 zip)
    if (v.getUint32(e, true) !== 0x06054b50) return null;
    const count = v.getUint16(e + 10, true), cdSize = v.getUint32(e + 12, true), cdOff = v.getUint32(e + 16, true);
    if (cdOff + cdSize !== e) return null;
    const list = [];
    let p = cdOff;
    for (let i = 0; i < count; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) return null;
      const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true);
      const size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true);
      const extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      if (method !== 0 || (flags & 0x0008) || v.getUint32(p + 24, true) !== size) return null;
      if (v.getUint32(off, true) !== 0x04034b50) return null;
      const dataAt = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      list.push({
        flags, time: v.getUint16(p + 12, true), date: v.getUint16(p + 14, true), crc: v.getUint32(p + 16, true), size,
        name: buf.subarray(p + 46, p + 46 + nameLen), data: buf.subarray(dataAt, dataAt + size)
      });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return list;
  },

  // zip Blob → 압축한 zip Blob. 압축할 수 없으면 받은 Blob 그대로
  async compress(blob) {
    if (!this.supported() || !blob || blob.size < 22) return blob;
    try {
      const buf = new Uint8Array(await blob.arrayBuffer());
      const list = this._entries(buf);
      if (!list) return blob;
      const packed = await Promise.all(list.map(async en => {
        if (en.size < this.MIN) return null;
        const z = await this._deflate(en.data);
        return z.length < en.size ? z : null;
      }));
      if (packed.every(z => !z)) return blob;
      const parts = [], central = [];
      let offset = 0;
      list.forEach((en, i) => {
        const z = packed[i], data = z || en.data, method = z ? 8 : 0;
        const h = new DataView(new ArrayBuffer(30));
        h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, en.flags, true); h.setUint16(8, method, true);
        h.setUint16(10, en.time, true); h.setUint16(12, en.date, true);
        h.setUint32(14, en.crc, true); h.setUint32(18, data.length, true); h.setUint32(22, en.size, true); h.setUint16(26, en.name.length, true);
        parts.push(new Uint8Array(h.buffer), en.name, data);
        const c = new DataView(new ArrayBuffer(46));
        c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, en.flags, true); c.setUint16(10, method, true);
        c.setUint16(12, en.time, true); c.setUint16(14, en.date, true);
        c.setUint32(16, en.crc, true); c.setUint32(20, data.length, true); c.setUint32(24, en.size, true); c.setUint16(28, en.name.length, true);
        c.setUint32(42, offset, true);
        central.push(new Uint8Array(c.buffer), en.name);
        offset += 30 + en.name.length + data.length;
      });
      const cdSize = central.reduce((a, b) => a + b.length, 0);
      const e = new DataView(new ArrayBuffer(22));
      e.setUint32(0, 0x06054b50, true); e.setUint16(8, list.length, true); e.setUint16(10, list.length, true);
      e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
      return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: blob.type });
    } catch (err) {
      console.warn("[ZipPack] compress failed, saving uncompressed", err);
      return blob;
    }
  }
};
if (typeof window !== "undefined") window.ZipPack = ZipPack;
if (typeof module !== "undefined" && module.exports) module.exports = ZipPack;

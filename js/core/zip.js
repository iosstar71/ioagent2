// =============================================================================
// IOSTAR-Lens — ZIP 읽기 (xlsx 는 ZIP 묶음)
//  - 파일 전체를 메모리에 올리지 않고 File.slice 로 필요한 부분만 읽음
//  - 압축 풀기: 브라우저 DecompressionStream("deflate-raw") 를 먼저 쓰고,
//    없는 브라우저(예전 Chrome · Edge)에서는 아래 자체 inflate 로 한 번에 품
//  - 공장 함수(factory) 모양: 화면 · Web Worker · node 시험에서 같은 코드를 씀
// =============================================================================
function LensZipModule() {
  "use strict";

  // 읽을 수 없는 파일 — 화면에는 원인을 추정하지 않고 한 문장만 보여 줌
  function Unreadable(detail) {
    const e = new Error("UNREADABLE");
    e.code = "UNREADABLE";
    e.detail = detail || "";
    return e;
  }

  // ---------------------------------------------------------------------------
  // 자체 inflate (RFC 1951) — DecompressionStream 이 없을 때만 씀
  // ---------------------------------------------------------------------------
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function buildTree(lengths, n) {
    const counts = new Uint16Array(16), offs = new Uint16Array(16), symbols = new Uint16Array(n);
    for (let i = 0; i < n; i++) counts[lengths[i]]++;
    counts[0] = 0;
    for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
    for (let i = 0; i < n; i++) if (lengths[i]) symbols[offs[lengths[i]]++] = i;
    return { counts, symbols };
  }

  function inflateRawSync(src) {
    let pos = 0, bitBuf = 0, bitCnt = 0;
    let out = new Uint8Array(Math.max(1024, src.length * 4)), outLen = 0;
    function need(n) {
      if (outLen + n <= out.length) return;
      let size = out.length * 2;
      while (size < outLen + n) size *= 2;
      const o = new Uint8Array(size); o.set(out.subarray(0, outLen)); out = o;
    }
    function bits(n) {
      while (bitCnt < n) {
        if (pos >= src.length) throw Unreadable("inflate: end of data");
        bitBuf |= src[pos++] << bitCnt; bitCnt += 8;
      }
      const v = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n; bitCnt -= n;
      return v;
    }
    function decode(t) {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len < 16; len++) {
        code |= bits(1);
        const count = t.counts[len];
        if (code - count < first) return t.symbols[index + (code - first)];
        index += count; first += count; first <<= 1; code <<= 1;
      }
      throw Unreadable("inflate: bad code");
    }
    const fixedL = new Uint8Array(288);
    for (let i = 0; i < 144; i++) fixedL[i] = 8;
    for (let i = 144; i < 256; i++) fixedL[i] = 9;
    for (let i = 256; i < 280; i++) fixedL[i] = 7;
    for (let i = 280; i < 288; i++) fixedL[i] = 8;
    const fixedLT = buildTree(fixedL, 288);
    const fixedDT = buildTree(new Uint8Array(30).fill(5), 30);

    let last = 0;
    while (!last) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        bitBuf = 0; bitCnt = 0;
        if (pos + 4 > src.length) throw Unreadable("inflate: stored header");
        const len = src[pos] | (src[pos + 1] << 8); pos += 4;
        need(len); out.set(src.subarray(pos, pos + len), outLen); outLen += len; pos += len;
        continue;
      }
      let lt, dt;
      if (type === 1) { lt = fixedLT; dt = fixedDT; }
      else if (type === 2) {
        const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        const cl = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) cl[CLORDER[i]] = bits(3);
        const clt = buildTree(cl, 19);
        const lens = new Uint8Array(hlit + hdist);
        for (let i = 0; i < hlit + hdist;) {
          const sym = decode(clt);
          if (sym < 16) lens[i++] = sym;
          else {
            let rep = 0, val = 0;
            if (sym === 16) { val = lens[i - 1]; rep = 3 + bits(2); }
            else if (sym === 17) rep = 3 + bits(3);
            else rep = 11 + bits(7);
            while (rep--) lens[i++] = val;
          }
        }
        lt = buildTree(lens.subarray(0, hlit), hlit);
        dt = buildTree(lens.subarray(hlit), hdist);
      } else throw Unreadable("inflate: bad block type");
      for (;;) {
        const sym = decode(lt);
        if (sym < 256) { need(1); out[outLen++] = sym; continue; }
        if (sym === 256) break;
        const li = sym - 257;
        const len = LBASE[li] + bits(LEXT[li]);
        const di = decode(dt);
        const dist = DBASE[di] + bits(DEXT[di]);
        need(len);
        for (let k = 0; k < len; k++) { out[outLen] = out[outLen - dist]; outLen++; }
      }
    }
    return out.subarray(0, outLen);
  }

  // ---------------------------------------------------------------------------
  // ZIP 목록 읽기
  // ---------------------------------------------------------------------------
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216; }

  async function bytesOf(blob, start, end) {
    return new Uint8Array(await blob.slice(start, end).arrayBuffer());
  }

  async function signature(blob) {
    const b = await bytesOf(blob, 0, 8);
    return Array.from(b).map(x => x.toString(16).padStart(2, "0")).join("");
  }

  async function openZip(blob) {
    if (blob.size < 22) throw Unreadable("too small");
    const sig = await signature(blob);
    if (!sig.startsWith("504b0304")) throw Unreadable("not a zip: " + sig);
    const tailStart = Math.max(0, blob.size - 65557);
    const tail = await bytesOf(blob, tailStart, blob.size);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) { eocd = i; break; }
    }
    if (eocd < 0) throw Unreadable("no end of central directory");
    const count = u16(tail, eocd + 10);
    const cdSize = u32(tail, eocd + 12);
    const cdOff = u32(tail, eocd + 16);
    if (cdOff + cdSize > blob.size) throw Unreadable("bad central directory");
    const cd = await bytesOf(blob, cdOff, cdOff + cdSize);
    const entries = {};
    const dec = new TextDecoder("utf-8");
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (u32(cd, p) !== 0x02014b50) throw Unreadable("bad central entry");
      const flags = u16(cd, p + 8);
      const method = u16(cd, p + 10);
      const compSize = u32(cd, p + 20);
      const size = u32(cd, p + 24);
      const nameLen = u16(cd, p + 28), extraLen = u16(cd, p + 30), commentLen = u16(cd, p + 32);
      const localOff = u32(cd, p + 42);
      const name = dec.decode(cd.subarray(p + 46, p + 46 + nameLen));
      entries[name] = { name, flags, method, compSize, size, localOff };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return { blob, entries };
  }

  async function dataRange(zip, entry) {
    if (entry.flags & 1) throw Unreadable("encrypted entry");
    const h = await bytesOf(zip.blob, entry.localOff, entry.localOff + 30);
    if (u32(h, 0) !== 0x04034b50) throw Unreadable("bad local header");
    const start = entry.localOff + 30 + u16(h, 26) + u16(h, 28);
    return [start, start + entry.compSize];
  }

  function hasNativeInflate() {
    try { new DecompressionStream("deflate-raw"); return true; } catch (e) { return false; }
  }

  // 항목 하나를 바이트 조각 스트림으로 — onChunk(Uint8Array) 를 차례로 부름
  async function streamEntry(zip, name, onChunk) {
    const entry = zip.entries[name];
    if (!entry) throw Unreadable("missing entry " + name);
    const [s, e] = await dataRange(zip, entry);
    const part = zip.blob.slice(s, e);
    if (entry.method === 0) {
      const reader = part.stream().getReader();
      for (;;) { const r = await reader.read(); if (r.done) break; await onChunk(r.value); }
      return;
    }
    if (entry.method !== 8) throw Unreadable("method " + entry.method);
    if (hasNativeInflate()) {
      // 압축 풀기 오류만 "읽을 수 없음"으로 — onChunk 가 던진 것(읽기 멈춤 등)은 그대로 넘김
      const reader = part.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      for (;;) {
        let r;
        try { r = await reader.read(); } catch (err) { throw Unreadable("inflate failed"); }
        if (r.done) break;
        try { await onChunk(r.value); } catch (err) { reader.cancel().catch(() => {}); throw err; }
      }
      return;
    }
    const raw = new Uint8Array(await part.arrayBuffer());
    const out = inflateRawSync(raw);
    const STEP = 1 << 20;
    for (let i = 0; i < out.length; i += STEP) await onChunk(out.subarray(i, Math.min(out.length, i + STEP)));
  }

  async function readText(zip, name) {
    const parts = [];
    let total = 0;
    await streamEntry(zip, name, c => { parts.push(c.slice ? c.slice() : c); total += c.length; });
    const all = new Uint8Array(total);
    let o = 0;
    for (const c of parts) { all.set(c, o); o += c.length; }
    return new TextDecoder("utf-8").decode(all);
  }

  return { openZip, streamEntry, readText, inflateRawSync, hasNativeInflate, signature, Unreadable };
}
if (typeof module !== "undefined") module.exports = LensZipModule;

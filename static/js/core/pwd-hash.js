// =============================================================================
// 암호 저장 형식 (SimpleL — 브라우저에 저장하는 멤버 암호)
// -----------------------------------------------------------------------------
//  화면이 만드는 1차 해시(AuthManager.hashPassword = SHA-256(암호 + SALT), Workgroup 서버로 보내는 값과 같음)를
//  저장할 때 다시 PBKDF2-HMAC-SHA256(사용자마다 무작위 salt)으로 감쌈: "pbkdf2$<반복>$<salt 16진>$<값 16진>"
//  예전 형식(1차 해시 64자 그대로)도 맞는지 볼 수 있고, 맞으면 로그인 때 새 형식으로 바꿔 저장 (AuthManager._verifyLocal)
//  http 주소처럼 crypto.subtle 이 없는 곳에서도 같은 값이 나오도록 순수 JS 구현을 함께 둠 (단위 시험이 둘을 비교)
// =============================================================================
var PwdHash = {
  ITER: 100000,
  RX: /^pbkdf2\$(\d+)\$([0-9a-f]{32})\$([0-9a-f]{64})$/,
  isLegacy(s) { return /^[0-9a-f]{64}$/.test(String(s || "")); },
  isValid(s) { return this.isLegacy(s) || this.RX.test(String(s || "")); },

  _hex(b) { return Array.from(b, x => x.toString(16).padStart(2, "0")).join(""); },
  _unhex(h) { const o = new Uint8Array(h.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(h.substr(i * 2, 2), 16); return o; },
  _utf8(s) { return new TextEncoder().encode(String(s)); },

  // ---- 순수 JS SHA-256 (HMAC 의 안 · 밖 상태를 미리 계산해 반복마다 압축 2번) ----
  _K: new Int32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]),
  _IV: [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19],

  // 상태 st(8 워드)에 64바이트 블록 하나(16 워드 w)를 더함
  _compress(st, w, W) {
    const K = this._K;
    for (let i = 0; i < 16; i++) W[i] = w[i];
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15], b = W[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let a = st[0], b = st[1], c = st[2], d = st[3], e = st[4], f = st[5], g = st[6], h = st[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    st[0] = (st[0] + a) | 0; st[1] = (st[1] + b) | 0; st[2] = (st[2] + c) | 0; st[3] = (st[3] + d) | 0;
    st[4] = (st[4] + e) | 0; st[5] = (st[5] + f) | 0; st[6] = (st[6] + g) | 0; st[7] = (st[7] + h) | 0;
  },
  _words(bytes, off, w) {
    for (let i = 0; i < 16; i++) { const o = off + i * 4; w[i] = (bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]; }
    return w;
  },
  _bytes(st) {
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) { out[i * 4] = st[i] >>> 24; out[i * 4 + 1] = (st[i] >>> 16) & 255; out[i * 4 + 2] = (st[i] >>> 8) & 255; out[i * 4 + 3] = st[i] & 255; }
    return out;
  },
  // SHA-256: init 상태에서 시작 (prefixLen = 이미 처리한 앞부분 바이트 수 — HMAC 용)
  _sha256(bytes, init, prefixLen) {
    const st = Int32Array.from(init || this._IV), W = new Int32Array(64), w = new Int32Array(16);
    const total = Math.ceil((bytes.length + 9) / 64) * 64, buf = new Uint8Array(total);
    buf.set(bytes); buf[bytes.length] = 0x80;
    const bits = (bytes.length + (prefixLen || 0)) * 8;
    buf[total - 4] = (bits >>> 24) & 255; buf[total - 3] = (bits >>> 16) & 255; buf[total - 2] = (bits >>> 8) & 255; buf[total - 1] = bits & 255;
    for (let o = 0; o < total; o += 64) this._compress(st, this._words(buf, o, w), W);
    return this._bytes(st);
  },
  // PBKDF2-HMAC-SHA256, 결과 32바이트 (순수 JS)
  pbkdf2Js(pwdBytes, salt, iter) {
    const k = new Uint8Array(64);
    k.set(pwdBytes.length > 64 ? this._sha256(pwdBytes) : pwdBytes);
    const W = new Int32Array(64), w = new Int32Array(16);
    const padded = x => { const b = new Uint8Array(64); for (let i = 0; i < 64; i++) b[i] = k[i] ^ x; return b; };
    const ist = Int32Array.from(this._IV); this._compress(ist, this._words(padded(0x36), 0, w), W);
    const ost = Int32Array.from(this._IV); this._compress(ost, this._words(padded(0x5c), 0, w), W);
    // U1 = HMAC(salt || INT(1))
    const msg = new Uint8Array(salt.length + 4); msg.set(salt); msg[salt.length + 3] = 1;
    const u1 = this._sha256(this._sha256(msg, ist, 64), ost, 64);
    const uw = new Int32Array(8);
    for (let i = 0; i < 8; i++) uw[i] = (u1[i * 4] << 24) | (u1[i * 4 + 1] << 16) | (u1[i * 4 + 2] << 8) | u1[i * 4 + 3];
    const tw = Int32Array.from(uw), blk = new Int32Array(16), st = new Int32Array(8);
    // 다음 반복부터: 32바이트 입력 = 패딩까지 블록 하나 (앞 64바이트는 안 · 밖 상태에 이미 들어 있음)
    for (let n = 1; n < iter; n++) {
      for (let i = 0; i < 8; i++) blk[i] = uw[i];
      blk[8] = 0x80000000; for (let i = 9; i < 15; i++) blk[i] = 0; blk[15] = (64 + 32) * 8;
      st.set(ist); this._compress(st, blk, W);
      for (let i = 0; i < 8; i++) blk[i] = st[i];
      st.set(ost); this._compress(st, blk, W);
      for (let i = 0; i < 8; i++) { uw[i] = st[i]; tw[i] ^= st[i]; }
    }
    return this._bytes(tw);
  },
  // crypto.subtle 이 있으면 그것으로, 없으면 순수 JS (같은 값)
  async pbkdf2(pwdStr, salt, iter) {
    const pwd = this._utf8(pwdStr);
    const subtle = typeof crypto !== "undefined" && crypto.subtle;
    if (subtle) {
      try {
        const key = await subtle.importKey("raw", pwd, "PBKDF2", false, ["deriveBits"]);
        return new Uint8Array(await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
      } catch (e) { console.warn("[PwdHash] subtle PBKDF2 unavailable, using JS", e); }
    }
    return this.pbkdf2Js(pwd, salt, iter);
  },
  // 1차 해시 → 저장 형식
  async make(clientHash, iter) {
    const n = iter || this.ITER, salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    return `pbkdf2$${n}$${this._hex(salt)}$${this._hex(await this.pbkdf2(clientHash, salt, n))}`;
  },
  // 1차 해시가 저장값과 맞는지 (예전 형식 포함)
  async match(clientHash, stored) {
    const s = String(stored || "");
    if (this.isLegacy(s)) return s === clientHash;
    const m = this.RX.exec(s);
    if (!m) return false;
    return this._hex(await this.pbkdf2(clientHash, this._unhex(m[2]), parseInt(m[1], 10))) === m[3];
  }
};
if (typeof window !== "undefined") window.PwdHash = PwdHash;
if (typeof module !== "undefined") module.exports = PwdHash;

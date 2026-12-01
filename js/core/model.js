// =============================================================================
// IOSTAR-Lens — 자료 모델: 실적 표 + 기준 표를 관계로 조합 (DOM 없음, Worker · 시험 공용)
//  - 관계 하나 = 찾기 배열 하나 (실적 행 → 기준 표 행 번호, 못 찾으면 -1)
//  - 기준 표 열은 실적 표에 복사하지 않고 "가상 열"로 — 처음 쓸 때 한 번 만들어 둠
//  - 기준 표 키 중복이면 그 관계는 쓰지 않음(숫자가 두 번 셈해지므로), 조합 결과가 크면 경고만 하고 조합하지 않음
// =============================================================================
function LensModelModule() {
  "use strict";
  const MISSING = "(기준 없음)";
  // 조합 크기 한도 — 넘으면 조합하지 않고 경고 (브라우저 한 탭 메모리 기준, docs/DESIGN.md 9)
  const LIMITS = { baseRows: 3000000, masterRows: 1000000, extraBytes: 400 * 1048576 };

  function normKey(s, match) {
    let k = s == null ? "" : String(s).trim();
    if (match && match.ignoreCase) k = k.toUpperCase();
    if (match && match.zeroPad && /^\d+$/.test(k)) k = k.replace(/^0+(?=\d)/, "");
    return k;
  }

  function colOf(table, name) { return table.columns.find(c => c.name === name); }

  // 행 i 의 키 글자 (여러 열이면 \u0001 로 이음). 빈 키 → null
  function keyReader(table, names, match) {
    const cols = names.map(n => colOf(table, n));
    if (cols.some(c => !c)) return null;
    const one = (c, i) => {
      if (c.kind === "dict") { const k = c.data[i]; return k < 0 ? "" : c.dict[k]; }
      const v = c.data[i];
      return v === v ? String(v) : "";
    };
    return i => {
      let parts = "", any = false;
      for (let j = 0; j < cols.length; j++) {
        const v = normKey(one(cols[j], i), match);
        if (v !== "") any = true;
        parts += (j ? "\u0001" : "") + v;
      }
      return any ? parts : null;
    };
  }

  // 관계 하나 만들기 + 확인 결과
  function relate(src, srcCols, dst, dstCols, match) {
    const out = { ok: false, errors: [], matched: 0, total: src.rowCount, blank: 0, missing: [], dupKeys: [], unusedTarget: 0, map: null };
    if (srcCols.length !== dstCols.length || !srcCols.length) { out.errors.push("연결할 열 수가 맞지 않습니다."); return out; }
    const sk = keyReader(src, srcCols, match), dk = keyReader(dst, dstCols, match);
    if (!sk) { out.errors.push("실적 쪽 열을 찾을 수 없습니다: " + srcCols.join(", ")); return out; }
    if (!dk) { out.errors.push("기준 쪽 키 열을 찾을 수 없습니다: " + dstCols.join(", ")); return out; }
    const index = new Map();
    const dupCount = new Map();
    for (let r = 0; r < dst.rowCount; r++) {
      const k = dk(r);
      if (k === null) continue;
      if (index.has(k)) dupCount.set(k, (dupCount.get(k) || 1) + 1);
      else index.set(k, r);
    }
    if (dupCount.size) {
      out.dupKeys = Array.from(dupCount.entries()).slice(0, 20).map(([k, n]) => ({ key: k.split("\u0001").join(" / "), count: n }));
      out.errors.push("기준 표에 같은 키가 여러 번 있습니다 (" + dupCount.size + "개) — 숫자가 두 번 셈해지므로 이 관계는 쓰지 않습니다.");
      return out;
    }
    const map = new Int32Array(src.rowCount);
    const used = new Uint8Array(dst.rowCount);
    const miss = new Map();
    // 실적 키가 사전 열 하나면 사전 크기만큼만 찾음 (50만 행이어도 사전은 수천)
    const single = srcCols.length === 1 && colOf(src, srcCols[0]).kind === "dict" ? colOf(src, srcCols[0]) : null;
    let cache = null;
    if (single) {
      cache = new Int32Array(single.dict.length);
      for (let k = 0; k < single.dict.length; k++) {
        const key = normKey(single.dict[k], match);
        const r = key === "" ? -2 : index.has(key) ? index.get(key) : -1;
        cache[k] = r;
      }
    }
    for (let i = 0; i < src.rowCount; i++) {
      let r;
      if (single) { const c = single.data[i]; r = c < 0 ? -2 : cache[c]; }
      else { const k = sk(i); r = k === null ? -2 : index.has(k) ? index.get(k) : -1; }
      if (r === -2) { out.blank++; map[i] = -1; continue; }
      map[i] = r;
      if (r >= 0) { out.matched++; used[r] = 1; continue; }
      const k = single ? normKey(single.dict[single.data[i]], match) : sk(i);
      const m = miss.get(k);
      if (m) m.count++; else miss.set(k, { key: k.split("\u0001").join(" / "), count: 1, firstRow: src.rowNos ? src.rowNos[i] : i + 1 });
    }
    for (let r = 0; r < dst.rowCount; r++) if (!used[r]) out.unusedTarget++;
    out.missing = Array.from(miss.values()).sort((a, b) => b.count - a.count).slice(0, 50);
    out.missingKinds = miss.size;
    out.map = map;
    out.ok = true;
    return out;
  }

  // 모델 적용: tables = { 별칭: table }, model = { relations, base }
  //  반환: { view, checks, estimate, tooBig, reasons }
  function apply(model, tables, limits) {
    const L = Object.assign({}, LIMITS, limits || {});
    const base = model.base;
    const bt = tables[base];
    if (!bt) throw new Error("기준 실적 표(" + base + ")가 엔진에 없습니다.");
    const checks = [];
    const edges = [];
    (model.relations || []).forEach((rel, ri) => {
      const s = tables[rel.from.table], d = tables[rel.to.table];
      if (!s || !d) { checks.push({ i: ri, rel, ok: false, errors: ["표를 찾을 수 없습니다: " + (!s ? rel.from.table : rel.to.table)] }); return; }
      const r = relate(s, rel.from.cols, d, rel.to.cols, rel.match || {});
      checks.push(Object.assign({ i: ri, rel }, r, { map: undefined }));
      if (r.ok) edges.push({ from: rel.from.table, to: rel.to.table, map: r.map });
    });
    // 기준 실적 표에서 닿는 표와 찾기 배열 (기준 → 기준 여러 단계)
    const reach = new Map(); // 별칭 → base 행 → 그 표 행
    const queue = [base];
    const seen = new Set([base]);
    while (queue.length) {
      const a = queue.shift();
      edges.filter(e => e.from === a && !seen.has(e.to)).forEach(e => {
        let m;
        if (a === base) m = e.map;
        else {
          const prev = reach.get(a);
          m = new Int32Array(bt.rowCount);
          for (let i = 0; i < m.length; i++) { const p = prev[i]; m[i] = p < 0 ? -1 : e.map[p]; }
        }
        reach.set(e.to, m);
        seen.add(e.to);
        queue.push(e.to);
      });
    }
    // 크기 확인
    let vcols = 0;
    reach.forEach((m, alias) => { vcols += tables[alias].columns.length; });
    const extra = bt.rowCount * 4 * (reach.size + vcols);
    const reasons = [];
    if (bt.rowCount > L.baseRows) reasons.push("기준 실적 표가 " + bt.rowCount.toLocaleString() + "행으로 한도(" + L.baseRows.toLocaleString() + "행)를 넘습니다.");
    reach.forEach((m, alias) => { if (tables[alias].rowCount > L.masterRows) reasons.push("기준 표 '" + alias + "' 가 " + tables[alias].rowCount.toLocaleString() + "행으로 기준 표 한도(" + L.masterRows.toLocaleString() + "행)를 넘습니다. 실적 표끼리는 조합하지 않습니다."); });
    if (extra > L.extraBytes) reasons.push("조합에 필요한 메모리가 약 " + Math.round(extra / 1048576) + "MB 로 한도(" + Math.round(L.extraBytes / 1048576) + "MB)를 넘습니다.");
    const estimate = { rows: bt.rowCount, tables: reach.size, virtualColumns: vcols, extraBytes: extra };
    if (reasons.length) return { view: null, checks, estimate, tooBig: true, reasons };
    // 보기 표: 기준 실적 표 열 + 닿는 기준 표 열 (이름 = 별칭.열)
    const columns = bt.columns.map(c => Object.assign({}, c, { name: base + "." + c.name, table: base, source: c.name }));
    reach.forEach((m, alias) => {
      tables[alias].columns.forEach(c => {
        const v = { name: alias + "." + c.name, role: c.role, type: c.type, kind: c.kind, table: alias, source: c.name, virtual: true };
        if (c.kind === "dict") v.dict = c.dict.concat([MISSING]);
        let cache = null;
        Object.defineProperty(v, "data", {
          enumerable: true,
          get() {
            if (cache) return cache;
            const n = bt.rowCount;
            if (c.kind === "dict") {
              cache = new Int32Array(n);
              const miss = c.dict.length;
              for (let i = 0; i < n; i++) { const r = m[i]; cache[i] = r < 0 ? miss : c.data[r]; }
            } else {
              cache = new Float64Array(n);
              for (let i = 0; i < n; i++) { const r = m[i]; cache[i] = r < 0 ? NaN : c.data[r]; }
            }
            return cache;
          }
        });
        columns.push(v);
      });
    });
    return { view: { rowCount: bt.rowCount, rowNos: bt.rowNos, columns }, checks, estimate, tooBig: false, reasons: [] };
  }

  return { MISSING, LIMITS, normKey, relate, apply };
}
if (typeof module !== "undefined") module.exports = LensModelModule;

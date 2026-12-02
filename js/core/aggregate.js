// =============================================================================
// IOSTAR-Lens — 열 단위 집계 엔진 (피벗 · 상자 그림 · 산점도 표본)
//  - 묶음 기준(차원): 문자 열의 코드 그대로, 날짜 열은 단위(연 · 월 · 주 · 일 · 시 · 요일 · 시간대)로 묶음
//  - 행마다 묶음 번호를 먼저 만들고(열 하나씩) 마지막에 한 번 훑어 합계 → 50만 행 기준 수십 ms
// =============================================================================
function LensAggregateModule() {
  "use strict";
  const DAY = 86400000, HOUR = 3600000;
  const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];
  const BUCKETS = { year: "연", quarter: "분기", month: "월", week: "주", day: "일", hour: "시각(일시)", weekday: "요일", hourOfDay: "시간대(0~23시)" };
  const EMPTY = "(빈 값)";

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dayLabel(d) { const t = new Date(d * DAY); return t.getUTCFullYear() + "-" + pad(t.getUTCMonth() + 1) + "-" + pad(t.getUTCDate()); }

  function bucketKey(ms, bucket) {
    const d = Math.floor(ms / DAY);
    switch (bucket) {
      case "year": return new Date(ms).getUTCFullYear();
      case "month": { const t = new Date(ms); return t.getUTCFullYear() * 12 + t.getUTCMonth(); }
      case "quarter": { const t = new Date(ms); return t.getUTCFullYear() * 4 + Math.floor(t.getUTCMonth() / 3); }
      case "week": return Math.floor((d + 3) / 7);
      case "hour": return Math.floor(ms / HOUR);
      case "weekday": return ((d + 3) % 7 + 7) % 7;
      case "hourOfDay": return Math.floor((ms - d * DAY) / HOUR);
      default: return d;
    }
  }
  function bucketLabel(k, bucket) {
    switch (bucket) {
      case "year": return String(k);
      case "month": return Math.floor(k / 12) + "-" + pad(k % 12 + 1);
      case "quarter": return Math.floor(k / 4) + " Q" + (k % 4 + 1);
      case "week": return dayLabel(k * 7 - 3) + " 주";
      case "hour": { const t = new Date(k * HOUR); return dayLabel(Math.floor(k / 24)) + " " + pad(t.getUTCHours()) + "시"; }
      case "weekday": return WEEKDAYS[k];
      case "hourOfDay": return pad(k) + "시";
      default: return dayLabel(k);
    }
  }
  // 빈 칸 없이 이어지는 축(달력 · 시간대)
  function fullRange(bucket) { return bucket === "weekday" ? [0, 6] : bucket === "hourOfDay" ? [0, 23] : null; }

  function colByName(table, name) {
    const c = table.columns.find(x => x.name === name);
    if (!c) throw new Error("열을 찾을 수 없습니다: " + name);
    return c;
  }

  // 거르기 → 남는 행 표시(Uint8Array) 또는 null(전체)
  function buildMask(table, filters) {
    if (!filters || !filters.length) return null;
    const n = table.rowCount;
    const mask = new Uint8Array(n).fill(1);
    for (const f of filters) {
      // 날짜 단위 값으로 거르기 (예: 일자 · 월 = 2026-03) — 단위 이름표로 맞춤
      if (f.bucket && f.labels) {
        const di = dimIndex(table, { col: f.col, bucket: f.bucket });
        const ok = new Set(f.labels.map(l => di.labels.indexOf(l)).filter(x => x >= 0));
        for (let i = 0; i < n; i++) if (mask[i] && !ok.has(di.idx[i])) mask[i] = 0;
        continue;
      }
      const c = colByName(table, f.col);
      if (c.kind === "dict" && f.values) {
        const ok = new Uint8Array(c.dict.length + 1);
        f.values.forEach(v => { const i = v === EMPTY ? -1 : c.dict.indexOf(v); ok[i + 1] = 1; });
        const d = c.data;
        for (let i = 0; i < n; i++) if (mask[i] && !ok[d[i] + 1]) mask[i] = 0;
      } else {
        const d = c.data;
        const lo = f.from != null && f.from !== "" ? +f.from : -Infinity, hi = f.to != null && f.to !== "" ? +f.to : Infinity;
        for (let i = 0; i < n; i++) if (mask[i]) { const v = d[i]; if (!(v >= lo && v <= hi)) mask[i] = 0; }
      }
    }
    return mask;
  }

  // 차원 하나 → 행별 묶음 번호 + 이름표
  // keep: 이 값(이름표)들만 남기고 나머지는 "기타" 하나로 — 열이 너무 많을 때 큰 순 N 개 + 기타
  const OTHERS = "기타";
  function dimIndex(table, dim) {
    const r = dimIndexBase(table, dim);
    if (!dim.keep || !dim.keep.length) return r;
    const keep = new Set(dim.keep);
    const labels = [EMPTY];
    const map = new Int32Array(r.labels.length);
    for (let i = 1; i < r.labels.length; i++) if (keep.has(r.labels[i])) { map[i] = labels.length; labels.push(r.labels[i]); }
    const other = labels.length;
    labels.push(OTHERS);
    for (let i = 1; i < r.labels.length; i++) if (!keep.has(r.labels[i])) map[i] = other;
    map[0] = keep.has(EMPTY) ? 0 : other;
    const idx = new Int32Array(r.idx.length);
    for (let i = 0; i < idx.length; i++) idx[i] = map[r.idx[i]];
    return Object.assign({}, r, { idx, labels });
  }

  function dimIndexBase(table, dim) {
    const c = colByName(table, dim.col);
    const n = table.rowCount;
    const idx = new Int32Array(n);
    if (c.kind === "dict") {
      const d = c.data;
      for (let i = 0; i < n; i++) idx[i] = d[i] + 1;
      return { name: c.name, idx, labels: [EMPTY].concat(c.dict), sortable: false };
    }
    const bucket = dim.bucket || (c.type === "datetime" ? "day" : c.type === "date" ? "day" : null);
    const d = c.data;
    const keys = new Float64Array(n);
    let lo = Infinity, hi = -Infinity;
    if (bucket) {
      for (let i = 0; i < n; i++) {
        const v = d[i];
        if (v !== v) { keys[i] = NaN; continue; }
        const k = bucketKey(v, bucket);
        keys[i] = k; if (k < lo) lo = k; if (k > hi) hi = k;
      }
      const fr = fullRange(bucket);
      if (fr) { lo = fr[0]; hi = fr[1]; }
    } else {
      // 숫자 열을 차원으로: 값 그대로
      for (let i = 0; i < n; i++) { const v = d[i]; keys[i] = v; if (v === v) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    }
    const labels = [EMPTY];
    if (lo === Infinity) { idx.fill(0); return { name: c.name, idx, labels, bucket }; }
    if (bucket && hi - lo < 2000000) {
      // 이어지는 범위: 비는 칸까지 포함(추이 · 달력이 자연스럽게)
      const dense = bucket === "day" || bucket === "month" || bucket === "quarter" || bucket === "year" || bucket === "week" || fullRange(bucket) || hi - lo < 20000;
      if (dense) {
        for (let k = lo; k <= hi; k++) labels.push(bucketLabel(k, bucket));
        for (let i = 0; i < n; i++) { const k = keys[i]; idx[i] = k === k ? k - lo + 1 : 0; }
        return { name: c.name, idx, labels, bucket, keys: { lo, hi } };
      }
    }
    const uniq = new Map();
    for (let i = 0; i < n; i++) { const k = keys[i]; if (k === k && !uniq.has(k)) uniq.set(k, 0); }
    const sorted = Array.from(uniq.keys()).sort((a, b) => a - b);
    sorted.forEach((k, j) => { uniq.set(k, j + 1); labels.push(bucket ? bucketLabel(k, bucket) : String(k)); });
    for (let i = 0; i < n; i++) { const k = keys[i]; idx[i] = k === k ? uniq.get(k) : 0; }
    return { name: c.name, idx, labels, bucket };
  }

  // 피벗: query = { dims:[{col,bucket}], measures:[{col,fn}], filters:[...] }
  // 반환: { dims:[{name,labels}], groups:[{k:[..], v:[..]}], rowsUsed }
  function pivot(table, query) {
    const t0 = Date.now();
    const n = table.rowCount;
    const mask = buildMask(table, query.filters);
    const dims = (query.dims || []).map(d => dimIndex(table, d));
    const measures = (query.measures && query.measures.length ? query.measures : [{ fn: "count" }]).map(m => ({
      fn: m.fn, col: m.col, data: m.col && m.fn !== "count" ? colByName(table, m.col).data : null
    }));
    const cards = dims.map(d => d.labels.length);
    let combos = 1;
    cards.forEach(c => { combos *= c; });
    const dense = combos <= 4000000;
    let slotOf = null, slotKeys = [];
    const nSlots = dense ? combos : 0;
    const cap = dense ? combos : 1024;
    let cnt = new Float64Array(cap);
    let acc = measures.map(m => ({
      sum: new Float64Array(cap), n: new Float64Array(cap),
      min: m.fn === "min" ? new Float64Array(cap).fill(Infinity) : null,
      max: m.fn === "max" ? new Float64Array(cap).fill(-Infinity) : null
    }));
    if (!dense) slotOf = new Map();
    let used = 0;
    const D = dims.length;
    const mult = new Float64Array(D);
    { let m = 1; for (let j = D - 1; j >= 0; j--) { mult[j] = m; m *= cards[j]; } }
    function grow() {
      const size = cnt.length * 2;
      const g = (a, fill) => { if (!a) return a; const b = new Float64Array(size); if (fill !== undefined) b.fill(fill); b.set(a); return b; };
      cnt = g(cnt);
      acc = acc.map(a => ({ sum: g(a.sum), n: g(a.n), min: g(a.min, Infinity), max: g(a.max, -Infinity) }));
    }
    let next = 0;
    for (let i = 0; i < n; i++) {
      if (mask && !mask[i]) continue;
      used++;
      let key = 0;
      for (let j = 0; j < D; j++) key += dims[j].idx[i] * mult[j];
      let s;
      if (dense) s = key;
      else {
        s = slotOf.get(key);
        if (s === undefined) { s = next++; slotOf.set(key, s); slotKeys.push(key); if (s >= cnt.length) grow(); }
      }
      cnt[s]++;
      for (let m = 0; m < measures.length; m++) {
        const md = measures[m].data;
        if (!md) continue;
        const v = md[i];
        if (v !== v) continue;
        const a = acc[m];
        a.sum[s] += v; a.n[s]++;
        if (a.min && v < a.min[s]) a.min[s] = v;
        if (a.max && v > a.max[s]) a.max[s] = v;
      }
    }
    const groups = [];
    const total = dense ? nSlots : next;
    if (query.maxGroups) {
      let nz = 0;
      for (let s = 0; s < total; s++) if (cnt[s]) nz++;
      if (nz > query.maxGroups) return { tooMany: true, groupCount: nz, rowsUsed: used, ms: Date.now() - t0 };
    }
    for (let s = 0; s < total; s++) {
      if (!cnt[s]) continue;
      const key = dense ? s : slotKeys[s];
      const k = new Array(D);
      let rem = key;
      for (let j = 0; j < D; j++) { k[j] = Math.floor(rem / mult[j]); rem -= k[j] * mult[j]; }
      const v = measures.map((m, mi) => {
        const a = acc[mi];
        switch (m.fn) {
          case "count": return cnt[s];
          case "sum": return a.sum[s];
          case "avg": return a.n[s] ? a.sum[s] / a.n[s] : null;
          case "min": return a.n[s] ? a.min[s] : null;
          case "max": return a.n[s] ? a.max[s] : null;
          case "countValue": return a.n[s];
          default: return cnt[s];
        }
      });
      groups.push({ k, v });
    }
    return {
      dims: dims.map(d => ({ name: d.name, labels: d.labels, bucket: d.bucket || null })),
      measures: measures.map(m => ({ col: m.col || null, fn: m.fn })),
      groups, rowsUsed: used, ms: Date.now() - t0
    };
  }

  // 상자 그림: 차원 하나 × 숫자 열 하나 → 묶음별 [최소, Q1, 중앙, Q3, 최대] (수염 = 1.5 IQR 안쪽 끝) + 바깥값 수
  function boxplot(table, query) {
    const t0 = Date.now();
    const n = table.rowCount;
    const mask = buildMask(table, query.filters);
    const dim = dimIndex(table, query.dim);
    const vals = colByName(table, query.col).data;
    const G = dim.labels.length;
    const counts = new Int32Array(G);
    for (let i = 0; i < n; i++) if ((!mask || mask[i]) && vals[i] === vals[i]) counts[dim.idx[i]]++;
    const offs = new Int32Array(G + 1);
    for (let g = 0; g < G; g++) offs[g + 1] = offs[g] + counts[g];
    const buf = new Float64Array(offs[G]);
    const fill = offs.slice(0, G);
    for (let i = 0; i < n; i++) if ((!mask || mask[i]) && vals[i] === vals[i]) buf[fill[dim.idx[i]]++] = vals[i];
    const q = (a, p) => { const x = (a.length - 1) * p, lo = Math.floor(x), hi = Math.ceil(x); return a[lo] + (a[hi] - a[lo]) * (x - lo); };
    const out = [];
    for (let g = 0; g < G; g++) {
      if (!counts[g]) continue;
      const a = buf.subarray(offs[g], offs[g + 1]).sort();
      const q1 = q(a, 0.25), q2 = q(a, 0.5), q3 = q(a, 0.75), iqr = q3 - q1;
      const lf = q1 - 1.5 * iqr, uf = q3 + 1.5 * iqr;
      let lo = a[0], hi = a[a.length - 1], outliers = 0;
      for (let i = 0; i < a.length; i++) if (a[i] >= lf) { lo = a[i]; break; }
      for (let i = a.length - 1; i >= 0; i--) if (a[i] <= uf) { hi = a[i]; break; }
      for (let i = 0; i < a.length; i++) if (a[i] < lf || a[i] > uf) outliers++;
      out.push({ label: dim.labels[g], n: a.length, box: [lo, q1, q2, q3, hi], outliers });
    }
    return { dim: dim.name, col: query.col, groups: out, ms: Date.now() - t0 };
  }

  // 산점도 표본: 행을 고르게 건너뛰어 최대 limit 점
  function scatter(table, query) {
    const n = table.rowCount;
    const mask = buildMask(table, query.filters);
    const x = colByName(table, query.x).data, y = colByName(table, query.y).data;
    const g = query.group ? colByName(table, query.group) : null;
    let valid = 0;
    for (let i = 0; i < n; i++) if ((!mask || mask[i]) && x[i] === x[i] && y[i] === y[i]) valid++;
    const limit = query.limit || 5000;
    const step = Math.max(1, valid / limit);
    const pts = [];
    let seen = 0, nextTake = 0;
    for (let i = 0; i < n; i++) {
      if ((mask && !mask[i]) || x[i] !== x[i] || y[i] !== y[i]) continue;
      if (seen >= nextTake) { pts.push([x[i], y[i], g ? g.data[i] : 0]); nextTake += step; }
      seen++;
    }
    return { points: pts, total: valid, sampled: pts.length, groups: g ? [EMPTY].concat(g.dict) : null, groupOffset: g ? 1 : 0 };
  }

  // 히스토그램: 숫자 열 하나를 같은 폭 bins 칸으로 (선택: 차원별 나눔)
  function histogram(table, query) {
    const n = table.rowCount;
    const mask = buildMask(table, query.filters);
    const v = colByName(table, query.col).data;
    let lo = Infinity, hi = -Infinity, cnt = 0;
    for (let i = 0; i < n; i++) { if (mask && !mask[i]) continue; const x = v[i]; if (x === x) { cnt++; if (x < lo) lo = x; if (x > hi) hi = x; } }
    const bins = Math.max(1, Math.min(query.bins || 30, 500));
    if (!cnt) return { edges: [], counts: [], total: 0 };
    if (hi === lo) hi = lo + 1;
    const w = (hi - lo) / bins;
    const counts = new Array(bins).fill(0);
    for (let i = 0; i < n; i++) {
      if (mask && !mask[i]) continue;
      const x = v[i];
      if (x !== x) continue;
      counts[Math.min(bins - 1, Math.floor((x - lo) / w))]++;
    }
    const edges = [];
    for (let b = 0; b <= bins; b++) edges.push(lo + b * w);
    return { edges, counts, total: cnt };
  }

  // 열 요약(어떤 자료든 처음 볼 때): 빈 값 · 서로 다른 값 · 최소 · 최대 · 평균 · 많이 나온 값
  function profile(table) {
    const n = table.rowCount;
    return table.columns.map(c => {
      const d = c.data;
      if (c.kind === "dict") {
        const cnt = new Int32Array(c.dict.length);
        let blank = 0;
        for (let i = 0; i < n; i++) { const k = d[i]; if (k < 0) blank++; else cnt[k]++; }
        const order = Array.from(cnt.keys()).sort((a, b) => cnt[b] - cnt[a]).slice(0, 5);
        return { name: c.name, role: c.role, type: c.type, rows: n, blank, distinct: c.dict.length, top: order.map(k => [c.dict[k], cnt[k]]) };
      }
      let blank = 0, lo = Infinity, hi = -Infinity, sum = 0;
      for (let i = 0; i < n; i++) { const x = d[i]; if (x !== x) { blank++; continue; } if (x < lo) lo = x; if (x > hi) hi = x; sum += x; }
      const k = n - blank;
      return { name: c.name, role: c.role, type: c.type, rows: n, blank, min: k ? lo : null, max: k ? hi : null, mean: k ? sum / k : null };
    });
  }

  return { OTHERS, pivot, boxplot, scatter, histogram, profile, buildMask, dimIndex, bucketKey, bucketLabel, BUCKETS, WEEKDAYS, EMPTY };
}
if (typeof module !== "undefined") module.exports = LensAggregateModule;

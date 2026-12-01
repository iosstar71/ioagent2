// =============================================================================
// IOSTAR-Lens — OLAP 계산 (화면 · node 시험 공용, DOM 없음)
//  - 계산 측정값 식: sum([불량수량]) / sum([생산수량]) — eval 없이 자체 해석
//  - 큐브: 가장 아래 묶음(엔진 피벗 결과)의 원재료(건수 · 합 · 값 개수 · 최소 · 최대)를 위로 합쳐
//    모든 단계의 소계 · 총계를 다시 훑지 않고 만듦 (평균 = 합 ÷ 값 개수 라서 어느 단계든 정확)
// =============================================================================
function LensOlapModule() {
  "use strict";
  const FNS = ["sum", "avg", "min", "max", "count", "countValue"];
  const FN_LABEL = { sum: "합계", avg: "평균", min: "최소", max: "최대", count: "건수", countValue: "값 있는 건수" };

  // ---------------------------------------------------------------------------
  // 계산식
  //   식 = 항 (('+'|'-') 항)* · 항 = 인자 (('*'|'/') 인자)* · 인자 = 숫자 | 함수 | '(' 식 ')' | '-' 인자
  //   함수 = sum|avg|min|max|count|countValue '(' [열 이름] | 열이름 | * | (빈칸) ')'
  // ---------------------------------------------------------------------------
  function parseExpr(src) {
    const s = String(src || "");
    let p = 0;
    const err = msg => { const e = new Error(msg + " (" + (p + 1) + "번째 글자)"); e.code = "EXPR"; throw e; };
    const ws = () => { while (p < s.length && /\s/.test(s[p])) p++; };
    const needs = [];
    function factor() {
      ws();
      const c = s[p];
      if (c === "-") { p++; return { op: "neg", a: factor() }; }
      if (c === "(") { p++; const e = expr(); ws(); if (s[p] !== ")") err("닫는 괄호가 없습니다"); p++; return e; }
      const num = /^\d+(\.\d+)?/.exec(s.slice(p));
      if (num) { p += num[0].length; return { op: "num", v: +num[0] }; }
      const fn = /^[A-Za-z]+/.exec(s.slice(p));
      if (fn) {
        const name = FNS.find(f => f.toLowerCase() === fn[0].toLowerCase());
        if (!name) err("알 수 없는 함수: " + fn[0]);
        p += fn[0].length; ws();
        if (s[p] !== "(") err(name + " 뒤에 괄호가 필요합니다");
        p++; ws();
        let col = "";
        if (s[p] === "[") {
          const e = s.indexOf("]", p);
          if (e < 0) err("닫는 ] 가 없습니다");
          col = s.slice(p + 1, e).trim(); p = e + 1;
        } else {
          const st = p;
          while (p < s.length && s[p] !== ")") p++;
          col = s.slice(st, p).trim();
        }
        ws();
        if (s[p] !== ")") err("함수 괄호가 닫히지 않았습니다");
        p++;
        if (col === "*") col = "";
        if (name !== "count" && !col) err(name + " 에는 열 이름이 필요합니다");
        const node = { op: "fn", fn: name, col };
        needs.push({ fn: name, col });
        return node;
      }
      err(p >= s.length ? "식이 끝났습니다" : "알 수 없는 글자: " + c);
    }
    function term() {
      let a = factor();
      for (;;) { ws(); const c = s[p]; if (c !== "*" && c !== "/") return a; p++; a = { op: c, a, b: factor() }; }
    }
    function expr() {
      let a = term();
      for (;;) { ws(); const c = s[p]; if (c !== "+" && c !== "-") return a; p++; a = { op: c, a, b: term() }; }
    }
    if (!s.trim()) err("식이 비어 있습니다");
    const ast = expr();
    ws();
    if (p < s.length) err("식 뒤에 남은 글자가 있습니다");
    return { ast, needs };
  }

  // raw = { count, cols: { 열: { sum, n, min, max } } }
  function aggValue(raw, fn, col) {
    if (fn === "count") return raw.count;
    const c = raw.cols[col];
    if (!c) return null;
    switch (fn) {
      case "sum": return c.sum;
      case "countValue": return c.n;
      case "avg": return c.n ? c.sum / c.n : null;
      case "min": return c.n ? c.min : null;
      case "max": return c.n ? c.max : null;
      default: return null;
    }
  }

  function evalExpr(ast, raw) {
    switch (ast.op) {
      case "num": return ast.v;
      case "fn": return aggValue(raw, ast.fn, ast.col);
      case "neg": { const a = evalExpr(ast.a, raw); return a == null ? null : -a; }
      default: {
        const a = evalExpr(ast.a, raw), b = evalExpr(ast.b, raw);
        if (a == null || b == null) return null;
        if (ast.op === "+") return a + b;
        if (ast.op === "-") return a - b;
        if (ast.op === "*") return a * b;
        return b === 0 ? null : a / b;
      }
    }
  }

  // 측정값 정의 → 엔진에 물어볼 열 목록 (열마다 합 · 값 개수 · 최소 · 최대)
  // measures: [{ label, fn, col } | { label, expr, fmt }]
  function compile(measures) {
    const cols = new Set();
    const out = measures.map(m => {
      if (m.expr) {
        const { ast, needs } = parseExpr(m.expr);
        needs.forEach(n => { if (n.col) cols.add(n.col); });
        return Object.assign({}, m, { ast });
      }
      if (m.fn !== "count") cols.add(m.col);
      return m;
    });
    return { measures: out, cols: Array.from(cols) };
  }

  // 엔진 피벗 질의 만들기: 측정 = 건수 + 열마다 [합, 값 개수, 최소, 최대]
  function engineMeasures(cols) {
    const ms = [{ fn: "count" }];
    cols.forEach(c => { ms.push({ col: c, fn: "sum" }, { col: c, fn: "countValue" }, { col: c, fn: "min" }, { col: c, fn: "max" }); });
    return ms;
  }

  function newRaw() { return { count: 0, cols: {} }; }
  function addRaw(t, s) {
    t.count += s.count;
    for (const k in s.cols) {
      const a = s.cols[k], b = t.cols[k] || (t.cols[k] = { sum: 0, n: 0, min: Infinity, max: -Infinity });
      b.sum += a.sum; b.n += a.n;
      if (a.n) { if (a.min < b.min) b.min = a.min; if (a.max > b.max) b.max = a.max; }
    }
  }
  function rawOfGroup(g, cols) {
    const r = { count: g.v[0], cols: {} };
    cols.forEach((c, i) => {
      const o = 1 + i * 4;
      const n = g.v[o + 1] || 0;
      r.cols[c] = { sum: g.v[o] || 0, n, min: n ? g.v[o + 2] : Infinity, max: n ? g.v[o + 3] : -Infinity };
    });
    return r;
  }

  function measureValue(m, raw) {
    if (!raw) return null;
    return m.ast ? evalExpr(m.ast, raw) : aggValue(raw, m.fn, m.col);
  }

  // 큐브 만들기
  //  res: 엔진 피벗 결과 (dims = 행 차원들 + (열 차원)), rowCount: 행 차원 수, hasCol: 열 차원 있음
  //  opts.colLimit: 열 값이 많으면 큰 순 N 개 + "기타", opts.sort: "label" | "value" (단계별 정렬)
  function buildCube(res, rowCount, hasCol, cols, opts) {
    opts = opts || {};
    const dims = res.dims;
    const colDim = hasCol ? dims[rowCount] : null;
    // 열 값 고르기
    let colKeys = [0], colLabels = ["값"];
    if (colDim) {
      const tot = new Map();
      res.groups.forEach(g => tot.set(g.k[rowCount], (tot.get(g.k[rowCount]) || 0) + g.v[0]));
      let keys = Array.from(tot.keys());
      const timeLike = !!colDim.bucket;
      keys.sort(timeLike ? (a, b) => a - b : (a, b) => tot.get(b) - tot.get(a));
      const lim = opts.colLimit || 30;
      const keep = keys.slice(0, lim), rest = keys.slice(lim);
      if (timeLike) keep.sort((a, b) => a - b);
      colKeys = keep.concat(rest.length ? [-1] : []);
      colLabels = keep.map(k => colDim.labels[k]).concat(rest.length ? ["기타"] : []);
    }
    const colPos = new Map(colKeys.map((k, i) => [k, i]));
    const C = colKeys.length;
    const root = { label: "전체", key: "", depth: 0, children: new Map(), raw: [], total: newRaw() };
    for (let i = 0; i < C; i++) root.raw.push(newRaw());
    res.groups.forEach(g => {
      const r = rawOfGroup(g, cols);
      let ci = 0;
      if (colDim) { const k = g.k[rowCount]; ci = colPos.has(k) ? colPos.get(k) : C - 1; }
      let node = root;
      addRaw(node.raw[ci], r); addRaw(node.total, r);
      for (let d = 0; d < rowCount; d++) {
        const k = g.k[d];
        let ch = node.children.get(k);
        if (!ch) {
          ch = { label: dims[d].labels[k], key: node.key + "\u0001" + k, k, depth: d + 1, children: new Map(), raw: [], total: newRaw() };
          for (let i = 0; i < C; i++) ch.raw.push(newRaw());
          node.children.set(k, ch);
        }
        node = ch;
        addRaw(node.raw[ci], r); addRaw(node.total, r);
      }
    });
    // 정렬: 날짜 단위 차원은 시간 순, 그 밖에는 opts.sort (기본 = 건수 큰 순), 빈 값은 맨 끝
    // 빈 값 · (기준 없음) 묶음은 늘 맨 끝
    const tail = n => (n.k === 0 || n.label === "(기준 없음)" ? 1 : 0);
    function finish(node) {
      const list = Array.from(node.children.values());
      const d = node.depth;
      if (d < rowCount) {
        const dim = dims[d];
        if (dim.bucket || opts.sort === "label") list.sort((a, b) => tail(a) - tail(b) || (dim.bucket ? a.k - b.k : String(a.label).localeCompare(String(b.label), "ko", { numeric: true })));
        else list.sort((a, b) => tail(a) - tail(b) || b.total.count - a.total.count);
      }
      node.list = list;
      list.forEach(finish);
    }
    finish(root);
    return { root, colLabels, colCount: C, rowDims: dims.slice(0, rowCount).map(d => d.name), colDim: colDim ? colDim.name : null, colBucket: colDim ? colDim.bucket : null };
  }

  // 펼친 상태대로 줄 목록 (expanded: Set(key) 또는 단계 숫자)
  function visibleRows(cube, expanded, level) {
    const out = [];
    function walk(node) {
      node.list.forEach(ch => {
        out.push(ch);
        const open = level != null ? ch.depth < level : expanded.has(ch.key);
        if (open && ch.list.length) walk(ch);
      });
    }
    walk(cube.root);
    return out;
  }

  return { FNS, FN_LABEL, parseExpr, evalExpr, compile, engineMeasures, buildCube, visibleRows, measureValue, aggValue, newRaw, addRaw };
}
if (typeof module !== "undefined") module.exports = LensOlapModule;

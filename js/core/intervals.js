// =============================================================================
// IOSTAR-Lens — 이벤트 → 구간 변환 (규칙은 이 파일 한 곳, 시험: tools/tests/unit/run_unit.js)
// -----------------------------------------------------------------------------
//  입력 이벤트(행): 항목 · 상태 · 시각 · 구분(시작 / 종료 / 상태 바뀜)
//  규칙
//   1) 시각 순서가 뒤섞여 있으면 항목별로 시각 순 정렬 (같은 시각이면 종료를 먼저, 그다음 원래 순서)
//   2) 시작 → 종료 쌍이 한 구간
//   3) 한 항목 한 상태(single): 종료 없이 다른 상태가 시작되면 앞 구간은 "다음 이벤트 시각에 종료(추정)"
//      (추정 끄기: 앞 구간은 "종료 없음"으로 확인 필요 목록에 넣고 구간에서 뺌)
//      동시 여러 상태(multi): 상태마다 따로 열리고 닫힘, 다른 상태가 시작돼도 닫지 않음
//   4) 이미 열린 같은 상태의 시작 = 중복 시작 → 처음 시작을 유지하고 확인 필요 목록에
//      (구분 열이 없는 "상태 바뀜" 자료에서 같은 상태가 또 나오면 이어지는 것으로 보고 문제로 세지 않음)
//   5) 열린 구간이 없는데 종료 = 시작 없는 종료 → 확인 필요 목록
//   6) 자료 끝까지 열린 구간 = 진행 중 → 자료 끝 시각(또는 지정 시각)까지, 진행 중 표시
//   7) 최대 길이를 넘는 구간은 최대 길이에서 자르고 표시
//   8) 자정을 넘는 구간은 그대로 두고 세기만 함 — 시간대별 집계 때 splitByDay 로 날짜별로 나눔
//  표시(flags): 1 = 종료 추정, 2 = 진행 중, 4 = 최대 길이로 자름 → 셋 다 "추정 구간"
// =============================================================================
function LensIntervalsModule() {
  "use strict";
  const DAY = 86400000, HOUR = 3600000;
  const KIND = { CHANGE: 0, START: 1, END: 2 };
  const FLAG = { INFERRED: 1, ONGOING: 2, CAPPED: 4 };
  const ESTIMATED = 7;
  const ISSUE_LABEL = {
    invalid: "항목 · 시각이 비어 있는 이벤트",
    dupStart: "중복 시작",
    orphanEnd: "시작 없는 종료",
    noEnd: "종료 없음 (다음 상태 시작 — 추정 끔)",
    unknownKind: "시작/종료를 알 수 없는 구분 값"
  };
  const MAX_ISSUES = 5000;

  // 구분 값 → KIND (시작 값 목록 · 종료 값 목록, 없으면 상태 바뀜)
  function kindResolver(startValues, endValues) {
    const S = new Set((startValues || []).map(s => String(s).trim()));
    const E = new Set((endValues || []).map(s => String(s).trim()));
    return v => {
      const s = v == null ? "" : String(v).trim();
      if (S.has(s)) return KIND.START;
      if (E.has(s)) return KIND.END;
      return -1;
    };
  }

  // events = { n, item, state, time, kind, row } (배열 또는 형식 배열; kind 없으면 모두 상태 바뀜)
  // opts = { mode: "single"|"multi", inferEnd: true, maxMs: 숫자|0(제한 없음), dataEnd: 숫자 }
  function build(events, opts) {
    opts = opts || {};
    const mode = opts.mode === "multi" ? "multi" : "single";
    const inferEnd = opts.inferEnd !== false;
    const maxMs = opts.maxMs > 0 ? opts.maxMs : Infinity;
    const n = events.n != null ? events.n : events.time.length;
    const item = events.item, state = events.state, time = events.time;
    const kind = events.kind || null, row = events.row || null;

    const q = {
      events: n, invalid: 0, unsorted: 0, unknownKind: 0, dupStart: 0, orphanEnd: 0, noEnd: 0,
      inferred: 0, ongoing: 0, capped: 0, estimated: 0, midnight: 0, zeroLength: 0, intervals: 0,
      totalMs: 0, estimatedMs: 0
    };
    const issues = [];
    function issue(type, i) {
      q[type]++;
      if (issues.length < MAX_ISSUES) issues.push({ type, item: i >= 0 ? item[i] : -1, state: i >= 0 ? state[i] : -1, time: i >= 0 ? time[i] : NaN, row: i >= 0 && row ? row[i] : -1 });
    }

    // 1) 쓸 수 있는 이벤트만, 뒤섞임 세기
    const idx = [];
    const lastT = new Map();
    for (let i = 0; i < n; i++) {
      const t = time[i];
      if (item[i] < 0 || !(t === t)) { issue("invalid", i); continue; }
      const k = kind ? kind[i] : KIND.CHANGE;
      if (k < 0) { issue("unknownKind", i); continue; }
      if (k !== KIND.END && state[i] < 0) { issue("invalid", i); continue; }
      const p = lastT.get(item[i]);
      if (p !== undefined && t < p) q.unsorted++;
      else lastT.set(item[i], t);
      idx.push(i);
    }
    let dataEnd = opts.dataEnd;
    if (!(dataEnd === dataEnd) || dataEnd == null) {
      dataEnd = -Infinity;
      for (const i of idx) if (time[i] > dataEnd) dataEnd = time[i];
    }
    idx.sort((a, b) => {
      if (item[a] !== item[b]) return item[a] - item[b];
      if (time[a] !== time[b]) return time[a] - time[b];
      const ka = kind ? (kind[a] === KIND.END ? 0 : 1) : 1, kb = kind ? (kind[b] === KIND.END ? 0 : 1) : 1;
      if (ka !== kb) return ka - kb;
      return a - b;
    });

    // 결과 (열 단위)
    const out = { item: [], state: [], start: [], end: [], flags: [], rowStart: [], rowEnd: [], src: [] };
    function close(o, endT, flag, endRow) {
      let e = endT, f = flag;
      if (e < o.start) e = o.start;
      if (e - o.start > maxMs) { e = o.start + maxMs; f |= FLAG.CAPPED; q.capped++; }
      if (f & FLAG.INFERRED) q.inferred++;
      if (f & FLAG.ONGOING) q.ongoing++;
      if (e === o.start) q.zeroLength++;
      if (e > o.start && Math.floor(o.start / DAY) !== Math.floor((e - 1) / DAY)) q.midnight++;
      out.item.push(o.item); out.state.push(o.state); out.start.push(o.start); out.end.push(e);
      out.flags.push(f); out.rowStart.push(o.row); out.rowEnd.push(endRow); out.src.push(o.src);
      q.totalMs += e - o.start;
      if (f & ESTIMATED) { q.estimated++; q.estimatedMs += e - o.start; }
    }

    let p = 0;
    while (p < idx.length) {
      const it = item[idx[p]];
      let open = null;              // single
      const openMap = new Map();    // multi: state → 열린 구간
      let lastEvT = -Infinity;
      for (; p < idx.length && item[idx[p]] === it; p++) {
        const i = idx[p];
        const t = time[i], s = state[i];
        const k = kind ? kind[i] : KIND.CHANGE;
        const r = row ? row[i] : -1;
        lastEvT = t;
        if (mode === "single") {
          if (k === KIND.END) {
            if (open && (s < 0 || open.state === s)) { close(open, t, 0, r); open = null; }
            else issue("orphanEnd", i);
            continue;
          }
          if (open && open.state === s) {
            if (k === KIND.START) issue("dupStart", i);
            continue;
          }
          if (open) {
            if (inferEnd) close(open, t, FLAG.INFERRED, r);
            else { q.noEnd++; if (issues.length < MAX_ISSUES) issues.push({ type: "noEnd", item: it, state: open.state, time: open.start, row: open.row }); }
          }
          open = { item: it, state: s, start: t, row: r, src: i };
        } else {
          if (k === KIND.END) {
            let o = s >= 0 ? openMap.get(s) : null;
            if (!o && s < 0 && openMap.size === 1) o = openMap.values().next().value;
            if (o) { close(o, t, 0, r); openMap.delete(o.state); }
            else issue("orphanEnd", i);
            continue;
          }
          if (openMap.has(s)) { if (k === KIND.START) issue("dupStart", i); continue; }
          openMap.set(s, { item: it, state: s, start: t, row: r, src: i });
        }
      }
      const endT = Math.max(dataEnd, lastEvT);
      if (open) close(open, endT, FLAG.ONGOING, -1);
      openMap.forEach(o => close(o, endT, FLAG.ONGOING, -1));
    }
    q.intervals = out.item.length;
    return {
      intervals: {
        n: out.item.length,
        item: Int32Array.from(out.item), state: Int32Array.from(out.state),
        start: Float64Array.from(out.start), end: Float64Array.from(out.end),
        flags: Uint8Array.from(out.flags), rowStart: Int32Array.from(out.rowStart), rowEnd: Int32Array.from(out.rowEnd),
        src: Int32Array.from(out.src)   // 시작 이벤트의 자료 안 위치 → 구간 표에 그 행의 다른 열(기준 표 열 포함)을 붙일 때
      },
      issues, quality: q, dataEnd
    };
  }

  function include(iv, i, includeEstimated) { return includeEstimated || !(iv.flags[i] & ESTIMATED); }

  // [s, e) 를 날짜 경계(자정)에서 나눔
  function splitByDay(s, e, fn) {
    let a = s;
    while (a < e) {
      const dayEnd = (Math.floor(a / DAY) + 1) * DAY;
      const b = Math.min(e, dayEnd);
      fn(a, b);
      a = b;
    }
  }

  // [s, e) 를 시간(정시) 경계에서 나눔 → fn(시각칸 시작, 겹친 ms)
  function eachHour(s, e, fn) {
    let a = s;
    while (a < e) {
      const h = Math.floor(a / HOUR) * HOUR;
      const b = Math.min(e, h + HOUR);
      fn(h, b - a);
      a = b;
    }
  }

  // 시간대별 점유(분): rows = "item"(항목×시간대) 또는 "weekday"(요일×시간대)
  function occupancy(iv, opts) {
    opts = opts || {};
    const rows = opts.rows || "item";
    const lo = opts.from != null ? opts.from : -Infinity, hi = opts.to != null ? opts.to : Infinity;
    const stateSel = opts.state != null && opts.state >= 0 ? opts.state : -1;
    // dayStart(ms): 하루의 시작 (예: 05:00 → 05시 ~ 다음날 05시가 하루). 열 0 = 하루 시작 시각, 요일도 이 하루 기준
    const ds = opts.dayStart || 0;
    const cells = new Map(); // key = row*24 + 시간 칸(하루 시작부터)
    const days = new Set();
    for (let i = 0; i < iv.n; i++) {
      if (!include(iv, i, opts.includeEstimated !== false)) continue;
      if (stateSel >= 0 && iv.state[i] !== stateSel) continue;
      if (opts.itemSet && !opts.itemSet.has(iv.item[i])) continue;
      const s = Math.max(iv.start[i], lo), e = Math.min(iv.end[i], hi);
      if (!(e > s)) continue;
      eachHour(s, e, (h, ms) => {
        const sh = h - ds;
        const d = Math.floor(sh / DAY);
        const hourOfDay = Math.floor((sh - d * DAY) / HOUR);
        const r = rows === "weekday" ? ((d + 3) % 7 + 7) % 7 : iv.item[i];
        days.add(d);
        const key = r * 24 + hourOfDay;
        cells.set(key, (cells.get(key) || 0) + ms / 60000);
      });
    }
    const list = [];
    cells.forEach((min, key) => list.push([Math.floor(key / 24), key % 24, Math.round(min * 10) / 10]));
    return { cells: list, days: days.size };
  }

  // 동시 발생 건수: 구간을 bins 칸으로 나눠 칸마다 최대 동시 건수 · 평균 동시 건수
  function concurrency(iv, opts) {
    opts = opts || {};
    const pts = [];
    let lo = Infinity, hi = -Infinity;
    const stateSel = opts.state != null && opts.state >= 0 ? opts.state : -1;
    for (let i = 0; i < iv.n; i++) {
      if (!include(iv, i, opts.includeEstimated !== false)) continue;
      if (stateSel >= 0 && iv.state[i] !== stateSel) continue;
      if (opts.itemSet && !opts.itemSet.has(iv.item[i])) continue;
      const s = iv.start[i], e = iv.end[i];
      if (!(e > s)) continue;
      pts.push(s, 1, e, -1);
      if (s < lo) lo = s; if (e > hi) hi = e;
    }
    if (opts.from != null) lo = opts.from;
    if (opts.to != null) hi = opts.to;
    const m = pts.length / 2;
    if (!m || !(hi > lo)) return { from: lo, to: hi, step: 0, max: [], avg: [], peak: 0, peakAt: null };
    const order = new Int32Array(m);
    for (let j = 0; j < m; j++) order[j] = j;
    order.sort((a, b) => (pts[a * 2] - pts[b * 2]) || (pts[a * 2 + 1] - pts[b * 2 + 1])); // 같은 시각: 끝(-1) 먼저
    const bins = Math.max(1, Math.min(opts.bins || 1440, 20000));
    const step = (hi - lo) / bins;
    const max = new Float64Array(bins), area = new Float64Array(bins);
    let cur = 0, prevT = lo, peak = 0, peakAt = null;
    function spread(a, b, c) { // [a,b) 동안 동시 건수 c
      if (b <= lo || a >= hi || c <= 0) return;
      a = Math.max(a, lo); b = Math.min(b, hi);
      let k = Math.min(bins - 1, Math.floor((a - lo) / step));
      while (a < b && k < bins) {
        const be = lo + (k + 1) * step;
        const x = Math.min(b, be);
        if (c > max[k]) max[k] = c;
        area[k] += c * (x - a);
        a = x; k++;
      }
    }
    for (let j = 0; j < m; j++) {
      const t = pts[order[j] * 2], d = pts[order[j] * 2 + 1];
      if (t > prevT) spread(prevT, t, cur);
      cur += d; prevT = Math.max(prevT, t);
      if (cur > peak) { peak = cur; peakAt = t; }
    }
    const avg = Array.from(area, a => Math.round(a / step * 100) / 100);
    return { from: lo, to: hi, step, max: Array.from(max), avg, peak, peakAt };
  }

  // 스윔레인용: 기간 안의 구간, 항목은 총 길이 순(또는 이름순 order:"name" + names) 최대 maxItems 개
  //  itemSet 을 주면 그 항목만 (고른 순서와 상관없이 정렬 규칙을 따름)
  function lanes(iv, opts) {
    opts = opts || {};
    const lo = opts.from != null ? opts.from : -Infinity, hi = opts.to != null ? opts.to : Infinity;
    const tot = new Map();
    for (let i = 0; i < iv.n; i++) {
      if (opts.itemSet && !opts.itemSet.has(iv.item[i])) continue;
      if (!include(iv, i, opts.includeEstimated !== false)) continue;
      const s = Math.max(iv.start[i], lo), e = Math.min(iv.end[i], hi);
      if (e < s) continue;
      tot.set(iv.item[i], (tot.get(iv.item[i]) || 0) + (e - s));
    }
    let ranked = Array.from(tot.entries()).sort((a, b) => b[1] - a[1]).slice(0, opts.maxItems || 40);
    if (opts.order === "name" && opts.names) ranked = ranked.sort((a, b) => String(opts.names[a[0]]).localeCompare(String(opts.names[b[0]]), "ko", { numeric: true }));
    const items = ranked.map(x => x[0]);
    const pos = new Map(items.map((it, j) => [it, j]));
    const bars = [];
    const limit = opts.maxBars || 20000;
    let skipped = 0;
    for (let i = 0; i < iv.n; i++) {
      if (!pos.has(iv.item[i]) || !include(iv, i, opts.includeEstimated !== false)) continue;
      const s = Math.max(iv.start[i], lo), e = Math.min(iv.end[i], hi);
      if (e < s) continue;
      if (bars.length >= limit) { skipped++; continue; }
      bars.push([pos.get(iv.item[i]), s, e, iv.state[i], iv.flags[i], iv.start[i], iv.end[i]]);
    }
    return { items, bars, skipped, totalItems: tot.size };
  }

  // 항목별 합계 (고르기 창용): [항목, 구간 수, 총 길이 ms]
  function itemTotals(iv, itemSet) {
    const m = new Map();
    for (let i = 0; i < iv.n; i++) {
      const k = iv.item[i];
      if (itemSet && !itemSet.has(k)) continue;
      const x = m.get(k) || [k, 0, 0];
      x[1]++; x[2] += iv.end[i] - iv.start[i];
      m.set(k, x);
    }
    return Array.from(m.values()).sort((a, b) => b[2] - a[2]);
  }

  return { KIND, FLAG, ESTIMATED, ISSUE_LABEL, kindResolver, build, splitByDay, eachHour, occupancy, concurrency, lanes, itemTotals };
}
if (typeof module !== "undefined") module.exports = LensIntervalsModule;

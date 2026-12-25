// =============================================================================
// WBS 엑셀 편집 — 줄 묶음 계산 (WbsSheetRows)
//  - 트리는 「순서 + 레벨」이 정함: 바로 위에 있는 한 단계 낮은 레벨의 줄이 상위. 하위 = 다음 같은(또는 낮은) 레벨 앞까지
//  - 화면 · 저장과 상관없는 계산만 (시험 tools/tests/unit/run_unit.js). 줄 = { _uid, level, system }
// =============================================================================
var WbsSheetRows = {
  MIN: 2,   // 바꿀 수 있는 가장 위 레벨 (L1 = 서브시스템 줄은 고정)
  MAX: 5,
  lv(r) { return parseInt(r && r.level, 10) || 1; },

  // i 번째 줄의 하위까지 [i, 끝)
  end(rows, i) {
    let j = i + 1;
    while (j < rows.length && rows[j].system === rows[i].system && this.lv(rows[j]) > this.lv(rows[i])) j++;
    return j;
  },
  // 고른 줄 + 그 하위 → 줄 번호 (순서대로)
  withKids(rows, uids) {
    const want = new Set(uids), out = [];
    for (let i = 0; i < rows.length; i++) {
      if (!want.has(rows[i]._uid)) continue;
      const e = this.end(rows, i);
      for (; i < e; i++) out.push(i);
      i--;
    }
    return out;
  },
  // 끼워 넣을 자리와 레벨: 아래 — 하위가 있는 줄이면 첫 하위로(하위를 빼앗지 않게), 없으면 같은 레벨 / 위 — 그 줄과 같은 레벨 (L1 위는 안 됨)
  slot(rows, i, below) {
    const lv = this.lv(rows[i]);
    if (!below) return lv === 1 ? null : { at: i, level: lv };
    return { at: i + 1, level: this.end(rows, i) > i + 1 ? this.lv(rows[i + 1]) : Math.max(this.MIN, lv) };
  },
  // 복사한 묶음을 그 자리에 넣을 때의 레벨: 원래 레벨이 앞줄에 이어지면 그대로, 아니면 묶음째 그 자리 레벨로
  fit(levels, prevLevel, level) {
    const keep = levels[0] >= this.MIN && levels[0] <= prevLevel + 1;
    const d = keep ? 0 : level - levels[0];
    return levels.map(l => Math.max(this.MIN, Math.min(this.MAX, l + d)));
  },
  // 고른 줄의 레벨을 하위와 함께 d 만큼. 못 하면 false (아무것도 바꾸지 않음)
  shift(rows, uids, d) {
    const idx = this.withKids(rows, uids);
    if (!idx.length || idx.some(i => { const n = this.lv(rows[i]) + d; return this.lv(rows[i]) < this.MIN || n < this.MIN || n > this.MAX; })) return false;
    idx.forEach(i => { rows[i].level = this.lv(rows[i]) + d; });
    return true;
  },
  // 고른 줄 묶음(하위 포함)을 같은 상위 안에서 앞 · 뒤 묶음과 자리 바꿈 → 새 순서, 못 하면 null
  move(rows, uids, dir) {
    const idx = this.withKids(rows, uids);
    if (!idx.length || idx[idx.length - 1] - idx[0] !== idx.length - 1) return null;   // 떨어진 줄은 함께 옮기지 않음
    const a = idx[0], b = a + idx.length, top = this.lv(rows[a]);
    if (top < this.MIN || idx.some(i => this.lv(rows[i]) < top)) return null;
    const block = rows.slice(a, b);
    if (dir < 0) {
      let p = a - 1;
      while (p >= 0 && rows[p].system === rows[a].system && this.lv(rows[p]) > top) p--;
      if (p < 0 || rows[p].system !== rows[a].system || this.lv(rows[p]) < top) return null;
      return rows.slice(0, p).concat(block, rows.slice(p, a), rows.slice(b));
    }
    if (b >= rows.length || rows[b].system !== rows[a].system || this.lv(rows[b]) < top) return null;
    const q = this.end(rows, b);
    return rows.slice(0, a).concat(rows.slice(b, q), block, rows.slice(q));
  }
};
if (typeof window !== "undefined") window.WbsSheetRows = WbsSheetRows;   // 단위 시험은 window 만 흉내 냄

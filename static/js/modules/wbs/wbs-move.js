// =============================================================================
// WBS 줄 위치 바꾸기 — 순서 · 레벨 · 다른 부모 (하위 Task 는 항상 함께)
//  - 줄의 [↕] 와 오른쪽 상세 패널이 같은 상자(WbsMove.open)를 씀. 레벨은 줄의 레벨 칸(L3~L5 고르기)
//  - L1(서브시스템) · L2(단계)는 옮기지 않고 레벨도 고정 — 단계는 SDLC 유형의 고정 자리 (HANDOFF 「단계 매핑」)
//  - 선택된 줄은 줄 번호가 아니라 그 Task 로 기억 (WbsDetail.select) — 옮기거나 번호가 다시 매겨져도 따라감
//  - 키보드: Alt+↑↓ 순서 · Alt+←→ 레벨 (선택된 줄), Esc 상자 닫기 · 선택 풀기
// =============================================================================
var WbsMove = {
  MIN: 3,          // 움직일 수 있는 가장 위 레벨 (L1 · L2 는 고정)
  MAX: 5,
  _ref: null,      // 상자가 다루는 Task (줄 번호가 바뀌어도 같은 Task)

  movable(row) { return !!row && (parseInt(row.level, 10) || 1) >= this.MIN; },

  // 줄의 레벨 칸: L3~L5 고르기 (L1 · L2 는 고정 글자)
  levelCell(row, idx) {
    const lv = parseInt(row.level, 10) || 1;
    if (!this.movable(row)) return `<span class="wbs-lvl-fixed" title="${lv === 1 ? "서브시스템(L1)은 레벨 고정" : "단계(L2)는 레벨 고정"}">L${lv} 고정</span>`;
    const opts = [];
    for (let n = this.MIN; n <= this.MAX; n++) opts.push(`<option value="${n}"${n === lv ? " selected" : ""}>L${n}</option>`);
    return `<select class="wbs-lvl-sel" title="레벨 (하위 Task 함께 · Alt+←→)" data-change="WbsMove.setLevel" data-change-args="${UiEvents.args(idx, "$value")}">${opts.join("")}</select>`;
  },
  // 줄의 [↕] 버튼
  button(row, idx) {
    return `<button type="button" class="btn-xs wbs-move-btn" title="${this.movable(row) ? "이동 — 순서 · 다른 부모 (Alt+↑↓)" : "단계(L1 · L2)는 옮기지 않음"}" data-click="WbsMove.open" data-click-args="${UiEvents.args(idx)}"${this.movable(row) ? "" : " disabled"}>↕</button>`;
  },

  setLevel(idx, value) {
    const row = wbsData[idx];
    if (!row) return;
    changeTaskLevel(idx, (parseInt(value, 10) || row.level) - row.level);
    WbsDetail.select(row, true);
    this._paint();
  },
  order(dir) {
    const row = this._ref || WbsDetail.row();
    const idx = wbsData.indexOf(row);
    if (idx === -1 || !this.movable(row)) return;
    moveTaskOrder(idx, dir);
    WbsDetail.select(row, true);
    this._paint();
  },

  // 하위 Task 범위 [시작, 끝)
  _span(row) { const i = wbsData.indexOf(row); return [i, getSubtreeEndIndex(i)]; },
  _kids(parent, skip) {   // parent 의 바로 아래 자식 (skip 의 하위 묶음은 뺌)
    const pi = wbsData.indexOf(parent), pend = getSubtreeEndIndex(pi), lv = parent.level + 1, out = [];
    const [s0, s1] = skip ? this._span(skip) : [-1, -1];
    for (let j = pi + 1; j < pend; j++) if (wbsData[j].level === lv && (j < s0 || j >= s1)) out.push(wbsData[j]);
    return out;
  },
  // 그 부모 밑으로 갈 수 있는지 → "" 이면 됨, 아니면 이유
  check(row, parent) {
    if (!this.movable(row)) return "단계(L1 · L2)는 옮기지 않습니다.";
    if (!parent) return "그 WBS ID 의 Task 가 없습니다.";
    if (parent.system !== row.system) return "다른 서브시스템으로는 옮기지 않습니다 (서브시스템 칸으로 바꾸세요).";
    if ((parent.level || 1) < 2) return "단계(L2) 아래로만 옮길 수 있습니다.";
    const [s0, s1] = this._span(row), pi = wbsData.indexOf(parent);
    if (pi >= s0 && pi < s1) return "자기 자신이나 자기 하위 Task 밑으로는 옮길 수 없습니다.";
    const deepest = Math.max(...wbsData.slice(s0, s1).map(t => t.level || 1)) + (parent.level + 1 - row.level);
    if (deepest > this.MAX) return I18N.tf("옮기면 하위 Task 가 L{n} 이 되어 L5 를 넘습니다.", { n: deepest });
    return "";
  },
  // 옮긴 뒤 자리: 몇 번째(1부터, 비우면 맨 끝) → { kids, k(1부터), id }
  place(row, parent, pos) {
    const kids = this._kids(parent, row), n = parseInt(pos, 10);
    const k = n >= 1 && n <= kids.length ? n : kids.length + 1;
    return { kids, k, id: `${parent.id}.${k}`, end: !(n >= 1 && n <= kids.length) };
  },
  moveTo(row, parent, pos) {
    const err = this.check(row, parent);
    if (err) return showToast("⚠️ " + err, "warning");
    if (wbsRowBlocked(row) || wbsUpperBlocked(Math.min(row.level, parent.level + 1))) return;
    const next = wbsData.map(t => ({ t, level: t.level, system: t.system })), pi = wbsData.indexOf(parent);
    if (getSubtreeEndIndex(pi) === pi + 1) next.splice(pi + 1, 0, { t: undefined, level: parent.level + 1, system: parent.system });   // 하위가 없던 부모가 상위 Task 가 됨
    wbsAskActualLost(next, () => this._moveNow(row, parent, pos));
  },
  _moveNow(row, parent, pos) {
    const { kids, k } = this.place(row, parent, pos);
    const oldId = row.id, [s0, s1] = this._span(row), d = parent.level + 1 - row.level;
    const block = wbsData.splice(s0, s1 - s0);
    block.forEach(t => { t.level = (t.level || 1) + d; });
    const at = k <= kids.length ? wbsData.indexOf(kids[k - 1]) : getSubtreeEndIndex(wbsData.indexOf(parent));
    wbsData.splice(at, 0, ...block);
    rebuildAll();
    WbsDetail.select(row, true);
    this._paint();
    showToast(I18N.tf("✅ [{name}] 와 하위 {n}건을 [{p}] 아래 {k}번째로 옮겼습니다 ({a} → {b})", { name: row.name || "", n: block.length - 1, p: `${parent.id} ${parent.name || ""}`, k, a: oldId, b: row.id }));
  },

  // ---- 상자 ----
  _box() {
    let b = document.getElementById("wbsMoveBox");
    if (b) return b;
    b = document.createElement("div");
    b.id = "wbsMoveBox"; b.className = "wbs-move-box"; b.hidden = true;
    document.body.appendChild(b);
    return b;
  },
  open(idx) {
    const row = wbsData[idx];
    if (!this.movable(row)) return;
    this._ref = row;
    WbsDetail.select(row);
    const b = this._box();
    b.innerHTML = `<div class="wmb-head"><b class="wmb-title"></b><div class="wmb-kids"></div></div>
      <div class="wmb-row"><span class="wmb-lbl">순서</span><button type="button" class="btn btn-sm" data-click="WbsMove.order" data-click-args="[-1]">▲ 위로</button><button type="button" class="btn btn-sm" data-click="WbsMove.order" data-click-args="[1]">▼ 아래로</button><span class="wmb-hint">Alt+↑↓</span></div>
      <div class="wmb-row"><span class="wmb-lbl">부모</span><input id="wmbParent" class="wmb-in" placeholder="WBS ID · 이름" autocomplete="off" data-input="WbsMove.preview">
        <span>몇 번째</span><input id="wmbPos" class="wmb-in wmb-pos" type="number" min="1" placeholder="맨 끝" data-input="WbsMove.preview">
        <button type="button" class="btn btn-sm btn-primary" data-click="WbsMove.go">이동</button></div>
      <div class="wmb-sug" id="wmbSug"></div>
      <div class="wmb-prev" id="wmbPrev"></div>
      <div class="wmb-foot"><button type="button" class="btn btn-sm" data-click="WbsMove.close">닫기</button></div>`;
    b.hidden = false;
    this._paint();
    I18N.translateTree(b);
    const inp = document.getElementById("wmbParent");
    if (inp) inp.focus();
  },
  close() { const b = document.getElementById("wbsMoveBox"); if (b) b.hidden = true; this._ref = null; },
  isOpen() { const b = document.getElementById("wbsMoveBox"); return !!(b && !b.hidden); },
  // 상자 머리 · 자리 (줄이 옮겨 가도 그 줄 옆에)
  _paint() {
    const b = document.getElementById("wbsMoveBox");
    if (!b || b.hidden) return;
    const row = this._ref;
    if (!row || wbsData.indexOf(row) === -1) return this.close();
    const [s0, s1] = this._span(row), n = s1 - s0 - 1;
    b.querySelector(".wmb-title").textContent = `[${row.id} ${row.name || ""}] 이동`;
    b.querySelector(".wmb-kids").textContent = n ? I18N.tf("하위 Task {n}건도 함께 이동합니다", { n }) : I18N.t("하위 Task 없음");
    this.preview();
    requestAnimationFrame(() => {
      const tr = document.querySelector(`#wbsTableBody tr[data-wbs-id="${CSS.escape(String(row.id))}"]`);
      const r = (tr ? tr.querySelector(".wbs-move-btn") || tr : null);
      if (!r) return;
      const rc = r.getBoundingClientRect();
      b.style.left = Math.max(8, Math.min(window.innerWidth - b.offsetWidth - 8, rc.right - b.offsetWidth)) + "px";
      b.style.top = Math.min(window.innerHeight - b.offsetHeight - 8, rc.bottom + 4) + "px";
    });
  },
  // 부모 칸: WBS ID 가 맞으면 그 Task, 아니면 이름으로 찾은 후보
  _parentOf(q) {
    const row = this._ref;
    q = String(q || "").trim();
    if (!q || !row) return { hit: null, list: [] };
    const same = wbsData.filter(t => t.system === row.system && (t.level || 1) >= 2);
    const hit = same.find(t => String(t.id) === q) || null;
    const low = q.toLowerCase();
    const list = same.filter(t => String(t.id).startsWith(q) || String(t.name || "").toLowerCase().includes(low)).slice(0, 8);
    return { hit, list };
  },
  preview() {
    const row = this._ref, pv = document.getElementById("wmbPrev"), sug = document.getElementById("wmbSug");
    if (!row || !pv) return;
    const q = document.getElementById("wmbParent").value, pos = document.getElementById("wmbPos").value;
    const { hit, list } = this._parentOf(q);
    sug.innerHTML = !q || hit ? "" : list.map(t => `<button type="button" class="wmb-cand" data-click="WbsMove.pick" data-click-args="${UiEvents.args(String(t.id))}"${this.check(row, t) ? " disabled" : ""}><b>${escapeHtml(t.id)}</b> ${escapeHtml(t.name || "")}</button>`).join("") || `<span class="wmb-hint">${I18N.t("맞는 Task 가 없습니다")}</span>`;
    if (!hit) { pv.textContent = q ? "" : I18N.t("옮길 부모의 WBS ID 를 넣으세요 (같은 부모 + 몇 번째 = 그 자리로)"); pv.classList.remove("is-bad"); return; }
    const err = this.check(row, hit);
    if (err) { pv.textContent = "⚠️ " + err; pv.classList.add("is-bad"); return; }
    const p = this.place(row, hit, pos);
    pv.classList.remove("is-bad");
    pv.textContent = I18N.tf("→ {p} (자식 {n}개) · 옮기면 {id} 가 됩니다{end}", { p: `${hit.id} ${hit.name || ""}`, n: p.kids.length, id: p.id, end: pos && p.end ? " " + I18N.t("(맨 끝)") : "" });
  },
  pick(id) { const i = document.getElementById("wmbParent"); if (i) { i.value = id; this.preview(); document.getElementById("wmbPos").focus(); } },
  go() {
    const row = this._ref;
    const { hit } = this._parentOf(document.getElementById("wmbParent").value);
    if (!row || !hit) return showToast("⚠️ 옮길 부모의 WBS ID 를 넣으세요.", "warning");
    this.moveTo(row, hit, document.getElementById("wmbPos").value);
  }
};
window.WbsMove = WbsMove;

// 줄 안의 무엇을 누르든 그 줄이 「선택된 줄」 (줄 번호가 아니라 그 Task)
document.addEventListener("pointerdown", e => {
  const tr = e.target && e.target.closest ? e.target.closest("#wbsTableBody tr[data-wbs-id]") : null;
  if (!tr) return;
  const id = tr.getAttribute("data-wbs-id"), row = wbsData.find(t => String(t.id) === id);
  if (row && row !== WbsDetail._ref) WbsDetail.select(row);
});
// 키보드: Alt+↑↓ 순서 · Alt+←→ 레벨 (WBS 화면 · 선택된 줄), Esc 상자 닫기 → 선택 풀기
document.addEventListener("keydown", e => {
  const pane = document.getElementById("tab-wbs");
  if (!pane || !pane.classList.contains("active")) return;
  if (e.key === "Escape") {
    if (WbsMove.isOpen()) { WbsMove.close(); e.preventDefault(); }
    else if (!WbsDetail.isOpen() && WbsDetail._ref) WbsDetail.clearSel();
    return;
  }
  if (!e.altKey || e.ctrlKey || e.metaKey) return;
  const row = WbsMove._ref || WbsDetail.row();
  if (!WbsMove.movable(row)) return;
  const idx = wbsData.indexOf(row);
  if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); WbsMove._ref = row; WbsMove.order(e.key === "ArrowUp" ? -1 : 1); if (!WbsMove.isOpen()) WbsMove._ref = null; }
  else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); WbsMove.setLevel(idx, row.level + (e.key === "ArrowLeft" ? -1 : 1)); }
});
window.addEventListener("resize", () => WbsMove._paint());

// -----------------------------------------------------------------------------
// 레벨 · 순서 · 서브시스템 바꾸기 (하위 Task 함께, WBS ID 는 다시 매김)
// -----------------------------------------------------------------------------
function changeTaskLevel(idx, delta) {
  const row = wbsData[idx];
  if (!row || !delta || wbsRowBlocked(row)) return;
  if (!WbsMove.movable(row)) return showToast("서브시스템(L1) · 단계(L2)의 레벨은 고정되어 있습니다.");
  if (wbsUpperBlocked(Math.min(row.level, row.level + delta))) return;
  const end = getSubtreeEndIndex(idx);
  const subtree = wbsData.slice(idx, end);
  const nextLvl = row.level + delta;
  const maxLvl = Math.max(...subtree.map(t => t.level || 1)) + delta;
  if (nextLvl < WbsMove.MIN || maxLvl > WbsMove.MAX) {
    showToast(`단위 Task 레벨은 L${WbsMove.MIN} ~ L${WbsMove.MAX} 범위 내에서만 조정 가능합니다. (하위 Task 포함 최대 L${maxLvl})`);
    return renderWbsTable();
  }
  if (delta > 0) {
    const prev = wbsData[idx - 1];
    if (!prev || (prev.system || "").trim() !== (row.system || "").trim() || nextLvl > (prev.level || 1) + 1) {
      showToast(`직전 Task(L${prev ? prev.level : "-"}) 아래로만 내릴 수 있습니다. (최대 L${prev ? (prev.level || 1) + 1 : 2}) — 다른 부모로는 [↕ 이동]`);
      return renderWbsTable();
    }
  }
  const oldId = row.id, block = new Set(subtree);
  wbsAskActualLost(wbsData.map(t => ({ t, level: (t.level || 1) + (block.has(t) ? delta : 0), system: t.system })), () => {
    subtree.forEach(t => { t.level = (t.level || 1) + delta; });
    rebuildAll();
    WbsMove._paint();
    showToast(`🔢 [${oldId} → ${row.id}] 레벨 L${nextLvl - delta} → L${nextLvl} 변경 (하위 ${subtree.length - 1}건 포함) · WBS ID 자동 다시 매기기 완료`);
  });
}

// 서브시스템 변경: 하위 과업을 함께 대상 서브시스템 마지막으로 이동 후 재채번
function changeTaskSystem(idx, sys) {
  const row = wbsData[idx];
  if (!row || !sys || row.system === sys || wbsUpperBlocked(row.level)) return;
  if (row.level === 1) {
    showToast("서브시스템 루트(L1)는 다른 서브시스템으로 이동할 수 없습니다. 프로젝트 설정에서 서브시스템명을 변경하세요.");
    renderWbsTable();
    return;
  }
  // 옮기면 그 서브시스템의 단계(L2)가 됨 — 권한이 없는 곳으로 옮기면 저장할 때 원래 서브시스템에서만 빠져 Task 가 사라짐
  if (wbsRowBlocked(row) || wbsRowBlocked(row, sys) || wbsUpperBlocked(2)) return renderWbsTable();
  const end = getSubtreeEndIndex(idx);
  const block = wbsData.splice(idx, end - idx);
  const baseLvl = block[0].level;
  block.forEach(t => { t.system = sys; t.level = Math.max(2, t.level - baseLvl + 2); });
  delete block[0].phaseKey;   // 표준 단계 연결은 새 서브시스템의 단계로 다시
  if (baseLvl > 2) block[0].weight = WbsWeight.phaseDefault(wbsData, block[0]);   // 하위 Task 의 점수 · 몫이 단계 비중이 되지 않게
  let insertAt = wbsData.length;
  for (let i = wbsData.length - 1; i >= 0; i--) {
    if ((wbsData[i].system || "").trim() === sys) { insertAt = i + 1; break; }
  }
  wbsData.splice(insertAt, 0, ...block);
  WbsWeight.linkPhases([sys]);
  rebuildAll();
  showToast(`🔀 Task(하위 ${block.length - 1}건 포함)을 [${sys}] 서브시스템 마지막으로 이동하고 WBS ID 를 다시 매기기했습니다.`);
}

// 같은 부모 안에서 한 칸 위 · 아래 (하위 함께)
function moveTaskOrder(idx, direction) {
  const row = wbsData[idx];
  if (!WbsMove.movable(row) || wbsRowBlocked(row) || wbsUpperBlocked(row.level)) return;
  const sys = (row.system || "").trim();
  const lvl = row.level;
  const blockStart = idx;
  const blockEnd = getSubtreeEndIndex(idx);

  if (direction === -1) {
    let prevStart = -1;
    for (let i = idx - 1; i >= 0; i--) {
      if ((wbsData[i].system || "").trim() !== sys || wbsData[i].level < lvl) break;
      if (wbsData[i].level === lvl) {
        prevStart = i;
        break;
      }
    }
    if (prevStart < 0) {
      showToast("현재 상위 그룹 내에서 가장 첫 번째 Task입니다. 다른 부모로는 [↕ 이동] 의 부모 칸에 WBS ID 를 넣으세요.");
      return;
    }
    const movingBlock = wbsData.splice(blockStart, blockEnd - blockStart);
    wbsData.splice(prevStart, 0, ...movingBlock);
    rebuildAll();
  } else if (direction === 1) {
    const nextStart = blockEnd;
    if (
      nextStart >= wbsData.length ||
      (wbsData[nextStart].system || "").trim() !== sys ||
      wbsData[nextStart].level !== lvl
    ) {
      showToast("현재 상위 그룹 내에서 가장 마지막 Task입니다. 다른 부모로는 [↕ 이동] 의 부모 칸에 WBS ID 를 넣으세요.");
      return;
    }
    const nextEnd = getSubtreeEndIndex(nextStart);
    const nextBlock = wbsData.splice(nextStart, nextEnd - nextStart);
    wbsData.splice(blockStart, 0, ...nextBlock);
    rebuildAll();
  }
}

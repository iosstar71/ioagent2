// =============================================================================
// 붙인 값과 지금 값이 다를 때 — 유지 · 덮어쓰기 고르기 (WbsKeep)
// -----------------------------------------------------------------------------
//  WBS 엑셀 편집에 붙여넣기 · 엑셀 올리기 두 길이 같은 묶음 · 같은 규칙을 씀 (2026-12-29 사용자)
//   actual 실적(%) · 실제 시작 · 실제 종료 : 하나라도 다르면. 덮어쓰면 빈칸 = 0% · 날짜 없음
//   score  가중치 점수                    : 다르면. 덮어쓰면 빈칸 = 1
//   link   담당자 · 산출물 · 요구사항 ID · 선행 Task : 빈칸이라 지금 값이 지워질 때만 (적은 값은 묻지 않고 반영)
//   base   기준선                         : 이름이 바뀐 줄에 기준선이 남아 있을 때만 (기준선을 고칠 수 있는 사람에게만)
//  계획 시작 · 종료는 묻지 않음 — 적은 그대로 (빈칸 = 나중에 정함)
//  paste = 그 줄에 붙인(파일에 적힌) 칸만 { 칸: 값 }, 빈칸은 "" · 읽을 수 없는 값과 없는 열은 넣지 않음
// =============================================================================
var WbsKeep = {
  ACTUAL: ["aProg", "aStart", "aEnd"],
  LINK: ["owner", "output", "reqId", "pred"],
  KINDS: [
    { k: "actual", label: "실적(%) · 실제 시작 · 실제 종료", blank: "빈칸은 실적 0%" },
    { k: "score", label: "가중치 점수", blank: "빈칸은 1" },
    { k: "link", label: "담당자 · 산출물 · 요구사항 ID · 선행 Task", blank: "빈칸이면 지움" },
    { k: "base", label: "이름이 바뀐 줄의 기준선", blank: "이름만 고쳤으면 유지, 다른 일이면 새 Task", keep: "기준선 유지", over: "새 Task (기준선 없음)" }
  ],
  choice: {},            // 고른 것 { actual: "keep" | "over", … }
  _rows: {},             // 묶음마다 해당하는 줄
  _file: new WeakMap(),  // 엑셀에서 읽은 행 → { paste, leaf }

  get FIELDS() { return ["name", "weightScore"].concat(this.ACTUAL, this.LINK); },
  _pct(v) { return Math.max(0, Math.min(100, parseFloat(String(v === undefined || v === null ? "" : v).replace(/[^0-9.-]/g, "")) || 0)); },
  _score(v) { const n = parseFloat(v); return isNaN(n) ? 1 : Math.max(0, n); },
  _text(v) { return String(v === undefined || v === null ? "" : v).trim(); },
  // 붙인 칸의 값 (빈칸 = 덮어쓸 때의 값)
  value(k, v) { return k === "aProg" ? this._pct(v) : k === "weightScore" ? this._score(v) : k === "aStart" || k === "aEnd" ? DayUtil.parse(v) || "" : this._text(v); },
  // 붙인 칸만 골라 담음: 읽을 수 없는 날짜 · 숫자는 뺌 (지금 값을 둠)
  pick(raw) {
    const out = {};
    this.FIELDS.filter(k => k in raw).forEach(k => {
      const v = this._text(raw[k]);
      if (v && ((k === "aStart" || k === "aEnd") ? DayUtil.parse(v) === null : (k === "aProg" || k === "weightScore") && !/\d/.test(v))) return;
      out[k] = v;
    });
    return out;
  },

  // 이 줄이 어느 묶음에 해당하나. leaf: 반영한 뒤 최하위 Task 인가 (상위의 실적 · 점수는 계산 값이라 보지 않음)
  kinds(prev, paste, leaf) {
    const out = [];
    if (leaf && this.ACTUAL.some(k => k in paste && this.value(k, paste[k]) !== (k === "aProg" ? this._pct(prev[k]) : DayUtil.parse(prev[k]) || ""))) out.push("actual");
    if (leaf && prev.isLeaf && prev.level > 2 && "weightScore" in paste && this._score(paste.weightScore) !== WBSEngine.scoreOf(prev)) out.push("score");
    if (this.LINK.some(k => paste[k] === "" && this._text(prev[k]))) out.push("link");
    if (leaf && prev.bHist && paste.name && paste.name !== this._text(prev.name) && Baseline.current(projectConfig) && BaselineUI.canEdit()) out.push("base");
    return out;
  },

  // 고르기 시작: pairs = [{ prev, paste, leaf }]. 처음 선택은 모두 유지
  begin(pairs) {
    this.choice = {}; this._rows = {};
    pairs.forEach(x => { if (x.prev) this.kinds(x.prev, x.paste, x.leaf).forEach(k => { (this._rows[k] = this._rows[k] || []).push(x); }); });
    Object.keys(this._rows).forEach(k => { this.choice[k] = "keep"; });
    return this;
  },
  set(k, v) { this.choice[k] = v; },

  // next = 반영할 행을 고른 대로 맞춤 (고르지 않았으면 그대로)
  settle(next, prev, paste, leaf, choice) {
    if (!choice || !paste || !prev || !prev._uid) return;
    this.kinds(prev, paste, leaf).filter(k => choice[k]).forEach(k => {
      const over = choice[k] === "over", put = keys => keys.filter(f => f in paste).forEach(f => { next[f] = over ? this.value(f, paste[f]) : prev[f]; });   // 붙인 칸만 — 그 뒤에 직접 고친 칸은 그대로
      if (k === "actual") put(this.ACTUAL);
      else if (k === "score") put(["weightScore"]);
      else if (k === "link") this.LINK.filter(f => paste[f] === "").forEach(f => { next[f] = over ? "" : prev[f]; if (!over && f === "pred") next.predUids = prev.predUids; if (!over && f === "reqId") next.reqUid = prev.reqUid; });
      else if (over) [next, prev].forEach(t => { delete t.bHist; delete t.bW; });   // 예전 행의 것도 — 올리기는 예전 행의 기준선을 이어 받음 (Baseline.carry)
    });
  },

  // ---- 엑셀 올리기 ----
  seen(row, paste, leaf) { this._file.set(row, { paste, leaf }); },
  _filePairs(rows) {
    const now = new Map(wbsData.map(t => [t._uid, t]));
    return rows.filter(r => r && this._file.has(r)).map(r => Object.assign({ next: r, prev: now.get(r._uid) }, this._file.get(r)));
  },
  beginFile(rows) { return this.begin(this._filePairs(rows)); },
  settleFile(rows) { this._filePairs(rows).forEach(x => this.settle(x.next, x.prev, x.paste, x.leaf, this.choice)); },

  // ---- 화면 (확인 창 안) ----
  _example(k, x) {
    const p = x.prev, blank = I18N.t("빈칸"), pct = t => `${this._pct(t.aProg)}%`;
    if (k === "actual") return "aProg" in x.paste && this._pct(x.paste.aProg) !== this._pct(p.aProg) ? `${pct(p)} → ${x.paste.aProg === "" ? blank : this._pct(x.paste.aProg) + "%"}` : I18N.t("날짜가 다름");
    if (k === "score") return `${WBSEngine.scoreOf(p)} → ${x.paste.weightScore === "" ? blank : this._score(x.paste.weightScore)}`;
    if (k === "link") return this.LINK.filter(f => x.paste[f] === "" && this._text(p[f])).map(f => `${I18N.t(WbsCols.label(f))} ${f === "owner" ? Who.name(p[f]) : p[f]}`).join(", ") + ` → ${blank}`;
    return `→ ${x.paste.name}`;
  },
  html() {
    const list = this.KINDS.filter(d => this._rows[d.k]);
    if (!list.length) return "";
    const radio = (d, v, t) => `<label><input type="radio" name="keep_${d.k}" value="${v}" ${this.choice[d.k] === v ? "checked" : ""} data-change="WbsKeep.set" data-change-args="${UiEvents.args(d.k, v)}"> <span>${t}</span></label>`;
    return `<div class="keep-box"><div class="keep-head">붙인 값이 지금 값과 다른 줄이 있습니다. 어느 쪽을 쓸까요?</div>${list.map(d => {
      const rows = this._rows[d.k], x = rows[0];
      return `<div class="keep-row"><div><b>${d.label}</b> <span class="keep-n">${escapeHtml(I18N.tf("{n}줄", { n: rows.length }))}</span>
        <div class="keep-ex">${escapeHtml(I18N.tf("예: [{id}] {name}", { id: x.prev.id, name: x.prev.name || "" }))} ${escapeHtml(this._example(d.k, x))}</div><div class="keep-ex">${d.blank}</div></div>
        <div class="keep-pick">${radio(d, "keep", d.keep || "지금 값 유지")}${radio(d, "over", d.over || "붙인 값으로 덮어쓰기")}</div></div>`;
    }).join("")}</div>`;
  },
  // 반영한 뒤 알림에 붙일 글 — 유지해서 들어가지 않은 붙인 값이 있음을 알림
  note() {
    const kept = this.KINDS.filter(d => this._rows[d.k] && this.choice[d.k] === "keep");
    return kept.length ? "\n" + I18N.tf("지금 값을 유지한 것: {list}", { list: kept.map(d => `${I18N.t(d.label)} ${I18N.tf("{n}줄", { n: this._rows[d.k].length })}`).join(", ") }) : "";
  }
};
window.WbsKeep = WbsKeep;

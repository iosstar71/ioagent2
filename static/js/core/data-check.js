// =============================================================================
// 자료 관리 — 비교 (복원 · 합치기 전에 무엇이 바뀌는지) · 자료 점검 (DataCheck)
// -----------------------------------------------------------------------------
//  같은 행 = 바뀌지 않는 키 _uid 가 같으면 같은 행, _uid 가 없거나 못 찾으면 ID 로 (Migrate "row-uids")
//  점검: ID 중복 · 서브시스템 목록에 없는 행 · 없는 Task 를 가리키는 선행 Task
// =============================================================================
var DataCheck = {
  LIST_KEYS: ["wbsData", "reqMasterData", "vocData", "defectData", "patchData", "dependencyData", "riskData", "deliverablesData", "meetingsData", "noticesData", "communicationsData", "weeklyReportsData"],
  // 서브시스템으로 나누는 자료 (점검: 서브시스템 목록에 없는 행)
  SYS_KEYS: ["wbsData", "reqMasterData", "vocData", "defectData", "patchData", "dependencyData", "riskData", "deliverablesData"],
  // 산출물 번호는 화면 순번(합치기 때 다시 매김)이라 ID 중복 점검에서 뺌
  ID_KEYS: ["wbsData", "reqMasterData", "vocData", "defectData", "patchData", "dependencyData", "riskData", "meetingsData", "noticesData", "communicationsData"],

  label(k) { return (typeof ProjectData !== "undefined" && ProjectData.LABELS && ProjectData.LABELS[k]) || k; },

  // 행 두 묶음 비교 → { add, change, del }
  diff(oldRows, newRows) {
    const olds = (Array.isArray(oldRows) ? oldRows : []).filter(r => r && typeof r === "object");
    const news = (Array.isArray(newRows) ? newRows : []).filter(r => r && typeof r === "object");
    const byUid = new Map(), byId = new Map(), used = new Set();
    olds.forEach(r => {
      if (r._uid) byUid.set(r._uid, r);
      if (r.id !== undefined && r.id !== "" && !byId.has(String(r.id))) byId.set(String(r.id), r);
    });
    let add = 0, change = 0;
    news.forEach(r => {
      let o = r._uid ? byUid.get(r._uid) : null;
      if (!o && r.id !== undefined && r.id !== "") o = byId.get(String(r.id));
      if (!o || used.has(o)) { add++; return; }
      used.add(o);
      if (JSON.stringify(r) !== JSON.stringify(o)) change++;
    });
    return { add, change, del: olds.length - used.size };
  },
  // 자료 묶음별 비교 글 (바뀌는 것만) — 확인 창에 씀
  diffText(oldData, newData, keys) {
    const parts = [];
    (keys || this.LIST_KEYS).forEach(k => {
      if (!newData || !Array.isArray(newData[k])) return;
      const d = this.diff(oldData && oldData[k], newData[k]);
      if (!d.add && !d.change && !d.del) return;
      parts.push(I18N.tf("{name} 추가 {a} · 수정 {c} · 삭제 {d}", { name: this.label(k), a: d.add, c: d.change, d: d.del }));
    });
    return parts.length ? parts.join("\n") : I18N.t("바뀌는 행 없음");
  },

  // ---- 자료 점검 ----
  run() {
    const out = [];
    const get = k => { const v = DataRegistry.get(k); return Array.isArray(v) ? v.filter(r => r && typeof r === "object") : []; };
    this.ID_KEYS.forEach(k => {
      const seen = new Map();
      get(k).forEach(r => { const id = String(r.id || "").trim(); if (id) seen.set(id, (seen.get(id) || 0) + 1); });
      const dup = [...seen].filter(([, n]) => n > 1).map(([id]) => id);
      if (dup.length) out.push({ kind: "dup", key: k, n: dup.length, ids: dup });
    });
    const subs = typeof getAllSubsystemNames === "function" ? getAllSubsystemNames() : [];
    const known = new Set(subs.concat(subs.map(s => WBSEngine.getSubsystemCode(s))).concat(["PMO", "ALL", "공통"]));
    if (subs.length) this.SYS_KEYS.forEach(k => {
      const bad = get(k).filter(r => !String(r.system || "").trim() || !known.has(String(r.system).trim()));
      if (bad.length) out.push({ kind: "sys", key: k, n: bad.length, ids: bad.map(r => String(r.id || r.name || r.title || "")).filter(Boolean) });
    });
    const wbs = get("wbsData");
    const ids = new Set(wbs.map(t => String(t.id)));
    const broken = [];
    wbs.forEach(t => WBSEngine.predIds(t).forEach(p => { if (!ids.has(p)) broken.push(`${t.id} → ${p}`); }));
    if (broken.length) out.push({ kind: "pred", key: "wbsData", n: broken.length, ids: broken });
    return out;
  },
  KIND_TEXT: { dup: "ID 중복", sys: "서브시스템 목록에 없는 행", pred: "없는 Task 를 가리키는 선행 Task" },
  render() {
    const box = document.getElementById("dcResult");
    if (!box) return;
    const list = this.run();
    box.innerHTML = list.length
      ? `<ul class="dc-list">${list.map(x => `<li><b>${escapeHtml(this.label(x.key))}</b> · <span class="dc-kind">${escapeHtml(I18N.t(this.KIND_TEXT[x.kind]))}</span> <b>${x.n}</b>`
        + `<span class="dc-ids">${escapeHtml(x.ids.slice(0, 12).join(", "))}${x.ids.length > 12 ? " …" : ""}</span></li>`).join("")}</ul>`
      : `<div class="dc-ok">✅ ${escapeHtml(I18N.t("문제를 찾지 못했습니다."))}</div>`;
  }
};
window.DataCheck = DataCheck;

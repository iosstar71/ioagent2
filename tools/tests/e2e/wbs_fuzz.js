// WBS 편집을 무작위로 섞어 해 보며 규칙이 깨지는지 보는 시험 (page.evaluate 에 넘김, 샘플 프로젝트를 연 상태) → { bad: [...], n, saved, same }
//  편집: 하위 · 동위 추가, 삭제, 레벨, 순서, 다른 부모, 서브시스템, 실적, 일정, 담당자, 점수, + Task, 엑셀 편집 창
//  규칙: 번호 · 고유 키가 겹치지 않음, 레벨을 건너뛰지 않음, 최하위 표시 · 실제 종료일 = 실적 100%, 선행 · 외부 의존이 같은 Task 를 가리킴(관계 종류 · 여유일 그대로),
//        엑셀 편집 창의 [정리] 미리 보기 = [반영] 결과, 저장한 것 = 화면
//  a = { seed, n: 횟수, ms: 최대 시간 }. 자료는 시험 전으로 되돌리지 않음 (부르는 쪽에서)
module.exports = async a => {
  let s = a.seed * 7919 + 13;
  const R = n => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n; }, pick = l => l[R(l.length)], at = t => wbsData.indexOf(t);
  const ask = window.openConfirmDialog, toast = window.showToast, E = WbsSheetEditor, bad = [], t0 = Date.now();
  window.openConfirmDialog = (m, f) => f(); window.showToast = () => {};
  const set = (t, k, v) => t.isLeaf && UiH.set("wbsData", at(t), k, v, "rebuildAll");
  const sheet = t => {
    E.open(t.system);
    for (let k = 1 + R(4); k > 0; k--) {
      const r = pick(E._rows.filter(x => x.level > 2)); if (!r) break;
      [() => E.insertRows(r._uid, !!R(2), 1 + R(2)), () => E.removeRows([r._uid]), () => E.shiftLevel([r._uid], R(2) ? 1 : -1), () => E.moveRows([r._uid], R(2) ? 1 : -1),
        () => E.setCell(r._uid, "aProg", String(R(101))), () => E.shiftDates([r._uid], R(9)), () => E.undo()][R(7)]();
    }
    E.tidy();
    const line = (r, p) => [r._uid, r.id, r.level, r.pred || "", p].join("|"), pre = E._rows.map(r => line(r, r._calc.aProg)), sys = E._scope;
    E._commitApply(); WbsPhaseMap.close();
    const now = wbsData.filter(x => x.system === sys).map(r => line(r, r.aProg)), i = pre.findIndex((x, k) => x !== now[k]);
    if (i !== -1 || pre.length !== now.length) return `tidy preview differs from apply: ${pre[i]} / ${now[i]}`;
  };
  const ops = {
    child: t => addChildTask(at(t)), sibling: t => addSiblingTask(at(t)), remove: t => { if (t.level > 2) deleteWbsRow(at(t)); }, level: t => changeTaskLevel(at(t), R(2) ? 1 : -1),
    order: t => moveTaskOrder(at(t), R(2) ? 1 : -1), parent: t => WbsMove.moveTo(t, pick(wbsData.filter(x => x.system === t.system && x.level >= 2)), R(4) || ""),
    system: t => { if (t.level > 2 && !R(3)) changeTaskSystem(at(t), pick(subsystemsMeta).name); }, progress: t => set(t, "aProg", pick([0, 30, 55, 100])),
    dates: t => set(t, "pStart", `2027-0${1 + R(9)}-1${R(9)}`), owner: t => WbsOwner.set(at(t), pick(projectUsers).name), add: () => addNewRow(),
    score: t => t.isLeaf && WbsWeight.setScore(at(t), pick([0.5, 1, 2, ""])), sheet
  };
  const linked = (ids, uids, by) => ids.length === uids.length && ids.every((x, k) => (by.get(uids[k]) || {}).id === x);
  const broken = () => {
    const o = [], ids = new Set(), by = new Map(wbsData.map(t => [t._uid, t]));
    wbsData.forEach((t, i) => {
      const prev = wbsData[i - 1], n = wbsData[i + 1], leaf = !(n && n.system === t.system && n.level > t.level), first = !prev || prev.system !== t.system;
      if (ids.has(t.id) || by.get(t._uid) !== t) o.push("number or key used twice " + t.id);
      if (first ? t.level !== 1 : t.level === 1 || t.level > prev.level + 1) o.push(`level ${t.id} L${t.level}`);
      if (String(t.id).split(".").length !== t.level) o.push("depth " + t.id);
      if (leaf !== !!t.isLeaf) o.push("leaf mark " + t.id);
      if (!(t.aProg >= 0 && t.aProg <= 100) || (leaf && (t.aProg >= 100) !== !!t.aEnd)) o.push(`actuals ${t.id} ${t.aProg}% ${t.aEnd}`);
      if (!linked(WBSEngine.predIds(t), t.predUids || [], by)) o.push(`predecessor ${t.id} ← ${t.pred}`);
      ids.add(t.id);
    });
    dependencyData.forEach(d => { if (!linked(Metrics.depTaskIds(d), d.taskUids || [], by)) o.push(`dependency ${d.id} → ${d.tasks}`); });
    return o;
  };
  const rels = () => new Map(wbsData.filter(t => t.pred).map(t => [t._uid, WBSEngine.preds(t).map((p, k) => [(t.predUids || [])[k], p.type, p.lag].join(" "))]));
  let n = 0;
  try {
    const leaves = wbsData.filter(t => t.isLeaf);
    for (let i = 0; i < 12; i++) { const x = pick(leaves), y = pick(leaves); if (x !== y && !x.pred && !WBSEngine.predCycle(wbsData, x, y.id)) { x.pred = y.id + pick(["", "SS+3", "FF-1"]); x.predUids = [y._uid]; } }
    rebuildAll();
    for (; n < a.n && Date.now() - t0 < a.ms && !bad.length; n++) {
      const k = pick(Object.keys(ops)), t = pick(wbsData.filter(x => x.level >= 2)), was = rels(), where = `${n} ${k} ${t.id} L${t.level}`;
      let err; try { err = ops[k](t); } catch (e) { err = "threw " + e.message; }
      const o = broken(), now = rels(), alive = new Set(wbsData.map(x => x._uid));
      if (typeof err === "string") o.unshift(err);
      was.forEach((list, u) => list.forEach(r => { if (alive.has(u) && alive.has(r.split(" ")[0]) && !(now.get(u) || []).includes(r)) o.push("relation lost " + r); }));
      if (o.length) bad.push([where, ...o.slice(0, 4)]);
    }
    const pack = l => JSON.stringify(l.map(t => [t._uid, t.id, t.name, t.level, t.aProg, t.aStart, t.aEnd, t.pred || "", t.owner || ""])), mine = pack(wbsData);
    const r = await SyncManager.save(null, { notify: false });
    return { n, bad, saved: !!(r && r.ok), same: pack(LocalBackend._read(ProjectContext.current).wbsData) === mine };
  } finally { window.openConfirmDialog = ask; window.showToast = toast; if (E._open) E.close(); }
};

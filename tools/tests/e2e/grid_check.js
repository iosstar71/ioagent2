// 표 편집 공통 모듈(GridSelect) 시험 — 두 판의 E2E 가 함께 씀 (page.evaluate 에 넘김)
//  등록된 모든 목록: 행 복사 · 넣기(새 번호) · 되돌리기 · 삭제 · 첫 행 값으로 채우기 · 여러 단계 되돌리기 뒤 원래대로 / 멤버 표는 칸 기능만
module.exports = async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), out = {}, was = GShell.current;
  const tabs = { req: "tab-req", voc: "tab-voc", defect: "tab-defects", patch: "tab-patch", dep: "tab-dep", deliv: "tab-deliverables" };
  for (const key of Object.keys(tabs)) {
    if (!document.getElementById(tabs[key])) continue;   // 산출물은 Workgroup 에만
    GShell.go(tabs[key]); await wait(60);
    const id = LISTS[key].table, g = GridSelect._grids[id], arr = () => ListKit.arr(key), js = () => JSON.stringify(arr().map(r => [r._uid, r.id, r.name || r.title, r.status, r.system]));
    const extra = [];
    while (g.rows().length < 3) { extra.push(ListKit.add(key, {}, { panel: false })._uid); await wait(20); }
    GridPaste._undos = [];
    const a = js(), n = arr().length, top2 = () => g.rows().slice(0, 2).map(r => r._uid), two = top2(), src = g.rows()[0], title = LISTS[key].title;
    GridSelect.selectRows(id, two); GridSelect.act(id, "copy"); GridSelect.act(id, "paste"); await wait(30);
    const add = arr().filter(r => !JSON.parse(a).some(x => x[0] === r._uid));
    const pasted = add.length === 2 && add.some(r => r[title] === src[title]) && new Set(arr().map(r => String(r.id))).size === arr().length;
    GridPaste.undo(); const back = js() === a;
    GridSelect.selectRows(id, top2()); GridSelect.act(id, "del"); closeConfirmDialog(true); await wait(30);
    const removed = arr().length === n - 2;
    const c = g.cols().findIndex(x => x.key === "status"), list = g.rows();
    let filled = true;
    if (list.length > 0) { GridPaste.undo(); await wait(20); const pick = g.rows().slice(0, 3); GridSelect._set(g, { i: 0, c }, { i: 2, c }, false); GridSelect.act(id, "fill"); filled = new Set(pick.map(r => r.status)).size === 1; GridPaste.undo(); }
    out[key] = [pasted, back, removed, filled, js() === a].join();
    extra.forEach(u => arr().splice(arr().findIndex(r => r._uid === u), 1));   // 시험에 더한 행을 치움
    ListKit.redraw(key);
  }
  out.member = GridSelect.able("memberTable", "del") === null && GridSelect.able("memberTable", "undo") !== null ? "true" : "row delete offered for members";
  GridSelect.clear(); GShell.go(was);
  return out;
};

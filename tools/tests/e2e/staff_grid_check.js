// 투입 인력 표 편집 시험 — 두 판의 E2E 가 함께 씀 (page.evaluate 에 넘김) → { 규칙: true | 틀린 값 }
//  엑셀에서 온 글을 실제 붙여넣기 사건으로 넣어 보고, 자료 · 실행 취소 · 복사한 글을 확인. 자료는 시험 전으로 되돌림
module.exports = async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), cp = v => JSON.parse(JSON.stringify(v)), out = {}, S = StaffList, was = GShell.current, id = S.GRID;
  GShell.go("tab-staffing"); await wait(150);
  const orig = cp(staffingData);
  for (let i = S.rows().length; i < 4; i++) staffingData.push(S.newRow({ empNo: "", name: "시험 " + i }));   // 사람이 적은 자료에서도 (끝나면 뺌)
  S.render();
  const keep = cp(staffingData), toast = window.showToast, write = GridPaste._writeClipboard, said = [];
  let clip = "";
  window.showToast = m => { said.push(String(m)); };
  GridPaste._writeClipboard = function (t) { this.lastCopy = t; clip = t; };
  const back = () => { staffingData = cp(keep); GridPaste._undos = []; GridSelect.clear(); S.render(); said.length = 0; };
  const T = async (name, f) => { back(); try { const r = await f(); out[name] = r === undefined ? true : r; } catch (e) { out[name] = "threw " + e.message; } };
  const facts = l => JSON.stringify(l.map(r => [r._uid, r.empNo, S.nameOf(r), r.subsystem, r.inDate, r.outDate, r.plan, r.actual, r.manual || {}]));
  const at = k => S.gridCols().findIndex(c => c.key === k), months = S.gridCols().filter(c => c.month).map(c => c.key), [m1, m2] = months;
  const td = (line, k) => [...document.querySelectorAll("#staffTableBody tr[data-vkey]")][line].cells[at(k) - (line % 2 ? S.INFO_COLS.length : 0)];
  const paste = (cell, text) => { const d = new DataTransfer(); d.setData("text/plain", text); (cell.querySelector("input, select") || cell).dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); };
  const pick = (a, ka, b, kb, rows) => GridSelect._set(GridSelect._grids[id], { i: a, c: at(ka) }, { i: b, c: at(kb) }, rows), mm = (line, k) => { const x = S.lines()[line]; return (x.r[x.f] || {})[k]; };
  const asking = () => document.getElementById("promptDialogModal")?.style.display === "flex";
  const sheet = () => S.sheet().rows.map(r => r.cells.map(c => typeof c === "number" ? c.toFixed(2) : c)), tsv = rows => rows.map(r => r.map(GridPaste._h.toTsvCell).join("\t")).join("\n");

  await T("the total column comes right before the months, on screen and in the Excel file", () => {
    const k = S.gridCols().map(c => c.key), h = S._head(), ths = [...document.querySelectorAll("#staffTable thead tr:first-child th")].map(x => x.classList.contains("col-total"));
    if (k.indexOf("sum") !== S.INFO_COLS.length + 1 || k.indexOf(m1) < k.indexOf("sum") || h.indexOf("합계") !== h.indexOf("구분") + 1 || ths.indexOf(true) !== S.INFO_COLS.length + 1) return { k: k.slice(0, 10), h: h.slice(0, 10) };
  });
  await T("one copied row goes in from the pressed cell; undo gives the old values back", () => {
    paste(td(2, m1), "0.11\t0.12\n"); const a = [mm(2, m1), mm(2, m2), S.lines()[2].r.manual[m1]]; GridPaste.undo(); if (a.join() !== "0.11,0.12,true" || facts(staffingData) !== facts(keep)) return a;
  });
  await T("several rows of numbers: asks, then one row per person on the plan rows (actuals untouched)", () => {
    const act = mm(1, m1); paste(td(0, m1), "0.11\n0.12\n0.13"); if (!asking()) return "did not ask"; closePromptDialog(true); const a = [0, 2, 4].map(i => mm(i, m1)).join(); if (a !== "0.11,0.12,0.13" || mm(1, m1) !== act) return { a, act: mm(1, m1) };
  });
  await T("several rows of numbers: 'as shown' alternates plan and actual", () => {
    paste(td(0, m1), "0.11\n0.12\n0.13"); document.querySelector('#promptDialogChecks input[value="each"]').checked = true; closePromptDialog(true); const a = [0, 1, 2].map(i => mm(i, m1)).join(); if (a !== "0.11,0.12,0.13") return a;
  });
  await T("an empty row in the copied block keeps its place", () => {
    paste(td(0, m1), "계획\t\t0.11\n실적\t\t\n계획\t\t0.13"); const a = [mm(0, m1), mm(1, m1), mm(2, m1)]; if (a[0] !== 0.11 || a[1] !== undefined || a[2] !== 0.13) return a;
  });
  await T("an empty plan cell in a copied row means no work that month (0), clearing it on screen recalculates", () => {
    const i = S.lines().findIndex(x => x.f === "plan" && !(x.r.manual || {})[m2] && x.r.plan[m2] > 0), v = mm(i, m2); paste(td(i, m1), "0.5\t\t0.5"); const a = mm(i, m2); pick(i, m2, i, months[2]); GridSelect.act(id, "clear"); if (a !== 0 || mm(i, m2) !== v) return { a, now: mm(i, m2), v };
  });
  await T("the downloaded sheet pasted back unchanged changes nothing (with and without its header)", () => {
    const rows = sheet(); paste(td(0, "subsystem"), tsv(rows)); const a = facts(staffingData) === facts(keep); back(); paste(td(3, m1), tsv(rows.slice(-4))); if (!a || facts(staffingData) !== facts(keep)) return { withHead: a, tail: facts(staffingData) === facts(keep) };
  });
  await T("a table with names and months finds each person, adds the new ones and reads other month headers", () => {
    const n = S.nameOf(keep[0]), y = m1.slice(2, 4), mo = m1.slice(5); paste(td(1, m2), `이름\t소속\t${y}.${mo}\n${n}\t새 소속\t0.44\n표에 없던 사람\t외부\t0.55`); closePromptDialog(true);
    const p = staffingData.find(r => r._uid === keep[0]._uid), q = staffingData[staffingData.length - 1], a = [p.company, p.plan[m1], staffingData.length - keep.length, q.name, q.plan[m1]].join(); GridPaste.undo(); if (a !== "새 소속,0.44,1,표에 없던 사람,0.55" || facts(staffingData) !== facts(keep)) return a;
  });
  await T("copying repeats who it is on both rows; person cells alone give one row per person; pasting the copy back asks nothing", () => {
    pick(0, "subsystem", 1, "subsystem", true); GridSelect.act(id, "copy"); const two = clip.split("\n").map(x => x.split("\t")[1]); pick(0, "name", 2, "name"); GridSelect.act(id, "cells"); const names = clip.split("\n").length;
    pick(0, m1, 1, m2); GridSelect.act(id, "cells"); paste(td(2, m1), clip); const ask = asking(), same = mm(2, m1) === mm(0, m1) && mm(3, m1) === mm(1, m1); if (two[0] !== two[1] || names !== 2 || ask || !same) return { two, names, ask, same };
  });
  await T("one value on several chosen cells · deleting chosen rows removes the people · both can be undone", () => {
    pick(0, m1, 2, m1); GridSelect.pasteOne(id, [["0.25"]]); const f = [0, 1, 2].map(i => mm(i, m1)).join(); GridPaste.undo(); pick(0, m1, 3, m1, true); GridSelect.act(id, "del"); closeConfirmDialog(true); const n = keep.length - staffingData.length; GridPaste.undo(); if (f !== "0.25,0.25,0.25" || n !== 2 || facts(staffingData) !== facts(keep)) return { f, n };
  });
  await T("a start day after the end day is not taken from a pasted table or a file, and it is told (new people get blank days)", () => {
    const r = keep.find(x => x.inDate && x.outDate), n = S.nameOf(r), rows = [["이름", "멤버 ID", "투입일", "철수일"], [n, r.empNo, "2031-01-01", "2030-01-01"], ["거꾸로 새사람", "", "2031-01-01", "2030-01-01"]];
    paste(td(1, m2), tsv(rows)); const p = S.find(r._uid), q = staffingData.find(x => x.name === "거꾸로 새사람"), told = said.some(x => x.includes("날짜를 넣지 않음"));
    const kept = p.inDate === r.inDate && p.outDate === r.outDate && JSON.stringify(p.plan) === JSON.stringify(r.plan); back();
    const f = S.parse([{ name: S.SHEET, rows: rows.map((c, i) => c.concat(i ? "계획" : "구분")) }]);
    if (!kept || !told || !q || q.inDate || q.outDate || f[0].inDate !== r.inDate || S._badDates !== 2) return { kept, told, q, f: f[0] };
  });
  await T("undo keeps a month typed after the paste", () => {
    const v = mm(0, m1); paste(td(0, m1), "0.11\t0.12"); const r = S.lines()[0].r; S.putMm(r, "plan", months[4], "0.77"); GridPaste.undo(); if (mm(0, m1) !== v || mm(0, months[4]) !== 0.77) return [mm(0, m1), mm(0, months[4])];
  });
  await T("bad numbers and reversed dates stay as they were and are told; names pasted in the new row are added", () => {
    const v = mm(0, m1), d = S.lines()[0].r.inDate; paste(td(0, m1), "abc\t0.5"); const told = said.some(x => x.includes("숫자로 읽을 수 없는")), a = mm(0, m1); paste(td(0, "inDate"), "2031-01-01\t2030-01-01"); const b = S.lines()[0].r.inDate;
    paste(document.querySelector("#staffTable .gp-new-cell"), "가나다\n라마바"); const add = staffingData.slice(-2).map(r => r.name).join(); if (a !== v || !told || b !== d || add !== "가나다,라마바") return { a, told, b, add };
  });
  await T("Enter goes to the row below in the same month", async () => {
    const el = td(0, m1).querySelector("input"); el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await wait(60); const f = document.activeElement.dataset; if (f.f !== "actual" || f.m !== m1) return [f.f, f.m];
  });
  await T("summary view: no paste, no delete, no new row, and the copy holds masked names", () => {
    const o = Permission.staffView, r = Permission.role; Permission.staffView = () => "masked"; Permission.role = () => "VIEWER"; S.render();
    paste(td(0, m1), "0.1\t0.2"); pick(0, "subsystem", 1, "subsystem", true); GridSelect.act(id, "copy"); const bad = facts(staffingData) !== facts(keep) || clip.includes(S.nameOf(keep[0])) || GridSelect.able(id, "del") || document.querySelector("#staffTable .gp-new-cell"); Permission.staffView = o; Permission.role = r; if (bad) return clip.slice(0, 80);
  });
  back(); staffingData = orig; S.render();
  window.showToast = toast; GridPaste._writeClipboard = write; GShell.go(was);
  return out;
};

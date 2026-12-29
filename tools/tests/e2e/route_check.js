// 같은 업무를 어느 길로 해도 결과가 같은지 (SimpleL, page.evaluate 에 넘김) → { 규칙: true | 다른 점 }
//  WBS: 화면 · 엑셀 편집 창에 붙여넣기 · 엑셀 올리기 — 목록(요구사항 · VOC · 결함 · 패치 · 외부 의존): 화면 · 엑셀 올리기
//  고치기 규칙을 바꾸거나 새 칸을 더하면 여기서 한 길만 바뀐 것이 드러남. 자료는 시험 전으로 되돌림
module.exports = async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), cp = v => JSON.parse(JSON.stringify(v)), out = {};
  const ask = async () => { for (let i = 0; i < 3; i++) { const m = document.getElementById("confirmDialogModal"); if (m && m.style.display === "flex") { closeConfirmDialog(true); await wait(5); } } };
  const keep = {}; DataRegistry.KEYS.forEach(k => { keep[k] = cp(DataRegistry.get(k) === undefined ? null : DataRegistry.get(k)); });
  let blankKeeps = false;   // 붙인 값과 지금 값이 다를 때: 비운 숫자를 다루는 항목은 유지, 나머지는 덮어쓰기, 이름만 고친 Task 의 기준선은 유지 (WbsKeep)
  const answer = () => Object.keys(WbsKeep.choice).forEach(k => WbsKeep.set(k, blankKeeps || k === "base" ? "keep" : "over"));
  const upload = async (kind, sheets) => {
    const read = ExcelSync._parseUploadedFile; ExcelSync._parseUploadedFile = async () => sheets;
    try { await DataIO.upload(kind, new File(["x"], "a.xlsx")); answer(); await MergeTable.confirm(); await wait(5); await ask(); WbsPhaseMap.close(); } finally { ExcelSync._parseUploadedFile = read; }
  };
  const fileOf = async make => { const o = ExcelSync._triggerDownload; let b; ExcelSync._triggerDownload = x => { b = x; }; try { await make(); } finally { ExcelSync._triggerDownload = o; } return ExcelSync._parseUploadedFile(new File([b], "a.xlsx")); };

  // ---- WBS ----
  const sys = "MES", by = n => wbsData.find(t => t.system === sys && t.name === n), leafs = wbsData.filter(t => t.system === sys && t.isLeaf), ready = leafs.filter(t => !t.aProg);
  const A = leafs.find(t => t.aProg > 0 && t.aProg < 100), D = leafs.find(t => t.aProg === 100), Z = ready[2], Y = ready[4], P = wbsData.filter(t => t.system === sys && t.level === 2)[1];
  dependencyData.push({ id: "DEP-T", title: "x", tasks: A.id, taskUids: [A._uid], system: sys, status: "진행" });
  Z.pred = A.id; Z.predUids = [A._uid]; Y.pred = Z.id; Y.predUids = [Z._uid];
  if (!projectConfig.baselines || !projectConfig.baselines.length) Baseline.confirm(wbsData, projectConfig, "t", "t", "2027-06-01");
  rebuildAll();
  reqMasterData.forEach(r => { r.origin = ReqList.originOf(r); });   // 구분이 비어 있으면 초기 (올리면 적힘)
  const w0 = cp([wbsData, dependencyData]), req = reqMasterData.find(r => r.system === sys && r.id !== A.reqId).id, person = projectUsers.filter(u => u.name && u.empNo !== A.owner)[1].name;
  const back = () => { const [w, d] = cp(w0); wbsData.splice(0, wbsData.length, ...w); dependencyData.splice(0, dependencyData.length, ...d); rebuildAll(); };
  const snap = () => {
    const o = {}, nm = id => (wbsData.find(t => t.id === id) || { name: "?" + id }).name;
    wbsData.filter(t => t.system === sys).forEach((t, i) => {
      const v = { at: i, id: t.id, owner: Who.name(t.owner), score: t.isLeaf ? WBSEngine.scoreOf(t) : "", w: t.level <= 2 ? t.weight : "", pred: WBSEngine.preds(t).map(p => nm(p.id) + p.type + p.lag).join() };
      ["level", "pStart", "pEnd", "aStart", "aEnd", "aProg", "output", "reqId", "bStart", "bEnd", "phaseKey"].forEach(k => { v[k] = String(t[k] ?? ""); });
      let k = t.name; while (o[k]) k += "'"; o[k] = v;
    });
    o["*dep"] = { tasks: Metrics.depTaskIds(dependencyData.find(d => d.id === "DEP-T")).map(nm).join() };
    return o;
  };
  const viaFile = async (how, edit) => {
    document.getElementById("wbsSubsystemFilter").value = sys;
    const all = await fileOf(async () => { if (how === "upload") return DataIO.download("wbs"); WbsSheetEditor.open(sys); await WbsSheetEditor.downloadExcel(); WbsSheetEditor.close(); });
    const sh = all.find(x => /WBS|공정/.test(x.name)), rows = sh.rows, h = rows.findIndex(r => r.includes("Task") && r.includes("ID")), H = {};
    rows[h].forEach((c, i) => { H[c] = i; });
    edit({ rows, H, find: n => rows.find((r, i) => i > h && String(r[H.Task]).trim() === n) });
    if (how === "upload") return upload("wbs", [sh]);
    WbsSheetEditor.open(sys); WbsSheetEditor.applyPaste(0, 0, rows.slice(h).map(r => rows[h].map((c, i) => String(r[i] ?? ""))), { replace: true });
    if (WbsSheetEditor.needsTidy()) WbsSheetEditor.tidy();
    WbsSheetEditor.apply(); answer(); await ask(); WbsPhaseMap.close();
  };
  const N = { A: A.name, D: D.name, Z: Z.name, Y: Y.name, P: P.name };
  const ui = async (n, k, v) => { WbsDetail.open(wbsData.indexOf(by(n))); WbsDetail.set(k, v); await ask(); };
  const cell = (n, col, v) => x => { x.find(n)[x.H[col]] = typeof v === "function" ? v(x) : v; };
  const both = (n, k, col, v) => [() => ui(n, k, v), cell(n, col, v)];
  const pred = (n, v) => () => { WbsDetail.open(wbsData.indexOf(by(n))); WbsDetail.setPred(0, v()); };
  const topOf = (list, i, lv) => { let p = i; while (lv(list[p]) >= lv(list[i])) p--; return p; }, endOf = (list, p, lv) => { let e = p + 1; while (list[e] && lv(list[e]) > lv(list[p])) e++; return e; };
  const oneKid = () => { const p = wbsData[topOf(wbsData, wbsData.indexOf(by(N.A)), t => t.level)], gone = wbsData.slice(wbsData.indexOf(p) + 1, getSubtreeEndIndex(wbsData.indexOf(p))).filter(t => t.name !== N.A); wbsData = wbsData.filter(t => !gone.includes(t)); rebuildAll(); return p; };   // 하위가 A 하나만 남은 상위 Task
  const EDITS = {
    "nothing": [() => {}, () => {}],
    "a date nobody can read, blank numbers": [() => {}, x => { cell(N.Z, "계획 종료", "미정")(x); cell(N.A, "실적(%)", "")(x); cell(N.A, "가중치 점수", "")(x); }],
    "Task name": both(N.A, "name", "Task", "새 이름"), "phase name": both(N.P, "name", "Task", "새 단계"), "Task score": both(N.A, "weightScore", "가중치 점수", "3"),
    "progress 100%": both(N.A, "aProg", "실적(%)", "100"), "100% down to 60%": both(N.D, "aProg", "실적(%)", "60"), "started": both(N.Z, "aProg", "실적(%)", "30"),
    "owner": both(N.A, "owner", "담당자", person), "owner cleared": both(N.A, "owner", "담당자", ""), "output cleared": both(N.A, "output", "산출물", ""),
    "plan end": both(N.Z, "pEnd", "계획 종료", "2027-08-20"), "plan end cleared": both(N.Z, "pEnd", "계획 종료", ""),
    "requirement": both(N.A, "reqId", "요구사항 ID", req), "requirement cleared": both(N.A, "reqId", "요구사항 ID", ""),
    "predecessor": [pred(N.Y, () => by(N.D).id), cell(N.Y, "선행 Task", x => x.find(N.D)[x.H.ID])],
    "predecessor type": [pred(N.Y, () => by(N.Z).id + "SS+3"), cell(N.Y, "선행 Task", x => x.find(N.Z)[x.H.ID] + "SS+3")],
    "predecessor cleared": [pred(N.Z, () => ""), cell(N.Z, "선행 Task", "")],
    "Task deleted": [() => deleteWbsRow(wbsData.indexOf(by(N.A))), x => { x.rows.splice(x.rows.indexOf(x.find(N.A)), 1); }],
    "parent deleted": [() => deleteWbsRow(topOf(wbsData, wbsData.indexOf(by(N.A)), t => t.level)), x => { const lv = r => +r[x.H["레벨"]], p = topOf(x.rows, x.rows.indexOf(x.find(N.A)), lv); x.rows.splice(p, endOf(x.rows, p, lv) - p); }],
    "the last sub-task deleted, plan dates left blank": [async () => { const p = oneKid(), u = p._uid, at = () => wbsData.findIndex(t => t._uid === u); deleteWbsRow(at() + 1); await ask(); for (const k of ["pStart", "pEnd"]) { WbsDetail.open(at()); WbsDetail.set(k, ""); await ask(); } },
      x => { const p = topOf(x.rows, x.rows.indexOf(x.find(N.A)), r => +r[x.H["레벨"]]); x.rows.splice(p + 1, 1); ["계획 시작", "계획 종료", "실제 시작", "실적(%)"].forEach(c => { x.rows[p][x.H[c]] = ""; }); }, () => oneKid()],
    "Task moved down": [() => moveTaskOrder(wbsData.indexOf(by(N.D)), 1), x => { const lv = r => +r[x.H["레벨"]], i = x.rows.indexOf(x.find(N.D)); if (lv(x.rows[i + 1]) === lv(x.rows[i])) x.rows.splice(i, 2, x.rows[i + 1], x.rows[i]); }]
  };
  // 유형 설정의 단계 가중치를 바꾼 뒤 — 설정만으로는 표시만 하고, 가중치 맞추기 · 붙여넣기 · 올리기가 똑같이 맞춤 (Task 점수는 적은 그대로)
  const sub = subsystemsMeta.find(x => x.name === sys), typeSet = () => { const p = SdlcBoard._proj(sub.sdlcCode).phases, last = p.length - 1; p[last].weight = (parseFloat(p[last].weight) || 0) + (parseFloat(p[0].weight) || 0) - 1; p[0].weight = 1; };
  const conf0 = cp(projectConfig.customSdlcTypes || null), confBack = () => { projectConfig.customSdlcTypes = cp(conf0); };
  EDITS["phase weights changed in the type settings"] = [async () => { await ui(N.A, "weightScore", "3"); WbsWeight.tidy(); document.querySelector('#wbsWeightToolsModal [data-wwt="match"]')?.click(); document.getElementById("wbsWeightToolsModal")?.remove(); }, cell(N.A, "가중치 점수", "3"), typeSet];
  EDITS["the score column named just 가중치"] = [() => ui(N.A, "weightScore", "3"), x => { cell(N.A, "가중치 점수", "3")(x); x.rows.find(r => r.includes("가중치 점수"))[x.H["가중치 점수"]] = "가중치"; }];
  for (const name of Object.keys(EDITS)) {
    blankKeeps = /blank/.test(name);
    const res = {};
    for (const how of ["screen", "paste", "upload"]) { back(); if (EDITS[name][2]) EDITS[name][2](); try { if (how === "screen") { await EDITS[name][0](); await ask(); } else await viaFile(how, EDITS[name][1]); res[how] = snap(); } catch (e) { res[how] = { threw: { m: e.message } }; } confBack(); }
    const dif = [], a = res.screen;
    ["paste", "upload"].forEach(h => { const b = res[h]; new Set(Object.keys(a).concat(Object.keys(b))).forEach(n => { if (!a[n] || !b[n]) return dif.push([h, n, a[n] ? "gone" : "extra"]); Object.keys(a[n]).filter(f => String(a[n][f]) !== String(b[n][f])).forEach(f => dif.push([h, n, f, a[n][f], b[n][f]])); }); });
    if (EDITS[name][2] === typeSet) { const first = Object.values(a).find(v => v.level === "2"), was = w0[0].find(t => t.system === sys && t.level === 2); if (!first || String(first.w) === String(was.weight)) dif.push(["phase weight not applied", first && first.w]); }
    out[`WBS — ${name}: screen = paste = upload`] = dif.length ? dif.slice(0, 6) : true;
  }
  back();

  // ---- 목록: 끝나지 않은 건 · 끝난 건 하나씩, 칸마다 다른 값으로 (번호는 엑셀에 적힌 그대로라 비교하지 않음) ----
  for (const kind of DataSets.ioKeys("work")) {
    const key = ListKit.byKind(kind); if (!key) continue;
    const data = DataSets.io(kind).data, get = () => DataRegistry.get(data), s0 = cp(get()), rows = s0.filter(x => x.system), dif = [];
    const text = v => (Array.isArray(v) ? v.join(",") : String(v ?? "")), cols = ListKit.cols(key, "excel"), idLabel = cols.find(c => c.k === "id").label;
    const restore = () => { DataRegistry.set(data, cp(s0)); rebuildAll(); };
    const shot = uid => { const x = get().find(t => t._uid === uid), o = {}; Object.keys(x || {}).filter(k => !/^_|^id$|^log$/.test(k)).forEach(k => { if (text(x[k]) && x[k] !== false) o[k] = text(x[k]); }); return x ? o : { gone: "1" }; };
    const vals = c => c.type === "date" ? ["2027-06-01", ""] : c.k === "tasks" ? [wbsData.filter(t => t.isLeaf)[7].id, ""] : c.k === "sourceId" ? [vocData[1].id]
      : c.k === "status" ? ["진행", "완료", "보류"] : [...new Set(s0.map(x => text(x[c.k])))].filter(Boolean).slice(0, 2);
    const base = await fileOf(() => DataIO.download(kind));
    for (const row0 of [rows.find(x => !Metrics.isDone(x)), rows.find(x => Metrics.isDone(x))].filter(Boolean)) for (const c of cols.filter(x => !/^_|^id$/.test(x.k))) for (const v of vals(c)) {
      if (text(row0[c.k]) === v) continue;
      restore(); ListKit.set(key, ListKit.rk(get().find(x => x._uid === row0._uid)), c.k, v); await ask(); rebuildAll();
      const a = shot(row0._uid), sh = cp(base); let hit = false;
      restore();
      sh.forEach(s => { const h = s.rows.findIndex(r => r.includes(c.label) && r.includes(idLabel)); if (h < 0) return; const H = s.rows[h], r = s.rows.slice(h + 1).find(z => String(z[H.indexOf(idLabel)]) === String(row0.id)); if (r) { r[H.indexOf(c.label)] = v; hit = true; } });
      if (!hit) { dif.push([c.k, "not in the file"]); continue; }
      await upload(kind, sh);
      const b = shot(row0._uid); [...new Set(Object.keys(a).concat(Object.keys(b)))].filter(k => a[k] !== b[k]).forEach(k => dif.push([`${c.k} ${text(row0[c.k]).slice(0, 12)} → ${v.slice(0, 12)}`, k, a[k], b[k]]));
    }
    restore();
    out[`${key} — every column: screen = upload`] = dif.length ? dif.slice(0, 6) : true;
  }
  WbsDetail.close();
  DataRegistry.KEYS.forEach(k => { if (keep[k] !== null) DataRegistry.set(k, keep[k]); });
  rebuildAll();
  return out;
};

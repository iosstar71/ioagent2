// 주별 실적: 기록 · 실적 확정(잠금 · 취소) · 미확정 안내와 잠정 표시 · 지난 주차 등록 · 작성 완료 조건 · 주간보고 업데이트 · 권한 (page.evaluate 에 넘김) → { 규칙: true | 틀린 값 }
//  날짜는 시험하는 날에 맞춰 만듦 (4주 전부터 기록한 프로젝트). 자료는 시험 전으로 되돌림
module.exports = async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), cp = v => JSON.parse(JSON.stringify(v)), out = {}, add = (d, n) => DayUtil.addDays(d, n);
  const keep = {}; DataRegistry.KEYS.forEach(k => { keep[k] = cp(DataRegistry.get(k) === undefined ? null : DataRegistry.get(k)); });
  const me = AuthManager.currentUser, today = DayUtil.today();
  const T = async (name, f) => { try { const r = await Promise.race([f(), wait(15000).then(() => "no answer in 15s")]); out[name] = r === undefined ? true : r; } catch (e) { out[name] = "threw " + e.message + " " + String(e.stack).split("\n")[1]; } };
  const box = () => { const m = document.getElementById("syncAskModal"); return m && m.style.display !== "none" ? m : null; };
  const press = async label => { for (let i = 0; i < 40 && !box(); i++) await wait(50); const b = [...box().querySelectorAll("button")].find(x => x.textContent === label); if (!b) throw new Error("no button " + label + " in: " + box().textContent.replace(/\s+/g, " ")); b.click(); await wait(30); };
  const until = async f => { for (let i = 0; i < 100; i++) { if (f()) return true; await wait(50); } return false; };
  const quiet = () => until(() => !SyncManager._busy), saveBtn = o => quiet().then(() => SyncManager.save(null, o));   // 앞의 조용한 저장(기준일)이 끝난 뒤 [저장]
  const bar = () => { const b = document.getElementById("wbsRegisterBar"); return b.hidden ? "" : b.textContent.replace(/\s+/g, " ").trim(); };
  const same = (got, want) => JSON.stringify(got) === JSON.stringify(want) ? undefined : { got, want };

  // Workgroup(체크아웃 필수): 화면에서 하듯 먼저 체크아웃
  if (typeof CheckoutLock !== "undefined") await CheckoutLock.checkout(getAllSubsystemNames());

  projectConfig.projectStartDate = add(today, -120); projectConfig.projectEndDate = add(today, 200); projectConfig.reportDate = today;
  const [A, B] = [...new Set(wbsData.filter(t => t.isLeaf).map(t => t.system))].filter(s => s !== "PMO" && wbsData.filter(t => t.isLeaf && t.system === s).length > 3), names = getAllSubsystemNames();
  weeklyReportsData = []; actualsData = [];
  wbsData.filter(t => t.isLeaf).forEach(t => { t.pStart = add(today, -60); t.pEnd = add(today, 60); t.aStart = add(today, -50); t.aEnd = ""; t.aProg = 40; });
  rebuildAll();
  const W0 = WeekView.thisWeek(), wk = n => add(W0, -7 * n), S = wk(4);
  const L = wbsData.filter(t => t.isLeaf && t.system === A), one = () => wbsData.find(t => t._uid === L[0]._uid), live = () => DataRegistry.get("wbsData").find(t => t._uid === L[0]._uid);
  const X = wbsData.find(t => t.isLeaf && t.system === B)._uid, other = () => wbsData.find(t => t._uid === X);
  // 4주 전부터 기록 (모두 20%), 2주 전에 40% — 확정은 A 4주 전까지 · B 2주 전까지 · 나머지 지난주까지
  const till = { [A]: 4, [B]: 2 }, ok = week => ({ confirmAt: week + " 18:00:00", confirmBy: "시험" });
  const rows = (last = till) => names.flatMap(s => {
    const v = p => Object.fromEntries(wbsData.filter(t => t.isLeaf && t.system === s).map(t => [t._uid, p]));
    return [4, 3, 2, 1].map(n => Object.assign({ id: WeekActual.rowId(s, wk(n)), system: s, week: wk(n), v: n === 4 ? v(20) : n === 2 ? v(40) : {}, _upd: wk(n) + " 09:00:00" },
      n === 4 ? { base: true } : {}, n >= (last[s] || 1) ? ok(wk(n)) : {}));
  });
  // 저장된 확정을 먼저 취소하고(확정한 주는 저장해도 그대로이므로) 새 기록으로 바꿔 저장
  const clear = () => actualsData.forEach(r => { r.confirmAt = ""; r.confirmBy = ""; });
  const put = async list => { clear(); Partition.touch(); await quiet(); await SyncManager.save(null, { notify: false }); actualsData = list; Partition.touch(); rebuildAll(); await SyncManager.save(null, { notify: false }); };
  const win = () => document.getElementById("weekConfirmModal");
  actualsData = rows();
  Partition.touch(); await SyncManager.save(null, { notify: false });
  // 저장이 이번 주 기록을 남기지 않는지도 봄 (바뀐 실적 없음)
  await T("saving without a changed actual writes no entry for this week", () => same(actualsData.filter(r => r.week === W0).map(r => r.v), []));
  await T("missing weeks: ended weeks without an entry, oldest first, only the subsystems that are not confirmed", () => same(WeekView.missing().map(x => [x.week, x.systems]), [[wk(3), [A]], [wk(2), [A]], [wk(1), names.filter(s => s === A || s === B)]]));
  await T("a week before the record began and this week are never missing; a finished or not started subsystem is skipped", () => {
    const was = cp(wbsData);
    wbsData.filter(t => t.isLeaf && t.system === B).forEach(t => { t.pStart = add(today, 10); }); const v = cp(actualsData); actualsData.filter(r => r.system === B).forEach(r => { r.v = {}; });
    const r = WeekView.missing().map(x => x.systems); wbsData = was; actualsData = v; rebuildAll();
    return same(r, [[A], [A], [A]]);
  });

  await T("another 기준일 shows the notice (also a date in the future), the checkbox hides it for today until a new week is missing", async () => {
    const got = [];
    syncGlobalDate(add(today, 21)); got.push(box() ? box().querySelector("#syncAskMsg").textContent.includes(A) : "no notice");
    got.push([...box().querySelectorAll("#syncAskBtns button")].map(b => b.textContent)); document.getElementById("weekNoticeHide").checked = true; await press("나중에");
    syncGlobalDate(today); got.push(!!box());
    const was = cp(actualsData); actualsData.find(r => r.system === B && r.week === wk(2)).confirmAt = ""; syncGlobalDate(add(today, -1)); got.push(!!box()); if (box()) await press("나중에");
    actualsData = was; localStorage.removeItem(WeekRegister._key("HIDE")); AppStore.removeItem(WeekRegister._key("HIDE")); rebuildAll();
    return same(got, [true, ["실적 확정 (WBS 화면)", "나중에"], false, true]);
  });

  await T("an old 기준일 shows the actuals entered for that week; the stored actual stays", () => {
    projectConfig.reportDate = add(wk(3), -1); rebuildAll(); const a = [one().aProg, live().aProg, WBSEngine.projectTotals().actual > 0, SyncManager.isDirty(["wbsData", "actualsData"])];
    projectConfig.reportDate = today; rebuildAll(); return same(a.concat([one().aProg, "_ov" in one(), "_ov" in live()]), [20, 40, true, false, 40, false, false]);
  });

  // 보고서: 3주 전 · 2주 전 · 지난주 (작성 완료, 실적 20% · 40% 때의 숫자)
  const wObj = n => WeeklyReportManager.getAllWeeks().find(w => w.endDate === wk(n));
  const write = () => {
    weeklyReportsData = [3, 2, 1].flatMap(n => [["ALL", ""], ["SYS", A], ["SYS", B]].map(([sc, v]) => {
      const r = WeeklyReportManager.buildReport(wObj(n), sc, v); r.status = "DONE"; r.revision = 1; r.updatedAt = WeekView.after(DayUtil.stamp()); r.currentWeekSummary = "사람이 쓴 요약"; r.snapshot = WeeklyExport.takeSnapshot(r); return cp(r);
    }));
  };
  write(); Partition.touch(); await SyncManager.save(null, { notify: false }); await wait(1100);   // 저장이 붙이는 시각(초)보다 뒤에 등록하게
  const rep = (n, sc, v) => weeklyReportsData.find(r => r.endDate === wk(n) && r.scope === sc && (r.scopeValue || "") === (v || "")), total = r => r.snapshot.metrics.totalActual;
  await T("a report written later uses the actuals of its week", () => same([rep(3, "ALL"), rep(2, "ALL")].map(r => r.currentWeekTasks.find(t => t.wbsUid === L[0]._uid).aProg), [20, 40]));
  const before = cp(weeklyReportsData);

  await T("entering: opens the WBS at the oldest week that is not confirmed, keeps the 기준일 of the project, [실적 확정] moves on, the 기준일 comes back", async () => {
    const got = [], confirm = () => { WeekRegister.confirm(); return WeekConfirm.confirm(); };
    syncGlobalDate(today); await press("실적 확정 (WBS 화면)"); await wait(200);
    got.push([document.getElementById("tab-wbs").classList.contains("active"), projectConfig.reportDate === wk(3), DataRegistry.get("projectConfig").reportDate === today, bar().includes("(1/3)"), document.getElementById("wbsWeightFormulaBar").hidden, one().aProg]);
    const b = document.getElementById("wbsRegisterBar"); got.push([b.offsetHeight, b.scrollWidth <= b.clientWidth, document.documentElement.scrollHeight <= innerHeight]);   // 한 줄 · 표의 스크롤 칸은 그대로
    const f = one(); f.aProg = 30; fillActualDates(f, { aProg: 20, aStart: f.aStart, aEnd: f.aEnd }); rebuildAll();
    got.push([one().aProg, live().aProg, (WeekActual.rowOf(actualsData, A, wk(3)).v || {})[L[0]._uid]]);   // 뒤 주(2주 전)에 40% 를 따로 등록해 지금 실적은 그대로
    await saveBtn({ notify: true }); got.push([projectConfig.reportDate === wk(3), bar().includes("(1/3)")]);   // 저장만으로는 넘어가지 않음
    await confirm(); got.push([projectConfig.reportDate === wk(2), bar().includes("(2/3)"), !!win()]);
    await confirm(); got.push([projectConfig.reportDate === wk(1), bar().includes("(3/3)")]);   // 바뀐 실적이 없어도 확정
    one().aProg = 55; rebuildAll();
    WeekRegister.confirm(); WeekConfirm.pick(B, false); await WeekConfirm.confirm(); got.push([projectConfig.reportDate === wk(1), bar().includes(B), live().aProg, !!win()]);   // 하나만 확정하면 창과 주차는 그대로
    const last = WeekConfirm.confirm(); got.push(await until(() => !WeekRegister.active && box())); got.push([projectConfig.reportDate === today, bar(), one().aProg, WeekView.missing().length, !!last]);
    return same(got, [[true, true, true, true, true, 20], [36, true, true], [30, 40, 30], [true, true], [true, true, false], [true, true], [true, true, 55, true], true, [true, "", 55, 0, true]]);
  });
  await T("confirming a past week leaves this week open", () => same([actualsData.filter(r => r.week === W0 && Object.keys(r.v || {}).length).length, WeekView.confirmed(A, wk(1)), WeekView.confirmed(A, W0)], [0, true, false]));
  await T("update: every report of a changed week gets all numbers again, the written text stays, the version goes up, the other reports are not touched", async () => {
    const stale = WeekView.staleReports().map(r => [r.endDate, r.scope, r.scopeValue || ""].join("|")).sort(), old = new Map(before.map(r => [r.id, r]));
    const want = [3, 1].flatMap(n => [["ALL", ""], ["SYS", A]].map(([s, v]) => [wk(n), s, v].join("|"))).sort();
    await press("주간보고 업데이트"); await until(() => !WeekView.staleReports().length && !SyncManager._busy && !SyncManager.isDirty());
    const t = r => r.currentWeekTasks.find(x => x.wbsUid === L[0]._uid), sysRow = r => r.snapshot.metrics.subsystemRows.find(x => x[1] === A)[7], bad = [];
    if (JSON.stringify(stale) !== JSON.stringify(want)) bad.push(["stale", stale, want]);
    [3, 1].forEach(n => [["ALL", ""], ["SYS", A]].forEach(([s, v]) => { const r = rep(n, s, v), o = old.get(r.id);
      if (t(r).aProg !== (n === 3 ? 30 : 55) || !t(r).detail.includes(n === 3 ? "30.0%" : "55.0%")) bad.push([n, s, t(r).aProg, t(r).detail]);
      if (r.currentWeekSummary !== "사람이 쓴 요약" || r.revision !== 2 || !r.updateNote || sysRow(r) === sysRow(o)) bad.push([n, s, r.revision, r.updateNote, sysRow(r), sysRow(o)]); }));
    [rep(3, "SYS", B), rep(1, "SYS", B), rep(2, "ALL")].forEach(r => { if (r.revision !== 1 || total(r) !== total(old.get(r.id))) bad.push(["other", r.id, r.revision]); });
    if (WeekView.staleReports().length || SyncManager.isDirty()) bad.push(["left", WeekView.staleReports().length, SyncManager.isDirty()]);
    return bad.length ? bad.slice(0, 5) : undefined;
  });
  await T("S-curve on the screen, weekly PPT and final report show the entered actuals of each week", () => {
    const ends = [4, 3, 2, 1].map(wk), c = WBSEngine.curve(ends, today, A).map(p => p.actual), sh = WBSEngine.leafShares(WBSEngine.rootShares(wbsData.filter(t => t.level === 1 && t.system === A)), wbsData.filter(t => t.system === A)).get(one());
    const f = v => Math.round(v * 100) / 100, want = [20, f(20 + 10 * sh), 40, f(40 + 15 * sh)], bad = [];
    c.forEach((v, i) => { if (Math.abs(v - want[i]) > 0.02) bad.push(["curve", i, v, want[i]]); });
    const col = ExecDeck.collect(wObj(1).weekNum), sc = ExecDeck.scurve(col), all = WBSEngine.curve(ends, today).map(p => p.actual);
    ends.forEach((e, i) => { const at = sc.weeks.indexOf(WeeklyReportManager.getAllWeeks().find(w => w.endDate === e).weekNum); if (Math.abs(sc.actual[at] - all[i]) > 0.11) bad.push(["ppt", i, sc.actual[at], all[i]]); });
    return bad.length ? bad : undefined;
  });

  await T("a finished past week set back to unfinished clears the finish date only where the Task is not finished later", async () => {
    clear(); projectConfig.reportDate = wk(1); rebuildAll(); one().aProg = 100; fillActualDates(one(), { aProg: 55, aEnd: "", aStart: one().aStart }); rebuildAll(); const a = [live().aProg, !!live().aEnd];
    projectConfig.reportDate = wk(2); rebuildAll(); const b = [one().aProg, one().aEnd, live().aProg, !!live().aEnd]; projectConfig.reportDate = today; rebuildAll();
    return same([a, b], [[100, true], [40, "", 100, true]]);
  });
  await T("a value typed back to what it was puts the record back too", () => {
    projectConfig.reportDate = wk(1); rebuildAll(); const was = one().aProg; one().aProg = 70; rebuildAll(); const a = [one().aProg, live().aProg];
    one().aProg = was; rebuildAll(); const r = [a, one().aProg === was, live().aProg === was]; projectConfig.reportDate = today; rebuildAll(); return same(r, [[70, 70], true, true]);
  });
  await T("the S-curve at a 기준일 that is the last day of a week is the progress of the screen, not twice the value", () => {
    projectConfig.reportDate = wk(1); rebuildAll(); const a = WBSEngine.curve([wk(1)], wk(1), A)[0].actual, b = WBSEngine.sysProgress(A).raw.a; projectConfig.reportDate = today; rebuildAll();
    return Math.abs(a - b) > 0.011 ? [a, b] : undefined;
  });
  await T("the dashed (estimated) part of the S-curve ends where the weekly record begins", () => same([add(wk(4), -7), wk(4), wk(1)].map(d => WBSEngine.curve([d], today, A)[0].est), [true, false, false]));
  await T("a past week set to 0% keeps the actual start of later work, and does not show a finish date after that week", () => {
    const keepRow = cp(one()); projectConfig.reportDate = wk(2); rebuildAll(); const t = one(); t.aProg = 0; fillActualDates(t, { aProg: 40, aStart: t.aStart, aEnd: t.aEnd }); rebuildAll();
    const a = [one().aStart, live().aStart === keepRow.aStart, live().aProg === keepRow.aProg]; one().aProg = 100; rebuildAll();
    projectConfig.reportDate = today; rebuildAll(); one().aProg = 100; one().aEnd = today; rebuildAll(); projectConfig.reportDate = wk(2); rebuildAll(); const b = one().aEnd;
    projectConfig.reportDate = today; actualsData = rows(); Object.assign(one(), keepRow); rebuildAll(); return same([a, b], [["", true, true], ""]);
  });
  await T("a report of this week written while a past week is shown uses the actuals of now", () => {
    const keepRow = cp(one()); Object.assign(one(), { aProg: 70, aEnd: "" }); rebuildAll(); const now = one().aProg; projectConfig.reportDate = wk(4); rebuildAll(); const shown = one().aProg, r = WeeklyReportManager.buildReport(WeeklyReportManager.getAllWeeks().find(w => w.endDate === W0), "ALL", ""), back = [one().aProg === shown, projectConfig.reportDate === wk(4)];
    projectConfig.reportDate = today; rebuildAll(); actualsData = rows(); Object.assign(one(), keepRow); rebuildAll(); return same([shown !== now, (r.currentWeekTasks.find(x => x.wbsUid === L[0]._uid) || {}).aProg === now, r.reportDate === today].concat(back), [true, true, true, true, true]);
  });
  await T("bulk changes are closed while a past week is shown", () => {
    projectConfig.reportDate = wk(1); rebuildAll(); const pick = UiH.clickEl; let n = 0; UiH.clickEl = () => { n++; };
    try { WbsSheetEditor.open(A); MergeTable.pick(); } finally { UiH.clickEl = pick; projectConfig.reportDate = today; rebuildAll(); }
    return same([n, !!document.querySelector("#wbsSheetModal.open, #wbsSheetEditorModal.open")], [0, false]);
  });

  // ---- 이번 주 확정 ----
  const Rows = o => rows(Object.assign({ [A]: 1, [B]: 1 }, o));
  await T("this week: unconfirmed subsystems are named by weight, grey and 잠정 on the screen and in the live report; gone once all are confirmed", async () => {
    await put(Rows()); const got = [], off = () => WeekView.unconfirmed(today), n = off().list.length, big = names.slice().sort((a, b) => WBSEngine.sysWeight(b) - WBSEngine.sysWeight(a)).find(s => off().list.includes(s));
    const W = wObj(0), data = () => WeeklyExport.data(WeeklyReportManager.buildReport(W, "ALL", "")), view = () => { SimpleDashboardV2.renderProgress(); const d = document.getElementById("progressV2Root"); return [d.querySelectorAll("td.uc").length > 0, !!d.querySelector(".uc-line"), !!d.querySelector(".uc-tag")]; };
    got.push([n > 1, off().list[0] === big, WeekView.noticeText(off()).includes(`${big} 외 ${n - 1}개`), view(), data().unconfirmed.list.length === n]);
    const text = x => JSON.stringify(x), deck = () => text(ExecDeck.build(W.weekNum).slides), foot = () => WeekView.footText(off());
    got.push([deck().includes(text(foot()).slice(1, -1)), deck().includes("(잠정)"), text(WeeklyExport.model(data())).includes("(잠정)"), MailReport.generate({ weekNum: W.weekNum }).body.includes("(잠정)"), text(MilestoneDeck.build("midterm")).includes("회색은")]);
    await WeekView.confirm(names, W0);
    got.push([off().list.length, WeekView.noticeText(off()), view(), !!(data().unconfirmed || { list: [] }).list.length, deck().includes("잠정"), MailReport.generate({ weekNum: W.weekNum }).body.includes("잠정")]);
    return same(got, [[true, true, true, [true, true, true], true], [true, true, true, true, true], [0, "", [false, false, false], false, false, false]]);
  });
  await T("confirmed: who and when are kept, the actuals are locked on every route and in the stored data, the plan is not; cancel opens them again", async () => {
    const got = [], now = one().aProg, end = one().aEnd, stored = () => (SyncManager.baselineVal.wbsData.get(A) || []).find(t => t._uid === L[0]._uid), row = () => WeekActual.rowOf(actualsData, A, W0);
    got.push([!!row().confirmAt, !!row().confirmBy, WeekView.locked(A), Permission.canEditActual(one())]);
    one().aProg = 77; one().aEnd = add(today, 1); rebuildAll(); got.push([one().aProg === now, one().aEnd === end]);
    const g = WeekView._guard; WeekView._guard = () => {};   // 화면의 잠금을 지나쳐도 서버 역할이 저장본을 지킴
    try { one().aProg = 78; one().output = "확정 뒤에 고친 산출물"; rebuildAll(); await saveBtn({ notify: false }); } finally { WeekView._guard = g; }
    await SyncManager.refresh(["wbsData", "actualsData"], { silent: true, skipConfirm: true });
    got.push([stored().aProg === now, one().aProg === now, one().output]);
    await WeekView.unconfirm([A], W0); got.push([WeekView.locked(A), row().confirmAt]);
    one().aProg = 79; rebuildAll(); got.push(one().aProg); await WeekView.confirm([A], W0); got.push([stored().aProg, WeekView.locked(A)]);   // 고친 실적과 확정을 한 번에 저장
    return same(got, [[true, true, true, false], [true, true], [true, true, "확정 뒤에 고친 산출물"], [false, ""], 79, [79, true]]);
  });
  await T("confirmed: a Task added to the week starts at 0, a split Task passes its actual on, a moved one keeps its own, and the confirmed record does not move (screen and server role)", async () => {
    await put(Rows()); one().aProg = 50; one().aStart = add(today, -9); rebuildAll(); await saveBtn({ notify: false }); await WeekView.confirm(names, W0);
    const was = cp(wbsData), row = () => { const r = WeekActual.rowOf(actualsData, A, W0); return JSON.stringify([r.v, r._upd, r.confirmAt]); }, r0 = row(), got = [], sib = wbsData.find(t => t.isLeaf && t._uid === L[1]._uid), at = u => { const t = wbsData.find(x => x._uid === u); return [t.aProg, t.aStart || "", t.aEnd || ""]; };
    const edit = () => {
      const o = one(), i = wbsData.indexOf(o), mk = (u, id, lv, x) => Object.assign({}, cp(o), { _uid: u, id, level: lv, name: u, isLeaf: true }, x);
      wbsData.splice(i + 1, 0, mk("wkS1", o.id + ".1", o.level + 1, { aProg: 0, aStart: "", aEnd: "" }), mk("wkS2", o.id + ".2", o.level + 1, { aProg: 100, aStart: add(today, -3), aEnd: today }));
      wbsData.splice(wbsData.findIndex(t => t._uid === sib._uid) + 1, 0, mk("wkN", sib.id + "9", sib.level, { aProg: 60, aStart: add(today, -2), aEnd: "" })); Partition.touch(); rebuildAll();
    };
    const all = () => [at("wkS1"), at("wkS2"), at("wkN"), row() === r0]; await wait(1100);
    edit(); got.push(all()); await saveBtn({ notify: false }); await SyncManager.refresh(["wbsData", "actualsData"], { silent: true, skipConfirm: true }); got.push(all());
    wbsData = cp(was); Partition.touch(); rebuildAll(); await saveBtn({ notify: false });
    const g = WeekView._guard; WeekView._guard = () => {};
    try { edit(); await saveBtn({ notify: false }); await SyncManager.refresh(["wbsData", "actualsData"], { silent: true, skipConfirm: true }); got.push(all()); } finally { WeekView._guard = g; }
    wbsData = cp(was); Partition.touch(); rebuildAll(); await saveBtn({ notify: false });
    const s = [50, add(today, -9), ""], want = [s, s, [0, "", ""], true]; return same(got, [want, want, want]);
  });
  await T("confirmed: the Excel-style editor locks the actuals, a paste leaves them and says so, the plan can be typed", async () => {
    if (!WeekView.locked(A)) await WeekView.confirm([A], W0);
    const E = WbsSheetEditor, said = [], n0 = WeekView.closedNotice; WeekView.closedNotice = n => said.push(n);
    try {
      E.open(A); const i = E._rows.findIndex(r => r._uid === L[1]._uid), r = () => E._rows[i], a = r().aProg, s = r().aStart; E.render();
      const got = [["aProg", "aStart", "aEnd", "pStart", "output"].map(k => E.locked(r(), k))]; const el = [...document.querySelectorAll("#wbsSheetModal .wse-fixed")].some(x => x.title.includes("확정"));
      E.applyPaste(i, 0, [["ID", "레벨", "Task", "실적(%)", "실제 시작", "산출물"], [r().id, String(r().level), r().name, "88", today, "붙인 산출물"]]);
      got.push([r().aProg === a, r().aStart === s, r().output, said, el]); E._rows = []; return same(got, [[true, true, true, false, false], [true, true, "붙인 산출물", [1], true]]);
    } finally { WeekView.closedNotice = n0; E.close(); }
  });
  await T("a Task started early and not saved yet still has to be confirmed", () => {
    const was = [cp(wbsData), actualsData]; actualsData = rows().filter(r => r.week !== W0); wbsData.filter(t => t.isLeaf && t.system === A).forEach(t => { t.pStart = add(today, 20); t.aProg = 0; }); actualsData.filter(r => r.system === A).forEach(r => { r.v = {}; });
    const left = () => WeekView._left([A], W0, WeekView._ctx()).includes(A), a = left(); one().aProg = 15; const b = left(); [wbsData, actualsData] = was; rebuildAll(); return same([a, b], [false, true]);
  });
  await T("the week the record began: the first record is no change, a later change in that week is; records written before 0.12.1 too", () => {
    const was = actualsData, X0 = { status: "DONE", endDate: W0, scope: "SYS", scopeValue: A, updatedAt: today + " 10:00:00" }, got = [], t = one()._uid, rec = (list, now, p) => { const w = cp(wbsData); w.find(x => x._uid === t).aProg = p; return WeekActual.record({ wbs: w, rows: list, systems: [A], week: W0, now: today + " " + now, who: "x" }).rows; };
    const see = list => { actualsData = list; Partition.touch(); return WeekView.changedAfter(X0); };
    try {
      got.push(see(rec([], "11:00:00", 30)), see(rec(rec([], "09:00:00", 30), "11:00:00", 31)), see(rec(rec([], "09:00:00", 30), "09:30:00", 31)));
      const old = rec([], "09:00:00", 30).map(r => Object.assign(r, { base: true })); got.push(see(old), see(rec(old, "11:00:00", 31)));
    } finally { actualsData = was; Partition.touch(); rebuildAll(); }
    return same(got, [[], [A], [], [], [A]]);
  });
  await T("[작성 완료] needs every subsystem confirmed: the window opens, closing it leaves the draft, confirming completes the report; a draft can still be exported", async () => {
    await put(Rows()); weeklyReportsData = []; const WM = WeeklyReportManager, W = wObj(0), got = [], max = WM.MAX_REPORT_CHARS; WM.MAX_REPORT_CHARS = 1e7;   // 시험 자료는 모든 Task 가 이번 주에 진행 중이라 보고서가 큼
    WM.init(); WM.openReport(W.weekNum, "ALL", ""); got.push(ExecDeck.build(W.weekNum).slides.length > 3);
    let p = WM.completeReport(false); got.push([await until(win), document.getElementById("wcLead").textContent.includes("작성 완료하려면")]); WeekConfirm.close(); got.push([await p, WM.currentWeekReport.status === "DONE", !!win()]);
    p = WM.completeReport(false); await until(win); await WeekConfirm.confirm(); const fin = await p, r = weeklyReportsData.find(x => x.endDate === W0), d = WeeklyExport.data(r); WM.MAX_REPORT_CHARS = max;
    got.push([fin, r.status, !!r.snapshot.curves, !!d.unconfirmed, !!win()]);
    const ahead = add(today, 1) + " 00:00:00", x = WeekActual.rowOf(actualsData, A, W0), keepX = cp(x), R2 = { updatedAt: "", endDate: W0, scope: "ALL", status: "DONE" }; x._upd = ahead; R2.updatedAt = WeekView.after(DayUtil.stamp()); got.push(WeekView.changedAfter(R2)); Object.assign(x, keepX);   // 서버 시계가 앞서도 방금 완료한 보고서가 「변경됨」이 아님
    const P0 = [projectConfig.projectStartDate, projectConfig.projectEndDate], c = WeeklyExport.savedCurve(d, A), m = HtmlWeeklyReport.collect(W.weekNum).payload; got.push([[c.start, c.end], [m.projectStartDate, m.projectEndDate]].map(v => JSON.stringify(v) === JSON.stringify(P0)));
    return same(got, [true, [true, true], [false, false, false], [true, "DONE", true, false, false], [], [true, true]]);
  });
  await T("[저장] keeps what was written: as a draft while actuals are not confirmed (no window), text only on a completed report", async () => {
    const WM = WeeklyReportManager, W = wObj(0), max = WM.MAX_REPORT_CHARS, got = [], open = () => { WM.openReport(W.weekNum, "ALL", ""); return WM.currentWeekReport; }, cur = () => weeklyReportsData.find(x => x.endDate === W0), write2 = async text => { open().issuesNotes = text; const el = document.getElementById("wrIssuesNotes"); if (el) el.value = text; await saveBtn({ notify: true }); };   // 사람이 누르는 [저장]
    const fin = cp(cur()); WM.MAX_REPORT_CHARS = 1e7;
    try {
      await WeekView.unconfirm(names, W0); await write2("완료 뒤에 고친 글"); got.push([cur().status, cur().issuesNotes, cur().snapshot.takenAt === fin.snapshot.takenAt, !!win()]);
      weeklyReportsData = []; await write2("확정 전에 쓴 글"); got.push([cur().status, cur().issuesNotes, !!cur().snapshot, !!win(), WM.isDirty()]);
      weeklyReportsData = [fin]; await WeekView.confirm(names, W0);
    } finally { WM.MAX_REPORT_CHARS = max; }
    return same(got, [["DONE", "완료 뒤에 고친 글", true, false], ["DRAFT", "확정 전에 쓴 글", false, false, false]]);
  });
  await T("the S-curves of a completed report are the saved ones: a later plan change does not move them", async () => {
    const W = wObj(0), sc = () => { const c = ExecDeck.collect(W.weekNum), x = ExecDeck.scurve(c); return JSON.stringify([x.plan, x.actual, WeeklyExport.savedCurve(c.data, A)]); }, a = sc(), was = cp(wbsData), liveNow = () => WBSEngine.curve([add(today, -30)], today, A)[0].plan, p0 = liveNow();
    wbsData.filter(t => t.isLeaf && t.system === A).forEach(t => { t.pStart = add(today, 20); t.pEnd = add(today, 90); }); rebuildAll(); const b = sc(), moved = liveNow() !== p0; wbsData = was; rebuildAll();
    return same([a === b, moved, a.length > 50], [true, true, true]);
  });
  await T("the confirm window: counts to look at before confirming, nobody confirms a subsystem they may not enter", async () => {
    await put(Rows()); const at = i => wbsData.find(t => t._uid === L[i]._uid); Object.assign(at(0), { aProg: 100, aEnd: "" }); at(1).pEnd = ""; at(2).pEnd = add(today, -3); rebuildAll(); WeekConfirm.open();
    const tr = [...win().querySelectorAll("tbody tr")].find(r => r.cells[1].textContent === A), got = [...tr.cells].slice(3).map(c => +c.textContent); WeekConfirm.close(); return same([got, !!win()], [[1, 1, 1], false]);
  });

  // 역할: PL(담당 A) · 멤버
  const base = projectUsers.find(u => (ProjectContext.member(u) || {}).role === "LEAD"), as = (role, sub) => {
    const u = projectUsers.find(x => x.empNo === base.empNo); u.projectRoles = Object.assign({}, u.projectRoles, { [ProjectContext.current]: Object.assign({}, ProjectContext.member(u), { role, subsystem: sub }) });
    AuthManager.currentUser = AuthManager._buildSessionUser(u);
  };
  const missRows = sys => Rows(Object.fromEntries(sys.map(s => [s, 2]))), miss = sys => { actualsData = missRows(sys); rebuildAll(); };
  if (base) {
    await put(Rows()); Object.assign(one(), { aProg: 40, aEnd: "" }); wbsData.filter(t => t.isLeaf).forEach(t => { t.pStart = add(today, -60); t.pEnd = add(today, 60); }); rebuildAll();
    await T("a PL enters only the own subsystem; missing weeks of others are only told", async () => {
      const got = [];
      as("LEAD", A); miss([B]); syncGlobalDate(today); got.push([box().querySelector("#syncAskMsg").textContent.includes("현황이 실제와 다를 수 있습니다"), [...box().querySelectorAll("#syncAskBtns button")].map(b => b.textContent)]); await press("확인");
      miss([A, B]); syncGlobalDate(today); got.push([box().querySelector("#syncAskMsg").textContent.includes(B), box().querySelector("#syncAskMsg").textContent.includes(A)]); await press("나중에");
      projectConfig.reportDate = wk(1); rebuildAll(); other().aProg = 90; rebuildAll(); got.push([other().aProg, Permission.canEditActual(other()), Permission.canEditActual(one())]);
      as("MEMBER", A); one().aProg = 90; rebuildAll(); got.push([one().aProg, Permission.canEditActual(one())]);
      projectConfig.reportDate = today; rebuildAll(); syncGlobalDate(today); got.push([...box().querySelectorAll("#syncAskBtns button")].map(b => b.textContent)); await press("확인");
      return same(got, [[true, ["확인"]], [false, true], [40, false, true], [40, false], ["확인"]]);
    });
    await T("after completion a changed actual is shown on every report of that week; each is updated only by someone who can write it", async () => {
      AuthManager.currentUser = me; WeeklyReportManager.currentWeekReport = null; await put(Rows()); write(); Partition.touch(); await quiet(); await SyncManager.save(null, { notify: false }); await wait(1100);
      as("LEAD", A); await WeekView.unconfirm([A], wk(1)); projectConfig.reportDate = wk(1); rebuildAll(); one().aProg = 80; rebuildAll(); projectConfig.reportDate = today; rebuildAll();
      await quiet(); const s = await SyncManager.save(["wbsData", "actualsData"], { notify: false }), all = () => rep(1, "ALL"), was = total(all()), n = WeeklyReportManager.staleForMe().map(r => r.scope + r.scopeValue);
      const btn = () => [WeeklyReportManager.staleHtml(all()).includes("실적이 변경"), WeeklyReportManager.staleHtml(all()).includes("<button")], pl = btn();
      projectConfig.reportDate = wk(1); rebuildAll(); one().aProg = 81; rebuildAll(); projectConfig.reportDate = today; rebuildAll();   // 저장하지 않은 실적은 확정할 때 함께 저장됨 (업데이트 시각보다 뒤가 되지 않게)
      const p = WeeklyReportManager.updateStale(); const asked = await until(win); await wait(1100); await WeekConfirm.confirm(); await p;   // 고친 주를 다시 확정해야 업데이트됨
      const mid = [asked, rep(1, "SYS", A).revision, all().revision, total(all()) === was, WeekView.changedAfter(rep(1, "SYS", A)).length]; AuthManager.currentUser = me; const pm = btn(); await WeeklyReportManager.updateStale();
      return same([s.ok, s.blocked || 0, n, pl, mid, pm, all().revision, total(all()) !== was, WeekView.staleReports().length], [true, 0, ["SYS" + A], [true, false], [true, 2, 1, true, 0], [true, true], 2, true, 0]);
    });
    await T("a PL and a member cannot complete a report while another PL has not confirmed: they are told who", async () => {
      AuthManager.currentUser = me; await put(missRows([A, B])); const got = [], said = []; const toast = showToast; window.showToast = (t, k) => { said.push(t); return toast(t, k); };
      try { as("LEAD", A); got.push(await WeekConfirm.ensure(wk(1), [A, B]), !!win()); as("MEMBER", A); got.push(await WeekConfirm.ensure(wk(1), [A]), !!win()); } finally { window.showToast = toast; }
      AuthManager.currentUser = me; return same(got.concat(said.map(t => [t.includes("PL"), t.includes(B), t.includes(A)])), [false, false, false, false, [true, true, false], [true, false, true]]);
    });
  }
  AuthManager.currentUser = me; WeekRegister.leave(); if (box()) box().style.display = "none";
  WeekConfirm.close(); clear(); Partition.touch(); await quiet(); await SyncManager.save(null, { notify: false });   // 확정을 취소해야 실적이 되돌아감
  DataRegistry.KEYS.forEach(k => { if (keep[k] !== null) DataRegistry.set(k, keep[k]); });
  WeekView._stale = false; AppStore.removeItem(WeekRegister._key("HIDE")); AppStore.removeItem(WeekRegister._key("SEEN"));
  rebuildAll(); await SyncManager.save(null, { notify: false }); await wait(200);
  return out;
};

// 주별 실적: 기록 · 미등록 안내 · 지난 주차 등록 · 주간보고 업데이트 · 권한 (page.evaluate 에 넘김) → { 규칙: true | 틀린 값 }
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
  // 4주 전부터 기록 (모두 20%), 2주 전에 40% — A 는 3주 전 · 지난주, B 는 지난주 미등록, 나머지는 모두 등록
  const rows = () => names.flatMap(s => {
    const v = p => Object.fromEntries(wbsData.filter(t => t.isLeaf && t.system === s).map(t => [t._uid, p]));
    return [4, 3, 2, 1].map(n => Object.assign({ id: WeekActual.rowId(s, wk(n)), system: s, week: wk(n), v: n === 4 ? v(20) : n === 2 ? v(40) : {}, _upd: wk(n) + " 09:00:00" },
      n === 4 ? { base: true } : {}, (s === A && (n === 3 || n === 1)) || (s === B && n === 1) ? {} : { done: true }));
  });
  actualsData = rows();
  Partition.touch(); await SyncManager.save(null, { notify: false });
  // 저장이 이번 주 기록을 남기지 않는지도 봄 (바뀐 실적 없음)
  await T("saving without a changed actual writes no entry for this week", () => same(actualsData.filter(r => r.week === W0).map(r => r.v), []));
  await T("missing weeks: ended weeks without an entry, oldest first, only the subsystems that did not enter", () => same(WeekView.missing().map(x => [x.week, x.systems]), [[wk(3), [A]], [wk(1), names.filter(s => s === A || s === B)]]));
  await T("a week before the record began and this week are never missing; a finished or not started subsystem is skipped", () => {
    const was = cp(wbsData);
    wbsData.filter(t => t.isLeaf && t.system === B).forEach(t => { t.pStart = add(today, 10); }); const v = cp(actualsData); actualsData.filter(r => r.system === B).forEach(r => { r.v = {}; });
    const r = WeekView.missing().map(x => x.systems); wbsData = was; actualsData = v; rebuildAll();
    return same(r, [[A], [A]]);
  });

  await T("another 기준일 shows the notice (also a date in the future), the checkbox hides it for today until a new week is missing", async () => {
    const got = [];
    syncGlobalDate(add(today, 21)); got.push(box() ? box().querySelector("#syncAskMsg").textContent.includes(A) : "no notice");
    got.push([...box().querySelectorAll("#syncAskBtns button")].map(b => b.textContent)); document.getElementById("weekNoticeHide").checked = true; await press("나중에");
    syncGlobalDate(today); got.push(!!box());
    const was = cp(actualsData); actualsData.find(r => r.system === B && r.week === wk(2)).done = false; syncGlobalDate(add(today, -1)); got.push(!!box()); if (box()) await press("나중에");
    actualsData = was; localStorage.removeItem(WeekRegister._key("HIDE")); AppStore.removeItem(WeekRegister._key("HIDE")); rebuildAll();
    return same(got, [true, ["실적 등록 (WBS 화면)", "나중에"], false, true]);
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

  await T("entering: opens the WBS at the oldest missing week, keeps the 기준일 of the project, [Save] moves on, [변동 없음] closes the rest, the 기준일 comes back", async () => {
    const got = [];
    syncGlobalDate(today); await press("실적 등록 (WBS 화면)"); await wait(200);
    got.push([document.getElementById("tab-wbs").classList.contains("active"), projectConfig.reportDate === wk(3), DataRegistry.get("projectConfig").reportDate === today, bar().includes("(1/2)"), document.getElementById("wbsWeightFormulaBar").hidden, one().aProg]);
    const b = document.getElementById("wbsRegisterBar"); got.push([b.offsetHeight, b.scrollWidth <= b.clientWidth, document.documentElement.scrollHeight <= innerHeight]);   // 한 줄 · 표의 스크롤 칸은 그대로
    const f = one(); f.aProg = 30; fillActualDates(f, { aProg: 20, aStart: f.aStart, aEnd: f.aEnd }); rebuildAll();
    got.push([one().aProg, live().aProg, (WeekActual.rowOf(actualsData, A, wk(3)).v || {})[L[0]._uid]]);   // 뒤 주(2주 전)에 40% 를 따로 등록해 지금 실적은 그대로
    await saveBtn({ notify: true });
    got.push([projectConfig.reportDate === wk(1), bar().includes("(2/2)")]);
    one().aProg = 55; rebuildAll(); await saveBtn({ notify: true });
    got.push([projectConfig.reportDate === wk(1), bar().includes(B), live().aProg]);
    await saveBtn({ notify: true }); got.push(!!WeekRegister.active);   // 바뀐 것이 없으면 넘어가지 않음
    await until(() => !SyncManager._busy); WeekRegister.noChange(); got.push(await until(() => !WeekRegister.active && box())); got.push([projectConfig.reportDate === today, bar(), one().aProg, WeekView.missing().length]);
    return same(got, [[true, true, true, true, true, 20], [36, true, true], [30, 40, 30], [true, true], [true, true, 55], true, true, [true, "", 55, 0]]);
  });
  await T("the entry for a past week is not taken as this week's entry", () => same(actualsData.filter(r => r.week === W0 && r.done).length, 0));
  await T("update: the reports of the changed weeks get new numbers, the written text stays, the version goes up, other reports of the week only the total", async () => {
    const stale = WeekView.staleReports().map(r => [r.endDate, r.scope, r.scopeValue || ""].join("|")).sort(), old = new Map(before.map(r => [r.id, r]));
    const want = [[3, "ALL", ""], [3, "SYS", A], [1, "ALL", ""], [1, "SYS", A], [1, "SYS", B]].map(([n, s, v]) => [wk(n), s, v].join("|")).sort();
    await press("주간보고 업데이트"); await until(() => !WeekView.staleReports().length && !SyncManager._busy && !SyncManager.isDirty());
    const t = r => r.currentWeekTasks.find(x => x.wbsUid === L[0]._uid), sysRow = r => r.snapshot.metrics.subsystemRows.find(x => x[1] === A)[7], bad = [];
    if (JSON.stringify(stale.filter(x => !x.endsWith(B))) !== JSON.stringify(want.filter(x => !x.endsWith(B)))) bad.push(["stale", stale]);
    [3, 1].forEach(n => [["ALL", ""], ["SYS", A]].forEach(([s, v]) => { const r = rep(n, s, v), o = old.get(r.id);
      if (t(r).aProg !== (n === 3 ? 30 : 55) || !t(r).detail.includes(n === 3 ? "30.0%" : "55.0%")) bad.push([n, s, t(r).aProg, t(r).detail]);
      if (r.currentWeekSummary !== "사람이 쓴 요약" || r.revision !== 2 || !r.updateNote || sysRow(r) === sysRow(o)) bad.push([n, s, r.revision, r.updateNote, sysRow(r), sysRow(o)]); }));
    const b3 = rep(3, "SYS", B), ob = old.get(b3.id);
    if (total(b3) !== total(rep(3, "ALL")) || JSON.stringify(b3.currentWeekTasks) !== JSON.stringify(ob.currentWeekTasks)) bad.push(["other", total(b3), total(rep(3, "ALL"))]);
    if (rep(2, "ALL").revision !== 1) bad.push(["week 2 touched", rep(2, "ALL").revision]);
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
    projectConfig.reportDate = wk(1); rebuildAll(); one().aProg = 100; fillActualDates(one(), { aProg: 55, aEnd: "", aStart: one().aStart }); rebuildAll(); const a = [live().aProg, !!live().aEnd];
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

  // 역할: PL(담당 A) · 멤버
  const base = projectUsers.find(u => (ProjectContext.member(u) || {}).role === "LEAD"), as = (role, sub) => {
    const u = projectUsers.find(x => x.empNo === base.empNo); u.projectRoles = Object.assign({}, u.projectRoles, { [ProjectContext.current]: Object.assign({}, ProjectContext.member(u), { role, subsystem: sub }) });
    AuthManager.currentUser = AuthManager._buildSessionUser(u);
  };
  const miss = sys => { actualsData = rows(); actualsData.forEach(r => { r.done = !sys.includes(r.system) || r.week !== wk(1); }); rebuildAll(); };
  if (base) {
    await T("a PL enters only the own subsystem; missing weeks of others are only told", async () => {
      const got = [];
      as("LEAD", A); miss([B]); syncGlobalDate(today); got.push([box().querySelector("#syncAskMsg").textContent.includes("현황이 실제와 다를 수 있습니다"), [...box().querySelectorAll("#syncAskBtns button")].map(b => b.textContent)]); await press("확인");
      miss([A, B]); syncGlobalDate(today); got.push([box().querySelector("#syncAskMsg").textContent.includes(B), box().querySelector("#syncAskMsg").textContent.includes(A)]); await press("나중에");
      projectConfig.reportDate = wk(1); rebuildAll(); other().aProg = 90; rebuildAll(); got.push([other().aProg, Permission.canEditActual(other()), Permission.canEditActual(one())]);
      as("MEMBER", A); one().aProg = 90; rebuildAll(); got.push([one().aProg, Permission.canEditActual(one())]);
      projectConfig.reportDate = today; rebuildAll(); syncGlobalDate(today); got.push([...box().querySelectorAll("#syncAskBtns button")].map(b => b.textContent)); await press("확인");
      return same(got, [[true, ["확인"]], [false, true], [40, false, true], [40, false], ["확인"]]);
    });
    await T("a PL updates the whole-project report too, but only its numbers are saved", async () => {
      AuthManager.currentUser = me; miss([]); write(); Partition.touch(); await quiet(); await SyncManager.save(null, { notify: false }); await wait(1100);
      as("LEAD", A); projectConfig.reportDate = wk(1); rebuildAll(); one().aProg = 80; rebuildAll(); projectConfig.reportDate = today; rebuildAll();
      await quiet(); const s = await SyncManager.save(["wbsData", "actualsData"], { notify: false }), was = total(rep(1, "ALL")), n = WeeklyReportManager.staleForMe().length;
      await WeeklyReportManager.updateStale(); const r = rep(1, "ALL"), ok = [s.ok, s.blocked || 0, n, total(r) !== was, r.revision, WeekView.staleReports().length];
      r.currentWeekSummary = "바꿔치기"; Partition.touch(); await quiet(); await SyncManager.save(["weeklyReportsData"], { notify: false });
      return same(ok.concat(rep(1, "ALL").currentWeekSummary), [true, 0, 2, true, 2, 0, "사람이 쓴 요약"]);
    });
    await T("two PLs changed the same week: one updates their own rows and the total, the other's change stays marked; a domain report is updated too", async () => {
      AuthManager.currentUser = me; miss([]); write(); const all = rep(1, "ALL"), dom = WBSEngine.getSubsystemDomain(A);
      weeklyReportsData.push(Object.assign(cp(all), { id: all.id + "-D", scope: "DOMAIN", scopeValue: dom })); Partition.touch(); await quiet(); await SyncManager.save(null, { notify: false }); await wait(1100);
      const old = cp(rep(1, "ALL")), row = (r, s) => r.snapshot.metrics.subsystemRows.find(x => x[1] === s)[7];
      projectConfig.reportDate = wk(1); rebuildAll(); one().aProg = 80; other().aProg = 80; rebuildAll(); projectConfig.reportDate = today; rebuildAll(); await quiet(); await SyncManager.save(["wbsData", "actualsData"], { notify: false });
      const both = WeekView.changedAfter(rep(1, "ALL")).sort(); as("LEAD", A); await WeeklyReportManager.updateStale(); const r = rep(1, "ALL"), d = rep(1, "DOMAIN", dom);
      const got = [both.length, row(r, A) !== row(old, A), row(r, B) === row(old, B), total(r) !== total(old), WeekView.changedAfter(r), d.revision, WeekView.changedAfter(d).includes(A)];
      as("LEAD", B); await WeeklyReportManager.updateStale(); return same(got.concat([row(rep(1, "ALL"), B) !== row(old, B), WeekView.changedAfter(rep(1, "ALL"))]), [2, true, true, true, [B], 2, false, true, []]);
    });
  }
  AuthManager.currentUser = me; WeekRegister.leave(); if (box()) box().style.display = "none";
  DataRegistry.KEYS.forEach(k => { if (keep[k] !== null) DataRegistry.set(k, keep[k]); });
  WeekView._stale = false; AppStore.removeItem(WeekRegister._key("HIDE")); AppStore.removeItem(WeekRegister._key("SEEN"));
  rebuildAll(); await SyncManager.save(null, { notify: false }); await wait(200);
  return out;
};

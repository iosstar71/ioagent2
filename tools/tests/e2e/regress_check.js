// 예전에 찾아 고친 오류를 다시 재현해 보는 시험 (SimpleL, page.evaluate 에 넘김) → { 규칙: true | 틀린 값 }
//  오류를 고칠 때마다 그 오류를 재현하는 항목을 여기에 하나 더한다. 자료 · 폴더는 시험 전으로 되돌림
module.exports = async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), cp = v => JSON.parse(JSON.stringify(v)), out = {};
  const be = SyncManager.backend(), save = o => SyncManager.save(null, Object.assign({ notify: false }, o)), pid = ProjectContext.current;
  const keep = {}; DataRegistry.KEYS.forEach(k => { keep[k] = cp(DataRegistry.get(k) === undefined ? null : DataRegistry.get(k)); });
  const T = async (name, f) => { try { const r = await Promise.race([f(), wait(8000).then(() => "no answer in 8s")]); out[name] = r === undefined ? true : r; } catch (e) { out[name] = "threw " + e.message + " " + String(e.stack).split("\n")[1]; } };
  const slow = async (ms, f) => { const o = be.save; be.save = async function (...a) { const r = await o.apply(this, a); await wait(ms); return r; }; try { return await f(); } finally { be.save = o; } };
  const leaf = () => wbsData.find(t => t.isLeaf);
  await save();

  await T("typing while a save is running is kept and stays unsaved until the next save", () => slow(250, async () => {
    const uid = leaf()._uid, get = () => wbsData.find(t => t._uid === uid);
    get().name = "먼저"; Partition.touch();
    const p = save(); await wait(80); get().name = "저장하는 동안"; Partition.touch(); await p;
    const a = get().name, dirty = SyncManager.isDirty(); await save();
    if (a !== "저장하는 동안" || !dirty || SyncManager.isDirty()) return [a, dirty, SyncManager.isDirty()];
  }));
  await T("a save asked for during a failing save still runs", async () => {
    const o = be.save; let n = 0;
    be.save = async function (...a) { n++; await wait(120); if (n === 1) return { ok: false, error: "x" }; return o.apply(this, a); };
    try { leaf().name = "실패 뒤"; Partition.touch(); const a = save(); await wait(30); save(); await a; await wait(600); } finally { be.save = o; }
    if (n < 2 || SyncManager.isDirty()) return { n, dirty: SyncManager.isDirty() };
  });
  await T("a setting taken away on the other PC goes away here too", () => {
    const c = cp(projectConfig); projectConfig.zzTest = "x"; DataRegistry.set("projectConfig", c);
    if ("zzTest" in projectConfig) return projectConfig.zzTest;
  });
  await T("tidying the subsystem list keeps the name people chose, and data follows", () => {
    const m = subsystemsMeta.find(s => wbsData.some(t => t.system === s.name)), n = m.name, cnt = wbsData.filter(t => t.system === n).length, code = m.code;
    m.code = "ZZ9"; normalizeAndDeduplicateSubsystems();
    const now = subsystemsMeta.find(s => s.code === "ZZ9"), r = [now && now.name, wbsData.filter(t => t.system === n).length]; if (now) now.code = code;
    if (r[0] !== n || r[1] !== cnt) return r;
  });

  // 받은 파일 반영
  const plan = (data, users) => { Exchange._ctx = { data, json: { users: users || [] }, x: {}, settings: true, picks: new Set(subsystemsMeta.map(s => s.name)), dels: new Set(), subs: [] }; const p = Exchange.plan(); return p; };
  const all = () => { const d = {}; Object.keys(Exchange.LABELS).filter(k => k !== "projectUsers").forEach(k => { d[k] = cp(DataRegistry.get(k) || []); }); return d; };
  await T("received file without row keys: same rows, no duplicates", () => {
    const d = all(); Object.values(d).forEach(l => l.forEach(r => { delete r._uid; }));
    const p = plan(d), bad = Object.keys(p).filter(k => p[k].add || p[k].dels.length || (p[k].rows && p[k].rows.length !== (DataRegistry.get(k) || []).length));
    if (bad.length) return bad.map(k => [k, p[k].add, p[k].dels.length]);
  });
  await T("received file: the change history is joined, never doubled or offered for deletion", () => {
    const h0 = historyData, e = (u, t) => ({ k: "vocData", u, system: subsystemsMeta[0].name, until: t, by: "x", row: null });
    historyData = [e("a", "2027-01-01 10:00:00"), e("b", "2027-01-02 10:00:00")];
    const d = all(); d.historyData = [e("a", "2027-01-01 10:00:00"), e("c", "2027-01-03 10:00:00")];
    const p = plan(d).historyData; historyData = h0;
    if (p.rows.map(x => x.u).join() !== "a,b,c" || p.add !== 1 || p.dels.length) return [p.rows.map(x => x.u), p.add, p.dels.length];
  });
  await T("received settings: my own notices and meetings are only offered for deletion; newer edits of mine win", () => {
    noticesData = [{ id: "N1", title: "내 공지", _upd: "2027-05-02 10:00:00" }, { id: "N2", title: "나만", _upd: "2027-05-02 10:00:00" }];
    const d = all(); d.noticesData = [{ id: "N1", title: "예전 공지", _upd: "2027-05-01 10:00:00" }, { id: "N3", title: "새 공지", _upd: "2027-05-03 10:00:00" }];
    const p = plan(d).noticesData, t = p.rows.map(r => r.title).sort().join();
    if (t !== "나만,내 공지,새 공지" || p.dels.length !== 1 || p.keep !== 1) return [t, p.dels.length, p.keep];
  });
  await T("received settings: a member missing from the file is offered for removal, never removed silently", () => {
    projectUsers.push({ empNo: "gone1", name: "없는 사람", role: "MEMBER", projectRoles: { [pid]: { role: "MEMBER", subsystem: "ALL" } } });
    const sent = projectUsers.filter(u => u.empNo !== "gone1").map(u => ({ empNo: u.empNo })), d = plan(all(), sent).projectUsers.dels.map(x => x.id);
    projectUsers = projectUsers.filter(u => u.empNo !== "gone1");
    if (d.join() !== "projectUsers::gone1") return d;
  });
  Exchange._ctx = null;

  await T("Excel dates: unreadable ones keep the present value, readable ones are taken in any form", () => {
    const read = ExcelSync._rowReader("wbs"), sch = ExcelSync.TAB_SCHEMAS.wbs, t = leaf(), map = {};
    sch.forEach((c, i) => { map[c.key] = i; });
    const row = o => sch.map(c => { const v = c.key in o ? o[c.key] : t[c.key]; return Array.isArray(v) ? v.join(", ") : v === undefined || v === null ? "" : String(v); });
    const r = read(row({ pStart: "미정", pEnd: "27.12.3" }), map, 0);
    if (!r || r.pStart !== t.pStart || r.pEnd !== "2027-12-03") return r && [r.pStart, r.pEnd, t.pStart];
  });
  await T("fewer deliverable rounds: asks first, cancel keeps everything", () => {
    const d0 = deliverablesData, r0 = projectConfig.maxDeliverableRounds;
    projectConfig.maxDeliverableRounds = 3; deliverablesData = [{ id: "D1", round: "1차", name: "a" }, { id: "D3", round: "3차", name: "c" }];
    updateMaxDeliverableRounds("1"); const a = [deliverablesData.length, projectConfig.maxDeliverableRounds]; closeConfirmDialog(false);
    const b = deliverablesData.length; updateMaxDeliverableRounds("1"); closeConfirmDialog(true); const c = [deliverablesData.length, projectConfig.maxDeliverableRounds];
    deliverablesData = d0; projectConfig.maxDeliverableRounds = r0;
    if (JSON.stringify([a, b, c]) !== "[[2,3],2,[1,1]]") return [a, b, c];
  });
  await T("a PM cannot set the password of an administrator or of a member who also joins other projects", () => {
    const o = ProjectManager.isAdmin; ProjectManager.isAdmin = () => false;
    try {
      const two = { empNo: "zz2", name: "둘", role: "MEMBER", projectRoles: { [pid]: { role: "MEMBER" }, OTHER: { role: "PM" } } }, one = { empNo: "zz1", name: "하나", role: "MEMBER", projectRoles: { [pid]: { role: "MEMBER" } } };
      const r = [mayResetPassword(two), mayResetPassword(projectUsers.find(u => u.empNo === "admin")), mayResetPassword(one)];
      if (r.join() !== "false,false,true") return r;
    } finally { ProjectManager.isAdmin = o; }
  });
  await T("project numbers: never reused after deleting, and the deleted project's roles leave every account", async () => {
    const mk = async n => (await be.createProject({ name: n, template: () => ({ projectConfig: { projectName: n }, subsystemsMeta: [], wbsData: [] }) })).project.id;
    const a = await mk("지울 과제"), codes = new Set(Array.from({ length: 5 }, () => ProjectCode.next()));
    projectUsers.push({ empNo: "zzpm", name: "옛 PM", role: "MEMBER", subsystem: "ALL", projectRoles: { [a]: { role: "PM", subsystem: "ALL" }, [pid]: { role: "MEMBER", subsystem: "ALL" } } });
    await save(); await be.removeProject(a, false);
    const u = be._accounts().list.find(x => x.empNo === "zzpm"), dirty = SyncManager.isDirty(), b = await mk("새 과제");
    await be.removeProject(b, false);
    projectUsers = projectUsers.filter(x => x.empNo !== "zzpm"); await save();
    if (a === b || !/^[A-Za-z0-9_-]{1,32}$/.test(a) || !u || u.projectRoles[a] || !u.projectRoles[pid] || dirty || !codes.size) return { a, b, roles: u && u.projectRoles, dirty };
  });
  await T("storage size counts the data that is really stored", () => { const n = be.usageBytes(); if (n < JSON.stringify(wbsData).length) return n; });

  // WBS 편집 (2026-12-29 점검에서 찾은 것) — 항목마다 자료를 되돌림
  const W = (name, f) => T(name, async () => {
    const s = {}; DataRegistry.KEYS.forEach(k => { s[k] = JSON.stringify(DataRegistry.get(k) === undefined ? null : DataRegistry.get(k)); });
    const u = AuthManager.currentUser, ref = WbsRef.rows;
    try { return await f(); } finally {
      AuthManager.currentUser = u; WbsRef.rows = ref; closeConfirmDialog(false);
      if (WbsSheetEditor._open) WbsSheetEditor.close();
      WbsPhaseMap.close(); DataRegistry.KEYS.forEach(k => { if (s[k] !== "null") DataRegistry.set(k, JSON.parse(s[k])); }); rebuildAll();
    }
  });
  const at = r => wbsData.indexOf(r), byUid = u => wbsData.find(t => t._uid === u), asked = () => document.getElementById("confirmDialogModal").style.display === "flex";
  const actual = t => [t.aProg, t.aStart, t.aEnd].join(), sample = f => wbsData.find(t => t.isLeaf && t.level === 4 && f(t));
  const asPl = () => { const pl = projectUsers.find(x => (ProjectContext.member(x) || {}).role === "LEAD"); AuthManager.currentUser = AuthManager._buildSessionUser(pl); return ProjectContext.member(pl).subsystem; };

  // 맨 위 조회 범위 (도메인 › 서브시스템) — 2026-12-29 사용자
  await W("top view (domain › subsystems): screen filters list only what is picked, rows follow, a jump outside adds it", async () => {
    const was = Scope.list(), all = getAllSubsystemNames(), d = WBSEngine.getSubsystemDomain(all[all.length - 1]);
    const inD = all.filter(x => WBSEngine.getSubsystemDomain(x) === d);
    try {
      Scope.set(inD, true);
      const lbl = ScopePick.label(), opts = [...document.getElementById("wbsSubsystemFilter").options].map(o => o.value).filter(v => v !== "ALL");
      const leaves = [...new Set(wbsShownLeaves().map(t => t.system))], req = ListKit.apply("req", reqMasterData).rows.every(r => inD.includes(r.system));
      const away = wbsData.find(t => t.isLeaf && !inD.includes(t.system));
      GShell.showWbs(away.id);
      const added = Scope.has(away.system);
      if (lbl !== d || opts.join() !== inD.join() || leaves.some(x => !inD.includes(x)) || !req || !added) return { lbl, d, opts, leaves, req, added };
    } finally { Scope.set(was, true); }
  });
  // 고르기 창: 단추를 눌러도 창이 닫히지 않음 (다시 그린 단추를 「메뉴 밖」으로 보던 오류), 0개는 적용할 수 없음, 접은 것 기억
  await W("top view picker: opens unfolded with all ticked; clear / domain / fold keep it open; nothing picked cannot be applied", async () => {
    const was = Scope.list(), all = getAllSubsystemNames(), d = WBSEngine.getSubsystemDomain(all[0]), inD = all.filter(x => WBSEngine.getSubsystemDomain(x) === d);
    const m = document.getElementById("gScopeMenu"), q = x => m.querySelector(x), hit = x => { const e = [...m.querySelectorAll("[data-gs]")].find(b => b.dataset.gs === x); if (e) e.click(); return !!e && !m.hidden; };
    const rows = () => m.querySelectorAll(".gs-row").length, out = [];
    try {
      Scope.set([], true); ScopePick._setFold([]); m.hidden = true; ScopePick.toggle();
      out.push(["open", rows() === all.length && m.querySelectorAll(".gs-row input:checked").length === all.length]);
      out.push(["clear", hit("pickNone") && !m.querySelector("input:checked") && q('[data-click="ScopePick.apply"]').disabled]);
      out.push(["domain", hit("d:" + d) && ScopePick._draft.length === inD.length && !q('[data-click="ScopePick.apply"]').disabled]);
      out.push(["one", hit("s:" + inD[0]) && ScopePick._draft.length === inD.length - 1]);
      out.push(["fold", hit("foldAll") && rows() === 0]);
      ScopePick.close(); ScopePick.toggle(); out.push(["fold kept", rows() === 0]);
      ScopePick.search(all[0]); out.push(["search opens", rows() >= 1]); ScopePick.search("");
      out.push(["all", hit("pickAll") && hit("foldAll") && rows() === all.length]);
      q('[data-click="ScopePick.apply"]').click(); out.push(["applied", Scope.isAll() && m.hidden]);
    } finally { ScopePick._setFold([]); ScopePick.close(); Scope.set(was, true); }
    const bad = out.filter(x => !x[1]).map(x => x[0]); if (bad.length) return { bad };
  });
  await W("the dashboard counts only the top view and says so; weekly unit and meeting subsystem start from it", async () => {
    const was = Scope.list(), one = getAllSubsystemNames()[1];
    try {
      Scope.set([one], true);
      const sys = SimpleDashboardV2._scopedSystems({ domain: "ALL", system: "ALL" });
      SimpleDashboardV2.renderProgress();
      const said = document.getElementById("progressV2Root").textContent.includes(I18N.tf("선택 {n}개 기준", { n: 1 }));
      const wk = WeeklyReportManager.defaultScope();
      MeetingManager.openNewMeetingModal("2027-01-04"); const mtg = document.getElementById("modalMtgSystem").value; document.getElementById("meetingScheduleModal").style.display = "none";
      if (sys.join() !== one || !said || wk.scope !== "SYS" || wk.value !== one || mtg !== one) return { sys, said, wk, mtg };
    } finally { Scope.set(was, true); }
  });
  await W("a PL starts with their own subsystems in view and may view the others (allowed unless the project turns it off)", () => {
    const base = AuthManager.currentUser, sub = asPl(), l = Scope.list(), seen = Permission.seesAll();
    projectConfig.viewAllSubsystems = false; const off = Permission.seesAll(); delete projectConfig.viewAllSubsystems; AuthManager.currentUser = base;
    if (l.join() !== SubsysList.parse(sub).join() || !seen || off) return { l, sub, seen, off };
  });

  // 검토서 9 A1 · A2 · A11 (0.9.85): PL 은 담당 밖 행을 못 고치고, 새 행은 담당으로, 담당 밖으로 옮기면 거절 — 저장해도 행이 사라지지 않음
  await W("a PL: other subsystems' rows are read-only, new rows go to their own, a row cannot be moved out and a moved row is not lost on save", async () => {
    const base = AuthManager.currentUser;
    // VOC 가 있는 담당 서브시스템 하나(공통 PMO 아님)를 가진 PL 로 — 앞 시험이 PL 의 담당을 바꿔 두어도 같게
    const pl = projectUsers.find(x => { const m = ProjectContext.member(x) || {}, l = SubsysList.parse(m.subsystem); return m.role === "LEAD" && l.length === 1 && l[0] !== "PMO" && vocData.some(v => v.system === l[0]); });
    if (!pl) return "no PL with VOC rows in one own subsystem";
    AuthManager.currentUser = AuthManager._buildSessionUser(pl);
    try {
    const own = SubsysList.parse(ProjectContext.member(pl).subsystem)[0], mine = vocData.find(v => v.system === own), other = vocData.find(v => v.system !== own && v.system !== "PMO");
    const ro = Permission.rowEditMode("vocData", other) === false && / disabled/.test(ListKit.row("voc", other, vocData.indexOf(other)));
    const opts = Permission.writableSystems("vocData");
    const added = ListKit.add("voc", { system: other.system }, { panel: false }), addedSys = added && added.system;
    ListKit.set("voc", ListKit.rk(mine, "voc"), "system", other.system);
    const kept = mine.system;
    if (added) vocData.splice(vocData.indexOf(added), 1);
    mine.system = other.system; Partition.touch();   // 화면을 거치지 않고 옮긴 경우 — JS 서버가 빠지는 쪽도 저장하지 않음
    const r = await SyncManager.save(["vocData"], { notify: false });
    const stored = (LocalBackend._read(ProjectContext.current).vocData || []).find(v => v.id === mine.id);
    if (!ro || opts.join() !== own || addedSys !== own || kept !== own || !stored || stored.system !== own) return { ro, opts, addedSys, kept, stored: stored && stored.system, r: r && (r.blocked || r.error) };
    } finally { AuthManager.currentUser = base; }
  });

  // 검토서 9 A4 · A7 · PERM-03 (0.9.85)
  await W("switching member with unsaved work asks discard or cancel and never saves as the new member; a password change is saved at once; an admin cannot drop their own admin right", async () => {
    const ask = SyncUI.ask, dirty = SyncManager.isDirty;
    let asked = null;
    try {
      SyncManager.isDirty = () => true;
      SyncUI.ask = async (t, m, btns) => { asked = btns.map(b => b.id).join(); return "cancel"; };
      const cancel = await AuthManager._confirmSwitch();
      SyncUI.ask = async () => "discard";
      const discard = await AuthManager._confirmSwitch();
      if (asked !== "discard,cancel" || cancel !== false || discard !== true) return { asked, cancel, discard };
    } finally { SyncUI.ask = ask; SyncManager.isDirty = dirty; }
    // 관리자로 (앞 시험이 PM · PL 로 바꿔 두었거나, 고를 멤버가 다른 프로젝트에도 있으면 PM 은 못 바꿈)
    const base = AuthManager.currentUser, adm = projectUsers.find(x => ProjectContext.isAdminUser(x));
    if (adm) AuthManager.currentUser = AuthManager._buildSessionUser(adm);
    try {
    const i = projectUsers.findIndex(u => !ProjectContext.isAdminUser(u) && ProjectContext.member(u)), u = projectUsers[i];
    const had = document.getElementById(`userNewPwd_${i}`), box = had || document.createElement("input");   // 멤버 표가 그려져 있으면 그 칸에
    box.id = `userNewPwd_${i}`; box.value = "Regress2026!"; if (!had) document.body.appendChild(box);
    // 다른 프로젝트 목록까지 든 화면의 계정 목록은 따로 된 사본 — 로그인 확인은 저장본으로 (예전: 다시 열 때까지 새 암호가 「일치하지 않음」)
    const all = ProjectContext.allUsers; ProjectContext.allUsers = DataRegistry.clone(all.length ? all : projectUsers);
    const sv = SyncManager.save; let saved = null;
    SyncManager.save = async function (...a) { const r = await sv.apply(this, a); saved = r; return r; };
    try { await updateProjectUserPassword(i); } finally { if (had) box.value = ""; else box.remove(); SyncManager.save = sv; }
    const ok = await AuthManager._verifyLocal(u.empNo, "Regress2026!"); ProjectContext.allUsers = all;
    const me = projectUsers.find(x => ProjectContext.isAdminUser(x) && String(x.empNo).toLowerCase() === String(AuthManager.getCurrentUser().empNo).toLowerCase());
    const self = me ? ProjectManager.assign(me, "role", "PM") : "no admin";
    if (!ok.ok || !self || !ProjectContext.isAdminUser(me)) return { ok, self, role: AuthManager.getCurrentRole(), who: u.empNo, saved, stored: !!LocalBackend._accounts().list.find(x => x.empNo === u.empNo), hash: String(u.pwdHash).slice(0, 12) };
    } finally { AuthManager.currentUser = base; }
  });

  await W("a child added under a Task with actuals takes the actuals over", () => {
    const t = sample(x => x.aProg === 100 && x.aEnd), b = actual(t), top = wbsData.filter(x => x.level === 1).map(x => x.aProg).join(); addChildTask(at(t));
    const c = wbsData[at(t) + 1], now = wbsData.filter(x => x.level === 1).map(x => x.aProg).join();
    if (actual(c) !== b || actual(t) !== b || now !== top) return [b, actual(c), actual(t), top, now];
  });
  await W("indent · move that would wipe entered actuals asks first", () => {
    const i = wbsData.findIndex((x, j) => j && x.isLeaf && x.level === 4 && wbsData[j - 1].isLeaf && wbsData[j - 1].level === 4 && wbsData[j - 1].aProg > 0), a = wbsData[i - 1], x = wbsData[i], b = actual(a);
    changeTaskLevel(i, 1); const q1 = asked(), k1 = x.level === 4 && actual(a) === b; closeConfirmDialog(false);
    WbsMove.moveTo(x, a, ""); const q2 = asked(), k2 = x.level === 4 && actual(a) === b; closeConfirmDialog(true);
    if (!q1 || !k1 || !q2 || !k2 || x.level !== 5) return [q1, k1, q2, k2, x.level];
  });
  await W("deleting a Task: links to it go away instead of jumping to the Task that takes its number", () => {
    const t = sample(x => wbsData[at(x) + 1] && wbsData[at(x) + 1].level === 4 && !x.aProg), d = dependencyData[0], o = wbsData.find(x => x.isLeaf && x.system !== t.system);
    d.tasks = `${t.id}, ${o.id}`; d.taskUids = [t._uid, o._uid]; communicationsData.push({ id: "ZZ", taskId: t.id, content: "x" });
    const rep = WeeklyReportManager.currentWeekReport; if (rep) rep.currentWeekTasks = [{ id: "z", wbsId: t.id, name: "지울 Task", detail: "적은 글" }];
    deleteWbsRow(at(t)); rebuildAll(); const c = communicationsData.find(x => x.id === "ZZ"), r = rep && rep.currentWeekTasks[0];
    if (d.tasks !== o.id || d.taskUids.join() !== o._uid || c.taskId || (r && (r.wbsId || !r.manual || r.detail !== "적은 글"))) return [d.tasks, d.taskUids, c.taskId, r];
    d.tasks = o.id; d.taskUids = ["gone"]; rebuildAll(); if (d.tasks) return ["dead key", d.tasks];
  });
  await W("a Task's number moves: my to-do link, hidden alert, board post and a weekly draft stay with that Task", () => {
    const t = sample(x => x.level === 4 && at(x) > 3), T = TodoCenter, was = t.id;
    todosData.push({ id: "TD-LK", owner: T.me(), kind: "todo", title: "x", priority: "M", link: T._link("WBS", t.id), done: false });
    todosData.push({ id: "TH-LK", owner: T.me(), kind: "hide", key: `WBS:${t._uid}`, until: "2099-01-01" });
    communicationsData.push({ id: "ZL", taskId: t.id, taskUids: [t._uid], content: "x" });
    const rep = { status: "DRAFT", currentWeekTasks: [{ id: "a", wbsId: t.id, wbsUid: t._uid, name: t.name, detail: "적은 글" }], nextWeekTasks: [] }, keep = WeeklyReportManager.currentWeekReport;
    WeeklyReportManager.currentWeekReport = rep;
    const head = wbsData.slice(0, at(t)).reverse().find(x => x.level === 3); wbsData.splice(wbsData.indexOf(head) + 1, 0, { _uid: "u_ins", id: "", level: 4, system: t.system, name: "끼운 줄", aProg: 0 }); rebuildAll();
    const link = todosData.find(x => x.id === "TD-LK").link, post = communicationsData.find(x => x.id === "ZL"), row = WeeklyReportManager.taskFinder(rep.currentWeekTasks)({ wbsUid: t._uid, wbsId: t.id });
    const got = [t.id !== was, T._linked(link) === t, T._linkHtml(link).includes(t.id), T.isHidden(`WBS:${t._uid}`), post.taskId === t.id, rep.currentWeekTasks[0].wbsId === t.id, !!row && row.detail === "적은 글"];
    deleteWbsRow(at(t)); closeConfirmDialog(true); rebuildAll();
    got.push(!T._linked(link), /is-gone/.test(T._linkHtml(link)), post.taskId === "");
    WeeklyReportManager.currentWeekReport = keep;
    if (got.includes(false)) return got;
  });
  await W("a PL cannot move a Task to a subsystem that is not theirs (it disappeared on save)", async () => {
    const mine = asPl(), x = wbsData.find(t => t.system === mine && t.isLeaf), other = subsystemsMeta.find(m => m.name !== mine).name, n = wbsData.length;
    changeTaskSystem(at(x), other); addNewRow(); const r = [x.system === mine, wbsData.length === n]; await save();
    const stored = LocalBackend._read(pid).wbsData.some(t => t._uid === x._uid);
    if (!r[0] || !r[1] || !stored) return [r, stored];
  });
  await W("+ Task puts in no made-up requirement; an owner with the same name as another member is kept as the member ID", () => {
    const n = new Set(wbsData.map(t => t._uid)); addNewRow(); const x = wbsData.find(t => !n.has(t._uid));
    const a = Object.assign({}, cp(projectUsers.find(u => (ProjectContext.member(u) || {}).role === "MEMBER")), { empNo: "zz_same" }); projectUsers.push(a);
    try {
      const t = sample(() => true), v = (WbsOwner.options().find(o => o.join().includes("zz_same")) || [])[0]; WbsOwner.set(at(t), v || ""); if (!x || x.reqId || !v || t.owner !== "zz_same") return [x && x.reqId, v, t.owner];
    } finally { projectUsers.splice(projectUsers.indexOf(a), 1); }
  });
  await W("WBS rows of a subsystem that is not theirs are locked for a PL (table · panel · keys), own rows stay open", () => {
    const mine = asPl(), a = wbsData.find(t => t.system === mine && t.isLeaf), o = wbsData.find(t => t.system !== mine && t.isLeaf && t.level > 2 && t.pred), n = wbsData.length, lv = o.level;
    const open = r => { GShell.go("tab-wbs"); renderWbsTable(); const d = document.createElement("table"); d.innerHTML = wbsRowHtml(r, at(r), WbsVirtual.ctx); WbsDetail.open(at(r));
      const c = el => [...el.querySelectorAll("input,textarea")].filter(x => !x.disabled && !x.readOnly).length, z = [c(d), c(document.getElementById("wbsDetailPanel"))]; WbsDetail.close(); return z; };
    const x = open(a), y = open(o); deleteWbsRow(at(o)); addSiblingTask(at(o)); changeTaskLevel(at(o), -1); if (!x[0] || !x[1] || y[0] || y[1] || wbsData.length !== n || o.level !== lv) return [x, y, wbsData.length - n, o.level - lv];
  });
  await W("bulk fill changes only the Tasks shown and allowed", () => {
    const el = document.getElementById("wbsDomainFilter"), sysOf = f => { const b = new Map(wbsData.map(t => [t._uid, actual(t)])); f(); return [...new Set(wbsData.filter(t => t.isLeaf && b.get(t._uid) !== actual(t)).map(t => t.system))]; };
    GShell.go("tab-wbs"); const dom = [...el.options].map(o => o.value).filter(v => v !== "ALL").pop(); el.value = dom; projectConfig.reportDate = "2027-12-31"; rebuildAll();
    const a = sysOf(() => fillActualFromPlan(false)); el.value = "ALL"; const mine = asPl(), b = sysOf(() => fillActualFromPlan(false));
    if (!a.length || a.some(s => WBSEngine.getSubsystemDomain(s) !== dom) || b.some(s => s !== mine)) return [dom, a, mine, b];
  });
  await W("bulk fill asks first with the count and changes nothing until its [반영] button", () => {
    GShell.go("tab-wbs"); projectConfig.reportDate = "2027-12-31"; rebuildAll(); const before = wbsData.map(actual);
    fillActualFromPlan(); const box = [...document.querySelectorAll(".modal, [role=dialog]")].find(m => /실적을 계획 진척률로 올립니다/.test(m.textContent));
    const quiet = wbsData.every((t, i) => actual(t) === before[i]), n = Number((box?.textContent.match(/(\d+)건의 실적을/) || [])[1]);
    [...(box?.querySelectorAll("button") || [])].find(x => x.textContent.trim() === "반영")?.click();
    const changed = wbsData.filter((t, i) => t.isLeaf && actual(t) !== before[i]).length;   // 상위 줄은 다시 모아 계산되어 함께 바뀜
    if (!box || !quiet || !(n > 0) || changed !== n) return [!!box, quiet, n, changed];
  });
  await W("progress lowered below 100% clears the actual end date", () => {
    const t = sample(x => x.aProg === 100 && x.aEnd); UiH.set("wbsData", at(t), "aProg", 60, "rebuildAll"); if (t.aEnd || !t.aStart) return actual(t);
  });
  await W("sheet editor: unreadable date · number keeps the present value; only edited rows change; 100% gets its end date", () => {
    const E = WbsSheetEditor, t = sample(x => x.aProg > 0 && x.pStart), z = sample(x => x.system === t.system && x !== t && x.aProg < 100), b = new Map(wbsData.map(x => [x._uid, JSON.stringify(x)])), v = [t.pStart, t.aProg].join();
    E.open(t.system); E.setCell(t._uid, "pStart", "미정"); E.setCell(t._uid, "aProg", "abc"); E.setCell(z._uid, "aProg", "100"); E._commitApply();
    const n = byUid(t._uid), y = byUid(z._uid), ch = wbsData.filter(x => x.isLeaf && x !== y && JSON.stringify(x) !== b.get(x._uid)).map(x => x.id);
    if ([n.pStart, n.aProg].join() !== v || !y.aEnd || !y.aStart || ch.length) return [n.pStart, n.aProg, actual(y), ch.slice(0, 5)];
  });
  await W("sheet editor: a Task moved to another subsystem goes to its end and keeps that subsystem's structure", () => {
    const E = WbsSheetEditor, x = sample(() => true), to = wbsData.find(t => t.level === 1 && t.system !== x.system), n = wbsData.filter(t => t.system === to.system).map(t => t.id + t.name).join(), u = x._uid;
    E.open("ALL"); E.setCell(u, "system", to.system); const need = E.needsTidy(); E.tidy(); E._commitApply();
    const l = wbsData.filter(t => t.system === to.system), last = l.pop();
    if (!need || last._uid !== u || last.level !== 2 || l.map(t => t.id + t.name).join() !== n) return [need, last.id, last.level, l[0].id];
  });
  await W("WBS from a template is linked to the standard phases at once", () => {
    const s = wbsData.find(t => t.level === 1 && (subsystemsMeta.find(m => m.name === t.system) || {}).type !== "REQ").system;
    WbsTemplate.open(s); document.querySelector('input[name="tplMode"][value="replace"]').checked = true; WbsTemplate.renderPreview(); WbsTemplate.apply(); closeConfirmDialog(true);
    const st = WBSEngine.phaseMapState(s, wbsData); if (!st.ok) return [s, st.rows.map(r => r.phaseKey)];
  });
  await W("Excel upload: a Task raised to 100% gets its actual end date (same rule as the table), others stay", async () => {
    const t = sample(x => x.aProg > 0 && x.aProg < 100), p = t.aProg; t.aProg = 100; const sh = ExcelSync.sheetRows("wbs", wbsData), rows = (sh.rows || sh).map(r => (r.cells || r).slice()); t.aProg = p;
    const b = wbsData.filter(x => x !== t && x.isLeaf).map(actual).join("|"); await ExcelSync.importMasterWorkbook(null, { sheets: [{ name: "1_WBS", rows }] });
    const n = byUid(t._uid), a = wbsData.filter(x => x !== n && x.isLeaf).map(actual).join("|"); if (n.aProg !== 100 || !n.aEnd || a !== b) return [actual(n), a === b];
  });
  await W("a user who gets only their own subsystem keeps links to other subsystems", () => {
    const own = sample(t => t.system !== wbsData[0].system), oth = wbsData.find(t => t.isLeaf && !ServerRules.rowVisible("wbsData", t, { empNo: "zz", role: "LEAD", subsystem: own.system })), d = dependencyData[0];
    own.pred = oth.id + "SS+3"; own.predUids = [oth._uid]; d.system = own.system; d.tasks = `${own.id}, ${oth.id}`; d.taskUids = [own._uid, oth._uid]; rebuildAll(); const b = [own.pred, d.tasks].join(" / ");
    const user = { empNo: "zz", name: "zz", role: "LEAD", subsystem: own.system }, see = () => { const [rows] = ServerRules.scopeView("wbsData", wbsData, {}, user, {}, dependencyData); WbsRef.rows = rows.filter(r => r._ref); DataRegistry.set("wbsData", rows.filter(r => !r._ref)); rebuildAll(); const o = byUid(own._uid); return [o.pred, dependencyData[0].tasks].join(" / "); };
    const all = wbsData.slice(), a = see(); if (a !== b) return [b, a];
    WbsRef.rows = []; DataRegistry.set("wbsData", all); const k = at(oth); wbsData.splice(k, 0, { id: "", level: oth.level, system: oth.system, name: "끼운 줄", aProg: 0 }); byUid(own._uid).pred = b.split(" / ")[0];   // 다른 PL 이 줄을 끼워 번호가 밀린 뒤 (저장된 글자는 예전 번호)
    WBSEngine.sortAndAutoNumber(wbsData); byUid(own._uid).pred = b.split(" / ")[0]; dependencyData[0].tasks = b.split(" / ")[1]; const now = `${byUid(oth._uid).id}SS+3 / ${own.id}, ${byUid(oth._uid).id}`, c = see();
    if (c !== now) return [now, c];
  });
  await W("inserting a row does not mark the untouched Tasks after it as 「actuals entered」", async () => {
    await save(); const l = () => LocalBackend._read(pid).wbsData, b = new Map(l().map(t => [t._uid, [t.aAt, t.aBy, t._updBy].join()])), x = sample(t => t.aProg > 0); AuthManager.currentUser = Object.assign({}, AuthManager.currentUser, { name: "다른 사람" });
    addSiblingTask(at(x)); await save(); const bad = l().filter(t => t.isLeaf && b.has(t._uid) && b.get(t._uid) !== [t.aAt, t.aBy, t._updBy].join()).map(t => t.id); if (bad.length) return bad;
  });

  // Gantt · 기준선
  const gantt = o => { const set = Object.assign({ ganttScaleFilter: "AUTO", ganttRangeFilter: "ALL", ganttDomainFilter: "ALL", ganttSubsystemFilter: "ALL", ganttMaxLevelFilter: "5" }, o); Object.keys(set).forEach(k => { document.getElementById(k).value = set[k]; }); renderGantt(); };
  const gRow = t => { const b = document.querySelector(`#ganttTreeList [data-gid="${CSS.escape(t.id)}"]`); return document.querySelectorAll("#ganttRowsContainer .gantt-row")[[...document.querySelectorAll("#ganttTreeList .gantt-row")].indexOf(b.closest(".gantt-row"))]; };
  const gCols = () => { const x0 = document.getElementById("ganttHeaderDays").getBoundingClientRect().left; return [...document.querySelectorAll("#ganttHeaderDays .gantt-day-col")].map(c => { const r = c.getBoundingClientRect(), m = c.title.match(/\d{4}-\d\d-\d\d/g); return { title: c.title, a: m[0], b: m[1] || m[0], x: r.left - x0, w: r.width }; }); };
  const px = (el, k) => parseFloat(el.style[k]);
  GShell.go("tab-gantt"); await wait(200);
  await W("the baseline is confirmed with the button: reason window, then every Task has a baseline", async () => {
    Baseline.clear(wbsData, projectConfig); rebuildAll(); await BaselineUI.confirm(); await wait(100); const m = document.getElementById("promptDialogModal"), shown = m && m.style.display; closePromptDialog(true); await wait(200);
    if (shown !== "flex" || Baseline.list(projectConfig).length !== 1) return [shown, Baseline.list(projectConfig).length];
  });
  await W("asking windows: the button says what it does and its colour follows (delete red, restore warn, apply normal), the next question does not keep the old one", async () => {
    const ok = document.getElementById("confirmDialogOkBtn"), out = [];
    const see = () => { out.push(ok.textContent + ":" + ok.dataset.btn); closeConfirmDialog(false); };
    const dom = cp(projectConfig.domains), rounds = projectConfig.maxDeliverableRounds;
    projectConfig.domains = ["가", "나"]; const doms = subsystemsMeta.map(m => m.domain); subsystemsMeta.forEach(m => { m.domain = "가"; }); document.getElementById("confirmDialogModal").style.display = "none"; deleteDomain(0); const held = document.getElementById("confirmDialogModal").style.display !== "flex" && projectConfig.domains.length === 2; deleteDomain(1); subsystemsMeta.forEach((m, i) => { m.domain = doms[i]; }); see();
    resetStandardDeliverablesMeta(); see();
    applyBulkUserLanguage(); see();
    projectConfig.domains = dom; projectConfig.maxDeliverableRounds = rounds;
    openPromptDialog("t", "", () => {}, { ok: "반려", multiline: true });
    const p = [document.getElementById("promptDialogOkBtn").textContent, document.getElementById("promptDialogHint").textContent]; closePromptDialog(false);
    if (out.join() !== "삭제:danger,기본값으로:warn,적용:save" || !held || p[0] !== "반려" || !p[1].startsWith("Ctrl+Enter 반려")) return { out, held, p };
  });
  await W("standard buttons: one kind (data-btn) decides the colour in every theme, a locked row locks its delete button", async () => {
    const COL = Object.keys(ButtonStandard.COLORS), theme = document.body.getAttribute("data-theme"), bad = [];
    for (const tab of ["tab-wbs", "tab-voc", "tab-meeting", "tab-master"]) { GShell.go(tab); await wait(120); }
    document.querySelectorAll(".btn[data-btn]").forEach(b => { if (COL.some(c => b.classList.contains(c))) bad.push(b.className); });
    const box = document.createElement("div"); box.innerHTML = ButtonStandard.del("x", "[]") + '<i style="color:var(--bad)"></i>'; document.body.appendChild(box);
    for (const t of ["light", "dark", "pop"]) {
      document.body.setAttribute("data-theme", t); const b = getComputedStyle(box.firstChild), i = getComputedStyle(box.lastChild);
      if (b.color !== i.color || b.backgroundColor !== "rgba(0, 0, 0, 0)" || b.backgroundImage !== "none") bad.push([t, b.color, b.backgroundColor]);
    }
    document.body.setAttribute("data-theme", theme); box.innerHTML = RowLock.html("voc", ButtonStandard.del("x", "[]"), false);
    if (!box.firstChild.disabled) bad.push("delete is not locked");
    box.remove(); GShell.go("tab-gantt"); await wait(150);
    if (bad.length) return bad.slice(0, 5);
  });
  await W("WBS Excel has no baseline columns; an older file that still has them reads as before", () => {
    const heads = ExcelSync.outCols("wbs").map(c => c.header || c.label || c.name), old = ExcelSync.IGNORED_HEADERS;
    if (heads.some(h => /Baseline/.test(String(h))) || !old.has("Baseline 시작일") || !old.has("Baseline 종료일")) return heads;
  });
  await W("splitting Tasks after the baseline keeps the baseline plan · actual % and the slipped days", () => {
    Baseline.clear(wbsData, projectConfig); Baseline.confirm(wbsData, projectConfig, "a", "b", projectConfig.reportDate); rebuildAll();
    const m = () => { const r = Baseline.summary(wbsData, projectConfig); return [r.plan, r.actual, r.shifted, r.added].join(); }, b = m(), first = sample(t => t.aProg > 0), d = [first.bStart, first.bEnd].join();
    for (let k = 0; k < 12; k++) addChildTask(at(sample(t => t.bHist && t.aProg > 0)));
    if (m() !== b || [first.bStart, first.bEnd].join() !== d) return [b, m(), d, first.bEnd];
    const c = wbsData[at(first) + 1]; c.pEnd = DayUtil.addDays(c.pEnd, 7); rebuildAll(); const r = Baseline.summary(wbsData, projectConfig); if (r.shifted !== 1) return r;
  });
  await W("Excel upload with a row put in between: Tasks whose number moved keep their own key and baseline", async () => {
    Baseline.clear(wbsData, projectConfig); Baseline.confirm(wbsData, projectConfig, "a", "b", projectConfig.reportDate); rebuildAll();
    const t = sample(x => x.bHist), i = at(t), own = new Map(wbsData.filter(x => x.isLeaf).map(x => [x._uid, JSON.stringify(x.bHist || 0)]));
    const file = cp(wbsData); file.splice(i, 0, Object.assign(cp(t), { name: "엑셀에서 끼운 줄", _uid: "x" }));
    const pre = t.id.slice(0, t.id.lastIndexOf(".") + 1); let n = 0; file.forEach(x => { if (x.level === t.level && x.id.startsWith(pre)) x.id = pre + (++n); });
    const sh = ExcelSync.sheetRows("wbs", file); await ExcelSync.importMasterWorkbook(null, { sheets: [{ name: "1_WBS", rows: (sh.rows || sh).map(r => (r.cells || r).slice()) }] });
    const bad = wbsData.filter(x => x.isLeaf && (x.name === "엑셀에서 끼운 줄" ? x.bHist : own.get(x._uid) !== JSON.stringify(x.bHist || 0))).map(x => [x.id, x.name, x._uid]); if (bad.length || wbsData.length !== file.length) return bad;
  });
  await W("Gantt: the baseline picked on the screen changes only the Gantt; actual dates are drawn only when turned on, to the status date while in progress", () => {
    const cfgWas = cp(projectConfig), rep = projectConfig.reportDate; Baseline.clear(wbsData, projectConfig); Baseline.confirm(wbsData, projectConfig, "a", "b", rep);
    const t = sample(x => x.pStart && x.pEnd > x.pStart && x.bHist); t.pEnd = DayUtil.addDays(t.pEnd, 7); Baseline.confirm(wbsData, projectConfig, "a", "b", rep); rebuildAll();
    const first = t.bEnd, line = () => (gRow(t).querySelector(".gantt-bline") || {}).title, slip = () => !!gRow(t).querySelector(".gantt-bslip");
    gantt(); const a = [line(), slip()]; BaselineUI.pickGantt("last"); const b = [line(), slip()], kept = [t.bEnd, projectConfig.baselineCompare || "first"].join() === [first, "first"].join(); BaselineUI.pickGantt("first"); const c = [line(), slip()];
    t.aStart = t.pStart; t.aProg = 40; t.aEnd = ""; const act = document.getElementById("ganttActShow"), off = act.checked, aline = () => gRow(t).querySelector(".gantt-aline");
    projectConfig.reportDate = DayUtil.addDays(t.pStart, 3); gantt(); const none = !aline(); act.checked = true; gantt(); const ing = GanttRenderer.actualSpan(t, projectConfig.reportDate).join(), drawn = !!aline() && !aline().classList.contains("done");
    t.aProg = 100; t.aEnd = DayUtil.addDays(t.pStart, 5); gantt(); const zero = GanttRenderer.actualSpan(Object.assign({}, t, { aProg: 0, aEnd: "" }), projectConfig.reportDate), fin = GanttRenderer.actualSpan(t, projectConfig.reportDate).join(), end = aline().classList.contains("done"); t.aStart = ""; gantt(); const no = !aline();
    const want = [t.pStart, DayUtil.addDays(t.pStart, 3), false].join(), wantF = [t.pStart, DayUtil.addDays(t.pStart, 5), true].join();
    act.checked = false; BaselineUI._pick = null; Object.keys(projectConfig).forEach(k => delete projectConfig[k]); Object.assign(projectConfig, cfgWas); gantt();
    if (!a[1] || b[1] || a[0] === b[0] || c.join() !== a.join() || !kept || off || !none || ing !== want || !drawn || zero || fin !== wantF || !end || !no) return { a, b, c, kept, off, none, ing, want, drawn, fin, wantF, end, no };
  });
  await W("Gantt: every bar starts inside the month · quarter · week it belongs to", () => {
    const bad = []; ["QUARTER", "MONTH", "WEEK"].forEach(u => { gantt({ ganttScaleFilter: u }); const cs = gCols(); wbsData.filter(t => t.pStart && t.pEnd > t.pStart).forEach(t => { const x = px(gRow(t).querySelector(".gantt-pbar"), "left"), c = cs.find(k => t.pStart >= k.a && t.pStart <= k.b); if (x < c.x - 1 || x >= c.x + c.w) bad.push([u, t.id, t.pStart, x, c.x]); }); });
    if (bad.length) return bad.slice(0, 4);
  });
  await W("Gantt: week names are the ones the other screens use, also when a Task starts before the project", () => {
    const L = wbsData.filter(t => t.isLeaf)[0]; L.pStart = DayUtil.addDays(projectConfig.projectStartDate, -25); rebuildAll(); gantt({ ganttScaleFilter: "WEEK" }); const r = projectConfig.reportDate, c = gCols().find(k => r >= k.a && r <= k.b);
    if (!c.title.startsWith(WeekFmt.label(c.a) + ":")) return [c.title, WeekFmt.label(c.a)];
  });
  await W("Gantt: a bar is red only when the Task is delayed; a one-day Task shows its state too; a long Task named 마일스톤 stays a bar", () => {
    const L = wbsData.filter(t => t.isLeaf && t.pStart && t.pEnd > t.pStart); L[0].name = "마일스톤 관리 체계 수립"; L[1].pEnd = L[1].pStart; L[1].aProg = 0; L[1].aEnd = ""; rebuildAll(); gantt();
    const bad = wbsData.filter(t => t.pStart).filter(t => { const b = gRow(t).querySelector(".gantt-pbar, .gantt-milestone"); return !b || b.classList.contains("late") !== (WBSEngine.getTaskStatus(t, projectConfig.reportDate).code === "delayed"); }).map(t => [t.id, t.status, t.pProg, t.aProg]);
    if (bad.length || !gRow(L[0]).querySelector(".gantt-pbar") || !gRow(L[1]).querySelector(".gantt-milestone")) return bad;
  });
  await W("Gantt: in a narrowed range a bar keeps its whole length (the actual % sits at the right day), nothing is drawn for a period outside it", () => {
    const L = wbsData.filter(t => t.isLeaf), a = L[0], b = L[3]; Object.assign(a, { pStart: "2027-01-04", pEnd: "2027-07-30", aProg: 50, aEnd: "" }); Object.assign(b, { pStart: "2027-01-04", pEnd: "2027-01-20", aEnd: "2027-08-10" }); projectConfig.reportDate = "2027-12-10"; rebuildAll(); gantt({ ganttRangeFilter: "NEAR" });
    const w = 208 / 7 * 72, x = gRow(a).querySelector(".gantt-pbar"), y = gRow(b).querySelector(".gantt-pbar"); if (Math.abs(px(x, "width") - w) > 4 || px(y, "left") + px(y, "width") > 0) return [px(x, "left"), px(x, "width"), w, px(y, "left"), px(y, "width")];
  });
  await W("Gantt: milestones and the report date outside the project period are still on the chart", () => {
    projectConfig.milestones = (projectConfig.milestones || []).concat([{ name: "늦은MS", date: "2028-06-30", scope: "ALL" }, { name: "이른MS", date: "2026-06-05", scope: "ALL" }]); projectConfig.reportDate = "2028-08-10"; rebuildAll(); gantt();
    const w = px(document.getElementById("ganttHeaderDays"), "width"), ms = [...document.querySelectorAll(".gantt-pm-milestone")].filter(m => /늦은MS|이른MS/.test(m.title)).map(m => px(m, "left") + 7); if (ms.length !== 2 || ms.some(x => x < 0 || x > w) || !document.querySelector(".gantt-report-line")) return [w, ms];
  });
  await W("Gantt over 200 rows: redrawing keeps the place that was being looked at", async () => {
    const base = wbsData.filter(t => t.system === wbsData.find(x => x.level === 1 && x.system !== wbsData[0].system).system).map(cp); for (let k = 0; k < 8; k++) base.forEach(t => wbsData.push(Object.assign(cp(t), { _uid: `z${k}${t._uid}`, id: t.id.replace(/^\d+/, 20 + k) }))); rebuildAll(); gantt();
    const w = document.querySelector(".gantt-wrapper"); w.scrollTop = 4000; await wait(150); renderGantt(); await wait(150); if (!GanttRenderer._v.on || w.scrollTop !== 4000) return [GanttRenderer._v.on, w.scrollTop];
  });
  gantt();

  // 회의 · Action Item · 게시판
  const setV = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); };
  const mt0 = cp(meetingsData), MM = MeetingManager;
  const M = async (name, f) => { await T(name, f); const a = document.getElementById("syncAskModal"); if (a) a.style.display = "none"; closeConfirmDialog(false); MM.discardDraft(); ["meetingScheduleModal", "actionItemEditModal"].forEach(id => { document.getElementById(id).style.display = "none"; }); DataRegistry.set("meetingsData", cp(mt0)); await save(); };
  const sheet = mut => { const sh = SmartMergeCenter._collabSheet("meetings", "ALL"), rows = sh.rows.map(r => r.cells.slice()); mut(rows, k => rows[0].indexOf(k)); return SmartMergeCenter._collabRecordsFromSheets("meetings", [{ name: sh.name, rows }]); };
  GShell.go("tab-meeting"); await wait(200);
  await M("minutes being written are not thrown away by registering another meeting", async () => {
    const m = meetingsData[0]; MM.openMinutesForMeeting(m.id); await wait(100); MM.updateMinutesSummary("쓰던 글"); MM.openNewMeetingModal("2027-06-15"); await wait(100);
    const d = MM._draft && MM._draft.summary, shown = document.getElementById("meetingScheduleModal").style.display, ask = (document.getElementById("syncAskModal") || { style: {} }).style.display;
    if (d !== "쓰던 글" || shown === "flex" || ask !== "flex") return [d, shown, ask];
  });
  await M("[저장] while writing minutes keeps the meeting's own status and says it was saved", async () => {
    const m = meetingsData.find(x => x.status === "예정"); MM.openMinutesForMeeting(m.id); await wait(100); MM.updateMinutesSummary("미리 적은 안건"); await save({ notify: true }); await wait(100);
    const x = meetingsData.find(y => y.id === m.id); if (x.status !== "예정" || x.summary !== "미리 적은 안건") return [x.status, x.summary];
  });
  await M("finishing minutes writes only what I changed, over what others saved meanwhile", async () => {
    const id = meetingsData[0].id; MM.openMinutesForMeeting(id); await wait(100); MM.updateMinutesSummary("내 요약"); meetingsData = cp(meetingsData); const x = () => meetingsData.find(m => m.id === id); x().location = "남이 바꾼 장소"; Partition.touch();
    await MM.completeMinutes(false); if (x().summary !== "내 요약" || x().location !== "남이 바꾼 장소") return [x().summary, x().location];
  });
  await M("the workbook of meetings goes back in unchanged; edited dates and times stay dates and times; a cleared cell is cleared", async () => {
    const sh = SmartMergeCenter._collabSheet("meetings", "ALL"), back = SmartMergeCenter._collabRecordsFromSheets("meetings", await ExcelSync._parseUploadedFile(new File([ExcelSync._buildXlsxBlob([sh])], "m.xlsx")));
    const d = DataCheck.diff(meetingsData, back); if (d.add || d.change || d.del) return [d, back[0].date];
    const r = sheet((rows, c) => { rows[1][c("회의일자")] = "46542"; rows[1][c("시작")] = "0.4166666666666667"; rows[1][c("장소")] = ""; rows[2][c("회의일자")] = "2027/6/3"; });
    if ([r[0].date, r[0].startTime, r[0].location, r[1].date].join() !== "2027-06-04,10:00,,2027-06-03") return [r[0].date, r[0].startTime, r[0].location, r[1].date];
  });
  await M("two people's meetings with the same number are both kept (file merge · new numbers)", async () => {
    const mk = (u, t) => Object.assign(cp(mt0[0]), { id: "MTG-20270610-01", _uid: u, title: t, date: "2027-06-10" }); meetingsData.push(mk("uA", "A 회의"));
    SmartMergeCenter._upsertCollab("meetings", [mk("uB", "B 회의")], "ALL"); await save(); await SyncManager.refresh(null, { skipConfirm: true, silent: true });
    const t = meetingsData.filter(m => m.date === "2027-06-10").map(m => m.title).sort().join(), n = [MM.nextMeetingId("2027-06-20"), MM.nextMeetingId("2027-06-20")]; if (t !== "A 회의,B 회의" || n[0] === n[1]) return [t, n];
  });
  await M("notices and posts made one after another never share a number", async () => {
    const now = Date.now, ids = new Set(); Date.now = () => 1800000001234;
    try { for (let k = 0; k < 2000; k++) { ids.add(RowMerge.newId("NOT")); } } finally { Date.now = now; }
    if (ids.size !== 2000 || /slice\(-4\)/.test(Object.values(NoticeCommManager).join(""))) return ids.size;
  });
  await M("two action items with the same number: only the chosen one is changed or deleted", async () => {
    const mk = t => ({ id: "ACT-DUP", title: t, status: "진행", owner: "", dueDate: "2027-06-10" }), [a, b] = meetingsData; a.actionItems.push(mk("A의 일")); b.actionItems.push(mk("B의 일"));
    MM.openMinutesForMeeting(a.id); await wait(150); const sel = [...document.querySelectorAll("#minutesEditorContainer tr")].find(t => t.innerText.includes("A의 일")).querySelector("select"); sel.value = "완료"; sel.dispatchEvent(new Event("change", { bubbles: true })); await wait(300);
    const st = () => meetingsData.slice(0, 2).map(m => (m.actionItems.find(x => x.id === "ACT-DUP") || {}).status).join(); if (st() !== "완료,진행") return st();
    [...document.querySelectorAll("#minutesEditorContainer tr")].find(t => t.innerText.includes("A의 일")).querySelector('[data-click="MeetingManager.deleteActionItemDirect"]').click(); await wait(100); closeConfirmDialog(true); await wait(300); if (st() !== ",진행") return st();
  });
  await M("opening a meeting outside the minutes filter opens that meeting", async () => {
    MM.switchSubTab("minutes"); setV("minutesFilterSubsystem", "MES"); await wait(100); const m = meetingsData.find(x => x.system === "QMS"); MM.openMinutesForMeeting(m.id); await wait(150);
    if (MM.currentMeetingId !== m.id || !document.getElementById("minutesEditorContainer").innerText.includes(m.title)) return [MM.currentMeetingId, m.id];
  });
  await M("deleted action items are not counted; cancelled meetings and blank decisions are not reported", () => {
    const n = () => CheckList.collect().actions.length, k = n(), a = meetingsData.flatMap(m => m.actionItems || []).find(x => !Metrics.isDone(x)); a.status = "삭제"; if (n() !== k - 1) return [k, n()];
    const m = meetingsData.find(x => x.date === "2027-06-04"), w = () => MM.getWeeklyMeetings("2027-06-04", "2027-06-04"); m.agendas = [{ title: "안건", decision: "" }]; m.summary = "";
    const dec = WeeklyExport._meetings("2027-06-04", "2027-06-04").map(x => x.decisions).join(); m.status = "취소"; if (/합의/.test(dec) || w().includes(m)) return [dec, w().length];
  });
  await M("the month of the meeting list and the calendar move together; a list on all months stays", async () => {
    MM.switchSubTab("schedule"); MM.calendarYear = 2027; MM.calendarMonth = 6; ListKit.pick("meeting", "date", "ALL"); MM.render(); const f = () => ListKit.fv("meeting", "date");
    MM.changeMonth(1); const all = f(); ListKit.pick("meeting", "date", "2027-06"); MM.onFilterChanged(); const cal = MM.calYm(); MM.changeMonth(1); const next = f(); MM.setMonth(12); const dec = f(); ListKit.pick("meeting", "date", "ALL"); MM.render();
    if ([all, cal, next, dec].join() !== "ALL,2027-06,2027-07,2027-12") return [all, cal, next, dec];
  });
  await M("an end time before the start time is refused; a new meeting has no made-up text; one day's meetings are in time order", async () => {
    const reg = async (t, s, e) => { MM.openNewMeetingModal("2027-06-16"); setV("modalMtgTitle", t); setV("modalMtgStartTime", s); setV("modalMtgEndTime", e); MM.saveMeetingModal(); await wait(200); return meetingsData.find(m => m.title === t); };
    if (await reg("거꾸로", "15:00", "11:00")) return "saved"; document.getElementById("meetingScheduleModal").style.display = "none";
    const a = await reg("오후", "14:00", "15:00"), b = await reg("오전", "08:00", "09:00"); if (!a || !b || JSON.stringify(a.agendas).includes("기록")) return [!!a, !!b, a && a.agendas];
    MM.switchSubTab("schedule"); MM.calendarYear = 2027; MM.calendarMonth = 5; MM.render(); await wait(100); const x = document.getElementById("tab-meeting").innerHTML; if (x.indexOf("(08:00~") > x.indexOf("(14:00~")) return "order";
  });

  // 목록이 짧아졌을 때의 스크롤 자리 (보이는 줄만 그리는 표)
  await W("a long table scrolled down, then filtered to fewer rows, never shows a blank table", async () => {
    GShell.go("tab-wbs"); const sys = wbsData.find(x => x.level === 1 && x.system !== wbsData[0].system).system, base = wbsData.filter(t => t.system === sys).map(cp);
    for (let k = 0; k < 20; k++) base.forEach(t => wbsData.push(Object.assign(cp(t), { _uid: GridPaste.makeUid(), id: (10 + k) + t.id.slice(t.id.split(".")[0].length), system: "S" + k }))); rebuildAll();
     ["wbsDomainFilter", "wbsSubsystemFilter", "wbsStatusFilter", "wbsPhaseFilter"].forEach(id => { if (document.getElementById(id)) setV(id, "ALL"); }); setV("wbsMaxLevelFilter", "5"); await wait(150); if (WbsVirtual.items.length < 800) return ["not long", WbsVirtual.items.length];
    const box = document.getElementById("wbsTableBody").closest(".table-container"), vis = () => { const r = box.getBoundingClientRect(), h = document.querySelector("#wbsTable thead").getBoundingClientRect().bottom; return [...document.querySelectorAll("#wbsTableBody tr[data-wbs-id]")].filter(t => { const q = t.getBoundingClientRect(); return q.bottom > h && q.top < r.bottom; }).length; };
    const out = []; for (const [id, v] of [["wbsMaxLevelFilter", "2"], ["wbsStatusFilter", document.querySelector("#wbsStatusFilter").options[2].value]]) { box.scrollTop = 9000; await wait(120); setV(id, v); await wait(150); out.push(vis()); }
    setV("wbsStatusFilter", "ALL"); setV("wbsMaxLevelFilter", "5"); if (out.some(n => !n)) return out;
  });

  // PPT · Word · 엑셀 · 메일 (보고서끼리 · 화면과 같은 숫자, 글이 빠지거나 파일이 깨지지 않게)
  const RW = ReportTabs.deckWeek ? ReportTabs.deckWeek() : ExecDeck.week(), deckText = d => d.slides.map(sl => [sl.name, sl.els.flatMap(e => (e.paras || []).concat((e.rows || []).flatMap(r => (r.cells || []).flatMap(c => c.paras || []))).map(q => q.text))]);
  await T("the control characters Office refuses are taken out of every file", () => {
    const x = ExcelSync.escapeXml("가\u000b나\u0001다\ud83d라😀<"); if (x !== "가\n나다라😀&lt;" || PptxTemplate.xmlEsc("\u0001가") !== "가") return x;
  });
  await T("a reset project starts with the same settings as a first install (ID rules, SDLC types)", () => {
    const first = ProjectDefaults.config(), reset = ProjectData.blankConfig({ projectName: "p" }), was = projectConfig, codes = c => c.customSdlcTypes.map(t => t.code).join();
    let ids; try { projectConfig = reset; ids = IdRules.KINDS.map(d => [IdRules.conf(d.k).prefix, d.def]).filter(x => x[0] !== x[1]); } finally { projectConfig = was; }
    if (ids.length || codes(first) !== codes(reset) || reset.projectName !== "p" || first.customSdlcTypes === ProjectDefaults.config().customSdlcTypes) return { ids, first: codes(first), reset: codes(reset) };
  });
  await T("minutes in Word keep the line breaks people typed", () => {
    const o = ExcelSync._createZipBlob; let xml = ""; ExcelSync._createZipBlob = fs => { xml = fs.find(x => x.name === "word/document.xml").content; return new Blob([]); };
    try { DocxBuilder.buildMeetingMinutesDocx({ title: "t", agendas: [{ title: "a", discussion: "첫 줄\n둘째 줄" }] }, "p"); } finally { ExcelSync._createZipBlob = o; }
    if (!/첫 줄<\/w:t><w:br\/><w:t[^>]*>둘째 줄/.test(xml)) return "joined";
  });
  await W("delayed Task · patch counts are the same in the view, Excel, PPT and mail", async () => {
    weeklyReportsData = weeklyReportsData.filter(r => r.weekNo !== RW); const c = ExecDeck.collect(RW), late = wbsData.filter(t => t.isLeaf && WBSEngine.getTaskStatus(t, projectConfig.reportDate).code === "delayed").length;
    const xl = WeeklyExport.model(WeeklyReportManager.buildWeekIntegrated(RW)).sections[0].info.find(x => x[0] === "지연 Task")[1], pw = PatchList.forWeek(c.wObj.startDate, c.wObj.endDate), mail = MailReport._collect(RW);
    GShell.go("tab-weekly-report"); WeeklyView.render(RW); await wait(200); const v = WeeklyView._patchRows(WeeklyView._col.payload);
    if (!late || xl !== late + "건" || !pw.current.length || v.cur.length !== pw.current.length || v.next.length !== pw.planned.length || mail.totalPlan !== parseFloat(c.m.totalPlan) || mail.totalRate !== parseFloat(c.m.achieveRate)) return [late, xl, pw.current.length, v.cur.length, pw.planned.length, v.next.length, mail.totalPlan, c.m.totalPlan];
  });
  await W("the PM's plan for next week is in the mail when next-week plans are included", async () => {
    const o = MailReport._collect; MailReport._collect = w => Object.assign(o.call(MailReport, w), { overallNext: "다음 주\n인수 시험 준비" });
    try {
      const on = MailReport.generate({ weekNum: RW }).body, off = MailReport.generate({ weekNum: RW, includeNext: false }).body;
      if (!on.includes("PM 차주 계획 : 다음 주 / 인수 시험 준비") || off.includes("인수 시험 준비")) return [on.slice(0, 300), off.slice(0, 300)];
    } finally { MailReport._collect = o; }
  });
  await W("a completed week keeps its own defects, patches and VOC lines after later changes", async () => {
    const WM = WeeklyReportManager; weeklyReportsData = weeklyReportsData.filter(r => r.weekNo !== RW); await save();
    const v = Metrics.vocOpen(vocData).find(x => x.system === "MES"); v.action = "조치 내용 글"; const def = defectData.find(x => x.system === "MES" && !Metrics.defectDone(x)), pat = patchData[0], was = [def.title, pat.title]; await save();
    WM.init(); for (const [a, b] of [["SYS", "MES"], ["ALL", ""]]) { WM.openReport(RW, a, b); await TestKit.completeReport(); } await wait(1200);
    def.title = "뒤에 고친 결함"; pat.title = "뒤에 고친 패치"; await save();
    const c = ExecDeck.collect(RW), page = deckText(ExecDeck.build(RW)).find(x => x[0].startsWith("[MES]")), xv = WeeklyExport.data(c.integ).vocs.find(x => x.id === v.id);
    const got = [c.data.defects.find(x => x.id === def.id).title, c.data.patches.find(x => x.id === pat.id).title];
    if (got.join() !== was.join() || !page || !page[1].some(t => t.startsWith("[VOC 현황]")) || xv.action !== "조치 내용 글") return [got, was, page && page[1].slice(0, 6), xv];
  });
  await W("a cell longer than a page is split over pages instead of never ending; every line of the PM summary is in the deck", async () => {
    const long = Array.from({ length: 90 }, (_, i) => `${i + 1}번째 줄 내용`).join("\n"), rows = ExecDeck._splitTall([["MES", long, "현안"]], [1, 4, 1], 8.5, 5);
    if (rows.length < 2 || rows.some(r => ExecDeck.cellNeed(ExecDeck._cellLines(r[1].text).map(text => ({ text, size: 8.5 })), 4, { pad: 0.04 }) > 5)) return rows.length;
    const WM = WeeklyReportManager; WM.init(); WM.openReport(RW, "ALL", ""); document.getElementById("wrIssuesNotes").value = long; WM.currentWeekReport.issuesNotes = long; await TestKit.completeReport();
    const all = deckText(ExecDeck.build(RW)).flatMap(x => x[1]).join("\n"); const miss = [1, 45, 90].filter(n => !all.includes(`${n}번째 줄 내용`)); if (miss.length) return miss;
  });
  await W("milestone report: rows that do not fit in a list are counted in 「외 N건」, coming milestones are shown before past ones, and no slide is made for one leftover line", () => {
    const sys = subsystemsMeta[1].name || subsystemsMeta[1].code, ref = projectConfig.reportDate; let n = 0;
    wbsData.filter(t => t.isLeaf && t.system === sys).forEach(t => { if (n++ < 9) Object.assign(t, { pEnd: DayUtil.addDays(ref, -9), aProg: 30, aEnd: "" }); });
    projectConfig.milestones = Array.from({ length: 12 }, (_, i) => ({ name: `관문 ${i + 1}`, date: DayUtil.addDays(ref, (i - 5) * 30 + 1), scope: "ALL" }));
    for (let i = 0; i < 5; i++) subsystemsMeta.push({ name: `추가${i}`, code: `추가${i}`, domain: "이름이 아주 긴 업무 영역 이름", weight: 0 });
    const d = MilestoneDeck.build("midterm"), c = MilestoneDeck.collect(), of = k => deckText(d).filter(x => x[0].startsWith(k)).flatMap(x => x[1]).join("\n");
    const past = c.milestones.filter(m => m.date < ref).length, bad = [
      [`외 ${c.allDelayed.length - 6}건`, of("지연")], [`외 지난 마일스톤 ${Math.min(past, 5)}건`, of("향후일정")], ["관문 12", of("향후일정")], [`외 ${c.subStats.length - 6}개 서브시스템`, of("종합 대시보드")], [`외 ${c.subStats.length - 5}개 서브시스템`, of("마스터 로드맵")]
    ].filter(([w, t]) => !t.includes(w)).map(x => x[0]);
    const thin = d.slides.filter(s => /계속/.test(s.name) && s.els.filter(e => e.t === "table").every(e => e.rows.length < 3)).map(s => s.name), lay = TestKit.layoutIssues(d);
    if (bad.length || thin.length || lay.length) return { bad, thin, lay };
  });
  await W("names a person typed (Task, project, meeting, member ...) stay as typed on English screens", async () => {
    // every typed value gets a dictionary entry of its own: wherever it shows up, that place translates data
    const w = ms => new Promise(r => setTimeout(r, ms)), D = I18N_EN.exact, had = Object.assign({}, D), bad = new Set(), lang = I18N.lang;
    OwnText._at = 0; OwnText.all().forEach(v => { if (v.length < 120 && !(v in had)) D[v] = "TYPED<" + v + ">"; });   // a word the program also uses (test stage ...) is translated where the program shows it
    I18N._bareMap = null; I18N.setLanguage("en", true);
    try {
      for (const pane of document.querySelectorAll(".tab-pane")) {
        const t = pane.id; if (!AuthManager.canAccessTab(AuthManager.getCurrentRole(), t)) continue;
        GShell.go(t); await w(120);
        const tw = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT); let n;
        while ((n = tw.nextNode())) if (n.nodeValue.includes("TYPED<")) bad.add(t + ": " + n.nodeValue.trim().slice(0, 60));
        pane.querySelectorAll("[title*='TYPED<']").forEach(e => bad.add(t + " title: " + e.title.slice(0, 60)));
      }
    } finally { Object.keys(D).forEach(k => { if (!(k in had)) delete D[k]; else D[k] = had[k]; }); I18N._bareMap = null; I18N.setLanguage(lang, true); }
    if (bad.size) return [...bad].slice(0, 8);
  });
  await W("the progress rules are open in the project settings; only rarely changed cards start folded", async () => {
    GShell.go("tab-master"); SecFold._state = {}; SecFold.refreshMasterBriefs();
    const shut = [...document.querySelectorAll("#tab-master .wr-sec-card.is-collapsed")].map(c => c.dataset.foldKey).sort().join();
    const inFold = ["cfgWbsWeightMode", "cfgRateOk", "cfgDelayGap"].filter(id => document.getElementById(id).closest("details"));
    if (shut !== "ms:domain,ms:holiday,ms:idrule,ms:weekfmt" || inFold.length) return [shut, inFold];
  });
  await W("the project count in the settings heading is the number of projects in the list below it", async () => {
    GShell.go("tab-master"); await ProjectManager.renderPanels(); SecFold.refreshMasterBriefs();
    const rows = document.querySelectorAll(".pm-list-body tr, #pmListBody tr").length, txt = document.getElementById("msBrief_proj").textContent;
    if (!new RegExp(`(총 |· )${rows}(개| in total)`).test(txt)) return [rows, txt];
  });
  await W("the slide of a list screen fits the page and has the numbers of the screen", async () => {
    const m = ReportExporter._collectMetrics(), bad = [];
    Object.keys(SimpleEnhancements.SLIDE_TABLES).forEach(k => { const d = ExecDeck.buildTable(RW, SimpleEnhancements.SLIDE_TABLES[k]()); if (d.slides.some(sl => sl.els.some(e => e.cols && e.x + e.cols.reduce((a, b) => a + (b.w || b), 0) > ExecDeck.W + 0.01))) bad.push(k); });
    const sum = SimpleEnhancements.SLIDE_TABLES.dashboard().sum; if (bad.length || !sum.includes(`실적 진척 ${m.totalActual}%`)) return [bad, sum];
  });
  await W("auto collection adds to the issues a person wrote and replaces only its own old lines", async () => {
    const WM = WeeklyReportManager; WM.init(); WM.openReport(RW, "ALL", ""); WM.render && WM.render(); const el = document.getElementById("wrIssuesNotes"); el.value = "사람이 쓴 현안"; SimpleEnhancements.autoCollectForWeekly(); SimpleEnhancements.autoCollectForWeekly();
    const l = el.value.split("\n"); if (l[0] !== "사람이 쓴 현안" || l.filter(x => x.startsWith("[WBS 지연")).length !== 1) return l;
  });
  await W("a patch made from a VOC in Excel follows when the VOC number changes", async () => {
    const v = vocData.find(x => x && !Metrics.isDel(x)), p = patchData[0]; p.sourceType = "VOC"; p.sourceId = v.id; delete p.sourceUid; rebuildAll(); v.id = "VOC-NEW-77"; rebuildAll();
    if (p.sourceId !== "VOC-NEW-77") return [p.sourceId, p.sourceUid];
  });
  await W("the staffing slide is only for people who may see staffing", async () => {
    const base = AuthManager.currentUser, n = role => { AuthManager.currentUser = Object.assign({}, base, { role, subsystem: "MES" }); return ExecDeck.sectionAllowed("staffing"); };
    try { const r = [n("PM"), n("SUB_LEAD"), n("MEMBER")]; if (r.join() !== "true,false,false") return r; } finally { AuthManager.currentUser = base; }
  });

  await W("a lowest Task pasted with blank plan dates stays blank, also on a row that had sub-tasks before", async () => {
    const E = WbsSheetEditor, sys = sample(() => true).system, l2 = wbsData.find(t => t.system === sys && t.level === 2);
    const old = wbsData.slice(wbsData.indexOf(l2)).find((t, i, a) => t.level === 3 && !t.isLeaf && a[i + 1].level === 4 && t.pStart), dates = () => wbsData.filter(t => t.isLeaf && /^빈일정/.test(t.name)).map(t => [t.name, t.pStart, t.pEnd].join()).filter(x => /\d{4}-/.test(x));
    E.open(sys);
    const at = E._rows.findIndex(r => r._uid === old._uid), n = getSubtreeEndIndex(wbsData.indexOf(old)) - wbsData.indexOf(old);
    E.applyPaste(at, 0, Array.from({ length: n }, (_, i) => E.COLS.map(c => (c.key === "level" ? "3" : c.key === "name" ? "빈일정" + i : ""))));
    if (E.needsTidy()) E.tidy();
    E.apply(); closeConfirmDialog(true); WbsPhaseMap.close();
    if (wbsData.filter(t => /^빈일정/.test(t.name)).length !== n || dates().length) return [n, dates()];
  });
  // 붙인 값과 지금 값이 다를 때 고르기 (WbsKeep)
  await W("a pasted row that differs: keep holds the current actuals · score · links · baseline, overwrite takes the pasted ones, a cell typed after that always counts", async () => {
    const E = WbsSheetEditor, bad = [], keepBl = cp(projectConfig.baselines || null);
    if (!Baseline.current(projectConfig)) Baseline.confirm(wbsData, projectConfig, "t", "t", "2027-06-01");
    const t = sample(x => x.aProg === 100 && x.aStart && x.aEnd && x.owner && x.output && x.bHist), u = t._uid; t.weightScore = 3; rebuildAll();
    const F = ["aProg", "aStart", "aEnd", "weightScore", "owner", "output"], was = F.map(f => byUid(u)[f]).join(), saved = cp(wbsData);
    const paste = (how, typed) => {
      wbsData.splice(0, wbsData.length, ...cp(saved)); rebuildAll(); E.open(t.system);
      const i = E._rows.findIndex(r => r._uid === u);
      E.applyPaste(i, 0, [E.COLS.map(c => (c.key === "level" ? "4" : c.key === "name" ? "다른 Task" : ""))]);
      if (typed) E.setCell(u, "aProg", "40");
      if (E.needsTidy()) E.tidy();
      E.apply(); const kinds = Object.keys(WbsKeep.choice).sort().join(), shown = !document.getElementById("confirmDialogExtra").hidden;
      kinds.split(",").forEach(k => WbsKeep.set(k, how)); closeConfirmDialog(true); WbsPhaseMap.close();
      const n = byUid(u); return { v: F.map(f => n[f]).join(), p: n.pStart + n.pEnd, a: n.aProg, base: !!n.bHist, kinds, shown };
    };
    const k = paste("keep"), o = paste("over"), y = paste("keep", true);
    if (k.kinds !== "actual,base,link,score" || !k.shown || k.v !== was || !k.base || k.p) bad.push(["keep", k, was]);
    if (o.v !== "0,,,1,," || o.base || o.p) bad.push(["over", o]);
    if (y.a !== 40) bad.push(["typed", y]);
    projectConfig.baselines = keepBl || [];
    return bad.length ? bad : undefined;
  });
  await W("the downloaded WBS Excel has the columns in the sheet editor's order (also my own order); pasted back or uploaded it changes and asks nothing, and an edited score counts", async () => {
    const E = WbsSheetEditor, C = WbsSheetCols, was = C.load(), td = ExcelSync._triggerDownload, bad = [], sys = sample(() => true).system, d = sample(x => x.system === sys && x.isLeaf);
    d.weightScore = 2; rebuildAll();
    const file = async () => { let b; ExcelSync._triggerDownload = x => { b = x; }; document.getElementById("wbsSubsystemFilter").value = sys; try { await DataIO.download("wbs"); } finally { ExcelSync._triggerDownload = td; } return new File([b], "a.xlsx"); };
    try {
      for (const own of [false, true]) {
        if (own) C.store(C.clean([{ k: "name" }, { k: "", as: "비고" }, { k: "pStart" }, { k: "id" }])); else C.store(C.base());
        const f = await file(), rows = (await ExcelSync._parseUploadedFile(f))[0].rows, h = rows.findIndex(r => r.includes("Task") && r.includes("ID"));
        E.open(sys);
        const want = E.COLS.map(c => (c.skip ? "" : WbsCols.label(c.key))), got = want.map((_, i) => String(rows[h][i] ?? ""));
        if (got.join("|") !== want.join("|")) bad.push([own, "order", got]);
        const m = rows.slice(h).map(r => rows[h].map((_, i) => String(r[i] ?? ""))), before = JSON.stringify(wbsData.map(t => [t._uid, t.weightScore, t.weight, t.pStart, t.aProg, t.aStart, t.aEnd, t.owner, t.output, t.pred]));
        E.applyPaste(0, 0, m, { replace: true }); if (E.needsTidy()) E.tidy();
        WbsKeep.begin(E._rows.filter(r => r._paste).map(r => ({ prev: byUid(r._uid), paste: r._paste, leaf: r._isLeaf })));
        if (E._rows.filter(r => r._paste).length < 5 || WbsKeep.html()) bad.push([own, "asked on paste", WbsKeep.choice]);
        const at = m[0].indexOf("가중치 점수"), row = m.find(r => r[m[0].indexOf("Task")] === d.name); row[at] = "5";
        E.applyPaste(0, 0, m, { replace: true }); if (E.needsTidy()) E.tidy(); E.apply(); WbsKeep.set("score", "over"); closeConfirmDialog(true); WbsPhaseMap.close();
        if (byUid(d._uid).weightScore !== 5) bad.push([own, "score", byUid(d._uid).weightScore]);
        byUid(d._uid).weightScore = 2; rebuildAll();
        const after = JSON.stringify(wbsData.map(t => [t._uid, t.weightScore, t.weight, t.pStart, t.aProg, t.aStart, t.aEnd, t.owner, t.output, t.pred]));
        if (after !== before) bad.push([own, "changed"]);
        await DataIO.upload("wbs", f); if (WbsKeep.html() || document.getElementById("mpKeep").innerHTML) bad.push([own, "asked on upload", WbsKeep.choice]); MergeTable.close();
      }
    } finally { C.store(was); }
    return bad.length ? bad : undefined;
  });
  await W("uploading a file just downloaded: the preview counts 0 changed rows, one edited row = 1 (every list with an Excel form)", async () => {
    const td = ExcelSync._triggerDownload, bad = [], seen = [];
    document.getElementById("wbsSubsystemFilter").value = "ALL";
    try {
      for (const k of DataSets.ioKeys("work")) {
        let b = null; ExcelSync._triggerDownload = x => { b = x; };
        await SmartMergeCenter.downloadItem(k, "EXCEL", "ALL");
        if (!b) { bad.push([k, "no file"]); continue; }
        const data = DataRegistry.get(DataSets.io(k).data), row = data.find(r => r.isLeaf !== false), f = "name" in row ? "name" : "title", old = row[f];
        const text = () => (document.getElementById("mpBody").textContent.match(/추가 \d+ · 수정 \d+ · 삭제 \d+/) || [""])[0];
        await DataIO.upload(k, new File([b], "a.xlsx")); const same = text(); MergeTable.close();
        row[f] = old + " x"; await DataIO.upload(k, new File([b], "a.xlsx")); const one = text(); MergeTable.close(); row[f] = old;
        seen.push(k);
        if (same !== "추가 0 · 수정 0 · 삭제 0" || one !== "추가 0 · 수정 1 · 삭제 0") bad.push([k, same, one]);
      }
    } finally { ExcelSync._triggerDownload = td; }
    return bad.length ? bad : undefined;
  });
  await W("late requirements: the same number on the delay screen, the phase progress table and the weekly report", () => {
    const D = SimpleDashboardV2, late = ReqProgress.collect(getAllSubsystemNames()).flatMap(d => d.rows).filter(x => x.state === "late").map(x => x.req.id).sort();
    const ops = D._collectOpsData({ domain: "ALL", system: "ALL" }).reqDelayed.filter(r => !WBSEngine.isMgmtSystem(r.system)).map(r => r.id).sort(), rep = ReqProgress.reportRows().reduce((a, d) => a + d.late, 0);
    if (!late.length || late.join() !== ops.join() || rep !== late.length) return { late, ops, rep };
  });

  // WBS 엑셀 편집: 사람마다 정한 열 순서
  await W("sheet editor: with my own column order, rows pasted without a header land in the right fields; skipped columns are ignored and copied as blanks", async () => {
    const E = WbsSheetEditor, C = WbsSheetCols, sys = sample(() => true).system, was = C.load();
    try {
      E.open(sys); C.open(); C.paste("2027 일정\t\t\nNo\t업무명\t담당자\t시작일\t종료일\t검토의견\t산출물"); C.assign(1, "name"); C.save();
      const n = E._rows.length; E.applyPaste(n, 0, [["1", "내 양식 A", "", "2027-07-01", "2027-07-05", "메모", "결과서"]]);
      E.applyPaste(n + 1, 0, [["No", "업무명", "담당자", "시작일", "종료일", "검토의견", "산출물"], ["2", "내 양식 B", "", "2027-07-06", "2027-07-07", "메모", "문서"]]);
      const got = E._rows.slice(n).map(r => [r.name, r.pStart, r.pEnd, r.output].join()).join("|"), g = GridSelect._grids[E.GRID];
      const copy = g.cols().slice(0, 7).map((c, i) => g.text(E._rows[n], n, i)).join("/"), head = [...document.querySelectorAll("#wbsSheetHead th")].slice(1, 4).map(x => x.textContent.trim()).join();
      if (got !== "내 양식 A,2027-07-01,2027-07-05,결과서|내 양식 B,2027-07-06,2027-07-07,문서" || copy !== "/내 양식 A//2027-07-01/2027-07-05//결과서" || head !== "No,Task,담당자") return [got, copy, head];
    } finally { C.store(was); E.useCols(); }
  });
  await W("sheet editor: two headers with the same meaning (산출물 · 비고) — the second no longer overwrites the first", () => {
    const E = WbsSheetEditor; E.open(sample(() => true).system); const n = E._rows.length;
    E.applyPaste(n, 0, [["Task", "산출물", "비고"], ["새 업무", "결과서", "참고 글"]]);
    if (E._rows[n].output !== "결과서") return E._rows[n].output;
  });
  await W("the WBS form of the sheet editor, in any column order, uploads without changing weights or outputs (also a form saved before 0.9.72)", async () => {
    const E = WbsSheetEditor, C = WbsSheetCols, sys = sample(() => true).system, was = C.load(), td = ExcelSync._triggerDownload, F = ["id", "level", "name", "weight", "weightScore", "reqId", "pStart", "pEnd", "aStart", "aEnd", "owner", "output", "pred"], bad = [];
    try {
      for (const head of ["", "비고\t산출물\tTask\t담당자\t종료일\t시작일\t실적(%)\tID"]) for (const old of [false, true]) {
        E.open(sys); if (head) { C.open(); C.paste(head); C.save(); }
        let blob; ExcelSync._triggerDownload = b => { blob = b; }; E.downloadExcel(); E.close();
        const file = new File([blob], "form.xlsx"), sheets = await ExcelSync._parseUploadedFile(file);
        if (old) { const raw = await ExcelSync._parseXlsxBuffer(await blob.arrayBuffer()), px = ExcelSync._parseXlsxBuffer; raw[0].rows[0] = raw[0].rows[0].map(c => (c === "가중치 점수" ? "가중치" : c)); ExcelSync._parseXlsxBuffer = async () => raw; try { sheets.splice(0, 9, ...await ExcelSync._parseUploadedFile(file)); } finally { ExcelSync._parseXlsxBuffer = px; } }
        const now = new Map(wbsData.map(t => [t._uid, t])), rows = ExcelSync._readBuckets(sheets).bucket.wbs, val = (t, f) => (f === "owner" ? Who.name(t.owner) : String(t[f] ?? ""));
        if (rows.length !== wbsData.filter(t => t.system === sys).length) bad.push([old, rows.length]);
        rows.forEach(r => F.forEach(f => { const t = now.get(r._uid); if (!t || (!(!t.isLeaf && /^[pa](Start|End)$/.test(f)) && val(r, f) !== val(t, f))) bad.push([!!head, old, r.id, f, t && val(t, f), val(r, f)]); }));
      }
    } finally { ExcelSync._triggerDownload = td; C.store(was); }
    if (bad.length) return bad.slice(0, 5);
  });
  await W("Excel upload: renaming a Task or a phase keeps its key, links and phase weight; a new phase gets the average weight", async () => {
    const l2 = wbsData.find(t => t.level === 2 && parseFloat(t.weight) > 1), t = sample(x => x.system === l2.system && !x.id.startsWith(l2.id + ".")), sys = l2.system;
    t._uid = "made-by-hand"; const sh = ExcelSync.sheetRows("wbs", wbsData.filter(x => x.system === sys)), head = (sh.rows || sh).map(r => (r.cells || r).slice()), h = head.find(r => r.includes("계획 시작")), nm = h.indexOf("Task"), id = h.indexOf("ID"), w = h.indexOf("가중치(%)"), lv = h.indexOf("레벨");
    head.find(r => r[id] === t.id)[nm] = "이름 고침"; head.find(r => r[id] === l2.id)[nm] = "단계 이름 고침";
    const add = head.find(r => r[id] === l2.id).slice(); add[id] = ""; add[nm] = "새 단계"; head.push(add);
    const rows = SmartMergeCenter._extractRowsFromSheets([{ name: "1_WBS", rows: head.map(r => r.filter((c, i) => i !== w)) }], "wbs");
    const a = rows.find(r => r.name === "이름 고침"), b = rows.find(r => r.name === "단계 이름 고침"), c = rows.find(r => r.name === "새 단계");
    if (a._uid !== "made-by-hand" || b._uid !== l2._uid || b.weight !== l2.weight || !(c.weight > 1) || c._uid) return [a._uid, b._uid === l2._uid, b.weight, l2.weight, c.weight, c._uid];
  });
  await T("a Task is finished only at 100%: a typed end date does not hide it from the weekly report, and 100% without a date is not listed for ever", () => {
    const M = WeeklyReportManager, base = { isLeaf: true, pStart: "2027-05-03", pEnd: "2027-05-07", aStart: "2027-05-03", status: "지연" };
    const half = Object.assign({}, base, { aProg: 60, aEnd: "2027-05-07" }), full = Object.assign({}, base, { aProg: 100, aEnd: "", status: "완료" }), wk = ["2027-05-31", "2027-06-06"];
    const r = [M.isOverdue(half, wk[0]), M.isTaskInWeek(half, ...wk), M.isNextWeekTask(half, "2027-06-07", "2027-06-13", wk[1]), M.isTaskInWeek(full, ...wk), M.isNextWeekTask(full, "2027-06-07", "2027-06-13", wk[1])];
    if (r.join() !== "true,true,true,false,false") return r;
  });
  await T("a type weight changed in the settings is flagged in the WBS, previewed in the weight window and applied only by its match button", () => {
    const m = subsystemsMeta.find(s => WBSEngine.phaseTypeWeights(wbsData.filter(t => t.system === s.name && t.level === 2), WBSEngine.phasesOfSystem(s.name))), n = m.name, L2 = () => wbsData.filter(t => t.system === n && t.level === 2).map(t => parseFloat(t.weight)).join();
    WbsWeight.linkPhases([n]); const p = WBSEngine.phasesOfSystem(n), a = [p[0].weight, p[1].weight], w = L2(), n0 = WbsWeight.phaseIssues(wbsData).size;
    p[0].weight = 1; p[1].weight = 60; const flagged = WbsWeight.phaseIssues(wbsData).size > n0, same = L2() === w;
    // 창을 열기만 해서는 바뀌지 않음 (A12) · 미리 보인 전체 진척률 = 맞춘 뒤 실제 값
    const tot = WBSEngine.phasePlanTotals(wbsData, WbsWeight.matchPlan([n]).plan), was = WBSEngine.projectTotals();
    WbsWeight.tidy(); const opened = L2() === w && !!document.querySelector('#wbsWeightToolsModal [data-wwt="match"]');
    document.querySelector('#wbsWeightToolsModal [data-wwt="match"]')?.click(); const closed = !document.getElementById("wbsWeightToolsModal"), after = L2(), now = WBSEngine.projectTotals();
    const preview = tot.before.actual === was.actual && tot.after.actual === now.actual && tot.after.plan === now.plan;
    [p[0].weight, p[1].weight] = a; WbsWeight.linkPhases([n]); rebuildAll();
    if (!flagged || !same || !opened || !closed || !preview || after === w || L2() !== w) return { flagged, same, opened, closed, preview, tot, was, now, w, after, end: L2() };
  });
  await T("dates and weights pasted from Excel: parents follow their dated children, odd Task weights are reported and set to 1.00 only by the button", async () => {
    const w0 = cp(wbsData), oc = window.openConfirmDialog, E = WbsSheetEditor, s = subsystemsMeta.find(m => wbsData.some(t => t.system === m.name && t.level === 2)).name, W = WbsWeight, of = n => wbsData.find(t => t.system === s && t.name === n);
    let extra = "";
    window.openConfirmDialog = (m, f, o) => { extra = (o && o.extra) || ""; f(); };
    try {
      E.open(s);
      E.applyPaste(E._rows.length, 0, [["레벨", "Task", "가중치", "계획 시작", "계획 종료"], ["2", "ZZ단계", "20", "2027-01-01", "2027-12-31"], ["3", "ZZ묶음", "", "2027-01-01", "2027-12-31"], ["4", "ZZ1", "30", "2027-04-01", "2027-04-10"], ["4", "ZZ2", "70", "2027-04-01", "2027-04-10"],
        ["3", "ZZ빈묶음", "", "2027-01-01", "2027-12-31"], ["4", "ZZ3", "", "", ""], ["", "ZZ짐작", "", "", ""], ["2", "ZZ홀로", "", "", ""]]);
      E.tidy(); E.apply();
      const d = n => of(n).pStart + "~" + of(n).pEnd, a = [d("ZZ단계"), d("ZZ묶음"), d("ZZ빈묶음")].join(), warned = extra.includes("짐작") || extra.includes("1줄"), odd = WBSEngine.scoreIssues(wbsData);
      const lone = of("ZZ홀로").weight > 0, found = odd.has(of("ZZ1")) && odd.has(of("ZZ2")), badge = W.issueCount(x => x === s) >= 2;
      W.recalc(); const kept = of("ZZ1").weightScore === 30;
      W.tidy(); const box = document.getElementById("wbsWeightToolsModal"), noOk = !box.textContent.includes("이상한 값을 찾지 못했습니다") && !box.textContent.includes("모두 프로젝트 설정과 같습니다");
      const plan = WBSEngine.phasePlanTotals(wbsData, W.scorePlan(W._scope()).plan).after; box.querySelector('[data-wwt="score"]').click();
      const now = WBSEngine.projectTotals(), fixed = of("ZZ1").weightScore === 1 && !WBSEngine.scoreIssues(wbsData).size && plan.plan === now.plan && plan.actual === now.actual;
      if (a !== "2027-04-01~2027-04-10,2027-04-01~2027-04-10,~" || !warned || !lone || !found || !badge || !kept || !noOk || !fixed) return { a, warned, lone, found, badge, kept, noOk, fixed, extra };
    } finally {
      window.openConfirmDialog = oc; document.getElementById("wbsWeightToolsModal")?.remove(); document.getElementById("wbsPhaseMapModal")?.remove();
      wbsData = w0; DataRegistry.set("wbsData", w0); rebuildAll();
    }
  });
  await T("deleting a Task does not turn a weekly report nobody touched into an unsaved one", () => {
    const W = WeeklyReportManager, was = [W.currentWeekReport, W._draftBase, W.selectedWeek, W.scope, W.scopeValue];
    const wk = W.findWeekForDate(projectConfig.reportDate); W.currentWeekReport = W.buildReport(wk, "ALL", ""); W._draftBase = W._canon(W.currentWeekReport);
    const id = (W.currentWeekReport.currentWeekTasks[0] || {}).wbsId, row = wbsData.find(t => t.id === id), at = wbsData.indexOf(row);
    wbsData.splice(at, 1); forgetWbsTasks([row]); const dirty = W._canon(W.currentWeekReport) !== W._draftBase, left = W.currentWeekReport.currentWeekTasks.some(t => t.wbsId === id);
    wbsData.splice(at, 0, row); [W.currentWeekReport, W._draftBase, W.selectedWeek, W.scope, W.scopeValue] = was;
    if (!id || dirty || left) return { id, dirty, left };
  });
  // 유형 · 단계 바꾸기 (0.9.74)
  await T("a phase added after deleting another gets a number of its own", () => {
    ProcessLib.openEdit("sdlc", ProcessLib.sdlcTypes().findIndex(t => t.code === "SDLC_STAB")); const had = _editingSdlcPhasesTemp.map(p => p.key);
    _editingSdlcPhasesTemp.splice(0, 1); addPhaseToEditSdlc(); const k = _editingSdlcPhasesTemp.map(p => p.key); closeCustomSdlcModal();
    if (new Set(k).size !== k.length || had.includes(k[k.length - 1])) return { had, k };
  });
  await T("switching the improvement type links Tasks by phase name, not by phase number", async () => {
    const q = subsystemsMeta.find(m => m.type === "REQ") || subsystemsMeta[1], m0 = cp(q), c0 = cp(projectConfig), w0 = cp(wbsData); q.type = "REQ";
    const L2 = () => wbsData.filter(t => t.system === q.name && t.level === 2), a = ReqPhaseManager.getPhases(); L2().forEach((t, i) => { if (a[i]) t.phaseKey = a[i].key; else delete t.phaseKey; });
    const was = new Map(L2().map(t => [t._uid, (a.find(p => p.key === t.phaseKey) || {}).name])), to = ProcessLib.reqTypes().find(t => t.code !== (projectConfig.activeReqPreset || "REQ_MFG_2027"));
    ReqPhaseManager.applyPreset(to.code); await wait(100); const now = ReqPhaseManager.getPhases(), names = now.map(p => p.name);
    const bad = L2().filter(t => t.phaseKey && was.get(t._uid) && was.get(t._uid) !== (now.find(p => p.key === t.phaseKey) || {}).name && !names.includes(was.get(t._uid))
      && WBSEngine.suggestPhaseMap([t], now, false)[0] !== t.phaseKey).map(t => [was.get(t._uid), t.phaseKey]);
    const mm = document.getElementById("wbsPhaseMapModal"); if (mm) mm.style.display = "none";
    Object.assign(q, m0); projectConfig = c0; wbsData = w0; rebuildAll(); if (bad.length) return bad;
  });
  // 현황 화면 (0.9.74)
  WeeklyReportManager.currentWeekReport = null; GShell.go("tab-progress-v2");   // 앞 시험의 작성 중 보고가 화면 이동을 막지 않게
  const until = async f => { for (let i = 0; i < 30; i++) { if (f()) return true; await wait(100); } return false; };
  const D2 = SimpleDashboardV2, ops = () => D2._collectOpsData({ domain: "ALL", system: "ALL", kind: "ALL" }), ref = () => DayUtil.rep(), txt = id => document.getElementById(id).textContent.replace(/\s+/g, " ");
  await T("status screen: every delayed Task is in the list, and a row opens that very Task", async () => {
    const k = cp(wbsData), src = wbsData.find(t => t.isLeaf), n0 = wbsData.length; for (let i = 0; i < 60; i++) wbsData.push(Object.assign(cp(src), { id: src.id + ".9" + i, _uid: "dl" + i, aProg: 0, pStart: "2027-01-04", pEnd: "2027-02-01" }));
    GShell.go("tab-progress-v2"); await wait(150); D2.renderProgress(); const n = wbsData.filter(t => t.isLeaf && WBSEngine.getTaskStatus(t, ref()).code === "delayed").length, shown = VList._lists.v2DelayTaskBody.items.length;
    const key = document.querySelector("#v2DelayTaskBody tr[data-v2-key]").getAttribute("data-v2-key"); wbsData = k; rebuildAll(); if (shown !== n || n < 60 || !/^\d+(\.\d+)*$/.test(key)) return { n, shown, key, n0 };
  });
  await T("status screen: a project manager of another project is not shown as this one's", () => {
    projectUsers.unshift({ empNo: "zz1", name: "남의피엠", role: "PM", projectRoles: { OTHER: { role: "PM", subsystem: "ALL" } } });
    try { D2.renderProgress(); if (txt("progressV2Root").includes("남의피엠")) return "shown"; } finally { projectUsers.shift(); }
  });
  await T("status screen: work on hold is not late, and defects received after the report date are not counted — same as the lists and the reports", () => {
    const kv = cp(vocData), kd = cp(defectData), v = vocData.find(x => !Metrics.isDone(x) && !Metrics.isDel(x)), d = Object.assign(cp(defectData[0]), { id: "DF-ZZ", _uid: "dfzz", status: "보류", dueDate: "2027-01-01", regDate: "2027-01-01" });
    v.status = "보류"; v.dueDate = "2027-01-01"; defectData.push(d, Object.assign(cp(d), { id: "DF-ZF", _uid: "dfzf", regDate: "2027-12-01" }));
    const o = ops(), r = [o.vocDelayed.some(x => x.id === v.id), o.defDelayed.some(x => x.id === "DF-ZZ"), o.defs.length === Metrics.defectStats(defectData, ref()).total]; vocData = kv; defectData = kd;
    if (r.join() !== "false,false,true") return r;
  });
  await T("status screen: the subsystem rows add up to the total delays above them", () => {
    const k = cp(meetingsData), m = meetingsData.find(x => (x.actionItems || []).length); m.actionItems.push({ id: "ACT-ZZ", _uid: "actzz", title: "공통 일", system: "ALL", status: "진행", dueDate: "2027-01-01" });
    GShell.go("tab-ops-v2"); D2.renderOps(); const n = ops().delayItems.length, sum = (txt("opsV2Root").match(/지연 합계 (\d+)건/) || [])[1]; meetingsData = k; if (String(n) !== sum) return { n, sum };
  });
  await T("status screen: a filter left on a subsystem that is gone falls back to all", () => {
    D2._opsFilter.system = D2._progFilter.system = "없는 이름"; D2.renderOps(); D2.renderProgress(); const r = [D2._opsFilter.system, D2._progFilter.system]; D2._opsFilter.system = D2._progFilter.system = "ALL"; if (r.join() !== "ALL,ALL") return r;
  });
  await T("progress by phase: the VOC count in the heading is the same as on the card (deleted ones left out)", () => {
    const k = cp(vocData); vocData.filter(x => !Metrics.isDone(x)).slice(0, 2).forEach(x => { x.status = "삭제"; }); renderPhaseMatrix();
    const t = txt("pmBrief_voc"), want = `VOC ${Metrics.vocStats(vocData).total}건 · 미결 ${Metrics.vocOpen(vocData).length}건`; vocData = k; renderPhaseMatrix(); if (!t.startsWith(want)) return { t, want };
  });
  await T("going to a record or a Task hidden by a filter clears that filter", async () => {
    GShell.go("tab-voc"); await wait(100); const s = vocData[0].system, v = vocData.find(x => x.system !== s), f = ListKit.filters("voc").find(x => x.type === "system"), el = document.getElementById(f.el);
    el.value = s; ListKit.filter("voc", f.k, s); GShell.reveal("tab-voc", v.id); const a = await until(() => document.querySelector("#tab-voc tr.g-flash")); el.value = "ALL"; ListKit.filter("voc", f.k, "ALL");
    GShell.go("tab-wbs"); await wait(100); const w = document.getElementById("wbsSubsystemFilter"), t = wbsData.find(x => x.isLeaf && x.system !== wbsData[0].system); w.value = wbsData[0].system; renderWbsTable();
    CheckList.openTask(t.id); const b = await until(() => WbsVirtual.has(t.id)); w.value = "ALL"; renderWbsTable(); RecordPanel.close(); if (!a || !b) return { a, b };
  });
  await T("a late Action Item on the status screen opens the Action Item list at that row", async () => {
    GShell.go("tab-ops-v2"); D2._opsFilter.kind = "Action Item"; D2.renderOps(); document.querySelector("#v2DelayAllBody tr[data-v2-tab]").click(); const hit = await until(() => document.querySelector("#actionTableBody tr.g-flash")); D2._opsFilter.kind = "ALL";
    const r = [MeetingManager.activeSubTab, hit]; MeetingManager.switchSubTab("schedule"); if (r.join() !== "actionitems,true") return r;
  });
  await T("pasting over rows of another subsystem skips them (same row rule as the cells); rows moved there go back", () => {
    const keepR = cp(reqMasterData), role = Permission.role, own = Permission.ownSubsystem, sys = [...new Set(reqMasterData.map(x => x.system))]; GShell.go("tab-req");
    const rows = GridPaste._visibleItems("reqTable", GridPaste._configs.reqTable, reqMasterData), mine = rows.findIndex(x => x.system === sys[0]), other = rows.findIndex(x => x.system === sys[1]), cols = GridPaste._configs.reqTable.cols, n = cols.findIndex(x => x.key === "name"), s = cols.findIndex(x => x.key === "system");
    Permission.role = () => "LEAD"; Permission.ownSubsystem = () => sys[0];
    const was = rows[other].name; GridPaste.applyPaste("reqTable", other, n, [["남의 행"]]); GridPaste.applyPaste("reqTable", mine, n, [["내 행"]]); GridPaste.applyPaste("reqTable", mine, s, [[sys[1]]]); GridPaste.applyPaste("reqTable", rows.length, s, [[sys[1], "새 행"]]);
    const now = reqMasterData, a = [now.find(x => x._uid === rows[other]._uid).name === was, now.find(x => x._uid === rows[mine]._uid).name, now.find(x => x._uid === rows[mine]._uid).system === sys[0], now.slice(keepR.length).every(x => x.system === sys[0])];   // 새 행은 자기 서브시스템으로
    Permission.role = role; Permission.ownSubsystem = own; reqMasterData = keepR; GridPaste._undos = []; ReqList.render(); if (a.join() !== "true,내 행,true,true") return a;
  });
  // 투입 인력 (docs/check/06)
  {
    const S = StaffList, keepS = cp(staffingData), cfg = cp(projectConfig), back = () => { staffingData = cp(keepS); projectConfig = cp(cfg); }, ref = S.refMonth();
    const read = async sh => S.parse(await ExcelSync._parseUploadedFile(new File([ExcelSync._buildXlsxBlob([sh])], "a.xlsx"))), hi = sh => sh.rows.findIndex(r => r.cells.includes("구분"));
    const drop = (sh, bad) => { const h = sh.rows[hi(sh)].cells.map(bad); sh.rows.forEach(r => { r.cells = r.cells.filter((_, i) => !h[i]); }); return sh; };
    const foot = i => document.querySelector("#staffTable tfoot").rows[i], onName = (r, v) => S.onInfo({ dataset: { u: r._uid, f: "name" }, value: v });
    GShell.go("tab-staffing"); await wait(150);
    await T("staffing: the total row equals the month cells after the project period got shorter", () => {
      projectConfig.projectEndDate = ref.slice(0, 5) + "09-30"; S.render(); const sum = Metrics.mm([...foot(0).querySelectorAll("td.stf-m")].reduce((a, c) => a + (+c.innerText || 0), 0)), tot = +foot(0).querySelector(".col-total").innerText; back(); if (sum !== tot) return { sum, tot };
    });
    await T("staffing: an actual entered after the reference month is not in the total", () => {
      const was = Metrics.staffSums(S.rows(), ref).actual; S.rows()[0].actual[ref.slice(0, 5) + "11"] = 1; S.render(); const t = [Metrics.staffSums(S.rows(), ref).actual, +foot(1).querySelector(".col-total").innerText]; back(); if (t[0] !== was || t[1] !== was) return { was, t };
    });
    await T("staffing: writing a member name links that member, another name drops the old member ID", () => {
      const u = projectUsers.find(x => x.empNo === "qms_han"), r = S.newRow(); staffingData.push(r); onName(r, u.name); const a = r.empNo, first = S.rows()[0]; onName(first, u.name); const b = first.empNo; onName(first, "외부 홍길동"); const c = [first.empNo, S.isTbd(first)]; back();
      if (a !== u.empNo || b !== u.empNo || c.join() !== ",false") return { a, b, c };
    });
    await T("staffing: a renamed member shows the new name", () => { const u = Who.user(staffingData[0].empNo), n = u.name; u.name = "새 이름"; const v = S.visible()[0].name; u.name = n; if (v !== "새 이름") return v; });
    await T("staffing Excel: unchanged file changes nothing; missing columns · months keep the current values; MM are numbers", async () => {
      const u = Who.user(S.rows()[0].empNo), nm = u.name; u.name = "바꾼 이름"; Object.assign(S.rows()[0], { _upd: "2027-06-01 09:00:00", _updBy: "김" }); const same = S.diff(await read(S.sheet())); u.name = nm; const sh = S.sheet(), num = typeof sh.rows[hi(sh) + 1].cells[9];
      const less = await read(drop(S.sheet(), h => h === "역할" || h === "투입일" || (/^\d{4}-\d{2}$/.test(h) && h !== ref))), d = S.diff(less);
      if (num !== "number" || same.add + same.change + same.del || d.add + d.change + d.del) return { num, same, d };
    });
    await T("staffing Excel: a new start date recalculates the plan months nobody edited", async () => {
      const r = S.rows().find(x => !S.isTbd(x) && !Object.keys(x.manual || {}).length && x.plan[ref]), sh = S.sheet(), i = sh.rows[hi(sh)].cells.indexOf("투입일"), id = sh.rows[hi(sh)].cells.indexOf("멤버 ID");
      sh.rows.filter(x => x.cells[id] === r.empNo).forEach(x => { x.cells[i] = ref.slice(0, 5) + "09-01"; }); const o = (await read(sh)).find(x => x._uid === r._uid); if (o.plan[ref] !== undefined || Object.keys(o.manual).length) return { p: o.plan, m: o.manual };
    });
    await T("staffing: [Actual = plan] with nothing chosen fills nothing", () => {
      const od = window.openPromptDialog; let cb = null; window.openPromptDialog = (t, v, f) => { cb = f; }; S.rows().forEach(r => { delete r.actual[ref]; }); S.actualFromPlan(); cb([]); window.openPromptDialog = od; const n = S.rows().filter(r => r.actual[ref] !== undefined).length; back(); if (n) return n;
    });
    await T("staffing: the summary view (masked names) downloads masked names, outside people too", () => {
      staffingData.push(S.newRow({ empNo: "", name: "최외주 차장" })); const o = Permission.staffView; Permission.staffView = () => "masked"; const t = JSON.stringify(S.sheet()); Permission.staffView = o; back(); if (t.includes("최외주") || t.includes(S.nameOf(keepS[0]))) return "real name in the file";
    });
  }
  // 새 프로젝트 · 유형의 단계 가중치
  {
    const oc = window.openConfirmDialog, cfg = cp(projectConfig), w = cp(wbsData), sum = l => Metrics.mm(l.reduce((a, p) => a + p.weight, 0));
    window.openConfirmDialog = (m, f) => f();
    await T("new project: the subsystem list is not copied unless it is chosen", async () => {
      const get = async id => (await SyncManager.backend().loadProject(id, ["subsystemsMeta", "projectConfig"])).data, make = async (name, subs) => {
        ProjectManager.openCreateWizard("blank"); const box = document.getElementById("pmWizCopySubs"); if (subs) box.checked = true;
        const p = await ProjectManager.create({ name, start: "2028-01-01", end: "2028-12-31", copy: document.getElementById("pmWizCopy").checked, subs: !!box && box.checked, code: ProjectCode.next() }); ProjectManager.closeCreateWizard();
        const d = await get(p.id); await SyncManager.backend().removeProject(p.id); return [d.subsystemsMeta.length, (d.projectConfig.domains || []).length, (d.projectConfig.customSdlcTypes || []).length > 0];
      };
      const a = await make("시험 하나", false), b = await make("시험 둘", true); if (a[0] || a[1] || !a[2] || b[0] !== subsystemsMeta.length || !b[2]) return { a, b };
    });
    GShell.go("tab-master"); MasterSubTabs.show("phase"); await wait(100);
    const code = subsystemsMeta.find(m => m.type !== "REQ").sdlcCode, ph = () => ProcessLib.projectSdlc(code).phases, over = l => { l.forEach(p => { p.weight = 20; }); l[0].weight = 60; l[1].weight = 60; };
    await T("phase weights over 100 can be lowered one by one; raising over 100 is refused", () => {
      over(ph()); SdlcBoard.setPhase(code, 0, "weight", 50); const a = ph()[0].weight; SdlcBoard.setPhase(code, 1, "weight", 70); const b = ph()[1].weight;
      projectConfig.reqSdlcPhases = ReqPhaseManager.getPhases(); over(projectConfig.reqSdlcPhases); ReqPhaseManager.updatePhase(0, "weight", 50); const c = projectConfig.reqSdlcPhases[0].weight;
      projectConfig = cp(cfg); wbsData = cp(w); if (a !== 50 || b !== 60 || c !== 50) return { a, b, c };
    });
    await T("phase weights: [Fit to 100] keeps the ratio, in the project and in the type editor; a new phase takes only what is left", () => {
      over(ph()); SdlcBoard.fit("SDLC", code); const a = [sum(ph()), Math.abs(ph()[0].weight - ph()[1].weight) < 0.3]; projectConfig = cp(cfg); wbsData = cp(w);
      ProcessLib.openNew("sdlc"); addPhaseToEditSdlc(); const b = sum(_editingSdlcPhasesTemp); _editingSdlcPhasesTemp[4].weight = 25; fitEditSdlcWeights(); const c = [sum(_editingSdlcPhasesTemp), _editingSdlcPhasesTemp[0].weight], t = document.getElementById("editSdlcSum").textContent; closeCustomSdlcModal();
      if (a.join() !== "100,true" || b !== 100 || c[0] !== 100 || c[1] !== 20 || !t.includes("100")) return { a, b, c, t };
    });
    window.openConfirmDialog = oc; rebuildAll();
  }
  // 멤버 관리 (docs/check/07)
  {
    const keepU = cp(projectUsers), cfg = cp(projectConfig), back = () => { projectUsers = cp(keepU); ProjectContext.allUsers = projectUsers.slice(); projectConfig = cp(cfg); MemberList.render(); }, L = k => LISTS.member.cols.find(c => c.k === k).label;
    const oc = window.openConfirmDialog; window.openConfirmDialog = (m, f) => f();
    GShell.go("tab-master"); MasterSubTabs.show("users"); await wait(150);
    const type = async v => { const el = document.querySelector("#memberTable [data-gp-new]"); el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); await wait(60); };
    await T("members: a new line at the bottom shows up as a member of this project", async () => { await type("newbie1"); const ok = [...document.querySelectorAll("#memberTableBody .mem-in-id")].some(x => x.value === "newbie1"); back(); if (!ok) return "not on the screen"; });
    await T("members: a bad or taken member ID is refused", async () => { await type("한글 아이디"); await type("PMO_YOON"); const n = projectUsers.length; back(); if (n !== keepU.length) return n; });
    await T("members: pasting never changes another person's ID, and an ID already there updates that person", () => {
      GridPaste.applyPaste("memberTable", 4, 0, [["over_new", "김새로"], ["pmo_yoon", "윤이름"]]);
      const lost = keepU.filter(u => !projectUsers.some(x => x.empNo === u.empNo)).map(u => u.empNo), same = projectUsers.filter(x => x.empNo === "pmo_yoon"), added = projectUsers.length - keepU.length; back(); if (lost.length || same.length !== 1 || same[0].name !== "윤이름" || added !== 1) return { lost, same, added };
    });
    await T("members: a pasted role name is understood, an unknown role or subsystem keeps the current value", () => {
      const e = "oee_choi", was = JSON.stringify(ProjectContext.member(projectUsers.find(u => u.empNo === e)));
      GridPaste.applyPaste("memberTable", 99, 0, [["empNo", "role", "subsystem"].map(L), ["p_new1", "총괄리더", "MES"], [e, "이상한 권한", "없는 서브"], [e, "", ""]]);
      const a = ProjectContext.member(projectUsers.find(u => u.empNo === "p_new1")), now = JSON.stringify(ProjectContext.member(projectUsers.find(u => u.empNo === e))); back(); if (a.role !== "LEAD" || a.subsystem !== "MES" || now !== was) return { a, now, was };
    });
    await T("members Excel: an empty or unknown role · subsystem keeps the current value", () => {
      const m = () => JSON.stringify(ProjectContext.member(projectUsers.find(u => u.empNo === "oee_choi"))), was = m(), d = ProjectContext.member(projectUsers.find(u => u.empNo === "oee_choi")).dept;
      ["", "이상한 권한"].forEach(role => SmartMergeCenter._mergeUsersList([ExcelSync._normalizeRowData("users", { empNo: "oee_choi", name: "x", role, subsystem: "", dept: d }, 0)])); const now = m(); back(); if (now !== was) return { was, now };
    });
    await T("members: changing a new member's ID moves the Tasks already given to it; after saving the ID is fixed", async () => {
      const w = cp(wbsData), t = wbsData.find(x => x.isLeaf); addNewProjectUser(); t.owner = projectUsers[projectUsers.length - 1].empNo; setProjectUserEmpNo(projectUsers.length - 1, "han_new"); const o = wbsData.find(x => x._uid === t._uid).owner; wbsData = w;
      await SyncManager.save(["projectUsers"], { notify: false }); const u = projectUsers.find(x => x.empNo === "han_new"), i = projectUsers.indexOf(u), open = u && u._new; if (u) deleteProjectUser(i); await SyncManager.save(["projectUsers"], { notify: false }); back(); if (o !== "han_new" || !u || open) return { o, open };
    });
    await T("members: a removed member's work still shows the name (Excel too)", () => { deleteProjectUser(projectUsers.findIndex(u => u.empNo === "mes_jung")); const n = keepU.find(u => u.empNo === "mes_jung").name, r = [Who.name("mes_jung"), Who.id(n)]; back(); if (r[0] !== n || r[1] !== "mes_jung") return r; });
    await T("members: a PM cannot remove or demote oneself", () => {
      const base = AuthManager.currentUser, i = projectUsers.findIndex(u => u.empNo === "pmo_kim"), pm = projectUsers[i]; AuthManager.currentUser = AuthManager._buildSessionUser(pm);
      deleteProjectUser(i); const here = projectUsers.includes(pm) && !!ProjectContext.member(pm); ProjectManager.setUserAssignment(projectUsers.findIndex(u => u.empNo === "pmo_kim"), "role", "MEMBER"); const role = ProjectManager.userAssignment(projectUsers.find(u => u.empNo === "pmo_kim") || pm).role; AuthManager.currentUser = base; back(); if (!here || role !== "PM") return { here, role };
    });
    window.openConfirmDialog = oc;
  }
  {
    GShell.go("tab-wbs"); await wait(300);
    const lv = document.getElementById("wbsMaxLevelFilter"), all = cp(wbsData), cfg = cp(projectConfig), back = () => { wbsData = cp(all); projectConfig = cp(cfg); lv.value = "5"; rebuildAll(); };
    await T("a Task added while the table is folded to level 2 is shown, and only that far", () => {
      lv.value = "2"; renderWbsTable(); const i = wbsData.findIndex(t => t.level === 2), had = new Set(wbsData.map(t => t._uid)); addChildTask(i);
      const t = wbsData.find(x => !had.has(x._uid)), r = { level: t && t.level, shown: !!t && WbsVirtual.has(t.id), fold: lv.value }; back(); if (r.level !== 3 || !r.shown || r.fold !== "3") return r;
    });
    await T("adding a template to a subsystem brings only the phases it does not have", () => {
      const sys = wbsData.find(t => t.level === 2 && t.phaseKey).system, l2 = () => wbsData.filter(t => t.system === sys && t.level === 2), gone = l2()[0], i = wbsData.indexOf(gone);
      WbsTemplate.open(sys); const full = document.getElementById("tplApplyBtn").disabled; WbsTemplate.close();
      wbsData.splice(i, getSubtreeEndIndex(i) - i); rebuildAll(); WbsTemplate.open(sys); const p = WbsTemplate._plan(); WbsTemplate.close(); back();
      const add = p.rows.filter(t => t.level === 2).map(t => t.phaseKey); if (!full || add.length !== 1 || add[0] !== gone.phaseKey) return { full, add, want: gone.phaseKey };
    });
    await T("a PM cannot erase the baselines when the PMO approves them (approval common)", () => {
      const oc = window.openConfirmDialog; window.openConfirmDialog = (m, f) => f(); projectConfig.baselines = [{ no: 1, status: "confirmed", tasks: {} }]; projectConfig.approvalMode = "pmo";
      const u = projectUsers.find(x => ProjectContext.member(x)), pr = u.projectRoles; u.projectRoles = Object.assign({}, pr, { [pid]: { role: APPROVALS.modes.pmo.baseline, subsystem: "ALL" } });   // 승인할 PMO 가 있는 프로젝트
      BaselineUI.clear(); const kept = Baseline.list(projectConfig).length, solo = BaselineUI.solo(); projectConfig.approvalMode = "off"; BaselineUI.clear(); const left = Baseline.list(projectConfig).length;
      window.openConfirmDialog = oc; u.projectRoles = pr; back(); if (solo || kept !== 1 || left !== 0) return { solo, kept, left };
    });
    await T("approval common: a new project starts with approval off; old projects keep the PM-alone choice; the approvals card appears only with something to approve", () => {
      const fresh = Approvals.mode(ProjectDefaults.config()), old = [Approvals.mode({}), Approvals.mode({ baselinePmSolo: true })];
      const bl = projectConfig.baselines, md = projectConfig.approvalMode, empty = Approval.cardHtml();
      const u = projectUsers.find(x => ProjectContext.member(x)), pr = u.projectRoles; u.projectRoles = Object.assign({}, pr, { [pid]: { role: "PMO", subsystem: "ALL" } });
      projectConfig.approvalMode = "pmo"; projectConfig.baselines = [{ no: 1, status: "draft", by: "pm", date: "2027-01-01", reason: "r" }];
      const card = Approval.cardHtml(), decides = Approval.canDecide("baseline");   // 승인할 사람에게만 카드
      projectConfig.baselines = bl; projectConfig.approvalMode = md; u.projectRoles = pr; back();
      if (fresh !== "off" || old.join() !== "pmo,off" || empty !== "" || (card.indexOf("mw-apr-row") !== -1) !== decides) return { fresh, old, empty, card: card.slice(0, 80), decides };
    });
    await T("the approvals card opens the Gantt baseline bar, where the approver has the buttons (project settings are closed to the PMO)", async () => {
      const bl = projectConfig.baselines, tab = document.querySelector(".tab-pane.active").id;
      projectConfig.baselines = [{ no: 1, status: "draft", by: "pm", date: "2027-01-01", reason: "r", sysW: {} }];
      Approval.UI.baseline.go(); await wait(300); const on = document.querySelector(".tab-pane.active").id, box = document.getElementById("ganttBaselineBar").textContent;
      projectConfig.baselines = bl; back(); GShell.go(tab); if (on !== "tab-gantt" || !box.trim()) return { on, box: box.slice(0, 60) };
    });
    await T("Admin > all members: an empty subsystem stays empty (not turned into ALL) and reads as no subsystem", async () => {
      const L = LocalBackend, emp = "rg_nosub", req = { empNo: emp, name: "담당없음", dept: "", sysAdmin: false, projectRoles: { [pid]: { role: "MEMBER", subsystem: "", dept: "" } } };
      const made = await L.saveAdminUser(Object.assign({ isNew: true }, req)); AdminMemberList.users = (await L.adminUsers()).users; AdminMemberList.projects = AdminMemberList.projects.length ? AdminMemberList.projects : [{ id: pid, name: "p", subsystems: [] }];
      AdminMemberList.openEdit(emp); const label = [...document.querySelectorAll("#uaProjectRows tr")].find(tr => tr.dataset.pid === pid).querySelector(".ua-sub").textContent;
      await AdminMemberList.saveEdit(); const sub = (await L.adminUsers()).users.find(u => u.empNo === emp).projectRoles[pid].subsystem;
      await L.deleteAdminUser(emp); if (!made.ok || label !== "담당 없음" || sub !== "") return { made: made.ok, label, sub };
    });
    await T("setting a password clears an earlier reset mark, and the message about a temporary password is only for other members", async () => {
      const me = AuthManager.getCurrentUser(), ot = window.showToast, oe = document.getElementById, oi = ProjectManager.isAdmin, os = window.savePasswordNow, ou = projectUsers.slice(), said = [], ok = [];
      const inp = { value: "" }; window.showToast = m => said.push(m); window.savePasswordNow = async () => true; ProjectManager.isAdmin = () => true; document.getElementById = function (id) { return id.startsWith("userNewPwd_") ? inp : oe.call(document, id); };
      try {
        for (const u of [{ empNo: me.empNo, name: "나", pwdReset: true }, { empNo: "zz_other", name: "남", pwdReset: true }]) { projectUsers.push(u); inp.value = "Newpass2027x!"; await updateProjectUserPassword(projectUsers.length - 1); ok.push(!!u.pwdHash && !u.pwdReset); }
      } finally { window.showToast = ot; window.savePasswordNow = os; ProjectManager.isAdmin = oi; document.getElementById = oe; projectUsers.splice(0, projectUsers.length, ...ou); back(); }
      if (ok.join() !== "true,true" || /임시/.test(said[0]) || !/임시/.test(said[1])) return { ok, said };
    });
    await T("an Action Item not started yet is late once its due day has passed", () => {
      const a = { status: "진행전", dueDate: "2000-01-01" }; if (!ActionList.late(a) || ActionList.STATUSES[0] !== "진행전") return ActionList.STATUSES;
    });
    await T("a rate with nothing to count is '-' and not 0.0%", () => { const r = [Metrics.reqStats([]).rateText, Metrics.vocStats([]).rateText, Metrics.pctText(0, 3)]; if (r.join() !== "-,-,0.0%") return r; });
  }
  // 작업 폴더 (브라우저 안 폴더로)
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("regress", { create: true }), was = [SaveFolder.handle, SaveFolder._loaded];
  const put = async (dir, n, text) => { const w = await (await dir.getFileHandle(n, { create: true })).createWritable(); await w.write(text); await w.close(); };
  SaveFolder._loaded = true; SaveFolder.handle = root; SaveFolder._wsOf = null;
  try {
    await SaveFolder.adopt(pid); SaveFolder._listFile(pid, SaveFolder.fileName());
    const pd = await root.getDirectoryHandle("projects"), name = SaveFolder.fileName(), good = await (await (await pd.getFileHandle(name)).getFile()).text();
    await T("a damaged project file does not remove the project from the list or the browser", async () => {
      await wait(20); await put(pd, name, good.slice(0, 300)); await SaveFolder.sync(); const n = ((LocalBackend._read(pid) || {}).wbsData || []).length, listed = ProjectContext.localList().some(p => p.id === pid), cur = ProjectContext.current === pid;
      const left = (await (await (await pd.getFileHandle(name)).getFile()).text()).length;
      await put(pd, name, good); await SaveFolder.sync();
      if (!n || !listed || !cur || left !== 300) return { n, listed, cur, left };
    });
    await T("work saved only in the browser is kept as a restore point when the file turns out to be changed elsewhere", async () => {
      const uid = leaf()._uid; wbsData.find(t => t._uid === uid).name = "폴더에 못 쓴 이름"; Partition.touch();
      const o = SaveFolder._writeText; SaveFolder._writeText = async () => { throw new Error("locked"); };
      try { await save({ notify: true }); await wait(300); } finally { SaveFolder._writeText = o; }
      const marked = SaveFolder._isLocal(pid); await wait(20);
      const j = JSON.parse(good); j.data.wbsData.find(t => t._uid === uid).name = "다른 PC 이름"; await put(pd, name, JSON.stringify(j));
      await SaveFolder.sync();
      const bk = []; for await (const [n, h] of (await root.getDirectoryHandle("backups")).entries()) if (n.includes(SaveFolder.LOCAL_TAG)) bk.push(await (await h.getFile()).text());
      const now = LocalBackend._read(pid).wbsData.find(t => t._uid === uid).name;
      if (!marked || bk.length !== 1 || !bk[0].includes("폴더에 못 쓴 이름") || now !== "다른 PC 이름" || SaveFolder._isLocal(pid)) return { marked, n: bk.length, now, mark: SaveFolder._isLocal(pid) };
    });
    await T("work saved only in the browser is written to the file next time when nobody changed it", async () => {
      await SyncManager.refresh(null, { skipConfirm: true, silent: true }); SyncManager.ensureBaseline();   // 화면에서는 첫 입력 때
      const uid = leaf()._uid; wbsData.find(t => t._uid === uid).name = "다음에 쓸 이름"; Partition.touch();
      const o = SaveFolder._writeText; SaveFolder._writeText = async () => { throw new Error("locked"); };
      try { await save({ notify: true }); await wait(300); } finally { SaveFolder._writeText = o; }
      await SaveFolder.sync(); const f = JSON.parse(await (await (await pd.getFileHandle(name)).getFile()).text()).data.wbsData.find(t => t._uid === uid).name;
      if (f !== "다음에 쓸 이름" || SaveFolder._isLocal(pid)) return f;
    });
  } finally {
    SaveFolder._clearAllSeen(); [SaveFolder.handle, SaveFolder._loaded] = was; SaveFolder._wsOf = null;
    await (await navigator.storage.getDirectory()).removeEntry("regress", { recursive: true });
  }
  await T("a subsystem with data never leaves the list by accident (cells cleared, pasted over, list uploaded without it), odd names are found, and deleting it takes its data along", async () => {
    const at = () => subsystemsMeta.findIndex(m => m.name === "MES"), listed = () => at() >= 0, n0 = wbsData.filter(t => t.system === "MES").length, bad = [], was = cp(subsystemsMeta[at()]), pos = at();
    const set = v => { const m = subsystemsMeta[at()]; m.name = v; rebuildAll(); };
    set(""); const now = subsystemsMeta[at()] || {}; if (at() !== pos || ["domain", "code", "sdlcCode", "weight", "pm"].some(k => now[k] !== was[k])) bad.push(["cleared", at(), pos, now]);
    subsystemsMeta = subsystemsMeta.filter(m => m.name !== "MES"); rebuildAll(); if (!listed()) bad.push("list without it");
    const r = GridPaste.applyPaste("subsystemsMetaTable", at(), 2, [["MESX"]]); if (!listed()) bad.push(["pasted over", r]);
    const x = subsystemsMeta.findIndex(m => m.name === "MESX"); if (x >= 0) subsystemsMeta.splice(x, 1);
    await updateSubsystemName(at(), "QMS"); await updateSubsystemName(at(), "가,나"); await updateSubsystemName(at(), " "); if (!listed() || wbsData.filter(t => t.system === "MES").length !== n0) bad.push("renamed to a used / comma / blank name");
    if (!SubsysData._has("설비,자재", "설비,자재") || !SubsysData._has("MES ", "MES")) bad.push("odd names");
    projectConfig.milestones = [{ id: "a", scope: "MES", name: "m", date: "2027-05-05" }, { id: "b", scope: "ALL", name: "n", date: "2027-05-05" }];
    communicationsData.push({ id: 991, channel: "MES", title: "t", content: "c", author: "x", date: "2027-05-05", replies: [] });
    const people = projectUsers.length, staff = staffingData.length, others = wbsData.filter(t => t.system !== "MES").length, posts = communicationsData.length;
    const uids = new Set(wbsData.filter(t => t.system === "MES").map(t => t._uid)), other = wbsData.find(t => t.isLeaf && t.system === "QMS"), mes = wbsData.find(t => t.isLeaf && t.system === "MES"); other.pred = mes.id; other.predUids = [mes._uid];
    await SubsysMeta.remove(at()); const m = document.getElementById("daConfirmMsg").textContent, asked = document.getElementById("daConfirmModal").style.display === "flex";
    DataAdmin.closeAsk(true); if (!listed()) bad.push("deleted without the name typed");
    const all = () => JSON.stringify(ProjectData.TASK_KEYS.filter(k => k !== "historyData").map(k => [k, DataRegistry.get(k).length, DataRegistry.get(k).filter(r => JSON.stringify(r).includes('"MES"')).length])), full = all();
    await SubsysMeta.remove(at()); document.getElementById("daConfirmInput").value = "MES"; DataAdmin.closeAsk(true); await wait(200);
    const left = SubsysMeta.usage("MES");
    if (listed() || Object.keys(left).length || !asked || !/WBS \d/.test(m)) bad.push(["left", left, m]);
    if (projectUsers.length !== people || staffingData.length !== staff || wbsData.length !== others || communicationsData.length !== posts || projectConfig.milestones.length !== 1) bad.push(["others", projectUsers.length, people, staffingData.length, staff, wbsData.length, others, communicationsData.length, posts]);
    if (wbsData.some(t => (t.predUids || []).some(u => uids.has(u))) || (dependencyData || []).some(d => (d.taskUids || []).some(u => uids.has(u)))) bad.push("links left");
    rebuildAll(); if (listed()) bad.push("came back");
    // 복원 지점에는 모든 자료가 담김 (결함 · 패치 · 외부 의존 · 리스크 · 투입 인력까지)
    BackupHistoryManager._restore(BackupHistoryManager.snapshots.find(x => x.actionType.includes("서브시스템삭제직전"))); await wait(200);
    if (!listed() || all() !== full) bad.push(["restore point", full, all()]);
    DataRegistry.KEYS.forEach(k => { if (keep[k] !== null) DataRegistry.set(k, cp(keep[k])); }); rebuildAll();
    if (bad.length) return bad;
  });
  await T("weekly PPT: each subsystem's S-curve is its own (same as the screen), also one that has not started", () => {
    // 하나는 아직 시작 전(운영 안정화처럼 뒤에 있는 일정), 나머지는 저마다의 일정
    const late = [...new Set(wbsData.map(t => t.system))].pop(), rep = projectConfig.reportDate, from = WBSEngine.addDays(rep, 14);
    wbsData.filter(t => t.system === late).forEach(t => { Object.assign(t, { pStart: from, pEnd: projectConfig.projectEndDate, aProg: 0, aStart: "", aEnd: "" }); });
    weeklyReportsData = []; rebuildAll();   // 저장한 보고서에는 그때 값이 들어 있음 — 지금 자료끼리 견줌
    const series = DashboardChart._series, cv = document.createElement("canvas"), c = ExecDeck.collect(ExecDeck.week()), sc = ExecDeck.scurve(c), bad = [];
    cv.id = "regressCurve"; document.body.appendChild(cv);
    const ends = WeeklyReportManager.getAllWeeks(), at = c.data.reportDate || rep;
    try {
      c.m.subsystemRows.filter(r => wbsData.some(t => t.system === r[1])).forEach(r => {
        let ui = null; DashboardChart._series = function (o) { const v = series.call(this, o); ui = { v, ends: o.weeks.map(w => DayUtil.iso ? DayUtil.iso(w.end) : w.end.toLocaleDateString("sv")) }; return v; };
        DashboardChart.renderSCurve("regressCurve", wbsData, at, WeekFmt.wsd(), r[1]);
        const own = ExecDeck.sysCurve(sc, r[1], r[6], r[7], at);
        sc.weeks.forEach((w, i) => {
          const j = ui.ends.indexOf((ends.find(x => x.weekNum === w) || {}).endDate); if (j < 0) return;
          if (Math.abs(own.plan[i] - ui.v.planCurve[j]) > 1 || (own.actual[i] === null) !== (ui.v.actualCurve[j] === null) || Math.abs(own.actual[i] - ui.v.actualCurve[j]) > 1) bad.push([r[1], w, own.plan[i], ui.v.planCurve[j], own.actual[i], ui.v.actualCurve[j]]);
        });
        // 달성률은 반올림 전 값으로 — 초반 주에 계획 1.4 · 실적 1.6 을 1 · 2 로 만들어 나누면 150% 로 뜀
        const lv = WBSEngine.leafShares(WBSEngine.rootShares(wbsData.filter(t => t.system === r[1] && t.level === 1))), P = WBSEngine.planSums(lv, ui.ends), A = WBSEngine.actualSums(lv, ui.ends, at).sums;
        ui.v.achieveRates.forEach((v, j) => { const want = Metrics.achv(P[j], A[j]); if (v !== null && ui.ends[j] < at && Math.abs(v - want) > 3) bad.push([r[1], j, "rate", v, want]); });
        // 마지막 Task 가 끝나기 전에 계획이 100% 가 되지 않음 (전체 곡선을 비율로 늘리면 앞 단계에서 이미 100% 를 찍음)
        const lastEnd = wbsData.filter(t => t.system === r[1] && t.isLeaf).map(t => t.pEnd || "").sort().pop(), full = own.plan.findIndex(v => v >= 100), fe = (ends.find(x => x.weekNum === sc.weeks[full]) || {}).endDate;
        if (full >= 0 && fe < lastEnd) bad.push([r[1], "100% too early", fe, lastEnd]);
        if (r[1] === late && (Math.max(...own.plan) !== 100 || own.plan[sc.last] !== 0)) bad.push([late, "flat", own.plan[sc.last], Math.max(...own.plan)]);
      });
    } finally { DashboardChart._series = series; cv.remove(); }
    if (bad.length) return { n: bad.length, first: bad.slice(0, 9), rep: sc.repIndex, last: sc.last };
  });
  await T("one progress figure everywhere: banner, phase table, weekly report, mail, final report, S-curve, baseline and WBS agree for every basis and weight mode", () => {
    const bad = [], f = Metrics.f1, was = [projectConfig.progressBasis, projectConfig.wbsWeightMode];
    weeklyReportsData = [];
    wbsData.filter(t => t.isLeaf).forEach((t, i) => { if (i % 4 === 0) { t.weightScore = 3; t.weight = 5; } });
    const day = [1, 2, 3, 4, 5, 6, 0].map(n => DayUtil.addDays(projectConfig.reportDate, n)).find(d => DayUtil.day(d).getDay() === 6);   // 토요일 — 달력일 · 영업일이 갈리는 날
    projectConfig.reportDate = day;
    ["CALENDAR", "BUSINESS"].forEach(basis => ["AUTO_SCORE", "MANUAL"].forEach(mode => {
      projectConfig.progressBasis = basis; projectConfig.wbsWeightMode = mode; rebuildAll();
      const roots = wbsData.filter(t => t.level === 1), W = WBSEngine.weightedProgress(roots), want = `${f(W.plan)}/${f(W.actual)}`, at = `${basis} ${mode}`;
      const same = (where, p, a, w = want) => { if (`${f(p)}/${f(a)}` !== w) bad.push([at, where, `${f(p)}/${f(a)}`, w]); };
      const c = ExecDeck.collect(ExecDeck.week()), ms = MilestoneDeck.collect(), mail = MailReport._collect(ExecDeck.week()), base = Baseline.measure(wbsData, { baselines: [] }, day).cur;
      same("weekly report", c.m.totalPlan, c.m.totalActual); same("final report", ms.totalPlan, ms.totalAct); same("mail", mail.totalPlan, mail.totalAct); same("baseline", base.plan, base.actual);
      const sc = WBSEngine.curve([day], day)[0]; if (Math.abs(sc.plan - W.raw.p) > 0.011 || Math.abs(sc.actual - W.raw.a) > 0.011) bad.push([at, "S-curve", sc, W.raw]);
      SimpleDashboardV2.renderProgress(); const hero = document.getElementById("progressV2Root").textContent; if (!hero.includes(`${f(W.actual)}%`) || !hero.includes(`${f(W.plan)}%`)) bad.push([at, "banner", want]);
      mail.domainRows.forEach(d => { const v = WBSEngine.weightedProgress(roots.filter(t => d.subs.some(s => s.code === t.system))); same("mail " + d.domain, d.pProg, d.aProg, `${f(v.plan)}/${f(v.actual)}`); });
      const cell = new Map(ReportExporter._collectMetrics().sdlcGroups.flatMap(g => g.rows.map(r => [r[1], { r, ph: g.spec.phases }])));
      wbsData.filter(t => t.level === 1).forEach(t => { const v = WBSEngine.sysProgress(t.system), w = `${f(v.plan)}/${f(v.actual)}`, row = c.m.subsystemRows.find(r => r[1] === t.system), s = ms.subStats.find(x => x.code === t.system);
        same("weekly " + t.system, row[6], row[7], w); if (s) same("final " + t.system, s.pProg, s.aProg, w); });
      // 단계 하나에 WBS 단계 줄이 하나면 표의 칸 = 그 줄
      wbsData.filter(t => t.level === 2 && !t.isLeaf && WBSEngine.manualWOf(t) > 0).forEach(t => { const x = cell.get(t.system), i = x ? x.ph.findIndex(p => WBSEngine.phaseKey(p) === t.phaseKey) : -1;
        if (i < 0 || wbsData.filter(o => o.level === 2 && o.system === t.system && o.phaseKey === t.phaseKey).length > 1) return;
        const n = String(x.r[2 + i]).match(/[\d.]+/g); if (Math.abs(n[0] - t.pProg) > 0.11 || Math.abs(n[1] - t.aProg) > 0.11) bad.push([at, "phase " + t.system + " " + t.name, x.r[2 + i], t.pProg, t.aProg]); });
    }));
    [projectConfig.progressBasis, projectConfig.wbsWeightMode] = was;
    if (bad.length) return { n: bad.length, first: bad.slice(0, 8) };
  });
  await T("one count everywhere: requirement, VOC, defect, Action Item and deliverable counts and the subsystem status agree on screens, weekly report, mail and final report", () => {
    const bad = [], ref = projectConfig.reportDate, same = (w, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push([w, got, want]); };
    weeklyReportsData = []; rebuildAll();
    const ms = MilestoneDeck.collect(), mail = MailReport._collect(ExecDeck.week()), c = ExecDeck.collect(ExecDeck.week()), ops = SimpleDashboardV2._collectOpsData({ domain: "ALL", system: "ALL" });
    const rq = Metrics.reqStats(reqMasterData), vc = Metrics.countOf(vocData), df = Metrics.defectStats(defectData, ref), ac = Metrics.actionStats(MeetingManager.getAllActionItems(), ref);
    same("requirements", [[ms.reqN.total, ms.reqN.done], [mail.reqTot, mail.reqDoneTot], [ops.reqs.length, ops.reqDone]], Array(3).fill([rq.total, rq.done]));
    same("VOC open", [Metrics.countOf(ms.vocs).open, ops.vocOpen, CheckList.collect(null, false).vocs.length], Array(3).fill(vc.open));
    same("defects open", [ms.allDefsOpen.length, ops.defOpen], Array(2).fill(df.open));
    same("Action Items", [ops.acts.length, ops.actOpen, ops.actDelayed.length], [ac.total, ac.open, ac.late]);
    const rounds = getActiveDeliverableRounds(), dv = Metrics.delivStats(deliverablesData, rounds, ref), byRound = rounds.map(r => Metrics.delivStats(deliverablesData, [r], ref));
    same("deliverables by round add up", ["total", "done", "late"].map(k => byRound.reduce((a, x) => a + x[k], 0)), [dv.total, dv.done, dv.late]);
    ms.subStats.forEach(s => { const row = c.m.subsystemRows.find(r => r[1] === s.code); if (!row) return;
      same("status " + s.code, s.status, Metrics.sysStatus(WBSEngine.rowProgress(row).rate, c.data.delayed.filter(t => t.system === s.code).length, Metrics.rateRule(projectConfig)));
      const own = Metrics.reqProgress(reqMasterData.filter(r => r.system === s.code), wbsData.filter(t => t.isLeaf && t.system === s.code), ref), again = WBSEngine.leafProgress(wbsData.filter(t => t.isLeaf && t.system === s.code));
      const all = WBSEngine.sysProgress(s.code); if (Math.abs(again.actual - all.actual) > 0.11 || Math.abs(again.plan - all.plan) > 0.11) bad.push(["Tasks add up " + s.code, again.plan, again.actual, all.plan, all.actual]);
      if (own.total && own.p !== null && !(own.a >= 0 && own.a <= 100)) bad.push(["requirement " + s.code, own.a]); });
    if (bad.length) return { n: bad.length, first: bad.slice(0, 6) };
  });
  await T("weekly PPT S-curve: 100% of progress and of achievement at one height, achievement over the axis stops there but keeps its real number; subsystem charts carry plan, actual and rate of the reference date", () => {
    wbsData.filter(t => t.isLeaf && t.pStart <= projectConfig.reportDate).forEach(t => { t.pStart = projectConfig.projectStartDate; t.pEnd = projectConfig.projectEndDate; t.aProg = 100; }); weeklyReportsData = []; rebuildAll();
    const c = ExecDeck.collect(ExecDeck.week()), real = Metrics.f1(c.m.achieveRate), sl = ExecDeck.build(ExecDeck.week()).slides.find(x => x.name === "공정 S-커브");
    const texts = sl.els.filter(e => e.t === "text"), txt = texts.map(e => TestKit.elText(e)), same = new Set(texts.filter(e => TestKit.elText(e) === "100%").map(e => e.y.toFixed(3))).size, plot = sl.els.find(e => e.t === "poly");
    const over = sl.els.filter(e => e.t === "rect" && e.x >= plot.x - 0.1 && e.x < plot.x + plot.w && e.w < 0.12 && e.w > 0.03 && e.h > plot.h + 0.01).length;
    if (!(parseFloat(real) > Metrics.RATE_AXIS) || !txt.includes(real) || !txt.includes(`${Metrics.RATE_AXIS}%`) || over || same !== 1 || !["계획", "실적", "달성률"].every(k => txt.includes(k))) return { real, over, same, txt: txt.slice(0, 60) };
  });
  await T("a project whose plan is still 0 shows a dash for the achievement rate, not 100% - screens, weekly report, PPT, mail; a Task due today and not started is late", async () => {
    const late = wbsData.find(t => t.isLeaf), D = projectConfig.reportDate; weeklyReportsData = [];
    wbsData.filter(t => t.isLeaf).forEach(t => { t.pStart = DayUtil.addDays(D, 5); t.pEnd = DayUtil.addDays(D, 30); t.aStart = t.aEnd = ""; t.aProg = 0; }); rebuildAll();
    const wrong = [], look = (where, txt) => { const hit = String(txt).match(/(달성률?|달성)[^\d\n-]{0,12}100(\.0)?%/); if (hit) wrong.push([where, hit[0]]); };
    SimpleDashboardV2.renderProgress(); const hero = document.querySelector("#progressV2Root .hero-rate").textContent.trim();
    look("screen", document.getElementById("progressV2Root").textContent);
    const deck = ExecDeck.build(ExecDeck.week()).slides; deck.forEach(x => look("ppt " + x.name, x.els.filter(e => e.t === "text").map(e => TestKit.elText(e)).join(" ")));
    if (deck.some(x => x.els.some(e => e.t === "rect" && e.fill === "FFEDD5" && e.w < 0.2 && /S-커브/.test(x.name)))) wrong.push(["ppt", "a rate bar for a week without a plan"]);
    const m = ReportExporter._collectMetrics(), cell = m.subsystemRows.map(r => r[8]);
    const mail = MailReport.generate({}); look("mail", mail.subject + " " + mail.body);
    late.pStart = late.pEnd = D; rebuildAll();
    const st = WBSEngine.getTaskStatus(late, D).label;
    if (hero !== "-" || wrong.length || m.achieveRate !== null || cell.some(v => v !== "-") || st !== "지연") return { hero, wrong: wrong.slice(0, 6), rate: m.achieveRate, cell, st };
  });
  // 샘플을 서버판에 올린 뒤 일부 서브시스템만 저장되면 L1 가중치가 예전 값(서브시스템 비중)으로 남음 — 자동 가중치에서는 비율이라 오류가 아님
  await T("automatic weights: an L1 weight that is not 100 is no error (no badge, no red cells, same progress); manual weights still check it and are converted only when every subsystem can be saved", async () => {
    const cfg = cp(projectConfig), rows = cp(wbsData), holds = MergeTable.holds, l1 = () => wbsData.filter(t => t.level === 1), P = () => JSON.stringify(WBSEngine.projectTotals());
    let r;
    try {
      projectConfig.wbsWeightMode = "AUTO_SCORE"; rebuildAll(); const was = P(), n0 = WbsWeight.issueCount();
      l1().forEach((t, i) => { t.weight = 10 + i; }); rebuildAll();
      const auto = [WbsWeight.issueCount() - n0, WbsWeight.warnMap(wbsData).has(l1()[0]), P() === was];
      projectConfig.wbsWeightMode = "MANUAL"; delete projectConfig.weightModel; const manual = WbsWeight.check(wbsData).groups.length > 0;
      MergeTable.holds = () => false; const held = WbsWeight.migrateIfNeeded() || projectConfig.weightModel;
      MergeTable.holds = () => true; const done = WbsWeight.migrateIfNeeded() && l1()[0].weight;
      r = { auto, manual, held: held || null, done };
    } finally { MergeTable.holds = holds; projectConfig = cfg; wbsData = rows; rebuildAll(); }
    if (JSON.stringify(r) !== JSON.stringify({ auto: [0, false, true], manual: true, held: null, done: 100 })) return r;
  });
  await T("a full browser storage: restore points are cut to the newest five instead of failing (quiet write answers false)", async () => {
    const LS = Storage.prototype, real = LS.setItem, fb = AppStore._fallback, B = BackupHistoryManager, snaps = B.snapshots; let tries = 0;
    B.snapshots = [1, 2, 3, 4, 5, 6, 7].map(i => Object.assign({}, snaps[0] || { filename: "x", data: {} }, { id: "Q" + i }));
    LS.setItem = function (k, v) { if (String(k).includes(B.STORAGE_KEY) && ++tries === 1) throw new DOMException("full", "QuotaExceededError"); };
    try { AppStore._fallback = true; B.createBackupSnapshot("시험", "ALL", false); } finally { LS.setItem = real; AppStore._fallback = fb; }
    const n = B.snapshots.length; B.snapshots = snaps; AppStore.setItem(B.STORAGE_KEY, JSON.stringify(snaps));
    if (tries !== 2 || n !== 5) return { tries, n };
  });
  // 담당 서브시스템만 받은 사람: 번호가 겹치는 요약 행(그 사이 서브시스템 순서가 바뀜)이 있어도 「전체」 숫자는 모두 받은 사람과 같음
  await T("someone who only gets the own subsystem sees the same whole-project progress, S-curve, final report and Task counts as everyone", () => {
    const rows = wbsData, days = [-28, -14, 0].map(n => DayUtil.addDays(projectConfig.reportDate, n)), sys = [...new Set(rows.map(t => t.system))], mine = sys[1]; rebuildAll();
    const look = () => { const m = ReportExporter._collectMetrics(), ms = MilestoneDeck.collect(), t = WBSEngine.projectTotals();
      return JSON.stringify([Metrics.f1(t.plan), Metrics.f1(t.actual), WBSEngine.curve(days, projectConfig.reportDate).map(p => [Metrics.f1(p.plan), Metrics.f1(p.actual)]), m.subsystemRows.map(r => [r[1], r[5], r[6], r[7], r[9]]), ms.subStats.map(s => [s.code, s.delayed.length, Metrics.f1(s.aProg)])]); };
    const want = look(), lite = t => Object.assign(Object.fromEntries(PERMISSIONS.view.refLite.filter(k => k in t).map(k => [k, t[k]])), { _ref: true, _refLite: true });
    let got;
    try {
      const at = new Map(sys.map((s, i) => [s, String((i + 1) % sys.length + 1)]));   // 요약 행의 맨 앞 번호를 하나씩 밀어 내 것과 겹치게
      WbsRef.rows = rows.filter(t => t.system !== mine).map(t => Object.assign(lite(t), { id: String(t.id).replace(/^\d+/, at.get(t.system)) }));
      wbsData = cp(rows.filter(t => t.system === mine)); WBSEngine.clearRefs(); got = look();
    } finally { WbsRef.rows = []; WBSEngine.clearRefs(); wbsData = rows; rebuildAll(); }
    if (got !== want) return { got: got.slice(0, 1500), want: want.slice(0, 1500) };
  });
  await T("an actual set back to 0% clears the actual start; dates typed in the same edit stay", () => {
    const run = (row, was) => { const t = Object.assign({ id: "9", isLeaf: true, aStart: "", aEnd: "" }, row); fillActualDates(t, was); return [t.aStart, t.aEnd]; }, was = { aProg: 100, aStart: "2027-01-04", aEnd: "2027-01-08" };
    const r = [run({ aProg: 0, aStart: was.aStart, aEnd: was.aEnd }, was), run({ aProg: 0, aStart: "2027-01-05" }, was), run({ aProg: 50, aStart: was.aStart, aEnd: was.aEnd }, was)];
    if (JSON.stringify(r) !== JSON.stringify([["", ""], ["2027-01-05", ""], ["2027-01-04", ""]])) return r;
  });
  await T("blank actual dates are filled with the 기준일 and told once; typed dates stay", async () => {
    const seen = [], toast = window.showToast, D = projectConfig.reportDate; window.showToast = m => { seen.push(String(m)); };
    const a = { id: "8", isLeaf: true, aProg: 100, pStart: DayUtil.addDays(D, -30), pEnd: DayUtil.addDays(D, 5) }, b = { id: "9", isLeaf: true, aProg: 50, aStart: "2027-01-02" };
    try { fillActualDates(a); fillActualDates(b); await wait(30); } finally { window.showToast = toast; }
    const r = [a.aStart === D, a.aEnd === D, b.aStart, seen.filter(m => m.includes("기준일")).length]; if (JSON.stringify(r) !== JSON.stringify([true, true, "2027-01-02", 1])) return r;
  });
  await T("a Task without planned dates is left out everywhere and marked in the WBS; a phase without a schedule too, until its weight is 0 (typed in the WBS, kept when weights are matched)", async () => {
    const rows = cp(wbsData), N = () => WBSEngine.tasksOf(wbsData).length, chip = id => { const e = document.getElementById(id); return e.hidden ? "" : e.textContent; }, out2 = [];
    try {
      GShell.go("tab-wbs"); await wait(200);
      const sys = subsystemsMeta.map(s => s.name).find(n => wbsData.filter(t => t.system === n && t.level === 2).length > 2 && WBSEngine.phasesOfSystem(n).length), n0 = N(), P = wbsData.filter(t => t.system === sys && t.level === 2)[1], kids = wbsData.filter(t => t.isLeaf && String(t.id).startsWith(P.id + "."));
      kids[0].pEnd = ""; rebuildAll(); renderWbsTable(); out2.push([n0 - N(), chip("wbsNoPlanErrChip").includes("1"), WBSEngine.getTaskStatus(kids[0], projectConfig.reportDate).code]);
      kids.forEach(t => { t.pStart = t.pEnd = ""; }); rebuildAll(); out2.push([P.pStart, P.pProg, P.aProg, WBSEngine.noPlan(P)]);
      const i = wbsData.indexOf(P); WbsWeight.setPhase(i, "0"); out2.push([P.weight, WBSEngine.noPlan(P), P._adjPct]);
      WbsWeight.linkPhases([sys]); out2.push([P.weight, [...WbsWeight.phaseIssues(wbsData).keys()].includes(P)]);
      WbsWeight.setPhase(i, "5"); out2.push(P.weight > 0);
      const l1 = wbsData.filter(t => t.system === sys && t.level === 1)[0], D = projectConfig.reportDate;
      wbsData = wbsData.filter(t => t.system !== sys || t.level <= 2); wbsData.filter(t => t.system === sys && t.level === 2).forEach((t, k) => { Object.assign(t, { pStart: DayUtil.addDays(D, k ? 1 : -9), pEnd: DayUtil.addDays(D, k ? 10 : 0), aProg: k ? 0 : 100, aStart: k ? "" : D, aEnd: k ? "" : D }); });
      rebuildAll(); const v = WBSEngine.sysProgress(sys), c = WBSEngine.curve([D, DayUtil.addDays(D, 10)], D, sys); out2.push([v.plan > 0 && v.rate === 100, Math.abs(c[0].plan - v.raw.p) < 0.011, c[1].plan, l1.pEnd === DayUtil.addDays(D, 10)]);
    } finally { wbsData = rows; rebuildAll(); }
    if (JSON.stringify(out2) !== JSON.stringify([[1, true, "none"], ["", 0, 0, true], [0, false, 0], [0, false], true, [true, true, 100, true]])) return out2;
  });
  await T("the plan → actual preview counts without filling or telling; ⚡ on a Task without dates or not behind says so", async () => {
    const t = leaf(), was = cp(t), said = [], toast = window.showToast, ask = window.openConfirmDialog, D = projectConfig.reportDate; let asked = 0;
    window.showToast = m => { said.push(String(m)); }; window.openConfirmDialog = () => { asked++; };
    try {
      Object.assign(t, { pStart: DayUtil.addDays(D, -9), pEnd: DayUtil.addDays(D, -1), aProg: 0, aStart: "", aEnd: "" }); rebuildAll(); said.length = 0;
      fillActualFromPlan(); await wait(60); const a = [asked, said.filter(m => m.includes("기준일")).length, t.aProg, t.aStart]; said.length = 0;
      t.aProg = 100; t.aStart = t.pStart; t.aEnd = t.pEnd; rebuildAll(); fillRowActualFromPlan(wbsData.indexOf(t)); t.pEnd = ""; t.aProg = 10; t.aEnd = ""; rebuildAll(); fillRowActualFromPlan(wbsData.indexOf(t));
      const r = a.concat(said.filter(m => m.includes("바뀐 것이 없습니다")).length, said.filter(m => m.includes("계획 일정이 없어")).length, t.aProg); if (JSON.stringify(r) !== JSON.stringify([1, 0, 0, "", 1, 1, 10])) return r;
    } finally { window.showToast = toast; window.openConfirmDialog = ask; Object.keys(t).forEach(k => delete t[k]); Object.assign(t, was); rebuildAll(); }
  });
  await T("a Task without dates has no Gantt bar, weight sum, weight warning or predecessor warning; a done Task without a finish date is done up to the 기준일 in the Gantt", () => {
    const rows = cp(wbsData), D = projectConfig.reportDate;
    try {
      const P = wbsData.find(x => x.level > 1 && WBSEngine.tasksOf(wbsData).filter(t => t.isLeaf && String(t.id).startsWith(x.id + ".")).length > 2), kids = wbsData.filter(t => t.isLeaf && String(t.id).startsWith(P.id + ".")), t = kids[0];
      t.pEnd = ""; t.weightScore = 99; t.pred = kids[1].id; rebuildAll(); gantt();
      const r = [WBSEngine.scoreIssues(wbsData).has(t), WBSEngine.predWarnings(wbsData).has(t)], s = Object.assign({}, kids[1], { aStart: DayUtil.addDays(D, -5), aEnd: "", aProg: 100 }), span = GanttRenderer.actualSpan(s, D);
      const w = P._sumWeight; if (w !== undefined && w > 99) r.push("sum " + w);
      if (JSON.stringify(r.concat(span)) !== JSON.stringify([false, false, DayUtil.addDays(D, -5), D, true])) return r.concat(span);
    } finally { wbsData = rows; rebuildAll(); }
  });
  await T("the last phase of a subsystem cannot be set to weight 0; 「일정 없음」 counts a phase once and its button shows exactly those rows", () => {
    const rows = cp(wbsData);
    try {
      const sys = subsystemsMeta.map(s => s.name).find(n => wbsData.filter(t => t.system === n && t.level === 2).length > 1 && WBSEngine.phasesOfSystem(n).length), ph = () => wbsData.filter(t => t.system === sys && t.level === 2), n = ph().length;
      for (let i = 0; i < n; i++) WbsWeight.setPhase(wbsData.indexOf(ph()[i]), "0");
      const left = ph().filter(t => WBSEngine.manualWOf(t) > 0).length, off = ph().find(t => WBSEngine.manualWOf(t) === 0), on = ph().find(t => WBSEngine.manualWOf(t) > 0), of = p => wbsData.filter(t => t.isLeaf && String(t.id).startsWith(p.id + "."));
      const n0 = WBSEngine.noPlanRows(wbsData).length; of(off).forEach(t => { t.pEnd = ""; }); rebuildAll(); const n1 = WBSEngine.noPlanRows(wbsData).length;   // 하지 않는 단계 아래는 세지 않음
      of(on).forEach(t => { t.pEnd = ""; }); rebuildAll(); const list = WBSEngine.noPlanRows(wbsData), k = of(on).length;
      GShell.go("tab-wbs"); renderWbsTable(); document.getElementById("wbsNoPlanErrChip").click(); const shown = WbsVirtual.items.filter(x => x.row.isLeaf).length; WbsStatusChips.set("ALL");
      const r = [left, n1 - n0, list.length - n0, shown]; if (JSON.stringify(r) !== JSON.stringify([1, 0, k, list.filter(t => t.isLeaf).length])) return [r, k, n0];
    } finally { wbsData = rows; rebuildAll(); }
  });
  await T("the PPT S-curve is the screen's S-curve — saved reports do not bend it", () => {
    const wk = WeeklyReportManager.findWeekForDate(projectConfig.reportDate), keepR = weeklyReportsData, c = ExecDeck.collect(wk.weekNum), a = ExecDeck.scurve(c), ends = ExecDeck._weekEnds(a.weeks);
    const scr = WBSEngine.curve(ends, c.data.reportDate), bad = a.actual.findIndex((v, i) => i < a.last && Math.abs(v - scr[i].actual) > 0.011);
    try { weeklyReportsData = [{ id: "x", status: "DONE", scope: "ALL", weekNo: wk.weekNum - 2, endDate: ends[a.last - 2], snapshot: { metrics: { totalActual: 99 } } }]; const b = ExecDeck.scurve(c); if (bad >= 0 || JSON.stringify(a.actual) !== JSON.stringify(b.actual)) return { bad, a: a.actual, b: b.actual }; } finally { weeklyReportsData = keepR; }
  });
  await T("a reversed actual finish is saved but told on [Save]", async () => {
    const t = leaf(), seen = [], toast = window.showToast; Object.assign(t, { aStart: "2027-01-10", aEnd: "2027-01-05", aProg: 100 }); Partition.touch(); window.showToast = m => { seen.push(String(m)); };
    let r; try { r = await save({ notify: true }); } finally { window.showToast = toast; }
    if (!r.ok || !seen.some(m => m.includes("실제 종료일이 실제 시작일보다 빠른"))) return [r, seen];
  });
  DataRegistry.KEYS.forEach(k => { if (keep[k] !== null) DataRegistry.set(k, keep[k]); });
  rebuildAll(); await save(); await wait(200);
  return out;
};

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

  // 받은 파일 적용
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
  DataRegistry.KEYS.forEach(k => { if (keep[k] !== null) DataRegistry.set(k, keep[k]); });
  rebuildAll(); await save(); await wait(200);
  return out;
};

// 대형 시험 자료 2단계: make_large_sample.js 결과를 배포본에 가져와 주간보고 2년치(작성 완료 · 작성 시점 자료 포함)를 만들고
// 앱의 프로젝트 JSON 형식으로 내보냄 — node tools/make_large_sample_app.js <make_large_sample 결과.json> <내보낼.json> [--probe]
//  --probe: 주간보고 한 주만 만들어 크기만 보고 끝냄
"use strict";
const path = require("path"), fs = require("fs");
const ROOT = path.join(__dirname, "..");
const { chromium } = require("playwright");
const { startStatic } = require(path.join(ROOT, "tools/measure_speed.js"));
const RAW = process.argv[2], OUT = process.argv[3], PROBE = process.argv.includes("--probe");
const NAME = JSON.parse(fs.readFileSync(RAW, "utf8")).projectName;
(async () => {
  const srv = await startStatic();
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true })).newPage();
  const errs = []; page.on("pageerror", e => errs.push(e.message));
  page.on("console", m => { if (m.type() === "error") errs.push("console: " + m.text()); });
  const login = async (pwd, pid) => {
    if (pid) await page.selectOption("#inputLoginProject", pid).catch(() => {});
    await page.fill("#inputSecurityEmpNo", "admin"); await page.fill("#inputSecurityPassword", pwd);
    await page.click("#btnLockSubmit"); await page.waitForTimeout(1300);
    if (await page.$eval("#pwdChangeFormPane", e => getComputedStyle(e).display !== "none").catch(() => false)) {
      await page.fill("#pcNewPwd", "Mfg2027x!"); await page.fill("#pcNewPwd2", "Mfg2027x!");
      await page.click('#pwdChangeFormPane [data-click="AuthManager.changePasswordFromLogin"]'); await page.waitForTimeout(900);
    }
  };
  await page.goto(srv.url); await page.waitForTimeout(1500);
  await page.evaluate(() => { AppStore.setItem(AuthManager.STORAGE_POLICY_KEY, "STARTUP_ONLY"); AuthManager.openLogin(); });
  await login("1234");
  await page.setInputFiles("#simpleProjectJsonInput", RAW);
  await page.waitForTimeout(2500);
  await page.evaluate(() => { try { closePromptDialog(true); } catch (e) {} }); await page.waitForTimeout(1500);
  const list = await page.evaluate(() => ProjectContext.localList());
  console.log("projects", JSON.stringify(list.map(x => [x.id, x.name])));
  const pid = list.find(x => x.name === NAME).id;
  if (await page.evaluate(() => ProjectContext.current) !== pid) { await page.evaluate(pid => ProjectManager.switchTo(pid), pid); await page.waitForTimeout(3000); }
  if (await page.evaluate(() => document.getElementById("securityLockOverlay").style.display !== "none")) await login("Mfg2027x!", pid);
  await page.waitForTimeout(1000);
  console.log(await page.evaluate(() => JSON.stringify({ cur: ProjectContext.current, wbs: wbsData.length, ref: projectConfig.reportDate, user: AuthManager.getCurrentUser().empNo, l1: wbsData.filter(t => +t.level === 1).map(t => t.system + " " + t.pProg + "/" + t.aProg) })));
  // 주간보고: 프로젝트 시작 주 ~ 기준 주 앞 주까지 작성 완료(그 주에 일정이 있는 서브시스템 + 종합), 이번 주는 종합만 작성 중
  //  작성 시점 자료(스냅샷)는 그 주의 끝 날을 기준일로 놓고 찍음
  const res = await page.evaluate(async probe => {
    const t0 = performance.now();
    const weeks = WeeklyReportManager.getAllWeeks();
    const cur = WeeklyReportManager.findWeekForDate(projectConfig.reportDate);
    const idx = weeks.findIndex(w => w.startDate === cur.startDate);
    const orig = projectConfig.reportDate, out = [];
    const span = {}; wbsData.filter(t => +t.level === 1).forEach(t => { span[t.system] = [t.pStart, t.pEnd]; });
    const from = probe ? idx - 1 : 0;
    for (let i = from; i <= idx; i++) {
      const w = weeks[i], last = i === idx && orig < projectConfig.projectEndDate;   // 끝난 사업(기준일 = 종료일)은 마지막 주도 작성 완료
      const active = subsystemsMeta.map(s => s.code).filter(c => span[c] && span[c][0] <= w.endDate && span[c][1] >= w.startDate);
      const scopes = last ? [["ALL", ""]] : active.map(c => ["SYS", c]).concat([["ALL", ""]]);
      for (const [scope, val] of scopes) {
        const rep = WeeklyReportManager.buildReport(w, scope, val);
        rep.author = scope === "ALL" ? "한도윤 수석PM" : (subsystemsMeta.find(s => s.code === val) || {}).pm || rep.author;
        const LIM = WeeklyReportManager.MAX_REPORT_CHARS - 1500;
        while (WeeklyReportManager.reportSize(rep) > LIM && rep.nextWeekTasks.length > 10) rep.nextWeekTasks.pop();
        while (WeeklyReportManager.reportSize(rep) > LIM) { const k = rep.currentWeekTasks.map(t => +t.aProg === 100).lastIndexOf(true); if (k < 0) break; rep.currentWeekTasks.splice(k, 1); }
        if (!last) {
          rep.status = "DONE"; rep.revision = 1;
          rep.updatedAt = w.endDate + " 17:30:00"; rep.updatedBy = "admin";
          projectConfig.reportDate = w.endDate < orig ? w.endDate : orig;
          rep.snapshot = WeeklyExport.takeSnapshot(rep);
          projectConfig.reportDate = orig;
        }
        weeklyReportsData.push(rep);
        out.push(JSON.stringify(rep).length);
      }
    }
    const t1 = performance.now();
    const total = out.reduce((a, b) => a + b, 0);
    const r = probe ? { ok: true } : await SyncManager.save(["weeklyReportsData"], { notify: false });
    return { reports: out.length, totalMB: +(total / 1048576).toFixed(1), avgKB: Math.round(total / out.length / 1024), maxKB: Math.round(Math.max(...out) / 1024), buildSec: +((t1 - t0) / 1000).toFixed(1), saveSec: +((performance.now() - t1) / 1000).toFixed(1), saved: r.ok || r.nothing };
  }, PROBE);
  console.log(JSON.stringify(res));
  if (PROBE) { await browser.close(); srv.stop(); return; }
  // 저장 뒤 화면이 다시 열리는 경우가 있어(큰 자료) 다시 들어가 저장된 자료를 내보냄
  let payload = null;
  for (let attempt = 0; attempt < 3 && !payload; attempt++) {
    try {
      await page.waitForTimeout(3000);
      if (await page.evaluate(() => document.getElementById("securityLockOverlay").style.display !== "none").catch(() => false)) await login("Mfg2027x!", pid);
      await page.waitForTimeout(2000);
      console.log("after save:", await page.evaluate(() => JSON.stringify({ cur: ProjectContext.current, weekly: weeklyReportsData.length, wbs: wbsData.length })));
      // 큰 자료는 한 번에 넘기면 페이지가 끊김 — 페이지 안에서 글로 만든 뒤 8MB 씩 받음
      const len = await page.evaluate(() => { const pl = SaveFolder.payload(); pl.exportedBy = "sample"; pl.projectId = ""; window.__plText = JSON.stringify(pl); return window.__plText.length; });
      let text = "";
      for (let at = 0; at < len; at += 8e6) text += await page.evaluate(([a, b]) => window.__plText.slice(a, b), [at, at + 8e6]);
      payload = text;
    } catch (e) { console.log("retry export:", e.message.split("\n")[0]); }
  }
  fs.writeFileSync(OUT, payload);
  console.log(`saved ${OUT} (${(payload.length / 1048576).toFixed(1)} MB)`);
  console.log("errors", errs.length, errs.slice(0, 5));
  await browser.close(); srv.stop();
})().catch(e => { console.error(e); process.exit(1); });

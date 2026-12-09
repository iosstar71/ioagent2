// 제조 샘플 2단계: make_mfg_sample.js 가 만든 JSON 을 배포본에 가져와 주간보고(작성 시점 자료 포함)를 만들고
// 앱의 프로젝트 JSON 형식으로 내보냄 — node tools/make_mfg_sample_app.js <make_mfg_sample 결과.json> <내보낼.json>
"use strict";
const path = require("path"), fs = require("fs");
const ROOT = path.join(__dirname, "..");
const { chromium } = require("playwright");
const { startStatic } = require(path.join(ROOT, "tools/measure_speed.js"));
const RAW = process.argv[2], OUT = process.argv[3];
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
  const pid = list.find(x => /제조 샘플/.test(x.name)).id;
  if (await page.evaluate(() => ProjectContext.current) !== pid) { await page.evaluate(pid => ProjectManager.switchTo(pid), pid); await page.waitForTimeout(3000); }
  if (await page.evaluate(() => document.getElementById("securityLockOverlay").style.display !== "none")) await login("Mfg2027x!", pid);
  await page.waitForTimeout(1000);
  console.log(await page.evaluate(() => JSON.stringify({ cur: ProjectContext.current, wbs: wbsData.length, ref: projectConfig.reportDate, user: AuthManager.getCurrentUser().empNo, l1: wbsData.filter(t => +t.level === 1).map(t => t.system + " " + t.pProg + "/" + t.aProg) })));
  // 주간보고: 기준 주 앞 3주는 작성 완료(서브시스템 8 + 전체), 이번 주는 전체만 작성 중
  const res = await page.evaluate(async () => {
    const weeks = WeeklyReportManager.getAllWeeks();
    const cur = WeeklyReportManager.findWeekForDate(projectConfig.reportDate);
    const idx = weeks.findIndex(w => w.startDate === cur.startDate);
    const out = [];
    const orig = projectConfig.reportDate;
    for (let k = 3; k >= 0; k--) {
      const w = weeks[idx - k];
      const scopes = k ? subsystemsMeta.map(s => ["SYS", s.code]).concat([["ALL", ""]]) : [["ALL", ""]];
      for (const [scope, val] of scopes) {
        const rep = WeeklyReportManager.buildReport(w, scope, val);
        rep.author = scope === "ALL" ? "한도윤 수석PM" : (subsystemsMeta.find(s => s.code === val) || {}).pm || rep.author;
        // 크기 한도(32,000자)를 넘으면 차주 계획 · 금주 실적에서 끝난 항목부터 덜어냄 (PM 이 손으로 줄이는 것과 같음)
        const LIM = WeeklyReportManager.MAX_REPORT_CHARS - 1500;
        while (WeeklyReportManager.reportSize(rep) > LIM && rep.nextWeekTasks.length > 10) rep.nextWeekTasks.pop();
        while (WeeklyReportManager.reportSize(rep) > LIM) { const i = rep.currentWeekTasks.map(t => +t.aProg === 100).lastIndexOf(true); if (i < 0) break; rep.currentWeekTasks.splice(i, 1); }
        if (k) {
          rep.status = "DONE"; rep.revision = 1;
          rep.updatedAt = w.endDate + " 17:30:00"; rep.updatedBy = "admin";
          rep.snapshot = WeeklyExport.takeSnapshot(rep);
        }
        const i = weeklyReportsData.findIndex(r => r.id === rep.id);
        if (i >= 0) weeklyReportsData[i] = rep; else weeklyReportsData.push(rep);
        out.push([w.label, scope, val, rep.status]);
      }
    }
    projectConfig.reportDate = orig;
    const r = await SyncManager.save(["weeklyReportsData"], { notify: false });
    const sizes = weeklyReportsData.map(r => r.weekLabel + ":" + (r.scope||"") + (r.scopeValue||"") + "=" + WeeklyReportManager.reportSize(r)); return { sizes: sizes.filter(x => +x.split("=")[1] > 20000), n: out.length, sample: out.slice(0, 2), last: out[out.length - 1], save: r, weekKeys: Object.keys(weeks[idx]) };
  });
  console.log(JSON.stringify(res));
  const payload = await page.evaluate(() => SaveFolder.payload());
  payload.exportedBy = "sample"; payload.projectId = "";
  fs.writeFileSync(OUT, JSON.stringify(payload, null, 1));
  console.log("errors", errs.length, errs.slice(0, 5));
  await browser.close(); srv.stop();
})().catch(e => { console.error(e); process.exit(1); });

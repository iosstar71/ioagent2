// =============================================================================
// PPT 장표 요소 비교 (주간보고 PPT · 종합보고서) — 장표 구조를 바꿀 때 결과물이 그대로인지 확인
//   node tools/tests/deck_snapshot.js --save <f.json>   → 고친 뒤  --check <f.json>
//  샘플 프로젝트(중간 시점)를 열어 주간보고 PPT(디자인 × 로드맵 모양, 모든 장표 · 투입 인력 포함, 최근 두 주)와
//  종합보고서(착수 · 중간 · 완료 × 첫 테마)를 만들어 장표마다 요소(글상자 · 도형 · 표의 위치 · 크기 · 글) 를 비교
// =============================================================================
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net");
const { spawn, execFileSync } = require("child_process");
const ROOT = path.join(__dirname, "..", ".."), PY = process.platform === "win32" ? "python" : "python3";
const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i === -1 ? "" : args[i + 1]; };
const SAVE = opt("--save"), CHECK = opt("--check"), CAPTURE = opt("--capture"), SIZES = opt("--sizes");
// --sizes <폴더>: 주간보고 PPT 를 A4 · 16:9 로 모든 장표를 그려 장마다 캡처 + 배치 점검(layoutIssues) 건수
if (!SAVE && !CHECK && !CAPTURE && !SIZES) { console.error("usage: node tools/tests/deck_snapshot.js --save|--check <f.json> | --capture <폴더>"); process.exit(1); }
// --capture: 주간보고 PPT 와 종합보고서(중간)에 함께 있는 장표를 나란히 그림 (같은 장표를 한 벌로 합칠 때 기준 모양 고르기)
const PAIRS = [["종합 진척 현황", "종합 대시보드"], ["추진 로드맵", "마스터 로드맵"], ["요구사항 · VOC · 결함 현황", "요구사항·VOC·결함"],
  ["지연·현안·마일스톤", "지연·리스크·의사결정"], ["투입 인력 현황", "투입 인력 현황 (계획 · 실적)"], ["[MES] 주간보고", "상세-MES"]];
const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "deck_")), app = path.join(tmp, "pprjmgmt");
  fs.mkdirSync(app);
  fs.readdirSync(ROOT).filter(f => f === "static" || /\.html$/.test(f)).forEach(f => fs.symlinkSync(path.join(ROOT, f), path.join(app, f)));
  fs.unlinkSync(path.join(app, "index.html"));
  execFileSync(PY, [path.join(ROOT, "tools", "edition.py"), "render", "standalone", path.join(app, "index.html")], { stdio: "ignore" });
  const port = await freePort();
  const srv = spawn(PY, ["-m", "http.server", String(port), "--bind", "127.0.0.1"], { cwd: tmp, stdio: "ignore" });
  await new Promise(r => setTimeout(r, 1200));
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.addInitScript({ path: path.join(__dirname, "e2e", "test_kit.js") });
  const errs = [];
  page.on("pageerror", e => errs.push(e.message));
  await page.addInitScript(() => {
    const RealDate = Date, base = new RealDate("2027-06-04T12:00:00").getTime(), start = RealDate.now();
    class FixedDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(base + (RealDate.now() - start)); } static now() { return base + (RealDate.now() - start); } }
    window.Date = FixedDate;
  });
  await page.goto(`http://127.0.0.1:${port}/pprjmgmt/index.html`); await page.waitForTimeout(1500);
  await page.fill("#inputSecurityEmpNo", "admin"); await page.fill("#inputSecurityPassword", "1234"); await page.click("#btnLockSubmit"); await page.waitForTimeout(1300);
  if (await page.$eval("#pwdChangeFormPane", e => getComputedStyle(e).display !== "none").catch(() => false)) {
    await page.fill("#pcNewPwd", "Pmadmin2026x"); await page.fill("#pcNewPwd2", "Pmadmin2026x");
    await page.click('#pwdChangeFormPane [data-click="AuthManager.changePasswordFromLogin"]'); await page.waitForTimeout(1500);
  }
  await page.evaluate(() => SampleProject.add()); await page.waitForTimeout(300); await page.evaluate(() => closePromptDialog(true)); await page.waitForTimeout(1200);
  await page.evaluate(async () => { const x = ProjectContext.localList().find(x => /샘플/.test(x.name)); if (x) await ProjectManager.switchTo(x.id); }); await page.waitForTimeout(2500);

  const out = await page.evaluate(async () => {
    const r2 = v => typeof v === "number" ? Math.round(v * 1000) / 1000 : v;
    const norm = deck => deck.slides.map(sl => ({ name: sl.name || "", els: (sl.els || []).map(e => JSON.parse(JSON.stringify(e, (k, v) => r2(v)))) }));
    const res = {};
    const orig = ExecDeck.options.bind(ExecDeck), all = ExecDeck.SECTIONS.map(s => s.k);
    const wk = ExecDeck.week();
    const weeks = wk ? [wk.weekNum !== undefined ? wk.weekNum : wk, (wk.weekNum !== undefined ? wk.weekNum : wk) - 1] : [];
    for (const d of ExecDeck.DESIGNS) for (const rs of ExecDeck.ROADMAP_STYLES) {
      ExecDeck.options = () => Object.assign(orig(), { design: d.id, roadmapStyle: rs.id, preset: "custom", sections: all });
      for (const w of weeks) {
        if (!BodyLoad.weekReady(w)) await BodyLoad.week(w);
        const deck = ExecDeck.build(w);
        if (deck) res[`weekly:${d.id}:${rs.id}:W${w}`] = norm(deck);
      }
    }
    ExecDeck.options = orig;
    for (const t of MilestoneDeck.TYPES) { const deck = MilestoneDeck.build(t.id, MilestoneDeck.THEMES[0].id); res[`milestone:${t.id}`] = norm(deck); }
    return res;
  });
  if (CAPTURE) {
    fs.mkdirSync(CAPTURE, { recursive: true });
    const htmls = await page.evaluate(pairs => {
      const wk = ExecDeck.week(), w = wk && wk.weekNum !== undefined ? wk.weekNum : wk;
      const weekly = ExecDeck.build(w), ms = MilestoneDeck.build("midterm", MilestoneDeck.THEMES[0].id);
      const one = (deck, name, wide) => {
        const sl = deck.slides.find(x => x.name === name);
        if (!sl) return "";
        const d = Object.assign({}, deck, { slides: [sl], nativeA4: true, opt: deck.opt || { design: ExecDeck.options().design }, c: Object.assign({ docNo: "" }, deck.c) });
        const h = ExecDeck.toHtml(d);
        return h.replace("width: 1040px;", wide ? "width: 1280px;" : "width: 1040px;");
      };
      return pairs.map(([a, b]) => [one(weekly, a, false), one(ms, b, true)]);
    }, PAIRS);
    const shot = await (await browser.newContext({ viewport: { width: 1320, height: 800 }, deviceScaleFactor: 1 })).newPage();
    for (let i = 0; i < htmls.length; i++) for (let j = 0; j < 2; j++) {
      if (!htmls[i][j]) continue;
      await shot.setContent(htmls[i][j]); await shot.waitForTimeout(200);
      const el = await shot.$("section.slide");
      await el.screenshot({ path: path.join(CAPTURE, `${i + 1}_${j ? "milestone" : "weekly"}.png`) });
    }
    console.log(`[OK] captured ${htmls.length} pairs -> ${CAPTURE}`);
  }
  if (SIZES) {
    fs.mkdirSync(SIZES, { recursive: true });
    const res = await page.evaluate(() => {
      const orig = ExecDeck.options.bind(ExecDeck), all = ExecDeck.SECTIONS.map(s => s.k), wk = ExecDeck.week(), w = wk && wk.weekNum !== undefined ? wk.weekNum : wk;
      const out = {};
      ["a4", "wide"].forEach(size => {
        ExecDeck.options = () => Object.assign(orig(), { size, preset: "custom", sections: all });
        const deck = ExecDeck.build(w);
        out[size] = { issues: TestKit.layoutIssues(deck), htmls: deck.slides.map(sl => ExecDeck.toHtml(Object.assign({}, deck, { slides: [sl] }))) };
      });
      ExecDeck.options = orig;
      return out;
    });
    const shot = await (await browser.newContext({ viewport: { width: 1320, height: 800 }, deviceScaleFactor: 1 })).newPage();
    for (const size of ["a4", "wide"]) {
      console.log(`${size}: ${res[size].htmls.length} slides, layout issues ${res[size].issues.length}`, JSON.stringify(res[size].issues.slice(0, 8)));
      for (let i = 0; i < res[size].htmls.length; i++) {
        await shot.setContent(res[size].htmls[i]); await shot.waitForTimeout(100);
        await (await shot.$("section.slide")).screenshot({ path: path.join(SIZES, `${size}_${String(i + 1).padStart(2, "0")}.png`) });
      }
    }
  }
  await browser.close(); srv.kill();
  if (errs.length) { console.error("[FAIL] page errors:", errs.slice(0, 3)); process.exit(1); }
  const keys = Object.keys(out);
  if (!SAVE && !CHECK) return;
  if (SAVE) { fs.writeFileSync(SAVE, JSON.stringify(out)); console.log(`[OK] saved ${keys.length} decks (${keys.reduce((n, k) => n + out[k].length, 0)} slides) -> ${SAVE}`); return; }
  const base = JSON.parse(fs.readFileSync(CHECK, "utf8")), bad = [];
  Object.keys(base).forEach(k => {
    const a = base[k], b = out[k];
    if (!b) return bad.push(`${k}: missing`);
    if (a.length !== b.length) return bad.push(`${k}: slides ${a.length} -> ${b.length}`);
    a.forEach((s, i) => { const x = JSON.stringify(s), y = JSON.stringify(b[i]); if (x !== y) bad.push(`${k}: slide ${i + 1} [${s.name}] differs`); });
  });
  if (bad.length) { console.log(`[FAIL] ${bad.length} differences:\n   - ` + bad.slice(0, 40).join("\n   - ")); process.exit(1); }
  console.log(`[OK] all ${keys.length} decks are the same`);
})().catch(e => { console.error(e); process.exit(1); });

// =============================================================================
// 영어 화면 검사 — 화면에 나오는 한국어 문구가 영어 사전(i18n-en.js)에 있는지 소스 전체에서 찾음
//   node tools/check_i18n.js [--list] [파일이름 일부]      (E2E 가 함께 돌림, 없는 문구가 하나라도 있으면 실패)
//  - 화면 조각(partials) · 화면을 그리는 JS 글(HTML 조각 · title · placeholder) · 알림 · 확인 창 · I18N.tf 틀
//  - 실제 번역 엔진(I18N._lookup)으로 확인 — ${값} 자리에는 숫자 · 이름을 넣어 봄
//  - 한국어 그대로 두는 것: 보고서 파일(PPT · 엑셀 · 워드 · 메일) 안의 글, 자료 값. 그 줄에 「i18n-ok: 이유」
// Console output is English (shared tool rule).
// =============================================================================
const fs = require("fs"), path = require("path"), vm = require("vm"), cp = require("child_process");
const ROOT = path.join(__dirname, "..");
let ts;
try { ts = require("typescript"); } catch (e) {
  try { ts = require(path.join(cp.execSync("npm root -g").toString().trim(), "typescript")); } catch (e2) { console.log("[SKIP] typescript is not installed"); process.exit(0); }
}
const args = process.argv.slice(2), LIST = args.includes("--list"), ONLY = args.find(a => !a.startsWith("--")) || "";
const KO = /[가-힣]/;

// 실제 엔진
const box = { console, window: {}, document: {}, NodeFilter: {}, WeakMap, AppStore: {}, APP_CONFIG: {} };
vm.createContext(box);
for (const f of ["i18n-en.js", "i18n.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, "static/js/common", f), "utf-8"), box);
box.OwnText._set = new Set(); box.OwnText._at = Infinity;   // no project data here: only texts of the program
const I18N = vm.runInContext("I18N.lang = 'en'; I18N", box), DICT = vm.runInContext("I18N_EN", box);

// 파일(보고서 · 엑셀 …)에 쓰는 글은 한국어 — 화면이 아닌 소스
const FILE_ONLY = /(^|\/)(i18n-en|i18n|sample-snapshot|sample-timeline|initial-data|app-config|legal-text|icons|embed-[\w-]*|deck-(kit|roadmap|slides-\w+)|milestone-(slides|sections|deck)|mail-report|html-weekly-report|docx-builder|meeting-export|excel-format|excel-sync|excel-sheets?|xlsx-template|pptx-template|report-exporter|weekly-export-word|wbs-presets|migrate|datasets|report-viewer-template)\.js$/;
const DIRS = ["static/js", "workgroup/webapp/static/js"];
const files = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? files(path.join(dir, d.name)) : d.name.endsWith(".js") ? [path.join(dir, d.name)] : []);

const missing = new Map();
const miss = (text, where, kind) => { const k = kind + "|" + text; if (!missing.has(k)) missing.set(k, { text, kind, where: [] }); missing.get(k).where.push(where); };
const HOLE = "\u0001";
const known = (text, message) => {
  const s = text.replace(/\s+/g, " ").trim();
  if (!KO.test(s) || Object.prototype.hasOwnProperty.call(DICT.exact, s)) return true;   // 사전에 있으면 정한 것 (언어 이름은 한국어로 둠)
  if (!s.includes(HOLE)) { const r = I18N.t(s, message); return !KO.test(r); }
  // 값 자리: 숫자 · 이름 · 날짜를 넣어 보고, 하나라도 온전히 번역되면 있는 것
  return ["3", "Aa", "2027-01-02", "30%", ""].some(v => { const t = s.split(HOLE).join(v).replace(/\s+/g, " ").trim(); return !KO.test(I18N.t(t, message)); });
};
const unent = s => s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
// HTML 조각 → 글 마디 · 속성
function html(src, where) {
  const s = src.replace(/<!--[\s\S]*?-->/g, "").replace(/<(style|script|code|pre|textarea)\b[^>]*>[\s\S]*?<\/\1>/gi, "<i></i>");
  const skipTag = /<(\w+)[^>]*data-i18n-skip[^>]*>[^<]*/g;
  for (const m of s.matchAll(/\b(title|placeholder|aria-label)="([^"]*)"/g)) if (!known(unent(m[2]))) miss(unent(m[2]).replace(/\s+/g, " ").trim(), where, "attr");
  const body = s.replace(skipTag, "<$1>");
  const parts = body.split(/<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^<>"'])*>/);
  parts.forEach((p, i) => {
    // 잘린 태그의 나머지(`… class="x">글`)는 > 뒤만 글
    const cut = i === 0 && /["'\w\u0001]>/.test(p) ? p.slice(p.indexOf(">") + 1) : i === parts.length - 1 && /<\w[^>]*$/.test(p) ? p.slice(0, p.lastIndexOf("<")) : p;
    const t = unent(cut).replace(/\s+/g, " ").trim();
    if (!t || !KO.test(t)) return;
    if (!known(t)) return miss(t, where, "text");
    // 가운데 이모지가 아이콘으로 바뀌면 글이 나뉨 — 나뉜 조각도
    t.split(new RegExp(I18N._EMO_G.source, "g")).forEach(x => { if (x.trim() !== t && !known(x)) miss(x.trim(), where, "piece"); });
  });
}

// ---- 화면 조각 ----
const partDirs = [path.join(ROOT, "partials")];
partDirs.forEach(d => fs.existsSync(d) && fs.readdirSync(d).filter(f => f.endsWith(".html") && f.includes(ONLY)).forEach(f => {
  const src = fs.readFileSync(path.join(d, f), "utf-8");
  html(src, `partials/${f}`);
}));

// ---- JS ----
const MSG = new Set(["showToast", "openConfirmDialog", "openPromptDialog", "alert"]);
const TEXT_PROPS = new Set(["textContent", "innerText", "title", "placeholder", "label", "help", "hint", "desc", "text", "head", "empty", "ok", "cancel", "note", "tip"]);
const textOf = n => {   // 글 · 템플릿 · 이어 붙이기 → 값 자리는 HOLE
  if (ts.isStringLiteralLike(n)) return n.text;
  if (ts.isTemplateExpression(n)) return n.head.text + n.templateSpans.map(sp => HOLE + sp.literal.text).join("");
  if (ts.isParenthesizedExpression(n)) return textOf(n.expression);
  if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) { const a = textOf(n.left), b = textOf(n.right); return a === null && b === null ? null : (a === null ? HOLE : a) + (b === null ? HOLE : b); }
  return null;
};
DIRS.flatMap(d => files(path.join(ROOT, d))).filter(f => f.includes(ONLY) && !FILE_ONLY.test(f)).forEach(f => {
  const src = fs.readFileSync(f, "utf-8"), rel = path.relative(ROOT, f), sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true), lines = src.split("\n");
  const at = n => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
  const okLine = n => {   // 그 줄, 또는 그것을 담은 묶음(목록 · 함수)이 시작하는 줄의 표시
    const a = at(n), b = sf.getLineAndCharacterOfPosition(n.getEnd()).line;
    if (lines.slice(a, b + 1).some(l => l.includes("i18n-ok:"))) return true;
    for (let p = n.parent; p && !ts.isSourceFile(p); p = p.parent) if ((ts.isPropertyAssignment(p) || ts.isVariableDeclaration(p) || ts.isMethodDeclaration(p)) && lines[at(p)].includes("i18n-ok:")) return true;
    return false;
  };
  const msgLeaves = (n, w) => {   // 알림 글: 고르는 식(a ? b : c)은 양쪽
    if (ts.isConditionalExpression(n)) { msgLeaves(n.whenTrue, w); msgLeaves(n.whenFalse, w); return; }
    if (ts.isParenthesizedExpression(n)) return msgLeaves(n.expression, w);
    if (ts.isCallExpression(n) && /I18N\.tf$/.test(n.expression.getText(sf))) return;
    const t = textOf(n);
    if (t !== null && KO.test(t) && !known(t, true)) miss(t.replace(/\s+/g, " ").trim(), w, "message");
  };
  const visit = n => {
    if (ts.isCallExpression(n)) {
      const name = n.expression.getText(sf);
      if (/(^|\.)console\.\w+$|(^|\.)includes$|(^|\.)indexOf$|(^|\.)test$|(^|\.)startsWith$|(^|\.)replace$|(^|\.)split$/.test(name)) { ts.forEachChild(n.expression, visit); return; }
      if (/I18N\.tf$/.test(name)) { const t = n.arguments[0] && textOf(n.arguments[0]); if (t && KO.test(t) && !(DICT.templates || {})[t] && !known(t.replace(/\{\w+\}/g, HOLE)) && !okLine(n)) miss(t, `${rel}:${at(n) + 1}`, "tf"); n.arguments.slice(1).forEach(visit); return; }
      if (MSG.has(name.split(".").pop()) && n.arguments.length && !okLine(n)) { msgLeaves(n.arguments[0], `${rel}:${at(n) + 1}`); n.arguments.slice(1).forEach(visit); return; }
    }
    if (ts.isBinaryExpression(n) || ts.isTemplateExpression(n) || ts.isStringLiteralLike(n)) {
      const t = textOf(n);
      if (t !== null && KO.test(t)) {
        if (/<\/?[a-zA-Z][^<]*>|<\w+ /.test(t)) { if (!okLine(n)) html(t, `${rel}:${at(n) + 1}`); }
        else {
          const p = n.parent, prop = ts.isPropertyAssignment(p) && p.initializer === n ? p.name.getText(sf).replace(/["']/g, "") : ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(p.left) ? p.left.name.text : "";
          const attr = ts.isCallExpression(p) && /setAttribute$/.test(p.expression.getText(sf)) && /title|placeholder|aria-label/.test(p.arguments[0].getText(sf));
          if ((TEXT_PROPS.has(prop) || attr) && !okLine(n) && !known(t)) miss(t.replace(/\s+/g, " ").trim(), `${rel}:${at(n) + 1}`, "prop");
        }
        if (ts.isTemplateExpression(n)) n.templateSpans.forEach(sp => visit(sp.expression));
        else if (ts.isBinaryExpression(n)) [n.left, n.right].forEach(x => { if (textOf(x) === null) visit(x); else if (ts.isTemplateExpression(x)) x.templateSpans.forEach(sp => visit(sp.expression)); });
        return;
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
});

// ---- 서버가 화면에 보내는 말 (Workgroup) ----
const srv = [path.join(ROOT, "workgroup", "server"), path.join(ROOT, "server")].find(d => fs.existsSync(d));
if (srv && !ONLY) {
  const r = cp.spawnSync(process.platform === "win32" ? "python" : "python3", [path.join(__dirname, "server_texts.py"), srv], { encoding: "utf-8", maxBuffer: 1 << 24 });
  if (r.status !== 0) { console.error("[FAIL] server_texts.py\n" + r.stderr); process.exit(1); }
  JSON.parse(r.stdout).forEach(x => { if (!known(x.text.split("{}").join(HOLE), true)) miss(x.text, `${path.basename(x.file)}:${x.line}`, "server"); });
}

const list = [...missing.values()], by = {};
list.forEach(m => (by[m.kind] = (by[m.kind] || 0) + 1));
if (LIST) list.forEach(m => console.log(`${m.kind}\t${m.where[0]}${m.where.length > 1 ? ` (+${m.where.length - 1})` : ""}\t${m.text.split(HOLE).join("{}")}`));
if (list.length) { console.log(`[FAIL] ${list.length} screen texts have no English: ${JSON.stringify(by)} (--list shows them; add them to static/js/common/i18n-en.js)`); process.exit(1); }
console.log("[OK] every Korean screen text has English");

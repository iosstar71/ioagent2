"""Structure ratchet: same kind of feature = same source structure, names and data fields (CLAUDE.md 1-1).

Checks
  1. Registered lists (static/js/core/lists.js LIST-JSON): object <Name>List with render(), table id <name>Table and
     tbody <name>TableBody present in the screen, rows drawn through VList.render in its file, standard field names.
  2. Rows built by hand (tbody.innerHTML = ...map(<tr>), innerHTML += <tr>, createElement("tr")) outside VList,
     counted per file — must not go up (documents · report previews · dialogs that are not lists stay in the count).
  3. Old field names / values that were replaced by the standard (targetDate, closedDate, assignee, "진행중" ...),
     counted per file — must not go up (Excel upload aliases that read old files are the only allowed uses).
  4. Dead or risky code, always 0: screen ids that no screen has, functions nobody calls, fixed dates used as a default,
     role names compared outside the files that define roles (read the permission table), same 10 lines written twice,
     a named function longer than 150 lines, a source file longer than 800 lines (split by meaning, same object).
     Keep a line on purpose with  debt-ok: reason
  5. Button names (docs/BUTTON_NAMES.md), always 0: one word per use — no retired words on a button.
  6. Calculations (CLAUDE.md 1-1), always 0: progress, rate, gap, percent, days between dates are computed only in the engine files
     (common/calc/progress.js is the one place for progress). Screens and reports only draw what those functions return.
  7. Definitions nothing uses (check_unused.py), always 0: CSS classes and variables, English dictionary entries, old names.
Usage
  python tools/check_structure.py            check (counts that went down are written back as the new baseline)
  python tools/check_structure.py --report   print counts only
Console output is English only (shared tool rule).
"""
import ast
import json, re, sys
from collections import Counter
from pathlib import Path

import check_server_log  # noqa: E402
import check_unused

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "static" / "js"
BASE = ROOT / "tools" / "structure_debt.json"
SKIP = {"i18n-en.js", "sample-snapshot.js", "initial-data.js", "vlist.js", "app-config.js", "report-viewer-template.js"}
STD_TITLE = {"name", "title"}
STD_OWNER = {"", "owner", "requester", "host"}
STD_DATES = {"regDate", "dueDate", "doneDate", "addedDate", "patchDate", "needDate", "promiseDate", "date"}
OLD_FIELDS = ["targetDate", "closedDate", "defectStatus", "defectJudge", "reproSteps", "vocType", "reqDate", "assignee", "remarks", "pDate", "aDate"]
OLD_OK = {"core/lists.js", "common/list-kit.js"}   # 예전 머리글 별칭(aliases) · 엑셀에서 예전 상태 말을 읽는 곳 (fromExcel)
OLD_RE = re.compile(r"(?<![A-Za-z0-9_$])(" + "|".join(OLD_FIELDS) + r")(?![A-Za-z0-9_$])|\"진행중\"")
ROW_RE = re.compile(r"\.innerHTML\s*=\s*[^;]*?\.map\([^;]*?<tr|\.innerHTML\s*\+=\s*`\s*<tr|createElement\(\"tr\"\)", re.S)


def shared_json(path, mark):
    s = path.read_text(encoding="utf-8")
    m = re.search(r"/\*" + mark + r"\*/([\s\S]*?)/\*" + mark + r"\*/", s)
    return json.loads(m.group(1))


def js_files():
    for p in sorted(JS.rglob("*.js")):
        if p.name not in SKIP:
            yield p


def counts():
    rows, old = {}, {}
    for p in js_files():
        s = p.read_text(encoding="utf-8")
        rel = str(p.relative_to(JS))
        n = len(ROW_RE.findall(s))
        if n: rows[rel] = n
        o = 0 if rel in OLD_OK else len(OLD_RE.findall(s))
        if o: old[rel] = o
    return {"rows": rows, "old": old}


def registry_errors():
    errs = []
    lists = shared_json(JS / "core" / "lists.js", "LIST-JSON")
    data = shared_json(JS / "core" / "datasets.js", "DATA-JSON")
    html = "".join(p.read_text(encoding="utf-8") for p in sorted((ROOT / "partials").glob("*.html")))
    rp = (JS / "common" / "record-panel.js").read_text(encoding="utf-8")
    for k, d in lists.items():
        f = JS / d["file"]
        if not f.exists():
            errs.append(f"{k}: file {d['file']} not found"); continue
        s = f.read_text(encoding="utf-8")
        if not d["obj"].endswith("List"): errs.append(f"{k}: object name {d['obj']} must end with List")
        if not re.search(r"(var|const|let)\s+" + d["obj"] + r"\s*=", s): errs.append(f"{k}: {d['obj']} is not defined in {d['file']}")
        if not re.search(d["obj"] + r"\.render\s*=|\brender\s*\(", s): errs.append(f"{k}: {d['obj']}.render missing")
        if "VList.render(" not in s: errs.append(f"{k}: rows are not drawn through VList.render in {d['file']}")
        if not d["table"].endswith("Table"): errs.append(f"{k}: table id {d['table']} must end with Table")
        body = d["table"] + "Body"
        for ident in (d["table"], body):
            if f'id="{ident}"' not in html and f'"{ident}"' not in s and f"id=\"{ident}\"" not in s:
                errs.append(f"{k}: element #{ident} not found in screen markup or {d['file']}")
        if d.get("data") and d["data"] not in data: errs.append(f"{k}: data {d['data']} not in datasets.js")
        if d.get("title") not in STD_TITLE: errs.append(f"{k}: title field {d.get('title')} is not a standard name {sorted(STD_TITLE)}")
        if d.get("owner", "") not in STD_OWNER: errs.append(f"{k}: owner field {d.get('owner')} is not a standard name")
        for x in d.get("dates", []):
            if x not in STD_DATES: errs.append(f"{k}: date field {x} is not a standard name")
        # 열 정의(cols)가 있는 목록: 열 · 붙여넣기 · 상세 패널 · 엑셀은 그 정의에서만 (공통 기능 ListKit) — 같은 칸 목록을 손으로 다시 적지 않음
        if d.get("cols"):
            ks = [c["k"] for c in d["cols"]]
            if len(ks) != len(set(ks)): errs.append(f"{k}: duplicate column keys in cols")
            for c in d["cols"]:
                if c.get("cell") and not re.search(r"\b" + re.escape(c["cell"].split(".")[-1]) + r"\s*\(", s): errs.append(f"{k}: cell {c['cell']} not defined in {d['file']}")
            if re.search(r'GridPaste\.register\(\s*(["\']' + d["table"] + r'["\']|' + re.escape(d["obj"]) + r'\.TABLE)', s): errs.append(f"{k}: paste columns written by hand (use ListKit.registerPaste)")
            if d.get("grid"):   # 격자(투입 인력): 정보 칸만 열 정의 — 표는 그 목록이 그림
                if f'ListKit.cols("{k}"' not in s: errs.append(f"{k}: grid info columns not from cols (ListKit.cols)")
            else:
                if "ListKit.paintHead(" not in s and "ListTable.render(" not in s: errs.append(f"{k}: table head not from cols (ListKit.paintHead)")
                if "ListKit.row(" not in s and "ListTable.render(" not in s: errs.append(f"{k}: rows not from cols (ListKit.row)")
            has_panel = re.search(r"\n    " + k + r": \{", rp) or f"RecordPanel.SCHEMAS.{k} =" in s
            if has_panel and f'ListKit.panelFields("{k}")' not in rp + s: errs.append(f"{k}: detail panel fields not from cols (ListKit.panelFields)")
            if re.search(r'data-(df-inline|patch-field|dep-field)=', s): errs.append(f"{k}: own edit wiring (use ListKit.set)")
    # WBS 칸 이름 · 별칭은 modules/wbs/wbs-cols.js 한 곳 (엑셀 · 엑셀식 편집 · 상세 패널 · 표 머리글)
    for f in JS.rglob("*.js"):
        rel = f.relative_to(JS).as_posix()
        if rel in ("modules/wbs/wbs-cols.js",) or "i18n" in rel: continue
        if re.search(r'\{\s*key:\s*"(pStart|aStart|reqId|pred)"\s*,\s*label:', f.read_text(encoding="utf-8")): errs.append(f"{rel}: defines WBS columns by hand (use WbsCols)")
    # 보고서 자료는 ReportData 한 곳 — 보고서 파일이 주차 · 저장본 · 종합본을 따로 모으지 않음
    for f in (JS / "modules" / "report").glob("*.js"):
        if f.name != "report-data.js" and re.search(r"\b(_findSaved|buildWeekIntegrated)\(", f.read_text(encoding="utf-8")): errs.append(f"modules/report/{f.name}: collects week reports by hand (use ReportData.week)")
    # 두 판 같은 구조 (CLAUDE.md 5-1): Workgroup 이 공통 코드를 바꿔치기하는 덮어쓰기 파일 없음, 화면 코드는 판이 아니라 저장소가 할 수 있는 일(backend().inBrowser · files · quietSave …)로 갈림
    if (ROOT / "workgroup" / "webapp" / "static" / "js" / "overrides").exists(): errs.append("workgroup/webapp/static/js/overrides: override files are back (add Workgroup-only names in their own file)")
    for f in list(JS.rglob("*.js")) + list((ROOT / "workgroup" / "webapp" / "static" / "js").rglob("*.js")):
        if re.search(r"\bisLocal\s*\(\s*\)", f.read_text(encoding="utf-8")) and f.name != "permissions.js": errs.append(f"{f.relative_to(ROOT)}: edition branch isLocal() (use backend() capabilities)")
    # 자료 종류(엑셀 · 병합)는 datasets.js 의 io 한 곳 — 가져오기 · 내보내기 코드에 종류 목록을 다시 적지 않음
    kind_rx = re.compile(r'wbs:\s*"wbsData"|\["wbs",\s*"req",\s*"voc"|req:\s*\{\s*label:')
    for rel in ("modules/dataio/data-io.js", "modules/dataio/merge-table.js", "modules/dataio/smart-merge.js", "modules/dataio/excel-import.js"):
        f = JS / rel
        if f.exists() and kind_rx.search(f.read_text(encoding="utf-8")): errs.append(f"{rel}: data kind list written by hand (use DataSets.ioList / ioKeys)")
    return errs


ROLE_RE = re.compile(r"(?:role|Role\(\)|\br|norm)\s*[!=]==\s*\"(?:SYS_ADMIN|PMO|PM|LEAD|MEMBER|VIEWER)\"")
# 역할을 정하고 · 옮기고 · 부여하는 곳 (시스템 관리자 ↔ 프로젝트 역할) — 권한을 묻는 곳은 권한 표만
ROLE_OK = {"access-control.js", "access-ui.js", "project-context.js", "project-transfer.js", "project-manager.js", "data-backends.js", "server-backend.js", "smart-merge.js", "users.js",
           "user-admin.js", "excel-import.js", "wbs-template.js", "simple-dashboard-v2.js", "milestone-sections.js"}


LONG_FN, LONG_FILE = 150, 800
FN_HEAD = re.compile(r"^( *)(?:async )?(?:function\s+)?(?:const |let |var )?(?:B\.)?(?!if\b|for\b|while\b|switch\b|catch\b|with\b)([A-Za-z_$][\w$.]*)(?:\(.*\) \{|\s*[=:]\s*(?:async )?(?:function\b.*\{|\([^()]*(?:\([^()]*\)[^()]*)*\) => \{|[\w$]+ => \{))\s*(?://.*)?$")


def long_functions(rel, lines):
    """Named functions over LONG_FN lines: from the head to the first closing brace at the same indent (module wrappers have no name)."""
    out = []
    for i, l in enumerate(lines):
        m = FN_HEAD.match(l)
        if not m or "debt-ok" in l: continue
        end = next((j for j in range(i + 1, len(lines)) if lines[j].startswith(m[1] + "}")), i)
        if end - i + 1 > LONG_FN: out.append(f"{rel}:{i + 1}: {m[2]} is {end - i + 1} lines long (over {LONG_FN} - split it by meaning)")
    return out


def quality_errors():
    """Rules that must stay at 0 (whole program, both editions)."""
    errs, src = [], {}
    for base in (JS, ROOT / "workgroup" / "webapp" / "static" / "js"):
        for p in sorted(base.rglob("*.js")):
            if p.name not in SKIP - {"vlist.js"} and "templates-default" not in p.name: src[p] = p.read_text(encoding="utf-8")
    if not (ROOT / "partials").exists(): return errs   # 조립한 배포 폴더에서는 저장소 검사를 하지 않음
    screens = "".join(p.read_text(encoding="utf-8") for p in sorted((ROOT / "partials").glob("*.html")))
    text = screens + "\n".join(src.values())
    words = Counter(re.findall(r"[A-Za-z_$][\w$]*", text))
    ids = set(re.findall(r"\bid=[\"']([^\"'$]+)[\"']", text)) | set(re.findall(r"(?:\.id\s*=\s*|\"?(?:id|el)\"?:\s*|\"id\",\s*)\"([^\"]+)\"", text))
    heads = tuple(re.findall(r'\bid="([^"$]+)\$\{', text))
    blocks = {}
    for p, s in src.items():
        rel, lines = p.relative_to(ROOT), s.split("\n")
        errs += long_functions(rel, lines)
        if len(lines) > LONG_FILE and p.name != "lists.js":   # lists.js = 목록 정의 표(자료)
             errs.append(f"{rel}: {len(lines)} lines (over {LONG_FILE} - split it by feature)")
        for i, l in enumerate(lines):
            if "debt-ok" in l: continue
            for x in re.findall(r'getElementById\("([^"]+)"\)', l):
                if x not in ids and not x.startswith(heads): errs.append(f"{rel}:{i + 1}: no screen has the id {x}")
            if re.search(r'\|\|\s*"20\d\d-\d\d-\d\d"', l): errs.append(f"{rel}:{i + 1}: fixed date as a default (use DayUtil.rep / prjStart / prjEnd)")
            if rel != "common/util/num-util.js" and re.search(r"replace\(/\[\^(0-9|\\d)[-.\\]+\]/g", l): errs.append(f"{rel}:{i + 1}: number read by dropping letters (use NumUtil.parse)")
            if p.name not in ROLE_OK and ROLE_RE.search(l): errs.append(f"{rel}:{i + 1}: role name compared (use Permission / PERMISSIONS)")
            m = re.match(r"(?:  (?:async )?|(?:async )?function )([A-Za-z_$][\w$]*)\(.*\) \{", l)
            if m and words[m[1]] == 1: errs.append(f"{rel}:{i + 1}: nobody calls {m[1]} (test-only helpers go to tools/tests/e2e/test_kit.js)")
        flat = [re.sub(r"\s+", " ", x.strip()) for x in lines]
        for i in range(len(flat) - 9):
            b = flat[i:i + 10]
            if sum(len(x) > 12 for x in b) >= 8:
                at = blocks.setdefault("\n".join(b), (rel, i))
                if at != (rel, i): errs.append(f"{rel}:{i + 1}: same 10 lines as {at[0]}:{at[1] + 1}")
    return errs


BUTTON_RE = re.compile(r"<button\b(?:[^>\"']|\"[^\"]*\"|'[^']*')*>(.*?)</button>", re.S)
# 단추 이름에 쓰지 않는 말 → 쓰는 말
RETIRED = {"내려받기": "다운로드", "내보내기": "다운로드", "올리기": "업로드", "불러오기": "가져오기", "생성": "만들기", "지우기": "삭제", "비우기": "삭제"}


# 모양: 삭제 · 빼기 단추는 ButtonStandard.del · takeOff 만 만들고, 색은 data-btn 종류로만 (색 클래스를 직접 쓰지 않음)
BUTTON_LOOK = [
    (re.compile(r'<button\b[^`]{0,200}?class="[^"]*\bbtn-(?:danger|warning|success|info)\b'), "colour class on a button - use data-btn"),
    (re.compile(r'<(?:button|span)\b(?=[^`>]*data-click)(?![^`]{0,300}?data-btn="close")[^`]{0,400}?>\s*[✕×]\s*</(?:button|span)>'), "✕ without data-btn=\"close\" - delete is ButtonStandard.del"),
    (re.compile(r'<button\b(?:(?!</button>|data-btn="(?:delete|danger)")[^`]){0,500}?>\s*🗑'), "🗑 is for deleting only - ButtonStandard.del or data-btn=\"danger\""),
]


# 묻는 창(openConfirmDialog · openPromptDialog)의 단추는 「확인」이 아니라 할 일 이름 — { ok: "삭제", kind: "danger" }
ASK_RE = re.compile(r"\b(openConfirmDialog|openPromptDialog)\(")
ASK_DEF = {"app-base.js", "i18n.js"}


def call_text(s, i):
    """The text of a call from just after its opening parenthesis to the closing one (strings and template literals skipped)."""
    j, depth, q = i, 1, []
    while depth and j < len(s):
        c = s[j]
        if q and q[-1] in "\"'`":
            if c == "\\": j += 1
            elif c == q[-1]: q.pop()
            elif q[-1] == "`" and s.startswith("${", j): q.append("{"); j += 1
        elif c in "\"'`": q.append(c)
        elif c == "{": q.append("{")
        elif c == "}" and q: q.pop()
        elif s.startswith("//", j): j = s.index("\n", j)
        elif c == "(": depth += 1
        elif c == ")": depth -= 1
        j += 1
    return s[i:j - 1]


def ask_errors(f, s):
    out = []
    if f.name in ASK_DEF: return out
    for m in ASK_RE.finditer(s):
        opts = call_text(s, m.end())
        where = f"{f.relative_to(ROOT)}:{s.count(chr(10), 0, m.start()) + 1}"
        names = [x for t in re.findall(r"\bok: ([^,}]+)", opts) for x in re.findall(r'"([^"]+)"', t)]
        if not names: out.append(f"{where}: {m[1]} without {{ ok: \"what it does\" }} (docs/BUTTON_NAMES.md)")
        if "확인" in names: out.append(f"{where}: the button says '확인' - name what it does (docs/BUTTON_NAMES.md)")
        if m[1] == "openConfirmDialog":
            for t in re.findall(r"\{ ok: \"[^\"]*(?:삭제|버리고)[^\"]*\"[^}]*\}", opts):
                if 'kind: "danger"' not in t: out.append(f"{where}: a deleting button needs kind: \"danger\" (docs/BUTTON_NAMES.md)")
    return out


def button_errors():
    out = []
    pages = sorted((ROOT / "partials").glob("*.html"))
    for f in pages + list(js_files()) + sorted((ROOT / "workgroup" / "webapp" / "static" / "js").rglob("*.js")):
        s = f.read_text(encoding="utf-8")
        for m in BUTTON_RE.finditer(s):
            text = re.sub(r"<[^>]*>", "", m.group(1))
            if "다운로드" in text and re.search(r'data-btn="(?:nav|neutral|save|add)"', m.group(0)):
                out.append(f"{f.relative_to(ROOT)}:{s.count(chr(10), 0, m.start()) + 1}: download button with another kind of data-btn (docs/BUTTON_NAMES.md)")
            for old, new in RETIRED.items():
                if old in text:
                    out.append(f"{f.relative_to(ROOT)}:{s.count(chr(10), 0, m.start()) + 1}: button says '{old}' - use '{new}' (docs/BUTTON_NAMES.md)")
        if f.suffix == ".js": out += ask_errors(f, s)
        for rx, why in BUTTON_LOOK:
            for m in rx.finditer(s):
                out.append(f"{f.relative_to(ROOT)}:{s.count(chr(10), 0, m.start()) + 1}: {why} (docs/BUTTON_NAMES.md)")
    return out


# 계산은 엔진 파일에만 — 화면 · 보고서가 진척률 · 달성률 · 차이 · 비율 · 날짜 차이를 스스로 셈하면 실패
CALC_OK = {"modules/wbs/" + n + ".js" for n in ("wbs-engine", "wbs-weight", "phase-map", "baseline")} | {"common/calc/progress.js", "common/calc/metrics.js", "common/util/day-util.js"}
CALC_P, CALC_A = r"(?:pProg|totalPlan|totalP|\w*[pP]lan)\b", r"(?:aProg|totalActual|totalA|\w*[aA]ctual)\b"
_NUM = r"\)?(?: \|\| 0)?\)?"
CALC = [
    (re.compile(CALC_A + _NUM + r" ?[-/] ?\(*(?:parseFloat\(|Number\(|num\()?[\w.]*?" + CALC_P + "|" + CALC_P + _NUM + r" ?- ?\(*(?:parseFloat\(|Number\(|num\()?[\w.]*?" + CALC_A), "plan and actual put together here - take rate / gap from WBSEngine.progressOf · taskProgress · sysProgress"),
    (re.compile(r"\breduce\(.*(?:pProg|aProg|\.plan\b|\.actual\b|\.raw\b|_adjPct)"), "progress added up here - use WBSEngine.weightedProgress · leafProgress · mixProgress"),
    (re.compile(r"\b(?:Metrics\.achv|WBSEngine\.(?:planRaw|rawOf|roundProg|partOf|childWeights|splitShare|_result))\("), "a step of the progress formula called outside the engine - use the finished result of common/calc/progress.js"),
    (re.compile(r"/ ?[\w.()]+\)* ?\* ?100\b(?!\) ?/ ?100)|\* ?100\)? ?/ ?(?!100\b|XF|zoom|z\b)[\w(]"), "own percentage - use Metrics.pct / pctText"),
    (re.compile(r"/ ?(?:86400000|864e5)\b"), "own days between dates - use DayUtil.diff"),
    (re.compile(r"\.filter\([^\n]*?(?:is(?:Done|Prog|Hold|Ready)|defectDone|taskDone|_DONE\.indexOf)\([^;\n]*?\)\.length|\b_?DONE\.indexOf\("), "own count of done / open rows - use Metrics.countOf · reqStats · vocStats · defectStats · actionStats · delivStats · taskStats"),
    (re.compile(r"(?:dueDate|pEnd) ?< ?(?:this\._?)?(?:ref|rep|today)\w*\b"), "own overdue rule - use Metrics.isPast · actionLate · delivLate · vocLate · WBSEngine.getTaskStatus"),
    (re.compile(r"(?:aProg|actual)\b\)?(?: \|\| 0\)?)? ?(?:>=|<|===) ?100\b"), "own rule for a finished Task - use Metrics.taskDone"),
    (re.compile(r"\breduce\([^\n]*\.weight\b"), "weights added up here - use Metrics.weightSum"),
]


# 날짜 글자 · 글자 바꾸기 · 빈 값은 common/util 에만
UTIL_OK = {"common/util/day-util.js", "common/util/text-util.js"}
UTIL = [
    (re.compile(r"getMonth\(\) \+ 1\)\.padStart"), "own date text - use DayUtil.iso · ymd · ym"),
    (re.compile(r"T00:00:00\b"), "own date reading - use DayUtil.day · parse"),
    (re.compile(r"new Date\(\)\.(?:toISOString\(\)\.slice|toTimeString|getFullYear)"), "own idea of now - use DayUtil.today · clock · year · stamp"),
    (re.compile(r"while \([^)]*\.getDay\(\) !== "), "own week start - use DayUtil.weekStart"),
    (re.compile(r"([\w.\[\]]+) === (?:undefined|null) \|\| \1 === (?:undefined|null) \|\| \1 === \"\"|([\w.]+) != null && \2 !== \"\""), "own blank check - use TextUtil.isBlank"),
    (re.compile(r"\.(?:slice|substring|substr)\(0, \w+\) ?(?:\+ ?|\}|: ?)[\"'`]?(?:…|\.\.\.)|(?:value|content|title|name|text|desc|note|memo)(?:\.trim\(\)|\s*\|\|\s*\"\"\))?\.(?:slice|substring|substr)\(0, \d"), "own cut of a text (an emoji at the end is cut in half) - use TextUtil.cut"),
    (re.compile(r"function (?:escapeHtml|escapeAttr|fmtSize|fileSize)\b"), "a second copy of a common/util function"),
]


def calc_errors():
    out = []
    for base in (JS, ROOT / "workgroup" / "webapp" / "static" / "js"):
        for p in sorted(base.rglob("*.js")):
            rel = p.relative_to(base).as_posix()
            if p.name in SKIP - {"vlist.js"}: continue
            for i, l in enumerate(p.read_text(encoding="utf-8").split("\n")):
                code = re.sub(r"(^|\s)//.*", "", l)
                if "debt-ok" in l: continue
                for rx, why in ([] if rel in UTIL_OK else UTIL) + ([] if rel in CALC_OK else CALC):
                    if rx.search(code): out.append(f"{p.relative_to(ROOT)}:{i + 1}: {why}"); break
    return out


MAX_BRANCHES = 10
MAX_LINE = 120       # Python that ships


def _own_nodes(fn):
    """Nodes of a function without the functions written inside it."""
    todo = list(ast.iter_child_nodes(fn))
    while todo:
        n = todo.pop()
        yield n
        if not isinstance(n, (ast.FunctionDef, ast.Lambda)):
            todo += ast.iter_child_nodes(n)


def _branches(fn):
    """McCabe complexity (one path + one more for every branch); conditions inside an expression do not count."""
    return 1 + sum(isinstance(n, (ast.If, ast.For, ast.While, ast.ExceptHandler)) or (isinstance(n, ast.Try) and bool(n.orelse)) for n in _own_nodes(fn)) \
        + sum(_branches(n) for n in _own_nodes(fn) if isinstance(n, ast.FunctionDef))


def _is_role_test(n):
    """row.get("role") == "SYS_ADMIN" — the question belongs to permission.is_sys_admin (old role names, baseRole)."""
    sides = [n.left] + n.comparators if isinstance(n, ast.Compare) else []
    return any(isinstance(s, ast.Constant) and s.value == "SYS_ADMIN" for s in sides) \
        and any(isinstance(s, ast.Call) and isinstance(s.func, ast.Attribute) and s.func.attr == "get" for s in sides)


def python_style(name, tree, lines):
    """Readable source: line length, one place for the admin question, imports on top, no module state changed from inside a function."""
    out = [f"{name}:{i}: {len(l)} characters, over {MAX_LINE} (wrap it)" for i, l in enumerate(lines, 1) if len(l) > MAX_LINE]
    for n in ast.walk(tree):
        if _is_role_test(n):
            out.append(f"{name}:{n.lineno}: ask permission.is_sys_admin instead of comparing the role")
        if isinstance(n, ast.Global):
            out.append(f"{name}:{n.lineno}: global {', '.join(n.names)} (return the value, or keep it in an object)")
        if isinstance(n, ast.FunctionDef):
            out += [f"{name}:{x.lineno}: import inside {n.name} (move it to the top, or write the reason on that line)"
                    for x in ast.walk(n) if isinstance(x, (ast.Import, ast.ImportFrom)) and "#" not in lines[x.lineno - 1]]
            out += [f"{name}:{n.lineno}: {n.name}({a.arg}) is a one-letter parameter (give it a name)" for a in n.args.args if len(a.arg) == 1]
    return out


def python_quality(name, text, tree):
    """Rules of the Python that ships: type hints everywhere, short decisions, no catch-all, the cause of an error is kept."""
    lines = text.split("\n")
    out = python_style(name, tree, lines)
    for n in ast.walk(tree):
        if isinstance(n, ast.FunctionDef):
            args = n.args.posonlyargs + n.args.args + n.args.kwonlyargs + [a for a in (n.args.vararg, n.args.kwarg) if a]
            bare = [a.arg for a in args if a.annotation is None and a.arg not in ("self", "cls")]
            if bare or n.returns is None:
                out.append(f"{name}:{n.lineno}: {n.name} has no type hint for {', '.join(bare) or 'its result'}")
            if _branches(n) > MAX_BRANCHES:
                out.append(f"{name}:{n.lineno}: {n.name} takes {_branches(n)} branches, over {MAX_BRANCHES} (split it by meaning)")
        if isinstance(n, ast.ExceptHandler):
            wide = n.type is None or (isinstance(n.type, ast.Name) and n.type.id in ("Exception", "BaseException"))
            again = any(isinstance(x, ast.Raise) and x.exc is None for x in ast.walk(n))
            if wide and not again and "debt-ok:" not in lines[n.lineno - 1]:
                out.append(f"{name}:{n.lineno}: catches every error (name the errors, or write debt-ok: reason)")
            for x in ast.walk(n):
                if isinstance(x, ast.Raise) and x.exc is not None and x.cause is None:
                    out.append(f"{name}:{x.lineno}: raise ... from the caught error, so that its cause stays in the log")
    return out


def server_errors():
    """Python server: same size limits as the screens, and no calls into another file's private (_) names."""
    out, trees = [], {}
    for p in sorted((ROOT / "workgroup" / "server").glob("*.py")):
        text = p.read_text(encoding="utf-8")
        trees[p.name] = ast.parse(text)
        out += python_quality(f"server/{p.name}", text, trees[p.name])
        if len(text.split("\n")) > LONG_FILE: out.append(f"server/{p.name} is over {LONG_FILE} lines (split it by meaning)")
    for p in [q for q in sorted((ROOT / "workgroup" / "admin_console").rglob("*.py")) if q.parent.name != "tests"]:
        text = p.read_text(encoding="utf-8")
        out += python_quality(f"admin_console/{p.name}", text, ast.parse(text))
    for name, tree in trees.items():
        own = {n.name for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.ClassDef))} \
            | {t.id for n in ast.walk(tree) if isinstance(n, ast.Assign) for t in n.targets if isinstance(t, ast.Name)}
        for n in ast.walk(tree):
            if isinstance(n, ast.FunctionDef) and n.end_lineno - n.lineno + 1 > LONG_FN:
                out.append(f"server/{name}:{n.lineno}: {n.name} is over {LONG_FN} lines (split it by meaning)")
            if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name) and re.match(r"_[a-zA-Z]", n.attr) and n.attr not in own \
                    and n.value.id not in ("self", "cls"):
                out.append(f"server/{name}:{n.lineno}: {n.value.id}.{n.attr} is private to another file (give it a public name)")
            if isinstance(n, ast.ImportFrom) and n.level:
                out += [f"server/{name}:{n.lineno}: imports private {a.name}" for a in n.names if a.name.startswith("_")]
    return out


def main():
    cur = counts()
    errs = registry_errors() + quality_errors() + button_errors() + calc_errors() + server_errors() + check_server_log.errors() + check_unused.errors()
    if "--report" in sys.argv:
        print(json.dumps(cur, indent=1, ensure_ascii=False)); [print("  -", e) for e in errs]; return 0
    base = json.loads(BASE.read_text(encoding="utf-8")) if BASE.exists() else None
    if base is None or "--init" in sys.argv:
        BASE.write_text(json.dumps(cur, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"[INIT] baseline written ({sum(cur['rows'].values())} hand-built row sites, {sum(cur['old'].values())} old names)")
        base = cur
    up, lower = [], False
    for kind in ("rows", "old"):
        for f, n in cur[kind].items():
            b = base.get(kind, {}).get(f, 0)
            if n > b: up.append(f"{kind} {f}: {b} -> {n}")
        for f, b in base.get(kind, {}).items():
            if cur[kind].get(f, 0) < b: lower = True
    if lower and not up:
        BASE.write_text(json.dumps(cur, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    for e in errs: print("  [LIST]", e)
    for u in up: print("  [UP]", u, "(use VList.render / standard field names)")
    if errs or up:
        print("[FAIL] structure check"); return 1
    print(f"[OK] structure: {len(shared_json(JS / 'core' / 'lists.js', 'LIST-JSON'))} lists on the common engine, hand-built row sites {sum(cur['rows'].values())}, old names {sum(cur['old'].values())}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
